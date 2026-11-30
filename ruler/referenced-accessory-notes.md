## Move accessory explanations into referenced notes

### Description

Move accessory explanations into referenced notes using superscript `*` (`<sup>&#42;</sup>`) or numbered markers (`<sup>[1]</sup>`), with the explanations placed directly below the relevant section or table when accessory detail disproportionately enlarges one item. Keep comparable steps reasonably balanced without padding the shorter ones.

When the same term appears multiple times in a section or table, give it one shared note and reuse the same marker on every occurrence instead of assigning different numbers to the same word.

### Importance

Low

### Applicability

Documentation

### Level

Section.

### Reason

Long accessory remarks inside one step or table cell unbalance the layout and make it harder to scan. Keeping notes right below the section preserves visual connection without bloating the main text. Reusing one marker per term keeps definitions consistent and avoids implying that identical labels mean different things.

### Examples

#### Balancing steps

##### Bad

1. Execute the [bootstrap script](scripts/configure-base-server.sh) over SSH. It configures the admin username, SSH keys, sudo, timezone, SSH authentication, initial firewall rules, daily security updates and restart policy. The admin username and timezone are hardcoded in the script. The timezone overrides the SCP value. Tailscale installation/enrollment, Ubuntu Pro attachment, Livepatch enablement and WAN SSH closure are separate operations.
2. Run the [verification script](scripts/verify-base-server.sh) to check access, firewall and update settings without changing them.
3. Register the server with `sudo tailscale up --hostname=SERVER_NAME` and complete browser authorization.

##### Good

1. Execute the [bootstrap script](scripts/configure-base-server.sh) over SSH. It configures the admin username<sup>&#42;</sup>, SSH keys, sudo, timezone<sup>&#42;</sup>, SSH authentication, firewall, security updates and restart policy.<sup>[1]</sup>
2. Run the [verification script](scripts/verify-base-server.sh) to check access, firewall and update settings without changing them.
3. Register the server with `sudo tailscale up --hostname=SERVER_NAME` and complete browser authorization.

*<sup>&#42;</sup> Admin username and timezone are hardcoded. The timezone overrides the SCP value.*

[1] Tailscale installation/enrollment, Ubuntu Pro attachment, Livepatch enablement and WAN SSH closure are separate operations.

> Write the literal asterisk as `<sup>&#42;</sup>` so Markdown does not interpret it as emphasis.

#### Reusing one marker for repeated terms

##### Bad

| Tool | Type |
| --- | --- |
| ESLint | Style&nbsp;+&nbsp;bugs<sup>[1]</sup> |
| shellcheck | Bugs<sup>[2]</sup> |
| clippy | Idioms<sup>[3]</sup>&nbsp;+&nbsp;bugs<sup>[4]</sup> |

[1] **Bugs**: likely JS runtime errors.<br/>
[2] **Bugs**: common shell errors.<br/>
[3] **Idioms**: non-idiomatic Rust code.<br/>
[4] **Bugs**: likely Rust logic errors.

##### Good

| Tool | Type |
| --- | --- |
| ESLint | Style&nbsp;+&nbsp;bugs<sup>[1]</sup> |
| shellcheck | Bugs<sup>[1]</sup> |
| clippy | Idioms<sup>[2]</sup>&nbsp;+&nbsp;bugs<sup>[1]</sup> |

[1] **Bugs**: likely runtime errors, broken logic, or unsafe constructs.<br/>
[2] **Idioms**: working code that does not follow language conventions or has a cleaner standard alternative.
