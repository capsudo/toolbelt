## Use quoted blocks for secondary side notes

### Description

Use quoted blocks (`> ...`) for related information of secondary importance. Keep each block to at most two short lines and place it right beside the relevant instruction. Required actions stay in the main text.

### Importance

Low

### Applicability

Documentation

### Level

Paragraph, section.

### Reason

Separating secondary explanations from primary actions keeps procedures concise and scannable without hiding helpful context.

### Examples

#### Bad

1. Connect over Tailscale with `ssh ADMIN_USER@SERVER_NAME` and confirm that `sudo -n true` succeeds.
2. Add `sudo ufw allow in on tailscale0 to any port 22 proto tcp`. SSH over Tailscale already works because the general OpenSSH allowance permits SSH on every interface. The new rule preserves access through Tailscale when that general allowance is removed.
3. Remove the general allowance with `sudo ufw --force delete allow OpenSSH`, then test another SSH connection over Tailscale.

#### Good

1. Connect over Tailscale with `ssh ADMIN_USER@SERVER_NAME` and confirm that `sudo -n true` succeeds.
2. Add `sudo ufw allow in on tailscale0 to any port 22 proto tcp`.
   > The general rule already allows SSH over Tailscale.
   > This replacement preserves access when that rule is removed.
3. Remove the general allowance with `sudo ufw --force delete allow OpenSSH`, then test another SSH connection over Tailscale.

##### Side note after a configuration instruction

Use **Provider Only** (not Provider Order) and optionally set **Region** to `eu` on both.

> With `eu` region pinned, Vertex AI is required because EU inference is not served on direct `google` or `anthropic` routes.
