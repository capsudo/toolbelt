import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../nix/worker-codesync.sh', import.meta.url));

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'worker-codesync-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const workspace = join(home, 'demo');
  const local = join(workspace, 'codesync');
  const remote = join(home, 'cloud/codesync/demo');
  const state = join(home, '.local/state/worker-codesync');
  const env = { PATH: process.env.PATH, HOME: home };
  mkdirSync(remote, { recursive: true });
  mkdirSync(workspace);
  const git = (...args) => execFileSync('git', args, { cwd: workspace, env, encoding: 'utf8' });
  git('init', '-q');
  mkdirSync(join(home, '.config/git'), { recursive: true });
  writeFileSync(join(home, '.config/git/ignore'), '/codesync\n');
  const config = '[pcloud]\ntype = alias\nremote = ' + join(home, 'cloud') + '\n';
  const run = (mode, root = workspace) => spawnSync('bash', mode === 'run' ? [script, mode] : [script, mode, root], {
    cwd: home, env, encoding: 'utf8', input: mode === 'setup' ? config : '',
  });
  return { home, local, remote, state, git, run };
}

test('missing ignore rule stops provisioning without changing repository exclusions', t => {
  const { home, state, run } = fixture(t);
  rmSync(join(home, '.config/git/ignore'));
  const exclude = join(home, 'demo/.git/info/exclude');
  writeFileSync(exclude, '/private\n');
  for (const mode of ['prepare', 'setup']) {
    const result = run(mode);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /git does not ignore codesync/);
    assert.equal(readFileSync(exclude, 'utf8'), '/private\n');
    assert.equal(existsSync(join(state, 'rclone.conf')), false);
  }
});

test('prepare accepts globally ignored codesync and rejects symlinks and tracked files', t => {
  const { home, local, git, run } = fixture(t);
  const other = join(home, 'other');
  symlinkSync(join(home, 'demo'), other);
  assert.notEqual(run('prepare', other).status, 0);
  symlinkSync(home, local);
  assert.notEqual(run('prepare').status, 0);
  rmSync(local);
  const prepared = run('prepare');
  assert.equal(prepared.status, 0, prepared.stderr);
  writeFileSync(join(local, 'notes'), 'private');
  assert.equal(git('status', '--porcelain'), '');
  git('add', '-f', 'codesync');
  assert.notEqual(run('prepare').status, 0);
});

const hasRclone = spawnSync('rclone', ['version']).status === 0;
test('real bisync backs up, merges, verifies, cleans up and refuses to reinitialize after failure', { skip: !hasRclone }, t => {
  const { local, remote, state, run } = fixture(t);
  mkdirSync(local);
  writeFileSync(join(local, 'notes'), 'local');
  writeFileSync(join(remote, 'plan'), 'remote');
  const setup = run('setup');
  assert.equal(setup.status, 0, setup.stderr);
  assert.equal(statSync(join(state, 'rclone.conf')).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(join(state, 'initial/local')), ['notes']);
  assert.deepEqual(readdirSync(join(state, 'initial/pcloud')), ['plan']);
  for (const folder of [local, remote]) {
    assert.deepEqual(readdirSync(folder).sort(), ['RCLONE_TEST', 'notes', 'plan']);
    assert.equal(readFileSync(join(folder, 'plan'), 'utf8'), 'remote');
    assert.equal(readFileSync(join(folder, 'notes'), 'utf8'), 'local');
  }

  writeFileSync(join(remote, 'second'), 'added');
  const next = run('run');
  assert.equal(next.status, 0, next.stderr);
  assert.equal(readFileSync(join(local, 'second'), 'utf8'), 'added');
  rmSync(join(remote, 'RCLONE_TEST'));
  assert.notEqual(run('run').status, 0);
  assert.notEqual(run('setup').status, 0);
  assert.equal(existsSync(join(remote, 'RCLONE_TEST')), false);
  assert.deepEqual(readdirSync(join(state, 'initial/pcloud')), ['plan']);
});

test('a new empty project can sync, reprovision and preserve conflicting edits', { skip: !hasRclone }, t => {
  const { local, remote, git, run } = fixture(t);
  for (let attempt = 0; attempt < 2; attempt++) {
    const setup = run('setup');
    assert.equal(setup.status, 0, setup.stderr);
    assert.deepEqual(readdirSync(remote), ['RCLONE_TEST']);
  }
  writeFileSync(join(local, 'notes'), 'original');
  assert.equal(run('run').status, 0);
  writeFileSync(join(local, 'notes'), 'worker');
  writeFileSync(join(remote, 'notes'), 'cloud');
  const sync = run('run');
  assert.equal(sync.status, 0, sync.stderr);
  for (const folder of [local, remote]) {
    const files = readdirSync(folder).filter(name => name.startsWith('notes'));
    assert.deepEqual(files.map(name => readFileSync(join(folder, name), 'utf8')).sort(), ['cloud', 'worker']);
  }
  assert.equal(git('status', '--porcelain'), '');
});

test('interrupted initial backup is not overwritten on retry', t => {
  const { state, run } = fixture(t);
  mkdirSync(join(state, 'initial'), { recursive: true });
  const result = run('setup');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /incomplete first sync/);
  assert.equal(existsSync(join(state, 'verified')), false);
});
