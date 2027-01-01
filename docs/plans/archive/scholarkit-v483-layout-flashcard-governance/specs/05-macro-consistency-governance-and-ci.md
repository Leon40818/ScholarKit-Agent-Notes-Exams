# Spec 05：单页单入口、跨页样式语义宏观一致性与功能聚类治理体系（Rules + AGENTS.md + CI）

## 1. 治理目标
本次实测暴露了“闪卡准备台同时出现两个「复习设置」按钮、同一右上角槽位混放系统遗忘告警与个人标记、`<Flame>` 图标跨场景语义自相矛盾”等深层一致性问题。为防止未来任何开发或 AI Agent 在迭代中再次破坏一致性，必须将以下 **3 大铁律** 固化为**文档规则 + `AGENTS.md` 持久不变量 + 强制验收 Checklist + 自动化 CI 静态阻断脚本**：

1. **单页单入口铁律（Single Entry Point per Action per View）**：
   - 同一业务视图/弹窗的同一显示状态下，同类功能动作（设置、筛选、新建、导出、色标说明、重置）**严格只允许 1 个可见入口**；严禁在页头和下方工具条/侧栏重复放置相同功能按钮或重复统计计数器。
2. **跨页面样式与图标语义宏观一致性（Macro Style & Semantic Consistency）**：
   - 相同能力在不同页面必须使用同一共享原语家族（页头说明统一 `<PageInfoButton>`、页内多维筛选统一 `<InlineCollapsibleFilterBar>`、单选下拉统一 `<UnifiedSelect>`、2–4 项互斥切换统一 `<SegmentedControl>`、页签统一 `<UnderlineTabs>`、单题/单概念查验统一 `ContextDrawer`）；
   - 相同图标在全站必须保持唯一正向心智语义（如 `<Flame>` 仅用于正面连续打卡/热力，严禁用于遗忘/失败/耗损告警；遗忘/警告统一 `<AlertTriangle>`/`<RotateCcw>`；耗时黑洞统一 `<Hourglass>`）。
3. **相似功能空间聚类原则（Gestalt Spatial Clustering）**：
   - 同一工具栏或卡片内，严格按职责分区聚拢（如卡片：客观身份左上 / 个人标注右上 / 内容居中 / 健康状态左下 / 快捷动作右下；顶栏：内容消费控制居中左 / 工具与检索居右 / AI 助教置最右），禁止不同语义信号共用同一坐标槽位。

---

## 2. 文档与规范落地清单
1. **`docs/component-gallery-and-business-dictionary.md`**：
   - 在 Part A 新增 **Contract C11（单页单入口、跨页宏观一致性与空间语义聚类契约）**；
   - 新增「全站线性图标语义词典表」与「闪卡卡片 4 固定槽位空间契约」；
   - Changelog 升级至 `v2.2（ScholarKit v4.8.3）`。
2. **`docs/development-acceptance-handbook.md`**：
   - 在阶段 2 强制发布验收 Checklist 新增 **Section E「单页单入口 × 跨页样式语义宏观一致性 × 相似功能聚类」逐页核查清单**；
   - 阶段 0「改前 3 查」升级为「改前 4 查（新增：核查页面动作聚类与图标语义词典）」。
3. **`AGENTS.md`（隔离工作树 `scholarkit-v4.8-hotfix/AGENTS.md`）**：
   - 在 `## Durable Invariants & Preferences` 中精炼补充 **Single-Entry, Macro Cross-Page Consistency & Spatial Clustering** 持久不变量（严控 `AGENTS.md` 保持瘦身 `<= 100` 行）。
4. **`docs/architecture/feature-ui-registry.json` & `docs/feature-ui-dictionary.md`**：
   - 为每条注册项补充结构化 **`actionGroup`** 字段（如 `page-info`, `settings`, `filter`, `create`, `export`, `mode-switch`, `single-item-inspect`, `color-legend`, `catalog-browse`, `skim-view`）与可选 **`exclusivePhase`**（仅用于同一组件下互斥阶段如 `setup` vs `studying` 的合法区分）；
   - 同步登记 v4.8.3 新增的 `FlashcardMasonrySkimView`、Layer 2 `In-Place Focus Dock`、Layer 3 速度-准确率四象限等条目。

---

## 3. 自动化 CI 硬门禁升级
1. **`scripts/audit-ui-consistency.ts` 新增 2 条静态守卫**：
   - **Rule 11 (`no-duplicate-page-action-entry`)**：针对页面级高频入口（如「复习设置 / Review Settings」「导出中心」「色标说明 `<Palette>`」等），按同页面/同相态静态扫描（含组合组件如 `FlashcardSession` + `FlashcardCatalogGrid`），发现在非互斥态下重复渲染同类功能按钮时直接 FAIL 阻断！
   - **Rule 12 (`no-inverted-flame-semantics`)**：扫描全仓 `<Flame` 出现位置的邻近上下文（±4 行），凡与 `leech|lapse|遗忘|硬骨头|timeSink|Time-Sink|耗损|错题` 同现即直接报错阻断，强制使用 `<AlertTriangle>` / `<Hourglass>` / `<Zap>`。
2. **`scripts/audit-feature-ui-map.ts` 新增 2 条跨页宏观一致性校验**：
   - **Check 7（同页单入口校验）**：在 `feature-ui-registry.json` 同一 `page` 内，除显式声明不同 `exclusivePhase`（互斥视图/阶段）或显式 `allowMultipleReason` 外，同一 `actionGroup` 严禁出现 2 条及以上重复入口；
   - **Check 8（跨页面同功能原语族一致性校验）**：自动核验跨页面共享的 `actionGroup`（如 `page-info` 必须为 `PageInfoButton`、`inline-filter` 必须含 `InlineCollapsibleFilterBar`、`select` 必须为 `UnifiedSelect`），一旦有页面偏离标准原语即在 CI 阻断。
3. **`tests/v30-v483-layout-flashcard-governance.test.ts`**：
   - 涵盖浮点精度零长尾断言、容量线联动、考后报告零 `scrollIntoView` + CSS Subgrid + 4 层结构回归、闪卡商品网格空间槽位与无重复复习设置、沉浸精刷外列零遮挡与居中、详情模态默认双面对照、考前速览瀑布流背面摘录截断、以及 Rule 11 / Rule 12 / Check 7 / Check 8 正负例单测！
