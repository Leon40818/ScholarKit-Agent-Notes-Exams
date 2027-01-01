# Spec 05 · CI 守卫升级、组件展廊/功能字典/Storybook 同步与发布验收

## 1. 静态 CI 守卫升级（`scripts/audit-ui-consistency.ts`）
1. **升级 Rule 13（全量拦截 `<UnifiedSelect>` 外部游离图标）**：
   - 将原有仅检测 `<ArrowUpDown>` 泛化为检测 `<UnifiedSelect>` 前紧邻的任意 Lucide 图标（如 `<Calendar`, `<ArrowUpDown`, `<Filter`, `<Tag`, `<Layers`, `<SlidersHorizontal`），统一要求使用 `leadingIcon` 内嵌；
2. **新增 Rule 17（v4.8.6 C11/C12 防回退守卫）**：
   - 校验 `SegmentedControl` 包含物理滑动指示块（`translate3d`）与对称 `top-[3px] bottom-[3px]`；
   - 校验 `FlashcardSession` 沉浸筛选弹窗扣除 `--sk-left-sidebar-offset`（严禁裸 `fixed inset-0` 视觉偏左）；
   - 校验 `VerticalFeedStage` 不再锁定卡内滚框（使用 `scrollMode="flow"`）且撤回按钮不再使用方形 `rounded-2xl` 容器。

## 2. 文档、展廊与 Storybook 同步
- `docs/component-gallery-and-business-dictionary.md` 升级至 **v2.5（v4.8.6）**：正式写入 **Contract C12（画布原生层级与去卡片堆叠契约）**、物理滑块 `<SegmentedControl>`、`<InteractiveChartLegendItem>`、`<StudyFocusTimerBadge>`、`<SupportiveExitDialog>` 与双模学习计划面板；
- `docs/architecture/feature-ui-registry.json`（v2.5.0）与 `docs/feature-ui-dictionary.md` 补全全部新增交互与 `data-testid` 映射；
- `src/storybook/StorybookApp.tsx` 升级至 `v4.8.6` 并增设交互展台（物理滑块体验、交互式图表图例多选+微放缩、专注计时器微标、温暖退出确认弹窗与去卡片堆叠对比）。

## 3. 全覆盖回归测试与线上发布验收
- 新增 `tests/v33-v486-holistic-ux-analytics-planner.test.ts`，覆盖：
  - `V33-1`：物理滑块源码与对称定位、3 处游离 `<Calendar>` 内嵌、总览熟练度/旗帜分行与 `h-8` 等高、收藏夹去卡片堆叠去重及升级后的 `audit:ui` Rule 13 负向拦截；
  - `V33-2`：闪卡沉浸流式滚动（`scrollMode="flow"` + 底部粘性评分栏 + 右侧栏 `sticky`）、圆形撤回按钮同构、沉浸筛选扣除 `--sk-left-sidebar-offset` 居中、详情页 `entrySource` 双源独立折叠状态；
  - `V33-3`：答题节奏「自定义」胶囊与无冗余「仅看超时题」、交互图例多选逻辑、`buildSamePaperLongitudinalSeries` / `buildCrossExamTypeDrift` / `buildConceptPenetrationMatrix` 纯引擎实测（含 AI301 5 场真实演示数据校验）；
  - `V33-4`：`buildDeterministicStudyPlan` 4 阶段路由与动作锚点解析、`StudyFocusClock` 抗挂机（场景超时暂停、尾段回扣、休眠跳变截断、后台停表、防误杀阅读思考）、`<SupportiveExitDialog>` 零进度免打扰与有进度温情文案路由。
- 执行全量 `pnpm run verify:release`（`check` + `compile` + `typecheck` + `verify:governance` + 全仓测试 + 4 端生产构建）全部 exit 0；
- 提交推送至 `origin/fix/v4.8-bugfix`，触发 `gh workflow run pages.yml --ref fix/v4.8-bugfix` 并实测 4 个线上入口 HTTP 200，归档计划并核实 `origin/main` 与 `F:\大学课程\笔记模板` 零触碰。
