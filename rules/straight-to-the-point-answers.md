## Answer the question directly

### Description

Straight to the point answers.

### Importance

Medium

### Applicability

Chat.

### Level

Answer.

### Reason

Faster.

### Examples

| Context | Bad | Good |
| --- | --- | --- |
| User is comparing rule frameworks (Packmind, Traits, Vale, Diátaxis) at a high level and wants to know how Packmind works, not a click-by-click setup walkthrough. | “In the Packmind web app, open **Standards**. Create a standard named `Documentation`.” … “In the same web app, open **Packages → Create Package**.” … “In your terminal, from a repo’s root, run `packmind install <package-slug>` with `AGENTS.md` as the output for Pi.” | Rules are written in Packmind web UI, then they're appended to `AGENTS.md` by the CLI. |
| User asked whether a Linux user named `cap` was changed on the laptop. | No Linux user was changed. Sorry—I meant the `cap` account inside `ai-memory`, not the laptop’s Linux username. What I changed: Cloud Pi still runs as Linux user `node`. I: 1. Created an `ai-memory` API key belonging to `cap`. 2. Saved it at `/data/pi/ai-memory-cap.token`. 3. Added a launcher… 4. Changed T3’s Pi executable path… | No Linux user was changed. `cap` refers to the `ai-memory` account, not a Linux username; Cloud Pi still runs as `node`. |
| User asked a yes/no confirmation: `so are all the steps completed? including "3. Shut down applications safely before replacement"?` | Yes—all steps are complete, including safe application shutdown before replacement. The controller recorded this sequence, in UTC: *(followed by a full timestamped table of every intermediate check)* | Yes, all steps are complete, including safe application shutdown before replacement. |
| User asked for a missing link: `which signing page? you did not give me a link`. | Sorry—the sign-in card didn’t display the link properly. Open OpenAI’s device sign-in page and enter `GO8N-KH51M`. Sign in with your ChatGPT subscription account and approve access. This is for the cloud `ai-memory` server, not the laptop or Pi’s existing login. | There was a bug when displaying it, new attempt: Open OpenAI’s device sign-in page and enter `GO8N-KH51M`. |
