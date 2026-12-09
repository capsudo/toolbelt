# Toolbelt

Toolbelt describes and provides **config** for tools and machines used during software development.

> Some call this a *software factory* or *stack*.

## Tools

| Type | Setup | Config module | Description |
| --- | --- | --- | --- |
| **Apps** | | | |
| [🔀&nbsp;ADE](docs/ADE.md) | [T3 code](https://github.com/pingdotgg/t3code) | nix-config /  [toolbelt.t3](t3/module.nix) + [toolbelt.t3-pi-ai-memory](t3-pi-ai-memory/module.nix)  | manage coding agents |
| [📄&nbsp;IDE](docs/IDE.md) | VS Codium | nix-config | manual code review |
| **Agentic&nbsp;tools** | | | |
| [🤖&nbsp;coding&nbsp;agent](docs/coding-agent.md) | [pi](https://github.com/earendil-works/pi) | [toolbelt.pi](flake.nix) | defines pi-agent plugins, settings (codemode), etc |
| [🧠&nbsp;models](docs/models.md) |  Neon 4 + Haiku 5.5 subagents | in  [toolbelt.pi](flake.nix)<sup>[1]</sup> | planning and code generation |
| [📋&nbsp;instructions](docs/instructions.md) | hand-made Markdown files in [instructions/](instructions/) | [toolbelt.instructions](flake.nix)<sup>[1]</sup> | guide model behavior<sup>[3]</sup> |
| [📜&nbsp;skills](docs/skills.md) | -- | [toolbelt.skills](skills/module.nix)<sup>[4]</sup> | -- |
| [💾&nbsp;memory](docs/memory.md) | [ai-memory](https://github.com/akitaonrails/ai-memory) | -- | shared memory across agents & self-improvement |
| [🪙&nbsp;token&nbsp;optimizers](docs/token-optimizers.md) | -- | -- |  |
| **Output&nbsp;constraints** | | | |
| [📕&nbsp;rules](docs/rules.md) | hand-made Markdown files in [rules/](rules/) | [toolbelt.rules](flake.nix)<sup>[1]</sup> | guide LLM output <sup>[2]</sup> and chat |
| [✔️&nbsp;linter](docs/linter.md) | none yet | -- | enforce LLM output <sup>[2]</sup> deterministically <sup>[3]</sup> |
| **Development** | | | |
| [🏷️&nbsp;version&nbsp;control](docs/version-control.md) | git + worktrees | [toolbelt.git](git/module.nix) | global gitignore and worktree setup |
| [🧱&nbsp;sandbox](docs/sandbox.md) | Codespaces<sup>[5]</sup> | -- | isolate the agent and reproducible build |
| [🧪&nbsp;tests](docs/tests.md) | -- | -- |  |
| **Agentic&nbsp;workflow** | | | |
| [👀&nbsp;review](docs/review.md) | -- | -- |  |
| **Deployment** | | | |
| [🕹️&nbsp;feature&nbsp;flagging](docs/feature-flagging.md) | -- | -- | remote activation of features |
| **Resources** | | | |
| [🏛️&nbsp;Programming paradigms](docs/programming-paradigms.md) | -- | -- | architecures, patterns |
| [🏗️&nbsp;Frameworks](docs/frameworks.md) | -- | -- | -- |

<br/>

> rules/linter => how to write, instructions => what to do.

[1] applied by [ruler](https://github.com/intellectronica/ruler) to pi's `AGENTS.md`.<br/>
[2] for code, comments, and documentation. it does not enforce design or architectural paradigms.<br/>
[3] each check either passes or fails.<br/>
[4] packaged by [ruler](https://github.com/intellectronica/ruler) during the Nix build.<br/>
[5] except projects on workstations.<br/>

## Machines

| Type | Setup | Config module | Description |
| --- | --- | --- | --- |
| 💻&nbsp;workstation(s) | nixos/GNOME | --- | agents management, code review |
| [☁️&nbsp;cloud‑agent](docs/cloud-agent.md) | docker container | [Dockerfile](/cloud-agent/Dockerfile) + [flake.nix](/cloud-agent/hm/flake.nix) | run coding agents |
| 📦&nbsp;containers | codespaces<sup>[1]</sup> | [dotfiles](https://github.com/capsudo/dotfiles)| development, testing, building |

[1] GitHub.<br/>

> workstations also run machine specific config/debugging (nix-config), debugging and also setup/deployment of remote machines (toolbelt-setup + vps-setup).


### Network

All the devices are on the same tailscale network.

## Alternatives

cf. [stacks.md](docs/stacks.md).
