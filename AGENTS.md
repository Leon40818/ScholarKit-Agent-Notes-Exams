<!-- doc-governance: role=standalone -->
# Agent Instructions (ScholarKit)

Scope: Portable open-source React course-notes, active-recall, and mock-exam component system plus bundled AI agent skills (`skills/lecture-notes-making/` and `skills/course-exam-making/`). Live capabilities, quick start, and document routing live in [README.md](README.md) ([简体中文](README.zh-CN.md)).

## Permissions & Boundaries

- **Editable Sources**: Edit source code and docs under `packages/`, `src/`, `courses/`, `docs/`, and `skills/`. Never hand-edit generated artifacts in `src/generated/` or `dist/`; regenerate them via the compiler scripts.
- **Commands & Git**: Local `pnpm` compile/check/typecheck/test/build commands and Python `unittest` suites are permitted. Ask before destructive deletes or pushing to any remote repository.
- **Authority Fence**: Live code, `packages/schema/index.ts`, `package.json`, and active docs routed in [README.md](README.md) are authoritative. Treat `proposals/`, `changes/`, `drafts/`, `templates/`, `archive/`, and `deprecated/` as non-authoritative unless explicitly tasked.

## Durable Invariants & Preferences

- **Single-Source Content Pipeline & Cloze Safety**: Course Markdown (`courses/*/modules/*.md`) and Exam YAML (`courses/*/exams/*.yaml`) are the sole authoring sources (KaTeX, Shiki, `beautiful-mermaid`, and local images pre-rendered/inlined at build time; zero external CDN in `dist/portable/portable.html`). Preserve sibling-aware cloze parsing (`==answer::hint==`) and `Ctrl+F`-compatible collapsible translations.
- **Unified Single-Column Exam Flow & Split Zoom Inspector**: Exam media defaults to `layout: above` and opens in the non-blocking resizable `MediaInspector` (Top / Left / Fullscreen) while answering live.
- **Contracts C1–C13, Single-Entry Consistency & Visual Hierarchy (`V1–V17`)**: Enforce at most one active entry per `actionGroup` per page/phase, mandated shared primitives (`PageInfoButton`, `InlineCollapsibleFilterBar`, `UnifiedSelect` with `leadingIcon`, `SegmentedControl`, `UnderlineTabs`, `FilterCheckbox`, `LinearSwitch`, `WriteOnlySecretInput`, `PageSheet`, `UnifiedDateTimePicker`, `ContextDrawer`, `RadialMasteryRing`), 4-tier optical-centered modals (`MODAL_SIZE_CLASSES` + `--sk-left-sidebar-offset`), `scrollMode="flow"` inside scroll modals, and 1.75px linear icons (`<Flame>` positive streak only). Enforced by `pnpm run verify:governance` (`audit:ui` Rules 1–21 & `audit:feature-map` Checks 1–8).
- **Theme Specificity & Skill Portability**: Define dark tokens under `:root.dark` (never `.dark` alone) with synchronous `<head>` init (`public/theme-init.js`). Keep `skills/*/scripts/*.py` free of host-specific paths (`--engine-root` -> `SCHOLARKIT_ROOT` -> monorepo root -> cwd).

## Context Pointers (On-Demand Disclosure)

| Branch / Task | Target | Load Condition |
| :--- | :--- | :--- |
| Overview, quick start, skill install, document routing | [README.md](README.md) | Orienting or checking implemented scope and commands |
| Pre-change checks, primitive decision tree & CI gates | [docs/development-acceptance-handbook.md](docs/development-acceptance-handbook.md) | Adding or modifying UI components, pages, or modals |
| Visual psychology, form clustering & `V1–V17` UX gates | [docs/visual-design-psychology-guidelines.md](docs/visual-design-psychology-guidelines.md) | Designing UI hierarchy, flashcard tags, KPIs, or graphs |
| Course Markdown & Exam YAML Schema v1.0 syntax | [docs/authoring-guide.md](docs/authoring-guide.md) | Authoring courses/exams or updating AI note/exam skills |

## Non-Obvious Gotchas & Minimal Verification

- **TypeScript 7 (`tsc`)**: Do not re-add `"baseUrl"` to `tsconfig.json` (removed in TS 7; `paths` resolve relative to `tsconfig.json`).
- **Portable KaTeX Fonts**: Keep `import 'katex/dist/katex.min.css'` in TS entries (not `@import` inside `tokens.css`) so `vite.portable.config.ts` keeps only `.woff2`.
- **Minimal Verification**: `pnpm run verify:release` + `python -B -X utf8 -m unittest discover -s skills/lecture-notes-making/tests -v` + `python -B -X utf8 -m unittest discover -s skills/course-exam-making/tests -v`.
