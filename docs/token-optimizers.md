# Optimization

## Auto routing

### Auto pick model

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

#### Conclusion

**Top-down router**: one upfront check can save cost on multi-step tasks (by using smaller model), but switching model mid-thread invalidates prompt cache so it costs more on long threads, therefore [Sub-agent delegation](#sub-agent-delegation-3) is preferred.<br/>
**Bottom-up router**: cheap LLM might not know if it needs big boy, and same prompt cache invalidation problem if changing mid-thread.

### Auto pick reasoning level

- **[pi-autothink](https://pi.dev/packages/pi-autothink):** pi-side; effort is chosen by Jev from the latest prompt only, without reassessing after tool results.
- **[pi-jev-model-router](https://github.com/da-vinci-noob/pi-jev-model-router):** pi-side; same model mapped to Low/Medium/High tiers (`stickiness: false`), scored by Jev from the latest prompt only.
- **[pi-adaptive-thinking](https://pi.dev/packages/pi-adaptive-thinking):** pi-side; effort can be raised mid-turn when `set_thinking_level` is called by the model.
- **Native adaptive reasoning** ([Claude](https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking), [OpenAI](https://developers.openai.com/api/docs/guides/reasoning#reasoning-effort)): reasoning varies within the chosen level, without switching level or model.

#### Conclusion

Same model is kept, so prompt cache is preserved but no option was found where cheapest sufficient model or effort is selected from full task context without cache misses or trade-offs.

## Token optimizers

ready-made "shortcuts"
reuse available tools instead of making itself which consumes token

- TokenSaver – Token-saving Claude/Codex plugin: https://github.com/Brucee/tokensaver
basically it combines operations into one instead of multiple round trips with LLM
a bit similar to pi codemode with the difference that codemode lets the LLM write the code (JS) for this whereas tokensaviers provides pre-built compound tools
similar vein than zapier NGZ / swamp club but not for coding rather than repeatable tasks
- octomind https://news.ycombinator.com/item?id=50352898 but harness
- context saver prj from a netflix developer
