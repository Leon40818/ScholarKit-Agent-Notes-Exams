# Spec 01 · 统一白底页面承载板（Page Sheet）、Gestalt 4× 组间距、4 档显示宽度与考前倒计时净色化

> 对应 Wave 1（`W1-T1`, `W1-T2`, `W1-T3`）· 解决用户图 1 / 图 2 / 图 3 / 图 4 反馈。

---

## 1. 问题根因定位

1. **考前倒计时着色底板突兀、双日历图标冲突与外置快捷预设臃肿（图 1 / 图 2 / 补充放大图）**
   - 文件：`src/components/retention/ExamUrgencyHeroPanel.tsx:197-202, 415-465`
   - 根因 A（背景违和）：容器外层直接叠加了 `bg-sem-core-soft/40`、`bg-sem-warn-soft/38`、`bg-primary-soft/26` 大面积暖黄/玫红填充色，与主界面清爽冷灰白画布不协调。
   - 根因 B（双日历图标 + 原生样式割裂）：左侧放了 Lucide 线性 `<Calendar>`，右侧浏览器原生 `<input type="datetime-local">` 又自绘了粗黑系统日历按钮（`::-webkit-calendar-picker-indicator`），导致单个输入框内并存两个风格迥异的日历图标；且浏览器原生弹层在浅/深双主题下格格不入。
   - 根因 C（外置预设按钮破坏布局美感）：`3h后 / 6h后 / 明早9点 / 3天后 / 7天后` 5 个散碎按钮直接堆在外部并与主行动按钮混排两行，造成底部极其凌乱。
   - 全仓横向排查命中 **6 文件共 11 处同类原生日期/时间输入**：
     - `datetime-local` + 外置快捷预设（3 处）：`ExamUrgencyHeroPanel.tsx`、`DeckSettingsDialog.tsx`、`FlashcardInlineFilterPanel.tsx`；
     - `type="date"` 自定义起止日期（3 文件 8 处）：`CollectionsInlineFilterPanel.tsx`（×2）、`DateFilterSortBar.tsx`（×2）、`ErrorNotebook.tsx`（×4）。
2. **过度去卡片导致满屏发丝线、缺少统领页面承载板与块间距层次弱（对标图 3 / 图 4）**
   - 现状：v4.8.6 将 6 大核心页直接平铺在 `bg-background` 上，区块间全靠 `border-t`/`border-y` 发丝线隔断，且块间距（`space-y-5` / `space-y-6`，20–24px）与块内间距（12–16px）比值不足 1.8×，视觉节奏拥挤平淡。
   - 对标标杆（图 3 `Student Audit` & 图 4 `Administration Overview`）：
     - **L0 外部浅灰留白底**：`bg-background`（`#F8F9FB` / Dark `#2E3440`）；
     - **L1 统一页面主白板（`<PageSheet>`）**：页面核心信息承载在一整块干净圆角白底容器上（`rounded-2xl border border-border/80 bg-surface shadow-[0_1px_3px_rgba(15,23,42,0.03)] px-5 py-6 sm:px-8 sm:py-8`）；
     - **Gestalt 4× 组间呼吸律**：组内紧耦合元素间距 `8px`（`gap-2` / `space-y-2`），组与组（功能大块之间）严格拉升至 **`32px`（`space-y-8` / `gap-8`）**；消除大面积无意义的层叠发丝线，发丝线仅保留在页头与内容区边界、表格行间及数据矩阵内部分隔；
     - **语义卡片克制法则（升级契约 C12 v2）**：禁止将服务同一目标的控制/状态拆散为彼此割裂的多张顶层卡片（如收藏夹旧版 3 张堆叠白卡），但在 `<PageSheet>` 内部，对彼此并列、独立的实体集合（如独立 KPI 卡片槽、独立章节/试卷/错题条目卡、独立图表分析块）允许使用统一轻量细边内嵌卡（`rounded-xl border border-border/75 bg-surface`）清晰界定对象边界。
3. **全站容器宽度硬编码死板、大屏空间利用率低且无用户可调档位**
   - 现状：`ErrorNotebook` (`max-w-4xl`), `MasteryDashboard`/`CollectionsView`/`FlashcardSession` (`max-w-5xl`), `AnalyticsDashboard`/`ExamDiagnosticWorkspace`/`ExamWorkbench` (`max-w-6xl`), `ModuleView` (`760px` / `1060px`) 各自硬编码，`AppearanceConfig` 缺少显示宽度配置。

---

## 2. 技术设计方案

### 2.1 `W1-T1`：考前倒计时净色重构 + 全站统一自定义 `<UnifiedDateTimePicker>`（清零 6 文件 11 处原生日期控件）
- **打造共享原语 `src/components/ui/unified-datetime-picker.tsx`（对标 `<UnifiedSelect>`）**：
  - 支持 **`mode: 'datetime' | 'date'`**，全面使用系统语义令牌（`bg-surface` / `border-border` / `text-foreground` / `bg-primary`），浅深双主题 100% 原生适配，**100% 线性图标、彻底消灭浏览器原生双日历图标**；
  - **触发器形态**：单一流畅圆角矩形（`h-9` 或 `size="sm"` `h-8`），**左仅 1 个线性 `<Calendar>` 图标 + 中间等宽格式化日期时间文本（`2027/01/15 09:00` 或占位提示）+ 右侧仅清除 `×`（有值时）与柔和 `<ChevronDown>`**，彻底无原生 picker indicator；
  - **自定义弹出面板（Portal 防裁剪定位 + 键盘 `Esc` / 点击外部关闭）**：
    1. **内置快捷预设区**（当传入 `presets` 如 `EXAM_DATETIME_PRESETS` 时）：在弹层顶部整洁排列 `3h后`、`6h后`、`明早9点`、`3天后`、`7天后`，一键即选即生效，外部界面彻底清爽；
    2. **主题自适应月历网格**：支持年月切换、一键「今天」、清晰高亮今日与当前选中日；
    3. **精准时分微调区**（`mode="datetime"`）：等宽 24h 时/分选择器 + 常用开考时刻快选（`08:30` / `09:00` / `14:00` / `19:00`）+ 底部「清除」「确定」按钮；
  - 完整透传 `data-testid`（保留 `dashboard-exam-date-input` 兼容测试断言）与 `aria-label`。
- **倒计时右翼净色化 + 「上长下短」黄金二行布局**（`ExamUrgencyHeroPanel.tsx`）：
  - **移除大面积着色背景**：删除 `bg-sem-core-soft/40`、`bg-sem-warn-soft/38`、`bg-primary-soft/26`；改用干净通透的表面（`bg-transparent` + 温和竖向分隔），双轨进度条轨道底改为中性 `bg-surface-subtle`；
  - **保留全部数据与文字的语义强调色**：超大等宽倒计时数字（`text-4xl sm:text-5xl tabular-nums`）、阶段状态徽标、双轨时间推进进度条、日均配额图标与冲刺主按钮保留 3 档语义强调色；
  - **底部交互重构为「上长矩形 + 下短矩形」两行简洁布局**：
    - **第 1 行（全宽长矩形）**：`<UnifiedDateTimePicker mode="datetime" presets={EXAM_DATETIME_PRESETS} data-testid="dashboard-exam-date-input" className="w-full" />`（外部不再暴露 5 个零散快捷按钮）；
    - **第 2 行（克制短矩形主 CTA）**：独立居左自适应短矩形按钮「进入考前冲刺 (30) →」（`w-auto h-9 px-4`），与上方全宽日期选择器形成干净错落层次。
- **全仓横向同步替换（杜绝跨页面两套日期框）**：
  - `DeckSettingsDialog.tsx` 与 `FlashcardInlineFilterPanel.tsx` 的「精确开考时间」同步升级为 `<UnifiedDateTimePicker mode="datetime" presets={EXAM_DATETIME_PRESETS} />`（同样收纳外置快捷预设进弹层，保持单一体验）；
  - `CollectionsInlineFilterPanel.tsx`（×2）、`DateFilterSortBar.tsx`（×2）、`ErrorNotebook.tsx`（×4）全部升级为 `<UnifiedDateTimePicker mode="date" size="sm" />`，全仓 11 处原生日期输入 **100% 清零**。

### 2.2 `W1-T2`：4 档全局显示宽度引擎（`appearance.ts` + `AppearanceDialog.tsx` + `tokens.css`）
- 在 `src/lib/appearance.ts` 扩展类型与常量：
  ```ts
  export type ContentWidthId = 'narrow' | 'standard' | 'wide' | 'full';
  ```
  - `CONTENT_WIDTH_PRESETS` 四档精准定义（默认 `'wide'` 以立刻释放现代大屏视野，并兼容旧配置缺省回退）：
    | 档位 ID | 中文 / 英文 | 工作台最大宽 (`--sk-page-max-width`) | 讲义单栏 (`--sk-reading-max-width`) | 讲义双语分栏 (`--sk-reading-split-max-width`) | 沉浸单卡 (`--sk-flashcard-stage-max-width`) |
    | :--- | :--- | :--- | :--- | :--- | :--- |
    | `narrow` | 窄 / Narrow | `960px` | `720px` | `920px` | `860px` |
    | `standard` | 正常 / Standard | `1160px` | `820px` | `1080px` | `960px` |
    | `wide`（默认） | 宽 / Wide | `1380px` | `960px` | `1280px` | `1080px` |
    | `full` | 铺满 / Full | `100%` | `100%` | `100%` | `min(100%, 1240px)` |
- `applyAppearanceToDocument()` 同步把上述 4 个 CSS 变量写入 `document.documentElement.style` 并设置 `data-content-width` 属性，同时在 `index.html` / `portable.html` 首屏防闪烁脚本（或 `tokens.css` `:root` 默认值）提供零跳变默认值。
- 在 `AppearanceDialog.tsx`「排版」Tab 中新增「页面显示宽度」区块：
  - 使用物理弹簧 `<SegmentedControl<ContentWidthId>>` 提供「窄 / 正常 / 宽 / 铺满」4 档切换 + 直观宽窄可视化缩略示意与当前像素说明；
  - 纳入 `resetAppearance()` 一键恢复，并在 `i18n.ts` 补齐双语词条。

### 2.3 `W1-T3`：共享 `<PageSheet>` 原语与全站 6 大核心页 + 讲义/诊断页统一改造
- 新增轻量高复用布局原语 `src/components/ui/page-sheet.tsx`：
  - `<PageSheet maxWidthVariant="page" | "reading" | "reading-split" | "flashcard" padding="standard" | "compact" | "none" className="...">`
  - 核心样式：`mx-auto w-full max-w-[var(--sk-page-max-width,1380px)] rounded-2xl border border-border/80 bg-surface px-5 py-6 sm:px-8 sm:py-8 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-8 transition-[max-width] duration-200`（严格体现 32px `space-y-8` 组间距与 8px `space-y-2`/`gap-2` 组内距的 **4:1 黄金间距比**）。
  - 同步提供 `<PageSection>` 轻量语义子区块组件（统一标题与内容 12px 间距、去除无意义多层发丝线，仅保留必要头部边界）。
- 全站逐页接入 `<PageSheet>` + 4 档宽度 + 4× 组间距：
  1. `MasteryDashboard.tsx`（学习总览）：Hero + 净色倒计时作为同一顶层区块 -> `32px` 呼吸距 -> 4 项独立细边 KPI 摘要卡（对标图 4 顶部 4 卡，消除中间多根生硬发丝线）-> `32px` -> 双模学习计划 -> `32px` -> 课程章节与模拟卷目录；
  2. `CollectionsView.tsx`（我的收藏夹）：整页收敛进统一 `<PageSheet>`，页头 + 分组导航 + 动作带与内联筛选作为一个有机整体，下方收藏列表留出 `32px` 呼吸距，彻底消除发丝线层叠感；
  3. `FlashcardSession.tsx`（智能记忆复习）：准备台收敛进 `<PageSheet>`（页头/筛选与卡库网格间距 `32px`）；沉浸精读/速览模式同步响应 `--sk-page-max-width` / `--sk-flashcard-stage-max-width`；
  4. `ErrorNotebook.tsx`（错题与薄弱点）：从窄小的 `max-w-4xl` 解放为 `<PageSheet>` 动态 4 档宽度，双页签、筛选栏与错题/薄弱点列表按 8px/32px 层次排列；
  5. `AnalyticsDashboard.tsx`（学习分析）：3 个 Tab 全部承载在 `<PageSheet>` 内，顶部 KPI 网格、学习趋势、测验纵深 4 大分析区与薄弱总表以 `32px` 区块间距和克制细边子卡清晰分区；
  6. `ExamDiagnosticWorkspace.tsx`（考后诊断报告）：接入动态宽度与统一白板节奏，消除多层发丝线；
  7. `ConceptGraph.tsx`（知识图谱）：外层容器收敛进统一 `<PageSheet padding="compact">` 并动态响应 4 档宽度；
  8. `ModuleView.tsx`（讲义精读）与 `AppShell.tsx` 重连横幅：响应 `--sk-reading-max-width` / `--sk-reading-split-max-width` / `--sk-page-max-width`。

---

## 3. 验收标准
- 图 1/图 2 所示倒计时区块**零彩色大面积底板**，数据、徽标、进度条与主 CTA 清晰醒目；底部呈现「上行全宽长矩形 `<UnifiedDateTimePicker>`（单一线性日历图标、内置 5 个快捷预设）+ 下行短矩形考前冲刺 CTA」简洁构图；
- 全仓 6 文件 11 处原生 `datetime-local` / `date` 输入全部收敛为 `<UnifiedDateTimePicker>`，浅深双主题风格统一、彻底无双重日历图标；
- 图 3/图 4 风格在总览、收藏夹、闪卡准备台、错题本、学习分析、知识图谱全部落地：浅灰外底 + 统一白底 `<PageSheet>` + 8px 组内距 / 32px 组间距（4:1）；
- 外观与排版弹窗切换「窄 / 正常 / 宽 / 铺满」实时驱动全部页面宽度，刷新后持久化生效，浅深双主题及 `768px` 窄屏无横向溢出。
