#!/usr/bin/env bash
set -euo pipefail

# run a provider check only when its executable path is explicitly configured.
if [[ -n "${CLOUD_AGENT_PREFLIGHT:-}" ]]; then
  "$CLOUD_AGENT_PREFLIGHT"
fi

# prepare only the application directories; retain earlier trial files and their ownership.
chown 1000:1000 /data
chmod 0700 /data

for directory in home pi t3 ai-memory logs trial tailscale; do
  install -d -m 0700 -o 1000 -g 1000 "/data/$directory"
done

# seed the Home Manager flake on the persistent volume while leaving any existing flake.lock untouched.
install -d -m 0700 -o 1000 -g 1000 /data/home/.config /data/home/.config/home-manager
install -m 0600 -o 1000 -g 1000 /opt/cloud-agent/hm/flake.nix /data/home/.config/home-manager/flake.nix

# use flock only as an additional same-kernel check; the enclosing state-owner.mjs supervisor provides cross-container ownership.
# keep a second accidental instance from opening application state while the first instance still owns the volume lock.
# Note: deployments must still stop the old app before creating its replacement; an overlapping replacement would otherwise remain unready.
# retain the lock in the supervisor process so tini waits for application shutdown instead of exiting when a separate flock parent receives SIGTERM.
exec flock --no-fork --nonblock --conflict-exit-code 75 /data/cloud-agent.lock \
  setpriv --reuid=1000 --regid=1000 --init-groups \
  node /opt/cloud-agent/runtime.mjs
