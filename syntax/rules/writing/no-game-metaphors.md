# Description

Describe the behavior instead of saying something “wins” over another.

# Importance

Medium

# Applicability

Comments and docs about event handling

# Level

Sentence.

# Reason

“Wins” doesn’t say whether another handler is skipped or runs later.

# Examples

| Bad | Good |
| --- | --- |
| The dialog wins Escape. | When a dialog is open, Escape closes it without leaving the page. |
