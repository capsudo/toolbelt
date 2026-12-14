---
name: create-worker
description: Use on a workstation when creating, starting, or repairing an isolated incus project worker on the hub.
compatibility: SSH access to the hub (incus-admin user), bash and jq on the workstation; signed-in gh for github deploy keys.
---

# Create worker

Each project runs inside its own persistent unprivileged nixos incus container (`<project>-worker`) on the hub. Source files, `T3` server, coding agents, and scoped credentials stay inside that container.

## Build or refresh the template image

Run the following from the `toolbelt` repository on the workstation when `toolbelt-worker` (or `toolbelt-worker-docker` with `--docker`) does not exist yet on the hub or needs updated `toolbelt` config:

```sh
worker/build-template.sh --host <hub-host>
```

Set `HUB_HOST` to omit `--host`, and pass `--ssh-config <path>` (or set `SSH_CONFIG`) if the hub SSH alias is outside `~/.ssh/config`. Add `--docker` to publish the docker-enabled template image (`toolbelt-worker-docker`). Check that swap is enabled on the hub if `nixos-rebuild switch` runs out of RAM during the build.

## Provision or reuse a project worker

Confirm the hub SSH alias (`<hub-host>`), the repository (`--repo` as a github `OWNER/REPO` slug or git HTTPS/SSH URL) or lowercase project slug (`PROJECT`), whether nested docker (`--docker`) or custom CPU/RAM/disk limits are needed, and that a scoped `tag:worker` tailscale OAuth client secret (`<client-secret>?ephemeral=false&preauthorized=true`) is present at `~/.config/toolbelt/worker-tailscale-authkey` (only needed on first creation; override with `--tailscale-authkey-file` or `TAILSCALE_AUTHKEY`). Never paste auth keys into chat, logs, or incus profile files.

```sh
worker/provision-worker.sh \
  --repo OWNER/REPO \
  --host <hub-host> \
  --open-ade \
  --open-ide
```

Pass `--repo <url-or-slug>` to clone the repository into `/PROJECT` before registering the `T3` project; `PROJECT` is derived from the repository name when omitted (pass `PROJECT` explicitly to override it, or omit `--repo` to start with an empty `/PROJECT` directory). On reuse, the script verifies that the existing `/PROJECT` origin matches `--repo` and refuses mismatched repositories or non-empty non-git directories.

For github.com repositories, sign in with `gh` on the workstation as a repository admin. The private key stays in the worker; workstation `gh` uploads only the public key as a write-enabled deploy key for that repository. The worker uses the key for git over SSH, not for `gh` login. Pass `--no-deploy-key` for a public HTTPS clone or to use separately managed git credentials.

`worker/profiles/worker.json` (and `worker-docker.json` with `--docker`) is synced to the hub, `PROJECT-worker` is created or started from the local template image, `/PROJECT` and `/PROJECT.worktrees` are created and configured for `T3` worktrees, the workstation SSH public key is authorized, `tailscaled` is enrolled with `tag:worker`, `tailscale serve` is enabled for HTTPS, a workstation SSH host entry is written to `~/.ssh/config.d/PROJECT-worker.conf`, `/PROJECT` and `/PROJECT.worktrees` are added to VS Code Workspace Trust (opt-out with `--no-vscode-trust`), and both a `code --folder-uri` command and one-time `T3` pairing link are printed.

Add `--docker` for nested unprivileged docker, or `--cpu`, `--memory`, and `--disk` for per-project limits. Existing containers are reused and started without losing workspace or `T3` state.

## Connect and scope credentials

- Open the printed `T3` HTTPS pairing link in `T3` Desktop (or pass `--open-ade`).
- Open `/PROJECT` directly in VS Code using the printed `code --folder-uri` command (or pass `--open-ide`). Restart VS Code if it was already running so the new Workspace Trust entries take effect.
- Connect with `ssh worker@PROJECT-worker` to set up any additional project-scoped credentials. If `--repo` was omitted, rerun provisioning with `--repo` or clone manually into `/PROJECT`.

> [!NOTE]
> `tag:worker` devices are blocked by tailscale ACLs from reaching the workstation, home LAN, hub, or other project workers.
