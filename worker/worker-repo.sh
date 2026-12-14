# Repository URL/slug resolution, project slug derivation, and remote clone/verification helpers sourced by provision-worker.sh.
# Expects container_name, repo_url, and ssh_hub_stdin to be defined when clone_or_verify_worker_repo is called.

resolve_repo_url() {
  local raw="$1"
  local slug_pattern='^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(\.git)?/?$'
  local http_or_ssh_pattern='^(https?|ssh)://([A-Za-z0-9._-]+@)?[A-Za-z0-9._-]+(:[0-9]+)?/[A-Za-z0-9._~/@+%-]+$'
  local scp_pattern='^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+:[A-Za-z0-9._~/@+%-]+$'
  local dotdot_pattern='(^|[/:])\.\.([/:]|$)'

  if [[ -z "$raw" || "$raw" == -* || "$raw" =~ $dotdot_pattern ]]; then
    return 1
  fi

  if [[ "$raw" =~ $slug_pattern ]]; then
    local trimmed="${raw%/}"
    trimmed="${trimmed%.git}"
    local owner="${trimmed%%/*}"
    local name="${trimmed#*/}"
    if [[ -z "$owner" || -z "$name" || "$owner" == "." || "$owner" == ".." || "$name" == "." || "$name" == ".." ]]; then
      return 1
    fi
    printf 'https://github.com/%s/%s.git' "$owner" "$name"
    return 0
  fi

  if [[ "$raw" =~ $http_or_ssh_pattern || "$raw" =~ $scp_pattern ]]; then
    local trimmed="$raw"
    while [[ "$trimmed" == */ ]]; do
      trimmed="${trimmed%/}"
    done
    # reject URLs whose path is empty once trailing slashes are removed.
    if [[ "$trimmed" =~ ^(https?|ssh)://[^/]+$ || "$trimmed" == *: ]]; then
      return 1
    fi
    printf '%s' "$trimmed"
    return 0
  fi

  return 1
}

derive_project_name_from_repo() {
  local url="$1"
  local trimmed="${url%/}"
  trimmed="${trimmed%.git}"
  local segment="${trimmed##*/}"
  segment="${segment##*:}"

  printf '%s' "$segment" \
    | tr '[:upper:]' '[:lower:]' \
    | sed -E -e 's/[^a-z0-9-]+/-/g' -e 's/^-+//' -e 's/-+$//'
}

# clone --repo into /home/worker/workspace on first run, or verify the existing checkout origin on reuse.
# Note: the repository URL is piped over stdin so remote shell layers never interpret URL characters.
clone_or_verify_worker_repo() {
  printf '%s\n' "$repo_url" | ssh_hub_stdin "incus exec --user 1000 --group 100 --env HOME=/home/worker '${container_name}' -- sh -eu -c '
    export PATH=/etc/profiles/per-user/worker/bin:/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
    IFS= read -r repo_url
    workspace=/home/worker/workspace
    normalize_repo() {
      printf \"%s\" \"\$1\" | tr \"[:upper:]\" \"[:lower:]\" | sed -E -e \"s|^[a-z][a-z0-9+.-]*://([^/@]+@)?||\" -e \"s|^[^/@:]+@([^:/]+):|\\1/|\" -e \"s|^([^/:]+):[0-9]+/|\\1/|\" -e \"s|/+\\$||\" -e \"s|\\.git\\$||\"
    }
    if [ -e \"\$workspace/.git\" ]; then
      existing_origin=\$(git -C \"\$workspace\" remote get-url origin 2>/dev/null || true)
      if [ -z \"\$existing_origin\" ] || [ \"\$(normalize_repo \"\$existing_origin\")\" != \"\$(normalize_repo \"\$repo_url\")\" ]; then
        printf \"workspace origin does not match requested --repo (existing: %s, requested: %s)\\n\" \"\${existing_origin:-none}\" \"\$repo_url\" >&2
        exit 1
      fi
      exit 0
    fi
    mkdir -p \"\$workspace\"
    if [ -n \"\$(ls -A \"\$workspace\")\" ]; then
      printf \"%s is not empty and not a git repository; refusing to clone\\n\" \"\$workspace\" >&2
      exit 1
    fi
    GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND=\"\${GIT_SSH_COMMAND:-ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new}\" git clone -- \"\$repo_url\" \"\$workspace\" >&2
  '"
}
