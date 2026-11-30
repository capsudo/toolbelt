## Choose the documentation type that corresponds to the question it should answer

### Description

Choose the documentation type that corresponds to the question it should answer.
Use a tutorial for a guided first attempt, a how-to for a specific job, reference for exact options, and an explanation for why something works.

### Importance

Medium

### Applicability

Documentation

### Level

Document.

### Reason

Mixing a full command reference into a short procedure makes the next step harder to find.

### Examples

**Bad — “Find the last commit that changed a file”**

> `git log` lists commits. Use `--oneline` for shorter output, `--author` to filter by author, `--since` to set a date, or `-1` to limit the output to one commit. A file path can be specified after `--`.

**Good — “Find the last commit that changed a file”**

> To see the last commit that changed `README.md`, run:
> ```bash
> git log -1 -- README.md
> ```
> Replace `README.md` with the path to another file.

The bad version describes the options but leaves you to assemble the command. The good version gives you the command. `--author` and `--since` belong in the option reference, not in this how-to.