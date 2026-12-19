import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const cli = join(repo, 'ai-memory/scripts/create-workstation-marker.sh');
const marker = '.ai-memory.toml';
const custom = 'workspace = "private"\nproject = "existing"\n';

function fixture(t, name = 'toolbelt-setup') {
  const home = mkdtempSync(join(tmpdir(), 'local project '));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const main = join(home, 'code', name);
  mkdirSync(main, { recursive: true });
  const env = { HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' };
  const init = (...args) => execFileSync('bash', [cli, ...args], { cwd: main, env, encoding: 'utf8' });
  return { home, main, env, init };
}

test('workstation skill verifies the current T3 project before invoking the standalone CLI', () => {
  const skill = readFileSync(join(repo, 'skills/create-ai-memory-marker.md'), 'utf8');
  assert.match(skill, /^name: create-ai-memory-marker$/m);
  assert.match(skill, /^metadata:\n  setup: workstation$/m);
  const checks = skill.split('toolbelt-memory-init')[0];
  assert.match(checks, /t3_thread_list.*currentThreadId.*projectId/);
  assert.match(checks, /t3_project_read.*workspaceRoot/);
  assert.match(checks, /No project/);
  assert.match(checks, /scratch/);
  assert.match(checks, /git worktree list --porcelain/);
  assert.match(checks, /stop without writing/i);
  assert.match(skill, /toolbelt-memory-init "\$project_dir"/);
  assert.doesNotMatch(skill, /t3 project add/i);
});

test('worker kit includes the shared marker writer', () => {
  const artifacts = JSON.parse(readFileSync(join(repo, 'skills/artifacts.json')));
  assert.ok(artifacts['create-worker'].some(item => item.src === 'ai-memory/scripts/create-marker.sh'
    && item.dest === item.src));
});

for (const [folder, project] of [['vps-setup', 'vps'], ['foo-setup-setup', 'foo-setup'], ['My.Repo_2', 'My.Repo_2']]) {
  test(`non-git ${folder} uses default/${project} and keeps the full worktree parent name`, t => {
    const { main, init } = fixture(t, folder);
    init();
    init(main);
    assert.equal(readFileSync(join(main, marker), 'utf8'), `workspace = "default"\nproject = "${project}"\n`);
    assert.ok(lstatSync(`${main}.worktrees`).isDirectory());
  });
}

test('an explicit name overrides folder inference, but never overrides an existing marker', t => {
  const { main, init } = fixture(t);
  init(main, 'other-setup');
  init(main, 'different');
  assert.equal(readFileSync(join(main, marker), 'utf8'), 'workspace = "default"\nproject = "other-setup"\n');
});

test('reject a bare repository instead of treating it as a non-git folder', t => {
  const { main, env } = fixture(t);
  execFileSync('git', ['init', '-q', '--bare', main], { env });
  const result = spawnSync('bash', [cli, main], { env, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.equal(existsSync(join(main, marker)), false);
});

test('preserve existing custom markers, inherited markers and broken symlinks', t => {
  const { main, home, init } = fixture(t);
  const ancestor = join(home, 'code', marker);
  writeFileSync(ancestor, custom);
  init();
  assert.equal(existsSync(join(main, marker)), false);
  assert.equal(readFileSync(ancestor, 'utf8'), custom);
  rmSync(ancestor);
  symlinkSync('missing', join(main, marker));
  init();
  assert.ok(lstatSync(join(main, marker)).isSymbolicLink());
  rmSync(join(main, marker));
  writeFileSync(join(main, marker), custom);
  init();
  assert.equal(readFileSync(join(main, marker), 'utf8'), custom);
});

test('reject invalid derived names and missing paths without writing a marker', t => {
  const { main, home, env } = fixture(t, 'bad"name');
  for (const path of [main, join(home, 'missing')]) {
    const result = spawnSync('bash', [cli, path], { env, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.equal(existsSync(join(path, marker)), false);
    assert.equal(existsSync(`${path}.worktrees`), false);
  }
});

test('derive from the main checkout even when invoked inside an existing linked worktree', t => {
  const { main, env, init } = fixture(t);
  const git = (...args) => execFileSync('git', args, { cwd: main, env });
  git('init', '-q');
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'initial', '--allow-empty');
  const linked = `${main}.worktrees/feature`;
  git('worktree', 'add', '-q', '--detach', linked);
  const sub = join(linked, 'src');
  mkdirSync(sub);
  init(sub);
  assert.equal(readFileSync(join(main, marker), 'utf8'), 'workspace = "default"\nproject = "toolbelt"\n');
  assert.equal(realpathSync(join(linked, marker)), join(main, marker));
  assert.equal(existsSync(join(sub, marker)), false);
  assert.equal(existsSync(`${linked}.worktrees`), false);
  rmSync(join(linked, marker));
  writeFileSync(join(linked, marker), custom);
  init(sub);
  assert.equal(readFileSync(join(linked, marker), 'utf8'), custom);
});
