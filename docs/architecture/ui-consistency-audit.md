# ScholarKit 全站组件原子拆解与 Tailwind CSS 跨页面一致性审计报告

> **审计基准**：`fix/v4.8-bugfix`（Wave 1–Wave 6 全部 16 项用户反馈修复完毕后，Wave 7 `G1` 收敛前后实测对比）  
> **覆盖范围**：全站 **9 大核心页面视图** + **全局外壳（顶栏 / 左右侧栏 / 抽屉）** + **15 个弹窗与抽屉** + 全仓 `src/components/` 与 `src/demo/` Tailwind CSS 反向聚类扫描。  
> **关联产物**：交互式原生 Storybook 工作室（`storybook.html` · `pnpm run dev:storybook`）、自动化审计脚本（`pnpm run audit:ui`）、双向功能字典（`docs/feature-ui-dictionary.md`）。

---

## 一、正向按页面逐页组件拆解（Top-Down Page Anatomy）

### 1.1 9 大页面视图核心骨架与控件位置一致性矩阵

| # | 页面视图 (`route.view`) | 页面标题区 & 说明入口 | 主筛选载体 | 互斥模式 / 视图切换 | 单项查验入口 | 列表分页 / 表格原语 |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **课程总览 (`dashboard`)** (`MasteryDashboard.tsx`) | `h1` + `<PageInfoButton>` | 无（总览仪表盘） | — | 跳转模块 / 抽屉 | — |
| **2** | **讲义学习 (`module`)** (`ModuleView.tsx` + `KnowledgeCard.tsx`) | `h1` + `<PageInfoButton>` | C10 载体 A：`AppShell` 顶栏 `<UnifiedFilterTrigger>` → 居中 `<ConceptFilterBar>`（已扣左栏偏移） | 顶栏 `<SegmentedControl>`（精读\|速记、纯英\|英+中\|双栏\|中文）；卡内局部语言可取消覆盖条 + `<MasteryRatingStrip>` | 关联习题 → `ContextDrawer` 单题抽屉；关联概念 → 概念抽屉；右轨 `<VerticalActionRail>` | 讲义流式卡片（无静默截断） |
| **3** | **智能记忆复习 (`flashcards`)** (`FlashcardSession.tsx` + `VerticalFeedStage.tsx`) | `h1` + `<PageInfoButton>`（开局态）→ 36px 沉浸微条（学习态） | C10 载体 B：`<FlashcardInlineFilterPanel>`（开局直显 / 学习态切入模态弹窗） | 统一横版沉浸舞台（已废除横/竖模式分裂）；复习设置内 `<UnderlineTabs>` + `<SegmentedControl>` | 原卡 → `ContextDrawer`；右轨 56px 单轴 + 邻列「更多」 | 暂停卡列表 `<ListPaginationBar>` |
| **4** | **练习与模考 (`exam`)** (`ExamWorkbench.tsx` + `QuestionCard.tsx`) | `h1` + `<PageInfoButton>` | 答题卡内 `<SegmentedControl>`（全部\|未答\|标旗） | 顶栏 `<SegmentedControl>`（练习\|模考）；题卡底部 `<SegmentedControl>`（确信\|犹豫\|蒙的） | 交卷后逐题报告 → `ContextDrawer` 单题抽屉（不丢报告态） | — |
| **5** | **考后多维诊断 (`exam` 报告 / `ExamDiagnosticWorkspace.tsx`)** | 报告头 + 分享/AI 动作 | 顶部活跃切片过滤条 + 表格内搜索/筛选 | 3 组图表视图切换全部收敛为 `<SegmentedControl size="xs">` + `OlapCharts` 2 组 `<SegmentedControl size="xs">` | 逐题表/图表下钻 → `ContextDrawer` 单题抽屉；概念 → 概念抽屉 | `<DataLedgerTable>` |
| **6** | **我的收藏夹 (`collections`)** (`CollectionsView.tsx` + `CollectionsInlineFilterPanel.tsx`) | `h1` + `<PageInfoButton>` | C10 载体 B：`<CollectionsInlineFilterPanel>`（空组隐藏防 `0/0`） | 顶栏定宽零位移挖空开关 + 内联揭晓横幅 | 概念卡 / 关联题 → `ContextDrawer` | `useListView` + `<ListPaginationBar>` |
| **7** | **错题与薄弱本 (`errors`)** (`ErrorNotebook.tsx`) | `h1` + `<PageInfoButton>` | C10 载体 B：双 Tab 各自挂载唯一 `<InlineCollapsibleFilterBar>` | 顶部 `<UnderlineTabs>`（错题本\|薄弱知识点）；薄弱卡复用 `<MasteryRatingStrip>` | 错题 → `ContextDrawer` 单题抽屉；薄弱点 → 概念抽屉 | `useListView` + `<ListPaginationBar>` |
| **8** | **学习分析 (`analytics`)** (`AnalyticsDashboard.tsx` + `SvgCharts.tsx`) | `h1` + `<PageInfoButton>` | 顶部 `<UnderlineTabs>`（总览\|历史试卷诊断） | `SvgCharts` 2 组热力图范围/周期全部收敛为 `<SegmentedControl size="xs">` | 历史报告「查看原题与解析」& 图表点击 → `ContextDrawer` 单题抽屉 | `<DataLedgerTable>` + `<ListPaginationBar>` |
| **9** | **知识图谱 (`graph`)** (`ConceptGraph.tsx` + `SemanticBubbleGraph.tsx` + `GraphInlineFilterPanel.tsx`) | 紧凑单行模式计数 + 动态图例 | C10 载体 B：`<GraphInlineFilterPanel>`（单搜索 + 单范围 + 单隐藏低优 + 单清空；右侧排行栏 0 重复筛选） | 顶栏 `<SegmentedControl role="tablist">`（学习先后路径\|语义关联气泡网） | 节点双击 / 底栏 `<GraphLockedNodeBar>` / 排行行 → `ContextDrawer` | 排行榜 `<ListPaginationBar>` |

### 1.2 全局外壳与 15 个核心弹窗/抽屉原子拆解

| 组件 | 载体形态 | 页签 / 步骤原语 | 表单与分区规范（C1/C9） | 关键一致性核验结论 |
| :--- | :--- | :--- | :--- | :--- |
| `AppShell.tsx` | 48px 顶栏 + 可调宽左右侧栏 | 顶栏 `<SegmentedControl>` ×2 + 定宽挖空 Toggle + `<UnifiedFilterTrigger>` | 常量几何 GPU 侧栏 + `role="separator"` 拖拽手柄 + 分组折叠 TOC | 顶栏遵循标准 Web 语义（中：视图滑块→辅助开关→筛选；右：检索 \| 偏好 \| 视口+AI）；0 变形按钮 |
| `ContextDrawer.tsx` | 非阻塞推拉/覆盖右抽屉 | `<UnderlineTabs>`（正文\|批注\|AI） | Tab 1 统一支持概念卡 + `<DrawerQuestionPreview>` 双向历史栈 | 关闭/切换 Tab 保留各条目滚动位置，0 丢上下文 |
| `CommandPalette.tsx` | 居中模态命令面板 | 课程范围 `<SegmentedControl>` | `hideClose` 自定义头 + 默认折叠 `<FilterSection>`（0 `<fieldset>`） | 快捷动作置顶且支持双语关键词匹配 |
| `DeckSettingsDialog.tsx` | 居中弹窗（复习设置） | `<UnderlineTabs>`（节奏与快捷\|自动标注\|公式引擎） | 全面发丝线去套盒 + `<SegmentedControl>` 快捷下一题绑定 + `<PageInfoButton>` | 消除「牌组设置」歧义命名；`learningStepsMinutes` 已补 UI |
| `ClozeStudioModal.tsx` | 分栏编辑弹窗 | `<UnderlineTabs>` + `<SegmentedControl>`（预览视图） | `sm:pl-5 sm:pr-12` 避让关闭 `×` + 100 步 Undo/Redo | 移除顶部冗余系统挖空勾选与重复 `<Palette>` |
| `ExportCenterDialog.tsx` | 居中弹窗 | `<UnderlineTabs>` | 全 6 组 `<fieldset>` 已收敛为 `<FilterSection>`；单 `<Palette>` | 0 嵌套圆角框，Sticky Footer 符合 C2 |
| `AppearanceDialog.tsx` | 居中弹窗 | `<UnderlineTabs>` + `<SegmentedControl>` ×3（主题/正文字号/AI 字号） | 字号双列已去外层灰底套盒，发丝线对称 | 13 主题 + 三域字体预览一致 |
| `AiSettingsDialog.tsx` | 5 步向导弹窗 | `<WorkflowStepper>` + `<UnderlineTabs>` + `<SegmentedControl>` | `<WriteOnlySecretInput>` 7 槽 + `<CollapsibleAdvancedSection>` | C7 写后禁显与 C6 渐进披露 100% 合规 |
| `AiMemoryDrawer.tsx` | 侧滑抽屉 | `<UnderlineTabs>` + `<SegmentedControl>`（仅本课\|跨课全局） | 发丝线列表 + `<ListPaginationBar>` | 原手写 `radiogroup` 滑块已收敛为 `<SegmentedControl>` |
| `AiPromptManagerDialog.tsx` | 居中弹窗 | `<UnderlineTabs>` | `.sk-modal-*` 三段骨架 | 合规 |
| `ConceptAnnotationsPanel.tsx` | 抽屉 Tab 2 | `<UnderlineTabs>` + `<UnifiedFilterPopover placement="anchored">` | 正文优先 + 底部折叠单胶囊切换色标；顶栏单 `<Palette>` | 消除卡片内重复色标条与重复 `<Palette>` |
| `ColorLegendEditorDialog.tsx` | 居中弹窗 | `<UnderlineTabs>` | 统一五色 `StudyColor` 顺序（红→黄→绿→蓝→紫） | 零预设语义词，IME 安全 `<= 10` 字素簇 |
| `ShortcutHelpDialog.tsx` | 居中弹窗 | `<UnderlineTabs>`（4 作用域） | 52 项快捷键（含闪卡 `J/K/←/→`） | 100% 源自 `src/lib/shortcuts.ts` |
| `ExamShareStudioDialog.tsx` | 居中弹窗 | — | `.sk-modal-*` 三段骨架 | 合规 |
| `MediaInspector.tsx` | 分栏 / 全屏媒体查验器 | — | 标题 `pr-10` 避让关闭钮 | 合规 |

---

## 二、反向基于 Tailwind CSS 样式聚类扫描与收敛台账（Bottom-Up Style Clustering）

通过全仓扫描 `src/components/` 与 `src/demo/` 的高频布局/交互样式，识别出 4 类历史漂移聚类并完成全量收敛：

### 聚类 1：野生手写分段滑块（`bg-surface-subtle p-0.5`）—— 15 处全量审计与清零

| 源码位置 | 交互语义 | 处置决策 | 收敛后真相源 |
| :--- | :--- | :--- | :--- |
| `AiMemoryDrawer.tsx:892` | 仅本课 / 跨课全局 2 态单选 | **重构收敛** | `<SegmentedControl>` |
| `OlapCharts.tsx:398, 790` | 难度阶梯/矩阵（3 态）、按单元/知识点（2 态） | **重构收敛** | `<SegmentedControl size="xs">` |
| `SvgCharts.tsx:522, 545` | 热力图 16w/365d（2 态）、按天/按周（2 态） | **重构收敛** | `<SegmentedControl size="xs">` |
| `ExamDiagnosticWorkspace.tsx:1338, 1410, 1493` | 3 组分析卡片双视图切换 | **重构收敛** | `<SegmentedControl size="xs">` |
| `ExamWorkbench.tsx:1410` | 答题卡 全部/未答/标旗（3 态） | **重构收敛** | `<SegmentedControl size="xs">` |
| `QuestionCard.tsx:1448` | 答题置信度 确信/犹豫/蒙的（3 态） | **重构收敛** | `<SegmentedControl size="xs">` |
| `AppearanceDialog.tsx:801, 838` | 正文字号 / AI 字号 4 档预设 | **重构收敛** | `<SegmentedControl>`（同时移除外层灰底套盒） |
| `AiMessageCard.tsx:2170` | AI 回锚模式（附着选区 / 整卡）2 态单选 | **重构收敛** | `<SegmentedControl size="xs">` |
| `KnowledgeCard.tsx:1187` & `ErrorNotebook.tsx:1424` | 1–5 分语义彩色熟练度评分条（可点击当前分取消） | **抽离共享原语** | **`<MasteryRatingStrip>`**（`components/ui/mastery-rating-strip.tsx`） |
| `KnowledgeCard.tsx:1144` & `ModuleView.tsx:96` | 单卡 / 小节桥接局部语言可取消覆盖条（EN/中/对照，再点清空） | **抽离共享原语** | **`<LocalLangOverrideControl>`**（`components/ui/local-lang-override.tsx`） |

> **收敛结果**：除 `src/components/ui/` 目录下的 3 个标准共享原语自身（`segmented-control.tsx`、`mastery-rating-strip.tsx`、`local-lang-override.tsx`）外，全仓业务组件中的野生 `bg-surface-subtle p-0.5` 已从 **19 处彻底清零至 0 处（0 白名单例外）**，由 `scripts/audit-ui-consistency.ts` 在 CI 中硬拦截！

### 聚类 2：嵌套圆角套盒（`<fieldset>` 与弹窗灰底套卡）—— 全部清零
- `CommandPalette.tsx`（4 处 `<fieldset>`）→ 统一收敛为 `<FilterSection>`；
- `ExportCenterDialog.tsx`（6 处 `<fieldset>`）→ 统一收敛为 `<FilterSection>`；
- `DeckSettingsDialog.tsx`（9 处 `rounded-xl` 嵌套盒）→ 统一收敛为顶部发丝线分区；
- `AppearanceDialog.tsx`（2 处字号灰底套盒）→ 统一收敛为发丝线对称网格；
- 全仓仅保留 `unified-filter-popover.tsx` 内部无圆角无边框语义 `<fieldset>` 原语。

### 聚类 3：同功能交互形态不一致（“为何这个用滑块、那个用开关/下拉”）—— 明确控件决策树
1. **互斥 2–4 态模式/视图切换（必选且仅选 1 项）** → 一律 `<SegmentedControl>`（如精读/速记、纯英/英+中/双栏/中文、练习/模考、DAG/气泡网、热力图周期、图表视图、置信度、字号档位）。
2. **多视图页签切换（内容区整块替换）** → 一律 `<UnderlineTabs>`（严禁灰底药丸胶囊）。
3. **独立布尔状态开关（开/关二态，不改变按钮数量与宽度）** → 一律定宽零位移开关按钮或 `<LinearSwitch>`（如顶栏「全页挖空」、收藏夹「挖空」、图谱「隐藏低优」；严禁点击后变形为滑块或动态分裂出新兄弟按钮）。
4. **多维组合筛选** → 工作台全页一律 C10 载体 B `<InlineCollapsibleFilterBar>`（闪卡、收藏夹、错题本、知识图谱）；顶栏/窄抽屉一律 C10 载体 A `<UnifiedFilterPopover>`（讲义顶栏、批注抽屉）。
5. **5 档语义评分（允许点击已选分撤销为未评估）** → 一律 `<MasteryRatingStrip>`（知识卡、薄弱知识点本）。
6. **页面/复杂弹窗功能说明** → 一律标题旁 `<PageInfoButton>`，绝不把说明按钮混入功能按键区。
7. **单项深入查验（关联习题/关联概念/历史报告原题）** → 一律 `ContextDrawer` 不离场抽屉（支持概念 ↔ 单题双向回溯栈）。

### 聚类 4：工具栏高度与弹窗头防重叠规范
- `AppShell` 顶栏所有操作按钮与分段控件统一为 `h-8 xl:h-7` 单一基线；
- 全部带右上角绝对定位关闭钮的弹窗统一使用 `.sk-modal-header` 或显式 `pr-12` 避让区（`ClozeStudioModal`、`ExamWorkbench`、`MediaInspector` 已全部修复，纳入 `audit:ui` 静态拦截）。
