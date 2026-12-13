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
    description = "Optional Vercel vmc/<slug> for ${role}. The default slug comes from models-definitions.json. This ID is not a credential.";
  };
  virtualModelArg = role: id: lib.optionalString (id != null) " --${role}-model-id ${lib.escapeShellArg id}";
  piDirInHome = lib.hasPrefix "${config.home.homeDirectory}/" cfg.piDir;
  aiMemoryExtensionPath = "${cfg.piDir}/extensions/ai-memory-pi.ts";
  aiMemoryExtension = pkgs.callPackage ./plugins-source/ai-memory-extension.nix {
    serverUrl = cfg.aiMemoryServerUrl;
  };
in
{
  imports = [ ../ruler/module.nix ];

  options.programs.toolbelt-pi = {
    enable = lib.mkEnableOption "the shared toolbelt Pi configuration";

    setup = lib.mkOption {
      type = lib.types.enum [ "worker" "workstation" ];
      description = "Worker or workstation setup layered over the shared settings.";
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

    modelDelegationInstructions = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Include Neon–Haiku delegation instructions in the generated AGENTS.md.";
    };

    modelProfileVirtualModels = {
      neon = virtualModelId "Gemini 4 Neon";
      haiku = virtualModelId "Claude Haiku 5.5";
    };

    aiMemoryServerUrl = lib.mkOption {
      type = lib.types.nullOr (lib.types.strMatching "https?://[^/@?#[:space:]]+(/[^?#[:space:]]*)?");
      default = null;
      example = "http://127.0.0.1:49374";
      description = "Server URL embedded in the generated ai-memory extension. Null leaves ai-memory unmanaged. Do not include credentials; this URL is stored in the Nix store.";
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

    enableCodespaceBridge = lib.mkOption {
      type = lib.types.bool;
      default = false;
      description = "Install the legacy Codespace bridge extension. Disabled by default for incus workers that keep source locally.";
    };
  };

  config = lib.mkIf cfg.enable {
    home.activation.toolbeltPiCodespaces = lib.mkIf (cfg.enableCodespaceBridge && cfg.applyOnActivation) (lib.hm.dag.entryAfter [ "writeBoundary" ] ''
      run ${pkgs.nodejs_24}/bin/node ${./scripts/install-codespace.mjs} \
        ${lib.escapeShellArg cfg.piDir} \
        ${./extensions/codespace-bridge.ts}
    '');

    programs.toolbelt-ruler = lib.mkIf (cfg.applyOnActivation && cfg.modelDelegationInstructions) {
      enable = true;
      targetDir = cfg.piDir;
      inputFiles = [ ./models-delegation-instructions.md ];
    };

    assertions = [{
      assertion = lib.hasPrefix "/" cfg.piDir;
      message = "programs.toolbelt-pi.piDir must be an absolute path";
    }];

    # Note: home.file can only target paths inside $HOME
    home.file = lib.mkMerge [
      # if piDir is inside home.homeDirectory => add symlink at ~/.pi/plugins => module's plugins-source/
      (lib.mkIf (cfg.managePlugins && piDirInHome) {
        "${cfg.piDir}/plugins".source = plugins;
      })
      (lib.mkIf (cfg.aiMemoryServerUrl != null && piDirInHome) {
        "${aiMemoryExtensionPath}".source = "${aiMemoryExtension}/index.ts";
      })
    ];

    home.activation.toolbeltPiAiMemory = lib.mkIf (cfg.aiMemoryServerUrl != null && !piDirInHome) (lib.hm.dag.entryAfter [ "writeBoundary" ] ''
      ai_memory_extension=${lib.escapeShellArg aiMemoryExtensionPath}
      # require explicit migration so an existing extension and its configuration are not overwritten
      if [ -e "$ai_memory_extension" ] || [ -L "$ai_memory_extension" ]; then
        case "$(readlink -- "$ai_memory_extension")" in
          ${builtins.storeDir}/*-pi-ai-memory-extension-*/index.ts) ;;
          *) echo "programs.toolbelt-pi: refusing to replace unmanaged extension $ai_memory_extension" >&2; exit 1 ;;
        esac
      fi
      run mkdir -p -- "$(dirname -- "$ai_memory_extension")"
      run ln -sfnT -- ${aiMemoryExtension}/index.ts "$ai_memory_extension"
    '');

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
        --model-definitions${virtualModelArg "neon" cfg.modelProfileVirtualModels.neon}${virtualModelArg "haiku" cfg.modelProfileVirtualModels.haiku} \
        --pi-dir ${lib.escapeShellArg cfg.piDir} \
        --overrides ${overrides}
    '');
  };
}
