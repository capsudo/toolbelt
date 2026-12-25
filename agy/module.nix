{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-agy;
  memory = import ../ai-memory/client/harness.nix {
    inherit lib pkgs;
    agent = "antigravity-cli";
    serverUrl = cfg.aiMemoryServerUrl;
  };
  hooks.text = builtins.toJSON { ai-memory = memory.hooks; };
  # A. 1/2 prepare skills.json file so agy scans ~/.agents/skills (not scanned by default)
  # Note: an absolute path is used because ~/ is not expanded by T3
  skills.text = builtins.toJSON {
    entries = [ { path = "${config.home.homeDirectory}/.agents/skills"; } ];
  };
  # T3 uses a private GEMINI_HOME for the default agy provider. only the MCP config is shared.
  stateDir = lib.removePrefix "${config.home.homeDirectory}/" cfg.t3StateDir;
  profile = "${stateDir}/providers/antigravity/${builtins.hashString "sha256" "antigravity"}";
in
{
  imports = [ ../ruler/module.nix ];

  options.programs.toolbelt-agy = {
    enable = lib.mkEnableOption "toolbelt configuration for agy";
    aiMemoryServerUrl = import ../ai-memory/client/server-url.nix lib;
    t3StateDir = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      description = "Optional T3 userdata directory for the default agy provider.";
    };
  };

  config = lib.mkIf cfg.enable {
    programs.toolbelt-ruler.extraAgyHomes = lib.optional (cfg.t3StateDir != null) profile;

    programs.antigravity-cli = {
      enable = true;
      mutableSettings = lib.mkDefault true;
      # set permission mode "auto": automatic approval review
      settings.agentMode = lib.mkDefault "auto";

      settings.statusLine = lib.mkIf (cfg.aiMemoryServerUrl != null) memory.statusLine;
      mcpServers.ai-memory = lib.mkIf (cfg.aiMemoryServerUrl != null) memory.mcp;
    };

    home.file = lib.mkMerge [
      # A. 2/2 write skills.json file so agy scans ~/.agents/skills (not scanned by default)
      ({
        # file for terminal agy
        ".gemini/config/skills.json" = skills;
      } // lib.optionalAttrs (cfg.t3StateDir != null) {
        # file for T3 agy (used when t3StateDir is set)
        "${profile}/config/skills.json" = skills;
      })
      # B. write ai-memory hooks only when a server URL is configured
      (lib.mkIf (cfg.aiMemoryServerUrl != null) ({
        # file for terminal agy
        ".gemini/config/hooks.json" = hooks;
      } // lib.optionalAttrs (cfg.t3StateDir != null) {
        # file for T3 agy (used when t3StateDir is set)
        "${profile}/config/hooks.json" = hooks;
      }))
    ];
  };
}
