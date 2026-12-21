---
name: update-workers
description: Use on a workstation when updating incus project workers or worker incus profiles on the hub.
compatibility: python 3.9+ and curl on the workstation, SSH access to the hub (incus-admin user) with ~/.local/bin/update-workers.sh installed on the hub.
metadata:
  setup: workstation
---

# Update workers

Updates incus project workers (`<project>-worker`) and shared worker incus profiles on the hub by triggering `~/.local/bin/update-workers.sh` over SSH. The hub and workers pull the latest pushed files directly from github—no local `toolbelt` checkout is required on the workstation.

> Hub setup, one-time installation of `update-workers.sh`, and template rebuilds (`worker/build-template.sh`) are described in `docs/hub.md`.<br/>
> Worker creation is handled by the `create-worker` skill.

## 1. Confirm inputs and prerequisites

| Item | Details |
| --- | --- |
| **Prerequisites** | |
| Hub&nbsp;SSH | Confirm the hub alias is reachable over SSH as a user in group `incus-admin`. |
| Hub&nbsp;script | Confirm `~/.local/bin/update-workers.sh` exists on the hub (see `docs/hub.md` for one-time installation). |
| Tailscale | For config updates, check `~/.config/toolbelt/worker-tailscale-management.json` on the workstation (mode `0600`, `devices:core` write). Never print or forward it. |
| Pushed&nbsp;changes | Confirm edits to `worker/nix/`, imported `toolbelt` modules, or `worker/profiles/` are pushed to `master` (or pass `--ref`). |
| **Inputs** | |
| Hub&nbsp;host | SSH alias for the hub (`<hub-host>`). Pass `--ssh-config <path>` if the alias is outside `~/.ssh/config`. |
| Target&nbsp;scope | Omit `--worker` to update all workers (default), or pass `--worker <project>` for a single worker. |
| Update&nbsp;options | Optional flags: `--no-profiles`, `--no-config`, `--ref <git-ref>`, `--repo <owner/repo>`, `--skip-self-update`, `--print-plan`. |

## 2. Run update script

Run from this skill directory on the workstation:

```sh
python3 -I scripts/worker-devices.py update --host <hub-host>
```

Pass `--print-plan` to preview hub options without applying changes. Running the hub script directly skips workstation checks.

### Steps performed

1. Check github for a newer `worker/update-workers.sh`; if changed, syntax-check (`bash -n`), replace atomically, and re-run with `--skip-self-update`<sup>[1]</sup>.
2. Fetch `worker.json` and `worker-docker.json` from github on the hub and apply them via `incus profile edit`<sup>[2]</sup>.
3. Discover `*-worker` containers attached to profile `worker` (excluding template builders) and detect `#worker` vs `#worker-docker` from each container's profiles.
4. For each running worker, run `nixos-rebuild switch --refresh` using `worker-config#<target>` (or `github:<repo>/<ref>?dir=worker/nix#<target>` when unregistered or using a custom `--ref`/`--repo`), clear any stale pending-update marker, and restart `t3-server.service` if managed `T3` settings changed.
5. Flag stopped workers for a rebuild on next boot<sup>[3]</sup> with `incus file push` to `/var/lib/toolbelt/pending-update`.
6. Repair missing tailscale tags<sup>[4]</sup> and check T3 HTTPS on running workers.

[1] Pass `--skip-self-update` to skip checking github for a newer script.<br/>
[2] CPU, RAM, and disk limits take effect immediately; security and syscall settings take effect after restarting the container.<br/>
[3] On boot, `toolbelt-pending-update.service` checks tags, HTTPS serve config and local T3 readiness after the rebuild and before clearing the marker.<br/>
[4] For stopped workers, tag repair requires a saved incus UUID and tailscale node ID.

### Failure handling

| Condition | Action |
| --- | --- |
| Missing&nbsp;hub&nbsp;script | Install `worker/update-workers.sh` to `~/.local/bin/update-workers.sh` on the hub per `docs/hub.md`. |
| Tailscale&nbsp;failure | A successful hub rebuild does not imply a successful workstation check. Verify the reported identity and tags before rerunning for that worker. For a deferred update, check `journalctl -u toolbelt-pending-update`. |
| Download&nbsp;failure | Profile and script downloads write to temporary files first, leaving existing files untouched; fix network/ref and rerun. |
| Unknown&nbsp;`--worker` | Verify the container name with `ssh <hub-host> incus list` and confirm it uses profile `worker`. |

## 3. Verify

- Check command output for the `updated` and `flagged for next boot` counts and any failed workers.
- If `worker/nix/` or `toolbelt` modules changed, optionally rebuild the hub template image (`worker/build-template.sh`) per `docs/hub.md` so future workers start up to date.
