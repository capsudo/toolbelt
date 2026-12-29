# worker

Container `<project>-worker` running `T3` server, coding agents, `sshd`, and `tailscaled`.<br/>
Workers run on hub.

## Components

prebuilt nixos incus image with [nix&nbsp;](https://nixos.org/) image + [Home&nbsp;Manager](https://nix-community.github.io/home-manager/)

| Components | Setup | Config | Description |
| --- | --- | --- | --- |
| **Orchestrator** | | | |
| [T3 Code server](https://github.com/pingdotgg/t3code) | HM | [`toolbelt-t3` module](../t3/module.nix)<sup>[1]</sup> | Interface for controlling coding agents remotely, viewing their activity and getting notifications through T3 Connect. |
| **Harness** | | | |
| [Pi](https://github.com/earendil-works/pi/tree/main/packages/coding-agent) + [ai-memory extension](https://github.com/akitaonrails/ai-memory/blob/v3.4.5/crates/ai-memory-cli/src/commands/install_hooks.rs#L6105) | HM | [`toolbelt-pi` module](../pi/module.nix)<sup>[2]</sup> | Barebone coding agent. |
| [codex](https://developers.openai.com/codex/cli/) | HM | [`toolbelt-codex` module](../codex/module.nix) | GPT models. |
| [Antigravity](https://antigravity.google/docs/cli/) (`agy`) | HM | toolbelt-agy | Gemini models. |
| **Directives** | | | |
| Rules | HM |  [`toolbelt-rules` module](../rules/module.nix) | Rules. |
| Instructions | HM | [`toolbelt-instructions` module](../instructions/module.nix) | Instructions for `AGENTS.md`. |
| **Network** | | | |
| [Tailscale](https://github.com/tailscale/tailscale) | nixos | config | Reach ai-memory server. |

[1] for shared [T3 settings](ADE.md#shared-t3-settings): models and provider instances. <br/>
[2] [Pi settings](harness.md#settings), including the default model, and installs [plugins](harness.md#plugins). with `setup = "worker"`, `piDir = "/data/pi"`, `managePlugins = true`, `modelDelegationInstructions = true`.<br/>

> T3 is temporarily not from nixpkgs but build from [source](https://github.com/NixOS/nixpkgs/pull/589125). This is because `nixos-26.11` does not include >= 0.1.15<sup>[2]</sup> which includes the [fix for Antigravity background commands](https://github.com/pingdotgg/t3code/pull/38916).

## Configuration files

|  |  |
| --- | --- |
| [tailscale-policy.example.json](../worker/config/tailscale-policy.example.json) | Example tailscale policy<sup>[1]</sup> for workstation access to the hub and workers, and [ai-memory access](hub.md#ai-memory-credentials) from both. |
| [worker.json](../worker/profiles/worker.json) | profile base container hardware limits (vCPU, RAM, UID/GID map...) |
| [worker-docker.json](../worker/profiles/worker-docker.json) | add-on profile<sup>[2]</sup> enabling nested unprivileged docker. |
| [flake.nix](../worker/nix/flake.nix) | Declares inputs and defines `worker` and `worker-docker` nixos outputs. |
| [nixos.nix](../worker/nix/nixos.nix) | System-level nixos config (`tailscaled`, key-only `sshd`, firewall, `worker` user, base packages). |
| [hm.nix](../worker/nix/hm.nix) | Home Manager config (`T3` server, coding agents, `toolbelt` modules, and `t3-server` user service). |
| [docker.nix](../worker/nix/docker.nix) | Opt-in nixos module enabling docker for `worker-docker`. |

[1] apply manually in Tailscale Admin Console -> Access controls or via the tailscale API<br/>
[2] Opt-in: allows running docker builds and containers (eg. compose services, testcontainers) inside the unprivileged worker without granting host root access.

> Rebuild the hub [template image](hub.md#build-the-template-image) after changing `worker/nix/` or `toolbelt` modules so future workers include the updates.

## Scripts

| | |
| --- | --- |
| [apply-t3-settings.mjs](../worker/nix/apply-t3-settings.mjs) | Merges managed `toolbelt` `T3` model and provider settings into saved `T3` settings<sup>[1]</sup>. |
| [build-template.sh](../worker/build-template.sh) | Builds and publishes the local `worker-template` (and optional `worker-template-docker`) nixos image on the hub. |
| [setup-worker.sh](../worker/setup-worker.sh) | Creates or reuses `<project>-worker` over SSH, enrolls `tailscaled` with `tag:worker` and `tag:ai-memory-client`, enables HTTPS, and prints a `T3` pairing link. |
| [delete-worker.sh](../worker/delete-worker.sh) | Revokes the managed github deploy key and ai-memory client token before deleting one confirmed worker over SSH. |
| [worker-devices.py](../worker/worker-devices.py) | Workstation helper for worker identity, tags, updates and tailscale device removal. |
| [update-workers.sh](../worker/update-workers.sh) | Updates all running workers. Installed on hub (`~/.local/bin/update-workers.sh`)<sup>[2]</sup>. |

[1] before `t3-server` starts, preserving unmanaged fields.<br/>
[2] installation on hub is described in [hub.md](hub.md#install-worker-update-script).


## How it works

0. A local nixos template image (`worker-template`) is built on the hub with `nixos-rebuild switch` and saved via `incus publish`<sup>[1]</sup>.
1. workstation creates incus `<project>-worker` container on the hub over SSH via [setup-worker.sh](../worker/setup-worker.sh)<sup>[Z]</sup>.
2. Each container has source code in `/<project>` and git worktrees in `/<project>.worktrees` inside the container.
3. workstation pairs/connects to this T3 server (over Tailscale HTTPS).
4. container's T3 server controls coding agents working on `/<project>`.

![The workstation reaches the hub over SSH and each worker T3 server over Tailscale HTTPS. Each worker can run pi, codex, or agy and has a root disk and a separate persistent volume for its home, T3 history, repository and worktrees.](../diagrams/sandbox-target-flow.svg)

[1] so shared `/nix/store` files are deduplicated across containers on `btrfs`.<br/>
[2] cloned from that image.<br/>

### Storage

| Volume | Type | Description | Quota |
| --- | --- | --- | --- |
| root | root disk | nixOS and packages | 15 GB<sup>[1]</sup> |
| data | [custom incus volume](https://linuxcontainers.org/incus/docs/main/howto/storage_volumes/) | repo, T3 history, attachments, settings and credentials | 15 GB<sup>[2]</sup> |

| Volume directory | Worker path  | Worker bind mount | Contents |
| --- | --- | --- | --- |
| `worker/` | `/home/worker` | — | T3 history, attachments, settings and credentials |
| `checkout/` | `/home/checkout` | `/<project>` | Repo checkout (uncommitted changes and `codesync/`) |
| `worktrees/` | `/home/worktrees` | `/<project>.worktrees` | Git worktrees |

> data volume is mounted at `/home` because T3 data is stored there.
> repo (checkout and worktrees) is [bind-mounted](../worker/nix/worker-data.sh) at `/<project>` and `/<project>.worktrees` so it's cleaner in VSC.

[1] Pass `--root-quota 20GiB` to change the root disk quota.<br/>
[2] Pass `--data-quota 30GiB` to change the data volume quota. Omit it to keep an existing quota.

### SSH connection

- worker **host** SSH key pair: identifies the SSH server (worker).
- workstation **user** SSH key pair: identifies the user connecting to the worker.

1. The ML-DSA-44 + Ed25519 *host* key pair is generated on the worker at first boot<sup>[1]</sup>.
2. The public *user* key is copied from the workstation to the worker to authorize SSH login<sup>[2]</sup>.
3. The public *host* key is copied from the worker to `~/.ssh/known_hosts` on the workstation<sup>[3]</sup> to verify the worker identity on future connections.

[1] step 2 of [setup-worker.sh](../worker/setup-worker.sh).<br/>
[2] step 3 of [setup-worker.sh](../worker/setup-worker.sh).<br/>
[3] step 9.b of [setup-worker.sh](../worker/setup-worker.sh).

## Set up a worker

Hub one-time setup (tailscale configuration, template builds) is covered in [hub.md](hub.md)

To create, start or repair a worker, use the [setup-worker skill](../skills/setup-worker.md) **from a workstation**<sup>[1]</sup>, preferably on thread "workers management" of project "toolbelt-setup".<sup>[2]</sup>

> skill needs to be run from workstation because it pairs the worker with the ADE that runs there and also sets up things for IDE connection (IDE host entry, trusted projects, known hosts, etc.).

[1] it is not installed on workers.<br/>
[2] if it exists, otherwise use new thread on "No project".

## Update workers

After pushing changes to `master` in [worker/nix/](../worker/nix/), [imported `toolbelt` modules](../worker/nix/hm.nix) or [incus profiles](../worker/profiles/), use the [update-workers skill](../skills/update-workers.md) **from a workstation**.

> skill needs to be run from workstation because it runs [update-workers.sh](../worker/update-workers.sh) on the hub over SSH: `ssh <hub-host> ~/.local/bin/update-workers.sh`<sup>[0]</sup>.

It updates **container config** and **incus profiles**<sup>[1]</sup> on all running workers<sup>[2]</sup>:

1. if a newer version exists, `update-workers.sh` is refreshed on hub (from toolbelt repo). `--skip-self-update` to skip.
2. `worker` and `worker-docker` profiles are updated<sup>[3]</sup>
3. inside each running worker<sup>[4]</sup>, `nixos-rebuild switch` is run and `t3-server` is restarted if managed `T3` settings<sup>[5]</sup> changed.
4. After config updates, missing tailscale tags are repaired and T3 HTTPS is checked for running workers. For stopped workers, tag repair requires a saved `<incus-uuid>:<tailscale-node-id>` pair<sup>[6]</sup>. Check it on the hub with `incus config get <project>-worker user.toolbelt.tailscale`.

![Worker updates are triggered through the hub over SSH while workers and the hub pull files from github](../diagrams/worker-update-flow.svg)

[0] This is an example command, running it directly this way skips tailscale tag repair and T3 HTTPS checks. [worker-devices.py](../worker/worker-devices.py update) update should be used instead.<br/>
[1] Pass `--no-profiles` / `--no-config` to run only one part.<br/>
[2] Pass `--worker <project>` for one worker.<br/>
[3] CPU, RAM, and disk limits take effect immediately; security and syscall settings take effect after restarting the container.<br/>
[4] Stopped workers are flagged via `/var/lib/toolbelt/pending-update` for a rebuild on next start. `toolbelt-pending-update.service` also checks tags, HTTPS serve config and local T3 readiness.<br/>
[5] Managed `T3` settings (`~/.config/toolbelt/t3-settings.json`) are merged into `~/.t3/userdata/settings.json` by [apply-t3-settings.mjs](../worker/nix/apply-t3-settings.mjs) on `t3-server.service` startup (`ExecStartPre` in [hm.nix](../worker/nix/hm.nix)), preserving unmanaged fields.<br/>
[6] The pair is saved in the [incus instance config](https://linuxcontainers.org/incus/docs/main/reference/instance_options/#instance-miscellaneous:user.*) on the hub during worker setup or update.

## Delete a worker

Request “delete this worker” from a T3 thread on the worker, or use the [delete-worker skill](../skills/delete-worker.md) directly on the workstation. Follow the [forwarded request](../instructions/worker/forward-worker-requests.md) to the workstation thread for confirmation and results.

Check [worker storage](#storage) and back up any data to keep before confirming deletion.

> root disk volume is deleted but `<project>-data` volume is kept, including any credentials still on it.

The worker must be running to inspect its managed github deploy key or remove the revoked ai-memory token from `<project>-data`. The matching key is revoked via workstation `gh` before the ai-memory client token is revoked and the container is deleted. Pass `--no-deploy-key` to skip github cleanup.

The tailscale node ID is verified before revocation. After container deletion, the cached certificates and verified tailscale device are removed. Check any reported pending cleanup before reusing the name. The ai-memory project and `pcloud:codesync/<project>` are kept.

## codesync/

Two-way sync between `/<project>/codesync/` (gitignored) and `pcloud:codesync/<project>` via [rclone bisync](../worker/nix/worker-codesync.sh).

During [worker setup](../skills/setup-worker.md), pCloud credentials are copied from workstation to worker.

**First sync:** Both folders are backed up on worker. For conflicts, the newer copy is kept.<br/>
**Later syncs:** Both copies are kept on conflict. [systemd service](../worker/nix/nixos.nix) runs at boot and 60 seconds after each successful sync. It stops on failure.

> [!WARNING]
> The pCloud token grants access to the entire account.
