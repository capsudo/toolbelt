# patched t3code package (nixpkgs PR #589125 antigravity fix + per-provider permission defaults).
{ callPackage }:
let
  # t3code from nixpkgs PR #589125 for antigravity background-task fix
  nixpkgsT3Update = builtins.fetchTarball {
    url = "https://codeload.github.com/NixOS/nixpkgs/tar.gz/d5dbc9d8807103bc1d83c841aeb565c49675d7d6";
    sha256 = "sha256-SjjiYcTAnF2fMjYTfDaIJm9ro+3/YAFjhFnlHFfv16A=";
  };
  recipe = "${nixpkgsT3Update}/pkgs/by-name/t3/t3code";
  upstream = callPackage "${recipe}/unwrapped.nix" { };
  patched = upstream.overrideAttrs (previous: {
    # per-provider permission defaults
    patches = (previous.patches or [ ]) ++ [ ./t3code-provider-permissions.patch ];
  });
in
callPackage "${recipe}/package.nix" { t3code-unwrapped = patched; }
