# Agentic Development Environment

ADE config shared by worstations and cloud-agent.

## Summary

T3 Code server makes a machine available to T3 Code Desktop as a linked environment.

T3 Code Desktop runs on local machines, it connects to its embedded local T3 server for local threads, and can also connect to other T3 servers.<br/>
Each T3 server manages the threads and the agents running on the connected machine.<br/>
Each connected machine is called *linked environment*.

The agents running on each machine have their own configuration, each machine has its own providers, T3 Code Desktop does not control that.<br/>
Toolbelt provides a shared [pi setup](pi-setup.md)<sup>&#42;</sup> that machines "import" but each have their local copy.

![T3 processes and pi configuration on the local machine and cloud-agent](t3-server-diagram.svg)

*<sup>&#42;</sup> [cloud-agent](cloud-agent.md) uses the [cloud server configuration](../cloud-agent/hm/flake.nix); local machines use the [local Home Manager configuration](pi-setup.md#on-nix).*


## Shared T3 settings

[`toolbelt.t3` HM module](../t3/module.nix) provides shared settings for T3 (on cloud-agent or local machines):

- Models:
  - Default model = **Pi default**
  - Favorites models: GPT-6.2 Sol, DeepSeek V4.1 Flash 1017 (Vercel AI Gateway), Gemini 4 Neon and Claude Haiku 5.5 (Toolbelt virtual models).

> The module does not write T3 settings. cf. [Enable](#enable) for how ot use it.

## Pi launcher wrapper

[`toolbelt.t3-pi-ai-memory` HM module](../t3-pi-ai-memory/module.nix) provides a pi launcher at `$HOME/.local/bin/t3-pi-ai-memory` that does 2 things before starting pi:

1. read `ai-memory` client token, exports it as `AI_MEMORY_AUTH_TOKEN`.
2. get the project name from T3 and creates the `ai-memory` marker with this as the ai-memory *project*.

### `ai-memory` token loader

If `clientTokenFile` is provided, [`load-ai-memory-token.sh`](../t3-pi-ai-memory/load-ai-memory-token.sh) checks if `AI_MEMORY_AUTH_TOKEN` is unset or empty. If it is, it reads the file at `clientTokenFile` path and exports `AI_MEMORY_AUTH_TOKEN` env var with its value.

> If no token is inherited and none can be read from the configured file, pi is still started but with `TOOLBELT_AI_MEMORY_DISABLED=1`<sup>[1]</sup> and a warning is shown<sup>[2]</sup>. The marker setup is skipped.

[1] This is a signal to ai-memory extension which by default tries a different credential on its own.<br/>
&ensp;&ensp;&ensp;[ai-memory-extension from `toolbelt.pi`](pi-setup.md#ai-memory-extension) checks this flag before trying any credential.<br/>
[2] warning written to standard error.(`stderr`)<br/>
&ensp;&ensp;&ensp;[ai-memory-extension from `toolbelt.pi`](pi-setup.md#ai-memory-extension) adds a message **ai-memory off** in pi footer / T3 status strip.

### `ai-memory` marker creator 

If no ai-memory *marker* (`.ai-memory.toml`) exists<sup>&#42;</sup>, [t3-pi-ai-memory-marker-creator.py](../t3-pi-ai-memory/t3-pi-ai-memory-marker-creator.py) creates one using T3 project title as ai-memory *project*.<br/>
This prevents using  the default which is git remote URL (username-repo) or folder name if not a git repo. 

> For **No project**, an unscoped launch or a setup error, pi starts without automatic ai-memory capture or handoff.

*<sup>&#42;</sup> in current directory or its ancestors, up to ~/.*

## Enable

### Shared T3 settings

import `toolbelt.t3` in HM config merge its model preset into `userSettings`:

```nix
imports = [ inputs.toolbelt.t3 ];

programs.t3code.userSettings = lib.recursiveUpdate {
  # keep existing userSettings here
} config.programs.toolbelt-t3.settings.models;
```

Activate Home Manager to apply the settings.

### Pi launcher wrapper

Import and enable `toolbelt.t3-pi-ai-memory` in HM config:

```nix
imports = [ inputs.toolbelt.pi inputs.toolbelt.t3-pi-ai-memory ];

programs.toolbelt-t3-pi-ai-memory = {
  enable = true;
  # `clientTokenFile` = the path where ai-memory client token is located
  clientTokenFile = "${config.xdg.dataHome}/ai-memory/client-token";
  # `piPath` = path of pi agent binary
  piPath = "${config.home.profileDirectory}/bin/pi";
};
```

### Additional instructions for local machines (T3 code desktop app)

In nix-config, set `providerInstances.pi.config.binaryPath` to `config.programs.toolbelt-t3-pi-ai-memory.launcherPath` in the local T3 settings config.
