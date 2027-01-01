# ScholarKit 原子级双向功能字典（Feature ↔ UI Dictionary）

> **机读真相源**：[docs/architecture/feature-ui-registry.json](architecture/feature-ui-registry.json)（每次 CI 自动执行 `pnpm run audit:feature-map` 校验文件与 `data-testid` 100% 真实存在，零文档腐烂）  
> **配套文档**：[组件展廊 v2.0](component-gallery-and-business-dictionary.md) · [UI 一致性审计报告](architecture/ui-consistency-audit.md) · [正反向孤儿审计闭环报告](architecture/feature-ui-orphan-report.md) · [阶段开发验收手册](development-acceptance-handbook.md)

---

## 1. 全局外壳与跨页基础设施（`AppShell` / `ContextDrawer`）

| 原子交互入口 | 原语 / 定位 (`data-testid`) | 用户可执行操作 | 绑定状态与引擎真相源 | 页面跳转与跨页联动 |
| :--- | :--- | :--- | :--- | :--- |
| **阅读密度切换** | `<SegmentedControl>` (`topbar-reading-mode-control`) | 精读 / 速记互斥切换 | `StudyContext.setReadingMode` (`prefs:v1`) | 同步所有讲义卡片与摘要显示 |
| **双语视图切换** | `<SegmentedControl>` (`topbar-language-mode-control`) | 纯英 / 英+中 / 双栏 / 中文 | `StudyContext.setLanguageMode` (`prefs:v1`) | 联动 `BilingualContent`、单卡可见挖空计数 |
| **全页挖空开关** | 定宽 Toggle (`topbar-cloze-toggle`) | 开关全页挖空遮挡（`Alt+C`），零位移不变形 | `StudyContext.toggleClozeEnabled` | 联动讲义批量揭晓横幅与收藏夹挖空开关 |
| **顶栏组合筛选** | `<UnifiedFilterTrigger>` (`topbar-filter-toggle`) | 展开/暂停/清空居中筛选浮层（`\`） | `ConceptFilterContext` → `<ConceptFilterBar>` | 扣除 `--sk-left-sidebar-offset` 居中主阅读区 |
| **全局检索入口** | 按钮 (`open-command-palette-btn`) | 打开检索与快捷动作中心（`Ctrl+K` / `/`） | `StudyContext.setCommandOpen` | 打开 `<CommandPalette>` |
| **界面语言切换** | 幽灵按钮 (`ui-locale-toggle`) | 切换 `zh-CN` / `en` | `StudyContext.toggleUiLocale` (`i18n.ts`) | 实时切换全站 UI 与 `document.lang` |
| **AI 助教入口** | 按钮 (`open-ai-tutor-btn`) | 打开/关闭右侧非阻塞 AI 助教抽屉 | `StudyContext.openAiTutor` | 切换 `ContextDrawer` Tab 3 并推拉主列 |
| **左侧栏调宽手柄** | `role="separator"` (`left-sidebar-resize-handle`) | 拖拽调宽（200–420px）、双击复位 256px、键盘微调 | `sidebar-layout.ts` (`scholarkit:sidebar-widths:v1`) | 同步 `--sk-left-sidebar-offset` 与 `useSidebarWidthAnchorPin` |
| **右侧目录调宽手柄** | `role="separator"` (`right-toc-resize-handle`) | 拖拽调宽（196–400px）、双击复位 240px、键盘微调 | `sidebar-layout.ts`（保底 `>= 520px` 阅读区） | 同步 `--sk-right-toc-offset` 与顶栏悬停带 |
| **章节目录按小节折叠** | 分组树 (`toc-grouped-list` / `toc-section-toggle-*` / `toc-toggle-all-sections-btn`) | 逐小节折叠/展开、一键全展全收；定位与标旗跳自动展开 | `groupModuleTocSections` (`scholarkit:toc-collapsed:v1`) | 折叠态显示子项数并保留 ScrollSpy 柔和激活指示 |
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
- **单卡挖空交互**：正文单击 `.sk-cloze` 直接在答案↔遮挡间切换（彻底移除悬停 `×`）；划词命中任意 1 字符系统/个人挖空即在 `<SelectionAskBar>` 显示「删除挖空」(`selection-remove-cloze`) 并支持撤销 Toast；单卡挖空管理卡采用「个人置顶 + 活跃默认可删 + 已删默认折叠恢复 + 悬停降透 `opacity-25` 与正文 `pulseClozeInDom` 呼吸闪烁」。
- **划词批注气泡与右轨**：正文内联批注气泡采用纯 CSS 纸墨轮廓+左下尖尾+居中数字（零 Emoji）；`migrateLegacyConceptNote` 保证右轨角标与批注抽屉条数 100% 一致。
- **关联习题芯片**：底部关联习题点击直接走 `openQuestionDrawer` 在右侧抽屉预览/试做，绝不打断讲义阅读位置。

### 2.3 智能记忆复习（`FlashcardSession.tsx` + `VerticalFeedStage.tsx` + `DeckSettingsDialog.tsx` · `view: 'flashcards'`）
- **两段式沉浸聚焦流**：开局准备台（`h1` + `<PageInfoButton>` `flashcard-guide-btn` + `<FlashcardInlineFilterPanel>` + 开始按钮）→ 学习态（36px `flashcard-immersive-topbar` + 筛选/复习设置弹窗，闪卡占据 85%+ 视口）。
- **统一沉浸横版交互**：正反两面点击卡片空白处或 `Space`/`Enter` 自由翻面与翻回；移动端水平左右滑 & 桌面 `J`/`K`/`←`/`→` 切上下题；上一题自动清空上一题熟练度评分（最多 5 步记忆栈）；下一题执行 `quickNextRating`（默认 `good`，可在复习设置切 `easy`/`hard`/`skip`）。
- **56px 单轴右轨**：标旗、收藏、批注、口诀、原卡、更多 + 底部「撤回 N/5」；点击「更多」紧贴右轨另起一列纵向展开 (`feed-more-column`)，零重复标旗。
- **复习设置弹窗 (`DeckSettingsDialog`)**：全仓更名「复习设置」，采用 `<UnderlineTabs>`（节奏与快捷 | 条件自动标注 | 高级公式引擎）、发丝线去套盒、快捷下一题 `<SegmentedControl>`、渐进披露 `learningStepsMinutes`、3 套公式实战模板与实时沙盒试算预览表。

### 2.4 练习与模考及考后多维诊断（`ExamWorkbench.tsx` + `QuestionCard.tsx` + `ExamDiagnosticWorkspace.tsx` · `view: 'exam'`）
- **顶栏模式切换**：`<SegmentedControl>` (`exam-mode-switcher`：练习 | 模考) + `<PageInfoButton>` (`exam-info-btn`)。
- **答题卡与置信度**：答题卡 3 态过滤（全部/未答/标旗）与题卡底部置信度（确信/犹豫/蒙的）全部统一为 `<SegmentedControl size="xs">`。
- **交卷报告单题抽屉**：逐题表现表点击原题或图表下钻点击走 `openQuestionDrawer`，完整保留报告页与筛选切片状态；报告内 5 组图表切换全部统一为 `<SegmentedControl size="xs">`。

### 2.5 我的收藏夹（`CollectionsView.tsx` + `CollectionsInlineFilterPanel.tsx` · `view: 'collections'`）
- **页头与挖空**：`h1` + `<PageInfoButton>` (`collections-info-btn`) + 定宽零位移 `collections-cloze-toggle`（开启后页内展开全揭晓/全重遮横幅）。
- **页内双态折叠筛选栏**：`<CollectionsInlineFilterPanel>`（C10 载体 B），空收藏组自动隐藏根治 `0/0`，`hiddenActiveCount` 严格排除全局 `collectionIds`；底部 `<ListPaginationBar>` 零静默截断。

### 2.6 错题与薄弱知识点本（`ErrorNotebook.tsx` · `view: 'errors'`）
- **页头与双页签**：`h1` + `<PageInfoButton>` (`errors-info-btn`) + `<UnderlineTabs>`（错题本 | 薄弱知识点）。
- **统一筛选与快捷操作**：两页签各自挂载唯一 `<InlineCollapsibleFilterBar>`（单键全清）；错题项走 `openQuestionDrawer` 单题抽屉；薄弱点卡片复用 `<MasteryRatingStrip>` 实时调分。

### 2.7 学习分析与演示沙箱（`AnalyticsDashboard.tsx` + `AnalyticsDemoApp.tsx` + `SvgCharts.tsx` · `view: 'analytics'`）
- **页头与图表切换**：`h1` + `<PageInfoButton>` (`analytics-info-btn`) + `<UnderlineTabs>`；热力图范围/周期切换统一为 `<SegmentedControl size="xs">`。
- **历史报告原题抽屉闭环**：向 `<ExamDiagnosticWorkspace>` 透传真实 `onJumpToQuestion` → `openQuestionDrawer`，恢复「查看原题与解析」按钮与图表点击下钻；`AnalyticsDemoApp` 同步走真抽屉（移除假 Toast）。

### 2.8 知识图谱（`ConceptGraph.tsx` + `SemanticBubbleGraph.tsx` + `GraphInlineFilterPanel.tsx` · `view: 'graph'`）
- **单行精准顶栏**：动态展示当前视图节点/边/主题组计数 + `<SegmentedControl role="tablist">` (`graph-view-switcher`) + 动态着色图例。
- **单页单入口页内筛选**：唯一 `<GraphInlineFilterPanel>` (`graph-inline-filter-bar`) 收口全页唯一搜索框、唯一范围下拉（DAG 章节 / 气泡主题与章节）、唯一 `隐藏低优 (C/D)` 开关、唯一清空钮与接力行动。
- **瘦身排行榜与防误退画布**：右侧排行栏 (`bubble-ranking-sidebar`) 仅留排序维度、升降序、列表与分页（零重复筛选控件）；双模式在只看近邻隔离态下点击空白画布严格 NO-OP（仅点「恢复全图」或 `Esc` 退出）；双模式共享单一全屏容器与居中 `zoomAt` 缩放。

---

## 3. 高频全局弹窗（`CommandPalette` / `ClozeStudioModal` / `ConceptAnnotationsPanel` / `ExportCenterDialog`）
- **`CommandPalette`**：默认折叠无套盒 `<FilterSection>` 筛选 + 课程 `<SegmentedControl>` + 6 项快捷动作置顶 (`cmdk-quick-actions-group`) 且支持中英关键词实时过滤。
- **`ClozeStudioModal`**：分栏编辑 + 每 Tab 100 步 Undo/Redo (`cloze-studio-btn-undo`/`redo`) + `sm:pr-12` 避让关闭 `×` + 将「默认挖空」全选/全不选复选框 (`cloze-studio-default-clozes-check`) 并入高亮联动栏（单项微调走文本框编辑）并去重 `<Palette>`。
- **`ConceptAnnotationsPanel`**：正文优先卡片 + 底部折叠单胶囊切色 + 顶栏唯一 `<Palette>` (`annotations-header-color-legend-btn`)。
- **`ExportCenterDialog`**：6 组旧 `<fieldset>` 全部升级为 `<FilterSection>`，单 `<Palette>` 入口，永久剥离 7 槽密钥。
