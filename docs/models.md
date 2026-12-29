# Models setup

Model setups and sub-agent delegation.

The [shared harness setup](harness.md#settings) defaults to GPT-6.3 Astra with `high` thinking (ChatGPT subscription) on codex.

Other models remains available in [T3 favorites](ADE.md#shared-t3-settings).

## GPT Astra/Sol on codex/pi [subscription]

GPT Astra 6.3 is the best model. Plus it's usable on subscription with **open-source harness** (codex/pi).

> codex is preferred because it includes auto reviewer whose tokens are not counted against usage quota.

### Sub-agent delegation

Not used in practice. `pi-subagents` is installed in pi but needs to be called explicitly.

## Neon/Hydrogen on antigravity [subscription]

Used through `agy` on Google AI subscription (main setup for Neon instead of API billing).

Neon 4 is available on Google AI Pro plan but requires `agy`, not pi.
> An [official integration](https://github.com/earendil-works/pi/pull/12614) exists, with a separate and more limited usage pool than antigravity.

### Sub-agent delegation

Delegation is available via [antigravity Orchestrator](https://antigravity.google/docs/models#orchestrator) (Neon for planning/review, Hydrogen for execution) that can be selected from model picker. Not tried so far.

## Neon/Haiku on pi [API]

> used only from time to time. API pricing is expensive, so [subscription](#neonhydrogen-on-antigravity-subscription) is used instead.

**Provider:** [Vercel AI Gateway](gateway.md) (cheaper than OpenRouter; inference server is locked via virtual models so prompt cache is reused).

### Sub-agent delegation

- Neon (`low` default; `high` when needed) is used on the main thread
- Haiku 5.5 (`medium`) via `pi-subagents` is used for clearly defined tasks delegated<sup>[1]</sup> by Neon.

> GPT-6.1 Terra can be added later as a middle worker<sup>[2]</sup> if the gap between Neon `low` and `high` matters (`medium` on Neon is not a good trade-off).

Reasons for this models setup:

**Writing quality:** Best model is used on the main thread for conversation and final review<sup>[3]</sup>. Documentation and comments are handled by the main model, even when code is written by subagents.<br/>
**Prompt cache:** Prompt cache is invalidated when the model is changed mid-thread. Keeping one model on the main thread (changing only reasoning effort, which does not affect the cache) avoids cache misses.

> Not used in practice so far: `pi-subagents` needs to be called explicitly, and no heavy work was run before stopping this setup.

[1] [Delegation instructions](harness.md#delegation-instructions) are enabled separately.<br/>
[2] *worker* means a delegated subagent. This is different than the "worker" machine type or `setup = "worker"`.<br/>
[3] Output readability varies by model, cf. [Writing quality](#writing-quality), as does *usable* context window, cf. [Context window](#context-window). With a larger window, more rules can be added to `AGENTS.md` without losing capability.<br/>
[4] cf. [Pricing](#pricing).

## Opus 5.6 [on subscription]

Not used, output is not human readable and it cannot be used on pi on subscription.

> Opus 5.6 can be used with pi via [pi-claude-code](https://github.com/earendil-works/pi-claude-code)<sup>[2]</sup> or [pi-claude-bridge](https://github.com/elidickinson/pi-claude-bridge)<sup>[3]</sup>, but both rely on proprietary code.

[2] Uses Claude Code CLI.<br/>
[3] Uses [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk-typescript), which wraps Claude Code.

## Enable

1. Set up the gateway first, cf. [Gateway](gateway.md).
2. [models-definitions.json](../pi/models-definitions.json) is merged into `<pi-dir>/models.json` on Home Manager activation, making Neon and Haiku available without changing defaults. To use custom virtual model slugs, add them under `programs.toolbelt-pi.overrides."models.json"`.
3. Optional: to set Neon as default and Haiku as worker subagent across Home Manager activations, configure `defaultProvider`, `defaultModel`, and `subagents` in `programs.toolbelt-pi.overrides."settings.json"`.
4. Once pi config is [refreshed](# "In T3, open the server environment and refresh the pi provider; in pi CLI, start a new session"), start a new thread with **Neon 4** at **Low** (change to **High** if needed).

## Investigations

### Sub-agent delegation

- **`pi-subagents` (strong parent + cheap worker):** bounded tasks are delegated to a fixed cheaper worker (eg. Haiku 5.5) so main thread cache is kept; needs explicit prompting to trigger reliably.
- **Cheap parent + stronger second opinion:** a cheap model is used by default and a stronger model is called via a custom pi extension on key decisions; same drawback than auto routing: cheap LLM might not know it needs big boy.
- **[antigravity Orchestrator](https://antigravity.google/docs/models#orchestrator):** built-in `agy` delegation (Neon for planning/review, Hydrogen for execution) on Google AI subscription; not used so far.

### Auto routing

#### Auto pick model

Three approaches: 

- **Top-down router**: big LLM assess each request, uses a cheaper one when possible.
- **Bottom-up router**: cheap LLM assess each request, selects a bigger one if needed (can also switch to big if cheap repeatidly fails).
- **Rule based router (no LLM)**: static presets/rules determine which model to call (eg. context length, images).

Routing can either happen locally or gateway side.

| Router | Notes | Apporach |
| --- | --- | --- |
| **Gateway‑side** | | |
| [OpenRouter&nbsp;Auto&nbsp;Code](https://openrouter.ai/docs/guides/routing/routers/auto-code) | Bottom-up | Model and effort picked from thread context (can also escalate on repeated failures). |
| [OpenRouter&nbsp;Jev&nbsp;Router](https://openrouter.ai/docs/guides/routing/routers/jev-router) |  Bottom-up| Model allowlist can be bypassed on fallback. |
| [Radius](https://radius.earendil.com/docs/routing-rules) | Rule‑based | Presets are static by default, only simple signals (eg. context length, images) can be checked in custom rules, and external classifiers cannot be called. |
| **Local‑side** | | |
| [pi‑jev](https://github.com/iefnaf/pi-jev#model-routing)&nbsp;/&nbsp;[pi‑jev‑model‑router](https://github.com/da-vinci-noob/pi-jev-model-router) | Bottom-up | Model chosen by Jev from latest prompt only (no thread context). |

#### Auto pick reasoning level

- **[pi-autothink](https://pi.dev/packages/pi-autothink):** pi-side; effort is chosen by Jev from the latest prompt only, without reassessing after tool results.
- **[pi-jev-model-router](https://github.com/da-vinci-noob/pi-jev-model-router):** pi-side; same model mapped to Low/Medium/High tiers (`stickiness: false`), scored by Jev from the latest prompt only.
- **[pi-adaptive-thinking](https://pi.dev/packages/pi-adaptive-thinking):** pi-side; effort can be raised mid-turn when `set_thinking_level` is called by the model.
- **Native adaptive reasoning** ([Claude](https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking), [OpenAI](https://developers.openai.com/api/docs/guides/reasoning#reasoning-effort)): reasoning varies within the chosen level, without switching level or model.

#### Conclusion

**Top-down router**: one upfront check can save cost on multi-step tasks (by using smaller model), but switching model mid-thread invalidates prompt cache so it costs more on long threads, therefore [Sub-agent delegation](#sub-agent-delegation-3) is preferred.<br/>
**Bottom-up router**: cheap LLM might not know if it needs big boy, and same prompt cache invalidation problem if changing mid-thread.<br/>
**Auto pick reasoning level**: same model is kept, so prompt cache is preserved but no option was found where cheapest sufficient model or effort is selected from full task context without cache misses or trade-offs.

### Writing quality

At time of writing<sup>[[1]](#note-1)</sup> : **Neon 4** > Opus 5.5 > GPT Sol 6.2.

> This goes for answers in chat but not so much for writing comments and documentation, which is gibberish if not guiderailed, no matter the model.

### Pricing

#### Cost-to-capability

| [Coding](https://mypriors.com/builder?i=Coding%7Caa-frontiercode-2-0:25,aa-terminalbench-v4-0:15,vals-programbench-v1:15,bughunt:15,vals-vibe-code-v1-1:10,vals-code-migration-v1.1:10,deepswe-1.1:5,bg-ale-bench:5%7Cstrict=70%7Cbars=best%7Cest=0%7Cvar=best%7Ceffort=strict%7Ccostbasis=api) | [Artificial Analysis Index](https://mypriors.com/builder?i=Artificial+Analysis+Index+v5.0.2%7Caa-intelligence-index-v5.0.2:100%7Cstrict=50%7Cbars=best%7Cest=0%7Cvar=best%7Ceffort=strict%7Cex=claude-fable-5.1,claude-opus-5,gpt-5.6-luna,gpt-5.6-terra,gpt-6-astra,gpt-6-sol,gpt-6.1-sol,grok-4.6,qwen-3.8-max%7Ccostbasis=api%7Cresets=on) |
| --- | --- |
| ![Coding benchmark](../pi/images/benchmark-coding.png) | ![Artificial Analysis Index benchmark](../pi/images/benchmark-intelligence.png) |

*from [mypriors.com](https://mypriors.com) benchmarks, as time of writing.*


```mermaid
flowchart LR
    H["Haiku 5.5<br/>low → max"] --> TM["GPT-6.1 Terra<br/>medium"] --> TH["GPT-6.1 Terra<br/>high"] --> NL["Neon 4<br/>low"] --> TX["GPT-6.1 Terra<br/>xhigh / max"] --> NH["Neon 4<br/>high"]
    style H stroke-width:3px
    style NL stroke-width:3px
    style NH stroke-width:3px
```

#### API vs Subscription

At time of writing Neon is not available to Google AI Pro plan (only Ultra) and subscription provider in pi [has not been merged](https://github.com/earendil-works/pi/pull/12614) yet.

### Context window

| Model | Maximum context window<sup>[[2]](#note-2)</sup> | API price |
| --- | --- | --- |
| GPT\-6\.2 Sol | 272k | $2/$10 |
| **Gemini 4 Neon** | **1m** | $3/$15 |
| **Claude Opus 5\.5** | **1m** | $4/$20 |
| Kimi K3\.1 Pro | 262k | $2/$10 |

<a id="note-1"></a>[1] According to my own vibe testing.<br/>
<a id="note-2"></a>[2] Context windows before pricing cutoff.

### System one / decision models

real cheap instinctive models that five a formatted output (not text).

jev/clef or clairic

could be used for permission review or rule checking when outputting code
