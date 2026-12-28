#!/usr/bin/env bash
set -euo pipefail

if (( $# > 2 )); then
    printf 'usage: toolbelt-memory-init [<directory> [<project>]]\n' >&2
    exit 1
fi

writer="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/create-marker.sh"
directory=${1-.}
if [[ ! -d "$directory" ]]; then
    printf 'project directory not found: %s\n' "$directory" >&2
    exit 1
fi

# use the first worktree record (main checkout), never a branch or subdirectory name
if git -C "$directory" rev-parse --git-dir >/dev/null 2>&1; then
    root=$(git -C "$directory" rev-parse --show-toplevel)
    IFS= read -r -d '' record < <(git -C "$root" worktree list --porcelain -z)
    main=${record#worktree }
    if [[ $(git -C "$main" rev-parse --is-bare-repository) != false ]]; then
        printf 'no main checkout for %s\n' "$root" >&2
        exit 1
    fi
else
    root=$(realpath -- "$directory")
    main=$root
fi

if [[ $main == / || $main -ef $HOME ]]; then
    printf 'refusing to set a project scope for %s\n' "$main" >&2
    exit 1
fi

# don't shadow an existing scope between the checkout and home
find_marker() {
    local dir=$1
    while true; do
        if [[ -e $dir/.ai-memory.toml || -L $dir/.ai-memory.toml ]]; then
            printf '%s\n' "$dir/.ai-memory.toml"
            return 0
        elif [[ $dir != "$home"/* ]]; then
            return 1
        fi
        dir=${dir%/*}
    done
}

home=$(realpath -- "$HOME")
folder=${main##*/}
project=${2-${folder%-setup}}
if ! marker=$(find_marker "$root"); then
    if [[ $root -ef $main ]] || ! marker=$(find_marker "$main"); then
        (cd -- "$main" && "$BASH" "$writer" "$project")
        marker=$main/.ai-memory.toml
    fi

    # the post-checkout hook can't link a marker that didn't exist when the worktree was created
    if [[ ! $root -ef $main && -f $marker ]]; then
        ln -sT -- "$marker" "$root/.ai-memory.toml"
    fi
fi

mkdir -p -- "$main.worktrees"
printf 'marker: %s\nworktrees: %s.worktrees\n' "$marker" "$main"
