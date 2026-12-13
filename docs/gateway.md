# Gateway

[Vercel AI Gateway](https://vercel.com/docs/ai-gateway) is used instead of OpenRouter because it is cheaper, cf. [Pricing](#pricing).

## Vercel setup

### 1. Create API key

Open [AI Gateway → API Keys](https://vercel.com/%3Cteam-name%3E/~/ai-gateway/api-keys), create an API key, and fund credits.

> Replace `<team-name>` in the URL with the Vercel team slug.

### 2. Virtual models

> [!NOTE]
> Vercel provides more than one endpoint for selected models and can switch between them, which can break prompt caching. Therefore the provider needs to be *locked*.<br/>
> Virtual Models are used for this because Vercel provider-lock option cannot be set from pi config (`models.json`).

Open [AI Gateway → Virtual Models](https://vercel.com/%3Cteam-name%3E/~/ai-gateway/virtual-models) and create two virtual models (enter each slug without `vmc/`):

| Slug | Model | Provider&nbsp;Only |
| --- | --- | --- |
| `toolbelt-neon` | `google/gemini-4-neon` | `vertex` (Google&nbsp;Vertex&nbsp;AI) |
| `toolbelt-haiku` | `anthropic/claude-haiku-5.5` | `vertexAnthropic` (Google&nbsp;Vertex&nbsp;AI) |

Use **Provider Only** (not Provider Order), leave **Model Fallbacks** empty, **Fast Mode** off, and **Provider Options** unset so effort is controlled on the pi side. Optionally set **Region** to `eu` on both.

> With `eu` region pinned, Vertex AI is required because EU inference is not served on direct `google` or `anthropic` routes.

### 3. Login in pi

Provide the key to pi via `/login` > "Vercel AI Gateway" (then paste the key) or by setting `AI_GATEWAY_API_KEY`.

> Key saved with `/login` has priority over `AI_GATEWAY_API_KEY`.

## Investigations

### Pricing

No token markup or platform fee on [Vercel AI Gateway](https://vercel.com/docs/ai-gateway/pricing) (works on free Hobby plan with prepaid credits; payment-processing fees may apply), whereas [OpenRouter](https://openrouter.ai/pricing) charges a 5.5% fee when buying credits.
