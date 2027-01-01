# Spec 04 · 同卷多刷加长下拉选择器、试卷分析左右筛选消冲突与全站图表一键重置圆圈箭头

> 对应 Wave 4（`W4-T1`, `W4-T2`, `W4-T3`）· 解决用户图 9 / 图 10 / 图 11 反馈并横向统一全站图表。

---

## 1. 精准 Bug 定位

### 1.1 同卷多刷试卷切换使用胶囊列表，卷多即换行崩塌（图 9 vs 图 10）
- 位置：`src/components/retention/ExamArchiveLongitudinalPanels.tsx:331-353`
- 根因：`data.papers.map(...)` 直接平铺成一排长标题圆角胶囊，仅 2 套卷就快占满一行，卷多后严重换行杂乱。
- 标杆对齐（图 10）：复用左侧栏 `sidebar-course-switcher` 同款 `<UnifiedSelect>` 原语（`src/components/shell/AppShell.tsx:1119-1163`），并做**加长版**适配（触发器宽敞 `min-w-[280px] sm:min-w-[380px] max-w-full`，弹出宽 `preferredPopoverWidth={440}` + `wrapOptionLabels` + 触发器内含作答次数徽标），无需截断滚动即可一眼看清完整试卷名。

### 1.2 试卷分析左右两侧筛选冲突与视觉自相矛盾（图 11）
- 位置：`src/components/charts/OlapCharts.tsx:1408-1930`（`PacingPulseChart`）与 `src/components/exam/ExamDiagnosticWorkspace.tsx:560-620, 1845-1905`
- 根因拆解（3 重冲突）：
  1. **状态孤岛导致视觉说谎**：图 11 右侧选中了「死磕慢错 (`slow_wrong`)」进入工作台 `state.speedQuadrants`，左侧柱状图把绿色正确柱淡化了，但左侧「正确 26 / 失分 5 / 超时卡壳 1」图例是 `PacingPulseChart` 内部私有 `selectedSeries`，完全不感知 `highlightedQuadrants`——于是「正确 26」依旧亮着，像在和右侧唱反调！
  2. **互斥组合导致 0 柱死锁**：用户在右侧选「死磕慢错」后再点左侧「正确 26」，`matchesSeries && matchesQuad` 交集为 `∅`，整张柱图 32 根柱子全灭，既无解耦也无提示！
  3. **重置孤立**：点工作台顶部「重置全部筛选」时，`PacingPulseChart` 内部私有状态（`selectedSeries`, `showBudgetLine`, `showMaLine`, `pinnedIdx`）根本不会被清空！

### 1.3 全站交互图表标题旁缺少一键重置圆圈箭头
- 现状：用户在「全卷逐题答题节奏」「速度象限、把握度与做题习惯」「各考察类型」「薄弱花瓣图」「同卷多刷」「跨卷题型迁移」「客观×主观四象限」「四层穿透矩阵」「未来 30 天负荷」中做完多选或框选后，缺少一个统一、一眼可认的标题旁重置圆圈箭头（`<RotateCcw />`）一键恢复默认。

---

## 2. 技术设计方案

### 2.1 `W4-T1`：同卷多刷加长版 `<UnifiedSelect>` + 全站长标题选择器横向巡检
- 在 `ExamArchiveLongitudinalPanels.tsx` 的 `SamePaperLongitudinalPanel`：
  - 将 `data.papers.length > 1` 时的胶囊按钮组替换为加长版 `<UnifiedSelect<string>>`（`data-testid="same-paper-selector"`），触发器样式对齐图 10（`bg-surface-subtle/60 hover:bg-surface-subtle border-border`），内置试卷主标题 + 右侧轻量 `3 次作答` 计数徽标；
  - 宽度策略：`w-full sm:w-auto sm:min-w-[340px] md:min-w-[420px] max-w-[540px]`，弹出列表 `preferredPopoverWidth={460}` + `wrapOptionLabels`，下拉项附带副标题（最近得分率、首末差值、作答时间跨度），默认不触发不必要的截断和滚播（仅极端超长标题兜底 `truncate` + `title`）。
- 横向核查全站其他模块（`ExamArchiveLongitudinalPanels` 其余 3 面板、`AnalyticsDashboard` 历史试卷、`ExamDiagnosticWorkspace`），确认无残留多卷长标题胶囊堆叠。

### 2.2 `W4-T2`：根治 `ExamDiagnosticWorkspace` 左右面板筛选冲突（双向协同 + 互斥防死锁 + 统一重置）
- **将 `PacingPulseChart` 系列筛选升维受控（或双向回调协同）**：
  - 在 `ExamDiagnosticWorkspace.tsx` 的 reducer 新增 `pacingSeries?: PacingBarSeriesKey[]` 与 `TOGGLE_PACING_SERIES` / `RESET_PACING_PANEL` / `RESET_HABITS_PANEL` action（同时保持 `PacingPulseChart` 独立使用时仍向后兼容非受控 fallback）；
  - **视觉协同零矛盾**：
    - 计算每个节奏系列在**当前右侧四象限筛选下**的实际可见题数（`visibleSeriesCounts`）；
    - 当右侧激活了 `highlightedQuadrants`（如「死磕慢错」）且某系列在当前四象限下可见数为 `0`（例如「正确」为 `0`），左侧该图例自动进入**柔和未命中态**（`dimmed=true`，计数清晰展示 `0/26` 或淡化态），让用户一眼看懂「右侧已聚焦死磕慢错，左侧正确柱随之淡出」，消除「冲突」错觉！
  - **互斥点击智能防死锁**：
    - 当用户主动点击左侧某个与当前右侧 `speedQuadrants` 交集为 `∅` 的系列（如已选「死磕慢错」，又去点左侧「正确」）时，自动清空冲突的 `speedQuadrants` 仅保留新点击的系列（避免出现整图 0 柱死锁）；反向同理（已选左侧「正确」，再点右侧「死磕慢错」时，自动清除冲突的左侧「正确」系列），并在工作台筛选条清晰反映当前唯一真实的激活条件！
  - **全局与局部重置同步**：点击工作台顶部「重置全部筛选」或节奏图标题旁重置图标时，同步恢复 `questionIndexRange`、`onlyOverBudget`、`pacingSeries`、`speedQuadrants`（按作用域）、参考线（预算线/3题均线）及锁定题号 `pinnedIdx`。

### 2.3 `W4-T3`：共享 `<ChartResetButton>` 原语与全站交互图表一键重置闭环
- 新增共享原语 `src/components/charts/ChartResetButton.tsx`：
  - 外观：精致的圆形线框图标按钮（`h-7 w-7 rounded-full border` + `<RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />`，100% 遵循线性图标规范，零 Emoji）；
  - 状态语义：
    - 默认无筛选时：柔和静态（`border-border/65 text-muted-foreground/65 hover:text-foreground hover:border-border-strong`，保持标题栏干净且位置稳定不跳动）；
    - 存在任意自定义筛选/框选/参考线隐藏/象限多选/锁定题号时：点亮为主色强调态（`border-primary/45 bg-primary-soft/65 text-primary hover:bg-primary-soft`），附带精准 `aria-label` 与 `title`（如「重置本图筛选与默认视图」），点击即平滑重置并附微旋转反馈（尊重 `prefers-reduced-motion`）。
- 全站交互式图表标题旁统一挂载 `<ChartResetButton>`：
  1. `ExamDiagnosticWorkspace.tsx`：
     - 「全卷逐题答题节奏」标题旁（重置题段/自定义框选、系列图例、参考线显隐、锁定题号，以及仅由节奏引发的超时筛）；
     - 「速度象限、把握度与做题习惯」标题旁（重置四象限、把握度/稳健度、误排/改答案筛）；
     - 「各考察类型用时与得分率」标题旁（重置题型/难度选中与展开下钻）；
     - 「单元与知识点失分缺口分布」标题旁（重置单元/知识点选中与视图切回默认）；
  2. `ExamArchiveLongitudinalPanels.tsx`：
     - 「同卷多刷时序演进与逐题攻克漏斗」标题旁（重置 3 条曲线显隐、迁移漏斗多选与基准切回默认）；
     - 「跨卷题型与难度漂移」标题旁（重置选中题型/难度与视图）；
     - 「知识点四层穿透矩阵」标题旁（重置人群筛选、搜索与排序）；
  3. `AnalyticsDashboard.tsx`：
     - 「跨卷选择题 vs 大题四象限诊断」标题旁（重置四象限多选筛选）；
     - 「未来 30 天到期复习负荷预测」「薄弱知识点象限」标题旁（重置图例多选与参考线显隐）。

---

## 3. 验收标准
- 「同卷多刷」试卷切换已替换为加长版 `<UnifiedSelect>`，长试卷名清晰可读、无需胶囊换行，点击下拉列出完整试卷及作答次数；
- 试卷分析右侧选中「死磕慢错」时，左侧「正确」图例自动淡化并同步显示匹配状态；跨侧互斥点击永不产生 0 柱死锁；
- 所有交互图表标题旁均具备统一圆圈箭头 `<ChartResetButton>`，点击一键恢复默认状态且无控制台报错。
