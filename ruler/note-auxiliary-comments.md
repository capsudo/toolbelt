## Put auxiliary comments on a `Note:` line

### Description

Put an auxiliary comment on a separate line starting with `Note:` (e.g. `// Note: ...` or `# Note: ...`) below the main comment.

### Importance

Low

### Applicability

Code comments

### Level

Comment.

### Reason

Separating the main explanation from a sideways remark—such as a side effect, caveat, edge case, or test-only hook—keeps the primary comment focused while still preserving important context.

### Examples

**Bad**
```js
// add 1 to the counter (this triggers a re-render)
incrementCounter(1);
```

```js
// restart only tailscaled when it exits; the optional directories and polling interval let tests use fixtures
export async function superviseTailscale({ stateDirectory = '/data/tailscale', binaryDirectory = '/usr/local/bin', pollMilliseconds = 5000 } = {}) {
```

**Good**
```js
// add 1 to the counter
// Note: this triggers a re-render
incrementCounter(1);
```

```js
// restart only tailscaled when it exits; awaiting login or network recovery must not stop t3, Pi or ai-memory
// Note: the optional directories and polling interval let tests exercise the real child-process lifecycle with disposable command fixtures
export async function superviseTailscale({ stateDirectory = '/data/tailscale', binaryDirectory = '/usr/local/bin', pollMilliseconds = 5000 } = {}) {
```
