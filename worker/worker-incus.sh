# hub-side incus container lifecycle and SSH key helpers sourced by provision-worker.sh.
# expects container_name, hub_host, image_alias, profile_args, profiles_directory, enable_docker, cpu_limit, memory_limit, root_quota, data_quota, ssh_key_path, ssh_hub, and ssh_hub_stdin to be defined by the caller.

default_data_quota=15GiB

# create or update one incus profile on the hub from a local JSON file.
sync_profile() {
  local profile_name="$1"
  local profile_file="$2"

  if [[ ! -f "$profile_file" ]]; then
    printf 'missing profile definition: %s\n' "$profile_file" >&2
    exit 1
  fi

  # redirect /dev/null into show and create so only profile edit consumes the JSON stdin.
  ssh_hub_stdin \
    "incus profile show ${profile_name} </dev/null >/dev/null 2>&1 || incus profile create ${profile_name} </dev/null; incus profile edit ${profile_name}" \
    < "$profile_file"
}

# sync the base worker profile and optional docker add-on profile onto the hub.
sync_worker_profiles() {
  sync_profile worker "${profiles_directory}/worker.json"
  if [[ "$enable_docker" == true ]]; then
    sync_profile worker-docker "${profiles_directory}/worker-docker.json"
  fi
}

# require a detached volume for launch, or the worker as its only user when resizing an attached volume
ensure_worker_data_volume() {
  local attachment="${1:-}" volume_action
  volume_action="$(ssh_hub "incus query '/1.0/storage-pools/default/volumes/custom?recursion=1'" | jq -er \
    --arg name "$data_volume" --arg project "$project_name" --arg attachment "$attachment" '
      map(select(.name == $name)) |
      if length == 0 and $attachment == "" then "create"
      elif length == 1 and (.[0] | .type == "custom" and .content_type == "filesystem"
        and .config["user.toolbelt.project"] == $project
        and (if $attachment == "" then (.used_by // []) == []
             else .used_by == [$attachment] or .used_by == [($attachment + "?project=default")] end)) then "reuse"
      else error("cannot use \($name): check project ownership, volume type and current attachments") end')"

  if [[ "$volume_action" == create ]]; then
    ssh_hub "incus storage volume create default '${data_volume}' size='${data_quota:-$default_data_quota}' user.toolbelt.project='${project_name}'"
  else
    printf '  Reusing default/%s\n' "$data_volume" >&2
    if [[ -n "$data_quota" ]]; then
      ssh_hub "incus storage volume set default '${data_volume}' size='${data_quota}'"
    fi
  fi
}

# attach the disk at launch so T3 and codesync never start with a temporary home
launch_worker_with_data() {
  local fingerprint
  # require a template with worker-data.service so the checkout is mounted before codesync starts
  if ! fingerprint="$(ssh_hub 'incus image list --format json' | jq -er --arg image "$image_alias" '
    [ .[] | select(any(.aliases[]?; .name == $image) or .fingerprint == $image) ] |
    select(length == 1) | .[0] | select(.properties["toolbelt.data"] == "1") | .fingerprint')"; then
    printf 'template %s with toolbelt.data=1 not found on %s; check worker/build-template.sh\n' "$image_alias" "$hub_host" >&2
    exit 1
  fi

  ensure_worker_data_volume
  # custom disks are required and independent (dependent=false) by default
  jq -n --arg volume "$data_volume" '{
    config: { "user.toolbelt.data": $volume },
    devices: { data: { type: "disk", pool: "default", source: $volume, path: "/home" } }
  }' | ssh_hub_stdin "incus launch '${fingerprint}' '${container_name}' ${profile_args[*]}"
}

# create the container from the published template image or start an existing one, then apply quota overrides.
ensure_worker_container() {
  local instance status
  instance="$(ssh_hub "incus list '${container_name}' --format json" | jq -ec --arg name "$container_name" '
    map(select(.name == $name)) |
    if length == 0 then {}
    elif length == 1 and .[0].type == "container" and (.[0].profiles | index("worker")) then .[0]
    else error("expected a worker container named \($name)") end')"

  if [[ "$instance" == '{}' ]]; then
    launch_worker_with_data
  else
    # check the configured volume against the attached disk before starting the worker
    if jq -e '.config["user.toolbelt.data"] == null and .expanded_devices.data == null' <<< "$instance" >/dev/null; then
      if [[ -n "$data_quota" ]]; then
        printf 'cannot apply --data-quota: no data volume attached to %s\n' "$container_name" >&2
        exit 1
      fi
      printf 'warning: no data volume attached to %s; files on the root disk will be lost on deletion\n' "$container_name" >&2
      data_volume=''
    elif ! jq -e --arg volume "$data_volume" '
      .config["user.toolbelt.data"] == $volume and (.expanded_devices.data |
        .type == "disk" and .pool == "default" and .path == "/home" and .source == $volume
        and (.dependent // "false") == "false" and (.required // "true") == "true")' <<< "$instance" >/dev/null; then
      printf 'expected an independent default/%s disk mounted at /home on %s\n' "$data_volume" "$container_name" >&2
      exit 1
    fi

    if [[ -n "$data_quota" ]]; then
      ensure_worker_data_volume "/1.0/instances/${container_name}"
    fi

    status="$(jq -er .status <<< "$instance")"
    if [[ "$status" != Running ]]; then
      ssh_hub "incus start '${container_name}'"
    fi
  fi

  # apply optional per-project cgroup and storage quota overrides.
  if [[ -n "$cpu_limit" ]]; then
    ssh_hub "incus config set '${container_name}' limits.cpu='${cpu_limit}'"
  fi

  if [[ -n "$memory_limit" ]]; then
    ssh_hub "incus config set '${container_name}' limits.memory='${memory_limit}'"
  fi

  if [[ -n "$root_quota" ]]; then
    ssh_hub "incus config device override '${container_name}' root size='${root_quota}' 2>/dev/null || incus config device set '${container_name}' root size='${root_quota}'"
  fi
}

# wait for IPv4 networking and systemd inside the container before configuring SSH keys or enrolling tailscale.
wait_for_worker_networking() {
  ssh_hub "set -euo pipefail
    for _ in \$(seq 1 60); do
      ip4=\$(incus list '${container_name}' -c 4 --format csv | awk '{ print \$1 }')
      if [[ -n \"\$ip4\" ]]; then break; fi
      sleep 1
    done
    incus exec '${container_name}' -- sh -eu -c '
      export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
      for _ in \$(seq 1 60); do
        state=\$(systemctl is-system-running 2>/dev/null || true)
        if [ \"\$state\" = running ] || [ \"\$state\" = degraded ]; then exit 0; fi
        sleep 1
      done
      exit 1
    '
  "

  if [[ -n "$data_volume" ]]; then
    if ! ssh_hub "incus exec '${container_name}' -- sh -eu -c '
      export PATH=/run/current-system/sw/bin:\$PATH
      mountpoint -q /home
      test -d /home/worker
      test ! -L /home/worker
      mountpoint -q ${project_dir}
      mountpoint -q ${worktrees_dir}
      test /home/checkout -ef ${project_dir}
      test /home/worktrees -ef ${worktrees_dir}
    '"; then
      printf 'worker data mounts unavailable; check worker-data.service on %s\n' "$container_name" >&2
      exit 1
    fi
  fi
}

# authorize workstation SSH public key(s) for the worker account without duplicating entries.
authorize_worker_ssh_keys() {
  # resolve workstation SSH public key(s) from the selected file, or fall back to ssh-add -L when using an SSH agent.
  local ssh_public_keys=""
  if [[ -n "$ssh_key_path" ]]; then
    ssh_public_keys="$(cat "$ssh_key_path")"
  elif command -v ssh-add >/dev/null 2>&1; then
    ssh_public_keys="$(ssh-add -L 2>/dev/null || true)"
  fi

  if [[ -n "$ssh_public_keys" ]]; then
    printf '%s\n' "$ssh_public_keys" | ssh_hub_stdin "incus exec '${container_name}' -- sh -eu -c '
      export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
      install -d -m 0700 -o worker -g users /home/worker/.ssh
      touch /home/worker/.ssh/authorized_keys
      chown worker:users /home/worker/.ssh/authorized_keys
      chmod 0600 /home/worker/.ssh/authorized_keys
      while IFS= read -r key; do
        [ -n \"\$key\" ] || continue
        grep -Fxq \"\$key\" /home/worker/.ssh/authorized_keys || printf \"%s\\n\" \"\$key\" >> /home/worker/.ssh/authorized_keys
      done
    '"
  fi
}
