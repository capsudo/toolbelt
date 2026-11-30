## Comment generously using a short, natural style

### Description

Comment code generously and write documentation in a short, natural style: drop filler words such as “the” or “a” where it still reads naturally, without turning the text into cryptic shorthand.

### Importance

Medium

### Applicability

Code comments, documentation

### Level

Comment, sentence.

### Reason

Frequent, concise comments explain intent and mechanics throughout a file without adding visual clutter or forcing the reader to parse stiff prose.

### Examples

**Bad**
```bash
# First profile seed. Vivaldi ignores unknown private keys, Chromium prefs still apply.
```

**Good**
```bash
# Initial Preferences file for this Vivaldi profile. Loaded via seedNotionVivaldiProfile activation hook
# Note: Can use chromium prefs keys since Vivaldi is Chromium-based and also Vivaldi-specific keys
```
