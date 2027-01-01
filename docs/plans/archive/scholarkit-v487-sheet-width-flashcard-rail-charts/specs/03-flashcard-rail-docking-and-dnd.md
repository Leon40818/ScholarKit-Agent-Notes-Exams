# Spec 03 · 闪卡操作栏多方位停靠（上/下/左/右）与单/双轨展开 + 无跳变 Pointer 拖拽重构

> 对应 Wave 3（`W3-T1`, `W3-T2`）· 解决用户图 8 及操作栏拖拽反馈。

---

## 1. 问题根因定位

1. **短卡遇上全展开右侧单列操作栏极不协调（图 8）**
   - 文件：`src/components/retention/flashcards/VerticalFeedStage.tsx:911-1046`
   - 根因：桌面端操作栏硬编码为唯一形态——右侧单列纵向排列（`w-14 flex-col`）。展开 11 个操作 + 收起 + 撤回共 13 个圆按钮时总高超 700px，遇到仅 340–400px 高的短题卡时，右侧长棍拖出半屏、底端大量空洞，鼠标移动路径极长。
2. **复习设置「操作栏」拖拽体验极差（跳位 + 双重半透明重影）**
   - 文件：`src/components/retention/flashcards/DeckSettingsDialog.tsx:1779-1904`
   - 根因 A（空隙突增跳位）：`{draggingRailItem && (<div className="h-2 rounded-full ..." />)}` 在拖拽开始瞬间给 12 个插槽各凭空塞入 `h-2` + `space-y-1`（合计 +144px），整个列表瞬间往下崩塌跳位，落点全错。
   - 根因 B（双半透明重影）：HTML5 原生 `draggable` 自动生成半透明拖拽幽灵，同时原列表项又设 `opacity-50`，两个半透明块重叠遮挡，用户无法判断真实放置结果。

---

## 2. 技术设计方案

### 2.1 `W3-T1`：扩展 `FlashcardRailLayoutConfig` + `VerticalFeedStage` 4 方位 × 单/双轨自适应布局
- **数据模型向后兼容升级**（`src/lib/fsrs-session.ts`）：
  ```ts
  export type FlashcardRailDockPosition = 'right' | 'left' | 'top' | 'bottom';
  export type FlashcardRailExpandMode = 'single' | 'split';

  export interface FlashcardRailLayoutConfig {
    order: FlashcardRailActionId[];
    hiddenIds: FlashcardRailActionId[];
    moreDividerIndex: number;
    /** 停靠方位：纵向 right/left，横向 top/bottom（默认 'right'） */
    dockPosition?: FlashcardRailDockPosition;
    /** 展开模式：single 单行/单列，split 双行/双列（默认 'single'） */
    expandMode?: FlashcardRailExpandMode;
  }
  ```
  - `normalizeFlashcardRailLayout` 严格校验并默认补齐 `dockPosition: 'right'`, `expandMode: 'single'`，旧 IndexedDB 数据 100% 兼容零迁移风险。
- **`VerticalFeedStage.tsx` 四方位 × 单/双轨渲染契约**：
  - **纵向停靠（`dockPosition: 'right' | 'left'`）**：
    - `left` 停靠时通过 `flex-row-reverse`（或主从顺序）将操作轨稳固置于闪卡左侧；`right` 置于右侧；
    - **`expandMode === 'single'`**：单列竖排（常态 -> 水平发丝线 -> 更多 -> 收起 -> 底部圆形撤回）；
    - **`expandMode === 'split'`（双列，专门治好短卡长棍病！）**：
      - 未展开时保持精炼单列（常态按钮 + 更多 + 底部圆形撤回）；
      - 展开「更多」（或当 `moreIds.length === 0` 且总按钮数 `> 6` 时自动均衡分为主副双列！）后，以紧凑 2 列并排（主列在靠卡内侧、展开次列在靠外侧，中间以一根柔和纵向发丝线 `border-l border-border/70` 隔开），操作栏总高瞬间缩减近 50%，完美贴合短卡高度！
  - **横向停靠（`dockPosition: 'top' | 'bottom'`）**：
    - `top` 停靠在闪卡正文上方居中紧凑横轨；`bottom` 停靠在闪卡正文下方（翻面后紧贴 4 档熟练度评分栏下方或同轴整合，不遮挡卡片主体）；
    - 保持一致的**圆形线性图标按钮 + 短字标签**语言与圆形撤回同构按钮（置于横轨最右侧，以竖向发丝线隔开）；
    - **`expandMode === 'single'`**：单行紧凑横向排列（`flex-wrap justify-center`），展开「更多」时在同一行续排（以竖向发丝线分隔，末尾显示收起按钮）；
    - **`expandMode === 'split'`**：展开「更多」时在下方**另起第二行**紧贴展示（以水平发丝线隔开，双行整齐紧凑），且「全部常态显示（0 折叠）」且按钮较多时也支持双行均匀折排。
  - **快捷键与窄屏保底**：所有 4 种方位均不挂载 `data-sk-popover`、不阻断 `Space/Enter/←/→/J/K/1–4`；`< 840px` 移动端维持顺手底部拇指区工具栏。

### 2.2 `W3-T2`：`DeckSettingsDialog`「操作栏」Tab 方位/双轨配置 + 无跳变 Pointer Events 拖拽重构
- **新增方位与单/双轨直观配置条**：
  - 使用物理弹簧 `<SegmentedControl>` 两组紧凑控件：
    1. **停靠方位**：`左侧` / `右侧` / `上方` / `下方`（带方向小图标）；
    2. **展开形态**：纵向时显示 `单列展开` / `双列展开`，横向时自动联动显示 `单行展开` / `双行展开`；
  - 左侧**实时预览区**同步真实反映当前选定的方位（纵左/纵右/横上/横下）与单/双轨效果（未展开态 vs 展开态对照预览）。
- **彻底重构拖拽交互（零跳动 + 零半透明重影）**：
  - **彻底移除 HTML5 `draggable` 与拖拽期插入 `h-2` DOM 节点的反模式**，改用纯 Pointer Events 拖拽引擎（`onPointerDown` + `setPointerCapture` + `pointermove` + `pointerup` + `pointercancel`，4px 移动阈值防误触点击小眼睛/上下箭头）：
    1. **列表高度 100% 锁定零抖动**：拖拽全过程中列表项间距保持恒定，绝不动态增删占位 DOM；
    2. **单一清晰视觉分层**：
       - 原始槽位：保持高度不变，渲染为干净轻柔的**虚线空位槽**（`border-dashed border-primary/40 bg-primary-soft/15`，文字隐去而非半透明重影）；
       - 鼠标跟随项：渲染一个 `fixed pointer-events-none z-[var(--z-popover)]` 的**100% 实心不透明悬浮卡片**（`bg-surface border-primary shadow-xl scale-[1.01]`），与鼠标抓点精准对齐；
       - 落点指示线：在目标插入边界以 **`absolute inset-x-0 -top-[2px] h-[2px] bg-primary`** + 左侧 6px 实心圆点（**零文档流占位高度**）清晰标出最终落点；
    3. **灰色虚线分界线（`>-------<`）同走 Pointer Events**：拖动时实心浮标跟随，目标插槽精准蓝线指示；聚焦后 `↑ / ↓ / Home / End` 键盘微调 100% 保留。

---

## 3. 验收标准
- `VerticalFeedStage` 4 方位（左/右/上/下）× 2 展开态（单轨/双轨）全部可用，短卡开启双列或上下横向停靠时视觉高度匀称、无大面积空洞；
- `DeckSettingsDialog` 拖拽任意按钮或 `>-------<` 分界线时，列表总高度变化 `=== 0px`（零跳动）、无双半透明重影、松手精准落位且实时更新左侧预览与刷卡页。
