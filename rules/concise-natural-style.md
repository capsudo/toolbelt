## Write concisely using a short, natural style

### Description

Write all text (comments, documentation, chat) in a short, natural style: drop filler words such as “the” or “a” where it still reads naturally, and use short expressions like `eg.` instead of `for example`, without turning the text into cryptic shorthand by over-compressing.

### Importance

Critical

### Applicability

Code comments, documentation, chat.

### Level

Comment, sentence.

### Reason

Concise wording explains intent and mechanics without adding visual clutter or forcing the reader to parse stiff prose.

### Examples

#### Code comments

**Bad**
```bash
# First profile seed. Vivaldi ignores unknown private keys, Chromium prefs still apply.
```

**Good**
```bash
# Initial Preferences file for this Vivaldi profile. Loaded via seedNotionVivaldiProfile activation hook
# Note: Can use chromium prefs keys since Vivaldi is Chromium-based and also Vivaldi-specific keys
```

#### Short expressions

| Bad | Good |
| --- | --- |
| Bind-mounting is only useful if the Docker host is managed declaratively (for example, NixOS with `nixos-rebuild switch`). | Bind-mounting is only useful if the Docker host is managed declaratively (eg., NixOS with `nixos-rebuild switch`). |
