# Description

Avoid *something* as the subject, performing an action. Use the passive voice instead.
Exceptions for commonly used idioms: a process exits, a function returns...

# Importance

Medium

# Applicability

Comments, documentation, chat.

# Level

Sentence.

# Reason

It's hard to read since no one speaks like that, it feels weird.

# Examples

| Bad | Good |
| --- | --- |
| "script triggers an image pull from docker hub" | "the image is pulled from Docker Hub when the script runs" |
| "Startup verifies authenticated service reachability access with a `/api/me` check" | "service reachability is verified at startup by checking authenticated API access with `/api/me` call" |
| "Failure closes connection and exits nonzero with a sanitized diagnostic" | "On failure, the connection is closed. The process reports the error without sensitive details and exits with a nonzero status." |