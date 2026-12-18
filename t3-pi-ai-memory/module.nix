{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-t3-pi-ai-memory;
  launcherRelativePath = ".local/bin/t3-pi-ai-memory";
  python = pkgs.python3;
  pythonEnv = python.withPackages (ps: [ ps.httpx ps.mcp ]);
  tokenLoader = pkgs.writeShellScript "load-ai-memory-token" (builtins.readFile ./load-ai-memory-token.sh);
  # load only the packaged dependencies without passing Python wrapper variables on to pi
  captureLauncher = pkgs.writeScript "t3-pi-ai-memory-capture" ''
    #!${python.interpreter} -I
    import runpy
    import sys

    sys.path.append("${pythonEnv}/${python.sitePackages}")
    launcher = runpy.run_path("${./check-capture-scope.py}")
    launcher["main"](${builtins.toJSON cfg.piPath}, *sys.argv[1:])
  '';
  launcher =
    if cfg.clientTokenFile == null then
      captureLauncher
    else
      pkgs.writeShellScript "t3-pi-ai-memory" ''
        exec ${tokenLoader} ${lib.escapeShellArg cfg.clientTokenFile} ${captureLauncher} "$@"
      '';
in
{
  options.programs.toolbelt-t3-pi-ai-memory = {
    enable = lib.mkEnableOption "pi launcher (for T3 Code server) with ai-memory credentials and capture checks";

    clientTokenFile = lib.mkOption {
      type = lib.types.nullOr (lib.types.strMatching "/.+");
      default = null;
      example = "/data/pi/ai-memory/client-token";
      description = "Absolute path to the client token file read at launch if AI_MEMORY_AUTH_TOKEN is unset or empty. Null skips the token loader.";
    };

    piPath = lib.mkOption {
      type = lib.types.strMatching "/.+";
      example = "/usr/local/bin/pi";
      description = "Absolute path to the executable that normally starts pi, including any existing authentication wrapper.";
    };

    launcherPath = lib.mkOption {
      type = lib.types.nullOr lib.types.str;
      readOnly = true;
      description = "Stable path to use for the T3 pi provider binaryPath after Home Manager activation, or null when disabled.";
    };
  };

  config = lib.mkMerge [
    {
      programs.toolbelt-t3-pi-ai-memory.launcherPath =
        if cfg.enable then "${config.home.homeDirectory}/${launcherRelativePath}" else null;
    }
    (lib.mkIf cfg.enable {
      home.file.${launcherRelativePath}.source = launcher;
    })
  ];
}
