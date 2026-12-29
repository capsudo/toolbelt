# Workstation VS Code Workspace Trust helper sourced by setup-worker.sh and delete-worker.sh.

# add remote SSH folder paths as trusted in VS Code globalStorage/state.vscdb.
# Note: VS Code loads state.vscdb into memory at startup, so changes take effect immediately when closed or after a restart.
add_vscode_trusted_folders() {
  local host_alias="$1"
  local project_dir="$2"
  local worktrees_dir="$3"
  local state_db="${4:-${VSCODE_STATE_DB:-}}"
  local host_pattern='^[a-z0-9][a-z0-9-]{0,62}$'
  local path_pattern='^/[A-Za-z0-9._/-]+$'
  local dotdot_pattern='(^|/)\.\.(/|$)'

  if [[ -z "$host_alias" || ! "$host_alias" =~ $host_pattern ]]; then
    printf 'invalid SSH host alias: %s\n' "$host_alias" >&2
    return 1
  fi

  local target_path
  for target_path in "$project_dir" "$worktrees_dir"; do
    if [[ -z "$target_path" || "$target_path" == "/" || ! "$target_path" =~ $path_pattern || "$target_path" =~ $dotdot_pattern ]]; then
      printf 'invalid remote trust path: %s\n' "$target_path" >&2
      return 1
    fi
  done

  if [[ -z "$state_db" ]]; then
    if [[ "$(uname -s)" == "Darwin" ]]; then
      state_db="${HOME}/Library/Application Support/Code/User/globalStorage/state.vscdb"
    else
      state_db="${XDG_CONFIG_HOME:-${HOME}/.config}/Code/User/globalStorage/state.vscdb"
    fi
  fi

  # do not create a partial state.vscdb when VS Code has not initialized its database yet.
  if [[ ! -f "$state_db" ]]; then
    printf 'warning: VS Code state database not found at %s; skipping Workspace Trust update\n' "$state_db" >&2
    return 0
  fi

  if command -v python3 >/dev/null 2>&1; then
    python3 - "$state_db" "$host_alias" "$project_dir" "$worktrees_dir" <<'PY'
import json
import sqlite3
import sys

db_path, host_alias, project_dir, worktrees_dir = sys.argv[1:5]
key = "content.trust.model.key"
authority = f"ssh-remote+{host_alias}"

conn = sqlite3.connect(db_path, timeout=5.0)
try:
    cur = conn.cursor()
    row = cur.execute("SELECT value FROM ItemTable WHERE key = ?", (key,)).fetchone()
    if row and row[0]:
        data = json.loads(row[0])
        if not isinstance(data, dict):
            data = {}
    else:
        data = {}

    entries = data.get("uriTrustInfo")
    if not isinstance(entries, list):
        entries = []
        data["uriTrustInfo"] = entries

    changed = False
    for target_path in (project_dir, worktrees_dir):
        matched = None
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            uri = entry.get("uri")
            if not isinstance(uri, dict):
                continue
            if (
                uri.get("scheme") == "vscode-remote"
                and str(uri.get("authority", "")).lower() == authority.lower()
                and uri.get("path") == target_path
            ):
                matched = entry
                break

        if matched is not None:
            if matched.get("trusted") is not True:
                matched["trusted"] = True
                changed = True
        else:
            entries.append({
                "uri": {
                    "$mid": 1,
                    "path": target_path,
                    "scheme": "vscode-remote",
                    "authority": authority,
                },
                "trusted": True,
            })
            changed = True

    if changed:
        cur.execute(
            "INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)",
            (key, json.dumps(data, separators=(",", ":"))),
        )
        conn.commit()
finally:
    conn.close()
PY
  elif command -v node >/dev/null 2>&1; then
    node --no-warnings - "$state_db" "$host_alias" "$project_dir" "$worktrees_dir" <<'JS'
const { DatabaseSync } = require('node:sqlite');

const [dbPath, hostAlias, projectDir, worktreesDir] = process.argv.slice(2);
const key = 'content.trust.model.key';
const authority = `ssh-remote+${hostAlias}`;

const db = new DatabaseSync(dbPath, { timeout: 5000 });
try {
  const row = db.prepare('SELECT value FROM ItemTable WHERE key = ?').get(key);
  let data = {};
  if (row && row.value) {
    const parsed = JSON.parse(row.value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      data = parsed;
    }
  }
  if (!Array.isArray(data.uriTrustInfo)) {
    data.uriTrustInfo = [];
  }

  let changed = false;
  for (const targetPath of [projectDir, worktreesDir]) {
    const matched = data.uriTrustInfo.find(entry => {
      if (!entry || typeof entry !== 'object' || !entry.uri || typeof entry.uri !== 'object') {
        return false;
      } else {
        return (
          entry.uri.scheme === 'vscode-remote' &&
          String(entry.uri.authority || '').toLowerCase() === authority.toLowerCase() &&
          entry.uri.path === targetPath
        );
      }
    });

    if (matched) {
      if (matched.trusted !== true) {
        matched.trusted = true;
        changed = true;
      }
    } else {
      data.uriTrustInfo.push({
        uri: {
          $mid: 1,
          path: targetPath,
          scheme: 'vscode-remote',
          authority,
        },
        trusted: true,
      });
      changed = true;
    }
  }

  if (changed) {
    db.prepare('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)').run(key, JSON.stringify(data));
  }
} finally {
  db.close();
}
JS
  else
    printf 'warning: neither python3 nor node is available; skipping VS Code Workspace Trust update for %s\n' "$state_db" >&2
    return 0
  fi

  printf '%s\n' "$state_db"
}

# remove remote SSH folder trust entries for a deleted worker from VS Code globalStorage/state.vscdb.
# Note: VS Code loads state.vscdb into memory at startup, so changes take effect when closed or after a restart.
remove_vscode_trusted_folders() {
  local host_alias="$1"
  local state_db="${2:-${VSCODE_STATE_DB:-}}"
  local host_pattern='^[a-z0-9][a-z0-9-]{0,62}$'

  if [[ -z "$host_alias" || ! "$host_alias" =~ $host_pattern ]]; then
    printf 'invalid SSH host alias: %s\n' "$host_alias" >&2
    return 1
  fi

  if [[ -z "$state_db" ]]; then
    if [[ "$(uname -s)" == "Darwin" ]]; then
      state_db="${HOME}/Library/Application Support/Code/User/globalStorage/state.vscdb"
    else
      state_db="${XDG_CONFIG_HOME:-${HOME}/.config}/Code/User/globalStorage/state.vscdb"
    fi
  fi

  if [[ ! -f "$state_db" ]]; then
    return 0
  fi

  local removed=""
  if command -v python3 >/dev/null 2>&1; then
    removed="$(python3 - "$state_db" "$host_alias" <<'PY'
import json
import sqlite3
import sys

db_path, host_alias = sys.argv[1:3]
key = "content.trust.model.key"
authority = f"ssh-remote+{host_alias}".lower()

conn = sqlite3.connect(db_path, timeout=5.0)
try:
    cur = conn.cursor()
    has_table = cur.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ItemTable'"
    ).fetchone()
    if not has_table:
        sys.exit(0)
    row = cur.execute("SELECT value FROM ItemTable WHERE key = ?", (key,)).fetchone()
    if not row or not row[0]:
        sys.exit(0)
    data = json.loads(row[0])
    if not isinstance(data, dict) or not isinstance(data.get("uriTrustInfo"), list):
        sys.exit(0)

    kept = []
    changed = False
    for entry in data["uriTrustInfo"]:
        uri = entry.get("uri") if isinstance(entry, dict) else None
        if (
            isinstance(uri, dict)
            and uri.get("scheme") == "vscode-remote"
            and str(uri.get("authority", "")).lower() == authority
        ):
            changed = True
        else:
            kept.append(entry)

    if changed:
        data["uriTrustInfo"] = kept
        cur.execute(
            "INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)",
            (key, json.dumps(data, separators=(",", ":"))),
        )
        conn.commit()
        print(db_path)
finally:
    conn.close()
PY
)"
  elif command -v node >/dev/null 2>&1; then
    removed="$(node --no-warnings - "$state_db" "$host_alias" <<'JS'
const { DatabaseSync } = require('node:sqlite');

const [dbPath, hostAlias] = process.argv.slice(2);
const key = 'content.trust.model.key';
const authority = `ssh-remote+${hostAlias}`.toLowerCase();

const db = new DatabaseSync(dbPath, { timeout: 5000 });
try {
  const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ItemTable'").get();
  if (!hasTable) {
    process.exit(0);
  } else {
    const row = db.prepare('SELECT value FROM ItemTable WHERE key = ?').get(key);
    if (!row || !row.value) {
      process.exit(0);
    } else {
      const data = JSON.parse(row.value);
      if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.uriTrustInfo)) {
        process.exit(0);
      } else {
        const kept = data.uriTrustInfo.filter(entry => {
          if (!entry || typeof entry !== 'object' || !entry.uri || typeof entry.uri !== 'object') {
            return true;
          } else {
            return !(
              entry.uri.scheme === 'vscode-remote' &&
              String(entry.uri.authority || '').toLowerCase() === authority
            );
          }
        });
        if (kept.length !== data.uriTrustInfo.length) {
          data.uriTrustInfo = kept;
          db.prepare('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)').run(key, JSON.stringify(data));
          console.log(dbPath);
        }
      }
    }
  }
} finally {
  db.close();
}
JS
)"
  else
    printf 'warning: neither python3 nor node is available; skipping VS Code Workspace Trust cleanup for %s\n' "$state_db" >&2
    return 0
  fi

  if [[ -n "$removed" ]]; then
    printf '%s\n' "$removed"
  fi
}
