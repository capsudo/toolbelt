---
name: delete-worker
description: Use when asked to permanently delete, remove or retire one incus project worker on the hub, not to stop or update it.
compatibility: Workstation with bash and SSH access to the hub as an incus-admin user. Requires python 3 on the hub and, for github deploy keys, jq and authenticated gh on the workstation.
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
| Worker | Verify the exact container on the hub. Record its Tailscale machine ID. The worker must be running to inspect deploy keys. |
| github | For a managed deploy key, confirm `gh` is signed in on the workstation with repository admin access. |
| Data | Check for uncommitted changes, unpushed commits, worktrees and unsynced `codesync/` files. Back up anything needed outside the container. |

Ask for explicit confirmation of the hub, container and deploy key removal. State that the checkout, worktrees, local T3 history and unsynced files will be lost. Stop if the target or permission is unclear. A forwarded request alone is not confirmation.

## 2. Delete the container

`scripts/delete-worker.sh PROJECT --host <hub-host> --confirm PROJECT-worker`

### Steps performed

1. Inspect `PROJECT-worker` on the hub<sup>[1]</sup>:
   - **1.a** Verify the incus container name, `worker` profile and UUID.
   - **1.b** Derive the public key for the github deploy key inside the worker from `~/.ssh/toolbelt-github-deploy/OWNER/REPO/id_ed25519`. Never copy the private key.
2. Revoke the matching github deploy key by ID via workstation `gh`<sup>[1]</sup>. Match the public key, not the title.
3. Verify the target, revoke the recorded ai-memory client token on the hub, then recheck the UUID before `incus delete --force`.

[1] Pass `--no-deploy-key` to skip steps 1 and 2, eg. for a stopped worker with no deploy key. The container name, profile and UUID are still checked in step 3.

If the managed key directory is absent or no public key matches on github, deletion continues. If inspection, lookup or revocation fails, deletion stops.

> [!WARNING]
> On failure, check the container, deploy key and token status before retrying. Never bypass failed revocation. Use `--no-ai-memory` only after verifying that no token was issued or that it was already revoked. This option is refused if the hub credential record exists.

## 3. Verify and finish cleanup

Verify the exact container is absent with `ssh <hub-host> incus list`. Report pending cleanup separately from container deletion.

1. Remove the verified worker from Tailscale [Machines](https://login.tailscale.com/admin/machines).
2. If github cleanup was skipped, report any outstanding deploy key under repository **Settings → Deploy keys**.
3. With approval, remove stale workstation entries in `~/.ssh/config.d/PROJECT-worker.conf`, `~/.ssh/known_hosts`, VS Code Workspace Trust and T3 Desktop. For permanent removal, also clear `~/.local/share/toolbelt/tailscale-certs/PROJECT-worker` on the hub.
