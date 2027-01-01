# Changelog — ScholarKit v4.8.7 统一白底页板与4档宽度、闪卡等宽渲染对齐、多方位操作栏无抖动拖拽与图表消冲突一键重置修复计划

## v1.0.0 (2027-01-01)

- Initialized modular versioned plan directory with structured `TASKS.json` completion ledger (0 task(s)).

## v1.1.0（2027-01-02）
- 依据用户补充截图反馈，升级 `specs/01-page-sheet-spacing-width-and-countdown.md` 与 `W1-T1`：
  - 新增全站统一自定义原语 `<UnifiedDateTimePicker>`（支持 `mode="datetime" | "date"`），彻底消除浏览器原生 `<input type="datetime-local">` 导致的双重日历图标（左线性 icon + 右原生粗黑按钮）与样式割裂问题；
  - 将倒计时外部杂乱的 5 个快捷时间按钮（`3h后 / 6h后 / 明早9点 / 3天后 / 7天后`）整体收纳进 `<UnifiedDateTimePicker>` 弹出面板顶部；
  - 倒计时底部改为「上行全宽长矩形日期时间选择器 + 下行自适应短矩形考前冲刺按钮」简洁两行构图；
  - 横向清零全仓全部 **6 文件 11 处** 原生 `datetime-local` / `date` 输入（`ExamUrgencyHeroPanel`、`DeckSettingsDialog`、`FlashcardInlineFilterPanel`、`CollectionsInlineFilterPanel`、`DateFilterSortBar`、`ErrorNotebook`），并在 `audit:ui` 新增裸原生日期输入拦截守卫。

## v1.2.0（2027-01-02）
- 新增模块规格文档 `specs/06-theme-presets-color-engine-and-annotations-tab.md` 与 3 项原子任务（`W6-T1` / `W6-T2` / `W6-T3`），并将 Phase A 升级为 **5 路文件正交并发轨道**（新增 `w5-theme-color`）：
  - **跨色系成熟主题库扩充**：亮色主题从 5 套（4 蓝撞色）扩充至 **10 套跨全色系名作**（Quiet Paper 钴蓝 / Rosé Pine Dawn 玫瑰 / Tokyo Night Day 紫藤 / Everforest Light 松绿 / Ayu Light 琥珀橙 / Kanagawa Lotus 青瓷 / Flexoki Light 朱砂 / Catppuccin Latte 紫罗兰 / Gruvbox Light 赤陶 / Solarized Light 湖青）；暗色主题同步扩充至 **12 套**（新增 Rosé Pine / Kanagawa Wave / Monokai Pro / Flexoki Dark）；
  - **复刻并升级 Antigravity Context Viewer UI 配色适配计算引擎**（`src/lib/study-color-engine.ts`）：引入 18 步二分多表面对比度求解器 `solveContrastColor`、色相撞色自动避让与全令牌下发（动态接管全部 25 个 `--flag-*`/`--hl-*`/`--sk-ann-*`/`--sk-fg-*` 变量），彻底解决暗紫/纯黑/自定义主题下插旗、高亮、画线可读性差的 Bug；
  - **五色同色域微调与防黑化/白化/透明不可见护栏**：严格锁死 5 色 Hue 区间、S/L 与安全混合透明度，允许用户个性化微调的同时杜绝红旗变蓝、文字被糊死或完全透明看不见；
  - **「标注与色标」晋升为 `AppearanceDialog` 一级 Tab**：去除底部二跳弹窗入口，原地一站式完成三通道 5 色备注、实时主题预览与同色域微调，并让所有外部快捷入口直达该一级页签。
