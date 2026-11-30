# generate AGENTS.md from the syntax rules and instructions for the selected setup during Home Manager activation.
{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-rules;
  ruler = pkgs.callPackage ../pi/plugins-source/npm-package.nix {
    packageName = "@intellectronica/ruler";
    version = "0.3.46";
    lockFile = ./ruler-lock.json;
  };
  # copy rules into a store directory without symlinks because ruler skips symlinks pointing outside its config root.
  rulerConfig = pkgs.runCommand "toolbelt-ruler-config-${cfg.setup}" { } ''
    mkdir -p "$out/ruler"
    rules=()
    for rule in ${./.}/*.md; do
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
    ${lib.concatMapStrings (file: ''
      cp --no-preserve=mode ${lib.escapeShellArg "${file}"} "$out/ruler/"${lib.escapeShellArg (baseNameOf (toString file))}
    '') cfg.extraInstructions}
  '';
in
{
  options.programs.toolbelt-rules = {
    enable = lib.mkEnableOption "Toolbelt rules and instructions";

    setup = lib.mkOption {
      type = lib.types.enum [ "cloud" "local" ];
      description = "Include the shared instructions and instructions for this setup.";
    };

    targetDir = lib.mkOption {
      type = lib.types.str;
      description = "Absolute directory where Ruler writes AGENTS.md.";
    };

    extraInstructions = lib.mkOption {
      type = lib.types.listOf lib.types.path;
      default = [ ];
      description = "Additional Markdown instruction files to include in AGENTS.md.";
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = [{
      assertion = lib.hasPrefix "/" cfg.targetDir;
      message = "programs.toolbelt-rules.targetDir must be an absolute path";
    }];

    home.activation.toolbeltRules = lib.hm.dag.entryAfter [ "linkGeneration" "toolbeltPi" ] ''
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
