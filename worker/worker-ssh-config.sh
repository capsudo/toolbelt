# Workstation SSH helpers sourced by setup-worker.sh and delete-worker.sh.

# save the public host key read via the hub without replacing existing trust entries
write_known_hosts() {
  local host_name="$1"
  local ssh_dir="${2:-${HOME}/.ssh}"
  local known_hosts="${ssh_dir}/known_hosts"
  local hostname_pattern='^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$'

  if [[ ! "$host_name" =~ $hostname_pattern ]]; then
    printf 'invalid SSH HostName: %s\n' "$host_name" >&2
    return 1
  fi

  local key_type key_blob worker_key
  read -r key_type key_blob _ || true
  if [[ -z "$key_type" ]]; then
    printf 'no SSH host key returned for %s\n' "$host_name" >&2
    return 1
  fi
  worker_key="$key_type $key_blob"
  if [[ "$key_type" != ssh-mldsa44-ed25519 ]] || ! ssh-keygen -lf - <<< "$worker_key" >/dev/null 2>&1; then
    printf 'invalid SSH host key for %s (expected ssh-mldsa44-ed25519, requires OpenSSH 10.6+)\n' "$host_name" >&2
    return 1
  fi
  if grep -q '[^[:space:]]'; then
    printf 'expected only one SSH host key for %s\n' "$host_name" >&2
    return 1
  fi

  local matches="" lookup_status=0 known_hosts_exists=false
  if [[ -e "$known_hosts" || -L "$known_hosts" ]]; then
    known_hosts_exists=true
    if [[ ! -f "$known_hosts" || ! -r "$known_hosts" ]]; then
      printf 'cannot read SSH known hosts: %s\n' "$known_hosts" >&2
      return 1
    fi
    # use OpenSSH lookup so hashed hostnames and name lists are checked too (exit 1 means no match).
    matches="$(ssh-keygen -F "$host_name" -f "$known_hosts")" || lookup_status=$?
    if (( lookup_status > 1 )); then
      printf 'failed to look up %s in %s\n' "$host_name" "$known_hosts" >&2
      return 1
    fi
  fi

  local name extra revoked_blob saved=false other_type=false conflict=false
  while read -r name key_type key_blob extra; do
    case "$name" in
      ''|\#*|@cert-authority) continue ;;
      @revoked)
        # the marker shifts the host, key type and key blob one field to the right.
        read -r revoked_blob _ <<< "$extra"
        if [[ "$key_blob $revoked_blob" == "$worker_key" ]]; then
          printf 'SSH host key for %s is revoked in %s\n' "$host_name" "$known_hosts" >&2
          return 1
        fi
        continue ;;
    esac

    # accept a legacy entry only alongside a matching hybrid host key
    if [[ "$key_type" != ssh-mldsa44-ed25519 ]]; then
      other_type=true
    elif [[ "$key_type $key_blob" == "$worker_key" ]]; then
      saved=true
    else
      conflict=true
    fi
  done <<< "$matches"

  if [[ "$conflict" == true || ( "$other_type" == true && "$saved" == false ) ]]; then
    printf 'SSH host key mismatch for %s in %s. Verify the worker identity before removing an old key.\n' "$host_name" "$known_hosts" >&2
    return 1
  elif [[ "$saved" == true ]]; then
    return 0
  fi

  local new_entry="$host_name $worker_key"$'\n'
  if [[ ! -d "$ssh_dir" ]]; then
    install -d -m 0700 "$ssh_dir" || return 1
  fi

  if [[ "$known_hosts_exists" == true ]]; then
    # separate the new entry from any existing last line without a newline.
    if [[ -s "$known_hosts" && -n "$(tail -c 1 "$known_hosts")" ]]; then
      new_entry=$'\n'"$new_entry"
    fi
    printf '%s' "$new_entry" >> "$known_hosts"
  else
    # create a mode-0600 file without replacing a known_hosts file created by another process.
    (
      local temp_known_hosts
      temp_known_hosts="$(mktemp "${ssh_dir}/.known_hosts.XXXXXX")" || exit 1
      trap 'rm -f -- "$temp_known_hosts"' EXIT
      printf '%s' "$new_entry" > "$temp_known_hosts" && ln "$temp_known_hosts" "$known_hosts"
    )
  fi
}

# write ~/.ssh/config.d/<container>.conf so ssh and VS Code Remote-SSH can connect by worker name.
write_ssh_alias() {
  local host_alias="$1"
  local host_name="$2"
  local ssh_dir="${3:-${HOME}/.ssh}"
  local host_pattern='^[a-z0-9][a-z0-9-]{0,62}$'
  local fqdn_pattern='^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$'

  if [[ -z "$host_alias" || ! "$host_alias" =~ $host_pattern ]]; then
    printf 'invalid SSH host alias: %s
' "$host_alias" >&2
    return 1
  fi

  if [[ -z "$host_name" || ! "$host_name" =~ $fqdn_pattern ]]; then
    printf 'invalid SSH HostName: %s
' "$host_name" >&2
    return 1
  fi

  local config_dir="${ssh_dir}/config.d"
  local entry_file="${config_dir}/${host_alias}.conf"
  local main_config="${ssh_dir}/config"

  if [[ ! -d "$ssh_dir" ]]; then
    install -d -m 0700 "$ssh_dir"
  fi

  if [[ ! -d "$config_dir" ]]; then
    install -d -m 0700 "$config_dir"
  fi

  # write into a sibling temp file first so interrupted runs never leave a partial SSH config file.
  local temp_entry
  temp_entry="$(mktemp "${config_dir}/.${host_alias}.conf.XXXXXX")"
  chmod 0600 "$temp_entry"
  cat > "$temp_entry" <<ENTRY
# Managed by toolbelt setup-worker.sh
Host ${host_alias}
  HostName ${host_name}
  User worker
  HostKeyAlgorithms ssh-mldsa44-ed25519
  StrictHostKeyChecking yes
ENTRY
  mv -f "$temp_entry" "$entry_file"

  if [[ ! -e "$main_config" && ! -L "$main_config" ]]; then
    local temp_main
    temp_main="$(mktemp "${ssh_dir}/.config.XXXXXX")"
    chmod 0600 "$temp_main"
    printf 'Include config.d/*.conf
' > "$temp_main"
    mv -f "$temp_main" "$main_config"
  elif grep -Eq '^[[:space:]]*[Ii][Nn][Cc][Ll][Uu][Dd][Ee][[:space:]].*config.d/' "$main_config" 2>/dev/null; then
    :
  # prepend Include before any Host blocks so OpenSSH and VS Code load config.d entries unconditionally.
  elif [[ ! -L "$main_config" && -w "$main_config" ]]; then
    local temp_main
    temp_main="$(mktemp "${ssh_dir}/.config.XXXXXX")"
    chmod 0600 "$temp_main"
    {
      printf 'Include config.d/*.conf

'
      cat "$main_config"
    } > "$temp_main"
    mv -f "$temp_main" "$main_config"
  else
    printf 'warning: %s is read-only and does not include config.d/*.conf; add "Include config.d/*.conf" (or programs.ssh.includes = [ "config.d/*.conf" ]; in Home Manager) so ssh and VS Code load %s
' "$main_config" "$entry_file" >&2
  fi

  printf '%s
' "$entry_file"
}

# read HostName from ~/.ssh/config.d/<container>.conf before removing it.
read_ssh_alias_hostname() {
  local host_alias="$1"
  local ssh_dir="${2:-${HOME}/.ssh}"
  local host_pattern='^[a-z0-9][a-z0-9-]{0,62}$'
  local fqdn_pattern='^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$'

  if [[ -z "$host_alias" || ! "$host_alias" =~ $host_pattern ]]; then
    printf 'invalid SSH host alias: %s\n' "$host_alias" >&2
    return 1
  fi

  local entry_file="${ssh_dir}/config.d/${host_alias}.conf"
  if [[ -L "$entry_file" || ! -f "$entry_file" || ! -r "$entry_file" ]]; then
    return 0
  fi

  local key value rest
  while read -r key value rest; do
    case "$key" in
      [Hh][Oo][Ss][Tt][Nn][Aa][Mm][Ee])
        if [[ -n "$value" && -z "$rest" && "$value" =~ $fqdn_pattern ]]; then
          printf '%s\n' "$value"
          return 0
        fi
        ;;
    esac
  done < "$entry_file"
}

# remove a toolbelt-managed ~/.ssh/config.d/<container>.conf alias file.
remove_ssh_alias() {
  local host_alias="$1"
  local ssh_dir="${2:-${HOME}/.ssh}"
  local host_pattern='^[a-z0-9][a-z0-9-]{0,62}$'

  if [[ -z "$host_alias" || ! "$host_alias" =~ $host_pattern ]]; then
    printf 'invalid SSH host alias: %s\n' "$host_alias" >&2
    return 1
  fi

  local entry_file="${ssh_dir}/config.d/${host_alias}.conf"
  if [[ ! -e "$entry_file" && ! -L "$entry_file" ]]; then
    return 0
  fi

  if [[ -L "$entry_file" || ! -f "$entry_file" ]]; then
    printf 'warning: skipping non-regular SSH config entry: %s\n' "$entry_file" >&2
    return 0
  fi

  local first_line=""
  IFS= read -r first_line < "$entry_file" || true
  if [[ "$first_line" != "# Managed by toolbelt "* ]]; then
    printf 'warning: skipping unmanaged SSH config entry: %s\n' "$entry_file" >&2
    return 0
  fi

  rm -f -- "$entry_file"
  printf '%s\n' "$entry_file"
}

# remove all known_hosts entries matching the worker Tailscale hostname, including hashed ones.
remove_known_hosts() {
  local host_name="$1"
  local ssh_dir="${2:-${HOME}/.ssh}"
  local known_hosts="${ssh_dir}/known_hosts"
  local hostname_pattern='^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$'

  if [[ ! "$host_name" =~ $hostname_pattern ]]; then
    printf 'invalid SSH HostName: %s\n' "$host_name" >&2
    return 1
  fi

  if [[ ! -e "$known_hosts" && ! -L "$known_hosts" ]]; then
    return 0
  fi

  if [[ -L "$known_hosts" || ! -f "$known_hosts" || ! -r "$known_hosts" || ! -w "$known_hosts" ]]; then
    printf 'warning: cannot update SSH known hosts: %s\n' "$known_hosts" >&2
    return 0
  fi

  local lookup_status=0
  ssh-keygen -F "$host_name" -f "$known_hosts" >/dev/null 2>&1 || lookup_status=$?
  if (( lookup_status == 1 )); then
    return 0
  elif (( lookup_status > 1 )); then
    printf 'failed to look up %s in %s\n' "$host_name" "$known_hosts" >&2
    return 1
  fi

  # edit a sibling copy so ssh-keygen -R never leaves known_hosts.old or a partial file.
  (
    local temp_known_hosts
    temp_known_hosts="$(mktemp "${ssh_dir}/.known_hosts.XXXXXX")" || exit 1
    trap 'rm -f -- "$temp_known_hosts" "${temp_known_hosts}.old"' EXIT
    cp -p "$known_hosts" "$temp_known_hosts" || exit 1
    ssh-keygen -R "$host_name" -f "$temp_known_hosts" >/dev/null 2>&1 || exit 1
    rm -f -- "${temp_known_hosts}.old"
    mv -f "$temp_known_hosts" "$known_hosts"
  ) || return 1

  printf '%s\n' "$known_hosts"
}
