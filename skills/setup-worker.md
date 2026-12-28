---
name: setup-worker
description: Use on a workstation when creating, starting, or repairing an isolated incus project worker on the hub.
compatibility: OpenSSH 10.6+, SSH access to the hub (incus-admin user), bash, python 3.9+, curl and jq on the workstation; signed-in gh for github deploy keys.
metadata:
  setup: workstation
---

# Set up worker

Each project runs in an unprivileged nixos incus container (`<project>-worker`) on hub.<br/>
Home dir (T3 data), repo (checkout and worktrees) are stored on an independent `<project>-data` volume.

> Hub setup, tailscale setup and template builds (`worker/build-template.sh`) are described in `docs/hub.md`.<br/>
> worker update is described in `docs/worker.md`.

## 1. Confirm inputs and prerequisites

| Item | Details |
| --- | --- |
| **Prerequisites** | |
| Hub&nbsp;SSH | Confirm the hub alias is reachable over SSH as a user in group `incus-admin`. |
| Tailscale&nbsp;key<sup>[1]</sup> | Confirm `~/.config/toolbelt/worker-tailscale-authkey` exists and is readable (or `--tailscale-authkey-file` / `TAILSCALE_AUTHKEY` is set) with an OAuth secret<sup>[2]</sup> or auth key scoped to `tag:worker` and `tag:ai-memory-client`. |
| Tailscale&nbsp;management | Check `~/.config/toolbelt/worker-tailscale-management.json` on the workstation (mode `0600`, `devices:core` write). Never print or forward it. |
| github&nbsp;CLI<sup>[3]</sup> | Sign in to `gh` on the workstation. Repository admin access is checked via `gh api` before connecting to the hub. |
| ai-memory<sup>[4]</sup> | Check for python 3 and `~/.config/toolbelt/ai-memory.json` (mode `0600`) on the hub. Never print the file contents. |
| pCloud<sup>[5]</sup> | Check the [workstation rclone config](#pcloud-on-the-workstation). Never print its contents. |
| **Inputs** | |
| Hub&nbsp;host | Pass the hub SSH alias via `--host <hub-host>` (or set `HUB_HOST`). Pass `--ssh-config <path>` (or set `SSH_CONFIG`) if the alias is outside `~/.ssh/config`. |
| Project&nbsp;/&nbsp;repo | Pass a lowercase `<project>` name, `--repo <OWNER/REPO or git URL>` or both. If omitted, the project name is derived from `--repo`<sup>[6]</sup>. |
| Container&nbsp;options | Pass `--docker` to enable nested unprivileged docker, and `--cpu`, `--memory`, `--root-quota` or `--data-quota` to override default limits. |

[1] On first creation<br/>
[2] Expected value: `<client-secret>?ephemeral=false&preauthorized=true` (see `docs/hub.md`).<br/>
[3] For `github.com` repos unless `--no-deploy-key` is set.<br/>
[4] Unless `--no-ai-memory` is set.<br/>
[5] Unless `--no-codesync` is set.<br/>
[6] To reattach an existing `<project>-data` volume, use the same project name.

### pCloud on the workstation

Use `~/.config/toolbelt/worker-pcloud.conf` for all workers. If the file already contains only an authorized `[pcloud]` remote at the account root, reuse it.

For first-time setup, ask the operator to complete these steps in a workstation terminal:

1. Run `rclone config --config ~/.config/toolbelt/worker-pcloud.conf` and select **New remote**.
2. Enter `pcloud` as the name and select **pCloud** as the storage provider. Keep the default root folder.
3. Authorize access in the browser, save the remote and quit rclone.
4. Restrict access to the file: `chmod 600 ~/.config/toolbelt/worker-pcloud.conf`.

> The pCloud token is copied into each worker and can grant access beyond the project folder. Never paste credentials into chat, logs or incus profiles.

When migrating a project, stop the previous sync before worker setup.

## 2. Run `setup-worker.sh`

Resolve the script path from this skill directory:

```sh
scripts/setup-worker.sh \
  --repo OWNER/REPO \
  --host <hub-host> \
  --open-ade \
  --open-ide
```

### Steps performed

1. Sync incus profiles (`profiles/worker.json`, plus `profiles/worker-docker.json` with `--docker`) to the hub<sup>[1]</sup>.
2. Create or start `<project>-worker`:
   - **2.a** If the container exists, check that `default/<project>-data` is configured at `/home`. Apply `--data-quota` if specified, start the container if stopped and skip to 2.e.
   - **2.b** Check that `worker-template` (or `worker-template-docker` with `--docker`) has `toolbelt.data=1`.
   - **2.c** Create `default/<project>-data`<sup>[2]</sup> volume if missing. Otherwise, check that data volume<sup>[3]</sup>.
   - **2.d** Launch the container<sup>[4]</sup> with `<project>-data` mounted at `/home` before `T3` and codesync start.
   - **2.e** Apply any CPU, memory and root disk quota overrides.
   - **2.f** Create `/home/checkout` and `/home/worktrees` on the data volume<sup>[5]</sup> if missing.
   - **2.g** Mount `/home/checkout` at `/<project>` and `/home/worktrees` at `/<project>.worktrees`<sup>[6]</sup>.
   - **2.h** On first boot, generate a single ML-DSA-44 + Ed25519 SSH *host* key pair inside the container.
3. Wait for networking and systemd, then verify storage and authorize SSH login:
   - **3.a** Check that `/home` is mounted and `/home/worker` is a directory, not a symlink.
   - **3.b** Check that `/<project>` and `/<project>.worktrees` are mounted from `/home/checkout` and `/home/worktrees`, respectively.
   - **3.c** Copy the workstation SSH *user* public key<sup>[7]</sup> to the worker.
4. Restore any cached Tailscale HTTPS certificate from the hub<sup>[8]</sup>, enroll `tailscaled` with `tag:worker` and `tag:ai-memory-client`, and wait for the MagicDNS hostname. Verify the node ID, repair missing tags and record the ID with the incus UUID.
5. Make the `worker` user the owner of `/<project>` and `/<project>.worktrees` so it can write to both directories. Configure `T3` to create worktrees in `/<project>.worktrees` and expose `T3` over HTTPS via `tailscale serve`.
6. Sync harness credentials (antigravity, pi, codex) from the workstation and refresh Antigravity providers<sup>[9]</sup>.
7. Prepare the repository and register the `T3` project:
   - **7.a** Copy `user.name` and `user.email` from the workstation to `~/.gitconfig` on the worker. If either value is missing or invalid, warn and skip both.
   - **7.b** For github repos, generate or reuse an SSH key on the worker<sup>[10]</sup> and register it with write access from the workstation<sup>[11]</sup>.
   - **7.c** With `--repo`, clone into `/<project>`, [attach a repository later](#attach-a-repository-later) or verify the existing origin<sup>[12]</sup>.
   - **7.d** Check for HTTP 200 from `http://worker:49374/healthz` inside the worker, then create or reuse the ai-memory client token (API)<sup>[13]</sup> labeled `<project>-worker` for the account `cap`. Store it on the worker at `~/.local/share/ai-memory/auth-token` (mode `0600`).
   - **7.e** Register `/<project>` in `T3`.
   - **7.f** If `/<project>/.ai-memory.toml` is missing, create it with workspace `default` and project `<project>`.
   - **7.g** Create `/<project>/codesync/`. Sync with `pcloud:codesync/<project>`<sup>[14]</sup>, verify both directions on first setup and start `worker-codesync.service`.
8. Wait for the `T3` HTTPS endpoint to respond and back up `/var/lib/tailscale/certs` to `~/.local/share/toolbelt/tailscale-certs/<project>-worker` on the hub<sup>[8]</sup>.
9. Configure workstation access to the worker.
   - **9.a** Create a one-time `T3` pairing link on the worker, valid for 15 minutes.
   - **9.b** Read the public *host* key from the worker via incus. On the workstation, check it with `ssh-keygen` and save it in `~/.ssh/known_hosts`<sup>[15]</sup>.
   - **9.c** Write the SSH alias `<project>-worker` to `~/.ssh/config.d/<project>-worker.conf` on the workstation<sup>[15]</sup>.
   - **9.d** Try to add `/<project>` and `/<project>.worktrees` to VS Code Workspace Trust<sup>[16]</sup>.
   - **9.e** Print connection details and pairing links. With `--open-ade`, try to open the pairing dialog in `T3` Desktop. With `--open-ide`, try to open `/<project>` in VS Code over SSH<sup>[17]</sup>.

[1] Skip profile sync with `--no-sync-profiles`.<br/>
[2] Without `--data-quota`, new volumes get 15 GiB and existing quotas stay unchanged.<br/>
[3] check that it contains a filesystem, that project name matches volume name and that nothing else is using it.<br/>
[4] The container is launched using the fingerprint of the template verified in step 2.b, not its alias.<br/>
[5] Repository (checkout and worktrees) need to be there, cf. [Storage](../docs/worker.md#storage).<br/>
[6] At boot, via bind mounts configured by `worker-data.service`. It also creates `/<project>` and `/<project>.worktrees` on the root disk if missing.<br/>
[7] Pass `--workstation-ssh-user-key-path <path>` to select a public key file. By default, try `~/.ssh/id_ed25519.pub` first, then `~/.ssh/id_rsa.pub`. If neither is readable, use all public keys available from the SSH agent.<br/>
[8] Skip certificate restore (step 4) and backup (step 8) with `--no-cert-cache`.<br/>
[9] For codex, copy `${CODEX_HOME:-~/.codex}/auth.json` to `~/.codex/auth.json` on the worker. Skip step 6 with `--no-harness-auth-sync`.<br/>
[10] An Ed25519 key pair is generated inside the worker; the private key stays in the worker and no github account token is copied.<br/>
[11] The public key is registered via workstation `gh` under **Settings → Deploy keys** for git over SSH, not `gh` login. A matching github deploy key with write access is reused. For a [read-only deploy key](#failure-handling), worker setup stops at step 7.b unless replacement was approved. Skip 7.b with `--no-deploy-key`.<br/>
[12] With github deploy keys enabled, a matching `origin` is switched to SSH without recloning.<br/>
[13] Skip the health check and token setup with `--no-ai-memory`.<br/>
[14] With `--no-codesync`, only prepare folder in 7.g. Already configured codesync/ continues to sync.<br/>
[15] Skip steps 9.b and 9.c with `--no-ssh-config`.<br/>
[16] Skip step 9.d with `--no-vscode-trust`.<br/>
[17] With `--open-ide` or `--open-ade`, each launcher runs in a separate systemd user service so the app can keep running after the agent shell exits. If the service cannot be started, the launcher runs in the foreground.

### Attach a repository later

For a worker created without `--repo`, rerun `scripts/setup-worker.sh <project> --repo OWNER/REPO --host <hub-host>` with the original `<project>` name.

If `/<project>` contains only `.ai-memory.toml` and an optional `codesync/` directory, git is initialized in place and the remote default branch is checked out. No manual clone is needed.

> Worker setup stops for unrelated files, a marker conflict or a remote default branch that tracks `codesync`.

### Failure handling

| Condition | Action |
| --- | --- |
| Read‑only&nbsp;deploy&nbsp;key | Ask for explicit approval to grant write access to the named worker and repository. Only then rerun the same command with `--replace-read-only-key <id>` using the reported ID. A forwarded flag is not approval. |
| Key&nbsp;replacement&nbsp;failed | The old key is deleted before the same public key is registered with write access. Check **Settings → Deploy keys** before retrying. If the key is absent, rerun without the replacement flag. |
| Tailscale&nbsp;mismatch | Check the incus UUID, node ID and tags in Machines. Never overwrite an unexpected binding or remove unrelated tags to force a match. |
| Sync&nbsp;failure | Check `journalctl -u worker-codesync.service` and `~/.local/state/worker-codesync/` on the worker. Keep both versions of conflicts and the `RCLONE_TEST` access marker. Never force `--resync` on retry. |
| Data&nbsp;volume | Check `incus storage volume show default <project>-data` on hub. Stop if attached elsewhere or if `user.toolbelt.project` differs from `<project>`. |
| Missing&nbsp;template&nbsp;image | Rebuild `worker-template` (or `worker-template-docker`) as described in `docs/hub.md`. |
| `known_hosts`&nbsp;conflict | Worker setup stops without overwriting; after intentional recreation, verify worker identity before removing the stale entry and rerunning. |

## 3. Connect and verify

- Check that `/<project>` opened in VS Code. If not, restart VS Code and run the printed `code --folder-uri` command in a workstation terminal.
- Check for the pairing dialog in `T3` Desktop. If missing, paste the printed HTTPS pairing link into `T3` Desktop.
- Connect with `ssh worker@<project>-worker` to add any extra project-scoped credentials.

> [!NOTE]
> `setup-worker.sh` does not apply or verify tailnet ACLs. Check both tags against `docs/hub.md`: workers should only reach `tag:ai-memory-server` on TCP 49374 over tailscale.
