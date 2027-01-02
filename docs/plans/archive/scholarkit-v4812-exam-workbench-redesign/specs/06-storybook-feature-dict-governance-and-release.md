# Spec 06 — Unit Tests, Storybook Showcase, Feature-UI Dictionary, Audit Rule 22 & Release Verification

## Scope & Objective
Lock in all v4.8.12 architectural contracts with deterministic automated unit tests, Storybook visual inspection cards, synchronized bidirectional Feature-UI Dictionary entries, a new static governance rule (`Rule 22`), updated acceptance docs, and full `verify:release` + live browser verification.

---

## 1. Automated Unit Test Suite (`tests/v4812-exam-redesign.test.ts`)
Comprehensive `node --import tsx --test` coverage with zero flaky timers:
1. **Adaptive Long-Thinking Clock**:
   - Objective vs subjective dynamic idle thresholds (`120–240s` vs `300–600s`).
   - Visible `window.blur` 90s grace preserves provisional thinking tail; blur > 90s or `document.hidden` still rebates properly.
   - Retroactive credit restores recently-rebated thinking seconds when next action submits an answer on the same question.
2. **Safe Scientific Calculator Engine**:
   - Arithmetic precedence, nested parentheses, implicit multiplication (`2pi`, `3(4+5)`), right-associative `2^3^2 = 512`, factorial `5! = 120`, `DEG` vs `RAD` trig (`sin(30) = 0.5` in DEG, `sin(pi/2) = 1` in RAD), `ln/log10/log2/sqrt/Ans`, IEEE-754 cleanup (`0.1 + 0.2 === '0.3'`), division by zero & syntax errors.
3. **5-Color Question Tag Rules & 4-Stage Matcher**:
   - Unicode weighted length (`10` CJK = `25` valid, `11` CJK invalid; `25` ASCII valid, `26` ASCII invalid; mixed CJK+ASCII accurate).
   - Hard max 5 tags/question & Top-10 usage-sorted popover pool.
   - 4-stage matcher ranking (`Exact > Prefix > Substring > Subsequence > Damerau-Levenshtein`), tie-breaking by `usageCount DESC`, and zero-ghost rejection of `usageCount === 0` or unmatched strings.
4. **Compact Scratchpad Codec**:
   - RDP simplification + 0.5px integer Delta encoding + Gzip round-trip fidelity (strokes, shapes, texts).
   - Stress benchmark: 60 pages × 240 strokes = 14,400 strokes compresses to **`< 500 KB`** total (assert `< 512_000` bytes).
5. **Exam Keyboard Focus Router**:
   - Routes arithmetic keys when calculator is open & focus is on scratchpad non-text canvas.
   - Yields completely when focus is inside `<input>`, `<textarea>`, `[contenteditable]`, Fabric `IText` editing state, or when `Ctrl/Meta/Alt` is pressed.

---

## 2. Storybook Gallery Additions (`src/storybook/StorybookApp.tsx`)
Add interactive showcase stories under the Exam & Retention governance sections so future pages align strictly with v4.8.12 primitives:
- **`DoubtTriangleFlagIcon` Story**: Interactive active/inactive toggle across Light & Dark ACV theme tokens confirming translucent red pennant + 100% opaque crisp outline.
- **`QuestionTagPicker` & `QuestionTagFilterCombobox` Story**: Live Top-10 pool, 5-color swatch picker, Unicode length gauge, and typo-tolerant anti-ghost search preview.
- **`FloatingCalculatorWindow` Story**: Embedded/toggleable interactive scientific calculator preview verifying keyboard input and clean display without debug banners.

---

## 3. Bidirectional Feature-UI Dictionary & Static Governance Rule 22
- **`docs/architecture/feature-ui-registry.json`**:
  - Update `exam` page entries: remove deprecated topbar submit/reset/modal-scratchpad/duplicate-report buttons and separate `StudyFocusTimerBadge`; register `exam-unified-clock`, `exam-briefing-dialog`, `exam-doubt-triangle-flag`, `exam-confidence-radio-group`, `exam-question-tag-picker`, `exam-floating-calculator`, `exam-fabric-scratchpad-drawer`, and `exam-sticky-nav-avoidance-strip`.
  - Update `errors` page entries: register `error-tag-color-filter` and `error-tag-registered-combobox`.
  - Pass `pnpm run audit:feature-map` with 0 orphan UI components and 0 unbound features.
- **`scripts/audit-ui-consistency.ts` — Add Rule 22 (`v4.8.12 Exam Workbench Governance`)**:
  1. Ban mounting standalone `<StudyFocusTimerBadge` inside `ExamWorkbench.tsx` (enforces single merged exam/focus clock).
  2. Ban `<SegmentedControl` usage for `confidence` inside `QuestionCard.tsx` (enforces deselectable radio chips).
  3. Ban legacy `标旗 (F)` / `已标旗` labels or raw `<Flag` icon inside `ExamWorkbench.tsx` / `QuestionCard.tsx` (enforces `<DoubtTriangleFlagIcon>` + `标记存疑`).
  4. Ban duplicate `re-take` / `review` topbar actions when `showReport` is active in `ExamWorkbench.tsx`, and ban `45_000` hardcoded idle cutoff regressions.
- **Documentation Sync**:
  - Append v4.8.12 checklist & Rule 22 summary to `docs/development-acceptance-handbook.md` and `docs/visual-design-psychology-guidelines.md`.

---

## 4. End-to-End Release Verification Gate
1. `pnpm run verify:release` (`check`, `compile`, `typecheck`, `verify:governance`, full `pnpm test`, `build:studio`, `build:portable`, `build:demo`, `build:storybook`).
2. Python skill unit test suites:
   - `python -B -X utf8 -m unittest discover -s skills/lecture-notes-making/tests -v`
   - `python -B -X utf8 -m unittest discover -s skills/course-exam-making/tests -v`
3. Browser E2E visual & interactive verification on built/dev site:
   - Verify Exam topbar parity + single clock hovercard + rounded sticky floating navigator scrolling.
   - Verify Strict Mock Exam briefing -> fullscreen -> muted `SelectionAskBar` + working native `Ctrl+C` -> submit clears Doubt marks and restores all controls.
   - Verify Scratchpad drawer drag-resize + navigator auto-avoidance + Fabric drawing + `T` textbox + `Ctrl+V` paste + simultaneous Floating Calculator keyboard routing.
   - Verify ACV Light / Dark / Dracula purple themes render `<DoubtTriangleFlagIcon active />` cleanly.
   - Verify ErrorNotebook 5-color Tag display, creation sync, and typo-tolerant anti-ghost combobox filtering.
4. **Plan A Final Release Closure (User-Approved)**:
   - Commit verified `v4.8.12` changes on `fix/v4.8-bugfix` inside `D:\software\Antigravity\workspaces\scholarkit-v4.8-hotfix`.
   - Archive verified plan via `plan_ctl.py archive` after `plan_ctl.py check --strict` passes `11/11` done.
   - Fast-forward / merge verified `fix/v4.8-bugfix` cleanly into `F:\大学课程\笔记模板` (`main`).
   - Tag `v4.8.12` on `fix/v4.8-bugfix` (and synced `main`), push `origin/fix/v4.8-bugfix` + `v4.8.12` tag to GitHub, and verify Pages demo deployment.
