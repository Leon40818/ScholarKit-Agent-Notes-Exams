# Spec 06 · Swarm 协同编排方案、功能/性能挑战者与 Gemini Helium 视觉验收门禁

## 1. Swarm 协同拓扑（6 角色 · 零文件冲突两阶段合入）

| 角色（Roster） | 指定模型 | 工作区模式 | 核心所有权与交付边界 |
| :--- | :--- | :---: | :--- |
| **`coordinator`** | 主模型 | 主隔离工作树 `scholarkit-v4.8-hotfix` | 架构协调、任务账本同步、两阶段分支合并、返工调度、最终 `verify:release` / Pages 重部署与归档 |
| **`w1-surfaces`** | 继承主模型 | `share` | **Wave 1**：`segmented-control.tsx` 物理弹簧滑块、`inline-collapsible-filter-bar.tsx` `surface="flat"`、3 处游离 `<Calendar>` 内嵌、6 大核心页 + 全部子页签去卡片堆叠（C12）与收藏夹去重 |
| **`w2-flashcards`** | 继承主模型 | `share` | **Wave 2**：`VerticalFeedStage.tsx` 流式整页滚动 + 底部粘性 4 档评分栏 + 侧栏 `sticky` 跟随 + 圆形撤回同构、`FlashcardSession.tsx` 筛选弹窗扣除 `--sk-left-sidebar-offset` 居中、`FlashcardDetailEditModal.tsx` 双源独立可折叠编辑面板 |
| **`w3-analytics`** | 继承主模型 | `share` | **Wave 3**：`InteractiveChartLegend.tsx`、`OlapCharts.tsx`（自定义框选闭环 + 多选图例/象限卡 + 悬停微放缩）、`SvgCharts.tsx` 交互图例、`exam-longitudinal.ts` 四维纵深引擎与 `AnalyticsDashboard.tsx` Tab 2 纵深工作台集成 |
| **`w4-planner-care`** | 继承主模型 | `share` | **Wave 4**：`study-planner.ts` + `ExamUrgencyBanner`（心理学高紧迫首屏倒计时指挥带）+ `StudyPlanPanel.tsx`（规则/AI 固定双模面板）、`study-focus-timer.ts` + `StudyFocusTimerBadge.tsx` + `study-context.tsx` 抗挂机计时管道、`SupportiveExitDialog.tsx` 温暖退出确认接入 |
| **`challenger-qa`** | 继承主模型 | `inherit` | **功能与性能对抗挑战者**：独立挑刺边界条件、计算可加性、状态隔离、渲染/内存/计时器性能与 CI 防回退规则，补强 `tests/v33` 并运行全量 `verify:release`，发现任意问题直接打回修复 |
| **`visual-helium`** | **`Gemini Helium (High)`** | `inherit` | **视觉与体验验收官**：在本地预览站通过浏览器实拍 1440px / 1280px / 768px 及浅/深色双主题，逐页验收 6 大核心页与全部子页签的视觉架构、对称性、等高性、倒计时紧迫视觉重心与交互动效，未达标项直接列单打回返工 |

## 2. 两阶段零冲突合入流水线
- **Phase A（4 Worker 并发开发，严格文件正交零冲突）**：
  - `w1-surfaces` 交付共享底层原语（物理滑块、`surface="flat"` 筛选栏、日历内嵌）与收藏夹 / 错题本 / 知识图谱 / 闪卡准备台去卡片改造，并完成 `MasteryDashboard` & `AnalyticsDashboard` 的去卡片画布骨架；
  - `w2-flashcards` 独立交付 `VerticalFeedStage`、`FlashcardDetailEditModal` 与 `FlashcardSession` 沉浸居中/双源编辑状态；
  - `w3-analytics` 独立交付 `InteractiveChartLegend.tsx`、`OlapCharts.tsx`、`SvgCharts.tsx` 与纯引擎 `exam-longitudinal.ts`；
  - `w4-planner-care` 独立交付 `study-planner.ts`、`study-focus-timer.ts`、`StudyPlanPanel.tsx`、`StudyFocusTimerBadge.tsx`、`SupportiveExitDialog.tsx` 与 `study-context.tsx` 计时管道。
- **Phase B（集成装配）**：
  - `coordinator` 依次无冲突合并 Phase A 四个独立分支；
  - `w3-analytics` 将 4 大纵深剖析面板装配入去卡片后的 `AnalyticsDashboard.tsx`；
  - `w4-planner-care` 将高紧迫考前倒计时指挥带 + 双模计划面板装配入去卡片后的 `MasteryDashboard.tsx`，并将 `<StudyFocusTimerBadge>` 与 `<SupportiveExitDialog>` 挂入闪卡 / 讲义 / 模拟考 / 错题页。
- **Phase C（双对抗门禁验收 & 闭环返工）**：
  - 并发唤醒 **`challenger-qa`**（功能完整性 + 性能压力/防内存泄漏 + CI 护栏 + `tests/v33`）与 **`visual-helium`（`Gemini Helium (High)`）**（启动本地 Vite 预览 + 浏览器实拍全部 6 大核心页及子页签深浅主题视觉审计）；
  - 任一验收官提出的 P0/P1 问题必须由对应 Worker 闭环修复并复验通过；双门禁全绿 + `pnpm run verify:release` 0 错后，方可执行 GitHub Pages 重部署与计划归档。

## 3. 双验收官硬性签收清单

### A. 挑战者（`challenger-qa`）功能与性能验收清单
1. **功能对抗验证**：
   - 物理滑块：窗口 resize、字体切换、键盘方向键、`prefers-reduced-motion` 下零错位零 NaN；
   - 详情页双源独立：`browse` 入口 A 卡展开 → B 卡展开 → `immersive_edit` 入口独立开关绝不污染 `browse` 记忆；
   - 答题节奏与全站交互图例：自定义框选非预设区间激活「自定义」+ 点击 `×` 立即复位，空态点「自定义」弹引导提示；多选图例叠加与取消准确过滤；
   - 测验档案纵深引擎：验证 0 场/1 场/多场同卷/多卷跨考下零除零、零 NaN、Kimball 可加性严格成立；
   - 双模学习计划：4 种距考阶段正确路由；AI 回复 `[[action:...]]` 锚点防 XSS 且精准触发站内导航；持久化按 `courseId` 隔离；
   - 抗挂机专注计时器：模拟 20 分钟休眠跳变（单 tick > 5s）丢弃异常增量；模拟阅读 130s 无操作不误杀，超过 150s 切暂停并回扣纯挂机尾段；切后台即停；
   - 温暖退出弹窗：`< 20s` 且零进度直接放行不打扰；有实质进度展示准确微成就且取消/继续不丢状态。
2. **性能与资源防泄漏检查**：
   - `SegmentedControl` `ResizeObserver` 卸载干净无泄漏；
   - `StudyFocusClock` 仅在显示计时徽标的局部组件触发每秒渲染，**绝不导致整个 `StudyContext` 每秒全树重渲染！**
   - 图表悬停微放缩纯 CSS/轻量状态驱动，32 题柱状图与 24 节点图谱悬停零卡顿。

### B. 视觉验收官（`visual-helium` · `Gemini Helium (High)`）视觉审计清单
1. **全系统 6 页 + 子页签零卡片堆叠**：逐页实拍「学习总览、我的收藏夹、记忆闪卡（准备台/精刷/瀑布流）、错题与薄弱点（错题/薄弱）、学习分析（概览/测验档案/薄弱）、知识图谱（DAG/气泡网）」，核实无多层白卡叠罗汉、字号/间距/发丝线层次高级通透；
2. **首屏考前倒计时一眼紧迫感**：核实首屏 0.5 秒内即可注意到大号倒计时数字与双轨时间/就绪落差条，色温层次克制有力而非廉价刺眼；
3. **像素级对齐与组件同构**：核实滑块上下边距 100% 等距对称、总览熟练度/标旗清晰分两行、倒计时同行控件严格 `h-8` 齐平、全仓无游离 `<Calendar>`/外部图标、闪卡撤回按钮与上方圆形按钮 100% 同构；
4. **闪卡流式沉浸与居中**：核实长闪卡零卡内滚动条与大片留白浪费、底部 4 档评分栏粘性悬浮自然不遮字、右侧栏跟随平滑、沉浸筛选弹窗与闪卡中轴线精确居中；
5. **浅色 / 深色双主题对比度**：所有发丝线、倒计时紧迫渐变、图表图例选中/未选中态与悬停微放缩在明暗双主题下均保持优雅可读。
