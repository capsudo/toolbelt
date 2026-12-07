# Git module tests

Run `bash git/tests/worktree-hook.sh` with Git 2.54 or newer to test the hook in temporary repos. The [Home Manager check](git-module.nix) also runs the test with the generated Git config and ignore file.

```sh
nix build --impure --no-link --expr '
  (import ./git/tests/git-module.nix {
    nixpkgs = builtins.getFlake "github:NixOS/nixpkgs/nixos-26.05";
    home-manager = builtins.getFlake "github:nix-community/home-manager/release-26.05";
  }).build
'
```
