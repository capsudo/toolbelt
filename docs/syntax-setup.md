# Syntax setup

Setup to guiderail agent output when writing code, comments and documentation to make it human-readable.

## TLDR;

- rules: one Markdown file per syntax rule in [ruler/](../ruler/). [ruler](https://github.com/intellectronica/ruler) combines the full rules and the selected instructions into the global `AGENTS.md` during Home Manager activation.
- linter: none yet.
- LLM: Neon 4

## Rules

### location and organization

[ruler/](../ruler/) contains syntax rules: how to write code, comments, documentation and chat replies. Use [rule-template.md](../ruler/rule-template.md) for new rules. Keep active rules directly in `ruler/`. The template and subfolders such as `ruler/WIP/` are not included in `AGENTS.md`.

[instructions/](../instructions/) contains instructions on what to do:

- [shared/](../instructions/shared/): included on both setups, including [when to apply the syntax rules](../instructions/shared/syntax-rules.md) and [model selection and delegation](../instructions/shared/models-delegation.md).
- [local/](../instructions/local/): included only when `setup = "local"`.
- [cloud/](../instructions/cloud/): included only when `setup = "cloud"`.

### delivery

The [toolbelt-pi Home Manager module](../pi/module.nix) packages `@intellectronica/ruler` offline from [pi/ruler-lock.json](../pi/ruler-lock.json). During the build, the module copies the top-level Markdown files from `ruler/`, `instructions/shared/` and `instructions/<setup>/` into one `ruler/` directory in the store. The source directories stay separate.

During activation, the module points `XDG_CONFIG_HOME` at the store directory containing that `ruler/` copy and runs `ruler apply`. This writes `<piDir>/AGENTS.md` with the full rules and the selected instructions. No source `AGENTS.md` or rule summaries are needed.

> This is a hack: `ruler apply` normally works within a project folder, applying rules in its `.ruler/` dir to the project's `AGENTS.md`, only using the global `~/ruler/` dir as a fallback when the project has no `.ruler/` directory. Toolbelt uses it the other way around:
> 1. rules are supplied from this repo but from `ruler/` not `.ruler/` by telling ruler the home dir = path/to/toolbelt/repo
> 2. rules are applied to the global `AGENTS.md` by pointing `--project-root` at pi global directory.

### format

Each rule starts with a level-2 title heading (`## <Title>`) and level-3 subsections so the concatenated `AGENTS.md` keeps clear boundaries:

**Description**<br/>
**Importance**: Low, Medium, High<br/>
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

## Linters

Unlike rules, linters are deterministic: each check either passes or fails.

### Prose linters

Used to check spelling, wording, and layout in comments and documentation.

| Tool | Applicability | Rule&nbsp;set | Type | Rule&nbsp;format |
| --- | --- | --- | --- | --- |
| [vale.sh](https://vale.sh/) | Comments&nbsp;+&nbsp;docs | [Packs&nbsp;+&nbsp;custom](# "Install style packs (Microsoft, Google, etc.) or write custom YAML rules.") | Wording<sup>[1]</sup> | YAML |
| [textlint](https://github.com/textlint/textlint) | Prose&nbsp;+&nbsp;Markdown | [Packs&nbsp;+&nbsp;custom](# "Install npm rule packages or write custom JavaScript rules.") | Wording<sup>[1]</sup>,&nbsp;Formatting<sup>[2]</sup> | JS |
| [proselint](https://github.com/amperser/proselint) | English&nbsp;prose | Built‑in&nbsp;only | Editorial&nbsp;style<sup>[3]</sup> | Python |
| [rumdl](https://github.com/rvben/rumdl) | Markdown | Built‑in&nbsp;only | Layout<sup>[4]</sup>,&nbsp;Formatting<sup>[2]</sup> | Rust |

[1] **Wording**: word choice, phrasing, and terminology (e.g. "write *use*, not *utilize*").<br/>
[2] **Formatting**: Markdown syntax and spacing rules (e.g. "use `&nbsp;` in table headers").<br/>
[3] **Editorial style**: clichés, redundancy, and wordiness in English prose (e.g. "avoid *very unique*").<br/>
[4] **Layout**: Document structure such as heading order, lists, and tables (e.g. "no skipped headings `h1` → `h3`").

### Code linters

Used to enforce code structure, conventions, and error checks.

| Tool | Applicability | Rule&nbsp;set | Type | Rule&nbsp;format |
| --- | --- | --- | --- | --- |
| [semgrep](https://semgrep.dev/) | Multi‑language&nbsp;+&nbsp;text | [Packs&nbsp;+&nbsp;custom](# "Load rulesets from semgrep registry or write custom YAML rules.") | Patterns<sup>[1]</sup> | YAML |
| [ast-grep](https://ast-grep.github.io/) | Multi‑language | No&nbsp;built‑in&nbsp;(custom) | Structure<sup>[2]</sup> | YAML |
| [ESLint](https://eslint.org/) | JS&nbsp;+&nbsp;TS | [Built‑in&nbsp;+&nbsp;custom](# "Core rules bundled; extendable with npm plugins and custom JS rules.") | Style<sup>[3]</sup>,&nbsp;Bugs<sup>[4]</sup> | JS |
| [ruff](https://docs.astral.sh/ruff/) | Python | Built‑in&nbsp;only | Style<sup>[3]</sup>,&nbsp;Bugs<sup>[4]</sup>,&nbsp;Formatter<sup>[5]</sup> | Rust |
| [shellcheck](https://www.shellcheck.net/) | Bash&nbsp;+&nbsp;sh | Built‑in&nbsp;only | Bugs<sup>[4]</sup> | Haskell |
| [clippy](https://doc.rust-lang.org/clippy/) | Rust | Built‑in&nbsp;only | Idioms<sup>[6]</sup>,&nbsp;Bugs<sup>[4]</sup> | Rust |

[1] **Patterns**: specific code snippets, banned calls, or fixed text (e.g. "flag `eval($X)` or banned text").<br/>
[2] **Structure**: code shape and control flow, such as blocks and branches (e.g. "require `else` after `if { return }`").<br/>
[3] **Style**: coding conventions beyond visual layout (e.g. "require `{ }` around `if`/`else`, `const` over `let`").<br/>
[4] **Bugs**: broken logic, unsafe constructs or likely runtime errors (e.g. "quote `"$var"`, not `$var`").<br/>
[5] **Formatter**: changes indentation, line wrapping, spacing, etc. without changing the logic (e.g. "no trailing commas").<br/>
[6] **Idioms**: code with a cleaner or more conventional alternative (e.g. "use `.is_empty()`, not `.len() == 0`").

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

## LLM

Some LLM are better than others to output human-readable and straightforward text.

At time of writing<sup>[[1]](#note-1)</sup> : **Neon 4** > Opus 5.5 > GPT Sol 6.2.

> This goes for answers in chat but not so much for writing comments and documentation, which is gibberish not matter the model if not guiderailed.

LLMs also also have different context window size. A larger context window allows to stuff more rules in AGENTS.md, allowing to guiderail its output without scarifying too much power.

| Model | Maximum context window<sup>[[2]](#note-2)</sup> | API price |
| --- | --- | --- |
| GPT\-6\.2 Sol | 272k | $2/$10 |
| **Gemini 4 Neon** | **1m** | $3/$15 |
| **Claude Opus 5\.5** | **1m** | $4/$20 |
| Kimi K3\.1 Pro | 262k | $2/$10 |

<a id="note-1"></a>[1] According to my own vibe testing.<br/>
<a id="note-2"></a>[2] Context windows before pricing cutoff.