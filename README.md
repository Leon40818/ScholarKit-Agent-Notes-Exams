# Scholarkit: Agent使用的基于网页实现的笔记与习题制作模板与技能

> **Reusable React + Vite + Tailwind v4 web-based course-notes (`笔记制作` / `课件笔记`), active-recall, FSRS spaced-repetition & interactive mock-exam (`习题制作` / `模拟考卷` / `刷题`) template — bundled with portable AI Agent Skills (`lecture-notes-making` & `course-exam-making`).**

[![CI](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Vite 8](https://img.shields.io/badge/Vite-8-646cff)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6)

**English** | [简体中文](README.zh-CN.md)

---

**ScholarKit**（*Scholarkit: Agent使用的基于网页实现的笔记与习题制作模板与技能*）is an open-source, web-based **bilingual study notes (`双语学习笔记` / `课件笔记`)** and **interactive mock-exam (`模拟卷` / `模拟考卷` / `刷题`)** template & **AI Agent Skills** suite built for **lecture-notes** and **mock-exam** workflows powered by **KaTeX**, **Shiki**, **Mermaid**, and **FSRS**.

It compiles clean semantic Markdown (`modules/*.md`) and Zod-validated Exam YAML (`exams/*.yaml`) into two zero-CDN artifacts:

1. **Studio Site (`dist/studio/`)** — a full static multi-course web app ready for local preview or static hosting (GitHub Pages / Cloudflare Pages).
2. **Portable Single-File HTML (`dist/portable/portable.html`)** — a self-contained offline HTML handbook or standalone exam file that opens directly via `file://` with zero external network requests.

Alongside the core engine and sample course (`courses/database-systems`), this repository ships two cross-platform **AI agent skills** under [`skills/`](skills/) so coding agents (Codex, Claude Code, Antigravity, etc.) can turn lecture slides and study materials into validated ScholarKit courses and university-grade mock exams automatically.

## Key Features

### 1. Bilingual Active-Recall Study Workbench
- **Zero-Runtime Build-Time Pre-Rendering**: `unified` + `katex@0.19` + `shiki` + `beautiful-mermaid` pre-render math formulas, dual-theme syntax-highlighted code blocks, and vector diagrams at build time; local images (`.png`/`.jpg`/`.webp`/`.gif`/`.svg`) are automatically base64-inlined for offline portability.
- **4-State Bilingual Lens & Decoupled Reading Modes**: Independently combine **Study / Cram**, **Global Cloze Recall (`Alt+C`)** (`==answer::hint==`), **Language Lens** (`English` / `EN+ZH` / `Split` / `Chinese`), and **Mastery Filtering**. Concept cards render item-aligned side-by-side split rows, while `::::bilingual` section bridges stack cleanly top-to-bottom.
- **Non-Blocking Resizable Split Zoom Inspector (`对照放大`)**: Click any figure or Mermaid diagram in lecture notes or exams to dock a zoomable (`25%–400%`), draggable viewport in **Top Split**, **Left Split**, or **Fullscreen** mode with a draggable resize handle—inspect fine details while scrolling notes or answering exam questions live.
- **Structured Pedagogical Blocks**: Step-by-step faded worked examples (`:::example{fade="true"}`), neighbor comparison matrices (`:::compare` with `[!]` key-difference filter), semantic callouts (`:::pitfall`, `:::condition`, `:::intuition`, `:::proof`, `:::note`), term hovercards (`:term[...]{id="..."}`), a slide-over non-disruptive Context Drawer, and an interactive Prerequisite DAG Graph.
- **OKLCH Dual Themes (Zero FOUC)**: Paper-ink Light and Slate Dark themes defined with OKLCH tokens, dual font stacks, and synchronous `<head>` theme initialization.

### 2. Paper-Style Mock Exam Workbench & Spaced Repetition
- **Unified Single-Column Exam Flow (`layout: above` default)**: All question media (`image`, `mermaid`, `code`) render cleanly full-width above the question stem (backward-compatible with legacy `layout: side`) and expand on demand into the non-blocking split zoom inspector without interrupting keyboard answering.
- **8 Question Types**: `single_choice`, `multi_choice`, `true_false`, `roman_combo`, `fill_blank` (single-blank or multi-blank `blanks[]` with per-blank partial credit), `code_trace`, `short_answer`, and `composite` (multi-part big questions mixing auto-graded blanks and rubric-graded sub-parts).
- **Practice & Timed Exam Modes**: Instant per-option Chinese distractor rationales in Practice mode, gentle countdown & post-exam multi-dimensional diagnostics in Exam mode, auto-saved in-progress drafts with one-click resume, right-click option strikethrough, 3-level confidence tagging (`sure` / `unsure` / `guess`), bilingual checklist rubrics, and full keyboard navigation (`1–4` / `A–D`, `J/K`, `F`, `?`).
- **FSRS Spaced Repetition & Offline Search**: Built-in `ts-fsrs` flashcard workbench (filterable by module, weak topics, and card type), Error & Low-Confidence Notebook, interleaved practice, offline bilingual `Cmd+K` faceted search (`MiniSearch` + `Intl.Segmenter`), and dual **Dexie IndexedDB + `localStorage`** persistence with JSON & Chromium File System Access API backup.

### 3. Bundled AI Agent Skills
- [`skills/lecture-notes-making/`](skills/lecture-notes-making/SKILL.md): Converts lecture slides and course notes into ScholarKit Schema v1.0 bilingual handbooks (`course.yaml` + `modules/*.md`), validates them with `course_tools.py check`, and builds Studio + single-file portable HTML. Includes an optional `prepare_lecture.py` OCR bridge when paired with a sibling `pdf-image-reader` skill.
- [`skills/course-exam-making/`](skills/course-exam-making/SKILL.md): Designs university-style mock exams (`exams/*.yaml`) with separate anti-spoiler blueprints, zero-strawman distractors, bilingual rubrics, and standalone offline exam HTML (`exam_tools.py build`).
- **Zero-Config Portable Auto-Discovery**: Both Python CLIs automatically locate the ScholarKit engine in order: `--engine-root` -> `SCHOLARKIT_ROOT` -> auto-detected monorepo root -> current working directory.

## Quick Start

### Prerequisites
- **Node.js** `>= 22` (works with Node 22/25)
- **pnpm** `10+`
- **Python** `3.10+` (for running the bundled AI skill CLIs and unit tests)

### Install, Check, Develop & Build

```bash
# 1. Clone the repository
git clone https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams.git
cd ScholarKit-Agent-Notes-Exams

# 2. Install dependencies
pnpm install --frozen-lockfile

# 3. Validate all courses, Markdown directives, concept links, and exam rubrics
pnpm run check

# 4. Start the local live development studio (http://localhost:5173)
pnpm run dev

# 5. Typecheck and build both Studio (dist/studio/) and Portable (dist/portable/portable.html)
pnpm run typecheck
pnpm run build
```

### Targeted Single-Module or Single-Exam Export

```bash
# Export a single module as a standalone offline HTML file
pnpm exec tsx packages/compiler/index.ts portable --target module:mod-01-transactions
pnpm exec vite build --config vite.portable.config.ts

# Export a single mock exam (with linked knowledge cards bundled for the context drawer)
pnpm exec tsx packages/compiler/index.ts portable --target exam:midterm-practice
pnpm exec vite build --config vite.portable.config.ts
```

## Using the Bundled AI Agent Skills

### Option A: Run Directly Inside This Repository (Zero Configuration)

When running inside a cloned `ScholarKit-Agent-Notes-Exams` repository (after `pnpm install`), the skill CLIs auto-detect the engine root with no extra flags:

```bash
# Validate the built-in sample course & exam
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/database-systems
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/database-systems --exam-id midterm-practice

# Initialize and build a new external course workspace
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py init \
  --course-dir ./my-course/outputs \
  --id algorithms \
  --title-en "Algorithms" \
  --title-zh "算法设计与分析" \
  --code CS2040

python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py build --course-dir ./my-course/outputs
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py build --course-dir ./my-course/outputs --exam-id midterm-01
```

*(On Windows PowerShell, replace `python3` with `python` if `python3` is not mapped on your PATH.)*

### Option B: Install into Your Agent's Skills Directory

Copy or symlink both folders from `skills/` into your agent's skill discovery path (for example `~/.codex/skills/`, `~/.claude/skills/`, or `<workspace>/.agents/skills/`), keeping `lecture-notes-making` and `course-exam-making` as **sibling directories**, then point `SCHOLARKIT_ROOT` to your local `ScholarKit-Agent-Notes-Exams` clone:

```bash
# macOS / Linux
export SCHOLARKIT_ROOT="/path/to/ScholarKit-Agent-Notes-Exams"

# Windows PowerShell
$env:SCHOLARKIT_ROOT = "C:\path\to\ScholarKit-Agent-Notes-Exams"
```

You can also pass `--engine-root /path/to/ScholarKit-Agent-Notes-Exams` per command.

## Architecture & Repository Layout

```text
ScholarKit-Agent-Notes-Exams/
├── .github/workflows/ci.yml      # GitHub Actions CI (`verify`: Node/pnpm + Python unittest)
├── courses/
│   └── database-systems/         # Built-in synthetic bilingual sample course + 9-question exam
├── docs/
│   └── authoring-guide.md        # ScholarKit Schema v1.0 Markdown & Exam YAML syntax guide
├── packages/
│   ├── schema/                   # Zod schemas & compiled TypeScript contracts
│   └── compiler/                 # unified AST parser, KaTeX/Shiki/Mermaid pre-renderer & workspace CLI
├── src/
│   ├── components/
│   │   ├── exam/                 # Paper-style single-column exam workbench, grading & diagnostics
│   │   ├── retention/            # Dashboard, ts-fsrs flashcards & error notebook
│   │   ├── shell/                # AppShell, Cmd+K palette & slide-over ContextDrawer
│   │   ├── study/                # KnowledgeCard, MediaInspector (split zoom), Diagram/Image viewports, DAG
│   │   └── ui/                   # Radix / shadcn primitives
│   ├── engine/                   # Dexie IndexedDB, FSRS scheduler, MiniSearch, File System sync & state
│   ├── entries/                  # Dual Studio & Portable entry points
│   └── styles/                   # Tailwind v4 OKLCH tokens & print styles
└── skills/
    ├── lecture-notes-making/     # Bilingual course handbook AI skill + CLI + tests
    └── course-exam-making/       # University mock exam AI skill + CLI + tests
```

| Directory | Responsibility |
| :--- | :--- |
| [`packages/schema`](packages/schema/index.ts) | Authoritative Zod schemas for `course.yaml`, module frontmatter, 8 exam question types, rubrics, and compiled runtime bundles |
| [`packages/compiler`](packages/compiler/index.ts) | Single-source Markdown/YAML compiler, cloze/term extractor, static math/code/diagram/image bundler, and cross-workspace CLI (`workspace-cli.ts`) |
| [`src/components/study`](src/components/study/MediaInspector.tsx) | Bilingual reading views, active-recall clozes, split zoom inspector, comparison matrices, worked examples, and prerequisite DAG |
| [`src/components/exam`](src/components/exam/QuestionCard.tsx) | Full-width exam workbench, partial-credit blanks, composite sub-parts, rubric grading, and post-exam analytics |
| [`src/engine`](src/engine/study-context.tsx) | Persistent study state (Dexie v2 + `localStorage`), `ts-fsrs` scheduling, bilingual MiniSearch, and local JSON/disk sync |
| [`docs/authoring-guide.md`](docs/authoring-guide.md) | Complete Schema v1.0 authoring reference for humans and AI agents |
| [`skills/`](skills/) | Portable `lecture-notes-making` and `course-exam-making` agent skills with cross-platform CLIs and unittest suites |

## Verification & CI

Every push and pull request to `main` runs the [`verify`](.github/workflows/ci.yml) workflow on `ubuntu-latest`:

```bash
pnpm install --frozen-lockfile
pnpm run check
pnpm run typecheck
pnpm run build
python3 -B -X utf8 -m unittest discover -s skills/lecture-notes-making/tests -v
python3 -B -X utf8 -m unittest discover -s skills/course-exam-making/tests -v
```

## License

Licensed under the [MIT License](LICENSE). Copyright (c) 2026 Leon40818.
