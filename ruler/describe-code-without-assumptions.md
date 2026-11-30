## Describe what the code actually checks, without assumptions

### Description

Describe what the code actually checks, without assumptions.
Don’t describe an operation implying it works as expected, describe the actual code

### Importance

Medium

### Applicability

Comments and docs about conditions

### Level

Sentence.

### Reason

Someone relying on a stronger guarantee might skip a necessary check.

### Examples

**Bad**
```js
// use the saved settings if the config is valid
if (existsSync(configPath)) {
    return loadSettings(configPath);
}
```

**Good**
```js
// use the saved settings if the config file exists
if (existsSync(configPath)) {
    return loadSettings(configPath);
}
```
