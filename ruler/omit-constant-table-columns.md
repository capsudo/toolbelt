## Omit constant table columns

### Description

Omit a table column when every row has the same value. State the shared value once in the text around the table instead.

### Importance

Medium

### Applicability

Documentation, chat

### Level

Table.

### Reason

A column that repeats the same value on every row adds width, forces other columns to wrap, and carries no row-level distinction.

### Examples

#### Bad

| Slug | Model | Provider&nbsp;Only | Region |
| --- | --- | --- | --- |
| `toolbelt-neon` | `google/gemini-4-neon` | `vertex` | `eu` (optional) |
| `toolbelt-haiku` | `anthropic/claude-haiku-5.5` | `vertexAnthropic` | `eu` (optional) |

#### Good

| Slug | Model | Provider&nbsp;Only |
| --- | --- | --- |
| `toolbelt-neon` | `google/gemini-4-neon` | `vertex` |
| `toolbelt-haiku` | `anthropic/claude-haiku-5.5` | `vertexAnthropic` |

Optionally set **Region** to `eu` on both.
