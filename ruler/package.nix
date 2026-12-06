{ pkgs }:
pkgs.callPackage ../pi/plugins-source/npm-package.nix {
  packageName = "@intellectronica/ruler";
  version = "0.3.46";
  lockFile = ./ruler-lock.json;
}
