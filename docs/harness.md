# Harness

Pi setup (config + plugins), shared by workstations and workers.

## Configuration

### Settings

[config.jsonc](../pi/config.jsonc) contains `shared`, `workstation` and `worker` settings.

| Setting | Configuration |
|---|---|
| Default&nbsp;model | GPT-6.3 Astra via OpenAI. |
| Thinking&nbsp;defaults | High for GPT-6.3 Astra, GPT-6.2 Sol, DeepSeek V4.1 Flash 1017 and Claude Haiku 5.5 (Toolbelt virtual model); low for Gemini 4 Neon (Toolbelt virtual model). |
| Codemode | Enabled alongside existing tools. |
| MCP&nbsp;adapter | Use `pi-mcp-adapter`, not built-in MCP; no automatic sign-in or approval of model calls requested by servers. |
| Tool&nbsp;permissions | Full access by default, without model review. T3 thread and project settings still apply. |
| Project&nbsp;trust | Workstations: trust projects manually. Workers: projects under `/data/home/code` are trusted. |

### Plugins

[plugins.json](../pi/plugins.json) contains `shared`, `workstation` and `worker` plugin definitions (fixed versions and source).<br/>
[plugins-source/](../pi/plugins-source/) contains build recipes, dependency locks and patches.

| Plugin | Version / revision | Resources |
|---|---|---|
| `pi-mcp-adapter` | 7.0.1 | MCP integration; built-in MCP disabled |
| `pi-web-access` | 0.47.0 | Web search and content fetching |
| `pi-subagents` | 0.87.0 | Subagents, bundled skills and prompts |
| `pi-superpowers` | 0.2.0 | Workflow skills and plan tracker |
| `pi-skill-agent-browser` | 1.0.0 | Browser skill; needs an `agent-browser` executable |
| `pi-find-skills` | `4abb9649e3b7` | Skill discovery |
| [vertex&#8209;ai&#8209;tool&#8209;schema&#8209;fix.js](../pi/extensions/vertex-ai-tool-schema-fix.js) | Bundled | Loaded by default; normalizes tool schemas only for Vertex-locked Neon |

> [!NOTE]
> plugins include packages and standalone extensions.<br/>
> package: a bundle that can contain extensions, skills, prompts, themes and dependencies.<br/>
> extension: extension code distributed without that package wrapper. 

### Permission mode

| Provider instance ID | Default permission mode | Config value | Fallback value<sup>[1]</sup> |
|---|---|---|---|
| [pi](../pi/module.nix)| Full&nbsp;access | `full-access` | — |
| [agy](../agy/module.nix) | Auto<sup>[2]</sup> | `auto` | Default |
| [codex](../codex/module.nix) | Auto<sup>[3]</sup> | `auto_review` | No automatic mode change |

> Those are the defaults when using CLI. When using T3, thread permissions override those defaults. cf. [per-provider defaults](ADE.md#default-permission-modes).

[1] if Auto is unsupported.<br/>
[2] requires a supported terminal sandbox.<br/>
[3] edits are allowed in the workspace and escalated requests are reviewed automatically.

### Enable ai-memory extension

```nix
imports = [ inputs.toolbelt.<harness> ];
programs.toolbelt-<harness> = { enable = true; aiMemoryServerUrl = "https://memory.example.com"; };
```

replace `<harness>` by `pi`, `codex` or `agy`.

> With `aiMemoryServerUrl` unset, the extension is not managed by Toolbelt.

- pi: `setup = "workstation";` or `"worker"`. Extension is installed at `<pi-dir>/extensions/ai-memory-pi.ts`.
- codex: after activation, review and trust ai-memory hooks via `/hooks` in codex.
- antigravity: set `programs.toolbelt-agy.t3StateDir = "${config.home.homeDirectory}/.t3/userdata";`.

  > agy module writes skills, hooks and AGENTS.md to `~/.gemini`<sup>[1]</sup>.
  > but when started from T3, agy looks for global rules, hooks and AGENTS.md inside the T3 profile folder rather than `~/.gemini`. setting `t3StateDir` makes it write those to this location to.

[1] skills and hooks inside `~/.gemini/config/`.

### Model definitions

Custom<sup>[1]</sup> or missing models<sup>[2]</sup> are declared in [models-definitions.json](../pi/models-definitions.json) using the pi `models.json` layout (`providers.<provider>.models`)<sup>[1]</sup>.

During Home Manager activation, these definitions are merged by provider and model id into `<pi-dir>/models.json` (`~/.pi/agent/models.json` on workstations, `/data/pi/models.json` on workers), without changing the default or subagent model.

[1] eg. Vercel AI Gateway "virtual models" for Neon & Haiku, cf. [Models setup](models.md).<br/>
[2] missing from the bundled pi catalog, eg. DeepSeek V4.1 Flash 1214, not available on pi 1.10.0 ATOW.


### Delegation instructions

Set `programs.toolbelt-pi.modelDelegationInstructions = true;` to include the [delegation instructions](../pi/models-delegation-instructions.md) in the generated `AGENTS.md`. This defaults to `false`. When enabled, Pi enables Ruler and supplies the delegation file to `<piDir>/AGENTS.md`. It does not enable the syntax rules or the shared and setup-specific instructions.

## Enable

### on Nix

1. Add the private repository as an input to the configuration flake, then include the [Home Manager module](../pi/module.nix) in the relevant user's imports:

    ```nix
    # configuration flake inputs
    inputs.toolbelt.url = "github:capsudo/toolbelt/master";

    # Home Manager imports, where inputs is available
    imports = [ inputs.toolbelt.pi ];

    programs.toolbelt-pi = {
      enable = true;
      setup = "workstation";
      piDir = "${config.home.homeDirectory}/.pi/agent"; # this is the default value (~/.pi/agent)
      managePlugins = true;

      # optional overrides
      overrides."settings.json" = {
        # defaultProvider = "…";
        # defaultModel = "…";
      };
    };
    ```

2. rebuild and activate to install the plugins and apply the Pi configuration.

> This module does not generate `AGENTS.md` unless you opt into delegation instructions. If it's enabled it uses the [ruler module](../ruler/module.nix) to add those instructions in `AGENTS.md`.

### without Nix

1. [install-plugins.mjs](../pi/scripts/install-plugins.mjs) installs plugins in the `plugins/` subfolder of supplied `--pi-dir`.<br/>
  ex: `node pi/scripts/install-plugins.mjs --setup worker --pi-dir /data/pi`

2. [check-plugins.mjs](../pi/scripts/check-plugins.mjs) checks plugins after install (if their versions match and the fixes were applied).<br/>
  ex: `node pi/scripts/check-plugins.mjs /data/pi`

3. [apply-config.mjs](../pi/scripts/apply-config.mjs) applies config (including plugins declaration) to settings files (main `settings.json` and extensions settings files) in supplied `--pi-dir`.<br/>
  ex: `node pi/scripts/apply-config.mjs --setup worker --pi-dir /data/pi`
    > Use `--dry-mode` to preview changes without applying. Add `--model-definitions` to also merge [models-definitions.json](../pi/models-definitions.json) into `models.json` (or run with `--model-definitions` alone to update only `models.json`).

> [!WARNING]
> pi should be stopped throughout this process.

> [!IMPORTANT]
> `apply-config.mjs` does not run Ruler or generate `AGENTS.md`. The setup without Nix leaves any existing `AGENTS.md` unchanged. [Ruler](rules.md#delivery) combines the files supplied by the enabled Home Manager modules into that file.


### Merge behavior

#### Configuration

[apply-config.mjs](../pi/scripts/apply-config.mjs) is used to both with or without nix so the same merge behavior is used:

Settings are merged in this order: shared > worker or workstation > overrides, then applied to existing config.<br/>
Existing config is not replaced, only settings which are also defined in this config will be. Incidentally, removing a setting in this config does not remove it locally.<br/>

On upgrade, `pi-permission-system` and `pi-permission-auto-review` are removed from `settings.json` → `packages`. Existing plugin settings and logs are left untouched.

> Previous versions of config files (settings.json, mcp-adapter.json...) are backed up in `<pi-dir>/backups/` if they are modified.

#### Plugins

Without nix, [install-plugins.mjs](../pi/scripts/install-plugins.mjs) replaces plugin folders in `plugins/`, backs up existing plugins being replaced (in `<pi-dir>/backups/`) and leaves other files untouched.<br/>
With nix, no merging occurs. The plugins dir on nix store is symlinked to `<piDir>/plugins/` (default to ~/.pi/agent/plugins).