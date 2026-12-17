# hub-side Tailscale HTTPS certificate cache helpers sourced by provision-worker.sh.
# expects container_name, hub_host, and ssh_hub to be defined by the caller.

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
