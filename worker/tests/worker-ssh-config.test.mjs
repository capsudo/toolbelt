import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const scriptsDirectory = fileURLToPath(new URL('../../skills/create-worker/scripts/', import.meta.url));
const helperPath = join(scriptsDirectory, 'worker-ssh-config.sh');

function runWrite(hostAlias, hostName, sshDir) {
  return spawnSync('bash', [
    '--norc',
    '-euo',
    'pipefail',
    '-c',
    'source "$1"; write_worker_ssh_config "$2" "$3" "$4"',
    '_',
    helperPath,
    hostAlias,
    hostName,
    sshDir,
  ], { encoding: 'utf8' });
}

test('write_worker_ssh_config creates config.d entry and ~/.ssh/config Include when absent', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-ssh-cfg-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const sshDir = join(temp, '.ssh');

  const result = runWrite('toolbelt-worker', 'toolbelt-worker.example.ts.net', sshDir);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');

  const entryPath = join(sshDir, 'config.d', 'toolbelt-worker.conf');
  assert.equal(result.stdout.trim(), entryPath);
  assert.equal(statSync(entryPath).mode & 0o777, 0o600);
  assert.equal(
    readFileSync(entryPath, 'utf8'),
    '# Managed by toolbelt provision-worker.sh\nHost toolbelt-worker\n  HostName toolbelt-worker.example.ts.net\n  User worker\n  StrictHostKeyChecking yes\n'
  );
  assert.equal(readFileSync(join(sshDir, 'config'), 'utf8'), 'Include config.d/*.conf\n');
});

test('write_worker_ssh_config prepends Include once on writable config and updates existing worker entry', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-ssh-cfg-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const sshDir = join(temp, '.ssh');
  mkdirSync(sshDir, { mode: 0o700 });
  const mainConfig = join(sshDir, 'config');
  writeFileSync(mainConfig, 'Host *\n  ServerAliveInterval 5\n');

  const first = runWrite('demo-worker', 'demo-worker.old.ts.net', sshDir);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(
    readFileSync(mainConfig, 'utf8'),
    'Include config.d/*.conf\n\nHost *\n  ServerAliveInterval 5\n'
  );

  const second = runWrite('demo-worker', 'demo-worker.new.ts.net', sshDir);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(
    readFileSync(mainConfig, 'utf8'),
    'Include config.d/*.conf\n\nHost *\n  ServerAliveInterval 5\n'
  );
  assert.match(
    readFileSync(join(sshDir, 'config.d', 'demo-worker.conf'), 'utf8'),
    /HostName demo-worker\.new\.ts\.net/
  );
});

test('write_worker_ssh_config handles read-only symlinked ~/.ssh/config (Home Manager) cleanly', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-ssh-cfg-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const sshDir = join(temp, '.ssh');
  mkdirSync(sshDir, { mode: 0o700 });

  const nixStoreConfig = join(temp, 'hm_ssh_config');
  writeFileSync(nixStoreConfig, 'Host *\n  ControlMaster auto\n');
  chmodSync(nixStoreConfig, 0o444);
  symlinkSync(nixStoreConfig, join(sshDir, 'config'));

  const missingInclude = runWrite('toolbelt-worker', 'toolbelt-worker.example.ts.net', sshDir);
  assert.equal(missingInclude.status, 0);
  assert.match(missingInclude.stderr, /programs\.ssh\.includes/);
  assert.match(
    readFileSync(join(sshDir, 'config.d', 'toolbelt-worker.conf'), 'utf8'),
    /Host toolbelt-worker/
  );

  // no warning when the read-only Home Manager config already includes config.d/*.
  const nixStoreWithInclude = join(temp, 'hm_ssh_config_inc');
  writeFileSync(nixStoreWithInclude, 'Include config.d/*.conf\n\nHost *\n  ControlMaster auto\n');
  chmodSync(nixStoreWithInclude, 0o444);
  rmSync(join(sshDir, 'config'));
  symlinkSync(nixStoreWithInclude, join(sshDir, 'config'));

  const withInclude = runWrite('toolbelt-worker', 'toolbelt-worker.example.ts.net', sshDir);
  assert.equal(withInclude.status, 0);
  assert.equal(withInclude.stderr, '');
});

test('write_worker_ssh_config rejects invalid aliases or hostnames', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-ssh-cfg-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const sshDir = join(temp, '.ssh');

  assert.notEqual(runWrite('bad host', 'valid.ts.net', sshDir).status, 0);
  assert.notEqual(runWrite('valid-worker', 'bad\nhost', sshDir).status, 0);
});

const hostName = 'demo-worker.tailnet.ts.net';
const hostKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl';
const oldKey = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJm';

function runPin(t, startingContents) {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-known-hosts-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const sshDir = join(temp, '.ssh');
  const knownHosts = join(sshDir, 'known_hosts');
  if (startingContents !== undefined) {
    mkdirSync(sshDir, { mode: 0o700 });
    writeFileSync(knownHosts, startingContents, { mode: 0o600 });
  }
  const pin = (keys = `${hostKey} root@demo-worker`) => spawnSync('bash', [
    '--norc', '-euo', 'pipefail', '-c', 'source "$1"; write_worker_known_hosts "$2" "$3"',
    '_', helperPath, hostName, sshDir,
  ], { encoding: 'utf8', input: keys });
  return { knownHosts, pin };
}

test('write_worker_known_hosts creates a private file and pins the key by Tailscale hostname', t => {
  const { knownHosts, pin } = runPin(t);
  const result = pin();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(statSync(knownHosts).mode & 0o777, 0o600);
  const matches = execFileSync('ssh-keygen', ['-F', hostName, '-f', knownHosts], { encoding: 'utf8' });
  assert.ok(matches.split('\n').includes(`${hostName} ${hostKey}`));
});

test('write_worker_known_hosts preserves other hosts and does not add duplicate keys', t => {
  const unrelated = `other-worker.tailnet.ts.net ${oldKey}`;
  const { knownHosts, pin } = runPin(t, unrelated);
  const first = pin();
  assert.equal(first.status, 0, first.stderr);
  const after = readFileSync(knownHosts, 'utf8');
  assert.equal(after, `${unrelated}\n${hostName} ${hostKey}\n`);
  const second = pin();
  assert.equal(second.status, 0, second.stderr);
  assert.equal(readFileSync(knownHosts, 'utf8'), after);
});

test('write_worker_known_hosts adds missing keys when an existing key matches', t => {
  const saved = `${hostName} ${hostKey}\n`;
  const { knownHosts, pin } = runPin(t, saved);
  const fixture = join(knownHosts, '..', 'test-ecdsa-key');
  execFileSync('ssh-keygen', ['-q', '-t', 'ecdsa', '-N', '', '-f', fixture]);
  const extraPublicKey = readFileSync(`${fixture}.pub`, 'utf8');
  const extraKey = extraPublicKey.split(' ').slice(0, 2).join(' ');
  const result = pin(`${hostKey}\n${extraPublicKey}`);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(knownHosts, 'utf8'), `${saved}${hostName} ${extraKey}\n`);
});

test('write_worker_known_hosts rejects a changed key, including when the hostname is hashed', t => {
  const { knownHosts, pin } = runPin(t, `${hostName} ${oldKey}\n`);
  execFileSync('ssh-keygen', ['-H', '-f', knownHosts], { stdio: 'pipe' });
  const before = readFileSync(knownHosts, 'utf8');
  assert.match(before, /^\|1\|/);
  const result = pin();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /SSH host key mismatch for demo-worker\.tailnet\.ts\.net/);
  assert.equal(readFileSync(knownHosts, 'utf8'), before);
});

test('write_worker_known_hosts rejects a revoked worker key', t => {
  const revoked = `@revoked ${hostName} ${hostKey} revoked by admin\n`;
  const { knownHosts, pin } = runPin(t, revoked);
  const result = pin();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /SSH host key for demo-worker\.tailnet\.ts\.net is revoked/);
  assert.equal(readFileSync(knownHosts, 'utf8'), revoked);
});

test('write_worker_known_hosts does not write missing or invalid keys', t => {
  const { knownHosts, pin } = runPin(t);
  for (const input of ['', 'ssh-ed25519 AAAA', `${hostKey}\ninvalid data`]) {
    const result = pin(input);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /no SSH host keys|invalid SSH host key/);
    assert.equal(existsSync(knownHosts), false);
  }
});

test('provision-worker.sh exposes --no-ssh-config in --print-plan', () => {
  const cleanEnv = { ...process.env };
  delete cleanEnv.HUB_HOST;

  const defaultPlan = execFileSync('bash', [
    join(scriptsDirectory, 'provision-worker.sh'),
    'demo',
    '--host', 'hub-host',
    '--print-plan',
  ], { encoding: 'utf8', env: cleanEnv });
  assert.match(defaultPlan, /^write_ssh_config=true$/m);

  const disabledPlan = execFileSync('bash', [
    join(scriptsDirectory, 'provision-worker.sh'),
    'demo',
    '--host', 'hub-host',
    '--no-ssh-config',
    '--print-plan',
  ], { encoding: 'utf8', env: cleanEnv });
  assert.match(disabledPlan, /^write_ssh_config=false$/m);
});
