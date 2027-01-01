# ScholarKit v4.8.5 瀑布流错落重塑、全能力演示数据扩容、内联筛选去重与复习设置精修计划

> **当前版本**：`v1.0.0`  
> **维护位置**：`docs/plans/active/scholarkit-v485-masonry-demo-filter-rail/`（完成后归档至 `docs/plans/archive/scholarkit-v485-masonry-demo-filter-rail/`）  
> **修改铁律**：严禁全文件覆写塌缩细节；仅通过局部增量编辑或新增 `specs/*.md` / `reviews/*.md` 演进，任务状态必须经 `plan_ctl.py` 带实证原子更新。

## 一、子文档路由表

| 模块文档 | 职责摘要 | 状态 |
| :--- | :--- | :---: |
| [CHANGELOG.md](CHANGELOG.md) | 版本增量演进日志（只追加） | Active |
| [specs/01-masonry-staggered-columns.md](specs/01-masonry-staggered-columns.md) | Wave 1 · 瀑布流显式不等宽多列、1.5× 最大高度与列独立确定性种子错落重塑 | Active |
| [specs/02-showcase-demo-data-expansion.md](specs/02-showcase-demo-data-expansion.md) | Wave 2 · AI301 演示课 4 周 24 知识点与 32 题模拟卷/全能力演示种子扩容 | Active |
| [specs/03-inline-filter-footer-dedup.md](specs/03-inline-filter-footer-dedup.md) | Wave 3 · 内联筛选栏去重「完成并收起」按钮与全站 5 处同步 | Active |
| [specs/04-settings-tab-and-divider-polish.md](specs/04-settings-tab-and-divider-polish.md) | Wave 4 · 复习设置页签跳变根治、`>-------<` 分界虚线美学与键盘精修及发布验收 | Active |

## 二、任务完成情况表单（plan_ctl 自动同步）

<!-- plan-tasks:start -->
> **完成表单状态**：`8/8` 已验收（跳过 `0` · 进度 `100%` · 进行中 `0` · 待验证 `0` · 失败 `0` · 受阻 `0` · 待开始 `0`）｜**门禁判定**：全部验收通过 · 可归档  
> **状态图例**：`[x]` 已验收 · `[?]` 待验证 · `[~]` 进行中 · `[!]` 失败 · `[!B]` 受阻 · `[-]` 跳过 · `[ ]` 待开始（**严禁手改勾选框**，经 `plan_ctl.py` 原子更新）

| ID | 状态 | 波次 | 任务目标 | 规范 | 依赖 | 验收实证 / 备注 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- |
| `W1-T1` | `[x]` 已验收 | Wave 1 · 瀑布流显… | 重构 FlashcardMasonrySkimView 为显式不等宽多列 + 1.5x 最大高度（33rem）+ 列独立确定性随机种子 (`flash… | [01-masonry-staggered-c…](specs/01-masonry-staggered-columns.md) | — | FlashcardMasonrySkimView.tsx + flashcard-preview.ts updated; tsc --noEmit rc=0 & audit:ui 0 vio… |
| `W1-T2` | `[x]` 已验收 | Wave 1 · 瀑布流显… | 根治仅显示正面问题时的网格塌缩：释放真实题干长度并按列种子呈现参差高度 (`flashcards-lead`) [2/2] | [01-masonry-staggered-c…](specs/01-masonry-staggered-columns.md) | — | Front-only masonry collapse fixed cleanly; tsc rc=0 & audit:ui 0 violations |
| `W2-T1` | `[x]` 已验收 | Wave 2 · 旗舰演示… | 扩容 AI301 演示课程至 4 周 24 知识点并覆盖 S–D 全 5 档重要度与完整双语构件 (`demo-data-lead`) [2/2] | [02-showcase-demo-data-…](specs/02-showcase-demo-data-expansion.md) | — | AI301 expanded to 4w/24 concepts with all 5 S-D tiers; check & V32-2 passed |
| `W2-T2` | `[x]` 已验收 | Wave 2 · 旗舰演示… | 扩容模拟试卷题库（单卷 32 题、核心题型均 >= 6 题）与全场景演示种子数据 (`demo-data-lead`) [2/2] | [02-showcase-demo-data-…](specs/02-showcase-demo-data-expansion.md) | — | Dual mock exams & showcase seed expanded; V32-2 & verify:release rc=0 |
| `W3-T1` | `[x]` 已验收 | Wave 3 · 内联过滤… | 从 InlineCollapsibleFilterBar 移除右下角重复「完成并收起」按钮并同步全站 5 处内联筛选栏 (`ui-consistenc… | [03-inline-filter-foote…](specs/03-inline-filter-footer-dedup.md) | — | All 5 Carrier B inline filters synced with zero duplicate collapse buttons; V32-3 & verify:rele… |
| `W4-T1` | `[x]` 已验收 | Wave 4 · 复习设置… | 根治 DeckSettingsDialog 操作栏拖拽/点击导致页签跳回首 Tab 的 Bug（并横向排查其余多 Tab 弹窗） (`flashcar… | [04-settings-tab-and-di…](specs/04-settings-tab-and-divider-polish.md) | — | Tab-jump bug eliminated in DeckSettingsDialog & ColorLegendEditorDialog; V32-4 & audit:ui Rule… |
| `W4-T2` | `[x]` 已验收 | Wave 4 · 复习设置… | 精修 >-------< 分界虚线：删冗余上下箭头改键盘方向键、宽出条目嵌圆角缝隙、去文字胶囊框并收紧边距 (`flashcards-lead`) [… | [04-settings-tab-and-di…](specs/04-settings-tab-and-divider-polish.md) | — | Refined >-------< divider aesthetics & keyboard accessibility verified; V32-4 & audit:ui Rule 1… |
| `W4-T3` | `[x]` 已验收 | Wave 4 · 复习设置… | 补充 CI 守卫、v32 回归测试、全量 verify:release 与线上 GitHub Pages 重部署 (`qa-governance-le… | [04-settings-tab-and-di…](specs/04-settings-tab-and-divider-polish.md) | — | All CI guards, 229/229 tests, verify:release rc=0, Pages Run 53136289547 & 4x HTTP 200 verified |
<!-- plan-tasks:end -->
