# evaluate both install paths without activating a Home Manager profile.
let
  lib = {
    hasPrefix = prefix: value: builtins.substring 0 (builtins.stringLength prefix) value == prefix;
    optionalString = enabled: value: if enabled then value else "";
    optional = enabled: value: if enabled then [ value ] else [ ];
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
  pkgs = {
    nodejs_24 = "/fixture/node";
    callPackage = _: _: "/fixture/ruler";
    runCommand = name: _: script:
      if builtins.match ".*build-skills.sh.*" script != null then "/nix/store/mock-${name}"
      else throw "Ruler skill build not selected";
  };
  instantiate = config: import ../module.nix { inherit lib pkgs config; };
  baseConfig = {
    home.homeDirectory = "/data/home";
    programs.toolbelt-pi.piDir = "/custom/pi";
  };
  defaultSetup = (instantiate baseConfig).options.programs.toolbelt-skills.setup.default;
  defaultAgentDir = (instantiate baseConfig).options.programs.toolbelt-skills.agentDir.default;
  evaluate = setup: agentDir: enable: (instantiate (baseConfig // {
    programs = baseConfig.programs // { toolbelt-skills = { inherit enable setup agentDir; }; };
  })).config;
  workstation = evaluate defaultSetup defaultAgentDir true;
  worker = evaluate "worker" "/data/pi" true;
  disabled = evaluate "worker" "/data/pi" false;
  activation = worker.home.activation.toolbeltSkills;
  contains = needle: text: builtins.replaceStrings [ needle ] [ "" ] text != text;
in
assert defaultSetup == "workstation";
assert defaultAgentDir == "/data/home/.pi/agent";
assert disabled == null;
assert workstation.home.file."/data/home/.pi/agent/skills/write-readme".source == "/nix/store/mock-toolbelt-agent-skills/write-readme";
assert workstation.home.file."/data/home/.pi/agent/skills/create-worker".source == "/nix/store/mock-toolbelt-agent-skills/create-worker";
assert workstation.home.activation.toolbeltSkills == null;
assert worker.home.file == null;
assert activation.after == [ "writeBoundary" ];
assert contains "/data/pi/skills/write-readme" activation.data;
assert !(contains "/data/pi/skills/create-worker" activation.data);
assert contains "cloud-project worker-project" activation.data;
true
