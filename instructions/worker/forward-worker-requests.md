## Forward worker requests to the workstation

For explicit requests to create or update a worker, use `create-worker` or `update-workers` on the workstation. Never SSH to the hub or run either operation from this worker.

1. Find the workstation with `t3_environment_links`. Ask which one to use if unclear. For an unlinked workstation named by the operator, request a link with `t3_environment_link`. Proceed only when the selected workstation is reachable.
2. Open thread "workers management" of project "toolbelt-setup" on the named workstation (if it exists, otherwise use new thread on "No project") for the requested operation and scope.
3. Call `t3_thread_launch` with the workstation `environmentId`, `scratch: true` and a unique `clientRequestId`. Reuse that ID on retry. Send only the skill name, requested operation, target and options, never credentials or thread history.
4. Check the new thread with `t3_thread_read` on the same workstation and return its `link` verbatim. Report forwarding separately from completion.
