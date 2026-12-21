## Forward worker requests to the workstation

For explicit requests to create, update or delete (retire) a worker, use `create-worker`, `update-workers` or `delete-worker` on the workstation. Never SSH to the hub or run these operations from this worker.

1. Find the workstation with `t3_environment_links`. Ask which one to use if unclear. For an unlinked workstation named by the operator, request a link with `t3_environment_link`. Proceed only when the selected workstation is reachable.
2. For deletion, name the exact hub and worker. Require explicit operator confirmation on the workstation before deletion, even when deleting this worker.
3. Open thread "workers management" of project "toolbelt-setup" on the named workstation (if it exists, otherwise use new thread on "No project") for the requested operation and scope.
4. Call `t3_thread_launch` with the workstation `environmentId`, `scratch: true` and a unique `clientRequestId`. Reuse that ID on retry. Send only the skill name, requested operation, target and options, never credentials or thread history.
5. Check the new thread with `t3_thread_read` on the same workstation and return its `link` verbatim. Report forwarding separately from completion.
