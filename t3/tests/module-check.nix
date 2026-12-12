{ nixpkgs, home-manager }:
let
  toolbelt = (import ../../flake.nix).outputs { };
  pkgs = import nixpkgs { system = "x86_64-linux"; };
  fixturePi = pkgs.writeShellScriptBin "pi" "exit 0";
  shared = builtins.fromJSON (builtins.readFile ../settings.json);
  evaluate = launcher: (home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    modules = [
      toolbelt.t3-pi-ai-memory
      toolbelt.t3
      ({ config, lib, ... }: {
        home = {
          username = "fixture";
          homeDirectory = "/home/fixture";
          stateVersion = "26.05";
          packages = [ fixturePi ];
        };
        programs.toolbelt-t3-pi-ai-memory = lib.mkIf launcher {
          enable = true;
          piPath = "${config.home.profileDirectory}/bin/pi";
        };
      })
    ];
  }).config;
  withLauncher = evaluate true;
  withoutLauncher = evaluate false;
  settings = withLauncher.programs.toolbelt-t3.settings;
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
assert settings.providerInstances.pi.config.binaryPath == "/home/fixture/.local/bin/t3-pi-ai-memory";
assert !(withoutLauncher.programs.toolbelt-t3.settings.providerInstances ? pi);
assert !(withLauncher.programs.toolbelt-t3 ? package);
assert !withLauncher.programs.t3code.enable;
assert withLauncher.programs.t3code.package == pkgs.t3code;
{
  inherit settings;
  settingsWithoutLauncher = withoutLauncher.programs.toolbelt-t3.settings;
  sharedModels = shared.models;
}
