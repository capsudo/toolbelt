# remote T3 server configuration, project registration, and pairing helpers sourced by provision-worker.sh.
# expects container_name, project_name, project_dir, worktrees_dir, exists, tailscale_fqdn, and ssh_hub to be defined by the caller.

# wait for the loopback T3 Code server inside the container to respond on port 3773.
wait_for_t3_server() {
  ssh_hub "incus exec '${container_name}' -- sh -eu -c '
    export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
    for _ in \$(seq 1 60); do
      if curl --silent --fail --max-time 2 http://127.0.0.1:3773/ >/dev/null 2>&1; then exit 0; fi
      sleep 1
    done
    exit 1
  '"
}

# configure T3 label, project/worktrees directories, worktreesDirectory setting, and reset or restart t3-server when needed.
configure_worker_t3() {
  local label_changed=""
  local worktrees_changed=""

  # wait for the loopback T3 Code server inside the container before configuring its label and exposing it via Tailscale Serve.
  wait_for_t3_server

  # set PRETTY_HOSTNAME in /etc/machine-info so T3 reports the worker as <project>-worker instead of the NixOS default hostname.
  label_changed="$(ssh_hub "incus exec '${container_name}' -- sh -eu -c '
    export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
    target=/etc/machine-info
    desired=\"PRETTY_HOSTNAME=${container_name}\"
    if [ -f \"\$target\" ] && grep -Fxq \"\$desired\" \"\$target\"; then
      printf no
      exit 0
    fi
    tmp=\"\$target.tmp.\$\$\"
    trap \"rm -f \$tmp\" EXIT
    if [ -f \"\$target\" ]; then
      grep -v \"^PRETTY_HOSTNAME=\" \"\$target\" > \"\$tmp\" || true
    fi
    printf \"%s\\n\" \"\$desired\" >> \"\$tmp\"
    chmod 0644 \"\$tmp\"
    mv -f \"\$tmp\" \"\$target\"
    printf yes
  '")"

  # create /<project> and /<project>.worktrees owned by worker so git clones, T3 worktrees, and VS Code worktrees share one layout.
  ssh_hub "incus exec '${container_name}' -- sh -eu -c '
    export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
    install -d -m 0755 -o worker -g users \"${project_dir}\" \"${worktrees_dir}\"
  '"

  # point T3 worktrees at /<project>.worktrees so T3 and VS Code create worktrees in the same directory.
  worktrees_changed="$(ssh_hub "incus exec --user 1000 --group 100 --env HOME=/home/worker '${container_name}' -- sh -eu -c '
    export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
    settings=/home/worker/.t3/userdata/settings.json
    desired=\"${worktrees_dir}\"
    mkdir -p /home/worker/.t3/userdata
    chmod 0700 /home/worker/.t3/userdata
    current=\"\"
    if [ -f \"\$settings\" ]; then
      current=\$(jq -r \".worktreesDirectory // empty\" \"\$settings\")
    fi
    if [ \"\$current\" = \"\$desired\" ]; then
      printf no
      exit 0
    fi
    tmp=\"\$settings.tmp.\$\$\"
    trap \"rm -f \$tmp\" EXIT
    if [ -f \"\$settings\" ]; then
      jq --arg dir \"\$desired\" \".worktreesDirectory = \\\$dir\" \"\$settings\" > \"\$tmp\"
    else
      jq -n --arg dir \"\$desired\" \"{worktreesDirectory: \\\$dir}\" > \"\$tmp\"
    fi
    chmod 0600 \"\$tmp\"
    mv -f \"\$tmp\" \"\$settings\"
    printf yes
  '")"

  # reset any baked-in T3 identity on brand-new containers (and restart t3-server when identity, label, or worktrees config changed).
  if [[ "$exists" == "no" ]]; then
    ssh_hub "incus exec --user 1000 --group 100 --env HOME=/home/worker --env XDG_RUNTIME_DIR=/run/user/1000 --env DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus '${container_name}' -- sh -eu -c '
      export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
      systemctl --user stop t3-server.service
      rm -rf /home/worker/.t3/userdata/environment-id /home/worker/.t3/userdata/anonymous-id /home/worker/.t3/userdata/secrets /home/worker/.t3/userdata/server-runtime.json /home/worker/.t3/userdata/statev2.sqlite*
      systemctl --user start t3-server.service
    '"
    wait_for_t3_server
  elif [[ "$label_changed" == "yes" || "$worktrees_changed" == "yes" ]]; then
    ssh_hub "incus exec --user 1000 --group 100 --env HOME=/home/worker --env XDG_RUNTIME_DIR=/run/user/1000 --env DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus '${container_name}' -- \
      /run/current-system/sw/bin/systemctl --user restart t3-server.service"
    wait_for_t3_server
  fi
}

# register /<project> as a T3 project named after the project slug when missing.
register_worker_t3_project() {
  local project_add_output=""

  if ! project_add_output="$(ssh_hub "incus exec --user 1000 --group 100 --env HOME=/home/worker '${container_name}' -- \
    /etc/profiles/per-user/worker/bin/t3 project add \
      --base-dir /home/worker/.t3 \
      --title '${project_name}' \
      '${project_dir}'" 2>&1)"; then
    if [[ "$project_add_output" != *"ProjectAlreadyExistsError"* && "$project_add_output" != *"An active project already exists for"* ]]; then
      printf 'failed to register T3 project %s in %s:\n%s\n' "$project_name" "$container_name" "$project_add_output" >&2
      exit 1
    fi
  fi
}

# mint a short-lived one-time pairing link bound to the container Tailscale HTTPS URL.
# Note: sets global `pairing_url` and `desktop_pair_url` for output and optional T3 Desktop launch.
create_worker_t3_pairing_link() {
  local pairing_json=""
  local encoded_pairing_url=""

  pairing_json="$(ssh_hub "incus exec --user 1000 --group 100 --env HOME=/home/worker '${container_name}' -- \
    /etc/profiles/per-user/worker/bin/t3 auth pairing create \
      --base-dir /home/worker/.t3 \
      --base-url 'https://${tailscale_fqdn}' \
      --ttl 15m \
      --label workstation \
      --json")"

  pairing_url="$(printf '%s' "$pairing_json" | jq -r '.pairUrl // .pairingUrl // .url // .link // empty')"
  if [[ -z "$pairing_url" ]]; then
    printf 'failed to parse pairing URL from t3 auth pairing create output\n' >&2
    exit 1
  fi

  encoded_pairing_url="$(printf '%s' "$pairing_url" | jq -sRr @uri)"
  desktop_pair_url="t3code://pair?pairingUrl=${encoded_pairing_url}"
}
