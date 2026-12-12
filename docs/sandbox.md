# Sandbox

## Current setup

0. type = environment isolation
1. tool = [codespace](https://github.com/codespaces)
2. configuration = Single T3 server and single agent on host (worker), workspaces on sandboxes
3. desktop connection = T3 connect.
4. project provisioning = created/setup by agent on codespace using [worker-project skill](../skills/worker-project/SKILL.md)<sup>[1]</sup>.

How it works:

- each project source code is in the codespace
- coding agent sends to the codespace<sup>[2]</sup> all file operations / shell commands, where they are executed<sup>[3]</sup> .

[1] on host (worker) itself the project/workspace folder (/data/home/code/PROJECT_NAME) only contains codespace connection files or temp files.<br/>
[2] using GH CLI (`gh ...`).<br/>
[3] building also happens in codespace.<br/>

## Target setup

Each project runs in its own persistent unprivileged Incus container with `systemd` (`tailscaled`, T3 server, coding agents, and workspace inside).

0. type = environment isolation
1. tool = [Incus](https://github.com/lxc/incus) unprivileged system containers.
2. configuration = [C. Multiple T3 servers + agents (one per sandbox), workspaces in sandboxes](#c-multiple-t3-servers--agents-one-per-sandbox-workspaces-in-sandboxes)
3. desktop connection = direct pairing over Tailscale HTTPS.
4. project provisioning = script on workstation that connects over SSH.

How it works:

![The workstation provisions project Incus containers on the VPS over SSH and connects to each T3 server over Tailscale HTTPS](sandbox-target-flow.svg)

Security:

- Access over Tailscale is one-way (HTTPS/SSH from workstation only); traffic from sandboxes to workstation, home LAN, or other sandboxes is blocked<sup>[1]</sup>.
- Credentials (eg. github tokens, API keys, deploy keys) are scoped per project instead of shared on host.
- Extra runtimes (eg. docker via `security.nesting=true`, nix) are installed only in containers that need them.
- Each container is isolated with its own UID/GID range (`security.idmap.isolated=true`), CPU/RAM/disk limits, and no host mounts.
- Host kernel security updates are installed automatically.

[1] Enforced with Tailscale ACLs (`Workstation -> tag:sandbox`).

## Environment isolation

### 0. Terminology

- **container vs. VM** containers separate project files and processes, but they all use the host's kernel (unlike VMs which have their own). Therefore, if malicious code escapes a container through a kernel bug, it can access the host.

- ***Unprivileged* container**: root in container is not root on host.
- ***Rootless* Docker**: `docker` daemon does not run as root on host.
- ***Accelerated* VM**: uses CPU virtualization features instead of emulating the CPU in software.
- **MicroVM**: lightweight VM with its own kernel, designed to start quickly and use fewer resources than a general-purpose VM.
- **KVM**: how Linux runs accelerated VMs.
- **Nested virtualization**: ability to run a VM inside another VM. It exposes hardware virtualization to a guest, so a VPS can run accelerated VMs of its own.

> [!IMPORTANT]
> VPS marketed as **KVM-based** does not necessarily support nested virtualization, ie. allow KVM (`/dev/kvm`) *on* the guest.<br/>
> e.g. [Hostinger VPS plans do not support it](https://www.hostinger.com/support/10429687-is-nested-virtualization-supported-in-hostinger/).

### 1. Tool

| Tool | Type | KVM needed<sup>[0]</sup> | VS Code connection | devcontainer support<sup>[1]</sup> | Starting point | Agent management |
| --- | --- | --- | --- | --- | --- | --- |
| [Incus container](https://github.com/lxc/incus) | Unprivileged system container | No | SSH | No | Linux image + profiles<sup>[2]</sup> | None<sup>[3]</sup> |
| [Rootless docker container](https://github.com/moby/moby) | App container | No | Attach or SSH | Yes<sup>[4]</sup> | Docker image | None<sup>[3]</sup> |
| [Docker Sandboxes](https://github.com/docker/sbx-releases) | Accelerated microVM | Yes | `sbx` SSH | No | Docker kit<sup>[5]</sup> | None<sup>[3]</sup> |
| [Incus VM](https://github.com/lxc/incus) | Accelerated VM | Yes | SSH | No | OS image + profiles<sup>[2]</sup> | None<sup>[3]</sup> |
| [smolvm](https://github.com/smol-machines/smolvm) | Accelerated microVM | Yes | SSH | No | OCI image<sup>[6]</sup> | None<sup>[3]</sup> |
| [devvm](https://github.com/devvmhq/devvm) | Accelerated VM | Yes | SSH | Partial | Image + toolchains | Built-in manager<sup>[7]</sup> |

[0] on host.<br/>
[1] `devcontainer.json`.<br/>
[2] **Incus profile** = reusable, stackable [YAML config](https://linuxcontainers.org/incus/docs/main/profiles/) for instance settings, devices, limits, and `cloud-init` first-boot setup.<br/>
[3] The agent is included in the image, profile, or kit, or installed separately inside the sandbox.<br/>
[4] requires **VS Code Dev Containers** or the **Dev Container CLI**. Docker Engine does not read it by itself.<br/>
[5] **Docker kit** = Docker image packaged with a [YAML descriptor](https://docs.docker.com/ai/sandboxes/customize/) that tells `sbx` how to run or extend a sandbox.<br/>
[6] new VM can be [branched from a running VM](https://smolmachines.com/docs/introduction/concepts/forks-and-snapshots) instead of provisioning each copy from scratch.<br/>
[7] devvm [installs supported agents](https://devvm.dev/docs/using/coding-agents/) and shares their settings and skills across VMs. agent setup can be imported from host with `devvm agent import` and changes (like new skill) can be "saved" with `devvm agent save` so setup can be used in other VMs.

### 2. Configuration

> In all three configurations => one sandbox per project/workspace<sup>[1]</sup>.

#### A. Single T3 server and single agent on host (worker), workspaces on host + sandboxes

![T3 and the agent on the host, with builds and tests in each project sandbox sharing its workspace](sandbox-worker-shared.svg)

> Workspaces are mounted both on host and sandbox<sup>[2]</sup>.

Agent sends command to execute in sandbox but it runs itself

- ✚ Single T3 Desktop connection.
- ━ does not provide isolation, only allows reusable build (runtime and dependencies installed in sandbox).

#### B. Single T3 server on host, multiple agents (one per sandbox), workspaces on host + sandboxes

![T3 and the workspaces on the host, with an agent in each project sandbox](sandbox-worker-launcher.svg)

> Workspaces are mounted both on host and sandbox<sup>[2]</sup>.

- ✚ Single T3 Desktop connection; Agents in separate sandboxes.
- ━ Agent can start a thread/session on host and access it from there.

#### C. Multiple T3 servers + agents (one per sandbox), workspaces in sandboxes

![Two project sandboxes, each with its own Desktop connection, T3 server, agent, and workspace](sandbox-project-servers.svg)

> Workspaces are created inside the sandbox, so no shared mount is needed.

- ✚ real isolation, agent cannot get out of its sandbox.
- ━ each sandbox is a separate environment in T3 Desktop, messy.

[1] Workspace: project source files, including Git worktrees.<br/>
[2] Same mount path need to be used on both sides. Linked worktrees should be on this mount too.

### 3. T3 Desktop connection

[T3 remote access](https://t3.codes/docs/remote-access) separates network access from authorization to use a T3 server. Each connection method still shows one environment per server.

| Method | Connection | Network path | Server startup |
| --- | --- | --- | --- |
| T3 Connect<sup>[1]</sup> | Sign in on same account | HTTPS via T3 relay | T3 must be already running |
| Direct SSH | Enter SSH host or alias | SSH tunnel | Desktop can install or start T3; the sandbox must already be reachable |
| Direct Tailscale pairing | T3 pairing link | HTTPS over Tailscale | T3 must be already running |

[1] The free tier allows up to three hosts.

### 4. Project provisioning

| Option | Trigger | Behavior | Limitation |
| --- | --- | --- | --- |
| Workstation script | Once per project | Creates or reuses a sandbox over SSH and opens its pairing link in Desktop | Requires SSH access to the sandbox host |
| [Community sandbox plugin](https://github.com/digitalxero/t3-sandboxes) | New thread | Creates and pairs a sandbox from T3 | Requires an experimental T3 build and changes to reuse sandboxes by project |


## Process sandboxing

The agent runs as a normal process, but the kernel restricts what it can access. No separate environment is created.

> For workstation

| Tool | Platform | Behavior |
| --- | --- | --- |
| [Agent Safehouse](https://agent-safehouse.dev/) | macOS | Uses Seatbelt to limit file access for an existing agent. Network access is open by default. |
| [Anthropic Sandbox Runtime (`srt`)](https://github.com/anthropics/sandbox-runtime) | macOS, Linux, Windows | Applies filesystem and network rules to an agent and its subprocesses. |
| [nono](https://nono.sh/os-sandbox) | macOS, Linux, WSL2 | Enforces filesystem allowlists with Seatbelt or Landlock. |
| [Sandlock](https://sandlock.io/) | Linux | Restricts file access, networking and system calls. |
| [Bubblewrap](https://github.com/containers/bubblewrap) | Linux | Provides low-level sandbox controls. Used by `srt` on Linux. |
| [Firejail](https://github.com/netblue30/firejail) | Linux | Provides application profiles for filesystem and network access. |
| [`@yuru7/pi-sandbox`](https://pi.dev/packages/%40yuru7/pi-sandbox?name=pi-coding-agent) | macOS, Linux, Windows (partial) | pi extension that restricts writes by default, not reads or network access. |

## Sources

- https://www.docker.com/blog/docker-sandboxes-run-agents-in-yolo-mode-safely/
- https://www.docker.com/blog/docker-ai-governance-unlock-agent-autonomy-safely/
- https://news.ycombinator.com/item?id=50774578
- https://github.com/pingdotgg/t3code/discussions/18019
- https://news.ycombinator.com/item?id=50774390