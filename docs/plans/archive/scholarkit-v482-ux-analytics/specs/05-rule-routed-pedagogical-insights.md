# Spec 05：零模型依赖的规则路由专项数据解读引擎（教育测量学 × 学习心理学）

## 1. 设计理念与理论依据
普通学生面对多维统计图（双轴图、难度阶梯、花瓣图、哑铃图、四象限、留存曲线）时，常出现“看懂了数字，但不知道这意味着自己出了什么学习问题、下一步怎么改”的**认知转化鸿沟（Data-to-Action Gap）**。

本规范设计一套 **100% 本地确定性、零 LLM 依赖、零网络延迟、双语白话（严守 C6 绝不露黑话）、支持动态切片重算**的规则路由解读引擎，融合 4 大教育科学理论：
1. **速度-准确率权衡理论（Speed-Accuracy Tradeoff, Wickelgren）**：区分「冲动快错（<0.45× 预算且失分）」「死磕卡壳（>1.5× 预算且失分）」「后程精力衰减（后 1/3 正确率较前段下降 ≥15%）」「慢热型（后段高于前段 ≥15%）」与「稳健节奏型」。
2. **项目反应理论与掌握阶梯（IRT Difficulty Cliff & Guttman Scaling）**：区分「基础漏洞（低难度 <75%）」「迁移断层（相邻难度档骤降 ≥20%，记住了定义却解不了变式题）」「压轴瓶颈（仅高难档 <65%）」与「交叉矩阵高危单元×考法组合」。
3. **元认知校准与流畅性错觉（Metacognitive Calibration · Bjork / Kruger-Dunning）**：对比笔记自评与实考结果、答题把握度与实际对错、排除法误删正解，精准识别「假熟练盲区（自评高于实考 ≥20%）」「过度怀疑改错/误排正解」「蒙对虚高」「低估自身实力（自评低于实考 ≥18%）」。
4. **提取练习与遗忘曲线理论（New Theory of Disuse · Bjork & Spaced Repetition）**：在全局学习分析中识别「考前集中突击脉冲 vs 稳健间隔学习」「复习雪球爆仓峰值」「目标留存率过低/过高（过度复习耗能）」「高频遗忘顽固干扰点（Leech）」与「学练脱节四象限」。

---

## 2. 统一规则路由引擎架构 (`src/lib/chart-insight-router.ts`)

### 2.1 标准化输出契约 (`ChartInsightResult`)
```ts
export type InsightSeverity = 'critical' | 'warning' | 'opportunity' | 'healthy' | 'info';

export interface ChartInsightAction {
  labelZh: string;
  labelEn: string;
  kind: 'filter_type' | 'filter_band' | 'filter_module' | 'filter_concept' | 'filter_over_budget' | 'filter_eliminated' | 'open_concept' | 'open_question' | 'jump_flashcards';
  payload?: string;
}

export interface ChartInsightResult {
  chartId: string;
  tierId: string;            // 命中的规则档位 ID，便于单测 100% 确定性断言
  severity: InsightSeverity;
  tagZh: string;             // 短定性徽标（4–6 字，如「迁移断层」「假熟练预警」）
  tagEn: string;
  headlineZh: string;        // 一句话核心结论（<= 28 字）
  headlineEn: string;
  diagnosisZh: string;       // 带具体知识点/题型/题号/数据差值的白话归因（1–2 句）
  diagnosisEn: string;
  actionTipZh: string;       // 基于教育心理学的具体可执行微建议（1 句）
  actionTipEn: string;
  cta?: ChartInsightAction;  // 可选的一键联动动作
}
```

### 2.2 统一视觉呈现原语 (`src/components/charts/ChartInsightBanner.tsx`)
- 严守 **C1 反套娃原则**：不使用厚重圆角卡片，采用发丝线分隔 + 左侧 2.5px 语义色条（`border-l-2`）+ 极柔和底色（`bg-surface-subtle/40`）；
- 三层 3 秒扫读结构：
  - **Row 1**：语义小图标 + `tag` 微胶囊 + `headline` 加粗白话结论 +（可选）右侧 1 键联动微按钮；
  - **Row 2**：`diagnosis` 实证数据归因（点名具体知识点/题型/题号）；
  - **Row 3**：`下一步建议：` 轻提示行（可折叠/默认紧凑展开，移动端自动换行无溢出）。

---

## 3. 全站 13 大数据图表的规则路由表（确定性优先级 + 小样本护栏）

### 3.1 考后多维诊断报告（`ExamDiagnosticWorkspace` · 6 大模块，实时响应交叉筛选）

| # | 图表模块 | 规则档位路由（按优先级从高到低） | 动态点名插槽 |
| :-: | :--- | :--- | :--- |
| **1** | **考察类型双轴图** (`assessment_type`) | ① `small_sample` (<2 题) → ② `high_time_low_score` (存在均时 >1.25× 预算且得分率 <65%) → ③ `rushed_weak_type` (最弱题型得分率 <65% 且用时 <0.75× 预算) → ④ `single_type_bottleneck` (最弱题型 <70% 且低于卷均 ≥15%) → ⑤ `balanced_strong` (全题型 ≥80%) → ⑥ `steady_room` (其余) | 最弱题型名、得分率、均耗 vs 建议秒数、差距百分点 |
| **2** | **难度阶梯与交叉矩阵** (`difficulty_matrix`) | ① `foundation_leak` (基础档 1–4 得分率 <75%) → ② `difficulty_cliff` (检测到相邻档骤降 ≥20%) → ③ `matrix_hotspot` (交叉矩阵存在样本 ≥2 且得分率 <55% 的单元/难度×考法黑洞) → ④ `challenge_ceiling` (仅高难 7–10 <65%) → ⑤ `solid_ladder` (全档 ≥80%) → ⑥ `steady_ladder` | 断崖起止档位、降幅百分点、最薄弱交叉组合（单元×考法） |
| **3** | **单元与知识点花瓣图** (`weakness_rose`) | ① `no_loss` (全卷无失分) → ② `concentrated_hotspots` (Top 2 知识点/单元贡献 ≥65% 总失分) → ③ `upstream_root_cause` (存在前置根因传导 ≥2 下游点) → ④ `dispersed_gaps` (失分分散在 ≥4 个单元且无单一 >40%) → ⑤ `mild_gaps` | Top 1–2 薄弱单元/知识点名、占总失分百分比、失分题数 |
| **4** | **自以为会 vs 实考对照** (`self_vs_exam`) | ① `degraded_no_rating` (无笔记自评，转为解读得分率 vs 用时反差) → ② `illusion_of_competence` (存在单元 `selfPct - scorePct >= 20`) → ③ `underestimated_confidence` (存在单元 `scorePct - selfPct >= 18`) → ④ `well_calibrated` (全部单元偏差 ≤15%) → ⑤ `mixed_calibration` | 偏差最大单元名、自评% vs 实考%、差值百分点 |
| **5** | **全卷逐题答题节奏** (`pacing_pulse`) | ① `small_sample` (<3 题) → ② `end_stamina_drop` (后段比前段降 ≥15% 或 `endCollapseDetected`) → ③ `time_sink_traps` (存在 ≥1 道耗时 >1.5× 预算且失分的黑洞题) → ④ `rushed_errors` (失分题平均用时 <0.55× 建议用时) → ⑤ `slow_warmup` (后段比前段高 ≥15%) → ⑥ `steady_pacing` | 具体卡壳题号（如 Q5、Q7）、耗时秒数、前/中/后三段正确率 |
| **6** | **答题把握度与过程习惯** (`habits_certainty`) | ① `eliminated_correct` (曾把正确答案划除 ≥1 题) → ② `overconfident_blindspot` (高自信失手 ≥1 题) → ③ `wrong_answer_change` (改答案后由对改错次数 > 由错改对) → ④ `lucky_guess_inflation` (蒙对占比 ≥15% 导致虚高) → ⑤ `healthy_habits` | 误排题数、高自信失手题号、由对改错次数、实考与真实掌握差值 |

### 3.2 全局学习分析中心（`AnalyticsDashboard` · 7 大核心图表）

| # | 图表模块 | 规则档位路由（按优先级） | 动态点名插槽 |
| :-: | :--- | :--- | :--- |
| **7** | **学习活跃热力图** (`activity_heatmap`) | ① `cold_start` (活跃天 <3) → ② `cram_burst` (近 30 天超过 65% 学习量集中在 ≤3 天) → ③ `streak_gap_alert` (连续中断 ≥4 天) → ④ `steady_spacing` (间隔稳定、活跃分布均匀) | 活跃天数、当前连续天数、集中度比例 |
| **8** | **未来 30 天复习负荷预测** (`forecast_30d`) | ① `near_term_overload` (未来 3 天单日峰值 ≥45 张或今日待复 ≥35 张) → ② `spike_day_ahead` (峰值日 ≥ 日均 2.2 倍) → ③ `light_capacity` (近 7 天日均 <8 张，可适度提新卡) → ④ `balanced_load` | 峰值日期、峰值张数、近 7 天总量 |
| **9** | **记忆留存曲线** (`retention_line`) | ① `estimated_cold` (无实测复习日志，仅曲线估算) → ② `retention_low` (<80%，遗忘过快需降新卡/拆难卡) → ③ `over_reviewing` (>95%，记忆很牢但复习过勤可适当调低留存目标省时) → ④ `golden_zone` (85–94% 最佳性价比区间) | 实测留存%、与目标留存率差值 |
| **10** | **记忆稳定性与硬骨头** (`stability_histogram`) | ① `leech_cluster` (存在 ≥2 张 `lapses >= 3` 的高频遗忘硬骨头卡) → ② `short_term_pileup` (稳定性 <3 天占比 ≥65%) → ③ `maturing_memory` (长时记忆 ≥14 天占比 ≥40%) → ④ `building_stage` | 顽固卡数量、最难卡片名与遗忘次数、短期占比% |
| **11** | **各单元掌握度分布** (`module_mastery`) | ① `mostly_unassessed` (未自评占比 ≥60%，提醒边读边评) → ② `bottleneck_unit` (最弱单元熟练率低于平均 ≥25%) → ③ `high_mastery` (全课熟练率 ≥80%) → ④ `steady_progress` | 最薄弱单元名与熟练率、未自评数量 |
| **12** | **历次模考趋势与认知层次** (`exam_trend_bloom`) | ① `single_attempt` (仅 1 场模考) → ② `score_regression` (最近 1 场较前场下降 ≥10%) → ③ `higher_order_gap` (应用/分析层正确率比记忆/理解层低 ≥18%) → ④ `upward_momentum` (最近 1 场提升 ≥8%) → ⑤ `plateau_steady` | 得分变化百分点、最弱认知层次名与正确率 |
| **13** | **知识点薄弱四象限** (`weakness_quadrant`) | ① `stuck_cluster` (存在「高阻力+低掌握」深水卡壳区知识点) → ② `false_mastery_hot` (存在「高自评但高错题/高遗忘」假熟练点) → ③ `unstarted_backlog` (未开始/低接触点占比 ≥50%) → ④ `solid_dominant` (稳固区占主导) | 深水区 Top 2 知识点名与阻力信号数、假熟练点名 |

---

## 4. 验收标准
- 新增纯函数测试 `tests/v29-chart-insight-router.test.ts`：覆盖全部 13 大图表 × 关键档位边界（含小样本/空数据/冷启动/极端高危/完美满分），中英双语全部输出非空且严格遵循 C6 黑话禁令（不含 `IRT/Guttman/Kruger/OLAP/FSRS/Bloom` 等面向学生的术语黑话）。
- `ExamDiagnosticWorkspace` 交叉筛选任意条件时，6 大模块的专项解读实时联动更新，绝不僵化停留在全卷数据。
- `AnalyticsDemoApp` 切换 3 套学生画像（桌面全信号冲刺 / 触屏零标注降级 / 考前高危急救）时，全部 13 处专项解读自动路由出明显不同、贴合对应画像痛点的真实解读结论。
