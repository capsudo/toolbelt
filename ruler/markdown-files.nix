{ lib }:
dir:
let
  entries = builtins.readDir dir;
  names = builtins.filter (name: entries.${name} == "regular" && lib.hasSuffix ".md" name) (builtins.attrNames entries);
in
map (name: dir + "/${name}") names
