## Introduce things before referring to them

### Description

Start with something already introduced, then explain what happens to it or why it matters. Change the order rather than adding a transition to unrelated sentences.

### Importance

Medium

### Applicability

Comments, documentation, chat

### Level

Paragraph.

### Reason

The connection should be clear without rereading the previous sentence.

### Examples

| Bad | Good |
| --- | --- |
| Keep a copy of the job number. [...] A job number appears when the upload starts. | When the upload starts, a job number appears. Keep it to check the upload status. |
| The upstream provider must be locked on Vercel because Vercel's provider-lock option cannot be sent on Pi's Anthropic Messages transport, and switching upstream endpoints between requests breaks prompt caching. | Vercel provides more than one endpoint for selected models and can switch between them, which can break prompt caching. Therefore the provider needs to be locked. Virtual Models are used for this because Vercel provider-lock option cannot be set from pi config (`models.json`). |
