# Provider auth sync and headless Antigravity refresh helpers sourced by provision-worker.sh.
# Expects script_directory, container_name, and ssh_hub_stdin to be defined by the caller.

# T3 Code isolates each Antigravity provider instance under ~/.t3/userdata/providers/antigravity/<sha256(instanceId)>.
# Deterministic hash for the default "antigravity" instance: printf '%s' antigravity | sha256sum, literally `sha256("antigravity")`
antigravity_profile_hash="ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32"
antigravity_token_synced=false

# copy Antigravity OAuth token from the workstation over SSH stdin into both the isolated T3 ACP dir and agy CLI dir.
sync_antigravity_auth() {
  local t3_token_file="${T3CODE_HOME:-${HOME}/.t3}/userdata/providers/antigravity/${antigravity_profile_hash}/antigravity-acp/antigravity-oauth-token"
  local cli_token_file="${HOME}/.gemini/antigravity-cli/antigravity-oauth-token"
  local keyring_token=""
  local remote_cmd=""

  remote_cmd="incus exec '${container_name}' -- sh -eu -c '
    export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
    umask 077
    install -d -m 0700 -o 1000 -g 100 \
      /home/worker/.t3 \
      /home/worker/.t3/userdata \
      /home/worker/.t3/userdata/providers \
      /home/worker/.t3/userdata/providers/antigravity \
      /home/worker/.t3/userdata/providers/antigravity/${antigravity_profile_hash} \
      /home/worker/.t3/userdata/providers/antigravity/${antigravity_profile_hash}/antigravity-acp
    install -d -m 0755 -o 1000 -g 100 \
      /home/worker/.gemini \
      /home/worker/.gemini/antigravity-cli
    t3_target=/home/worker/.t3/userdata/providers/antigravity/${antigravity_profile_hash}/antigravity-acp/antigravity-oauth-token
    cli_target=/home/worker/.gemini/antigravity-cli/antigravity-oauth-token
    t3_tmp=\"\${t3_target}.tmp.\$\$\"
    cli_tmp=\"\${cli_target}.tmp.\$\$\"
    trap \"rm -f \$t3_tmp \$cli_tmp\" EXIT
    cat > \"\$t3_tmp\"
    cp \"\$t3_tmp\" \"\$cli_tmp\"
    chown 1000:100 \"\$t3_tmp\" \"\$cli_tmp\"
    chmod 0600 \"\$t3_tmp\" \"\$cli_tmp\"
    mv -f \"\$t3_tmp\" \"\$t3_target\"
    mv -f \"\$cli_tmp\" \"\$cli_target\"
  '"

  if [[ -r "$t3_token_file" && -s "$t3_token_file" ]]; then
    ssh_hub_stdin "$remote_cmd" < "$t3_token_file"
    antigravity_token_synced=true
    return 0
  fi

  if [[ -r "$cli_token_file" && -s "$cli_token_file" ]]; then
    ssh_hub_stdin "$remote_cmd" < "$cli_token_file"
    antigravity_token_synced=true
    return 0
  fi

  if command -v secret-tool >/dev/null 2>&1; then
    keyring_token="$(secret-tool lookup service gemini username antigravity 2>/dev/null || true)"
    if [[ -n "$keyring_token" ]]; then
      printf '%s' "$keyring_token" | ssh_hub_stdin "$remote_cmd"
      antigravity_token_synced=true
      return 0
    fi
  fi

  printf 'warning: no Antigravity OAuth token found on workstation; skipping Antigravity auth sync\n' >&2
}

# copy Pi provider credentials from the workstation over SSH stdin into the worker account.
sync_pi_auth() {
  local pi_auth_file="${HOME}/.pi/agent/auth.json"

  if [[ ! -r "$pi_auth_file" || ! -s "$pi_auth_file" ]]; then
    printf 'warning: Pi auth file not found at %s; skipping Pi auth sync\n' "$pi_auth_file" >&2
    return 0
  fi

  ssh_hub_stdin "incus exec '${container_name}' -- sh -eu -c '
    export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
    umask 077
    install -d -m 0755 -o 1000 -g 100 /home/worker/.pi /home/worker/.pi/agent
    target=/home/worker/.pi/agent/auth.json
    tmp=\"\${target}.tmp.\$\$\"
    trap \"rm -f \$tmp\" EXIT
    cat > \"\$tmp\"
    chown 1000:100 \"\$tmp\"
    chmod 0600 \"\$tmp\"
    mv -f \"\$tmp\" \"\$target\"
  '" < "$pi_auth_file"
}

# copy only file-based codex credentials, not workstation settings or session history
sync_codex_auth() {
  local codex_auth_file="${CODEX_HOME:-${HOME}/.codex}/auth.json"

  if [[ ! -f "$codex_auth_file" || ! -r "$codex_auth_file" || ! -s "$codex_auth_file" ]]; then
    printf 'warning: no readable, nonempty auth file at %s; skipping codex auth sync\n' "$codex_auth_file" >&2
    return 0
  fi

  ssh_hub_stdin "incus exec --user 1000 --group 100 '${container_name}' -- sh -eu -c '
    export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
    umask 077
    mkdir -p /home/worker/.codex
    target=/home/worker/.codex/auth.json
    tmp=\$(mktemp \"\${target}.XXXXXX\")
    trap \"rm -f \$tmp\" EXIT
    cat > \"\$tmp\"
    mv -fT \"\$tmp\" \"\$target\"
  '" < "$codex_auth_file"
}

# trigger a headless Antigravity provider and model refresh in T3 using a short-lived bearer session.
refresh_antigravity_provider() {
  ssh_hub_stdin "incus exec --user 1000 --group 100 --env HOME=/home/worker --env PATH=/etc/profiles/per-user/worker/bin:/run/wrappers/bin:/run/current-system/sw/bin '${container_name}' -- /run/current-system/sw/bin/node --input-type=module -"     < "${script_directory}/refresh-antigravity-provider.mjs"
}

# copy workstation provider tokens into the worker and refresh Antigravity models when synced.
sync_worker_auth() {
  antigravity_token_synced=false
  sync_antigravity_auth
  sync_pi_auth
  sync_codex_auth
  if [[ "$antigravity_token_synced" == true ]]; then
    if ! refresh_antigravity_provider; then
      printf 'warning: Antigravity provider refresh failed in %s; continuing provisioning\n' "$container_name" >&2
    fi
  fi
}

# never forward the general workstation rclone config or credentials for other remotes
check_worker_pcloud_config() {
  local pcloud_config="$1"
  if [[ ! -f "$pcloud_config" || ! -r "$pcloud_config" ]]; then
    printf 'missing or unreadable pCloud config: %s (or pass --no-codesync)\n' "$pcloud_config" >&2
    exit 1
  fi
  if [[ "$(stat -c %a "$pcloud_config")" != 600 ]]; then
    printf 'expected mode 0600 for %s\n' "$pcloud_config" >&2
    exit 1
  fi
  if ! awk '
    /^[[:space:]]*\[/ { sections++ }
    /^\[pcloud\][[:space:]]*$/ { pcloud = 1 }
    /^type[[:space:]]*=[[:space:]]*pcloud[[:space:]]*$/ { backend = 1 }
    /^token[[:space:]]*=[[:space:]]*[^[:space:]]/ { token = 1 }
    /^[[:space:]]*root_folder_id[[:space:]]*=/ && !/=[[:space:]]*(d0)?[[:space:]]*$/ { scoped = 1 }
    END { exit !(sections == 1 && pcloud && backend && token && !scoped) }
  ' "$pcloud_config"; then
    printf 'expected only an authorized [pcloud] remote at the account root in %s\n' "$pcloud_config" >&2
    exit 1
  fi
}
