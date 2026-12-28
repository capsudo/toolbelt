# use the incus hostname because the template is shared by all projects
set -euo pipefail
name=$(< /proc/sys/kernel/hostname)
if [[ ! "$name" =~ ^([a-z0-9][a-z0-9-]{0,48})-worker$ ]]; then
  printf 'unexpected worker hostname: %s\n' "$name" >&2
  exit 1
fi
project="${BASH_REMATCH[1]}"

# keep absolute paths in git worktree metadata valid across container recreation
bind_directory() {
  local source="$1" target="$2" entries
  if [[ -L "$source" || -L "$target" ]]; then
    printf 'refusing symlink for worker data: %s or %s\n' "$source" "$target" >&2
    exit 1
  fi
  if [[ "$source" -ef "$target" ]]; then
    return
  fi
  if [[ -d "$target" ]]; then
    entries="$(ls -Ab -- "$target")"
    if [[ -n "$entries" ]]; then
      printf 'refusing to cover existing worker files at %s\n' "$target" >&2
      exit 1
    fi
  fi

  install -d -m 0755 -o worker -g users "$source"
  mkdir -p "$target"
  mount --bind "$source" "$target"
}

bind_directory /home/checkout "/$project"
bind_directory /home/worktrees "/$project.worktrees"
