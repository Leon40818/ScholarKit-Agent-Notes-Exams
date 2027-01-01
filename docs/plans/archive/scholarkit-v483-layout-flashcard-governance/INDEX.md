# ScholarKit v4.8.3 分析报告认知布局重构、闪卡卡片语义与考前瀑布流速览及单入口 CI 治理

> **当前版本**：`v1.0.0`  
> **维护位置**：`docs/plans/active/scholarkit-v483-layout-flashcard-governance/`（完成后归档至 `docs/plans/archive/scholarkit-v483-layout-flashcard-governance/`）  
> **修改铁律**：严禁全文件覆写塌缩细节；仅通过局部增量编辑或新增 `specs/*.md` / `reviews/*.md` 演进，任务状态必须经 `plan_ctl.py` 带实证原子更新。

## 一、子文档路由表

| 模块文档 | 职责摘要 | 状态 |
| :--- | :--- | :---: |
| [CHANGELOG.md](CHANGELOG.md) | 版本增量演进日志（只追加） | Active |
| [specs/01-analytics-card-balance-and-precision.md](specs/01-analytics-card-balance-and-precision.md) | 学习分析双栏空间均衡、浮点精度误差根治与日容量线同步 | Active |
| [specs/02-exam-report-cognitive-ia-redesign.md](specs/02-exam-report-cognitive-ia-redesign.md) | 考后多维诊断报告 4 层认知布局重构（CSS Subgrid 4 行对齐 + 零跳滚同屏聚焦下钻 + 节奏×四象限对称） | Active |
| [specs/03-flashcard-catalog-visual-semantics.md](specs/03-flashcard-catalog-visual-semantics.md) | 闪卡商品网格双正交通道 + 4 固定槽位空间色彩语义、去冗余与 Flame 纠偏 | Active |
| [specs/04-immersive-focus-and-cram-masonry.md](specs/04-immersive-focus-and-cram-masonry.md) | 沉浸精刷零遮挡“更多”外列、光学居中、详情默认双面与考前无界瀑布流速览模式 | Active |
| [specs/05-macro-consistency-governance-and-ci.md](specs/05-macro-consistency-governance-and-ci.md) | 单页单入口、跨页样式语义宏观一致性与空间聚类（C11 + 验收手册 + AGENTS.md + CI 硬门禁） | Active |

## 二、任务完成情况表单（plan_ctl 自动同步）

<!-- plan-tasks:start -->
> **完成表单状态**：`14/14` 已验收（跳过 `0` · 进度 `100%` · 进行中 `0` · 待验证 `0` · 失败 `0` · 受阻 `0` · 待开始 `0`）｜**门禁判定**：全部验收通过 · 可归档  
> **状态图例**：`[x]` 已验收 · `[?]` 待验证 · `[~]` 进行中 · `[!]` 失败 · `[!B]` 受阻 · `[-]` 跳过 · `[ ]` 待开始（**严禁手改勾选框**，经 `plan_ctl.py` 原子更新）


<details><summary>已验收 / 跳过任务（14 项）</summary>

- `W1-T1` `[x]` 根治图三浮点精度误差（19.200000000000003%）并全仓封装 cleanDecimal 格式化 — Wave 1 verified: tsc rc=0, audit:ui 133 files 0 violations; formatCle…
- `W1-T2` `[x]` 修复图一容量线状态同步（20张 vs 25张）并改造 ChartCardShell 吸底与双栏 4 周/掌握漏斗微数据… — Wave 1 verified: tsc rc=0, audit:ui 133 files 0 violations; formatCle…
- `W2-T1` `[x]` 重构考后报告 Layer 2 为 CSS Subgrid 4 行严格对齐（放大花瓣图至 252px + 左右等高交互读… — Wave 2 verified: tsc rc=0, audit:ui 133 files 0 violations; 4-layer e…
- `W2-T2` `[x]` 消除强制滚动并实现 Layer 2 底部同屏「聚焦下钻抽屉带（Focus Strip）」 — Wave 2 verified: tsc rc=0, audit:ui 133 files 0 violations; 4-layer e…
- `W2-T3` `[x]` 重构 Layer 3（答题节奏 × 速度准确四象限与把握习惯双栏对称）与 Layer 4（独立横向 3 列考后提分处方） — Wave 2 verified: tsc rc=0, audit:ui 133 files 0 violations; 4-layer e…
- `W3-T1` `[x]` 清除闪卡准备台重复「复习设置」入口与冗余悬停「详情」文字，纠偏全仓反直觉 Flame 图标 — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W3-T2` `[x]` 重构 FlashcardCatalogGrid 为双正交通道 + 4 固定槽位（S–D 视觉分层 + 个人标记/健康状… — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W4-T1` `[x]` 重构沉浸精刷「更多」为右轨外侧零遮挡扩展列（窄屏向下顺延）并实现闪卡光学垂直与水平居中 — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W4-T2` `[x]` 修复 FlashcardDetailEditModal 默认双面对照预览 — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W4-T3` `[x]` 新增考前「速览模式 · 纵向无界瀑布流」（FlashcardMasonrySkimView）并接入准备台与沉浸顶栏双模… — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W5-T1` `[x]` 将单页单入口、跨页样式语义一致与空间聚类写入 C11 展廊、验收手册与隔离工作树 AGENTS.md — audit:ui 134 files 0 violations; audit:feature-map 50 entries 0 viola…
- `W5-T2` `[x]` 在 audit:ui 与 audit:feature-map 落地 Rule 11/12 与 Check 7/8 自动… — pnpm run verify:governance rc=0 (0 violations)
- `W5-T3` `[x]` 编写 v30 回归单测套件并执行全量 verify:release 门禁 — pnpm run verify:release rc=0 in 48.8s (218/218 pass, 0 fail)
- `W5-T4` `[x]` 推送隔离分支 fix/v4.8-bugfix 并重部署 GitHub Pages 演示站（确认主工作区与 origin… — Pages run 53117108868 success, 4/4 URLs HTTP 200, main SHA 771853e9c9…

</details>
<!-- plan-tasks:end -->
