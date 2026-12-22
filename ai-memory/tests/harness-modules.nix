{ nixpkgs, home-manager }:
let
  toolbelt = (import ../../flake.nix).outputs { inherit nixpkgs; };
  pkgs = import nixpkgs {
    system = "x86_64-linux";
    config.allowUnfreePredicate = pkg: nixpkgs.lib.getName pkg == "antigravity-cli";
  };
  url = "https://memory.example.invalid/service";
  evaluate = modules: (home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    modules = [
      {
        home = {
          username = "fixture";
          homeDirectory = "/home/fixture";
          stateVersion = "26.05";
        };
      }
    ] ++ modules;
  }).config;
  disabled = evaluate [ toolbelt.codex toolbelt.agy ];
  unmanaged = evaluate [
    toolbelt.codex
    toolbelt.agy
    {
      programs.toolbelt-codex.enable = true;
      programs.toolbelt-agy.enable = true;
    }
  ];
  evaluateWorker = overrides: (home-manager.lib.homeManagerConfiguration {
    inherit pkgs;
    extraSpecialArgs = {
      toolbelt = toolbelt // {
        packages.x86_64-linux.t3code.unwrapped = pkgs.hello;
      };
      llm-agents.packages.x86_64-linux.pi = pkgs.pi-coding-agent;
    };
    modules = [ ../../worker/nix/hm.nix overrides ];
  }).config;
  defaults = (evaluateWorker { }).programs;
  piOnly = (evaluateWorker { programs.toolbelt-pi.aiMemoryServerUrl = url; }).programs;
  worker = evaluateWorker {
    programs.toolbelt-codex.aiMemoryServerUrl = url;
    programs.toolbelt-agy.aiMemoryServerUrl = url;
  };
  settings = { enable = true; aiMemoryServerUrl = url; };
  codex = (evaluate [
    toolbelt.codex
    { programs.toolbelt-codex = settings; }
  ]).programs.codex;
  agy = evaluate [
    toolbelt.agy
    { programs.toolbelt-agy = settings; }
  ];
  both = evaluate [
    toolbelt.codex
    toolbelt.agy
    {
      programs.toolbelt-codex = settings;
      programs.toolbelt-agy = settings // { t3StateDir = "/home/fixture/.t3/userdata"; };
      programs.codex.settings.model = "fixture";
      programs.antigravity-cli.settings.usageIndicators = [ "context" ];
    }
  ];
  agySettings = both.programs.antigravity-cli;
  agyHooks = builtins.fromJSON (builtins.unsafeDiscardStringContext agy.home.file.".gemini/config/hooks.json".text);
  t3Hooks = ".t3/userdata/providers/antigravity/${builtins.hashString "sha256" "antigravity"}/config/hooks.json";
in
assert !disabled.programs.codex.enable;
assert !disabled.programs.antigravity-cli.enable;
assert builtins.all (programs:
  programs.antigravity-cli.settings.agentMode == "auto"
  && programs.codex.settings.sandbox_mode == "workspace-write"
  && programs.codex.settings.approval_policy == "on-request"
  && programs.codex.settings.approvals_reviewer == "auto_review"
) [ unmanaged.programs both.programs worker.programs ];
assert unmanaged.programs.codex.hooks == { };
assert !(unmanaged.programs.codex.settings ? mcp_servers.ai-memory);
assert !(unmanaged.home.file ? ".gemini/config/hooks.json");
assert !(unmanaged.programs.antigravity-cli.settings ? statusLine);
assert !(unmanaged.programs.antigravity-cli.mcpServers ? ai-memory);
assert defaults.toolbelt-codex.aiMemoryServerUrl == defaults.toolbelt-pi.aiMemoryServerUrl;
assert defaults.toolbelt-agy.aiMemoryServerUrl == defaults.toolbelt-pi.aiMemoryServerUrl;
assert piOnly.toolbelt-codex.aiMemoryServerUrl == defaults.toolbelt-codex.aiMemoryServerUrl;
assert piOnly.toolbelt-agy.aiMemoryServerUrl == defaults.toolbelt-agy.aiMemoryServerUrl;
assert worker.programs.codex.settings.mcp_servers.ai-memory == codex.settings.mcp_servers.ai-memory;
assert worker.programs.antigravity-cli.mcpServers.ai-memory == agySettings.mcpServers.ai-memory;
assert worker.home.file ? ${t3Hooks};
assert !(worker.home.file ? ".codex/AGENTS.md");
assert !(worker.home.file ? ".gemini/AGENTS.md");
assert worker.programs.toolbelt-ruler.extraAgyHomes == [ (dirOf (dirOf t3Hooks)) ];
assert pkgs.lib.hasInfix (dirOf (dirOf t3Hooks)) worker.home.activation.toolbeltRuler.data;
assert codex.enable && codex.mutableSettings;
assert builtins.attrNames codex.hooks == [
  "PostToolUse" "PreCompact" "PreToolUse" "SessionEnd" "SessionStart" "Stop" "UserPromptSubmit"
];
assert codex.settings.mcp_servers.ai-memory.args == [ "mcp" ];
assert both.programs.codex.settings.model == "fixture";
assert agySettings.enable && agySettings.mutableSettings;
assert agySettings.settings.usageIndicators == [ "context" ];
assert agySettings.settings.statusLine.stack_with_default;
assert agySettings.mcpServers.ai-memory.args == [ "mcp" ];
assert builtins.attrNames agyHooks.ai-memory == [
  "PostToolUse" "PreInvocation" "PreToolUse" "SessionStart" "Stop"
];
assert !(agy.home.file ? ${t3Hooks});
assert both.home.file.${t3Hooks}.text == agy.home.file.".gemini/config/hooks.json".text;
{
  activation = both.home.activationPackage.drvPath;
  build = pkgs.runCommand "ai-memory-harness-check" {
    nativeBuildInputs = [ pkgs.nodejs_24 pkgs.python3 pkgs.git ];
    TOOLBELT_TEST_AI_MEMORY = pkgs.lib.getExe (pkgs.callPackage ../client/ai-memory.nix { });
  } ''
    mkdir -p client tests
    cp ${../client/harness-client.py} client/harness-client.py
    cp ${./harness-client.test.mjs} tests/harness-client.test.mjs
    node --test tests/harness-client.test.mjs
    touch "$out"
  '';

  codexHook = (builtins.head (builtins.head codex.hooks.SessionStart).hooks).command;
  agyHook = (builtins.head agyHooks.ai-memory.SessionStart).command;
  agyStatus = agySettings.settings.statusLine.command;
}
