# Linter

# Setup

No linter is setup yet.

## Investigations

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