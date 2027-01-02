# ScholarKit v4.8.12 Exam Workbench, Strict CBT Mock, Adaptive Clock, 5-Color Tags & Fabric Scratchpad Redesign

> **当前版本**：`v4.8.12`  
> **维护位置**：`docs/plans/active/scholarkit-v4812-exam-workbench-redesign/`（完成后归档至 `docs/plans/archive/scholarkit-v4812-exam-workbench-redesign/`）  
> **修改铁律**：严禁全文件覆写塌缩细节；仅通过局部增量编辑或新增 `specs/*.md` / `reviews/*.md` 演进，任务状态必须经 `plan_ctl.py` 带实证原子更新。

## 一、子文档路由表

| 模块文档 | 职责摘要 | 状态 |
| :--- | :--- | :---: |
| [CHANGELOG.md](CHANGELOG.md) | 版本增量演进日志（只追加） | Active |
| [specs/01-data-schema-and-long-thinking-clock.md](specs/01-data-schema-and-long-thinking-clock.md) | Wave 0：Dexie v6 标签/草稿表、RDP+Delta+Gzip 压缩编解码、自适应长考计时引擎与上下文信号 | Active |
| [specs/02-unified-topbar-strict-exam-and-merged-clock.md](specs/02-unified-topbar-strict-exam-and-merged-clock.md) | Wave 1：共享全局偏好顶栏、单融合专注时钟、考前须知弹窗、真全屏严考与原生复制放行 | Active |
| [specs/03-question-header-doubt-flag-and-5color-tags.md](specs/03-question-header-doubt-flag-and-5color-tags.md) | Wave 1：ACV 淡红半透明直角三角存疑旗、存疑交卷清零、可取消把握度单选、双向难度开关与 5 色 Top-10 标签 | Active |
| [specs/04-floating-calculator-fabric-scratchpad-and-nav-avoidance.md](specs/04-floating-calculator-fabric-scratchpad-and-nav-avoidance.md) | Wave 2：零 eval 科学计算器小窗、跨组件键盘焦点路由、Fabric v6 可调宽草稿抽屉与粘滞答题卡自动避让 | Active |
| [specs/05-error-notebook-tag-filter-and-sync.md](specs/05-error-notebook-tag-filter-and-sync.md) | Wave 3：错题本 5 色 Tag 同步编辑、5 色过滤与防幽灵 4 阶容错搜索下拉组件 | Active |
| [specs/06-storybook-feature-dict-governance-and-release.md](specs/06-storybook-feature-dict-governance-and-release.md) | Wave 4：单元测试、Storybook 展廊、双向功能字典同步、UI 审计 Rule 22 与全量发布验证 | Active |

## 架构约束与执行拓扑

- **工作树隔离**：全程仅在 `D:\software\Antigravity\workspaces\scholarkit-v4.8-hotfix`（分支 `fix/v4.8-bugfix`）实施，严禁触碰 `F:\大学课程\笔记模板` 与 `origin/main`。
- **并行波次**：`Wave 0`（底层 Schema、压缩编解码、自适应长考时钟与依赖接入）完成后，`Wave 1`（顶栏/严考/题头/存疑旗/5 色 Tag）与 `Wave 2`（计算器小窗/Fabric 草稿抽屉/粘滞答题卡避让）及 `Wave 3`（错题本 Tag 过滤联动）可按契约正交并行推进，最后汇合于 `Wave 4` 治理、单测与全量实机发布验收。

## 二、任务完成情况表单（plan_ctl 自动同步）

<!-- plan-tasks:start -->
> **完成表单状态**：`11/11` 已验收（跳过 `0` · 进度 `100%` · 进行中 `0` · 待验证 `0` · 失败 `0` · 受阻 `0` · 待开始 `0`）｜**门禁判定**：全部验收通过 · 可归档  
> **状态图例**：`[x]` 已验收 · `[?]` 待验证 · `[~]` 进行中 · `[!]` 失败 · `[!B]` 受阻 · `[-]` 跳过 · `[ ]` 待开始（**严禁手改勾选框**，经 `plan_ctl.py` 原子更新）

| ID | 状态 | 波次 | 任务目标 | 规范 | 依赖 | 验收实证 / 备注 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- |
| `W0-T1` | `[x]` 已验收 | Wave 0 | Upgrade Dexie schema v6, 5-color question tag pure lib & compressed scratch… | [01-data-schema-and-lon…](specs/01-data-schema-and-long-thinking-clock.md) | — | Dexie v6 additive stores + question-tags.ts + scratchpad-codec.ts (14400 strokes=457.4KB <500KB… |
| `W0-T2` | `[x]` 已验收 | Wave 0 | Upgrade StudyFocusClock for adaptive long-thinking thresholds, 90s blur gra… | [01-data-schema-and-lon…](specs/01-data-schema-and-long-thinking-clock.md) | `W0-T1` | src/lib/study-focus-timer.ts + src/engine/study-context.tsx adaptive limits, 90s blur grace & r… |
| `W0-T3` | `[x]` 已验收 | Wave 0 | Install fabric v6 dependency and verify zero-CDN portable build compatibili… | [04-floating-calculator…](specs/04-floating-calculator-fabric-scratchpad-and-nav-avoidance.md) | — | package.json fabric@6.9.1 zero-CDN portable.html (0 external refs) + src/lib/scientific-calc-en… |
| `W1-T1` | `[x]` 已验收 | Wave 1 | Extract shared GlobalPreferencesCluster, unify ExamWorkbench topbar & merge… | [02-unified-topbar-stri…](specs/02-unified-topbar-strict-exam-and-merged-clock.md) | `W0-T2` | src/components/shell/GlobalPreferencesCluster.tsx + src/components/shell/AppShell.tsx + src/com… |
| `W1-T2` | `[x]` 已验收 | Wave 1 | Implement CBT ExamBriefingDialog, browser Fullscreen strict mock lifecycle… | [02-unified-topbar-stri…](specs/02-unified-topbar-strict-exam-and-merged-clock.md) | `W1-T1` | src/components/exam/ExamBriefingDialog.tsx + src/components/ai/SelectionAskBar.tsx + src/compon… |
| `W1-T3` | `[x]` 已验收 | Wave 1 | Implement ACV DoubtTriangleFlagIcon, doubt submit-clear lifecycle, radio co… | [03-question-header-dou…](specs/03-question-header-doubt-flag-and-5color-tags.md) | `W0-T1`, `W0-T2` | src/components/ui/doubt-triangle-flag-icon.tsx + src/components/exam/QuestionCard.tsx + src/com… |
| `W2-T1` | `[x]` 已验收 | Wave 2 | Build independent draggable FloatingCalculatorWindow & capture-phase cross-… | [04-floating-calculator…](specs/04-floating-calculator-fabric-scratchpad-and-nav-avoidance.md) | `W0-T3` | src/components/exam/FloatingCalculatorWindow.tsx + src/lib/exam-keyboard-router.ts: 259/259 pas… |
| `W2-T2` | `[x]` 已验收 | Wave 2 | Build Fabric v6 touch-native resizable ScratchpadDrawer with IText, Ctrl+V… | [04-floating-calculator…](specs/04-floating-calculator-fabric-scratchpad-and-nav-avoidance.md) | `W0-T1`, `W0-T3` | src/components/exam/ScratchpadDrawer.tsx race-free IDB per-question cache & 12-tool single-row… |
| `W2-T3` | `[x]` 已验收 | Wave 2 | Integrate rounded sticky floating Answer-Card Navigator with ScratchpadDraw… | [04-floating-calculator…](specs/04-floating-calculator-fabric-scratchpad-and-nav-avoidance.md) | `W1-T1`, `W1-T3`, `W2-T1`, `W2-T2` | src/components/exam/ExamWorkbench.tsx sticky navigator + avoidance strip + legacy modal removed… |
| `W3-T1` | `[x]` 已验收 | Wave 3 | Sync 5-color Question Tags into ErrorNotebook & add anti-ghost typo-toleran… | [05-error-notebook-tag-…](specs/05-error-notebook-tag-filter-and-sync.md) | `W0-T1`, `W1-T3` | src/components/retention/ErrorNotebook.tsx + src/components/retention/QuestionTagFilterCombobox… |
| `W4-T1` | `[x]` 已验收 | Wave 4 | Add v4.8.12 unit tests, Storybook stories, Feature-UI Dictionary sync, Audi… | [06-storybook-feature-d…](specs/06-storybook-feature-dict-governance-and-release.md) | `W1-T2`, `W2-T3`, `W3-T1` | pnpm run verify:release rc=0 (259/259 passed, audit:ui 0 violations, audit:feature-map 79 entri… |
<!-- plan-tasks:end -->
