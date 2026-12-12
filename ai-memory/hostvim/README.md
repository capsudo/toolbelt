# Hostim

## Deployment

- Project `hpr-6a7e3103`, region `eu-center`.
- Private app, plan `sa-2-2`, one replica.
- Volume `vol-1`, 5 GB at `/data`.
- Health check: port 8080, `/healthz`. The trial expires on 15 November 2026 at 20:31 UTC.

1. Supply the account API token from a private local file. Keep it outside this repository and the container.
2. Archive `Dockerfile`, `.dockerignore`, `entrypoint.sh`, `start-services.sh`, `state-owner.mjs`, `runtime.mjs`, `t3-settings.mjs`, `tailscale.mjs`, `scripts/setup-t3-connect.sh`, `scripts/request-maintenance.mjs`, `hostvim/check-volume.sh`, and `hm/flake.nix`.
3. Compute the archive's SHA-256 and size. Send them as `sha256` and `size` to `POST https://api.hostim.dev/api/projects/hpr-6a7e3103/uploads` with `Authorization: Bearer <token>`.
4. If the source does not already exist, PUT the archive to the returned signed `uploadUrl` without the account token.
5. Create the retained volume, then create the private app from `app.example.json` with the uploaded digest. For an existing deployment, use its actual app and volume names. The build is run remotely by Hostim.

Use the `hpr-...` ID in API URLs. The friendly project name returned 404.
Source uploads expire after seven days. Upload a new archive for later deployments. Saving this repository does not enable automatic GitHub deployments.

## Temporary administration access

1. A disposable SSH key was generated locally with `ssh-keygen`. Its private contents were not copied into the app.
2. The account token was read from the private file into `HOSTIM_TOKEN` for the local CLI process. It was not added to app environment variables.
3. `hostim --project hpr-6a7e3103 exec --identity <temporary-key> --yes <app> -- true` registered the public key and opened access through the managed bastion.
4. Application commands were run as UID/GID 1000. Root access was used only when needed for process administration.
5. The matching public key was revoked with `DELETE /api/projects/hpr-6a7e3103/ssh-keys/{id}`. Its local key files and temporary token file were removed.

## Storage checks

- One private app was tested in `eu-center` with a 5 GB volume at `/data`.
- `virtiofs` was reported. SQLite WAL, concurrent writes, fsync and restart recovery were tested directly rather than inferred from the filesystem name.
- These checks do not establish durability after physical-host power loss.

Run local fixtures with `node --test hostvim/tests/*.test.mjs`.
Run `storage-probe.mjs` and `sqlite-wal-tests.mjs` only inside the disposable trial container.

## Startup command

For normal application startup, leave **Command Override** empty. The default image entrypoint is `/usr/bin/tini -g -- /opt/worker/entrypoint.sh`; all applications are started through the shared-volume ownership check.

To use the [alternative HTTP server](../../docs/worker.md#alternative-http-server-when-normal-startup-fails), open the app and select **Edit → Command Override**, paste the command from `docs/worker.md` and save. This is a Hostim setting, not a project file. With the API, set the app's `commandOverride` field while retaining its other settings.

Before changing the override, wait for Pi tasks to finish and [shut down the owning container](../AGENT-SETUP.md#stopping-and-restarting-applications). For the current image, substitute the deployed app name for `<app>`:

`hostim --project hpr-6a7e3103 exec --identity <temporary-key> <app> -- node /opt/worker/scripts/request-maintenance.mjs`

Run that command as root without an interactive shell. Continue only after `/healthz` returns HTTP 200 with `applicationProcessesEnabled: false` and `ownershipPresent: false`. The alternative HTTP server will then remain running instead of the applications.

To resume normal startup, confirm the old applications have stopped, remove the empty `/data/worker.owner.maintenance` restart-block directory if it exists, and clear **Command Override**. Removing the directory alone does not restart applications. If `/data/worker.owner` still exists, the previous shutdown has not been verified; resolve that before restarting. Detailed shutdown and recovery checks are in [AGENT-SETUP.md](../AGENT-SETUP.md#stopping-and-restarting-applications).

Set `WORKER_PREFLIGHT=/opt/worker/hostvim/check-volume.sh` to reject a volume with an unfinished diagnostic instance. Update any previously configured preflight and command override when replacing the image.

## Application checks

`stack-integration-tests.mjs` is run inside the trial container. It checks authenticated MCP wiki write/read, persistent identity, health and unauthenticated rejection without an inference request.

The source archive includes the provider preflight, T3 Connect helper, ownership supervisor and shutdown-request script alongside the application startup files. Build them together using the archive list above.
