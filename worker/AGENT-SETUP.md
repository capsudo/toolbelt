# Agent instructions

## README and change scope

Keep docs/worker.md for human readers: explain the included programs, their purpose and how to use them. Keep agent constraints, verification details and recovery procedures here. Keep internal plans and task notes under the globally ignored `.private/` directory, not in tracked `docs/plans/` files. Call the HTTP-only program the alternative HTTP server, not "maintenance". Existing function names, command filenames, directory names and JSON fields are program identifiers; do not rename them during prose edits.

Keep provider-specific details under `worker/hostvim/`. Use lowercase commit subjects and prefer "explain" over "document". Do not stage, commit, push, deploy, stop applications or change paid resources without the user's request or approval. A documentation or Git-history request does not authorize a running-container change.

## Setup

These instructions guide setup; they do not authorize deployment, application shutdown or paid-resource changes without the user's approval. For an existing deployment, follow [Stopping and restarting applications](#stopping-and-restarting-applications) before any replacement or restart.

1. Build the [worker/Dockerfile](Dockerfile) on the hosting service.
2. Mount a writable persistent volume at `/data` and run one replica with the image's normal entrypoint and no command override.
3. Set the HTTP health check to port 8080, path `/healthz`. Keep the hosting endpoint private unless direct T3 access is explicitly required.
4. Authorize Pi through its normal provider sign-in before starting a task.
5. Configure remote control or activity publishing, and Tailscale access, as needed below.

Provider-specific instructions are in [worker/hostvim/README.md](hostvim/README.md).

### Remote control

1. Inside the container, run `bash /opt/worker/scripts/setup-t3-connect.sh` as UID 1000 and approve the browser sign-in.
2. Use the [stop and restart procedure](#stopping-and-restarting-applications) to restart the existing server after checking that Pi is idle. The helper does not start a second server.
3. Sign into the same T3 account on another machine and select this environment to control Pi.

The managed tunnel client is downloaded and verified during setup/startup. Its files and authorization are retained under `/data/t3`.
The hosting endpoint can remain private. Pi provider authorization is separate and is retained under `/data/pi`.

### Publish agent activity

To publish activity to T3 Connect without a remote-control tunnel, use this instead of the remote-control setup:

1. Inside the container as UID 1000, run `t3 connect link --headless --publish-only --base-dir /data/t3` and approve the browser sign-in.
2. Use the [stop and restart procedure](#stopping-and-restarting-applications) to restart the existing server after checking that Pi is idle. Activity publishing starts with the server.

This mode does not provide remote control. A separate connection is needed to reach the T3 Code server.

### Access via Tailscale

Tailscale runs without a TUN device or privileged networking. Its identity is retained under `/data/tailscale`.
Inside the container as UID 1000, sign in with:

`tailscale --socket=/data/tailscale/tailscaled.sock up --hostname=worker --shields-up=true --accept-dns=false --accept-routes=false --ssh=false`

After sign-in, TCP port 49374 is forwarded to ai-memory. Incoming access stays blocked until you restrict the tailnet policy and disable shields-up.
T3 Connect and Pi remain available while Tailscale waits for sign-in or reconnects.

1. Merge [the policy example](config/tailscale-policy.example.json) into the tailnet policy and remove any broader overlapping grants.
2. Assign `tag:ai-memory-server` to this container and `tag:ai-memory-client` only to selected clients.
3. Add both MagicDNS names to `allowed_hosts` in `/data/ai-memory/config.toml`: eg. `worker` and `worker.example-tailnet.ts.net`, without `http://` or `:49374`. Keep other entries as in the [configuration example](config/ai-memory-hostname.example.toml) and follow the [stop and restart procedure](#stopping-and-restarting-applications).
4. After checking the effective policy, run `tailscale --socket=/data/tailscale/tailscaled.sock set --shields-up=false` inside the container as UID 1000.
5. Enable MagicDNS on clients. Connect to `http://worker:49374/mcp` or `http://worker.example-tailnet.ts.net:49374/mcp` with a dedicated ai-memory client credential. Use the actual hostnames.

For dashboard access, open `http://worker.example-tailnet.ts.net:49374/web/login` with the same hostname replacement. Browser sign-in uses an ai-memory user account, not an API credential. Both endpoints are restricted by the tailnet policy and ai-memory authentication; they are not public endpoints.

Keep the narrow rule: other loopback ports can also be reached through userspace networking if the tailnet policy permits them. Do not enable Funnel.

### Runtime and persistence

Application processes run as UID/GID 1000. State and private logs are retained under `/data`.

Port 8080 provides the health check and T3 proxy. Internal listeners use loopback.

The [worker Home Manager flake](hm/flake.nix) selects the [T3 server package](../docs/worker.md#t3-server) without using a Toolbelt module for installation. Pi and the Antigravity CLI (`agy`) come from `nixos-26.11` [nixpkgs](https://github.com/NixOS/nixpkgs). `antigravity-cli` is unfree and not on the official cache, so Home Manager builds it from the release archive during activation. The ai-memory, Tailscale and nix versions are set in the [Dockerfile](Dockerfile). Release archives are checksum-verified.

Single-user `nix` CLI and `home-manager` CLI are installed under `/nix` with `sandbox = false` in `/etc/nix/nix.conf`. Startup copies `hm/flake.nix` to `/data/home/.config/home-manager/` without overwriting `flake.lock`. Home Manager is activated as `node` on first startup and after container replacement. During activation, `/healthz` returns HTTP 200 with `ready: false` and `setupPending: true`. Services start only after activation succeeds; on failure, check `/data/logs/home-manager.log`, fix the error and restart to retry.

Before T3 starts, settings generated by Home Manager at `/data/home/.config/toolbelt/t3-settings.json` are applied to `/data/t3/userdata/settings.json`. The default model, favorites, Pi model order and the `pi` and `antigravity` provider instances are replaced; unrelated keys are retained.

Prompts and tool activity are sent from Pi to the local ai-memory listener. Memory tools are registered through the same extension.

Keep `/data` and its native sign-in files across replacements. A Git clone does not restore application data or credentials.

Back up SQLite state with an application-aware procedure, not an uncoordinated copy of live files.

### T3 pi provider migration

Before replacing an existing worker that uses a different Pi launcher, follow the [shutdown procedure](#stopping-and-restarting-applications). Copy the existing ai-memory client credential to `/data/pi/ai-memory/client-token` with mode `0600`, owned by `node`. Keep the old launcher and its token file until the new worker is running. Do not copy the ai-memory server credential.

> This file stays on `/data` after container replacement.

## Shared application state

The normal image entrypoint must acquire `/data/worker.owner` before any application preparation. A second container must not start application processes while that directory exists. Do not bypass the image entrypoint or share these databases with another application.

This startup protection covers all supervised applications and their state under `/data`, not only the ai-memory SQLite database. It does not restrict arbitrary programs that bypass the startup sequence. `flock` remains an additional same-kernel check, not cross-container protection: simultaneous acquisition from the app and SSH administration containers succeeded in both directions during testing.

The ownership supervisor must run directly under the image's tini as PID 1. Before releasing ownership, the complete container process list is checked. Even an open administration session can prevent release. Preserve ownership after a crash, forced termination, unsuccessful command, timeout, inspection error or remaining process.

## Stopping and restarting applications

> [!WARNING]
> Before replacing an older image that uses different ownership paths, run its own `node ./scripts/request-maintenance.mjs` as root from its image working directory. Verify shutdown as below and keep the old restart block in place. Do not start the new image until the old writers have stopped and the old image cannot restart against the same volume.

1. Check for active Pi work and obtain permission before stopping it. HTTP inactivity does not establish that Pi is idle.
2. As root, run `node /opt/worker/scripts/request-maintenance.mjs` through a non-interactive container-exec command in the existing owning container. The recorded supervisor, kernel identity and command are checked before the request is sent. Do not keep an interactive shell open during shutdown.
3. Wait for HTTP 200 from `/healthz` with `stateOwnershipMaintenance: true`, `applicationProcessesEnabled: false` and `ownershipPresent: false`. Writers have then stopped in the existing container. A persistent `/data/worker.owner.maintenance` directory blocks automatic application restarts. The same supervisor continues running the alternative HTTP server.
4. Only then change provider settings or replace the container. Keep the restart block throughout the update. Providers can overlap or abruptly remove containers; do not use their restart button as the shutdown procedure.
5. Before an approved resume, confirm that ownership is absent and only the alternative HTTP server remains. Remove the empty restart-block directory with `rmdir /data/worker.owner.maintenance` through non-interactive root exec, then start the intended image with its normal entrypoint and no command override. Removing the marker does not itself start applications in an already-running alternative server.

For Hostim, substitute the deployed app name for `<app>`:

`hostim --project hpr-6a7e3103 exec --identity <temporary-key> <app> -- node /opt/worker/scripts/request-maintenance.mjs`

Wait for the in-place HTTP response, not just Hostim's running status. Keep the app private and preserve its volume and native credentials.

## Refused startup and recovery

After a crash, forced shutdown or an unverified remaining process, ownership is retained and startup is refused. Do not remove ownership because a timeout elapsed or a PID is absent in another container. Independently confirm that every previous writer is gone before any manual recovery, and preserve the ownership record as evidence. If old hosting instances cannot be inspected or their shutdown established independently, request Hostim support confirmation.

The alternative HTTP server can be selected manually with the command in docs/worker.md. It does not open application databases, remove ownership, repair state or start automatically after an application error. A successful HTTP response from it is not application readiness. Never clear ownership merely to make its health check return 200.

Keep passwords, API credentials, native sign-in files and original database/WAL/SHM evidence. Do not reset passwords, reinitialize databases or remove recovery evidence to resolve startup errors. Use a separate database copy and the exact application build for recovery validation. Copying live SQLite files without a coordinated snapshot is not a backup procedure.

## Hostim lifecycle and credentials

Old and new containers were observed running together after both app updates and the restart API. A replacement test ended without either protected process recording its shutdown handler; ownership was retained. Deleting the app once ended with exit 137 and no shutdown marker. Do not assume that provider replacement or deletion provides graceful shutdown.

The exact ownership supervisor was tested through actual Hostim replacements with disposable writers: overlap was refused, explicit application shutdown allowed clean reuse, and startup remained refused after child SIGKILL, supervisor SIGKILL and a detached remaining worker. Those tests alone did not validate application startup, repaired data or durability after physical-host power loss.

Keep the account token outside the repository and containers. Supply it to the local CLI through a private file. Generate disposable SSH access only when needed, revoke the matching public key through `DELETE /api/projects/hpr-6a7e3103/ssh-keys/{id}`, and delete its local key files afterwards. Never read or print private SSH-key contents. Run applications as UID/GID 1000 and use root only when process administration requires it.

## Tests

Run local fixtures with `node --test worker/tests/*.test.mjs worker/hostvim/tests/*.test.mjs`. Validate README commands in isolated fixtures; do not run them against the active deployment merely to check prose. Preserve existing code comments across moves or refactors.

To check Antigravity in a test deployment, start a new T3 turn and run `sleep 20 && echo finished` with `WaitMsBeforeAsync: 1000` and `IsDaemon: false`. Check that T3 still shows **Working** after the command moves to the background and that the result appears in the same turn. Repeat with `IsDaemon: true` and check that the daemon does not hold the turn open.

Run `worker/hostvim/storage-probe.mjs` and `worker/hostvim/sqlite-wal-tests.mjs` only in a disposable test container. Use uniquely named ownership-test directories and dummy writers, never application databases, for destructive lifecycle tests. `worker/hostvim/stack-integration-tests.mjs` performs real wiki writes and must not be treated as a read-only production check. Keep application tests and dummy-writer tests distinct, and report what was actually checked.

Package `worker/entrypoint.sh`, `worker/start-services.sh`, `worker/state-owner.mjs`, `worker/scripts/request-maintenance.mjs` and `worker/hm/flake.nix` together with the other Dockerfile sources. Keep `worker/.dockerignore` synchronized with every COPY source. Do not download images or application closures to inspect a small source file; check disk space and establish a budget before storage-heavy work.
