---
name: create-worker
description: Use on a workstation when creating, starting, or repairing an isolated incus project worker on the VPS.
compatibility: SSH access to the VPS (incus-admin user), bash, and jq on the workstation.
---

# Create worker

Each project runs inside its own persistent unprivileged nixos incus container (`<project>-worker`) on the VPS. Source files, `T3` server, coding agents, and scoped credentials stay inside that container.

## Build or refresh the template image

Run the following from the `toolbelt` repository on the workstation when `toolbelt-worker` (or `toolbelt-worker-docker` with `--docker`) does not exist yet on the VPS or needs updated `toolbelt` config:

```sh
worker/build-template.sh --host <vps-host>
```

Set `VPS_HOST` to omit `--host`. Add `--docker` to publish the docker-enabled template image (`toolbelt-worker-docker`). Check that swap is enabled on the VPS if `nixos-rebuild switch` runs out of RAM during the build.

## Provision or reuse a project worker

Confirm the VPS SSH alias (`<vps-host>`), the lowercase project slug (`PROJECT`), whether nested docker (`--docker`) or custom CPU/RAM/disk limits are needed, and a scoped `tag:sandbox` tailscale auth key (only needed on first creation). Never paste auth keys into chat, logs, or incus profile files.

```sh
worker/provision-worker.sh PROJECT \
  --host <vps-host> \
  --tailscale-authkey-file /path/to/sandbox-authkey \
  --open
```

`worker/profiles/sandbox.json` (and `sandbox-docker.json` with `--docker`) is synced to the VPS, `PROJECT-worker` is created or started from the local template image, the workstation SSH public key is authorized, `tailscaled` is enrolled with `tag:sandbox`, `tailscale serve` is enabled for HTTPS, and a one-time `T3` pairing link is printed.

Add `--docker` for nested unprivileged docker, or `--cpu`, `--memory`, and `--disk` for per-project limits. Existing containers are reused and started without losing workspace or `T3` state.

## Connect and scope credentials

- Open the printed `T3` HTTPS pairing link in `T3` Desktop (or pass `--open`).
- Connect over SSH with `ssh worker@PROJECT-worker` (or the printed MagicDNS FQDN) to clone the repository into `~/workspace` and configure project-scoped credentials (deploy keys, github tokens, provider auth).

> [!NOTE]
> `tag:sandbox` devices are blocked by tailscale ACLs from reaching the workstation, home LAN, VPS host, or other project workers.
