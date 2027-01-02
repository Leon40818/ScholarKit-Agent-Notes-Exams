# Spec 05: Minimal Icon-Strip Parity (Vertical & Horizontal Square/Circle) & Tab-Scoped Dynamic PageInfoButton

- **Version**: `v1.0.0` (Added in Plan `v1.1.0`)
- **Owner Track (Swarm)**:
  - Rail Minimal Icon Shapes: `w489-rail-icons` (`src/lib/fsrs-session.ts`, `src/components/retention/flashcards/DeckSettingsDialog.tsx`, coordinate `VerticalFeedStage.tsx` cleanly — assign `VerticalFeedStage.tsx` to `w489-flashcard-tags` OR `w489-rail-icons` with zero overlap!)
  - Tab-Scoped `PageInfoButton`: `w489-tab-info` (`src/components/ui/page-info-button.tsx`, `src/lib/tab-info-guides.ts`, and all multi-tab settings modals & drawers!)

## 1. Supplement 1: Vertical & Horizontal Minimal Icon-Strip + Square / Circle Icon Shape

### 1.1 Schema Extension (`src/lib/fsrs-session.ts`)
- Extend `FlashcardVerticalRailStyle` to include **`'icon-strip'`**:
  ```ts
  export type FlashcardVerticalRailStyle =
    | 'circle-single'      // 圆形单列
    | 'circle-double'      // 圆形双列对齐
    | 'circle-staggered'   // 圆形双列交错
    | 'compact-rect'       // 紧凑矩形纵列
    | 'icon-strip';        // 极简纯图标纵列 (NEW!)

  export type FlashcardHorizontalRailStyle =
    | 'rect-ribbon'        // 矩形单行工具条
    | 'rect-double'        // 矩形双行工具条
    | 'icon-strip';        // 极简纯图标横条

  export type FlashcardRailIconShape = 'square' | 'circle'; // 方形极简 | 圆形极简 (NEW!)
  ```
- Add `iconShape?: FlashcardRailIconShape` (default `'square'`) to `FlashcardRailLayoutConfig`.
- Update `normalizeFlashcardRailLayout()` to preserve `'icon-strip'` in `verticalStyle` and normalize `iconShape` (`'square' | 'circle'`, default `'square'`), maintaining 100% backward compatibility with legacy configs.

### 1.2 UI & Rendering (`VerticalFeedStage.tsx` & `DeckSettingsDialog.tsx`)
1. **Settings Controls (`DeckSettingsDialog.tsx`)**:
   - Vertical style selector adds **`极简纯图标`** (`icon-strip`) alongside the 4 existing styles.
   - **Contextual Progressive Disclosure (Hick's Law)**: Whenever the active orientation's style is `'icon-strip'` (either Horizontal `极简纯图标横条` OR Vertical `极简纯图标纵列`), display a clean inline sub-control right below/beside the style picker:
     - Label: `图标形状` (`Icon shape`)
     - `<SegmentedControl size="xs">`: **`方形极简` (`square`, rounded-lg)** | **`圆形极简` (`circle`, rounded-full)**
   - **Dual-State Live Preview**: Faithfully renders both vertical and horizontal minimal icon-strip buttons in square (`rounded-[5px]`) or circle (`rounded-full`) geometry, with zero text labels and crisp collapsed/expanded states!
2. **Immersive Stage Rendering (`VerticalFeedStage.tsx`)**:
   - **Horizontal `icon-strip`**:
     - `square`: `h-8 w-8 rounded-lg` icon-only buttons + matching `h-8 w-8 rounded-lg` `RadialMasteryRing` compact trigger (`32×32px` strict parity!).
     - `circle`: `h-8 w-8 rounded-full` icon-only buttons + matching `h-8 w-8 rounded-full` `RadialMasteryRing` compact trigger (`32×32px` strict parity!).
   - **Vertical `icon-strip`**:
     - Ultra-sleek narrow vertical column (`gap-1.5`, zero hairlines, rich `title`/`aria-label` tooltip + active badge dot):
     - `square`: `h-9 w-9 rounded-lg` icon-only buttons + matching `h-9 w-9 rounded-lg` `RadialMasteryRing` trigger + matching `h-9 w-9 rounded-lg` Undo button.
     - `circle`: `h-9 w-9 rounded-full` icon-only buttons + matching `h-9 w-9 rounded-full` `RadialMasteryRing` trigger + matching `h-9 w-9 rounded-full` Undo button.

## 2. Supplement 2: Tab-Scoped Dynamic `<PageInfoButton>` Across All Multi-Tab Pages, Modals & Drawers

### 2.1 Upgraded `<PageInfoButton>` Primitive (`src/components/ui/page-info-button.tsx`)
Keep the trigger button permanently anchored in its existing location (zero spatial drift!), while upgrading its content engine to track the **active tab**:
```ts
export interface TabScopedInfoGuide {
  /** Tab display name shown in modal badge & button hover tooltip */
  tabLabel: string;
  /** Optional override title (defaults to `<pageTitle> · <tabLabel>`) */
  title?: string;
  /** 1. 能做什么 (What this tab manages) */
  what: string;
  /** 2. 能达到什么效果 (Concrete learning / UX outcome) */
  outcome: string;
  /** 3. 怎么做 (2-4 actionable step-by-step instructions) */
  how: string[];
  /** Optional extra tips / shortcuts */
  tips?: string[];
}
```
- Extend `PageInfoButtonProps` (100% backward-compatible with existing `summary` / `sections` callers!):
  - `tabGuides?: Record<string, TabScopedInfoGuide>`
  - `activeTabKey?: string`
- **Behavior when `tabGuides` + `activeTabKey` are provided**:
  1. Trigger button remains in the exact same position, with dynamic `title` tooltip (`当前页签说明：${activeGuide.tabLabel}` / `Guide for current tab: ${activeGuide.tabLabel}`).
  2. Opening the info dialog automatically highlights the **active tab's dedicated guide** (`data-active-info-tab={activeTabKey}`) with a crisp 3-part scannable layout:
     - **能做什么（What）**：1-sentence scope summary;
     - **达到什么效果（Outcome）**：Clear learner/workflow benefit;
     - **怎么做（How）**：Numbered actionable steps (`1. ... 2. ... 3. ...`).
  3. At the top/bottom of the dialog, provide lightweight switcher pills for the **other tabs** of that same page/modal (pre-selected to `activeTabKey` upon opening!) so users immediately see the active tab's guide AND can peek at sibling tabs if curious — without leaving the dialog.

### 2.2 Full-App Multi-Tab Inventory Coverage (100% Audited Surfaces)
Create a clean central guide library `src/lib/tab-info-guides.ts` (bilingual `zh` / `en`, plain learner-friendly language with zero developer jargon) and wire into ALL multi-tab surfaces:

| Category | Component | Tabs Dynamically Covered | Action |
| :--- | :--- | :--- | :--- |
| **Settings Modals (Priority!)** | **`DeckSettingsDialog.tsx`** | 复习节奏与预设 / 界面与操作栏 / 高级公式与引擎 | Upgrade existing `<PageInfoButton>` to dynamic `tabGuides` + `activeTabKey` |
| **Settings Modals (Priority!)** | **`AppearanceDialog.tsx`** | 配色主题 / 三域排版 / 标注与色标 / 界面语言 | **Add `<PageInfoButton>`** beside dialog title with 4-tab dynamic `tabGuides` |
| **Settings Modals (Priority!)** | **`AiSettingsDialog.tsx`** | 服务商与密钥 / 对话模型与上下文 / 记忆与检索 / 多模态嵌入等主分区 | **Add `<PageInfoButton>`** beside dialog title dynamically tracking active settings section/tab |
| **Settings Modals** | **`AiPromptManagerDialog.tsx`** | 全部模板 / 笔记精读 / 刷题诊断 / 闪卡记忆等页签 | **Add `<PageInfoButton>`** with dynamic `tabGuides` |
| **Settings Modals** | **`ExportCenterDialog.tsx`** | 导出备份 / AI 知识包 / 恢复导入等页签 | **Add `<PageInfoButton>`** with dynamic `tabGuides` |
| **Settings Modals** | **`ShortcutHelpDialog.tsx`** | 全局导航 / 阅读学习 / 刷卡与模考等分组页签 | **Add `<PageInfoButton>`** with dynamic `tabGuides` |
| **Core Multi-Tab Pages** | **`AnalyticsDashboard.tsx`** | 学习概览 / 测验诊断档案 / 薄弱盲区 / AI 诊断报告 | Upgrade existing `<PageInfoButton>` to 4-tab dynamic `tabGuides` |
| **Core Multi-Tab Pages** | **`ErrorNotebook.tsx`** | 待攻克错题与蒙对 / 已掌握归档等页签 | Upgrade existing `<PageInfoButton>` to dynamic `tabGuides` |
| **Core Multi-Tab Pages** | **`ConceptGraph.tsx`** | 学习先后路径图 / 语义气泡关联图 | Upgrade graph guide (`infoContent` / `PageInfoButton`) to dynamic per-view `What / Outcome / How` |
| **Composite Drawers / Studios** | **`ContextDrawer.tsx`** & **`AiMemoryDrawer.tsx`** & **`ClozeStudioModal.tsx`** | 右侧上下文抽屉（目录/批注/知识卡/习题/AI）、AI 记忆分类页签、闪卡工坊正面/背面 | Add compact icon-only `<PageInfoButton>` tracking each active tab! |

## 3. Supplement 3: Activity Heatmap & Embedded Horizontal Container Wheel-Scroll Chaining Fix

### 3.1 Root-Cause Evidence
- **`src/components/charts/SvgCharts.tsx:724`** (`ActivityHeatmapSvg`): wraps the daily heatmap SVG in `<div className="overflow-x-auto pb-1 sk-scroll-pane">`.
- **`src/styles/tokens.css:393-397`**: `.sk-scroll-pane` sets dual-axis `overscroll-behavior: contain;` (applying `overscroll-behavior-y: contain` in addition to `x`).
- **Chromium / CSS Overflow Spec Trap**: Setting `overflow-x: auto` forces the computed value of `overflow-y` from `visible` to `auto`, creating a vertical scroll container. Combined with `overscroll-behavior-y: contain`, Chromium blocks vertical wheel scroll chaining from bubbling up to the main page scroller — causing mouse-wheel scrolling anywhere over the heatmap stage to completely stall while scrolling works normally on every other chart block (because `ActivityHeatmapSvg` is the ONLY SVG chart in `SvgCharts.tsx` combining `overflow-x-auto` with `sk-scroll-pane`!).
- **Sibling Audit**: Also audit embedded in-flow sub-scrollers (`SvgCharts.tsx:141,2169`, `OlapCharts.tsx:3032`, `AnalyticsDashboard.tsx:2321,3571`) so in-flow horizontal containers never block vertical page scrolling and bounded in-page lists don't unexpectedly trap wheel chaining when scrolled to top/bottom.

### 3.2 Engineering Fix
- **Owned Files (`w489-scroll-fix` or `w489-masonry-weights` — zero overlap with other tracks!)**: `src/styles/tokens.css`, `src/components/charts/SvgCharts.tsx`, `src/components/charts/OlapCharts.tsx`.
1. **`src/styles/tokens.css`**:
   - Introduce `.sk-scroll-x-pane` specifically for in-flow horizontal scrollers:
     ```css
     .sk-scroll-x-pane {
       overflow-x: auto;
       overflow-y: hidden;
       overscroll-behavior-x: contain;
       overscroll-behavior-y: auto;
       scrollbar-width: thin;
       scrollbar-color: color-mix(in oklch, var(--muted-foreground) 32%, transparent) transparent;
     }
     ```
     (plus matching thin `::-webkit-scrollbar` rules, guaranteeing vertical wheel events ALWAYS pass through to the page scroller!).
   - Introduce `.sk-thin-scrollbar` (same sleek 6px scrollbar visuals WITHOUT `overscroll-behavior: contain`) for bounded in-page lists/tables inside long scrolling pages so reaching their top/bottom hands wheel scrolling cleanly back to the page; keep `.sk-scroll-pane` (`overscroll-behavior: contain`) strictly for true independent overlays (modals, drawers, sidebars, fixed split panes).
2. **`src/components/charts/SvgCharts.tsx` & `OlapCharts.tsx`**:
   - Replace `overflow-x-auto pb-1 sk-scroll-pane` at `SvgCharts.tsx:724` with `pb-1 sk-scroll-x-pane`.
   - Replace `sk-scroll-pane` on embedded in-page chart tables/lists (`SvgCharts.tsx:141,2169`, `OlapCharts.tsx:3032`) with `sk-thin-scrollbar` (`overscroll-behavior-y: auto`), and ensure `AnalyticsDashboard.tsx:2321,3571` in-page boxes also allow natural wheel chaining (coordinated with `w489-hierarchy-spacing`).

## 4. Verification Criteria
- Vertical flashcard rail exposes `'icon-strip'`, and BOTH horizontal & vertical `'icon-strip'` expose `'square'` (方形极简) & `'circle'` (圆形极简) shape toggle with faithful live preview and `32×32px` / `36×36px` pixel-accurate rendering.
- Switching tabs in `DeckSettingsDialog`, `AppearanceDialog`, `AiSettingsDialog`, `ExportCenterDialog`, `AnalyticsDashboard`, `ErrorNotebook`, `ContextDrawer`, `ClozeStudioModal`, etc. immediately updates `<PageInfoButton>`'s dynamic `What / Outcome / How` guide to match the active tab without moving the button.
- Live headless Edge CDP test hovers over 4 points inside `ActivityHeatmapSvg` (header, heatmap grid cells, insight card, legend) and dispatches `mouse.wheel(0, 400)` — verifying the main page container scrolls smoothly (`scrollTop` strictly increases on every single point!).
