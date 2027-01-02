# Spec 01: 5-Tier Visual Information Hierarchy Codification & Post-Hairline Top Control-Flow Spacing

- **Version**: `v1.0.0`
- **Owner Track (Swarm)**: `w489-hierarchy-spacing`
- **Owned Files**:
  - `docs/visual-design-psychology-guidelines.md` (Upgrade from `v1.1` to `v1.2`: add **Chapter 10: 5-Tier Visual Information Hierarchy Encoding System** + **Chapter 11: Composite Component Hierarchy Refactoring Guide** + upgrade Post-CI checklist to **V1–V16**)
  - `src/components/retention/FlashcardSession.tsx` (Tighten setup-phase top header + exam banner + borderless filter bar + catalog toolbar spacing after hairline removal)
  - `src/components/retention/CollectionsView.tsx` (Align top header + borderless filter bar spacing to compact control-flow rhythm; also align collection card metadata tags with 5-tier hierarchy)
  - `src/components/retention/ErrorNotebook.tsx` (Align top header + borderless filter bar spacing + elevate error frequency/mastery status ahead of question-type tag with tinted type semantics)
  - `src/components/retention/AnalyticsDashboard.tsx` (Tighten top header-to-tab-to-content spacing where hairlines were removed)

## 1. Root-Cause Findings

1. **Missing Unified 5-Tier Information Hierarchy Encoding Specification**:
   - While `docs/visual-design-psychology-guidelines.md` v1.1 codified Gestalt restraint, Scale Break, Data-Ink Ratio, and Educational Psychology, it lacked an explicit **5-Tier Signal Priority Matrix** (`Core -> Key -> Secondary -> Info -> Background`) defining how **Color Saturation/Luminance**, **Spatial Reading Gravity (Top-Left F-Pattern Entry)**, **Area/Scale Weight**, **Iconographic/Border Weight**, and **Gestalt Clustering** work together so learners instantaneously sense priority without reading labels.
   - As a direct consequence, composite cards across Flashcards, Error Notebook, and Collections placed high-urgency learning states (`易忘 ×N`, `薄弱`) at the bottom footer while giving muted gray badges to top-left metadata.

2. **Overly Loose Top Control-Flow Spacing After Hairline Removal (Screenshot 3)**:
   - `<PageSheet padding="standard">` enforces `space-y-8` (`32px`) between direct children (`src/components/ui/page-sheet.tsx:27`).
   - In `FlashcardSession.tsx:2305-2560`, Group 1 (`space-y-4`, `16px`) wraps the header, pre-exam cram pill, and `InlineCollapsibleFilterBar` (which itself adds `py-1.5`), and then `<PageSheet>` adds another `32px` gap (`~38–42px` visual void!) before `FlashcardCatalogGrid`'s `共筛选出 22 张闪卡` action bar.
   - Once the `border-y` hairlines were removed in v4.8.8, that `38px+` gap above/below the borderless pill bar made the top header + filter bar + result toolbar feel disconnected and wasted valuable above-the-fold height.
   - Same visual looseness affects sibling `PageSheet` views (`CollectionsView`, `ErrorNotebook`, `AnalyticsDashboard`) where header + borderless filter bar + first content block form one continuous "top control flow".

## 2. Design & Technical Specification

### 2.1 Upgrade `docs/visual-design-psychology-guidelines.md` to `v1.2`
Add two durable chapters and extend the Post-CI checklist:
- **Chapter 10 — 5-Tier Visual Information Hierarchy Encoding System (五阶视觉信息层级与传达编码体系)**:
  | Tier | Semantic Role | Color & Saturation | Spatial Position (LTR F-Gravity) | Area & Weight | Border / Symbol Weight | Clustering Rule |
  | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
  | **L1 Core (核心)** | Urgent bottleneck, primary decision, single CTA (`易忘 ×N`, hero score/countdown, primary action button) | Maximum semantic contrast & saturation (vivid brand or tinted-strong semantic core fill) | Prime entry anchor: Top-Left slot #1 of cards, Hero right/top focal anchor | Highest typographic weight (`font-semibold`/`font-black`) or largest area/scale break | Solid fill or crisp heavy semantic border + bold linear icon (`1.75px`) | Stands first in cluster (index 0) or isolated solo anchor |
  | **L2 Key (重点)** | Main content title, mastery state (`薄弱`/`已掌握`), exam importance (`S/A`), user personal mark (Flag/Star) | Clear semantic hue, medium-high contrast (tinted surface + crisp ink) | Card headline, Top-Left slot #2, Top-Right personal corner | Medium-large scale (`13.5–15px` bold title) or compact mono badge | Clean `1px` tinted border or subtle left accent spine | Anchored directly behind L1 status or flanking headline |
  | **L3 Secondary (次要)** | Structural taxonomy (`概念 / 挖空 / 错题 / 个人`), secondary filters, supporting controls | **Low-saturation distinct semantic hue** (soft tint + hairline border, strictly quieter than L1/L2) | Top-Left slot #3, secondary control bar | Compact height (`h-5` / `h-8`), `font-medium` | Thin hairline border + light `1.75px` semantic icon | Grouped closely beside L2 with tight `gap-1.5` |
  | **L4 Info (信息)** | Background telemetry (`巩固中 · 9次`, module breadcrumb, schedule interval, counts, hints) | Neutral muted gray (`text-muted-foreground`), zero color tint | Card footer, sub-caption beneath title, peripheral margins | Small scale (`10–11.5px`), regular weight, `tabular-nums` | **Borderless plain text** (never wrap L4 telemetry in competing pills!) | Tucked cleanly in footer or breadcrumb line |
  | **L5 Background (背景)** | L0 canvas, L1 `<PageSheet>`, subtle container frames, dimmed non-focused graph peers | Near-neutral lowest luminance contrast | Full-bleed canvas / outer frame | Bounding footprint only | Subtle hairline (`border-border/75`) or transparent | Frames clusters silently |
- **Chapter 11 — Composite Component Hierarchy Audit & Spacing Calibration (复合组件层级对照与无发丝线间距修正)**:
  - Codify the **Top Control-Flow Compression Rule**: while genuinely distinct analytical/content sections inside `<PageSheet>` maintain `28–32px` (`space-y-8`) separation, a **borderless top control flow** (`Page Header + Status Pill + Flat Filter Bar -> Result Action Bar`) is ONE functional intake sequence and should use tight graduated gaps:
    - Header title + subtitle + inline status pill: `8–10px` (`space-y-2.5`);
    - Header block -> borderless `InlineCollapsibleFilterBar`: `12–14px` (`mt-3`);
    - Borderless `InlineCollapsibleFilterBar` -> immediate result count/sort toolbar or list header: `16–20px` (`space-y-4` / `mt-4`) rather than `32–42px`!
  - Document the cross-page composite card header standard (Flashcard Grid, Masonry Skim, Error Notebook, Collections).
- **Chapter 9 Checklist Extended to `V1–V16`**:
  - **V15 (5-Tier Signal Priority & Top-Left Entry)**: On cards and composite rows, does the learner's highest-priority state (`易忘/薄弱/已掌握`) occupy Top-Left index 0 ahead of taxonomy (`概念/挖空/错题`), with L3 taxonomy clearly color-differentiated yet quieter than L1/L2 and L4 telemetry borderless?
  - **V16 (Zero HUD Collision on Interactive Canvases)**: On Knowledge Graph / Bubble Graph canvases, does clicking any edge or bottom-right node keep the node itself, its floating inspector bar, the bottom-right zoom toolbar, and the minimap 100% overlap-free?

### 2.2 Top Control-Flow Spacing Calibration & Sibling Composite Card Hierarchy
1. **`FlashcardSession.tsx` (Setup Phase)**:
   - Group the Header + Pre-Exam Cram Pill + `FlashcardInlineFilterPanel` cleanly with tightened `space-y-2.5` between header & cram pill and `pt-1` into the borderless filter bar; wrap Header + Filter + `FlashcardCatalogGrid` inside a tighter top control transition (`space-y-5` / `20px` on setup `<PageSheet>` or explicit `space-y-4` between filter bar and catalog toolbar, preserving `space-y-8` only before truly separate lower sections).
   - Visually verify that the gap between `考前加密复习中` -> `今日到期 22` filter row -> `共筛选出 22 张闪卡` action bar looks crisp, compact, and brings more flashcard content above the fold!
2. **`CollectionsView.tsx` & `AnalyticsDashboard.tsx`**:
   - Tighten header-to-borderless-filter-bar gap (`space-y-3` / `space-y-4` instead of inflated `32–40px` voids) while preserving `32px` (`space-y-8`) between distinct major content sections below.
   - In `CollectionsView.tsx`, verify concept/card rows follow L1/L2 mastery/flag priority before L3 module/type tags and borderless L4 metadata.
3. **`ErrorNotebook.tsx`**:
   - Tighten top header-to-borderless-filter-bar gap matching `FlashcardSession` & `CollectionsView`.
   - Audit error-item card headers: ensure high-urgency error status (`高频错 ×N` / `未攻克` / `蒙对`) leads Top-Left index 0 ahead of question type (`单选`/`多选`/`简答`), and give question-type badges subtle L3 tinted semantics instead of flat uniform gray.

## 3. Verification Criteria
- `docs/visual-design-psychology-guidelines.md` bumped to `v1.2` with Chapters 10–11 and V1–V16 checklist.
- Flashcard setup top vertical void (Header -> Cram Pill -> Filter Row -> Catalog Action Bar) visibly tightened (`~10–16px` steps instead of `38px+` gaps), matched consistently across `CollectionsView`, `ErrorNotebook`, and `AnalyticsDashboard`.
- Zero `typecheck` or `audit:ui` regressions.
