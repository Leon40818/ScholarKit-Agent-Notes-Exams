# Spec 04 · 复习设置页签跳变根治、分界虚线美学精修与发布验收

## 1. 根因定位
1. **页签跳变 Bug（100% 实证锁定）**：
   - `src/components/retention/flashcards/DeckSettingsDialog.tsx:316-331` 将 `setTab(resolveDialogTab(initialTab))` 放在依赖 `[deckSettings.customFormula, deckSettings.schedulingMode, deckSettings.learningStepsMinutes, open, initialTab]` 的同一个 `useEffect` 中；
   - 用户在「界面与操作栏」Tab 拖拽条目、拖动虚线或点小眼睛/上下箭头时，触发 `onSaveDeckSettings` → `normalizeFsrsDeckSettings` 生成新数组引用 `learningStepsMinutes` → 立即重跑该 `useEffect` → 因 `open === true` 且 `initialTab === 'schedule'`，强行将页签跳回第一个 Tab！
2. **`>-------<` 分界虚线美学与交互欠打磨（图 3 实拍）**：
   - 虚线右侧多出的 `↑ ↓` 按钮既丑陋又与下方条目右侧的 `↑ ↓` 产生视觉冗余；键盘用户完全可以直接聚焦到虚线本身后按方向键 `ArrowUp / ArrowDown` 调整高度；
   - 当前虚线宽度与条目内齐平，且中央文字套了一层 `border-dashed rounded-full` 虚线胶囊，形成双重虚线套盒，同时上下 `my-1.5 py-1` 间距略松散。

## 2. 修复方案
- **W4-T1（根治页签跳变 + 横向排查其余多 Tab 弹窗）**：
  - 在 `DeckSettingsDialog.tsx` 中用 `prevOpenRef` 拆分为两个完全正交的 `useEffect`：
    1. 仅在 `open` 从 `false → true` 打开边沿时初始化 `setTab(resolveDialogTab(initialTab))` 与重置拖拽瞬态；
    2. 另一独立 `useEffect` 仅同步 `formulaDraft` 与 `stepsDraft`（依赖 `stepsKey = (deckSettings.learningStepsMinutes ?? [1, 10]).join(',')` 字符串稳定值），绝不触碰 `tab`！
  - 横向排查 `ClozeStudioModal.tsx`、`FlashcardDetailEditModal.tsx`、`AppearanceDialog.tsx`、`AiSettingsDialog.tsx` 等所有多 Tab 弹窗，确认不存在同类因配置保存重渲染把页签打回首 Tab 的缺陷。
- **W4-T2（精修 `>-------<` 分界虚线：无多余箭头 + 键盘方向键 + 略宽嵌入圆角三角缝隙 + 去文字胶囊 + 紧致间距）**：
  - **彻底删除虚线右侧的 `↑` 与 `↓` 按钮**；
  - 为 `rail-more-divider` 添加 `tabIndex={0}`、`role="separator"`、`aria-orientation="horizontal"`、`aria-valuemin={0}`、`aria-valuemax={railLayout.order.length}`、`aria-valuenow={railLayout.moreDividerIndex}` 及 `onKeyDown`：
    - `ArrowUp` → `moveRailDividerTo(index - 1)`
    - `ArrowDown` → `moveRailDividerTo(index + 1)`
    - `Home` → `moveRailDividerTo(0)`
    - `End` → `moveRailDividerTo(order.length)`
    - 聚焦时呈现精致 `focus-visible:ring-2 focus-visible:ring-primary/40` 轮廓与 tooltip 提示「拖动或选中后按 ↑/↓ 键调整分界位置」；
  - **宽度略超出条目并嵌入圆角三角缝隙**：给分界线外层容器加负水平边距 `-mx-1.5`（左右各略宽于 `rounded-lg` 条目约 6px），左端 `>` 与右端 `<` 精准对齐并轻嵌进上下条目圆角形成的左右三角空隙；
  - **去掉中央文字虚线胶囊边框**：改为纯实底无边框文字 `<span className="shrink-0 bg-surface px-1.5 text-[10px] font-medium text-muted-foreground leading-none">...</span>` 悬浮于一条完整灰色虚线之上，零双层虚线套盒；
  - **收紧垂直边距**：压紧条目间距并令分界线采用 `h-4 -my-0.5`（或极紧凑 `py-0`），使左右箭头紧贴上下条目圆角形成紧凑精密的嵌合观感。
- **W4-T3（CI 守卫 + v32 回归测试 + 全量 `verify:release` + GitHub Pages 重部署与归档）**：
  - 更新 `audit:ui`、展廊/功能字典/Storybook、新增 `tests/v32-v485-masonry-demo-filter-rail.test.ts`；
  - 通过全量 `pnpm run verify:release`，推送 `origin/fix/v4.8-bugfix`、触发 `pages.yml` 部署并实测 4 个线上地址 HTTP 200，最后严格归档计划且确认主工作区 `F:\大学课程\笔记模板` 与 `origin/main` 零变动。
