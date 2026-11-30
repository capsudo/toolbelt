## Use GitHub alerts if possible but sparingly and consistently

### Description

Use GitHub-flavored alerts (`> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`, `> [!CAUTION]`) if possible but sparingly and consistently. Never put two alerts consecutively. Prefer a repeatable layout, such as one relevant alert at the end of a section, without adding dummy alerts merely for symmetry.

### Importance

Low

### Applicability

Documentation

### Level

Section.

### Reason

Stacked alerts or alerts inserted mid-procedure break reading flow and dilute the emphasis of each warning.

### Examples

#### Bad

```markdown
### Server configuration

1. Execute the bootstrap script.

> [!CAUTION]
> Do not rerun for maintenance: it restores WAN SSH access and overwrites the administrator's authorized keys.

> [!NOTE]
> Use the provider console if access over Tailscale is lost.

2. Run the verification script.
3. Register the server as a Tailscale device.
```

#### Good

```markdown
### Server configuration

1. Execute the bootstrap script.
2. Run the verification script.
3. Register the server as a Tailscale device.

> [!CAUTION]
> Do not rerun for maintenance: it restores WAN SSH access and overwrites the administrator's authorized keys.

### Disable WAN SSH

1. Confirm a fresh SSH connection over Tailscale works.
2. Replace the general SSH allowance with the Tailscale-specific rule.
3. Test another connection.

> [!NOTE]
> Use the provider console if access over Tailscale is lost.
```
