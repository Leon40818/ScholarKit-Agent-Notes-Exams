# ScholarKit 原子级双向功能字典（Feature ↔ UI Dictionary）

> **机读真相源**：[docs/architecture/feature-ui-registry.json](architecture/feature-ui-registry.json)（每次 CI 自动执行 `pnpm run audit:feature-map` 校验文件与 `data-testid` 100% 真实存在，零文档腐烂）  
> **配套文档**：[组件展廊 v2.0](component-gallery-and-business-dictionary.md) · [UI 一致性审计报告](architecture/ui-consistency-audit.md) · [正反向孤儿审计闭环报告](architecture/feature-ui-orphan-report.md) · [阶段开发验收手册](development-acceptance-handbook.md)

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

### 2.1 课程总览（`MasteryDashboard.tsx` · `view: 'dashboard'`）
- **标题区说明**：`<PageInfoButton>` (`dashboard-info-btn`) 说明总览指标与推荐入口。
- **快速跳转卡**：直达讲义章节、待复习记忆卡队列、模拟卷与错题薄弱本（`StudyContext.navigate`）。

### 2.2 讲义学习与知识卡（`ModuleView.tsx` + `KnowledgeCard.tsx` + `RichHtml.tsx` + `SelectionAskBar.tsx` · `view: 'module'`）
- **标题区说明**：`<PageInfoButton>` (`module-info-btn`)。
- **三组独立关系条**：前置知识 / 解锁后续 / 易混邻近各自独立成行（`concept-relation-group-*`），每组 `ResizeObserver` 实测超过 2 行才显示「展开其余 N 项」(`concept-links-toggle-btn`)；点击芯片进 `ContextDrawer`。
- **1–5 分熟练度评分**：共享 `<MasteryRatingStrip>` (`mastery-scale`)，点选设分、再点清零，实时联动目录/薄弱本/图谱/分析页。
- **单卡挖空交互**：正文单击 `.sk-cloze` 直接在答案↔遮挡间切换（明文态恢复 `cursor: text` 与可选态，并配指针拖拽 `>4px` / 非折叠选区 / 双击三击防误触门禁，划词不再与切换冲突）；划词命中任意 1 字符系统/个人挖空即在 `<SelectionAskBar>` 显示「删除挖空」(`selection-remove-cloze`) 并支持撤销 Toast；单卡挖空管理卡采用「个人置顶 + 活跃默认可删 + 已删默认折叠恢复 + 悬停降透 `opacity-25` 与正文 `pulseClozeInDom` 呼吸闪烁」。
- **划词批注气泡与右轨**：正文内联批注气泡采用纯 CSS 纸墨轮廓+左下尖尾+居中数字（零 Emoji）；`migrateLegacyConceptNote` 保证右轨角标与批注抽屉条数 100% 一致。
- **关联习题芯片**：底部关联习题点击直接走 `openQuestionDrawer` 在右侧抽屉预览/试做，绝不打断讲义阅读位置。

### 2.3 智能记忆复习（`FlashcardSession.tsx` + `FlashcardCatalogGrid.tsx` + `FlashcardMasonrySkimView.tsx` + `FlashcardDetailEditModal.tsx` + `VerticalFeedStage.tsx` + `DeckSettingsDialog.tsx` · `view: 'flashcards'`）
- **4 槽语义商品网格与单一入口**：开局准备台内置精简工具条（严格移除重复「复习设置」按钮与重复三色计数）与实时响应筛选的 3 列电商商品卡片网格 (`flashcard-catalog-grid`)：左侧 `3px` S–D 重要度色脊 + 槽位 1（客观重要度/类型）+ 槽位 2（纯个人五色旗标与星标）+ 槽位 3（悬停滚播标题与 3 行无剧透摘录）+ 槽位 4（互斥学习健康胶囊 `AlertTriangle 易忘 ×N` / `已掌握` / `薄弱` / `未评` + 单一启动键 `[▶]`，无冗余悬停「详情 ↗」）；点击卡片打开**默认双面对照**的 `<FlashcardDetailEditModal>` (`flashcard-detail-edit-modal`)。
- **双模沉浸复习（专注精刷 | 考前无界瀑布流速览）**：准备台可一键直入「沉浸精刷」或「考前速览」，进入学习态后 36px 沉浸微顶栏提供 `<SegmentedControl>` (`flashcard-immersive-mode-switcher`) 无缝互切：
  - **沉浸精刷 (`focus`)**：主区采用双轴视觉光学居中 (`flashcard-focus-optical-stage`)，56px 单轴右轨外侧展开零遮挡「更多」列 (`feed-more-column`)，支持正反面点击翻面/翻回与 5 步清空评分回退。
  - **考前无界瀑布流速览 (`skim`)**：`<FlashcardMasonrySkimView>` (`flashcard-masonry-skim-grid`) 以响应式多列纵向无界瀑布流展开全部正反面窄高矩形卡片，背面答案默认展开并按最大高度截断追加句尾省略号，零熟练度打分按钮（防误改 FSRS 曲线），点击任意卡进入默认双面对照详情编辑收藏/标旗/批注/口诀。
- **复习设置弹窗 (`DeckSettingsDialog`)**：精简为 2 正交 `<UnderlineTabs>`（复习策略与间隔引擎 | 条件自动标注），顶部一键预设联动 2×2 **统一 4 选 1 间隔引擎**（智能记忆曲线 / 考前突击 / 长效积累 / 自定义公式），所有引擎均常显真实生效规则与 4 档实时试算预览表（零空白占位错觉）及一键派生自定义公式。

### 2.4 练习与模考及考后多维诊断（`ExamWorkbench.tsx` + `QuestionCard.tsx` + `ExamDiagnosticWorkspace.tsx` · `view: 'exam'`）
- **顶栏模式切换**：`<SegmentedControl>` (`exam-mode-switcher`：练习 | 模考) + `<PageInfoButton>` (`exam-info-btn`)。
- **答题卡与置信度**：答题卡 3 态过滤（全部/未答/标旗）与题卡底部置信度（确信/犹豫/蒙的）全部统一为 `<SegmentedControl size="xs">`。
- **4 层认知金字塔诊断报告（零跳滚 Focus+Context + Subgrid 齐平 + 节奏×四象限对称）**：
  - Layer 1 总览结论；
  - Layer 2（`exam-layer2-structure`）通过 `.sk-diag-subgrid` 保证左题型双轴图与右 `380×252` 居中不撞字花瓣图（统一底部不截断全名 `rose-detail-strip`）3 行严格齐平；吸顶切片条置顶「一键重置全部 (N)」且删除冗余趋势/题型胶囊；点击多选 `>=2` 个知识点或题型时 `exam-layer2-focus-dock` 动态切换为横向对比剖析；
  - Layer 3（`exam-layer3-process`）以 `1.25fr : 1fr` 并排展示答题节奏脉冲图（`6px` 框选与单击锁定状态条解耦防误弹抽屉 + `pacing-micro-kpi-strip`）与自感/速度×正确率四象限分布带（`speed-accuracy-quadrant-strip`），消除底部空白；
  - Layer 4（`exam-layer4-action-plan`）独立横向 3 列考后提分处方；逐题明细与图表下钻统一走 `openQuestionDrawer`。

### 2.5 我的收藏夹（`CollectionsView.tsx` + `CollectionsInlineFilterPanel.tsx` · `view: 'collections'`）
- **页头与挖空**：`h1` + `<PageInfoButton>` (`collections-info-btn`) + 定宽零位移 `collections-cloze-toggle`（开启后页内展开全揭晓/全重遮横幅）。
- **页内双态折叠筛选栏**：`<CollectionsInlineFilterPanel>`（C10 载体 B），空收藏组自动隐藏根治 `0/0`，`hiddenActiveCount` 严格排除全局 `collectionIds`；底部 `<ListPaginationBar>` 零静默截断。

### 2.6 错题与薄弱知识点本（`ErrorNotebook.tsx` · `view: 'errors'`）
- **页头与双页签**：`h1` + `<PageInfoButton>` (`errors-info-btn`) + `<UnderlineTabs>`（错题本 | 薄弱知识点）。
- **统一筛选与快捷操作**：两页签各自挂载唯一 `<InlineCollapsibleFilterBar>`（单键全清）；错题项走 `openQuestionDrawer` 单题抽屉；薄弱点卡片复用 `<MasteryRatingStrip>` 实时调分。

### 2.7 学习分析与演示沙箱（`AnalyticsDashboard.tsx` + `AnalyticsDemoApp.tsx` + `SvgCharts.tsx` · `view: 'analytics'`）
- **页头与图表切换**：`h1` + `<PageInfoButton>` (`analytics-info-btn`) + `<UnderlineTabs>`；热力图范围/周期切换统一为 `<SegmentedControl size="xs">`。
- **历史报告原题抽屉、浮点精度清洗与双栏均衡**：向 `<ExamDiagnosticWorkspace>` 透传真实 `onJumpToQuestion` → `openQuestionDrawer`；`formatCleanDecimal` 彻底清除留存差值等浮点精度尾数；30 天预测图同步 `forecastCapacity` 并内置 **4 周负荷分段带** (`forecast-weekly-breakdown`)，章节掌握图内置 **掌握漏斗 + Top-3 优先薄弱知识点直达** (`module-mastery-funnel`)，通过 `ChartCardShell` 吸底均衡消除双栏留白；7 大全局图表全量接入 `<ChartInsightBanner>` 并在 `AnalyticsDemoApp` 3 套画像间实时分化。

### 2.8 知识图谱（`ConceptGraph.tsx` + `SemanticBubbleGraph.tsx` + `GraphInlineFilterPanel.tsx` · `view: 'graph'`）
- **单行精准顶栏**：动态展示当前视图节点/边/主题组计数 + `<SegmentedControl role="tablist">` (`graph-view-switcher`) + 动态着色图例。
- **单页单入口页内筛选**：唯一 `<GraphInlineFilterPanel>` (`graph-inline-filter-bar`) 收口全页唯一搜索框、唯一范围下拉（DAG 章节 / 气泡主题与章节）、唯一 `隐藏低优 (C/D)` 开关、唯一清空钮与接力行动。
- **瘦身排行榜与防误退画布**：右侧排行栏 (`bubble-ranking-sidebar`) 仅留排序维度、升降序、列表与分页（零重复筛选控件）；双模式在只看近邻隔离态下点击空白画布严格 NO-OP（仅点「恢复全图」或 `Esc` 退出）；双模式共享单一全屏容器与居中 `zoomAt` 缩放。

---

## 3. 高频全局弹窗（`CommandPalette` / `ClozeStudioModal` / `ConceptAnnotationsPanel` / `ExportCenterDialog`）
- **`CommandPalette`**：默认折叠无套盒 `<FilterSection>` 筛选 + 清晰多课程范围切换（`仅 <课程码>` vs `全部课程 (N)` 含 tooltip）+ 移除顶行多余关闭 `×`（保留遮罩点击/`Esc` 退出）+ 6 项快捷动作置顶 (`cmdk-quick-actions-group`) 且支持中英关键词实时过滤。
- **`ClozeStudioModal`**：分栏编辑 + 每 Tab 100 步 Undo/Redo (`cloze-studio-btn-undo`/`redo`) + `sm:pr-12` 避让关闭 `×` + 将「默认挖空」全选/全不选复选框 (`cloze-studio-default-clozes-check`) 并入高亮联动栏（单项微调走文本框编辑）并去重 `<Palette>`。
- **`ConceptAnnotationsPanel`**：正文优先卡片 + 底部折叠单胶囊切色 + 顶栏唯一 `<Palette>` (`annotations-header-color-legend-btn`)。
- **`ExportCenterDialog`**：6 组旧 `<fieldset>` 全部升级为 `<FilterSection>`，单 `<Palette>` 入口，永久剥离 7 槽密钥。
