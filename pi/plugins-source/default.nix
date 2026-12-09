# this package creates pi plugins from given pluginSpecs
# plugins are either standalone extensions (source code) or packages (npm packages)
# extensions and packages are ultimately placed in ~/.pi/agent/plugins/ (this is done by module.nix)

{
  lib,
  callPackage,
  linkFarm,
  runCommand,
  fetchurl,
  setup ? "workstation",
  pluginSpecs ? let
    profiles = lib.importJSON ../plugins.json;
  in lib.recursiveUpdate profiles.shared profiles.${setup},
}:
let
  # --------------------------------
  # ---- Get/load required data ----
  # --------------------------------
  npmSpecs = lib.mapAttrs (_: version: { inherit version; }) pluginSpecs.packages;
  extensionSpecs = {
    pi-find-skills = {
      version = pluginSpecs.findSkills.rev;
      src = fetchurl {
        # keep the archive suffix because unpackPhase identifies the format by filename, while this URL ends with the commit
        name = "pi-find-skills-${pluginSpecs.findSkills.rev}.tar.gz";
        inherit (pluginSpecs.findSkills) url hash;
      };
      meta = {
        description = "Pi skill-discovery extension with its normal npx behavior";
        license = lib.licenses.mit;
      };
    };
  };
  # The JSON manifest also supplies worker provisioning with the same repository-relative patches.
  # npm-fixes.nix preserves the original fix explanations and commands for reference only.
  patchPaths = name: map (path: ../.. + "/${path}") (pluginSpecs.patches.${name} or [ ]);
  extraDependencies = lib.optionalAttrs (npmSpecs ? "@mzwing/pi-permission-auto-review") {
    "@mzwing/pi-permission-auto-review" = {
      "@gotgenes/pi-permission-system" = npmSpecs."@gotgenes/pi-permission-system".version;
    };
  };
  npmProjects = lib.mapAttrs (name: spec: {
    inherit (spec) version;
    extraDependencies = extraDependencies.${name} or { };
  }) npmSpecs;

  # -----------------------------
  # ----- Build pi packages -----
  # -----------------------------
  packages = lib.mapAttrs (
    name: spec:
    callPackage ./npm-package.nix {
      packageName = name;
      inherit (spec) version;
      # lock dependencies versions
      lockFile = ./npm-locks + "/${name}.json";
      # include extra dependencies
      extraDependencies = extraDependencies.${name} or { };
      # add any package specific fixes
      patches = patchPaths name;
      removeBins = pluginSpecs.removeBins.${name} or [ ];
    }
  ) npmSpecs;

  # -----------------------------
  # ---- Build pi extensions ----
  # -----------------------------
  extensions = lib.mapAttrs (
    name: spec:
    callPackage ./extension.nix {
      inherit name;
      inherit (spec) version src;
      meta = spec.meta or { };
    }
  ) extensionSpecs // {
    vertex-ai-tool-schema-fix = runCommand "vertex-ai-tool-schema-fix" { } ''
      mkdir -p "$out"
      cp ${../extensions/vertex-ai-tool-schema-fix.js} "$out/index.js"
    '';
  };

  # -----------------------------
  # - Package directory assembly -
  # -----------------------------
  packageLinks = lib.mapAttrsToList (name: package: {
    inherit name;
    path = package;
  }) (packages // extensions);
in
assert lib.assertMsg (builtins.elem setup [ "worker" "workstation" ]) "Choose setup worker or workstation.";

assert lib.assertMsg (
  !(npmSpecs ? "@mzwing/pi-permission-auto-review") || npmSpecs ? "@gotgenes/pi-permission-system"
) "pi-permission-auto-review requires pi-permission-system to be selected.";

assert lib.assertMsg (
  lib.intersectLists (builtins.attrNames packages) (builtins.attrNames extensions) == [ ]
) "Package and standalone extension names must be distinct.";

(linkFarm "pi-plugins" packageLinks).overrideAttrs (
  finalAttrs: previous: {

    # ----------------------------------
    # - Export: package paths, versions -
    # ----------------------------------
    passthru = (previous.passthru or { }) // {
      inherit npmProjects packages extensions;
      packagePaths = lib.genAttrs (builtins.attrNames packages) (
        name: "${finalAttrs.finalPackage}/${name}"
      );
      versions = lib.mapAttrs (_: spec: spec.version) (npmSpecs // extensionSpecs);
    };

    # ---------------------------
    # --- Package information ---
    # ---------------------------
    meta = {
      description = "Versioned Pi packages with their complete npm runtime dependencies";
      license = lib.licenses.mit;
      platforms = lib.platforms.linux;
    };
  }
)
