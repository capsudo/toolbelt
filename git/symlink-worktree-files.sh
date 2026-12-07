#!/usr/bin/env bash
set -eu

# require an initial branch checkout; an ordinary branch switch or file checkout does not need setup
if [[ $# -lt 3 || ! $1 =~ ^0+$ || $3 != 1 ]]; then
    exit 0
fi
shift 3

# commands run against the main checkout must read its index, not an index passed to this hook
unset GIT_COMMON_DIR GIT_DIR GIT_INDEX_FILE GIT_PREFIX GIT_WORK_TREE

# the first porcelain record identifies the main checkout; NUL separation preserves its literal path
IFS= read -r -d '' record < <(git worktree list --porcelain -z) || exit 0
main=${record#worktree }
if [[ $main == "$record" || $main -ef . ]]; then
    exit 0
fi

if [[ $(git -C "$main" rev-parse --is-bare-repository) != false ]]; then
    exit 0
fi

for path in "$@"; do
    if [[ ! -e $main/$path || -e $path || -L $path ]]; then
        continue
    fi

    # check the index too: a directory can match an ignore rule and still contain tracked files
    if [[ -n $(git -C "$main" ls-files -- "$path") || -n $(git ls-files -- "$path") ]]; then
        continue
    fi

    if ! git -C "$main" check-ignore -q -- "$path" || ! git check-ignore -q -- "$path"; then
        continue
    fi

    ln -sT -- "$main/$path" "$path"
done
