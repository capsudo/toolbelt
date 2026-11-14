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
