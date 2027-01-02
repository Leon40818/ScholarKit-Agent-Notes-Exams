# Spec 03 — Question Header Semantics, ACV Triangle Doubt Flag & 5-Color Question Tags

## Scope & Objective
Fix semantic UI regressions in `QuestionCard.tsx` (`confidence` slider misuse, one-way difficulty reveal, ambiguous `Flag` naming/icon), introduce the ACV-adapted translucent light-red triangle Doubt Flag with exact lifecycle semantics, and embed the 5-color Top-10 Question Tag system seamlessly into `QuestionCard` and `DrawerQuestionPreview`.

---

## 1. ACV-Adapted Right-Triangle Doubt Flag Icon (`src/components/ui/doubt-triangle-flag-icon.tsx`)
Replaces Lucide `Flag` across the entire exam module (eliminating collision with 5-color note flags `Flag` and collection `Bookmark`):
- **Geometry**: Crisp 1.75px linear right-triangle pennant (`viewBox="0 0 24 24"`, pole + triangle `M7 21.5V2.5L18.5 7.5L7 12.5`, closed fill path `M7 2.5L18.5 7.5L7 12.5Z`). Clearly legible at `12px–16px` on desktop displays.
- **Visual States (Strictly ACV Color Engine & Light/Dark Adapted)**:
  - **Inactive**: `fill="none"`, `stroke="currentColor"`, `strokeOpacity={1}`.
  - **Active (Marked Doubt)**:
    - **Pennant Fill**: `fill="var(--flag-red, var(--sem-core))"` with translucent opacity (`0.22` in light mode, `0.28` in dark mode via `.dark` token `--sk-doubt-flag-fill-alpha` in `src/styles/tokens.css`). Automatically tracks all 22 presets and custom gamut-clamped red tuning from `study-color-engine.ts`.
    - **Outline & Pole**: `stroke="var(--flag-red, var(--sem-core))"` with **`strokeOpacity={1}` (100% opaque)** so edges stay razor-sharp on any light/dark/tinted background (e.g., white, Everforest light, Nord, Dracula purple).
- **Button Styling when Active**:
  - Soft translucent red border & surface tint derived from `var(--flag-red, var(--sem-core))` (`color-mix(in srgb, var(--flag-red) 11%, transparent)` background, `45%` border, `var(--flag-red)` text).

---

## 2. Doubt Mark Naming & Persistence Lifecycle (`ExamWorkbench.tsx` & `QuestionCard.tsx`)
- **Rename everywhere in Exam UI**:
  - `标旗 (F)` / `已标旗` -> **`标记存疑 (F)`** / **`已标存疑`** (EN: `Mark Doubt (F)` / `Marked Doubt`).
  - Answer-card filter tab `标旗 N` -> **`存疑 N`** (EN: `Doubt N`).
  - Answer-card corner badge & legend icon -> `<DoubtTriangleFlagIcon active />`.
- **Lifecycle Contract**:
  - **Mid-Exam Exit & Resume**: Stored inside `ExamDraftRecord.responses[qid].flagged`, so exiting and re-entering an unfinished exam preserves all Doubt marks.
  - **Final Exam Submission (`handleSubmitExam`)**: Automatically clears `flagged = false` across all submitted responses before persisting the completed state / review view (and wipes draft), ensuring Doubt marks strictly serve live in-exam triage and never linger post-submission.
  - During post-submit review (`finished === true`), hide the live `标记存疑 (F)` button since the exam has concluded.

---

## 3. Question Header Control Fixes (`src/components/exam/QuestionCard.tsx`)
1. **Reversible Difficulty / Assessment Toggle**:
   - In `practice` mode (before submit), clicking `显示难度/考法` reveals the difficulty & assessment badges and flips the button to `隐藏难度/考法` (`Eye` / `EyeOff`), allowing toggling back and forth freely.
   - In `strict_exam` mode: completely hidden and locked.
   - When `finished === true` (post-submit review) or in `DrawerQuestionPreview` (post-exam): automatically shown.
2. **Deselectable Confidence Radio Chips (Replacing Misused `<SegmentedControl>`)**:
   - Replace `<SegmentedControl<ConfidenceLevel>>` at `QuestionCard.tsx:1446` with a semantic `role="radiogroup"` of 3 deselectable pills (`确定` / `犹豫` / `蒙的`).
   - Initial state: **none selected** (`response.confidence === undefined`).
   - Clicking an unselected chip selects it; **clicking the currently selected chip deselects it back to `undefined`**.
   - Hidden completely in `strict_exam` mode.
3. **Strict Exam AI Button Gating**:
   - Hide `问 AI` button inside `QuestionCard` whenever `mode === 'exam' && !finished`.

---

## 4. Custom 5-Color Question Tags (`src/components/exam/QuestionTagPicker.tsx`)
- **Placement in `QuestionCard` Header**:
  - Immediately after the existing metadata badges & marks/sourceRef, insert a short gray vertical divider (`<span aria-hidden="true" className="mx-1 h-3.5 w-px bg-border-strong/75" />`), followed by the question's custom 5-color Tag badges + `+` picker trigger.
- **Visibility Matrix**:
  - **Practice (before submit)**: Hidden by default; renders a compact toggle chip `标签 (N)` / `隐藏标签 (N)` so the user can toggle visibility and add/remove tags on demand.
  - **Strict Exam (before submit)**: Hidden and locked (no toggle).
  - **Post-Submit Review (`finished === true`) & `DrawerQuestionPreview` & `ErrorNotebook`**: Automatically visible and directly editable.
- **Tag Picker Popover Rules**:
  - Displays **at most the Top-10 most-used course tags** (`getTopUsedQuestionTags(tags, 10)`) sorted by usage count descending, preventing visual bloat.
  - Allows creating a new tag with:
    - Live Unicode weighted length counter (`weighted / 25`, rejecting inputs `> 25.0`, i.e., `<=10` Chinese chars / `<=25` English chars);
    - 5 ACV study color swatches (`red`, `yellow`, `green`, `blue`, `purple`) styled with `--flag-{c}` / `--flag-{c}-soft` tokens;
    - Hard cap of **5 tags per question** (clearly disabled when `5/5` reached with tooltip).

---

## 5. Verification Criteria
- `<DoubtTriangleFlagIcon active />` renders translucent red pennant + 100% opaque outline across Light, Dark, and purple dark themes.
- Submitting an exam clears all `flagged` Doubt marks while saving/reloading an unfinished draft preserves them.
- Confidence pills start unselected and toggle back to `undefined` on second click; zero `<SegmentedControl>` used for `confidence`.
- Tag creation enforces `<= 25.0` weighted length and `<= 5` tags per question; popover never renders more than 10 suggested tags.
