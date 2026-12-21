#!/usr/bin/env bash
set -euo pipefail

output=$1
shift
mkdir -p "$output/skills"

for skill in "$@"; do
  if [[ -f "$skill" && "$skill" == *.md ]]; then
    name=$(basename -- "$skill" .md)
    # stage a flat <name>.md skill file as <name>/SKILL.md for ruler
    mkdir -p "$output/skills/$name"
    install -m 644 -- "$skill" "$output/skills/$name/SKILL.md"
  else
    test -f "$skill/SKILL.md"
    name=${skill##*/}
    # add owner write permission before extraction so read-only Nix store directories can be cleaned up without dropping executable bits
    tar -cf - --mode=u+w -C "$(dirname -- "$skill")" -- "$name" |
      tar -xf - -C "$output/skills"
  fi
done
