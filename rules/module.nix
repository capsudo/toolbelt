# supply Toolbelt syntax rules to Ruler without including the rule template or drafts.
{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-rules;
  markdownFiles = import ../ruler/markdown-files.nix { inherit lib; };
  rules = builtins.filter (file: baseNameOf file != "rule-template.md") (markdownFiles ./.);
  rulesDir = ".config/toolbelt/rules";

  # use one row per rule to keep AGENTS.md below the agy 24 KB limit
  indexEntry = file:
    let
      id = lib.removeSuffix ".md" (baseNameOf file);
      sections = builtins.filter builtins.isString (builtins.split "\n+### " (builtins.readFile file));
      title = lib.removePrefix "## " (builtins.head sections);

      # keep empty sections blank, but fail if a heading is missing or out of order
      field = position: heading:
        let
          section = builtins.elemAt sections position;
          prefix = heading + "\n\n";
        in
        if section == heading then ""
        else if lib.hasPrefix prefix section then lib.removePrefix prefix section
        else throw "Expected ${heading} in ${toString file}";

      importance = field 2 "Importance";
      shortImportance = { Low = "L"; Medium = "M"; High = "H"; Critical = "C"; }.${importance} or importance;
      cell = builtins.replaceStrings [ "\n" "|" ] [ "<br>" "\\|" ];
    in
    assert builtins.elemAt sections 6 == "Examples" || lib.hasPrefix "Examples\n" (builtins.elemAt sections 6);
    builtins.concatStringsSep "|" (map cell [
      id title (field 1 "Description") shortImportance (field 3 "Applicability") (field 4 "Level") (field 5 "Reason")
    ]) + "\n";

  index = pkgs.writeTextDir "syntax-rules.md" ''
    ## Syntax rules

    Apply all relevant rules to chat replies, code, comments and documentation. Before writing, read the examples for each applicable rule in `~/${rulesDir}/<ID>.md`.

    Importance: C/H/M/L = critical/high/medium/low.

    ID|Title|Description|Importance|Applicability|Level|Reason
    ---|---|---|---|---|---|---
    ${lib.concatMapStrings indexEntry rules}
  '';
in
{
  imports = [ ../ruler/module.nix ];

  options.programs.toolbelt-rules.enable = lib.mkEnableOption "Toolbelt syntax rules";

  config = lib.mkIf cfg.enable {
    home.file = builtins.listToAttrs (map (file: {
      name = "${rulesDir}/${baseNameOf file}";
      value.source = file;
    }) rules);

    programs.toolbelt-ruler = {
      enable = true;
      inputFiles = [ "${index}/syntax-rules.md" ];
    };
  };
}
