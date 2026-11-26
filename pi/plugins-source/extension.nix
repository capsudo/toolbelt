# unpack an unmodified standalone extension for Pi's extensions directory
{
  lib,
  stdenvNoCC,
  name,
  version,
  src,
  meta ? { },
}:
stdenvNoCC.mkDerivation {
  pname = name;
  inherit version src;
  dontConfigure = true;
  dontBuild = true;

  installPhase = ''
    runHook preInstall

    mkdir -p "$out"
    # copy the unpacked extension source without changing its files
    cp -a ./. "$out/"

    runHook postInstall
  '';

  meta = {
    platforms = lib.platforms.linux;
  }
  // meta;
}
