## Keep sibling sections consistent in layout and size

### Description

Use a consistent hierarchy and repeatable layout across sibling sections, and aim for similar visual size and rhythm. When one subsection follows a pattern (such as prose, command/table, and a closing note or alert), give sibling subsections a comparable layout instead of leaving a lone one-line section or mixing unrelated layouts. Put instructions under named subsections rather than in an anonymous block above them.

### Importance

Medium

### Applicability

Documentation

### Level

Section, document.

### Reason

Balanced, repeatable subsections make a document easier to scan and give it visual harmony. A single orphan line promoted to its own section—or parallel procedures written with completely different layouts—breaks flow and signals poor structure.

### Examples

#### Bad — unbalanced sections

```markdown
## Setup

### 1. Vercel setup

(Long section combining virtual model creation, tables, notes, API key creation, and Pi auth.)

### 2. Apply config

(Nix and cloud-agent multi-line blocks.)

### 3. Start

Start a new thread with Neon at Low.
```

`1. Vercel setup` packs two separate operations into one large block, while `3. Start` is left as a single lone line.

#### Good — balanced setup steps

```markdown
## Setup

### 1. Setup virtual models

(Reason, virtual model table, settings, side note.)

### 2. Set API key

(Create key, provide to Pi, side note.)

### 3. Apply config

(Nix / cloud-agent apply commands, side note, refresh and start thread.)
```

#### Good — repeatable pattern with closing alerts

```markdown
## Getting started

### 1. Setup data repository with `sync.yaml`

(Short explanation + `gh repo create` + `sync.yaml` snippet.)

> [!NOTE]
> Symlinks and excluded files are skipped, not treated as deleted.

### 2. Install / config

(Short explanation + plugin install and config commands.)

> [!TIP]
> If using Hermes Desktop those fields can be configured under Settings → Plugins → Profile Sync.

### 3. Trigger the sync

(Short explanation + two one-line bullets.)

> [!NOTE]
> First sync combines existing content without treating a missing file as a deletion.
```

Each numbered subsection covers one cohesive step of comparable weight and follows the same layout: short prose, concrete action, and a single closing note or alert.
