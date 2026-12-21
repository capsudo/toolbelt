# Syntax rules

Guiderail agent chat and code output (comments and documentation) to make it human-readable.

## Location and organization

[rules/](../rules/) contains syntax rules: how to write code, comments, documentation and chat replies.<br/>
Use [rule-template.md](../rules/rule-template.md) for new rules.

> Keep active rules directly in `rules/` because only top-level Markdown files<sup>[1]</sup> are indexed in `AGENTS.md`<sup>[2]</sup>.


[1] excluding [rule-template.md](../rules/rule-template.md).<br/>
[2] subfolders such as `rules/WIP/` are not indexed.

## Delivery

Full rules are available in `~/.config/toolbelt/rules/<ID>.md`.
All rule sections except **Examples** are included in `AGENTS.md` as a table, the *rule index*:

### Rule index

```markdown
## Syntax rules

Apply all relevant rules to chat replies, code, comments and documentation. Before writing, read the examples for each applicable rule in `~/${rulesDir}/<ID>.md`.

Importance: C/H/M/L = critical/high/medium/low.


ID|Title|Description|Importance|Applicability|Level|Reason
---|---|---|---|---|---|---
```

> defined in [rules/module.nix](../rules/module.nix).

### ruler

The [Ruler Home Manager module](../ruler/module.nix) packages `@intellectronica/ruler` offline from [ruler-lock.json](../ruler/ruler-lock.json).<br/>
During the build, it copies the Markdown files supplied by enabled modules<sup>[1]</sup> into one `ruler/` directory in the store.

During HM activation, the module points `XDG_CONFIG_HOME` at the store directory containing that `ruler/` copy and runs `ruler apply` once per agent directory.<br/>
That writes `AGENTS.md` to `~/.pi/agent/AGENTS.md`<sup>[2]</sup>, `~/.codex/AGENTS.md`, `~/.gemini/AGENTS.md` and `<t3StateDir>/.../AGENTS.md`<sup>[3]</sup>.

> This is a workaround: `ruler apply` normally writes a project’s `AGENTS.md` from its `.ruler/` directory, using `$XDG_CONFIG_HOME/ruler/` as a fallback. Toolbelt puts its input files in that fallback directory and points `--project-root` at the output/agent directory.

[1] independent modules ([syntax rules](../rules/module.nix), [instructions](../instructions/module.nix) and [pi](../pi/module.nix) — its [delegation instructions](harness.md#delegation-instructions)).<br/>
[2] this can be overridden by `toolbelt-ruler.piDir` (which defaults to `~/.pi/agent`).<br/>
[3] if `programs.toolbelt-agy.t3StateDir` is set, because T3 uses a separate `GEMINI_HOME` directory for agy instead of the default `~/.gemini/`. Therefore, `AGENTS.md` needs to be generated in both directories if using T3.

## Enable

Import and enable `toolbelt.rules` in HM configuration:

```nix
imports = [ inputs.toolbelt.rules ];
programs.toolbelt-rules.enable = true;
```

This uses the [ruler module](../ruler/module.nix) to add the [rule index](#rule-index) to `AGENTS.md`.

> For pi, set `programs.toolbelt-ruler.piDir` to pi directory if it's not the default `~/.pi/agent`.

## Format

Each rule starts with a level-2 title heading (`## <Title>`) and level-3 subsections:

**Description**<br/>
**Importance**: Low, Medium, High, Critical<br/>
**Applicability**: Documentation, Chat, Code, JS code, Comments...<br/>
**Level**: Sentence, Paragraph, Section, Document...<br/>
**Reason**<br/>
**Examples** (Bad/Good)<br/>

<details>
<summary>click to show an example rule</summary>

````markdown
## Avoid something as the subject, performing an action. Use the passive voice instead

### Description

Don’t describe *something* as performing an action. Use past tense instead.

### Importance

Medium

### Applicability

Documentation, Comments, Chat

### Level

Sentence

### Reason

It's hard to read since no one speaks like that, it feels weird.

### Examples

| Bad | Good |
| --- | --- |
| "script triggers an image pull from docker hub" | "image is pulled from docker hub when ..." |
| "Startup verifies authenticated service reachability access with a `/api/me` check" | "service reachability is verified at startup by checking authenticated API access with `/api/me` call" |
| "Failure closes connection and exits nonzero with a sanitized diagnostic" | "On failure connection is closed and pi-phone-acp exits." |
````

</details>

## Investigations

### Rules frameworks

| Feature | [ai-memory](https://github.com/akitaonrails/ai-memory/blob/main/docs/cross-project-profile.md) | [Traits](https://github.com/crosshatch/traits) | [Packmind](https://docs.packmind.com/concepts/standards-management) | [Ruler](https://github.com/intellectronica/ruler) |
| --- | --- | --- | --- | --- |
| Rule&nbsp;capture&nbsp;from&nbsp;chat | [✅ [i]](# "Ask in natural language, specify scope: project or global. rule is created/saved by the agent calling `memory_write_page`") | [✅ [i]](# "Ask in natural language, agent proposes a reusable rule, approve.") | [✅ [i]](# "Ask agent to add or update a rule with `/packmind-update-playbook`.") | ❌ |
| Automatic&nbsp;rule&nbsp;capture | [✅ [i]](# "ai-memory server periodically scans prompts and selected project pages for preferences and automatically save it as a rule. profile learning needs to be enabled.") | [✅ [i]](# "agent proposes a reusable rule (without being asked). requires approval to be saved.") | Not documented | ❌ |
| Rules&nbsp;storage | [Wiki](# "rules are stored in ai-memory's wiki which is basically markdown files organized by projects, hosted on the server. `profile` is the &quot;project&quot; used for cross-project/global things.") | [Repo files](# "Each rule is a Markdown file in `&lt;repo&gt;/.agents/traits/`. No global rules.") | [Web app](# "rules are written and edited in web UI, saved in Packmind's database.") | [Markdown files](# "Either in repo `.ruler/` or global `~/.config/ruler/` (fallback).") |
| Delivery&nbsp;to&nbsp;the&nbsp;agent | [Startup summary](# "agent gets a short list of preferences on session start (a session-start hook inserts it into the agent’s context.) Rules that are not in this short list are still available, but the agent has to look them up.") | [Reads&nbsp;rule&nbsp;files](# "instructions (in the bundled SKILL.md) tell agent to read rules relevant to its task and to check its edits against them.") | [Repo&nbsp;instructions&nbsp;files](# "In each repo, `packmind install` copies the selected rules  into the repo `AGENTS.md` (or equivalent).") | [Agent&nbsp;instructions&nbsp;file](# "`ruler apply` combine the rules and write them into the instructions file used by each selected agent.") |
| Checks [[i]](# "Check the output (code/documentation) produced by the LLM against the rules.") | ❌ | [✅ [i]](# "agent calls `check_traits` onto selected files. It uses an LLM to produce a report listing things that need to be fixed. By default only TS files are automatically checked.") | [Enterprise only](https://docs.packmind.com/linter/linter "Give Packmind examples of allowed and disallowed code for each supported language. If it can generate a checker for that rule, its linter can flag violations.") | ❌ |
| Rules&nbsp;organization | [Scope&nbsp;and&nbsp;category](# "Rules are scoped to a project or to profile (global). Rules learned automatically are stored in ai-memory’s profile  under categories.") | [Flat&nbsp;structure](# "One .md file per rule: what it applies to, what to do, and why. It can include exceptions and examples.") | [Groups and packages](# "Rules are grouped by categories (called *standard*), such as &quot;Documentation&quot;. A *package* selects which categories to install together.") | [Flexible](# "Rules can be organized in any way. nesting rules in `.ruler/` subfolders is possible.") |

Testing showed that saving rules to ai-memory was not enough to guiderail LLM output, therefore it was decided to include the **[rule index](#rule-index) directly in `AGENTS.md`**.

> Append the full rules (to `AGENTS.md`) would exceeded the [agy 24 KB limit](https://antigravity.google/docs/rules/#size-limits-and-token-budgets) and testing showed it did not improve adherence to the rules.

## References/guidelines

### Documentation methodology

how to write/organize good doc. can point the coding agent at it

- [Diátaxis](https://diataxis.fr/)
- [Divio Documentation System](https://docs.divio.com/documentation-system/)

### Style guide

- [Microsoft’s Writing Style Guide](https://github.com/MicrosoftDocs/microsoft-style-guide/tree/main/styleguide/)([online version](https://learn.microsoft.com/en-us/style-guide/word-choice/use-simple-words-concise-sentences)). implemented in [Vale](https://github.com/vale-cli/Microsoft).

### Papers

- [Purdue OWL: Revising for Cohesion](https://owl.purdue.edu/owl/general_writing/the_writing_process/proofreading/revising_for_cohesion.html)
- [Gopen & Swan: The Science of Scientific Writing](https://www.gatsby.ucl.ac.uk/~pel/misc/gopen_swan.pdf),

### Books

- [Style: Lessons in Clarity and Grace](https://www.pearson.com/en-us/subject-catalog/p/style-lessons-in-clarity-and-grace/P200000008731/9780134080413),
especially **Concision** and **Cohesion and Coherence**.
	> *cohesion* is how one sentence leads into the next, while *coherence* is whether the passage as a whole makes one point. A list of individually clear sentences can still have neither.
