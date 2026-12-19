import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the image pins single-user Nix and installs the Home Manager CLI for UID 1000', () => {
  const dockerfile = read('../Dockerfile');
  assert.match(dockerfile, /ARG NIX_VERSION=2\.36\.0/);
  assert.match(dockerfile, /ARG NIX_SHA256=c4d1aed088f62aa729823cffa3269e880de6ce6102fecb8909f2821eedb2f2eb/);
  assert.match(dockerfile, /ARG HOME_MANAGER_REF=release-26\.11/);
  assert.match(dockerfile, /xz-utils/);
  assert.match(dockerfile, /sha256sum --check --strict/);
  assert.match(dockerfile, /"\$install_script" --no-daemon --no-channel-add --no-modify-profile/);
  assert.match(dockerfile.replace(/\\\n[ \t]*/g, ''), /'experimental-features = nix-command flakes' 'sandbox = false' 'build-users-group ='/);
  assert.match(dockerfile, /ln -sfn "\$nix_profile_target" \/nix\/var\/nix\/profiles\/default/);
  assert.match(dockerfile, /ln -sfn \/nix\/var\/nix\/profiles\/default \/nix\/var\/nix\/gcroots\/default-profile/);
  assert.match(dockerfile, /--profile \/nix\/var\/nix\/profiles\/home-manager-cli "github:nix-community\/home-manager\/\$\{HOME_MANAGER_REF\}#home-manager"/);
  assert.match(dockerfile, /usermod -d \/data\/home node/);
  assert.match(dockerfile, /\/nix\/var\/nix\/profiles\/home-manager-cli\/bin\/home-manager --version/);
  assert.match(dockerfile, /USER=node/);
  assert.match(dockerfile, /NIX_SSL_CERT_FILE=\/etc\/ssl\/certs\/ca-certificates\.crt/);
  assert.match(dockerfile, /PATH=\/data\/home\/\.local\/state\/nix\/profiles\/home-manager\/home-path\/bin:\/data\/home\/\.nix-profile\/bin:\/nix\/var\/nix\/profiles\/home-manager-cli\/bin:\/nix\/var\/nix\/profiles\/default\/bin:/);
  assert.match(dockerfile, /COPY hm\/flake\.nix hm\/flake\.nix/);
});

test('Nix uses a private build directory owned by UID 1000', () => {
  const dockerfile = read('../Dockerfile');
  assert.match(dockerfile, /install -d -m 0700 -o 1000 -g 1000 \/nix\/build-tmp/);
  assert.match(dockerfile, /chmod g-s \/nix\/build-tmp/);
  assert.match(dockerfile, /'build-dir = \/nix\/build-tmp' > \/etc\/nix\/nix\.conf/);
});

test('startup seeds the Home Manager flake without overwriting its lock file', () => {
  const script = read('../start-services.sh');
  const code = script.split('\n').filter(line => !line.trimStart().startsWith('#')).join('\n');
  assert.match(code, /install -d -m 0700 -o 1000 -g 1000 \/data\/home\/\.config \/data\/home\/\.config\/home-manager/);
  assert.match(code, /install -m 0600 -o 1000 -g 1000 \/opt\/worker\/hm\/flake\.nix \/data\/home\/\.config\/home-manager\/flake\.nix/);
  assert.doesNotMatch(code, /flake\.lock/);
});

test('the Home Manager flake exposes the worker configuration for the node user with toolbelt-pi', () => {
  const flake = read('../hm/flake.nix');
  assert.match(flake, /github:NixOS\/nixpkgs\/nixos-26\.11/);
  assert.match(flake, /github:nix-community\/home-manager\/release-26\.11/);
  assert.match(flake, /homeConfigurations\.worker = home-manager\.lib\.homeManagerConfiguration/);
  assert.match(read('../runtime.mjs'), /home-manager#worker/);
  assert.match(flake, /home\.username = "node";/);
  assert.match(flake, /home\.homeDirectory = "\/data\/home";/);
  assert.match(flake, /home\.stateVersion = "26\.05";/);
  assert.match(flake, /programs\.home-manager\.enable = true;/);
  assert.match(flake, /toolbelt\.url = "github:capsudo\/toolbelt\/master";/);
  assert.match(flake, /outputs = \{ nixpkgs, home-manager, toolbelt, \.\.\. \}:/);
  assert.match(flake, /modules = \[\n\s+toolbelt\.pi\n\s+toolbelt\.rules\n\s+toolbelt\.instructions\n/);
  assert.match(flake, /programs\.toolbelt-rules\.enable = true;/);
  assert.match(flake, /programs\.toolbelt-instructions = \{\n\s+enable = true;\n\s+setup = "worker";/);
  assert.match(flake, /\n\s+toolbelt\.skills\n/);
  assert.match(flake, /programs\.toolbelt-skills = \{\s+enable = true;\s+setup = "worker";\s+agentDir = "\/data\/pi";\s+\};/);
  assert.match(flake, /programs\.toolbelt-ruler\.targetDir = "\/data\/pi";/);
  assert.match(flake, /programs\.toolbelt-pi = \{\n\s+enable = true;\n\s+setup = "worker";\n\s+piDir = "\/data\/pi";\n\s+managePlugins = true;\n\s+modelDelegationInstructions = true;\n\s+aiMemoryServerUrl = "http:\/\/127\.0\.0\.1:49374";\n\s+\};/);
});

test('the toolbelt-pi module links plugins only inside the home directory and refuses to replace a non-symlink outside it', () => {
  const module = read('../../pi/module.nix');
  assert.match(module, /piDirInHome = lib\.hasPrefix "\$\{config\.home\.homeDirectory\}\/" cfg\.piDir;/);
  assert.match(module, /lib\.mkIf \(cfg\.managePlugins && piDirInHome\) \{/);
  assert.match(module, /home\.activation\.toolbeltPiPlugins = lib\.mkIf \(cfg\.managePlugins && !piDirInHome\)/);
  assert.match(module, /if \[ -e "\$plugins_target" \] && \[ ! -L "\$plugins_target" \]; then echo "programs\.toolbelt-pi: refusing to replace non-symlink \$plugins_target" >&2; exit 1; fi/);
  assert.match(module, /home\.activation\.toolbeltPi = lib\.mkIf cfg\.applyOnActivation \(lib\.hm\.dag\.entryAfter \(\[ "linkGeneration" \] \+\+ lib\.optional \(cfg\.managePlugins && !piDirInHome\) "toolbeltPiPlugins"\)/);
});

test('the worker flake selects the T3 server independently of the shared T3 settings', () => {
  const flake = read('../hm/flake.nix');
  assert.doesNotMatch(flake, /llm-agents|cache\.numtide\.com/);
  assert.match(flake, /config\.allowUnfreePredicate = pkg: nixpkgs\.lib\.getName pkg == "antigravity-cli";/);
  const t3Server = flake.match(/^ +(\w+) = pkgs\.callPackage "[^"\n]*\/t3code\/unwrapped\.nix"/m)?.[1];
  const packages = flake.match(/home\.packages = \[([^\]]*)\];/)?.[1];
  assert.ok(t3Server, 'expected a binding for the T3 server recipe');
  assert.ok(packages, 'expected a Home Manager package list');
  assert.match(packages, new RegExp(`^ +${t3Server}$`, 'm'));
  assert.match(packages, /^ +pkgs\.pi-coding-agent$/m);
  assert.match(packages, /^ +pkgs\.antigravity-cli$/m);
  assert.doesNotMatch(flake, /programs\.toolbelt-t3\.package|programs\.t3code\./);
});

test('the image does not install T3 or the agent binaries separately', () => {
  for (const path of ['../Dockerfile', '../start-services.sh', '../.dockerignore']) {
    assert.doesNotMatch(read(path), /(?:t3-server-package\.nix|profiles\/t3-server|ARG T3_(?:VERSION|SHA256)=|pingdotgg\/t3code\/releases)/);
  }
  const dockerfile = read('../Dockerfile');
  assert.doesNotMatch(dockerfile, /ARG PI_VERSION/);
  assert.doesNotMatch(dockerfile, /npm install/);
  assert.doesNotMatch(dockerfile, /pi --version/);
});

test('Home Manager model settings and agent paths are applied before the worker starts T3', () => {
  const flake = read('../hm/flake.nix');
  const runtime = read('../runtime.mjs');
  assert.match(flake, /\n\s+toolbelt\.t3\n/);
  assert.match(flake, /home\.file\."\.config\/toolbelt\/t3-settings\.json"\.text = builtins\.toJSON config\.programs\.toolbelt-t3\.settings;/);
  assert.match(read('../../t3/module.nix'), /pi\.config\.binaryPath = "\$\{config\.home\.profileDirectory\}\/bin\/pi";/);
  assert.match(runtime, /applyT3Settings\(settingsPath, '\/data\/home\/\.config\/toolbelt\/t3-settings\.json', defaultSettings\(\)\)/);
  assert.ok(runtime.indexOf('applyT3Settings(settingsPath') < runtime.indexOf("startService('t3'"));
  assert.match(read('../Dockerfile'), /^COPY .*\bt3-settings\.mjs\b/m);
  assert.match(read('../.dockerignore'), /^!t3-settings\.mjs$/m);
});
