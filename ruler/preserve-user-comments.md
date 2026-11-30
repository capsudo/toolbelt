## Don't rewrite user comments when editing code

### Description

Carry existing user comments, argument descriptions and usage examples into the replacement. Don’t rewrite them without permission.

### Importance

High

### Applicability

Refactors and file or language migrations

### Level

Document.

### Reason

A rewrite can bury the main explanation under unnecessary details. It is often preferable to keep a comment that explains the purpose, even if one detail is inaccurate, rather than replace it with a more accurate comment that adds no value.

### Examples

Move `parsePorts` from `config.js` to `ports.js` and replace the loop with `map`. The config format stays the same.

#### Before — `config.js`

```js
// read the ports from the config file
// Usage: parsePorts("80, 443") returns [80, 443]
// an empty string disables the listener. omit the setting to use the default port.
export function parsePorts(value) {
    if (value === "") {
        return [];
    } else {
        const ports = [];
        for (const part of value.split(",")) {
            ports.push(Number(part.trim()));
        }
        return ports;
    }
}
```

#### Bad — `ports.js`

```js
// split the string and convert each part to a number
export function parsePorts(value) {
    if (value === "") {
        return [];
    } else {
        return value.split(",").map(part => Number(part.trim()));
    }
}
```

#### Good — `ports.js`

```js
// read the ports from the config file
// Usage: parsePorts("80, 443") returns [80, 443]
// an empty string disables the listener. omit the setting to use the default port.
export function parsePorts(value) {
    if (value === "") {
        return [];
    } else {
        return value.split(",").map(part => Number(part.trim()));
    }
}
```
