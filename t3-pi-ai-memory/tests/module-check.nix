{ nixpkgs, home-manager }:
let
  toolbelt = (import ../../flake.nix).outputs { };
  cloud = ((import ../../cloud-agent/hm/flake.nix).outputs { inherit nixpkgs home-manager toolbelt; }).homeConfigurations.cloud-agent.config;
  pkgs = nixpkgs.legacyPackages.x86_64-linux;
  fixturePi = pkgs.writeShellScriptBin "pi" ''
    exec ${pkgs.python3.interpreter} ${./fake-pi.py} "$@"
  '';
  local = enable: clientTokenFile: (home-manager.lib.homeManagerConfiguration {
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
  localEnabled = local true "/home/fixture/.local/share/ai-memory/client-token";
  localWithoutLoader = local true null;
  localDisabled = local false null;
  launcherFile = ".local/bin/t3-pi-ai-memory";
in
assert cloud.programs.toolbelt-t3-pi-ai-memory.clientTokenFile == "/data/pi/ai-memory/client-token";
assert localWithoutLoader.programs.toolbelt-t3-pi-ai-memory.clientTokenFile == null;
assert cloud.programs.toolbelt-t3-pi-ai-memory.piPath == "/usr/local/bin/pi";
assert cloud.programs.toolbelt-t3-pi-ai-memory.launcherPath == "/data/home/${launcherFile}";
assert localEnabled.programs.toolbelt-t3-pi-ai-memory.launcherPath == "/home/fixture/${launcherFile}";
assert localEnabled.programs.toolbelt-t3-pi-ai-memory.piPath == "/home/fixture/.nix-profile/bin/pi";
assert localDisabled.programs.toolbelt-t3-pi-ai-memory.launcherPath == null;
assert !(localDisabled.home.file ? ${launcherFile});
assert localEnabled.home.packages == localDisabled.home.packages;
{
  cloudLauncher = cloud.home.file.${launcherFile}.source;
  localLauncher = localEnabled.home.file.${launcherFile}.source;
  markerOnlyLauncher = localWithoutLoader.home.file.${launcherFile}.source;
  directPi = fixturePi;
  python = pkgs.python3;
  versions = { mcp = pkgs.python3Packages.mcp.version; python = pkgs.python3.version; httpx = pkgs.python3Packages.httpx.version; };
}
