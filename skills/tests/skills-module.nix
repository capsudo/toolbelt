# evaluate both install paths without activating a Home Manager profile.
let
  lib = {
    makeBinPath = values: builtins.concatStringsSep ":" values;
    hasPrefix = prefix: value: builtins.substring 0 (builtins.stringLength prefix) value == prefix;
    hasSuffix = suffix: value:
      let
        len = builtins.stringLength value;
        slen = builtins.stringLength suffix;
      in
      len >= slen && builtins.substring (len - slen) slen value == suffix;
    removeSuffix = suffix: value:
      if lib.hasSuffix suffix value then
        builtins.substring 0 (builtins.stringLength value - builtins.stringLength suffix) value
      else
        value;
    optionalString = enabled: value: if enabled then value else "";
    optional = enabled: value: if enabled then [ value ] else [ ];
    optionals = enabled: values: if enabled then values else [ ];
    mkIf = enabled: value: if enabled then value else null;
    mkEnableOption = _: { default = false; };
    mkOption = value: value;
    types = { enum = values: values; str = "str"; };
    genAttrs = names: f: builtins.listToAttrs (map (name: { inherit name; value = f name; }) names);
    escapeShellArg = value: "'${value}'";
    escapeShellArgs = values: builtins.concatStringsSep " " (map lib.escapeShellArg values);
    concatMapStrings = f: values: builtins.concatStringsSep "" (map f values);
    hm.dag.entryAfter = after: data: { inherit after data; };
  };
  contains = needle: text: builtins.replaceStrings [ needle ] [ "" ] text != text;
  artifacts = builtins.fromJSON (builtins.readFile ../artifacts.json);
  createWorkerFiles = map (item: item.dest) artifacts.create-worker;
  pkgsFor = setup: {
    coreutils = "/fixture/coreutils";
    git = "/fixture/git";
    bash = "/fixture/bash";
    writeShellScriptBin = name: script:
      assert contains "create-workstation-marker.sh" script;
      name;
    nodejs_24 = "/fixture/node";
    callPackage = _: _: "/fixture/ruler";
    runCommand = name: _: script:
      assert contains "build-skills.sh" script;
      assert builtins.all (path:
        if setup == "workstation" then contains "\"$out/skills/create-worker/${path}\"" script
        else !(contains (baseNameOf path) script)
      ) createWorkerFiles;
      "/nix/store/mock-${name}:${script}";
  };
  instantiate = setup: config: import ../module.nix {
    inherit lib config;
    pkgs = pkgsFor setup;
  };
  baseConfig = {
    home.homeDirectory = "/data/home";
    programs.toolbelt-pi.piDir = "/custom/pi";
  };
  defaultOptions = (instantiate "workstation" baseConfig).options.programs.toolbelt-skills;
  defaultSetup = defaultOptions.setup.default;
  defaultAgentDir = defaultOptions.agentDir.default;
  evaluate = setup: agentDir: enable: (instantiate setup (baseConfig // {
    programs = baseConfig.programs // { toolbelt-skills = { inherit enable setup agentDir; }; };
  })).config;
  workstation = evaluate defaultSetup defaultAgentDir true;
  worker = evaluate "worker" "/data/pi" true;
  disabled = evaluate "worker" "/data/pi" false;
  activation = worker.home.activation.toolbeltSkills;
  workstationActivation = workstation.home.activation.toolbeltSkills.data;
in
assert defaultSetup == "workstation";
assert defaultAgentDir == "/data/home/.pi/agent";
assert disabled == null;
assert workstation.home.packages == [ "toolbelt-memory-init" ];
assert worker.home.packages == [ ];
assert !(workstation.home ? file);
assert !(worker.home ? file);
assert activation.after == [ "linkGeneration" ];
assert contains "SkillsProcessor.js" activation.data;
assert contains "write-readme.md" activation.data;
assert builtins.all (name:
  contains "/${name}.md" workstationActivation && !(contains "/${name}.md" activation.data)
) [ "create-worker" "update-workers" "delete-worker" "create-ai-memory-marker" ];
assert contains "/data/pi/skills" activation.data;
assert !(contains "ln -sfnT" activation.data);
true
