# Description

Move accessory explanations into referenced notes using superscript `*` (`<sup>&#42;</sup>`) or numbered markers (`<sup>[1]</sup>`), with the explanations placed directly below the relevant section when accessory detail disproportionately enlarges one item. Keep comparable steps reasonably balanced without padding the shorter ones.

# Importance

Low

# Applicability

Documentation

# Level

Section.

# Reason

Long accessory remarks inside one step unbalance a procedure and make it harder to scan. Keeping the note right below its section preserves visual connection without bloating the main text.

# Examples

## Bad

1. Execute the [bootstrap script](scripts/configure-base-server.sh) over SSH. It configures the admin username, SSH keys, sudo, timezone, SSH authentication, initial firewall rules, daily security updates and restart policy. The admin username and timezone are hardcoded in the script. The timezone overrides the SCP value. Tailscale installation/enrollment, Ubuntu Pro attachment, Livepatch enablement and WAN SSH closure are separate operations.
2. Run the [verification script](scripts/verify-base-server.sh) to check access, firewall and update settings without changing them.
3. Register the server with `sudo tailscale up --hostname=SERVER_NAME` and complete browser authorization.

## Good

1. Execute the [bootstrap script](scripts/configure-base-server.sh) over SSH. It configures the admin username<sup>&#42;</sup>, SSH keys, sudo, timezone<sup>&#42;</sup>, SSH authentication, firewall, security updates and restart policy.<sup>[1]</sup>
2. Run the [verification script](scripts/verify-base-server.sh) to check access, firewall and update settings without changing them.
3. Register the server with `sudo tailscale up --hostname=SERVER_NAME` and complete browser authorization.

*<sup>&#42;</sup> Admin username and timezone are hardcoded. The timezone overrides the SCP value.*

[1] Tailscale installation/enrollment, Ubuntu Pro attachment, Livepatch enablement and WAN SSH closure are separate operations.

> Write the literal asterisk as `<sup>&#42;</sup>` so Markdown does not interpret it as emphasis.
