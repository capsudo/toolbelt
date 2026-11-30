## Describe what a function does and show its return shape

### Description

For functions, explain what the function does and, when helpful, show a concrete example of its return value or shape.

### Importance

Medium

### Applicability

Function comments

### Level

Comment.

### Reason

A short example of the returned structure tells callers what fields and types to expect without having to read the function body.

### Examples

**Bad**
```js
// get user preferences
function loadPreferences(path) {
```

**Good**
```js
// read and merge user preferences; returns pref object { theme: "dark", tabSize: 2 }
function loadPreferences(path) {
```
