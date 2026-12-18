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
| Preferences | Extraction of [cross-project preferences](#preferences)<sup>[3]</sup> from prompts and wiki pages | Session end + hourly | ✅ | GPT‑6.1&nbsp;Sol<sup>[4]</sup><sup>[5]</sup> |
| Lessons | Review of completed sessions for [project-specific lessons](#lessons) | Hourly | ✅<sup>[6]</sup> | GPT‑6.1&nbsp;Sol<sup>[4]</sup> |
| **Consolidation** | | | | |
| Detailed consolidation | Extraction of decisions, concepts and pitfalls from session history | On context compaction<sup>[7]</sup> | ❌ | Not set up |
| Duplicate consolidation | Merging of near-duplicate session pages<sup>[8]</sup> | Daily<sup>[7]</sup> | ❌ | No |
| Dreaming | Synthesis of similar, rarely used pages into a single summary | Hourly when idle<sup>[7]</sup> | ❌ | Not set up |
| **Cleanup** | | | | |
| Memory decay | Removal of session pages with a retention score below the threshold<sup>[9]</sup> | Daily | ✅ | No |
| Permanent deletion | Deletion of page history after removal by decay<sup>[10]</sup> | Daily | ✅ | No |
| Expiration | Deletion of pages past their expiration date<sup>[11]</sup> | Daily | ✅ | No |
| Raw events | Deletion of old session events if the session summary still exists | Daily<sup>[12]</sup> | ❌ | No |
| Log file | Deletion of old monthly hook logs<sup>[13]</sup> | Daily<sup>[12]</sup> | ❌ | No |

[1] `No` = no generative model needed. `Not set up` = no model configured for this feature.<br/>
[2] Events are stored in SQLite by session ID.<br/>
[3] Number of projects needed for a preference to become global is defined by [`MIN_PROJECTS`](../ai-memory/Dockerfile), currently set to `2`.<br/>
[4] GPT‑6.1 Sol via ChatGPT OAuth.<br/>
[5] If the LLM is unavailable, preferences are identified and merged using predefined rules.<br/>
[6] Enabled by [`AUTO_IMPROVE`](../ai-memory/Dockerfile). Admin approval required for each proposal in the ai-memory web UI (`/web/pending`).<br/>
[7] [Default frequency](https://github.com/akitaonrails/ai-memory/blob/v3.4.5/docs/ARCHITECTURE.md), currently not enabled.<br/>
[8] Similarity is measured using page embeddings.<br/>
[9] Pinned pages are exempt from decay. Retention threshold: `0.20`. Decay rate: `0.02` per day.<br/>
[10] Page history is deleted from SQLite 180 days after removal from the wiki.<br/>
[11] An explicit `expires_at` date applies even to pinned pages.<br/>
[12] Retention: 60 days for raw events, 3 full months for hook logs.<br/>
[13] One file per month: `log-YYYY-MM.md`. Retention starts at the end of the month (UTC).

### Storage

Three types of data are stored on the shared ai-memory server:

- **Wiki pages (Markdown):** cross-project preferences in the shared *profile* and project-specific knowledge, decisions and procedures by *project*.
- **Search index (SQLite):** full-text index of wiki pages for keyword searches.
- **Session history (SQLite):** prompts, tool calls and result excerpts grouped by session ID, separate from the wiki summaries.

### Recording

Ask in natural language, specify scope: project or global. *memory* is created/saved by the agent calling `memory_write_page`.

### Retrieval

ai-memory adds a session-start hook that inserts a *start-up summary* into the agent’s context. It's a short list of preferences. *Memories* that are not in this short list are still available, but the agent has to look them up.

### Learning

![Lessons require admin approval before saving to the project wiki. Preferences from user messages and selected lesson summaries are saved automatically in the shared profile.](memory-learning.svg)

#### Lessons

Completed conversations are reviewed hourly<sup>[2]</sup> by an LLM to extract reusable project knowledge and turned into *lessons*.

Those *lessons* are saved<sup>[3]</sup> in `<project>/<category>/<name>.md` (categories: `_rules`, `decisions`, `procedures`, `gotchas`, `concepts`).

>  eg. the cause of a failed deployment and how to prevent it.

#### Preferences

User messages and summaries of selected lessons files<sup>[4]</sup> are periodically<sup>[5]</sup> reviewed<sup>[6]</sup> by an LLM to extract recurring<sup>[1]</sup> conventions/expectations, turned into global *preferences*.

Those *preferences* are saved automatically in *profile*<sup>[7]</sup>: `profile/<category>/<name>.md` (categories: `stack`, `architecture`, `workflow`, `testing`, `tools`, `style`, `habits`).

> eg. commit work in small identifiable chunks.

#### Management - Memories vs Rules

Neither type of memory is automatically added to `AGENTS.md`. Even a page under `_rules/` is a project memory, not an approved [Ruler rule](rules.md#format).

To review automatically learned preferences, ask the coding agent:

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

[1] Recurring means expressed in at least 2 projects ([`MIN_PROJECTS`](../ai-memory/Dockerfile)). Explicitly cross-project preferences qualify even in 1 project.<br/>
[2] At most one conversation per project per review, and only if it ended at least 10 minutes earlier.<br/>
[3] After admin approval in Web UI.<br/>
[4] wiki pages in special folders (`_rules/`, `decisions/`, `procedures/`, `gotchas/`) on each project.<br/>
[5] First review 2 minutes after server startup, then 30 seconds after a session ends or hourly if no session ends.<br/>
[6] With *profile learning* enabled.<br/>
[7] "Shared project", ie. applies across all projects.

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

| Feature | [ai-memory](https://github.com/akitaonrails/ai-memory) | [MemSearch](https://github.com/zilliztech/memsearch) | [Hindsight](https://github.com/vectorize-io/hindsight) | [MCP Memory Service](https://github.com/doobidoo/mcp-memory-service) | [Engram](https://github.com/Gentleman-Programming/engram) | [*codex*](https://github.com/openai/codex/tree/main/codex-rs/memories)<sup>[1]</sup> | [*Hermes*](https://github.com/NousResearch/hermes-agent)<sup>[1]</sup> |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Agent support | ✅&nbsp;[Multiple](# "codex: hooks + MCP&#10;agy: hooks + MCP&#10;pi: extension + MCP") | ✅&nbsp;[Multiple](# "codex: hooks + skills&#10;agy: plugin (hooks + skills)&#10;pi: extension + skills") | ✅&nbsp;[Multiple](# "codex: hooks + MCP&#10;agy: hooks + MCP&#10;pi: extension + skill") | ❌&nbsp;[Single](# "codex: hooks + MCP&#10;agy: generic MCP&#10;pi: generic MCP")<sup>[2]</sup> | ✅&nbsp;[Multiple](# "codex: plugin + MCP&#10;agy: MCP + instructions&#10;pi: native package") | ❌&nbsp;[Single](# "codex: built-in memory only") | ❌&nbsp;[Single](# "Hermes: built-in memory only") |
| Storage | Markdown + SQLite | Markdown + Milvus | PostgreSQL | SQLite | SQLite | SQLite + Markdown | Markdown |
| Cross-machine sharing | Shared server | External file sync | Shared server | Shared server | [git sync](https://github.com/Gentleman-Programming/engram/blob/main/DOCS.md#git-sync-chunked) | Local by default | Local by default |
| Capture | Session event logging | Turn summaries<sup>[3]</sup> | Fact extraction | Pattern matching | Explicit agent writes | LLM extraction | Agent writes with reminders |
| Consolidation | Preference merging + optional LLM summaries | Profile and project updates<sup>[4]</sup> | Fact merging with sources<sup>[5]</sup> | Scheduled clustering | Updates by topic ID | Background LLM review | Agent edits |
| Cleanup | Decay + expiration | Manual file edits | Duplicate reconciliation | Compression and archival<sup>[6]</sup> | Explicit deletion | Summary pruning<sup>[7]</sup> | Size limits<sup>[8]</sup> |
| Inspection | Web UI + Markdown | Markdown files | Web UI | Web UI | Terminal UI | Markdown files | Markdown files |

[1] *codex* and *Hermes* are agent harnesses. Each built-in memory system is specific to its own harness.<br/>
[2] Of the three agents, only [codex hooks](https://github.com/doobidoo/mcp-memory-service/blob/main/codex/README.md) were verified. Generic MCP access alone does not count as agent-specific support.<br/>
[3] Summarization with the native agent model or a separate LLM provider.<br/>
[4] Optional [background updates](https://github.com/zilliztech/memsearch#advanced-memory-maintenance) to `USER.md` (preferences) and `PROJECT.md` (project state).<br/>
[5] [Consolidated observations](https://hindsight.ai/oss/developer/observations) retain links to supporting facts. By default, agents share one memory bank per repository.<br/>
[6] [Scheduled maintenance](https://github.com/doobidoo/mcp-memory-service/blob/main/docs/guides/memory-consolidation-guide.md) includes statistical compression without a generative LLM.<br/>
[7] Selection by usage count and recency. Removal of obsolete summary files, not the original conversations.<br/>
[8] Separate size limits for `MEMORY.md` (agent notes) and `USER.md` (preferences). At capacity, entries must be shortened or removed before adding more.