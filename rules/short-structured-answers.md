## Keep answers compact and use consistent numbering across turns

### Description

Use a cohesive structure for the answer and try to reduce its height.

- Prefer inline code blocks for short or one line commands since full code blocks take way more height.
- Do not use bullet points or numbered lists for long text, it takes more height since width is reduced a lot. Reserve it for 1-2 liners.
- Do not use tables for long texts, it's unreadable takes more height since width is reduced a lot. Each cell should be really short text except if table is only 2 columns in which case can be slighly longer but there should be the same amount of text on each column.

If the answer is long, also use other methods:
- separate into blocks and use numbers 1/2/3/4... to distinguish those blocks.
- use collapsible blocks that user can click to expand, so the overall message is not too long.

I any case use **consistent** numbering for those sections across the conversation.


### Importance

Critical

### Applicability

Chat.

### Level

Answer.

### Reason

Easier to grasp and to refer to a part of the answer.

### Examples

#### 0. Reuse user numbering

**Context:**  The user asks two numbered questions: "1. What’s an alternative to OpenRouter? 2. Can they see usage together and pay once without automatic model selection?"

**Bad**
```markdown
“Vercel AI Gateway is the closest alternative to OpenRouter.” Then unnumbered sections titled “One dashboard and one payment” and “One usage view, no gateway” before another recommendation.
 ```

**Bad**
```markdown
 **1. Alternative:** Vercel AI Gateway.<br>**2. Usage and billing:** Use explicit model IDs on either gateway to get one dashboard and one bill without automatic model selection. Without a gateway, a local dashboard can combine usage, but the providers still bill separately.
 ```

#### 1. Inline code for one-line commands

**Context:** Explaining how to run or install a Nix flake in chat.

**Bad**
````markdown
Run it without installing:

```sh
nix run github:capsudo/pi-phone-acp -- --doctor
```

Or install it into a user profile:

```sh
nix profile install github:capsudo/pi-phone-acp
```

Or include it in `environment.systemPackages` / `home.packages`:

```nix
inputs.pi-phone-acp.packages.${pkgs.stdenv.hostPlatform.system}.default
```
````

**Good**
```markdown
- Run without installing: `nix run github:capsudo/pi-phone-acp -- --doctor`
- Install into a user profile: `nix profile install github:capsudo/pi-phone-acp`
- Add to `environment.systemPackages` / `home.packages`: `inputs.pi-phone-acp.packages.${pkgs.stdenv.hostPlatform.system}.default`
```

#### 2. Compact numbered blocks for multi-topic answers

**Context:** User asked four separate follow-up questions in one message (gateway model visibility, cache impact of switching models, using a Google AI Pro bridge in Pi, and what `scout`/`worker` are).

**Bad**
```markdown
### Can I see what the gateway picked?

- **OpenRouter:** The API response’s `model` field names the model that actually answered. The easiest place to check without changing Pi is OpenRouter Activity...
- **Radius:** In Pi’s terminal, `/radius status` can show the last model and provider that served the route...

### Does switching wreck the cache?

A different model generally can’t reuse the old model’s warm prompt cache... (multiple paragraphs)

### Can a bridge use Google AI Pro in Pi?

Technically, yes. For example, `ant-bridge` is built to connect Pi... (multiple paragraphs)

### What are `scout` and `worker`?

They’re built-in roles in `pi-subagents`, not model names: ...
```

**Good**
```markdown
**1. Seeing which model the gateway picked**
The actual `model` is returned in OpenRouter API responses and shown in OpenRouter Activity. In Radius, run `/radius status` to see the last model used.

**2. Prompt cache impact**
Switching models drops the warm prompt cache, so the first turn on the new model can cost more and run slower. Keep a fixed main model for long threads.

**3. Using Google AI Pro in Pi via a bridge**
Possible via `ant-bridge`, but unsupported and Google warns third-party access can lead to account suspension. The $10 developer credit is separate metered API billing, not Antigravity quota.

**4. `scout` and `worker`**
Built-in `pi-subagents` roles, not model names: `scout` reads and reports without editing; `worker` implements changes and runs checks.
```

#### 3. Consistent numbering across turns

**Context:** In Turn 1, four topics were numbered: `1.` apply scripts, `2.` `chezmoi` updates, `3.` bind-mounted host directory, `4.` Nix + Home Manager in Docker. In Turn 2, the user asked follow-ups on `2.` (`chezmoi`) and `4.` (Nix + Home Manager).

**Bad**
```markdown
**1. Can `chezmoi` use `toolbelt`, and how does it know what to run?**
...

**2. Baking Nix into the Docker image**
...

**3. Why `homeConfigurations."worker"` is needed**
...

**4. About updating a flake input**
...
```

**Good**
```markdown
**2. `chezmoi` with `toolbelt`**
...

**4.1. Baking Nix into the Docker image**
...

**4.2. Why `homeConfigurations."worker"` is needed**
...

**4.3. Updating a flake input**
...
```

#### 4. Collapsible blocks for very long answers

**Context:** User asked for a full list of README readability rules with concrete before/after examples.

**Bad**
```markdown
**1. Give each section one purpose.** Separate explanation, instructions, maintenance, and unfinished work.

Before: “The app runs locally. Run `./setup.sh`. Backups still need configuring.”
After:
- Overview: “The app runs locally.”
- Installation: “Run `./setup.sh`.”
- TODO: “Configure backups.”

**2. Keep only detail useful to the reader’s task.** ...
(6 more rules with full inline examples, turning the reply into a 100+ line wall of text)
```

**Good**
```markdown
**1. Give each section one purpose.** Separate explanation, instructions, maintenance, and unfinished work.

<details>
<summary>Before → after</summary>

**Before:** “The app runs locally. Run `./setup.sh`. Backups still need configuring.”

**After:** Overview: “The app runs locally.” / Installation: “Run `./setup.sh`.” / TODO: “Configure backups.”

</details>

**2. Keep only detail useful to the reader’s task.** Explain what matters now; move implementation details and logs elsewhere.

<details>
<summary>Before → after</summary>
...
</details>
```

#### 5. Inline anchors for a compact recommendation

**Context:** The user asked which skills help write a good README. After comparing the skills, the assistant closed with a summary of what the skills implement. The advice was short but hard to scan as one unbroken paragraph.

**Bad**
```markdown
**What I’d use in practice:** Explain what the project does and who it’s for in one or two sentences. Put prerequisites before the commands that need them, then give one copy-paste example with an expected result. State any limitation that would change someone’s decision to use it. Link out to exhaustive reference and contributor setup. Before publishing, run the quickstart exactly as written in a clean environment.
```

**Good**
```markdown
**Takeaway from those skills:** **(1) Start with the basics.** In a sentence or two, say what the project does and who it’s for. **(2) Show how to try it.** List what readers need first, then give them one example to copy and show what should happen. **(3) Say where it falls short.** Mention limits that might make it a poor fit, and link to the full docs and contributor guide. **(4) Test it before publishing.** Follow your own instructions exactly, starting from a fresh setup.
```

> Note that it is not the user what the asked for but at least the GOOD example is readable.

#### 6. Long explanations forced into a table

**Context:** The user asked for alternatives to GitHub Codespaces. The option and cost columns take space from the explanation, so each row wraps into several lines in chat. Short numbered blocks would give each explanation the full width.

**Bad** (excerpt)
```markdown
| Option | Cost | What you get |
|---|---:|---|
| **Unprivileged [Incus containers](https://linuxcontainers.org/incus/docs/main/explanation/containers_and_vms/) on your VPS** | No extra hosting bill while it fits | One Linux environment per project, with its own SSH login, checkout, tools, and caches. Stopping a container doesn’t delete its disk. Containers share the VPS kernel, so this is not the same isolation as a separate VM. |
| **A second VPS just for development** | For example, [DigitalOcean lists](https://www.digitalocean.com/pricing/droplets) 2 vCPU, 4 GiB RAM, and 80 GiB SSD at **$24/month**. Budget European providers are worth comparing. | The simplest way to get a VM boundary between development and worker, plus a separate disk budget. You can still use containers inside it, but those projects share the dev VPS’s kernel. A regular VPS generally keeps billing while powered off. |
```
