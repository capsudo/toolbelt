### VM/Sandbox

Each project (at least on this cloud agent) source code live in a github codespace, "attached" to corresponding repo.
on cloud-agent machine itself there is only a folder /data/home/code/PROJECT_NAME which can be used for temp files but that's it.
it's describe in a skill I believe or in ai-memory.
building happens in codespace.

the cloud-agent starts and communicate with the codespaces using GH CLI

## Investigations

- https://www.docker.com/blog/docker-sandboxes-run-agents-in-yolo-mode-safely/
- https://www.docker.com/blog/docker-ai-governance-unlock-agent-autonomy-safely/
- https://github.com/devvmhq/devvm / devvm.dev => one VM per project. VM runs locally