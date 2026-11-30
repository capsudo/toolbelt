## Avoid figurative and real-world metaphors

### Description

Describe the concrete behavior instead of using figurative or real-world analogies such as “wins”, “loses”, “lives in”, or “survives”.

### Importance

Medium

### Applicability

Comments, documentation, chat

### Level

Sentence.

### Reason

Metaphors hide what actually happens: “wins” doesn’t say whether another handler is skipped or runs later, “survives” doesn’t say why data isn’t overwritten, and “lives in” is vaguer than naming where a value is stored.

### Examples

| Bad | Good |
| --- | --- |
| The dialog wins Escape. | When a dialog is open, Escape closes it without leaving the page. |
| Keep GTK bookmark files writable, so Nautilus additions survive login activation. | Merge GTK bookmarks from this config and existing user files. Directly overwriting GTK bookmark files would lose any newly added bookmark in Nautilus on restart/logout. |
| Keyboard shortcuts live in `vivaldi.actions`. | Vivaldi stores keyboard shortcuts in preferences at key `vivaldi.actions`, as a list of command objects. |
