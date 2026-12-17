import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const workerRoot = join(repoRoot, 'worker');
const scriptFiles = [
  'provision-worker.sh',
  'worker-repo.sh',
  'worker-tailscale-certs.sh',
  'worker-ssh-config.sh',
  'worker-vscode-trust.sh',
  'sync-worker-auth.sh',
  'refresh-antigravity-provider.mjs',
];
const profileFiles = ['worker.json', 'worker-docker.json'];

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
  const skill = readFileSync(join(repoRoot, 'skills/create-worker/SKILL.md'), 'utf8');
  assert.match(skill, /^name: create-worker$/m);
  assert.match(skill, /worker\/build-template\.sh/);
  assert.match(skill, /scripts\/provision-worker\.sh/);
  assert.match(skill, /docs\/hub\.md/);
  assert.match(skill, /known_hosts/);
  assert.match(skill, /does not apply or verify tailnet ACLs/);
  assert.match(skill, /--repo/);
  assert.match(skill, /private key stays in the worker/);
  assert.match(skill, /--no-deploy-key/);
  assert.match(skill, /tag:worker/);
  assert.doesNotMatch(skill, /gh codespace|pcloud:codesync|netcup/i);
});

test('the skills module installs the create-worker scripts and profiles only when create-worker is selected', () => {
  const skill = readFileSync(join(repoRoot, 'skills/create-worker/SKILL.md'), 'utf8');
  assert.match(skill, /^metadata:\n  setup: workstation$/m);

  const module = readFileSync(join(repoRoot, 'skills/module.nix'), 'utf8');
  const installCommands = module.match(/\$\{lib\.optionalString \(builtins\.elem "create-worker" skillNames\) ''([\s\S]*?)''\}/)?.[1];
  assert.ok(installCommands, 'missing create-worker build commands');

  for (const file of scriptFiles) {
    const mode = file === 'provision-worker.sh' ? '755' : '644';
    assert.ok(installCommands.includes(`install -Dm${mode} \${../worker/${file}} "$out/create-worker/scripts/${file}"`), file);
  }
  for (const file of profileFiles) {
    assert.ok(installCommands.includes(`install -Dm644 \${../worker/profiles/${file}} "$out/create-worker/profiles/${file}"`), file);
  }
});

test('built create-worker skill runs through a Home Manager skill symlink', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-skill-link-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const built = join(temp, 'built', 'create-worker');
  mkdirSync(join(built, 'scripts'), { recursive: true });
  mkdirSync(join(built, 'profiles'));
  copyFileSync(join(repoRoot, 'skills/create-worker/SKILL.md'), join(built, 'SKILL.md'));
  for (const file of scriptFiles) {
    copyFileSync(join(workerRoot, file), join(built, 'scripts', file));
  }
  chmodSync(join(built, 'scripts', 'provision-worker.sh'), 0o755);
  for (const file of profileFiles) {
    copyFileSync(join(workerRoot, 'profiles', file), join(built, 'profiles', file));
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
