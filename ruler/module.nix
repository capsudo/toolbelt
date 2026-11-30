# combine Markdown files supplied by enabled modules into one AGENTS.md during Home Manager activation.
{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-ruler;
  fileName = file: baseNameOf (toString file);
  fileNames = map fileName cfg.inputFiles;
  ruler = pkgs.callPackage ../pi/plugins-source/npm-package.nix {
    packageName = "@intellectronica/ruler";
    version = "0.3.46";
    lockFile = ./ruler-lock.json;
  };
  # copy rules into a store directory without symlinks because ruler skips symlinks pointing outside its config root.
  rulerConfig = pkgs.runCommand "toolbelt-ruler-config" { } ''
    mkdir -p "$out/ruler"
    ${lib.concatMapStrings (file: ''
      cp --no-preserve=mode ${lib.escapeShellArg "${file}"} "$out/ruler/"${lib.escapeShellArg (fileName file)}
    '') cfg.inputFiles}
  '';
in
{
  options.programs.toolbelt-ruler = {
    enable = lib.mkEnableOption "Ruler generation of AGENTS.md";

    targetDir = lib.mkOption {
      type = lib.types.str;
      default = "${config.home.homeDirectory}/.pi/agent";
      description = "Absolute directory where Ruler writes AGENTS.md.";
    };

    inputFiles = lib.mkOption {
      type = lib.types.listOf lib.types.path;
      default = [ ];
      description = "Markdown files to combine into AGENTS.md. File names must be unique.";
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = [
      {
        assertion = lib.hasPrefix "/" cfg.targetDir;
        message = "programs.toolbelt-ruler.targetDir must be an absolute path";
      }
      {
        assertion = cfg.inputFiles != [ ];
        message = "programs.toolbelt-ruler needs at least one input file";
      }
      {
        assertion = lib.unique fileNames == fileNames;
        message = "programs.toolbelt-ruler.inputFiles must have distinct file names";
      }
    ];

    home.activation.toolbeltRuler = lib.hm.dag.entryAfter [ "linkGeneration" "toolbeltPi" ] ''
      run mkdir -p ${lib.escapeShellArg cfg.targetDir}
      # pass the store directory as XDG_CONFIG_HOME so ruler reads its ruler/ folder without a leading dot.
      run ${pkgs.coreutils}/bin/env XDG_CONFIG_HOME=${lib.escapeShellArg "${rulerConfig}"} \
        ${pkgs.nodejs_24}/bin/node ${ruler}/dist/cli/index.js apply \
        --project-root ${lib.escapeShellArg cfg.targetDir} \
        --agents pi \
        --no-gitignore \
        --no-mcp \
        --no-skills
    '';
  };
}
