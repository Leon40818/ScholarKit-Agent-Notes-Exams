# ScholarKit v4.8.4 精密交互修复、同排对齐契约与闪卡单轴环形重构计划

> **当前版本**：`v1.3.0`  
> **维护位置**：`docs/plans/active/scholarkit-v484-precision-ux-polish/`（完成后归档至 `docs/plans/archive/scholarkit-v484-precision-ux-polish/`）  
> **修改铁律**：严禁全文件覆写塌缩细节；仅通过局部增量编辑或新增 `specs/*.md` / `reviews/*.md` 演进，任务状态必须经 `plan_ctl.py` 带实证原子更新。

## 一、子文档路由表

| 模块文档 | 职责摘要 | 状态 |
| :--- | :--- | :---: |
| [CHANGELOG.md](CHANGELOG.md) | 版本增量演进日志（只追加） | Active |
| [specs/01-exam-diagnostics-precision.md](specs/01-exam-diagnostics-precision.md) | Wave 1 · 考后诊断花瓣图防重叠、一键重置、多选对比下钻与节奏防误触 | Active |
| [specs/02-masonry-and-detail-scroll.md](specs/02-masonry-and-detail-scroll.md) | Wave 2 · 真参差瀑布流重设计与详情弹窗左侧滚轮锁死根治 | Active |
| [specs/03-cloze-selection-manager-and-pins.md](specs/03-cloze-selection-manager-and-pins.md) | Wave 3 · 挖空头尾顺滑选字、多挖空删除反馈、内联流式挖空管理与批注置顶同步 | Active |
| [specs/04-flashcard-rail-radial-and-mobile.md](specs/04-flashcard-rail-radial-and-mobile.md) | Wave 4 · 单轴圆形向下折叠、同心 5 等分熟练度圆环、零快捷键阻断与窄屏底置栏 | Active |
| [specs/04b-system-card-minimal-patch-overlay.md](specs/04b-system-card-minimal-patch-overlay.md) | Wave 4 · 系统闪卡最短编辑脚本（Myers State-Diff Squashing）补丁重播与 Tombstone 逻辑删 | Active |
| [specs/05-row-alignment-governance-and-release.md](specs/05-row-alignment-governance-and-release.md) | Wave 5 · 同行同列等高与图标内嵌一致性、C11/CI 守卫升级与线上重部署 | Active |

## 二、任务完成情况表单（plan_ctl 自动同步）

<!-- plan-tasks:start -->
> **完成表单状态**：`15/16` 已验收（跳过 `0` · 进度 `94%` · 进行中 `1` · 待验证 `0` · 失败 `0` · 受阻 `0` · 待开始 `0`）｜**门禁判定**：未全部验收 · 禁止宣告完工  
> **状态图例**：`[x]` 已验收 · `[?]` 待验证 · `[~]` 进行中 · `[!]` 失败 · `[!B]` 受阻 · `[-]` 跳过 · `[ ]` 待开始（**严禁手改勾选框**，经 `plan_ctl.py` 原子更新）

| ID | 状态 | 波次 | 任务目标 | 规范 | 依赖 | 验收实证 / 备注 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- |
| `W5-T2` | `[~]` 进行中 | Wave 5 · 同行同列… | 扩展 C11 同行同列对齐验收标准、audit:ui Rule 13/14、v31 回归测试与线上重新部署 (`qa-governance-lead`… | [05-row-alignment-gover…](specs/05-row-alignment-governance-and-release.md) | — | — |

<details><summary>已验收 / 跳过任务（15 项）</summary>

- `W1-T1` `[x]` 重构 GapFirstNightingaleRoseChart：拆分 shortLabel/fullLabel、消除文… — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W1-T2` `[x]` 升级深入查看一键重置、删除冗余趋势/题型胶囊，并实现多选知识点/题型联合对比同屏下钻 — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W1-T3` `[x]` 解耦 PacingPulseChart 框选筛选与单题抽屉触发防止拖拽误弹 — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W2-T1` `[x]` 重构 FlashcardMasonrySkimView 为内容驱动长短错落参差瀑布流 — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W2-T2` `[x]` 为 FlashcardCardFace 增加 scrollMode='flow' 根治详情页左侧滚轮锁死 — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W3-T1` `[x]` 优化明文挖空头尾字符无阻力划选，并透明化多挖空批量删除计数 — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W3-T2` `[x]` 将单卡挖空管理重构为卡片内联流式面板，废除悬停降透与滚屏消失 — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W3-T3` `[x]` 抽离 sortAnnotationsPinnedFirst 同步修复知识卡与闪卡背面批注置顶显示 — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W4-T1` `[x]` 重构沉浸精刷「更多」为单轴圆形向下折叠（发丝线分隔、持久展开、零拦截快捷键） — tsc --noEmit 0 errors; audit:ui 136 files 0 violations
- `W4-T2` `[x]` 实现同心 5 等分扇形熟练度圆环 RadialMasteryRing 并接入单轴熟练度按钮 — tsc --noEmit 0 errors; audit:ui 136 files 0 violations
- `W4-T3` `[x]` 将窄屏操作栏下移至评分按钮与卡片底部下方形成拇指热区 — tsc --noEmit 0 errors; audit:ui 136 files 0 violations
- `W5-T1` `[x]` UnifiedSelect 支持 leadingIcon 并拉齐全仓 5 处游离排序图标与同行按钮高度 — verify:release exit 0; audit:ui 136 files 0 violations
- `W3-T4` `[x]` 顶栏合体 Split 控件与单卡极简 3 态挖空显示模式（全局覆写单卡 & 全隐藏自动隐去冗余显隐钮） — tsc --noEmit 0 errors; audit:ui 134 files 0 violations
- `W4-T4` `[x]` 复习设置「界面与操作栏」：小眼睛显隐 + 拖拽/上下排序 + 可拖 >-------< 虚线分界 + 左侧双列预览 — tsc --noEmit 0 errors; audit:ui 136 files 0 violations
- `W4-T5` `[x]` 实现系统闪卡最短编辑脚本（Myers State-Diff Squashing）补丁重播与 Tombstone 逻辑删… — tsc --noEmit 0 errors; audit:ui 136 files 0 violations

</details>
<!-- plan-tasks:end -->
