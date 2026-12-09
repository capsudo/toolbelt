# Harness

Pi setup (config + plugins), shared by workstations and workers.

## Configuration

### Settings

[config.jsonc](../pi/config.jsonc) contains `shared`, `workstation` and `worker` settings.

| Setting | Configuration |
|---|---|
| Default&nbsp;model | GPT-6.2 Sol via OpenAI. |
| Thinking&nbsp;defaults | High for GPT-6.2 Sol, DeepSeek V4.1 Flash 1017 and Claude Haiku 5.5 (Toolbelt virtual model); low for Gemini 4 Neon (Toolbelt virtual model). |
| Codemode | Enabled alongside existing tools. |
| MCP&nbsp;adapter | Use `pi-mcp-adapter`, not built-in MCP; no automatic sign-in or approval of model calls requested by servers. |
| Permission&nbsp;system | Default policy is `ask`, using the `auto-review` authorizer. |
| Automatic&nbsp;review | Review `ask` requests first; ask the user when the reviewer cannot decide. |
| Reviewer&nbsp;defaults | Preset `codex`, provider `openai`, model `gpt-6.1-sol`, independent of the main model. |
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
| `@gotgenes/pi-permission-system` | 42.0.0 | Permission checks |
| `@mzwing/pi-permission-auto-review` | 1.0.1 | Model-assisted permission review |
| `pi-find-skills` | `4abb9649e3b7` | Skill discovery |
| [vertex&#8209;ai&#8209;tool&#8209;schema&#8209;fix.js](../pi/extensions/vertex-ai-tool-schema-fix.js) | Bundled | Loaded by default; normalizes tool schemas only for Vertex-locked Neon |

> [!NOTE]
> plugins includes packages and standalone extensions.<br/>
> package: a bundle that can contain extensions, skills, prompts, themes and dependencies.<br/>
> extension: extension code distributed without that package wrapper. 

### ai-memory extension

Set `programs.toolbelt-pi.aiMemoryServerUrl = "https://memory.example.com";` to generate and install the ai-memory extension at `<pi-dir>/extensions/ai-memory-pi.ts`. With the option unset, the extension is not managed by Toolbelt.

> Only the server URL is stored in Nix. The token is read at runtime.

This module also adds a *guard* to this extension, it checks if `TOOLBELT_AI_MEMORY_DISABLED=1`<sup>[1]</sup> is set, in which case  **ai-memory off** is shown in pi footer / T3 status strip<sup>[2]</sup>  and no ai-memory capture hooks or tools are started for that session.

[1] set by [T3 pi launcher wrapper](t3-server.md#ai-memory-token-loader).<br/>
[2] the thing above the message box.

### Model definitions

[Model definitions](../pi/models-definitions.json) add extra model definitions to pi so Neon + Haiku on Vercel AI Gateway can be used, cf. [Models setup](models.md).

Home Manager activation merges these definitions into `<pi-dir>/models.json` (`~/.pi/agent/models.json` on workstations, `/data/pi/models.json` on workers). Adding these definitions does not set the main or worker subagent model.

### Delegation instructions

Set `programs.toolbelt-pi.modelDelegationInstructions = true;` to include the [delegation instructions](../pi/models-delegation-instructions.md) in the generated `AGENTS.md`. This defaults to `false`. When enabled, Pi enables Ruler and supplies the delegation file to `<piDir>/AGENTS.md`. It does not enable the syntax rules or the shared and setup-specific instructions.

### Codespace bridge for worker projects

Worker projects use codespaces, cf. [skills/worker-project](../skills/worker-project/README.md). This setup includes a [codespace-bridge.ts pi extension](../pi/extensions/codespace-bridge.ts), automatically loaded by pi at startup, that makes pi run source file operations / shell commands on the codespace over SSH.

It is installed by [`install-codespace.mjs`](../pi/scripts/install-codespace.mjs) at `/data/pi/extensions/codespace-bridge.ts` during HM activation.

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

> This module does not generate `AGENTS.md` unless you opt into delegation instructions. If it's enabled it uses the [ruler module](../ruler/module.nix) to add those instructions in `AGENTS.md`. In this case, set `programs.toolbelt-ruler.targetDir` to pi directory if it's not the default `~/.pi/agent`.

### without Nix

1. [install-plugins.mjs](../pi/scripts/install-plugins.mjs) installs plugins in the `plugins/` subfolder of supplied `--pi-dir`.<br/>
  ex: `node pi/scripts/install-plugins.mjs --setup worker --pi-dir /data/pi`

2. [check-plugins.mjs](../pi/scripts/check-plugins.mjs) checks plugins after install (if their versions match and the fixes were applied).<br/>
  ex: `node pi/scripts/check-plugins.mjs /data/pi`

3. [apply-config.mjs](../pi/scripts/apply-config.mjs) applies config (including plugins declaration) to settings files (main `settings.json` and extensions settings files) in supplied `--pi-dir`.<br/>
  ex: `node pi/scripts/apply-config.mjs --setup worker --pi-dir /data/pi`
    > Use `--dry-mode` to preview changes without applying. Add `--model-definitions` to also register the Neon and Haiku virtual models.

> [!WARNING]
> pi should be stopped throughout this process.

> [!IMPORTANT]
> `apply-config.mjs` does not run Ruler or generate `AGENTS.md`. The setup without Nix leaves any existing `AGENTS.md` unchanged. [Ruler](rules.md#delivery) combines the files supplied by the enabled Home Manager modules into that file.


### Merge behavior

#### Configuration

[apply-config.mjs](../pi/scripts/apply-config.mjs) is used to both with or without nix so the same merge behavior is used:

Settings are merged in this order: shared > worker or workstation > overrides, then applied to existing config.<br/>
Existing config is not replaced, only settings which are also defined in this config will be. Incidentaly, removing a setting in this config does not remove it locally.<br/>

> Previous versions of config files (settings.json, mcp-adapter.json...) are backed up in `<pi-dir>/backups/` if they are modified.

#### Plugins

Without nix, [install-plugins.mjs](../pi/scripts/install-plugins.mjs) replaces plugin folders in `plugins/`, backs up existing plugins being replaced (in `<pi-dir>/backups/`) and leaves other files untouched.<br/>
With nix, no merging occurs. The plugins dir on nix store is symlinked to `<piDir>/plugins/` (default to ~/.pi/agent/plugins).