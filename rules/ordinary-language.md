## Describe what the app does in everyday words

### Description

Use the words you would use to explain the behavior aloud. Replace vague, bloated wording with a short, concrete explanation: state what happens, under what condition, and what action is required, without adding unnecessary background. Keep technical names where they identify something the explanation needs.

### Importance

Medium

### Applicability

Comments, documentation, chat

### Level

Sentence.

### Reason

Replacing ordinary verbs with abstract nouns makes familiar actions hard to recognize.

### Examples

| Bad | Good |
| --- | --- |
| Session termination occurs upon expiration of the ten-minute inactivity interval. | Logout happens after ten minutes of inactivity. |
| Vendored Papirus icon from newer Papirus than current nixpkgs package. | Add icons from latest version of papirus-theme. installed package from nixpkgs is 20250612. |
| Shell wrapper gives Notion own profile and GNOME dock identity. | Use shell wrapper to define X11 class (`--class=notion`) so GNOME can map the window to the desktop entry. |
| Automatic retry functionality is enabled in the request subsystem. This functionality uses a retry policy configured with a maximum of three retries and an increasing delay between retries. Consequently, a request that fails can be submitted again automatically rather than immediately producing a failure. Once the retry policy has been exhausted, the failure is reported to the caller.<br/>For troubleshooting purposes, the `appctl connection-check` command provides information about connection status. This command can be used when investigating whether the application is able to establish a connection to the configured server. | Failed requests are retried up to three times with increasing delays. If all retries fail, an error is returned.<br/>Run `appctl connection-check` to check whether the configured server is reachable. |
