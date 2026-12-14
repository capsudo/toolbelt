# Workstation SSH host entry helper sourced by provision-worker.sh.

# write ~/.ssh/config.d/<container>.conf so ssh and VS Code Remote-SSH can connect by worker name.
write_worker_ssh_config() {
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
# Managed by toolbelt provision-worker.sh
Host ${host_alias}
  HostName ${host_name}
  User worker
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
