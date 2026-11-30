## Keep maintainer notes out of setup instructions

### Description

Put development checks in a named development section. Don’t present them as part of installing or using the tool.

### Importance

Medium

### Applicability

README setup and development sections

### Level

Section.

### Reason

Otherwise optional checks look like required setup.

### Examples

| Bad | Good |
| --- | --- |
| Under Installation: install the package, configure the app, then run the contributor test suite. | Under Installation: install and configure the app. Under Development: run the contributor tests. |
