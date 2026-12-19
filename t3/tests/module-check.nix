{ nixpkgs, home-manager }:
let
  toolbelt = (import ../../flake.nix).outputs { };
  pkgs = import nixpkgs { system = "x86_64-linux"; };
  shared = builtins.fromJSON (builtins.readFile ../settings.json);
  workstation = (home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    modules = [
      toolbelt.t3
      {
        home = {
          username = "fixture";
          homeDirectory = "/home/fixture";
          stateVersion = "26.05";
        };
      }
    ];
  }).config;
  settings = workstation.programs.toolbelt-t3.settings;
  # keys that worker/t3-settings.mjs reads from the managed file and T3 keeps in its own settings.json
  expectedKeys = [ "defaultModelSelection" "favorites" "providerInstances" "providerModelPreferences" ];
in
# a nested "models" key would reach T3 and the worker runtime as an unknown top-level setting
assert builtins.attrNames settings == expectedKeys;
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
{
  inherit settings;
  sharedModels = shared.models;
}
