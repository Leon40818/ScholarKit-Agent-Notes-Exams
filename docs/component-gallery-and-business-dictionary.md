# ScholarKit 统一组件展廊、交互契约与功能业务字典（v1.2 · Release A+B+Round 3 已实施基线）

> **定位与用途**：本文档是 ScholarKit 系统的**统一组件目录、全局红线契约与业务联动地图**。今后凡新增、调整或重构任何功能模块，均须先对照「Part A 宪章」校验体验与安全红线，再按「Part B 组件展廊」复用公共原语，最后依据「Part C 业务联动矩阵」同步更新所有关联页面，彻底杜绝“改了这里忘了兄弟页面”。
> *本文件随 ScholarKit v4.3 / v4.4 Release A + Release B 同步提交至模板仓库并持续维护。*

---

## Part A · 全局设计、安全与分析交互宪章（8 条硬契约）

| 编号 | 契约名称 | 强制执行标准 |
| :---: | :--- | :--- |
| **C1** | **ACV 反 AI 味 4 级表面与对称契约** | 全站严禁圆角卡片套圆角卡片。表面严格分层：`canvas`（画布底）→ 单层 `panel`（`1px` 边框）→ `inset/row`（发丝线 `border-inline-start` / `border-bottom` 分隔）→ `elevated/popover`（实底 ≥ 95% 不透明度）。多栏网格必须视觉平衡对称，严禁左 2 右 3 失衡；数字全面 `tabular-nums`，字重克制 `400/450/600`；明暗主题使用 Soft Ink 低饱和语义色板，禁止裸 `opacity` 暗淡文字。 |
| **C2** | **弹窗与抽屉呼吸感契约** | 所有 Dialog/Sheet 必须保证底部内边距 `>= 16px + env(safe-area-inset-bottom)`（禁止未分层样式将桌面底边距覆写为 `0px`）；含主操作按钮的弹窗须配独立 Sticky Footer；每页/弹窗严格最多 1 个 Primary 按钮。 |
| **C3** | **单页单入口筛选契约** | 同一页面内，同类筛选/范围选择**只允许存在 1 个统一入口**（可展开/折叠，生效规则通过统一激活条件条展示并支持一键全清）；严禁同页并存多个搜索框或互不联动的局部 Reset 按钮。 |
| **C4** | **默认开关与按需计费契约** | **零费用、零破坏性风险的有益功能**（如防剧透同源搁置、高优卡提前拉取、本地离线检索）**默认开启**；**涉及 API 扣费、隐私外发或覆写用户已有数据的功能**（如后台自动提炼记忆、考后下调掌握度、AI 自动改写薄弱本）**默认关闭**；多端点检索（如网页/图片/视频）必须实行**意图驱动按需调用**，纯文字查询绝不并发额外计费接口。 |
| **C5** | **两层数据列表与零静默截断契约** | 全站**严禁**硬编码 `.slice(0, N)` 静默截断隐藏数据，所有空态判定必须覆盖全部筛选维度并提供一键重置。对于卡片流与中小列表，统一接入轻量 headless `useListView<T>` + `<ListPaginationBar>`（`<=10` 项自动隐藏零噪点）；仅在多列高密度台账（测验明细、历史测验档案、全课薄弱总表等）使用完整 `<DataLedgerTable>`（搜索 + 筛选 + 排序 + 整表折叠 + 页容量 `10/25/50/全部` + 单行手风琴）。 |
| **C6** | **最小暴露（迪米特法则）与全白话去黑话契约** | 文案只说明当前开关的直接职责（如直标「AI 生图」），不向用户暴露内部兜底机制；禁止在面向学生的界面泄漏任何开发/考培/数仓/心理测量黑话（`BYOK/FSRS/GMAT/GRE/Bloom/Bento/PBKDF2/IndexedDB/Tarjan/OLAP/Slice/Dice/Pivot/IQR/RTE/护城河条/元认知校准/Filter Chips/Write-Only`），统一走 `ux-mode.ts` 白话映射；所有开发参数默认包裹在 `<CollapsibleAdvancedSection>` 折叠，且“展开开发参数”与“分析文案风格”解耦。 |
| **C7** | **6 槽密钥写后禁显、锁态只读与 `sk_enc_v2` 隔离契约** | 全站 **6 处**密钥槽（主 Key、多 Key 池、向量、AI 生图、联网搜索、**`customHeadersJson` 敏感头**）**仅在保存前编辑态允许切换明文**；真实明文密钥严禁进入已保存态 DOM 或 React State；保存后 UI 彻底禁用明文查看（仅显不可反查脱敏掩码）；密码锁态下硬禁止任何密钥修改/池增删/配置复制；采用 `sk_enc_v2` 单次派生加密落盘（强制 `await`）且 `file://` 下不支持加密时友好降级；导出 JSON 永久剥离全部密钥。 |
| **C8** | **视图对等、单一真相源可加性与自适应降级契约** | 相似视图共享外壳（`GraphViewportShell` / `ExamDiagnosticWorkspace`）；所有统计由单一引擎（重构后的 `exam-diagnostics.ts`）从原子事实聚合，严守 Kimball 可加性（先求和再算比率、复合题耗时按分值分摊、多概念上卷按去重 `(attemptId, questionId)` 聚合、空单元标 `—`）；所有主观标注/鼠标停留分析必须经 `AdaptiveSignalEngine`（基础集一次计算防闪屏、行为推演对 `isCorrect` 盲视、小样本护栏 $N \ge 6$）优雅降级并透明提示；行为遥测仅存 4 类高信噪比摘要（单题 `<= 220B`，零 `pointermove`，100% 本地且可关闭）。 |

---

## Part B · 统一组件展廊（Component Gallery）

### B.1 基础设计原语（`src/components/ui/`）

| 组件 | 路径 | 职责与变体 | 使用规范 |
| :--- | :--- | :--- | :--- |
| `Button` | `ui/button.tsx` | `default` / `outline` / `soft` / `secondary` / `ghost` / `destructive`；`xs/sm/default/icon` | 每视图/弹窗严格限 1 个 `default` |
| `Badge` | `ui/badge.tsx` | `default / primary / ok / warn / core / neutral` | Soft Ink 语义色 + `tabular-nums` |
| `Dialog` / `SheetContent` | `ui/dialog.tsx` | Radix Dialog 居中弹窗与侧滑抽屉 | 遵循 C2 呼吸感与 Sticky Footer |
| `FilterCheckbox` / `LinearSwitch` / `FormFieldHeader` | `ui/filter-checkbox.tsx` | 统一多选框、线性开关、像素对齐标题+动作槽 | 禁止混用裸原生 checkbox |
| `Progress` | `ui/progress.tsx` | 细线性进度条与分段指示 | 掌握率、队列进度、内联比例条 |

### B.2 v4.3 / v4.4 核心共享复合组件（全部已落地）

| 新增共享组件 | 路径 | 实施状态 | 职责与规范 | 全站复用落点 |
| :--- | :--- | :---: | :--- | :--- |
| **`useListView<T>` & `<ListPaginationBar>`** | `hooks/useListView.ts`、`components/ui/list-pagination-bar.tsx` | **Implemented** | 轻量无头列表状态（搜索/多筛选/排序/分页，`<=10` 项自动隐藏零噪点），杜绝 `.slice` 截断 | 收藏夹、错题本与薄弱概念本、AI 个人记忆抽屉、闪卡暂停恢复列表、SVG 图表高遗忘卡片列表 |
| **`<WriteOnlySecretInput>`** | `components/ui/write-only-secret-input.tsx` | **Implemented** | 4 态写后禁显密钥框（`empty/editing/persisted_locked/vault_locked`），真密钥永不入保存态 DOM；配防自动填充属性 | 全部 6 槽密钥（主 Key、多 Key 池、向量、AI 生图、联网搜索、`customHeadersJson` 敏感头） |
| **`<SearchableMultiSelect>`** | `components/ui/searchable-multi-select.tsx` | **Implemented** | 搜索式多选下拉框（含实时搜索、全选/薄弱快选/清空、项计数） | 闪卡统一筛选面板单元多选 |
| **`<EffortVisualSlider>`** | `components/ui/effort-visual-slider.tsx` | **Implemented** | Codex/ACV 物理触感思考强度滑块（拖拽+点击+键盘方向键、逐档色彩/光晕递进、`prefers-reduced-motion` 降级） | AI 输入框模型切换器、AI 设置页推理配置 |
| **`<CollapsibleAdvancedSection>`** | `components/ui/collapsible-advanced-section.tsx` | **Implemented** | 渐进披露容器（标准模式默认折叠，进阶模式默认展开且可手动收起；与分析文案风格解耦） | API 采样参数、`customHeaders`/`extra_body`、上下文覆盖、传输降级、CORS 代理、PlantUML 端点 |
| **`<GraphViewportShell>`** | `components/study/GraphViewportShell.tsx` | **Implemented** | DAG 与气泡图共享外壳（统一搜索、筛选、图例、HUD、全屏抽屉避让、`Esc`、非 passive 滚轮、可选 `sidebar` 交互侧栏插槽、底部含「AI 关联提问」动作浮条） | `ConceptGraph.tsx`（DAG）、`SemanticBubbleGraph.tsx`（语义气泡网络 + 右侧排行榜侧边栏） |
| **`concept-importance.ts`（0–100 量化重要度引擎）** | `lib/concept-importance.ts` | **Implemented** | 透明确定性 0–100 量化重要度引擎（5 档 `S/A/B/C/D`，按大纲权重 30 + 模拟卷实证覆盖 35 + 图谱枢纽 20 + 教学密度 15 拆分；无试卷知识库自动归一化至 100；与个人薄弱热度 0–100 彻底解耦） | `KnowledgeCard`、`ConceptFilterBar`、`ExportCenterDialog`、`FlashcardSession`、`SemanticBubbleGraph` |
| **`<DataLedgerTable>`** | `components/ui/data-ledger-table.tsx` | **Implemented** | ACV 工业台账（2 级工具栏 + 激活条件胶囊 + `/` 快捷搜索 + 多列排序 + 整表折叠 + 页容量 `10/25/50/全部` + 单行手风琴 + 多选对比 + 窄屏列裁剪） | 考后逐题与按知识点台账、历史测验诊断档案、全课薄弱点总表 |
| **`chart-primitives.ts` & `<OlapCharts>`** | `components/charts/{chart-primitives.ts,OlapCharts.tsx}` | **Implemented** | 共享零依赖严格 CSP 纯 SVG 图表原语与多维分析图（考察类型双轴图、难度阶梯、2 套低稀疏交叉矩阵、空心缺口优先花瓣图、自评 vs 实考哑铃图、单题型耗时与 $N\ge 6$ 区间、单知识点纵向曲线、节奏脉冲刷选、读题/决策拆解、单题阅读停留热力条与触屏时间线） | `ExamDiagnosticWorkspace`、`AnalyticsDashboard` |

### B.3 全仓业务域组件目录（清理废弃 `ExamReport.tsx` 后现存活跃组件）

- **外壳与全局弹窗 (`components/shell/`)**：`AppShell`, `ContextDrawer`, `CommandPalette`, `AppearanceDialog`, `ExportCenterDialog`, `ShortcutHelpDialog`
- **讲义阅读与知识图谱 (`components/study/`)**：`ModuleView`, `KnowledgeCard`, `ConceptFilterBar`, `BilingualContent`, `RichHtml`, `WorkedExample`, `ComparisonMatrix`, `CalloutAndDiagram`, `DiagramViewport`, `ImageViewport`, `MediaInspector`, `FlagPickerPopover`, `GraphViewportShell`, `ConceptGraph`, `SemanticBubbleGraph`
- **记忆巩固与统一学习分析 (`components/retention/`)**：`MasteryDashboard`, `FlashcardSession`, `CollectionsView`, `ErrorNotebook`, `AnalyticsDashboard`（3-Tab 统一学习分析中心）, `DateFilterSortBar`
- **测验与多维诊断 (`components/exam/`)**：`ExamWorkbench`, `QuestionCard`, `grading.ts`, `ExamDiagnosticWorkspace` *(破坏性替代并删除旧 `ExamReport.tsx`)*, `ExamShareStudioDialog` *(收纳于次级导出菜单)*
- **零依赖数据可视化 (`components/charts/`)**：`chart-primitives.ts`, `SvgCharts`, `OlapCharts`
- **AI 助教套件 (`components/ai/` & `tutor/`)**：`AiTutorPanel`, `AiSettingsDialog`, `AiMediaEmbeddingSettingsTab`, `AiMemoryDrawer`, `AiPromptManagerDialog`, `SelectionAskBar`, `AiMarkdown`, `AiDiagramBlocks`, `AiMediaGallery`, `tutor/{useAiTutorController, helpers, AiHeaderBar, AiTopicSidebar, AiMessageStream, AiMessageCard, AiComposer, AgentSkillPicker, ComposerModelSwitcher, AiContextMonitorPopover}`

---

## Part C · 功能与业务字典（Business-to-Component 联动影响矩阵）

> **每次迭代防漏改检查表**：修改任何一行的核心引擎或字段时，必须按最右列逐一核对全部消费端。

| # | 业务域 | 存储 / 状态真相源 | 核心引擎 (`engine/` · `lib/`) | 消费端 UI 组件 | 修改时的「必查同步清单」 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| **1** | **知识点熟练度 (1–5)、量化重要度 (S–D)、标旗 (5 色) 与收藏夹** | `conceptProgress`, `collections`, `concept.importance` | `study-context.tsx`, `mastery.ts`, `flags.ts`, `concept-importance.ts`, `concept-filter.ts` | `KnowledgeCard`, `ModuleView`, `AppShell`, `CollectionsView`, `GraphViewportShell`, `SemanticBubbleGraph`, `FlashcardSession`, `ErrorNotebook`, `MasteryDashboard`, `AnalyticsDashboard`, `ExamDiagnosticWorkspace`, `ExportCenterDialog` | 改熟练度/重要度/标旗/筛选时须同步核查：**知识卡量化徽章 + 组合筛选「隐藏低重要度」 + 闪卡单入口面板 + 双图谱与气泡排行榜 + 收藏夹 + 错题薄弱榜 + 导出粒度筛选** |
| **2** | **双轨间隔记忆（FSRS 闪卡）** | `fsrsCards` (`boostReasons[]`), `fsrsReviewLogs`, `fsrs-deck-settings:v1` | `fsrs.ts`, `fsrs-session.ts`, `exam-sprint.ts`, `concept-cues.ts`（双语非剧透线索）, `concept-importance.ts`, `study-context.tsx` | `FlashcardSession`（单入口 `[筛选 ▾]` 统一面板 + 节奏预设收敛进牌组设置）, `ExamDiagnosticWorkspace`, `AnalyticsDashboard`, `MasteryDashboard`, `ErrorNotebook`, `useAiTutorController` | 改卡片元数据/参数预设/提权时须同步核查：**闪卡单入口筛选与全模式组合过滤 + 实时双语卡面回忆线索 + 考后加频 + AI 提权防清冷却 + 学习分析成熟度与考前保持率预测** |
| **3** | **测验作答、高信噪比行为遥测与多维诊断引擎** | `examAttempts`（含 `title/isCustomDrill/questionRefs` 与 `<=220B` `QuestionTelemetry`）, `examDrafts`, `wrongItems` | `exam/grading.ts`, `exam-taxonomy.ts`, **`exam-diagnostics.ts`**（单一真相源：原子事实 + Kimball 切片聚合 + 环安全 DAG 根因 + 双场对比）, **`exam-telemetry.ts`**（4 信号遥测 + 自适应降级） | `ExamWorkbench`, `QuestionCard`, `ExamDiagnosticWorkspace`, `AnalyticsDashboard`（测验档案 & 跨场对比）, `OlapCharts`, `ErrorNotebook`, `MasteryDashboard` | 改题型/难度/耗时/置信度/遥测字段时须同步核查：**跨卷错题用 `q.examId` + 全标注桌面/零标注触屏/历史旧卷三类降级 + 原子可加性与复合题分摊 + 正确率盲视 MECE + 单题热力条** |
| **4** | **全局学习分析与 AI 诊断存档** | `dailyStudyStats`, `studyReports`, `fsrsReviewLogs`, `examAttempts` | `learning-analytics.ts`, `exam-diagnostics.ts`, `study-context.tsx` | `AnalyticsDashboard`, `SvgCharts`, `OlapCharts`, `MasteryDashboard`, `ExportCenterDialog` | 改图表指标/刷选联动/白话术语时须同步核查：**全局总览 + 测验档案 + 全课薄弱总表 + 首页摘要条 + `ux-mode`** |
| **5** | **薄弱知识点聚合与多源提权** | `conceptProgress.weaknessSignals[]`, `wrongItems`, `fsrsCards.priorityBoost`, `fsrsCards.boostReasons[]` | `weakness-engine.ts`, `study-context.tsx` (`markConceptWeakness`), `concept-topology.ts` (环安全 DAG 根因) | `ErrorNotebook`, `ExamDiagnosticWorkspace`, `useAiTutorController`, `AiMemoryDrawer`, `FlashcardSession` | 改提权等级/冷却规则时须同步验证：**考后 `+2` 与 AI `+1` 互不冲掉 `consecutivePassCount` 与 `boostReasons[]`，且默认不覆盖熟练度** |
| **6** | **知识图谱可视化（DAG + 语义气泡 + 交互排行榜）** | `concepts[].prereqs`, `course.exams`, 向量缓存 | `concept-topology.ts`, `concept-network.ts`, `concept-importance.ts`, `ai-rag.ts` | `GraphViewportShell`, `ConceptGraph`, `SemanticBubbleGraph`（右侧交互排行榜侧边栏 + 客观重要度/模拟卷考频/个人薄弱三指标分离）, `ContextDrawer`, `AiTutorPanel` | 凡改筛选/搜索/HUD/快捷键/全屏/底部节点操作栏，**必须落在 `GraphViewportShell`**；气泡大小/排行同步隐藏低重要度，严禁混同客观考频与个人错题热度 |
| **7** | **AI 多渠道配置、真实上下文与写后锁密安全** | `scholarkit:ai-config:v1`（绝不进导出 JSON） | `ai-config.ts`, `ai-client.ts` (`probeModelContextMetadata`), `ai-thinking.ts`, `ai-capabilities.ts`, `crypto-vault.ts` (`sk_enc_v2`) | `AiSettingsDialog`（连通测试自动实测云/本地 `contextWindow`）, `AiMediaEmbeddingSettingsTab`（`reuse_chat` 自动拉取向量模型）, `useAiTutorController`（首轮实测补全上下文）, `WriteOnlySecretInput`, `EffortVisualSlider`, `ComposerModelSwitcher`, `AiContextMonitorPopover` | 改厂商模板/模型拉取/安全机制时须同步核查：**模板卡外链 + `/models` 与首轮对话实测上下文（不覆盖手动 override）+ 6 处 `WriteOnlySecretInput` 写后禁显（含 `customHeadersJson` 敏感头）+ `sk_enc_v2` 单次派生 + 保存口令引导流** |
| **8** | **AI 助教会话、RAG 检索与个人记忆库** | `aiThreads`, `aiMessages`, `aiMemories`, `ScholarKitVectorCacheDB` | `ai-rag.ts`, `rag-chunks.ts`, `vector-store.ts`, `ai-memory.ts`, `ai-compaction.ts`, `ai-store.ts`, `ai-prompts.ts`, `ai-macros.ts`, `selection-actions.ts` | `AiTutorPanel`, `tutor/*`, `AiMemoryDrawer`, `AiPromptManagerDialog`, `SelectionAskBar`, `KnowledgeCard` | 改 RAG/向量拉取/记忆提炼开关时须同步核查：**`autoDistillEnabled` 默认关闭 + 向量复用自动拉模型 + 记忆库去截断** |
| **9** | **AI 生图、按需联网检索与图表渲染** | `ScholarKitMediaCacheDB`（LRU WebP + 附件） | `ai-image.ts`, `ai-image-task-manager.ts`, `ai-task-protocol.ts`, `ai-search.ts`（意图按需路由 + 1× 测试）, `file-attachments.ts` | `AiMarkdown`, `AiDiagramBlocks`, `AiMediaGallery`, `AiComposer`, `AiMediaEmbeddingSettingsTab` | 改检索/生图逻辑时须验证：**AI 生图区遵循最小暴露 + Serper/Brave 纯文字仅 1 次请求（破坏性三态 `'auto'|'off'|'always'`、入口统一解算布尔防 422）+ Studio & Portable 双构建 + 严格 CSP 零 `eval`** |
| **10** | **外观主题、多语言、快捷键、标准/进阶模式与本地挂载** | `prefs:v1`, `appearance:v1`, `ux-mode:v1`, File System Access Handle | `appearance.ts`, `i18n.ts`, `ux-mode.ts`, `shortcuts.ts`, `kb-type.ts`, `sync.ts`, `local-file-mount.ts` | `AppShell`, `AppearanceDialog`, `ShortcutHelpDialog`, `ExportCenterDialog`, `CollapsibleAdvancedSection` 及全站 | 新增任何 UI 必须同步补齐 **ZH/EN i18n** + **`ux-mode` 去黑话** + **高级参数折叠** + **`sync.ts` 局部安全合并** |
