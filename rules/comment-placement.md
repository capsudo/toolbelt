## Place comments right above the code they target

### Description

Place each comment right above the line, branch, flag, or step it targets rather than grouping explanations above a larger block.

### Importance

Medium

### Applicability

Code comments

### Level

Comment.

### Reason

A comment directly above its target is easier to match to the code it explains and stays accurate when individual lines or branches change.

### Examples

#### `if` / `else` branches

**Bad**
```js
// use the cached response when it is still fresh, otherwise fetch a new copy
if (cacheAgeMs < maxCacheAgeMs) {
    return cachedResponse;
} else {
    return fetchLatestResponse();
}
```

**Good**
```js
// use the cached response when it is still fresh
if (cacheAgeMs < maxCacheAgeMs) {
    return cachedResponse;
// otherwise fetch a new copy
} else {
    return fetchLatestResponse();
}
```

#### Bash multiline arguments

**Bad**
```bash
# discard inherited GIO_EXTRA_MODULES so malformed session values cannot load GStreamer plugins as GIO modules,
# and use GTK's simple input method because IBus recursively creates text widgets until startup aborts
gappsWrapperArgs=(--unset GIO_EXTRA_MODULES "${gappsWrapperArgs[@]}" --set GTK_IM_MODULE simple)
```

**Good**
```bash
gappsWrapperArgs=(
    # discard inherited GIO_EXTRA_MODULES before adding the package's own modules, so malformed session values cannot load GStreamer plugins as GIO modules
    --unset GIO_EXTRA_MODULES
    "${gappsWrapperArgs[@]}"
    # use GTK's simple input method for Stremio because the IBus integration recursively creates text widgets until startup aborts with a stack overflow
    --set GTK_IM_MODULE simple
)
```

#### Multiline Bash inside a Nix string

**Bad**
```nix
# pass prefs-merger-helpers.cjs via PREFS_MERGER_HELPERS, and skip the merge during dry-run activation ($DRY_RUN_CMD = echo)
lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    (
        export PREFS_MERGER_HELPERS=${./prefs-merger-helpers.cjs}
        $DRY_RUN_CMD ${pkgs.nix-config.nodejs}/bin/node ${./vsc-prefs-merger.cjs} \
            "$HOME/.config/${userConfigDirectory}/User/settings.json" ${managedSettingsFile} settings \
            "$HOME/.config/${userConfigDirectory}/User/keybindings.json" ${managedKeybindingsFile}
    )
''
```

**Good**
```nix
lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    (
        # PREFS_MERGER_HELPERS is used to pass prefs-merger-helpers.cjs store path
        export PREFS_MERGER_HELPERS=${./prefs-merger-helpers.cjs}

        # during dry-run activation, $DRY_RUN_CMD = echo, therefore the merge is not executed
        $DRY_RUN_CMD ${pkgs.nix-config.nodejs}/bin/node ${./vsc-prefs-merger.cjs} \
            "$HOME/.config/${userConfigDirectory}/User/settings.json" ${managedSettingsFile} settings \
            "$HOME/.config/${userConfigDirectory}/User/keybindings.json" ${managedKeybindingsFile}
    )
''
```

#### JS chained expression

**Bad**
```js
// filter, sort, and limit the alerts shown in the banner
const bannerAlerts = alerts.filter(alert => !alert.dismissed).toSorted((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 3);
```

**Good**
```js
const bannerAlerts = alerts
    // don't show alerts the user has already dismissed
    .filter(alert => !alert.dismissed)
    // show the newest alerts first without changing their order in the history view
    .toSorted((a, b) => b.createdAtMs - a.createdAtMs)
    // the banner has room for three alerts
    .slice(0, 3);
```
