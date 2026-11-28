# Description

Keep short labels together with `&nbsp;`, especially in the first column.

# Importance

Low

# Applicability

Documentation, chat

# Level

Table

# Reason

The words joined by a nonbreaking space stay together. Longer text in the same row can still wrap.

# Examples

## Bad

| Setting | Configuration |
|---|---|
| Codemode | Enabled alongside existing tools. |
| MCP adapter | Use `pi-mcp-adapter`, not built-in MCP; no automatic sign-in or approval of model calls requested by servers. |
| Permission system | Default policy is `ask`, using the `auto-review` authorizer. |
| Automatic review | Review `ask` requests first; ask the user when the reviewer cannot decide. |
| Reviewer defaults | Preset `codex`, provider `openai`, model `gpt-6.1-sol`. The main coding model is unchanged. |
| Project trust | Local: no trust paths, project need to be trusted manually. Cloud: Trust projects under `/data/home/code`. |

## Good

| Setting | Configuration |
|---|---|
| Codemode | Enabled alongside existing tools. |
| MCP&nbsp;adapter | Use `pi-mcp-adapter`, not built-in MCP; no automatic sign-in or approval of model calls requested by servers. |
| Permission&nbsp;system | Default policy is `ask`, using the `auto-review` authorizer. |
| Automatic&nbsp;review | Review `ask` requests first; ask the user when the reviewer cannot decide. |
| Reviewer&nbsp;defaults | Preset `codex`, provider `openai`, model `gpt-6.1-sol`. The main coding model is unchanged. |
| Project&nbsp;trust | Local: no trust paths, project need to be trusted manually. Cloud: Trust projects under `/data/home/code`. |