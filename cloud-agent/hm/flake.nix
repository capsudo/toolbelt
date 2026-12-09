{
  description = "Home Manager flake";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
    home-manager = {
      url = "github:nix-community/home-manager/release-26.05";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    toolbelt.url = "github:capsudo/toolbelt/master";
  };

  outputs = { nixpkgs, home-manager, toolbelt, ... }:
    let
      system = "x86_64-linux";
      pkgs = nixpkgs.legacyPackages.${system};
    in
    {
      homeConfigurations.cloud-agent = home-manager.lib.homeManagerConfiguration {
        inherit pkgs;
        modules = [
          toolbelt.pi
          toolbelt.rules
          toolbelt.instructions
          toolbelt.skills
          toolbelt.t3-pi-ai-memory
          {
            home.username = "node";
            home.homeDirectory = "/data/home";
            home.stateVersion = "26.05";

            programs.home-manager.enable = true;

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
              piPath = "/usr/local/bin/pi";
            };

            programs.toolbelt-pi = {
              enable = true;
              setup = "worker";
              piDir = "/data/pi";
              managePlugins = true;
              modelDelegationInstructions = true;
              aiMemoryServerUrl = "http://127.0.0.1:49374";
            };
          }
        ];
      };
    };
}
