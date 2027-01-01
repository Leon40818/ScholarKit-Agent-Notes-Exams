# Spec 01：学习分析页双栏空间均衡、浮点精度误差根治与容量线联动

## 1. 问题定位（对应反馈图一、图二、图三）
1. **图三 IEEE 754 浮点精度误差泄漏**：
   - `src/lib/chart-insight-router.ts` 第 630 行 `const diff = retentionDisplayPct - targetRetentionPct;` 在 `70.8 - 90` 时产出 `-19.200000000000003`，直接拼接模板字符串导致线上展示 `低于 90% 目标 19.200000000000003%`。
2. **图一隐藏联动 Bug（日容量线数值与下方解读不一致）**：
   - `StackedForecastBarSvg`（`src/components/charts/SvgCharts.tsx:857`）内部默认 `capacity = 20`，但 `AnalyticsDashboard.tsx:766` 调用 `routeForecast30dInsight(analytics.forecast30d, analytics.peakDay)` 使用了默认 `dailyCapacity = 25`，造成图一右上角选着「日容量线 20 张」而下方解读却写着「每日容量线（25 张）」。
3. **图一 & 图二底部大面积死白**：
   - `AnalyticsDashboard.tsx` 2 列网格（`xl:grid-cols-2`）默认 `items-stretch`：
     - 第 1 排：`未来 30 天到期复习负荷预测`（单张 180px SVG + 解读 + 图例）与右侧 `真实记忆留存率与预计记住概率`（折线图 + 5 柱估算可提取度 + 解读 + 图例）并排，左侧被硬拉高 ~180px；
     - 第 2 排：`各章节掌握度分布`（3 章进度条）与左侧 `记忆牢固度分布与常忘卡片`（直方图 + 6–10 行可翻页顽固卡列表）并排，右侧底部被拉出 ~190px 空白；
   - `ChartCardShell` 当前未做 `footer` 吸底及 CSS Subgrid 行轨同步，导致同排两卡的图表、解读与底栏参差不齐且下方空洞。

---

## 2. 架构与视觉重构方案

### 2.1 全仓零浮点精度误差守卫
- 在 `src/lib/chart-insight-router.ts` 新增纯函数 `formatCleanDecimal(n: number, maxDecimals = 1): string`（通过 `Number(n.toFixed(maxDecimals))` 消除二进制浮点尾数，如 `19.200000000000003 -> "19.2"`, `15.0 -> "15"`）。
- 统一包裹 `chart-insight-router.ts` 中全部差值、百分比与倍数计算（`diff`, `gap`, `delta`, `staminaDrop`, `peakDay.totalDue / avg30` 等），同步复核 `learning-analytics.ts` 与 `exam-diagnostics.ts`。
- 在 `tests/v30-v483-layout-flashcard-governance.test.ts` 中对全部 13 图表路由输出施加正则断言 `!/\d+\.\d{3,}/`，永久杜绝精度误差回潮。

### 2.2 日容量线受控同步
- 将 `forecastCapacity` 状态提升至 `AnalyticsDashboard.tsx`（默认 `20`），双向透传给 `StackedForecastBarSvg`（`capacity` + `onCapacityChange`）与 `routeForecast30dInsight(analytics.forecast30d, analytics.peakDay, forecastCapacity)`，确保切换 `15/20/35/50` 时图例虚线与下方规则解读实时一致。

### 2.3 CSS Subgrid 行级分区 + 高信噪比补齐（根治图一、图二留白）
- **外壳架构升级（`ChartCardShell`）**：
  - 支持 `grid-rows-[auto_1fr_auto_auto]` / Flex 吸底双保障：Header（标题+按钮）→ Main Visual Body（`flex-1 flex flex-col justify-between`）→ Insight Banner（解读区）→ Footer Legend（`mt-auto` 紧贴底边发丝线），保证同排两卡无论高度如何，图例区与解读区始终视觉齐平、绝不悬空留白。
- **图一（`StackedForecastBarSvg`）高价值微数据带**：
  - 在 30 天柱图下方新增 **「未来 4 周压力拆分条」（`grid-cols-2 sm:grid-cols-4` 发丝线微指标）**：展示 `第 1 周 (D1–7)` / `第 2 周 (D8–14)` / `第 3 周 (D15–21)` / `第 4 周 (D22–30)` 各自待复总量、日均张数与超容量天数标记（高对比 `--sk-chart-*` 语义色），将单日波动转化为学生真正能用来做周计划的实用信息，同时使高度与右侧留存率双子图自然匹配。
- **图二（`ModuleMasteryBarSvg`）高价值微数据带**：
  - 在各章节 100% 堆叠进度条下方新增 **「全课掌握状态漏斗（4 格发丝线）」**（已评覆盖率 / 熟练 4–5 分 / 待打磨 1–3 分 / 未评估数量）+ 当存在待打磨章节时提供最弱章节的 Top 3 优先点击直达知识点微条（从 `quadrantPoints` 或章节数据派生，点击直开右侧知识卡抽屉），在章节数较少（如 3 章）时既彻底填平空白，又大幅提升动作可达性。

---

## 3. 验收标准
- 图三解读文案精确输出 `低于 90% 目标 19.2%`，全仓单测零 `>=3` 位小数浮点长尾。
- 图一右上角切换 `15/20/35/50 张` 容量线时，下方解读中的容量数字与预警档位同步实时变化。
- 1440px 桌面端学习分析页 3 排共 6 张双栏卡片，每排左右两卡顶部/底部与底栏图例完全对齐，底部空白消除。
