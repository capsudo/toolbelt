# ai-memory client setup

## Project marker

`.ai-memory.toml` maps a folder to an ai-memory *project* (and workspace), so ai-memory knows on which *project* it should save a memory during a session based on its directory.

### marker creation

On both workstations and workers, [create-marker.sh](../ai-memory/scripts/create-marker.sh) creates this file with supplied project_name and `workspace = "default"`, in the directory where it is run.

> It does not overwrite existing marker (or symlink).

This script is used both on workers and workstations via skills:

- On workers, [create-worker skill](../skills/create-worker.md) uses it<sup>[1]</sup>.
- On workstations, [create-ai-memory-marker skill](../skills/create-ai-memory-marker.md) can be used after a new project is setup (eg. after "New project" in T3 Desktop). It also uses it<sup>[2]</sup> and maps `<project-name>-setup` projects<sup>[3]</sup> to `<project-name>`.

> Both skills are installed through [toolbelt.skills](skills.md#local-project-setup).

[1] skill uses [provision-worker.sh](../worker/provision-worker.sh) > [worker-repo.sh](../worker/worker-repo.sh) > [create-marker.sh](../ai-memory/scripts/create-marker.sh).<br/>
[2] skill uses [create-workstation-marker.sh](../ai-memory/scripts/create-workstation-marker.sh) > [create-marker.sh](../ai-memory/scripts/create-marker.sh).<br/>
[3] such as toolbelt-setup or vps-setup.

### Worktrees

*symlink to the main marker* is created on worktree creation via [toolbelt.git worktree hook](version-control.md#worktrees-setup) so ai-memory works the same way in worktrees.

> Worktree directories are sibling of the main checkout, eg. `path/to/<project-name>.worktrees/` if main folder is `path/to/<project-name>/`, cf. [Worktrees setup](./version-control.md#worktrees-setup).

> The hook is currently disabled on workers.

## Harness extension

*available for pi, codex and agy.*

### Install

[ai-memory.nix](../ai-memory/client/ai-memory.nix): shared Nix package for the *official CLI* (pinned version, SHA-256 checksums, runtime libraries).

| Harness | *official CLI* usage | Integration |
|---|---|---|
| [pi](harness.md#enable-ai-memory-extension) | Build&nbsp;time&nbsp;only | [ai-memory-extension.nix](../pi/plugins-source/ai-memory-extension.nix): generate TypeScript extension, patch token checks and status reporting, run tests. |
| [codex](harness.md#enable-ai-memory-extension), [agy](harness.md#enable-ai-memory-extension) | Runtime | [harness.nix](../ai-memory/client/harness.nix): configure lifecycle hooks and MCP bridge. [harness-client.py](../ai-memory/client/harness-client.py): check token and report status. |

### Auto capture disabling

There are 3 cases where auto capture is disabled:

1. **Missing token:** disabled<sup>[1]</sup> by [ai-memory-extension.nix](../pi/plugins-source/ai-memory-extension.nix). ***ai-memory off** appears in the agent<sup>[2]</sup>*
2. **Missing marker:** disabled by `--capture-mode allowlist`. ***ai-memory capture off** appears in the agent<sup>[2]</sup>*
3. **No T3 project:**<sup>[3]</sup> not disabled per se. but implicitly covered by case 2, since no marker should exist in the T3 scratch directory. ***ai-memory capture off** appears in the agent<sup>[2]</sup>*

    > marker is always created by skill, therefore there will never be a marker with no project registered since the skill either must be run from a registered project (on workstation) or registers the project itself (on workers).

> The [client token](memory.md#client-token) is read at runtime. A nonempty `AI_MEMORY_AUTH_TOKEN` takes priority over the file.

[1] along with capture hooks and memory tools.<br/>
[2] pi footer (visible in T3 status strip), agy footer or codex hook warnings.<br/>
[3] T3 scratch directories (`~/.t3/scratch/`).