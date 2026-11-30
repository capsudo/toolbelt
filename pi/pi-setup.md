# Pi setup

Pi setup (config + plugins), shared by local machines and cloud-agent.

## Configuration

### Settings

[config.jsonc](config.jsonc) contains `shared`, `local` and `cloud` settings.

| Setting | Configuration |
|---|---|
| Codemode | Enabled alongside existing tools. |
| MCP&nbsp;adapter | Use `pi-mcp-adapter`, not built-in MCP; no automatic sign-in or approval of model calls requested by servers. |
| Permission&nbsp;system | Default policy is `ask`, using the `auto-review` authorizer. |
| Automatic&nbsp;review | Review `ask` requests first; ask the user when the reviewer cannot decide. |
| Reviewer&nbsp;defaults | Preset `codex`, provider `openai`, model `gpt-6.1-sol`. The main coding model is unchanged. |
| Project&nbsp;trust | Local: no trust paths, project need to be trusted manually. Cloud: Trust projects under `/data/home/code`. |

### Plugins

[plugins.json](plugins.json) contains `shared`, `local` and `cloud` plugin definitions (fixed versions and source).<br/>
[plugins-source/](plugins-source/) contains build recipes, dependency locks and patches.

| Plugin | Version / revision | Resources |
|---|---|---|
| `pi-mcp-adapter` | 7.0.1 | MCP integration; built-in MCP disabled |
| `pi-web-access` | 0.47.0 | Web search and content fetching |
| `pi-subagents` | 0.87.0 | Subagents, bundled skills and prompts |
| `pi-superpowers` | 0.2.0 | Workflow skills and plan tracker |
| `pi-skill-agent-browser` | 1.0.0 | Browser skill; needs an `agent-browser` executable |
| `@gotgenes/pi-permission-system` | 42.0.0 | Permission checks |
| `@mzwing/pi-permission-auto-review` | 1.0.1 | Model-assisted permission review |
| `pi-find-skills` | `4abb9649e3b7` | Skill discovery |

> [!NOTE]
> plugins includes packages and standalone extensions.<br/>
> package: a bundle that can contain extensions, skills, prompts, themes and dependencies.<br/>
> extension: extension code distributed without that package wrapper. 

### LLMs (Optional)

[Models setup](models-setup.md) documents the Neon + Haiku setup on Vercel AI Gateway, and how to apply it on Nix or cloud-agent. The base setup does not enable it.

## Apply this setup

### on Nix

1. Add the private repository as an input to the configuration flake, then include the [Home Manager module](module.nix) in the relevant user's imports:

    ```nix
    # configuration flake inputs
    inputs.toolbelt.url = "github:capsudo/toolbelt/master";

    # Home Manager imports, where inputs is available
    imports = [ inputs.toolbelt.pi ];

    programs.toolbelt-pi = {
      enable = true;
      setup = "local";
      piDir = "${config.home.homeDirectory}/.pi/agent"; # this is the default value (~/.pi/agent)
      managePlugins = true;

      # optional overrides
      overrides."settings.json" = {
        # defaultProvider = "…";
        # defaultModel = "…";
      };
    };
    ```

2. rebuild and activate to install the plugins, apply the config, and generate `<piDir>/AGENTS.md` from the [syntax rules and selected instructions](../syntax/syntax-setup.md#delivery) (set `manageRules = false;` to opt out).

### without Nix

1. [install-plugins.mjs](scripts/install-plugins.mjs) installs plugins in the `plugins/` subfolder of supplied `--pi-dir`.<br/>
  ex: `node pi/scripts/install-plugins.mjs --setup cloud --pi-dir /data/pi`

2. [check-plugins.mjs](scripts/check-plugins.mjs) checks plugins after install (if their versions match and the fixes were applied).<br/>
  ex: `node pi/scripts/check-plugins.mjs /data/pi`

3. [apply-config.mjs](scripts/apply-config.mjs) applies config (including plugins declaration) to settings files (main `settings.json` and extensions settings files) in supplied `--pi-dir`.<br/>
  ex: `node pi/scripts/apply-config.mjs --setup cloud --pi-dir /data/pi`
    > Use `--dry-mode` to preview changes without applying.

> [!WARNING]
> pi should be stopped throughout this process.

> [!IMPORTANT]
> `apply-config.mjs` does not run Ruler or generate `AGENTS.md`. The setup without Nix leaves any existing `AGENTS.md` unchanged. Only [Home Manager activation](../syntax/syntax-setup.md#delivery) combines the syntax rules and selected instructions into that file.


### Merge behavior

#### Configuration

[apply-config.mjs](scripts/apply-config.mjs) is used to both with or without nix so the same merge behavior is used:

Settings are merged in this order: shared > cloud/local > overrides, then applied to existing config.<br/>
Existing config is not replaced, only settings which are also defined in this config will be. Incidentaly, removing a setting in this config does not remove it locally.<br/>

> Previous versions of config files (settings.json, mcp-adapter.json...) are backed up in `<pi-dir>/backups/` if they are modified.

#### Plugins

Without nix, [install-plugins.mjs](scripts/install-plugins.mjs) replaces plugin folders in `plugins/`, backs up existing plugins being replaced (in `<pi-dir>/backups/`) and leaves other files untouched.<br/>
With nix, no merging occurs. The plugins dir on nix store is symlinked to `<piDir>/plugins/` (default to ~/.pi/agent/plugins).