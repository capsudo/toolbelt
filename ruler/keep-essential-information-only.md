## Keep only essential/relevant information, strip unnecessary details

### Description

Include a detail only if removing it would make the instruction or explanation less useful for the document goal. Delete incidental history, routine success reports, redundant precision, and repeated explanations rather than moving them elsewhere. Judge relevance against what the reader is trying to do, not against an incidental tool or earlier discussion.

### Importance

Medium

### Applicability

Comments, documentation, chat

### Level

Sentence, paragraph, document.

### Reason

Irrelevant details—such as past prototypes, billing caveats for an incidental provider, or brittle numbers—distract from the actual task.

### Examples

| Document&nbsp;goal (context) | Bad | Good | Why&nbsp;removed |
| --- | --- | --- | --- |
| Configure a server port | Set the port in `config.toml`. An early prototype stored it in a separate file. | Set the port in `config.toml`. | Prototype history does not help set the port. |
| Overview of a server or service README | The application runs as a background service and starts automatically after reboot. Authentication is required for access. Configuration was applied using a setup script executed remotely rather than installed as a permanent command. All 18 acceptance checks passed. Package metadata was refreshed before installation, and the repository signing key was verified. No failed services were reported at verification. Security updates are installed daily. Automatic reboots are disabled, and reboot requirements are recorded locally. The installation completed successfully. | The application starts automatically after reboot and requires authentication. Security updates are installed daily. Required reboots are recorded locally and must be performed manually—see Maintenance. | Incidental installation history, routine verification success reports, and redundant wording do not help use or maintain the service. |
| Intro of a Pi model profile README | Opt-in model profile for Pi and T3 using two Vercel AI Gateway virtual models funded by one Vercel credit balance. The separate OpenAI permission reviewer is unchanged. | Model profile for Pi and T3 using Gemini 4 Neon on the main thread and Claude Haiku 5.5 for subagents, via Vercel AI Gateway. | "Opt-in", "virtual models", "funded by one Vercel credit balance", and "The separate OpenAI permission reviewer is unchanged" add bloat without explaining what the setup is. |
| Intro / overview of a Pi LLM setup README | Table listing raw IDs: `google/gemini-4-neon`, `vercel-ai-gateway/vmc/toolbelt-neon`, `anthropic/claude-haiku-5.5`, `vercel-ai-gateway/vmc/toolbelt-haiku` | Bullet list with plain names: Gemini 4 Neon (`low` default; `high` when needed), Claude Haiku 5.5 (`medium`) | Raw provider and virtual-model IDs add no value in an intro over the plain model names. |
| Purpose section of a Pi model profile README | Work is delegated to Haiku 5.5 via `pi-subagents` ($0.10 / $0.50 per 1M input/output tokens under 100k context vs $3 / $15 for Neon). | Work is delegated to Haiku 5.5 via `pi-subagents` to reduce cost. | Exact per-token rates and context thresholds clutter the explanation and go stale. |
| Set up a Pi model and subagent orchestration profile (using Vercel AI Gateway as provider) | Create an AI Gateway API key and fund credits. The intent is Vercel's provider keys and credits, not BYOK. Avoid teams with conflicting Google/Anthropic BYOK credentials on these routes. | Create an AI Gateway API key and fund credits. | The doc is about configuring Pi models and delegation, not Vercel billing modes; BYOK caveats are irrelevant here. |
