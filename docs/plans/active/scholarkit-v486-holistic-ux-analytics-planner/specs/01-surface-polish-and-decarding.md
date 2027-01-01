# Spec 01 · 画布原生去卡片堆叠（C12）、物理弹簧滑块、同行等高与全仓下拉图标内嵌

## 1. 缺陷定位与全仓横向扫描实证

| 编号 | 问题表现 | 精确位置（实证） | 全仓同类扩散点 |
| :--- | :--- | :--- | :--- |
| **B1-1** | 熟练度与旗帜收藏虽用竖线分隔却仍挤在同一行，长标签在窄/中屏断成难看两行 | `MasteryDashboard.tsx:467-550`（`dashboard-mastery-strip`） | 核查 `CollectionsView`、`FlashcardSession` 等多组芯片条 |
| **B1-2** | 总览页考前倒计时条同行控件高度呈锯齿状（输入框高、5 个时间快捷钮矮、右侧冲刺钮高） | `MasteryDashboard.tsx:761-820`（`<label className="h-7">`、快捷钮无 `h-*` 仅 `py-0.5`、冲刺钮 `size="xs"`） | 同类检查 `DeckSettingsDialog` 开考快捷钮、`CollectionsView`、`ErrorNotebook` 同行控件 |
| **B1-3** | 收藏夹「全部时间」下拉左侧 `<Calendar>` 游离在按钮外部 | `CollectionsInlineFilterPanel.tsx:477-478` | **全仓扫描另抓出 2 处同类！** `ErrorNotebook.tsx:714`（错题本）与 `ErrorNotebook.tsx:1158`（薄弱知识点本）均把 `<Calendar>` 游离在 `<UnifiedSelect>` 外部 |
| **B1-4** | `SegmentedControl` 选中白块上边距明显小于下边距，切换缺乏物理滑动阻尼与吸附质感 | `src/components/ui/segmented-control.tsx:61,86`（`h-8 p-0.5` + `h-full shadow-xs` 在高 DPI 子像素取整偏上，无滑块动画） | 影响全站所有使用 `<SegmentedControl>` 的页面（顶栏阅读/语言、复习设置、闪卡模式、分析图表等） |
| **B1-5** | 多页面顶部堆叠多张割裂白色圆角卡片，且收藏夹同时出现「两个全部已收藏」「两套标旗入口 + 1 个多维筛选」与冗余「全部挖空」 | `CollectionsView.tsx:660-965`（顶部 3 张白卡叠罗汉）、`MasteryDashboard.tsx:310-860`（Hero 白卡 + 4 KPI 白卡 + 倒计时白卡 + 统计白卡）、`AnalyticsDashboard.tsx:1481`（白卡页头） | 全站 9 大业务页面横向统一为「画布原生扁平页头 + 发丝线分区 + 唯一主控制带」 |

## 2. 修复与重构方案

### W1-T1 · 物理弹簧阻尼 `<SegmentedControl>` 重构
- 在 `src/components/ui/segmented-control.tsx` 中：
  - 外层容器采用 `relative inline-flex shrink-0 items-stretch rounded-lg border border-border bg-surface-subtle p-[3px]`（对称 `3px` 内边距）；
  - 通过 `useLayoutEffect` + `ResizeObserver` 精确量测当前选中 `<button>` 的 `offsetLeft` 与 `offsetWidth`，渲染一枚绝对定位底层滑动指示块：
    - `top-[3px] bottom-[3px] left-0 rounded-[6px] bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.08),0_0_0_0.5px_rgba(15,23,42,0.06)]`（从几何坐标根除上下边距不对称！）；
    - 物理弹簧阻尼过渡：`transition-[transform,width] duration-[280ms] ease-[cubic-bezier(0.22,1.15,0.36,1)]`（轻微回弹吸附模拟实体拨动开关）；指针按下瞬态轻压 `scale-[0.985]`，松手弹性吸附；
    - 严格遵守 `motion-reduce:transition-none`（`prefers-reduced-motion: reduce` 零动画），并保持完整 `useRovingTabs` 键盘无障碍支持与首帧零跳动（`mounted` 前跳过首帧过渡）。

### W1-T2 · 全仓下拉图标内嵌统一 + 总览分行与同行等高拉齐
1. **3 处游离 `<Calendar>` 全面内嵌**：
   - `CollectionsInlineFilterPanel.tsx:477`、`ErrorNotebook.tsx:714`、`ErrorNotebook.tsx:1158` 全部移除外部 `<Calendar>`，统一传入 `<UnifiedSelect leadingIcon={<Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />} />`。
2. **总览熟练度与标旗收藏严格拆成独立两行**：
   - `MasteryDashboard.tsx` `dashboard-mastery-strip` 拆分为 `space-y-2` 两个独立水平行容器（`data-testid="dashboard-mastery-row"` 与 `data-testid="dashboard-flag-collection-row"`），第一行「按熟练度直达讲义：1分–5分 + 未评估」，第二行「按标旗与收藏直达：已标旗 + 五色旗 + 已收藏」，彻底移除行内竖线混排。
3. **考前倒计时操作行像素级等高（`h-8` / 32px）**：
   - 日期输入框外层 `<label>`、5 个快捷时间按钮（`3h后`、`6h后`、`明早9点`、`3天后`、`7天后`）以及「进入考前冲刺」按钮统一为标准 `h-8`（`inline-flex h-8 items-center`），消除锯齿落差；同步巡检 `DeckSettingsDialog` 同类快捷时间按钮高度一致。

### W1-T3 · 全系统 6 大核心页面 + 全部子页签去卡片堆叠重构（Contract C12 · Canvas-as-Container）
- **核心架构升级（v1.1.0 增强）**：将右侧主工作区（`AppShell` `main` 画布）本身视作 L0 主容器；全系统盘点左侧导航从「学习总览」到「知识图谱」6 大核心页面及全部子页签共存在 **74+ 处独立圆角白卡堆叠**（Card Soup）。全面重构为 **Canvas-First Single-Surface Hairline Architecture**：
  - 废除各页顶部与功能带各自套一层独立 `rounded-xl/2xl border bg-surface` 白卡的做法，改以 **画布直落 + 字号梯度 + 组内紧距（8–12px）/组间宽距（24–32px）+ 通栏 `1px` 发丝线（`border-b` / `divide-x` / `divide-y`）** 构建建筑级通透秩序；
  - 为共享原语 `InlineCollapsibleFilterBar` 新增 `surface?: 'card' | 'flat'`（在全页工作台默认使用 `'flat'`：通栏发丝线 `border-y border-border/75 bg-transparent`，彻底消除筛选栏变成漂浮白盒子的割裂感）；
  - **6 大核心页面 + 全部子页签逐页改造蓝图**：
    1. **学习总览（`MasteryDashboard.tsx`，原 12 卡片壳）**：取消 Hero 白卡、4 个独立 KPI 白卡、独立倒计时白卡与统计白卡；改为画布首屏左右分栏战略指挥带（左：课程与主操作 / 右：高紧迫考前倒计时与双轨对撞条）→ 两行直达芯片 → 通栏 `border-y divide-x` 无盒 KPI 矩阵条 → 双模学习计划工作带 → `divide-y` 统一章节与模拟卷目录；
    2. **我的收藏夹（`CollectionsView.tsx`，原 6 卡片壳）**：顶部 3 张堆叠白卡全面合一为画布页头 → 画布分组导航底线带 → 单行动作工具带 → `surface="flat"` 唯一筛选栏，彻底删除重复的第二遍全部已收藏标题、重复五色旗统计行与重复「全部挖空」按钮；
    3. **记忆闪卡（`FlashcardSession.tsx`，准备台 / 沉浸精刷 / 瀑布流速览 / 回收区，原 17 卡片壳）**：准备台页头、控制带、`surface="flat"` 筛选栏与暂停/删除恢复条全面画布扁平化；瀑布流上下文条取消外盒改通栏发丝线；沉浸精刷主卡自然整页展开不再套小滚框；
    4. **错题与薄弱点（`ErrorNotebook.tsx`，含「错题本」与「薄弱知识点本」2 个子页签，原 7 卡片壳）**：2 个子页签内统计条与筛选栏均去独立白卡，统一画布页头 → `<UnderlineTabs>` → `surface="flat"` 筛选条（内嵌 `<Calendar>`）→ 发丝线汇总行 → 分隔条目流；
    5. **学习分析（`AnalyticsDashboard.tsx`，含「全局记忆概览」「测验诊断档案」「全课薄弱知识点」3 个子页签，原 23 卡片壳）**：取消白卡页头改画布页头 + `<UnderlineTabs>`；Tab 1 4-KPI 合并为单一 `border-y divide-x` 发丝线指标带，强关联图表合并入单一复合表面以内部 `divide-x/divide-y` 拼合（减少 >60% 冗余卡片框）；Tab 2 档案与 4 大纵深模块采用发丝线章节化排布（提示条改左强调线 `border-l-2`）；Tab 3 D4 体检与薄弱台账去外盒统一流式排布；
    6. **知识图谱（`ConceptGraph.tsx` + `GraphViewportShell.tsx` + `SemanticBubbleGraph.tsx`，含「学习先后路径 DAG」与「语义关联气泡网」2 个视图，原 9+ 卡片壳）**：页头与模式滑块直落画布，`GraphInlineFilterPanel` 切换 `surface="flat"` 与下方图谱贴合；图谱画布与右侧列表合并至**单一共享容器 + 中央 `1px` 竖发丝线分栏**，彻底消除多卡拼贴感。
