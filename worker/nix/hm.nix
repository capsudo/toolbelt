# Home Manager configuration for the worker user (T3 server, coding agents, and toolbelt modules).
{ config, lib, pkgs, toolbelt, llm-agents, ... }:
let
  aiMemoryServerUrl = lib.mkDefault "http://memory:49374";
in
{
  imports = [
    toolbelt.agy
    toolbelt.codex
    toolbelt.git
    toolbelt.instructions
    toolbelt.pi
    toolbelt.rules
    toolbelt.skills
    toolbelt.t3
  ];

  home = {
    username = "worker";
    homeDirectory = "/home/worker";
    stateVersion = "26.05";

    packages = [
      # patched t3code server (PR #589125 antigravity fix + per-provider permission defaults).
      toolbelt.packages.${pkgs.stdenv.hostPlatform.system}.t3code.unwrapped
      # coding agent CLIs launched by T3 providers.
      llm-agents.packages.${pkgs.stdenv.hostPlatform.system}.pi
      pkgs.antigravity-cli
    ];

    # export managed T3 model and provider settings so apply-t3-settings.mjs merges them before t3-server starts.
    file.".config/toolbelt/t3-settings.json" = {
      text = builtins.toJSON (lib.recursiveUpdate config.programs.toolbelt-t3.settings {
        # use the Home Manager executable even if the T3 service PATH omits the user profile
        providerInstances.codex = {
          driver = "codex";
          enabled = true;
          config.binaryPath = "${config.home.profileDirectory}/bin/codex";
        };
      });
      # restart t3-server when managed settings change while it is already running
      onChange = ''
        if XDG_RUNTIME_DIR=/run/user/1000 DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus \
          /run/current-system/sw/bin/systemctl --user is-active --quiet t3-server.service 2>/dev/null; then
          XDG_RUNTIME_DIR=/run/user/1000 DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus \
            /run/current-system/sw/bin/systemctl --user restart t3-server.service
        fi
      '';
    };
  };

  programs.home-manager.enable = true;
  programs.toolbelt-rules.enable = true;

  programs.toolbelt-git = {
    globalGitignored.enable = true;
    symlinksInWorktree.enable = true;
  };

  programs.toolbelt-instructions = {
    enable = true;
    setup = "worker";
  };

  programs.toolbelt-skills = {
    enable = true;
    setup = "worker";
    agentDir = "/home/worker/.pi/agent";
  };

  programs.toolbelt-ruler.piDir = "/home/worker/.pi/agent";

  programs.toolbelt-agy = {
    enable = true;
    inherit aiMemoryServerUrl;
    t3StateDir = "${config.home.homeDirectory}/.t3/userdata";
  };
  programs.antigravity-cli.package = null;

  programs.toolbelt-codex = {
    enable = true;
    inherit aiMemoryServerUrl;
  };

  programs.toolbelt-pi = {
    enable = true;
    inherit aiMemoryServerUrl;
    setup = "worker";
    piDir = "/home/worker/.pi/agent";
    managePlugins = true;
    modelDelegationInstructions = true;
    enableCodespaceBridge = false;
  };

  # run T3 server on loopback only; tailscale serve exposes it over HTTPS after enrollment.
  systemd.user.services.t3-server = {
    Unit = {
      Description = "T3 Code server";
      After = [ "network-online.target" ];
    };
    Service = {
      WorkingDirectory = "/home/worker";
      ExecStartPre = "${pkgs.nodejs_24}/bin/node ${./apply-t3-settings.mjs} /home/worker/.t3/userdata/settings.json /home/worker/.config/toolbelt/t3-settings.json";
      ExecStart = "${config.home.profileDirectory}/bin/t3 serve --host 127.0.0.1 --port 3773 --base-dir /home/worker/.t3 --no-browser --lan";
      Restart = "on-failure";
      RestartSec = 5;
    };
    Install.WantedBy = [ "default.target" ];
  };
}
