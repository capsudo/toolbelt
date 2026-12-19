# Shared Memory

System serving/receiving *memories* to/from clients.

## Current setup

| Component | Description | Enabled | LLM<sup>[1]</sup> |
| --- | --- | :---: | --- |
| **[Storage](#storage)** | Database + files server to save agent memories and session history. | ✅ | No |
| **Activity capture** | | | |
| Event logging | Automatic recording of session history and hook events | ✅ | No |
| Session summaries | One activity report per session, generated from logged events | ✅ | No |
| **[Knowledge capture](#knowledge-capture)** | | | |
| Manual recording | Saving information on explicit request | ✅ | No |
| Session review | Learning from previous work on a project | ✅<sup>[2]</sup> | GPT‑6.1&nbsp;Sol<sup>[3]</sup> |
| Preference detection | Identifying personal habits and conventions across projects | ✅ | GPT‑6.1&nbsp;Sol<sup>[3]</sup><sup>[4]</sup> |
| **[Consolidation](#consolidation)** | | | |
| Detailed consolidation | Extraction of decisions, concepts and pitfalls from session history | ❌ | Not set up |
| Duplicate consolidation | Merging of near-duplicate session pages<sup>[5]</sup> | ❌ | No |
| Dreaming | Synthesis of similar, rarely used pages into a single summary | ❌ | Not set up |
| **Cleanup**<sup>[6]</sup> | | | |
| Memory decay | Removal of session pages with a retention score below the threshold<sup>[7]</sup> | ✅ | No |
| Permanent deletion | Deletion of page history after removal by decay<sup>[8]</sup> | ✅ | No |
| Expiration | Deletion of pages past their expiration date<sup>[9]</sup> | ✅ | No |
| Raw events | Deletion of old session events if the session summary still exists<sup>[10]</sup> | ✅ | No |
| Log file | Deletion of old monthly hook logs<sup>[10]</sup><sup>[11]</sup> | ✅ | No |

[1] `No` = no generative model needed. `Not set up` = no model configured for this feature.<br/>
[2] Enabled by [`AUTO_IMPROVE`](../ai-memory/Dockerfile). Admin approval required for each proposal in the ai-memory web UI (`/web/pending`).<br/>
[3] GPT‑6.1 Sol via ChatGPT OAuth.<br/>
[4] If the LLM is unavailable, preferences are identified and merged using predefined rules.<br/>
[5] Similarity is measured using page embeddings.<br/>
[6] All cleanup tasks run daily.<br/>
[7] Pinned pages are exempt from decay. Retention threshold: `0.20`. Decay rate: `0.02` per day.<br/>
[8] Page history is deleted from SQLite 180 days after removal from the wiki.<br/>
[9] An explicit `expires_at` date applies even to pinned pages.<br/>
[10] Retention: 60 days for raw events, 3 full months for hook logs.<br/>
[11] One file per month: `log-YYYY-MM.md`. Retention starts at the end of the month (UTC).

## Storage

Data (on ai-memory server) is stored in **Markdown files** and in the **SQLite** database<sup>[1]</sup> tables.<br/>
The *scope* determines where the data applies: one project (**project**), all projects for one user (**profile**), or all projects for all users (**global**).

| Name | Description | Location<sup>[2]</sup> |
| --- | --- | --- |
| Search index | [full-text index of wiki pages for keyword searches.](# "Example:&#10;A search for “nginx” matches the wiki page “API server port”.") | table<sup>[1]</sup> `pages_fts` |
| **Knowledge** | *Explicitly selected / inferred information<sup>[3]</sup>* | |
| Project knowledge | [Decisions, procedures, technical constraints and known pitfalls specific to a project](# "Example:&#10;The API server listens on port 8080. Set the nginx upstream to 127.0.0.1:8080 to avoid 502 errors.") | <code><strong>&lt;project&gt;</strong>/&lt;category&gt;/&lt;name&gt;.md</code> |
| Global knowledge | [Knowledge shared across all projects and users](# "Example:&#10;All our production servers run Ubuntu 26.04.") | <code><strong>_global</strong>/&lt;category&gt;/&lt;name&gt;.md</code> |
| Preferences<sup>[4]</sup> | [Personal habits, conventions and technical choices across projects](# "Example:&#10;I prefer declarative server configuration.") | <code><strong>_profile.&lt;user-id&gt;</strong>/profile/&lt;category&gt;/&lt;name&gt;.md</code> |
| **Activity** | *Raw or derived data from recorded events* | |
| Session summaries<sup>[5]</sup> | [Session metadata<sup>[6]</sup>, user prompts, tool call counts, failure details...](# "Example:&#10;Started: 10:00 UTC&#10;Ended: 10:08 UTC&#10;User prompt: Why is the staging server returning 502?&#10;Tool calls: bash (1)&#10;Failures: 0") | <code><strong>&lt;project&gt;</strong>/sessions/&lt;session-id&gt;.md</code> |
| Hook logs | [Hook events](# "Example:&#10;10:00 session-start&#10;10:01 user-prompt&#10;10:02 pre-tool-use — check listening ports&#10;10:02 post-tool-use — check listening ports&#10;10:08 session-end") | <code><strong>&lt;project&gt;</strong>/log-YYYY-MM.md</code> |
| Session history | [prompts, tool calls and result excerpts<sup>[7]</sup>.](# "Example:&#10;Prompt: Why is the staging server returning 502?&#10;Tool call: ss -ltn&#10;Result excerpt: LISTEN 0 128 127.0.0.1:8080 0.0.0.0:*") | table<sup>[1]</sup> `observations` (scope = **project**) |


> The distinction between **Knowledge** and **Activity** is whether the information has undergone *semantic selection*.

[1] `/data/ai-memory/db/memory.sqlite`.<br/>
[2] Logical paths, not actual filesystem paths.<br/>
[3] intended for future use.<br/>
[4] Preferences are shared across projects for the same user, not across users.<br/>
[5] Derived.<br/>
[6] ID, timestamps, observation count.<br/>
[7] grouped by session ID, separate from the wiki summaries.


## Knowledge capture

![Manual recording can save project knowledge, global knowledge or preferences. Session review requires admin approval for project knowledge. Detected preferences are saved automatically.](memory-learning.svg)

| Recording&nbsp;mechanism | Source | Process | Possible&nbsp;output | Destination |
| --- | --- | --- | --- | --- |
| Session review | Completed conversations  | Hourly LLM review<sup>[2]</sup> + validation <sup>[3]</sup>| Project knowledge | <code><strong>&lt;project&gt;</strong>/&lt;category&gt;/&lt;name&gt;.md</code><sup>[4]</sup> |
| Preference detection | Messages and wiki pages<sup>[5]</sup> | Periodic<sup>[6]</sup> LLM review<sup>[7]</sup> | Preferences<sup>[8]</sup> | <code><strong>_profile.&lt;user-id&gt;</strong>/profile/&lt;category&gt;/&lt;name&gt;.md</code><sup>[9]</sup> |
| Manual recording<sup>[10]</sup> | Messages | Explicit request<sup>[11]</sup> | Project&nbsp;knowledge | <code><strong>&lt;project&gt;</strong>/&lt;category&gt;/&lt;name&gt;.md</code><sup>[12]</sup> |
| | | | Global&nbsp;knowledge | <code><strong>_global</strong>/&lt;category&gt;/&lt;name&gt;.md</code><sup>[12]</sup> |
| | | | Preferences<sup>[8]</sup> | <code><strong>_profile.&lt;user-id&gt;</strong>/profile/&lt;category&gt;/&lt;name&gt;.md</code><sup>[9]</sup> |

> **Preference detection** is a mechanism for acquiring *Preferences*, but not all Preferences are automatically detected.

### Management - Memories vs Rules

None of these memories are automatically added to `AGENTS.md`. Even a page under `_rules/` is a project memory, not an approved [Ruler rule](rules.md#format).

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
[4] categories: `_rules`, `decisions`, `procedures`, `gotchas`, `concepts`.<br/>
[5] summaries of selected wiki pages in special folders (`_rules/`, `decisions/`, `procedures/`, `gotchas/`) on each project.<br/>
[6] First review 2 minutes after server startup, then 30 seconds after a session ends or hourly if no session ends.<br/>
[7] With *profile learning* enabled.<br/>
[8] The *profile* contains preferences shared across projects. Global memories outside `profile/` are not preferences.<br/>
[9] categories: `stack`, `architecture`, `workflow`, `testing`, `tools`, `style`, `habits`.<br/>
[10] via `memory_write_page` MCP tool.<br/>
[11] in chat, in natural language.<br/>
[12] categories: `_rules`, `decisions`, `procedures`, `gotchas`, `concepts` or a custom folder like `notes`.

## Consolidation

Transform recorded events into structured knowledge or summaries.

| Component | [Default frequency](https://github.com/akitaonrails/ai-memory/blob/v3.4.5/docs/ARCHITECTURE.md) |
| --- | --- |
| Detailed consolidation | On context compaction |
| Duplicate consolidation | Daily |
| Dreaming | Hourly when idle |

## Retrieval

ai-memory adds a session-start hook that inserts a *start-up summary* into the agent’s context. It's a short list of preferences. *Memories* that are not in this short list are still available, but the agent has to look them up.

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