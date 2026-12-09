# supply the shared instructions and the instructions for the selected setup to Ruler.
{ config, lib, ... }:
let
  cfg = config.programs.toolbelt-instructions;
  markdownFiles = import ../ruler/markdown-files.nix { inherit lib; };
in
{
  imports = [ ../ruler/module.nix ];

  options.programs.toolbelt-instructions = {
    enable = lib.mkEnableOption "Toolbelt instructions";

    setup = lib.mkOption {
      type = lib.types.enum [ "worker" "workstation" ];
      description = "Include instructions for this setup in addition to the shared instructions.";
    };
  };

  config = lib.mkIf cfg.enable {
    programs.toolbelt-ruler = {
      enable = true;
      inputFiles = markdownFiles ./shared ++ markdownFiles (./. + "/${cfg.setup}");
    };
  };
}
