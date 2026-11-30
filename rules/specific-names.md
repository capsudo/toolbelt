## Name functions and variables for what they actually do

### Description

Name functions and variables for what they actually do.
Use explicit names even if long.
Distinguish creating, replacing, filtering and refreshing when the difference matters.

### Importance

Medium

### Applicability

Code in any language

### Level

Function and variable names

### Reason

A vague name hides whether an existing value can change.

### Examples

| Bad | Good |
| --- | --- |
| `processEntries()` for a function that removes expired entries | `removeExpiredEntries()` |
