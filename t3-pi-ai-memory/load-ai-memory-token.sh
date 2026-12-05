#!/bin/sh
set -eu

token_file=$1
shift

if [ -z "${AI_MEMORY_AUTH_TOKEN:-}" ]; then
    if [ ! -f "$token_file" ]; then
        printf 't3-pi-ai-memory: cannot read ai-memory token file (not a regular file): %s\n' "$token_file" >&2
        exit 1
    fi
    if [ ! -r "$token_file" ]; then
        printf 't3-pi-ai-memory: cannot read ai-memory token file: %s\n' "$token_file" >&2
        exit 1
    fi

    # read accepts a final line without a newline but returns nonzero in that case
    IFS= read -r AI_MEMORY_AUTH_TOKEN < "$token_file" || :
    if [ -z "${AI_MEMORY_AUTH_TOKEN:-}" ]; then
        printf 't3-pi-ai-memory: empty ai-memory token file: %s\n' "$token_file" >&2
        exit 1
    fi
    export AI_MEMORY_AUTH_TOKEN
fi

exec "$@"
