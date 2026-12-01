# Shared Memory

Server with database serving/receiving *memories* to/from clients.

## Storage

All *memories* are stored in markdown files as wiki pages on the server.

Cross-project preferences are stored in a shared *profile* while project-specific knowledge, decisions and procedures are stored by *project*. 

## Recording

Ask in natural language, specify scope: project or global. *memory* is created/saved by the agent calling `memory_write_page`.

## Retrieval

ai-memory adds a session-start hook that inserts a *start-up summary* into the agent’s context. It's a short list of preferences. *Memories* that are not in this short list are still available, but the agent has to look them up.

## Automatic recording

ai-memory server periodically scans prompts and wiki pages in special folders (`_rules/`, `procedures/`, `decisions/`, and `gotchas/`) on each project for global preferences that it automatically records as a rule in *profile* as `profile/<category>/<rule-name>.md`, for example under `profile/style/` or `profile/architecture/`.

> *profile learning* needs to be enabled in ai-memory settings.

### rules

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
## Enable

TODO

## Investigations

TODO