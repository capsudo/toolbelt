## Keep maintainer notes out of setup instructions

### Description

Keep maintainer checks out of setup instructions. Name the section after its actual topic (eg. `Tests` for test suites, `Development` for broader contributor setup), or place them in a dedicated root file (eg. `TESTING.md`).

### Importance

Medium

### Applicability

README setup, tests, and development sections

### Level

Section.

### Reason

Otherwise optional checks look like required setup, and a generic heading hides what the section covers.

### Examples

| Bad | Good |
| --- | --- |
| Under Installation: install the package, configure the app, then run the contributor test suite. | Under Installation: install and configure the app. Under Tests (or in `TESTING.md`): run the contributor tests. |
