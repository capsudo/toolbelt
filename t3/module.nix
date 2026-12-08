{ lib, pkgs, ... }:
{
  options.programs.toolbelt-t3.settings.models = lib.mkOption {
    type = (pkgs.formats.json { }).type;
    description = "T3 default model and favorites to merge into the server settings.";
    default = (lib.importJSON ./settings.json).models;
  };
}
