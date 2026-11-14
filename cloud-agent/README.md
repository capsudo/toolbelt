# cloud-agent

Container with Pi agent + T3 server + ai-memory server (reachable through Tailscale)

| Included | What it is for |
| --- | --- |
| [T3 server](#t3-server) | Control Pi remotely and view its activity. |
| [Pi agent and ai-memory extension](#pi-agent) | Run coding tasks, capture prompts and tool activity, and use memory tools. |
| [ai-memory server](#ai-memory-server) | Store and search shared agent memory. |
| [Tailscale](#access-via-tailscale) | Reach ai-memory privately from selected machines. |
| [Concurrent-write protection](#preventing-concurrent-writes) | Prevent two copies of the application stack from using the same persistent volume. |
| [Alternative HTTP server](#alternative-http-server-when-normal-startup-fails) | Keep the container accessible for troubleshooting without starting the applications. |

## Setup

1. Build the [Dockerfile](Dockerfile) on the hosting service.
2. Mount a writable persistent volume at `/data` and run one replica.
3. Set the HTTP health check to port 8080, path `/healthz`.
4. Authorize Pi through its normal provider sign-in before starting a task.

Provider-specific instructions are in [hostvim/README.md](hostvim/README.md).

## ai-memory server

ai-memory stores and searches shared memory for agents.

The API and web interface are enabled at startup. After setting up Tailscale below, open `http://cloud-agent.example-tailnet.ts.net:49374/web/login`, replacing the example hostname with your server's hostname. Browser sign-in uses an ai-memory user account, not an API credential.

### access via Tailscale

Tailscale runs without a TUN device or privileged networking. Its identity is retained under `/data/tailscale`.
Inside the container as UID 1000, sign in with:

`tailscale --socket=/data/tailscale/tailscaled.sock up --hostname=cloud-agent --shields-up=true --accept-dns=false --accept-routes=false --ssh=false`

After sign-in, TCP port 49374 is forwarded to ai-memory. Incoming access stays blocked until you restrict the tailnet policy and disable shields-up.
T3 Connect and Pi remain available while Tailscale waits for sign-in or reconnects.

1. Merge [the policy example](config/tailscale-policy.example.json) into the tailnet policy and remove any broader overlapping grants.
2. Assign `tag:ai-memory-server` to this container and `tag:ai-memory-client` only to selected clients.
3. Add the server's MagicDNS hostname to the existing ai-memory `allowed_hosts` setting, replacing the hostname in [the configuration example](config/ai-memory-hostname.example.toml). Use the [stop and restart procedure](AGENT-SETUP.md#stopping-and-restarting-applications) for the required restart, after checking that Pi is idle.
4. After checking the effective policy, run `tailscale --socket=/data/tailscale/tailscaled.sock set --shields-up=false` inside the container as UID 1000.
5. Enable MagicDNS on clients. Connect to `http://cloud-agent.example-tailnet.ts.net:49374/mcp`, replacing the example hostname with your server's hostname, and use a dedicated ai-memory client credential.

Keep the narrow rule: other loopback ports can also be reached through userspace networking if the tailnet policy permits them. Do not enable Funnel.

## Pi agent

Pi runs coding tasks in T3 threads.

The official ai-memory Pi extension is installed on first startup at `/data/pi/extensions/ai-memory-pi.ts`.

## T3 server

T3 provides the interface for controlling Pi and viewing its activity.

### Remote control

1. Inside the container, run `bash /opt/cloud-agent/scripts/setup-t3-connect.sh` as UID 1000 and approve the browser sign-in.
2. Use the [stop and restart procedure](AGENT-SETUP.md#stopping-and-restarting-applications) to restart the existing server after checking that Pi is idle. The helper does not start a second server.
3. Sign into the same T3 account on another machine and select this environment to control Pi.

The managed tunnel client is downloaded and verified during setup/startup. Its files and authorization are retained under `/data/t3`.
The hosting endpoint can remain private. Pi provider authorization is separate and is retained under `/data/pi`.

### publish agent activity

To publish activity to T3 Connect without a remote-control tunnel, use this instead of the remote-control setup:

1. Inside the container as UID 1000, run `t3 connect link --headless --publish-only --base-dir /data/t3` and approve the browser sign-in.
2. Use the [stop and restart procedure](AGENT-SETUP.md#stopping-and-restarting-applications) to restart the existing server after checking that Pi is idle. Activity publishing starts with the server.

This mode does not provide remote control. A separate connection is needed to reach the T3 server.

## Preventing concurrent writes

Some hosting services start a replacement container before stopping the old one. If SQLite locks are not shared correctly between those containers, both copies can write the same ai-memory database and corrupt it.

Before starting any applications, an ownership directory is created at `/data/cloud-agent.owner` by [state-owner.mjs](state-owner.mjs). If it already exists, another copy of the stack is not started. This protects the startup of the whole stack: ai-memory, T3, Pi and Tailscale, including their state under `/data`. It is not a filesystem-wide write lock and cannot stop an unrelated program from opening those files directly.

The ownership directory is removed only after a successful shutdown and a check that no application processes remain. After a crash or uncertain shutdown, it is kept and another startup is refused rather than risk a second writer.

## Alternative HTTP server when normal startup fails

For troubleshooting when the normal startup command cannot be used, a small Node.js HTTP server can be run instead. It answers the hosting health check on port 8080 so the container stays running for file inspection, without starting T3, Pi, ai-memory or Tailscale or opening their databases. It is not started automatically after an application error.

To use it instead of the default `/usr/bin/tini -g -- /opt/cloud-agent/entrypoint.sh` startup command, replace the container's entrypoint with:

`node --input-type=module -e 'import { startMaintenanceResponder } from "/opt/cloud-agent/state-owner.mjs"; startMaintenanceResponder({ directory: "/data/cloud-agent.owner" });'`

On Hostim, paste that command into the [Command Override field](hostvim/README.md#startup-command). Changing this field does not stop writers in the old container, so running applications must be shut down first.

The same alternative server is used after an explicitly requested application shutdown, while the image or settings are changed. HTTP 503 is returned while the ownership directory exists, and HTTP 200 when it is absent. Neither response means the applications are running. Restoring normal startup requires clearing the command override and, if a shutdown was requested, removing the restart-block directory after confirming the old processes have stopped.

## Miscellaneous

- T3 server and ai-memory run continuously. Pi is started when a thread uses it.
- Application processes run as UID/GID 1000. State and private logs are retained under `/data`.
- Port 8080 provides the health check and T3 proxy. Internal listeners use loopback.
- Application versions are specified in [Dockerfile](Dockerfile). Release archives are checksum-verified.
- Prompts and tool activity are sent from Pi to the local ai-memory listener. Memory tools are registered through the same extension.
- Run local fixtures with `node --test tests/*.test.mjs hostvim/tests/*.test.mjs`.
- Keep `/data` and its native sign-in files across replacements. A Git clone does not restore application data or credentials.
- Back up SQLite state with an application-aware procedure, not an uncoordinated copy of live files.
