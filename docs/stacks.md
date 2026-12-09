# Stacks

(agentic) software factories / stack, *agent tools workflows/loops*

## Cursor / pstack

- enforce architecture to prevent anti-pattern, using dune (client framework) that has a lot of constraints
- set of rules:
    - forbid certain APIs (useEffect);
    - use folder to forbid certain anti-pattern bindings that agents do 
    - disable comments (escape hatch for agents to do shit), replace with lint rules
    - disable unsollicited markdown
    cf github.com/cursor/plugins
- use codebase as example of what's right
- formal verification: TLA+ and lEAN
- runtime verification => let the agent run the thing and debug it itself. using a feature map (runtime verification skill) which describe the features of the app with vocabulary from user perspective.
- UI property based testing (using [github.com/antithesishq/b…](https://github.com/antithesishq/bombadil))
from [youtube.com/watch?v=O_zcc…](https://www.youtube.com/watch?v=O_zcc6Xl12g), transcript: [ai.engineer/talks/O_zcc6X…](https://ai.engineer/talks/O_zcc6Xl12g-all-code-is-slop-except-mine)

=> not sure if all of this is part of [pstack](https://github.com/cursor/plugins/tree/main/pstack) or not

## Pocock

## AutoCraft

## gstack

bunch of skills that effectively different characters that are being played by the models to do specific things (specialists).

## Ulu AI Software Factory

> My workflow is: PM → Architect → Developers → Architect Review → QA → Security → PM Acceptance

## build your own
https://www.port.io/