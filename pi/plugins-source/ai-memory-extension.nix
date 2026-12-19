{
  lib,
  stdenv,
  stdenvNoCC,
  fetchurl,
  autoPatchelfHook,
  git,
  nodejs_24,
  zlib,
  serverUrl,
}:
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
  system = stdenv.buildPlatform.system;
  release = releases.${system} or (throw "ai-memory extension generation is not supported on ${system}");
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "pi-ai-memory-extension";
  version = "3.4.5";
  src = fetchurl {
    url = "https://github.com/akitaonrails/ai-memory/releases/download/v${finalAttrs.version}/ai-memory-linux-${release.arch}.tar.gz";
    inherit (release) sha256;
  };
  nativeBuildInputs = [ autoPatchelfHook git ];
  nativeCheckInputs = [ nodejs_24 ];
  buildInputs = [ stdenv.cc.cc.lib zlib ];
  sourceRoot = ".";
  dontConfigure = true;
  doCheck = true;

  buildPhase = ''
    runHook preBuild

    # use the release executable only to generate the extension; it is not installed with pi
    autoPatchelf ./ai-memory
    mkdir -p generated

    # isolate the generator from existing config and credentials so no token can be embedded
    env -i HOME="$(mktemp -d)" PATH="$PATH" ./ai-memory install-hooks \
      --agent pi --apply --capture-mode allowlist \
      --server-url ${lib.escapeShellArg serverUrl} \
      --config-file "$PWD/generated/index.ts"

    # use the native token lookup before starting the MCP bridge or registering capture hooks
    entry='export default function AiMemoryExtension(pi: any): void {'
    substituteInPlace generated/index.ts --replace-fail "$entry" "$entry"'
      if (!resolveToken()) {
        pi.on("session_start", (_event: unknown, ctx: any) => {
          ctx.ui.setStatus("ai-memory", "ai-memory off");
        });
        return;
      }

      function updateCaptureStatus(_event: unknown, ctx: any): void {
        const unmarked = CAPTURE_MODE === "allowlist" && !findMarker(ctx.cwd);
        ctx.ui.setStatus("ai-memory", unmarked ? "ai-memory capture off" : undefined);
      }

      pi.on("session_start", updateCaptureStatus);
      // a marker may be created during the session
      pi.on("before_agent_start", updateCaptureStatus);'

    runHook postBuild
  '';

  checkPhase = ''
    runHook preCheck
    PI_AI_MEMORY_EXTENSION="$PWD/generated/index.ts" \
      PI_AI_MEMORY_TEST_SERVER_URL=${lib.escapeShellArg serverUrl} \
      node --test ${../tests/ai-memory-extension.test.mjs}
    runHook postCheck
  '';

  installPhase = ''
    runHook preInstall
    install -Dm644 generated/index.ts "$out/index.ts"
    runHook postInstall
  '';

  meta = {
    description = "Generated ai-memory extension for pi";
    license = lib.licenses.mit;
    platforms = builtins.attrNames releases;
  };
})
