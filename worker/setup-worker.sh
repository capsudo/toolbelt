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
replace_read_only_key=""
github_repository=""
hub_host="${HUB_HOST:-}"
ssh_config="${SSH_CONFIG:-}"
enable_docker=false
image_alias=""
cpu_limit=""
memory_limit=""
root_quota=""
data_quota=""
ssh_key_path=""
authkey_file=""
default_authkey_file="${HOME}/.config/toolbelt/worker-tailscale-authkey"
sync_profiles=true
sync_harness_auth=true
setup_ai_memory_token=true
setup_codesync=true
pcloud_config="${HOME}/.config/toolbelt/worker-pcloud.conf"
cache_tailscale_certs=true
write_ssh_config=true
write_vscode_trust=true
open_ade=false
open_ide=false
print_plan=false

usage() {
  cat <<'USAGE'
Usage: setup-worker.sh [<project>] [options]

Options:
  --host <ssh-host>                 hub SSH host alias (or set HUB_HOST)
  --ssh-config <path>               SSH config file passed via ssh -F (or set SSH_CONFIG)
  --repo <url-or-slug>              clone into /<project> (derived from repo if omitted); github.com uses a write deploy key
  --no-deploy-key                   skip deploy-key setup (OWNER/REPO uses HTTPS for new clones)
  --replace-read-only-key <id>      approve replacing this matching github deploy key with write access
  --docker                          attach worker-docker profile and use worker-template-docker image
  --image <alias>                   override local incus template image alias
  --cpu <limit>                     override limits.cpu for this project container
  --memory <limit>                  override limits.memory (eg. 1792MiB)
  --root-quota <size>               override the root disk quota (eg. 25GiB)
  --data-quota <size>               set the data volume quota (default: 15GiB if new, unchanged otherwise)
  --workstation-ssh-user-key-path <path>
                                    workstation SSH public key file to authorize on the worker
  --tailscale-authkey-file <path>   OAuth client secret or auth key file for tag:worker and tag:ai-memory-client (default: ~/.config/toolbelt/worker-tailscale-authkey, or set TAILSCALE_AUTHKEY)
  --no-sync-profiles                skip updating incus profiles on the hub before launch
  --no-harness-auth-sync            skip pi, codex and Antigravity credential sync and provider refresh
  --no-ai-memory                    skip ai-memory client token setup (still create project marker)
  --no-codesync                     skip pCloud sync setup (still prepare codesync/)
  --no-cert-cache                   skip restoring and backing up /var/lib/tailscale/certs on the hub
  --no-ssh-config                   skip writing the workstation SSH alias and known_hosts entry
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
    --replace-read-only-key)
      if [[ ! "${2:-}" =~ ^[1-9][0-9]*$ ]]; then
        printf 'expected a positive github key ID for --replace-read-only-key\n' >&2
        exit 1
      fi
      replace_read_only_key="$2"
      shift 2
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
    --root-quota|--data-quota)
      if [[ $# -lt 2 ]]; then printf 'missing value for %s\n' "$1" >&2; exit 1; fi
      if [[ ! "$2" =~ ^[1-9][0-9]*(MiB|GiB|MB|GB)$ ]]; then
        printf 'invalid %s value (eg. 15GiB, 25GiB): %s\n' "$1" "$2" >&2
        exit 1
      fi
      if [[ "$1" == --root-quota ]]; then
        root_quota="$2"
      else
        data_quota="$2"
      fi
      shift 2
      ;;
    --workstation-ssh-user-key-path)
      if [[ $# -lt 2 ]]; then printf 'missing value for --workstation-ssh-user-key-path\n' >&2; exit 1; fi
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
    --no-harness-auth-sync)
      sync_harness_auth=false
      shift
      ;;
    --no-ai-memory)
      setup_ai_memory_token=false
      shift
      ;;
    --no-codesync)
      setup_codesync=false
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

if [[ -n "$replace_read_only_key" && -z "$github_repository" ]]; then
  printf '%s\n' '--replace-read-only-key requires a github.com --repo with deploy keys enabled' >&2
  exit 1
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
data_volume="${project_name}-data"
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

if [[ -z "$image_alias" ]]; then
  if [[ "$enable_docker" == true ]]; then
    image_alias="worker-template-docker"
  else
    image_alias="worker-template"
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

# shellcheck source=worker/worker-incus.sh
source "${script_directory}/worker-incus.sh"

if [[ "$print_plan" == true ]]; then
  printf 'project=%s\ncontainer=%s\nproject_dir=%s\nworktrees_dir=%s\nhost=%s\nssh_config=%s\nimage=%s\nprofiles=%s\ncpu=%s\nmemory=%s\nroot_quota=%s\nsync_harness_auth=%s\nsetup_ai_memory_token=%s\nsetup_codesync=%s\ncache_tailscale_certs=%s\nwrite_ssh_config=%s\nwrite_vscode_trust=%s\nopen_ade=%s\nopen_ide=%s\nrepo=%s\ngithub_deploy_key=%s\n' \
    "$project_name" "$container_name" "$project_dir" "$worktrees_dir" "$hub_host" "${ssh_config:-default}" "$image_alias" "$profile_list" \
    "${cpu_limit:-profile}" "${memory_limit:-profile}" "${root_quota:-profile}" "$sync_harness_auth" "$setup_ai_memory_token" "$setup_codesync" \
    "$cache_tailscale_certs" "$write_ssh_config" "$write_vscode_trust" "$open_ade" "$open_ide" "${repo_url:-none}" "${github_repository:-none}"
  printf 'data_volume=default/%s\ndata_quota=%s\n' "$data_volume" "${data_quota:-$default_data_quota (new volumes only)}"
  printf 'replace_read_only_key=%s\n' "${replace_read_only_key:-none}"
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

if [[ -n "$github_repository" ]]; then
  if ! command -v gh >/dev/null 2>&1; then
    printf 'required command is missing: gh (install and sign in on the workstation, or pass --no-deploy-key)\n' >&2
    exit 1
  fi

  # check the authenticated account before creating a container or copying credentials to it
  if ! gh api --hostname github.com "repos/$github_repository" | jq -e '.permissions.admin == true' >/dev/null; then
    printf 'cannot confirm admin access to %s; check workstation gh login and repository permissions\n' "$github_repository" >&2
    exit 1
  fi
fi

# shellcheck source=worker/sync-worker-auth.sh
source "${script_directory}/sync-worker-auth.sh"
if [[ "$setup_codesync" == true ]]; then
  check_pcloud_config "$pcloud_config"
fi

if ! command -v python3 >/dev/null; then
  printf 'required command is missing: python3\n' >&2
  exit 1
fi
python3 -I "$script_directory/worker-devices.py" check-config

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

# shellcheck source=worker/worker-tailscale.sh
source "${script_directory}/worker-tailscale.sh"
# shellcheck source=worker/worker-t3.sh
source "${script_directory}/worker-t3.sh"
# shellcheck source=worker/worker-ssh-config.sh
source "${script_directory}/worker-ssh-config.sh"
# shellcheck source=worker/worker-vscode-trust.sh
source "${script_directory}/worker-vscode-trust.sh"

provision_step=0
provision_steps=9
print_provision_step() {
  provision_step=$((provision_step + 1))
  printf '\n--- [%d/%d] %s ---\n' "$provision_step" "$provision_steps" "$1" >&2
}

# step 1/9: sync incus profiles on the hub.
print_provision_step "Sync Incus profiles on ${hub_host}"
if [[ "$sync_profiles" == true ]]; then
  sync_profiles_on_hub
else
  printf '  Skipped (--no-sync-profiles)\n' >&2
fi

# step 2/9: create or start the worker container and apply resource limits
# 3 SSH key pairs (RSA, Ed25519 and ML-DSA-44 + Ed25519) are generated (on worker) on first boot
print_provision_step "Create or start ${container_name}"
ensure_container

# step 3/9: wait for container networking/systemd and authorize workstation SSH keys
print_provision_step 'Wait for worker networking and set up SSH access'
wait_for_networking
# copy workstation public key from workstation => worker (so workstation can connect to it)
authorize_ssh_keys

# step 4/9: restore cached certs (if enabled), enroll tailscale, and wait for its MagicDNS FQDN.
print_provision_step 'Connect the worker to Tailscale'
if [[ "$cache_tailscale_certs" == true ]]; then
  restore_tailscale_certs
fi
connect_tailscale
python3 -I "$script_directory/worker-devices.py" verify "$container_name" \
  --host "$hub_host" --ssh-config "$ssh_config" --dns "$tailscale_fqdn"

# step 5/9: configure T3 server, project/worktrees directories, and expose T3 over tailscale HTTPS.
print_provision_step 'Configure the T3 server and project directories'
configure_t3
enable_tailscale_serve

# step 6/9: sync workstation provider credentials into the worker.
print_provision_step 'Sync provider credentials from the workstation'
if [[ "$sync_harness_auth" == true ]]; then
  sync_provider_auth
else
  printf '  Skipped (--no-harness-auth-sync)\n' >&2
fi

# step 7/9: register deploy key, clone or verify repository, and register the T3 project.
print_provision_step 'Prepare the repository and register the T3 project'

# step 7.a: copy the workstation git identity even without --repo
sync_git_identity

if [[ -n "$repo_url" ]]; then
  # step 7.b: register the github deploy key before cloning a private repository
  if [[ -n "$github_repository" ]]; then
    register_github_deploy_key
  fi

  # step 7.c: clone the repository or verify the existing origin before using the project directory
  clone_or_verify_repo clone
else
  printf '  Repository setup skipped (no --repo)\n' >&2
fi

# step 7.d: create or reuse a separate ai-memory API token for this worker
if [[ "$setup_ai_memory_token" == true ]]; then
  # allow time for tag changes to reach the worker before issuing a client token
  ssh_hub "incus exec '${container_name}' -- sh -eu -c '
    export PATH=/run/current-system/sw/bin:\$PATH
    for attempt in 1 2 3 4 5; do
      code=\$(curl -sS --max-time 10 -o /dev/null -w %{http_code} http://memory:49374/healthz) || code=000
      if [ \"\$code\" = 200 ]; then exit 0; fi
      sleep 2
    done
    echo ai-memory health check failed >&2
    exit 1
  '"

  # run worker-memory.py on the hub so only the worker token, not the admin token, is sent to the container
  ssh_hub_stdin "python3 -I - ensure '${container_name}'" < "${script_directory}/worker-memory.py"
fi

# step 7.e: register the project in T3 before creating the ai-memory marker
register_t3_project

# step 7.f: create the ai-memory marker even when credential sync is disabled
create_memory_marker

# step 7.g: keep codesync setup independent of the coding agent and T3 session
codesync_command="incus exec --user 1000 --group 100 --env HOME=/home/worker '${container_name}' -- /run/current-system/sw/bin/worker-codesync"
if [[ "$setup_codesync" == true ]]; then
  ssh_hub_stdin "$codesync_command setup '${project_dir}'" < "$pcloud_config"
  ssh_hub "incus exec '${container_name}' -- /run/current-system/sw/bin/systemctl start worker-codesync.service"
else
  ssh_hub "$codesync_command prepare '${project_dir}'"
fi

# step 8/9: warm up T3 HTTPS endpoint and back up /var/lib/tailscale/certs to the hub.
print_provision_step "Wait for T3 HTTPS at https://${tailscale_fqdn}"
wait_for_t3_https
if [[ "$cache_tailscale_certs" == true ]]; then
  backup_tailscale_certs
fi

# step 9/9: configure workstation access to the worker.
print_provision_step 'Create the T3 pairing link and configure workstation access'

# step 9.a: create a one-time T3 pairing link on the worker (valid for 15 minutes)
create_t3_pairing_link

worker_ssh_config_file=""
if [[ "$write_ssh_config" == true ]]; then
  # step 9.b: read the public host key via incus so the first connection does not depend on a network scan
  if ! worker_host_key="$(ssh_hub "incus exec '${container_name}' -- cat /etc/ssh/ssh_host_mldsa44_ed25519_key.pub")"; then
    printf 'failed to read the public SSH host key from %s via %s\n' "$container_name" "$hub_host" >&2
    exit 1
  fi

  # check the public host key with ssh-keygen before saving it in ~/.ssh/known_hosts on the workstation
  write_known_hosts "$tailscale_fqdn" <<< "$worker_host_key"

  # step 9.c: write the SSH alias so the worker can be reached by name from the terminal and VS Code
  worker_ssh_config_file="$(write_ssh_alias "$container_name" "$tailscale_fqdn")"
fi

# step 9.d: try to add the remote project and worktrees directories to VS Code Workspace Trust
worker_vscode_trust_db=""
if [[ "$write_vscode_trust" == true ]]; then
  if ! worker_vscode_trust_db="$(add_vscode_trusted_folders "$container_name" "$project_dir" "$worktrees_dir")"; then
    printf 'warning: failed to update VS Code Workspace Trust for %s\n' "$container_name" >&2
    worker_vscode_trust_db=""
  fi
fi

# step 9.e: print connection details, then try to open T3 Desktop (--open-ade) and VS Code (--open-ide) if requested
printf 'container: %s\n' "$container_name"
printf 'data_volume: %s\n' "${data_volume:-none (root disk)}"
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

# start each launcher outside the agent shell so its children are not killed when setup exits
launch_desktop_app() {
  # unset ELECTRON_RUN_AS_NODE so launching Electron desktop apps from an Electron shell/agent does not boot Electron in Node mode.
  local -a launcher=(env -u ELECTRON_RUN_AS_NODE "$@")

  # keep the service running after the launcher exits if the app is still in its cgroup
  # Note: use a short description instead of logging the command with the pairing URL
  if command -v systemd-run >/dev/null 2>&1 &&
    systemd-run --user --quiet --collect --service-type=exec \
      --property=ExitType=cgroup --description="setup-worker: $1" \
      --property=StandardOutput=null --property=StandardError=null \
      --setenv=PATH -- "${launcher[@]}" 2>/dev/null; then
    return 0
  # without a user manager, wait for the launcher to finish before the agent cleans up the shell
  elif ! "${launcher[@]}" </dev/null >/dev/null 2>&1; then
    printf 'warning: %s failed; use the connection details above to open manually\n' "$1" >&2
  fi
}

if [[ "$open_ide" == true ]]; then
  if command -v code >/dev/null 2>&1; then
    launch_desktop_app code --folder-uri "$vscode_folder_uri"
  else
    printf 'no VS Code CLI found (code); open manually with: code --folder-uri %s\n' "$vscode_folder_uri" >&2
  fi
fi

# xdg-open can wait for the desktop app to close, so start VS Code first
if [[ "$open_ade" == true ]]; then
  if command -v xdg-open >/dev/null 2>&1; then
    launch_desktop_app xdg-open "$desktop_pair_url"
  elif command -v open >/dev/null 2>&1; then
    launch_desktop_app open "$desktop_pair_url"
  else
    printf 'no desktop opener found (xdg-open or open); paste the pairing URL into T3 Desktop manually\n' >&2
  fi
fi
