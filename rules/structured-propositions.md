## Label options and sub-options with letters (A, A.1, B)

### Description

If proposing multiple options to solve an issue or implement something, clearly identify each option and sub-options with letters like A.1., A.2, B. etc.

### Importance

Medium

### Applicability

Chat

### Level

Lorem ipsum.

### Reason

Layout multiple options with no clear path and relationship is confusing.
Identifiers help refer to the option in later answers.

### Examples

#### 1. Unlabelled options

**Context:** Proposing two ways to handle `Level` and `Reason` sections when generating `AGENTS.md` with Ruler.

**Bad**
```markdown
Two options:
- **Keep them in `AGENTS.md` too.** Across all 43 rules, `# Level` + `# Reason` total 6.9 KB (~1.7k tokens), you avoid maintaining a custom preprocessor, and `Reason` helps on edge cases.
- **Strip them via a small pre-build script** that reads `syntax/rules/`, drops `# Level` / `# Reason`, and writes cleaned files before `ruler apply`.
```

**Good**
```markdown
- **A. Keep `# Level` and `# Reason` in `AGENTS.md`.** Adds 6.9 KB (~1.7k tokens) across 43 rules, avoids a custom preprocessor, and helps on edge cases.
- **B. Strip them with a pre-build script.** Read `syntax/rules/`, drop `# Level` and `# Reason`, and write cleaned files before `ruler apply`.
```

#### 2. Options with sub-options

**Context:** Proposing ways to update Pi config inside the `worker` Docker container without rebuilding the image.

**Bad**
```markdown
- **Git repo + idempotent `apply` script** — edit files in git, then run one command via SSH, `docker exec`, or container entrypoint.
- **`chezmoi` in the container** — edit files in git, then run `chezmoi update` with a `run_onchange_` hook for plugins.
- **Bind-mounted host directory** — edit or sync files on the Docker host so the container sees them immediately.
- **Nix / Home Manager in the container** — reuse the existing Nix module directly and switch the profile.
```

**Good**
```markdown
- **A. Pull config from Git inside the container**
  - **A.1. Idempotent `apply` script:** run one pull + sync command (via SSH, `docker exec`, or entrypoint).
  - **A.2. `chezmoi`:** run `chezmoi update` with a `run_onchange_` hook for plugins.
- **B. Bind-mounted host directory:** edit or sync files on the Docker host so the container sees them immediately.
- **C. Nix / Home Manager in the container:** reuse the existing Nix module directly and switch the profile.
```

#### 3. Letter identifiers instead of numbers

**Context:** Proposing two ways to connect T3 Desktop to the cloud server (T3 Connect account vs. direct HTTPS with device pairing).

**Bad**
```markdown
You have two options:

1. **Use T3 Connect:** create an account and use it in the desktop app.
2. **Avoid the extra account:** expose the app through Hostim’s HTTPS domain and use T3 Code’s built-in device pairing.
```

**Good**
```markdown
- **A. Use T3 Connect:** create an account and use it in the desktop app.
- **B. Direct HTTPS with device pairing:** expose the app through Hostim’s HTTPS domain and use T3 Code’s built-in device pairing (no extra account, but internet-reachable behind auth).
```

#### 4. Options buried in prose

**Context:** Explaining how to handle `/nix` storage when baking Nix into a Docker image.

**Bad**
```markdown
One caveat with Docker volumes: mounting an empty volume at `/nix` hides whatever `/nix/store` was built into the image. You either leave `/nix` inside the container's writable layer (simplest, though packages are re-downloaded if the container is recreated) or use a Nix-aware volume init on first start.
```

**Good**
```markdown
Mounting an empty volume at `/nix` hides whatever `/nix/store` was built into the image. Options:
- **A. Leave `/nix` in the container's writable layer:** simplest, but packages are re-downloaded if the container is recreated.
- **B. Use a Nix-aware volume init on first start:** preserves `/nix/store` across container recreations, requires an init script.
```

#### 5. Options buried in a single sentence

**Context:** Explaining how to avoid repeated command-approval prompts when running a remote Pi task on a linked laptop.

**Bad**
```markdown
To avoid those command prompts, either use a provider that supports Auto, or explicitly authorize Full access for both the link and the Pi task. Full access is broader permission, not merely a fix for the prompts.
```

**Good**
```markdown
To avoid repeated command prompts:
- **A. Use a provider that supports Auto.**
- **B. Authorize Full access for both the link and the Pi task** (grants broader permissions, not only command approval).
```
