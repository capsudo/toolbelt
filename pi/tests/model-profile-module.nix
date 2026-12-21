# evaluate the opt-in activation commands without importing Home Manager or building a closure.
{ piDir ? "/fixture/pi agent", nodeRoot ? "/fixture/node", coreutilsRoot ? "/fixture/coreutils", rulerRoot ? "/fixture/ruler", overridesPath ? "/fixture/overrides.json" }:
let
  lib = {
    hasPrefix = prefix: text: builtins.substring 0 (builtins.stringLength prefix) text == prefix;
    hasSuffix = suffix: text:
      let offset = builtins.stringLength text - builtins.stringLength suffix;
      in offset >= 0 && builtins.substring offset (builtins.stringLength suffix) text == suffix;
    removePrefix = prefix: text: builtins.substring (builtins.stringLength prefix) (-1) text;
    removeSuffix = suffix: text: builtins.substring 0 (builtins.stringLength text - builtins.stringLength suffix) text;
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
    config.home.homeDirectory = "/fixture/home";
    config.programs.toolbelt-ruler = {
      inputFiles = [ ];
      piInputFiles = [ ];
      extraAgyHomes = [ ];
    } // ruler;
  };
  # include the source comments added by ruler in the agy 24 KB limit
  fitsAgyLimit = index: files:
    let
      section = name: text: "\n\n<!-- Source: ruler/${name} -->\n\n${text}\n";
      instructions = lib.concatMapStrings (file: section (baseNameOf file) (builtins.readFile file)) files;
    in
    builtins.stringLength (instructions + section "syntax-rules.md" index) < 24000;
  syntaxRules = import ../../rules/module.nix {
    inherit lib;
    pkgs.writeTextDir = name: text:
      assert name == "syntax-rules.md";
      assert contains "~/.config/toolbelt/rules/" text;
      assert contains "chat replies, code, comments and documentation" text;
      assert contains "Before writing, read the examples for each applicable rule" text;
      assert contains "ID|Title|Description|Importance|Applicability|Level|Reason" text;
      assert contains "brace-spacing|Put spaces inside JavaScript import and object braces|Use spaces inside braces for named imports, object literals and destructuring.|L|JavaScript|Expression.|The same spacing is used for all three forms." text;
      assert contains "<br>- Keep the directory tree shallow." text;
      assert contains "Splitting files can work against unique names and shallow trees" text;
      assert !(contains "### Examples" text);
      assert !(contains "node:fs" text);
      assert !(contains "rule-template" text);
      assert builtins.all (file: contains "\n${lib.removeSuffix ".md" (baseNameOf file)}|" text) (builtins.attrNames syntaxRules.config.home.file);
      assert builtins.all (inputs: fitsAgyLimit text inputs.inputFiles) [ workerInputs workstationInputs ];
      "/fixture/index";
    config.programs.toolbelt-rules.enable = true;
  };
  evaluateInstructions = setup: import ../../instructions/module.nix {
    inherit lib;
    config.programs.toolbelt-instructions = { inherit setup; enable = true; };
  };
  evaluate = { setup ? "workstation", modelDelegationInstructions ? false, applyOnActivation ? true }: import ../module.nix {
    inherit lib pkgs;
    config = {
      home.homeDirectory = "/fixture/home";
      programs.toolbelt-pi = {
        inherit piDir setup modelDelegationInstructions applyOnActivation;
        enable = true;
        managePlugins = false;
        enableCodespaceBridge = false;
        overrides = {};
      };
    };
  };
  enabled = evaluate { modelDelegationInstructions = true; };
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
  combinedRuler = evaluateRuler (piInputs // {
    inputFiles = rulesInputs.inputFiles ++ workerInputs.inputFiles;
    extraAgyHomes = [ ".t3/agy" ];
  });
  workstationHook = (evaluateRuler (workstationInputs // { piDir = piDir; })).config.home.activation.toolbeltRuler;
  combinedHook = combinedRuler.config.home.activation.toolbeltRuler;
  standaloneHook = (evaluateRuler (rulesInputs // { piDir = "/fixture/standalone rules"; })).config.home.activation.toolbeltRuler;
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
assert names piInputs.piInputFiles == [ "models-delegation-instructions.md" ];
assert piInputs.enable && piInputs.piDir == piDir;
assert valid piOnlyRuler;
assert valid combinedRuler;
assert !(combinedRuler.config.home ? file);
assert !(contains "--agents codex" piOnlyRuler.config.home.activation.toolbeltRuler.data);
assert !(contains "--agents antigravity" piOnlyRuler.config.home.activation.toolbeltRuler.data);
assert contains "ask-before-heavy-commands.md" workstationHook.data;
assert !(contains "sandbox-workspace.md" workstationHook.data);
assert contains "--agents codex" combinedHook.data;
assert contains "--agents antigravity" combinedHook.data;
assert contains "--agents pi" combinedHook.data;
assert builtins.all (home: contains "/fixture/home/${home}" combinedHook.data) [ ".codex" ".gemini" ".t3/agy" ];
assert contains "--agents antigravity" standaloneHook.data;
assert contains "--agents codex" standaloneHook.data;
assert !(valid (evaluateRuler (piInputs // { piInputFiles = piInputs.piInputFiles ++ piInputs.piInputFiles; })));
assert !(valid (evaluateRuler (piInputs // { piInputFiles = [ ]; })));
assert rulesInputs.enable && workstationInputs.enable && workerInputs.enable;
assert builtins.all (includes "project-specific-instructions.md") [ workstationInputs workerInputs ];
assert names rulesInputs.inputFiles == [ "syntax-rules.md" ];
assert syntaxRules.config.home.file.".config/toolbelt/rules/brace-spacing.md".source == ../../rules/brace-spacing.md;
assert !(syntaxRules.config.home.file ? ".config/toolbelt/rules/rule-template.md");
assert !(includes "syntax-rules.md" workstationInputs) && !(includes "syntax-rules.md" workerInputs);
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
assert contains "syntax-rules.md" combinedHook.data;
assert !(contains "brace-spacing.md" combinedHook.data);
assert contains "sandbox-workspace.md" combinedHook.data;
assert !(contains "--model-profile" enabledHook.data);
assert !(contains "--neon-model-id" enabledHook.data);
assert !(contains "--haiku-model-id" enabledHook.data);
assert !(enabled.options.programs.toolbelt-pi ? modelProfileVirtualModels);
assert activationOff.config.home.activation.toolbeltPi == null;
assert activationOff.config.programs.toolbelt-ruler == null;
{
  enabled = enabledHook.data;
  disabled = disabledHook.data;
  worker = workerHook.data;
  rules = standaloneHook.data;
  combined = combinedHook.data;
}
