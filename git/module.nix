{ config, lib, pkgs, ... }:
let
  cfg = config.programs.toolbelt-git;
  gitPackage = config.programs.git.package;
  # global gitignored files, not symlinked on worktree creation
  globalGitignoredWithoutSymlinkInWorktree = [
    ".csvignore"
    ".private/"
    "*.drv"
    "result"
    "*.py?"
    "__pycache__/"
    ".venv/"
    ".direnv"
  ];
  # global gitignored files + symlinked on worktree creation
  globalGitignoredWithSymlinkInWorktree = [
    "codesync"
    ".pi"
    "AGENTS.md"
    ".agents"
    ".codex"
    ".ai-memory.toml"
    ".claude"
    "CLAUDE.md"
    ".gemini"
    "GEMINI.md"
    ".cursor"
    ".opencode"
  ];
  # hook to symlink files in list above on worktree creation
  postCheckout = pkgs.writeShellScript "toolbelt-git-post-checkout" ''
    export PATH=${lib.makeBinPath [ gitPackage pkgs.coreutils ]}
    exec ${pkgs.bash}/bin/bash ${./symlink-worktree-files.sh} "$@" ${lib.escapeShellArgs globalGitignoredWithSymlinkInWorktree}
  '';
in
{
  options.programs.toolbelt-git = {
    globalGitignored.enable = lib.mkEnableOption "Toolbelt user-wide Git ignore rules";
    symlinksInWorktree.enable = lib.mkEnableOption "symlinks to ignored paths from the main checkout in new Git worktrees";
  };

  config = lib.mkMerge [
    (lib.mkIf (cfg.globalGitignored.enable || cfg.symlinksInWorktree.enable) {
      programs.git.enable = true;
    })
    (lib.mkIf cfg.globalGitignored.enable {
      # omit the trailing slash so the same rule matches a directory and its symlink
      programs.git.ignores = globalGitignoredWithoutSymlinkInWorktree ++ map (path: "/${path}") globalGitignoredWithSymlinkInWorktree;
    })
    (lib.mkIf cfg.symlinksInWorktree.enable {
      assertions = [{
        assertion = gitPackage != null && lib.versionAtLeast (lib.getVersion gitPackage) "2.54";
        message = "programs.toolbelt-git.symlinksInWorktree.enable requires programs.git.package to provide Git 2.54 or newer.";
      }];
    })
    (lib.mkIf (cfg.symlinksInWorktree.enable && gitPackage != null) {
      programs.git.settings.hook.toolbelt-worktree-files = {
        event = "post-checkout";
        command = lib.escapeShellArg "${postCheckout}";
      };
    })
  ];
}
