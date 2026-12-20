---
name: create-worker
description: Use on a workstation when creating, starting, or repairing an isolated incus project worker on the hub.
compatibility: SSH access to the hub (incus-admin user), bash and jq on the workstation; signed-in gh for github deploy keys.
metadata:
  setup: workstation
---

# Create worker

Each project runs in a persistent unprivileged nixos incus container (`<project>-worker`) on the hub, holding its source files, `T3` server, coding agents, and scoped credentials.

> Hub setup, tailscale setup and template builds (`worker/build-template.sh`) are described in `docs/hub.md`.<br/>
> worker update is described in `docs/worker.md`.

## 1. Confirm inputs and prerequisites

| Item | Details |
| --- | --- |
| **Prerequisites** | |
| Hub&nbsp;SSH | Confirm the hub alias is reachable over SSH as a user in group `incus-admin`. |
| Tailscale&nbsp;key<sup>[1]</sup> | Confirm `~/.config/toolbelt/worker-tailscale-authkey` exists and is readable (or `--tailscale-authkey-file` / `TAILSCALE_AUTHKEY` is set) with an OAuth secret<sup>[2]</sup> or auth key scoped to `tag:worker` and `tag:ai-memory-client`. |
| github&nbsp;CLI<sup>[3]</sup> | Confirm `gh` is signed in on the workstation with admin access to the repository (`gh auth status`). |
| ai-memory | Unless `--no-sync-auth` is set, check for python 3 and `~/.config/toolbelt/ai-memory.json` (mode `0600`) on the hub. Never print the file contents. |
| **Inputs** | |
| Hub&nbsp;host | Pass the hub SSH alias via `--host <hub-host>` (or set `HUB_HOST`). Pass `--ssh-config <path>` (or set `SSH_CONFIG`) if the alias is outside `~/.ssh/config`. |
| Project&nbsp;/&nbsp;repo | Pass `--repo <OWNER/REPO or git URL>` to clone a repository, and/or a lowercase `PROJECT` name. When `PROJECT` is omitted, it is derived from `--repo`. |
| Container&nbsp;options | Pass `--docker` to enable nested unprivileged docker, and `--cpu`, `--memory`, or `--disk` to override default limits. |


[1] On first creation<br/>
[2] Expected value: `<client-secret>?ephemeral=false&preauthorized=true` (see `docs/hub.md`).<br/>
[3] For `github.com` repos (unless `--no-deploy-key` is passed),

> Never paste auth keys into chat, logs, or incus profile files.

## 2. Run provisioning script

Resolve the script path from this skill directory:

```sh
scripts/provision-worker.sh \
  --repo OWNER/REPO \
  --host <hub-host> \
  --open-ade \
  --open-ide
```

### Steps performed

1. Sync incus profiles (`profiles/worker.json`, plus `profiles/worker-docker.json` with `--docker`) to the hub.
2. Create or start `PROJECT-worker` from `toolbelt-worker` (or `toolbelt-worker-docker`); existing containers keep workspace and `T3` state.
3. Wait for container networking and authorize the workstation SSH public key (`--ssh-key` to override).
4. Restore any cached Tailscale HTTPS certificate from the hub (`--no-cert-cache` to skip), enroll `tailscaled` with `tag:worker` and `tag:ai-memory-client`, and wait for the MagicDNS hostname.
5. Create `/PROJECT` and `/PROJECT.worktrees`, configure `T3` worktrees, and expose `T3` over HTTPS via `tailscale serve`.
6. Sync workstation provider credentials (`--no-sync-auth` skips this and ai-memory token setup).
7. Prepare the repository and register the `T3` project:
   - **7.a** For github repos, generate an SSH deploy key on the worker<sup>[1]</sup> and register it from the workstation<sup>[2]</sup> unless `--no-deploy-key` is set.
   - **7.b** With `--repo`, clone into `/PROJECT`, [attach a repository later](#attach-a-repository-later) or verify the existing origin.
   - **7.c** Create or reuse the ai-memory client token (API) labeled `PROJECT-worker` for the account `cap`. Store it on the worker at `~/.local/share/ai-memory/auth-token` (mode `0600`).
   - **7.d** Register `/PROJECT` in `T3`.
   - **7.e** If `/PROJECT/.ai-memory.toml` is missing, create it with workspace `default` and project `PROJECT`.
8. Wait for the `T3` HTTPS endpoint to respond and back up `/var/lib/tailscale/certs` to `~/.local/share/toolbelt/tailscale-certs/PROJECT-worker` on the hub (`--no-cert-cache` to skip).
9. Mint a one-time `T3` pairing link, pin host keys in `~/.ssh/known_hosts`, write `~/.ssh/config.d/PROJECT-worker.conf` (`--no-ssh-config` to skip), add `/PROJECT` and `/PROJECT.worktrees` to VS Code Workspace Trust (`--no-vscode-trust` to skip), and print or open the links.

[1] An Ed25519 key pair is generated inside the worker; the private key stays in the worker and no github account token is copied.<br/>
[2] Workstation `gh` uploads the (public) key under **Settings → Deploy keys** (for git over SSH, not `gh` login).

> Reruns reuse a matching SSH key and switch the existing git remote to SSH without recloning.

### Attach a repository later

For a worker created without `--repo`, rerun `scripts/provision-worker.sh PROJECT --repo OWNER/REPO --host <hub-host>` with the original `PROJECT` name.

If `/PROJECT` contains only `.ai-memory.toml`, git is initialized in place and the remote default branch is checked out. No manual clone is needed.

> Provisioning stops if the non-git directory contains other files or the remote default branch would overwrite the marker.

### Failure handling

| Condition | Action |
| --- | --- |
| Missing&nbsp;template&nbsp;image | Rebuild `toolbelt-worker` (or `toolbelt-worker-docker`) as described in `docs/hub.md`. |
| `known_hosts`&nbsp;conflict | Provisioning stops without overwriting; after intentional recreation, verify worker identity before removing the stale entry and rerunning. |

## 3. Connect and verify

- Open the printed `T3` HTTPS pairing link in `T3` Desktop (or pass `--open-ade`).
- Open `/PROJECT` in VS Code via the printed `code --folder-uri` command (or pass `--open-ide`; restart VS Code if already running).
- Connect with `ssh worker@PROJECT-worker` to add any extra project-scoped credentials.
- Inside the worker, check for both tags with `tailscale status --json | jq '.Self.Tags'`. For existing workers, add missing tags in **Machines**.
- From the project worker, run `curl -sS --max-time 10 -o /dev/null -w '%{http_code}\n' http://worker:49374/healthz`. Expect HTTP 200 from ai-memory.

> [!NOTE]
> `provision-worker.sh` does not apply or verify tailnet ACLs. Check both tags against `docs/hub.md`: workers should only reach `tag:ai-memory-server` on TCP 49374 over tailscale.
