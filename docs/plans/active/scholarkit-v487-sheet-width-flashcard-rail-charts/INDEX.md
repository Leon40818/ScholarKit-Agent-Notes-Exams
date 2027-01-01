# ScholarKit v4.8.7 统一白底页板与4档宽度、闪卡等宽渲染对齐、多方位操作栏无抖动拖拽与图表消冲突一键重置修复计划

> **当前版本**：`v1.2.0`  
> **维护位置**：`docs/plans/active/scholarkit-v487-sheet-width-flashcard-rail-charts/`（完成后归档至 `docs/plans/archive/scholarkit-v487-sheet-width-flashcard-rail-charts/`）  
> **修改铁律**：严禁全文件覆写塌缩细节；仅通过局部增量编辑或新增 `specs/*.md` / `reviews/*.md` 演进，任务状态必须经 `plan_ctl.py` 带实证原子更新。

## 一、子文档路由表

| 模块文档 | 职责摘要 | 状态 |
| :--- | :--- | :---: |
| [CHANGELOG.md](CHANGELOG.md) | 版本增量演进日志（只追加） | Active |
| [specs/01-page-sheet-spacing-width-and-countdown.md](specs/01-page-sheet-spacing-width-and-countdown.md) | Wave 1 · 统一白底页板 `<PageSheet>`、4× 组间距（8px/32px）、4 档显示宽度、倒计时去底色与全站统一 `<UnifiedDateTimePicker>`（上长下短布局） | Draft |
| [specs/02-flashcard-masonry-and-editor-parity.md](specs/02-flashcard-masonry-and-editor-parity.md) | Wave 2 · 闪卡瀑布流等宽去重防截断、`htmlToEditableMarkdown` 平衡提取嵌套公式与徽标防粘连、工坊/详情/精读四端渲染一致 | Draft |
| [specs/03-flashcard-rail-docking-and-dnd.md](specs/03-flashcard-rail-docking-and-dnd.md) | Wave 3 · 闪卡操作栏 4 方位停靠（上/下/左/右）与单/双行(列)展开、Pointer Events 零跳动无重影拖拽重构 | Draft |
| [specs/04-exam-dropdown-conflict-and-chart-reset.md](specs/04-exam-dropdown-conflict-and-chart-reset.md) | Wave 4 · 同卷多刷加长 `<UnifiedSelect>`、试卷分析左右筛选消冲突防死锁、全站图表标题 `<ChartResetButton>` | Draft |
| [specs/06-theme-presets-color-engine-and-annotations-tab.md](specs/06-theme-presets-color-engine-and-annotations-tab.md) | Wave 6（与 W1–W4 并发轨道 5）· 10 亮 + 12 暗跨色系主题库、复刻 ACV 主题色彩适配计算引擎、同色域安全微调护栏与一级「标注与色标」Tab | Draft |
| [specs/05-governance-tests-and-release.md](specs/05-governance-tests-and-release.md) | Wave 5 · 契约 C12 v2 / 展廊 / 字典 / Storybook 同步、v34 回归测试、双对抗验收与线上重部署 | Draft |

## 二、任务完成情况表单（plan_ctl 自动同步）

<!-- plan-tasks:start -->
> **完成表单状态**：`0/17` 已验收（跳过 `0` · 进度 `0%` · 进行中 `16` · 待验证 `0` · 失败 `0` · 受阻 `0` · 待开始 `1`）｜**门禁判定**：未全部验收 · 禁止宣告完工  
> **状态图例**：`[x]` 已验收 · `[?]` 待验证 · `[~]` 进行中 · `[!]` 失败 · `[!B]` 受阻 · `[-]` 跳过 · `[ ]` 待开始（**严禁手改勾选框**，经 `plan_ctl.py` 原子更新）

| ID | 状态 | 波次 | 任务目标 | 规范 | 依赖 | 验收实证 / 备注 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- |
| `W1-T1` | `[~]` 进行中 | Wave 1 · 统一白底… | 倒计时净色重构、封装 UnifiedDateTimePicker 收纳预设（上长下短布局）并清零全仓 11 处原生日期框 (`w1-sheet-wid… | [01-page-sheet-spacing-…](specs/01-page-sheet-spacing-width-and-countdown.md) | — | — |
| `W1-T2` | `[~]` 进行中 | Wave 1 · 统一白底… | 在外观与排版中新增 4 档页面显示宽度（窄/正常/宽/铺满）及全局 CSS 变量驱动 (`w5-theme-color`) [0/2] | [01-page-sheet-spacing-…](specs/01-page-sheet-spacing-width-and-countdown.md) | — | — |
| `W1-T3` | `[~]` 进行中 | Wave 1 · 统一白底… | 构建共享 PageSheet 白底主容器与 4× 组间距体系，消除满屏发丝线并接入全站核心页 (`w1-sheet-width`) [0/2] | [01-page-sheet-spacing-…](specs/01-page-sheet-spacing-width-and-countdown.md) | `W1-T1`, `W1-T2` | — |
| `W2-T1` | `[~]` 进行中 | Wave 2 · 闪卡瀑布… | 闪卡瀑布流回归严格等宽列并修复概念卡标题重复与正面 8.5rem 拦腰截断 (`w2-masonry-editor`) [0/2] | [02-flashcard-masonry-a…](specs/02-flashcard-masonry-and-editor-parity.md) | — | — |
| `W2-T2` | `[~]` 进行中 | Wave 2 · 闪卡瀑布… | 根治 htmlToEditableMarkdown 平衡提取嵌套公式挖空、保色与结构徽标防粘连，并增强编译样式 (`w2-masonry-editor… | [02-flashcard-masonry-a…](specs/02-flashcard-masonry-and-editor-parity.md) | — | — |
| `W2-T3` | `[~]` 进行中 | Wave 2 · 闪卡瀑布… | 修复 ClozeStudioModal 弹窗身份标题与未改动系统卡保真预览，实现四端渲染 100% 一致 (`w2-masonry-editor`)… | [02-flashcard-masonry-a…](specs/02-flashcard-masonry-and-editor-parity.md) | `W2-T2` | — |
| `W3-T1` | `[~]` 进行中 | Wave 3 · 闪卡操作… | 扩展 FlashcardRailLayoutConfig 支持上下左右停靠与单/双行(列)展开并落地 VerticalFeedStage (`w3-r… | [03-flashcard-rail-dock…](specs/03-flashcard-rail-docking-and-dnd.md) | — | — |
| `W3-T2` | `[~]` 进行中 | Wave 3 · 闪卡操作… | 重构 DeckSettingsDialog 操作栏配置面板与 Pointer Events 零跳动无重影拖拽体验 (`w3-rail-dnd`) [0… | [03-flashcard-rail-dock…](specs/03-flashcard-rail-docking-and-dnd.md) | `W3-T1` | — |
| `W4-T1` | `[~]` 进行中 | Wave 4 · 同卷多刷… | 将同卷多刷试卷胶囊替换为多课程同款加长版 UnifiedSelect 并横向核查全站长标题切换 (`w4-charts-reset`) [0/2] | [04-exam-dropdown-confl…](specs/04-exam-dropdown-conflict-and-chart-reset.md) | — | — |
| `W4-T2` | `[~]` 进行中 | Wave 4 · 同卷多刷… | 彻底解决试卷分析左右面板（答题节奏 vs 速度四象限）筛选冲突与 0 柱死锁 (`w4-charts-reset`) [0/2] | [04-exam-dropdown-confl…](specs/04-exam-dropdown-conflict-and-chart-reset.md) | — | — |
| `W4-T3` | `[~]` 进行中 | Wave 4 · 同卷多刷… | 封装共享 ChartResetButton 圆圈重置箭头并统一接入全站交互式图表标题旁 (`w4-charts-reset`) [0/2] | [04-exam-dropdown-confl…](specs/04-exam-dropdown-conflict-and-chart-reset.md) | `W4-T2` | — |
| `W5-T1` | `[~]` 进行中 | Wave 5 · 契约文档… | 升级契约 C12 v2、同步组件展廊 v2.6 / 功能字典 v2.6.0 与 Storybook v4.8.7 (`challenger-qa`)… | [05-governance-tests-an…](specs/05-governance-tests-and-release.md) | `W1-T3`, `W2-T3`, `W3-T2`, `W4-T1`, `W4-T3`, `W6-T3` | — |
| `W5-T2` | `[~]` 进行中 | Wave 5 · 契约文档… | 新增 tests/v34 全覆盖回归测试、升级 audit:ui 规则并全绿通过 verify:release (`challenger-qa`) [… | [05-governance-tests-an…](specs/05-governance-tests-and-release.md) | `W5-T1` | — |
| `W5-T3` | `[ ]` 待开始 | Wave 5 · 契约文档… | 完成挑战者 + Helium 双对抗验收、推送重部署 GitHub Pages 实测 4 端 200 并归档 (`coordinator`) [0/2] | [05-governance-tests-an…](specs/05-governance-tests-and-release.md) | `W5-T2` | — |
| `W6-T1` | `[~]` 进行中 | Wave 6 · 跨色系主… | 扩充 10 套跨全色系成熟亮色主题与 12 套暗色主题（消除 4 蓝撞色） (`w5-theme-color`) [0/2] | [06-theme-presets-color…](specs/06-theme-presets-color-engine-and-annotations-tab.md) | — | — |
| `W6-T2` | `[~]` 进行中 | Wave 6 · 跨色系主… | 复刻 ACV 主题色彩适配计算引擎（study-color-engine.ts）与五色同色域安全微调护栏 (`w5-theme-color`) [0/… | [06-theme-presets-color…](specs/06-theme-presets-color-engine-and-annotations-tab.md) | `W6-T1` | — |
| `W6-T3` | `[~]` 进行中 | Wave 6 · 跨色系主… | 将标注与色标晋升为 AppearanceDialog 一级 Tab（原地备注+实时同色域微调+去底部二跳窗） (`w5-theme-color`) [… | [06-theme-presets-color…](specs/06-theme-presets-color-engine-and-annotations-tab.md) | `W6-T2` | — |
<!-- plan-tasks:end -->
