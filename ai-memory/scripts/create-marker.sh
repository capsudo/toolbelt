#!/bin/sh
# run in the project root, either locally or over incus exec with this script on stdin
set -eu
export LC_ALL=C
marker=.ai-memory.toml
if [ -e "$marker" ] || [ -L "$marker" ]; then
    exit 0
fi

# only accept names that can be used literally in the marker
project=${1-}
case "$project" in
    ''|[!A-Za-z0-9]*|*[!A-Za-z0-9._-]*)
        printf 'invalid ai-memory project name: %s\n' "$project" >&2
        exit 1
        ;;
esac
if [ "${#project}" -gt 128 ]; then
    printf 'ai-memory project name exceeds 128 characters\n' >&2
    exit 1
fi

# publish the complete file without replacing a marker created concurrently
tmp=$(mktemp .ai-memory.toml.XXXXXX)
trap 'rm -f "$tmp"' EXIT
printf 'workspace = "default"\nproject = "%s"\n' "$project" > "$tmp"
ln -T "$tmp" "$marker" || [ -e "$marker" ] || [ -L "$marker" ]
