## One line table rows

### Description

Keep short labels together using `&nbsp;` for spaces and the non-breaking hyphen `‑` (U+2011) for hyphens, especially in narrow columns.

### Importance

Low

### Applicability

Documentation, chat

### Level

Table

### Reason

Browsers break table cells at both spaces and regular hyphens. Using `&nbsp;` and `‑` (U+2011) keeps short labels on one line while longer text in the same row can still wrap.

### Examples

#### Spaces in short labels

##### Bad

| Setting | Configuration |
|---|---|
| Codemode | Enabled alongside existing tools. |
| MCP adapter | Use `pi-mcp-adapter`, not built-in MCP; no automatic sign-in or approval of model calls requested by servers. |
| Permission system | Default policy is `ask`, using the `auto-review` authorizer. |
| Automatic review | Review `ask` requests first; ask the user when the reviewer cannot decide. |
| Reviewer defaults | Preset `codex`, provider `openai`, model `gpt-6.1-sol`. The main coding model is unchanged. |
| Project trust | Workstation: no trust paths, project need to be trusted manually. Worker: Trust projects under `/data/home/code`. |

##### Good

| Setting | Configuration |
|---|---|
| Codemode | Enabled alongside existing tools. |
| MCP&nbsp;adapter | Use `pi-mcp-adapter`, not built-in MCP; no automatic sign-in or approval of model calls requested by servers. |
| Permission&nbsp;system | Default policy is `ask`, using the `auto-review` authorizer. |
| Automatic&nbsp;review | Review `ask` requests first; ask the user when the reviewer cannot decide. |
| Reviewer&nbsp;defaults | Preset `codex`, provider `openai`, model `gpt-6.1-sol`. The main coding model is unchanged. |
| Project&nbsp;trust | Workstation: no trust paths, project need to be trusted manually. Worker: Trust projects under `/data/home/code`. |

#### Hyphenated labels

##### Bad

| Tool | Applicability | Rule&nbsp;set |
| --- | --- | --- |
| semgrep | Multi-language&nbsp;+&nbsp;text | Packs&nbsp;+&nbsp;custom |
| ruff | Python | Built-in&nbsp;only |

##### Good

| Tool | Applicability | Rule&nbsp;set |
| --- | --- | --- |
| semgrep | Multi‑language&nbsp;+&nbsp;text | Packs&nbsp;+&nbsp;custom |
| ruff | Python | Built‑in&nbsp;only |

> Uses the non-breaking hyphen `‑` (U+2011) in `Multi‑language` and `Built‑in` so hyphenated labels stay on one line.
