{ config, lib, pkgs, ... }:
let
  shared = lib.importJSON ./settings.json;
in
{
  options.programs.toolbelt-t3.settings = lib.mkOption {
    type = (pkgs.formats.json { }).type;
    description = "T3 model and provider settings to merge into T3 Code server or desktop settings (defaultRuntimeModeByProvider requires toolbelt.packages.<system>.t3code).";
    # T3 stores the model keys at the top level of its settings.json, not under a "models" key
    default = shared.models // {
      inherit (shared) defaultRuntimeModeByProvider;
      providerInstances = {
        pi.config.binaryPath = "${config.home.profileDirectory}/bin/pi";
        # agy comes from home.packages, so T3 uses the stable profile path instead of a store path
        antigravity = {
          driver = "antigravity";
          displayName = "Antigravity";
          enabled = true;
          config.binaryPath = "${config.home.profileDirectory}/bin/agy";
        };
      };
    };
  };
}
