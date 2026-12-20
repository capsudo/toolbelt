import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const workerRoot = join(repoRoot, 'worker');
const artifacts = JSON.parse(readFileSync(join(repoRoot, 'skills/artifacts.json'), 'utf8'));

function printPlan(script, args) {
  const env = { ...process.env };
  delete env.SSH_CONFIG;
  return execFileSync(script, [...args, '--host', 'hub-host', '--print-plan'], {
    cwd: tmpdir(),
    encoding: 'utf8',
    env,
  });
}

test('create-worker skill instructs workstation incus provisioning without codespaces or machine names', () => {
  const skill = readFileSync(join(repoRoot, 'skills/create-worker.md'), 'utf8');
  assert.match(skill, /^name: create-worker$/m);
  assert.match(skill, /worker\/build-template\.sh/);
  assert.match(skill, /scripts\/provision-worker\.sh/);
  assert.match(skill, /docs\/hub\.md/);
  assert.match(skill, /known_hosts/);
  assert.match(skill, /does not apply or verify tailnet ACLs/);
  assert.match(skill, /--repo/);
  assert.ok(skill.includes('/PROJECT/.ai-memory.toml'));
  assert.match(skill, /workspace `default`.*project `PROJECT`/);
  assert.match(skill, /ai-memory client token \(API\).*account `cap`/);
  assert.ok(skill.includes('~/.local/share/ai-memory/auth-token'));
  assert.ok(artifacts['create-worker'].some(item => item.dest === 'scripts/worker-memory.py'));
  assert.ok(skill.includes('scripts/provision-worker.sh PROJECT --repo OWNER/REPO --host <hub-host>'));
  assert.match(skill, /private key stays in the worker/);
  assert.match(skill, /--no-deploy-key/);
  assert.match(skill, /^4\. .*enroll .*`tag:worker` and `tag:ai-memory-client`/m);
  assert.ok(skill.includes('http://worker:49374/healthz'));
  assert.ok(skill.includes('tag:ai-memory-server'));
  assert.doesNotMatch(skill, /gh codespace|pcloud:codesync|netcup/i);
});

test('create-worker step numbers match the progress messages in provision-worker.sh', () => {
  const skill = readFileSync(join(repoRoot, 'skills/create-worker.md'), 'utf8');
  const script = readFileSync(join(workerRoot, 'provision-worker.sh'), 'utf8');
  const steps = skill.split('### Steps performed')[1].split('###')[0];
  const numbers = [...steps.matchAll(/^(\d+)\. /gm)].map(match => Number(match[1]));
  const messages = script.match(/^print_provision_step /gm);
  assert.deepEqual(numbers, messages.map((_, index) => index + 1));

  assert.match(steps, /Register .* in `T3`\.[\s\S]*\.ai-memory\.toml/);
  const substeps = ['7.a', '7.b', '7.c', '7.d', '7.e'];
  assert.deepEqual([...steps.matchAll(/^   - \*\*(7\.[a-z])\*\*/gm)].map(match => match[1]), substeps);
  assert.deepEqual([...script.matchAll(/^ *# step (7\.[a-z]):/gm)].map(match => match[1]), substeps);
});

test('the skills module installs create-worker artifacts from skills/artifacts.json when selected', () => {
  const skill = readFileSync(join(repoRoot, 'skills/create-worker.md'), 'utf8');
  assert.match(skill, /^metadata:\n  setup: workstation$/m);

  const createWorkerArtifacts = artifacts['create-worker'];
  assert.ok(Array.isArray(createWorkerArtifacts) && createWorkerArtifacts.length > 0);
  for (const item of createWorkerArtifacts) {
    assert.ok(existsSync(join(repoRoot, item.src)), `missing artifact source: ${item.src}`);
  }
  const entryScript = createWorkerArtifacts.find(item => item.dest === 'scripts/provision-worker.sh');
  assert.equal(entryScript?.mode, '755');

  const module = readFileSync(join(repoRoot, 'skills/module.nix'), 'utf8');
  assert.match(module, /builtins\.fromJSON \(builtins\.readFile \.\/artifacts\.json\)/);
  assert.match(module, /lib\.concatMapStrings installSkillArtifacts skillNames/);
  assert.doesNotMatch(module, /create-worker/);
});

test('built create-worker skill runs through a Home Manager skill symlink', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-skill-link-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const built = join(temp, 'built', 'create-worker');
  mkdirSync(built, { recursive: true });
  copyFileSync(join(repoRoot, 'skills/create-worker.md'), join(built, 'SKILL.md'));
  for (const item of artifacts['create-worker']) {
    const dest = join(built, item.dest);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(repoRoot, item.src), dest);
    chmodSync(dest, Number.parseInt(item.mode ?? '644', 8));
  }

  const installed = join(temp, 'create-worker');
  symlinkSync(built, installed);
  assert.match(readFileSync(join(installed, 'SKILL.md'), 'utf8'), /^name: create-worker$/m);

  const script = join(installed, 'scripts/provision-worker.sh');
  const plan = printPlan(script, ['nax-settings']);
  assert.match(plan, /^container=nax-settings-worker$/m);
  assert.match(plan, /^host=hub-host$/m);
  assert.match(plan, /^image=toolbelt-worker$/m);
  assert.match(plan, /^profiles=worker$/m);

  const dockerPlan = printPlan(script, ['nax-settings', '--docker']);
  assert.match(dockerPlan, /^image=toolbelt-worker-docker$/m);
  assert.match(dockerPlan, /^profiles=worker,worker-docker$/m);

  const repoPlan = printPlan(script, ['--repo', 'capsudo/nax-settings']);
  assert.match(repoPlan, /^container=nax-settings-worker$/m);
  assert.match(repoPlan, /^repo=git@github\.com:capsudo\/nax-settings\.git$/m);
  assert.match(repoPlan, /^github_deploy_key=capsudo\/nax-settings$/m);
});

test('provision-worker.sh runs directly from the repository', () => {
  const plan = printPlan(join(workerRoot, 'provision-worker.sh'), ['nax-settings']);
  assert.match(plan, /^container=nax-settings-worker$/m);
  assert.match(plan, /^host=hub-host$/m);
  assert.match(plan, /^image=toolbelt-worker$/m);
  assert.match(plan, /^profiles=worker$/m);
});
