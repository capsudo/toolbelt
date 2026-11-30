## Group related details by topic

### Description

Keep each paragraph or step on one topic, and keep all details of the same operation together:
- Do not mix unrelated details into a paragraph—move them where they belong or delete them.
- Do not scatter one operation across separate lists of files, execution methods, settings, and commands—keep the operation, its command, and its explanation together. Paragraph breaks separate topics, not an instruction from its command.

### Importance

Medium

### Applicability

Comments, documentation, chat

### Level

Paragraph, section.

### Reason

An unrelated sentence interrupts the explanation even when clear on its own, while scattering one operation across separate lists forces the reader to jump back and forth to piece together a single step.

### Examples

#### Mixing unrelated details in one paragraph

| Bad | Good |
| --- | --- |
| Backups are kept for seven days. The command supports color output. Older backups are deleted overnight. | Backups are kept for seven days. Older backups are deleted overnight. |

#### Scattering one operation across separate lists

**Bad**

```markdown
## Configuration

Local files:
- `scripts/setup.sh`
- `scripts/check.sh`

The setup script contains a fixed account name and timezone.
Review these before reuse.

Execution:
- The setup script runs over SSH.
- Verification requires sudo.

Configuration:
- Administrator account and SSH keys.
- Firewall and automatic-update settings.

Separate operations:
- Network enrollment.
- Subscription attachment.

Run the setup command:

`ssh root@SERVER 'bash -s' < scripts/setup.sh`

The verification command is:

`ssh ADMIN@SERVER 'sudo -n bash -s' < scripts/check.sh`
```

**Good**

```markdown
## Configuration

1. Execute [setup](scripts/setup.sh) over SSH: `ssh root@SERVER 'bash -s' < scripts/setup.sh`

   Configures the administrator account, SSH keys, firewall and automatic
   updates. Network enrollment and subscription attachment are separate.

   > Review the hardcoded account name and timezone before reuse.

2. Run [verification](scripts/check.sh): `ssh ADMIN@SERVER 'sudo -n bash -s' < scripts/check.sh`

   Checks administrator access and configuration without changing them.
```
