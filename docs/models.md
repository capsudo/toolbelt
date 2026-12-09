# Models setup

Model setup with sub-agent delegation.

## "Subscription" config

=> GPT-6.2 Sol (on ChatGPT subscription)

The [shared pi setup](pi-setup.md#settings) defaults to GPT-6.2 Sol.

Main reasons for this models choice:

GPT-6.2 Sol/Astra are the best models that can be used on subscription with pi.

> Neon 4 is available on Google AI Ultra plan but it requires `agy`, can't be run through pi.<sup>[1]</sup> <br/>
> Opus 5.5 can be used with pi with things such as [pi-claude-code](https://github.com/earendil-works/pi-claude-code)<sup>[2]</sup> or [pi-claude-bridge](https://github.com/elidickinson/pi-claude-bridge)<sup>[3]</sup> but both run proprietary code.

[1] An [official integration](https://github.com/earendil-works/pi/pull/12614) exists but the quota is separate from AntiGravity, it's a more limited "usage pool".<br/>
[2] it uses Clauce Code CLI.<br/>
[3] it uses [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk-typescript) which uses Claude Code under the hood.

## "API" config 

=> Neon + Haiku (on Vercel AI gateway)

- **Main thread:** Gemini 4 Neon (`low` default; `high` when needed).
- **Worker<sup>[1]</sup> subagents:** Claude Haiku 5.5 (`medium`), using `pi-subagents` for delegation.
- **Provider:** [Vercel AI Gateway](https://vercel.com/docs/ai-gateway).

> The main model is responsible for documentation and comments, even when code is written by sub-agents.

Main reasons for this setup and models choice:

**Prompt cache:** Changing the model mid-thread invalidates the prompt cache. Keeping one model on the main thread (changing only reasoning effort, which does not affect the cache) and delegating to a cheaper subagent avoids cache misses.

**Writing quality:** Output from some models are more human-readable than others, cf. [Writing quality](#writing-quality), and they have different *usable* context windows cf. [Context window](#context-window). Larger window allows to stuff more rules in AGENTS.md, allowing to guiderail its output without scarifying too much power. Best model is used on the main thread for conversation and final review.

**Quality/cost compromise:** Clearly defined tasks are delegated to cheaper Haiku 5.5 via `pi-subagents` while the more expensive model (Neon) is used on the main thread, cf. [Pricing](#pricing).

> GPT-6.1 Terra can be added later as a middle worker<sup>[1]</sup> if the gap between Neon `low` and `high` matters (`medium` on Neon is not a good trade-off).

[1] *worker* means a delegated subagent. This is different then the "worker" machine type or `setup = "worker"`.


## Vercel setup

### 1. Create API key

Open [AI Gateway → API Keys](https://vercel.com/%3Cteam-name%3E/~/ai-gateway/api-keys), create an API key, and fund credits.

> Replace `<team-name>` in the URL with the Vercel team slug.

### 2. Virtual Models

> [!NOTE]
> Vercel provides more than one endpoint for selected models and can switch between them, which can break prompt caching. Therefore the provider needs to be *locked*.<br/>
> Virtual Models are used for this because Vercel provider-lock option cannot be set from pi config (`models.json`).

Open [AI Gateway → Virtual Models](https://vercel.com/%3Cteam-name%3E/~/ai-gateway/virtual-models)<sup>[[1]](#note-1)</sup> and create two virtual models (enter each slug without `vmc/`):

| Slug | Model | Provider&nbsp;Only |
| --- | --- | --- |
| `toolbelt-neon` | `google/gemini-4-neon` | `vertex` (Google&nbsp;Vertex&nbsp;AI) |
| `toolbelt-haiku` | `anthropic/claude-haiku-5.5` | `vertexAnthropic` (Google&nbsp;Vertex&nbsp;AI) |

Use **Provider Only** (not Provider Order), leave **Model Fallbacks** empty, **Fast Mode** off, and **Provider Options** unset so effort is controlled on the pi side. Optionally set **Region** to `eu` on both.

> With `eu` region pinned, Vertex AI is required because EU inference is not served on direct `google` or `anthropic` routes.

## Enable

Use this setup on pi

The toolbelt Pi module merges [models-definitions.json](../pi/models-definitions.json) into `<pi-dir>/models.json` during Home Manager activation. This makes Neon and Haiku available without selecting either as the main or worker<sup>[1]</sup> model. To use custom virtual model slugs, set `programs.toolbelt-pi.modelProfileVirtualModels.neon` and `.haiku` to the corresponding `vmc/<slug>` IDs.

The [delegation instructions](pi-setup.md#delegation-instructions) are enabled separately. If you also want to select Neon as the default and configure Haiku as the worker<sup>[1]</sup>, stop Pi and run `node pi/scripts/apply-config.mjs --model-profile neon-haiku --pi-dir /data/pi`. Substitute your Pi directory and pass `--neon-model-id` or `--haiku-model-id` if you use custom IDs. This command does not write `AGENTS.md`. To keep Neon as the pi default across subsequent Home Manager activations, set `defaultProvider` and `defaultModel` in `programs.toolbelt-pi.overrides."settings.json"`.

[1] *worker* means a delegated subagent. This is different then the "worker" machine type or `setup = "worker"`.

### Login

Provide the key to pi via `/login` > "Vercel AI Gateway" (then paste the key) or by setting `AI_GATEWAY_API_KEY`.

> Key saved with `/login` has priority over `AI_GATEWAY_API_KEY`.

### Select the model

Once pi config is [refreshed](# "In T3, open the server environment and refresh the pi provider; in pi CLI, start a new session"), start a new thread with **Gemini 4 Neon (Toolbelt virtual model)** at **Low**. Change to **High** if needed.

## Investigations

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

At time of writing Neon is not available to Google AI Pro plan (only Ultra) and subscription provider in pi [has not been merged](https://github.com/earendil-works/pi/pull/12614s) yet.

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
