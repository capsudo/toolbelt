import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the image pins single-user Nix and installs the Home Manager CLI for UID 1000', () => {
  const dockerfile = read('../Dockerfile');
  assert.match(dockerfile, /ARG NIX_VERSION=2\.36\.0/);
  assert.match(dockerfile, /ARG NIX_SHA256=c4d1aed088f62aa729823cffa3269e880de6ce6102fecb8909f2821eedb2f2eb/);
  assert.match(dockerfile, /ARG HOME_MANAGER_REF=release-26\.05/);
  assert.match(dockerfile, /xz-utils/);
  assert.match(dockerfile, /sha256sum --check --strict/);
  assert.match(dockerfile, /"\$install_script" --no-daemon --no-channel-add --no-modify-profile/);
  assert.match(dockerfile, /'experimental-features = nix-command flakes' 'sandbox = false' 'build-users-group =' > \/etc\/nix\/nix\.conf/);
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

test('startup seeds the Home Manager flake without overwriting its lock file', () => {
  const script = read('../start-services.sh');
  const code = script.split('\n').filter(line => !line.trimStart().startsWith('#')).join('\n');
  assert.match(code, /install -d -m 0700 -o 1000 -g 1000 \/data\/home\/\.config \/data\/home\/\.config\/home-manager/);
  assert.match(code, /install -m 0600 -o 1000 -g 1000 \/opt\/cloud-agent\/hm\/flake\.nix \/data\/home\/\.config\/home-manager\/flake\.nix/);
  assert.doesNotMatch(code, /flake\.lock/);
});

test('the Home Manager flake exposes the cloud-agent configuration for the node user without toolbelt', () => {
  const flake = read('../hm/flake.nix');
  assert.match(flake, /github:NixOS\/nixpkgs\/nixos-26\.05/);
  assert.match(flake, /github:nix-community\/home-manager\/release-26\.05/);
  assert.match(flake, /homeConfigurations\.cloud-agent = home-manager\.lib\.homeManagerConfiguration/);
  assert.match(flake, /home\.username = "node";/);
  assert.match(flake, /home\.homeDirectory = "\/data\/home";/);
  assert.match(flake, /home\.stateVersion = "26\.05";/);
  assert.match(flake, /programs\.home-manager\.enable = true;/);
  assert.doesNotMatch(flake, /toolbelt/);
});
