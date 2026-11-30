## Put spaces inside JavaScript import and object braces

### Description

Use spaces inside braces for named imports, object literals and destructuring.

### Importance

Low

### Applicability

JavaScript

### Level

Expression.

### Reason

The same spacing is used for all three forms.

### Examples

| Bad | Good |
| --- | --- |
| `import {readFile} from 'node:fs';` | `import { readFile } from 'node:fs';` |
