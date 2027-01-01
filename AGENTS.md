<!-- doc-governance: role=standalone -->
# Agent Instructions (ScholarKit)

Scope: Portable open-source React course-notes, active-recall, and mock-exam component system plus bundled AI agent skills (`skills/lecture-notes-making/` and `skills/course-exam-making/`). Live capabilities, quick start, and architecture live in [README.md](README.md) ([简体中文](README.zh-CN.md)).

## Permissions & Boundaries

- **Editable Sources**: Edit source code and docs under `packages/`, `src/`, `courses/`, `docs/`, and `skills/`. Never hand-edit generated artifacts in `src/generated/` or `dist/`; regenerate them via the compiler scripts.
- **Commands & Git**: Local `pnpm` compile/check/typecheck/build commands and Python `unittest` suites are permitted. Ask before destructive deletes or pushing to any remote repository.
- **Authority Fence**: Live code, `packages/schema/index.ts`, `package.json`, `docs/authoring-guide.md`, and `skills/*/SKILL.md` are authoritative.

## Durable Invariants & Preferences

- **Single-Source Content Pipeline**: Course Markdown (`courses/*/modules/*.md`) and Exam YAML (`courses/*/exams/*.yaml`) are the sole authoring sources; keep KaTeX, Shiki, `beautiful-mermaid`, and local images pre-rendered/inlined at build time with zero external CDN requests in `dist/portable/portable.html`.
- **Unified Single-Column Exam Flow & Split Zoom Inspector**: Exam media materials default to `layout: above` (full-width above the stem, remaining backward-compatible with legacy `layout: side`) and open in the non-blocking resizable split zoom inspector (`MediaInspector.tsx`: Top / Left / Fullscreen) so students can pan/zoom figures while scrolling and answering live.
- **Cloze & Term Safety**: Keep sibling-aware cloze parsing (`==answer::hint==`) intact so inline code/math inside clozes never leaks raw markers; use `<details>` or `hidden="until-found"` with `beforematch` sync for collapsible translations so browser `Ctrl+F` works.
- **Single-Entry, Cross-Page Macro Consistency, Row/Column Alignment & Spatial Clustering (Contract C11)**: Every page/view may expose at most ONE active entry per action group (e.g., one Review Settings trigger, one inline filter bar, one Palette legend, one PageInfoButton); equivalent actions across pages must share identical primitive families (`PageInfoButton`, `InlineCollapsibleFilterBar`, `UnifiedSelect`, `SegmentedControl`, `ContextDrawer`, `RadialMasteryRing`); controls on the same row or column must share uniform height, border cadence, and embedded icon placement (never float `<ArrowUpDown>` outside `<UnifiedSelect>` — use `leadingIcon`; never mix `size="xs"` with `size="sm"` buttons in one toolbar row); co-locate related actions by semantic role and keep spatial slots non-colliding (e.g., flashcard Slot 1 Identity / Slot 2 Personal Flag+Star / Slot 3 Content / Slot 4 Health+Play); never embed scrollable card faces inside outer scroll modals without `scrollMode="flow"`; strictly use 100% 1.75px linear SVG/Lucide icons and reserve `<Flame>` exclusively for positive streak semantics (never leech/weak/time-sink). Enforced by `pnpm run verify:governance` (`audit:ui` Rules 1–14 & `audit:feature-map` Checks 1–8).
- **Theme Specificity**: Define dark tokens under `:root.dark` (not `.dark` alone) and keep the synchronous `<head>` theme script in `index.html` and `portable.html` to prevent FOUC.
- **Cross-Platform Skill Portability**: Keep `skills/*/scripts/*.py` and `skills/*/tests/test_*.py` 100% free of hardcoded host paths; resolve the ScholarKit engine in order: `--engine-root` -> `SCHOLARKIT_ROOT` -> auto-detected monorepo root -> current working directory.

## Context Pointers (On-Demand Disclosure)

| Branch / Task | Target | Load Condition |
| :--- | :--- | :--- |
| Overview, quick start, skill install, directory map | [README.md](README.md) | Orienting or checking implemented scope and commands |
| Course Markdown & Exam YAML Schema v1.0 syntax | [docs/authoring-guide.md](docs/authoring-guide.md) | Authoring courses/exams or updating schema docs |
| Visual psychology, data viz & post-CI UX audit (9 chapters + 14 gates) | [docs/visual-design-psychology-guidelines.md](docs/visual-design-psychology-guidelines.md) | Designing/auditing UI hierarchy, KPIs, modals, rails, or running post-CI visual review |
| Lecture-notes AI skill contract & CLI | [skills/lecture-notes-making/SKILL.md](skills/lecture-notes-making/SKILL.md) | Maintaining or invoking the lecture-notes skill |
| Course-exam AI skill contract & CLI | [skills/course-exam-making/SKILL.md](skills/course-exam-making/SKILL.md) | Maintaining or invoking the course-exam skill |

## Non-Obvious Gotchas & Minimal Verification

- **TypeScript 7 (`tsc`)**: Do not re-add `"baseUrl"` to `tsconfig.json` (removed in TS 7; `paths` resolve relative to `tsconfig.json`).
- **Portable KaTeX Fonts**: Keep `import 'katex/dist/katex.min.css'` in TS entries (not `@import` inside `tokens.css`) so `vite.portable.config.ts` strips legacy `.woff`/`.ttf` fallbacks and keeps only `.woff2`.
- **Minimal Verification**:
  ```bash
  pnpm run check
  pnpm run typecheck
  pnpm run build
  python3 -B -X utf8 -m unittest discover -s skills/lecture-notes-making/tests -v
  python3 -B -X utf8 -m unittest discover -s skills/course-exam-making/tests -v
  ```
