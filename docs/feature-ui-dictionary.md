# ScholarKit 原子级双向功能字典（Feature ↔ UI Dictionary）

> **机读真相源**：[docs/architecture/feature-ui-registry.json](architecture/feature-ui-registry.json)（**v2.8.0** 语义同步，增量承接 v2.7.0 基线 · 每次 CI 自动执行 `pnpm run audit:feature-map` 校验文件与 `data-testid` 100% 真实存在，零文档腐烂）  
> **配套文档**：[组件展廊 v2.8](component-gallery-and-business-dictionary.md) · [视觉传达与认知心理学设计大纲 v1.2](visual-design-psychology-guidelines.md) · [UI 一致性审计报告](architecture/ui-consistency-audit.md) · [正反向孤儿审计闭环报告](architecture/feature-ui-orphan-report.md) · [阶段开发验收手册](development-acceptance-handbook.md)

---

## 1. 全局外壳与跨页基础设施（`AppShell` / `ContextDrawer`）

| 原子交互入口 | 原语 / 定位 (`data-testid`) | 用户可执行操作 | 绑定状态与引擎真相源 | 页面跳转与跨页联动 |
| :--- | :--- | :--- | :--- | :--- |
| **阅读密度切换** | `<SegmentedControl>` (`topbar-reading-mode-control`) | 精读 / 速记互斥切换 | `StudyContext.setReadingMode` (`prefs:v1`) | 同步所有讲义卡片与摘要显示 |
| **双语视图切换** | `<SegmentedControl>` (`topbar-language-mode-control`) | 纯英 / 英+中 / 双栏 / 中文 | `StudyContext.setLanguageMode` (`prefs:v1`) | 联动 `BilingualContent`、单卡可见挖空计数 |
| **全页挖空合体控件** | `TopbarClozeSplitControl` (`topbar-cloze-split-group`) | 开关全页挖空（`Alt+C`）或下拉切 3 态（全部/仅我的/隐藏，全局覆写单卡，隐藏态自动隐去冗余显隐钮且保留高亮与批注） | `StudyContext.toggleClozeEnabled` + `setClozeVisibilityMode` | 联动讲义批量揭晓横幅、单卡挖空管理面板与收藏夹 |
| **顶栏组合筛选** | `<UnifiedFilterTrigger>` (`topbar-filter-toggle`) | 展开/暂停/清空居中筛选浮层（`\`） | `ConceptFilterContext` → `<ConceptFilterBar>` | 扣除 `--sk-left-sidebar-offset` 居中主阅读区 |
| **全局检索入口** | 按钮 (`open-command-palette-btn`) | 打开检索与快捷动作中心（`Ctrl+K` / `/`） | `StudyContext.setCommandOpen` | 打开 `<CommandPalette>` |
| **界面语言切换** | 幽灵按钮 (`ui-locale-toggle`) | 切换 `zh-CN` / `en` | `StudyContext.toggleUiLocale` (`i18n.ts`) | 实时切换全站 UI 与 `document.lang` |
| **AI 助教入口** | 按钮 (`open-ai-tutor-btn`) | 打开/关闭右侧非阻塞 AI 助教抽屉 | `StudyContext.openAiTutor` | 切换 `ContextDrawer` Tab 3 并推拉主列 |
| **左侧栏调宽手柄** | `role="separator"` (`left-sidebar-resize-handle`) | 拖拽调宽（200–420px）、双击复位 256px、键盘微调 | `sidebar-layout.ts` (`scholarkit:sidebar-widths:v1`) | 同步 `--sk-left-sidebar-offset` 与 `useSidebarWidthAnchorPin` |
| **右侧目录调宽手柄** | `role="separator"` (`right-toc-resize-handle`) | 拖拽调宽（196–400px）、双击复位 240px、键盘微调 | `sidebar-layout.ts`（保底 `>= 520px` 阅读区） | 同步 `--sk-right-toc-offset` 与顶栏悬停带 |
| **章节目录按小节折叠** | 分组树 (`toc-grouped-list` / `toc-section-toggle-*` / `toc-toggle-all-sections-btn`) | 逐小节折叠/展开、一键全展全收；定位与标旗跳自动展开 | `groupModuleTocSections` (`scholarkit:toc-collapsed:v1`) | 折叠态显示子项数并保留 ScrollSpy 柔和激活指示 |
| **多课程切换器** | `<UnifiedSelect>` + `<HoverMarqueeText>` (`sidebar-course-switcher`) | 一级多课程工作台即时切课；名称溢出时悬停恒速滚播完整名称，展开显示多行名称与单元/知识点计数 | `StudyContext.switchCourse` | 课程进度与复习队列按 `courseId` 独立隔离；全仓 36 处下拉统一使用 `<UnifiedSelect>` |
| **三页签不离场抽屉** | `<UnderlineTabs>` (`drawer-tab-context`) | 查验知识点 / 单题复盘重练 / 批注 / AI，支持双向回溯栈 | `StudyContext.openConceptDrawer` / `openQuestionDrawer` | 统一承接知识卡、交卷报告、历史分析、错题本、检索中心全部单题与概念入口 |

---

## 2. 9 大业务页面原子交互字典

### 2.1 课程总览（`MasteryDashboard.tsx` + `ExamUrgencyHeroPanel.tsx` + `StudyPlanPanel.tsx` · `view: 'dashboard'`）
- **统一白底承载板、破形倒计时与一体化非对称 KPI 带**：整页收敛进 `<PageSheet>`（遵循 C12 v2 8px/32px 4× 呼吸律与 4 档页面宽度）；右翼 `<ExamUrgencyHeroPanel>` (`dashboard-exam-countdown`) 采用**破形 Scale Break 排版**（截止时间微锚点 `exam-urgency-deadline-anchor` + `text-6xl sm:text-[4.5rem] font-black leading-[0.82]` 巨幅主数字紧吻单基线分割线 + 从属次数字 + `<UnifiedDateTimePicker>` 与克制短矩形冲刺按钮，零彩色底板且告警态使用 `<Zap>`）；下方 4 项核心指标收口为一体化非对称 12 列 `divide-x` 指标带 (`dashboard-kpi-strip`，`lg:col-span-5` 概念掌握主锚点配 80% 基准刻度与蔡格尼克开环提示、暗舱零态克制与一键直达箭头），保留独立熟练度与标旗/收藏两行 (`dashboard-mastery-row` / `dashboard-flag-collection-row`)。
- **双模学习计划工作带**：`<StudyPlanPanel>` (`study-plan-panel`) 通过物理弹簧 `<SegmentedControl>` 无缝切换 4 阶段确定性规则计划（今日打卡清单 + 一键站内直达 + 7 天节奏条）与按 `courseId` 持久化固定的 AI 定制计划（支持流式生成、XSS 白名单 `[[action:...]]` 跳转按钮及无 Key 复制提示词）。

### 2.2 讲义学习与知识卡（`ModuleView.tsx` + `KnowledgeCard.tsx` + `RichHtml.tsx` + `SelectionAskBar.tsx` · `view: 'module'`）
- **标题区说明与专注计时**：`<PageInfoButton>` (`module-info-btn`) + `<StudyFocusTimerBadge scene="module">` (`module-focus-timer-badge`，150s 深度阅读宽限 + 休眠/后台停表)。
- **三组独立关系条**：前置知识 / 解锁后续 / 易混邻近各自独立成行（`concept-relation-group-*`），每组 `ResizeObserver` 实测超过 2 行才显示「展开其余 N 项」(`concept-links-toggle-btn`)；点击芯片进 `ContextDrawer`。
- **1–5 分熟练度评分**：共享 `<MasteryRatingStrip>` (`mastery-scale`)，点选设分、再点清零，实时联动目录/薄弱本/图谱/分析页。
- **单卡挖空交互**：正文单击 `.sk-cloze` 直接在答案↔遮挡间切换（明文态恢复 `cursor: text` 与可选态，并配指针拖拽 `>4px` / 非折叠选区 / 双击三击防误触门禁，划词不再与切换冲突）；划词命中任意 1 字符系统/个人挖空即在 `<SelectionAskBar>` 显示「删除挖空」(`selection-remove-cloze`) 并支持撤销 Toast；单卡挖空管理卡采用「个人置顶 + 活跃默认可删 + 已删默认折叠恢复 + 悬停降透 `opacity-25` 与正文 `pulseClozeInDom` 呼吸闪烁」。
- **划词批注气泡与右轨**：正文内联批注气泡采用纯 CSS 纸墨轮廓+左下尖尾+居中数字（零 Emoji）；`migrateLegacyConceptNote` 保证右轨角标与批注抽屉条数 100% 一致。
- **关联习题芯片**：底部关联习题点击直接走 `openQuestionDrawer` 在右侧抽屉预览/试做，绝不打断讲义阅读位置。

### 2.3 智能记忆复习（`FlashcardSession.tsx` + `FlashcardCatalogGrid.tsx` + `FlashcardMasonrySkimView.tsx` + `FlashcardDetailEditModal.tsx` + `VerticalFeedStage.tsx` + `DeckSettingsDialog.tsx` · `view: 'flashcards'`）
- **5 阶左上首位语义商品网格与单一入口（`flashcard-tag-semantics.ts`）**：开局准备台收紧顶部无发丝线控制流（`flashcard-setup-intake-flow`），内置精简工具条（严格移除重复「复习设置」按钮与重复三色计数）与实时响应筛选的 3 列电商商品卡片网格 (`flashcard-catalog-grid`)：左侧 `3px` S–D 重要度色脊 + 槽位 1 左上首位按严格学习紧急度排序（`[1. 5 阶健康态：L1 易忘 ×N / L2 薄弱 / L2 已掌握 / L3 巩固中 / L4 待首学] [2. S–D 重要度] [3. 4 色非灰低饱和类型：概念 Indigo / 挖空 Teal / 错题 Orange / 个人 Violet]`）+ 槽位 2（纯个人五色旗标与星标）+ 槽位 3（悬停滚播标题与 3 行无剧透摘录）+ 槽位 4（彻底无框的 L4 纯文本遥测 `formatFlashcardFooterTelemetry` + 单一启动键 `[▶]`，零重复底部健康胶囊）；点击卡片打开**默认双面对照**且同步四端标签色系的 `<FlashcardDetailEditModal>` (`flashcard-detail-edit-modal`)。
- **双模沉浸复习（专注精刷 | 考前学习者优先权重瀑布流速览）**：准备台挂载隐式边界无双线扁平筛选栏（`<InlineCollapsibleFilterBar surface="flat">` 折叠态零外层 `border-y`），可一键直入「沉浸精刷」或「考前速览」；进入学习态后 36px 沉浸微顶栏提供 `<SegmentedControl>` (`flashcard-immersive-mode-switcher`) 无缝互切并叠显 `<StudyFocusTimerBadge scene="flashcards">`；返回准备台接入 `<SupportiveExitDialog>`，沉浸筛选弹窗严格扣除 `--sk-left-sidebar-offset` 实现工作区光学居中：
  - **沉浸精刷 (`focus`)**：主卡解禁硬编码窄宽限制，全面绑定 `--sk-flashcard-card-max-width`（`720/880/1080/min(100%,1340px)`，与 `theme-init.js` / `portable.html` 首屏零 FOUC 同步）、同步顶部 5 阶标签与 4 色类型色系并保持 `scrollMode="flow"` 整页自然展开；桌面端操作轨升级 **4 方位停靠 × 8 形态样式（含纵横极简纯图标 + 方/圆双态）**——纵向 5 形态（`circle-single` / `circle-double` / `circle-staggered` 蜂窝半步距错位 / `compact-rect` 紧凑矩形 / `icon-strip` 极简纯图标，彻底清除冗余 `border-l`/`border-t` 发丝线），横向 3 形态（`rect-ribbon` 全宽单行矩形 / `rect-double` 双行矩形 / `icon-strip` 极简纯图标），启用 `icon-strip` 时支持 `iconShape: 'square' | 'circle'`（方形 `rounded-lg` vs 圆形 `rounded-full` 同构含圆环与撤回键）；其中 `top` 融合进 `flashcard-unified-sticky-header` 粘滞顶带（`flashcard-top-sticky-rail-slot`）、`bottom` 融合进 `feed-bottom-sticky-dock` 与翻面后的 `feed-back-split-bar` 粘滞底坞，长卡滚动全程一键可达。
  - **考前学习者优先权重瀑布流速览 (`skim`)**：`<FlashcardMasonrySkimView>` (`flashcard-masonry-skim-grid`) 保持严格等宽 1–5 列模板（`repeat(N, minmax(0, 1fr))`）并复用同一套左上 5 阶健康态 + 4 色类型标签与无框 L4 脚标；接入重构后的 4 层学习者优先 `computeWeightedMasonryProfile`（个人遗忘脆弱度 > 经已掌握 `0.35x/0.6x` 衰减门控的考频 ROI > 人工标记封顶 `<= 16` > 防对齐微扰 `[-6,+6]`，确保 `C 级易忘薄弱卡` 全列严格高于 `S 级已掌握卡` 并自动收敛后者至 `compact`）驱动有机高度错落与正面防塌缩最小高度（附互补无重复 `flashcard-skim-front-telemetry-*` 提示、系统概念卡正面去重与底部柔隐渐罩）。
- **复习设置弹窗 (`DeckSettingsDialog`)**：对齐契约 C13 `wide (58rem)` 统一宽度与工作区光学居中（`data-modal-size="wide"` + `left-[var(--sk-left-sidebar-offset,0px)]`，清零 `max-w-2xl`），标题旁挂载页签感知 `<PageInfoButton tabGuides activeTabKey>` (`deck-settings-info-btn`，随 `schedule | automation | rail` 切换 3 段式教学说明)；3 正交 `<UnderlineTabs>` 中「界面与操作栏」提供方位自适应形态选择器 (`rail-style-control`，含纵向极简纯图标 `icon-strip`)、渐进披露的 `图标形状`（`rail-icon-shape-control`：方形极简 | 圆形极简）、双态实景预览与 **-left-4 -right-4 超宽出翼箭头拖拽落点引导线** (`rail-drop-wing-left`/`rail-drop-wing-right` + 缩宽悬浮卡，列表总高 0px 零抖动)。

### 2.4 练习与模考及考后多维诊断（`ExamWorkbench.tsx` + `QuestionCard.tsx` + `ExamDiagnosticWorkspace.tsx` · `view: 'exam'`）
- **顶栏模式切换与抗挂机专注保护**：`<SegmentedControl>` (`exam-mode-switcher`：练习 | 模考) + `<PageInfoButton>` (`exam-info-btn`) + `<StudyFocusTimerBadge scene="exam">` (`exam-focus-timer-badge`，180s 大题推导宽限)，进行中退出接入 `<SupportiveExitDialog>`。
- **答题卡与置信度**：答题卡 3 态过滤（全部/未答/标旗）与题卡底部置信度（确信/犹豫/蒙的）全部统一为 `<SegmentedControl size="xs">`。
- **4 层认知金字塔诊断报告（破形得分主锚点 + 峰终定律 Peak-End 闭环 + 零跳滚 Focus+Context + 交互式多选图例）**：
  - Layer 1 总览结论升级为非对称 12 列破形得分头带（`text-4xl sm:text-5xl font-black` 语义得分主锚点 + 3px 得分基线 + 历史增量 + 蒙对虚高/节奏基线对照）并内置确定性 **本卷高光锚点 (`exam-report-peak-highlight`, Peak)**；
  - Layer 2（`exam-layer2-structure`）通过 `.sk-diag-subgrid` 保证左题型双轴图与右 `380×252` 居中不撞字花瓣图（统一底部不截断全名 `rose-detail-strip`）3 行严格齐平；全图例接入 `<InteractiveChartLegendItem>` 多选过滤与双向悬停微放缩；
  - Layer 3（`exam-layer3-process`）以 `1.25fr : 1fr` 并排展示答题节奏脉冲图（`[全卷][前 1/3][中 1/3][后 1/3][自定义]` 胶囊 + 5 项交互图例）与 4 个速度×正确率象限分布带（`speed-accuracy-quadrant-strip`），通过受控 `pacingSeries` 实现**双向视觉协同（零命中图例自动淡化为 `0/N`）与跨侧互斥点击自动防死锁**；全部 4 大交互图表标题旁均挂载共享圆形 `<ChartResetButton>` (`chart-reset-type`/`module`/`pacing`/`habits`) 一键恢复默认视图。
  - Layer 4（`exam-layer4-action-plan`）独立横向 3 列考后提分处方，末尾收口于 **3 分钟闭环行动条 (`exam-report-closing-action`, End)**（一键直达薄弱闪卡/错题复盘/重练）；逐题明细与图表下钻统一走 `openQuestionDrawer`。

### 2.5 我的收藏夹（`CollectionsView.tsx` + `CollectionsInlineFilterPanel.tsx` · `view: 'collections'`）
- **画布原生收紧控制流、5 阶条目头与单一入口**：废除顶部 3 层叠卡片与重复「全部已收藏」/五色旗条/本地挖空按钮（挖空统一走顶栏 `<TopbarClozeSplitControl>` 并保留页内批量揭晓横幅 `collections-cloze-banner`）；顶部收紧为 `collections-intake-flow`（`h1` + `<PageInfoButton>` `collections-info-btn` → 发丝线分组导航带 → 单行动作条）；收藏条目头部遵循 5 阶序列（`[L1/L2 掌握态] → [L2 个人旗标] → [L3 低饱和 Indigo 单元标签] → [L4 无框标题与相对时间]`）。
- **平铺双态折叠筛选栏**：`<CollectionsInlineFilterPanel>` 使用 `surface="flat"` 与内嵌 `<Calendar>` 的 `<UnifiedSelect>`，空收藏组自动隐藏根治 `0/0`，底部 `<ListPaginationBar>` 零静默截断。

### 2.6 错题与薄弱知识点本（`ErrorNotebook.tsx` · `view: 'errors'`）
- **页头、页签感知说明、专注计时与 5 阶错题卡**：`h1` + 页签感知 `<PageInfoButton tabGuides activeTabKey>` (`errors-info-btn`，随 `errors | weak_concepts` 动态切换 3 段式教学说明) + `<StudyFocusTimerBadge scene="errors">` (`errors-focus-timer-badge`) + `<UnderlineTabs>`（错题本 | 薄弱知识点），收紧顶部 `errors-intake-flow` 控制流，返回总览接入 `<SupportiveExitDialog>`；错题卡片左上首位突出紧迫度（`高频错 ×N` / `未攻克` / `蒙对 ×N`），题型采用 7 色低饱和差异化 L3 标签，L4 时间戳彻底无框纯文本化。
- **平铺统一筛选与快捷操作**：两页签各自挂载唯一 `<InlineCollapsibleFilterBar surface="flat">`（双 `<Calendar>` 内嵌于 `<UnifiedSelect>` + 单键全清）；错题项走 `openQuestionDrawer` 单题抽屉；薄弱点卡片按严重度/成因先于单元标签排列并复用 `<MasteryRatingStrip>` 实时调分。

### 2.7 学习分析与演示沙箱（`AnalyticsDashboard.tsx` + `ExamArchiveLongitudinalPanels.tsx` + `AnalyticsDemoApp.tsx` + `SvgCharts.tsx` + `OlapCharts.tsx` · `view: 'analytics'`）
- **画布原生收紧页头、页签感知说明与无阻断滚轮链**：`h1` + 页签感知 `<PageInfoButton tabGuides activeTabKey>` (`analytics-info-btn`，随 `overview | exams | weak_topics` 动态切换 3 段式教学说明) + `<UnderlineTabs>`，收紧 `analytics-intake-shell` 顶部衔接；`ActivityHeatmapSvg` 与 `CrossMatrixTable` 改用 `.sk-scroll-x-pane`（`overflow-y: hidden; overscroll-behavior-y: auto`），`ChartCardShell` / `ModuleMasteryBarSvg` / `TypeTimingDrilldownChart` 与分析页嵌入式诊断/对比列表统一迁至 `.sk-thin-scrollbar`，根治纵向滚轮链截断；Tab 1 4-KPI 为非对称 12 列 `divide-x` 指标带 (`analytics-kpi-strip`，`lg:col-span-4` 课程掌握主锚点 + 严格瑞士纯数值-单位分离 + `记忆保持率` 旁内嵌 Tufte 目标基线 `目标 XX%` 与增量差值 + 暗舱克制 + 待复习一键跳转箭头)，图表图例全面升级 `<InteractiveChartLegendItem>` 多选与悬停微放缩。
- **Tab 2 测验诊断档案纵深工作台**：整页承载在 `<PageSheet>` 内（重开历史报告传 `embedded` 零双层嵌套），在历史测验档案表下方集成 `<ExamArchiveLongitudinalPanels>` (`exam-archive-longitudinal-panels`)——含**同卷多刷时序演进与逐题迁移漏斗**（非对称 12 列瑞士分离指标带 `same-paper-kpi-strip` 配提分/提速徽标与 Bandura 历史错题修复统计；多卷切换升级加长版 `<UnifiedSelect>` `same-paper-selector`，`preferredPopoverWidth={460}` + 多行完整卷名 + 次数徽标）、**跨卷题型与 5 档难度演变**、**跨卷选择 vs 大题四象限**与**四层概念穿透矩阵**，全部交互式图表标题旁均配圆形 `<ChartResetButton>` 一键复位。

### 2.8 知识图谱（`ConceptGraph.tsx` + `SemanticBubbleGraph.tsx` + `GraphViewportShell.tsx` + `GraphInlineFilterPanel.tsx` · `view: 'graph'`）
- **画布原生顶栏、固定记忆零碰撞 HUD 与安全让位平移**：页头与 `<SegmentedControl role="tablist">` (`graph-view-switcher`) 直落画布，`<GraphInlineFilterPanel>` 切换 `surface="flat"`；图谱画布与右侧排行栏 (`bubble-ranking-sidebar`) 合并至单一共享边框容器配中央 `1px` 竖发丝线分栏，近邻隔离模式禁空白误退全图，双模式统一全屏与居中 `zoomAt` 缩放；`GraphViewportShell` 采用**固定记忆零碰撞三角分配**——缩放/滚轮/全览/说明工具栏永久锚定右上角 `top-3 right-3`（`data-graph-toolbar-anchor="top-right"`）、折叠小地图贴角下沉至 `bottom-3 right-3`、`GraphLockedNodeBar` 稳定底置（`data-hud-placement="bottom-stable"` + `minimapVisible` 响应式宽度让位）；点击边缘或被 HUD 遮挡节点时由 `computeGraphHudAvoidance` 执行 160ms 最小位移安全平移（永不改变缩放倍率），图谱说明升级为 3 段式 What / Outcome / How `<GraphGuideContent>`。

---

## 3. 高频全局弹窗、页签感知说明体系与 Contract C13 4 档统一尺寸（`MODAL_SIZE_CLASSES`）
- **全站 4 档尺寸、工作区光学居中与 11 处页签感知 `<PageInfoButton>`（`dialog.tsx` + `page-info-button.tsx` + `tab-info-guides.ts` + `AppShell.tsx`）**：全屏无接缝暗幕 + 内层 `WORKSPACE_MODAL_OVERLAY_CLASS`（绑定实时同步的 `--sk-left-sidebar-offset`）消除桌面左侧栏造成的居中偏移；统一归档：`narrow (32rem)` 确认/退出窗、`standard (44rem)` 命令面板/页面说明/色标编辑/图谱说明、`wide (58rem)` **全部 6 大设置与管理弹窗统一等宽**（`DeckSettingsDialog` / `AppearanceDialog` / `AiSettingsDialog` / `AiPromptManagerDialog` / `ExportCenterDialog` / `ShortcutHelpDialog`）、`wider (74rem)` 双栏工坊（`ClozeStudioModal` / `FlashcardDetailEditModal` / `ExamShareStudioDialog`）、`fullscreen (96vw×92dvh)` 仅限 `MediaInspector`。`<PageInfoButton>` 新增 `TabScopedInfoGuide` 与 `tabGuides`/`activeTabKey` 支持（3 段式「能做什么 / 达到什么效果 / 怎么做」、兄弟页签快切与嵌套弹窗 `Esc` 隔离），覆盖全站 11 处多页签宿主（`AnalyticsDashboard`、`ErrorNotebook`、`DeckSettingsDialog`、`AppearanceDialog`、`AiSettingsDialog`、`AiPromptManagerDialog`、`ExportCenterDialog`、`ShortcutHelpDialog`、`ContextDrawer`、`AiMemoryDrawer`、`ClozeStudioModal`）。
- **`AppearanceDialog` (`size="wide"`)**：4 个一级 `<UnderlineTabs>`（**配色主题（10 亮 + 12 暗跨全色系）| 标注与色标 (`appearance-tab-annotations`) | 三域排版 + 4 档页面与沉浸闪卡显示宽度（窄/正常/宽/铺满，同步 `--sk-flashcard-card-max-width`）| 界面语言**）；`openColorLegendEditor(channel)` 直达「标注与色标」一级页签（零二次弹窗），由 ACV 色彩计算引擎（`study-color-engine.ts`）动态下发全站 25 个标注令牌。
- **`CommandPalette` (`size="standard"`)**：默认折叠无套盒 `<FilterSection>` 筛选 + 清晰多课程范围切换（`仅 <课程码>` vs `全部课程 (N)` 含 tooltip）+ 移除顶行多余关闭 `×`（保留遮罩点击/`Esc` 退出）+ 6 项快捷动作置顶 (`cmdk-quick-actions-group`) 且支持中英关键词实时过滤。
- **`ClozeStudioModal` (`size="wider"`)**：按卡类型精准区分弹窗标题 (`cloze-studio-modal-title`：编辑系统概念闪卡 / 编辑系统挖空闪卡 / 编辑个人挖空闪卡 / 新建个人挖空闪卡)，未修改面 100% 复用原始 HTML 实现详情/精读像素一致，搭配无损平衡 `htmlToEditableMarkdown`（保护嵌套 KaTeX 挖空色标与 `<`/`>`/`&` 实体，3 枚结构徽标不粘连）与每 Tab 100 步 Undo/Redo (`cloze-studio-btn-undo`/`redo`)。
- **`ConceptAnnotationsPanel`**：正文优先卡片 + 底部折叠单胶囊切色 + 顶栏唯一 `<Palette>` (`annotations-header-color-legend-btn`)。
- **`ExportCenterDialog` (`size="wide"`)**：6 组旧 `<fieldset>` 全部升级为 `<FilterSection>`，单 `<Palette>` 入口，永久剥离 7 槽密钥。
