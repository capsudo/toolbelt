{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-skills;
  ruler = import ../ruler/package.nix { inherit pkgs; };

  # read metadata.setup from skill YAML frontmatter; defaults to "shared" when omitted
  readSkillSetup = path:
    let
      raw = builtins.replaceStrings [ "\r\n" ] [ "\n" ] (builtins.readFile path);
      lines = builtins.filter builtins.isString (builtins.split "\n" raw);
      step = state: line:
        if state.phase == "start" then
          if line == "---" then state // { phase = "frontmatter"; }
          else state // { phase = "done"; }
        else if state.phase == "frontmatter" then
          if line == "---" then state // { phase = "done"; }
          else if builtins.match "metadata:[ \t]*" line != null then state // { phase = "metadata"; }
          else state
        else if state.phase == "metadata" then
          if line == "---" then state // { phase = "done"; }
          else if line != "" && !(lib.hasPrefix " " line) then state // { phase = "frontmatter"; }
          else
            let
              matched = builtins.match " +setup:[ \t]*([a-z]+)[ \t]*" line;
            in
            if matched != null then state // { setup = builtins.head matched; }
            else state
        else
          state;
      parsed = builtins.foldl' step { phase = "start"; setup = "shared"; } lines;
    in
    assert builtins.elem parsed.setup [ "shared" "worker" "workstation" ];
    parsed.setup;

  # discover flat <name>.md skill files (and any <name>/SKILL.md directories), skipping non-skill entries such as module.nix and tests/
  entries = builtins.readDir ./.;
  isFlatSkill = name: entries.${name} == "regular" && lib.hasSuffix ".md" name;
  isDirSkill = name: entries.${name} == "directory" && builtins.pathExists (./. + "/${name}/SKILL.md");
  skillEntryName = name:
    if isFlatSkill name then lib.removeSuffix ".md" name
    else name;
  skillEntryPath = name:
    if isFlatSkill name then ./. + "/${name}"
    else ./. + "/${name}/SKILL.md";
  allSkillEntries = builtins.sort (a: b: skillEntryName a < skillEntryName b) (
    builtins.filter (name: isFlatSkill name || isDirSkill name) (builtins.attrNames entries)
  );
  selectedSkillEntries = builtins.filter (
    name:
    let
      skillSetup = readSkillSetup (skillEntryPath name);
    in
    skillSetup == "shared" || skillSetup == cfg.setup
  ) allSkillEntries;
  skillNames = map skillEntryName selectedSkillEntries;
  skillSources = map (name: "${./.}/${name}") selectedSkillEntries;

  # load per-skill external artifact mappings (scripts, profiles, etc.) from artifacts.json
  skillArtifacts = builtins.fromJSON (builtins.readFile ./artifacts.json);
  installSkillArtifacts = name:
    lib.concatMapStrings (item:
      let
        mode = item.mode or "644";
      in
      ''
        install -Dm${mode} ${../. + "/${item.src}"} "$out/skills/${name}/${item.dest}"
      ''
    ) (skillArtifacts.${name} or [ ]);

  builtSkills = pkgs.runCommand "toolbelt-agent-skills" { } ''
    bash ${../ruler/build-skills.sh} "$out" \
      ${lib.escapeShellArgs skillSources}
    ${lib.concatMapStrings installSkillArtifacts skillNames}
  '';
  createWorkstationMarker = pkgs.writeShellScriptBin "toolbelt-memory-init" ''
    export PATH=${lib.makeBinPath [ pkgs.coreutils pkgs.git ]}:$PATH
    exec ${pkgs.bash}/bin/bash ${../ai-memory/scripts}/create-workstation-marker.sh "$@"
  '';
in
{
  options.programs.toolbelt-skills = {
    enable = lib.mkEnableOption "Toolbelt skills delivered by ruler";

    setup = lib.mkOption {
      type = lib.types.enum [ "worker" "workstation" ];
      default = "workstation";
      description = "Target setup used to filter skills by metadata.setup in skill frontmatter.";
    };

    agentDir = lib.mkOption {
      type = lib.types.str;
      default = "${config.home.homeDirectory}/.pi/agent";
      description = "Previous pi directory for cleanup of toolbelt skill symlinks outside the home directory.";
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = [{
      assertion = lib.hasPrefix "/" cfg.agentDir;
      message = "programs.toolbelt-skills.agentDir must be an absolute path";
    }];

    home.packages = lib.optional (cfg.setup == "workstation") createWorkstationMarker;
    home.activation.toolbeltSkills = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
      # use the ruler skills API alone so skills can be enabled without generating ~/AGENTS.md
      run ${pkgs.nodejs_24}/bin/node --input-type=module -e '
        import { symlinkSync, unlinkSync } from "node:fs";
        import { propagateSkillsForCodex } from "${ruler}/dist/core/SkillsProcessor.js";

        const home = process.argv[1];
        const source = home + "/.ruler";
        // ruler reads skills only from <project-root>/.ruler/skills, not XDG_CONFIG_HOME
        symlinkSync(process.argv[2], source);
        try {
          await propagateSkillsForCodex(home, { dryRun: false });
        } finally {
          unlinkSync(source);
        }
      ' ${lib.escapeShellArg config.home.homeDirectory} ${builtSkills}

      # home manager removes obsolete home.file links, but not links installed outside $HOME
      ${lib.optionalString (!lib.hasPrefix "${config.home.homeDirectory}/" cfg.agentDir) ''
        for legacy in ${lib.escapeShellArg "${cfg.agentDir}/skills"}/*; do
          if [ -L "$legacy" ]; then
            case "$(readlink -- "$legacy")" in
              /nix/store/*-toolbelt-agent-skills/"$(basename -- "$legacy")") run rm -- "$legacy" ;;
            esac
          fi
        done
      ''}
    '';
  };
}
