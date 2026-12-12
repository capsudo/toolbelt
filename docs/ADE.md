# Agentic Development Environment

ADE config for workers/workstation.

## Summary

T3 Code server makes a machine available to T3 Code Desktop as a linked environment.

T3 Code Desktop runs on workstations. It connects to its embedded T3 server for threads on the workstation and can also connect to other T3 servers.<br/>
Each T3 server manages the threads and the agents running on the connected machine.<br/>
Each connected machine is called *linked environment*.

The agents running on each machine have their own configuration, each machine has its own providers, T3 Code Desktop does not control that.<br/>
Toolbelt provides a [harness](harness.md) config<sup>&#42;</sup> that machines can "import".

![T3 processes and pi configuration on the workstation and worker](t3-server-diagram.svg)

*<sup>&#42;</sup> [worker](worker.md) imports `toolbelt.pi`in its [HM config](../worker/hm/flake.nix); workstations import it the [same way](harness.md#on-nix).*

## Shared T3 settings

[`toolbelt.t3` HM module](../t3/module.nix) provides shared settings for T3 (on workers/workstation):

- Providers:
  - **Antigravity**, running `agy` at "HM path" through the `antigravity` driver.
  - **Pi**, running the [launcher wrapper](#pi-launcher-wrapper) when `toolbelt-t3-pi-ai-memory` is enabled.
  > The module does not provide agent binaries (`pi`, `agy`) which must be installed separately.<br/>
  > each `binaryPath` assumes they are installed by HM.
- Models:
  - Default model = **Pi default**
  - Favorites models: GPT-6.2 Sol, DeepSeek V4.1 Flash 1017 (Vercel AI Gateway), Gemini 4 Neon and Claude Haiku 5.5 (Toolbelt virtual models).

> The module does not write T3 settings, it only provides them. cf. [Enable](#enable) for how to use it.

## Pi launcher wrapper

[`toolbelt.t3-pi-ai-memory` HM module](../t3-pi-ai-memory/module.nix) provides a pi launcher at `$HOME/.local/bin/t3-pi-ai-memory` that does 2 things before starting pi:

1. read `ai-memory` client token, exports it as `AI_MEMORY_AUTH_TOKEN`.
2. get the project name from T3 and creates the `ai-memory` marker with this as the ai-memory *project*.

### `ai-memory` token loader

If `clientTokenFile` is provided, [`load-ai-memory-token.sh`](../t3-pi-ai-memory/load-ai-memory-token.sh) checks if `AI_MEMORY_AUTH_TOKEN` is unset or empty. If it is, it reads the file at `clientTokenFile` path and exports `AI_MEMORY_AUTH_TOKEN` env var with its value.

> If no token is inherited and none can be read from the configured file, pi is still started but with `TOOLBELT_AI_MEMORY_DISABLED=1`<sup>[1]</sup> and a warning is shown<sup>[2]</sup>. The marker setup is skipped.

[1] This is a signal to ai-memory extension which by default tries a different credential on its own.<br/>
&ensp;&ensp;&ensp;[ai-memory-extension from `toolbelt.pi`](pi-setup.md#ai-memory-extension) checks this flag before trying any credential.<br/>
[2] warning written to standard error.(`stderr`)<br/>
&ensp;&ensp;&ensp;[ai-memory-extension from `toolbelt.pi`](pi-setup.md#ai-memory-extension) adds a message **ai-memory off** in pi footer / T3 status strip.

### `ai-memory` marker creator 

If no ai-memory *marker* (`.ai-memory.toml`) exists<sup>&#42;</sup>, [t3-pi-ai-memory-marker-creator.py](../t3-pi-ai-memory/t3-pi-ai-memory-marker-creator.py) creates one using T3 project title as ai-memory *project*.<br/>
This prevents using  the default which is git remote URL (username-repo) or folder name if not a git repo. 

> For **No project**, an unscoped launch or a setup error, pi starts without automatic ai-memory capture or handoff.

*<sup>&#42;</sup> in current directory or its ancestors, up to ~/.*

## Enable

### Shared T3 settings

Import `toolbelt.t3` in HM config and merge its settings into `userSettings`<sup>[1]</sup>:

```nix
imports = [ inputs.toolbelt.t3 ];

programs.t3code.userSettings = lib.recursiveUpdate {
  # keep existing userSettings here
} config.programs.toolbelt-t3.settings;
```

Activate Home Manager<sup>[2]</sup> to apply the settings.

[1] It overrides existing settings with matching keys if any.<br/>
[2] Done on startup for [worker](worker.md#t3-server) (it also overrides existing matching settings).

### Pi launcher wrapper

Import and enable `toolbelt.t3-pi-ai-memory` in HM config:

```nix
imports = [ inputs.toolbelt.pi inputs.toolbelt.t3-pi-ai-memory ];

programs.toolbelt-t3-pi-ai-memory = {
  enable = true;
  # `clientTokenFile` = the path where ai-memory client token is located
  clientTokenFile = "${config.xdg.dataHome}/ai-memory/client-token";
  # `piPath` = path of pi agent binary
  piPath = "${config.home.profileDirectory}/bin/pi";
};
```

### Pi provider path

`providerInstances.pi.config.binaryPath` uses `programs.toolbelt-t3-pi-ai-memory.launcherPath` when that module is imported and enabled, so the path is not set manually on any machine.

## Investigations

### ADE comparison

| Tool | Open&nbsp;source | Interface | Platforms | Agent&nbsp;support | Remote&nbsp;agents | Host&nbsp;+&nbsp;control<sup>[1]</sup> | App&nbsp;remote<br/>control | Sandbox<br/>support | Distinctive&nbsp;features |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **GUI** | | | | | | | | | |
| [T3&nbsp;Code](https://github.com/pingdotgg/t3code) | ✅&nbsp;MIT | 🖱️&nbsp;🌐 | 🐧&nbsp;🍏&nbsp;🪟 | [✅&nbsp;Multiple](# "✅ claude&#10;✅ codex&#10;✅ agy&#10;✅ pi&#10;🔵 hermes&#10;+ others / ACP") | ✅&nbsp;linked&nbsp;servers<sup>[2]</sup> | ✅&nbsp;🖵&nbsp;🌐 | ✅&nbsp;iOS,&nbsp;Android | [🔵&nbsp;plugin](# "experimental community plugin (t3-sandboxes)") | Polished&nbsp;UI&nbsp;mid‑thread&nbsp;handoff |
| [Orca](https://github.com/stablyai/orca) | ✅&nbsp;MIT | 🖱️ | 🐧&nbsp;🍏&nbsp;🪟 | [✅&nbsp;Multiple](# "✅ claude&#10;✅ codex&#10;🔵 agy&#10;🔵 pi&#10;🔵 hermes&#10;+ others / ACP") | ✅&nbsp;SSH,&nbsp;remote&nbsp;runtime | ✅&nbsp;🖵 | ✅&nbsp;iOS,&nbsp;Android | [✅&nbsp;built‑in](# "ephemeral VMs, Docker/sbx targets") | Chat/CLI&nbsp;toggle,&nbsp;Design&nbsp;Mode&nbsp;browser,&nbsp;bots |
| [bb](https://github.com/get-bb/bb) | ✅&nbsp;MIT | 🖱️&nbsp;🌐 | 🐧<sup>[3]</sup>&nbsp;🍏&nbsp;🪟<sup>[3]</sup> | [✅&nbsp;Multiple](# "✅ bb harness&#10;✅ claude&#10;✅ codex&#10;✅ pi&#10;🔵 agy&#10;🔵 hermes&#10;+ ACP") | ✅&nbsp;enrolled&nbsp;hosts | ✅&nbsp;🖵&nbsp;🌐 | ✅&nbsp;iOS,&nbsp;Android | [✅&nbsp;built‑in](# "Modal cloud sandbox (bundled plugin)") | Self‑extending&nbsp;plugins,&nbsp;Monaco&nbsp;editor,&nbsp;HTTP&nbsp;API |
| [Paradev](https://github.com/ParadevAI/Paradev)<sup>[4]</sup> | ✅&nbsp;MIT | 🖱️&nbsp;🌐 | 🐧<sup>[3]</sup>&nbsp;🍏 | [✅&nbsp;Multiple](# "✅ claude&#10;✅ codex&#10;✅ pi&#10;✅ agy (CLI)&#10;✅ hermes (CLI)&#10;+ any CLI agent") | ✅&nbsp;remote,&nbsp;cloud | ✅&nbsp;🌐 | ✅&nbsp;iOS,&nbsp;Android | [🔵&nbsp;paid](# "cloud workspaces on Team/Ultra plans") | Chat/CLI&nbsp;toggle,&nbsp;browser&nbsp;pane,&nbsp;MCP/CLI&nbsp;API |
| [Emdash](https://github.com/generalaction/emdash) | ✅&nbsp;Apache‑2.0 | 🖱️ | 🐧&nbsp;🍏&nbsp;🪟 | [✅&nbsp;Multiple](# "✅ claude&#10;✅ codex&#10;✅ opencode&#10;✅ cursor&#10;+ 15+ CLI agents") | ✅&nbsp;SSH/SFTP | ❌ | ❌ | ❌ | 10+&nbsp;issue&nbsp;trackers&nbsp;(Linear,&nbsp;Jira,&nbsp;github) |
| [Vibe&nbsp;Kanban](https://github.com/BloopAI/vibe-kanban) | ✅&nbsp;Apache‑2.0 | 🌐 | 🐧&nbsp;🍏&nbsp;🪟 | [✅&nbsp;Multiple](# "✅ claude&#10;✅ codex&#10;✅ gemini CLI&#10;✅ opencode&#10;+ 10+ CLI agents") | ❌ | ✅&nbsp;🌐 | ❌ | ❌ | Kanban&nbsp;board,&nbsp;built‑in&nbsp;browser&nbsp;preview |
| [Conductor](https://conductor.build) | ❌&nbsp;Proprietary | 🖱️&nbsp;🌐 | 🍏 | [✅&nbsp;Multiple](# "✅ claude&#10;✅ codex&#10;✅ agy&#10;✅ opencode&#10;+ cursor, muse code") | 🔵&nbsp;cloud&nbsp;microVMs | 🔵&nbsp;cloud‑hosted | ✅&nbsp;iOS | [✅&nbsp;built‑in](# "cloud microVMs") | Native&nbsp;macOS,&nbsp;multiplayer&nbsp;workspaces |
| [cmux](https://github.com/manaflow-ai/cmux) | 🔵&nbsp;GPL‑3.0<sup>[5]</sup> | hybrid | 🍏 | [✅&nbsp;Multiple](# "✅ claude&#10;✅ codex&#10;✅ agy&#10;✅ pi&#10;✅ hermes&#10;+ any CLI agent") | ✅&nbsp;SSH (`cmux ssh`) | ❌ | 🔵&nbsp;iOS&nbsp;(beta) | ❌ | libghostty&nbsp;terminal,&nbsp;notifications,&nbsp;no&nbsp;worktrees |
| [Ampcode](https://ampcode.com) | ❌&nbsp;Proprietary | 🖱️&nbsp;⌨&nbsp;🌐 | 🐧&nbsp;🍏&nbsp;🪟 | ❌&nbsp;Single | 🔵&nbsp;cloud&nbsp;orbs | 🔵&nbsp;cloud‑hosted | ✅&nbsp;iOS,&nbsp;Android | [✅&nbsp;built‑in](# "cloud orbs") | Multi‑model&nbsp;(BYOK),&nbsp;multiplayer,&nbsp;subagents |
| [Hermes&nbsp;Desktop](https://github.com/NousResearch/hermes-agent) | ✅&nbsp;MIT | 🖱️&nbsp;⌨&nbsp;🌐 | 🐧&nbsp;🍏&nbsp;🪟 | ❌&nbsp;Single<sup>[6]</sup> | ✅&nbsp;SSH,&nbsp;Docker,&nbsp;cloud | ✅&nbsp;🖵&nbsp;🌐 | 🔵&nbsp;chat&nbsp;bots<sup>[7]</sup> | [✅&nbsp;built‑in](# "Docker, Modal, Daytona, Vercel Sandbox") | Persistent&nbsp;memory,&nbsp;self‑improving&nbsp;skills,&nbsp;voice |
| **TUI** | | | | | | | | | |
| [Herdr](https://github.com/herdrdev/herdr) | ✅&nbsp;Apache‑2.0 | ⌨&nbsp;🖱️<sup>[8]</sup> | 🐧&nbsp;🍏&nbsp;🪟 | [✅&nbsp;Multiple](# "✅ claude&#10;✅ codex&#10;✅ pi&#10;✅ agy (CLI)&#10;✅ hermes (CLI)&#10;+ any CLI agent") | ✅&nbsp;SSH&nbsp;machines | ✅&nbsp;🖵&nbsp;⌨ | ✅&nbsp;iOS,&nbsp;Android | [🔵&nbsp;plugin](# "Docker Sandboxes (sbx) via herdr-sbx-plugin") | Rust&nbsp;runtime,&nbsp;agent&nbsp;state&nbsp;tracking,&nbsp;socket&nbsp;API |
| [Agent&nbsp;Deck](https://github.com/asheshgoplani/agent-deck) | ✅&nbsp;MIT | ⌨&nbsp;🌐 | 🐧&nbsp;🍏&nbsp;WSL | [✅&nbsp;Multiple](# "✅ claude&#10;✅ codex&#10;✅ agy&#10;✅ pi&#10;✅ hermes (CLI)&#10;+ any CLI agent") | ✅&nbsp;SSH | ✅&nbsp;🌐 | 🔵&nbsp;phone&nbsp;web&nbsp;UI | [✅&nbsp;built‑in](# "Docker sandbox") | Go&nbsp;binary&nbsp;over&nbsp;tmux,&nbsp;session&nbsp;handoff/fork |
| [Claude&nbsp;Squad](https://github.com/smtg-ai/claude-squad) | ✅&nbsp;AGPL‑3.0 | ⌨ | 🐧&nbsp;🍏 | [✅&nbsp;Multiple](# "✅ claude&#10;✅ codex&#10;✅ opencode&#10;✅ gemini CLI&#10;+ amp, aider, custom CLI") | ❌ | ❌ | ❌ | ❌ | Lightweight&nbsp;tmux&nbsp;manager&nbsp;with&nbsp;diff&nbsp;review |
| [OpenCode](https://github.com/anomalyco/opencode) | ✅&nbsp;MIT | ⌨&nbsp;🖱️&nbsp;🌐 | 🐧&nbsp;🍏&nbsp;🪟 | ❌&nbsp;Single | ✅&nbsp;SSH | ✅&nbsp;🖵&nbsp;🌐&nbsp;⌨ | 🔵&nbsp;community&nbsp;apps | ❌ | 75+&nbsp;providers,&nbsp;build/plan&nbsp;agents,&nbsp;subagents |
| **Editor** | | | | | | | | | |
| [Zed](https://github.com/zed-industries/zed) | ✅&nbsp;GPL‑3.0<sup>[9]</sup> | 🖱️ | 🐧&nbsp;🍏&nbsp;🪟 | [🔵&nbsp;Multiple](# "✅ zed agent&#10;🔵 claude&#10;🔵 codex&#10;🔵 agy&#10;🔵 pi&#10;🔵 hermes&#10;+ ACP registry") | ✅&nbsp;SSH&nbsp;remote | ❌ | ❌ | [✅&nbsp;built‑in](# "OS sandbox (bwrap/Seatbelt), DevContainers") | GPU&nbsp;code&nbsp;editor;&nbsp;[worktree&nbsp;notes](IDE.md#worktrees) |

<br/><br/>
🐧 Linux · 🍏 macOS · 🪟 Windows &nbsp;|&nbsp; 🖵 Desktop · 🌐 Web · 🖱️ GUI · ⌨ TUI &nbsp;<br/><br/>


> Most listed tools include built‑in git worktree isolation; exceptions are noted.

[1] Run the ADE server/daemon headlessly on a remote machine (eg. a worker or VPS) and control it remotely from another device; icons show supported remote clients.<br/>
[2] Connects over LAN, Tailscale, or T3 Connect.<br/>
[3] Linux (and Windows for bb) desktop builds are alpha/experimental; web/CLI works via `npx` on bb.<br/>
[4] Formerly Superset.<br/>
[5] Client is GPL‑3.0‑or‑later; server/relay components use BUSL‑1.1.<br/>
[6] hermes only; can delegate coding tasks to claude code via bundled skill/plugin.<br/>
[7] Telegram, Discord, Slack, WhatsApp, Signal gateways.<br/>
[8] Terminal TUI in `herdr`; native GPUI desktop app in [herdr-app](https://github.com/herdrdev/herdr-app).<br/>
[9] Core editor is GPL‑3.0; GPUI and reusable crates are Apache‑2.0.
