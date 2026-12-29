import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');

test('delete-worker requires confirmation and distinguishes deletion from external cleanup', () => {
  const skill = read('skills/delete-worker.md');
  assert.ok(skill.includes('<project>-data'));
  assert.match(skill, /^name: delete-worker$/m);
  assert.match(skill, /^metadata:\n  setup: workstation$/m);
  assert.match(skill, /scripts\/delete-worker\.sh .*--print-plan/);
  assert.match(skill, /--confirm <project>-worker/);
  assert.match(skill, /uncommitted/);
  assert.match(skill, /--no-ai-memory/);
  for (const item of ['--no-deploy-key', 'public key', 'gh', 'Machines', 'known_hosts', 'T3 Desktop', 'tailscale-certs', 'pcloud:codesync/<project>']) {
    assert.ok(skill.includes(item), item);
  }
  assert.ok(read('instructions/workstation/delete-worker.md').includes('~/.agents/skills/delete-worker/SKILL.md'));
  assert.ok(read('docs/worker.md').includes('../skills/delete-worker.md'));
  assert.ok(read('docs/skills.md').includes('../skills/delete-worker.md'));
});

test('delete-worker step numbers match the script comments and progress messages', () => {
  const steps = read('skills/delete-worker.md').split('### Steps performed')[1].split('## ')[0];
  const numbers = [...steps.matchAll(/^(\d+)\. /gm)].map(match => Number(match[1]));
  const script = read('worker/delete-worker.sh');
  const messages = [...script.matchAll(/^# step (\d+)\/(\d+): .*\nprint_delete_step /gm)];
  assert.deepEqual(messages.map(match => Number(match[1])), numbers);
  assert.ok(messages.every(match => Number(match[2]) === numbers.length));
  assert.match(steps, /^1\. .*\n   - \*\*1\.a\*\* .*UUID.*\n   - \*\*1\.b\*\* .*public key.*<sup>\[1\]<\/sup>\n   - \*\*1\.c\*\* .*node ID/m);
  assert.match(steps, /^2\. .*<sup>\[1\]<\/sup>.*\n3\. .*\n4\. .*\n\n\[1\] .*--no-deploy-key.*step 3/m);
});

test('installed skill previews offline and rejects missing or mismatched confirmation before SSH', t => {
  const home = mkdtempSync(join(tmpdir(), 'delete-worker-skill-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const installed = join(home, 'delete-worker');
  const artifacts = JSON.parse(read('skills/artifacts.json'))['delete-worker'];
  assert.ok(artifacts?.length);
  for (const item of artifacts) {
    const path = join(home, 'built', item.dest);
    mkdirSync(dirname(path), { recursive: true });
    copyFileSync(join(root, item.src), path);
    chmodSync(path, Number.parseInt(item.mode ?? '644', 8));
  }
  symlinkSync(join(home, 'built'), installed);
  const script = join(installed, 'scripts/delete-worker.sh');
  assert.equal(readFileSync(join(installed, 'scripts/worker-memory.py'), 'utf8'), read('worker/worker-memory.py'));
  writeFileSync(join(home, 'ssh'), '#!/bin/sh\ntouch "$HOME/contacted"\nexit 1\n', { mode: 0o755 });
  const run = (...args) => spawnSync(script, args, {
    cwd: home, encoding: 'utf8', env: { HOME: home, PATH: `${home}:${process.env.PATH}`, HUB_HOST: 'hub' },
  });
  const plan = run('demo', '--print-plan');
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(plan.stderr, '');
  assert.match(plan.stdout, /^host=hub$/m);
  assert.match(plan.stdout, /^container=demo-worker$/m);
  assert.match(plan.stdout, /^keep_if_attached=default\/demo-data$/m);
  assert.match(plan.stdout, /^revoke_deploy_key=true$/m);
  assert.match(run('demo', '--print-plan', '--no-deploy-key').stdout, /^revoke_deploy_key=false$/m);
  for (const args of [[], ['demo'], ['demo', '--confirm', 'other-worker'], ['demo', 'other'],
    ['demo;id', '--print-plan'], ['--host', '-V', 'demo', '--print-plan'], ['demo', '--confirm']]) {
    assert.notEqual(run(...args).status, 0, args.join(' '));
  }
  assert.equal(existsSync(join(home, 'contacted')), false);
});
