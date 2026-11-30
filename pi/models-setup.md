# Models setup

Model setup for pi with subagent delegation.

- **Main thread:** Gemini 4 Neon (`low` default; `high` when needed).
- **Worker subagents:** Claude Haiku 5.5 (`medium`), using `pi-subagents` for delegation.
- **Provider:** [Vercel AI Gateway](https://vercel.com/docs/ai-gateway).

> The main model is responsible for documentation and comments, even when code is written by subagents.

| File | Role |
| --- | --- |
| [models&#8209;config.json](models-config.json) | Model definitions merged into `<pi-dir>/models.json` (`~/.pi/agent/models.json` locally, `/data/pi/models.json` on cloud-agent). |
| [models-delegation.md](../instructions/shared/models-delegation.md) | Model selection and delegation instructions for the Neon parent, included in global `<piDir>/AGENTS.md` on both setups. |
| [vertex&#8209;ai&#8209;tool&#8209;schema&#8209;fix.js](extensions/vertex-ai-tool-schema-fix.js) | pi extension for Vertex-locked Neon (Vertex AI tool-schema fix). |

## Purpose

**Writing quality:** Output from Neon 4 is more human-readable in chat than other models, and slightly more for documentation and comments, cf. [LLM](../syntax/syntax-setup.md#llm). Therefore it is used on the main thread for conversation and final review.

**Quality/cost compromise:** Clearly defined tasks are delegated to cheaper Haiku 5.5 via `pi-subagents` while the more expensive model (Neon) is used on the main thread, cf. [Pricing](#pricing).

**Prompt cache:** Changing the model mid-thread invalidates the prompt cache. Keeping one model on the main thread (changing only reasoning effort, which does not affect the cache) and delegating to a cheaper subagent avoids cache misses.

> GPT-6.1 Terra can be added later as a middle worker if the gap between Neon `low` and `high` matters (`medium` on Neon is not a good trade-off).

## Pricing

### Cost-to-capability

| [Coding](https://mypriors.com/builder?i=Coding%7Caa-frontiercode-2-0:25,aa-terminalbench-v4-0:15,vals-programbench-v1:15,bughunt:15,vals-vibe-code-v1-1:10,vals-code-migration-v1.1:10,deepswe-1.1:5,bg-ale-bench:5%7Cstrict=70%7Cbars=best%7Cest=0%7Cvar=best%7Ceffort=strict%7Ccostbasis=api) | [Artificial Analysis Index](https://mypriors.com/builder?i=Artificial+Analysis+Index+v5.0.2%7Caa-intelligence-index-v5.0.2:100%7Cstrict=50%7Cbars=best%7Cest=0%7Cvar=best%7Ceffort=strict%7Cex=claude-fable-5.1,claude-opus-5,gpt-5.6-luna,gpt-5.6-terra,gpt-6-astra,gpt-6-sol,gpt-6.1-sol,grok-4.6,qwen-3.8-max%7Ccostbasis=api%7Cresets=on) |
| --- | --- |
| ![Coding benchmark](images/benchmark-coding.png) | ![Artificial Analysis Index benchmark](images/benchmark-intelligence.png) |

*from [mypriors.com](https://mypriors.com) benchmarks, as time of writing.*


```mermaid
flowchart LR
    H["Haiku 5.5<br/>low → max"] --> TM["GPT-6.1 Terra<br/>medium"] --> TH["GPT-6.1 Terra<br/>high"] --> NL["Neon 4<br/>low"] --> TX["GPT-6.1 Terra<br/>xhigh / max"] --> NH["Neon 4<br/>high"]
    style H stroke-width:3px
    style NL stroke-width:3px
    style NH stroke-width:3px
```

### API vs Subscription

At time of writing Neon is not available to Google AI Pro plan (only Ultra) and subscription provider in pi [has not been merged](https://github.com/earendil-works/pi/pull/12614s) yet.

## Setup

### 1. Setup virtual models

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

### 2. Set API key

Open [AI Gateway → API Keys](https://vercel.com/%3Cteam-name%3E/~/ai-gateway/api-keys)<sup>[[1]](#note-1)</sup>, create an API key, and fund credits.

Provide the key to pi via `/login` > "Vercel AI Gateway" (then paste the key) or by setting `AI_GATEWAY_API_KEY`.

> Key saved with `/login` has priority over `AI_GATEWAY_API_KEY`.

### 3. Apply config

**Nix** — enable on the target Home Manager user, then rebuild and activate (`home-manager switch` or `nixos-rebuild switch`):

```nix
programs.toolbelt-pi = {
  modelProfile = "neon-haiku";
  # optional: only if dashboard slugs differ from defaults
  # modelProfileVirtualModels = {
  #   neon = "vmc/my-neon";
  #   haiku = "vmc/my-haiku";
  # };
};
```

**Without Nix (cloud-agent)** — stop pi, then run against `<pi-dir>` (`/data/pi` on cloud-agent):

```sh
node pi/scripts/apply-config.mjs --model-profile neon-haiku --pi-dir /data/pi
```

> Add `--dry-mode` to preview without writing. Pass `--neon-model-id vmc/<slug>` or `--haiku-model-id vmc/<slug>` if dashboard slugs differ.

Once pi config is [refreshed](# "In T3, open the server environment and refresh the pi provider; in pi CLI, start a new session"), start a new thread with **Gemini 4 Neon (Toolbelt virtual model)** at **Low**. Change to **High** if needed.

<a id="note-1"></a>[1] Replace `<team-name>` in the URL with the Vercel team slug.
