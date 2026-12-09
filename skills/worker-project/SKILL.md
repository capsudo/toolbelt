---
name: worker-project
description: Use when setting up or repairing a project whose source checkout is in a github Codespace and whose codesync folder is synced with pCloud.
compatibility: github CLI with Codespace access, Node.js on the controller, and Python 3 and Bash in the Codespace.
---

# Worker project

Keep the source checkout in the Codespace. The controller runs the agent and stores the project mapping; it does not need a local checkout.

## Select the Codespace

Confirm `OWNER/REPO`, `PROJECT`, and the controller-side mapping path required by the harness. Preserve existing mappings and check for unpushed work before changing a project. Use `gh auth status` and `gh codespace list` to check access without printing tokens. If more than one Codespace matches, confirm which one to use.

Run the following on the controller, not through an agent shell already running in a Codespace. Resolve the script path from this skill directory.

```sh
node scripts/project.mjs prepare OWNER/REPO PROJECT MAPPING_FILE
```

Add `--create` only with approval and when no matching Codespace exists. Add `--codespace NAME` to select a verified match. Use `--stop-after` only for approved provisioning of a new or previously stopped Codespace. Set `TOOLBELT_GH` if a specific github CLI executable is required.

The helper checks the remote origin, creates an untracked `codesync/` directory and prepares the sync worker. It refuses to use a mismatched repository or a tracked sync directory.

## Set up pCloud sync

Set up pCloud sync for every project. Run the following on the controller using a private rclone configuration with a `[pcloud]` remote at the account root. If no authorized config is available, report setup as incomplete. Keep the configuration and authentication outside the checkout; never paste credentials into chat or logs.

```sh
node scripts/enable-sync.mjs MAPPING_FILE PRIVATE_RCLONE_CONFIG_FILE
```

Only `codesync/` is synchronized with `pcloud:codesync/PROJECT`. The first run backs up both trees before merging and verifies both transfer directions. Later runs retain conflicts and stop on failures; inspect the worker log and backups rather than forcing a resync. Start the existing worker with `~/.local/bin/codesync-PROJECT start` after connecting. Sync runs only while the Codespace is running.

## Connect the harness

Read the remote `AGENTS.md` or `CLAUDE.md` and applicable nested instructions before changing source. Configure remote file and shell operations using the harness integration, or use explicit `gh codespace ssh` commands. Test both a remote read and a remote shell command. A missing mapping or failed connection must not fall back to local source operations.

> [!NOTE]
> A Codespace can be deleted when its retention period expires. Sync does not back up source outside `codesync/`; preserve unpushed work separately.
