{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-t3-pi-ai-memory;
  launcherRelativePath = ".local/bin/t3-pi-ai-memory";
  python = pkgs.python3;
  pythonEnv = python.withPackages (ps: [ ps.httpx ps.mcp ]);
  tokenLoader = pkgs.writeShellScript "load-ai-memory-token" (builtins.readFile ./load-ai-memory-token.sh);
  launchCommand =
    if cfg.clientTokenFile == null then
      [ cfg.piPath ]
    else
      [ (toString tokenLoader) cfg.clientTokenFile cfg.piPath ];
  # load only the packaged dependencies without passing Python wrapper variables on to pi
  launcher = pkgs.writeScript "t3-pi-ai-memory" ''
    #!${python.interpreter} -I
    import runpy
    import sys

    sys.path.append("${pythonEnv}/${python.sitePackages}")
    launcher = runpy.run_path("${./t3-pi-ai-memory-marker-creator.py}")
    launcher["main"](*${builtins.toJSON launchCommand}, *sys.argv[1:])
  '';
in
{
  options.programs.toolbelt-t3-pi-ai-memory = {
    enable = lib.mkEnableOption "pi launcher (for T3 Code server) with ai-memory project markers";

    clientTokenFile = lib.mkOption {
      type = lib.types.nullOr (lib.types.strMatching "/.+");
      default = null;
      example = "/data/pi/ai-memory/client-token";
      description = "Absolute path to the client token file read at launch if AI_MEMORY_AUTH_TOKEN is unset or empty. Null leaves credential loading to the existing pi setup.";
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
