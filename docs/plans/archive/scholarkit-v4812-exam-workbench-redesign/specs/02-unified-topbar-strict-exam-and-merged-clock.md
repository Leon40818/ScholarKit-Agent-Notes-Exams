# Spec 02 — Unified Top Bar, Single Merged Clock & True CBT Strict Mock Exam

## Scope & Objective
Eliminate dual-clock clutter, topbar inconsistency, and duplicate report/submit actions in `ExamWorkbench.tsx`, and deliver an authentic full-screen CBT Strict Mock Exam experience with pre-exam briefing and native copy support.

---

## 1. Shared `<GlobalPreferencesCluster />` (`src/components/shell/GlobalPreferencesCluster.tsx`)
Extract the global right-edge preferences cluster from `AppShell.tsx:1890-2045` into one reusable component shared by both `AppShell` and `ExamWorkbench`:
- **Constant Control Order** (left-to-right, `1.75px` linear Lucide icons, matching ghost sizing `h-8 w-8 xl:h-7 xl:w-7`):
  1. `Globe` UI locale toggle (`中` / `EN`)
  2. `Sun` / `Moon` Light/Dark mode toggle
  3. `Palette` Appearance & Typography modal trigger (via `StudyContext.setAppearanceOpen(true)`)
  4. `Keyboard` Shortcuts help trigger (accepts `onOpenShortcuts` override so `ExamWorkbench` opens exam shortcuts while normal pages open global shortcuts)
  5. Optional `Maximize2` / `Minimize2` browser Fullscreen toggle (enabled in Exam view)
  6. `Sparkles` AI Tutor drawer trigger (**automatically hidden when `hideAiTutor={true}` in Strict CBT Exam mode**)
- Ensures strict visual and behavioral parity across `AppShell` and `ExamWorkbench` without maintaining two diverging copies.

---

## 2. Exam Top Bar Single-Entry Restructuring (`src/components/exam/ExamWorkbench.tsx`)
- **Left Cluster**:
  - `退出` back button (with existing encouraging exit confirmation dialog when progress exists)
  - Exam title (truncated cleanly) + mode-aware `<PageInfoButton />` (guidance switches automatically across `practice` / `strict_exam` / `report` phases)
  - In strict exam mode when user exits fullscreen via `Esc`, display a soft `重进全屏模考` restore pill next to title.
- **Right Cluster**:
  - `练习 | 模考` `<SegmentedControl />` (hidden once `finished === true`; switching `practice -> exam` opens `<ExamBriefingDialog />` instead of flipping immediately)
  - **Single Merged Exam / Focus Clock Pill** (replaces BOTH `<StudyFocusTimerBadge>` AND the separate `Calm Timer` box):
    - Live status dot (`running` = emerald pulse dot, `idle_paused` = amber dot, `background_paused` = muted dot)
    - Primary clock readout: Practice shows elapsed (`MM:SS`), Strict Exam shows countdown (`剩余 MM:SS`, with warn `<=10m` and critical `<=1m` color states + auto-unhide `<=5m`)
    - Inline `Eye / EyeOff` calm hide toggle
    - HoverCard breakdown:
      - Exam elapsed / remaining time
      - Verified focus duration this session
      - Today's cumulative verified study focus
      - Active question's adaptive long-thinking grace limit (e.g., `本题长考保护上限：8 分钟`)
  - Vertical hairline separator + `<GlobalPreferencesCluster hideAiTutor={isStrictExam} showFullscreenToggle />`
- **Removed Duplicates (Single-Entry Contract)**:
  - **Remove** top-right `NotebookPen` scratchpad icon, top-right `RotateCcw` restart button, and top-right `Send` submit button during answering (sole home is the Right Sticky Floating Answer-Card Navigator / its compact top strip when scratchpad drawer is open).
  - **Remove** top-right `再刷一次` and `逐题复盘` buttons when `showReport === true` (already rendered inside `ExamDiagnosticWorkspace` header; keep only a clean `返回诊断报告` button in the right navigator when reviewing questions post-submit).

---

## 3. True CBT Strict Mock Exam Flow (`src/components/exam/ExamBriefingDialog.tsx` & `src/components/ai/SelectionAskBar.tsx`)
### Pre-Exam Briefing Dialog (`ExamBriefingDialog`)
Triggered whenever switching from `practice` to `exam` (before entering strict mode):
- Uses unified `<DialogContent size="standard">` (optical-centered via `--sk-left-sidebar-offset`).
- Dynamically computes and displays from the current `exam.questions`:
  - **KPI Summary Row**: Exam duration (`timeLimitMinutes` min), Total Questions, Total Marks & Passing Threshold (`passingPercent%`).
  - **Per-Question-Type Breakdown Table**: Automatically groups `questions` by `q.type` (Single Choice, Multiple Choice, True/False, Fill Blank, Short Answer, Calculation/Essay, etc.) showing **Count** and **Subtotal Marks** per type.
  - **Strict Mode Rules Card**:
    - Enters browser fullscreen (`requestFullscreen()`, graceful fallback if browser blocks).
    - Hides AI Tutor, floating selection bar, difficulty/assessment badges, confidence selector, and custom tags until submission.
    - Retains Doubt mark (`F`), right-click option strikethrough, independent Floating Calculator, and Drawing Scratchpad.
    - Preserves native browser text selection & `Ctrl+C` so numbers/formulas can be copied into the scratchpad.
- Buttons: `暂不进入` (cancel, stays in `practice`) and primary `确认开始全屏模考`.

### Fullscreen Lifecycle & Strict Mode Gating
- On confirm: calls `document.documentElement.requestFullscreen?.().catch(() => {})`, sets `mode = 'exam'`, calls `setStrictExamMode(true)` in `StudyContext`.
- Listens to `fullscreenchange` event to track `isBrowserFullscreen` and surface the topbar `重进全屏模考` button if `Esc` was pressed.
- On submit (`handleSubmitExam`) or unmount or switching back to `practice`: calls `setStrictExamMode(false)` and `document.exitFullscreen?.().catch(() => {})`.

### `SelectionAskBar` Strict Exam Mute (`src/components/ai/SelectionAskBar.tsx`)
- Inside `SelectionAskBar` (and `resolveSelectionContextGuard`), check `strictExamMode` from `StudyContext`.
- When `strictExamMode === true`, suppress the floating popover completely (`return null` / early return before rendering menu) **without calling `preventDefault()` on selection or copy events**, ensuring native browser highlight selection and `Ctrl+C` copy continue working effortlessly.

---

## 4. Verification Criteria
- Exam topbar has exactly **1** clock element (zero separate `StudyFocusTimerBadge`).
- Zero duplicate `交卷结算` / `再刷一次` / `逐题复盘` triggers between topbar and workspace/navigator.
- Clicking `模考` opens `ExamBriefingDialog` with exact per-type counts & mark totals matching `exam.questions`; confirming triggers strict mode and mutes `SelectionAskBar` while preserving native selection.
- Exiting or submitting automatically resets `strictExamMode = false` and exits fullscreen cleanly.
