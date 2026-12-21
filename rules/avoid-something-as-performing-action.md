## Avoid something as the subject, performing an action. Use the passive voice instead

### Description

Avoid *something* as the subject, performing an action. Use the passive voice instead.
Exceptions for commonly used idioms: a process exits, a function returns...

### Importance

Critical

### Applicability

Comments, documentation, chat.

### Level

Sentence.

### Reason

It's hard to read since no one speaks like that, it feels weird.

### Examples

| Bad | Good |
| --- | --- |
| "script triggers an image pull from docker hub" | "the image is pulled from Docker Hub when the script runs" |
| "Startup verifies authenticated service reachability access with a `/api/me` check" | "service reachability is verified at startup by checking authenticated API access with `/api/me` call" |
| "Failure closes connection and exits nonzero with a sanitized diagnostic" | "On failure, the connection is closed. The process reports the error without sensitive details and exits with a nonzero status." |
| "Neon owns docs and new comments" | "The main model handle for docs and new comments" |
| "while Neon stays on the main thread" | "while the more expensive model (Neon) is used on the main thread" |
| "Stored Pi auth takes precedence over the environment variable." | "Key saved with `/login` has priority over `AI_GATEWAY_API_KEY`." |
| "Bind-mounting only pays off if the Docker host is managed declaratively." | "Bind-mounting is only useful if the Docker host is managed declaratively." |
| "The main thing to get right is persistent storage: the checkout and caches should survive replacing the container." | "The main thing to get right is persistent storage: the checkout and caches should not be deleted on container replacement." |