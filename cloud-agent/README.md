# cloud-agent

t3-server, Pi and ai-memory are installed in one container.

- t3-server and ai-memory run continuously. Pi is started when a thread uses it.
- Application processes run as UID/GID 1000. State and private logs are retained under `/data`.
- Port 8080 provides the health check and t3 proxy. Internal listeners use loopback.
- Application versions are specified in `Dockerfile`. Release archives are checksum-verified.
- The official ai-memory Pi extension is installed on first startup at `/data/pi/extensions/ai-memory-pi.ts`.
- Prompts and tool activity are sent from cloud Pi to the local ai-memory listener. Memory tools are registered through the same extension.

## Setup

1. Build `Dockerfile` on the hosting service.
2. Mount a writable persistent volume at `/data` and run one replica.
3. Set the HTTP health check to port 8080, path `/healthz`.
4. Authorize Pi through its normal provider sign-in before starting a real task.

Provider-specific instructions are kept in [hostvim/README.md](hostvim/README.md).

## Remote control through T3 Connect

1. Inside the container, run `bash /opt/cloud-agent/scripts/setup-t3-connect.sh` as UID 1000 and approve the native browser sign-in.
2. Restart the existing server only when Pi is idle. A second t3 server is not started by the helper.
3. Sign into the same T3 account on another machine and select this environment to control cloud Pi.

The managed tunnel client is downloaded and verified during native setup/startup. Its files and authorization are retained under `/data/t3`.
The hosting endpoint can remain private. Pi provider authorization is separate and is retained under `/data/pi`.

## Private ai-memory access

Tailscale is run without a TUN device or privileged networking. Its identity is retained under `/data/tailscale`.
Inside the container as UID 1000, authorize it with:

`tailscale --socket=/data/tailscale/tailscaled.sock up --hostname=cloud-agent --shields-up=true --accept-dns=false --accept-routes=false --ssh=false`

TCP port 49374 is forwarded to ai-memory after authorization. Incoming access remains blocked until the tailnet policy is restricted and shields-up is explicitly disabled.
T3 Connect and cloud Pi are not held up while Tailscale waits for sign-in or reconnects.

1. Merge `config/tailscale-policy.example.json` into the tailnet policy and remove any broader overlapping grants.
2. Assign `tag:ai-memory-server` to this container and `tag:ai-memory-client` only to selected clients.
3. Add the server hostname to the existing ai-memory `allowed_hosts` setting using `config/ai-memory-hostname.example.toml`. Restart only when idle.
4. After checking the effective policy, run `tailscale --socket=/data/tailscale/tailscaled.sock set --shields-up=false` inside the container as UID 1000.
5. Enable MagicDNS on clients. Use `http://cloud-agent.taileef48c.ts.net:49374/mcp` with a dedicated ai-memory client credential.

Keep the narrow rule: other loopback ports can also be reached through userspace networking if the tailnet policy permits them. Do not enable Funnel.
