---
name: create-ai-memory-marker
description: Use when setting up a local workstation project, including after opening a new project in T3 Desktop, or when a local checkout or worktree is missing its ai-memory marker.
metadata:
  setup: workstation
---

# Create ai-memory marker

Use the existing project directory. No repository, T3 registration or ai-memory credentials are required.

1. Confirm the local project path. In a new T3 project, use the project directory, not the thread title or a **No project** scratch directory.
2. Run `toolbelt-memory-init "$project_dir"` with that path. From the project root, run `toolbelt-memory-init` without arguments.
3. Check the reported marker and worktrees directory. Report the actual workspace and project, or flag a missing or unreadable marker. Never replace a custom marker or move existing memory.

The default scope is `default/<folder>` with one trailing `-setup` removed from the main folder name. For example, `~/code/toolbelt-setup` uses `default/toolbelt`. Use the full folder name for linked worktrees: `~/code/toolbelt-setup.worktrees/<branch>`.

If automatic capture was disabled at launch, mention that a fresh session is needed after setup. Do not register a T3 project or start a thread.
