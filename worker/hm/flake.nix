{
  description = "Home Manager flake";

  nixConfig = {
    extra-substituters = [ "https://cache.numtide.com" ];
    extra-trusted-public-keys = [ "niks3.numtide.com-1:DTx8wZduET09hRmMtKdQDxNNthLQETkc/yaX7M4qK0g=" ];
  };

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
    home-manager = {
      url = "github:nix-community/home-manager/release-26.05";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    toolbelt.url = "github:capsudo/toolbelt/master";
    llm-agents.url = "github:numtide/llm-agents.nix/a8cdf5ff1698e3491e99c68219d96f15715dc14b";
  };

  outputs = { nixpkgs, home-manager, toolbelt, llm-agents, ... }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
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
              # t3code package from numtide/llm-agents is not the T3 code desktop app, only the server + extra agent CLIs
              # its "unwrapped.out" is the server only, skipping those extra agent CLIs
              llm-agents.packages.${system}.t3code.unwrapped.out
              llm-agents.packages.${system}.antigravity-cli
              llm-agents.packages.${system}.pi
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
