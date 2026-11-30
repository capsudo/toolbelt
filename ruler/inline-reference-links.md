## Use inline links as visual reference points

### Description

Use meaningful internal and external links directly on the relevant words. Avoid bare URLs or extra sentences added solely to point at a link.

### Importance

Low

### Applicability

Documentation

### Level

Sentence.

### Reason

Linking the relevant words themselves acts as a visual reference point and navigation aid without adding clutter or raw URLs.

### Examples

#### Bad

- **Firewall**: Recovery through the Netcup browser console remains available independently of SSH and Tailscale. Console documentation: https://www.netcup.com/en/helpcenter/documentation/server/screen
- **Security updates**: Extended security coverage is available through Ubuntu Pro and ESM. Supported kernel security fixes are applied without reboot through Livepatch. Reboot requests are recorded on the server. Refer to the Maintenance section below for the checks.
- **Software installation**: Base settings are applied by the bootstrap script described in section 2, Server configuration.

#### Good

- **Firewall**: Recovery through the [Netcup browser console](https://www.netcup.com/en/helpcenter/documentation/server/screen) remains available independently of SSH and Tailscale.
- **Security updates**: Extended security coverage is available through [Ubuntu Pro (ESM)](https://ubuntu.com/security/esm). Supported kernel security fixes are applied without reboot through [Livepatch](https://ubuntu.com/security/livepatch). Reboot requests are recorded on the server—see [Maintenance](#maintenance).
- **Software installation**: Base settings are applied by the [bootstrap script](#2-server-configuration).
