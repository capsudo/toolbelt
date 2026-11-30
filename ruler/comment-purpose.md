## Explain why the code does this

### Description

Say what it does when that is not obvious; don’t just translate the syntax into English.

### Importance

Medium

### Applicability

Code comments

### Level

Comment.

### Reason

A comment should answer a question that reading the next line wouldn’t answer.

### Examples

**Bad**
```js
// add 1 to the last row index
const selectedRows = rows.slice(firstRow, lastRow + 1);
```

**Good**
```js
// include the last selected row because slice stops before its end index
const selectedRows = rows.slice(firstRow, lastRow + 1);
```