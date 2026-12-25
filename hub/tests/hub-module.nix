{ nixpkgs, home-manager }:
let
  pkgs = nixpkgs.legacyPackages.x86_64-linux;
  toolbelt = (import ../../flake.nix).outputs { inherit nixpkgs; };
  contains = needle: text: builtins.replaceStrings [ needle ] [ "" ] text != text;
  evaluate = settings: extra: (home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    modules = [
      toolbelt.hub
      {
        home = {
          username = "fixture";
          homeDirectory = "/home/fixture";
          stateVersion = "26.05";
        };
        programs.toolbelt-hub = settings;
      }
      extra
    ];
  }).config;

  disabled = evaluate { } { };
  defaultAlias = evaluate { enable = true; } {
    programs.ssh = {
      enable = true;
      enableDefaultConfig = false;
    };
  };
  sshDisabled = evaluate {
    enable = true;
    host = "hub.tailnet.ts.net";
  } { };
  withHostName = evaluate {
    enable = true;
    host = "hub.tailnet.ts.net";
  } {
    programs.ssh = {
      enable = true;
      enableDefaultConfig = false;
      settings.hub.User = "admin";
    };
  };
  customAlias = evaluate {
    enable = true;
    sshAlias = "worker-hub";
    host = "100.64.0.10";
  } {
    programs.ssh = {
      enable = true;
      enableDefaultConfig = false;
    };
  };
  withHostNameSshConfig = withHostName.home.file.".ssh/config".text;
  customAliasSshConfig = customAlias.home.file.".ssh/config".text;
  systemdEnv = defaultAlias.xdg.configFile."environment.d/10-home-manager.conf".text;
in
assert !(disabled.home.sessionVariables ? HUB_HOST);
assert !(disabled.systemd.user.sessionVariables ? HUB_HOST);
assert !(disabled.programs.ssh.settings ? hub);
assert defaultAlias.home.sessionVariables.HUB_HOST == "hub";
assert defaultAlias.systemd.user.sessionVariables.HUB_HOST == "hub";
assert !(defaultAlias.programs.ssh.settings ? hub);
assert contains "HUB_HOST=hub\n" systemdEnv;
assert !sshDisabled.programs.ssh.enable;
assert sshDisabled.programs.ssh.settings.hub.data.HostName == "hub.tailnet.ts.net";
assert withHostName.home.sessionVariables.HUB_HOST == "hub";
assert withHostName.systemd.user.sessionVariables.HUB_HOST == "hub";
assert withHostName.programs.ssh.settings.hub.data.HostName == "hub.tailnet.ts.net";
assert withHostName.programs.ssh.settings.hub.data.User == "admin";
assert contains "Host hub\n" withHostNameSshConfig;
assert contains "HostName hub.tailnet.ts.net\n" withHostNameSshConfig;
assert contains "User admin\n" withHostNameSshConfig;
assert customAlias.home.sessionVariables.HUB_HOST == "worker-hub";
assert customAlias.systemd.user.sessionVariables.HUB_HOST == "worker-hub";
assert !(customAlias.programs.ssh.settings ? hub);
assert customAlias.programs.ssh.settings.worker-hub.data.HostName == "100.64.0.10";
assert contains "Host worker-hub\n" customAliasSshConfig;
assert contains "HostName 100.64.0.10\n" customAliasSshConfig;
{
  inherit withHostNameSshConfig customAliasSshConfig systemdEnv;
}
