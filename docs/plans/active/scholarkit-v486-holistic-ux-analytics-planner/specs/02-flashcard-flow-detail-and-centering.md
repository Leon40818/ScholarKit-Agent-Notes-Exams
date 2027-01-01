# Spec 02 · 闪卡沉浸流式整页滚动、圆形撤回同构、筛选居中对齐与双源可折叠详情页

## 1. 缺陷定位（实证锁定）
1. **大片留白浪费 + 卡片内嵌套滚动条**（图 8）：
   - `VerticalFeedStage.tsx:690` 硬编码 `h-[min(74dvh,640px)] overflow-hidden`，且内嵌 `<FlashcardCardFace>` 使用默认 `scrollMode="internal"`；在宽屏/高屏上卡片下方空出近 200px 空白，而长解析却被锁死在小卡片内部滚动！
2. **「撤回 1/5」按钮形态破坏视觉同构**（图 8）：
   - `VerticalFeedStage.tsx:969-990` 将撤回按钮放在 `rounded-2xl` 方形药丸盒里且把文字塞进框内；而上方 10 个按钮全部是 `h-10 w-10 rounded-full` 圆形图标按钮 + 按钮下方居中文字。
3. **沉浸精读筛选弹窗视觉偏左**：
   - `FlashcardSession.tsx:2972` 使用 `fixed inset-0 flex items-center justify-center`，按完整浏览器视窗居中而未扣除 `--sk-left-sidebar-offset`（桌面端 256px），导致相对右侧闪卡中轴线整体偏左 ~128px。
4. **闪卡详情页编辑区无折叠切换**：
   - `FlashcardDetailEditModal.tsx:167` 固定以 `56% / 44%` 双栏平铺，从首页商品网格或考前瀑布流只想快速通读正反面时，右侧大段编辑表单挤压了预览阅读宽度。

## 2. 修复与升级方案

### W2-T1 · 沉浸精读整页流式滚动 + 底部固定熟练度栏 + 右侧栏粘性跟随 + 圆形撤回同构
- **整页自然流式展开（`VerticalFeedStage.tsx`）**：
  - 废除 `feed-hero-card` 的固定高度 `h-[min(74dvh,640px)] overflow-hidden`，改为 `min-h-[380px]` 自然随内容增高，`<FlashcardCardFace>` 显式传入 `scrollMode="flow"`；长解析、多公式、代码与对比表在主页面流畅展开，零卡内二次滚动条、零浪费留白！
- **底部固定熟练度操作栏**：
  - 翻面后的 4 档熟练度评分栏（`feed-back-split-bar`）提升至卡片外部底部，采用 `sticky bottom-3 z-20 mx-auto w-full max-w-[780px] rounded-2xl border border-border-strong/80 bg-surface/95 px-3 py-2.5 shadow-lg backdrop-blur-md`（未翻面时显示轻巧的底部快捷键提示条），保证无论卡片内容滚动到哪一段，4 档评分按钮始终触手可及，且主容器底部预留安全留白防止遮挡正文末尾！
- **右侧单轴圆形操作轨高度跟随**：
  - `feed-single-axis-rail` 取消固定 `h-[min(74dvh,640px)]`，改为 `sticky top-16 self-start max-h-[calc(100dvh-6rem)]`，在用户向下浏览长闪卡时平滑跟随视窗保持在黄金手边位置。
- **撤回按钮 100% 圆形同构**：
  - 移除 `rounded-2xl` 方形药丸容器，将 `feed-flow-up-btn` 重构为与上方按钮完全一致的 `w-12 flex-col items-center gap-0.5` 结构：
    - 圆形 40px（窄高屏 36px）图标按钮（`<RotateCcw className="h-4 w-4" strokeWidth={1.75} />`）；
    - 当 `visibleUndoSteps > 0` 时在圆形右上角叠加精致角标（`1/5` ~ `5/5`，`rounded-full bg-surface-subtle border border-border px-1 font-mono text-[9px]`）；
    - 按钮下方居中显示 `text-[10px]` 短文案「撤回 / Undo」。

### W2-T2 · 沉浸筛选弹窗扣除左侧栏光学居中（及全站同类居中巡检）
- `FlashcardSession.tsx:2972` 的 `flashcard-immersive-filter-backdrop` 改为：
  - `fixed inset-y-0 right-0 left-[var(--sk-left-sidebar-offset,0px)] z-[var(--z-modal)] flex items-center justify-center bg-black/45 p-3 sm:p-4 backdrop-blur-[1.5px]`（桌面端精确对齐主工作区与闪卡中轴线；移动端 `--sk-left-sidebar-offset` 自动为 `0px`）；
- 横向核查全站其他在主区上方弹出的筛选/快速面板，确认均遵循统一的 `--sk-left-sidebar-offset` 对齐基准。

### W2-T3 · 闪卡详情页右侧编辑面板可折叠 + 双源完全独立记忆状态
- 扩展 `FlashcardDetailEditModalProps` 新增 `entrySource?: 'browse' | 'immersive_edit'`（默认 `'browse'`）：
  - **浏览入口（`'browse'`：首页商品网格 / 考前瀑布流速览点击卡片）**：
    - 右侧编辑面板展开状态持久化至独立键 `scholarkit:fc-detail-browse-editor-open:v1`（**默认 `false` 折叠**）；
    - 折叠时隐藏右侧编辑列，左侧预览区自然铺满 `100%` 弹窗宽度（双面对照宽屏舒展阅读体验极佳！）；
    - 弹窗顶部操作区提供清晰线性按钮 `data-testid="fc-detail-toggle-editor-btn"`（「展开编辑」/「收起编辑」）；用户在 A 卡点展开后，切到 B 卡保持展开，直到再次点收起。
  - **精读编辑入口（`'immersive_edit'`：沉浸精读右侧操作栏点「编辑」）**：
    - 每次打开强制默认展开编辑面板（`true`），用户当次手动折叠/展开**绝不写入、绝不干扰 `'browse'` 的持久记忆状态**；
    - 同步调整 `FlashcardSession.tsx` 呼出详情弹窗时显式区分传递 `entrySource="browse"`（商品网格 / 瀑布流）与 `entrySource="immersive_edit"`（精读单轴操作栏编辑按钮，或点击编辑先直通详情页/工坊的统一入口）。
