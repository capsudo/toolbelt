---
name: write-readme
description: Write, restructure, or review a repository README or docs/ overview so it stays visually compact, harmonious, and easy to scan. Use when creating a new README, cleaning up an overloaded one, or splitting documentation into docs/ subpages.
metadata:
  setup: shared
---

# Write a readable README

Write READMEs and project documentation that minimize **rendered height** (not just word count) and maintain **visual harmony**.

## Core pillars

### 1. Keep it visually short

1. **Cut first.** Strip incidental history, redundant precision, and filler. Judge every detail against what the reader is trying to do (`rules/keep-essential-information-only.md`, `rules/documentation-type.md`).
2. **Offload necessary detail.** Move secondary or alternative content out of the main flow:
   - **Tooltips** (`[label](# "short note")`) for brief inline definitions.
   - **Superscript notes** (`<sup>&#42;</sup>`, `<sup>[1]</sup>`) directly below a table or step (`rules/referenced-accessory-notes.md`).
   - **Collapsible `<details>` blocks** for alternative paths only (e.g., with vs. without Nix).
   - **Subpages (`docs/<topic>.md`)** when a repository has multiple subsystems or large reference tables.
   - **Conventional root files** for standard project documentation—move these out and link to them if needed:

     | Content | File |
     | --- | --- |
     | Full contribution process, dev environment setup | `DEVELOPMENT.md` |
     | Release history | `CHANGELOG.md` |
     | Behaviour expectations | `CODE_OF_CONDUCT.md` |
     | Vulnerability reporting | `SECURITY.md` |
     | Tests | `TESTS.md` |

     > Move these out and link to them if needed; each has a conventional location that is commonly accepted.
     > The point is not to hide the content; it is to keep the README at a length that is still readable.

> [!NOTE]
> Collapsible `<details>` blocks do not fix an overloaded README. If a section still feels heavy or exceeds a few screens, move it to `docs/<topic>.md` and link to it from an index table.

### 2. Provide visual harmony

1. **Repeatable structure and balanced sizes.** Give sibling subsections the same layout rhythm—such as short prose, a command or table, and at most one closing alert—and comparable visual weight (`rules/consistent-section-layout.md`, `rules/consistent-github-alerts.md`, `rules/group-related-details-by-topic.md`).
2. **Visual anchors.** Help the reader scan without reading every word:
   - Place a compact row of **shields.io badges** directly under `# Project name` for key metadata (version, runtime, license, platforms, Nix/packaging, protocol). Link each badge to its registry, file, or README section; skip decorative badges that add no signal.
   - Lead with a **screenshot** (UI apps) or a **diagram** (inline Mermaid `flowchart` for simple flows, or an image/SVG for complex ones).
   - Put **inline links** directly on meaningful words (`rules/inline-reference-links.md`).
   - Use **compact tables** with `&nbsp;` / `‑` on short labels and no constant columns (`rules/one-line-table-rows.md`, `rules/omit-constant-table-columns.md`).
   - Keep **bullet items to one line**; use a table or short paragraphs for multi-line items (`rules/one-line-bullet-items.md`, `rules/use-lists-when-needed-only.md`).
   - Use **quoted side notes** (`> ...`, max two lines) for secondary context beside an instruction (`rules/quoted-side-notes.md`).

## Workflow

1. **Inspect the repository** to identify what the project does, its audience, entry points, and whether it is a single tool or a multi-component repo.
2. **Choose the scope:**
   - Single tool / app / extension → one focused `README.md`.
   - Multi-component repo → compact index `README.md` + topic pages in `docs/`.
3. **Draft using the template below**, omitting sections that do not apply.
4. **Run the pre-finish checklist** before finalizing.

## README template

Adapt section names to the project; omit anything that does not apply.

```markdown
# Project name

[![version](https://img.shields.io/badge/version-1.0.0-blue)](https://example.com)
[![license](https://img.shields.io/badge/license-MIT-lightgrey)](LICENSE)

One or two sentences stating what the project is and what it does.

> [!NOTE]
> Optional single high-level scope note or caveat.

## Summary

<!-- Visually explains what the repo is, it depends of the type of repo it is, examples: -->
<!-- Multi-component repo: index table linking to docs/<topic>.md. -->
<!-- Multi-container / sync / adapter setup: inline Mermaid diagram or SVG/PNG. -->
<!-- Single tool: short checklist or compact table of features/stack. -->
<!-- App: screenshot or short video showcasing a cool feature. -->

![Short alt text describing the UI or architecture](assets/screenshot-or-diagram.png)

*Optional one-line caption.*

## Getting started

### 1. First step

Short explanation followed by the concrete command or config snippet.

> [!NOTE]
> Optional single closing alert for this step.

### 2. Second step

Short explanation followed by the concrete command or config snippet.

<details>
<summary>Alternative method</summary>

Optional secondary path (e.g., manual build instead of Nix).

</details>

### 3. Third step

Short explanation followed by the concrete command or usage trigger.

> [!TIP]
> Optional single closing tip.

## Usage / Configuration

<!-- Compact tables for commands, settings, modes, or endpoints. -->

## Limitations / Maintenance

<!-- Only what a user or operator needs; use a table or short subsections instead of multi-line bullets. -->

## Terminology

<!-- Optional short definitions for domain-specific terms. -->
```

## Reference examples

Use these repositories as calibration anchors when writing or reviewing a README:

| Repository | Rating | Emulate | Avoid / Improve |
| --- | --- | --- | --- |
| [hermes-agent-sync](https://github.com/capsudo/hermes-agent-sync) | 4.5/5 | Repeatable `### 1.`–`### 3.` rhythm, compact scenario tables, one closing alert per section, short Terminology | Missing an architecture/sync diagram |
| [pi-phone-acp](https://github.com/capsudo/pi-phone-acp) | 4.5/5 | Clickable shields.io badges at top, inline hover tooltip in intro, Mermaid architecture diagram, superscript footnotes, clean env-var table | Behavior section has nested multi-line bullets |
| [vps-setup](https://github.com/capsudo/vps-setup) | 4/5 | High-level Setup summary with inline links, parallel Manual/API subsections, `<sup>&#42;</sup>` footnotes, quoted side notes | Maintenance section uses dense multi-line bullets instead of a table or subsections |
| [nax-extension-manager](https://github.com/monobash/nax-extension-manager) | 4/5 | Concise 63-line scope, screenshot with caption near the top, one-line Quick start commands | Title differs from repository name |
| [vsc-codesync](https://github.com/capsudo/vsc-codesync) | 4/5 | Clean baseline for a small extension: checklist, ASCII folder tree, compact Badges table | Basic; no visual screenshot |
| [nax-settings](https://github.com/monobash/nax-settings) | 3.5/5 | `<details>` for alternative build/import paths (with/without Nix), clear quoted side notes | UI app without a screenshot; long prose inside `<details>` and Limitations |
| [nix-config](https://github.com/capsudo/nix-config) | 3.5/5 | Grouped table headers (`**Core libs**`), links to `docs/` subpages | Overloaded (~640 lines, 17 `<details>` blocks) instead of moving inventories to `docs/`; no images |
| [toolbelt](https://github.com/capsudo/toolbelt) + [worker.md](https://github.com/capsudo/toolbelt/blob/master/docs/worker.md) | 3/5 (WIP) | Root `README.md` as an index table linking to `docs/` subpages; clickable diagram + grouped tables in `worker.md` | Work in progress |

## Pre-finish checklist

- [ ] Intro states what the project is and what it does (`rules/readme-intro.md`), with optional clickable shields.io badges above it.
- [ ] First section is visual: screenshot/video for UI apps, Mermaid/SVG diagram for multi-component or sync systems, or an index table for multi-module repos.
- [ ] No questions in section headings or table column headers (`rules/no-questions-in-section-headings.md`).
- [ ] Sibling subsections have comparable weight and a repeatable layout; no consecutive GitHub alerts.
- [ ] No multi-line bullet walls (converted to tables or short paragraphs) and no constant table columns.
- [ ] Heavy reference inventories and standard root docs (`DEVELOPMENT.md`, `CHANGELOG.md`, `SECURITY.md`, `TESTS.md`, etc.) are moved out and linked rather than stuffed into the README or `<details>` blocks.
