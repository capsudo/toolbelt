# Build one published npm package with node_modules directly inside its own output.
{
  lib,
  buildNpmPackage,
  importNpmLock,
  fetchurl,
  autoPatchelfHook,
  stdenv,
  zlib,
  packageName,
  version,
  lockFile,
  extraDependencies ? { },
  patches ? [ ],
  removeBins ? [ ],
  postInstall ? "",
}:
let
  lock = lib.importJSON lockFile;
  manifest = lock.packages."";
  dependencyManifest = builtins.removeAttrs manifest [
    "resolved"
    "integrity"
  ];
  extraDependenciesMatch = lib.all (
    name: (manifest.dependencies.${name} or null) == extraDependencies.${name}
  ) (builtins.attrNames extraDependencies);
in
assert lib.assertMsg
  (manifest.name == packageName && manifest.version == version && extraDependenciesMatch)
  "The dependency lock for ${packageName} differs from the selected plugin profile. Refresh the matching runtime lock before changing the selection.";
buildNpmPackage {
  pname = lib.replaceStrings [ "@" "/" ] [ "" "-" ] packageName;
  inherit version patches;
  patchFlags = [ "-p1" "--batch" "--fuzz=0" ];
  postInstall = lib.concatMapStringsSep "\n" (name: ''
    rm -f "$out/node_modules/.bin/"${lib.escapeShellArg name}
  '') removeBins + "\n" + postInstall;
  src = fetchurl {
    url = manifest.resolved;
    hash = manifest.integrity;
  };

  # ------------------------
  # --- Offline dependency installation ---
  # ------------------------
  postPatch = ''
    cp ${lockFile} package-lock.json
  '';
  npmDeps = importNpmLock {
    package = dependencyManifest;
    # source-archive metadata is used by fetchurl, not by npm for the installed project root.
    packageLock = lock // {
      packages = lock.packages // {
        "" = dependencyManifest;
      };
    };
  };
  npmConfigHook = importNpmLock.npmConfigHook;
  npmFlags = [
    "--legacy-peer-deps"
    "--ignore-scripts"
  ];
  npmInstallFlags = [ "--omit=dev" ];
  npmRebuildFlags = [ "--ignore-scripts" ];
  dontNpmBuild = true;

  nativeBuildInputs = [ autoPatchelfHook ];
  buildInputs = [
    stdenv.cc.cc.lib
    zlib
  ];

  # ------------------------
  # --- Install this package and its private dependencies ---
  # ------------------------
  installPhase = ''
    runHook preInstall

    mkdir -p node_modules "$out"
    # Pi supplies its own SDK and TypeBox aliases; installing npm peers would introduce another runtime.
    test ! -e node_modules/@earendil-works/pi-coding-agent
    cp -a ./. "$out/"
    # npm's hidden lock records build-time store archives; retaining it would keep those downloads in the runtime closure.
    rm -f "$out/node_modules/.package-lock.json"

    runHook postInstall
  '';

  meta = {
    description = "${packageName} with its own npm dependencies";
    platforms = lib.platforms.linux;
  };
}
