#!/usr/bin/env bash
# create or reuse an isolated incus project worker on the hub and return its Tailscale HTTPS T3 pairing link.
set -euo pipefail

script_directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
if [[ -d "${script_directory}/profiles" ]]; then
  profiles_directory="${script_directory}/profiles"
else
  profiles_directory="${script_directory}/../profiles"
fi

project_name=""
repo_input=""
repo_url=""
github_deploy_key=true
github_repository=""
hub_host="${HUB_HOST:-}"
ssh_config="${SSH_CONFIG:-}"
enable_docker=false
image_alias=""
cpu_limit=""
memory_limit=""
disk_size=""
ssh_key_path=""
authkey_file=""
default_authkey_file="${HOME}/.config/toolbelt/worker-tailscale-authkey"
sync_profiles=true
sync_auth=true
cache_tailscale_certs=true
write_ssh_config=true
write_vscode_trust=true
open_ade=false
open_ide=false
print_plan=false

usage() {
  cat <<'USAGE'
Usage: provision-worker.sh [<project>] [options]

Options:
  --host <ssh-host>                 hub SSH host alias (or set HUB_HOST)
  --ssh-config <path>               SSH config file passed via ssh -F (or set SSH_CONFIG)
  --repo <url-or-slug>              clone into /<project> (derived from repo if omitted); github.com uses a write deploy key
  --no-deploy-key                   skip deploy-key setup (OWNER/REPO uses HTTPS for new clones)
  --docker                          attach worker-docker profile and use toolbelt-worker-docker image
  --image <alias>                   override local incus template image alias
  --cpu <limit>                     override limits.cpu for this project container
  --memory <limit>                  override limits.memory (eg. 1792MiB)
  --disk <size>                     override root disk quota (eg. 25GiB)
  --ssh-key <path>                  workstation SSH public key to authorize for worker
  --tailscale-authkey-file <path>   scoped tag:worker OAuth client secret or auth key file (default: ~/.config/toolbelt/worker-tailscale-authkey, or set TAILSCALE_AUTHKEY)
  --no-sync-profiles                skip updating incus profiles on the hub before launch
  --no-sync-auth                    skip copying local provider auth tokens and refreshing providers
  --no-cert-cache                   skip restoring and backing up /var/lib/tailscale/certs on the hub
  --no-ssh-config                   skip writing the workstation SSH alias and known_hosts entries
  --no-vscode-trust                 skip adding /<project> and /<project>.worktrees to VS Code Workspace Trust
  --open-ade                        open the T3 Desktop pairing dialog via t3code://pair
  --open-ide                        open /<project> in VS Code over Remote - SSH
  --print-plan                      validate arguments and print planned values without connecting
  -h, --help                        show this help message
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host)
      if [[ $# -lt 2 ]]; then printf 'missing value for --host\n' >&2; exit 1; fi
      hub_host="$2"
      shift 2
      ;;
    --ssh-config)
      if [[ $# -lt 2 ]]; then printf 'missing value for --ssh-config\n' >&2; exit 1; fi
      ssh_config="$2"
      shift 2
      ;;
    --repo)
      if [[ $# -lt 2 ]]; then printf 'missing value for --repo\n' >&2; exit 1; fi
      repo_input="$2"
      shift 2
      ;;
    --no-deploy-key)
      github_deploy_key=false
      shift
      ;;
    --docker)
      enable_docker=true
      shift
      ;;
    --image)
      if [[ $# -lt 2 ]]; then printf 'missing value for --image\n' >&2; exit 1; fi
      image_alias="$2"
      shift 2
      ;;
    --cpu)
      if [[ $# -lt 2 ]]; then printf 'missing value for --cpu\n' >&2; exit 1; fi
      cpu_limit="$2"
      shift 2
      ;;
    --memory)
      if [[ $# -lt 2 ]]; then printf 'missing value for --memory\n' >&2; exit 1; fi
      memory_limit="$2"
      shift 2
      ;;
    --disk)
      if [[ $# -lt 2 ]]; then printf 'missing value for --disk\n' >&2; exit 1; fi
      disk_size="$2"
      shift 2
      ;;
    --ssh-key)
      if [[ $# -lt 2 ]]; then printf 'missing value for --ssh-key\n' >&2; exit 1; fi
      ssh_key_path="$2"
      shift 2
      ;;
    --tailscale-authkey-file)
      if [[ $# -lt 2 ]]; then printf 'missing value for --tailscale-authkey-file\n' >&2; exit 1; fi
      authkey_file="$2"
      shift 2
      ;;
    --no-sync-profiles)
      sync_profiles=false
      shift
      ;;
    --no-sync-auth)
      sync_auth=false
      shift
      ;;
    --no-cert-cache)
      cache_tailscale_certs=false
      shift
      ;;
    --no-ssh-config)
      write_ssh_config=false
      shift
      ;;
    --no-vscode-trust)
      write_vscode_trust=false
      shift
      ;;
    --open-ade)
      open_ade=true
      shift
      ;;
    --open-ide)
      open_ide=true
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
    -*)
      printf 'unknown option: %s\n' "$1" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [[ -n "$project_name" ]]; then
        printf 'unexpected positional argument: %s\n' "$1" >&2
        exit 1
      fi
      project_name="$1"
      shift
      ;;
  esac
done

if [[ -z "$hub_host" ]]; then
  printf 'hub SSH host is required (pass --host or set HUB_HOST)\n' >&2
  usage >&2
  exit 1
fi

if [[ -n "$ssh_config" && ! -r "$ssh_config" ]]; then
  printf 'SSH config file is not readable: %s\n' "$ssh_config" >&2
  exit 1
fi

# shellcheck source=worker/worker-repo.sh
source "${script_directory}/worker-repo.sh"

if [[ -n "$repo_input" ]]; then
  if ! repo_url="$(resolve_repo_url "$repo_input")"; then
    printf 'invalid --repo value (use OWNER/REPO or a git HTTPS/SSH URL): %s\n' "$repo_input" >&2
    exit 1
  fi
  if [[ "$github_deploy_key" == true ]] && github_repository="$(github_repository_from_url "$repo_url")"; then
    repo_url="git@github.com:${github_repository}.git"
  fi
fi

# derive the project slug from --repo when no positional project name is supplied.
if [[ -z "$project_name" && -n "$repo_url" ]]; then
  project_name="$(derive_project_name_from_repo "$repo_url")"
  if [[ ! "$project_name" =~ ^[a-z0-9][a-z0-9-]{0,48}$ ]]; then
    printf 'could not derive a valid project name from --repo (%s); pass <project> explicitly\n' "$repo_input" >&2
    exit 1
  fi
fi

# validate the project slug so it is safe as both an incus instance name and a tailscale hostname.
if [[ -z "$project_name" ]]; then
  printf 'project name or --repo is required\n' >&2
  usage >&2
  exit 1
fi

if [[ ! "$project_name" =~ ^[a-z0-9][a-z0-9-]{0,48}$ ]]; then
  printf 'invalid project name (use lowercase letters, digits, hyphens): %s\n' "$project_name" >&2
  exit 1
fi

# prevent /<project> from colliding with standard Linux or NixOS root directories.
case "$project_name" in
  bin|boot|dev|etc|home|lib|lib64|media|mnt|nix|opt|proc|root|run|sbin|srv|sys|tmp|usr|var)
    printf 'invalid project name (conflicts with root filesystem directory): %s\n' "$project_name" >&2
    exit 1
    ;;
esac

container_name="${project_name}-worker"
project_dir="/${project_name}"
worktrees_dir="/${project_name}.worktrees"
vscode_folder_uri="vscode-remote://ssh-remote+${container_name}${project_dir}"

if [[ -n "$cpu_limit" && ! "$cpu_limit" =~ ^[0-9]+$ ]]; then
  printf 'invalid --cpu value (expected positive integer): %s\n' "$cpu_limit" >&2
  exit 1
fi

if [[ -n "$memory_limit" && ! "$memory_limit" =~ ^[0-9]+(MiB|GiB|MB|GB)$ ]]; then
  printf 'invalid --memory value (eg. 1536MiB, 2GiB): %s\n' "$memory_limit" >&2
  exit 1
fi

if [[ -n "$disk_size" && ! "$disk_size" =~ ^[0-9]+(MiB|GiB|MB|GB)$ ]]; then
  printf 'invalid --disk value (eg. 15GiB, 25GiB): %s\n' "$disk_size" >&2
  exit 1
fi

if [[ -z "$image_alias" ]]; then
  if [[ "$enable_docker" == true ]]; then
    image_alias="toolbelt-worker-docker"
  else
    image_alias="toolbelt-worker"
  fi
fi

if [[ "$enable_docker" == true ]]; then
  profile_list="worker,worker-docker"
  profile_args=(-p worker -p worker-docker)
else
  profile_list="worker"
  profile_args=(-p worker)
fi

if [[ -n "$ssh_key_path" && ! -r "$ssh_key_path" ]]; then
  printf 'SSH public key is not readable: %s\n' "$ssh_key_path" >&2
  exit 1
fi

if [[ -z "$ssh_key_path" ]]; then
  for candidate in "${HOME}/.ssh/id_ed25519.pub" "${HOME}/.ssh/id_rsa.pub"; do
    if [[ -r "$candidate" ]]; then
      ssh_key_path="$candidate"
      break
    fi
  done
fi

if [[ -n "$authkey_file" && ! -r "$authkey_file" ]]; then
  printf 'tailscale auth key file is not readable: %s\n' "$authkey_file" >&2
  exit 1
fi

if [[ "$print_plan" == true ]]; then
  printf 'project=%s\ncontainer=%s\nproject_dir=%s\nworktrees_dir=%s\nhost=%s\nssh_config=%s\nimage=%s\nprofiles=%s\ncpu=%s\nmemory=%s\ndisk=%s\nsync_auth=%s\ncache_tailscale_certs=%s\nwrite_ssh_config=%s\nwrite_vscode_trust=%s\nopen_ade=%s\nopen_ide=%s\nrepo=%s\ngithub_deploy_key=%s\n' \
    "$project_name" "$container_name" "$project_dir" "$worktrees_dir" "$hub_host" "${ssh_config:-default}" "$image_alias" "$profile_list" \
    "${cpu_limit:-profile}" "${memory_limit:-profile}" "${disk_size:-profile}" "$sync_auth" "$cache_tailscale_certs" "$write_ssh_config" "$write_vscode_trust" "$open_ade" "$open_ide" "${repo_url:-none}" "${github_repository:-none}"
  exit 0
fi

# verify local client tools before connecting to the hub.
if ! command -v ssh >/dev/null 2>&1; then
  printf 'required command is missing: ssh\n' >&2
  exit 1
fi

if [[ "$write_ssh_config" == true ]] && ! command -v ssh-keygen >/dev/null 2>&1; then
  printf 'required command is missing: ssh-keygen (or pass --no-ssh-config)\n' >&2
  exit 1
fi

if ! command -v jq >/dev/null 2>&1; then
  printf 'required command is missing: jq\n' >&2
  exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
  printf 'required command is missing: curl\n' >&2
  exit 1
fi

if [[ -n "$github_repository" ]] && ! command -v gh >/dev/null 2>&1; then
  printf 'required command is missing: gh (install and sign in on the workstation, or pass --no-deploy-key)\n' >&2
  exit 1
fi

ssh_base_args=()
if [[ -n "$ssh_config" ]]; then
  ssh_base_args=(-F "$ssh_config")
fi

# run remote commands with stdin closed so non-TTY callers do not make incus wait for YAML on stdin.
ssh_hub() {
  ssh -n "${ssh_base_args[@]}" "$hub_host" "$@"
}

# run remote commands that explicitly consume piped stdin.
ssh_hub_stdin() {
  ssh "${ssh_base_args[@]}" "$hub_host" "$@"
}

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

provision_step=0
provision_steps=9
print_provision_step() {
  provision_step=$((provision_step + 1))
  printf '\n--- [%d/%d] %s ---\n' "$provision_step" "$provision_steps" "$1" >&2
}

print_provision_step "Sync Incus profiles on ${hub_host}"
if [[ "$sync_profiles" == true ]]; then
  sync_profile worker "${profiles_directory}/worker.json"
  if [[ "$enable_docker" == true ]]; then
    sync_profile worker-docker "${profiles_directory}/worker-docker.json"
  fi
else
  printf '  Skipped (--no-sync-profiles)\n' >&2
fi

print_provision_step "Create or start ${container_name}"
# create the container from the published template image or start an existing one.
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

print_provision_step 'Wait for worker networking and set up SSH access'
# wait for IPv4 networking and systemd inside the container before configuring SSH keys or enrolling tailscale.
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

# resolve workstation SSH public key(s) from the selected file, or fall back to ssh-add -L when using an SSH agent.
ssh_public_keys=""
if [[ -n "$ssh_key_path" ]]; then
  ssh_public_keys="$(cat "$ssh_key_path")"
elif command -v ssh-add >/dev/null 2>&1; then
  ssh_public_keys="$(ssh-add -L 2>/dev/null || true)"
fi

# authorize each workstation SSH public key for the worker account without duplicating entries.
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

# shellcheck source=worker/worker-tailscale-certs.sh
source "${script_directory}/worker-tailscale-certs.sh"

print_provision_step 'Connect the worker to Tailscale'
# restore cached Let's Encrypt certs from the hub before enrollment so recreated containers reuse the existing certificate.
if [[ "$cache_tailscale_certs" == true ]]; then
  restore_worker_tailscale_certs
fi

# enroll tailscale over stdin when the container is not already connected to the tailnet.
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
      --advertise-tags=tag:worker \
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

print_provision_step 'Configure the T3 server and project directories'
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

# expose the loopback T3 server over Tailscale HTTPS on port 443.
ssh_hub "incus exec '${container_name}' -- /run/current-system/sw/bin/tailscale serve --bg --https=443 http://127.0.0.1:3773" >/dev/null

# shellcheck source=worker/sync-worker-auth.sh
source "${script_directory}/sync-worker-auth.sh"

print_provision_step 'Sync provider credentials from the workstation'
if [[ "$sync_auth" == true ]]; then
  sync_worker_auth
else
  printf '  Skipped (--no-sync-auth)\n' >&2
fi

print_provision_step 'Prepare the repository and register the T3 project'
if [[ -n "$repo_url" ]]; then
  if [[ -n "$github_repository" ]]; then
    register_worker_deploy_key
  fi
  clone_or_verify_worker_repo clone
else
  printf '  Repository setup skipped (no --repo)\n' >&2
fi

# register /<project> as a T3 project named after the project slug when missing.
project_add_output=""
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

print_provision_step "Wait for T3 HTTPS at https://${tailscale_fqdn}"
# warm up Tailscale MagicDNS, WireGuard, and on-demand HTTPS certificate provisioning before opening T3 Desktop.
# Note: first-time Let's Encrypt cert issuance can exceed T3 Desktop's 10s pairing timeout.
https_ready=false
https_attempts=12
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

# back up /var/lib/tailscale/certs to the hub once HTTPS succeeds so future recreations stay under Let's Encrypt rate limits.
if [[ "$cache_tailscale_certs" == true ]]; then
  backup_worker_tailscale_certs
fi

print_provision_step 'Create the T3 pairing link and configure workstation access'
# mint a short-lived one-time pairing link bound to the container Tailscale HTTPS URL.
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

# shellcheck source=worker/worker-ssh-config.sh
source "${script_directory}/worker-ssh-config.sh"
# shellcheck source=worker/worker-vscode-trust.sh
source "${script_directory}/worker-vscode-trust.sh"

worker_ssh_config_file=""
if [[ "$write_ssh_config" == true ]]; then
  # read only public keys via Incus so the first connection to the worker does not need to trust a network scan.
  if ! worker_host_keys="$(ssh_hub "incus exec '${container_name}' -- sh -c 'cat /etc/ssh/ssh_host_*_key.pub'")"; then
    printf 'failed to read public SSH host keys from %s via %s\n' "$container_name" "$hub_host" >&2
    exit 1
  fi
  write_worker_known_hosts "$tailscale_fqdn" <<< "$worker_host_keys"
  worker_ssh_config_file="$(write_worker_ssh_config "$container_name" "$tailscale_fqdn")"
fi

worker_vscode_trust_db=""
if [[ "$write_vscode_trust" == true ]]; then
  if ! worker_vscode_trust_db="$(write_worker_vscode_trust "$container_name" "$project_dir" "$worktrees_dir")"; then
    printf 'warning: failed to update VS Code Workspace Trust for %s\n' "$container_name" >&2
    worker_vscode_trust_db=""
  fi
fi

printf 'container: %s\n' "$container_name"
printf 'project_dir: %s\n' "$project_dir"
printf 'worktrees_dir: %s\n' "$worktrees_dir"
if [[ -n "$repo_url" ]]; then
  printf 'repo: %s\n' "$repo_url"
fi
printf 'ssh: ssh worker@%s\n' "$tailscale_fqdn"
if [[ -n "$worker_ssh_config_file" ]]; then
  printf 'ssh_config: %s\n' "$worker_ssh_config_file"
fi
printf 'vscode: code --folder-uri %s\n' "$vscode_folder_uri"
if [[ -n "$worker_vscode_trust_db" ]]; then
  printf 'vscode_trust: %s\n' "$worker_vscode_trust_db"
fi
printf 'https: https://%s\n' "$tailscale_fqdn"
printf 'pairing: %s\n' "$pairing_url"
printf 'desktop: %s\n' "$desktop_pair_url"

# unset ELECTRON_RUN_AS_NODE so launching Electron desktop apps from an Electron shell/agent does not boot Electron in Node mode.
if [[ "$open_ade" == true ]]; then
  if command -v xdg-open >/dev/null 2>&1; then
    env -u ELECTRON_RUN_AS_NODE xdg-open "$desktop_pair_url" >/dev/null 2>&1 &
  elif command -v open >/dev/null 2>&1; then
    env -u ELECTRON_RUN_AS_NODE open "$desktop_pair_url"
  else
    printf 'no desktop opener found (xdg-open or open); paste the pairing URL into T3 Desktop manually\n' >&2
  fi
fi

if [[ "$open_ide" == true ]]; then
  if command -v code >/dev/null 2>&1; then
    env -u ELECTRON_RUN_AS_NODE code --folder-uri "$vscode_folder_uri" >/dev/null 2>&1 &
  else
    printf 'no VS Code CLI found (code); open manually with: code --folder-uri %s\n' "$vscode_folder_uri" >&2
  fi
fi
