import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

test('update-workers skill triggers hub-installed update-workers.sh over SSH without requiring a local checkout', () => {
  const skill = readFileSync(join(repoRoot, 'skills/update-workers.md'), 'utf8');
  assert.match(skill, /^name: update-workers$/m);
  assert.match(skill, /python3 -I scripts\/worker-devices\.py update --host <hub-host>/);
  assert.match(skill, /docs\/hub\.md/);
  assert.match(skill, /--skip-self-update/);
  assert.match(skill, /--worker/);
  assert.match(skill, /--no-profiles/);
  assert.match(skill, /--no-config/);
  assert.match(skill, /\/var\/lib\/toolbelt\/pending-update/);
  assert.match(skill, /toolbelt-pending-update\.service/);
  assert.doesNotMatch(skill, /gh codespace|pcloud:codesync|netcup/i);
});

test('workstation instructions delegate worker updates to the update-workers skill', () => {
  const instruction = readFileSync(join(repoRoot, 'instructions/workstation/update-workers.md'), 'utf8');
  assert.match(instruction, /~\/\.pi\/agent\/skills\/update-workers\/SKILL\.md/);
});

test('the skills module discovers update-workers via frontmatter metadata.setup and bundles the workstation checks', () => {
  const skill = readFileSync(join(repoRoot, 'skills/update-workers.md'), 'utf8');
  assert.match(skill, /^metadata:\n  setup: workstation$/m);

  const module = readFileSync(join(repoRoot, 'skills/module.nix'), 'utf8');
  assert.match(module, /builtins\.readDir \.\/\./);
  assert.match(module, /readSkillSetup/);
  const artifacts = JSON.parse(readFileSync(join(repoRoot, 'skills/artifacts.json'), 'utf8'));
  for (const name of ['create-worker', 'update-workers', 'delete-worker']) {
    assert.ok(artifacts[name]?.some(item => item.dest === 'scripts/worker-devices.py'), name);
    const content = readFileSync(join(repoRoot, `skills/${name}.md`), 'utf8');
    assert.ok(content.includes('worker-tailscale-management.json'), name);
  }
});
