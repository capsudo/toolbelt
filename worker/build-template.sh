#!/usr/bin/env bash
# build and publish the local nixos incus template image on the VPS over SSH.
set -euo pipefail

script_directory="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
profiles_directory="${script_directory}/profiles"
nix_directory="${script_directory}/nix"

vps_host="${VPS_HOST:-}"
base_image="images:nixos/unstable"
enable_docker=false
build_memory="1792MiB"
build_disk="20GiB"
print_plan=false

usage() {
  cat <<'USAGE'
Usage: build-template.sh [options]

Options:
  --host <ssh-host>      VPS SSH host alias (or set VPS_HOST)
  --base-image <image>   stock incus nixos image (default: images:nixos/unstable)
  --docker               build the docker-enabled template (toolbelt-worker-docker)
  --memory <limit>       temporary RAM limit during nixos-rebuild (default: 1792MiB)
  --disk <size>          temporary disk limit during build (default: 20GiB)
  --print-plan           validate arguments and print planned values without connecting
  -h, --help             show this help message
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host)
      if [[ $# -lt 2 ]]; then printf 'missing value for --host\n' >&2; exit 1; fi
      vps_host="$2"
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
    --disk)
      if [[ $# -lt 2 ]]; then printf 'missing value for --disk\n' >&2; exit 1; fi
      build_disk="$2"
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

if [[ -z "$vps_host" ]]; then
  printf 'VPS SSH host is required (pass --host or set VPS_HOST)\n' >&2
  usage >&2
  exit 1
fi

# check required local files before opening an SSH session.
if [[ ! -f "${profiles_directory}/sandbox.json" ]]; then
  printf 'missing base profile: %s/sandbox.json\n' "$profiles_directory" >&2
  exit 1
fi

if [[ ! -f "${profiles_directory}/sandbox-docker.json" ]]; then
  printf 'missing docker profile: %s/sandbox-docker.json\n' "$profiles_directory" >&2
  exit 1
fi

if [[ ! -f "${nix_directory}/flake.nix" ]]; then
  printf 'missing nixos flake: %s/flake.nix\n' "$nix_directory" >&2
  exit 1
fi

if [[ "$enable_docker" == true ]]; then
  flake_target="worker-docker"
  image_alias="toolbelt-worker-docker"
  builder_name="toolbelt-worker-docker-build"
  profile_args=(-p sandbox -p sandbox-docker)
else
  flake_target="worker"
  image_alias="toolbelt-worker"
  builder_name="toolbelt-worker-build"
  profile_args=(-p sandbox)
fi

if [[ "$print_plan" == true ]]; then
  printf 'host=%s\nbase_image=%s\nflake_target=%s\nimage_alias=%s\nbuilder=%s\nmemory=%s\ndisk=%s\n' \
    "$vps_host" "$base_image" "$flake_target" "$image_alias" "$builder_name" "$build_memory" "$build_disk"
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

sync_profile() {
  local profile_name="$1"
  local profile_file="$2"

  ssh "$vps_host" \
    "incus profile show ${profile_name} >/dev/null 2>&1 || incus profile create ${profile_name}; incus profile edit ${profile_name}" \
    < "$profile_file"
}

# synchronize incus profiles from toolbelt before launching the builder container.
sync_profile sandbox "${profiles_directory}/sandbox.json"
sync_profile sandbox-docker "${profiles_directory}/sandbox-docker.json"

# warn when the VPS has no swap because nixos-rebuild can exceed 1.5 GiB RAM.
swap_total_kb="$(ssh "$vps_host" "awk '/^SwapTotal:/ { print \$2 }' /proc/meminfo")"
if [[ -z "$swap_total_kb" || "$swap_total_kb" -eq 0 ]]; then
  printf 'warning: %s has 0 swap; nixos-rebuild may hit OOM on a 2 GB VPS\n' "$vps_host" >&2
fi

# remove any leftover builder container and launch a fresh stock nixos container.
ssh "$vps_host" "set -euo pipefail
  incus delete -f '${builder_name}' 2>/dev/null || true
  incus launch '${base_image}' '${builder_name}' ${profile_args[*]}
  incus config set '${builder_name}' limits.memory='${build_memory}'
  incus config device override '${builder_name}' root size='${build_disk}'
  for _ in \$(seq 1 60); do
    ip4=\$(incus list '${builder_name}' -c 4 --format csv | awk '{ print \$1 }')
    if [[ -n \"\$ip4\" ]]; then break; fi
    sleep 1
  done
"

# copy worker/nix into the builder container over stdin so no temporary files remain on the VPS host.
tar -C "$nix_directory" -cf - . | ssh "$vps_host" "set -euo pipefail
  incus exec '${builder_name}' -- mkdir -p /etc/nixos/toolbelt-worker
  incus exec '${builder_name}' -- tar -C /etc/nixos/toolbelt-worker -xf -
"

# evaluate and activate the nixos configuration once, then strip per-instance state before publishing.
ssh "$vps_host" "set -euo pipefail
  incus exec '${builder_name}' -- sh -eu -c '
    nixos-rebuild switch --flake /etc/nixos/toolbelt-worker#${flake_target}
    nix-collect-garbage -d
    rm -rf /var/lib/tailscale/* /etc/ssh/ssh_host_* /home/worker/.ssh/authorized_keys /home/worker/.t3/userdata/statev2.sqlite*
    truncate -s 0 /etc/machine-id
  '
  incus stop '${builder_name}'
  incus image delete '${image_alias}' 2>/dev/null || true
  incus publish '${builder_name}' --alias '${image_alias}' description='Toolbelt NixOS ${flake_target} template'
  incus delete '${builder_name}'
  incus image list '${image_alias}'
"

printf 'published local incus template image: %s on %s\n' "$image_alias" "$vps_host"
