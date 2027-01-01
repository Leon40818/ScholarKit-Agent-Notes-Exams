# Spec 05: Governance CI Rules, Comprehensive Tests, Gallery/Dictionary Sync, Dual QA & Release Deployment

- **Version**: `v1.0.0`
- **Owner Track (Swarm)**: `track-e-governance-tests-and-docs` (plus `challenger-v488` & `helium-v488` post-merge QA)
- **Owned Files**:
  - `scripts/audit-ui-consistency.mjs` (add Rules 19 & 20)
  - `tests/v35-v488-visual-rail-modal-masonry.test.ts` (NEW focused test suite covering all 8 v4.8.8 contracts)
  - `src/storybook/StorybookApp.tsx` (update Storybook with v4.8.8 showcases: Scale Break Countdown, Weighted Masonry, Multi-Style Sticky Rail, 4-Tier Modal Sizing)
  - `docs/component-gallery.md` (bump to `v2.7` documenting `MODAL_SIZE_CLASSES`, borderless `InlineCollapsibleFilterBar`, multi-style sticky action rail, Scale Break hero countdown)
  - `docs/feature-dictionary.md` (bump to `v2.7.0` documenting weighted masonry seeds, 7 rail layout styles, 4-tier modal system, and visual-psychology guideline gate)
  - `docs/development-acceptance-handbook.md` (add Contract C13: Unified 4-Tier Modal Width & Optical Centering + Post-CI Visual & Cognitive Review Gate)

## 1. New CI Governance Rules (`scripts/audit-ui-consistency.mjs`)

- **Rule 19 — No Hardcoded Narrow Width Lock on Immersive Flashcard Hero**:
  - Verify `src/components/retention/flashcards/VerticalFeedStage.tsx` does NOT contain `max-w-[780px]` (must bind to `--sk-flashcard-card-max-width`).
- **Rule 20 — Unified 4-Tier Modal Width & Workspace Centering Contract**:
  - Verify `src/components/ui/dialog.tsx` exports `MODAL_SIZE_CLASSES` (`narrow`, `standard`, `wide`, `wider`) and applies `var(--sk-left-sidebar-offset` for workspace optical centering.
  - Verify `DeckSettingsDialog.tsx` does NOT revert to `max-w-2xl` or viewport-only `fixed inset-0 flex items-center` centering without `--sk-left-sidebar-offset`.
  - Verify `InlineCollapsibleFilterBar` (`surface="flat"`) does NOT re-introduce collapsed `border-y` double hairlines.

## 2. Automated Verification Test Suite (`tests/v35-v488-visual-rail-modal-masonry.test.ts`)

Write thorough deterministic Vitest unit/contract tests verifying:
1. **Weighted Per-Card Masonry (`computeWeightedMasonryProfile`)**:
   - Determinism check;
   - Telemetry monotonicity: `S-tier + high lapses + low mastery` > `B-tier moderate` > `D-tier mastered` in `weightScore`, `backMaxHeightRem`, and `cardMinHeightRem`;
   - Cross-column organic stagger for identical telemetry cards;
   - Front-only mode retains differentiated heights (no grid collapse).
2. **4-Tier Immersive Width Tokens (`CONTENT_WIDTH_PRESETS`)**:
   - `narrow < standard < wide < full` progression for `--sk-flashcard-card-max-width` and `--sk-flashcard-stage-max-width`;
   - `VerticalFeedStage.tsx` binds to `--sk-flashcard-card-max-width` with zero `max-w-[780px]`.
3. **Action Rail Multi-Style Schema & Legacy Migration**:
   - `normalizeFlashcardActionRailConfig` properly preserves all 4 vertical styles (`circle-single`, `circle-double`, `circle-staggered`, `compact-rect`) and 3 horizontal styles (`rect-ribbon`, `rect-double`, `icon-strip`), and safely migrates legacy configs.
   - Structural checks: horizontal mode renders rectangular buttons + sticky top/bottom integration; vertical double-column modes contain zero `border-l` / `border-t` hairlines; DnD outrigger drop rail extends beyond row edges (`-left-4 -right-4`).
4. **4-Tier Modal Width & Optical Centering Contract**:
   - `MODAL_SIZE_CLASSES` exposes `narrow`, `standard`, `wide`, `wider`, `fullscreen`;
   - All 6 Settings modals (`DeckSettingsDialog`, `AppearanceDialog`, `AiSettingsDialog`, `AiPromptManagerDialog`, `ExportCenterDialog`, `ShortcutHelpDialog`) align to `wide`.
5. **Visual Psychology Design Artifacts, Scale Break & 全站 Data Display Contracts**:
   - `docs/visual-design-psychology-guidelines.md` contains all 9 core chapters (including Cleveland/McGill + Tufte + Swiss Typography, BJ Fogg + Zeigarnik + Self-Efficacy + Peak-End Rule, 8-Page Mission Matrix, and 14-item Post-CI checklist);
   - `ExamUrgencyHeroPanel.tsx` applies asymmetric scale break (`primaryNum` larger than `secondaryNum`);
   - `InlineCollapsibleFilterBar` removes collapsed `border-y` double hairlines on `surface="flat"`;
   - `ExamDiagnosticWorkspace.tsx` renders oversized semantic Exam Score anchor + `exam-report-peak-highlight` + `exam-report-closing-action`;
   - `AnalyticsDashboard.tsx` & `MasteryDashboard.tsx` enforce Swiss Number-Unit separation & asymmetric focal KPI hierarchy.

## 3. Swarm Dual Adversarial Acceptance & Release Gate

1. **Functional & Performance Challenger (`challenger-v488`)**:
   - Inspects integrated branch (`fix/v4.8-bugfix`) across edge cases: long flashcard scroll behavior in `top` & `bottom` sticky docks, small-screen overflow under `wide`/`wider` modals, sidebar collapse/resize centering sync, DnD keyboard/pointer boundary cases, legacy storage migration, zero-attempt/cold-start states on upgraded Dashboard/Analytics/Exam Report KPIs, and full `pnpm run verify:release`.
2. **Visual & Aesthetic Reviewer (`helium-v488`, `Gemini Helium High`)**:
   - Launches local Vite dev/preview server in Playwright/browser, captures live screenshots across Light & Dark themes for:
     1. Course Overview (Scale Break Countdown + Unified Asymmetric KPI Strip);
     2. Analytics Dashboard (Swiss Number-Unit KPIs + Target Comparator + Longitudinal Growth);
     3. Exam Diagnostic Report (Scale Break Score Hero + Peak Highlight + End Closing Action Strip);
     4. Flashcard Setup (zero redundant implied-edge hairlines);
     5. Immersive Flashcards in `wide` / `full` display width + Horizontal `top` sticky ribbon + Horizontal `bottom` sticky dock + Vertical `circle-staggered` hairline-free rail;
     6. Review Settings Modal (`wide` tier + optical centering + DnD outrigger indicator);
     7. Masonry Skim View (weighted height variance in both dual-side and front-only modes).
   - Scores explicitly against all **14 Post-CI Visual, Data & Cognitive Review Checklist gates** in `docs/visual-design-psychology-guidelines.md`!
3. **Final Release & GitHub Pages Deploy**:
   - Run full `pnpm run verify:release` (zero failures, zero skipped, zero audit violations).
   - Commit clean changes on `fix/v4.8-bugfix` (strictly inside `D:\software\Antigravity\workspaces\scholarkit-v4.8-hotfix`, NEVER touching `F:\大学课程\笔记模板` or `origin/main`).
   - Rebuild & deploy live demo (`gh-pages`) and verify HTTP 200 across `/`, `/demo.html`, `/portable.html`, `/storybook/`.
   - Archive completed plan via `plan_ctl.py archive` after `plan_ctl.py check --strict` passes 100%.
