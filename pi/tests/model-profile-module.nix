# evaluate the opt-in activation commands without importing Home Manager or building a closure.
{ piDir ? "/fixture/pi agent", nodeRoot ? "/fixture/node", coreutilsRoot ? "/fixture/coreutils", rulerRoot ? "/fixture/ruler", overridesPath ? "/fixture/overrides.json" }:
let
  lib = {
    hasPrefix = prefix: text: builtins.substring 0 (builtins.stringLength prefix) text == prefix;
    mkEnableOption = _: { default = false; };
    mkOption = option: option;
    mkIf = enabled: value: if enabled then value else null;
    optional = enabled: value: if enabled then [ value ] else [ ];
    optionalString = enabled: text: if enabled then text else "";
    escapeShellArg = arg: "'" + builtins.replaceStrings [ "'" ] [ "'\\''" ] arg + "'";
    types = {
      attrs = "attrs";
      bool = "bool";
      str = "str";
      enum = values: { inherit values; };
      nullOr = type: { nullable = type; };
    };
    hm.dag.entryAfter = after: data: { inherit after data; };
  };
  evaluate = { setup ? "local", modelProfile ? null, modelProfileVirtualModels ? { neon = null; haiku = null; }, manageRules ? true, applyOnActivation ? true }: import ../module.nix {
    inherit lib;
    pkgs = {
      nodejs_24 = nodeRoot;
      coreutils = coreutilsRoot;
      callPackage = _: _: rulerRoot;
      runCommand = name: _: script: "/fixture/${name}:${script}";
      writeText = _: _: overridesPath;
    };
    config = {
      home.homeDirectory = "/fixture/home";
      programs.toolbelt-pi = {
        inherit piDir setup modelProfile modelProfileVirtualModels manageRules applyOnActivation;
        enable = true;
        managePlugins = false;
        overrides = {};
      };
    };
  };
  enabled = evaluate { modelProfile = "neon-haiku"; modelProfileVirtualModels = { neon = "vmc/nix-neon"; haiku = "vmc/nix-haiku"; }; };
  defaults = evaluate { modelProfile = "neon-haiku"; };
  disabled = evaluate { };
  cloud = evaluate { setup = "cloud"; };
  rulesOff = evaluate { manageRules = false; };
  activationOff = evaluate { modelProfile = "neon-haiku"; applyOnActivation = false; };
  enabledHook = enabled.config.home.activation.toolbeltPi;
  disabledHook = disabled.config.home.activation.toolbeltPi;
  cloudHook = cloud.config.home.activation.toolbeltPi;
  rulesOffHook = rulesOff.config.home.activation.toolbeltPi;
  contains = needle: haystack: builtins.replaceStrings [ needle ] [ "" ] haystack != haystack;
  hasModelProfile = contains "--model-profile 'neon-haiku'";
  hasRulerApply = contains "${rulerRoot}/dist/cli/index.js apply";
in
assert enabled.options.programs.toolbelt-pi.modelProfile.default == null;
assert enabled.options.programs.toolbelt-pi.manageRules.default == true;
assert enabledHook.after == [ "linkGeneration" ];
assert hasModelProfile enabledHook.data;
assert hasRulerApply enabledHook.data;
assert contains "${../ruler}/*.md" enabledHook.data;
assert contains "${../ruler}/*.md" cloudHook.data;
assert contains "${../instructions/shared}/*.md" enabledHook.data;
assert contains "${../instructions/shared}/*.md" cloudHook.data;
assert contains "${../instructions/local}/*.md" enabledHook.data;
assert !(contains "${../instructions/cloud}/*.md" enabledHook.data);
assert contains "${../instructions/cloud}/*.md" cloudHook.data;
assert !(contains "${../instructions/local}/*.md" cloudHook.data);
assert !(hasRulerApply rulesOffHook.data);
assert contains "--neon-model-id 'vmc/nix-neon'" enabledHook.data;
assert contains "--haiku-model-id 'vmc/nix-haiku'" enabledHook.data;
assert hasModelProfile defaults.config.home.activation.toolbeltPi.data;
assert !(contains "--neon-model-id" defaults.config.home.activation.toolbeltPi.data);
assert !(contains "--haiku-model-id" defaults.config.home.activation.toolbeltPi.data);
assert !(hasModelProfile disabledHook.data);
assert activationOff.config.home.activation.toolbeltPi == null;
{
  enabled = enabledHook.data;
  disabled = disabledHook.data;
  cloud = cloudHook.data;
}
