# Spec 04 · 闪卡指引重排、收藏夹筛选器 C10 载体 B 迁移与全站筛选器/浮层偏移整治

> **对应用户反馈**：#6（智能记忆复习页面使用指导夹杂在一堆功能按键里，重新设计布局位置）、#7（收藏夹过滤器仍是悬浮老毛病，参考智能记忆复习筛选器进行优化）  
> **同类举一反三**：收藏夹 `命中 0 / 0` 与全局 `collectionIds` 角标泄漏、收藏夹 3 条分裂筛选条合并、`UnifiedFilterPopover` `top-center` 忽略左侧边栏导致向左偏移、`ErrorNotebook` 双筛选盒不联动 Reset（C3 违规）

---

## 1. 智能记忆复习页「使用指引」布局重设计（`H11`）

### 1.1 根因定位
- `src/components/retention/FlashcardSession.tsx:1624–1735` 将 `flashcard-guide-btn`（带完整 `outline` 边框与文字 `使用指引`）硬插在右侧工具栏第 2 位——夹在 `[横卡 | 刷卡流]` 模式切换器与 `3 色实时队列计数 / 撤回 / 牌组设置 / 新建卡片` 中间，严重打断高频操作流并在中等视口产生杂乱换行。

### 1.2 修复设计
1. **剥离低频帮助，纯化右侧功能工具栏**：
   - 将 `flashcard-guide-btn` 从右侧高频操作集群（`L1654–1665`）移出；
   - 放置于**左侧页面标题区**：紧邻 `<h1>` 标题右侧作为低视觉权重的轻量 `ghost` 图标+文字微入口（`<HelpCircle className="h-3.5 w-3.5" /> 使用指引`，`h-6 px-2 text-xs text-muted-foreground hover:text-foreground`），与标题语义天然绑定，遵循现代 Web `content-first-noise-reduction` 原则。
2. **右侧功能栏保持纯粹连贯**：
   - `[横卡 | 刷卡流]` → `3 色队列计数器` → `撤回` → `牌组设置` → `新建卡片`（仅保留 1 个主 CTA，严格符合 C2）。
3. **指引内容收口**：点击标题旁「使用指引」按当前模式直接打开对应的说明弹窗（确保经典模式与刷卡流模式共享同一直观入口，不再让操作提示分散抢位）。

---

## 2. 收藏夹过滤器迁移至 C10 载体 B（`<InlineCollapsibleFilterBar>`）与 Bug 根治（`H12`）

### 2.1 根因定位
1. `CollectionsView.tsx:974, 1088` 仍使用旧载体 A 浮动 `<ConceptFilterBar presentation="floating" />`，点击后在视口顶部 `top: 56px`（远离触发钮 300px）且忽略左栏宽度向左漂移弹出巨大浮层。
2. 当所选分组 `activeIds.length === 0`（空收藏夹/无标旗）时仍渲染筛选触发钮与浮层，导致浮层显示 `命中 0 / 0` 且全零选项。
3. `collections-filter-toggle` 传了全局 `activeFilterFacetCount`（计入在 `collection` 作用域下被剥离的 `collectionIds`），造成幽灵角标。
4. 收藏夹将筛选分裂到 3 处互不同步的控件：`collections-group-strip` 内的 5 色旗标行 + 浮层 `ConceptFilterBar` + 底部 `<DateFilterSortBar>`（`命中 X / Y` 与 `显示 A / B` 口径互相打架）。

### 2.2 修复设计（对齐 `FlashcardInlineFilterPanel.tsx` C10 载体 B 标杆）
1. **新建 `src/components/retention/CollectionsInlineFilterPanel.tsx`（`React.memo`）**：
   - 基于 `<InlineCollapsibleFilterBar>` + `<UnifiedFilterTrigger variant="inline-expand">` + `<FilterSection>` + `<FilterCheckbox>` 构建单页唯一筛选载体（C3 + C10 100% 合规）。
   - **折叠态顶行（高频直达，单行紧凑零噪点）**：
     - 唯一本页搜索框（绑定 `conceptFilter.query`，无双搜索框）；
     - 快速日期区间 + 排序选择（直接吸收原独立 `<DateFilterSortBar>`，消除双条分裂）；
     - 统一口径命中统计（同时计入 `scopedFilter` + `dateFilter`，与下方卡片列表 `显示 A / B` 100% 一致）；
     - `<UnifiedFilterTrigger variant="inline-expand">`（`activeCount` 严格仅计入折叠面板内隐藏的激活规则数 `hiddenActiveCount`，且**永久排除 `collectionIds`**）；
     - 一键「清空」（当 `totalActiveCount > 0` 时显示，同时重置 `scopedFilter` + `dateFilter`）。
   - **展开态面板（CSS Grid `0fr -> 1fr` 平滑展开、`inert` 防 Tab 穿透、`@[840px]:grid-cols-2` 紧凑双列、LIFO `Esc`）**：
     - 启用/暂停多维筛选开关 + 预设方案下拉；
     - 旗帜五色 `<FilterCheckbox>` 组（含唯一 `<Palette>` 配色说明入口）；
     - 掌握程度 `<FilterCheckbox>` 组（1–5 + 未评估 + 快捷「薄弱 1–3 / 熟练 4–5」）；
     - 量化重要度 `<FilterCheckbox>` 组（S–D + 快捷「隐藏低重要度 / 仅看核心重点」）；
     - 学习信号 `<FilterCheckbox>` 组（有批注 / 有错题 / 待复习记忆卡）；
     - 激活条件胶囊条（可单点取消任意条件）+ 底部「完成收起」。
2. **清理重复条与空组护栏**：
   - 从 `CollectionsView.tsx` 移除原漂移的浮动 `<ConceptFilterBar />`、移除 `collections-group-strip` 里重复的 5 色旗标条（L751–784）及外部孤立的 `<DateFilterSortBar>`；
   - 当 `activeIds.length === 0`（当前分组本身为 0 项）时，**不渲染空洞的 `命中 0 / 0` 筛选展开区**，只展示清晰的空分组提示卡片与“去浏览讲义添加收藏/标旗”引导；
   - 保持 `\` 全局快捷键（`filterBarOpen`）无缝展开/收起页内筛选栏。

---

## 3. 全站同类筛选器 & 浮层偏移整治（`H13`）

### 3.1 修复 `UnifiedFilterPopover` `top-center` 左移压盖侧栏 Bug
- **根因**：`src/components/ui/unified-filter-popover.tsx:248–258` 使用 `fixed left-0 sk-drawer-aware-fixed-top`，未扣除桌面左侧导航栏宽度（此前 `256px`，Spec 05 后为动态 `--sk-left-sidebar-offset`），导致在讲义阅读页（载体 A）弹出时向左偏移 `128px+` 压盖左侧边栏，打开右抽屉时更加明显。
- **修复**：`TopCenterFilterPopover` 改用 `style={{ top: 'calc(var(--sk-topbar-h, 3rem) + 8px)', left: 'var(--sk-left-sidebar-offset, 0px)' }}` + `sk-drawer-aware-fixed-top`，使其在桌面/平板/手机及左右侧栏任意宽幅/收起状态下，**始终精准居中于主内容区正上方**！

### 3.2 统一 `ErrorNotebook.tsx` 双筛选盒为 C10 载体 B（C3 违规修复）
- **根因**：`ErrorNotebook.tsx` 的「错题本」Tab（`DateFilterSortBar` L619 + 独立 `errors-taxonomy-filter-bar` L636 手写 `<button>`）与「薄弱知识点本」Tab（成因筛选盒 L943 的独立重置钮不重置 `weakDateFilter` + 独立 `DateFilterSortBar` L967）存在同页双筛选条与不联动 Reset。
- **修复**：将两个 Tab 的筛选区统一收口为轻量 `<InlineCollapsibleFilterBar>`（折叠顶行放高频范围/排序/计数/`更多筛选 ▾`/统一清空，展开区放考察维度或薄弱成因 `<FilterCheckbox>`），确保一键重置同步清空所有筛选维度，全面实现全站工作台筛选载体一致性！

---

## 4. 验收检查项
- [ ] `FlashcardSession` 的「使用指引」已移至左侧标题区，右侧工具栏仅保留高频学习操作控制，窄屏换行整洁。
- [ ] `CollectionsView` 使用 `<InlineCollapsibleFilterBar>` 页内双态折叠筛选栏，完全无顶部漂移浮层、空组不出现 `命中 0 / 0`、全局 `collectionIds` 不再泄漏角标、日期筛选与多维筛选计数和一键清空 100% 同步。
- [ ] `UnifiedFilterPopover` (`top-center`) 在讲义阅读页严格居中于主阅读区，不压盖左侧导航栏。
- [ ] `ErrorNotebook` 双 Tab 均收口为单页单一筛选入口与全维度同步清空。
