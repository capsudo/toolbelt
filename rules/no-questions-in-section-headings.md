## Avoid questions in section headings and table column names

### Description

Do not use questions in section headings or table column names.

### Importance

Medium

### Applicability

Chat, Documentation.

### Level

Section.

### Reason

### Examples

#### Section headings

| Bad | Good |
| --- | --- |
| `### Can I see what the gateway picked?` | `### Gateway model visibility` |
| `### Does switching wreck the cache?` | `### Prompt cache impact` |
| `### What happens if the adapter disconnects?` | `### Behavior on adapter disconnect` |
| `### 1. What I would run` | `### 1. Recommended stack` |
| `### 2. Where agents fit` | `### 2. Agent role` |
| `### 3. What AI does not solve` | `### 3. Limits of AI` |
| `### How people would use it` | `### Usage` |
| `### 4. Where to put extra instructions` | `### 4. Extra instructions location` |

#### Table column names

| Bad | Good |
| --- | --- |
| `How you apply a change` / `How plugins are handled` | `Update workflow` / `Plugin handling` |
| `What happens on apply` | `Behavior on apply` |
| `Why it hurts this container` | `Impact` |
| `What it does` / `When I’d use it` | `Behavior` / `Use case` |
| `Why consider it` | `Trade-offs` |
| `What it can do for your rules` | `Capabilities` |
