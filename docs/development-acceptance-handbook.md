# ScholarKit 阶段开发与变更验收手册（Development & Acceptance Handbook）

> **适用对象**：所有人类开发者与 AI Coding Agent  
> **生效范围**：ScholarKit 前端 UI、状态引擎、双构建产物、Storybook 与 CI 流水线  
> **核心理念**：通过「改前 3 查 → 控件决策树 → 自动化治理审计 → 发布 Checklist → CI 硬门禁」，将跨页组件一致性与零死链维护成本降至最低。

---

## 阶段 0 · 需求与设计准入（改前 4 查）

在编写任何一行新页面、弹窗、按钮或设置项代码之前，**必须**先完成以下 4 项核查：

1. **查全局宪章、共享原语与视觉心理大纲**：阅读 [docs/component-gallery-and-business-dictionary.md](component-gallery-and-business-dictionary.md)（Part A `C1–C13` 宪章 + Part B 共享原语清单 + C11 线性图标语义字典）及 [docs/visual-design-psychology-guidelines.md](visual-design-psychology-guidelines.md)（9 章视觉传达 × 信息可视化 × 教育心理学大纲），禁止重复造轮子或违背格式塔/数据认知原则。
2. **查双向功能字典与波及面**：阅读 [docs/feature-ui-dictionary.md](feature-ui-dictionary.md) 与 [docs/architecture/feature-ui-registry.json](architecture/feature-ui-registry.json)，确认当前改动影响的所有兄弟页面、存储真相源与抽屉回溯入口。
3. **打开原生 Storybook 并排对齐**：运行 `pnpm run dev:storybook`（`/storybook.html`），在「**9 大页面骨架并排对齐**」Tab 中对照同类型旧页面，确认新页面的页头位置、筛选载体、切换控件与分页规范完全一致。
4. **查 C11 单一入口 × 跨页宏一致 × 空间聚类**：逐页核验每个功能组（`actionGroup`）是否仅保留 1 个入口、跨页面同语义功能是否复用同一共享原语族、同类动作是否就近成簇且卡片内客观属性/个人标记/系统健康严格分槽。

### 强制控件选型决策树（严禁随意混用）

| 交互场景 | 唯一强制选型 | 严禁的错误做法 |
| :--- | :--- | :--- |
| **2–4 项互斥模式 / 视图切换**（必选且仅选 1 项） | `<SegmentedControl>`（控制 `tabpanel` 时传 `role="tablist"`） | 严禁手写 `bg-surface-subtle p-0.5` 野生滑块 |
| **弹窗 / 页面多视图页签切换**（整块内容替换） | `<UnderlineTabs>` | 严禁手写灰底药丸胶囊 Tab 或裸 `role="tablist"` |
| **独立布尔开关**（如全页挖空、隐藏低优） | 定宽零位移 Toggle Button 或 `<LinearSwitch>` | 严禁点击后变形为滑块或动态插删兄弟按钮造成顶栏跳动 |
| **全页工作台多维筛选**（闪卡/收藏/错题/图谱） | C10 载体 B `<InlineCollapsibleFilterBar>` + `<FilterSection>` + `<FilterCheckbox>` | 严禁弹出遮挡内容的浮动大浮层、严禁同页双搜索/双重置 |
| **顶栏或窄侧栏多维筛选**（讲义顶栏/批注抽屉） | C10 载体 A `<UnifiedFilterTrigger>` + `<UnifiedFilterPopover>` | 严禁在筛选按钮外包 `bg-surface-subtle p-0.5` 双层套壳 |
| **1–5 分语义彩色熟练度评分**（再点清空） | `<MasteryRatingStrip>` | 严禁在各页面复制粘贴评分按钮循环 |
| **页面 / 复杂弹窗功能说明** | 紧贴 `h1` 或弹窗标题右侧挂载 `<PageInfoButton>` | 严禁将「使用说明」按钮混入功能操作栏中间 |
| **单题 / 单概念深入查验** | `openQuestionDrawer` / `openConceptDrawer`（`ContextDrawer` 不离场） | 严禁直接整页跳转打断讲义阅读或丢失考后诊断报告 |
| **弹窗分组区块** | `<FilterSection>` 或顶部 `border-t border-border/70` 发丝线 | 严禁圆角卡片套圆角 `<fieldset>` 或嵌套灰底圆角框 |
| **弹窗关闭按钮 `×` 避让** | `.sk-modal-header` 或显式 `pr-12` | 严禁在同元素写 `sm:px-5` 覆写 `pr-12` 导致标题/徽标与 `×` 重叠 |
| **全站模态窗宽度与居中（Contract C13）** | `<DialogContent size="narrow\|standard\|wide\|wider">` 或 `MODAL_SIZE_CLASSES` + `WORKSPACE_MODAL_OVERLAY_CLASS`（扣除 `--sk-left-sidebar-offset` 光学居中） | 严禁各弹窗私造临时宽度（如 `max-w-2xl` / `46rem`）或忽略左侧栏直接按 `100vw` 居中造成左偏 |
| **可反选单选芯片组**（如题卡自信度 `确定 / 犹豫 / 蒙的`） | `role="radiogroup"` 独立药丸芯片（初态全不选，再点已选项清空回 `undefined`） | 严禁滥用 `<SegmentedControl>` 造成默认强选或滑块无归属感 |
| **考场存疑临时标记**（`标记存疑 (F)`） | `<DoubtTriangleFlagIcon active />` + `DOUBT_FLAG_ACTIVE_SURFACE_STYLE`（半透浅红旗面 + 100% 不透明描边，交卷自动清零） | 严禁混用知识卡收藏标旗 `<Flag>` 图标或旧「标旗 (F)」文案 |

---

## 阶段 1 · 开发实现红线

1. **零静态违规**：
   - 严禁出现 `.sk-cloze-dismiss-btn` 悬停小 `×` 回潮（删除挖空统一走划词 1 字符菜单）；
   - 严禁使用裸 Emoji（如 `💬`）替代纯 CSS/Lucide 图标，严禁在静态 `tokens.css` 写入 `data:image/svg+xml`；
   - 严禁在同屏/同弹窗内放置超过 1 个 `<Palette>` 色标说明入口；
   - 严禁绕过 `src/lib/shortcuts.ts` 私写 `Digit0..9` / `KeyF` 监听（仅 `FlagPickerPopover` 模态打开态豁免）；
   - 严禁在面向学生的 UI 中出现「牌组设置 / Deck Options」或开发/数仓/考培黑话；
   - 严禁同页同阶段重复挂接同一功能的两个入口（如在子工具栏再放第二个「复习设置」或重复计数器）；
   - 严禁将 `<Flame>` 图标用于遗忘、硬骨头、薄弱强化或超时耗损等负向/加练语义（须用 `<AlertTriangle>` / `<Zap>` / `<Hourglass>`），并严禁任何次级弹层向左覆盖遮挡主闪卡或正文内容。
2. **同步登记义务**：
   - 凡新增页面、核心按钮、快捷键或设置字段，必须在同一个 PR 中更新 `docs/architecture/feature-ui-registry.json` 与 `src/storybook/StorybookApp.tsx`，否则 `pnpm run audit:feature-map` 将直接报错阻断。

---

## 阶段 2 · 强制发布验收 Checklist

每次合并或发布前，须按以下 4 组逐项核验并通过 `pnpm run verify:release`：

### A. 功能与数据完整性
- [ ] 核心交互、撤销/回退（如闪卡工坊 Undo/Redo、闪卡 5 步清空评分回退、图谱近邻防误退）全部实测正常。
- [ ] 空态、单条态、超长文本态（如挖空超长提示自适应伸展零截断）均无溢出或 `0/0` 假数据。
- [ ] Dexie、`localStorage`、隐私模式、JSON 导入导出与本地文件挂载快照无损兼容，且 7 槽 AI 密钥永久剥离。

### B. 跨页 UI/UX 一致性
- [ ] `pnpm run audit:ui` 通过（0 野生滑块、0 圆角 `<fieldset>` 套盒、0 关闭钮重叠、0 重复色标入口、8 处 `<PageInfoButton>` 齐全）。
- [ ] `pnpm run audit:feature-map` 通过（`feature-ui-registry.json` 100% 匹配真实源码与 `data-testid`，0 未处置正反向孤儿，0 空 `onClick` 假按钮）。
- [ ] `pnpm run build:storybook` 构建通过，且在 Storybook 并排对照器中确认跨页风格统一。

### C. 三端响应式与无障碍
- [ ] Desktop (1440px)、Tablet (1024px)、Mobile (390px) 无横向溢出；桌面侧栏拖拽调宽恒定保证主阅读区 `>= 520px`。
- [ ] 浅色与深色（`:root.dark`）及 13 套主题预设均满足 WCAG AA 对比度；`Tab`、`Esc`（LIFO 弹层栈）、方向键与 `role="separator"` 键盘可达。

### D. 构建与安全门禁
- [ ] `pnpm run verify:release` 一键全绿：
  - `pnpm run check`（课程/考卷 Schema 与链接 0 警告）
  - `pnpm run compile`（编译产物同步）
  - `pnpm run typecheck`（TypeScript 7 严格 0 错误）
  - `pnpm run verify:governance`（`audit:ui` Rules 1–22 + `audit:feature-map` Checks 1–8 + `v26` 治理单测全绿）
  - `pnpm test`（全量单元测试含 `v28` / `v29` / `v30` 回归全绿）
  - `pnpm run build`（Studio + Portable 零 CDN 单文件构建全绿）
  - `pnpm run build:demo`（边缘零内联脚本 CSP `/demo.html` + 离线演示包全绿）
  - `pnpm run build:storybook`（交互式 Storybook 构建全绿）

### E. 单页单一入口 × 跨页宏观一致 × 同行同列对齐与空间聚类逐页核验（Contract C11）
- [ ] **单页单一入口**：逐页检查当前改动页面，确保同一阶段内设置、筛选、说明、色标、主操作等每个 `actionGroup` 有且仅有 1 个入口，已在 `feature-ui-registry.json` 正确标注 `actionGroup`（互斥阶段标 `exclusivePhase`）。
- [ ] **跨页宏观一致性**：跨页面相同语义能力（如单题抽屉、页内折叠筛选、页面说明、模式分段切换、统一下拉菜单、熟练度选择器）在视觉形态、图标语义、键盘交互与反馈上完全一致，并通过 `audit:feature-map` Check 8。
- [ ] **同行同列高度与图标内嵌一致性**：逐页核验同一行、同一列按钮/下拉/输入框高度与圆角是否 100% 齐平，所有图标是否均内嵌于控件边界内（如 `<UnifiedSelect leadingIcon={...} />`，严禁游离外部图标或同排混用 `xs`/`sm`），通过 `audit:ui` Rule 13–14。
- [ ] **空间聚类、非冲突槽位与零滚动/快捷键阻断**：相近功能就近聚类摆放；多维信息卡片内客观身份、个人标记、正文内容与系统健康态分槽清晰；外层滚动弹窗内嵌卡片预览必须设 `scrollMode="flow"` 防滚轮锁死；非模态单轴展开区严禁挂载 `data-sk-popover="true"` 阻断快捷键。
- [ ] **视窗对称与零遮挡**：双栏图表/卡片使用 Subgrid 或弹性吸底对齐消除大面积不对称留白；沉浸精刷/次级扩展列绝对不遮挡主体阅读或答题内容。

### F. 全局四档统一模态窗尺寸标准与工作区光学居中契约（Contract C13）
- [ ] **4 档统一宽度档位（`MODAL_SIZE_CLASSES`）**：全站非全屏模态窗严格归入 4 档（并写入 `data-modal-size`），严禁私造零散宽度：
  - `narrow`（`32rem` / `512px`）：单任务确认与退出定心弹窗（`SupportiveExitDialog`、`ExamWorkbench` 确认弹窗）；
  - `standard`（`44rem` / `704px`）：聚焦工具与说明指南弹窗（`CommandPalette`、`PageInfoButton`、`ColorLegendEditorDialog`、`GraphViewportShell` 指南、`ExamWorkbench` 快捷键）；
  - `wide`（`58rem` / `928px`）：**全部 6 个设置与管理弹窗严格等宽统一**（`DeckSettingsDialog`、`AppearanceDialog`、`AiSettingsDialog`、`AiPromptManagerDialog`、`ExportCenterDialog`、`ShortcutHelpDialog`）；
  - `wider`（`74rem` / `1184px`）：双栏工作坊与分栏实时预览编辑器（`ClozeStudioModal`、`FlashcardDetailEditModal`、`ExamShareStudioDialog`）；
  - `fullscreen`（`96vw × 92dvh`）：仅限 `MediaInspector` 全屏媒体灯箱。
- [ ] **工作区光学居中与动态侧栏偏移同步**：暗幕维持全窗 `fixed inset-0`（无接缝），内容居中层绑定 `left-[var(--sk-left-sidebar-offset,0px)] right-0`（`WORKSPACE_MODAL_OVERLAY_CLASS`）；桌面端左侧栏展开、拖拽调宽、收折（回落 `0px`）与移动端下弹窗均像素级居中于内容工作区，并通过 `audit:ui` Rule 20 门禁。

### G. 后置视觉传达、信息可视化与认知心理学审视门禁（Post-CI Visual & Cognitive Review Gate）
- [ ] **自动化全绿后执行 14 项双主题高阶审视**：在 `pnpm run verify:release` 全绿之后，人类评审或视觉评审代理（Helium）须对照 [docs/visual-design-psychology-guidelines.md](visual-design-psychology-guidelines.md) 第 9 章全部 **14 项 Yes/No 门禁（V1–V14）**在 Light / Dark 双主题实测核验：
  - **视觉结构与焦点（V1–V3）**：隐式边界零冗余发丝线（`InlineCollapsibleFilterBar surface="flat"` 折叠态与纵向操作轨）、破形主视觉焦点（`ExamUrgencyHeroPanel` 与试卷得分率 `>= 2×` 尺阶差贴基线）、4× 亲密留白节奏；
  - **数据知觉与瑞士排版（V4–V6）**：纯 `tabular-nums` 数字与静音单位分离、目标/增量/虚高语境基线全覆盖、暗舱语义克制用色；
  - **学习行为转化与情感弧线（V7–V9）**：BJ Fogg 一键补救无死胡同数字、考后峰终定律闭环（Peak 高光 + End 收口条）、蔡格尼克开环张力话术；
  - **工效学、直接操控与双主题（V10–V14）**：菲茨粘滞可达、C13 光学居中与 4 档统一、0px 抖动出翼拖拽落点线、加权等宽瀑布流零拦腰截断、明暗双主题语义一致。

### H. v4.8.12 练习与模拟测验工作台专项治理门禁（Rule 22）
- [ ] **单时钟融合与自适应长思考保护**：`ExamWorkbench.tsx` 严禁挂载独立 `<StudyFocusTimerBadge>` 或硬编码 `45_000` ms 闲置阈值；统一通过 `exam-unified-clock` 单时钟 + `resolveExamQuestionIdleLimitSec`（客观 120–240s / 主观 300–600s）、`90s` 可见失焦宽限与同题作答回溯追认防误扣。
- [ ] **严格 CBT 全屏模考与原生复制**：切换模考先经 `<ExamBriefingDialog>` 确认再进全屏并置位 `strictExamMode`；`GlobalPreferencesCluster` 自动隐藏 AI 助教并屏蔽 `Alt+A`，`SelectionAskBar` 静默退场且**零 `preventDefault()`** 保障原生划词与 `Ctrl+C` 复制；交卷/退场自动归零。
- [ ] **题头语义收口与 5 色标签同步**：自信度使用可反选 `role="radiogroup"` 芯片（严禁 `<SegmentedControl>`）；存疑标记统一使用 `<DoubtTriangleFlagIcon>` + `标记存疑 (F)`（交卷自动清零）；五色自定义标签经 `<QuestionTagPicker>` 与 Dexie v6 实时双向同步至 `ErrorNotebook`，错题筛选组合框仅接受已登记 `usageCount > 0` 标签（零幽灵词条）。
- [ ] **解耦草稿本抽屉 + 悬浮科学计算器**：移除旧 `<Dialog open={scratchpadOpen}>` 弹窗，由右侧可调宽 `<ScratchpadDrawer>`（Fabric v6 + RDP/Delta/Gzip IndexedDB 24h TTL）配合顶部避让导航条（`exam-nav-avoidance-strip`）与零 `eval` `<FloatingCalculatorWindow>`（跨画布自动键盘路由、输入文本 100% 让出焦点）协同作业，全部受 `audit:ui` Rule 22 静态门禁护航。

---

## 阶段 3 · 计划归档与模板回流规程

1. 多阶段计划位于 `docs/plans/active/<plan-id>/`，全部检查项验证完毕后执行 `plan_ctl.py check --strict` 确认零漂移。
2. 将已完成计划完整归档至 `docs/plans/archive/<plan-id>/`（只读留存），禁止在无验证证据时手改 `TASKS.json` 勾选状态。
3. 从隔离热修工作树向主开发分支合并或 Cherry-Pick 前，须先在目标分支复跑 `pnpm run verify:release` 确保零回归。
