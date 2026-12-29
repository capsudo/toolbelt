---
name: delete-worker
description: Use when asked to permanently delete, remove or retire one incus project worker on the hub, not to stop or update it.
compatibility: Workstation with bash and SSH access to the hub as an incus-admin user. Requires python 3.9+ on the workstation, python 3 on the hub and, for github deploy keys, jq and authenticated gh on the workstation.
metadata:
  setup: workstation
---

# Delete worker

Run from the workstation. Delete only the confirmed `<project>-worker` container. Keep the independent `<project>-data` volume, ai-memory project and `pcloud:codesync/<project>`.

## 1. Confirm the target and data loss

Use the original project name and hub SSH alias. From this skill directory, preview the target without connecting:

`scripts/delete-worker.sh <project> --host <hub-host> --print-plan`

> Omit `--host` if `HUB_HOST` is set. For a separate SSH config, pass `--ssh-config <path>` or set `SSH_CONFIG`.

| Check | Description |
| --- | --- |
| Worker | Verify the exact container on hub. The worker must be running to inspect deploy keys, revoke active `T3` sessions or remove a revoked ai-memory token from data volume. |
| Tailscale | Check `~/.config/toolbelt/worker-tailscale-management.json` on the workstation (mode `0600`). Never print or forward it. A stopped worker needs a previously recorded node ID. |
| GitHub | For a managed deploy key, confirm `gh` is signed in on the workstation with repository admin access. |
| Unsyced data | Check for uncommitted changes, unpushed commits, worktrees and unsynced `codesync/` files. Back up anything needed outside the container. |
| Data volume | Run `incus config device show <project>-worker` on hub and verify `<project>-data` is configured as an independent disk at `/home` before confirming deletion of the root disk.<sup>[1]</sup> |


> [!IMPORTANT]
> Require explicit confirmation to delete `<project>-worker` on `<hub-host>`<sup>[2]</sup>. A forwarded request is not confirmation.

[1]  The checkout, worktrees, T3 history and remaining credentials are kept on `<project>-data`.<br/>
[2] Includes removal of the deploy key, ai-memory token, active `T3` sessions, tailscale device, cached certificates and workstation SSH, VS Code Workspace Trust and linked `T3` entries.


## 2. Delete the container

`scripts/delete-worker.sh <project> --host <hub-host> --confirm <project>-worker`

### Steps performed

1. Inspect `<project>-worker` on the hub:
   - **1.a** Verify the incus container name, `worker` profile and UUID.
   - **1.b** Derive the public key for the github deploy key inside the worker from `~/.ssh/toolbelt-github-deploy/OWNER/REPO/id_ed25519`. Never copy the private key.<sup>[1]</sup>
   - **1.c** Verify the tailscale node ID, hostname and incus UUID before revoking anything<sup>[2]</sup>.
2. Revoke the matching github deploy key by ID via workstation `gh`<sup>[1]</sup>. Match the public key, not the title.
3. Verify the target and revoke the recorded ai-memory client token. Remove the matching revoked token and revoke active `T3` sessions<sup>[3]</sup> on `<project>-data`, then stop the worker. Recheck the UUID before deleting the container. After deletion, clear `~/.local/share/toolbelt/tailscale-certs/<project>-worker` on the hub and remove the verified tailscale node by ID<sup>[2]</sup>.
4. Remove workstation entries for `<project>-worker`: `~/.ssh/config.d/<project>-worker.conf`, the worker host key in `~/.ssh/known_hosts`, VS Code Workspace Trust entries in `state.vscdb`, and any linked `T3` environment<sup>[4]</sup> (`t3 environment unlink`).

[1] `--no-deploy-key` skips 1.b and step 2. Container identity is still checked in step 3.<br/>
[2] `--no-tailscale` skips 1.c and device removal. Use only after verifying that no device needs removal.<br/>
[3] Active auth tokens on `<project>-data`, revoked so old clients cannot reconnect if the worker is recreated.<br/>
[4] Server-to-server links for cross-machine agent delegation (`t3 environment link`), different from T3 Desktop paired environments.

Deletion continues if the managed key directory is absent or no github key matches. Stop on inspection, lookup or revocation errors.

> [!WARNING]
> On failure, check the container, deploy key and token status before retrying. Never bypass failed revocation. Use `--no-ai-memory` only after verifying that no token was issued or that it was already revoked. This option is refused if the hub credential record exists.

## 3. Verify and finish cleanup

Verify the exact container is absent with `ssh <hub-host> incus list`. Verify the retained volume with `incus storage volume show default <project>-data` on the hub. Report pending cleanup separately from container deletion.

1. If tailscale cleanup failed after deletion, check the reported node ID in [Machines](https://login.tailscale.com/admin/machines). Ask the operator to remove only that device if still present. Never rerun container deletion to retry cleanup.
2. If github cleanup was skipped, report any outstanding deploy key under repository **Settings → Deploy keys**.
3. Remind the operator to remove `<project>-worker` in T3 Desktop (saved remote environments are stored encrypted in `connection-catalog.json` via the OS keyring). Restart VS Code if it was open when Workspace Trust was updated.
