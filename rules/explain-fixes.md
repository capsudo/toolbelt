## Describe a fix by saying what failed and when

### Description

Name the action that failed, the condition that caused it and what now happens instead.

### Importance

Medium

### Applicability

Fix descriptions and troubleshooting docs

### Level

Paragraph.

### Reason

The name of an implementation change doesn’t tell someone whether it fixes their problem.

### Examples

| Bad | Good |
| --- | --- |
| Improved path handling. | Opening a file failed if its name contained spaces. The script now passes the whole filename as one argument. |
