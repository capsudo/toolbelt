#!/usr/bin/env bash
set -euo pipefail

ruler_cli=$1
output=$2
shift 2

project=$(mktemp -d)
trap 'rm -rf -- "$project"' EXIT
mkdir -p "$project/.ruler/skills" "$output"
printf '# Toolbelt skill build\n' > "$project/.ruler/AGENTS.md"

for skill in "$@"; do
  test -f "$skill/SKILL.md"
  # add owner write permission before extraction so read-only Nix store directories can be cleaned up without dropping executable bits
  tar -cf - --mode=u+w -C "$(dirname -- "$skill")" -- "${skill##*/}" |
    tar -xf - -C "$project/.ruler/skills"
done

node "$ruler_cli" apply --project-root "$project" \
  --agents pi --no-gitignore --no-mcp --skills

for skill in "$@"; do
  name=${skill##*/}
  test -f "$project/.pi/skills/$name/SKILL.md"
  cp -R -- "$project/.pi/skills/$name" "$output/"
done
