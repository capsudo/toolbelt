#!/usr/bin/env python3
"""Run inside a Codespace: python3 - OWNER/REPO PROJECT < this-file."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

repo, project = sys.argv[1:]
if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo) or not re.fullmatch(r"[A-Za-z0-9_.-]+", project):
    raise SystemExit("Invalid repository or project")
root = Path('/workspaces') / project

def git(*args):
    return subprocess.check_output(['git', '-C', str(root), *args], text=True).strip()

origin = git('remote', 'get-url', 'origin')
normalized = origin.removesuffix('.git').replace('git@github.com:', 'https://github.com/').rstrip('/')
if normalized.lower() != f'https://github.com/{repo}'.lower():
    raise SystemExit('Workspace origin does not match the requested repository')
if git('ls-files', '--', 'codesync'):
    raise SystemExit('codesync already contains tracked files; stop for review')
(root / 'codesync').mkdir(exist_ok=True)
exclude = Path(git('rev-parse', '--path-format=absolute', '--git-path', 'info/exclude'))
exclude.parent.mkdir(parents=True, exist_ok=True)
old = exclude.read_text() if exclude.exists() else ''
if '/codesync/' not in old.splitlines():
    with exclude.open('a') as out:
        out.write(('\n' if old and not old.endswith('\n') else '') + '/codesync/\n')
subprocess.run(['git', '-C', str(root), 'check-ignore', '-q', 'codesync/'], check=True)
bin_dir = Path.home() / '.local/bin'
bin_dir.mkdir(parents=True, exist_ok=True)
rclone = bin_dir / 'rclone'
version = '1.76.0'
if not rclone.exists():
    asset = f'rclone-v{version}-linux-amd64.zip'
    base = f'https://downloads.rclone.org/v{version}'
    checksums = subprocess.check_output(['curl', '-fsSL', '--retry', '2', base + '/SHA256SUMS'], timeout=90).decode()
    expected = next(line.split()[0] for line in checksums.splitlines() if line.split() and line.split()[-1] == asset)
    data = subprocess.check_output(['curl', '-fsSL', '--retry', '2', base + '/' + asset], timeout=180)
    if hashlib.sha256(data).hexdigest() != expected:
        raise SystemExit('rclone checksum mismatch')
    with tempfile.TemporaryFile() as archive:
        archive.write(data)
        archive.seek(0)
        with zipfile.ZipFile(archive) as z:
            binary = z.read(f'rclone-v{version}-linux-amd64/rclone')
    rclone.write_bytes(binary)
    rclone.chmod(0o755)
state = Path('/workspaces/.codesync') / project
state.mkdir(parents=True, exist_ok=True)
state.chmod(0o700)
config_dir = Path.home() / '.config/rclone'
config_dir.mkdir(parents=True, exist_ok=True)
worker = bin_dir / f'codesync-{project}'
script = r'''#!/usr/bin/env bash
set -euo pipefail
umask 077
ROOT=__ROOT__
STATE=__STATE__
RCLONE="$HOME/.local/bin/rclone"
CONFIG="$HOME/.config/rclone/worker-projects.conf"
LEGACY_CONFIG="$HOME/.config/rclone/cloud-projects.conf"
if [[ ! -e "$CONFIG" && -e "$LEGACY_CONFIG" ]]; then
  CONFIG="$LEGACY_CONFIG"
fi
REMOTE=__REMOTE__
mkdir -p "$STATE"
case "${1:-run}" in
  start)
    [[ -f "$CONFIG" && -f "$STATE/initialized" ]] || exit 0
    # A separate lock prevents duplicate background workers across SSH connections.
    nohup "$0" daemon </dev/null >>"$STATE/worker.log" 2>&1 &
    exit 0 ;;
  daemon)
    exec 8>"$STATE/daemon.lock"
    flock -n 8 || exit 0
    while true; do
      "$0" run || exit "$?"
      sleep 60
    done ;;
  init|run|dry-run) ;;
  *) echo 'Use init, dry-run, run or start' >&2; exit 2 ;;
esac
exec 9>"$STATE/sync.lock"
flock -w 120 9 || { echo 'Another sync is still running' >&2; exit 1; }
[[ -d "$ROOT/codesync" && -f "$CONFIG" ]] || { echo 'Folder or pCloud configuration missing' >&2; exit 1; }
mode="${1:-run}"
args=(bisync "$ROOT/codesync" "$REMOTE" --config "$CONFIG" --workdir "$STATE/bisync"
  --resilient --recover --max-lock 2m --max-delete 50 --conflict-resolve none
  --backup-dir1 "$STATE/backups/$(date -u +%Y%m%dT%H%M%SZ)"
  --backup-dir2 "pcloud:codesync-backups/__PROJECT__/$(date -u +%Y%m%dT%H%M%SZ)"
  --log-file "$STATE/bisync.log" --log-level INFO)
[[ "$mode" = dry-run ]] || args+=(--check-access)
if [[ "$mode" = init || "$mode" = dry-run ]]; then
  [[ ! -f "$STATE/initialized" ]] || { echo 'Already initialized: refusing another resync' >&2; exit 1; }
  # Preserve both trees before merging. No automatic --resync on later failures.
  if [[ "$mode" = init ]]; then
    "$RCLONE" copy "$ROOT/codesync" "$STATE/initial-local-backup" --config "$CONFIG"
    "$RCLONE" copy "$REMOTE" "$STATE/initial-pcloud-backup" --config "$CONFIG"
    if [[ ! -e "$ROOT/codesync/RCLONE_TEST" ]]; then
      printf 'codesync access check\n' >"$ROOT/codesync/RCLONE_TEST"
    fi
    "$RCLONE" copyto "$ROOT/codesync/RCLONE_TEST" "$REMOTE/RCLONE_TEST" --config "$CONFIG"
  fi
  args+=(--resync --resync-mode newer)
  [[ "$mode" != dry-run ]] || args+=(--dry-run)
else
  [[ -f "$STATE/initialized" ]] || { echo 'Review dry-run and run init first' >&2; exit 1; }
fi
"$RCLONE" "${args[@]}"
[[ "$mode" != init ]] || touch "$STATE/initialized"
'''
import shlex
script = script.replace('__ROOT__', shlex.quote(str(root))).replace('__STATE__', shlex.quote(str(state))).replace('__REMOTE__', shlex.quote(f'pcloud:codesync/{project}')).replace('__PROJECT__', project)
worker.write_text(script)
worker.chmod(0o700)
# Start/restart on agent SSH access and on terminal login, without altering source.
for hook in [Path.home() / '.ssh/rc', Path.home() / '.bashrc']:
    hook.parent.mkdir(parents=True, exist_ok=True)
    marker = f'# worker-project codesync {project}'
    legacy_marker = f'# cloud-project codesync {project}'
    previous = hook.read_text() if hook.exists() else ('#!/bin/sh\n' if hook.name == 'rc' else '')
    if marker not in previous and legacy_marker not in previous:
        with hook.open('a') as out:
            out.write('\n' + marker + '\n' + shlex.quote(str(worker)) + ' start >/dev/null 2>&1 || true\n')
print(json.dumps({'project': project, 'repository': repo, 'root': str(root), 'codesyncIgnored': True, 'piGloballyIgnored': True, 'rclone': str(rclone), 'worker': str(worker), 'sync': 'ready' if (state / 'initialized').exists() else 'needs-pcloud-auth-and-initialization'}))
