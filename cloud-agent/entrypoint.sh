#!/usr/bin/env bash
set -euo pipefail

# acquire shared volume ownership before preparing directories or starting any application process; the supervisor retains ownership after an uncertain shutdown.
exec node /opt/cloud-agent/state-owner.mjs /data/cloud-agent.owner -- \
  /opt/cloud-agent/start-services.sh
