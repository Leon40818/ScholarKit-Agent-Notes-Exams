# Spec 01: Visual Communication, Cognitive Psychology Design Guidelines, Implied-Boundary Hairline Removal & Typographic Scale Break

- **Version**: `v1.1.0` (Expanded with reverse-mapped Information Visualization Perception & Educational Behavior Psychology chapters)
- **Owner Track (Swarm)**: `track-a-visual-guidelines-and-hero`
- **Owned Files**:
  - `docs/visual-design-psychology-guidelines.md` (NEW durable project design guideline)
  - `src/components/ui/inline-collapsible-filter-bar.tsx`
  - `src/components/retention/ExamUrgencyHeroPanel.tsx`
  - `src/components/retention/FlashcardSession.tsx` (setup top-section hairline cleanup ONLY; coordinate with Track B/C cleanly)
  - `AGENTS.md` (add pointer to `docs/visual-design-psychology-guidelines.md` under Context Pointers)
  - `docs/development-acceptance-handbook.md` (append Post-CI Visual & Cognitive Review Gate referencing the guideline)

## 1. Root-Cause Findings

1. **Redundant Hairlines Around Implied-Edge Button Clusters (Screenshot 4)**:
   - `src/components/ui/inline-collapsible-filter-bar.tsx:249` applies `border-y border-border/75 py-2.5` to `surface="flat"`, drawing **two full-width horizontal lines** immediately above and below dense rows of pill buttons (`今日到期 22 | 全部 80 | 考前冲刺 | 薄弱加练 | 全部单元 | 只看重点 | 更多筛选`).
   - `src/components/retention/FlashcardSession.tsx:1987` and sibling sections stack additional `border-b` dividers right nearby, creating stacked parallel hairlines.
   - **Gestalt Diagnosis**: A tightly aligned row of identically contoured buttons/pills already establishes a strong **Implied Boundary (Law of Continuity + Law of Closure)**. Adding physical horizontal border lines creates **Competing Boundary Noise** (Extraneous Cognitive Load) without improving grouping clarity.
   - Same pattern repeats across `CollectionsInlineFilterPanel.tsx:638`, `ErrorNotebook.tsx:728,1206`, `FlashcardSession.tsx:2521,3127`, and `GraphInlineFilterPanel.tsx:523` because all pass `surface="flat"`.

2. **Flat Typographic Hierarchy in Overview Exam Countdown (`ExamUrgencyHeroPanel.tsx`)**:
   - `src/components/retention/ExamUrgencyHeroPanel.tsx:310-335` renders `primaryNum` (`06` 天) and `secondaryNum` (`08` 时) at the **exact same size (`text-4xl sm:text-5xl`)** on a uniform horizontal baseline, suspended above the divider with passive gap.
   - **Visual Perception Diagnosis**: Equal sizing eliminates progressive visual flow (small -> large) and deprives the deadline hero of **Typographic Scale Break ("破形")** — missing the focal anchor tension needed for immediate pre-exam urgency salience.

## 2. Durable Guideline Document: `docs/visual-design-psychology-guidelines.md` (v1.1 — 9-Chapter Complete Framework)

Create a concise, authoritative, engineering-actionable reference guide intended for **post-CI high-order UX, data visualization & cognitive audits** (executed after automated `audit:ui`, `typecheck`, and tests pass). Built **bottom-up from ScholarKit's real page missions**, structured into **9 comprehensive chapters**:

1. **Chapter 1 — Gestalt Perception & Structural Restraint (格式塔知觉与结构克制)**:
   - **Implied Boundary Law (隐式边界律 / 连续性与闭合律)**: When `>= 3` identically shaped elements (pills, circular rail buttons, metric cells) align closely (`gap <= 12px`), their outer silhouettes form an implicit edge. **Rule**: *Never* wrap implied-edge control rows or tight vertical action rails in redundant `border-y` / `border-l` / `border-t` hairlines. Keep physical dividers *only* when: (a) separating genuinely heterogeneous content modes (e.g., filter bar -> expanded multi-row facet drawer, or header -> free-form prose), or (b) element count `< 3` / spacing `> 24px` causes the implied edge to dissolve.
   - **4x Proximity Hierarchy (4 倍间距层级律)**: Maintain `intra-group gap : inter-group gap ≈ 1 : 4` (e.g., `8px` intra-group vs. `32px` inter-group inside `<PageSheet>`). Whitespace separates primary groups more cleanly than hairlines.
   - **Common Region & Sheet Integrity (共同区域与画布整洁)**: One unified `<PageSheet>` carries cohesive view content; nested sub-cards are reserved strictly for semantically distinct interactive entities (e.g., individual flashcards, selectable presets), never redundant wrappers around header metadata or parallel KPI cells.

2. **Chapter 2 — Typographic Scale Break ("破形"), Visual Tension & Temporal Urgency (破形张力、视觉引导与时间紧迫性)**:
   - **Scale Break Mechanism (破形原理)**: Reverse-apply the Implied Boundary rule intentionally to create focal power. When a hero quantitative metric (e.g., remaining exam days/hours, or primary exam score percentage) leaps `>= 2.0x–2.2x` above adjacent text/secondary figures (`4.5rem` vs. `1.75rem`, or `3rem` vs. `1.5rem`) and sits flush/tight against a structural baseline divider or progress track, its oversized geometry **breaks out of the quiet horizontal plane established by smaller neighbors**, generating directional momentum (small context cue -> giant focal digit -> stabilizing baseline -> action CTA).
   - **Temporal Framing & Goal-Gradient Effect (时间框架与目标梯度效应)**:
     - `> 14d` (`calm`): Strategic steady framing (days + target date anchor, calm primary accent).
     - `3–14d` (`alert`): Acceleration framing (amber numeric focal accent, concrete daily quota).
     - `<= 72h` (`urgent`): Precision countdown switching to `HH 时 MM 分` (crimson numeric accent, minimal pulse dot — zero full-panel tinted fills so the page stays calm while numbers command attention).

3. **Chapter 3 — Information Visualization Perception, Data-Ink Ratio & Swiss Data Typography (信息可视化知觉、数据墨水比与瑞士数值排版)** *(NEW — Reverse-Engineered from Dashboard / Analytics / Exam Reports)*:
   - **Cleveland & McGill Visual Encoding Accuracy Hierarchy**: Always prefer top-tier accuracy channels for core study diagnostics: (1) Position along a common scale (aligned bars, pacing scatter/bars, time-series lines) and (2) Length (horizontal mastery/readiness bars) over low-accuracy area/angle/3D encodings.
   - **Tufte Data-Ink Ratio & Anti-Chartjunk**: Strip redundant card boxes around adjacent KPI metrics (prefer unified `divide-x` hairline metric strips), drop heavy gridlines to faint hairline references, and eliminate decorative clutter so `>= 80%` of visual ink carries real learning telemetry.
   - **Swiss Number-Unit Separation & Contextual Comparators (瑞士数值分离与语境基线)**:
     - Never mash prose phrases into a hero KPI numeral slot (BAD: `今日到期 12` / `连续 5 天` all at `text-2xl`; GOOD: pure oversized `tabular-nums` digit `12` / `5` paired with crisp muted right-baseline unit `张待练` / `天连续`).
     - Raw numbers without a reference frame create anxiety without insight: every core KPI must pair with a **micro-comparator** (target baseline `目标 90%`, historical delta `+6% 较上次`, or gap count `差 2 项达标`).
   - **Dark Cockpit Exception Highlighting (暗舱原则)**: Normal / on-track metrics remain calm neutral ink (`text-foreground` / `text-muted-foreground`); chromatic semantic accents (`sem-ok` / `sem-warn` / `sem-core`) light up **exclusively** for meaningful thresholds, deltas, or urgent bottlenecks so anomalies pop pre-attentively in `< 250ms`.

4. **Chapter 4 — Educational & Behavioral Psychology for Action Conversion (教育与行为心理学：从“看数据”到“去学习”)** *(NEW — Reverse-Engineered from Study Conversion Goals)*:
   - **BJ Fogg Behavior Model ($B = MAP$: Motivation × Ability × Prompt)**: Never display a red warning number as a dead-end metric. Every diagnostic bottleneck (due flashcards, unresolved errors, weak concept, exam loss reason) must embed an ultra-low-friction **1-click remediation trigger** right next to the number (high Ability + timely Prompt).
   - **Zeigarnik Effect (蔡格尼克开环张力)**: The human brain prioritizes nearly-closed loops over flat cumulative counts. Frame progress metrics around *actionable open loops* (e.g., `"再掌握 2 个 S/A 考点即达 60% 稳过线"`, `"仅剩 3 道高频错题待清零"`), gently pulling learners into immediate continuation.
   - **Albert Bandura's Self-Efficacy & Mastery Framing (自我效能感与掌握导向框架)**: Reframe errors as *diagnostic growth fuel*, never punitive failure. Highlight personal longitudinal trajectory (`+12% 较首考`, `-18s/题 提速`, `修复 4 道顽固错题`) rather than sterile red-wall shaming; avoid anxiety-inducing comparative clutter.
   - **Implementation Intentions (执行意图 If-Then 计划)**: Ground `StudyPlanPanel` tasks in concrete situational micro-commitments (clear duration + exact target + direct launch button) to bridge the intention-action gap.
   - **Peak-End Rule (峰终定律) in Exam & Study Closure**: High-stress exam diagnostic reports must deliberately engineer both a constructive **Peak** (an explicit "Strongest Highlight / Biggest Breakthrough" callout alongside weaknesses so learners feel agency) and a calm, action-oriented **End** (a forward-looking "3-Minute Next Step Closure Strip" + supportive exit dialogs, never ending on a cold wall of failed rows).

5. **Chapter 5 — Pre-Attentive Processing, Von Restorff Effect & Cognitive Load in Learning UI (前注意加工、冯·雷斯托夫孤立效应与学习认知负荷)**:
   - **Intrinsic vs. Extraneous Load (内在与外在认知负荷)**: In active recall (`FlashcardSession`), study notes, and diagnostic reports, chrome (headers, extra dividers, competing badges) must recede; content carries the contrast budget.
   - **Telemetry-Driven Visual Weight (数据驱动的视觉比重)**: Apply the Von Restorff (Isolation) Effect selectively to high-yield (`S/A`) and high-lapse/weak items (e.g., weighted masonry card height/emphasis, subtle priority badges) so pre-exam skim scanning naturally lands on what matters most within `< 300ms`.

6. **Chapter 6 — Motor Ergonomics, Fitts's Law & Spatial Memory (运动工效学、菲茨定律与空间记忆)**:
   - **Fitts's Law Sticky Anchoring**: High-frequency actions in scrolling documents/long flashcards must live in **sticky viewport-anchored docks** (top ribbon merged with topbar, or bottom dock integrated with rating bar) — never marooned at the top or bottom of overflowing document flow.
   - **Hick's Law Progressive Disclosure**: Primary strip holds high-frequency actions (`<= 6` default); overflow actions tuck cleanly behind a toggle or secondary row/staggered column with user-customizable order & visibility.
   - **Optical Workspace Centering & Spatial Consistency**: In desktop layouts with a persistent left navigation rail (`--sk-left-sidebar-offset`), modals and popovers must optically center within the **content viewport** (`left-[var(--sk-left-sidebar-offset,0px)] right-0`), never the raw browser window, and conform to the **4-Tier Modal Width System** (`narrow` / `standard` / `wide` / `wider`).

7. **Chapter 7 — Direct Manipulation & Drag-and-Drop Feedback (直接操控与拖拽可预见性)**:
   - Dragged solid previews must never obscure their own drop target: use **extended outrigger insertion rails** (protruding past the card's left/right silhouettes with inward chevron arrows) paired with stable zero-reflow list geometry (`0px` height jitter).

8. **Chapter 8 — ScholarKit Page-by-Page Mission-to-Psychology Mapping Matrix (全站 8 大页面业务目标 × 视觉心理映射表)** *(NEW)*:
   - Maps every ScholarKit surface (`Course Overview`, `Notes Reader`, `Flashcard Setup & Immersive & Skim`, `Exam Workbench & Diagnostic Report`, `Analytics Dashboard & Cross-Exam Archive`, `Error Notebook`, `Collections`, `Concept Graph`) across 5 columns: **Primary User Goal** -> **Core Data/Controls Provided** -> **Target User Action** -> **Governing Psychological/Visual Principles** -> **Forbidden Anti-Patterns**.

9. **Chapter 9 — Post-CI Aesthetic, Data & Cognitive Review Checklist (后置美学、数据与认知审视清单)**:
   - **14 concrete yes/no visual-audit gates** run by human / Helium visual reviewer after automated CI passes (Implied-Boundary Hairline Audit, Scale Break Focal Test, 4x Proximity Rhythm, Swiss Number-Unit Separation, Contextual Comparator Coverage, Dark Cockpit Color Restraint, BJ Fogg 1-Click Remediation Presence, Peak-End Rule Exam Closure, Zeigarnik Open-Loop Framing, Fitts's Law Long-Content Reachability, Modal Optical Centering & 4-Tier Geometry, Outrigger DnD Clarity, Weighted Masonry Signal-to-Noise, Dark/Light Theme Semantic Integrity).

## 3. Concrete Code Changes

### 3.1 `src/components/ui/inline-collapsible-filter-bar.tsx`
- Refine `surface === 'flat'` styling:
  - **Collapsed state**: Remove `border-y border-border/75` completely (`bg-transparent py-1.5` — zero top/bottom full-width hairlines; the horizontal row of bordered pills establishes its own clean Gestalt implied boundary).
  - **Expanded state**: Keep zero outer top border, render a subtle single internal hairline (`border-t border-border/55 pt-3 mt-2.5`) strictly between the primary pill row and the expanded multi-row facet body (heterogeneous mode boundary!), and keep bottom open cleanly so content cards below breathe naturally.
- Verify visual rhythm across all `surface="flat"` callers (`FlashcardSession` setup, `CollectionsInlineFilterPanel`, `ErrorNotebook`, `GraphInlineFilterPanel`).

### 3.2 `src/components/retention/FlashcardSession.tsx` (Setup Top Hairline Audit)
- Remove redundant `border-b border-border/75` between header/rhythm banner and the inline filter bar where spacing (`gap-6` / `space-y-6`) + implied pill boundary already cleanly separate groups (matching Screenshot 4 feedback).

### 3.3 `src/components/retention/ExamUrgencyHeroPanel.tsx` (Typographic Scale Break "破形")
- Upgrade the countdown hero block (`data-testid="exam-urgency-digits"`):
  - Display target deadline anchor micro-label neatly above/beside the title (e.g., `截止 2027/01/08 09:00` in crisp `font-mono text-[11px] font-medium text-muted-foreground` when set) to form the **small -> giant** entry ramp.
  - Apply **Asymmetric Scale Break**:
    - `primaryNum` (remaining days `06`, or remaining hours `32` when `<= 72h`): **`text-6xl sm:text-[4.5rem] font-black tabular-nums tracking-tighter leading-[0.82]`** in semantic urgency color (`accentTextClass`), positioned flush against the lower horizontal baseline divider (`pb-0.5` with zero slack margin below it, visually anchoring and breaking above the smaller neighbors!).
    - `primaryUnit` (`天` / `时`): `text-sm font-bold text-muted-foreground self-end pb-1`.
    - `secondaryNum` (`08` / `45`): distinctly subordinate **`text-2xl sm:text-3xl font-bold tabular-nums tracking-tight leading-none text-foreground/85 self-end pb-0.5`** + `secondaryUnit` (`text-xs font-medium text-muted-foreground self-end pb-1`).
  - Keep dual-track gap bar clean: use a single crisp top border (`border-t border-border/75 pt-3.5`) directly kissing the oversized primary digit's baseline (creating the exact "large digit breaks above baseline divider" geometric force!), and remove redundant bottom border above the date picker (use vertical rhythm gap instead).

## 4. Verification Criteria
- `docs/visual-design-psychology-guidelines.md` exists, covers all 6 chapters with ScholarKit-specific examples, and is linked in `AGENTS.md` and `docs/development-acceptance-handbook.md`.
- Screenshot 4 filter area on `FlashcardSession` setup shows **zero** stacked horizontal hairlines above/below the pill bar when collapsed.
- `ExamUrgencyHeroPanel` renders `primaryNum` at `text-6xl sm:text-[4.5rem]` (strictly larger than `secondaryNum` at `text-2xl sm:text-3xl`) resting flush against the dual-track divider baseline.
