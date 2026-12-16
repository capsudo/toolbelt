# Testing

Local automated tests and deployment verification checks across `toolbelt`. Unless noted otherwise, run commands from the repository root without connecting to live hosts.

## Node.js unit tests

Run all Node.js test suites:

```sh
node --test \
  worker/tests/*.test.mjs \
  skills/tests/*.test.mjs \
  pi/tests/*.test.mjs \
  ai-memory/tests/*.test.mjs \
  ai-memory/hostvim/tests/*.test.mjs
```

| Suite | Command |
| --- | --- |
| Worker | `node --test worker/tests/*.test.mjs` |
| Skills | `node --test skills/tests/*.test.mjs` |
| pi | `node --test pi/tests/*.test.mjs`<sup>[1]</sup> |
| ai‑memory | `node --test ai-memory/tests/*.test.mjs` |
| ai‑memory&nbsp;(hostvim) | `node --test ai-memory/hostvim/tests/*.test.mjs` |

[1] Two tests in `pi/tests/ai-memory-extension.test.mjs` are skipped unless `PI_AI_MEMORY_EXTENSION` points to the generated extension.

## Shell and Python tests

| Suite | Command | Details |
| --- | --- | --- |
| git&nbsp;worktree&nbsp;hook | `bash git/tests/worktree-hook.sh` | Requires git 2.54+; see [git-testing.md](git/tests/git-testing.md). |
| T3&nbsp;pi&nbsp;launcher | `python3 t3-pi-ai-memory/tests/test_t3_pi_ai_memory_launcher.py` | Requires `mcp` and `httpx` from the worker nixpkgs set<sup>[1]</sup>. |

[1] Uses a loopback MCP server, dummy ai‑memory credentials, and a fake pi executable.

## Nix module checks

| Scope | Files | Notes |
| --- | --- | --- |
| Standalone&nbsp;eval | [skills-module.nix](skills/tests/skills-module.nix), [model-profile-module.nix](pi/tests/model-profile-module.nix) | Pure assertions evaluated with `nix-instantiate --eval --strict`. |
| Home&nbsp;Manager | [git-module.nix](git/tests/git-module.nix), [t3/tests/module-check.nix](t3/tests/module-check.nix), [t3-pi-ai-memory/tests/module-check.nix](t3-pi-ai-memory/tests/module-check.nix)<sup>[1]</sup>, [ai-memory-module.nix](pi/tests/ai-memory-module.nix) | Take `{ nixpkgs, home-manager }`; see [git-testing.md](git/tests/git-testing.md) for an example `nix build` invocation. |

[1] Evaluates worker and standalone Home Manager configurations without activating them.

## Deployment checks (ai‑memory)

Validate README commands in isolated fixtures; never run them against the active deployment merely to check prose.

| Check | Rules |
| --- | --- |
| Storage&nbsp;&amp;&nbsp;WAL&nbsp;probes | Run [storage-probe.mjs](ai-memory/hostvim/storage-probe.mjs) and [sqlite-wal-tests.mjs](ai-memory/hostvim/sqlite-wal-tests.mjs) only in a disposable test container. |
| Destructive&nbsp;lifecycle | Use uniquely named ownership-test directories and dummy writers, never application databases. Keep application tests and dummy-writer tests distinct. |
| Stack&nbsp;integration | [stack-integration-tests.mjs](ai-memory/hostvim/stack-integration-tests.mjs) performs real wiki writes; do not treat it as a read-only production check. |
| Antigravity&nbsp;background | In a test deployment, run `sleep 20 && echo finished` in a new `T3` turn with `WaitMsBeforeAsync: 1000` and `IsDaemon: false` (confirm `T3` stays **Working** and returns output in the same turn), then repeat with `IsDaemon: true` (confirm the daemon does not hold the turn open). |
