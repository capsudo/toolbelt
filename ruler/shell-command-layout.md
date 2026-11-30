## Split long shell commands into related options

### Description

Keep the command and its main argument together where the syntax permits. Put related options on continuation lines.

### Importance

Low

### Applicability

Shell scripts and shell examples in docs

### Level

Command.

### Reason

The option that needs changing is easier to find.

### Examples

#### Bad

```bash
curl "$archive_url" --fail --silent --show-error --output "$archive_path"
```

#### Good

```bash
curl "$archive_url" \
    --fail \
    --silent --show-error \
    --output "$archive_path"
```
