## Keep comments compact in height rather than width

### Description

Keep comments compact in height rather than width: prefer fewer lines and allow comment lines to run wider than the code line-length limit.

### Importance

Low

### Applicability

Code comments

### Level

Comment.

### Reason

Multi-line wrapped comments push the surrounding code off screen and make files harder to scan vertically. A slightly wider single line keeps the code dense and readable.

### Examples

**Bad**
```bash
# Vivaldi preference metadata file: known Vivaldi preference
# keys, their types, defaults, enum values, and default
# keyboard shortcuts (under vivaldi.actions.default)
```

**Good**
```bash
# Vivaldi preference metadata file: known Vivaldi preference keys, their types, defaults, enum values and default keyboard shortcuts (under vivaldi.actions.default)
```
