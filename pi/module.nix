# declare the shared Pi profile and merge it into writable agent files during Home Manager activation.
# the Pi executable, plugin installation, credentials and existing local resources remain separately managed.
{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-pi;
  plugins = pkgs.callPackage ./plugins-source/default.nix { setup = cfg.setup; };
  overrides = pkgs.writeText "toolbelt-pi-overrides.json" (builtins.toJSON cfg.overrides);
  virtualModelId = role: lib.mkOption {
    type = lib.types.nullOr lib.types.str;
    default = null;
    description = "Optional Vercel vmc/<slug> for ${role}. The default slug comes from the shared Neon–Haiku profile. This ID is not a credential.";
  };
  virtualModelArg = role: id: lib.optionalString (id != null) " --${role}-model-id ${lib.escapeShellArg id}";
in
{
  options.programs.toolbelt-pi = {
    enable = lib.mkEnableOption "the shared toolbelt Pi configuration";

    setup = lib.mkOption {
      type = lib.types.enum [ "cloud" "local" ];
      description = "Cloud or local setup layered over the shared settings.";
    };

    piDir = lib.mkOption {
      type = lib.types.str;
      default = "${config.home.homeDirectory}/.pi/agent";
      description = "Absolute directory containing Pi's writable settings and trust files.";
    };

    overrides = lib.mkOption {
      type = lib.types.attrs;
      default = {};
      description = "File-keyed JSON overrides, merged after the shared and setup settings. Do not put secrets here: these values enter the Nix store.";
    };

    modelProfile = lib.mkOption {
      type = lib.types.nullOr (lib.types.enum [ "neon-haiku" ]);
      default = null;
      description = "Optional Neon–Haiku model settings and delegation guidance applied after the base Pi configuration. Uses Vercel AI Gateway virtual models; does not enroll credentials.";
    };

    modelProfileVirtualModels = {
      neon = virtualModelId "Gemini 4 Neon";
      haiku = virtualModelId "Claude Haiku 5.5";
    };

    managePlugins = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Build and link the locked plugins. Enable only after migrating conflicting links from the previous module.";
    };

    applyOnActivation = lib.mkOption {
      type = lib.types.bool;
      default = true;
      description = "Merge the profile into writable agent files during Home Manager activation.";
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = [{
      assertion = lib.hasPrefix "/" cfg.piDir;
      message = "programs.toolbelt-pi.piDir must be an absolute path";
    }];

    home.file = lib.mkIf cfg.managePlugins {
      "${cfg.piDir}/plugins".source = plugins;
    };

    # activation must retain the complete pi directory so apply-config.mjs can read its adjacent JSON files.
    # Note: --dry-mode only previews changed keys; the command never installs or starts Pi.
    home.activation.toolbeltPi = lib.mkIf cfg.applyOnActivation (lib.hm.dag.entryAfter [ "linkGeneration" ] ''
      run ${pkgs.nodejs_24}/bin/node ${./.}/scripts/apply-config.mjs \
        --setup ${lib.escapeShellArg cfg.setup} \
        --pi-dir ${lib.escapeShellArg cfg.piDir} \
        --overrides ${overrides}
      ${lib.optionalString (cfg.modelProfile != null) ''
        run ${pkgs.nodejs_24}/bin/node ${./.}/scripts/apply-config.mjs \
          --model-profile ${lib.escapeShellArg cfg.modelProfile} \
          --pi-dir ${lib.escapeShellArg cfg.piDir}${virtualModelArg "neon" cfg.modelProfileVirtualModels.neon}${virtualModelArg "haiku" cfg.modelProfileVirtualModels.haiku}
      ''}
    '');
  };
}
