import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

test('update-worker skill triggers hub-installed update-worker.sh over SSH without requiring a local checkout', () => {
  const skill = readFileSync(join(repoRoot, 'skills/update-worker/SKILL.md'), 'utf8');
  assert.match(skill, /^name: update-worker$/m);
  assert.match(skill, /ssh <hub-host> ~\/\.local\/bin\/update-worker\.sh/);
  assert.match(skill, /docs\/hub\.md/);
  assert.match(skill, /--skip-self-update/);
  assert.match(skill, /--worker/);
  assert.match(skill, /--no-profiles/);
  assert.match(skill, /--no-config/);
  assert.match(skill, /\/var\/lib\/toolbelt\/pending-update/);
  assert.match(skill, /toolbelt-pending-update\.service/);
  assert.doesNotMatch(skill, /gh codespace|pcloud:codesync|netcup/i);
});

test('workstation instructions delegate worker updates to the update-worker skill', () => {
  const instruction = readFileSync(join(repoRoot, 'instructions/workstation/update-worker.md'), 'utf8');
  assert.match(instruction, /~\/\.pi\/agent\/skills\/update-worker\/SKILL\.md/);
});

test('the skills module installs update-worker only for workstations without bundling extra scripts', () => {
  const module = readFileSync(join(repoRoot, 'skills/module.nix'), 'utf8');
  assert.match(module, /lib\.optionals \(cfg\.setup == "workstation"\) \[ "create-worker" "update-worker" \]/);
  assert.doesNotMatch(module, /\$out\/update-worker\/scripts/);
});
