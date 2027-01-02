# Spec 04 — Independent Floating Scientific Calculator, Fabric v6 Resizable Scratchpad Drawer & Sticky Navigator Auto-Avoidance

## Scope & Objective
Deliver a true offline-desk problem-solving workspace inside `ExamWorkbench`: an independent draggable floating scientific calculator with full keyboard input & cross-component focus routing, a touch/stylus-native Fabric.js v6 resizable drawing scratchpad drawer with compressed per-question persistence, and automatic avoidance for the rounded sticky floating Answer-Card Navigator.

---

## 1. Safe Zero-Eval Scientific Calculation Engine (`src/lib/scientific-calc-engine.ts`)
Pure TypeScript recursive-descent parser & evaluator (**0 KB third-party footprint, zero `eval` / `new Function`, 100% CSP & portable-HTML safe**):
- **Supported Operators & Precedence**: `+`, `-`, `*`, `/`, `%`, unary `+/-`, right-associative power `^`, implicit multiplication (`2pi`, `3(4+5)`, `2sin(30)`), nested parentheses `(...)`, postfix factorial `n!` (exact integers `0 <= n <= 170`).
- **Functions & Constants**:
  - Angle mode toggle `DEG` / `RAD` applied to `sin`, `cos`, `tan`, `asin`, `acos`, `atan`.
  - Logarithms & roots: `ln`, `log` / `log10`, `log2`, `sqrt`, `cbrt`, `abs`, `exp`.
  - Constants & memory: `pi` / `π`, `e`, `Ans` (last evaluated finite result).
- **Numerical Hygiene**: Formats results with IEEE-754 floating-point noise cleanup (e.g., `0.1 + 0.2 -> 0.3`, `sin(30°) -> 0.5`, `12` significant digits max, automatic scientific notation for `|x| >= 1e12` or `0 < |x| < 1e-6`), and graceful localized error messages on division by zero / domain error / syntax error.

---

## 2. Independent Floating Scientific Calculator + Cross-Component Keyboard Router
Files: `src/components/exam/FloatingCalculatorWindow.tsx`, `src/lib/exam-keyboard-router.ts`
- **Window Ergonomics**:
  - Independent fixed floating mini-window (`w-[300px]`, `z-40`, rounded-2xl surface, subtle elevation).
  - **Default Smart Spawn**: Anchored to bottom-right viewport clearance (`right: 24px`, `bottom: 24px` or clamped `window.innerWidth - 324, window.innerHeight - 440`) so it NEVER obscures question options or the sticky navigator card on open.
  - Pointer-event draggable via title bar with viewport clamping; collapsible into a compact floating mini bar (`-`); mobile/narrow `< 640px` docks cleanly as a bottom sheet.
  - **Clean Display (No Routing Debug Banner)**: Shows expression line, large tabular result, compact calculation history popover (last 10 entries), `复制` copy button, and `贴入草稿` quick-send button (inserts result directly as a movable textbox when scratchpad is open). **Do NOT render any "key routed to calculator" debug banner below the screen.**
- **Cross-Component Keyboard Focus Router (`exam-keyboard-router.ts`)**:
  - Registered on `window` in **capture phase (`capture: true`)** so opening/clicking calculator buttons (`onMouseDown={e => e.preventDefault()}`) never lets `Enter` accidentally re-trigger a focused button.
  - **Routing Guard**:
    - Active ONLY when `calcOpen && !calcMinimized && calcKeyboardLink`.
    - Immediately yields (zero interception) when:
      1. Focus is inside any `input`, `textarea`, `select`, or `[contenteditable="true"]` (including exam subjective textareas, fill-in-the-blank inputs, tag inputs, and Fabric `IText` hidden textarea during text editing!);
      2. Modifier keys (`Ctrl`, `Meta`, `Alt`) are held (preserving `Ctrl+C`, `Ctrl+V`, `Ctrl+Z`, etc.).
    - Otherwise (including immediately after clicking/drawing on the Fabric scratchpad canvas in non-text mode!), routes:
      - Main & Numpad digits `0-9`, `.`, `+ - * / ^ ( )`
      - `Enter` / `=` -> evaluate
      - `Backspace` -> delete last token/char
      - `Escape` -> clear expression (`AC`)
      - Typing function mnemonics (`sin(`, `cos(`, `tan(`, `ln(`, `log2(`, `sqrt(`, `pi`, `e`) directly into expression.
  - Header pill toggle `键盘联动` / `仅点击` lets user turn passive routing off anytime.

---

## 3. Fabric.js v6 Resizable Drawing Scratchpad Drawer (`src/components/exam/ScratchpadDrawer.tsx`)
Install `fabric` (v6, MIT, native ES tree-shakable, zero external CDN/fonts -> fully compatible with `dist/portable/portable.html`):
- **Drawer & Resize Ergonomics**:
  - Right-edge resizable drawer (`width` draggable via left-edge separator handle from `320px` to `68vw`, default `460px`, persisted as UI layout preference); one-click Fullscreen toggle (`Maximize2` / `Minimize2`).
  - Tablet / mobile (`< 1024px`) adapts cleanly to full-width bottom/overlay drawer with `touch-action: none` on the canvas element and `>= 36–40px` touch hit targets.
- **Single-Row Compact Linear Toolbar** (guaranteed zero wrapping at `>= 380px`):
  - Tools: `Pen` (with 5-color swatch popover + 3 stroke widths), `Eraser`, `Select/Move` (`ActiveSelection` move/resize/rotate), `Line`, `Rect`, `Circle`, **`T` Textbox (`IText`)**.
  - Edit actions: `Cut`, `Copy`, `Undo`, `Redo` (bounded stack `<= 40` steps), `Clear Page`.
- **Native Paste & Textbox Integration**:
  - Selecting `T` and clicking canvas drops an editable `IText` node (entering `isEditing` sets `scratchTextEditing = true`, temporarily yielding keyboard routing from calculator).
  - Pressing `Ctrl+V` while scratchpad is focused reads clipboard text (e.g., numbers/formulas copied from the exam stem via native `Ctrl+C`) and creates a movable `IText` block on the canvas!
- **Per-Question Sharding & Low-Spec Anti-Jank Engine**:
  - Default sheet is tied to `Q{index + 1}` (`pageIndex = 0`, optional `+ 新建页` per question).
  - **Zero serialization during active pointer drawing**: strokes paint directly on Fabric's `upperCanvasEl`; DPR capped at `Math.min(window.devicePixelRatio || 1, 2)`.
  - On `path:created` / `object:modified`, push lightweight snapshot to bounded Undo stack (`<= 40`) and trigger a `1.5s` debounced encode (`scratchpad-codec.ts` RDP + Delta + Gzip) into IndexedDB `examScratchpads`.
  - On `handleSubmitExam` or `handleRestartExam`: immediately wipe all `examScratchpads` records for `(courseId, examId)` and clear live canvas.

---

## 4. Rounded Sticky Floating Answer-Card Navigator & Automatic Avoidance (`ExamWorkbench.tsx`)
- **Scratchpad CLOSED (Default State)**:
  - Preserves the clean centered two-column exam layout with the **standalone rounded Sticky Floating Answer-Card Navigator** (`sticky top-16 rounded-2xl border border-border bg-surface p-4 shadow-sm`).
  - Top of card: dual quick launchers `计算器` + `草稿本`.
  - Middle: question progress counter, 3-tab filter (`全部 / 未答 / 存疑`), question matrix with ACV red `<DoubtTriangleFlagIcon active />` corner badges, and legend.
  - Bottom of card: **sole primary exam actions** (`交卷并生成诊断报告` + `清空进度重来`, or post-submit `返回诊断报告` + `再刷一次`).
- **Scratchpad OPEN (Auto-Avoidance)**:
  - Right sticky floating navigator card yields cleanly so the reading pane and resizable scratchpad drawer never suffer dual-sidebar squeezing.
  - Displays a sleek sticky compact top strip inside the reading column:
    - Default mode **`折叠为题号条`**: horizontal scrollable/wrapping compact question chips (with `<DoubtTriangleFlagIcon active />` mini markers) + `计算器` + `交卷结算`.
    - Optional mode **`自动隐藏按需展开`** (persisted preference switchable via a compact toggle icon on the strip): collapses into a single `展开题号 (i/N)` popover trigger + `计算器` + `交卷结算`.
  - Closing the scratchpad immediately restores the full rounded sticky floating navigator card.
- **Remove Legacy Modal**: Delete the old `<Dialog open={scratchpadOpen}>` plain textarea modal from `ExamWorkbench.tsx:1612-1645`.

---

## 5. Verification Criteria
- `build:portable` succeeds with zero external CDN requests and clean bundle size.
- Scientific calculator unit tests pass 100% (trigonometry DEG/RAD, nested parens, factorials, implicit multiply, float precision cleanup, error handling).
- In browser: opening scratchpad collapses sticky floating navigator cleanly, dragging left border resizes drawer smoothly, clicking canvas then typing `12+34` + `Enter` routes to floating calculator with zero debug banner and zero accidental button re-triggers; switching to `T` textbox keeps keyboard 100% inside canvas text.
