# Instructions

Instructions tell the agent what to do. [Syntax rules](rules.md) tell it how to write.

## Global instructions

- [shared/](../instructions/shared/): included on both setups.
- [workstation/](../instructions/workstation/): included only when `setup = "workstation"`.
- [worker/](../instructions/worker/): included only when `setup = "worker"`.
- [model delegation instructions](../pi/models-delegation-instructions.md) are Pi-specific and are enabled separately in the [Pi module](../pi/module.nix): included only when `programs.toolbelt-pi.modelDelegationInstructions = true;`, cf. [Model delegation instructions](pi-setup.md#delegation-instructions) 
  > The [model definitions](docs/pi-setup.md#model-definitions) are merged independently.

## Project specific instructions

(gitignored) codesync/pi/instructions.md which is symlinked at .pi/APPEND_SYSTEM.md.

## Enable

Import and enable `toolbelt.instructions` in HM configuration:

```nix
imports = [ inputs.toolbelt.instructions ];
programs.toolbelt-instructions = {
  enable = true;
  setup = "workstation";
};
```

> This uses the [ruler module](../ruler/module.nix) to add selected instructions in `AGENTS.md`. Set `programs.toolbelt-ruler.targetDir` to pi directory if it's not the default `~/.pi/agent`.

