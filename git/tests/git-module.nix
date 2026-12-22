{ nixpkgs, home-manager }:
let
  pkgs = nixpkgs.legacyPackages.x86_64-linux;
  toolbelt = (import ../../flake.nix).outputs { inherit nixpkgs; };
  evaluate = settings: extra: (home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    modules = [
      toolbelt.git
      {
        home = {
          username = "fixture";
          homeDirectory = "/home/fixture";
          stateVersion = "26.05";
        };
        programs.toolbelt-git = settings;
      }
      extra
    ];
  }).config;

  disabled = evaluate { } { };
  ignores = evaluate { globalGitignored.enable = true; } { programs.git.ignores = [ "*.swp" ]; };
  worktrees = evaluate { symlinksInWorktree.enable = true; } { };
  both = evaluate { globalGitignored.enable = true; symlinksInWorktree.enable = true; } { };
  oldGit = evaluate { symlinksInWorktree.enable = true; } {
    programs.git.package = pkgs.git.overrideAttrs (_: {
      version = "2.53.0";
      __intentionallyOverridingVersion = true;
    });
  };
  gitConfig = both.xdg.configFile."git/config".source;
  gitIgnore = both.xdg.configFile."git/ignore".source;
in
assert !disabled.programs.git.enable;
assert ignores.programs.git.enable;
assert builtins.elem "*.swp" ignores.programs.git.ignores;
assert builtins.filter (pattern: pattern != "*.swp") ignores.programs.git.ignores == both.programs.git.ignores;
assert builtins.all (pattern: builtins.elem pattern both.programs.git.ignores) [
  "/codesync" "/.pi" "/AGENTS.md" "/.agents" "/.codex" "/.ai-memory.toml"
  "/.claude" "/CLAUDE.md" "/.gemini" "/GEMINI.md" "/.cursor" "/.opencode"
  ".private/" ".csvignore" "*.drv" "result" "*.py?" "__pycache__/" ".venv/" ".direnv"
];
assert !(ignores.programs.git.settings ? hook);
assert worktrees.programs.git.enable;
assert worktrees.programs.git.ignores == [ ];
assert worktrees.programs.git.settings.hook.toolbelt-worktree-files.event == "post-checkout";
assert !((both.programs.git.settings.core or { }) ? hooksPath);
assert !(builtins.tryEval oldGit.programs.git.enable).success;
{
  build = pkgs.runCommand "toolbelt-git-module-check" { nativeBuildInputs = [ pkgs.git ]; } ''
    bash ${./worktree-hook.sh} ${gitConfig} ${gitIgnore}
    touch "$out"
  '';
}
