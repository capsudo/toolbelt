# supply Toolbelt syntax rules to Ruler without including the rule template or drafts.
{ config, lib, ... }:
let
  cfg = config.programs.toolbelt-rules;
  markdownFiles = import ../ruler/markdown-files.nix { inherit lib; };
in
{
  imports = [ ../ruler/module.nix ];

  options.programs.toolbelt-rules.enable = lib.mkEnableOption "Toolbelt syntax rules";

  config = lib.mkIf cfg.enable {
    programs.toolbelt-ruler = {
      enable = true;
      inputFiles = builtins.filter (file: baseNameOf (toString file) != "rule-template.md") (markdownFiles ./.);
    };
  };
}
