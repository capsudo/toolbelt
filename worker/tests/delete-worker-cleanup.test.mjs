import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const workerRoot = fileURLToPath(new URL('..', import.meta.url));
const sshHelper = join(workerRoot, 'worker-ssh-config.sh');
const vscHelper = join(workerRoot, 'worker-vscode-trust.sh');
const deleteScript = join(workerRoot, 'delete-worker.sh');

const demoKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl';
const otherKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIH8d2m3lF3uN2v4o5p6q7r8s9t0u1v2w3x4y5z6a7b8c';

function createTrustDb(dbPath, entries) {
  mkdirSync(join(dbPath, '..'), { recursive: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('CREATE TABLE ItemTable (key TEXT UNIQUE ON CONFLICT REPLACE, value BLOB)');
    if (entries !== null) {
      db.prepare('INSERT INTO ItemTable (key, value) VALUES (?, ?)').run(
        'content.trust.model.key',
        JSON.stringify({ uriTrustInfo: entries }),
      );
    }
  } finally {
    db.close();
  }
}

function readTrustDb(dbPath) {
  const db = new DatabaseSync(dbPath);
  try {
    const row = db.prepare('SELECT value FROM ItemTable WHERE key = ?').get('content.trust.model.key');
    return row ? JSON.parse(row.value) : null;
  } finally {
    db.close();
  }
}

function runBash(snippet, args, env = process.env) {
  return spawnSync('bash', ['--norc', '-euo', 'pipefail', '-c', snippet, '_', ...args], {
    encoding: 'utf8',
    env,
  });
}

test('read_ssh_alias_hostname and remove_ssh_alias clean only toolbelt-managed entries', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-ssh-rm-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const sshDir = join(temp, '.ssh');
  const configDir = join(sshDir, 'config.d');
  mkdirSync(configDir, { recursive: true, mode: 0o700 });

  const managed = join(configDir, 'demo-worker.conf');
  writeFileSync(
    managed,
    '# Managed by toolbelt setup-worker.sh\nHost demo-worker\n  HostName demo-worker.tailnet.ts.net\n  User worker\n',
    { mode: 0o600 },
  );
  const readRes = runBash('source "$1"; read_ssh_alias_hostname "$2" "$3"', [sshHelper, 'demo-worker', sshDir]);
  assert.equal(readRes.status, 0, readRes.stderr);
  assert.equal(readRes.stdout.trim(), 'demo-worker.tailnet.ts.net');

  const rmRes = runBash('source "$1"; remove_ssh_alias "$2" "$3"', [sshHelper, 'demo-worker', sshDir]);
  assert.equal(rmRes.status, 0, rmRes.stderr);
  assert.equal(rmRes.stdout.trim(), managed);
  assert.equal(existsSync(managed), false);

  // missing file is a quiet no-op
  const missingRes = runBash('source "$1"; remove_ssh_alias "$2" "$3"', [sshHelper, 'demo-worker', sshDir]);
  assert.equal(missingRes.status, 0, missingRes.stderr);
  assert.equal(missingRes.stdout, '');
  assert.equal(missingRes.stderr, '');

  // unmanaged file and symlink are left intact with a warning
  const custom = join(configDir, 'custom-worker.conf');
  writeFileSync(custom, 'Host custom-worker\n  HostName custom.example.com\n', { mode: 0o600 });
  const customRes = runBash('source "$1"; remove_ssh_alias "$2" "$3"', [sshHelper, 'custom-worker', sshDir]);
  assert.equal(customRes.status, 0);
  assert.match(customRes.stderr, /skipping unmanaged/);
  assert.equal(existsSync(custom), true);

  const linkTarget = join(temp, 'target.conf');
  writeFileSync(linkTarget, '# Managed by toolbelt setup-worker.sh\n');
  const linked = join(configDir, 'link-worker.conf');
  symlinkSync(linkTarget, linked);
  const linkRes = runBash('source "$1"; remove_ssh_alias "$2" "$3"', [sshHelper, 'link-worker', sshDir]);
  assert.equal(linkRes.status, 0);
  assert.match(linkRes.stderr, /skipping non-regular/);
  assert.equal(existsSync(linked), true);
});

test('remove_known_hosts removes plain and hashed worker entries without leaving .old backups', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-kh-rm-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const sshDir = join(temp, '.ssh');
  mkdirSync(sshDir, { mode: 0o700 });
  const knownHosts = join(sshDir, 'known_hosts');

  writeFileSync(
    knownHosts,
    `demo-worker.tailnet.ts.net ${demoKey}\nother-worker.tailnet.ts.net ${otherKey}\n`,
    { mode: 0o600 },
  );
  const plainRes = runBash('source "$1"; remove_known_hosts "$2" "$3"', [sshHelper, 'demo-worker.tailnet.ts.net', sshDir]);
  assert.equal(plainRes.status, 0, plainRes.stderr);
  assert.equal(plainRes.stdout.trim(), knownHosts);
  assert.equal(readFileSync(knownHosts, 'utf8'), `other-worker.tailnet.ts.net ${otherKey}\n`);
  assert.deepEqual(readdirSync(sshDir), ['known_hosts']);

  // hashed known_hosts entry
  writeFileSync(
    knownHosts,
    `demo-worker.tailnet.ts.net ${demoKey}\nother-worker.tailnet.ts.net ${otherKey}\n`,
    { mode: 0o600 },
  );
  execFileSync('ssh-keygen', ['-H', '-f', knownHosts], { stdio: 'pipe' });
  rmSync(`${knownHosts}.old`, { force: true });
  const hashedRes = runBash('source "$1"; remove_known_hosts "$2" "$3"', [sshHelper, 'demo-worker.tailnet.ts.net', sshDir]);
  assert.equal(hashedRes.status, 0, hashedRes.stderr);
  assert.equal(hashedRes.stdout.trim(), knownHosts);
  const lookupDemo = spawnSync('ssh-keygen', ['-F', 'demo-worker.tailnet.ts.net', '-f', knownHosts], { encoding: 'utf8' });
  assert.equal(lookupDemo.status, 1);
  const lookupOther = spawnSync('ssh-keygen', ['-F', 'other-worker.tailnet.ts.net', '-f', knownHosts], { encoding: 'utf8' });
  assert.equal(lookupOther.status, 0);
  assert.deepEqual(readdirSync(sshDir), ['known_hosts']);
});

test('remove_vscode_trusted_folders removes only the target worker host in both python3 and node paths', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-vsc-rm-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const entries = [
    { uri: { $mid: 1, path: '/demo', scheme: 'vscode-remote', authority: 'ssh-remote+demo-worker' }, trusted: true },
    { uri: { $mid: 1, path: '/demo.worktrees', scheme: 'vscode-remote', authority: 'ssh-remote+demo-worker' }, trusted: true },
    { uri: { $mid: 1, path: '/other', scheme: 'vscode-remote', authority: 'ssh-remote+other-worker' }, trusted: true },
    { uri: { $mid: 1, path: '/home/user/repo', scheme: 'file' }, trusted: true },
  ];

  // python3 path
  const pyDb = join(temp, 'py/state.vscdb');
  createTrustDb(pyDb, entries);
  const pyRes = runBash('source "$1"; remove_vscode_trusted_folders "$2" "$3"', [vscHelper, 'demo-worker', pyDb]);
  assert.equal(pyRes.status, 0, pyRes.stderr);
  assert.equal(pyRes.stdout.trim(), pyDb);
  assert.deepEqual(
    readTrustDb(pyDb).uriTrustInfo.map(e => `${e.uri.scheme}:${e.uri.authority ?? ''}:${e.uri.path}`),
    ['vscode-remote:ssh-remote+other-worker:/other', 'file::/home/user/repo'],
  );

  // node fallback when python3 is unavailable
  const nodeDb = join(temp, 'node/state.vscdb');
  createTrustDb(nodeDb, entries);
  const binDir = join(temp, 'node-only-bin');
  mkdirSync(binDir, { recursive: true });
  symlinkSync(process.execPath, join(binDir, 'node'));
  for (const cmd of ['bash', 'uname']) {
    const resolved = spawnSync('which', [cmd], { encoding: 'utf8' }).stdout.trim();
    if (resolved) symlinkSync(resolved, join(binDir, cmd));
  }
  const nodeRes = runBash('source "$1"; remove_vscode_trusted_folders "$2" "$3"', [vscHelper, 'demo-worker', nodeDb], {
    HOME: temp,
    PATH: binDir,
  });
  assert.equal(nodeRes.status, 0, nodeRes.stderr);
  assert.equal(nodeRes.stdout.trim(), nodeDb);
  assert.deepEqual(
    readTrustDb(nodeDb).uriTrustInfo.map(e => `${e.uri.scheme}:${e.uri.authority ?? ''}:${e.uri.path}`),
    ['vscode-remote:ssh-remote+other-worker:/other', 'file::/home/user/repo'],
  );

  // missing state.vscdb is a quiet no-op
  const missingRes = runBash('source "$1"; remove_vscode_trusted_folders "$2" "$3"', [vscHelper, 'demo-worker', join(temp, 'absent.vscdb')]);
  assert.equal(missingRes.status, 0, missingRes.stderr);
  assert.equal(missingRes.stdout, '');
});

test('delete-worker cleans workstation SSH config, known_hosts, VS Code trust, local T3 links and worker T3 sessions', t => {
  const home = mkdtempSync(join(tmpdir(), 'toolbelt-del-clean-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));

  const sshDir = join(home, '.ssh');
  const configDir = join(sshDir, 'config.d');
  mkdirSync(configDir, { recursive: true, mode: 0o700 });
  const sshConf = join(configDir, 'demo-worker.conf');
  writeFileSync(
    sshConf,
    '# Managed by toolbelt setup-worker.sh\nHost demo-worker\n  HostName demo-worker.tailnet.ts.net\n  User worker\n',
    { mode: 0o600 },
  );
  const knownHosts = join(sshDir, 'known_hosts');
  writeFileSync(
    knownHosts,
    `demo-worker.tailnet.ts.net ${demoKey}\nother-worker.tailnet.ts.net ${otherKey}\n`,
    { mode: 0o600 },
  );

  const stateDb = join(home, '.config/Code/User/globalStorage/state.vscdb');
  createTrustDb(stateDb, [
    { uri: { $mid: 1, path: '/demo', scheme: 'vscode-remote', authority: 'ssh-remote+demo-worker' }, trusted: true },
    { uri: { $mid: 1, path: '/other', scheme: 'vscode-remote', authority: 'ssh-remote+other-worker' }, trusted: true },
  ]);

  // workstation T3 environment links + worker T3 sessions
  mkdirSync(join(home, '.t3/userdata'), { recursive: true });
  mkdirSync(join(home, 'worker-home/.t3/userdata'), { recursive: true });
  const t3Log = join(home, 't3.log');
  const fakeT3 = join(home, 't3');
  writeFileSync(fakeT3, `#!/bin/bash
set -eu
echo "$*" >> ${JSON.stringify(t3Log)}
if [[ "$1 $2" == "environment list" ]]; then
  printf '[{"environmentId":"env-demo","label":"demo-worker","urls":["https://demo-worker.tailnet.ts.net"]},{"environmentId":"env-other","label":"other-worker","urls":["https://other-worker.tailnet.ts.net"]}]\\n'
elif [[ "$1 $2" == "environment unlink" ]]; then
  exit 0
elif [[ "$1 $2 $3" == "auth session list" ]]; then
  printf '[{"sessionId":"sess-1"},{"sessionId":"sess-2"}]\\n'
elif [[ "$1 $2 $3" == "auth session revoke" ]]; then
  exit 0
else
  exit 1
fi
`, { mode: 0o755 });

  writeFileSync(join(home, 'ssh'), `#!/bin/bash
set -eu
[[ $1 == hub ]]
shift
exec bash -c "$*"
`, { mode: 0o755 });

  writeFileSync(join(home, 'incus'), `#!/bin/bash
set -eu
case "$1" in
  list)
    printf '[{"name":"demo-worker","type":"container","status":"Running","profiles":["worker"],"config":{"volatile.uuid":"uuid-1","user.toolbelt.data":"demo-data"},"expanded_devices":{"data":{"type":"disk","pool":"default","source":"demo-data","path":"/home"}}}]' ;;
  exec)
    while [[ $1 != -- ]]; do shift; done
    shift
    export HOME=${JSON.stringify(join(home, 'worker-home'))}
    export TOOLBELT_WORKER_T3_BIN=${JSON.stringify(fakeT3)}
    exec "$@" ;;
  stop|delete)
    exit 0 ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });

  const result = spawnSync(
    deleteScript,
    ['demo', '--host', 'hub', '--confirm', 'demo-worker', '--no-deploy-key', '--no-ai-memory', '--no-tailscale'],
    {
      cwd: home,
      encoding: 'utf8',
      env: { HOME: home, PATH: `${home}:${process.env.PATH}` },
    },
  );

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stderr.match(/\[\d+\/\d+\]/g), ['[1/4]', '[2/4]', '[3/4]', '[4/4]']);
  assert.equal(existsSync(sshConf), false);
  assert.equal(readFileSync(knownHosts, 'utf8'), `other-worker.tailnet.ts.net ${otherKey}\n`);
  assert.deepEqual(
    readTrustDb(stateDb).uriTrustInfo.map(e => e.uri.authority),
    ['ssh-remote+other-worker'],
  );
  const t3Calls = readFileSync(t3Log, 'utf8').trim().split('\n');
  assert.ok(t3Calls.some(line => line.includes('auth session revoke') && line.includes('sess-1')));
  assert.ok(t3Calls.some(line => line.includes('auth session revoke') && line.includes('sess-2')));
  assert.ok(t3Calls.some(line => line.includes('environment unlink') && line.includes('env-demo')));
  assert.ok(!t3Calls.some(line => line.includes('env-other')));
  assert.match(result.stdout, /T3 Desktop: remove demo-worker manually/);
});

test('delete-worker leaves workstation entries untouched if container deletion fails', t => {
  const home = mkdtempSync(join(tmpdir(), 'toolbelt-del-fail-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));

  const sshDir = join(home, '.ssh');
  const configDir = join(sshDir, 'config.d');
  mkdirSync(configDir, { recursive: true, mode: 0o700 });
  const sshConf = join(configDir, 'demo-worker.conf');
  writeFileSync(sshConf, '# Managed by toolbelt setup-worker.sh\nHost demo-worker\n  HostName demo-worker.tailnet.ts.net\n');
  const knownHosts = join(sshDir, 'known_hosts');
  writeFileSync(knownHosts, `demo-worker.tailnet.ts.net ${demoKey}\n`);
  const stateDb = join(home, '.config/Code/User/globalStorage/state.vscdb');
  createTrustDb(stateDb, [
    { uri: { $mid: 1, path: '/demo', scheme: 'vscode-remote', authority: 'ssh-remote+demo-worker' }, trusted: true },
  ]);

  writeFileSync(join(home, 'ssh'), '#!/bin/bash\nexit 1\n', { mode: 0o755 });
  const result = spawnSync(
    deleteScript,
    ['demo', '--host', 'hub', '--confirm', 'demo-worker', '--no-deploy-key', '--no-ai-memory', '--no-tailscale'],
    {
      cwd: home,
      encoding: 'utf8',
      env: { HOME: home, PATH: `${home}:${process.env.PATH}` },
    },
  );
  assert.notEqual(result.status, 0);
  assert.equal(existsSync(sshConf), true);
  assert.equal(readFileSync(knownHosts, 'utf8'), `demo-worker.tailnet.ts.net ${demoKey}\n`);
  assert.equal(readTrustDb(stateDb).uriTrustInfo.length, 1);
});
