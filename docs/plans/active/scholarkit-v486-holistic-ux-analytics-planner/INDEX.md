# ScholarKit v4.8.6 画布去堆叠与物理滑块、闪卡流式沉浸、全站交互图表与纵深档案、双模学习计划与专注关怀升级计划

> **当前版本**：`v1.1.0`  
> **维护位置**：`docs/plans/active/scholarkit-v486-holistic-ux-analytics-planner/`（完成后归档至 `docs/plans/archive/scholarkit-v486-holistic-ux-analytics-planner/`）  
> **修改铁律**：严禁全文件覆写塌缩细节；仅通过局部增量编辑或新增 `specs/*.md` / `reviews/*.md` 演进，任务状态必须经 `plan_ctl.py` 带实证原子更新。

## 一、子文档路由表

| 模块文档 | 职责摘要 | 状态 |
| :--- | :--- | :---: |
| [CHANGELOG.md](CHANGELOG.md) | 版本增量演进日志（只追加） | Active |
| [specs/01-surface-polish-and-decarding.md](specs/01-surface-polish-and-decarding.md) | Wave 1 · 物理弹簧滑块、同行等高拉齐、全仓下拉图标内嵌与画布原生去卡片堆叠（C12） | Active |
| [specs/02-flashcard-flow-detail-and-centering.md](specs/02-flashcard-flow-detail-and-centering.md) | Wave 2 · 闪卡整页流式沉浸+粘性底栏/侧栏、圆形撤回、筛选居中与双源可折叠详情页 | Active |
| [specs/03-chart-interactivity-and-longitudinal-analytics.md](specs/03-chart-interactivity-and-longitudinal-analytics.md) | Wave 3 · 答题节奏自定义框选、全站交互图例多选+微放缩与测验档案四维纵深分析 | Active |
| [specs/04-overview-study-planner-timer-and-exit-care.md](specs/04-overview-study-planner-timer-and-exit-care.md) | Wave 4 · 总览双模学习计划（规则+AI固定面板）、抗挂机专注计时器与温暖退出确认 | Active |
| [specs/05-governance-ci-tests-and-release.md](specs/05-governance-ci-tests-and-release.md) | Wave 5 · CI 全图标游离守卫、展廊/字典/Storybook 同步、v33 全回归测试与线上重部署 | Active |
| [specs/06-swarm-orchestration-and-acceptance.md](specs/06-swarm-orchestration-and-acceptance.md) | Swarm 编排 · 6 角色两阶段零冲突流水线、功能/性能挑战者与 Gemini Helium 视觉验收门禁 | Active |

## 二、任务完成情况表单（plan_ctl 自动同步）

<!-- plan-tasks:start -->
> **完成表单状态**：`3/15` 已验收（跳过 `0` · 进度 `20%` · 进行中 `12` · 待验证 `0` · 失败 `0` · 受阻 `0` · 待开始 `0`）｜**门禁判定**：未全部验收 · 禁止宣告完工  
> **状态图例**：`[x]` 已验收 · `[?]` 待验证 · `[~]` 进行中 · `[!]` 失败 · `[!B]` 受阻 · `[-]` 跳过 · `[ ]` 待开始（**严禁手改勾选框**，经 `plan_ctl.py` 原子更新）

| ID | 状态 | 波次 | 任务目标 | 规范 | 依赖 | 验收实证 / 备注 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- |
| `W1-T2` | `[~]` 进行中 | Wave 1 · 物理滑块… | 总览熟练度与旗帜收藏分两行、时间按钮拉齐 h-8 等高，并全仓内嵌 3 处游离日历图标 (`ui-consistency-lead`) [1/2] | [01-surface-polish-and-…](specs/01-surface-polish-and-decarding.md) | — | — |
| `W1-T3` | `[~]` 进行中 | Wave 1 · 物理滑块… | 全系统 6 大核心页与全部子页签反卡片堆叠重构（C12·74+卡片壳清盘 + InlineCollapsibleFilterBar surface=f… | [01-surface-polish-and-…](specs/01-surface-polish-and-decarding.md) | `W1-T2` | — |
| `W2-T1` | `[~]` 进行中 | Wave 2 · 闪卡沉浸… | 闪卡沉浸精读改为整页自然流式滚动、底部固定熟练度评分栏、右侧操作轨粘性跟随与圆形撤回同构 (`flashcards-lead`) [2/2] | [02-flashcard-flow-deta…](specs/02-flashcard-flow-detail-and-centering.md) | `W1-T1` | — |
| `W2-T3` | `[~]` 进行中 | Wave 2 · 闪卡沉浸… | 闪卡详情页新增右侧编辑面板可折叠切换，区分浏览入口独立持久记忆与精读编辑入口默认展开 (`flashcards-lead`) [1/2] | [02-flashcard-flow-deta…](specs/02-flashcard-flow-detail-and-centering.md) | — | — |
| `W3-T1` | `[~]` 进行中 | Wave 3 · 交互式多… | 升级答题节奏「自定义」框选闭环并全站推广可多选交互图例/现象数据卡与悬停微放缩强调 (`analytics-viz-lead`) [2/2] | [03-chart-interactivity…](specs/03-chart-interactivity-and-longitudinal-analytics.md) | — | — |
| `W3-T3` | `[~]` 进行中 | Wave 3 · 交互式多… | 在学习分析「测验诊断档案」Tab 集成四大纵深可视化面板并打通单题/知识点抽屉与加练闭环 (`analytics-viz-lead`) [1/2] | [03-chart-interactivity…](specs/03-chart-interactivity-and-longitudinal-analytics.md) | `W3-T1`, `W3-T2` | — |
| `W4-T1` | `[~]` 进行中 | Wave 4 · 总览双模… | 心理学高紧迫首屏考前倒计时指挥带（双轨落差条+日均配额）+ 总览「今日/近7天学习计划」双模引擎（规则+AI固定） (`planner-ai-lead… | [04-overview-study-plan…](specs/04-overview-study-planner-timer-and-exit-care.md) | `W1-T1`, `W1-T3` | — |
| `W4-T2` | `[~]` 进行中 | Wave 4 · 总览双模… | 打造全局抗挂机学习专注计时器（场景分层容忍/休眠过滤/尾段回扣）并叠显于进度条与各学习页头 (`telemetry-core-lead`) [1/2] | [04-overview-study-plan…](specs/04-overview-study-planner-timer-and-exit-care.md) | — | — |
| `W4-T3` | `[~]` 进行中 | Wave 4 · 总览双模… | 落地温暖鼓励式退出确认弹窗（SupportiveExitDialog）并接入闪卡沉浸/刷题/重练退出链路 (`ux-care-lead`) [1/2] | [04-overview-study-plan…](specs/04-overview-study-planner-timer-and-exit-care.md) | `W4-T2` | — |
| `W5-T1` | `[~]` 进行中 | Wave 5 · CI 守… | 升级 audit:ui 全图标防游离与 C12 规范、同步展廊/字典/Storybook、编写 v33 测试并验证部署归档 (`qa-governan… | [05-governance-ci-tests…](specs/05-governance-ci-tests-and-release.md) | `W5-T2`, `W5-T3` | — |
| `W5-T2` | `[~]` 进行中 | Wave 5 · Swar… | 挑战者（challenger-qa）全量功能边界与性能/防泄漏对抗验收并闭环打回修复 [2/2] | [06-swarm-orchestration…](specs/06-swarm-orchestration-and-acceptance.md) | `W1-T3`, `W2-T1`, `W2-T2`, `W2-T3`, `W3-T3`, `W4-T1`, `W4-T3` | — |
| `W5-T3` | `[~]` 进行中 | Wave 5 · Swar… | Helium（Gemini Helium High）实机浏览器截图逐页验收 6 大核心页与双主题视觉体验 (`visual-helium`) [1/2] | [06-swarm-orchestration…](specs/06-swarm-orchestration-and-acceptance.md) | `W1-T3`, `W2-T1`, `W2-T2`, `W2-T3`, `W3-T3`, `W4-T1`, `W4-T3` | — |

<details><summary>已验收 / 跳过任务（3 项）</summary>

- `W1-T1` `[x]` 重构 SegmentedControl 消除上下边距不对称，并加入物理弹簧阻尼与吸附滑动指示块 — SegmentedControl upgraded; typecheck rc=0, Helium asym=0px, challenge…
- `W2-T2` `[x]` 修复闪卡沉浸筛选弹窗未扣除左侧栏偏移导致的视觉偏左并横向排查全站居中文案浮层 — Immersive filter modal optical centering verified diff=0px by Helium…
- `W3-T2` `[x]` 构建测验诊断多维纵深计算引擎（同卷时序演进、跨卷题型难度迁移、四层知识点穿透矩阵） — 4D longitudinal & penetration engine verified additive & NaN-safe by…

</details>
<!-- plan-tasks:end -->
