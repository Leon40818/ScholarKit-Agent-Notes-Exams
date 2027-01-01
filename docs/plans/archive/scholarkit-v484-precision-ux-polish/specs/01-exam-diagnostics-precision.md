# Spec 01 · 考后诊断花瓣图防重叠、多选联合下钻、一键重置与节奏防误触

## 1. 定位根因
1. **花瓣图重叠 + 信息重复 + 标题硬截断**（`src/components/charts/OlapCharts.tsx:645–1022`）：
   - `GapFirstNightingaleRoseChart` 左列宽 `252px` 而 SVG 外围文字右探至 `~284px`，撞入右侧 4D 卡片；
   - 右侧 4D 卡片与底部 `rose-detail-strip` 重复展示同一组「名称/缺口/失分/均耗」；
   - `RoseSlice.label` 在数据映射层就被 `truncateLabel(..., 7)` 截断，致使底部空白充足仍仅显示 6 字。
2. **活跃切片条一键重置入口不显眼且存在冗余无用状态胶囊**（`src/components/exam/ExamDiagnosticWorkspace.tsx:1386–1435`）：
   - `返回全卷总览` 文案易误解为页面返回，且位于多行胶囊末尾；
   - 紧跟筛选胶囊之后的 `知识点走势：...` / `单题型细看：...` 胶囊与真实选中胶囊信息重复且不可操作，属于冗余视觉噪音。
3. **底部同屏聚焦下钻不支持多选响应**（`ExamDiagnosticWorkspace.tsx:130–160, 1580–1605`）：
   - `TOGGLE_CONCEPT` 仅在 `next.length === 1` 时切 `concept_profile`，第 2..N 选完全不更新；`TOGGLE_ASSESSMENT_TYPE` 多选时直接回退隐藏。
4. **答题节奏框选筛选易误触打开单题抽屉**（`OlapCharts.tsx:1432–1456`）：
   - `onPointerUp` 在 `hi === lo` 时直接触发 `onClickQuestion` 弹出右侧抽屉，拖选与点击意图混杂。

## 2. 修复方案
- **W1-T1（花瓣图防撞字 + 去重合并 + 全名展示）**：
  - `RoseSlice` 拆分 `shortLabel`（SVG 外圈刻度用）与 `fullLabel`（完整知识点/单元名称）；
  - 移除右侧挤压 SVG 的独立小卡片，将花瓣图居中舒展（扩展 `viewBox` 左右余量确保 10 瓣外围标签零截断零撞框），并在下方升级一体化紧凑详情条（`rose-detail-strip`）：左侧 `flex-1 min-w-0` 完整展示 `fullLabel` + 得分徽章，右侧紧凑呈现 4 项关键数（缺口 / 失分题 / 均耗 / 笔记自评）与「联动聚焦」/「展开看知识点」直达动作，彻底零重叠、零重复、与左栏 `.sk-diag-subgrid` 严格齐平。
- **W1-T2（一键重置置顶 + 删除冗余状态胶囊 + 多选知识点/题型联合对比下钻）**：
  - `workspace-sticky-scope-bar`：将带 `RotateCcw` 线性图标的「一键重置全部 (`N`)」按钮固定置于首行最右端（`self-start shrink-0`）；**直接彻底删除**冗余的 `知识点走势：...` 与 `单题型细看：...` 胶囊；超过 4 个切片胶囊时提供单行/折叠展开（`+N 项`）避免遮屏；
  - `exam-layer2-focus-dock` 升级为双态下钻：
    - 多选知识点（`conceptIds.length >= 2`）展示 **`MultiConceptComparisonDock`**（已选知识点按失分缺口排序的横向对比条 + 各自得分/失分/均耗/待复闪卡 + 点击任一知识点即刻切换下方历次走势或直开原卡）；
    - 多选题型（`assessmentTypes.length >= 2`）展示 **`MultiTypeComparisonDock`**（所选题型耗时与得分对比 + 对应题目快速定位），不再静默消失或僵死在第一项。
- **W1-T3（答题节奏框选/点击意图解耦防误触）**：
  - `PacingPulseChart` SVG 仅处理像素位移 `>= 6px` 的拖拽框选筛选，单击柱子改为锁定/高亮该题的下方状态条（零抽屉弹出），状态条内提供显式 `查看 Q# 原题 ↗` 按钮（及双击柱子快捷打开）进入单题抽屉。
