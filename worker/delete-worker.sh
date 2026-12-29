#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
Usage: delete-worker.sh <project> [options] (--print-plan | --confirm <project>-worker)

Delete one incus worker and its root disk. Keep its independent <project>-data volume.

  --host <ssh-host>          hub SSH host alias (or set HUB_HOST)
  --ssh-config <path>        SSH config passed via ssh -F (or set SSH_CONFIG)
  --print-plan               preview the target without connecting
  --confirm <project>-worker authorize deletion of this exact container
  --no-deploy-key            skip github deploy key lookup and revocation
  --no-tailscale             only after verifying no tailscale machine needs removal
  --no-ai-memory             only after verifying no client token needs revocation
  -h, --help                 show this help message
USAGE
}

hub_host="${HUB_HOST:-}"
ssh_config="${SSH_CONFIG:-}"
project_name=''
confirmation=''
print_plan=false
revoke_token=true
check_deploy_key=true
remove_tailscale=true

while (( $# )); do
  case "$1" in
    --host|--ssh-config|--confirm)
      if [[ -z "${2:-}" || "$2" == -* ]]; then
        printf 'missing value for %s\n' "$1" >&2
        exit 1
      fi
      case "$1" in
        --host) hub_host="$2" ;;
        --ssh-config) ssh_config="$2" ;;
        --confirm) confirmation="$2" ;;
      esac
      shift 2 ;;
    --print-plan) print_plan=true; shift ;;
    --no-deploy-key) check_deploy_key=false; shift ;;
    --no-tailscale) remove_tailscale=false; shift ;;
    --no-ai-memory) revoke_token=false; shift ;;
    -h|--help) usage; exit 0 ;;
    -*) printf 'unknown option: %s\n' "$1" >&2; exit 1 ;;
    *)
      if [[ -n "$project_name" || ! "$1" =~ ^[a-z0-9][a-z0-9-]{0,48}$ ]]; then
        printf 'expected one project name (lowercase letters, digits and hyphens)\n' >&2
        exit 1
      fi
      project_name="$1"
      shift ;;
  esac
done

if [[ -z "$project_name" ]]; then
  printf 'project name is required\n' >&2
  exit 1
fi
if [[ -z "$hub_host" || "$hub_host" == -* || "$hub_host" =~ [[:space:]] ]]; then
  printf 'expected a hub SSH alias (--host or HUB_HOST)\n' >&2
  exit 1
fi

ssh_args=()
if [[ -n "$ssh_config" ]]; then
  if [[ ! -r "$ssh_config" ]]; then
    printf 'SSH config file is not readable: %s\n' "$ssh_config" >&2
    exit 1
  fi
  ssh_args=(-F "$ssh_config")
fi

container_name="${project_name}-worker"
if [[ "$print_plan" == true ]]; then
  printf 'host=%s\ncontainer=%s\nrevoke_ai_memory=%s\nrevoke_deploy_key=%s\n' "$hub_host" "$container_name" "$revoke_token" "$check_deploy_key"
  printf 'keep_if_attached=default/%s-data\n' "$project_name"
  printf 'remove_tailscale=%s\n' "$remove_tailscale"
  printf 'cleanup_workstation=true\n'
  exit 0
fi
if [[ "$confirmation" != "$container_name" ]]; then
  printf 'permanent deletion requires --confirm %s\n' "$container_name" >&2
  exit 1
fi

# match key material across all pages; titles may be reused after a worker is recreated
revoke_deploy_key() {
  local repository="$1" public_key="$2" key_id
  if ! command -v gh >/dev/null; then
    printf 'github deploy key found; install gh and sign in on the workstation\n' >&2
    exit 1
  fi
  if ! command -v jq >/dev/null; then
    printf 'install jq on the workstation to match the github deploy key\n' >&2
    exit 1
  fi

  if ! key_id="$(gh api --hostname github.com --paginate "repos/$repository/keys" \
    | jq -esr --arg key "$public_key" '
      if length == 0 or any(.[]; type != "array") then error("invalid deploy key listing") else . end
      | [.[][] | select((.key | split(" ")[:2] | join(" ")) == $key) | .id]
      | if length == 0 then "none"
        elif length == 1 and (.[0] | type == "number" and . > 0 and . == floor) then .[0]
        else error("expected one numeric deploy key ID") end
    ')"; then
    printf 'cannot identify the deploy key for %s; check gh access and repository keys\n' "$repository" >&2
    exit 1
  fi

  if [[ "$key_id" == none ]]; then
    printf 'No matching deploy key on github.com/%s\n' "$repository"
  else
    gh repo deploy-key delete "$key_id" --repo "github.com/$repository"
    printf 'Revoked deploy key %s on github.com/%s\n' "$key_id" "$repository"
  fi
}

unlink_workstation_t3_environments() {
  local container="$1"
  shift
  local t3_home="${T3CODE_HOME:-${HOME}/.t3}"
  if ! command -v t3 >/dev/null 2>&1 || [[ ! -d "${t3_home}/userdata" ]]; then
    return 0
  fi

  local list_json=""
  if ! list_json="$(t3 environment list --base-dir "$t3_home" --json 2>/dev/null)"; then
    printf 'warning: failed to inspect local T3 linked environments; check with t3 environment list\n' >&2
    return 0
  fi

  local matched_ids=""
  if command -v python3 >/dev/null 2>&1; then
    if ! matched_ids="$(python3 -c '
import json
import sys

container = sys.argv[1]
dot = chr(46)
fqdns = {f"https://{host.rstrip(dot).lower()}" for host in sys.argv[2:] if host}
try:
    items = json.load(sys.stdin)
except json.JSONDecodeError:
    sys.exit(1)
if not isinstance(items, list):
    sys.exit(1)

for item in items:
    if not isinstance(item, dict):
        continue
    env_id = item.get("environmentId")
    if not isinstance(env_id, str) or not env_id:
        continue
    urls = {
        str(url).rstrip("/").lower()
        for url in (item.get("urls") or [])
        if isinstance(url, str)
    }
    if item.get("label") == container or bool(urls & fqdns):
        print(env_id)
' "$container" "$@" <<< "$list_json")"; then
      printf 'warning: failed to parse local T3 linked environments; check with t3 environment list\n' >&2
      return 0
    fi
  elif command -v jq >/dev/null 2>&1; then
    local fqdns_json="[]"
    if (( $# > 0 )); then
      fqdns_json="$(printf '%s\n' "$@" | jq -R 'select(length > 0) | "https://" + (sub("\\.$"; "") | ascii_downcase)' | jq -s .)"
    fi
    if ! matched_ids="$(jq -r --arg container "$container" --argjson fqdns "$fqdns_json" '
      if type != "array" then error("invalid environment list") else . end
      | .[]
      | select(type == "object" and (.environmentId | type == "string" and length > 0))
      | select(
          .label == $container
          or any((.urls // [])[]; type == "string" and (($fqdns | index(sub("/+$"; "") | ascii_downcase)) != null))
        )
      | .environmentId
    ' <<< "$list_json")"; then
      printf 'warning: failed to parse local T3 linked environments; check with t3 environment list\n' >&2
      return 0
    fi
  else
    printf 'warning: neither python3 nor jq is available; check local T3 linked environments manually\n' >&2
    return 0
  fi

  local env_id=""
  while IFS= read -r env_id; do
    if [[ -z "$env_id" ]]; then
      continue
    fi
    if t3 environment unlink --base-dir "$t3_home" "$env_id" >/dev/null; then
      printf 'Unlinked local T3 environment %s for %s\n' "$env_id" "$container"
    else
      printf 'warning: failed to unlink local T3 environment %s\n' "$env_id" >&2
    fi
  done <<< "$matched_ids"
}

script_directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=./worker-ssh-config.sh
source "${script_directory}/worker-ssh-config.sh"
# shellcheck source=./worker-vscode-trust.sh
source "${script_directory}/worker-vscode-trust.sh"

token_option=''
if [[ "$revoke_token" == false ]]; then
  token_option=-without-token
fi

delete_step=0
delete_steps=4
print_delete_step() {
  delete_step=$((delete_step + 1))
  printf '\n--- [%d/%d] %s ---\n' "$delete_step" "$delete_steps" "$1" >&2
}

# step 1/4: verify the worker on the hub and derive its public key inside the container.
print_delete_step "Inspect $container_name, its deploy key and tailscale identity on $hub_host"
# bind deletion to the container inspected before the workstation contacted github
instance_id=''
tailscale_fqdn=''
if [[ "$check_deploy_key" == true ]]; then
  details="$(ssh "${ssh_args[@]}" "$hub_host" "python3 -I - inspect$token_option $container_name" < "$script_directory/worker-memory.py")"
  read -r instance_id repository public_key <<< "$details"
  if [[ "$details" == *$'\n'* || ! "$instance_id" =~ ^[a-zA-Z0-9-]+$ || -z "$repository" ]]; then
    printf 'invalid worker identity or deploy key response from the hub\n' >&2
    exit 1
  fi
else
  printf '  Deploy key: Skipped (--no-deploy-key)\n' >&2
fi

if [[ "$remove_tailscale" == true ]]; then
  device_script="$script_directory/worker-devices.py"
  identity="$(python3 -I "$device_script" inspect "$container_name" --host "$hub_host" --ssh-config "$ssh_config")"
  if [[ ! "$identity" =~ ^([a-zA-Z0-9-]+)\ ([a-zA-Z0-9_-]+)\ ([A-Za-z0-9][A-Za-z0-9.-]{0,252})$ ]]; then
    printf 'invalid tailscale identity response\n' >&2
    exit 1
  fi
  device_uuid="${BASH_REMATCH[1]}"
  node_id="${BASH_REMATCH[2]}"
  tailscale_fqdn="${BASH_REMATCH[3]}"
  if [[ -n "$instance_id" && "$instance_id" != "$device_uuid" ]]; then
    printf 'incus UUID changed during tailscale inspection\n' >&2
    exit 1
  fi
  instance_id="$device_uuid"
  printf 'Verified tailscale device %s for %s\n' "$node_id" "$container_name"
else
  printf '  Skipped tailscale device removal (--no-tailscale)\n' >&2
fi

# step 2/4: revoke only the github deploy key matching the worker public key.
print_delete_step 'Revoke the matching github deploy key'
if [[ "$check_deploy_key" == false ]]; then
  printf '  Skipped (--no-deploy-key)\n' >&2
elif [[ "$repository" == none && -z "$public_key" ]]; then
  printf 'No managed github deploy key on %s\n' "$container_name"
elif [[ -z "$public_key" ]]; then
  printf 'missing public key in the hub response\n' >&2
  exit 1
else
  revoke_deploy_key "$repository" "$public_key"
fi

# step 3/4: verify the target, revoke the ai-memory token and recheck the UUID before deletion.
print_delete_step "Verify and delete $container_name on $hub_host"
if [[ "$revoke_token" == false ]]; then
  printf '  Skipped ai-memory token revocation (--no-ai-memory)\n' >&2
fi
ssh "${ssh_args[@]}" "$hub_host" "python3 -I - delete$token_option $container_name $instance_id" < "$script_directory/worker-memory.py"
if [[ "$remove_tailscale" == true ]]; then
  if ! python3 -I "$device_script" remove "$container_name" --node "$node_id" \
    --confirm "$confirmation" --host "$hub_host" --ssh-config "$ssh_config"; then
    printf 'Container deleted; tailscale cleanup pending for node %s. Check Machines before retrying.\n' "$node_id" >&2
    exit 1
  fi
fi

# step 4/4: remove workstation SSH alias, known_hosts entry, VS Code Workspace Trust and local T3 links.
print_delete_step "Clean up workstation SSH, VS Code and T3 entries for $container_name"
alias_fqdn=""
if ! alias_fqdn="$(read_ssh_alias_hostname "$container_name")"; then
  alias_fqdn=""
fi

if removed_ssh_alias="$(remove_ssh_alias "$container_name")"; then
  if [[ -n "$removed_ssh_alias" ]]; then
    printf 'Removed SSH config %s\n' "$removed_ssh_alias"
  fi
else
  printf 'warning: failed to remove SSH config for %s\n' "$container_name" >&2
fi

known_host_targets=()
if [[ -n "$tailscale_fqdn" ]]; then
  known_host_targets+=("$tailscale_fqdn")
fi
if [[ -n "$alias_fqdn" && "$alias_fqdn" != "$tailscale_fqdn" ]]; then
  known_host_targets+=("$alias_fqdn")
fi

for target_fqdn in "${known_host_targets[@]}"; do
  if removed_known_hosts="$(remove_known_hosts "$target_fqdn")"; then
    if [[ -n "$removed_known_hosts" ]]; then
      printf 'Removed SSH known_hosts entry for %s from %s\n' "$target_fqdn" "$removed_known_hosts"
    fi
  else
    printf 'warning: failed to remove SSH known_hosts entry for %s\n' "$target_fqdn" >&2
  fi
done

if removed_vscode_trust="$(remove_vscode_trusted_folders "$container_name")"; then
  if [[ -n "$removed_vscode_trust" ]]; then
    printf 'Removed VS Code Workspace Trust entries for %s from %s\n' "$container_name" "$removed_vscode_trust"
  fi
else
  printf 'warning: failed to remove VS Code Workspace Trust entries for %s\n' "$container_name" >&2
fi

unlink_workstation_t3_environments "$container_name" "${known_host_targets[@]}"
printf 'T3 Desktop: remove %s manually if paired (saved environments are encrypted by the OS keyring)\n' "$container_name"
