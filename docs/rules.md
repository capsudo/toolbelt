# Syntax rules

## location and organization

[rules/](../rules/) contains syntax rules: how to write code, comments, documentation and chat replies. Use [rule-template.md](../rules/rule-template.md) for new rules. Keep active rules directly in `rules/`. The template and subfolders such as `rules/WIP/` are not included in `AGENTS.md`.

### delivery

The [toolbelt-rules Home Manager module](../rules/module.nix) packages `@intellectronica/ruler` offline from [rules/ruler-lock.json](../rules/ruler-lock.json). During the build, the module copies the top-level Markdown files from `rules/`, `instructions/shared/` and `instructions/<setup>/` into one `ruler/` directory in the store. The [model delegation instructions](../pi/models-delegation-instructions.md) are passed to the rules module when `programs.toolbelt-pi.modelDelegationInstructions` is enabled. The source directories stay separate.

During activation, the module points `XDG_CONFIG_HOME` at the store directory containing that `ruler/` copy and runs `ruler apply`. This writes `AGENTS.md` in the configured target directory with the full rules and the selected instructions. No source `AGENTS.md` or rule summaries are needed.

> This is a hack: `ruler apply` normally works within a project folder, applying rules in its `.ruler/` dir to the project's `AGENTS.md`, only using the global `$XDG_CONFIG_HOME/ruler/` directory as a fallback when the project has no `.ruler/` directory. Toolbelt uses it the other way around:
> 1. rules from `rules/` are copied into the store, then Ruler reads that copy from `$XDG_CONFIG_HOME/ruler/` inside the derivation
> 2. rules are applied to the global `AGENTS.md` by pointing `--project-root` at pi global directory.

### use without the Pi module

If you already import `inputs.toolbelt.pi`, no extra import is needed: the Pi module enables rules and uses `piDir` as the target. To generate `AGENTS.md` without changing Pi settings or installing Pi plugins, import only the rules module in your Home Manager configuration:

```nix
imports = [ inputs.toolbelt.rules ];

programs.toolbelt-rules = {
  enable = true;
  setup = "local";
  targetDir = "${config.home.homeDirectory}/.pi/agent";
};
```

Use `setup = "cloud";` to include the cloud instructions. `targetDir` must be absolute; set it to the directory where you want `AGENTS.md`.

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

> During testing ai-memory saved rules where not enough to guiderail LLM output, therefore it was decided to append the full rules to `AGENTS.md`.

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
