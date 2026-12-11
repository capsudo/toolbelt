{ nixpkgs, home-manager }:
let
  toolbelt = (import ../../flake.nix).outputs { };
  pkgs = nixpkgs.legacyPackages.x86_64-linux;
  llm-agents = {
    packages.x86_64-linux = {
      t3code.unwrapped.out = pkgs.writeShellScriptBin "t3" "exit 0";
      antigravity-cli = pkgs.writeShellScriptBin "agy" "exit 0";
      pi = pkgs.writeShellScriptBin "pi" "exit 0";
    };
  };
  worker = ((import ../../worker/hm/flake.nix).outputs { inherit nixpkgs home-manager toolbelt llm-agents; }).homeConfigurations.worker.config;
  fixturePi = pkgs.writeShellScriptBin "pi" ''
    exec ${pkgs.python3.interpreter} ${./fake-pi.py} "$@"
  '';
  evaluateWorkstation = enable: clientTokenFile: (home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    modules = [
      toolbelt.t3-pi-ai-memory
      toolbelt.t3
      ({ config, lib, ... }: {
        home = {
          username = "fixture";
          homeDirectory = "/home/fixture";
          stateVersion = "26.05";
          packages = [ fixturePi ];
        };
        programs.toolbelt-t3-pi-ai-memory = lib.optionalAttrs enable {
          enable = true;
          inherit clientTokenFile;
          piPath = "${config.home.profileDirectory}/bin/pi";
        };
      })
    ];
  }).config;
  # evaluate the T3 settings module without the launcher module to check the optional pi provider
  t3Only = (home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    modules = [
      toolbelt.t3
      {
        home = {
          username = "fixture";
          homeDirectory = "/home/fixture";
          stateVersion = "26.05";
        };
      }
    ];
  }).config;
  workstationEnabled = evaluateWorkstation true "/home/fixture/.local/share/ai-memory/client-token";
  workstationWithoutLoader = evaluateWorkstation true null;
  workstationDisabled = evaluateWorkstation false null;
  launcherFile = ".local/bin/t3-pi-ai-memory";
  workerT3Settings = builtins.fromJSON worker.home.file.".config/toolbelt/t3-settings.json".text;
  workstationT3Settings = workstationEnabled.programs.toolbelt-t3.settings;
  sharedT3Models = (builtins.fromJSON (builtins.readFile ../../t3/settings.json)).models;
in
assert workerT3Settings == {
  models = sharedT3Models;
  providerInstances = {
    antigravity = {
      driver = "antigravity";
      displayName = "Antigravity";
      enabled = true;
      config.binaryPath = "/data/home/.nix-profile/bin/agy";
    };
    pi.config.binaryPath = "/data/home/${launcherFile}";
  };
};
assert builtins.elem llm-agents.packages.x86_64-linux.antigravity-cli worker.home.packages;
assert builtins.elem llm-agents.packages.x86_64-linux.pi worker.home.packages;
assert worker.programs.toolbelt-t3-pi-ai-memory.clientTokenFile == "/data/pi/ai-memory/client-token";
assert workstationWithoutLoader.programs.toolbelt-t3-pi-ai-memory.clientTokenFile == null;
assert worker.programs.toolbelt-t3-pi-ai-memory.piPath == "/data/home/.nix-profile/bin/pi";
assert worker.programs.toolbelt-t3-pi-ai-memory.launcherPath == "/data/home/${launcherFile}";
assert workstationEnabled.programs.toolbelt-t3-pi-ai-memory.launcherPath == "/home/fixture/${launcherFile}";
assert workstationEnabled.programs.toolbelt-t3-pi-ai-memory.piPath == "/home/fixture/.nix-profile/bin/pi";
assert workstationDisabled.programs.toolbelt-t3-pi-ai-memory.launcherPath == null;
assert !(workstationDisabled.home.file ? ${launcherFile});
assert workstationEnabled.home.packages == workstationDisabled.home.packages;
assert workstationT3Settings.providerInstances.antigravity.config.binaryPath == "/home/fixture/.nix-profile/bin/agy";
assert workstationT3Settings.providerInstances.pi.config.binaryPath == "/home/fixture/${launcherFile}";
assert !(workstationDisabled.programs.toolbelt-t3.settings.providerInstances ? pi);
assert !(t3Only.programs.toolbelt-t3.settings.providerInstances ? pi);
assert t3Only.programs.toolbelt-t3.settings.providerInstances.antigravity.config.binaryPath == "/home/fixture/.nix-profile/bin/agy";
{
  workerLauncher = worker.home.file.${launcherFile}.source;
  workstationLauncher = workstationEnabled.home.file.${launcherFile}.source;
  markerOnlyLauncher = workstationWithoutLoader.home.file.${launcherFile}.source;
  directPi = fixturePi;
  python = pkgs.python3;
  versions = { mcp = pkgs.python3Packages.mcp.version; python = pkgs.python3.version; httpx = pkgs.python3Packages.httpx.version; };
}
