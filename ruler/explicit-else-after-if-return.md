## Use an explicit `else` when the `if` branch returns

### Description

Use an explicit `else` when the `if` branch returns.
Use braces around both branches in languages with brace-delimited blocks.

### Importance

Medium

### Applicability

Code in any language

### Level

Block.

### Reason

This makes the two alternatives visible together. It is not a rule against failure guards in Bash.

### Examples

| Bad | Good |
| --- | --- |
| `if (cached) return cached; return load();` | `if (cached) { return cached; } else { return load(); }` |
