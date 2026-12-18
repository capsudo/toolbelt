# Version control

Gitignore commonly ignored files and extra paths to gitignore + symlink on worktree creation (from main to auxiliary).

## Global gitignores

[module](../git/module.nix) lists **paths to ignore globally**, such as:

commonly ignored files<sup>[1]</sup>:
- `.venv/`
- `.direnv`
- `.private/`
- `__pycache__/`
- ...

specific paths<sup>[2]</sup>:
- `codesync/`
- `.ai-memory.toml`
- `AGENTS.md`
- `.pi/`
- `.codex/`
- ... (many other agent files)

This can be enabled with `globalGitignored.enable = true`.

[1] defined as `globalGitignoredWithoutSymlinkInWorktree`.<br/>
[2] defined as `globalGitignoredWithSymlinkInWorktree`.<br/>

## Worktrees setup

Worktree directories are sibling of the main checkout, eg. `path/to/<project-name>.worktrees/` if main folder is `path/to/<project-name>/`.

[module](../git/module.nix) **symlinks specific paths<sup>[1]</sup> on worktree creation**, using a `post-checkout` git hook.

This can be enabled with `symlinksInWorktree.enable = true`.

> when only `symlinksInWorktree` is enabled but `globalGitignored` is not, the hook can only symlink paths <sup>[1]</sup> that are gitignored in another way<sup>[2]</sup>.

This makes *useful* untracked files available in each new worktree.
For instance, files in codesync/<sup>[3]</sup> can be accessed in the IDE from any worktree.

> [!TIP]
> `post-checkout` hook checks paths before creating symlinks using `git` (cf. [symlink-worktree-files.sh](../git/symlink-worktree-files.sh)).<br/>
> To do so it uses its own git<sup>[4]</sup>, likely not the one used by the program creating the worktree.

[1] defined as `globalGitignoredWithSymlinkInWorktree`.<br/>
[2] e.g. local `.gitignore`.<br/>
[3] rclone/pCloud sync is done on main worktree while auxiliary worktrees<sup>&#42;</sup> have symlinks.<br/>
[4] It uses HM `programs.git.package`.

*<sup>&#42;</sup> aka linked worktrees.*

## Enable

Import and enable `toolbelt.git` in HM configuration:

```nix
{
  imports = [ toolbelt.git ];
  programs.toolbelt-git = {
    # ignore commonly ignored files + specific paths globally
    globalGitignored.enable = true;
    # symlink specific paths on worktree creation
    symlinksInWorktree.enable = true;
  };
}
```

> [!WARNING]
> [Worktree setup](#worktree-setup) (symlinksInWorktree.enable = true) requires [Git 2.54 or newer](https://git-scm.com/docs/git-hook/2.54.0). This applies wherever `git worktree add` runs, including git invoked by ADE or IDE. Otherwise the git hook is skipped without blocking worktree creation.