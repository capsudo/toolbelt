import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyT3Settings, defaultSettings } from '../nix/apply-t3-settings.mjs';

const workerRoot = fileURLToPath(new URL('..', import.meta.url));
const provisionScriptPath = join(workerRoot, 'setup-worker.sh');
const read = relativePath => readFileSync(join(workerRoot, relativePath), 'utf8');

test('worker incus profile enforces isolated UID/GID, quotas, TUN, and bridge isolation without host mounts', () => {
  const profile = JSON.parse(read('profiles/worker.json'));
  assert.equal(profile.config['security.idmap.isolated'], 'true');
  assert.equal(profile.config['limits.cpu'], '2');
  assert.equal(profile.config['limits.memory'], '1536MiB');
  assert.equal(profile.config['limits.processes'], '2000');
  assert.equal(profile.config['security.nesting'], 'true');

  assert.deepEqual(Object.keys(profile.devices).sort(), ['eth0', 'root', 'tun']);
  assert.equal(profile.devices.root.pool, 'default');
  assert.equal(profile.devices.root.size, '15GiB');
  assert.equal(profile.devices.root.source, undefined);
  assert.equal(profile.devices.eth0.network, 'incusbr0');
  assert.equal(profile.devices.eth0['security.port_isolation'], 'true');
  assert.equal(profile.devices.eth0['security.mac_filtering'], 'true');
  assert.equal(profile.devices.eth0['security.ipv4_filtering'], 'true');
  assert.equal(profile.devices.eth0['security.ipv6_filtering'], 'true');
  assert.equal(profile.devices.tun.path, '/dev/net/tun');
  assert.equal(profile.devices.tun.type, 'unix-char');
});

test('worker-docker add-on enables nested docker and syscall intercepts without extra devices', () => {
  const profile = JSON.parse(read('profiles/worker-docker.json'));
  assert.equal(profile.config['security.nesting'], 'true');
  assert.equal(profile.config['security.syscalls.intercept.mknod'], 'true');
  assert.equal(profile.config['security.syscalls.intercept.setxattr'], 'true');
  assert.deepEqual(profile.devices, {});
});

test('tailscale ACLs allow workstation SSH/HTTPS to workers and worker access only to ai-memory', () => {
  const policyText = read('config/tailscale-policy.example.json').replace(/^\s*\/\/.*$/gm, '');
  const policy = JSON.parse(policyText);
  assert.deepEqual(policy.tagOwners['tag:hub'], ['autogroup:admin']);
  assert.deepEqual(policy.tagOwners['tag:worker'], ['autogroup:admin']);
  assert.deepEqual(policy.tagOwners['tag:ai-memory-client'], ['autogroup:admin']);
  assert.deepEqual(policy.tagOwners['tag:ai-memory-server'], ['autogroup:admin']);
  assert.deepEqual(policy.grants, [
    { src: ['tag:workstation'], dst: ['tag:hub'], ip: ['tcp:22'] },
    { src: ['tag:ai-memory-client'], dst: ['tag:ai-memory-server'], ip: ['tcp:49374'] },
    { src: ['tag:hub'], dst: ['tag:ai-memory-server'], ip: ['tcp:49374'] },
    { src: ['tag:workstation'], dst: ['tag:worker'], ip: ['tcp:22', 'tcp:443'] },
  ]);
});

test('worker nix flake splits NixOS system services and Home Manager config cleanly', () => {
  const flake = read('nix/flake.nix');
  const nixos = read('nix/nixos.nix');
  const hm = read('nix/hm.nix');
  const dockerModule = read('nix/docker.nix');

  assert.match(flake, /https:\/\/cache\.numtide\.com/);
  assert.match(flake, /niks3\.numtide\.com-1:DTx8wZduET09hRmMtKdQDxNNthLQETkc\/yaX7M4qK0g=/);
  assert.match(flake, /llm-agents\.url = "github:numtide\/llm-agents\.nix\/74eb504725e496cc94f6b8d9092ec09bda4a009e";/);
  assert.match(flake, /toolbelt\.inputs\.nixpkgs\.follows = "nixpkgs";/);
  assert.match(flake, /extraSpecialArgs = \{ inherit toolbelt llm-agents; \};/);
  assert.match(flake, /virtualisation\/lxc-container\.nix/);
  assert.match(flake, /home-manager\.nixosModules\.home-manager/);
  assert.match(flake, /\.\/nixos\.nix/);
  assert.match(flake, /users\.worker = import \.\/hm\.nix;/);
  assert.match(flake, /worker = mkSystem \[ \];/);
  assert.match(flake, /worker-docker = mkSystem \[ \.\/docker\.nix \];/);

  assert.match(nixos, /hostName = "";/);
  assert.match(nixos, /https:\/\/cache\.numtide\.com/);
  assert.match(nixos, /niks3\.numtide\.com-1:DTx8wZduET09hRmMtKdQDxNNthLQETkc\/yaX7M4qK0g=/);
  assert.match(nixos, /registry\.worker-config\.to = \{/);
  assert.match(nixos, /owner = "capsudo";/);
  assert.match(nixos, /repo = "toolbelt";/);
  assert.match(nixos, /dir = "worker\/nix";/);
  assert.match(nixos, /services\.tailscale = \{/);
  assert.match(nixos, /services\.openssh = \{/);
  assert.match(nixos, /HostKeyAlgorithms = "ssh-mldsa44-ed25519";/);
  assert.match(nixos, /hostKeys = \[\s*\{\s*type = "mldsa44-ed25519";\s*path = "\/etc\/ssh\/ssh_host_mldsa44_ed25519_key";\s*\}\s*\];/);
  assert.match(nixos, /programs\.nix-ld\.enable = true;/);
  assert.match(nixos, /systemd\.services\.toolbelt-pending-update = \{/);
  assert.match(nixos, /ConditionPathExists = "\/var\/lib\/toolbelt\/pending-update";/);
  assert.match(nixos, /interfaces\.tailscale0\.allowedTCPPorts = \[ 22 443 \];/);
  assert.doesNotMatch(nixos, /\/home\/worker\/workspace/);
  assert.doesNotMatch(nixos, /home-manager|toolbelt-pi|t3-server/);

  assert.match(hm, /imports = \[[^\]]*toolbelt\.git\b/);
  const gitSettings = hm.match(/programs\.toolbelt-git = \{([^}]+)\};/)?.[1] ?? '';
  assert.match(gitSettings, /globalGitignored\.enable = true;/);
  assert.match(gitSettings, /symlinksInWorktree\.enable = true;/);

  assert.doesNotMatch(hm, /clientTokenFile|AI_MEMORY_AUTH_TOKEN/);
  assert.ok(hm.includes('aiMemoryServerUrl = lib.mkDefault "http://memory:49374";'));
  assert.match(hm, /toolbelt\.packages\.\$\{pkgs\.stdenv\.hostPlatform\.system\}\.t3code\.unwrapped/);
  assert.match(hm, /llm-agents\.packages\.\$\{pkgs\.stdenv\.hostPlatform\.system\}\.pi/);
  assert.doesNotMatch(hm, /pkgs\.pi-coding-agent/);
  assert.match(hm, /pkgs\.antigravity-cli/);
  assert.match(hm, /enableCodespaceBridge = false;/);
  assert.match(hm, /apply-t3-settings\.mjs/);
  assert.match(hm, /WorkingDirectory = "\/home\/worker";/);
  assert.match(hm, /t3 serve --host 127\.0\.0\.1 --port 3773 --base-dir \/home\/worker\/\.t3 --no-browser --lan/);

  assert.match(dockerModule, /virtualisation\.docker\.enable = true;/);
});

test('worker applies provider permission defaults without replacing project or custom defaults', t => {
  const dir = mkdtempSync(join(tmpdir(), 'toolbelt-permissions-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { models, defaultRuntimeModeByProvider } = JSON.parse(readFileSync(new URL('../../t3/settings.json', import.meta.url)));
  const managed = join(dir, 'managed.json');
  const saved = join(dir, 'settings.json');
  const projectSettingsOverrides = { demo: { defaultRuntimeMode: 'approval-required' } };
  writeFileSync(managed, JSON.stringify({ ...models, defaultRuntimeModeByProvider }));
  writeFileSync(saved, JSON.stringify({
    defaultRuntimeMode: 'auto-accept-edits',
    projectSettingsOverrides,
    defaultRuntimeModeByProvider: { other: 'approval-required', codex: 'full-access' },
  }));

  applyT3Settings(saved, managed);
  const result = JSON.parse(readFileSync(saved));
  assert.deepEqual(result.defaultRuntimeModeByProvider, {
    pi: 'full-access', antigravity: 'auto', codex: 'auto', other: 'approval-required',
  });
  assert.equal(result.defaultRuntimeMode, 'auto-accept-edits');
  assert.deepEqual(result.projectSettingsOverrides, projectSettingsOverrides);
});

test('applyT3Settings merges managed launchers and preserves unmanaged saved settings', t => {
  const temp = mkdtempSync(join(tmpdir(), 'toolbelt-worker-t3-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));

  const settingsPath = join(temp, 'userdata', 'settings.json');
  const managedPath = join(temp, 'managed.json');
  writeFileSync(managedPath, JSON.stringify({
    ...JSON.parse(readFileSync(new URL('../../t3/settings.json', import.meta.url))).models,
    providerInstances: {
      codex: { driver: 'codex', enabled: true, config: { binaryPath: '/etc/profiles/per-user/worker/bin/codex' } },
      antigravity: { driver: 'antigravity', enabled: true, config: { binaryPath: '/etc/profiles/per-user/worker/bin/agy' } },
      pi: { config: { binaryPath: '/etc/profiles/per-user/worker/bin/pi' } },
    },
  }));

  applyT3Settings(settingsPath, managedPath, defaultSettings());
  const first = JSON.parse(readFileSync(settingsPath, 'utf8'));
  assert.equal(first.continueThreadsAfterServerUpdate, false);
  assert.deepEqual(first.defaultModelSelection, {
    instanceId: 'codex',
    model: 'gpt-6.3-astra',
    options: [{ id: 'reasoningEffort', value: 'high' }],
  });
  assert.deepEqual(first.favorites.slice(0, 4), [
    { provider: 'codex', model: 'gpt-6.3-astra' },
    { provider: 'antigravity', model: 'gemini-4-neon' },
    { provider: 'pi', model: 'default' },
    { provider: 'pi', model: 'openai/gpt-6.2-sol' },
  ]);
  assert.deepEqual(first.providerModelPreferences.pi.modelOrder.slice(0, 2), ['openai/gpt-6.3-astra', 'openai/gpt-6.2-sol']);
  assert.equal(first.providerInstances.codex.enabled, true);
  assert.equal(first.providerInstances.pi.enabled, true);
  assert.equal(first.providerInstances.pi.config.binaryPath, '/etc/profiles/per-user/worker/bin/pi');
  assert.equal(first.providerInstances.antigravity.config.binaryPath, '/etc/profiles/per-user/worker/bin/agy');

  writeFileSync(settingsPath, JSON.stringify({ ...first, theme: 'dark' }));
  applyT3Settings(settingsPath, managedPath, defaultSettings());
  const second = JSON.parse(readFileSync(settingsPath, 'utf8'));
  assert.equal(second.theme, 'dark');
});

test('worker and template quotas require positive sizes with supported units', () => {
  const template = join(workerRoot, 'build-template.sh');
  const args = ['--host', 'hub-host', '--print-plan'];
  for (const [script, flag] of [[template, '--root-quota'], [provisionScriptPath, '--root-quota'], [provisionScriptPath, '--data-quota']]) {
    const plan = [script, ...args];
    if (script === provisionScriptPath) {
      plan.push('demo');
    }
    for (const value of [[], [''], ['0GiB'], ['-1MiB'], ['15'], ['5GB;true']]) {
      assert.throws(() => execFileSync('bash', [...plan, flag, ...value], { stdio: 'pipe' }), /missing value|invalid --/);
    }
  }
  const build = execFileSync('bash', [template, ...args, '--root-quota', '24GiB'], { encoding: 'utf8' });
  assert.match(build, /^root_quota=24GiB$/m);
  assert.doesNotMatch(build, /data_quota/);
});

test('setup-worker.sh and build-template.sh require --host, validate arguments, and pass auth keys safely', () => {
  const cleanEnv = { ...process.env };
  delete cleanEnv.HUB_HOST;

  assert.throws(() => execFileSync('bash', [provisionScriptPath, 'demo', '--print-plan'], { stdio: 'pipe', env: cleanEnv }));
  assert.throws(() => execFileSync('bash', [join(workerRoot, 'build-template.sh'), '--print-plan'], { stdio: 'pipe', env: cleanEnv }));

  const dockerPlan = execFileSync('bash', [
    provisionScriptPath,
    'demo-app',
    '--host', 'hub-host',
    '--docker',
    '--cpu', '1',
    '--memory', '1024MiB',
    '--root-quota', '20GiB',
    '--data-quota', '32GiB',
    '--print-plan',
  ], { encoding: 'utf8', env: cleanEnv });

  assert.match(dockerPlan, /^container=demo-app-worker$/m);
  assert.match(dockerPlan, /^host=hub-host$/m);
  assert.match(dockerPlan, /^image=worker-template-docker$/m);
  assert.match(dockerPlan, /^profiles=worker,worker-docker$/m);
  assert.match(dockerPlan, /^cpu=1$/m);
  assert.match(dockerPlan, /^memory=1024MiB$/m);
  assert.match(dockerPlan, /^root_quota=20GiB$/m);
  assert.match(dockerPlan, /^data_quota=32GiB$/m);
  assert.match(dockerPlan, /^sync_harness_auth=true$/m);
  assert.match(dockerPlan, /^setup_ai_memory_token=true$/m);
  assert.match(dockerPlan, /^setup_codesync=true$/m);
  assert.match(dockerPlan, /^cache_tailscale_certs=true$/m);
  assert.match(dockerPlan, /^project_dir=\/demo-app$/m);
  assert.match(dockerPlan, /^worktrees_dir=\/demo-app\.worktrees$/m);
  assert.match(dockerPlan, /^write_ssh_config=true$/m);
  assert.match(dockerPlan, /^write_vscode_trust=true$/m);
  assert.match(dockerPlan, /^open_ade=false$/m);
  assert.match(dockerPlan, /^open_ide=false$/m);
  assert.match(dockerPlan, /^repo=none$/m);

  const noAuthPlan = execFileSync('bash', [
    provisionScriptPath,
    'demo-app',
    '--host', 'hub-host',
    '--no-harness-auth-sync', '--no-ai-memory', '--no-codesync',
    '--print-plan',
  ], { encoding: 'utf8', env: cleanEnv });
  assert.match(noAuthPlan, /^root_quota=profile$/m);
  assert.match(noAuthPlan, /^data_quota=15GiB \(new volumes only\)$/m);
  assert.match(noAuthPlan, /^sync_harness_auth=false$/m);
  assert.match(noAuthPlan, /^setup_ai_memory_token=false$/m);
  assert.match(noAuthPlan, /^setup_codesync=false$/m);

  assert.throws(() => execFileSync('bash', [provisionScriptPath, 'Bad_Name', '--host', 'hub-host', '--print-plan'], { stdio: 'pipe', env: cleanEnv }));
  assert.throws(() => execFileSync('bash', [provisionScriptPath, 'demo', '--host', 'hub-host', '--memory', 'bad', '--print-plan'], { stdio: 'pipe', env: cleanEnv }));

  const templatePlan = execFileSync('bash', [join(workerRoot, 'build-template.sh'), '--host', 'hub-host', '--docker', '--print-plan'], { encoding: 'utf8', env: cleanEnv });
  assert.match(templatePlan, /^host=hub-host$/m);
  assert.match(templatePlan, /^flake_target=worker-docker$/m);
  assert.match(templatePlan, /^image_alias=worker-template-docker$/m);

  const provisionScript = readFileSync(provisionScriptPath, 'utf8');
  const incusHelper = read('worker-incus.sh');
  const tailscaleHelper = read('worker-tailscale.sh');
  const t3Helper = read('worker-t3.sh');

  assert.match(provisionScript, /default_authkey_file="\$\{HOME\}\/\.config\/toolbelt\/worker-tailscale-authkey"/);
  assert.match(provisionScript, /worker-incus\.sh/);
  assert.match(provisionScript, /worker-tailscale\.sh/);
  assert.match(provisionScript, /worker-t3\.sh/);
  assert.match(provisionScript, /worker-vscode-trust\.sh/);
  assert.match(provisionScript, /add_vscode_trusted_folders/);
  assert.match(provisionScript, /launch_desktop_app code --folder-uri "\$vscode_folder_uri"/);
  assert.match(provisionScript, /launch_desktop_app xdg-open "\$desktop_pair_url"/);
  assert.doesNotMatch(provisionScript, /xdg-open "\$pairing_url"/);
  assert.match(provisionScript, /worker-ssh-config\.sh/);
  assert.match(provisionScript, /write_ssh_alias/);
  assert.match(provisionScript, /restore_tailscale_certs/);
  assert.match(provisionScript, /backup_tailscale_certs/);
  assert.match(provisionScript, /ssh -n /);
  assert.doesNotMatch(provisionScript, /\/home\/worker\/workspace/);

  assert.match(incusHelper, /incus profile create \${profile_name} <\/dev\/null/);
  assert.match(incusHelper, /ssh-add -L/);
  assert.doesNotMatch(incusHelper, /\/home\/worker\/workspace/);

  assert.match(tailscaleHelper, /--authkey=file:\/run\/tailscale-authkey/);
  assert.match(tailscaleHelper, /trap .*rm -f \/run\/tailscale-authkey.* EXIT/);
  assert.match(tailscaleHelper, /--advertise-tags=tag:worker,tag:ai-memory-client\s/);
  assert.match(tailscaleHelper, /tailscale serve --bg --https=443 http:\/\/127\.0\.0\.1:3773/);
  assert.match(tailscaleHelper, /https:\/\/\$\{tailscale_fqdn\}\/\.well-known\/t3\/environment/);

  assert.match(t3Helper, /PRETTY_HOSTNAME=\$\{container_name\}/);
  assert.match(t3Helper, /\/etc\/machine-info/);
  assert.match(t3Helper, /systemctl --user restart t3-server\.service/);
  assert.doesNotMatch(t3Helper, /statev2\.sqlite/);
  assert.match(t3Helper, /t3 project add/);
  assert.match(t3Helper, /--title '\$\{project_name\}'/);
  assert.match(t3Helper, /'\$\{project_dir\}'/);
  assert.match(t3Helper, /t3 auth pairing create/);
  assert.match(t3Helper, /\.pairUrl /);
  assert.match(t3Helper, /jq -sRr @uri/);
  assert.match(t3Helper, /t3code:\/\/pair\?pairingUrl=/);
  assert.doesNotMatch(t3Helper, /\/home\/worker\/workspace/);

  const buildScript = read('build-template.sh');
  assert.match(buildScript, /ssh -n /);
  assert.match(buildScript, /incus profile create \${profile_name} <\/dev\/null/);
  assert.match(buildScript, /mkdir -p \/tmp\/worker-nix && tar -C \/tmp\/worker-nix -xf - --no-same-owner/);
  assert.match(buildScript, /limits\.memory\.enforce=soft/);
  assert.match(buildScript, /--accept-flake-config/);
  assert.match(buildScript, /--option max-jobs 1/);
  assert.match(buildScript, /--option cores 1/);
  assert.match(buildScript, /rm -rf \/tmp\/worker-nix \/var\/lib\/tailscale\/\* \/etc\/ssh\/ssh_host_\* \/home\/worker\/\.ssh\/authorized_keys \/home\/worker\/\.t3\/\*/);

  assert.throws(() => execFileSync('bash', [join(workerRoot, 'build-template.sh'), '--host', 'hub-host', '--ssh-config', '/nonexistent/ssh-config', '--print-plan'], { stdio: 'pipe', env: cleanEnv }));
  assert.throws(() => execFileSync('bash', [provisionScriptPath, 'demo', '--host', 'hub-host', '--ssh-config', '/nonexistent/ssh-config', '--print-plan'], { stdio: 'pipe', env: cleanEnv }));
});
