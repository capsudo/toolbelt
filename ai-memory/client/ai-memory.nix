{ lib, stdenv, stdenvNoCC, fetchurl, autoPatchelfHook, zlib }:
let
  releases = {
    x86_64-linux = {
      arch = "x86_64";
      sha256 = "43af583f2c1c22949cecc89ad99027a076bd2510d7ba3dabff04e735e03eab76";
    };
    aarch64-linux = {
      arch = "aarch64";
      sha256 = "956439346e5f67a743c242f82424e1a29227db971158116c5a0fe3bc185aa41f";
    };
  };
  system = stdenv.hostPlatform.system;
  release = releases.${system} or (throw "ai-memory is not supported on ${system}");
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "ai-memory";
  version = "3.4.5";
  src = fetchurl {
    url = "https://github.com/akitaonrails/ai-memory/releases/download/v${finalAttrs.version}/ai-memory-linux-${release.arch}.tar.gz";
    inherit (release) sha256;
  };
  nativeBuildInputs = [ autoPatchelfHook ];
  buildInputs = [ stdenv.cc.cc.lib zlib ];
  sourceRoot = ".";
  dontConfigure = true;
  dontBuild = true;
  installPhase = ''
    runHook preInstall
    install -Dm755 ai-memory "$out/bin/ai-memory"
    runHook postInstall
  '';
  meta = {
    mainProgram = "ai-memory";
    license = lib.licenses.mit;
    platforms = builtins.attrNames releases;
  };
})
