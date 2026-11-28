[`profile/syntax/coding.md`](<ai-memory-server-url>/web/w/default/_profile.<ai-memory-profile-id>/p/profile/syntax/coding.md)

# Coding checklist

The linked rule files contain the full rules. Update this checklist when a rule or its scope changes.

| Rule | Summary | Applicability | Level |
| --- | --- | --- | --- |
| [Use an explicit `else` when the `if` branch returns](./coding/explicit-else-after-if-return.md) | Use an explicit `else` when the `if` branch returns. Use braces around both branches in languages with brace-delimited blocks. Bash failure guards that exit do not need an `else`. | Code in any language | Block |
| [Separate groups of related operations with a blank line](./coding/group-statements-by-operation.md) | Keep the statements for one operation together. Leave a blank line before the next operation. | Code in any language | Block |
| [Put spaces inside JavaScript import and object braces](./coding/brace-spacing.md) | Put spaces inside braces for named imports, object literals and destructuring: `{ value }`. | JavaScript | Expression |
| [Use a separate failure check for each Bash prerequisite](./coding/bash-failure-checks.md) | Check each prerequisite separately. Exit with a message that names the failed check instead of using an empty success branch. | Bash | Block |
| [Split long shell commands into related options](./coding/shell-command-layout.md) | Keep the command and its main argument together where possible. Group related options on continuation lines. | Shell scripts and shell examples in docs | Command |
| [Name functions and variables for what they actually do](./coding/specific-names.md) | Name functions and variables for what they do. Use explicit names even if long. Distinguish creating, replacing, filtering and refreshing when it matters. | Code in any language | Function and variable names |
| [Balance unique file names, shallow trees, and file size](./coding/file-structure-and-naming.md) | Prefer unambiguous, unique file names and shallow directory trees, while splitting files that grow past roughly 300 lines. | Repository and module layout | Files and directories |
| [Keep code flow linear and easy to read top to bottom](./coding/linear-code-flow.md) | Prefer straightforward top-to-bottom steps over shorter or indirect code: avoid self-invoking scripts with alternate flags and put a long command's target file up front. | Code in any language | Block, script |
