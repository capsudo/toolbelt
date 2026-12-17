#!/usr/bin/env bash
# run on the hub to sync incus profiles from github and rebuild worker containers.
set -euo pipefail

script_path="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/$(basename -- "${BASH_SOURCE[0]}")"
original_args=("$@")

target_worker=""
toolbelt_repo="capsudo/toolbelt"
toolbelt_ref="master"
sync_profiles=true
update_config=true
self_update=true
print_plan=false

usage() {
  cat <<'USAGE'
Usage: update-workers.sh [options]

Options:
  --worker <name>        update one worker (<project> or <project>-worker); omit for all workers
  --repo <owner/repo>    github toolbelt repository (default: capsudo/toolbelt)
  --ref <git-ref>        git branch, tag, or commit to pull from (default: master)
  --no-profiles          skip syncing incus profiles on the hub
  --no-config            skip running nixos-rebuild switch inside workers
  --skip-self-update     skip checking github for a newer update-workers.sh before running
  --print-plan           validate arguments and print planned values without running updates
  -h, --help             show this help message
USAGE
}

# 1. parse and validate CLI options
while [[ $# -gt 0 ]]; do
  case "$1" in
    --worker)
      if [[ $# -lt 2 ]]; then printf 'missing value for --worker\n' >&2; exit 1; fi
      target_worker="$2"
      shift 2
      ;;
    --repo)
      if [[ $# -lt 2 ]]; then printf 'missing value for --repo\n' >&2; exit 1; fi
      toolbelt_repo="$2"
      shift 2
      ;;
    --ref)
      if [[ $# -lt 2 ]]; then printf 'missing value for --ref\n' >&2; exit 1; fi
      toolbelt_ref="$2"
      shift 2
      ;;
    --no-profiles)
      sync_profiles=false
      shift
      ;;
    --no-config)
      update_config=false
      shift
      ;;
    --skip-self-update)
      self_update=false
      shift
      ;;
    --print-plan)
      print_plan=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      printf 'unknown option: %s\n' "$1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ ! "$toolbelt_repo" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]]; then
  printf 'invalid github repository (expected owner/repo): %s\n' "$toolbelt_repo" >&2
  exit 1
fi

if [[ ! "$toolbelt_ref" =~ ^[A-Za-z0-9._/-]+$ || "$toolbelt_ref" == *".."* ]]; then
  printf 'invalid git ref: %s\n' "$toolbelt_ref" >&2
  exit 1
fi

if [[ -n "$target_worker" ]]; then
  # normalize a bare project name to its <project>-worker container name
  if [[ "$target_worker" != *-worker ]]; then
    target_worker="${target_worker}-worker"
  fi
  if [[ ! "$target_worker" =~ ^[a-z0-9][a-z0-9-]*-worker$ ]]; then
    printf 'invalid worker name: %s\n' "$target_worker" >&2
    exit 1
  fi
fi

if [[ "$sync_profiles" == false && "$update_config" == false ]]; then
  printf 'nothing to update (--no-profiles and --no-config cannot both be set)\n' >&2
  exit 1
fi

if [[ "$print_plan" == true ]]; then
  printf 'target=%s\nrepo=%s\nref=%s\nsync_profiles=%s\nupdate_config=%s\nself_update=%s\n' \
    "${target_worker:-all}" \
    "$toolbelt_repo" \
    "$toolbelt_ref" \
    "$sync_profiles" \
    "$update_config" \
    "$self_update"
  exit 0
fi

# 2. check required hub executables separately so missing dependencies fail with a clear message
if [[ "$self_update" == true || "$sync_profiles" == true ]]; then
  if ! command -v curl >/dev/null 2>&1; then
    printf 'required command is missing: curl\n' >&2
    exit 1
  fi
fi

if ! command -v incus >/dev/null 2>&1; then
  printf 'required command is missing: incus\n' >&2
  exit 1
fi

if [[ "$update_config" == true ]] && ! command -v jq >/dev/null 2>&1; then
  printf 'required command is missing: jq\n' >&2
  exit 1
fi

hub_tmp_dir="$(mktemp -d)"
tmp_script=""
trap 'rm -rf "$hub_tmp_dir" "$tmp_script"' EXIT

# 3. check github for a newer update-workers.sh; if changed, validate, replace atomically, and re-exec once
if [[ "$self_update" == true ]]; then
  script_url="https://raw.githubusercontent.com/${toolbelt_repo}/${toolbelt_ref}/worker/update-workers.sh"
  tmp_script="$(dirname -- "$script_path")/.update-workers.sh.tmp.$$"

  curl "$script_url" \
    --fail \
    --silent --show-error \
    --location \
    --max-time 30 \
    --output "$tmp_script"

  if ! cmp -s "$tmp_script" "$script_path"; then
    bash -n "$tmp_script"
    chmod 755 "$tmp_script"
    mv -f "$tmp_script" "$script_path"
    rm -rf "$hub_tmp_dir"
    printf 'updated script: %s; re-running with updated version...\n' "$script_path"
    exec "$script_path" --skip-self-update "${original_args[@]}"
  else
    rm -f "$tmp_script"
    tmp_script=""
  fi
fi

# fetch a profile JSON from github into a temporary file so a failed download never overwrites the existing profile
sync_hub_profile() {
  local profile_name="$1"
  local profile_url="https://raw.githubusercontent.com/${toolbelt_repo}/${toolbelt_ref}/worker/profiles/${profile_name}.json"
  local tmp_profile="${hub_tmp_dir}/${profile_name}.json"

  curl "$profile_url" \
    --fail \
    --silent --show-error \
    --location \
    --max-time 30 \
    --output "$tmp_profile"

  # redirect /dev/null into show and create so only profile edit consumes the JSON stdin
  incus profile show "$profile_name" </dev/null >/dev/null 2>&1 || incus profile create "$profile_name" </dev/null
  incus profile edit "$profile_name" < "$tmp_profile"
  printf 'synced incus profile: %s\n' "$profile_name"
}

# read the sha256 of managed T3 settings inside a container; prints empty string when absent
read_t3_settings_hash() {
  local container_name="$1"

  incus exec "$container_name" -- sh -c '
    export PATH=/run/wrappers/bin:/run/current-system/sw/bin:$PATH
    if [ -f /home/worker/.config/toolbelt/t3-settings.json ]; then
      sha256sum /home/worker/.config/toolbelt/t3-settings.json | cut -d" " -f1
    fi
  ' </dev/null 2>/dev/null || true
}

# select the flake reference for a worker; returns worker-config#<target> when registered on default repo/ref, otherwise github:...
resolve_worker_flake_ref() {
  local container_name="$1"
  local flake_target="$2"

  if [[ "$toolbelt_repo" == "capsudo/toolbelt" && "$toolbelt_ref" == "master" ]] && \
     incus exec "$container_name" -- /run/current-system/sw/bin/grep -q '"worker-config"' /etc/nix/registry.json </dev/null 2>/dev/null; then
    printf 'worker-config#%s' "$flake_target"
  else
    printf 'github:%s/%s?dir=worker/nix#%s' "$toolbelt_repo" "$toolbelt_ref" "$flake_target"
  fi
}

# rebuild one running worker container and restart t3-server if managed T3 settings changed
update_worker_container() {
  local container_name="$1"
  local flake_target="$2"
  local before_hash=""
  local after_hash=""
  local flake_ref=""

  # 5a. record current managed T3 settings hash and resolve the flake reference
  before_hash="$(read_t3_settings_hash "$container_name")"
  flake_ref="$(resolve_worker_flake_ref "$container_name" "$flake_target")"

  # 5b. run nixos-rebuild switch inside the container and clear any leftover pending-update marker
  printf 'updating worker %s (%s)...\n' "$container_name" "$flake_ref"
  incus exec "$container_name" -- sh -eu -c '
    export PATH=/run/wrappers/bin:/run/current-system/sw/bin:$PATH
    nixos-rebuild switch \
      --flake "$1" \
      --refresh \
      --accept-flake-config \
      --option max-jobs 1 \
      --option cores 1
    rm -f /var/lib/toolbelt/pending-update
  ' _ "$flake_ref" </dev/null

  # 5c. restart t3-server only when managed T3 settings changed
  after_hash="$(read_t3_settings_hash "$container_name")"
  if [[ -n "$after_hash" && "$after_hash" != "$before_hash" ]]; then
    printf 'restarting t3-server in %s (managed T3 settings changed)...\n' "$container_name"
    incus exec \
      --user 1000 --group 100 \
      --env HOME=/home/worker \
      --env XDG_RUNTIME_DIR=/run/user/1000 \
      --env DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus \
      "$container_name" -- \
      /run/current-system/sw/bin/systemctl --user restart t3-server.service </dev/null
  fi

  printf 'updated worker: %s\n' "$container_name"
}

# push /var/lib/toolbelt/pending-update into a stopped container so toolbelt-pending-update.service rebuilds it on next boot
mark_stopped_worker_for_update() {
  local container_name="$1"
  local flake_target="$2"
  local flake_ref=""
  local marker_file="${hub_tmp_dir}/pending-update-${container_name}"

  if [[ "$toolbelt_repo" == "capsudo/toolbelt" && "$toolbelt_ref" == "master" ]]; then
    flake_ref="worker-config#${flake_target}"
  else
    flake_ref="github:${toolbelt_repo}/${toolbelt_ref}?dir=worker/nix#${flake_target}"
  fi

  printf '%s\n' "$flake_ref" > "$marker_file"
  incus file push \
    --create-dirs \
    --uid 0 --gid 0 --mode 0644 \
    "$marker_file" \
    "${container_name}/var/lib/toolbelt/pending-update" </dev/null
  printf 'flagged stopped worker for update on next boot: %s (%s)\n' "$container_name" "$flake_ref"
}

# 4. sync incus profiles on the hub from github
if [[ "$sync_profiles" == true ]]; then
  sync_hub_profile worker
  sync_hub_profile worker-docker
fi

# 5. discover worker containers and rebuild each running one
if [[ "$update_config" == true ]]; then
  # discover containers attached to the worker profile and matching *-worker, excluding template builders
  workers_tsv="$(incus list --format json </dev/null | jq -r --arg target "$target_worker" '
    .[]
    | select(((.profiles // []) | index("worker")) != null)
    | select(.name | endswith("-worker"))
    | select($target == "" or .name == $target)
    | [
        .name,
        (.status // ""),
        (if ((.profiles // []) | index("worker-docker")) != null then "worker-docker" else "worker" end)
      ]
    | @tsv
  ')"

  if [[ -z "$workers_tsv" ]]; then
    if [[ -n "$target_worker" ]]; then
      printf 'worker container not found on hub: %s\n' "$target_worker" >&2
      exit 1
    else
      printf 'no worker containers found on hub\n'
      exit 0
    fi
  fi

  updated_count=0
  flagged_count=0
  while IFS=$'\t' read -r container_name container_status flake_target; do
    if [[ "$container_status" != "Running" ]]; then
      mark_stopped_worker_for_update "$container_name" "$flake_target"
      flagged_count=$((flagged_count + 1))
    else
      update_worker_container "$container_name" "$flake_target"
      updated_count=$((updated_count + 1))
    fi
  done <<< "$workers_tsv"

  printf 'worker config updates complete: %d updated, %d flagged for next boot\n' "$updated_count" "$flagged_count"
fi
