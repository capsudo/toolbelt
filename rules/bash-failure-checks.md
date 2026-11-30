## Use a separate failure check for each Bash prerequisite

### Description

Check each prerequisite separately and exit with its own message. Don’t use an empty success branch.

### Importance

Medium

### Applicability

Bash

### Level

Block.

### Reason

A failure message should identify the missing prerequisite.

### Examples

#### Bad
```bash
if [[ -d "$input_dir" && -d "$output_dir" ]]; then
    :
else
    printf 'Invalid directories\n' >&2
    exit 1
fi
```

#### Good

```bash
if [[ ! -d "$input_dir" ]]; then
    printf 'Input directory not found: %s\n' "$input_dir" >&2
    exit 1
fi

if [[ ! -d "$output_dir" ]]; then
    printf 'Output directory not found: %s\n' "$output_dir" >&2
    exit 1
fi
```