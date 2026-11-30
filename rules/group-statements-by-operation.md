## Separate groups of related operations with a blank line

### Description

Keep the statements for one operation together and leave a blank line before the next distinct operation.

### Importance

Low

### Applicability

Code in any language

### Level

Block.

### Reason

Spacing shows where setup ends and processing begins.

### Examples

#### Bad

```
initCount(0);
incrementCount(1);
resetCount();
refreshStatus();
```

#### Good

```
initCount(0);
incrementCount(1);
resetCount();

refreshStatus();
```