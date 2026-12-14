import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

test('create-worker skill instructs workstation incus provisioning without codespaces or machine names', () => {
  const skill = readFileSync(join(repoRoot, 'skills/create-worker/SKILL.md'), 'utf8');
  assert.match(skill, /^name: create-worker$/m);
  assert.match(skill, /worker\/build-template\.sh/);
  assert.match(skill, /scripts\/provision-worker\.sh/);
  assert.match(skill, /worker\/AGENT-SETUP\.md/);
  assert.match(skill, /known_hosts/);
  assert.match(skill, /does not apply or verify tailnet ACLs/);
  assert.match(skill, /--repo/);
  assert.match(skill, /private key stays in the worker/);
  assert.match(skill, /--no-deploy-key/);
  assert.match(skill, /tag:worker/);
  assert.doesNotMatch(skill, /gh codespace|pcloud:codesync|netcup/i);
});

test('create-worker skill remains readable through a Home Manager skill symlink', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-skill-link-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const installed = join(temp, 'create-worker');
  symlinkSync(join(repoRoot, 'skills/create-worker'), installed);
  assert.match(readFileSync(join(installed, 'SKILL.md'), 'utf8'), /^name: create-worker$/m);

  const plan = execFileSync('bash', [
    join(installed, 'scripts/provision-worker.sh'),
    'nax-settings',
    '--host', 'hub-host',
    '--print-plan',
  ], { encoding: 'utf8' });
  assert.match(plan, /^container=nax-settings-worker$/m);
  assert.match(plan, /^host=hub-host$/m);
  assert.match(plan, /^image=toolbelt-worker$/m);
  assert.match(plan, /^profiles=worker$/m);

  const repoPlan = execFileSync('bash', [
    join(installed, 'scripts/provision-worker.sh'),
    '--repo', 'capsudo/nax-settings',
    '--host', 'hub-host',
    '--print-plan',
  ], { encoding: 'utf8' });
  assert.match(repoPlan, /^container=nax-settings-worker$/m);
  assert.match(repoPlan, /^repo=git@github\.com:capsudo\/nax-settings\.git$/m);
  assert.match(repoPlan, /^github_deploy_key=capsudo\/nax-settings$/m);
});
