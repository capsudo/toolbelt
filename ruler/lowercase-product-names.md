## Write common product names in lowercase

### Description

Write commonly used product and tool names in lowercase (e.g. `pi`, `github`, `codex`). Keep uppercase for:
- Brands and companies (`Apple`, `Microsoft`, `Vercel`, `Google`, `Anthropic`).
- Acronyms and acronym letters with meaning (`AWS`, `CLI`, `API`, `VS` in `VS Code`).
- Single-letter names (`T3`, not `t3`).

### Importance

Low

### Applicability

Documentation, comments, chat

### Level

Word.

### Reason

Unnecessary title-casing on everyday tool and product names adds visual noise. Keeping capitals only for companies, acronyms, and single-letter names stays easier to scan.

### Examples

| Bad | Good |
| --- | --- |
| Push the branch to GitHub and run Pi with Codex. | Push the branch to github and run pi with codex. |
| Run t3 on aws with vs code. | Run T3 on AWS with VS Code. |
| Configure vercel and google routes. | Configure Vercel and Google routes. |
