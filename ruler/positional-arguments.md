## Explain unusual arguments beside their values

### Description

Explain a special value at the call site instead of expecting someone to find its meaning in a separate description. Skip obvious arguments.

### Importance

Medium

### Applicability

Code comments on positional arguments

### Level

Comment.

### Reason

A number like zero can mean something quite different from its numeric value.

### Examples

| Bad | Good |
| --- | --- |
| `queue.take(0)` | `queue.take(0 /* wait indefinitely */)` |
