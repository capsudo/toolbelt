import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const workerRoot = fileURLToPath(new URL('..', import.meta.url));
const helperPath = join(workerRoot, 'worker-ssh-config.sh');

function runWrite(hostAlias, hostName, sshDir) {
  return spawnSync('bash', [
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
    '# Managed by toolbelt provision-worker.sh\nHost toolbelt-worker\n  HostName toolbelt-worker.example.ts.net\n  User worker\n'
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

test('provision-worker.sh exposes --no-ssh-config in --print-plan', () => {
  const cleanEnv = { ...process.env };
  delete cleanEnv.HUB_HOST;

  const defaultPlan = execFileSync('bash', [
    join(workerRoot, 'provision-worker.sh'),
    'demo',
    '--host', 'hub-host',
    '--print-plan',
  ], { encoding: 'utf8', env: cleanEnv });
  assert.match(defaultPlan, /^write_ssh_config=true$/m);

  const disabledPlan = execFileSync('bash', [
    join(workerRoot, 'provision-worker.sh'),
    'demo',
    '--host', 'hub-host',
    '--no-ssh-config',
    '--print-plan',
  ], { encoding: 'utf8', env: cleanEnv });
  assert.match(disabledPlan, /^write_ssh_config=false$/m);
});
