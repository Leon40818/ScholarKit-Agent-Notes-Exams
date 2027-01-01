# Spec 06: Visual & Cognitive Upgrade Across All Data Displays, KPI Strips & Diagnostic Reports

- **Version**: `v1.0.0` (Added in Plan `v1.1.0`)
- **Owner Track (Swarm)**: `track-f-data-displays-visual-upgrade`
- **Owned Files**:
  - `src/components/retention/MasteryDashboard.tsx` (Course KPI strip upgrade — asymmetric focal anchor, de-fragmented unified strip, Zeigarnik open-loop cues & BJ Fogg 1-click triggers)
  - `src/components/exam/ExamDiagnosticWorkspace.tsx` (Score Hero Scale Break, Peak-End Rule highlight & closing action plan, Dark Cockpit semantic restraint)
  - `src/components/retention/AnalyticsDashboard.tsx` (4-KPI strip Swiss Number-Unit separation, contextual target comparators, focal mastery hierarchy)
  - `src/components/retention/ExamArchiveLongitudinalPanels.tsx` (Longitudinal trajectory delta prominence & Mastery Framing cues)

## 1. Root-Cause Diagnosis Across Data Displays

Applying the newly codified **Visual Communication, Information Visualization & Educational Psychology Guidelines (`docs/visual-design-psychology-guidelines.md`)** across ScholarKit's real data-bearing pages uncovered 4 recurring anti-patterns:

1. **Flat Equal-Size KPIs (Zero Visual Anchor)**:
   - `MasteryDashboard.tsx:595-725`: All 4 KPI boxes use identical `text-2xl font-semibold`, enclosed in 4 separate `rounded-xl border` mini-cards inside `<PageSheet>` — creating card fragmentation and giving "Course Mastery" the same visual weight as secondary counts.
   - `ExamDiagnosticWorkspace.tsx:1610-1695`: All 4 report headline numbers (`Exam Score %`, `True Mastery %`, `Avg Focus Time`, `Engaged Answer Rate`) render at **identical `text-2xl font-bold text-foreground`** (neutral ink even for the headline exam score!) — missing **Typographic Scale Break ("破形")** and pre-attentive pass/warn/fail clarity.
   - `AnalyticsDashboard.tsx:2690-2790`: All 4 global analytics KPIs render at identical `text-2xl font-semibold` with no focal leader.
2. **Mixed Prose + Digits in KPI Numeral Slots (Swiss Typography Violation)**:
   - `AnalyticsDashboard.tsx:2756,2774` places prose inside the hero numeral slot (`今日到期 12`, `连续 5 天`) and `MasteryDashboard.tsx:610` places `均分 4.2` in the same weight as the digit — forcing lexical reading instead of sub-250ms pre-attentive numeric scanning.
3. **Missing Contextual Reference Frames & Open-Loop Pull (Tufte + Zeigarnik + Fogg)**:
   - Raw figures (`12`, `84%`) often lack a target comparator (`目标 90%`, `差 2 个达标`) or explicit directional action cue (`立即开刷 →`) to convert insight directly into study action ($B = MAP$).
4. **Missing Peak-End Emotional Arc in Exam Diagnostic Reports**:
   - `ExamDiagnosticWorkspace.tsx` jumps straight from neutral headline metrics into `Loss breakdown` (purely deficit-oriented) and ends on raw item rows — missing the **Peak-End Rule** positive breakthrough anchor (**Peak**, protecting Bandura Self-Efficacy) and a forward-looking closing action summary (**End**).

## 2. Targeted Visual & Cognitive Upgrades

### 2.1 Course Overview KPI Strip (`src/components/retention/MasteryDashboard.tsx`)
- **Business Goal**: 3-second readiness check + immediate frictionless launch into today's highest-leverage action.
- **Upgrades**:
  1. **Unify 4 Fragmented Mini-Cards into One Asymmetric `divide-x` Metric Band**: Replace 4 separate `rounded-xl border` cards inside `<PageSheet>` with a single clean bordered horizontal strip (`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 rounded-xl border border-border/75 bg-surface overflow-hidden divide-y sm:divide-y-0 lg:divide-x divide-border/70`) — maximizing Tufte Data-Ink Ratio.
  2. **Asymmetric Focal Anchor (`lg:col-span-4` or `lg:col-span-5`)**: Give **Concept Mastery** the dominant typographic anchor: pure oversized tabular numeral (**`text-4xl sm:text-[2.75rem] font-black tracking-tighter leading-none`**) showing weighted mastery `%` (or avg score) flush above a crisp slim progress bar with subtle `80%` mastery threshold tick, paired with **Zeigarnik Open-Loop framing** (e.g., when below target: `"再攻克 3 个知识点达 80% 稳过线"` rather than passive counts).
  3. **Pure Number-Unit Separation + Fogg 1-Click Triggers on Secondary Cells**: Remaining cells (`Due Cards`, `Unresolved Errors`, `Best Exam Score` / `Collections & Graph`) display clean `text-2xl sm:text-3xl font-bold` pure digits with muted right-baseline unit (`张`, `题`, `%`), applying **Dark Cockpit restraint** (neutral ink when `0`, semantic accent ONLY when actionable items `> 0`) plus a crisp hover arrow cue (`去复习 →` / `打包重刷 →`).

### 2.2 Exam Diagnostic Report Hero & Peak-End Arc (`src/components/exam/ExamDiagnosticWorkspace.tsx`)
- **Business Goal**: Honest low-anxiety diagnosis -> instant root-cause spotting -> energized 1-click remediation.
- **Upgrades**:
  1. **Score Hero Typographic Scale Break ("破形")**:
     - Expand the 4-column KPI bar into an **asymmetric `lg:grid-cols-12` diagnostic ribbon**:
       - Cell 1 (`lg:col-span-4` — **Exam Score Hero**): Oversized **`text-4xl sm:text-5xl font-black tracking-tighter leading-[0.88]`** in semantic threshold ink (`>=80%` `text-sem-ok`, `60-79%` `text-sem-warn`, `<60%` `text-sem-core`), resting tight against a crisp 3px semantic score progress baseline at the bottom edge of the metric block! Right next to it sit the subordinate fraction (`earned/total` in `text-xs font-mono`) and prominent delta badge (`+6% 较上次`).
       - Cells 2–4 (`lg:col-span-8`, 3 equal sub-cells): Subordinate **`text-2xl font-bold`** pure numerals with explicit micro-comparators:
         - `True Mastery %`: explicitly shows the **Lucky-Guess Gap** (`-8% 蒙对虚高` in amber when `scorePct - trueMasteryPct >= 5`, else crisp `零蒙对水分` in neutral/ok);
         - `Avg Focus Time`: shows pure `XXs` + pace cue vs. paper budget (`较预算快 12%` / `偏慢`);
         - `Engaged Answer Rate`: pure `XX%` + `answered/total 已答`.
  2. **Peak-End Rule — Constructive "Peak" Highlight Pill (`data-testid="exam-report-peak-highlight"`)**:
     - Derive deterministically from `activeReport` (zero AI latency!): automatically highlight the student's strongest dimension on this attempt — e.g., highest-scoring question type (`>= 80%`), top mastered concept, or positive score jump (`deltaFromHistoryPct > 0`) — displayed calmly alongside `Loss breakdown` as a balanced **Strength Anchor** (`本卷高光：...`) to preserve Bandura Self-Efficacy.
  3. **Peak-End Rule — Forward-Looking "End" Closure Action Strip (`data-testid="exam-report-closing-action"`)**:
     - At the bottom of the diagnostic workspace (after item analysis), add a sleek, calm closing action summary (`本卷复盘收口建议`): summarizes the top 1–2 concrete next steps (e.g., `"先花 3 分钟攻克失分最多的「KV-Cache 显存计算」并重刷 4 道错题"`) with **direct 1-click BJ Fogg CTA buttons** (`强化本场薄弱闪卡` / `打开错题本复盘`).

### 2.3 Global Analytics Dashboard KPIs (`src/components/retention/AnalyticsDashboard.tsx`)
- **Business Goal**: Long-term mastery calibration, memory retention confidence, and workload balancing.
- **Upgrades**:
  1. **Strict Swiss Number-Unit Separation**:
     - KPI 1 (`Course Mastery`, `lg:col-span-4` focal anchor): oversized **`text-3xl sm:text-4xl font-extrabold tracking-tight`** pure `%` with compact progress underline + `已评 X/Y · 均分 Z`.
     - KPI 2 (`Memory Retention`): pure **`text-2xl sm:text-3xl font-bold`** `%` + **Tufte Target Comparator** right beside it (`目标 ${targetPct}%` + `+Δ%` / `-Δ%`达标差值).
     - KPI 3 (`Review Load`): pure **`text-2xl sm:text-3xl font-bold`** digit (`{dueTodayCount}`) + muted baseline unit (`张今日到期`) + hover arrow (`开始复习 →`), zero prose prefix inside the digit!
     - KPI 4 (`Study Focus`): pure **`text-2xl sm:text-3xl font-bold`** digit (`{currentStreakDays}`) + muted baseline unit (`天连续`) + `近7日有效 X 分钟`.
  2. **Dark Cockpit Restraint**: Neutral ink for calm metrics (`dueTodayCount === 0`, on-target retention); accent ink lights up strictly for actionable pressure or milestone strength.

### 2.4 Cross-Exam Longitudinal Trajectory Framing (`src/components/retention/ExamArchiveLongitudinalPanels.tsx`)
- **Business Goal**: Reinforce personal growth trajectory (Self-Efficacy) and isolate stubborn regressions cleanly.
- **Upgrades**:
  - Upgrade the Same-Paper Longitudinal summary KPI strip with clear **Swiss Number-Unit Separation** and prominent **Personal Growth Delta** (latest vs. first score delta & stubborn-error recovery count highlighted with Mastery Framing copy: `"已修复 X 道历史错题"` / `"待闭环 Y 道顽固题"`).
  - Ensure all 4 upgraded data modules stay 100% consistent across Light & Dark themes with zero card nesting violations and zero `audit:ui` regressions.

## 3. Verification Criteria
- `MasteryDashboard`: Unified asymmetric KPI strip with oversized mastery anchor (`>= text-4xl`), zero 4-card fragmentation, Zeigarnik open-loop subtitle, and clean pure digits.
- `ExamDiagnosticWorkspace`: Oversized semantic-colored Exam Score hero (`text-4xl sm:text-5xl`), lucky-guess gap micro-comparator, deterministic `exam-report-peak-highlight` callout, and `exam-report-closing-action` closure strip.
- `AnalyticsDashboard`: Pure digit-only hero slots (zero `今日到期`/`连续` prose mixed into large number font) + explicit retention target comparator (`目标 XX%`).
- `ExamArchiveLongitudinalPanels`: Clear personal growth delta + Mastery Framing recovery counters.
