# Toolbelt

Project that includes and describes all resources used for software development: tools, machines, frameworks, patterns, architectures, documentation, etc.

## Main goals
- write down in this README the current setup.
- have a reusable setup for every project, for developing, building, testing, reviewing...
- the developing side of this is mainly 2 things:
	- combination of tools (skills or preferably lint rules or other more deterministic systems), to guiderail the output produced by the coding agent, not only the code but the comments and documentation.
	- setup to optimize the token consumption.

> This project is not meant to be a "software factory", but one might be used in the future as part of this toolbelt.

## Development

### machines & network

I use 2 machines, one online headless (cloud-agent) and one local laptop (ideapad-1i), both should use the same setup except (right now the coding agent setup differ).

all the devices are on the same tailscale network, including ai-memory server.

### coding agent

[shareable pi setup](pi/pi-setup.md) defines pi-agent with a set of plugins, skills, settings (codemode), etc.
It can be consumed (either as [nix flake module](pi/flake.nix) or via scripts) by machines (cloud or local machines) so they're all on the same page.

### IDE/ADE

- ADE/Agent orchestrator: T3 code to communicate and manage those coding agents.
- IDE: VS Code/ VS Codium to review and edit the code.

### syntax rules

[syntax setup](syntax/syntax-setup.md) defines how to guide/enforce the LLM output for code, comments, documentation and chat. It uses rules (passed as instructions) and linters. Syntax is formatting only, it does not enforce design or architectural paradigms.

### shared instructions and skills

both pi-agents use a system called ai-memory to stay synced about the info learned, updated instructions, along with a shared AGENTS.md. and project specific instructions and skills. All of this described below:
- shared main AGENTS.md ( 💻 ~/.pi/agent/AGENTS.md and  ☁️ /data/pi/AGENTS.md), currently not synced
- shared ai-memory **profile** that holds cross-project preferences. **Project wikis** hold project-specific knowledge, decisions and procedures. Startup summaries are partial, so full pages are read when needed.
- shared skills. skills (except project specific skills) are saved into ai-memory.
- projects specific (gitignored) skills and AGENTS.md (codesync/pi/instructions.md which is symlinked at .pi/APPEND_SYSTEM.md and codesync/pi/skills/<name>/SKILL.md which is symlinked at .pi/skills/<name>/SKILL.md)
Loading: global and trusted project instructions load automatically. Skills are advertised by name/description and their full procedures load on demand. Guidance changes require refresh/reload, not live synchronization.

> previously I used hermes and an "import" of hermes skills/instructions was made.

### shared memory / self improvement

=> ai-memory server
currently hosted on same container than cloud-agent but subject to change. this does not matter for this repo. it's just a side note

## VM/Sandbox

Each project (at lead on this cloud agent) source code live in a github codespace, "attached" to corresponding repo.
on cloud-agent machine itself there is only a folder /data/home/code/PROJECT_NAME which can be used for temp files but that's it.
it's describe in a skill I believe or in ai-memory.
building happens in codespace.

the cloud-agent starts and communicate with the codespaces using GH CLI

Investigation: https://www.docker.com/blog/docker-sandboxes-run-agents-in-yolo-mode-safely/

## Testing

I'd like to use testing VM or sandbox like genymotion for android in order to automated tests. should have a target for each platform.
