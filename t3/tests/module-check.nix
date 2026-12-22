{ nixpkgs, home-manager }:
let
  toolbelt = (import ../../flake.nix).outputs { inherit nixpkgs; };
  pkgs = import nixpkgs { system = "x86_64-linux"; };
  shared = builtins.fromJSON (builtins.readFile ../settings.json);
  evaluate = { enable ? false, extraModule ? { } }: (home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    modules = [
      toolbelt.t3
      {
        programs.t3code.enable = enable;
        home = {
          username = "fixture";
          homeDirectory = "/home/fixture";
          stateVersion = "26.05";
        };
      }
      extraModule
    ];
  }).config;
  workstation = evaluate { enable = false; };
  stockDesktop = evaluate { enable = true; };
  patchedDesktop = evaluate {
    enable = true;
    extraModule = { programs.t3code.package = toolbelt.packages.x86_64-linux.t3code; };
  };
  settings = workstation.programs.toolbelt-t3.settings;
  # keys that worker/t3-settings.mjs reads from the managed file and T3 keeps in its own settings.json
  expectedKeys = [ "defaultModelSelection" "defaultRuntimeModeByProvider" "favorites" "providerInstances" "providerModelPreferences" ];
in
# a nested "models" key would reach T3 and the worker runtime as an unknown top-level setting
assert builtins.attrNames settings == expectedKeys;
assert settings.defaultRuntimeModeByProvider == {
  pi = "full-access";
  antigravity = "auto";
  codex = "auto";
};
assert settings.defaultModelSelection == shared.models.defaultModelSelection;
assert settings.favorites == shared.models.favorites;
assert settings.providerModelPreferences == shared.models.providerModelPreferences;
assert settings.providerInstances.antigravity == {
  driver = "antigravity";
  displayName = "Antigravity";
  enabled = true;
  config.binaryPath = "/home/fixture/.nix-profile/bin/agy";
};
assert settings.providerInstances.pi.config.binaryPath == "/home/fixture/.nix-profile/bin/pi";
assert !(workstation.programs.toolbelt-t3 ? package);
assert !workstation.programs.t3code.enable;
assert workstation.programs.t3code.package == pkgs.t3code;
# toolbelt.t3 must not implicitly override programs.t3code.package
assert stockDesktop.programs.t3code.package == pkgs.t3code;
assert builtins.elem ../../packages/t3code-provider-permissions.patch patchedDesktop.programs.t3code.package.unwrapped.patches;
{
  inherit settings;
  sharedModels = shared.models;
}
