# declare the shared Pi profile and merge it into writable agent files during Home Manager activation.
# the Pi executable, plugin installation, credentials and existing local resources remain separately managed.
{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-pi;
  plugins = pkgs.callPackage ./plugins-source/default.nix { setup = cfg.setup; };
  ruler = pkgs.callPackage ./plugins-source/npm-package.nix {
    packageName = "@intellectronica/ruler";
    version = "0.3.46";
    lockFile = ./ruler-lock.json;
  };
  # copy rules into a store directory without symlinks because ruler skips symlinks pointing outside its config root.
  rulerConfig = pkgs.runCommand "toolbelt-ruler-config-${cfg.setup}" { } ''
    mkdir -p "$out/ruler"
    rules=()
    for rule in ${../ruler}/*.md; do
      if [[ "$rule" == */rule-template.md ]]; then
        continue
      fi
      rules+=("$rule")
    done

    cp --no-preserve=mode \
      "''${rules[@]}" \
      ${../instructions/shared}/*.md \
      ${../instructions + "/${cfg.setup}"}/*.md \
      "$out/ruler/"
  '';
  overrides = pkgs.writeText "toolbelt-pi-overrides.json" (builtins.toJSON cfg.overrides);
  virtualModelId = role: lib.mkOption {
    type = lib.types.nullOr lib.types.str;
    default = null;
    description = "Optional Vercel vmc/<slug> for ${role}. The default slug comes from the shared Neon–Haiku profile. This ID is not a credential.";
  };
  virtualModelArg = role: id: lib.optionalString (id != null) " --${role}-model-id ${lib.escapeShellArg id}";
  piDirInHome = lib.hasPrefix "${config.home.homeDirectory}/" cfg.piDir;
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
      description = "Optional Neon–Haiku model settings applied after the base Pi configuration. Uses Vercel AI Gateway virtual models; does not enroll credentials.";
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

    manageRules = lib.mkOption {
      type = lib.types.bool;
      default = true;
      description = "Generate AGENTS.md inside piDir from syntax rules and setup-specific instructions during activation.";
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

    # if piDir is inside home.homeDirectory => add symlink at ~/.pi/plugins => module's plugins-source/
    # Note: home.file can only target paths inside $HOME
    home.file = lib.mkIf (cfg.managePlugins && piDirInHome) {
      "${cfg.piDir}/plugins".source = plugins;
    };

    # if piDir is outside home.homeDirectory => link plugins during activation
    home.activation.toolbeltPiPlugins = lib.mkIf (cfg.managePlugins && !piDirInHome) (lib.hm.dag.entryAfter [ "writeBoundary" ] ''
      plugins_target=${lib.escapeShellArg "${cfg.piDir}/plugins"}
      if [ -e "$plugins_target" ] && [ ! -L "$plugins_target" ]; then echo "programs.toolbelt-pi: refusing to replace non-symlink $plugins_target" >&2; exit 1; fi
      run mkdir -p ${lib.escapeShellArg cfg.piDir}
      run ln -sfn ${lib.escapeShellArg "${plugins}"} "$plugins_target"
    '');

    # run this (`toolbeltPi`) after `linkGeneration` step (and optionally `toolbeltPiPlugins` steps if used)
    # Note: activation must retain the complete pi directory so apply-config.mjs can read its adjacent JSON files.
    home.activation.toolbeltPi = lib.mkIf cfg.applyOnActivation (lib.hm.dag.entryAfter ([ "linkGeneration" ] ++ lib.optional (cfg.managePlugins && !piDirInHome) "toolbeltPiPlugins") ''
      run ${pkgs.nodejs_24}/bin/node ${./.}/scripts/apply-config.mjs \
        --setup ${lib.escapeShellArg cfg.setup} \
        --pi-dir ${lib.escapeShellArg cfg.piDir} \
        --overrides ${overrides}
      ${lib.optionalString cfg.manageRules ''
        # pass the store directory as XDG_CONFIG_HOME so ruler reads its ruler/ folder without a leading dot.
        run ${pkgs.coreutils}/bin/env XDG_CONFIG_HOME=${lib.escapeShellArg "${rulerConfig}"} \
          ${pkgs.nodejs_24}/bin/node ${ruler}/dist/cli/index.js apply \
          --project-root ${lib.escapeShellArg cfg.piDir} \
          --agents pi \
          --no-gitignore \
          --no-mcp \
          --no-skills
      ''}
      ${lib.optionalString (cfg.modelProfile != null) ''
        run ${pkgs.nodejs_24}/bin/node ${./.}/scripts/apply-config.mjs \
          --model-profile ${lib.escapeShellArg cfg.modelProfile} \
          --pi-dir ${lib.escapeShellArg cfg.piDir}${virtualModelArg "neon" cfg.modelProfileVirtualModels.neon}${virtualModelArg "haiku" cfg.modelProfileVirtualModels.haiku}
      ''}
    '');
  };
}
