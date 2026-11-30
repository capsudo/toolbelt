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
    concatMapStrings = fn: items: builtins.concatStringsSep "" (map fn items);
    escapeShellArg = arg: "'" + builtins.replaceStrings [ "'" ] [ "'\\''" ] arg + "'";
    types = {
      attrs = "attrs";
      bool = "bool";
      path = "path";
      listOf = type: { list = type; };
      str = "str";
      enum = values: { inherit values; };
      nullOr = type: { nullable = type; };
    };
    hm.dag.entryAfter = after: data: { inherit after data; };
  };
  pkgs = {
    nodejs_24 = nodeRoot;
    coreutils = coreutilsRoot;
    callPackage = _: _: rulerRoot;
    runCommand = name: _: script: "/fixture/${name}:${script}";
    writeText = _: _: overridesPath;
  };
  evaluateRules = rules: import ../rules/module.nix {
    inherit lib pkgs;
    config.programs.toolbelt-rules = rules // { enable = rules.enable or false; };
  };
  evaluate = { setup ? "local", modelDelegationInstructions ? false, modelProfileVirtualModels ? { neon = null; haiku = null; }, applyOnActivation ? true }: import ../pi/module.nix {
    inherit lib pkgs;
    config = {
      home.homeDirectory = "/fixture/home";
      programs.toolbelt-pi = {
        inherit piDir setup modelDelegationInstructions modelProfileVirtualModels applyOnActivation;
        enable = true;
        managePlugins = false;
        overrides = {};
      };
    };
  };
  enabled = evaluate { modelDelegationInstructions = true; modelProfileVirtualModels = { neon = "vmc/nix-neon"; haiku = "vmc/nix-haiku"; }; };
  disabled = evaluate { };
  cloud = evaluate { setup = "cloud"; };
  activationOff = evaluate { modelDelegationInstructions = true; applyOnActivation = false; };
  enabledHook = enabled.config.home.activation.toolbeltPi;
  disabledHook = disabled.config.home.activation.toolbeltPi;
  cloudHook = cloud.config.home.activation.toolbeltPi;
  standalone = evaluateRules { enable = true; setup = "local"; targetDir = "/fixture/standalone rules"; extraInstructions = [ ]; };
  enabledRules = evaluateRules enabled.config.programs.toolbelt-rules;
  enabledRulesHook = enabledRules.config.home.activation.toolbeltRules;
  disabledRulesHook = (evaluateRules disabled.config.programs.toolbelt-rules).config.home.activation.toolbeltRules;
  cloudRulesHook = (evaluateRules cloud.config.programs.toolbelt-rules).config.home.activation.toolbeltRules;
  standaloneHook = standalone.config.home.activation.toolbeltRules;
  contains = needle: haystack: builtins.replaceStrings [ needle ] [ "" ] haystack != haystack;
  hasModelDefinitions = contains "--model-definitions";
  hasDelegationInstructions = contains "models-delegation-instructions.md";
  hasRulerApply = contains "${rulerRoot}/dist/cli/index.js apply";
in
assert enabled.options.programs.toolbelt-pi.modelDelegationInstructions.default == false;
assert enabledHook.after == [ "linkGeneration" ];
assert hasModelDefinitions enabledHook.data;
assert hasModelDefinitions disabledHook.data;
assert hasModelDefinitions cloudHook.data;
assert !(hasRulerApply enabledHook.data);
assert hasDelegationInstructions enabledRulesHook.data;
assert !(hasDelegationInstructions disabledRulesHook.data);
assert !(hasDelegationInstructions cloudRulesHook.data);
assert hasRulerApply enabledRulesHook.data;
assert hasRulerApply disabledRulesHook.data;
assert hasRulerApply cloudRulesHook.data;
assert hasRulerApply standaloneHook.data;
assert !(hasModelDefinitions standaloneHook.data);
assert contains "--project-root '/fixture/standalone rules'" standaloneHook.data;
assert enabledRulesHook.after == [ "linkGeneration" "toolbeltPi" ];
assert contains "${../rules}/*.md" enabledRulesHook.data;
assert contains "${../rules}/*.md" cloudRulesHook.data;
assert contains "${../instructions/shared}/*.md" enabledRulesHook.data;
assert contains "${../instructions/shared}/*.md" cloudRulesHook.data;
assert contains "${../instructions/local}/*.md" enabledRulesHook.data;
assert !(contains "${../instructions/cloud}/*.md" enabledRulesHook.data);
assert contains "${../instructions/cloud}/*.md" cloudRulesHook.data;
assert !(contains "${../instructions/local}/*.md" cloudRulesHook.data);
assert contains "--neon-model-id 'vmc/nix-neon'" enabledHook.data;
assert contains "--haiku-model-id 'vmc/nix-haiku'" enabledHook.data;
assert !(contains "--neon-model-id" disabledHook.data);
assert !(contains "--haiku-model-id" disabledHook.data);
assert activationOff.config.home.activation.toolbeltPi == null;
assert activationOff.config.programs.toolbelt-rules == null;
{
  enabled = enabledHook.data;
  disabled = disabledHook.data;
  cloud = cloudHook.data;
  rules = standaloneHook.data;
}
