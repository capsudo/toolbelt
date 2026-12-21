## Forward worker requests to the workstation

For explicit requests to create, update or delete (retire) a worker, use `create-worker`, `update-workers` or `delete-worker` on the workstation. Never SSH to the hub or run these operations from this worker.

1. Find the workstation with `t3_environment_links`. Ask which one to use if unclear. For an unlinked workstation named by the operator, request a link with `t3_environment_link`. Proceed only when the selected workstation is reachable.
2. For “delete this worker”, run `uname -n` here. Check that `PROJECT-worker` matches the project directory `/PROJECT` or `/PROJECT.worktrees/…`. Ask if unclear. Forward both `PROJECT` and `PROJECT-worker`, not “this worker”.
3. For any deletion, name the exact hub and container. Ask the workstation agent to use `delete-worker` and wait for explicit operator confirmation on the workstation. Never forward `--confirm`.
4. Use the workstation `environmentId` for all thread calls. Find “workers management” in “toolbelt-setup” with `t3_thread_list` (`allProjects: true`). Send the request there with `t3_thread_send` (`mode: "queue"`). If absent, ask before opening a new “No project” thread with `t3_thread_launch` (`scratch: true`).
5. Send only the skill, operation, target, requested options and confirmation requirement. Never send credentials or thread history. Set a unique `clientRequestId` and reuse it on retry.
6. Check the workstation thread with `t3_thread_read` and return its `link` verbatim. Report forwarding separately from completion. For “delete this worker”, direct the operator to that thread for confirmation and results because the local T3 server and thread history will be deleted with the container.
