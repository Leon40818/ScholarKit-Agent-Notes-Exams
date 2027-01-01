# Spec 03: Multi-Style Sticky Flashcard Action Rail (Rect Horizontal, Hairline-Free Staggered Vertical) & High-Visibility DnD Drop Rail

- **Version**: `v1.0.0`
- **Owner Track (Swarm)**: `track-c-rail-sticky-and-dnd`
- **Owned Files**:
  - `src/lib/study-storage.ts` (extend `FlashcardActionRailConfig` with `railStyle` preference + safe legacy migration)
  - `src/components/retention/flashcards/VerticalFeedStage.tsx`
  - `src/components/retention/FlashcardSession.tsx` (unified sticky topbar + top horizontal action ribbon merge, bottom sticky dock integration; coordinate cleanly with Track A/B)
  - `src/components/retention/flashcards/DeckSettingsDialog.tsx` (new horizontal/vertical rail style picker, live preview update, and outrigger/chevron DnD drop indicator; coordinate modal sizing/centering with Track D)

## 1. Root-Cause Findings

1. **Horizontal Rail Uses Tall Circular Buttons + Wraps Prematurely (Screenshot 1)**:
   - `VerticalFeedStage.tsx:968-1030` reuses circular `w-12` icon-above-label buttons (`~58px` tall) in horizontal dock mode, clamps to `max-w-[780px]`, and in `expandMode === 'split'` forces a hard 2-row split (`primaryIds` row + horizontal line + `secondaryIds` row) even though there is abundant horizontal width!
2. **Horizontal `top` / `bottom` Docks Are NOT Sticky**:
   - `dockPosition === 'top'` sits in scrolling document flow above the card (`VerticalFeedStage.tsx:1042`) — scrolls out of sight on long cards!
   - `dockPosition === 'bottom'` sits below the card (below the sticky rating dock) — forces users to scroll to the very bottom of long cards just to click Flag/Annotate/Edit!
3. **Vertical Double-Column Rail Has Redundant Hairlines, Excess Gap & No Staggered Honeycomb Option (Screenshot 2)**:
   - `VerticalFeedStage.tsx:947-955` injects `border-l border-border/70` between the two columns and `border-t border-border/60` above Undo. Per the Gestalt Implied-Boundary principle, circular buttons already form clear edges — hairlines add visual clutter and bloat width.
4. **Action Rail Settings Drag-and-Drop Drop Line Obscured by Opaque Floating Card**:
   - `DeckSettingsDialog.tsx:2109-2116` renders `rail-drop-indicator` at `inset-x-0` (exact same width as the row). Because the solid opaque `rail-drag-floating-card` hovers directly over the cursor at full width, it hides the short insertion line right underneath it!

## 2. Design & Technical Specification

### 2.1 Extended Action Rail Schema (`src/lib/study-storage.ts`)
Add orientation-aware visual styles while remaining 100% backward-compatible with existing `dockPosition` (`'right' | 'left' | 'top' | 'bottom'`) and `expandMode` (`'inline' | 'split'`):
```ts
export type FlashcardVerticalRailStyle =
  | 'circle-single'        // 圆形单列（展开向下延续）
  | 'circle-double'        // 圆形双列对齐（无发丝线、紧凑列距）
  | 'circle-staggered'     // 圆形双列交错（蜂窝嵌合，短卡首选！）
  | 'compact-rect';        // 紧凑矩形纵列（图标+文字横排，窄侧栏风格）

export type FlashcardHorizontalRailStyle =
  | 'rect-ribbon'          // 矩形工具条单行（自动铺满可用宽度再柔和折行，默认推荐！）
  | 'rect-double'          // 矩形工具条双行（主区 + 展开区清晰分层）
  | 'icon-strip';          // 极简纯图标紧凑横条（高密度快捷工具栏，悬停提示）

export interface FlashcardActionRailConfig {
  visibleOrder: FlashcardRailActionId[];
  hiddenIds: FlashcardRailActionId[];
  primaryCount: number;
  dockPosition?: FlashcardRailDockPosition;       // default 'right'
  expandMode?: FlashcardRailExpandMode;           // default 'inline' (kept in sync with style)
  verticalStyle?: FlashcardVerticalRailStyle;     // default derived from expandMode ('circle-staggered' when 'split', else 'circle-single')
  horizontalStyle?: FlashcardHorizontalRailStyle; // default 'rect-ribbon'
}
```
- Migration rule: Legacy saved configs without `verticalStyle` / `horizontalStyle` cleanly hydrate (`horizontalStyle: 'rect-ribbon'`, `verticalStyle: expandMode === 'split' ? 'circle-staggered' : 'circle-single'`). Keep `expandMode` synchronized for backward compatibility with existing tests (`expandMode = style === 'circle-double' || style === 'circle-staggered' || style === 'rect-double' ? 'split' : 'inline'`).

### 2.2 Horizontal Action Bar: Rectangular Buttons, Smart Auto-Fill & True Sticky Integration
1. **Rectangular Toolbar Buttons (NOT Circles!)**:
   - In `dockPosition === 'top' | 'bottom'`, render sleek rectangular horizontal toolbar buttons (`h-8 rounded-lg border px-2.5 inline-flex items-center gap-1.5 text-xs font-medium`), matching Word/Notion ribbon ergonomics:
     - `rect-ribbon`: Single continuous horizontal flow spanning the **full available card/stage width** (`w-full max-w-[var(--sk-flashcard-card-max-width,880px)]`). All visible buttons (primary + expanded secondary + Undo) sit seamlessly on **one clean horizontal line** when space permits (`flex-wrap items-center justify-center gap-1.5`), only wrapping naturally if the viewport is genuinely too narrow! Zero premature 2-row forced breaks!
     - `rect-double`: Two crisp tight rows (`gap-1.5`) — Row 1 primary rectangular buttons, Row 2 secondary rectangular buttons when expanded (zero full-width horizontal divider line between them — implied rectangular contours separate them cleanly!).
     - `icon-strip`: Ultra-compact `h-8 w-8 rounded-lg` rectangular icon-only buttons with crisp `title` / tooltip and live active-state highlight + badge dot.
   - Mastery ring button in horizontal mode stays a matching rectangular button (`h-8 rounded-lg`) displaying compact mastery level badge + label (`3 · 一般`), opening the 5-sector radial wheel anchored cleanly without clipping (above when `bottom`, below when `top`).
2. **True Ergonomic Sticky Placement (Fitts's Law)**:
   - **When `dockPosition === 'top'` (Word-Style Unified Sticky Top Ribbon)**:
     - Move the top horizontal action bar right into a **unified sticky top header shell** (`sticky top-0 z-20 bg-background/92 backdrop-blur-md border-b border-border/70`) together with `flashcard-immersive-topbar`!
     - Structure: Row 1 = Slim progress/timer/settings micro-bar (`flashcard-immersive-topbar`); Row 2 = Compact rectangular action ribbon (`data-testid="flashcard-desktop-action-rail"`, `data-dock-position="top"`), neatly centered to `max-w-[var(--sk-flashcard-card-max-width,880px)]`.
     - Result: Scrolling down a long multi-screen card keeps BOTH progress/timer AND all card actions pinned at the top of the viewport like Microsoft Word / Google Docs!
   - **When `dockPosition === 'bottom'` (Unified Sticky Bottom Floating Dock)**:
     - Render the horizontal rectangular action bar **inside the same `sticky bottom-3 z-20` floating dock** as the 4-level mastery rating controls (never stranded at the bottom of a 2000px card!).
     - **Unflipped state**: Single sleek floating glass dock at viewport bottom showing the rectangular action bar (plus subtle "点击卡片或按空格翻面" micro-cue or direct rating toggle).
     - **Flipped state**: Unified compact 2-tier floating bottom dock (`rounded-2xl border border-border/85 bg-surface/95 backdrop-blur-md shadow-lg px-3 py-2.5 space-y-2`):
       - Top tier: 4-button FSRS rating bar (`重来 / 困难 / 良好 / 容易`) for immediate primary action;
       - Bottom tier: Compact rectangular action strip (flag / mastery / star / annotate / edit / undo — zero redundant divider if buttons form implied edge, or ultra-subtle `pt-1.5` spacing).
     - Always within thumb/mouse reach regardless of scroll depth!

### 2.3 Vertical Action Rail: Hairline-Free, Tight Spacing & Honeycomb Staggered Interlocking
1. **Remove ALL Redundant Hairlines**:
   - Delete `border-l border-border/70` between vertical columns (`VerticalFeedStage.tsx:947`).
   - Delete `border-t border-border/60` above Undo (`VerticalFeedStage.tsx:954`).
   - Tighten 2-column horizontal gap from `gap-2` + hairline padding down to crisp **`gap-1.5`** (or `gap-x-1` for staggered mode!).
2. **4 Vertical Layout Styles**:
   - `circle-single`: Clean single column of circular buttons (`w-10 h-10` circle + 11px label below).
   - `circle-double`: Clean aligned 2-column circles (no vertical hairline, tight `gap-x-1.5 gap-y-2`, Column 1 = primary, Column 2 = expanded secondary + toggle).
   - `circle-staggered` (**蜂窝交错双列**): Column 2 applies a half-pitch downward offset (`mt-[28px]`, exact half of a circle+label item pitch ~`56px`) and tight negative/minimal column gap (`-ml-0.5` / `gap-x-1`), so every circle in Column 2 nests directly into the concave triangular valley between two adjacent circles in Column 1! Visually organic, more compact horizontally, and effortlessly distinguishable as primary vs. secondary without needing a divider!
   - `compact-rect`: Vertical column of sleek rectangular buttons (`h-8 w-[84px] rounded-lg px-2 justify-start gap-1.5`), ideal for users who prefer text-first vertical toolbars.
3. **Hero Card Width Unblocked (Coordinate with Spec 02)**:
   - Replace every hardcoded `max-w-[780px]` in `VerticalFeedStage.tsx` with `max-w-[var(--sk-flashcard-card-max-width,880px)]` so the card + sticky rating dock + horizontal ribbon all faithfully scale with `narrow / standard / wide / full`!

### 2.4 Action Rail Settings DnD: Unmistakable Outrigger Drop Indicator (`DeckSettingsDialog.tsx`)
- Root issue: `rail-drop-indicator` (`inset-x-0`) was completely masked by the solid full-width floating card hovering over the list.
- Fix:
  1. **Extended Outrigger Drop Rail (`-left-4 -right-4`)**: Extend the insertion indicator `16px` beyond BOTH the left and right edges of the item list (add `px-5` breathing gutter on the sortable list container so nothing clips!).
     - Render a crisp `3px` high-contrast `bg-primary` beam with subtle glow (`shadow-[0_0_8px_color-mix(in_srgb,var(--primary)_55%,transparent)]`) AND prominent inward-pointing solid triangular chevrons (`▶` on `-left-4`, `◀` on `-right-4`) + small glowing end-caps sitting **outside** the floating card's horizontal silhouette — 100% visible at all times even when the floating card sits squarely over the row center!
  2. **Slightly Compacted & Crisp Floating Drag Card**: Give `rail-drag-floating-card` `w-[calc(var(--drag-row-w)-24px)]` (centered horizontally on the row, `12px` inset on each side) + vertical offset slightly upward by `-8px` so the pointer tip aligns right next to the live landing gap AND both outrigger chevrons + beam wings protrude unmistakably on left and right!
  3. **Adjacent Neighbor Subtle Glow**: Highlight the top/bottom border edge of the exact neighbor row touching the drop slot (`border-b-primary/60` or `border-t-primary/60`) while strictly preserving **`0px` list height change** (zero layout jump!).
  4. **Style Selector + Live Preview Upgrade**: In `DeckSettingsDialog` Action Rail tab, show:
     - Dock position selector (`右侧 / 左侧 / 顶部粘滞 / 底部粘滞`);
     - Context-adaptive **Rail Style Selector**:
       - When `left`/`right` selected: 4 vertical styles (`圆形单列`, `圆形双列对齐`, `圆形双列交错`, `紧凑矩形纵列`);
       - When `top`/`bottom` selected: 3 horizontal styles (`矩形单行工具条`, `矩形双行工具条`, `极简纯图标横条`);
     - Updated live preview rendering faithful rectangular buttons for horizontal modes, staggered honeycomb preview for `circle-staggered`, and zero hairlines!

## 3. Verification Criteria
- Horizontal `top` mode renders rectangular buttons merged in the sticky top header (stays visible when scrolling long cards); does not wrap prematurely when stage width fits all buttons on one row.
- Horizontal `bottom` mode co-docks rectangular buttons inside the sticky bottom floating dock (accessible without scrolling to card bottom, both unflipped and flipped).
- Vertical double-column modes contain **zero** `border-l` / `border-t` hairlines between columns or above Undo; `circle-staggered` visibly offsets Column 2 by half-pitch into Column 1 gaps.
- Dragging any row or the fold divider in `DeckSettingsDialog` keeps `0px` list height jitter AND clearly displays protruding left/right outrigger chevrons + glowing drop beam outside the floating card.
