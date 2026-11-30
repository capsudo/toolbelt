## Keep code flow linear and easy to read top to bottom

### Description

Write code so it can be read from top to bottom as clear, sequential steps, even if that is slightly longer than an indirect or compact version.

- Call a function (or a separate helper script) directly instead of re-invoking the current script with a different CLI flag.
- Put the file or data a long command operates on near the start of the command instead of burying it at the very end.
- For `if` / `else` branching, also see "Use an explicit `else` when the `if` branch returns".

### Importance

High

### Applicability

Code in any language

### Level

Block, script.

### Reason

Code that jumps back to the top of a script or hides its main input at the end of a long expression forces the reader to trace execution out of order. A linear 1 → 2 → 3 flow is easier to understand, debug, and modify safely.

### Examples

#### Re-invoking the current script with a different flag

**Bad**
```bash
if [[ "${1:-}" == "--send-notification" ]]; then
    notify-send "Updates available" "$2"
    exit 0
fi

updates="$(check_updates)"
# jumps back to the top of the same script with a hidden internal mode
"$0" --send-notification "$updates"
```

**Good**
```bash
send_notification() {
    notify-send "Updates available" "$1"
}

updates="$(check_updates)"
send_notification "$updates"
```

#### Target file buried at the end of a long command

**Bad**
```bash
${pkgs.jq}/bin/jq \
    --slurpfile vivaldi_default_settings "${vivaldiDefaultSettingsJson}" \
    '.vivaldi.actions = ((.vivaldi.actions // $vivaldi_default_settings[0].vivaldi.actions.default) | map(if has("COMMAND_SHOW_SETTINGS") then .COMMAND_SHOW_SETTINGS.shortcuts = ["ctrl+,"] else . end))' \
    "$preferences_file"
```
The file `jq` operates on (`$preferences_file`) is hidden at the very end after the options and filter.

**Better**
```bash
< "$vivaldi_preferences_file" ${pkgs.jq}/bin/jq \
    --slurpfile vivaldi_prefs_definitions "${vivaldiPrefsDefinitionJson}" \
    --slurpfile custom_keyboard_shortcuts "${customKeyboardShortcutsJson}" \
    '...'
```
Redirecting the input file at the start makes it immediately clear what `jq` is acting on.
