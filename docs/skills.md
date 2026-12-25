# Skills

## Summary

| Skill | Setup |
| --- | --- |
| [write-readme](../skills/write-readme.md) | workstations and workers |
| [create-ai-memory-marker](../skills/create-ai-memory-marker.md) | workstations only |
| [create-worker](../skills/create-worker.md) | workstations only |
| [update-workers](../skills/update-workers.md) | workstations only |
| [delete-worker](../skills/delete-worker.md) | workstations only |

> Skills are discovered automatically from `skills/*.md` (packaged as `<name>/SKILL.md` during the nix build) and filtered by `metadata.setup` in frontmatter (defaults to `shared` when omitted).<br/>External files required by a skill (such as scripts and profiles) are declared in [artifacts.json](../skills/artifacts.json).

## Local project setup

With `toolbelt.skills` enabled for `setup = "workstation"`, run [create-ai-memory-marker](../skills/create-ai-memory-marker.md) from a thread in the registered T3 project. The skill requires T3 MCP access to verify the project and target directory.

The standalone command `toolbelt-memory-init ~/code/toolbelt-setup` does not require T3. See [project marker setup](memory.md#project-marker) for naming and worktrees.

## Delivery

1. on nix build, [build-skills.sh](../ruler/build-skills.sh) packages skills<sup>[1]</sup> (and their supporting files) in the nix store (`/nix/store/…-toolbelt-agent-skills/skills/`).
2. on HM activation, they are copied by `ruler` to `~/.agents/skills/`<sup>[2]</sup>.

[1] skills in [skills/](../skills/), not manually installed skills and skills bundled with plugins (like `agent-browser`) which are not managed by the skills module.<br/>
[2] read by pi and [codex](https://developers.openai.com/codex/skills/) by default, and [agy](https://antigravity.google/docs/customization-discovery/) via `config/skills.json` config, cf. [agy/module.nix](../agy/module.nix).

## Enable

Import and enable `toolbelt.skills` in HM configuration:

```nix
imports = [ inputs.toolbelt.skills ];
programs.toolbelt-skills = {
  enable = true;
  setup = "worker";
};
```

This uses [ruler](https://github.com/intellectronica/ruler) to copy the skills to `~/.agents/skills/` (cf. [Delivery](#delivery)).

## Investigations

### Skill sets

- [Superpowers](https://github.com/obra/superpowers): Working method for coding agents: 
- ponytail: set ok skill to avoid over engineering

### UI skills

-  Hallmark – https://github.com/Nutlope/hallmark propose themes when starting building app
- Impeccable – Design skill for coding agents: https://github.com/pbakaus/impeccable similar but also adds very nice feedback tools in browser to ask agent to change this or that, and even live changes webflow like
- Interface Design Skills – Design **review skills** for agents: https://github.com/jakubkrehel/skills, improve a11y etc...

### write README

- [crafting-effective-readmes](https://skills.sh/softaworks/agent-toolkit/crafting-effective-readmes) — Draft a README based on audience, template for different types of project, also includes a lot of prose/anti-AI rules. Not tried but it seems useless<sup>[1]</sup>.
- [readme-optimization](https://skills.sh/samber/developer-relations-skills/readme-optimization) — Audit an existing README and prioritize what to fix. Not tried but some good bits<sup>[1]</sup>.
- [readme-standard](https://skills.sh/openclaw/agent-skills/readme-standard) — defines a README structure: short description, badges,quickstart up front, detailed reference in linked docs. Also runs checks before publishing.  Not tried but seems good<sup>[1]</sup>. Took few things from it for [write-readme skill](../skills/write-readme.md).
- [docs-guard](https://skills.sh/amelnagdy/guard-skills/docs-guard) — Verify that commands, examples, and claims match the code.

[1] from reading code

### human readable text

- [humanizer](https://github.com/blader/humanizer) built on Wikipedia's Signs of AI writing. Not tried.
- [ste-writing](https://github.com/1fc0nfig/ste-writing) rewrites text into ASD-STE100 Simplified Technical English. Not tried but seems horrible, examples are worse after<sup>[1]</sup>
- [SimpleEnglish](https://github.com/AminBlg/SimpleEnglish) same but examples are a bit better, still uses action verbs.	

[1] according to before/after examples https://youtu.be/uJblcC4lKYw?si=8-vGcUtyiMzmXhd6&t=432

### Other skills

- office skills, generated PDF/word/etc... or extract data from it [github.com/anthropics/ski…](https://github.com/anthropics/skills)
- [Adi Osmani agent tkills](https://github.com/addyosmani/agent-skills)
- [github.com/cloudflare/sec…](https://github.com/cloudflare/security-audit-skill)
- https://github.com/hallikkristjan-code/production-skeleton lists/checks various things required for a production app (privacy policy, backups, ...)
- humanlayer skills show-me
- dmmulroy/anti-slop => for coding. Opinionated Oxlint rules that reject low-evidence and low-signal TypeScript and JavaScript patterns.
