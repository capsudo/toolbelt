{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-codex;
  memory = import ../ai-memory/client/harness.nix {
    inherit lib pkgs;
    agent = "codex";
    serverUrl = cfg.aiMemoryServerUrl;
  };
in
{
  options.programs.toolbelt-codex = {
    enable = lib.mkEnableOption "toolbelt configuration for codex";
    aiMemoryServerUrl = import ../ai-memory/client/server-url.nix lib;
  };

  config = lib.mkIf cfg.enable {
    programs.codex = {
      enable = true;
      mutableSettings = lib.mkDefault true;
      # set permission mode "auto": automatic approval review
      settings.sandbox_mode = lib.mkDefault "workspace-write";
      settings.approval_policy = lib.mkDefault "on-request";
      settings.approvals_reviewer = lib.mkDefault "auto_review";

      hooks = lib.mkIf (cfg.aiMemoryServerUrl != null) memory.hooks;
      settings.mcp_servers.ai-memory = lib.mkIf (cfg.aiMemoryServerUrl != null) (memory.mcp // {
        env_vars = [ "AI_MEMORY_DATA_DIR" "AI_MEMORY_AUTH_TOKEN" "XDG_DATA_HOME" ];
      });
    };
  };
}
