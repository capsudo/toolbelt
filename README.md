# Toolbelt

Toolbelt describes and provides **config** for tools and machines used during software development.

> Some call this a *software factory* or *stack*.

## Tools

| Type | Setup | Doc | Config module | Description |
| --- | --- | --- | --- | --- |
| 🤖&nbsp;coding&nbsp;agent | [pi](https://github.com/earendil-works/pi) | [pi-setup.md](docs/pi-setup.md#enable) | [toolbelt.pi](flake.nix) | defines pi-agent plugins, settings (codemode), etc |
| 🧠&nbsp;models |  Neon 4 + Haiku 5.5 subagents | [models.md](docs/models.md) | in  [toolbelt.pi](flake.nix)<sup>[1]</sup> | planning and code generation |
| 🔀&nbsp;ADE | [T3 code](https://github.com/pingdotgg/t3code) | t3 code / [T3-server.md](docs/t3-server.md#enable) | nix-config /  [toolbelt.t3](t3/module.nix) + [toolbelt.t3-pi-ai-memory](t3-pi-ai-memory/module.nix)  | communicate and manage coding agents |
| 📄&nbsp;IDE | VS Codium | [IDE.md](docs/IDE.md) | nix-config | manual code review |
| 🏷️&nbsp;version&nbsp;control | git + worktrees | [git.md](docs/git.md) | [toolbelt.git](git/module.nix) | global gitignore and worktree setup |
| 📕&nbsp;rules | hand-made Markdown files in [rules/](rules/) | [rules.md](docs/rules.md#enable) | [toolbelt.rules](flake.nix)<sup>[1]</sup> | guide/enforce the LLM output <sup>[2]</sup> and chat |
| ✔️&nbsp;linter | none yet | [linter.md](docs/linter.md) | -- | guide/enforce LLM output <sup>[2]</sup> deterministically <sup>[3]</sup> |
| 📋&nbsp;instructions | hand-made Markdown files in [instructions/](instructions/) | [instructions.md](docs/instructions.md#enable) | [toolbelt.instructions](flake.nix)<sup>[1]</sup> | guide model behavior<sup>[3]</sup> |
| 📜&nbsp;skills | Choice | [skills.md](docs/skills.md#enable) | [toolbelt.skills](skills/module.nix)<sup>[4]</sup> | Note |
| 💾&nbsp;memory | [ai-memory](https://github.com/akitaonrails/ai-memory) | [memory.md](docs/memory.md#enable) | -- | shared memory across agents & self-improvement |
| 🧱&nbsp;VM/Sandbox | Codespaces<sup>[5]</sup> | [virtual-machines.md](docs/virtual-machines.md) | -- | isolate the agent and reproducible build |
| 🧪&nbsp;tests | -- | [test.md](docs/tests.md) | -- |  |
| 👀&nbsp;review | -- | [review.md](docs/review.md) | -- |  |
| 🕹️&nbsp;feature&nbsp;flagging | -- | [feature-flagging.md](docs/feature-flagging.md) | -- |  |
| 🪙&nbsp;token&nbsp;optimizers | -- | [token-optimizers.md](docs/token-optimizers.md) | -- |  |

> rules/linter => how to write, instructions => what to do.

[1] applied by [ruler](https://github.com/intellectronica/ruler) to pi's `AGENTS.md`.<br/>
[2] for code, comments, and documentation. it does not enforce design or architectural paradigms.<br/>
[3] each check either passes or fails.<br/>
[4] packaged by [ruler](https://github.com/intellectronica/ruler) during the Nix build.<br/>
[5] except projects on workstations.<br/>

## Machines

| Type | Setup | Doc | Config module | Description |
| --- | --- | --- | --- | --- |
| 💻&nbsp;workstation(s) | nixos/GNOME | --- | --- | agents management, code review |
| ☁️&nbsp;cloud‑agent | docker container | [cloud-agent.md](docs/cloud-agent.md) | [Dockerfile](/cloud-agent/Dockerfile) + [flake.nix](/cloud-agent/hm/flake.nix) | coding-agent |
| 📦&nbsp;containers | codespaces<sup>[1]</sup> | - | [dotfiles](https://github.com/capsudo/dotfiles)| development, testing, building |

[1] GitHub.<br/>

> workstations also run machine specific config/debugging (nix-config), debugging and also setup/deployment of remote machines (toolbelt-setup + vps-setup).


### Network

All the devices are on the same tailscale network.
