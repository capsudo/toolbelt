{ config, lib, pkgs, ... }:
let
  shared = lib.importJSON ./settings.json;
  # read the launcher path only when the t3-pi-ai-memory module is imported and enabled
  piLauncherPath = config.programs.toolbelt-t3-pi-ai-memory.launcherPath or null;
in
{
  options.programs.toolbelt-t3.settings = lib.mkOption {
    type = (pkgs.formats.json { }).type;
    description = "T3 model and provider settings to merge into the T3 Code server or desktop settings.";
    # T3 stores the model keys at the top level of its settings.json, not under a "models" key
    default = shared.models // {
      providerInstances =
        {
          # agy comes from home.packages, so T3 uses the stable profile path instead of a store path
          antigravity = {
            driver = "antigravity";
            displayName = "Antigravity";
            enabled = true;
            config.binaryPath = "${config.home.profileDirectory}/bin/agy";
          };
        }
        // lib.optionalAttrs (piLauncherPath != null) {
          # the launcher adds the ai-memory project marker before pi starts
          pi.config.binaryPath = piLauncherPath;
        };
    };
  };
}
