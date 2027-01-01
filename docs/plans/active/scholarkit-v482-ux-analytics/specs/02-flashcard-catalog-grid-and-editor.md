# Spec 02：闪卡准备台「电商商品网格」浏览视图与双面详情/编辑模态

## 1. 业务目标与用户心智模型
解决当前闪卡初始页“只能看筛选总数，看不到究竟筛出了哪些卡片，也不能在开刷前直接挑卡/预览/编辑”的盲盒痛点。
- **浏览态（Setup Catalog）**：像现代电商商品陈列页一样，实时展示当前全部筛选条件命中的闪卡网格，让每一条筛选（重要度 S–D、五色旗帜、薄弱/错题、单元、卡片类型、关键词）都**所见即所得**。
- **详情与编辑态（Inspect & Edit Modal）**：点击任意商品卡片，打开支持**正/背/双面实时预览 + 标旗/星标/口诀/标签/熟练度/暂停修改 + 个人卡正文编辑（直通闪卡工坊）**的详情编辑弹窗，并支持一键「从此卡开始沉浸复习」。

---

## 2. 页面信息架构与组件拆解

### 2.1 准备台容器与顶部紧凑开刷条 (`FlashcardSession.tsx`)
- 容器宽度：准备台阶段使用 `max-w-5xl`（`1024px`，与 `CollectionsView`、`MasteryDashboard` 对齐，完美适配桌面 3 列网格）；进入 `studying` 沉浸态切回 `max-w-[940px]` 且沉浸顶栏同宽 `max-w-[940px]`。
- 将原大面积居中白框 `flashcard-setup-launch-card` 升级为**紧凑单行操作启动条（`flashcard-catalog-toolbar`）**：
  - **左侧**：实时队列摘要（`匹配 N 张闪卡 · 新卡 X / 巩固 Y / 复习 Z`）；
  - **中间**：共享 `<UnifiedSelect size="xs">` 排序下拉（`推荐复习顺序` / `重要度 S→D` / `最薄弱优先` / `遗忘次数最多` / `个人新建优先`，绝不使用丑陋原生 `<select>`）；
  - **右侧**：唯一 Primary CTA **`开始沉浸复习 (N)`**（搭配 Lucide `<Play className="h-3.5 w-3.5" strokeWidth={1.75} />` 线性图标，遵守 C2 单一主按钮原则）。

### 2.2 商品卡片网格 (`src/components/retention/flashcards/FlashcardCatalogGrid.tsx`)
- **布局**：`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5`，底部接入 C5 标准 `useListView` + `<ListPaginationBar>`（页容量选项 `12 / 24 / 48 / 全部`，默认 `12`，`<=12` 自动隐藏，零静默截断，兼顾性能）。
- **单张闪卡商品卡解剖（严格遵守 C1 单层边框零嵌套 + Soft Ink 视觉克制 + 100% 纯线性图标零 Emoji）**：
  1. **顶部旗色信号细条（2.5px）**：若卡片（或关联知识点）已插旗，卡片顶部贴边渲染 2.5px 旗色高光条；未插旗时不渲染，保持纸面留白洁净。
  2. **Header 元信息条（20px 紧凑徽章行 · 全部采用 `strokeWidth={1.75}` 线性图标或定制线性 SVG）**：
     - **左组**：重要度等级徽章（`S` / `A` / `B` / `C` / `D`，来自 `concept-importance.ts` 统一语义色）+ 卡片来源微标（`挖空` 线性 `<Brackets>` / `概念` 线性 `<BookOpen>` / `个人` 线性 `<PenLine>`）+ 队列状态圆点（蓝=新卡 / 红=巩固 / 绿=复习 / 灰=已暂停）；
     - **右组**：五色旗帜线性图标 `<Flag>`（悬浮展示自定义色标备注）+ 星标线性图标 `<Star>`（若收藏/加星）+ 硬骨头微标（`lapses >= leechThreshold` 时使用 Lucide 线性 `<Flame className="h-3 w-3" strokeWidth={1.75} />` 搭配纯数字次数，**严禁任何 Emoji 表情包**）。
  3. **标题与单元归属**：
     - 标题采用 `<HoverMarqueeText>`（1 行显示，溢出时悬停平滑横向滚动展示完整标题）；
     - 次行极小字单元路径（如 `第 1 周 · 注意力机制`）。
  4. **正面题目摘要区（默认严格只显示正面，绝不剧透答案）**：
     - 新增纯函数 `extractFlashcardFrontExcerpt(card)`（位于 `src/lib/flashcard-preview.ts`）：
       - 优先解析 `card.frontMarkdown` 或 `card.frontHtml`：将 `.sk-cloze` / `{{answer::hint}}` 替换为 `[提示词]` 或 `[ ___ ]`（绝不泄露挖空答案），剥离多余 HTML 标签、保留行内数学简写与代码块文字、折叠空白；
     - 容器强制 `line-clamp-3 min-h-[3.9rem] text-xs leading-relaxed text-foreground/85`，超长题目自动在句尾截断并显示省略号 `…`！
  5. **Footer 状态与微动作条（顶部 1px 发丝线分隔）**：
     - **左侧**：关联知识点熟练度微徽章（`1–5 分` 对应语义色点，未评显 `未评估`）+ 下次到期/复习次数（如 `已复习 3 次 · 今日到期`）；
     - **右侧**：hover 显现 `详情 / 编辑`（线性 `<ArrowUpRight>`）+ 独立的快捷播放微按钮（Lucide 线性 `<Play className="h-3 w-3" strokeWidth={1.75} />`，`stopPropagation`，点击直接进入沉浸态并定位到本张卡开刷！）。

### 2.3 点击卡片 → 详情与双面预览/编辑弹窗 (`src/components/retention/flashcards/FlashcardDetailEditModal.tsx`)
遵循 C9 Modal 三段骨架（`.sk-modal-header` / `.sk-modal-body` / `.sk-modal-footer`）：
- **头部**：卡片标题 + 类型/重要度/队列状态徽章 + 关闭 `×`。
- **主体（桌面端左右分栏或上下紧凑双区，移动端单栏）**：
  - **区 A · 双面真实预览舞台**：
    - `<SegmentedControl size="xs">` 切换：`正面预览（遮蔽） | 背面预览（揭晓） | 双面上下对照`；
    - 直接复用 `<FlashcardCardFace>`，100% 还原 KaTeX 公式、代码高亮、助记口诀、批注与挖空点击揭晓体验！
  - **区 B · 即时属性编辑表单（全部卡片类型均支持修改）**：
    - 卡片标题输入框（同步保存到 `StoredFsrsCard.title`）；
    - 助记口诀输入框（`userMnemonic`）；
    - 快捷元数据控制条：五色旗帜快速切换（含自定义备注）、星标开关、关联知识点 1–5 分 `<MasteryRatingStrip>`、自定义卡片标签 (`deckTags`)、暂停/恢复复习开关；
    - **正文/挖空深度编辑路由**：
      - 若是**个人自建/自定义挖空卡**：显著提供按钮 **`打开闪卡制作工坊编辑正文与挖空`**（直接调用 `openClozeStudio({ mode: 'edit', editingCardId: card.id, ... })`）+ 删除个人卡；
      - 若是**系统课程卡**（课件单源生成）：说明正文受课程 Markdown 同步保护，同时提供 **`基于此卡派生个人可编辑卡`**（调用 `openClozeStudio({ mode: 'create', ... })` 预填内容）以及 **`在抽屉查看原知识点`** 按钮。
- **Sticky Footer**：左侧次级操作（跳原知识点 / 派生编辑）；右侧 `保存修改`（有改动时高亮）与单一 Primary 按钮 **`从此卡开始沉浸复习`**。

---

## 3. 验收标准
- 闪卡初始页勾选任意筛选器（如红旗、重要度 S、单元、关键词）时，商品卡片网格即时过滤更新，计数与卡片数 1:1 吻合。
- 卡片正面严格不泄露挖空答案，长题精确截断 3 行加省略号。
- 点击任意卡片打开 `FlashcardDetailEditModal`，正/背/双面预览渲染无误，修改标题/口诀/旗色/星标/熟练度持久化刷新不丢失，个人卡可无缝跳进 `ClozeStudioModal` 编辑正文。
- 单卡快捷播放与顶部「开始沉浸复习」均可流畅切入无干扰横版学习态。
