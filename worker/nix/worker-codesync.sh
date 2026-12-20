# installed as worker-codesync in the nixos worker image
set -euo pipefail
umask 077

fail() {
  printf 'codesync: %s\n' "$1" >&2
  exit 1
}

state="$HOME/.local/state/worker-codesync"
mkdir -p "$state"

# serialize provisioning with the service so both use the same bisync listings
exec 9>"$state/lock"
flock -w 120 9 || fail 'another sync is still running'

mode="${1:-}"
case "$mode" in
  prepare|setup) root="${2:?missing project directory}" ;;
  run) IFS= read -r root < "$state/project" ;;
  *) fail 'expected prepare, setup or run' ;;
esac
project="${root##*/}"
[[ "$project" =~ ^[a-z0-9][a-z0-9-]{0,48}$ ]] || fail 'invalid project name'
folder="$root/codesync"
remote="pcloud:codesync/$project"

[[ -d "$root" && ! -L "$root" ]] || fail "missing or symlinked project: $root"
[[ ! -L "$folder" ]] || fail "$folder must not be a symlink"
if [[ -f "$state/project" ]]; then
  [[ "$(< "$state/project")" == "$root" ]] || fail 'configured for another project'
  [[ -d "$folder" ]] || fail "missing sync folder: $folder"
fi

mkdir -p "$folder"
if [[ -e "$root/.git" ]]; then
  tracked="$(git -C "$root" ls-files -- codesync)"
  [[ -z "$tracked" ]] || fail 'refusing to sync tracked codesync files'
  if ! git -C "$root" check-ignore -q -- codesync; then
    [[ "$mode" != run ]] || fail 'codesync is no longer ignored by git'
    exclude="$(git -C "$root" rev-parse --path-format=absolute --git-path info/exclude)"
    mkdir -p "$(dirname "$exclude")"
    printf '\n/codesync\n' >> "$exclude"
    git -C "$root" check-ignore -q -- codesync || fail 'git does not ignore codesync'
  fi
fi

if [[ "$mode" == prepare ]]; then
  exit 0
fi

export RCLONE_CONFIG="$state/rclone.conf"
if [[ "$mode" == setup ]]; then
  config="$(mktemp "$state/config.XXXXXXXX")"
  trap 'rm -f -- "$config"' EXIT
  cat > "$config"
  [[ -s "$config" ]] || fail 'empty pCloud config'
  mv -fT "$config" "$RCLONE_CONFIG"
fi

# keep both versions on conflicts and back up deletions outside the synced folders
bisync() {
  local stamp
  stamp="$(date -u +%Y%m%dT%H%M%S.%N)"
  rclone bisync "$folder" "$remote" \
    --workdir "$state/bisync" --check-access \
    --resilient --recover --max-lock 2m --max-delete 50 --conflict-resolve none \
    --backup-dir1 "$state/backups/$stamp" \
    --backup-dir2 "pcloud:codesync-backups/$project/$stamp" \
    --log-level INFO "$@"
}

if [[ "$mode" == run ]]; then
  [[ -f "$state/verified" ]] || fail 'setup not verified'
  bisync
  exit 0
fi

if [[ ! -f "$state/initialized" ]]; then
  # reserve the first merge before changing either tree so an interrupted resync is never repeated automatically
  [[ ! -e "$state/initial" ]] || fail "incomplete first sync; inspect $state/initial before recovery"
  rclone mkdir "$remote"
  mkdir "$state/initial"
  rclone copy "$folder" "$state/initial/local"
  rclone copy "$remote" "$state/initial/pcloud"

  # --check-access requires a sentinel on each side before the first merge
  if [[ ! -e "$folder/RCLONE_TEST" && ! -L "$folder/RCLONE_TEST" ]]; then
    printf 'codesync access check\n' > "$folder/RCLONE_TEST"
  fi
  [[ -f "$folder/RCLONE_TEST" && ! -L "$folder/RCLONE_TEST" ]] || fail 'invalid RCLONE_TEST'
  rclone copyto "$folder/RCLONE_TEST" "$remote/RCLONE_TEST" --ignore-existing
  bisync --resync --resync-mode newer --dry-run
  bisync --resync --resync-mode newer
  touch "$state/initialized"
else
  bisync
fi

if [[ ! -f "$state/verified" ]]; then
  # use distinct files so neither transfer can pass with a stale copy
  outbound="$(mktemp "$folder/.codesync-verify-XXXXXXXX")"
  inbound="${outbound##*/}-remote"
  printf 'from-worker\n' > "$outbound"
  printf 'from-pcloud\n' | rclone rcat "$remote/$inbound"
  bisync
  [[ "$(rclone cat "$remote/${outbound##*/}")" == from-worker ]] || fail 'upload verification failed'
  [[ "$(< "$folder/$inbound")" == from-pcloud ]] || fail 'download verification failed'

  # remove one probe at a time to stay within the deletion limit on an otherwise empty project
  rm -- "$outbound"
  bisync
  rm -- "$folder/$inbound"
  bisync
  rclone check "$folder" "$remote" --size-only
  printf '%s\n' "$root" > "$state/project"
  touch "$state/verified"
fi
printf 'codesync: %s <-> %s\n' "$folder" "$remote"
