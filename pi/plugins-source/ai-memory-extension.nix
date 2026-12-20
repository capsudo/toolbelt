{ lib, stdenvNoCC, callPackage, git, nodejs_24, serverUrl }:
let
  aiMemory = callPackage ../../ai-memory/client/ai-memory.nix { };
in
stdenvNoCC.mkDerivation {
  pname = "pi-ai-memory-extension";
  inherit (aiMemory) version;
  nativeBuildInputs = [ git ];
  nativeCheckInputs = [ nodejs_24 ];
  dontUnpack = true;
  dontConfigure = true;
  doCheck = true;

  buildPhase = ''
    runHook preBuild

    # use the release executable only to generate the extension; it is not installed with pi
    mkdir -p generated

    # isolate the generator from existing config and credentials so no token can be embedded
    env -i HOME="$(mktemp -d)" PATH="$PATH" ${lib.getExe aiMemory} install-hooks \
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
    inherit (aiMemory.meta) platforms;
  };
}
