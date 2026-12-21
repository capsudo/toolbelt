# Toolbelt

Toolbelt describes and provides **config** for tools and machines used during software development.

> Some call this a *software factory* or *stack*.

## Tools

| Type | Setup | Config module | Description |
| --- | --- | --- | --- |
| **Apps** | | | |
| [🔀&nbsp;ADE](docs/ADE.md) | [T3 code](https://github.com/pingdotgg/t3code) | nix-config /  [toolbelt.t3](t3/module.nix)  | manage coding agents |
| [📄&nbsp;IDE](docs/IDE.md) | VS Codium | nix-config | code editing and review |
| **Agentic&nbsp;toolchain** | | | |
| [🤖&nbsp;Harness](docs/harness.md) | [pi](https://github.com/earendil-works/pi), codex, agy | [toolbelt.pi](flake.nix), [toolbelt.codex](codex/module.nix), [toolbelt.agy](agy/module.nix) | coding agent |
| [🧠&nbsp;Models](docs/models.md) |  Neon 4 + Haiku 5.5 subagents | in  [toolbelt.pi](flake.nix) | planning and code generation |
| [📋&nbsp;Instructions](docs/instructions.md) | [instructions/](instructions/)<sup>[2]</sup> | [toolbelt.instructions](flake.nix)<sup>[1]</sup> | guide model behavior<sup>[4]</sup> |
| [📜&nbsp;Skills](docs/skills.md) | -- | [toolbelt.skills](skills/module.nix)<sup>[5]</sup> | -- |
| [💾&nbsp;memory](docs/memory.md) | [ai-memory](https://github.com/akitaonrails/ai-memory) | -- | shared memory across agents & self-improvement |
| [🪙&nbsp;Token&nbsp;optimizers](docs/token-optimizers.md) | -- | -- |  |
| **Output&nbsp;constraints** | | | |
| [📕&nbsp;Rules](docs/rules.md) | [rules/](rules/)<sup>[2]</sup> | [toolbelt.rules](flake.nix)<sup>[1]</sup> | guide LLM output <sup>[3]</sup> and chat |
| [✔️&nbsp;Linter](docs/linter.md) | none yet | -- | enforce LLM output <sup>[3]</sup> deterministically <sup>[4]</sup> |
| **Development** | | | |
| [🏷️&nbsp;Version&nbsp;control](docs/version-control.md) | git + worktrees | [toolbelt.git](git/module.nix) | collaboration & concurrent work |
| [🧱&nbsp;Sandbox](docs/sandbox.md) | [incus](https://github.com/lxc/incus) containers<sup>[6]</sup> | [worker/](worker/) | coding agent isolation + environment |
| [🧪&nbsp;Tests](docs/tests.md) | -- | -- |  |
| **Agentic&nbsp;workflow** | | | |
| [👀&nbsp;Review](docs/review.md) | -- | -- |  |
| **Deployment** | | | |
| [🕹️&nbsp;Feature&nbsp;flagging](docs/feature-flagging.md) | -- | -- | remote activation of features |
| **Resources** | | | |
| [🏛️&nbsp;Programming paradigms](docs/programming-paradigms.md) | -- | -- | architecures, patterns |
| [🛠️&nbsp;Frameworks](docs/frameworks.md) | -- | -- | -- |

<br/>

> rules/linter => how to write, instructions => what to do.

[1] applied by [ruler](https://github.com/intellectronica/ruler) (via [ruler module](ruler/module.nix)) to pi, agy and codex AGENTS.md during HM activation.<br/>
[2] hand-made Markdown files<br/>
[3] for code, comments, and documentation. it does not enforce design or architectural paradigms.<br/>
[4] each check either passes or fails.<br/>
[5] copied by [ruler](https://github.com/intellectronica/ruler) during HM activation.<br/>
[6] except projects on workstations.<br/>

## Machines

| Type | Setup | Configuration | Description |
| --- | --- | --- | --- |
| 🕹️&nbsp;workstation | nixos/GNOME | --- | user machine to control agents and review code |
| 🏗️&nbsp;[hub](docs/hub.md) | ubuntu pro + livepatch | --- | host where workers are created |
| &nbsp;&nbsp;↳&nbsp;[🚚&nbsp;worker](docs/worker.md) | incus container | [worker/profiles/](worker/profiles/) + [worker/nix/flake.nix](worker/nix/flake.nix) | isolated per-project sandbox with T3 and coding agents |
| 🛢️&nbsp;ai-memory | docker container | [ai-memory/Dockerfile](ai-memory/Dockerfile) + [ai-memory/hm/flake.nix](ai-memory/hm/flake.nix) | server running `ai-memory` |

> workstations also run machine specific config/debugging (nix-config), debugging and also setup/deployment of remote machines (toolbelt-setup + vps-setup).


### Network

All the devices are on the same tailscale network.

## Alternatives

cf. [stacks.md](docs/stacks.md).
