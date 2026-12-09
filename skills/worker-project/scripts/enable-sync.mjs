#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gh, quote, readMapping } from './project.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const [configPath, credentialFile, ...flags] = process.argv.slice(2);
if (!configPath || !credentialFile) {
  throw new Error('Usage: node enable-sync.mjs MAPPING_FILE PRIVATE_RCLONE_CONFIG_FILE [--stop-after]');
}
const config = readMapping(configPath);
const { project } = config;
const cli = config.gh ?? gh;
if (!config.codespace) { throw new Error('Prepare the Codespace first'); }
const cs = config.codespace;
const ssh = (command, input) => execFileSync(cli, ['codespace', 'ssh', '-c', cs, '--', '-o', 'BatchMode=yes',
  '-o', 'ConnectTimeout=30', command], { input, encoding: 'utf8', timeout: 600000 }).trim();
try {
  // Refresh the idempotent worker before initialization; never overwrite existing user rclone configs.
  ssh(`python3 - ${quote(config.repository)} ${quote(project)}`, readFileSync(join(here, 'prepare-codespace.py')));
  const receive = "import os,pathlib,sys; os.umask(0o077); d=pathlib.Path.home()/'.config/rclone'; p=d/'worker-projects.conf'; legacy=d/'cloud-projects.conf'; p=legacy if not p.exists() and legacy.exists() else p; d.mkdir(parents=True,exist_ok=True); p.write_bytes(sys.stdin.buffer.read()); p.chmod(0o600)";
  ssh(`python3 -c ${quote(receive)}`, readFileSync(credentialFile));
  const state = `/workspaces/.codesync/${project}`;
  const root = config.remoteCwd;
  const remote = `pcloud:codesync/${project}`;
  const script = `set -euo pipefail
RCLONE="$HOME/.local/bin/rclone"
CONFIG="$HOME/.config/rclone/worker-projects.conf"
LEGACY_CONFIG="$HOME/.config/rclone/cloud-projects.conf"
if [[ ! -e "$CONFIG" && -e "$LEGACY_CONFIG" ]]; then
  CONFIG="$LEGACY_CONFIG"
fi
WORKER="$HOME/.local/bin/codesync-${project}"
"$RCLONE" mkdir ${quote(remote)} --config "$CONFIG"
if [[ ! -f ${quote(state + '/initialized')} ]]; then
  "$WORKER" dry-run
  "$WORKER" init
fi
# Exercise both directions with unique, disposable files. Existing user files remain untouched.
probe=".codesync-verify-$(date +%s)-$$"
localfile=${quote(root + '/codesync/')}"$probe-local"
remotefile=${quote(remote + '/')}"$probe-remote"
printf 'from-codespace\\n' >"$localfile"
"$WORKER" run
[[ "$("$RCLONE" cat ${quote(remote + '/')}"$probe-local" --config "$CONFIG")" = from-codespace ]]
printf 'from-pcloud\\n' | "$RCLONE" rcat "$remotefile" --config "$CONFIG"
"$WORKER" run
python3 -c 'import pathlib,sys; assert pathlib.Path(sys.argv[1]).read_text() == "from-pcloud\\n"' ${quote(root + '/codesync/')}"$probe-remote"
rm -- "$localfile"
"$WORKER" run
rm -- ${quote(root + '/codesync/')}"$probe-remote"
"$WORKER" run
"$RCLONE" check ${quote(root + '/codesync')} ${quote(remote)} --config "$CONFIG" --size-only
"$WORKER" start
printf 'Two-way sync verified: ${project}\\n'
`;
  console.log(ssh(`bash -s`, script));
  writeFileSync(configPath, JSON.stringify({ ...config, syncStatus: 'verified', syncVerifiedAt: new Date().toISOString() }, null, 2) + '\n');
} finally {
  if (flags.includes('--stop-after')) {
    execFileSync(cli, ['codespace', 'stop', '-c', cs], { stdio: 'inherit', timeout: 120000 });
    for (let attempt = 0; attempt < 60; attempt++) {
      const detail = JSON.parse(execFileSync(cli, ['api', `user/codespaces/${cs}`], { encoding: 'utf8', timeout: 30000 }));
      if (detail.state === 'Shutdown') { break; }
      if (attempt === 59) { throw new Error(`Stop is still pending for ${cs}`); }
      execFileSync('sleep', ['2']);
    }
  }
}
