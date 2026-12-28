#!/usr/bin/env bash
# build and publish the local nixos incus template image on the hub over SSH.
set -euo pipefail

script_directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
profiles_directory="${script_directory}/profiles"
nix_directory="${script_directory}/nix"

hub_host="${HUB_HOST:-}"
ssh_config="${SSH_CONFIG:-}"
base_image="images:nixos/unstable"
enable_docker=false
build_memory="1792MiB"
build_root_quota="20GiB"
print_plan=false

usage() {
  cat <<'USAGE'
Usage: build-template.sh [options]

Options:
  --host <ssh-host>      hub SSH host alias (or set HUB_HOST)
  --ssh-config <path>    SSH config file passed via ssh -F (or set SSH_CONFIG)
  --base-image <image>   stock incus nixos image (default: images:nixos/unstable)
  --docker               build the docker-enabled template (worker-template-docker)
  --memory <limit>       temporary RAM soft limit during nixos-rebuild (default: 1792MiB)
  --root-quota <size>    temporary root disk quota during build (default: 20GiB)
  --print-plan           validate arguments and print planned values without connecting
  -h, --help             show this help message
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
    --base-image)
      if [[ $# -lt 2 ]]; then printf 'missing value for --base-image\n' >&2; exit 1; fi
      base_image="$2"
      shift 2
      ;;
    --docker)
      enable_docker=true
      shift
      ;;
    --memory)
      if [[ $# -lt 2 ]]; then printf 'missing value for --memory\n' >&2; exit 1; fi
      build_memory="$2"
      shift 2
      ;;
    --root-quota)
      if [[ $# -lt 2 ]]; then printf 'missing value for --root-quota\n' >&2; exit 1; fi
      if [[ ! "$2" =~ ^[1-9][0-9]*(MiB|GiB|MB|GB)$ ]]; then
        printf 'invalid --root-quota value (eg. 20GiB): %s\n' "$2" >&2
        exit 1
      fi
      build_root_quota="$2"
      shift 2
      ;;
    --print-plan)
      print_plan=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      printf 'unknown option: %s\n' "$1" >&2
      usage >&2
      exit 1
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

# check required local files before opening an SSH session.
if [[ ! -f "${profiles_directory}/worker.json" ]]; then
  printf 'missing base profile: %s/worker.json\n' "$profiles_directory" >&2
  exit 1
fi

if [[ ! -f "${profiles_directory}/worker-docker.json" ]]; then
  printf 'missing docker profile: %s/worker-docker.json\n' "$profiles_directory" >&2
  exit 1
fi

if [[ ! -f "${nix_directory}/flake.nix" ]]; then
  printf 'missing nixos flake: %s/flake.nix\n' "$nix_directory" >&2
  exit 1
fi

if [[ "$enable_docker" == true ]]; then
  flake_target="worker-docker"
  image_alias="worker-template-docker"
  builder_name="worker-template-docker-build"
  profile_args=(-p worker -p worker-docker)
else
  flake_target="worker"
  image_alias="worker-template"
  builder_name="worker-template-build"
  profile_args=(-p worker)
fi

if [[ "$print_plan" == true ]]; then
  printf 'host=%s\nssh_config=%s\nbase_image=%s\nflake_target=%s\nimage_alias=%s\nbuilder=%s\nmemory=%s\nroot_quota=%s\n' \
    "$hub_host" "${ssh_config:-default}" "$base_image" "$flake_target" "$image_alias" "$builder_name" "$build_memory" "$build_root_quota"
  exit 0
fi

# check required local executables separately so missing dependencies fail with a clear message.
if ! command -v ssh >/dev/null 2>&1; then
  printf 'required command is missing: ssh\n' >&2
  exit 1
fi

if ! command -v tar >/dev/null 2>&1; then
  printf 'required command is missing: tar\n' >&2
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

  # redirect /dev/null into show and create so only profile edit consumes the JSON stdin.
  ssh_hub_stdin \
    "incus profile show ${profile_name} </dev/null >/dev/null 2>&1 || incus profile create ${profile_name} </dev/null; incus profile edit ${profile_name}" \
    < "$profile_file"
}

# synchronize incus profiles from toolbelt before launching the builder container.
sync_profile worker "${profiles_directory}/worker.json"
sync_profile worker-docker "${profiles_directory}/worker-docker.json"

# warn when the hub has no swap because nixos-rebuild can exceed 1.5 GiB RAM.
swap_total_kb="$(ssh_hub "awk '/^SwapTotal:/ { print \$2 }' /proc/meminfo")"
if [[ -z "$swap_total_kb" || "$swap_total_kb" -eq 0 ]]; then
  printf 'warning: %s has 0 swap; nixos-rebuild may hit OOM on a 2 GB hub\n' "$hub_host" >&2
fi

# remove any leftover builder container and launch a fresh stock nixos container.
# Note: limits.memory.enforce=soft allows cgroup v2 to use host swap during source builds instead of setting memory.swap.max=0.
ssh_hub "set -euo pipefail
  incus delete -f '${builder_name}' 2>/dev/null || true
  incus launch '${base_image}' '${builder_name}' ${profile_args[*]}
  incus config set '${builder_name}' limits.memory='${build_memory}' limits.memory.enforce=soft
  incus config device override '${builder_name}' root size='${build_root_quota}'
  for _ in \$(seq 1 60); do
    ip4=\$(incus list '${builder_name}' -c 4 --format csv | awk '{ print \$1 }')
    if [[ -n \"\$ip4\" ]]; then break; fi
    sleep 1
  done
"

# copy worker/nix into a temporary builder directory in a single incus exec call so no prior command drains stdin before tar reads it.
tar -C "$nix_directory" -cf - . | ssh_hub_stdin \
  "incus exec '${builder_name}' -- sh -eu -c 'mkdir -p /tmp/worker-nix && tar -C /tmp/worker-nix -xf - --no-same-owner'"

# evaluate and activate the nixos configuration once, then strip temporary build files and per-instance state before publishing.
ssh_hub "set -euo pipefail
  incus exec '${builder_name}' -- sh -eu -c '
    export PATH=/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
    nixos-rebuild switch \
      --flake /tmp/worker-nix#${flake_target} \
      --accept-flake-config \
      --option max-jobs 1 \
      --option cores 1
    nix-collect-garbage -d
    systemctl stop user@1000.service 2>/dev/null || true
    rm -rf /tmp/worker-nix /var/lib/tailscale/* /etc/ssh/ssh_host_* /home/worker/.ssh/authorized_keys /home/worker/.t3/*
    truncate -s 0 /etc/machine-id
  '
  incus stop '${builder_name}'
  incus image delete '${image_alias}' 2>/dev/null || true
  incus publish '${builder_name}' --alias '${image_alias}' toolbelt.data=1 description='Toolbelt NixOS ${flake_target} template'
  incus delete '${builder_name}'
  incus image list '${image_alias}'
"

printf 'published local incus template image: %s on %s\n' "$image_alias" "$hub_host"
