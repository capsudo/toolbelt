# cloud-agent

Container with Pi agent + T3 server + ai-memory server (reachable through Tailscale)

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
3. Add the server's MagicDNS hostname to the existing ai-memory `allowed_hosts` setting, replacing the hostname in [the configuration example](config/ai-memory-hostname.example.toml). Restart only when Pi is idle.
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
2. Restart the existing server only when Pi is idle. The helper does not start a second server.
3. Sign into the same T3 account on another machine and select this environment to control Pi.

The managed tunnel client is downloaded and verified during setup/startup. Its files and authorization are retained under `/data/t3`.
The hosting endpoint can remain private. Pi provider authorization is separate and is retained under `/data/pi`.

### publish agent activity

To publish activity to T3 Connect without a remote-control tunnel, use this instead of the remote-control setup:

1. Inside the container as UID 1000, run `t3 connect link --headless --publish-only --base-dir /data/t3` and approve the browser sign-in.
2. Restart the existing server only when Pi is idle. Activity publishing starts with the server.

This mode does not provide remote control. A separate connection is needed to reach the T3 server.

## Miscellaneous

- T3 server and ai-memory run continuously. Pi is started when a thread uses it.
- Application processes run as UID/GID 1000. State and private logs are retained under `/data`.
- Port 8080 provides the health check and T3 proxy. Internal listeners use loopback.
- Application versions are specified in [Dockerfile](Dockerfile). Release archives are checksum-verified.
- Prompts and tool activity are sent from Pi to the local ai-memory listener. Memory tools are registered through the same extension.
- Run local fixtures with `node --test tests/*.test.mjs hostvim/tests/*.test.mjs`.
- Keep `/data` and its native sign-in files across replacements. A Git clone does not restore application data or credentials.
- Back up SQLite state with an application-aware procedure, not an uncoordinated copy of live files.
