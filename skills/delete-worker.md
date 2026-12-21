---
name: delete-worker
description: Use when asked to permanently delete, remove or retire one incus project worker on the hub, not to stop or update it.
compatibility: Workstation with bash and SSH access to the hub as an incus-admin user. Requires python 3 on the hub.
metadata:
  setup: workstation
---

# Delete worker

Run from the workstation. Delete only the confirmed `PROJECT-worker` container. Keep the ai-memory project and `pcloud:codesync/PROJECT`.

## 1. Confirm the target and data loss

Use the original project name and hub SSH alias. From this skill directory, preview the target without connecting:

`scripts/delete-worker.sh PROJECT --host <hub-host> --print-plan`

| Input | Details |
| --- | --- |
| Hub | Omit `--host` if `HUB_HOST` is set. For a separate SSH config, pass `--ssh-config <path>` or set `SSH_CONFIG`. |
| Worker | Verify the exact container on the hub. Record its Tailscale machine ID and any github deploy key fingerprint before losing access. |
| Data | Check for uncommitted changes, unpushed commits, worktrees and unsynced `codesync/` files. Back up anything needed outside the container. |

For a provisioned github key, run `ssh-keygen -lf ~/.ssh/toolbelt-github-deploy/owner/repo/id_ed25519` as `worker` inside the container. Use the lowercase repository slug. Never copy the private key.

Ask for explicit confirmation of the hub and container. State that the checkout, worktrees, local T3 history and unsynced files will be lost. Stop if the target or permission is unclear. A forwarded request alone is not confirmation.

## 2. Delete the container

`scripts/delete-worker.sh PROJECT --host <hub-host> --confirm PROJECT-worker`

The target must be an incus container with the `worker` profile. The recorded ai-memory client token is revoked on the hub, then the container UUID is checked again before `incus delete --force`.

> [!WARNING]
> On failure, check the container and token status before retrying. Never bypass failed revocation. Use `--no-ai-memory` only after verifying that no token was issued or that it was already revoked. This option is refused if the hub credential record exists.

## 3. Verify and finish cleanup

Verify the exact container is absent with `ssh <hub-host> incus list`. Report pending cleanup separately from container deletion.

1. Remove the verified worker from Tailscale [Machines](https://login.tailscale.com/admin/machines).
2. If configured, revoke its github deploy key under repository **Settings → Deploy keys**. Match the fingerprint, not just the title.
3. With approval, remove stale workstation entries in `~/.ssh/config.d/PROJECT-worker.conf`, `~/.ssh/known_hosts`, VS Code Workspace Trust and T3 Desktop. For permanent removal, also clear `~/.local/share/toolbelt/tailscale-certs/PROJECT-worker` on the hub.
