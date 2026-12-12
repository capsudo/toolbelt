# worker

Container for Pi agent + T3 Code server + ai-memory server (reachable through Tailscale).

## Stack

|  |  |
| --- | --- |
| **Component** | |
| [T3 Code server](https://github.com/pingdotgg/t3code) | Interface for controlling coding agents remotely, viewing their activity and getting notifications through T3 Connect. |
| [Pi agent](https://github.com/earendil-works/pi/tree/main/packages/coding-agent) + [ai-memory extension](https://github.com/akitaonrails/ai-memory/blob/v3.4.5/crates/ai-memory-cli/src/commands/install_hooks.rs#L6105) | Barebone coding agent<sup>[1]</sup>. |
| [Antigravity agent](https://antigravity.google/docs/cli/) (`agy`) | Coding agent for Gemini models. |
| [ai-memory server](https://github.com/akitaonrails/ai-memory) | Store and search shared agent memory. |
| [Tailscale](https://github.com/tailscale/tailscale) | Make ai-memory server reachable from approved ai-memory clients. |
| [nix&nbsp;CLI](https://nixos.org/) + [Home&nbsp;Manager](https://nix-community.github.io/home-manager/) | Declarative user configuration. |
| **Feature** | |
| [Concurrent-write protection](#preventing-concurrent-writes) | Prevent two copies of the application stack from using the same persistent volume. |
| [Alternative HTTP server](#alternative-http-server-when-normal-startup-fails) | Keep the container accessible for troubleshooting without starting the applications. |

[1] Open source.

## How it works

All services run in one container to keep hosting costs down (most managed container hosting providers charge per container).<br/>One persistent volume is mounted at `/data` for application state, credentials and private logs.

[![Connections between the T3 Code app, T3 Connect, and the worker container; Pi connects to ai-memory through its extension, while approved ai-memory clients connect through Tailscale.](../worker/docs/stack.png)](../worker/docs/stack.svg)

| Listener / endpoint | Access and purpose |
| --- | --- |
| **External** | |
| Hosting port `0.0.0.0:8080` | In normal mode, HTTP and WebSocket requests are forwarded to the internal T3 Code server, except `/healthz`. |
| Health check `:8080/healthz` | Reports readiness or setup pending in normal mode; also served by the alternative HTTP server when applications are stopped. |
| Alternative HTTP server `0.0.0.0:8080` | Uses the same hosting port instead of the normal proxy, without starting applications. `/healthz` returns 503 while ownership exists and 200 when it is absent; neither response means applications are running. |
| ai-memory MCP `http://worker01.EXAMPLE-tailnet.ts.net:49374/mcp` | For approved ai-memory clients over Tailscale with dedicated ai-memory client credentials. |
| ai-memory web dashboard `http://worker01.EXAMPLE-tailnet.ts.net:49374/web/login` | For approved ai-memory clients over Tailscale; sign in with an ai-memory user account, not an API credential. Uses the same port 49374 as MCP. |
| **Internal** | |
| T3 Code server `127.0.0.1:3773` | Internal listener, reached remotely through T3 Connect or the hosting port. |
| ai-memory server `127.0.0.1:49374` | Internal listener shared by the Pi extension, MCP, API and web dashboard; not forwarded through port 8080. |

> [!NOTE]
> Pi is started on demand (when a thread uses it). T3 Code server and ai-memory run continuously, so a scale-to-zero configuration on a container provider like Fly.io is not suitable for this setup.

## Setup

Ask your coding agent to set this up following the instructions in [AGENT-SETUP.md](../worker/AGENT-SETUP.md#setup).

## Features

### Preventing concurrent writes

Some hosting services start a replacement container before stopping the old one. If SQLite locks are not shared correctly between those containers, both copies can write the same ai-memory database and corrupt it.

Before starting any applications, an ownership directory is created at `/data/worker.owner` by [state-owner.mjs](../worker/state-owner.mjs). If it already exists, another copy of the stack is not started. This protects the startup of the whole stack: ai-memory, T3, Pi and Tailscale, including their state under `/data`. It is not a filesystem-wide write lock and cannot stop an unrelated program from opening those files directly.

The ownership directory is removed only after a successful shutdown and a check that no application processes remain. After a crash or uncertain shutdown, it is kept and another startup is refused rather than risk a second writer.

### Alternative HTTP server when normal startup fails

For troubleshooting when the normal startup command cannot be used, a small Node.js HTTP server can be run instead. It answers the hosting health check on port 8080 so the container stays running for file inspection, without starting T3, Pi, ai-memory or Tailscale or opening their databases. It is not started automatically after an application error.

To use it instead of the default `/usr/bin/tini -g -- /opt/worker/entrypoint.sh` startup command, replace the container's entrypoint with:

`node --input-type=module -e 'import { startMaintenanceResponder } from "/opt/worker/state-owner.mjs"; startMaintenanceResponder({ directory: "/data/worker.owner" });'`

> [!NOTE]
> On Hostim, paste that command into the [Command Override field](../worker/hostvim/README.md#startup-command). Changing this field does not stop writers in the old container, so running applications must be shut down first.

The same alternative server is used after an explicitly requested application shutdown, while the image or settings are changed. HTTP 503 is returned while the ownership directory exists, and HTTP 200 when it is absent. Neither response means the applications are running. Restoring normal startup requires clearing the command override and, if a shutdown was requested, removing the restart-block directory after confirming the old processes have stopped.

### Home manager

The image installs the `nix` and `home-manager` CLIs.<br/>
`nix` builds the config and `home-manager` activates it.

On first startup and after replacement, the container activates Home Manager. If activation fails, check `/data/logs/home-manager.log`, fix the error and restart to retry.

### Pi settings

On HM activation, `toolbelt.pi` applies [Pi settings](harness.md#settings), including the default model, and installs [plugins](harness.md#plugins).

### T3 server

Home Manager applies the [config](../worker/hm/flake.nix) that installs T3 server<sup>[1]</sup> (and also coding agent CLIs) from [nixpkgs](https://github.com/NixOS/nixpkgs) input (`nixos-26.11`).

> T3 is temporarily not from nixpkgs but build from [source](https://github.com/NixOS/nixpkgs/pull/589125). This is because `nixos-26.11` does not include >= 0.1.15<sup>[2]</sup> which includes the [fix for Antigravity background commands](https://github.com/pingdotgg/t3code/pull/38916).

Before starting T3, [T3 shared settings](ADE.md#shared-t3-settings)<sup>[3]</sup> and [Pi launcher](ADE.md#pi-launcher-wrapper) from respective toolbelt modules are applied.

> This overrides existing matching settings / Pi launcher path.

[1] it's t3 code server, not the desktop app and without extra agent CLIs.<br/>
[2] at time of writing.<br/>
[3] provider instances, default model (= pi's default), favorites, etc.<br/>

### `toolbelt` nix module in HM config

The HM configuration [hm/flake.nix](../worker/hm/flake.nix) imports:
- [`toolbelt-pi` module](../pi/module.nix) with:
	- `setup = "worker"`,
	- `piDir = "/data/pi"`,
	- `managePlugins = true`,
	- `modelDelegationInstructions = true`.
- [`toolbelt-t3` module](../t3/module.nix) for shared [T3 settings](ADE.md#shared-t3-settings): models and provider instances.
- [`toolbelt-t3-pi-ai-memory` module](../t3-pi-ai-memory/module.nix) for the [T3 pi launcher](ADE.md#pi-launcher-wrapper).
- [`toolbelt-rules` module](../rules/module.nix)
- [`toolbelt-instructions` module](../instructions/module.nix) for `/data/pi/AGENTS.md`.

> The flake is copied to `/data/home/.config/home-manager/` on startup.

### update the configuration

To update the Toolbelt configuration manually, run both commands as `node` (UID 1000):

1. update flake input:  `nix flake update toolbelt --flake ~/.config/home-manager`

	> `flake.lock` file stays on `/data` (permanent volume) so this is not needed on container *replacement*.

2. build and activate the config: `home-manager switch --flake ~/.config/home-manager#worker`.

	> Manual activation is not needed after a container replacement; it runs automatically. After a manual update, the T3 settings are applied at the next startup.
