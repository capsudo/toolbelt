# Shared Memory

System serving/receiving *memories* to/from clients.

## Current setup

| Component | Description | Enabled | LLM<sup>[a]</sup> |
| --- | --- | :---: | --- |
| **[Storage](#storage)** | Database + files server to save agent memories and <ins>session history</ins>. | ✅<sup>[b]</sup> | No |
| **Activity capture** | | | |
| Event logging | Automatic recording of <ins>session history</ins> and hook events<sup>[1]</sup> | ✅<sup>[b]</sup> | No |
| <ins>Session summaries</ins> | One [summary per session](#consolidation), generated from logged events<sup>[2]</sup> | ✅<sup>[c]</sup> | GPT‑6.3&nbsp;Astra<sup>[d]</sup> |
| **[Knowledge capture](#knowledge-capture)** | | | |
| Manual recording | Saving information on explicit request | ✅<sup>[b]</sup> | No |
| Session review | Learning from previous work on a project<sup>[3]</sup> | ✅<sup>[e]</sup> | GPT‑6.3&nbsp;Astra<sup>[f]</sup> |
| Preference detection | Identifying personal habits and conventions across projects<sup>[4]</sup> | ✅<sup>[g]</sup> | GPT‑6.3&nbsp;Astra<sup>[h]</sup> |
| **[Consolidation](#consolidation)** | | | |
| Multi-page consolidation | Extraction of decisions, concepts and pitfalls from <ins>session history</ins> | On request | GPT‑6.3&nbsp;Astra<sup>[d]</sup> |
| Duplicate consolidation | Merging of near-duplicate session pages<sup>[5]</sup> | ❌<sup>[i]</sup> | No |
| Dreaming | Synthesis of similar, rarely used pages into a single summary<sup>[5]</sup> | ❌<sup>[i]</sup> | Not set up |
| **Cleanup**<sup>[6]</sup> | | | |
| Memory decay | Removal of session pages with a retention score below the threshold<sup>[7]</sup> | ✅<sup>[b]</sup> | No |
| Permanent deletion | Deletion of page history after removal by decay<sup>[8]</sup> | ✅<sup>[b]</sup> | No |
| Expiration | Deletion of pages past their expiration date<sup>[9]</sup> | ✅<sup>[b]</sup> | No |
| Raw events | Deletion of old session events if the <ins>session summary</ins> still exists | ✅<sup>[j]</sup> | No |
| Log file | Deletion of old monthly <ins>hook logs</ins><sup>[10]</sup> | ✅<sup>[k]</sup> | No |

<table width="100%">
<tr>
<td width="40%" valign="top" align="left">

[1] Event logging requires [hooks on the client](../ai-memory/runtime.mjs#L249-L253).<br/>
[2] Consolidation at session end.<br/>
[3] Admin approval required for each proposal in the ai-memory web UI (`/web/pending`).<br/>
[4] If the LLM is unavailable, <ins>preferences</ins> are identified and merged using predefined rules.<br/>
[5] Similarity is measured using page embeddings.<br/>
[6] All cleanup tasks run daily.<br/>
[7] Pinned pages are exempt from decay. Retention threshold: `0.20`. Decay rate: `0.02` per day.<br/>
[8] Page history is deleted from SQLite 180 days after removal by decay.<br/>
[9] An explicit `expires_at` date applies even to pinned pages.<br/>
[10] One file per month: `log-YYYY-MM.md`.

</td>
<td width="60%" valign="top" align="left">

[a] `No` = no generative model needed. `Not set up` = no model configured for this feature.<br/>
[b] Enabled by default.<br/>
[c] Enabled by [`CONSOLIDATE_ON_SESSION_END`](../ai-memory/Dockerfile#L73).<br/>
[d] [`LLM__CONSOLIDATION__PROVIDER`](../ai-memory/Dockerfile#L74) + [`LLM__CONSOLIDATION__MODEL`](../ai-memory/Dockerfile#L75).<br/>
[e] Enabled by [`AUTO_IMPROVE__SCHEDULER__ENABLED`](../ai-memory/Dockerfile#L77); manual approval via [`AUTO_IMPROVE__REQUIRE_APPROVAL`](../ai-memory/Dockerfile#L76).<br/>
[f] [`LLM__AUTO_IMPROVE__PROVIDER`](../ai-memory/Dockerfile#L78) + [`LLM__AUTO_IMPROVE__MODEL`](../ai-memory/Dockerfile#L79).<br/>
[g] Enabled by [`PROFILE__ENABLED`](../ai-memory/Dockerfile#L80).<br/>
[h] [`PROFILE__LLM`](../ai-memory/Dockerfile#L84) + [`LLM__PROFILE__PROVIDER`](../ai-memory/Dockerfile#L85) + [`LLM__PROFILE__MODEL`](../ai-memory/Dockerfile#L86).<br/>
[i] Disabled by [`EMBEDDING_PROVIDER=none`](../ai-memory/Dockerfile#L89).<br/>
[j] Retention: 60 days ([`DECAY__OBSERVATION_RETENTION_DAYS`](../ai-memory/Dockerfile#L87)).<br/>
[k] Retention: 3 full months ([`DECAY__LEDGER_RETENTION_MONTHS`](../ai-memory/Dockerfile#L88)).

</td>
</tr>
</table>

## Storage

Data (on ai-memory server) is stored in **Markdown files** and in the **SQLite** database<sup>[1]</sup> tables.<br/>
The *scope* determines where the data applies: one project (**project**), all projects for one user (**profile**), or all projects for all users (**global**).

| Name | Description | Location<sup>[2]</sup> |
| --- | --- | --- |
| <ins>Search index</ins> | [full-text index of Markdown file titles, contents and paths.](# "Example:&#10;A search for “nginx” matches the Markdown file decisions/api-server-port.md.") | table<sup>[1]</sup> `pages_fts` |
| **Knowledge** | *Explicitly selected / inferred information<sup>[3]</sup>* | |
| <ins>Project knowledge</ins> | [Decisions, procedures, technical constraints and known pitfalls specific to a project](# "Example:&#10;The API server listens on port 8080. Set the nginx upstream to 127.0.0.1:8080 to avoid 502 errors.") | <code><strong>&lt;project&gt;</strong>/&lt;category&gt;/&lt;name&gt;.md</code> |
| <ins>Global knowledge</ins> | [Knowledge shared across all projects and users](# "Example:&#10;All our production servers run Ubuntu 26.04.") | <code><strong>_global</strong>/&lt;category&gt;/&lt;name&gt;.md</code> |
| <ins>Preferences</ins><sup>[4]</sup> | [Personal habits, conventions and technical choices across projects](# "Example:&#10;I prefer declarative server configuration.") | <code><strong>_profile.&lt;user-id&gt;</strong>/profile/&lt;category&gt;/&lt;name&gt;.md</code> |
| **Activity** | *Raw or derived data from recorded events* | |
| <ins>Session summaries</ins><sup>[5]</sup> | [Summary<sup>[6]</sup> from session metadata<sup>[7]</sup>, user prompts, tool call counts, failure details...](# "Example:&#10;Investigated a 502 error on the staging server. nginx was forwarding requests to port 8000 instead of 8080. Updated the upstream, reloaded nginx and verified that /health returned 200.")| <code><strong>&lt;project&gt;</strong>/sessions/&lt;session-id&gt;.md</code> |
| <ins>Hook logs</ins> | [Hook events](# "Example:&#10;10:00 session-start&#10;10:01 user-prompt&#10;10:02 pre-tool-use — check listening ports&#10;10:02 post-tool-use — check listening ports&#10;10:08 session-end") | <code><strong>&lt;project&gt;</strong>/log-YYYY-MM.md</code> |
| <ins>Session history</ins> | [prompts, tool calls and result excerpts<sup>[8]</sup>.](# "Example:&#10;Prompt: Why is the staging server returning 502?&#10;Tool call: ss -ltn&#10;Result excerpt: LISTEN 0 128 127.0.0.1:8080 0.0.0.0:*") | table<sup>[1]</sup> `observations` (scope = **project**) |


> The distinction between **Knowledge** and **Activity** is whether the information has undergone *semantic selection*.

[1] `/data/ai-memory/db/memory.sqlite`.<br/>
[2] Logical paths, not actual filesystem paths.<br/>
[3] intended for future use.<br/>
[4] <ins>Preferences</ins> are shared across projects for the same user, not across users.<br/>
[5] Derived.<br/>
[6] LLM written.<br/>
[7] ID, timestamps, observation count.<br/>
[8] grouped by session ID, separate from the <ins>session summaries</ins>.


## Knowledge capture

![Manual recording can save project knowledge, global knowledge or preferences. Session review requires admin approval for project knowledge. Detected preferences are saved automatically.](../diagrams/memory-learning.svg)

| Recording&nbsp;mechanism | Source | Process | Possible&nbsp;output | Destination |
| --- | --- | --- | --- | --- |
| Session review | Completed conversations  | Hourly LLM review<sup>[2]</sup> + validation <sup>[3]</sup>| <ins>Project knowledge</ins> | <code><strong>&lt;project&gt;</strong>/&lt;category&gt;/&lt;name&gt;.md</code><sup>[4]</sup> |
| Preference detection | Messages and selected Markdown files<sup>[5]</sup> | Periodic<sup>[6]</sup> LLM review<sup>[7]</sup> | <ins>Preferences</ins><sup>[8]</sup> | <code><strong>_profile.&lt;user-id&gt;</strong>/profile/&lt;category&gt;/&lt;name&gt;.md</code><sup>[9]</sup> |
| Manual recording<sup>[10]</sup> | Messages | Explicit request<sup>[11]</sup> | <ins>Project&nbsp;knowledge</ins> | <code><strong>&lt;project&gt;</strong>/&lt;category&gt;/&lt;name&gt;.md</code><sup>[12]</sup> |
| | | | <ins>Global&nbsp;knowledge</ins> | <code><strong>_global</strong>/&lt;category&gt;/&lt;name&gt;.md</code><sup>[12]</sup> |
| | | | <ins>Preferences</ins><sup>[8]</sup> | <code><strong>_profile.&lt;user-id&gt;</strong>/profile/&lt;category&gt;/&lt;name&gt;.md</code><sup>[9]</sup> |

> Preference detection is a mechanism for acquiring <ins>preferences</ins>, but not all <ins>preferences</ins> are automatically detected.

### Management - Memories vs Rules

None of these memories are automatically added to `AGENTS.md`. Even a page under `_rules/` is a project memory, not an approved [Ruler rule](rules.md#format).

To review automatically learned <ins>preferences</ins>, ask the coding agent:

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
| **Project only** | Save it in the originating project **only if it should apply to future work there**. A correction for one task needs no permanent rule. |
| **Reject** | Forget the generated entry. Don’t copy it anywhere. |
| **Unclear** | Leave it untouched and record the question. |
| **Valid, but outside coding or writing** | Keep it in its current category. Don’t move an architecture or workflow preference into `syntax/` just because it was reviewed. |

4. Remove duplicates last.

For a promoted, merged, or project-only rule, open the destination and verify it first. Then run `ai-memory profile forget <original-path>` on the generated entry.
````

[1] Recurring means expressed in at least 2 projects ([`MIN_PROJECTS`](../ai-memory/Dockerfile)). Explicitly cross-project <ins>preferences</ins> qualify even in 1 project.<br/>
[2] At most one conversation per project per review, and only if it ended at least 10 minutes earlier.<br/>
[3] After admin approval in Web UI.<br/>
[4] categories: `_rules`, `decisions`, `procedures`, `gotchas`, `concepts`.<br/>
[5] Summary or first line of prose from selected Markdown files under `_rules/`, `decisions/`, `procedures/` and `gotchas/` in each project.<br/>
[6] First review 2 minutes after server startup, then 30 seconds after a session ends or hourly if no session ends.<br/>
[7] With *profile learning* enabled.<br/>
[8] The *profile* contains <ins>preferences</ins> shared across projects. Global memories outside `profile/` are not <ins>preferences</ins>.<br/>
[9] categories: `stack`, `architecture`, `workflow`, `testing`, `tools`, `style`, `habits`.<br/>
[10] via `memory_write_page` MCP tool.<br/>
[11] in chat, in natural language.<br/>
[12] categories: `_rules`, `decisions`, `procedures`, `gotchas`, `concepts` or a custom folder like `notes`.

## Consolidation

Transform recorded events into structured knowledge or summaries.

| Component | Description | [Frequency](https://github.com/akitaonrails/ai-memory/blob/v3.4.5/docs/ARCHITECTURE.md) |
| --- | --- | --- |
| Single-page consolidation | Improved LLM-written <ins>session summary</ins> instead of the default list of prompts, tool call counts and failures | On context compaction and session end |
| Multi-page consolidation | <ins>Session summary</ins> plus separate knowledge pages for decisions, concepts and pitfalls | On request (`memory_consolidate` with `multi_page=true`) |
| Duplicate consolidation | Merging of near-duplicate session pages | Daily |
| Dreaming | Synthesis of similar, rarely used pages into a single summary | Hourly when idle |

## Retrieval

ai-memory adds a session-start hook that inserts a *start-up summary* into the agent’s context. It's a short list of <ins>preferences</ins>. *Memories* that are not in this short list are still available, but the agent has to look them up.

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