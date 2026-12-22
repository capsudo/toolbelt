{ nixpkgs, home-manager }:
let
  toolbelt = (import ../../flake.nix).outputs { inherit nixpkgs; };
  # nixpkgs must be nixos-26.11 or newer for t3code, pi-coding-agent and antigravity-cli
  pkgs = import nixpkgs {
    system = "x86_64-linux";
    config.allowUnfreePredicate = pkg: nixpkgs.lib.getName pkg == "antigravity-cli";
  };
  worker = ((import ../../ai-memory/hm/flake.nix).outputs { inherit nixpkgs home-manager toolbelt; }).homeConfigurations.worker.config;
  workerT3Servers = builtins.filter (pkg: pkgs.lib.getName pkg == "t3code-unwrapped") worker.home.packages;
  workerT3Settings = builtins.fromJSON worker.home.file.".config/toolbelt/t3-settings.json".text;
  shared = builtins.fromJSON (builtins.readFile ../../t3/settings.json);
in
assert workerT3Settings == shared.models // {
  inherit (shared) defaultRuntimeModeByProvider;
  providerInstances = {
    antigravity = {
      driver = "antigravity";
      displayName = "Antigravity";
      enabled = true;
      config.binaryPath = "/data/home/.nix-profile/bin/agy";
    };
    pi.config.binaryPath = "/data/home/.nix-profile/bin/pi";
  };
};
assert builtins.length workerT3Servers == 1;
assert builtins.elem ../../packages/t3code-provider-permissions.patch (builtins.head workerT3Servers).patches;
assert (builtins.head workerT3Servers).version == "0.1.15";
assert !worker.programs.t3code.enable;
assert builtins.elem pkgs.pi-coding-agent worker.home.packages;
assert builtins.elem pkgs.antigravity-cli worker.home.packages;
workerT3Settings
