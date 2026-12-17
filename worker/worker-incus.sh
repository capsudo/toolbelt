# hub-side incus container lifecycle and SSH key helpers sourced by provision-worker.sh.
# expects container_name, hub_host, image_alias, profile_args, profiles_directory, enable_docker, cpu_limit, memory_limit, disk_size, ssh_key_path, ssh_hub, and ssh_hub_stdin to be defined by the caller.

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

# create the container from the published template image or start an existing one, then apply quota overrides.
# Note: sets global `exists` ("yes" or "no") so later steps know whether this container is newly created.
ensure_worker_container() {
  local status=""

  exists="$(ssh_hub "incus info '${container_name}' >/dev/null 2>&1 && printf yes || printf no")"
  if [[ "$exists" == "no" ]]; then
    if ! ssh_hub "incus image info '${image_alias}' >/dev/null 2>&1"; then
      printf 'template image %s not found on %s; run worker/build-template.sh first\n' "$image_alias" "$hub_host" >&2
      exit 1
    fi

    ssh_hub "incus launch '${image_alias}' '${container_name}' ${profile_args[*]}"
  else
    status="$(ssh_hub "incus list '${container_name}' -c s --format csv")"
    if [[ "$status" != "RUNNING" ]]; then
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

  if [[ -n "$disk_size" ]]; then
    ssh_hub "incus config device override '${container_name}' root size='${disk_size}' 2>/dev/null || incus config device set '${container_name}' root size='${disk_size}'"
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
