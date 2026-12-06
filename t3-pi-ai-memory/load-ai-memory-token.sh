#!/bin/sh
set -eu

token_file=$1
shift

if [ -z "${AI_MEMORY_AUTH_TOKEN:-}" ]; then
    token_problem=
    if [ ! -f "$token_file" ]; then
        token_problem='cannot read ai-memory token file (not a regular file)'
    elif [ ! -r "$token_file" ]; then
        token_problem='cannot read ai-memory token file'
    else
        # read accepts a final line without a newline but returns nonzero in that case
        IFS= read -r AI_MEMORY_AUTH_TOKEN < "$token_file" || :
        if [ -z "${AI_MEMORY_AUTH_TOKEN:-}" ]; then
            token_problem='empty ai-memory token file'
        fi
    fi

    # if token-loading fails, add `TOOLBELT_AI_MEMORY_DISABLED=1` flag
    # Note: this flag should be read by ai-memory extension (so it does not try a different credential on its own)
    if [ -n "$token_problem" ]; then
        printf 'load-ai-memory-token: warning: %s: %s; ai-memory could not be loaded\n' "$token_problem" "$token_file" >&2
        unset AI_MEMORY_AUTH_TOKEN
        export TOOLBELT_AI_MEMORY_DISABLED=1
    # otherwise export AI_MEMORY_AUTH_TOKEN env var which is used by ai-memory extension
    else
        export AI_MEMORY_AUTH_TOKEN
    fi
fi

exec "$@"
