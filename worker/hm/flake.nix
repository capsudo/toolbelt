{
  description = "Home Manager flake";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
    home-manager = {
      url = "github:nix-community/home-manager/release-26.11";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    toolbelt.url = "github:capsudo/toolbelt/master";
  };

  outputs = { nixpkgs, home-manager, toolbelt, ... }:
    let
      system = "x86_64-linux";
      # antigravity-cli is unfree, so allow that package alone instead of the whole set
      pkgs = import nixpkgs {
        inherit system;
        config.allowUnfreePredicate = pkg: nixpkgs.lib.getName pkg == "antigravity-cli";
      };

      # t3 server package from nixpkgs PR #589125 for antigravity background-task fix
      nixpkgsT3Update = builtins.fetchTarball {
        url = "https://codeload.github.com/NixOS/nixpkgs/tar.gz/d5dbc9d8807103bc1d83c841aeb565c49675d7d6";
        sha256 = "sha256-SjjiYcTAnF2fMjYTfDaIJm9ro+3/YAFjhFnlHFfv16A=";
      };

      upstreamT3Server = pkgs.callPackage "${nixpkgsT3Update}/pkgs/by-name/t3/t3code/unwrapped.nix" { };
    in
    {
      homeConfigurations.worker = home-manager.lib.homeManagerConfiguration {
        inherit pkgs;
        modules = [
          toolbelt.pi
          toolbelt.rules
          toolbelt.instructions
          toolbelt.skills
          toolbelt.t3-pi-ai-memory
          toolbelt.t3
          ({ config, ... }: {
            home.username = "node";
            home.homeDirectory = "/data/home";
            home.stateVersion = "26.05";

            home.packages = [
              # t3code server
              # Note: t3code package wraps server + extra agent CLIs which are not needed to using `.unwrapped` to get server only
              # pkgs.t3code.unwrapped
              # latest t3 server package with antigravity background-task fix
              upstreamT3Server
              # agents CLIs
              # Note: T3 starts those agents through its providers
              pkgs.pi-coding-agent
              pkgs.antigravity-cli
            ];

            programs.home-manager.enable = true;
            # symlink toolbelt-t3 shared settings (models, pi launcher, antigravity) from HM/nix store to ~/config/toolbelt/t3-settings.json
            # Note: runtime.mjs copies these settings from this location into T3's own settings.json before it starts
            home.file.".config/toolbelt/t3-settings.json".text = builtins.toJSON config.programs.toolbelt-t3.settings;

            programs.toolbelt-rules.enable = true;
            programs.toolbelt-instructions = {
              enable = true;
              setup = "worker";
            };
            programs.toolbelt-skills = {
              enable = true;
              setup = "worker";
              agentDir = "/data/pi";
            };
            programs.toolbelt-ruler.targetDir = "/data/pi";

            programs.toolbelt-t3-pi-ai-memory = {
              enable = true;
              clientTokenFile = "/data/pi/ai-memory/client-token";
              piPath = "${config.home.profileDirectory}/bin/pi";
            };

            programs.toolbelt-pi = {
              enable = true;
              setup = "worker";
              piDir = "/data/pi";
              managePlugins = true;
              modelDelegationInstructions = true;
              aiMemoryServerUrl = "http://127.0.0.1:49374";
            };
          })
        ];
      };
    };
}
