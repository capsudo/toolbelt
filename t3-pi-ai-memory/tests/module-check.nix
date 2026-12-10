{ nixpkgs, home-manager }:
let
  toolbelt = (import ../../flake.nix).outputs { };
  pkgs = nixpkgs.legacyPackages.x86_64-linux;
  llm-agents.packages.x86_64-linux.t3code.unwrapped.out = pkgs.writeShellScriptBin "t3" "exit 0";
  worker = ((import ../../worker/hm/flake.nix).outputs { inherit nixpkgs home-manager toolbelt llm-agents; }).homeConfigurations.worker.config;
  fixturePi = pkgs.writeShellScriptBin "pi" ''
    exec ${pkgs.python3.interpreter} ${./fake-pi.py} "$@"
  '';
  evaluateWorkstation = enable: clientTokenFile: (home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    modules = [
      toolbelt.t3-pi-ai-memory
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
  workstationEnabled = evaluateWorkstation true "/home/fixture/.local/share/ai-memory/client-token";
  workstationWithoutLoader = evaluateWorkstation true null;
  workstationDisabled = evaluateWorkstation false null;
  launcherFile = ".local/bin/t3-pi-ai-memory";
  workerT3Settings = builtins.fromJSON worker.home.file.".config/toolbelt/t3-settings.json".text;
  sharedT3Models = (builtins.fromJSON (builtins.readFile ../../t3/settings.json)).models;
in
assert workerT3Settings == (sharedT3Models // {
  providerInstances.pi.config.binaryPath = worker.programs.toolbelt-t3-pi-ai-memory.launcherPath;
});
assert worker.programs.toolbelt-t3-pi-ai-memory.clientTokenFile == "/data/pi/ai-memory/client-token";
assert workstationWithoutLoader.programs.toolbelt-t3-pi-ai-memory.clientTokenFile == null;
assert worker.programs.toolbelt-t3-pi-ai-memory.piPath == "/usr/local/bin/pi";
assert worker.programs.toolbelt-t3-pi-ai-memory.launcherPath == "/data/home/${launcherFile}";
assert workstationEnabled.programs.toolbelt-t3-pi-ai-memory.launcherPath == "/home/fixture/${launcherFile}";
assert workstationEnabled.programs.toolbelt-t3-pi-ai-memory.piPath == "/home/fixture/.nix-profile/bin/pi";
assert workstationDisabled.programs.toolbelt-t3-pi-ai-memory.launcherPath == null;
assert !(workstationDisabled.home.file ? ${launcherFile});
assert workstationEnabled.home.packages == workstationDisabled.home.packages;
{
  workerLauncher = worker.home.file.${launcherFile}.source;
  workstationLauncher = workstationEnabled.home.file.${launcherFile}.source;
  markerOnlyLauncher = workstationWithoutLoader.home.file.${launcherFile}.source;
  directPi = fixturePi;
  python = pkgs.python3;
  versions = { mcp = pkgs.python3Packages.mcp.version; python = pkgs.python3.version; httpx = pkgs.python3Packages.httpx.version; };
}
