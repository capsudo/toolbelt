#!/usr/bin/env bash
set -Eeu -o pipefail
trap 'printf "worktree hook test failed at line %s\n" "$LINENO" >&2' ERR

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
export HOME="$scratch/home" XDG_CONFIG_HOME="$scratch/xdg" GIT_CONFIG_NOSYSTEM=1
unset GIT_CONFIG_GLOBAL
mkdir -p "$HOME" "$XDG_CONFIG_HOME/git"

if [[ $# == 2 ]]; then
    cp -- "$1" "$XDG_CONFIG_HOME/git/config"
    cp -- "$2" "$XDG_CONFIG_HOME/git/ignore"
else
    hook_source=$(cd -- "$(dirname -- "$0")/.." && pwd -P)/symlink-worktree-files.sh
    git config --global hook.toolbelt-worktree-files.event post-checkout
    cat > "$scratch/hook" <<WRAPPER
#!/usr/bin/env bash
exec bash '$hook_source' "\$@" codesync .pi AGENTS.md .claude CLAUDE.md .gemini .ai-memory.toml
WRAPPER
    chmod +x -- "$scratch/hook"
    git config --global hook.toolbelt-worktree-files.command "$scratch/hook"
    printf '%s\n' /codesync /.pi /AGENTS.md /.claude /CLAUDE.md /.gemini /.ai-memory.toml .venv/ \
        > "$XDG_CONFIG_HOME/git/ignore"
fi

main="$scratch/main checkout"
git init -q "$main"
git -C "$main" config user.name Fixture
git -C "$main" config user.email fixture@example.invalid
mkdir "$main/.gemini"
printf 'tracked settings\n' > "$main/.gemini/settings.json"
git -C "$main" add -f -- .gemini/settings.json
git -C "$main" commit -qm initial

setup="$scratch/setup"
git -C "$main" worktree add -qb tracked-instructions "$setup"
printf 'branch instructions\n' > "$setup/AGENTS.md"
git -C "$setup" add -f -- AGENTS.md
git -C "$setup" commit -qm instructions
git -C "$main" worktree remove "$setup"

mkdir -- "$main/codesync" "$main/.pi" "$main/.claude" "$main/.venv"
printf 'private instructions\n' > "$main/AGENTS.md"
printf 'memory scope\n' > "$main/.ai-memory.toml"

repo_hook="$main/.git/hooks/post-checkout"
printf '#!/bin/sh\necho repo-hook-ran\n' > "$repo_hook"
chmod +x -- "$repo_hook"

linked="$scratch/new worktree"
checkout_log=$(git -C "$main" worktree add -q --detach "$linked" 2>&1)
if [[ "$checkout_log" != repo-hook-ran ]]; then
    printf '%s\n' "$checkout_log" >&2
    exit 1
fi

for path in codesync .pi AGENTS.md .claude .ai-memory.toml; do
    test "$(readlink -- "$linked/$path")" = "$main/$path"
    git -C "$linked" check-ignore -q -- "$path"
done
test ! -L "$linked/CLAUDE.md"
test ! -L "$linked/.gemini"
test ! -e "$linked/.venv"

mkdir "$scratch/custom hooks"
cp -- "$repo_hook" "$scratch/custom hooks/post-checkout"
git -C "$main" config core.hooksPath "$scratch/custom hooks"
tracked_linked="$scratch/tracked instructions"
checkout_log=$(git -C "$main" worktree add -q "$tracked_linked" tracked-instructions 2>&1)
test "$checkout_log" = repo-hook-ran
test "$(cat -- "$tracked_linked/AGENTS.md")" = 'branch instructions'
test ! -L "$tracked_linked/AGENTS.md"
test -L "$tracked_linked/.pi"

rm -- "$linked/AGENTS.md"
ln -sT -- "$scratch/missing" "$linked/AGENTS.md"
zero=0000000000000000000000000000000000000000
git -C "$linked" hook run post-checkout -- "$zero" "$(git -C "$linked" rev-parse HEAD)" 1
test "$(readlink -- "$linked/AGENTS.md")" = "$scratch/missing"

printf 'worktree symlinks, ignores and existing hooks verified\n'
