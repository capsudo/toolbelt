{ config, lib, ... }:
let
  cfg = config.programs.toolbelt-hub;
in
{
  options.programs.toolbelt-hub = {
    enable = lib.mkEnableOption "Toolbelt worker hub workstation configuration";

    # SSH host alias exported as HUB_HOST for workstation worker scripts
    sshAlias = lib.mkOption {
      type = lib.types.str;
      default = "hub";
      description = "SSH host alias exported as HUB_HOST.";
    };

    # target hostname or IP mapped to sshAlias in ~/.ssh/config when set
    host = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      default = null;
      description = "Optional target hostname mapped to programs.ssh.settings.<sshAlias>.HostName.";
    };
  };

  config = lib.mkIf cfg.enable {
    # default hub alias for shell commands (eg. create-worker, build-template.sh)
    home.sessionVariables.HUB_HOST = cfg.sshAlias;

    # also expose HUB_HOST to graphical apps (eg. T3 Code) started by the user service manager
    systemd.user.sessionVariables.HUB_HOST = cfg.sshAlias;

    # map sshAlias to host in ~/.ssh/config so ssh <sshAlias> connects to hub host
    programs.ssh.settings = lib.mkIf (cfg.host != null) {
      ${cfg.sshAlias}.HostName = cfg.host;
    };
  };
}
