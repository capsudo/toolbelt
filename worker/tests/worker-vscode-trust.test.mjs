import { stubDeviceVerification, workerInventory } from './device-fixture.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const workerRoot = fileURLToPath(new URL('..', import.meta.url));
const helperPath = join(workerRoot, 'worker-vscode-trust.sh');
// resolve bash before the node fallback test restricts PATH
const bashPath = execFileSync('which', ['bash'], { encoding: 'utf8' }).trim();

function createStateDb(dbPath, initialValue = null) {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)');
    if (initialValue !== null) {
      db.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)').run('content.trust.model.key', initialValue);
    }
  } finally {
    db.close();
  }
}

function readTrustModel(dbPath) {
  const db = new DatabaseSync(dbPath);
  try {
    const row = db.prepare('SELECT value FROM ItemTable WHERE key = ?').get('content.trust.model.key');
    return row ? JSON.parse(String(row.value)) : null;
  } finally {
    db.close();
  }
}

function runTrustHelper(hostAlias, projectDir, worktreesDir, stateDb, envOverrides = {}) {
  return spawnSync(bashPath, [
    '--noprofile',
    '--norc',
    '-euo',
    'pipefail',
    '-c',
    'source "$1"; add_vscode_trusted_folders "$2" "$3" "$4" "$5"',
    '_',
    helperPath,
    hostAlias,
    projectDir,
    worktreesDir,
    stateDb,
  ], {
    encoding: 'utf8',
    env: { ...process.env, ...envOverrides },
  });
}

function writeExecutable(filePath, content) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, { mode: 0o755 });
  chmodSync(filePath, 0o755);
}

test('add_vscode_trusted_folders inserts project and worktrees URIs into fresh state.vscdb idempotently', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-vscode-trust-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const dbPath = join(temp, 'Code', 'User', 'globalStorage', 'state.vscdb');
  createStateDb(dbPath);

  const first = runTrustHelper('toolbelt-worker', '/toolbelt', '/toolbelt.worktrees', dbPath);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout.trim(), dbPath);
  assert.equal(first.stderr, '');

  const expected = {
    uriTrustInfo: [
      {
        uri: {
          $mid: 1,
          path: '/toolbelt',
          scheme: 'vscode-remote',
          authority: 'ssh-remote+toolbelt-worker',
        },
        trusted: true,
      },
      {
        uri: {
          $mid: 1,
          path: '/toolbelt.worktrees',
          scheme: 'vscode-remote',
          authority: 'ssh-remote+toolbelt-worker',
        },
        trusted: true,
      },
    ],
  };
  assert.deepEqual(readTrustModel(dbPath), expected);

  // running a second time does not duplicate entries.
  const second = runTrustHelper('toolbelt-worker', '/toolbelt', '/toolbelt.worktrees', dbPath);
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(readTrustModel(dbPath), expected);
});

test('add_vscode_trusted_folders preserves existing entries and upgrades untrusted entries', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-vscode-trust-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const dbPath = join(temp, 'state.vscdb');
  createStateDb(dbPath, JSON.stringify({
    uriTrustInfo: [
      {
        uri: { $mid: 1, path: '/home/cap/code/nix-config', scheme: 'file' },
        trusted: true,
      },
      {
        uri: { $mid: 1, path: '/demo', scheme: 'vscode-remote', authority: 'ssh-remote+demo-worker' },
        trusted: false,
      },
    ],
  }));

  const res = runTrustHelper('demo-worker', '/demo', '/demo.worktrees', dbPath);
  assert.equal(res.status, 0, res.stderr);

  const model = readTrustModel(dbPath);
  assert.equal(model.uriTrustInfo.length, 3);
  assert.deepEqual(model.uriTrustInfo[0], {
    uri: { $mid: 1, path: '/home/cap/code/nix-config', scheme: 'file' },
    trusted: true,
  });
  assert.equal(model.uriTrustInfo[1].trusted, true);
  assert.equal(model.uriTrustInfo[1].uri.path, '/demo');
  assert.equal(model.uriTrustInfo[2].trusted, true);
  assert.equal(model.uriTrustInfo[2].uri.path, '/demo.worktrees');
});

test('add_vscode_trusted_folders node fallback updates state.vscdb when python3 is unavailable', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-vscode-trust-node-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const dbPath = join(temp, 'state.vscdb');
  createStateDb(dbPath);

  // expose only node and basic POSIX utilities so the python3 branch is skipped.
  const minimalBin = join(temp, 'bin');
  mkdirSync(minimalBin, { recursive: true });
  writeExecutable(join(minimalBin, 'node'), `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} "$@"\n`);
  writeExecutable(join(minimalBin, 'uname'), `#!/bin/sh\nprintf 'Linux\\n'\n`);

  const withoutPythonPath = minimalBin;
  const nodeOnly = runTrustHelper('demo-worker', '/demo', '/demo.worktrees', dbPath, {
    PATH: withoutPythonPath,
  });
  assert.equal(nodeOnly.status, 0, nodeOnly.stderr);
  const model = readTrustModel(dbPath);
  assert.equal(model.uriTrustInfo.length, 2);
  assert.equal(model.uriTrustInfo[0].uri.path, '/demo');
  assert.equal(model.uriTrustInfo[1].uri.path, '/demo.worktrees');
});

test('add_vscode_trusted_folders warns without creating missing state.vscdb and rejects invalid arguments', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-vscode-trust-missing-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const missingDb = join(temp, 'nonexistent', 'state.vscdb');

  const missing = runTrustHelper('demo-worker', '/demo', '/demo.worktrees', missingDb);
  assert.equal(missing.status, 0);
  assert.equal(missing.stdout, '');
  assert.match(missing.stderr, /VS Code state database not found/);
  assert.equal(existsSync(missingDb), false);

  assert.notEqual(runTrustHelper('bad host', '/demo', '/demo.worktrees', missingDb).status, 0);
  assert.notEqual(runTrustHelper('demo-worker', '/', '/demo.worktrees', missingDb).status, 0);
  assert.notEqual(runTrustHelper('demo-worker', 'relative/path', '/demo.worktrees', missingDb).status, 0);
  assert.notEqual(runTrustHelper('demo-worker', '/demo/../etc', '/demo.worktrees', missingDb).status, 0);
});

function createWorkstation(t, { withHostKey = false } = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-vscode-provision-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));

  const homeDir = join(temp, 'home');
  const binDir = join(temp, 'bin');
  const launchLog = join(temp, 'launches.jsonl');
  mkdirSync(join(homeDir, '.ssh'), { recursive: true });
  mkdirSync(binDir, { recursive: true });
  writeFileSync(join(homeDir, '.ssh', 'id_ed25519.pub'), 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockKey test@workstation\n');
  const knownHosts = join(homeDir, '.ssh', 'known_hosts');
  let hostKey = '';
  if (withHostKey) {
    const hostKeyPath = join(temp, 'worker-host');
    execFileSync('ssh-keygen', ['-q', '-t', 'mldsa44-ed25519', '-N', '', '-f', hostKeyPath]);
    hostKey = readFileSync(`${hostKeyPath}.pub`, 'utf8').split(' ').slice(0, 2).join(' ');
  }
  const knownHostEntry = `demo-worker.tailnet.ts.net ${hostKey}`;

  const stateDb = join(homeDir, '.config', 'Code', 'User', 'globalStorage', 'state.vscdb');
  createStateDb(stateDb);

  stubDeviceVerification(binDir);
  writeExecutable(join(binDir, 'ssh'), `#!${process.execPath}
const args = process.argv.slice(2);
const remoteCmd = args[args.length - 1] || '';
${workerInventory} else if (remoteCmd.includes('tailscale status --json')) {
  process.stdout.write(JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'demo-worker.tailnet.ts.net.' } }) + '\\n');
} else if (remoteCmd.includes('/etc/machine-info') || remoteCmd.includes('worktreesDirectory')) {
  process.stdout.write('no\\n');
} else if (remoteCmd.includes('t3 auth pairing create')) {
  process.stdout.write(JSON.stringify({ pairUrl: 'https://demo-worker.tailnet.ts.net/pair?token=demo-pair' }) + '\\n');
} else if (remoteCmd.includes("incus exec 'demo-worker'") && remoteCmd.includes('/etc/ssh/ssh_host_mldsa44_ed25519_key.pub')) {
  process.stdout.write(${JSON.stringify(`${hostKey} root@demo-worker\n`)});
}
`);
  writeExecutable(join(binDir, 'curl'), `#!${process.execPath}\nprocess.stdout.write('{"label":"demo-worker"}\\n');\n`);
  const env = {
    ...process.env,
    HOME: homeDir,
    XDG_CONFIG_HOME: join(homeDir, '.config'),
    PATH: `${binDir}:${process.env.PATH || ''}`,
    ELECTRON_RUN_AS_NODE: '1',
  };
  delete env.HUB_HOST;

  const provision = (...extraArgs) => spawnSync('bash', [
    join(workerRoot, 'setup-worker.sh'),
    'demo',
    '--host', 'mock-hub',
    '--no-sync-profiles',
    '--no-harness-auth-sync',
    '--no-ai-memory',
    '--no-codesync',
    ...extraArgs,
  ], { encoding: 'utf8', env });
  return { binDir, knownHostEntry, knownHosts, launchLog, provision, stateDb };
}

test('setup-worker.sh starts both launchers as independent user services before exiting', t => {
  const { binDir, launchLog, provision } = createWorkstation(t);
  writeFileSync(launchLog, '');
  writeExecutable(join(binDir, 'systemd-run'), `#!${process.execPath}
require('node:fs').appendFileSync(${JSON.stringify(launchLog)}, JSON.stringify(process.argv.slice(2)) + '\\n');
`);
  for (const command of ['code', 'xdg-open']) {
    writeExecutable(join(binDir, command), '#!/bin/sh\nexit 1\n');
  }

  const result = provision('--no-ssh-config', '--open-ade', '--open-ide');
  assert.equal(result.status, 0, result.stderr);
  const services = readFileSync(launchLog, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  assert.equal(services.length, 2);
  for (const args of services) {
    assert.ok(args.includes('--user'));
    assert.ok(args.includes('--service-type=exec'));
    assert.ok(args.includes('--property=ExitType=cgroup'));
    assert.ok(!args.some(arg => ['--scope', '--wait', '--no-block'].includes(arg)));
    assert.doesNotMatch(args.find(arg => arg.startsWith('--description=')), /demo-pair/);
  }
  const desktopUrl = result.stdout.match(/^desktop: (.+)$/m)[1];
  const commands = services.map(args => args.slice(args.indexOf('--') + 1));
  assert.deepEqual(commands.find(args => args.includes('xdg-open')), [
    'env', '-u', 'ELECTRON_RUN_AS_NODE', 'xdg-open', desktopUrl,
  ]);
  assert.deepEqual(commands.find(args => args.includes('code')), [
    'env', '-u', 'ELECTRON_RUN_AS_NODE', 'code', '--folder-uri', 'vscode-remote://ssh-remote+demo-worker/demo',
  ]);
});

test('setup-worker.sh waits for direct launchers and warns on failure without a user manager', t => {
  const { binDir, launchLog, provision } = createWorkstation(t);
  writeExecutable(join(binDir, 'systemd-run'), '#!/bin/sh\nexit 1\n');
  for (const command of ['code', 'xdg-open']) {
    writeExecutable(join(binDir, command), `#!/bin/sh
sleep 0.1
printf '%s|%s\\n' '${command}' "\${ELECTRON_RUN_AS_NODE:-unset}" >> ${JSON.stringify(launchLog)}
exit 1
`);
  }

  const result = provision('--no-ssh-config', '--open-ade', '--open-ide');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /warning: .*xdg-open/);
  assert.match(result.stderr, /warning: .*code/);
  assert.doesNotMatch(result.stderr, /demo-pair/);
  assert.deepEqual(readFileSync(launchLog, 'utf8').trim().split('\n').sort(), ['code|unset', 'xdg-open|unset']);
});

test('setup-worker.sh updates VS Code trust, prints vscode command, and supports --open-ade and --open-ide', t => {
  const { binDir, knownHostEntry, knownHosts, launchLog, provision, stateDb } = createWorkstation(t, { withHostKey: true });
  writeExecutable(join(binDir, 'systemd-run'), `#!/bin/sh
while [ "$#" -gt 0 ] && [ "$1" != -- ]; do shift; done
shift
"$@" >/dev/null 2>&1 &
`);
  writeExecutable(join(binDir, 'xdg-open'), `#!/bin/sh
printf 'xdg-open|%s|%s\n' "\${ELECTRON_RUN_AS_NODE:-unset}" "$*" >> ${JSON.stringify(launchLog)}
`);
  writeExecutable(join(binDir, 'code'), `#!/bin/sh
grep -Fxq ${JSON.stringify(knownHostEntry)} ${JSON.stringify(knownHosts)} || exit 1
printf 'code|%s|%s\n' "\${ELECTRON_RUN_AS_NODE:-unset}" "$*" >> ${JSON.stringify(launchLog)}
`);

  const result = provision('--open-ade', '--open-ide');

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^project_dir: \/demo$/m);
  assert.match(result.stdout, /^worktrees_dir: \/demo\.worktrees$/m);
  assert.match(result.stdout, /^vscode: code --folder-uri vscode-remote:\/\/ssh-remote\+demo-worker\/demo$/m);
  assert.match(result.stdout, new RegExp(`^vscode_trust: ${stateDb.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));

  const trustModel = readTrustModel(stateDb);
  assert.deepEqual(trustModel.uriTrustInfo.map(e => e.uri.path), ['/demo', '/demo.worktrees']);

  // background launchers run asynchronously after setup-worker.sh exits; wait briefly for both entries.
  const deadline = Date.now() + 3000;
  let lines = [];
  while (Date.now() < deadline) {
    if (existsSync(launchLog)) {
      lines = readFileSync(launchLog, 'utf8').trim().split('\n').filter(Boolean);
      if (lines.length >= 2) {
        break;
      }
    }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  }
  const adeLaunch = lines.find(line => line.startsWith('xdg-open|'));
  const ideLaunch = lines.find(line => line.startsWith('code|'));
  assert.ok(adeLaunch, `expected --open-ade to invoke xdg-open, got: ${lines.join(', ')}`);
  assert.match(adeLaunch, /^xdg-open\|unset\|t3code:\/\/pair\?pairingUrl=/);
  assert.ok(ideLaunch, `expected --open-ide to invoke code, got: ${lines.join(', ')}`);
  assert.equal(ideLaunch, 'code|unset|--folder-uri vscode-remote://ssh-remote+demo-worker/demo');

  const conflictingEntry = `${knownHostEntry.slice(0, -1)}m\n`;
  writeFileSync(knownHosts, conflictingEntry);
  const conflict = provision('--open-ide');
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stderr, /SSH host key mismatch/);
  assert.equal(readFileSync(knownHosts, 'utf8'), conflictingEntry);

  const optedOut = provision('--no-ssh-config');
  assert.equal(optedOut.status, 0, optedOut.stderr);
  assert.equal(readFileSync(knownHosts, 'utf8'), conflictingEntry);
});

test('setup-worker.sh --print-plan reflects renamed --open-ade, --open-ide, --no-vscode-trust, and rejects reserved root names', () => {
  const cleanEnv = { ...process.env };
  delete cleanEnv.HUB_HOST;
  const script = join(workerRoot, 'setup-worker.sh');

  const plan = execFileSync('bash', [
    script,
    'demo',
    '--host', 'hub-host',
    '--no-vscode-trust',
    '--open-ade',
    '--open-ide',
    '--print-plan',
  ], { encoding: 'utf8', env: cleanEnv });
  assert.match(plan, /^project_dir=\/demo$/m);
  assert.match(plan, /^worktrees_dir=\/demo\.worktrees$/m);
  assert.match(plan, /^write_vscode_trust=false$/m);
  assert.match(plan, /^open_ade=true$/m);
  assert.match(plan, /^open_ide=true$/m);

  // legacy --open is no longer accepted.
  assert.throws(() => execFileSync('bash', [script, 'demo', '--host', 'hub-host', '--open', '--print-plan'], { stdio: 'pipe', env: cleanEnv }));

  // reserved root directories are rejected.
  for (const reserved of ['etc', 'home', 'var', 'nix', 'tmp', 'usr']) {
    assert.throws(
      () => execFileSync('bash', [script, reserved, '--host', 'hub-host', '--print-plan'], { stdio: 'pipe', env: cleanEnv }),
      `expected reserved project name ${reserved} to be rejected`,
    );
  }
});
