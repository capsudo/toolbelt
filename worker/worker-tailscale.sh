# hub-side tailscale enrollment, HTTPS serve, warmup, and certificate cache helpers sourced by provision-worker.sh.
# expects container_name, hub_host, authkey_file, default_authkey_file, ssh_hub, and ssh_hub_stdin to be defined by the caller.

# restore cached /var/lib/tailscale/certs from the hub into a container that has no cert pair yet, then restart tailscaled.
# Note: private keys stay on the hub and inside the container; nothing is transferred through the workstation.
restore_worker_tailscale_certs() {
  local restored=""

  if ! restored="$(ssh_hub "set -euo pipefail
    cache_dir=\"\$HOME/.local/share/toolbelt/tailscale-certs/${container_name}\"
    if [ ! -d \"\$cache_dir\" ] \
      || [ -z \"\$(find \"\$cache_dir\" -maxdepth 1 -type f -name '*.crt' -size +0c -print)\" ] \
      || [ -z \"\$(find \"\$cache_dir\" -maxdepth 1 -type f -name '*.key' -size +0c -print)\" ]; then
      printf skipped
      exit 0
    fi

    has_certs=\$(incus exec '${container_name}' -- sh -eu -c '
      export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
      if [ -d /var/lib/tailscale/certs ] \
        && [ -n \"\$(find /var/lib/tailscale/certs -maxdepth 1 -type f -name \"*.crt\" -size +0c -print)\" ] \
        && [ -n \"\$(find /var/lib/tailscale/certs -maxdepth 1 -type f -name \"*.key\" -size +0c -print)\" ]; then
        printf yes
      else
        printf no
      fi
    ' </dev/null)

    if [ \"\$has_certs\" = yes ]; then
      printf skipped
      exit 0
    fi

    tar -C \"\$cache_dir\" -cf - . | incus exec '${container_name}' -- sh -eu -c '
      export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
      umask 077
      install -d -m 0700 -o root -g root /var/lib/tailscale /var/lib/tailscale/certs
      tar -C /var/lib/tailscale/certs -xf - --no-same-owner --no-same-permissions
      chown -R root:root /var/lib/tailscale/certs
      find /var/lib/tailscale/certs -type d -exec chmod 0700 {} +
      find /var/lib/tailscale/certs -type f -exec chmod 0600 {} +
      systemctl restart tailscaled.service </dev/null
    '
    printf restored
  ")"; then
    printf 'warning: failed to restore cached Tailscale HTTPS certs for %s; continuing with fresh issuance\n' "$container_name" >&2
    return 0
  fi

  if [[ "$restored" == "restored" ]]; then
    printf '  Restored cached Tailscale HTTPS certs from %s\n' "$hub_host" >&2
  fi
}

# copy /var/lib/tailscale/certs from the container into a private hub cache directory so container recreations reuse the certificate.
# Note: writes to a temporary directory and swaps it in place so an interrupted copy cannot corrupt an existing cache.
backup_worker_tailscale_certs() {
  local backed_up=""

  if ! backed_up="$(ssh_hub "set -euo pipefail
    umask 077
    has_certs=\$(incus exec '${container_name}' -- sh -eu -c '
      export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
      if [ -d /var/lib/tailscale/certs ] \
        && [ -n \"\$(find /var/lib/tailscale/certs -maxdepth 1 -type f -name \"*.crt\" -size +0c -print)\" ] \
        && [ -n \"\$(find /var/lib/tailscale/certs -maxdepth 1 -type f -name \"*.key\" -size +0c -print)\" ]; then
        printf yes
      else
        printf no
      fi
    ' </dev/null)

    if [ \"\$has_certs\" != yes ]; then
      printf skipped
      exit 0
    fi

    cache_root=\"\$HOME/.local/share/toolbelt/tailscale-certs\"
    cache_dir=\"\${cache_root}/${container_name}\"
    tmp_dir=\"\${cache_root}/.${container_name}.tmp.\$\$\"
    old_dir=\"\${cache_root}/.${container_name}.old.\$\$\"

    install -d -m 0700 \"\$cache_root\"
    rm -rf \"\$tmp_dir\" \"\$old_dir\"
    install -d -m 0700 \"\$tmp_dir\"
    trap 'rm -rf \"\$tmp_dir\" \"\$old_dir\"' EXIT

    incus exec '${container_name}' -- sh -eu -c '
      export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
      tar -C /var/lib/tailscale/certs -cf - .
    ' </dev/null | tar -C \"\$tmp_dir\" -xf - --no-same-owner --no-same-permissions

    if [ -z \"\$(find \"\$tmp_dir\" -maxdepth 1 -type f -name '*.crt' -size +0c -print)\" ] \
      || [ -z \"\$(find \"\$tmp_dir\" -maxdepth 1 -type f -name '*.key' -size +0c -print)\" ]; then
      printf skipped
      exit 0
    fi

    find \"\$tmp_dir\" -type d -exec chmod 0700 {} +
    find \"\$tmp_dir\" -type f -exec chmod 0600 {} +

    if [ -e \"\$cache_dir\" ]; then
      mv \"\$cache_dir\" \"\$old_dir\"
    fi

    if ! mv \"\$tmp_dir\" \"\$cache_dir\"; then
      if [ -e \"\$old_dir\" ]; then
        mv \"\$old_dir\" \"\$cache_dir\" || true
      fi
      exit 1
    fi

    rm -rf \"\$old_dir\"
    printf cached
  ")"; then
    printf 'warning: failed to cache Tailscale HTTPS certs for %s on %s\n' "$container_name" "$hub_host" >&2
    return 0
  fi

  if [[ "$backed_up" == "cached" ]]; then
    printf '  Cached Tailscale HTTPS certs on %s\n' "$hub_host" >&2
  fi
}

# enroll tailscale over stdin when the container is not already connected to the tailnet, then wait for its MagicDNS FQDN.
# Note: sets global `tailscale_fqdn` for later HTTPS, pairing, and workstation SSH steps.
connect_worker_tailscale() {
  local tailscale_state=""
  local authkey_value=""

  # Note: the auth key is written to a mode-0600 runtime file and removed immediately so it never enters incus config.
  tailscale_state="$(ssh_hub "incus exec '${container_name}' -- /run/current-system/sw/bin/tailscale status --json" 2>/dev/null | jq -r '.BackendState // empty' || true)"
  if [[ "$tailscale_state" != "Running" ]]; then
    if [[ -n "$authkey_file" ]]; then
      authkey_value="$(tr -d '\r\n' < "$authkey_file")"
    elif [[ -n "${TAILSCALE_AUTHKEY:-}" ]]; then
      authkey_value="$TAILSCALE_AUTHKEY"
    elif [[ -r "$default_authkey_file" ]]; then
      authkey_value="$(tr -d '\r\n' < "$default_authkey_file")"
    else
      printf 'tailscale is not enrolled in %s; save a key at %s, pass --tailscale-authkey-file, or set TAILSCALE_AUTHKEY\n' "$container_name" "$default_authkey_file" >&2
      exit 1
    fi

    printf '%s\n' "$authkey_value" | ssh_hub_stdin "incus exec '${container_name}' -- sh -eu -c '
      export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
      umask 077
      trap \"rm -f /run/tailscale-authkey\" EXIT
      cat > /run/tailscale-authkey
      tailscale up \
        --authkey=file:/run/tailscale-authkey \
        --hostname=${container_name} \
        --advertise-tags=tag:worker,tag:ai-memory-client \
        --accept-routes=false \
        --ssh=false \
        </dev/null
    '"
  fi

  # wait for Tailscale MagicDNS FQDN to be assigned.
  tailscale_fqdn=""
  for _ in $(seq 1 30); do
    tailscale_fqdn="$(ssh_hub "incus exec '${container_name}' -- /run/current-system/sw/bin/tailscale status --json" 2>/dev/null | jq -r '.Self.DNSName // empty' | sed 's/\.$//' || true)"
    if [[ -n "$tailscale_fqdn" ]]; then
      break
    fi
    sleep 1
  done

  if [[ -z "$tailscale_fqdn" ]]; then
    printf 'tailscale MagicDNS hostname was not assigned for %s\n' "$container_name" >&2
    exit 1
  fi
}

# expose the loopback T3 server over Tailscale HTTPS on port 443.
enable_worker_tailscale_serve() {
  ssh_hub "incus exec '${container_name}' -- /run/current-system/sw/bin/tailscale serve --bg --https=443 http://127.0.0.1:3773" >/dev/null
}

# warm up Tailscale MagicDNS, WireGuard, and on-demand HTTPS certificate provisioning before opening T3 Desktop.
# Note: first-time Let's Encrypt cert issuance can exceed T3 Desktop's 10s pairing timeout.
wait_for_worker_https() {
  local https_ready=false
  local https_attempts=12
  local attempt=""

  for attempt in $(seq 1 "$https_attempts"); do
    if curl --silent --fail --max-time 30 "https://${tailscale_fqdn}/.well-known/t3/environment" >/dev/null 2>&1; then
      https_ready=true
      break
    fi
    if [[ "$attempt" -lt "$https_attempts" ]]; then
      printf '  T3 HTTPS not ready (attempt %d/%d); retrying in 2s\n' "$attempt" "$https_attempts" >&2
    fi
    sleep 2
  done

  if [[ "$https_ready" != true ]]; then
    printf 'T3 HTTPS endpoint did not become ready: https://%s/.well-known/t3/environment\n' "$tailscale_fqdn" >&2
    exit 1
  fi
}
