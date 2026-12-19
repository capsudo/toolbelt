---
name: create-ai-memory-marker
description: Use when a registered T3 project on a workstation (or one of its linked worktrees) needs an ai-memory marker.
metadata:
  setup: workstation
---

# Create ai-memory marker

## T3 project registration

1. Verify that the current thread and target directory belong to the same registered T3 project.

   1. Call `t3_thread_list` with only `limit: 1`. Require both `currentThreadId` and `projectId` from the response, not the first listed thread.
   2. Call `t3_project_read` with that `projectId` to get `workspaceRoot`. Reject **No project**, archived or deleted projects, and T3 scratch directories even if a project ID was returned.
   3. Compare resolved paths. Use the requested directory or the current checkout as `project_dir`. Require it to match `workspaceRoot` or a linked worktree listed by `git worktree list --porcelain` from that root. For git projects, require the main checkout to match `workspaceRoot` because the marker is written there. Reject unrelated paths and scratch targets.

   If any check fails or T3 MCP is unavailable, stop without writing and report why. Do not register a project or start a thread.

## Marker creation and repair

2. Run `toolbelt-memory-init "$project_dir"`. No ai-memory credentials are required.
3. Check the reported marker and worktrees directory. Report the actual workspace and project, or flag a missing or unreadable marker. Never replace a custom marker or move existing memory.

The default scope is `default/<folder>` with one trailing `-setup` removed from the main folder name. For example, `~/code/toolbelt-setup` uses `default/toolbelt`. Use the full folder name for linked worktrees: `~/code/toolbelt-setup.worktrees/<branch>`.

If automatic capture was disabled at launch, mention that a fresh session is needed after setup.
