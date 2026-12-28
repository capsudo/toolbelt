# Repository URL/slug resolution, project slug derivation, and remote clone/verification helpers sourced by provision-worker.sh.
# Expects container_name, project_dir, repo_url, and ssh_hub_stdin to be defined when clone_or_verify_worker_repo is called.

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

# extract OWNER/REPO only for github.com URLs that can use the standard SSH endpoint.
github_repository_from_url() {
  local url="${1%.git}"
  local pattern='^(https://github\.com/|git@github\.com:|ssh://git@github\.com(:22)?/)([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)$'

  if [[ "$url" =~ $pattern && "${BASH_REMATCH[3]}" != . && "${BASH_REMATCH[4]}" != . ]]; then
    printf '%s/%s' "${BASH_REMATCH[3]}" "${BASH_REMATCH[4]}"
  else
    return 1
  fi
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

# copy only the workstation commit identity, not credentials or other git settings
sync_worker_git_identity() {
  local key value
  local -a identity=()
  for key in user.name user.email; do
    # read both global config files and their includes outside the current checkout
    if ! value="$(git -C / config --get "$key")" || [[ ! "$value" =~ [^[:space:]] || "$value" =~ [[:cntrl:]] ]]; then
      printf 'warning: missing or invalid workstation git %s; skipping git identity sync\n' "$key" >&2
      return 0
    fi
    identity+=("$value")
  done

  # use ~/.gitconfig explicitly because git --global may write to the Home Manager file at ~/.config/git/config
  printf '%s\n' "${identity[@]}" | ssh_hub_stdin "incus exec --user 1000 --group 100 --env HOME=/home/worker '${container_name}' -- sh -eu -c '
    export PATH=/etc/profiles/per-user/worker/bin:/run/current-system/sw/bin:\$PATH
    IFS= read -r name
    IFS= read -r email
    git config --file \"\$HOME/.gitconfig\" user.name \"\$name\"
    git config --file \"\$HOME/.gitconfig\" user.email \"\$email\"
  '"
}

# clone --repo into /<project> on first run, or verify the existing checkout origin on reuse.
# Note: the repository URL is piped over stdin so remote shell layers never interpret URL characters.
# Note: prepare-key checks the workspace before returning a public key; clone runs after registration.
clone_or_verify_worker_repo() {
  local mode="$1" key_repository
  key_repository="$(printf '%s' "$github_repository" | tr '[:upper:]' '[:lower:]')"
  printf '%s\n' "$mode" "$repo_url" "$key_repository" | ssh_hub_stdin "incus exec --user 1000 --group 100 --env HOME=/home/worker '${container_name}' -- sh -eu -c '
    export PATH=/etc/profiles/per-user/worker/bin:/run/wrappers/bin:/run/current-system/sw/bin:\$PATH
    IFS= read -r mode
    IFS= read -r repo_url
    IFS= read -r github_repository
    workspace=${project_dir}
    normalize_repo() {
      printf \"%s\" \"\$1\" | tr \"[:upper:]\" \"[:lower:]\" | sed -E -e \"s|^[a-z][a-z0-9+.-]*://([^/@]+@)?||\" -e \"s|^[^/@:]+@([^:/]+):|\\1/|\" -e \"s|^([^/:]+):[0-9]+/|\\1/|\" -e \"s|/+\\$||\" -e \"s|\\.git\\$||\"
    }
    action=clone
    if [ -e \"\$workspace/.git\" ]; then
      action=reuse
      existing_origin=\$(git -C \"\$workspace\" remote get-url --all origin 2>/dev/null || true)
      if [ -z \"\$existing_origin\" ] || [ \"\$(normalize_repo \"\$existing_origin\")\" != \"\$(normalize_repo \"\$repo_url\")\" ]; then
        printf \"workspace origin does not match requested --repo (existing: %s, requested: %s)\\n\" \"\${existing_origin:-none}\" \"\$repo_url\" >&2
        exit 1
      fi
    elif [ -d \"\$workspace\" ]; then
      # escape newlines in filenames so an extra file cannot disappear in command substitution
      entries=\$(ls -Ab --ignore=.ai-memory.toml --ignore=codesync -- \"\$workspace\")
      marker=\"\$workspace/.ai-memory.toml\"
      folder=\"\$workspace/codesync\"
      if [ -L \"\$folder\" ] || { [ -e \"\$folder\" ] && [ ! -d \"\$folder\" ]; }; then
        printf \"expected a real codesync directory\\n\" >&2
        exit 1
      fi
      if [ -z \"\$entries\" ] && [ -f \"\$marker\" ] && [ ! -L \"\$marker\" ]; then
        action=attach
      elif [ -n \"\$(ls -Ab -- \"\$workspace\")\" ]; then
        printf \"%s is not empty and not a git repository; refusing to clone\\n\" \"\$workspace\" >&2
        exit 1
      fi
    fi

    if [ -n \"\$github_repository\" ]; then
      key_dir=\"\$HOME/.ssh/toolbelt-github-deploy/\$github_repository\"
      key_file=\"\$key_dir/id_ed25519\"
      # configure Git only in this checkout and its worktrees, without changing worker SSH defaults.
      ssh_command=\"ssh -F /dev/null -o BatchMode=yes -o IdentitiesOnly=yes -o IdentityAgent=none -o StrictHostKeyChecking=yes -o GlobalKnownHostsFile=/dev/null -o HostKeyAlgorithms=ssh-ed25519 -o UserKnownHostsFile=\\\"\$key_dir/known_hosts\\\" -i \\\"\$key_file\\\"\"
      if [ \"\$action\" = reuse ]; then
        existing_ssh_command=\$(git -C \"\$workspace\" config --local --get-all core.sshCommand || true)
        if [ -n \"\$existing_ssh_command\" ] && [ \"\$existing_ssh_command\" != \"\$ssh_command\" ]; then
          printf \"workspace has a custom core.sshCommand; use --no-deploy-key to keep it\\n\" >&2
          exit 1
        fi
        if git -C \"\$workspace\" config --local --get-all remote.origin.pushurl >/dev/null; then
          printf \"workspace has a separate origin push URL; use --no-deploy-key to keep it\\n\" >&2
          exit 1
        fi
      fi

      if [ \"\$mode\" = prepare-key ]; then
        umask 077
        install -d -m 0700 \"\$key_dir\"
        if [ ! -f \"\$key_file\" ]; then
          ssh-keygen -q -t ed25519 -N \"\" -f \"\$key_file\" </dev/null
        fi
        # inherited filesystem ACLs can grant permissions despite umask.
        chmod 0600 \"\$key_file\"
        # trust the published github.com Ed25519 host key, not the first key received over the network.
        printf \"%s\\n\" \"github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl\" > \"\$key_dir/known_hosts\"
        exec ssh-keygen -y -P \"\" -f \"\$key_file\"
      fi

      if [ \"\$action\" = reuse ]; then
        git -C \"\$workspace\" config --local core.sshCommand \"\$ssh_command\"
        git -C \"\$workspace\" remote set-url origin \"\$repo_url\"
        exit 0
      fi
    elif [ \"\$action\" = reuse ]; then
      exit 0
    else
      export GIT_SSH_COMMAND=\"\${GIT_SSH_COMMAND:-ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new}\"
    fi

    export GIT_TERMINAL_PROMPT=0
    if [ \"\$action\" = attach ]; then
      # keep .git temporary so a failed fetch or switch cannot be mistaken for a completed checkout on retry
      tmp=\$(mktemp -d \"\$workspace/.attach.XXXXXX\")
      trap \"rm -rf -- \$tmp\" EXIT
      cd \"\$tmp\"
      git init -q
      if [ -n \"\$github_repository\" ]; then
        git config --local core.sshCommand \"\$ssh_command\"
      fi
      git remote add origin \"\$repo_url\"
      git fetch origin

      # empty remotes have no branch to check out yet
      first_ref=\$(git for-each-ref --count=1 refs/remotes/origin)
      if [ -n \"\$first_ref\" ]; then
        # only query the remote again if origin/HEAD was not set during fetch
        if ! branch=\$(git symbolic-ref -q refs/remotes/origin/HEAD); then
          git remote set-head origin --auto
          branch=\$(git symbolic-ref refs/remotes/origin/HEAD)
        fi
        # a tracked file anywhere under codesync would be uploaded even without a filename collision
        tracked=\$(git ls-tree --name-only \"\$branch\" -- codesync)
        if [ -n \"\$tracked\" ]; then
          printf \"remote branch tracks codesync; refusing to attach\\n\" >&2
          exit 1
        fi
        git --work-tree=\"\$workspace\" switch --no-overwrite-ignore --track \"\$branch\"
      fi
      mv -T .git \"\$workspace/.git\"
    elif [ -n \"\$github_repository\" ]; then
      git clone --config \"core.sshCommand=\$ssh_command\" -- \"\$repo_url\" \"\$workspace\" >&2
    else
      git clone -- \"\$repo_url\" \"\$workspace\" >&2
    fi
  '"
}

# create `.ai-memory.toml`
create_worker_memory_marker() {
  ssh_hub_stdin "incus exec --user 1000 --group 100 --env PATH=/run/current-system/sw/bin:/bin --cwd '${project_dir}' '${container_name}' -- sh -eu -s -- '${project_name}'" \
    < "${script_directory}/../ai-memory/scripts/create-marker.sh"
}

# register only the public key using workstation gh so no github account token is copied into the worker.
register_worker_deploy_key() {
  local worker_public_key key_status key_id
  local ed25519_pattern='^(ssh-ed25519 [A-Za-z0-9+/]{68})([[:blank:]][^[:cntrl:]]*)?$'

  if ! worker_public_key="$(clone_or_verify_worker_repo prepare-key)"; then
    printf 'cannot prepare a deploy key in %s\n' "$container_name" >&2
    return 1
  fi
  if [[ ! "$worker_public_key" =~ $ed25519_pattern ]]; then
    printf 'invalid Ed25519 public key returned by %s\n' "$container_name" >&2
    return 1
  fi
  worker_public_key="${BASH_REMATCH[1]}"

  # use the API list because gh repo deploy-key list exits nonzero when no keys exist.
  if ! key_status="$(gh api --hostname github.com --paginate "repos/${github_repository}/keys" \
    | jq -esr --arg key "$worker_public_key" '
      if length == 0 or any(.[]; type != "array") then error("invalid deploy key listing") else . end
      | [.[][] | select((.key | split(" ")[:2] | join(" ")) == $key)]
      | if length == 0 then "missing"
        elif length != 1 then error("ambiguous deploy key match")
        elif .[0].read_only == false then "write"
        elif .[0].read_only == true and (.[0].id | type == "number" and . > 0 and . == floor)
          then "read-only:\(.[0].id)"
        else error("invalid deploy key permissions or ID") end
    ')"; then
    printf 'cannot list deploy keys for %s; check workstation gh login and repository admin access\n' "$github_repository" >&2
    return 1
  fi

  case "$key_status" in
    write) return 0 ;;
    read-only:*)
      key_id="${key_status#read-only:}"
      if [[ "$replace_read_only_key" != "$key_id" ]]; then
        printf 'deploy key %s for %s on %s is read-only; after approval to grant write access, rerun with --replace-read-only-key %s\n' \
          "$key_id" "$container_name" "$github_repository" "$key_id" >&2
        return 1
      fi

      # github deploy keys cannot be edited in place; remove only the approved public key match
      if ! gh repo deploy-key delete "$key_id" --repo "github.com/$github_repository"; then
        printf 'could not confirm deletion of deploy key %s on %s; check github before retrying\n' "$key_id" "$github_repository" >&2
        return 1
      fi
      ;;
    missing)
      if [[ -n "$replace_read_only_key" ]]; then
        printf 'no matching key for %s on %s; refusing to replace key %s\n' "$container_name" "$github_repository" "$replace_read_only_key" >&2
        return 1
      fi
      ;;
  esac

  if ! printf '%s\n' "$worker_public_key" | gh repo deploy-key add - \
    --repo "github.com/${github_repository}" --allow-write --title "$container_name" 1>&2; then
    if [[ -n "$replace_read_only_key" ]]; then
      printf 'removed read-only key %s; check github Deploy keys before retrying without --replace-read-only-key\n' "$replace_read_only_key" >&2
    fi
    printf 'cannot add a write deploy key for %s; check repository admin access and deploy-key policy\n' "$github_repository" >&2
    return 1
  fi
}
