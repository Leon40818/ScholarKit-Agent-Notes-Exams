# Spec 01：全局几何对齐、页签滚动条根治、挖空划词体验与检索栏净化

## 1. 问题定位与跨页同类隐患矩阵

| 编号 | 现象与用户反馈 | 源码根因 | 组件展廊/字典排查出的同类隐患 |
| :--- | :--- | :--- | :--- |
| **B1** | 错题页签栏 & 学习分析页签栏右侧出现竖向滚动条 (`▲\|▼`) | `src/components/ui/underline-tabs.tsx:71` 仅写 `overflow-x-auto` 未写 `overflow-y-hidden`，而激活底条（L121）用 `-bottom-px` 向下溢出 1px，触发 CSS Overflow 自动把 `overflow-y` 算为 `auto` | ① `src/components/ui/workflow-stepper.tsx:59,134` 完全同款 `overflow-x-auto` + `-bottom-px`；② 全站 13 处 `<UnderlineTabs>` 消费者；③ `ClozeStudioModal.tsx:1114` 横向工具条 |
| **B2** | 批注抽屉卡片右边界比上方筛选/调色盘按钮短一节 | `src/styles/tokens.css:347-349` 的 `.sk-scroll-pane` 全局设置了 `scrollbar-gutter: stable;`，在 Windows 经典滚动条下永久扣出 ~17px 槽宽 + `p-3.5`（14px）= 31px，上方固定头仅 `px-3.5`（14px） | 全仓 27 个文件 40+ 处 `sk-scroll-pane` 中「上固定条 vs 下滚动体」均有不同程度右边界错位：`ConceptAnnotationsPanel`、`ContextDrawer`、`AiMemoryDrawer`、`AiMessageStream`、`CommandPalette`、8 大主弹窗 `.sk-modal-body` |
| **B3** | 试卷分析报告主体宽度与顶部组件不一致（图 7 明显内缩） | `ExamDiagnosticWorkspace.tsx:994` 自带 `mx-auto max-w-[78rem] px-4`，嵌套在 `AnalyticsDemoApp.tsx` (`max-w-6xl px-4 sm:px-6`)、`AnalyticsDashboard.tsx` (`max-w-6xl`) 或 `ExamWorkbench.tsx` (`AppShell <main px-4 sm:px-8>`) 时发生**双重水平 padding** 与 `max-w-*` 错配 | ① `AnalyticsDemoApp` + `AnalyticsDashboard` + `ExamWorkbench` 三处嵌套 `ExamDiagnosticWorkspace`；② `FlashcardSession.tsx:1622` (`max-w-[940px]`) vs 沉浸顶栏 L1785 (`max-w-[920px]`) 差 20px；③ `ExamDiagnosticWorkspace.tsx:1753,1841` 与 `AnalyticsDashboard.tsx:2333` 等 **7 处漏网 `bg-surface p-0.5` 手写滑块** |
| **B4** | 知识点挖空文字难以划词选中，悬停显示点击手型光标 | `tokens.css:841` 对明文态 `.sk-cloze` 也强制 `cursor: pointer;`；`RichHtml.tsx:625` 仅判断 `sel.isCollapsed`，未防拖拽位移与双击/三击选词 | 讲义 `KnowledgeCard`、侧栏 `ContextDrawer` 知识卡、`CollectionsView` 收藏卡片、闪卡正面/背面 `.sk-cloze` |
| **B5** | 搜索中心「本课 / 全部」含义模糊，右侧 `×` 不美观 | `CommandPalette.tsx:1318-1330` 文案写「本课 / 全部」（易误解为当前单条笔记）；L1354 放了多余 `cmdk-close-btn` `×` 图标 | 多课程场景下文案缺乏课程码/数量锚点；遮罩点击与 `Esc` 已能自然关闭 |
| **B6** | 左侧栏多课程切换器名称被生硬截断；原生下拉弹框与全站组件风格割裂难看 | `AppShell.tsx:1113` 使用裸原生 `<select>`：在 Windows 浏览器下展开为 OS 灰黑直角菜单，且框内长课程名直接硬截断无法悬停查看完整标题 | 全仓扫描共命中 **17 个文件、36 处** 原生 `<select>`（含 `ExamDiagnosticWorkspace` 场次切换、`CollectionsInlineFilterPanel`、`GraphInlineFilterPanel`、`SemanticBubbleGraph`、`ErrorNotebook`、`DateFilterSortBar`、`DeckSettingsDialog`、`SvgCharts`、`DataLedgerTable`、`ListPaginationBar` 及 AI 设置/提示词/记忆抽屉） |
| **B7** | 严禁使用 Emoji 表情包充当 UI Icon，全站必须统一线性图标 | 全仓扫描发现 `ConceptAnnotationsPanel.tsx:486` 仍残留 `💬` 文案图标；原 Spec 02 草案亦误用 `🔥3` 示例 | 需全站建立「100% 线性图标（`strokeWidth={1.75}` Lucide 或定制线性 SVG）、零 Emoji UI Icon」硬守卫并写入 `audit:ui` CI 检查 |

---

## 2. 精确修复设计

### 2.1 页签栏与步骤条零竖向滚动条 (`underline-tabs.tsx` + `workflow-stepper.tsx` + `tokens.css`)
- 在 `tokens.css` 新增 `.sk-no-scrollbar`（隐藏 Chrome/Edge/Firefox 视觉微滚动条，保留横向滚轮与触屏滑动能力）。
- `UnderlineTabs`：容器改为 `overflow-x-auto overflow-y-hidden sk-no-scrollbar`；底部指示条统一改为 `bottom-0`（严禁 `-bottom-px` 越出父框 1px），使纵轴溢出恒为 `0px`。
- `WorkflowStepper`：同步改为 `overflow-x-auto overflow-y-hidden sk-no-scrollbar` 且激活条用 `bottom-0`。
- `ClozeStudioModal.tsx:1114`：追加 `overflow-y-hidden sk-no-scrollbar`。
- **CI 守卫升级**：`scripts/audit-ui-consistency.ts` 增加规则拦截 `overflow-x-auto` 容器内同时存在 `-bottom-px` 或缺 `overflow-y-hidden` 的回归。

### 2.2 批注卡片与全站 `sk-scroll-pane` 右边界精准对齐
- 改造 `tokens.css` 中 `.sk-scroll-pane`：
  - 移除无差别的 `scrollbar-gutter: stable;`（根除 Windows 经典滚动条永久 17px 错位断层）；
  - 配置 6px 极细自适配滚动条（`scrollbar-width: thin;` + `::-webkit-scrollbar { width: 6px; height: 6px; }`，透明轨道 + 极淡圆角滑块，深浅主题双适配）。
- 逐一校齐固定头与滚动列表水平内边距：
  - `ConceptAnnotationsPanel.tsx`：头部 `px-3.5` 与滚动列表 `px-3.5 py-3` 保持同轴对齐，卡片右边界与上方调色盘按钮严格对齐；
  - `ContextDrawer.tsx`、`AiMemoryDrawer.tsx`、`CommandPalette.tsx` 核对头/体 `px-*` 统一。

### 2.3 全站容器宽度基准对齐与漏网滑块清零
- `ExamDiagnosticWorkspace.tsx`：新增 `embedded?: boolean` 属性（默认 `false`）：
  - `embedded={true}`（被 `AnalyticsDemoApp`、`AnalyticsDashboard`、`ExamWorkbench` 挂载时）：根节点使用 `w-full space-y-5 pb-12`（**零多余 `max-w-*`、零重复 `px-4`**），完全继承外层外壳宽度与水平边距，确保报告主体与顶部导览栏/页头 **左右 0px 错位对齐**；
  - 独立挂载时保持 `mx-auto max-w-6xl space-y-5 px-4 py-5 pb-16`。
- `ExamWorkbench.tsx:1264`：移除与 `AppShell <main px-4 sm:px-8>` 叠加的多余 `px-4`。
- `FlashcardSession.tsx`：准备台与电商网格统一 `max-w-5xl`（`1024px`），沉浸学习态顶部微栏与闪卡主体统一 `max-w-[940px]`（消除 `940px` vs `920px` 的 20px 错位）。
- **漏网野生滑块清零**：将扫描出的 7 处 `bg-surface p-0.5` 手写切换条（`ExamDiagnosticWorkspace.tsx:1753,1841`、`AnalyticsDashboard.tsx:2333`、`AiSettingsDialog.tsx:4035`、`AgentSkillPicker.tsx:253`、`DiagramViewport.tsx:302`、`ImageViewport.tsx:352`、`MediaInspector.tsx:212`）统一收敛为 `<SegmentedControl>`，并扩展 `scripts/audit-ui-consistency.ts` 同步守卫 `bg-surface p-0.5`！

### 2.4 挖空明文态流畅划词 + 单击切换零冲突 (`tokens.css` + `RichHtml.tsx`)
- **分态光标**：
  - `.sk-cloze` 默认（明文显示态与已揭晓态 `[data-revealed="true"]`）：`cursor: text; user-select: text; -webkit-user-select: text;`；
  - 遮挡态（`.sk-cloze-masked .sk-cloze:not([data-revealed="true"])`、`.sk-cloze[data-local-masked="true"]`）：显式设置 `cursor: pointer; user-select: none;`（以及 `::after` 胶囊保持 `cursor: pointer`）。
- **指针拖拽与双击选词门禁 (`RichHtml.tsx`)**：
  - `pointerDownPosRef` 在 `handlePointerDown` 记录 `{ x: e.clientX, y: e.clientY }`；
  - `handleClick` 命中 `.sk-cloze` 时，若满足以下任一条件立即放行不切换遮挡：
    1. `window.getSelection()` 非折叠（已选中任何字符）；
    2. `Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4`（用户进行了鼠标拖选）；
    3. `e.detail >= 2`（用户双击选词或三击选句）；
  - 仅在纯单点（位移 ≤ 4px、零选区、`e.detail === 1`）或键盘 `Enter`/`Space` 时切换显示/遮挡！
  - `title` 文案更新为：`单击切换遮挡 / 答案 · 拖选或双击可选中文字删除挖空`（英文对应更新）。

### 2.5 搜索中心语义澄清与去冗余关闭按钮 (`CommandPalette.tsx`)
- 多课程范围切换文案升级：
  - `'course'` 项：当前课程有 `code` 时显示 **`仅 ${activeCourse.meta.code}`**（无 code 时显示 `当前课程` / `This Course`），tooltip 显示完整课程名（如 `仅检索当前课程「AI301 · ...」的全部章节、习题与批注`）；
  - `'all'` 项：显示 **`全部课程 (${courses.length})`** / **`All Courses (${courses.length})`**，tooltip 说明跨全部已加载课程联合检索。
- 移除顶行右侧突兀的 `cmdk-close-btn` (`×`) 按钮，保留点击遮罩背景退出、`Esc` 退出与输入后的「清空」按钮；核对相关测试确保无对 `cmdk-close-btn` 的硬断言冲突。

### 2.6 全站共享 `<UnifiedSelect>` 与 `<HoverMarqueeText>`（多课程切换器重构 + 清零 36 处丑陋原生 `<select>`）
- **新增 C10 基础原语 `<UnifiedSelect>`**（`src/components/ui/unified-select.tsx`）：
  - 基于项目既有 `document.body` Portal（`--z-nested-popover: 48`）+ `useStackedAnchoredPopover` 视口防裁切自动上下翻转 + `PopoverOwnerContext` 嵌套防自关 + `usePopoverEscapeStack` LIFO `Esc`；
  - 完整无障碍与键盘契约：`role="combobox"` / `aria-expanded` / `aria-controls` + `role="listbox"` / `role="option"` / `aria-selected` + `ArrowUp/Down/Home/End/Enter/Space` 导航与焦点回退；
  - 统一视觉规范：圆角 `rounded-xl border border-border-strong bg-surface shadow-xl`、紧凑条目（支持自定义 `renderOption` / `renderTriggerValue` / 图标 / 次级徽章 / 选中态 Lucide `<Check>` 线性对勾）、`size: '2xs' | 'xs' | 'sm' | 'md'` 适配工具栏与表单全场景；
  - **跨浏览器 100% 一致**：不依赖实验性 `appearance: base-select`（Firefox 尚未支持），全平台呈现一致的纸墨美学下拉列表。
- **新增 `<HoverMarqueeText>`**（`src/components/ui/hover-marquee-text.tsx`）：
  - 通过 `ResizeObserver` 精准测量 `scrollWidth > clientWidth + 1`；仅当文字真实溢出截断时，在触发器或菜单项悬停/聚焦态以恒定速率（`36px/s`）平滑横向往返滚动展示完整名称（支持 `prefers-reduced-motion: reduce` 柔和降级），未溢出短文本零动画零抖动。
- **左侧栏课程切换器重构（`AppShell.tsx:1113`）**：
  - 替换为 `<UnifiedSelect>` + `<HoverMarqueeText>`：
    - 触发框内：课程码微徽章（如 `AI301`）+ 悬停平滑横向滚动播放完整课程名 + 线性 `<ChevronDown>`；
    - 展开面板（`min-w` 跟随或适度宽于触发器，自动防右边缘裁切）：每门课程清晰展示「课程码 + 完整换行课程名（绝不硬截断！）+ 单元/知识点计数微标 + 选中线性 `<Check>`」。
- **全仓 17 文件 36 处原生 `<select>` 全面迁移**：
  - **Tier A（主工作台与筛选排序 · 16 处）**：`AppShell`（课程切换器）、`ExamDiagnosticWorkspace`（历史场次）、`CollectionsInlineFilterPanel`（3 处）、`GraphInlineFilterPanel`（2 处）、`SemanticBubbleGraph`（3 处）、`ErrorNotebook`（4 处）、`DateFilterSortBar`、`DeckSettingsDialog`、`SvgCharts`（2 处）、`DataLedgerTable`、`ListPaginationBar` 及新 `FlashcardCatalogGrid`；
  - **Tier B（AI 设置/提示词/记忆抽屉 · 20 处）**：`AiMediaEmbeddingSettingsTab`（8 处）、`AiPromptManagerDialog`（5 处）、`AiSettingsDialog`（3 处）、`AiMemoryDrawer`（2 处）、`AiMessageCard`（2 处）；
  - **CI 守卫升级**：`scripts/audit-ui-consistency.ts` 增加规则禁止业务组件新增裸原生 `<select>`，确保持久一致性。

### 2.7 全站 100% 线性图标铁律与残留 Emoji 清零
- 清理 `ConceptAnnotationsPanel.tsx:486` 残留的 `💬` 文案字符；
- 明确写入设计宪章与组件展廊：全站 UI Icon 一律采用 `strokeWidth={1.75}`（紧凑微标 `1.75–2`）线性图标（Lucide 线性集，若无语义贴合图标则手绘同规范 24×24 `stroke="currentColor" fill="none"` 线性 SVG），**绝对禁止使用任何彩色 Emoji 表情包充当图标**；
- 在 `scripts/audit-ui-consistency.ts` 新增静态扫描规则：禁止 `src/components/` 与 `src/demo/` JSX 文本/字面量中出现 `\p{Extended_Pictographic}` 彩色表情符号（白名单仅放行注释或明确数学/方向符号如 `↔`）。

## 3. 验收标准
- Windows 下 `ErrorNotebook`、`AnalyticsDashboard`、`AiSettingsDialog` 全部页签/步骤条均无任何竖向滚动条。
- `ConceptAnnotationsPanel` 批注卡右缘与上方调色盘按钮对齐误差 ≤ 2px。
- `AnalyticsDemoApp`、`AnalyticsDashboard` 历史报告、`ExamWorkbench` 交卷报告上下组件左右边界完全齐平。
- 知识卡明文挖空悬停为文本光标 `I-beam`，从首字拖选/双击选词 100% 流畅不误折叠，纯单击准确切换遮挡。
- 搜索中心显示明确课程范围（如 `仅 AI301` / `全部课程 (3)`）且无右侧 `×`。
- 左侧栏课程切换器与全站全部 36 处下拉框均切换为 `<UnifiedSelect>`，零原生 OS 灰黑弹框；课程名称超长时悬停平滑横向滚动展示完整名称，展开菜单完整显示不截断。
- `pnpm run audit:ui` 扫描全仓确认 `0` 处原生 `<select>`、`0` 处 Emoji UI Icon。
