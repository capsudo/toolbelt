#!/usr/bin/env bash
set -euo pipefail

ruler_cli=$1
output=$2
shift 2

project=$(mktemp -d)
trap 'rm -rf -- "$project"' EXIT
mkdir -p "$project/.ruler/skills" "$output"
printf '# Toolbelt skill build\n' > "$project/.ruler/AGENTS.md"

skill_names=()
for skill in "$@"; do
  if [[ -f "$skill" && "$skill" == *.md ]]; then
    name=$(basename -- "$skill" .md)
    # stage a flat <name>.md skill file as <name>/SKILL.md for ruler
    mkdir -p "$project/.ruler/skills/$name"
    install -m 644 -- "$skill" "$project/.ruler/skills/$name/SKILL.md"
  else
    test -f "$skill/SKILL.md"
    name=${skill##*/}
    # add owner write permission before extraction so read-only Nix store directories can be cleaned up without dropping executable bits
    tar -cf - --mode=u+w -C "$(dirname -- "$skill")" -- "$name" |
      tar -xf - -C "$project/.ruler/skills"
  fi
  skill_names+=("$name")
done

node "$ruler_cli" apply --project-root "$project" \
  --agents pi --no-gitignore --no-mcp --skills

for name in "${skill_names[@]}"; do
  test -f "$project/.pi/skills/$name/SKILL.md"
  cp -R -- "$project/.pi/skills/$name" "$output/"
done
