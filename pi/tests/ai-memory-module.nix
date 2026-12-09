{ nixpkgs, home-manager }:
let
  pkgs = nixpkgs.legacyPackages.x86_64-linux;
  url = "https://memory.example.invalid/service";
  evaluate = { piDir, settings ? { } }: (home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    modules = [
      ../module.nix
      {
        home = {
          username = "fixture";
          homeDirectory = "/home/fixture";
          stateVersion = "26.05";
        };
        programs.toolbelt-pi = {
          inherit piDir;
          enable = true;
          setup = "workstation";
          applyOnActivation = false;
        } // settings;
      }
    ];
  }).config;
  workstationPiDir = "/home/fixture/.pi/agent";
  workerPiDir = "/data/pi";
  extension = "extensions/ai-memory-pi.ts";
  enabled = evaluate { piDir = workstationPiDir; settings.aiMemoryServerUrl = url; };
  disabled = evaluate { piDir = workstationPiDir; };
  outside = evaluate { piDir = workerPiDir; settings.aiMemoryServerUrl = url; };
  outsideDisabled = evaluate { piDir = workerPiDir; };
  generated = enabled.home.file."${workstationPiDir}/${extension}".source;
  outsideHook = outside.home.activation.toolbeltPiAiMemory.data;
  # exercise the real activation code without writing to /data/pi
  activateOutside = pkgs.writeShellScript "activate-pi-ai-memory-fixture" ''
    set -eu
    run() { "$@"; }
    ${builtins.replaceStrings [ (pkgs.lib.escapeShellArg "${workerPiDir}/${extension}") ] [ "\"$PWD/outside-pi/${extension}\"" ] outsideHook}
  '';
in
assert disabled.programs.toolbelt-pi.aiMemoryServerUrl == null;
assert !(disabled.home.file ? "${workstationPiDir}/${extension}");
assert !(outside.home.file ? "${workerPiDir}/${extension}");
assert !(outsideDisabled.home.activation ? toolbeltPiAiMemory);
assert pkgs.lib.hasInfix "${workerPiDir}/${extension}" outsideHook;
assert pkgs.lib.hasInfix (builtins.unsafeDiscardStringContext "${generated}") outsideHook;
{
  inherit generated;
  build = pkgs.runCommand "pi-ai-memory-module-check" { } ''
    test -f ${generated}
    target="outside-pi/${extension}"
    mkdir -p "$(dirname "$target")"
    printf 'unmanaged' > "$target"
    if ${activateOutside}; then
      echo 'activation unexpectedly replaced an unmanaged extension' >&2
      exit 1
    fi
    test "$(cat "$target")" = unmanaged

    rm "$target"
    ${activateOutside}
    ${activateOutside}
    test "$(readlink "$target")" = ${generated}
    touch "$out"
  '';
}
