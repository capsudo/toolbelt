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
  assert.ok(skill.includes('<project>-worker'));
  assert.ok(skill.includes('<project>-data'));
  assert.ok(skill.includes('--root-quota'));
  assert.ok(skill.includes('--data-quota'));
  assert.match(skill, /^name: create-worker$/m);
  assert.match(skill, /worker\/build-template\.sh/);
  assert.match(skill, /scripts\/provision-worker\.sh/);
  assert.match(skill, /docs\/hub\.md/);
  assert.match(skill, /known_hosts/);
  assert.match(skill, /does not apply or verify tailnet ACLs/);
  assert.match(skill, /--repo/);
  assert.ok(skill.includes('/<project>/.ai-memory.toml'));
  assert.match(skill, /workspace `default`.*project `<project>`/);
  assert.match(skill, /ai-memory client token \(API\).*account `cap`/);
  assert.ok(skill.includes('~/.local/share/ai-memory/auth-token'));
  assert.ok(artifacts['create-worker'].some(item => item.dest === 'scripts/worker-memory.py'));
  assert.ok(skill.includes('scripts/provision-worker.sh <project> --repo OWNER/REPO --host <hub-host>'));
  assert.match(skill, /private key stays in the worker/);
  assert.match(skill, /--no-deploy-key/);
  assert.match(skill, /admin access.*before.*hub/i);
  assert.match(skill, /explicit approval.*--replace-read-only-key <id>/i);
  assert.match(skill, /^4\. .*enroll .*`tag:worker` and `tag:ai-memory-client`/m);
  assert.match(skill, /^   - \*\*7\.d\*\* .*http:\/\/worker:49374\/healthz.*ai-memory client token/m);
  assert.doesNotMatch(skill, /^4\. .*healthz/m);
  assert.ok(skill.includes('tag:ai-memory-server'));
  assert.ok(skill.includes('pcloud:codesync/<project>'));
  assert.ok(skill.includes('worker-pcloud.conf'));
  assert.match(skill, /never .*--resync/i);
  assert.doesNotMatch(skill, /gh codespace|netcup/i);
});

test('skip flags are in numbered notes below prerequisites and provisioning steps', () => {
  const skill = readFileSync(join(repoRoot, 'skills/create-worker.md'), 'utf8');
  const prerequisites = skill.split('## 1.')[1].split('### pCloud')[0];
  const steps = skill.split('### Steps performed')[1].split('### Attach')[0];

  function checkNote(section, item, flag) {
    const lines = section.split('\n');
    const line = lines.find(text => text.includes(item));
    assert.ok(line, item);
    assert.doesNotMatch(line, /--no-/);
    const notes = [...line.matchAll(/<sup>(\[\d+\])<\/sup>/g)].map(match => match[1]);
    assert.ok(lines.some(text => notes.some(note => text.startsWith(note + ' ')) && text.includes(flag)), flag);
  }

  checkNote(prerequisites, '| ai-memory', '--no-ai-memory');
  checkNote(prerequisites, '| pCloud', '--no-codesync');
  checkNote(steps, '1. Sync', '--no-sync-profiles');
  checkNote(steps, '4. Restore', '--no-cert-cache');
  checkNote(steps, '6. Sync', '--no-harness-auth-sync');
  assert.match(steps, /^6\. Sync .*codex/m);
  checkNote(steps, '**7.b**', '--no-deploy-key');
  checkNote(steps, '**7.b**', '[read-only deploy key](#failure-handling)');
  checkNote(steps, '**7.c**', 'without recloning');
  checkNote(steps, '**7.d**', '--no-ai-memory');
  checkNote(steps, '**7.g**', '--no-codesync');
  checkNote(steps, '8. Wait', '--no-cert-cache');
  checkNote(steps, '**9.b**', '--no-ssh-config');
  checkNote(steps, '**9.c**', '--no-ssh-config');
  checkNote(steps, '**9.d**', '--no-vscode-trust');
  assert.equal(steps.match(/--no-cert-cache/g)?.length, 1);
});

test('create-worker step numbers match the progress messages in provision-worker.sh', () => {
  const skill = readFileSync(join(repoRoot, 'skills/create-worker.md'), 'utf8');
  const script = readFileSync(join(workerRoot, 'provision-worker.sh'), 'utf8');
  const steps = skill.split('### Steps performed')[1].split('###')[0];
  const numbers = [...steps.matchAll(/^(\d+)\. /gm)].map(match => Number(match[1]));
  const messages = script.match(/^print_provision_step /gm);
  assert.deepEqual(numbers, messages.map((_, index) => index + 1));

  assert.match(steps, /Register .* in `T3`\.[\s\S]*\.ai-memory\.toml/);
  assert.match(steps, /^   - \*\*7\.a\*\* .*`user\.name`.*`user\.email`.*`~\/\.gitconfig`/m);
  const substeps = ['7.a', '7.b', '7.c', '7.d', '7.e', '7.f', '7.g'];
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
  assert.match(plan, /^data_volume=default\/nax-settings-data$/m);
  assert.match(plan, /^host=hub-host$/m);
  assert.match(plan, /^image=worker-template$/m);
  assert.match(plan, /^profiles=worker$/m);

  const dockerPlan = printPlan(script, ['nax-settings', '--docker']);
  assert.match(dockerPlan, /^image=worker-template-docker$/m);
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
  assert.match(plan, /^image=worker-template$/m);
  assert.match(plan, /^profiles=worker$/m);
});
