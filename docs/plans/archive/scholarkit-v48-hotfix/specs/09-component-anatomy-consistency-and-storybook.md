# Spec 09 · 全站组件原子拆解、Tailwind 反向一致性审计与交互式 Storybook 展廊建设

> **归属阶段**：Phase B · Wave 7（任务 `G1`、`G2`）  
> **前置条件**：Wave 1–Wave 6 全部 16 项功能/交互 Bug 修复并验证完毕后执行，确保拆解与展廊 100% 反映最新定稿状态。

---

## 1. 全站组件双轨拆解与跨页面一致性统一（`G1`）

### 1.1 双轨全量拆解方法（不漏掉任何一个按钮或样式片段）
1. **正向按页面逐页拆解（Top-Down Page Anatomy）**：
   - 覆盖全部 **9 大页面视图**（`MasteryDashboard`、`ModuleView`、`FlashcardSession`、`ExamWorkbench`、`ExamDiagnosticWorkspace`、`CollectionsView`、`ErrorNotebook`、`AnalyticsDashboard`、`ConceptGraph` + `SemanticBubbleGraph`）与 **14 个核心弹窗/抽屉**（`ContextDrawer`、`ConceptAnnotationsPanel`、`AiTutorPanel`、`CommandPalette`、`ClozeStudioModal`、`DeckSettingsDialog`、`AppearanceDialog`、`ExportCenterDialog`、`ShortcutHelpDialog`、`ColorLegendEditorDialog`、`ExamShareStudioDialog`、`AiSettingsDialog`、`AiMemoryDrawer`、`AiPromptManagerDialog`、`MediaInspector`）；
   - 按 4 层粒度拆解至原子：
     - **L1 原子控件**：按钮（`default`/`outline`/`soft`/`secondary`/`ghost`/`destructive` × `2xs/xs/sm/default/icon`）、开关按钮（Toggle）、滑块（`<SegmentedControl>` / `<EffortVisualSlider>`）、徽标（`<Badge>`）、输入框（`.sk-field-input` / 搜索框）、下拉框、复选框（`<FilterCheckbox>`）、线性开关（`<LinearSwitch>`）、文本装饰（5 色高亮、5 色波浪线、展开/遮挡挖空、纸墨轮廓批注气泡、术语下划线）；
     - **L2 交互微件**：`<PageInfoButton>`、`<UnifiedFilterTrigger>`、`<FlagPickerPopover>`、`<SearchableMultiSelect>`、`<SelectionAskBar>`、`<VerticalActionRail>`、`<ListPaginationBar>`、`<CollapsibleAdvancedSection>`；
     - **L3 复合容器**：`<UnderlineTabs>`、`<WorkflowStepper>`、`<UnifiedFilterPopover>`、`<InlineCollapsibleFilterBar>`、`<DataLedgerTable>`、`<GraphViewportShell>`、`<GraphLockedNodeBar>`、`<DrawerQuestionPreview>`；
     - **L4 页面骨架与布局区**：顶栏（Header）、左侧导航栏、右侧可折叠目录栏、右侧多 Tab 抽屉、页头（标题 + Info + 主操作）、页内双态筛选栏、内容区栅格、空态卡片、Sticky 底部动作栏。
2. **反向基于 Tailwind CSS 样式与 DOM 模式扫描（Bottom-Up Style Clustering）**：
   - 编写自动化扫描脚本（供 `G1` 审计并移交 `G4` 接入 CI），全量聚合以下样式特征并按“意图 vs 实现”聚类：
     - 全部 `bg-surface-subtle p-0.5`（当前已查出 19 处野生手写滑块/假壳，分布在 `AiMemoryDrawer`、`OlapCharts`、`ExamDiagnosticWorkspace`、`ExamWorkbench`、`QuestionCard`、`ErrorNotebook`、`AppearanceDialog`、`KnowledgeCard` 等）；
     - 全部嵌套圆角套盒（`<fieldset className="rounded-...">`、弹窗内 `rounded-xl border bg-surface-subtle`）；
     - 全部裸 `<button` / `<input` / `<select` 绕过标准原语的高频样式组合；
     - 全部高度令牌混用（`h-6`/`h-7`/`h-8`/`h-9`/`h-10` 在同行工具栏中失配）；
     - 全部弹窗头部关闭钮间距、底部安全距（C2/C9）与 Z-Index 令牌使用（禁止裸写 `z-50`/`z-40` 绕过 `--z-*`）。

### 1.2 相同功能跨页面差异归因与强制统一收敛
- 产出权威分析文档 **`docs/architecture/ui-consistency-audit.md`**，逐项回答：
  - *同一语义功能（如模式切换、筛选展开、标旗、删除/重置、单题查看、信息提示、熟练度打分）在各页面的样式、交互形态（滑块 vs 按钮 vs 下拉）、布局位置是否 100% 一致？*
  - *若存在差异，是「场景必需的合法变体（记录入 C10 豁免/规则表）」还是「历史迭代漂移（必须当场收敛统一）」？*
- **直接代码收敛**：把审计识别出的全部历史漂移（包括残余野生手写滑块、弹窗嵌套套盒、按钮变体不一致、工具栏高度与位置不对称）一次性重构收敛到共享原语。

---

## 2. 交互式 Component & Page Storybook 展廊构建（`G2`）

### 2.1 架构选型：原生零冲突 Vite 8 内置交互式 Storybook 工作室
- **为何选用独立 Vite 8 入口（`storybook.html` + `src/storybook/`）而非重型外部 Storybook CLI**：
  1. 项目当前采用 **Vite 8.4.4 + React 19.3 + TypeScript 7.0.2 + Tailwind CSS v4 (OKLCH)** 前沿工具链，第三方 `@storybook/react-vite` 存在严重的 peerDep 冲突与数百 MB 依赖膨胀风险；
  2. 原生独立入口（`pnpm run dev:storybook` / `pnpm run build:storybook`）100% 直接复用真实 `tokens.css`、13 套主题预设、明暗双主题、真实 `i18n` 与真实 React 组件源码（零 Mock CSS 漂移），构建秒级完成且可零负担嵌入 CI 验证！
- **展廊 3 大核验视图（支持实时切换「亮/暗主题」「13 套预设」「中/英双语」「桌面 1440 / 平板 1024 / 手机 390」视口预览）**：
  1. **原子组件实验室（Atoms）**：展示按钮全变体×尺寸矩阵、Badge、Switch/Checkbox、Input/Select、五色高亮/波浪线/挖空（展开+遮挡+超长提示）/纸墨批注气泡、C1 四级表面色阶对比；
  2. **复合原语与交互契约展厅（Organisms & C1–C10）**：交互式试玩 `<UnderlineTabs>`、`<WorkflowStepper>`、`<SegmentedControl>`、`<InlineCollapsibleFilterBar>`、`<UnifiedFilterPopover>`、`<PageInfoButton>`、`<FlagPickerPopover>`、`<SelectionAskBar>`、`<GraphLockedNodeBar>`、`<DataLedgerTable>`、`<ListPaginationBar>`；
  3. **页面核心骨架与跨页一致性对照（Page Blueprints）**：按页面呈现 9 大页面的真实骨架、头部操作顺序、筛选落点、抽屉联调状态，直接并排核验跨页面 UX 一致性！

---

## 3. 验收检查项
- [ ] 完成全站 9 大页面 + 14 个核心弹窗/抽屉的原子级拆解与 Tailwind 反向聚类审计报告（`docs/architecture/ui-consistency-audit.md`）。
- [ ] 所有历史漂移的分叉样式（残余野生手写滑块、嵌套圆角套盒、跨页同类按钮变体冲突）全部收敛至共享原语。
- [ ] `pnpm run dev:storybook` 与 `pnpm run build:storybook` 零报错运行，支持原子/复合/页面骨架三层交互式预览与浅深色/多视口/双语即时核验。
