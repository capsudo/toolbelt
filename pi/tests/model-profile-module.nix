# evaluate the opt-in activation commands without importing Home Manager or building a closure.
{ piDir ? "/fixture/pi agent", nodeRoot ? "/fixture/node", overridesPath ? "/fixture/overrides.json" }:
let
  lib = {
    hasPrefix = prefix: text: builtins.substring 0 (builtins.stringLength prefix) text == prefix;
    mkEnableOption = _: { default = false; };
    mkOption = option: option;
    mkIf = enabled: value: if enabled then value else null;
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
  evaluate = modelProfile: modelProfileVirtualModels: applyOnActivation: import ../module.nix {
    inherit lib;
    pkgs = {
      nodejs_24 = nodeRoot;
      writeText = _: _: overridesPath;
    };
    config = {
      home.homeDirectory = "/fixture/home";
      programs.toolbelt-pi = {
        inherit piDir modelProfile modelProfileVirtualModels applyOnActivation;
        enable = true;
        setup = "local";
        managePlugins = false;
        overrides = {};
      };
    };
  };
  enabled = evaluate "neon-haiku" { neon = "vmc/nix-neon"; haiku = "vmc/nix-haiku"; } true;
  defaults = evaluate "neon-haiku" { neon = null; haiku = null; } true;
  disabled = evaluate null { neon = null; haiku = null; } true;
  activationOff = evaluate "neon-haiku" { neon = null; haiku = null; } false;
  enabledHook = enabled.config.home.activation.toolbeltPi;
  disabledHook = disabled.config.home.activation.toolbeltPi;
  hasModelProfile = text: builtins.replaceStrings [ "--model-profile 'neon-haiku'" ] [ "" ] text != text;
in
assert enabled.options.programs.toolbelt-pi.modelProfile.default == null;
assert enabledHook.after == [ "linkGeneration" ];
assert hasModelProfile enabledHook.data;
assert builtins.replaceStrings [ "--neon-model-id 'vmc/nix-neon'" ] [ "" ] enabledHook.data != enabledHook.data;
assert builtins.replaceStrings [ "--haiku-model-id 'vmc/nix-haiku'" ] [ "" ] enabledHook.data != enabledHook.data;
assert hasModelProfile defaults.config.home.activation.toolbeltPi.data;
assert builtins.replaceStrings [ "--neon-model-id" "--haiku-model-id" ] [ "" "" ] defaults.config.home.activation.toolbeltPi.data == defaults.config.home.activation.toolbeltPi.data;
assert !(hasModelProfile disabledHook.data);
assert activationOff.config.home.activation.toolbeltPi == null;
{
  enabled = enabledHook.data;
  disabled = disabledHook.data;
}
