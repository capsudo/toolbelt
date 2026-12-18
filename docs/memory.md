# Shared Memory

System serving/receiving *memories* to/from clients.

## Current setup

| Component | Description | Frequency | Enabled | LLM<sup>[1]</sup> |
| --- | --- | --- | :---: | --- |
| **Storage** | Shared server for agent memories and session history, cf. [Storage](#storage) | On write | ✅ | No |
| **Capture** | | | | |
| Conversation capture | Logging of prompts, tool calls and result excerpts<sup>[2]</sup> | Per event | ✅ | No |
| Session summaries | Generation of one wiki page per session from the logged events | Session end | ✅ | No |
| **Learning** | | | | |
| Preference learning | Extraction of preferences from prompts and project pages into the cross-project profile, cf. [Automatic recording](#automatic-recording) | Session end + hourly | ✅ | GPT‑6.1&nbsp;Sol<sup>[3]</sup> |
| Project rule learning | Review of completed sessions for reusable project rules and procedures | Hourly<sup>[4]</sup> | ❌ | Not set up |
| **Consolidation** | | | | |
| Detailed consolidation | Extraction of decisions, concepts and pitfalls from session history | On context compaction<sup>[4]</sup> | ❌ | Not set up |
| Duplicate consolidation | Merging of near-duplicate session pages<sup>[5]</sup> | Daily<sup>[4]</sup> | ❌ | No |
| Dreaming | Synthesis of similar, rarely used pages into a single summary | Hourly when idle<sup>[4]</sup> | ❌ | Not set up |
| **Cleanup** | | | | |
| Memory decay | Removal of session pages with a retention score below the threshold<sup>[6]</sup> | Daily | ✅ | No |
| Permanent deletion | Deletion of page history after removal by decay<sup>[7]</sup> | Daily | ✅ | No |
| Expiration | Deletion of pages past their expiration date<sup>[8]</sup> | Daily | ✅ | No |
| Raw event pruning | Deletion of old session events when a consolidated summary exists | Daily<sup>[4]</sup> | ❌ | No |
| Log file pruning | Deletion of old monthly hook logs<sup>[9]</sup> | Daily<sup>[4]</sup> | ❌ | No |

[1] `No` = no generative model needed. `Not set up` = no model configured for this feature.<br/>
[2] Events are stored in SQLite by session ID.<br/>
[3] GPT‑6.1 Sol via ChatGPT OAuth, with a rule-based fallback.<br/>
[4] [Default frequency](https://github.com/akitaonrails/ai-memory/blob/v3.4.5/docs/ARCHITECTURE.md), currently not enabled.<br/>
[5] Similarity is measured using page embeddings.<br/>
[6] Pinned pages are exempt from decay. Retention threshold: `0.20`. Decay rate: `0.02` per day.<br/>
[7] Page history is deleted from SQLite 180 days after removal from the wiki.<br/>
[8] An explicit `expires_at` date applies even to pinned pages.<br/>
[9] One file per month: `log-YYYY-MM.md`.

### Storage

Three types of data are stored on the shared ai-memory server:

- **Wiki pages (Markdown):** cross-project preferences in the shared *profile* and project-specific knowledge, decisions and procedures by *project*.
- **Search index (SQLite):** full-text index of wiki pages for keyword searches.
- **Session history (SQLite):** prompts, tool calls and result excerpts grouped by session ID, separate from the wiki summaries.

### Recording

Ask in natural language, specify scope: project or global. *memory* is created/saved by the agent calling `memory_write_page`.

### Retrieval

ai-memory adds a session-start hook that inserts a *start-up summary* into the agent’s context. It's a short list of preferences. *Memories* that are not in this short list are still available, but the agent has to look them up.

### Automatic recording

ai-memory server periodically scans prompts and wiki pages in special folders (`_rules/`, `procedures/`, `decisions/`, and `gotchas/`) on each project for global preferences that it automatically records as a rule in *profile* as `profile/<category>/<rule-name>.md`, for example under `profile/style/` or `profile/architecture/`.

> *profile learning* needs to be enabled in ai-memory settings.

#### Management - Memories vs Rules

Those recordings do not follow [rules format](rules.md#format) and **they are not appended as instructions**. Therefore those automatically recorded rules should not be treated as *approved* writing rules.

They should be reviewed from time to time by asking the following to the coding agent:

````markdown
1. Find candidates

Run `ai-memory profile review` and go through entries marked as `generated_by: profile-harvest`.(not every page under `profile/style/` or `profile/architecture/`). Leave manually written and imported pages alone.

2. Propose decisions

For each candidate, show the original correction, the proposed action, and the destination. Compare it with the existing rule before calling it a duplicate. If the evidence doesn’t establish a general preference, don’t promote it.

3. Apply only approved decisions

| Decision | Action |
| --- | --- |
| **New coding or writing rule** | Create the full rule under `profile/syntax/coding/` or `profile/syntax/writing/` and add it to the corresponding summary. |
| **Already covered** | If the candidate adds a useful exception or example, merge it into the existing rule. If it adds nothing, leave the existing rule unchanged. |
| **Project only** | Save it in the originating project’s wiki **only if it should apply to future work there**. A correction for one task needs no permanent rule. |
| **Reject** | Forget the generated entry. Don’t copy it anywhere. |
| **Unclear** | Leave it untouched and record the question. |
| **Valid, but outside coding or writing** | Keep it in its current category. Don’t move an architecture or workflow preference into `syntax/` just because it was reviewed. |

4. Remove duplicates last.

For a promoted, merged, or project-only rule, open the destination and verify it first. Then run `ai-memory profile forget <original-path>` on the generated entry.
````

### Project marker

`.ai-memory.toml` maps a folder to an ai-memory *project* (and workspace), so ai-memory knows on which *project* it should save a memory during a session based on its directory.

#### marker creation

On both workstations and workers, [create-marker.sh](../ai-memory/scripts/create-marker.sh) creates this file with supplied project_name and `workspace = "default"`, in the directory where it is run.

> It does not overwrite existing marker (or symlink).

This script is used both on workers and workstations via skills:

- On workers, [create-worker skill](../skills/create-worker.md) uses it<sup>[1]</sup>.
- On workstations, [create-ai-memory-marker skill](../skills/create-ai-memory-marker.md) can be used after a new project is setup (eg. after "New project" in T3 Desktop). It also uses it<sup>[2]</sup> and maps `<project-name>-setup` projects<sup>[3]</sup> to `<project-name>`.

> Both skills are installed through [toolbelt.skills](skills.md#local-project-setup).

[1] skill uses [provision-worker.sh](../worker/provision-worker.sh) > [worker-repo.sh](../worker/worker-repo.sh) > [create-marker.sh](../ai-memory/scripts/create-marker.sh).<br/>
[2] skill uses [create-workstation-marker.sh](../ai-memory/scripts/create-workstation-marker.sh) > [create-marker.sh](../ai-memory/scripts/create-marker.sh).<br/>
[3] such as toolbelt-setup or vps-setup.

#### Worktrees

*symlink to the main marker* is created on worktree creation via [toolbelt.git worktree hook](version-control.md#worktree-setup) so ai-memory works the same way in worktrees.

> Worktree directories are sibling of the main checkout, eg. `path/to/<project-name>.worktrees/` if main folder is `path/to/<project-name>/`, cf. [Worktrees setup](./version-control.md#worktrees-setup).

> The hook is currently disabled on workers.

## Enable

TODO

## Investigations

TODO