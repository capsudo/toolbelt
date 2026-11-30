## Use bullet points for one-line items only

### Description

Use bullet points for one-line items only. When items span multiple lines, use paragraphs or a table instead.

### Importance

Medium

### Applicability

Documentation, chat

### Level

Paragraph, section.

### Reason

Multi-line bullet items waste horizontal screen width through indentation and add visual clutter without helping scan the text.

### Examples

| Bad | Good |
| --- | --- |
| - **T3:** Refresh the Pi provider, open a new thread, and select the Neon virtual model at Low. Raise effort to High for harder reasoning without changing model.<br/>- **Pi CLI:** Start with `pi --provider vercel-ai-gateway --model vmc/toolbelt-neon --thinking low` and use `/thinking` to switch effort. | Once Pi config is [refreshed](# "In T3, refresh the Pi provider; in Pi CLI, start a new session"), start a new thread with **Gemini 4 Neon (Toolbelt virtual model)** at **Low**. Change to **High** if needed. |
