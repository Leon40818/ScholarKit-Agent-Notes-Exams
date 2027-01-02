# Spec 05 · 知识图谱全面布局交互重构、可调宽左右侧栏与可折叠章节目录

> **对应用户反馈**：#8（学习先后路径/语义气泡网只看近邻模式禁点击空白自动回退全图、消除顶部与右侧重复操作栏、消除漂移顶部筛选菜单、全面布局与交互重构）、#9（浏览知识点时左右侧栏宽度自由拖拽调节、右侧章节目录支持按小节折叠）  
> **同类举一反三**：DAG 与气泡网双端拖拽阈值/rAF 竞态、DAG 点击已锁节点残留 `isolateNeighborhood=true`、`ConceptGraph z-30` vs `GraphViewportShell z-40` 双层全屏冲突、气泡图 `+`/`-` 缩放左上漂移、双模式 HUD 与缩略图对等性（C8）、切换模式卸载丢状态

---

## 1. 知识图谱（学习先后路径 + 语义关联气泡网）全面重构（`H14`）

### 1.1 彻底禁止只看近邻模式点击空白误退全图 & 清理拖拽状态竞态
1. **锁定「恢复全图」显式出口（双模式一致）**：
   - `ConceptGraph.tsx:1100–1113`（DAG）与 `SemanticBubbleGraph.tsx:1706–1715`（语义气泡网）：
     - **当 `isolateNeighborhood === true`（只看近邻 / 仅看上下游模式）时，点击画布空白处严格 NO-OP**——不清除 `isolateNeighborhood`，也不清除 `lockedId`！
     - 退出近邻模式的显式入口仅保留：底部操作栏 `GraphLockedNodeBar` 的 **「恢复全图」** 按钮（以及右侧排行栏隔离提示横幅上的「恢复全图」、底部操作栏 `×`、或 `Esc` 键）。
   - 在非近邻（全图）模式下，保留点击空白取消普通单点选中，但采用严格拖拽位移判定（`> 5px` + `pointerId` 跟踪，彻底移除 `onPointerLeave` 触发 1-frame `requestAnimationFrame` 竞态，且在 `onClick` 消费后同步复位 `moved` 标志），确保拖拽平移永不误触发点击！
2. **修复 DAG 隐藏状态泄漏**：
   - `ConceptGraph.tsx:1302–1306`：点击已锁定的中心节点时，若 `isolateNeighborhood` 为真则保持聚焦不静默留下 `lockedId = null && isolateNeighborhood = true` 的脏状态；在全图态下点击已锁节点才正常解除锁定并同步确保 `setIsolateNeighborhood(false)`。
3. **同步更新说明弹窗文案**：将 `ConceptGraph.tsx:1087` 与 `SemanticBubbleGraph.tsx` 图例说明中“点击空白处退出锁定”的文案更新为准确描述（仅看近邻模式下点击空白不退出，防止拖拽误触；需点击底部「恢复全图」）。

### 1.2 单页单入口全面布局重构（彻底合规 C3 + C8 + C10）

#### 重构前后控件归并对照
| 冗余旧控件（重构前） | 重构后单一真相源落点 |
| :--- | :--- |
| 3 个搜索框（顶栏搜索 + 浮层关键词 + 右侧栏搜索） | **全页唯一 1 个搜索框**（置于统一页内筛选栏顶行），同步驱动画布高亮、节点循环定位、右侧排行榜过滤！ |
| 2 个章节/主题选择器（顶栏章节 + 右侧栏主题/章节） | **全页唯一 1 个范围选择器**（统一页内筛选栏顶行：DAG 选章节、气泡网选主题组/章节），彻底杜绝两处交叉归零！ |
| 2 套 S–D 重要度 / 隐藏低重要度（浮层 + 右侧栏） | **全页唯一 1 套重要度筛选**（统一写入 `ConceptFilterContext`，顶行可放快捷「隐藏低优 C/D」微开关，展开区放完整 S–D 复选框，右侧栏**彻底移除**重复筛选！） |
| 2 个互不联动的重置按钮 + 顶栏手写旗标胶囊条 + 顶部漂移 `<ConceptFilterBar>` 浮层 | **全面升级为 C10 载体 B `<GraphInlineFilterPanel>`（`<InlineCollapsibleFilterBar>`）**，与 `FlashcardSession`、`CollectionsView` 共享同一页内双态折叠范式与唯一「清空全部筛选」按钮！ |
| 3 个互相矛盾的节点计数 + 气泡模式仍硬挂 6 个静态熟练度图例 | **动态精准单一计数 + 动态着色图例**（气泡按主题着色时不再错误展示熟练度图例，按熟练度着色及 DAG 模式才展示紧凑图例） |

#### 重构后清晰 3 区信息架构
1. **顶栏 Header（单行紧凑）**：
   - 左：标题 + **实时准确模式计数**（DAG：`N 知识点 · E 条先修链`；气泡网：`N 气泡 · E 关联 · K 主题组`）；
   - 右：`<SegmentedControl role="tablist" data-testid="graph-view-switcher">`（`学习先后路径 | 语义关联气泡网`）+ 动态匹配当前着色模式的紧凑图例条。
2. **统一控制区（页内嵌入式 `<GraphInlineFilterPanel>` + 气泡专属编码条）**：
   - **Row 1（`<InlineCollapsibleFilterBar>` 折叠顶行，双模式共享）**：
     - 唯一搜索框（带清空 `×` 与 `定位 (N)` 按钮）
     - 唯一范围下拉（DAG：全部章节；气泡网：全部主题 / 章节）
     - 快捷开关：`隐藏低优 (C/D)`（直接读写 `conceptFilter.importanceTiers`，零分叉状态！）
     - 实时命中计数（唯一口径：`显示 X / Y`）
     - `<UnifiedFilterTrigger variant="inline-expand">`（`更多筛选 ▾` + `hiddenActiveCount` 角标）+ 唯一 `清空` 按钮
   - **Row 1 展开区（平滑 Grid `0fr -> 1fr` 展开，绝不弹出漂移大浮层！）**：
     - 启用/暂停开关 + 预设方案 + 5 色旗标（含唯一 `<Palette>`）+ 掌握度 1–5 + 重要度 S–D + 学习信号 + 所属收藏夹 + 接力行动（记忆卡抽背 / 专项组卷 / AI 集中复盘）。
   - **Row 2（仅气泡网模式显示，纯粹画布视觉编码，零过滤控件）**：
     - `气泡大小` 下拉 + `气泡颜色` 下拉 + `关联阈值` 滑块 + 环路提示徽标 + 右端 `[收起排行 / 展开排行]` 按钮。
3. **主画布 + 瘦身后右侧排行栏**：
   - **右侧「知识点重要度排行」侧栏（大幅去重、释放列表可视空间！）**：
     - 彻底删除搜索框、隐藏低优按钮、主题/章节下拉、S–D 胶囊、局部重置钮；
     - 顶部仅留：`知识点重要度排行`（`展示 X / Y`）+ 近邻模式恢复横幅（隔离时）+ 单行 `排序维度` + `升/降序` 切换；
     - 下方全高留给排行榜列表（双向联动高亮 + 预览知识卡 / 前往本章 / AI 提问）+ `<ListPaginationBar>`！
   - **统一画布外壳与全屏修复（`GraphViewportShell` + 状态保持）**：
     - 消除 `ConceptGraph.tsx` 外层 `z-30` 重复全屏容器，由唯一的全屏容器包裹顶栏模式切换 + 紧凑控制条 + 画布，使全屏状态下仍可直接搜索、切换模式与筛选！
     - 双模式切换保留子视图状态（或将核心编码状态提升至 `ConceptGraph` 宿主层，不再因切回 DAG 而丢失气泡大小/颜色/阈值/排序设置）；
     - 修复气泡网 `+`/`-` 缩放围绕画布中心 `zoomAt`（不再漂移向左上角），统一双模式接入 `useNonPassiveWheel`，并统一缩略图放置于右下 HUD 上方（锁定底栏打开时自动避让防重叠）。

---

## 2. 浏览知识点左右侧栏自由拖拽调宽与右侧章节目录按小节折叠（`H15`）

### 2.1 左右侧栏自由拖拽调宽（`AppShell.tsx` + `tokens.css`）
1. **宽度状态与持久化（新增轻量上下文或 Hook `useSidebarWidths`）**：
   - `localStorage` 键：`scholarkit:sidebar-widths:v1` -> `{ leftWidth: number; rightTocWidth: number }`；
   - 默认值与安全边界：
     - 左侧导航栏：`default = 256px`，`min = 200px`，`max = 420px`；
     - 右侧章节目录栏：`default = 240px`，`min = 196px`，`max = 400px`；
   - **动态视口防挤压守卫**：任意一侧拖拽或窗口 `resize` 时，强制保证中间主阅读区 `viewportWidth - effectiveLeft - effectiveRight - effectiveDrawer >= 520px`，绝不挤爆正文双栏对照！
2. **零重排 CSS 变量联动（100% 保持 v4.8 顶栏隐藏 0px 贴底不变量）**：
   - 在 `AppShell` 根容器/文档根同步写入：
     - `--sk-left-sidebar-w`（实际像素宽）与 `--sk-left-sidebar-offset`（展开时为宽度，收起或 `<xl` 时为 `0px`）；
     - `--sk-right-toc-w`（实际像素宽）与 `--sk-right-toc-offset`（可见时为宽度，隐藏/抽屉开启时为 `0px`）；
   - 将 `AppShell.tsx:1749` 左侧栏宽度、`AppShell.tsx:1933` 右侧目录宽度、以及 `top-hover-zone`（`L1230–1232`）的硬编码 `w-64`/`w-60`/`xl:left-64`/`xl:right-60` 全部升级为由上述 CSS 变量驱动（同步更新 `v25` 静态守卫测试）；
   - 保留恒定几何外层 `sticky top-0 -mt-12 h-[100dvh] overflow-hidden contain-[layout_style]`、`h-[calc(100%+3rem)]` 与 `desktop-left-sidebar-footer` 0px 贴底结构完全不动！
3. **无障碍拖拽手柄（对齐 `ContextDrawer` 手柄原语）**：
   - 挂载在左侧 `<aside>` 右边缘、右侧目录 `<aside>` 左边缘的**恒定几何外层上**（不随 `-translate-y-12` 顶栏隐藏跳动！）；
   - 实现 `role="separator"`、`aria-orientation="vertical"`、`aria-valuemin/max/now`、Pointer Capture 丝滑拖拽、双击恢复默认宽度、`ArrowLeft/ArrowRight/Home/End/Enter/0` 键盘微调、`data-sidebar-resizing="true"` 全局 `col-resize` 光标与防选中保护，并接入 `useScrollAnchorPin` 防止拖拽时正文滚动位置漂移！

### 2.2 右侧章节目录（TOC）按小节折叠/展开（`AppShell.tsx`）
1. **纯函数分组算法（新增可单测工具 `groupModuleTocSections(toc: readonly TocItem[])`）**：
   - 保留出现在第一个 `level: 2` 之前的零散顶层项（不丢失条目）；
   - 将每个 `level: 2` 标题与其后续连续的 `level: 3` 知识点/子标题聚合为一个 `TocSectionGroup { header: TocItem; children: TocItem[] }`；
   - 无子项的 `level: 2` 标题直接作为单条渲染，不显示多余折叠箭头。
2. **折叠交互与 ScrollSpy 无缝协作**：
   - 每个含子项的小节头采用清晰双交互：左侧精致小箭头按钮（`aria-expanded`, `data-testid="toc-section-toggle-${sectionId}"`）切换该小节展开/收起；右侧标题文字点击平滑跳转至该小节；
   - 折叠态在小节头右侧展示轻量子项数徽标（如 `4`），若当前 ScrollSpy `activeTocId` 命中该已折叠小节内部的某个知识点，自动给小节头加上柔和主色激活指示（既告知用户当前所在小节，又尊重用户的折叠状态不乱跳展开！）；
   - 若用户使用「标旗跳转」或目录定位到已折叠小节内的知识点，自动展开目标所在小节并滚动高亮；
   - 目录顶部标题旁增设轻量「全部收起 / 全部展开」微按钮（仅在存在 `>= 2` 个可折叠小节时显示）；
   - 折叠状态按 `${courseId}:${moduleId}` 持久化到 `localStorage`（键 `scholarkit:toc-collapsed:v1`）。

---

## 3. 测试与文档治理同步（`H16`）
- 升级 `docs/component-gallery-and-business-dictionary.md` 至 **v1.7**（完整保留 v1.6/v1.5/v1.4 历史，更新 C3/C10 消费端、单题抽屉、纸墨轮廓气泡、统一挖空删除与局部切换、可调宽侧栏与可折叠目录）。
- 同步更新 `tests/v22-v43-v44-overhaul.test.ts`、`tests/v25-v46-layout-search-workflow-designsystem.test.ts`、`tests/v26-component-governance.test.ts`（将 `CollectionsView` 与 `ConceptGraph` 纳入 C10 载体 B 正反向门禁，新增禁止 `ConceptAnnotationsPanel` 卡片内 `<Palette>`、禁止 `.sk-cloze-dismiss-btn` 回潮、禁止 `💬` 气泡回潮等静态守卫）。
- 新增完整回归套件 **`tests/v28-v481-hotfix-regression.test.ts`** 覆盖所有 12 项反馈与全站同类修复。

---

## 4. 验收检查项
- [ ] DAG 与语义气泡网在只看近邻模式下点击空白 100% 不退回全图；仅点击底部「恢复全图」或显式关闭才退出。
- [ ] 图谱全页仅 1 个搜索框、1 个范围下拉、1 套页内嵌入式折叠筛选栏、1 个重置钮；右侧排行栏彻底零重复控件；全屏与切换模式状态完整保留；气泡 `+`/`-` 居中缩放零漂移。
- [ ] 浏览知识点时左右侧栏均可平滑拖拽调宽、双击复位、键盘微调并记忆持久化，主内容区恒定 `>= 520px`，顶栏隐藏贴底零回归。
- [ ] 右侧章节目录按小节优雅折叠/展开，支持一键全展/全收，ScrollSpy 高亮与持久化工作正常。
