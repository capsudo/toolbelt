# evaluate the opt-in activation commands without importing Home Manager or building a closure.
{ piDir ? "/fixture/pi agent", nodeRoot ? "/fixture/node", coreutilsRoot ? "/fixture/coreutils", rulerRoot ? "/fixture/ruler", overridesPath ? "/fixture/overrides.json" }:
let
  lib = {
    hasPrefix = prefix: text: builtins.substring 0 (builtins.stringLength prefix) text == prefix;
    hasSuffix = suffix: text:
      let offset = builtins.stringLength text - builtins.stringLength suffix;
      in offset >= 0 && builtins.substring offset (builtins.stringLength suffix) text == suffix;
    unique = items: builtins.foldl' (acc: item: if builtins.elem item acc then acc else acc ++ [ item ]) [ ] items;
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
  evaluateRuler = ruler: import ../../ruler/module.nix {
    inherit lib pkgs;
    config.programs.toolbelt-ruler = ruler;
  };
  syntaxRules = import ../../rules/module.nix {
    inherit lib;
    config.programs.toolbelt-rules.enable = true;
  };
  evaluateInstructions = setup: import ../../instructions/module.nix {
    inherit lib;
    config.programs.toolbelt-instructions = { inherit setup; enable = true; };
  };
  evaluate = { setup ? "workstation", modelDelegationInstructions ? false, modelProfileVirtualModels ? { neon = null; haiku = null; }, applyOnActivation ? true }: import ../module.nix {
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
  worker = evaluate { setup = "worker"; };
  activationOff = evaluate { modelDelegationInstructions = true; applyOnActivation = false; };
  enabledHook = enabled.config.home.activation.toolbeltPi;
  disabledHook = disabled.config.home.activation.toolbeltPi;
  workerHook = worker.config.home.activation.toolbeltPi;
  rulesInputs = syntaxRules.config.programs.toolbelt-ruler;
  workstationInputs = (evaluateInstructions "workstation").config.programs.toolbelt-ruler;
  workerInputs = (evaluateInstructions "worker").config.programs.toolbelt-ruler;
  piInputs = enabled.config.programs.toolbelt-ruler;
  combinedRuler = evaluateRuler (piInputs // { inputFiles = rulesInputs.inputFiles ++ workerInputs.inputFiles ++ piInputs.inputFiles; });
  combinedHook = combinedRuler.config.home.activation.toolbeltRuler;
  standaloneHook = (evaluateRuler (rulesInputs // { targetDir = "/fixture/standalone rules"; })).config.home.activation.toolbeltRuler;
  piOnlyRuler = evaluateRuler piInputs;
  names = files: map (file: baseNameOf (toString file)) files;
  includes = file: inputs: builtins.elem file (names inputs.inputFiles);
  valid = ruler: builtins.all (check: check.assertion) ruler.config.assertions;
  contains = needle: haystack: builtins.replaceStrings [ needle ] [ "" ] haystack != haystack;
  hasModelDefinitions = contains "--model-definitions";
  hasRulerApply = contains "${rulerRoot}/dist/cli/index.js apply";
in
assert enabled.options.programs.toolbelt-pi.modelDelegationInstructions.default == false;
assert !(builtins.elem ../../skills/module.nix enabled.imports);
assert !(enabled.config.programs ? toolbelt-skills);
assert !(worker.config.programs ? toolbelt-skills);
assert enabled.options.programs.toolbelt-pi.setup.type.values == [ "worker" "workstation" ];
assert contains "--setup 'workstation'" enabledHook.data;
assert contains "--setup 'worker'" workerHook.data;
assert enabled.options.programs.toolbelt-pi.enableCodespaceBridge.default == false;
assert enabled.config.home.activation.toolbeltPiCodespaces == null;
assert worker.config.home.activation.toolbeltPiCodespaces == null;
assert enabledHook.after == [ "linkGeneration" ];
assert hasModelDefinitions enabledHook.data;
assert hasModelDefinitions disabledHook.data;
assert hasModelDefinitions workerHook.data;
assert !(hasRulerApply enabledHook.data);
assert disabled.config.programs.toolbelt-ruler == null;
assert worker.config.programs.toolbelt-ruler == null;
assert names piInputs.inputFiles == [ "models-delegation-instructions.md" ];
assert piInputs.enable && piInputs.targetDir == piDir;
assert valid piOnlyRuler;
assert valid combinedRuler;
assert !(valid (evaluateRuler (piInputs // { inputFiles = piInputs.inputFiles ++ piInputs.inputFiles; })));
assert !(valid (evaluateRuler (piInputs // { inputFiles = [ ]; })));
assert rulesInputs.enable && workstationInputs.enable && workerInputs.enable;
assert includes "brace-spacing.md" rulesInputs;
assert !(includes "rule-template.md" rulesInputs);
assert !(includes "syntax-rules.md" rulesInputs);
assert includes "syntax-rules.md" workstationInputs && includes "syntax-rules.md" workerInputs;
assert includes "ask-before-heavy-commands.md" workstationInputs;
assert includes "create-worker.md" workstationInputs;
assert !(includes "create-worker.md" workerInputs);
assert includes "sandbox-workspace.md" workerInputs;
assert !(includes "sandbox-workspace.md" workstationInputs);
assert !(includes "ask-before-heavy-commands.md" workerInputs);
assert !(includes "brace-spacing.md" workstationInputs) && !(includes "brace-spacing.md" workerInputs);
assert hasRulerApply combinedHook.data;
assert hasRulerApply standaloneHook.data;
assert !(hasModelDefinitions standaloneHook.data);
assert contains "--project-root '/fixture/standalone rules'" standaloneHook.data;
assert combinedHook.after == [ "linkGeneration" "toolbeltPi" ];
assert contains "models-delegation-instructions.md" combinedHook.data;
assert contains "brace-spacing.md" combinedHook.data;
assert contains "sandbox-workspace.md" combinedHook.data;
assert contains "--neon-model-id 'vmc/nix-neon'" enabledHook.data;
assert contains "--haiku-model-id 'vmc/nix-haiku'" enabledHook.data;
assert !(contains "--neon-model-id" disabledHook.data);
assert !(contains "--haiku-model-id" disabledHook.data);
assert activationOff.config.home.activation.toolbeltPi == null;
assert activationOff.config.programs.toolbelt-ruler == null;
{
  enabled = enabledHook.data;
  disabled = disabledHook.data;
  worker = workerHook.data;
  rules = standaloneHook.data;
  combined = combinedHook.data;
}
