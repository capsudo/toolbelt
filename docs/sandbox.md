### VM/Sandbox

## Terminology

***Accelerated* VM** uses CPU’s virtualization features via KVM on Linux, rather than emulating the machine in software.

***Unprivileged* container** = root inside the container is not root on the host.

***rootless* docker** = the docker service that runs the containers does not run as root.

**container vs. VM** containers separate project files and processes, but they all use the VPS’s Linux kernel. If a build crashes that kernel, or malicious code escapes a container through a kernel bug, it can access the host.

**KVM/nested virtualization** allows to run *accelerated VM*.

## Curent setup on cloud-agent

Each project's source code live in a github codespace, "attached" to corresponding repo.<br/>
on cloud-agent machine itself the project/workspace folder (/data/home/code/PROJECT_NAME) only contains codespace connection files or temp files.<br/>
It's described in a [cloud-project skill](../skills/cloud-project/SKILL.md)<br/>
building happens in codespace.<br/>

the cloud-agent runs on host, not in codespace, but the shells commands it sends ar exectued in the codespace<br/>
it "starts" and communicate with the codespaces using GH CLI

## Investigations

| Feature | Incus container | Docker container | Docker Sandboxes | Incus VM | devvm |
| --- | --- | --- | --- | --- | --- |
| Type | System container | App container | microVM | VM | VM |
| Kernel | Shared | Shared | Own | Own | Own |
| KVM needed on host | No | No | Yes | Yes | Yes |
| VS Code connection | SSH | Attach or SSH | `sbx` SSH | SSH | SSH |
| `devcontainer.json` | No | Yes | No | No | Partial |
| Initial setup | Linux image | Docker image | Ready-made Linux | OS image | Image + toolchains |
| Interactive GNOME testing | Custom setup | Custom setup | Unverified | Desktop image | Custom setup |

sources:

- https://www.docker.com/blog/docker-sandboxes-run-agents-in-yolo-mode-safely/
- https://www.docker.com/blog/docker-ai-governance-unlock-agent-autonomy-safely/
- https://github.com/devvmhq/devvm / devvm.dev => one VM per project. VM runs locally

> Netcup doesn’t expose nested virtualization. That rules out planning around accelerated VMs inside the current VPS.
