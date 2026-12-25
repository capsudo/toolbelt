{
  description = "pi setup for workers/workstation";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
  };

  outputs = { nixpkgs, ... }:
    let
      systems = [ "x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin" ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      agy = import ./agy/module.nix;
      codex = import ./codex/module.nix;
      pi = import ./pi/module.nix;
      t3 = import ./t3/module.nix;
      ruler = ./ruler/module.nix;
      rules = ./rules/module.nix;
      skills = ./skills/module.nix;
      git = ./git/module.nix;
      instructions = ./instructions/module.nix;
      hub = ./hub/module.nix;

      packages = forAllSystems (pkgs: {
        t3code = pkgs.callPackage ./packages/t3code.nix { };
      });
    };
}
