#!/usr/bin/env bash
set -euo pipefail

# retain application ownership of the persistent sign-in and link configuration.
if [[ "$(id -u)" != "1000" ]]; then
  printf 'run this script inside the container as UID 1000\n' >&2
  exit 1
fi

base_directory="${T3CODE_HOME:-/data/t3}"

# authorize the existing installation through the native browser approval flow.
t3 connect login \
  --headless --base-dir "$base_directory"

# enable the managed tunnel for the next start of the existing server.
t3 connect link \
  --headless --base-dir "$base_directory"

# inspect the link without starting another server or interrupting active Pi work.
t3 connect status \
  --json --base-dir "$base_directory"
