{ lib, pkgs, agent, serverUrl }:
let
  aiMemory = pkgs.callPackage ./ai-memory.nix { };
  client = pkgs.writeShellScript "ai-memory-${agent}" ''
    exec ${pkgs.python3}/bin/python3 -I ${./harness-client.py} \
      ${lib.getExe aiMemory} ${lib.escapeShellArg serverUrl} ${agent} "$@"
  '';
  command = event: {
    type = "command";
    command = "${client} ${event}";
  };
  # codex groups all hooks by matcher; agy only groups tool hooks
  hook = name: event: lib.nameValuePair name (
    if agent == "codex" || builtins.elem name [ "PreToolUse" "PostToolUse" ] then
      [ { matcher = ""; hooks = [ (command event) ]; } ]
    else
      [ (command event) ]
  );
in
{
  hooks = lib.mapAttrs' hook ({
    SessionStart = "session-start";
    PreToolUse = "pre-tool-use";
    PostToolUse = "post-tool-use";
    Stop = "stop";
  } // (if agent == "codex" then {
    UserPromptSubmit = "user-prompt-submit";
    PreCompact = "pre-compact";
    SessionEnd = "session-end";
  } else {
    PreInvocation = "pre-invocation";
  }));

  mcp = {
    command = toString client;
    args = [ "mcp" ];
  };

  statusLine = command "status" // { stack_with_default = true; };
}
