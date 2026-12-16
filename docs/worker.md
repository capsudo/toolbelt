# worker

Container `<project>-worker` running `T3` server, coding agents, `sshd`, and `tailscaled`.<br/>
Workers run on hub.

## Components

prebuilt nixos incus image with [nix&nbsp;](https://nixos.org/) image + [Home&nbsp;Manager](https://nix-community.github.io/home-manager/)

| Components | Setup | Config | Description |
| --- | --- | --- | --- |
| [T3 Code server](https://github.com/pingdotgg/t3code) | HM | [`toolbelt-t3` module](../t3/module.nix)<sup>[1]</sup> | Interface for controlling coding agents remotely, viewing their activity and getting notifications through T3 Connect. |
| [Pi agent](https://github.com/earendil-works/pi/tree/main/packages/coding-agent) + [ai-memory extension](https://github.com/akitaonrails/ai-memory/blob/v3.4.5/crates/ai-memory-cli/src/commands/install_hooks.rs#L6105) | HM | [`toolbelt-pi` module](../pi/module.nix)<sup>[2]</sup> + [`toolbelt-t3-pi-ai-memory` module]<sup>[2]</sup> | Barebone coding agen with shared toolbelt rules, instructions, skills, and T3 settings. |
| Rules | HM |  [`toolbelt-rules` module](../rules/module.nix) | rules |
| Instructions | HM | [`toolbelt-instructions` module](../instructions/module.nix) | instructions for for `AGENTS.md` |
| [Antigravity agent](https://antigravity.google/docs/cli/) (`agy`) | HM | toolbelt-agy | Coding agent for Gemini models. |
| [Tailscale](https://github.com/tailscale/tailscale) | nixos | config | Make ai-memory server reachable from approved ai-memory clients. |

[1] for shared [T3 settings](ADE.md#shared-t3-settings): models and provider instances. <br/>
[2] [Pi settings](harness.md#settings), including the default model, and installs [plugins](harness.md#plugins). with `setup = "worker"`, `piDir = "/data/pi"`, `managePlugins = true`, `modelDelegationInstructions = true`.<br/>
[3] for the [T3 pi launcher](ADE.md#pi-launcher-wrapper). <br/>

> T3 is temporarily not from nixpkgs but build from [source](https://github.com/NixOS/nixpkgs/pull/589125). This is because `nixos-26.11` does not include >= 0.1.15<sup>[2]</sup> which includes the [fix for Antigravity background commands](https://github.com/pingdotgg/t3code/pull/38916).

## Configuration files

|  |  |
| --- | --- |
| [tailscale-policy.example.json](../worker/config/tailscale-policy.example.json) | Example tailscale config<sup>[1]</sup>. allowing SSH and HTTPS from `tag:workstation` to `tag:worker`. |
| [worker.json](../skills/create-worker/profiles/worker.json) | profile base container hardware limits (vCPU, RAM, UID/GID map...) |
| [worker-docker.json](../skills/create-worker/profiles/worker-docker.json) | add-on profile<sup>[2]</sup> enabling nested unprivileged docker. |
| [flake.nix](../worker/nix/flake.nix) | Declares inputs and defines `worker` and `worker-docker` nixos outputs. |
| [nixos.nix](../worker/nix/nixos.nix) | System-level nixos config (`tailscaled`, key-only `sshd`, firewall, `worker` user, base packages). |
| [hm.nix](../worker/nix/hm.nix) | Home Manager config (`T3` server, coding agents, `toolbelt` modules, and `t3-server` user service). |
| [docker.nix](../worker/nix/docker.nix) | Opt-in nixos module enabling docker for `worker-docker`. |

[1] apply manually in Tailscale Admin Console -> Access controls or via the tailscale API<br/>
[2] Opt-in: allows running docker builds and containers (eg. compose services, testcontainers) inside the unprivileged worker without granting host root access.

## Scripts

| | |
| --- | --- |
| [apply-t3-settings.mjs](../worker/nix/apply-t3-settings.mjs) | Merges managed `toolbelt` `T3` model and provider settings into saved `T3` settings<sup>[1]</sup>. |
| [build-template.sh](../worker/build-template.sh) | Builds and publishes the local `toolbelt-worker` (and optional `toolbelt-worker-docker`) nixos image on the hub. |
| [provision-worker.sh](../skills/create-worker/scripts/provision-worker.sh) | Creates or reuses `<project>-worker` over SSH, enrolls `tailscaled` with `tag:worker`, enables HTTPS, and prints a `T3` pairing link. |

[1] before `t3-server` starts, preserving unmanaged fields.<br/>


## How it works

0. A local nixos template image (`toolbelt-worker`) is built on the hub with `nixos-rebuild switch` and saved via `incus publish`<sup>[1]</sup>.
1. workstation creates incus `<project>-worker` container on the hub over SSH via [provisionning script](../skills/create-worker/scripts/provision-worker.sh)<sup>[Z]</sup>.
2. Each container has source code in `/<project>` and git worktrees in `/<project>.worktrees` inside the container.
3. workstation pairs/connects to this T3 server (over Tailscale HTTPS).
4. container's T3 server controls coding agents working on `/<project>`.

![The workstation provisions project incus containers on the hub over SSH and connects to each T3 server over Tailscale HTTPS](sandbox-target-flow.svg)

[1] so shared `/nix/store` files are deduplicated across containers on `btrfs`.<br/>
[2] cloned from that image<br/>

## Create a new worker

Hub one-time setup (tailscale configuration, template builds) is covered in [hub.md](hub.md)

To create a new worker for a project use [create-worker skill](../skills/create-worker/SKILL.md) **from a workstation**.

> skill needs to be run from workstation because it pairs the worker with the ADE that runs there and also sets up things for IDE connection (IDE host entry, trusted projects, known hosts, etc.).

## Update a worker

- **New containers:** rebuild the local template image on the hub (see [Build the template image](hub.md#build-the-template-image)).
- **Existing container:** copy updated [worker/nix/](../worker/nix/) files into `/etc/nixos/toolbelt-worker` inside `<project>-worker` and run `sudo nixos-rebuild switch --flake /etc/nixos/toolbelt-worker#worker` (or `#worker-docker`).

> Managed `T3` settings (`~/.config/toolbelt/t3-settings.json`) are merged into `~/.t3/userdata/settings.json` atomically by [apply-t3-settings.mjs](../worker/nix/apply-t3-settings.mjs) on `t3-server.service` startup (`ExecStartPre` in [hm.nix](../worker/nix/hm.nix)), preserving unmanaged fields.

## Retire a worker

1. Delete the container on the hub (`incus delete --force <project>-worker`).
2. Remove `<project>-worker` from Tailscale Admin Console -> Machines.
3. Revoke the github deploy key under repository **Settings → Deploy keys** (deleting the container does not revoke it).
4. Optionally remove workstation entries (`~/.ssh/config.d/<project>-worker.conf`, `~/.ssh/known_hosts`, and the `T3` Desktop environment).

## Development

Run local unit tests without connecting to the hub:

```sh
node --test worker/tests/*.test.mjs skills/tests/*.test.mjs pi/tests/*.test.mjs ai-memory/tests/*.test.mjs
```
