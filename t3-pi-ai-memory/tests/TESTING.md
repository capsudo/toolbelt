# T3 launcher tests

From the repository root, run `python3 t3-pi-ai-memory/tests/test_t3_pi_ai_memory_launcher.py` with `mcp` and `httpx` from the worker nixpkgs set. The tests use a loopback MCP server, dummy ai-memory credentials and a fake pi executable.

[`module-check.nix`](module-check.nix) evaluates the worker and standalone Home Manager configurations without activating them.
