---
name: create-worker
description: Use on a workstation when creating, starting, or repairing an isolated incus project worker on the hub.
compatibility: SSH access to the hub (incus-admin user), bash and jq on the workstation; signed-in gh for github deploy keys.
---

# Create worker

Each project runs inside its own persistent unprivileged nixos incus container (`<project>-worker`) on the hub. Source files, `T3` server, coding agents, and scoped credentials stay inside that container.

One-time hub/tailscale setup and template image builds (`worker/build-template.sh`) are documented in `docs/hub.md`; in-place container updates are documented in `docs/worker.md` in the `toolbelt` repository.

## Provision or reuse a project worker

Confirm the hub SSH alias (`<hub-host>`), the repository (`--repo` as a github `OWNER/REPO` slug or git HTTPS/SSH URL) or lowercase project slug (`PROJECT`), whether nested docker (`--docker`) or custom `--cpu`, `--memory`, or `--disk` limits are needed, and that a scoped `tag:worker` tailscale OAuth client secret (`<client-secret>?ephemeral=false&preauthorized=true`) is present at `~/.config/toolbelt/worker-tailscale-authkey` on first creation (override with `--tailscale-authkey-file` or `TAILSCALE_AUTHKEY`). Never paste auth keys into chat, logs, or incus profile files.

Resolve the script path from this skill directory:

```sh
scripts/provision-worker.sh \
  --repo OWNER/REPO \
  --host <hub-host> \
  --open-ade \
  --open-ide
```

Set `HUB_HOST` to omit `--host`, and pass `--ssh-config <path>` (or set `SSH_CONFIG`) if the hub SSH alias is defined outside `~/.ssh/config`. Pass `--repo <url-or-slug>` to clone into `/PROJECT` before registering the `T3` project; `PROJECT` is derived from the repository name when omitted (pass `PROJECT` explicitly to override it, or omit `--repo` for an empty `/PROJECT`). On reuse, existing `/PROJECT` origin is verified against `--repo`, and mismatched repositories or non-empty non-git directories are refused.

For `github.com` repositories, sign in with `gh auth login --hostname github.com` on the workstation as a repository admin. An Ed25519 key pair is generated inside the worker; the private key stays in the worker, and only the public key is uploaded via `gh` as a write-enabled deploy key for that repository (used for git over SSH, not `gh` login). On rerun, an existing write-enabled key is reused and matching checkouts are switched to SSH without recloning. Pass `--no-deploy-key` for a public HTTPS clone or separately managed git credentials. Remove the deploy key under **Settings → Deploy keys** on github when retiring a worker.

`profiles/worker.json` (and `profiles/worker-docker.json` with `--docker`) is synced to the hub, `PROJECT-worker` is created or started from the local template image (`toolbelt-worker` or `toolbelt-worker-docker`), `/PROJECT` and `/PROJECT.worktrees` are configured for `T3` and VS Code worktrees, the workstation SSH public key is authorized (`--ssh-key` to override), `tailscaled` is enrolled with `tag:worker`, `tailscale serve` is enabled for HTTPS, provider auth is synced (`--no-sync-auth` to skip), a workstation SSH host entry (`~/.ssh/config.d/PROJECT-worker.conf`) and `~/.ssh/known_hosts` entries are written (`--no-ssh-config` to skip), `/PROJECT` and `/PROJECT.worktrees` are added to VS Code Workspace Trust (`--no-vscode-trust` to skip), and both a `code --folder-uri` command and one-time `T3` pairing link are printed. Existing containers are reused without losing workspace or `T3` state.

If the template image is missing on the hub, rebuild it from a `toolbelt` checkout per `docs/hub.md`. If an existing `~/.ssh/known_hosts` entry conflicts with the worker host keys, provisioning stops without replacing it; after an intentional recreation, verify the worker identity before removing the stale entry and rerunning.

## Connect and verify

- Open the printed `T3` HTTPS pairing link in `T3` Desktop (or pass `--open-ade`).
- Open `/PROJECT` in VS Code using the printed `code --folder-uri` command (or pass `--open-ide`; restart VS Code if already running).
- Connect with `ssh worker@PROJECT-worker` to configure any additional project-scoped credentials.
- Verify `tag:worker` enrollment (`tailscale status --json`) and that tailnet ACLs block outbound access to other tailnet hosts.

> [!NOTE]
> `provision-worker.sh` does not apply or verify tailnet ACLs. Blocking `tag:worker` devices from reaching the workstation, home LAN, hub, and other project workers depends on the tailscale ACL policy in `docs/hub.md` being applied on the tailnet.
