#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
Usage: delete-worker.sh PROJECT [options] (--print-plan | --confirm PROJECT-worker)

Permanently delete one incus worker, including its checkout, worktrees and T3 state.

  --host <ssh-host>          hub SSH host alias (or set HUB_HOST)
  --ssh-config <path>        SSH config passed via ssh -F (or set SSH_CONFIG)
  --print-plan               preview the target without connecting
  --confirm PROJECT-worker   authorize deletion of this exact container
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
  printf 'host=%s\ncontainer=%s\nrevoke_ai_memory=%s\n' "$hub_host" "$container_name" "$revoke_token"
  exit 0
fi
if [[ "$confirmation" != "$container_name" ]]; then
  printf 'permanent deletion requires --confirm %s\n' "$container_name" >&2
  exit 1
fi

action=delete
if [[ "$revoke_token" == false ]]; then
  action=delete-without-token
fi
script_directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ssh "${ssh_args[@]}" "$hub_host" "python3 -I - $action $container_name" < "$script_directory/worker-memory.py"

printf 'Remove %s from Tailscale Machines and revoke its github deploy key if configured.\n' "$container_name"
