{
  description = "NixOS incus container configuration for project workers";

  nixConfig = {
    extra-substituters = [ "https://cache.numtide.com" ];
    extra-trusted-public-keys = [ "niks3.numtide.com-1:DTx8wZduET09hRmMtKdQDxNNthLQETkc/yaX7M4qK0g=" ];
  };

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
    home-manager = {
      url = "github:nix-community/home-manager/release-26.11";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    toolbelt.url = "github:capsudo/toolbelt/master";
    # pin numtide/llm-agents.nix to a revision shipping pi 1.10.0; keep its locked nixpkgs for binary cache hits.
    llm-agents.url = "github:numtide/llm-agents.nix/74eb504725e496cc94f6b8d9092ec09bda4a009e";
  };

  outputs = { nixpkgs, home-manager, toolbelt, llm-agents, ... }:
    let
      system = "x86_64-linux";
      # allow only antigravity-cli as unfree instead of enabling all unfree packages.
      pkgs = import nixpkgs {
        inherit system;
        config.allowUnfreePredicate = pkg: nixpkgs.lib.getName pkg == "antigravity-cli";
      };

      # fetch t3 server package from nixpkgs PR #589125 for the antigravity background-task fix.
      nixpkgsT3Update = builtins.fetchTarball {
        url = "https://codeload.github.com/NixOS/nixpkgs/tar.gz/d5dbc9d8807103bc1d83c841aeb565c49675d7d6";
        sha256 = "sha256-SjjiYcTAnF2fMjYTfDaIJm9ro+3/YAFjhFnlHFfv16A=";
      };

      upstreamT3Server = pkgs.callPackage "${nixpkgsT3Update}/pkgs/by-name/t3/t3code/unwrapped.nix" { };

      baseModules = [
        "${nixpkgs}/nixos/modules/virtualisation/lxc-container.nix"
        home-manager.nixosModules.home-manager
        ./nixos.nix
        {
          home-manager = {
            useGlobalPkgs = true;
            useUserPackages = true;
            extraSpecialArgs = { inherit toolbelt llm-agents upstreamT3Server; };
            users.worker = import ./hm.nix;
          };
        }
      ];

      mkWorkerSystem = extraModules: nixpkgs.lib.nixosSystem {
        inherit system pkgs;
        modules = baseModules ++ extraModules;
      };
    in
    {
      nixosConfigurations = {
        worker = mkWorkerSystem [ ];
        worker-docker = mkWorkerSystem [ ./docker.nix ];
      };
    };
}
