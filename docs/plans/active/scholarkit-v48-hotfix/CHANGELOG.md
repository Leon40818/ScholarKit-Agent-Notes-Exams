# Changelog — ScholarKit v4.8.1 全站体验精修、单题抽屉、挖空与图谱重构修复计划

## v1.0.0 (2026-12-31)

- Initialized modular versioned plan directory with structured `TASKS.json` completion ledger (0 task(s)).

## v1.0.1 (2027-01-01)

- Completed 4-way full-repo audit strictly inside `D:\software\Antigravity\workspaces\scholarkit-v4.8-hotfix` against `docs/component-gallery-and-business-dictionary.md` (v1.6).
- Authored modular specifications `specs/01`–`specs/05` covering all 12 user-reported issues plus cross-site identical/similar bugs (legacy note migration gap, global badge count parity, C3 duplicate `<Palette>` entries, modal close-button overlap, masked cloze truncation, cross-site single-question drawer unification, `TopCenterFilterPopover` left-sidebar offset, `ErrorNotebook` dual filter bars, and full graph dual-mode parity).
- Registered 10 wave-ordered verifiable tasks (`H1`–`H10`) in `TASKS.json` and passed `plan_ctl.py check` with 0 issues / 0 broken links.

## v1.1.0 (2027-01-01)

- Incorporated 4 additional UX/architecture feedback areas (#13–#16) after read-only deep audit:
  - Added `specs/06-review-settings-and-global-page-info.md` (rename Deck Options -> Review Settings, `<UnderlineTabs>` + zero nested rounded boxes, beginner guidance + formula sandbox preview + `quickNextRating`, unified `<PageInfoButton>` across 8 views/dialogs).
  - Added `specs/07-flashcard-unified-horizontal-immersive.md` (unified single horizontal card fusing right action rail, setup -> immersive study stages with drawer/modal filter & settings, same/adjacent-column More menu & remove duplicate Flag, click-to-flip back on back face, horizontal swipe & `J`/`K`/`←`/`→` prev/next with 5-step auto-clear backtrack & configurable auto-Good next).
  - Added `specs/08-command-palette-and-topbar-redesign.md` (CommandPalette collapsible `<FilterSection>` filters + promoted & searchable Quick Actions, AppShell topbar semantic grouping + zero-shift fixed-width Cloze toggle + unified utility heights, plus cross-site fixes in `CollectionsView` & `ExportCenterDialog`).
- Expanded `TASKS.json` to 13 tasks (`H1`–`H13`) across Waves 1–6 and verified via `plan_ctl.py check`.

## v1.2.0 (2027-01-01)

- Redesigned topbar right-side button ordering in `specs/08` based on modern Web spatial-mapping & semantic-clustering conventions (`[Search] | [🌐 🌙 🎨 ⌨] | [📌 ⤢ 📑] [✨ AI Tutor]`) and incorporated full-repo cross-site audit findings (19 wild `bg-surface-subtle p-0.5` sliders, nested rounded `<fieldset>` & modal boxes, orphan `learningStepsMinutes` / `onOpenDeckSettings` pre-audit).
- Added Phase B engineering governance roadmap (Waves 7–9, tasks `G1`–`G4`):
  - `specs/09-component-anatomy-consistency-and-storybook.md` (Full page-by-page + Tailwind reverse-style component anatomy audit, cross-page divergence elimination, interactive Vite 8 Component & Page Storybook).
  - `specs/10-bidirectional-feature-ui-dictionary.md` (Atomic page-by-page `feature-ui-registry.json` + `feature-ui-dictionary.md` + Gallery v2.0 + forward/backward orphan audit).
  - `specs/11-acceptance-handbook-and-ci-gates.md` (Phase development acceptance handbook & checklist, `audit:ui` & `audit:feature-map` scripts, strengthened governance/regression tests, and `.github/workflows/ci.yml` gates).
- Expanded `TASKS.json` to 17 tasks (`H1`–`H13`, `G1`–`G4`) across Waves 1–9 and passed `plan_ctl.py check` cleanly.

## v1.3.0 (2027-01-01)

- Completed all 9 execution waves (`H1`–`H13`, `G1`–`G4`, 17/17 tasks) strictly inside isolated V4.8 hotfix worktree `D:\software\Antigravity\workspaces\scholarkit-v4.8-hotfix` (branch `fix/v4.8-bugfix`, zero interference with main Desktop v5.0 workspace).
- Phase A (Waves 1–6): Fixed all 16 user-reported UI/UX & functional bugs plus cross-site parity fixes (3-row relation collapse, paper-ink CSS bubble, legacy note migration & unified counts, body-first annotations & zero duplicate `<Palette>`, 1-char selection cloze removal & click toggle, auto-growing masked pills & Cloze Studio Undo/Redo, custom-first Cloze Manager spotlight, unified `ContextDrawer` single-question preview & restored historical report buttons, Carrier B inline filters across Flashcards/Collections/Errors/Graph, renamed & refactored Review Settings + `<PageInfoButton>` across 8 views, unified horizontal immersive flashcards with 5-step auto-clear backtrack, redesigned CommandPalette & Topbar golden order, single-entry dual knowledge graphs with neighborhood blank-click NO-OP, resizable sidebars with `>= 520px` main-column guard & collapsible grouped TOC).
- Phase B (Waves 7–9): Completed full-repo UI consistency audit (`ui-consistency-audit.md`), converged all 13 remaining wild sliders into `<SegmentedControl>` / `<MasteryRatingStrip>` / `<LocalLangOverrideControl>` (0 business-component exemptions), shipped native Vite 8 interactive Component & Page Storybook (`storybook.html` + `src/storybook/StorybookApp.tsx`), authored atomic bidirectional Feature <-> UI dictionary (`feature-ui-registry.json`, `feature-ui-dictionary.md`, `feature-ui-orphan-report.md`, Gallery `v2.0`) with 0 unresolved orphans, and embedded `audit:ui`, `audit:feature-map`, `build:storybook`, and `build:demo` into `.github/workflows/ci.yml` & `development-acceptance-handbook.md`.
- Passed full `pnpm run verify:release` (`rc=0`, `check` 0 warnings, `tsc` 0 errors, `audit:ui` 126 files / 0 violations, `audit:feature-map` 10 page groups / 39 entries / 52 shortcuts / 10 FSRS settings / 71 `.sk-*` classes / 0 violations, `205/205` unit tests, Studio + Portable + Edge/Offline Demo + Storybook builds all green).
