# Instructions

Instructions tell the agent what to do. [Syntax rules](rules.md) tell it how to write.

## Global instructions

### Multi-agent<sup>[1]</sup> instructions

- [shared/](../instructions/shared/): included on both setups.
- [workstation/](../instructions/workstation/): included only when `setup = "workstation"`.
- [worker/](../instructions/worker/): included only when `setup = "worker"`.

### Pi-specific instructions

- [model delegation instructions](../pi/models-delegation-instructions.md): enabled<sup>[2]</sup> separately in the [Pi module](../pi/module.nix), cf. [Model delegation instructions](harness.md#delegation-instructions)
  > The [model definitions](harness.md#model-definitions) are merged independently.

[1] installed for [pi, agy and codex](rules.md#delivery).<br/>
[2] included only when `programs.toolbelt-pi.modelDelegationInstructions = true;`.

## Project-specific instructions

With the [shared instruction](../instructions/shared/project-specific-instructions.md), pi, agy and codex are asked to read `codesync/AGENTS.md` at session start if present. No symlink or change to the repository `AGENTS.md` is required.

## Enable

Import and enable `toolbelt.instructions` in HM configuration:

```nix
imports = [ inputs.toolbelt.instructions ];
programs.toolbelt-instructions = {
  enable = true;
  setup = "workstation";
};
```

This uses the [ruler module](../ruler/module.nix) to add selected instructions in `AGENTS.md`.

> For pi, set `programs.toolbelt-ruler.piDir` to pi directory if it's not the default `~/.pi/agent`.
