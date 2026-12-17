{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-skills;
  ruler = import ../ruler/package.nix { inherit pkgs; };
  skillNames = [ "write-readme" ] ++ lib.optionals (cfg.setup == "workstation") [ "create-worker" "update-workers" ];
  skillSources = map (name: "${./.}/${name}") skillNames;
  builtSkills = pkgs.runCommand "toolbelt-agent-skills" { nativeBuildInputs = [ pkgs.nodejs_24 ]; } ''
    bash ${../ruler/build-skills.sh} ${ruler}/dist/cli/index.js "$out" \
      ${lib.escapeShellArgs skillSources}
    ${lib.optionalString (cfg.setup == "workstation") ''
      install -Dm755 ${../worker/provision-worker.sh} "$out/create-worker/scripts/provision-worker.sh"
      install -Dm644 ${../worker/worker-repo.sh} "$out/create-worker/scripts/worker-repo.sh"
      install -Dm644 ${../worker/worker-tailscale-certs.sh} "$out/create-worker/scripts/worker-tailscale-certs.sh"
      install -Dm644 ${../worker/worker-ssh-config.sh} "$out/create-worker/scripts/worker-ssh-config.sh"
      install -Dm644 ${../worker/worker-vscode-trust.sh} "$out/create-worker/scripts/worker-vscode-trust.sh"
      install -Dm644 ${../worker/sync-worker-auth.sh} "$out/create-worker/scripts/sync-worker-auth.sh"
      install -Dm644 ${../worker/refresh-antigravity-provider.mjs} "$out/create-worker/scripts/refresh-antigravity-provider.mjs"
      install -Dm644 ${../worker/profiles/worker.json} "$out/create-worker/profiles/worker.json"
      install -Dm644 ${../worker/profiles/worker-docker.json} "$out/create-worker/profiles/worker-docker.json"
    ''}
  '';
  agentDirInHome = lib.hasPrefix "${config.home.homeDirectory}/" cfg.agentDir;
  skillLink = name: "${cfg.agentDir}/skills/${name}";
  buildSkill = name: "${builtSkills}/${name}";
in
{
  options.programs.toolbelt-skills = {
    enable = lib.mkEnableOption "Toolbelt skills packaged by Ruler";

    setup = lib.mkOption {
      type = lib.types.enum [ "worker" "workstation" ];
      default = "workstation";
      description = "Install the create-worker and update-workers skills only in the workstation setup.";
    };

    agentDir = lib.mkOption {
      type = lib.types.str;
      default = "${config.home.homeDirectory}/.pi/agent";
      description = "Absolute path to the agent directory. Skills are installed in its skills subdirectory.";
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = [{
      assertion = lib.hasPrefix "/" cfg.agentDir;
      message = "programs.toolbelt-skills.agentDir must be an absolute path";
    }];

    home.file = lib.mkIf agentDirInHome (lib.genAttrs (map skillLink skillNames) (
      target: { source = buildSkill (baseNameOf target); }
    ));

    home.activation.toolbeltSkills = lib.mkIf (!agentDirInHome) (lib.hm.dag.entryAfter [ "writeBoundary" ] ''
      run mkdir -p ${lib.escapeShellArg "${cfg.agentDir}/skills"}
      ${lib.concatMapStrings (name: ''
        target=${lib.escapeShellArg (skillLink name)}
        if [ -L "$target" ]; then
          case "$(readlink -- "$target")" in
            /nix/store/*-toolbelt-agent-skills/${name}) ;;
            *) echo "toolbelt-skills: refusing to replace unmanaged link $target" >&2; exit 1 ;;
          esac
        elif [ -e "$target" ]; then
          echo "toolbelt-skills: refusing to replace unmanaged skill $target" >&2
          exit 1
        fi
        run ln -sfnT ${lib.escapeShellArg (buildSkill name)} "$target"
      '') skillNames}
      ${lib.optionalString (cfg.setup == "worker") ''
        for old_name in cloud-project worker-project; do
          legacy=${lib.escapeShellArg cfg.agentDir}/skills/$old_name
          if [ -L "$legacy" ]; then
            case "$(readlink -- "$legacy")" in
              /nix/store/*-toolbelt-agent-skills/"$old_name") run rm -- "$legacy" ;;
            esac
          fi
        done
      ''}
    '');
  };
}
