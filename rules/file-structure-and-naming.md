## Balance unique file names, shallow trees, and file size

### Description

Balance three goals when organizing files:
- Prefer unambiguous, unique file names so open editor tabs identify the file without needing its directory path.
- Keep the directory tree shallow.
- Split large files into smaller focused ones so no single file grows past roughly 300 lines.

Splitting files can work against unique names and shallow trees, so choose the simplest layout that keeps files reasonably small and clearly named.

### Importance

Critical

### Applicability

Repository and module layout

### Level

Files and directories.

### Reason

Generic repeated names such as `shared.json`, `default.nix`, or `README.md` are hard to tell apart in editor tabs, and deep folder trees add navigation overhead. At the same time, merging unrelated or large sections into one file makes it harder to scan and maintain.

### Examples

#### Merging small, generically named files

**Bad**
```text
pi/config/shared.json
pi/config/worker.json
pi/config/workstation.json
pi/plugins/shared.json
pi/plugins/worker.json
pi/plugins/workstation.json
```
An open `shared.json` tab doesn't show whether it belongs to `config` or `plugins`, and the extra directories add depth for very small files.

**Good**
```text
pi/config.json    # nested shared, worker, and workstation sections
pi/plugins.json   # nested shared, worker, and workstation sections
```
Each tab name is unambiguous, the tree is shallower, and both files remain small enough to read easily.

#### Splitting a large or mixed-responsibility file

**Good**
```text
browsers/firefox.nix              # ~300 lines
browsers/firefox-extensions.nix   # ~280 lines
```
Moving Firefox extensions into `firefox-extensions.nix` keeps each file around the ~300-line ceiling instead of one ~580-line file, avoids a generic `default.nix` tab name, and keeps the tree shallow.

**Before / After (`terminals/`)**
```text
# Before
terminals/default.nix      # Ghostty package override + keybindings + default-terminal selection
terminals/ptyxis.nix

# After
terminals/terminals.nix    # default-terminal selection + imports
terminals/ghostty.nix      # Ghostty package override + keybindings
terminals/ptyxis.nix
```
Extracting Ghostty into `ghostty.nix` gives it a clear, unique filename matching `ptyxis.nix` and keeps `terminals.nix` focused on shared terminal selection without adding directory depth.

#### Generic names to avoid where possible

**Bad**
- Multiple `default.nix` files across a Nix repo when a more specific filename would work.
- Multiple `README.md` files across subdirectories when the filename alone doesn't identify the topic.
