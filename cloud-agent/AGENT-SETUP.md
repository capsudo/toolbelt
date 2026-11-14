# Agent instructions

## README and change scope

Keep cloud-agent/README.md for human readers: explain the included programs, their purpose and how to use them. Keep agent constraints, verification details and recovery procedures here. Keep internal plans and task notes under the globally ignored `.private/` directory, not in tracked `docs/plans/` files. Call the HTTP-only program the alternative HTTP server, not "maintenance". Existing function names, command filenames, directory names and JSON fields are program identifiers; do not rename them during prose edits.

Keep provider-specific details under `cloud-agent/hostvim/`. Use lowercase commit subjects and prefer "explain" over "document". Do not stage, commit, push, deploy, stop applications or change paid resources without the user's request or approval. A documentation or Git-history request does not authorize a running-container change.

## Shared application state

The normal image entrypoint must acquire `/data/cloud-agent.owner` before any application preparation. A second container must not start application processes while that directory exists. Do not bypass the image entrypoint or share these databases with another application.

This startup protection covers all supervised applications and their state under `/data`, not only the ai-memory SQLite database. It does not restrict arbitrary programs that bypass the startup sequence. `flock` remains an additional same-kernel check, not cross-container protection: simultaneous acquisition from the app and SSH administration containers succeeded in both directions during testing.

The ownership supervisor must run directly under the image's tini as PID 1. Before releasing ownership, the complete container process list is checked. Even an open administration session can prevent release. Preserve ownership after a crash, forced termination, unsuccessful command, timeout, inspection error or remaining process.

## Stopping and restarting applications

1. Check for active Pi work and obtain permission before stopping it. HTTP inactivity does not establish that Pi is idle.
2. As root, run `node /opt/cloud-agent/scripts/request-maintenance.mjs` through a non-interactive container-exec command in the existing owning container. The recorded supervisor, kernel identity and command are checked before the request is sent. Do not keep an interactive shell open during shutdown.
3. Wait for HTTP 200 from `/healthz` with `stateOwnershipMaintenance: true`, `applicationProcessesEnabled: false` and `ownershipPresent: false`. Writers have then stopped in the existing container. A persistent `/data/cloud-agent.owner.maintenance` directory blocks automatic application restarts. The same supervisor continues running the alternative HTTP server.
4. Only then change provider settings or replace the container. Keep the restart block throughout the update. Providers can overlap or abruptly remove containers; do not use their restart button as the shutdown procedure.
5. Before an approved resume, confirm that ownership is absent and only the alternative HTTP server remains. Remove the empty restart-block directory with `rmdir /data/cloud-agent.owner.maintenance` through non-interactive root exec, then start the intended image with its normal entrypoint and no command override. Removing the marker does not itself start applications in an already-running alternative server.

For Hostim, run the request with:

`hostim --project hpr-6a7e3103 exec --identity <temporary-key> cloud-agent -- node /opt/cloud-agent/scripts/request-maintenance.mjs`

Wait for the in-place HTTP response, not just Hostim's running status. Keep the app private and preserve its volume and native credentials.

## Refused startup and recovery

After a crash, forced shutdown or an unverified remaining process, ownership is retained and startup is refused. Do not remove ownership because a timeout elapsed or a PID is absent in another container. Independently confirm that every previous writer is gone before any manual recovery, and preserve the ownership record as evidence. If old hosting instances cannot be inspected or their shutdown established independently, request Hostim support confirmation.

The alternative HTTP server can be selected manually with the command in cloud-agent/README.md. It does not open application databases, remove ownership, repair state or start automatically after an application error. A successful HTTP response from it is not application readiness. Never clear ownership merely to make its health check return 200.

Keep passwords, API credentials, native sign-in files and original database/WAL/SHM evidence. Do not reset passwords, reinitialize databases or remove recovery evidence to resolve startup errors. Use a separate database copy and the exact application build for recovery validation. Copying live SQLite files without a coordinated snapshot is not a backup procedure.

## Hostim lifecycle and credentials

Old and new containers were observed running together after both app updates and the restart API. A replacement test ended without either protected process recording its shutdown handler; ownership was retained. Deleting the app once ended with exit 137 and no shutdown marker. Do not assume that provider replacement or deletion provides graceful shutdown.

The exact ownership supervisor was tested through actual Hostim replacements with disposable writers: overlap was refused, explicit application shutdown allowed clean reuse, and startup remained refused after child SIGKILL, supervisor SIGKILL and a detached remaining worker. Those tests alone did not validate application startup, repaired data or durability after physical-host power loss.

Keep the account token outside the repository and containers. Supply it to the local CLI through a private file. Generate disposable SSH access only when needed, revoke the matching public key through `DELETE /api/projects/hpr-6a7e3103/ssh-keys/{id}`, and delete its local key files afterwards. Never read or print private SSH-key contents. Run applications as UID/GID 1000 and use root only when process administration requires it.

## Verification

Run local fixtures with `node --test cloud-agent/tests/*.test.mjs cloud-agent/hostvim/tests/*.test.mjs`. Validate README commands in isolated fixtures; do not run them against the active deployment merely to check prose. Preserve existing code comments across moves or refactors.

Run `cloud-agent/hostvim/storage-probe.mjs` and `cloud-agent/hostvim/sqlite-wal-tests.mjs` only in a disposable test container. Use uniquely named ownership-test directories and dummy writers, never application databases, for destructive lifecycle tests. `cloud-agent/hostvim/stack-integration-tests.mjs` performs real wiki writes and must not be treated as a read-only production check. Keep application tests and dummy-writer tests distinct, and report what was actually checked.

Package `cloud-agent/entrypoint.sh`, `cloud-agent/start-services.sh`, `cloud-agent/state-owner.mjs` and `cloud-agent/scripts/request-maintenance.mjs` together with the other Dockerfile sources. Keep `cloud-agent/.dockerignore` synchronized with every COPY source. Do not download images or application closures to inspect a small source file; check disk space and establish a budget before storage-heavy work.
