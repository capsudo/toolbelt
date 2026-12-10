#!/usr/bin/env bash
set -euo pipefail

# acquire shared volume ownership before preparing directories or starting any application process; the supervisor retains ownership after an uncertain shutdown.
exec node /opt/worker/state-owner.mjs /data/worker.owner -- \
  /opt/worker/start-services.sh
