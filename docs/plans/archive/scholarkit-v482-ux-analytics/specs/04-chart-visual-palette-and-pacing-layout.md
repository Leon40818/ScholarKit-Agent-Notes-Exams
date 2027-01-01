# Spec 04：图表可视化配色美学升级与「答题节奏」卡片空间平衡重构

## 1. 问题根因定位

### 1.1 泥棕色/土褐色图表配色根因（图 5 & 图 6）
- `src/styles/tokens.css:63` 定义 `--sem-warn: oklch(0.56 0.155 72);`，`src/lib/appearance.ts` 5 套浅色主题预设的 `semWarn` 为 `#A86A10 / #A86E14 / #9E7316 / #9C650D / #967200`。
- 上述低明度琥珀褐原本是为了满足 **正文文本 WCAG AA ≥ 4.5:1** 对比度，但 `src/components/charts/chart-primitives.ts` 将其直接绑定为 `CHART_COLORS.warn = var(--color-sem-warn)`，大面积用于：
  - 答题节奏柱状图失分柱 & 平均建议时间虚线（图 5）；
  - 难度阶梯 60–79% 水平进度条（图 6 左）；
  - 薄弱花瓣图 60–79% 扇区大面积填充（图 6 右）；
  - 交叉矩阵热力格、预测堆叠图与留存折线等。
- 结果在清爽的纸墨蓝白界面上显得浑浊发脏，破坏整体视觉高级感。

### 1.2 「全卷逐题答题节奏」下方大块留白（图 5）
- `ExamDiagnosticWorkspace.tsx` Zone 3 采用 2 列 Grid（`1.35fr : 1fr`）：右侧「考后 3 步提分行动清单」包含前置根因 + Step 1 闪卡多选 + Step 2 Top3 知识卡 + Step 3 跨卷专项，高度通常达 `480–560px`；左侧 `PacingPulseChart` 仅包含 196px SVG + 1 行 34px 提示条，总高仅 ~290px，下方硬生生露出 `~220px` 空白。

---

## 2. 视觉与布局重构设计

### 2.1 双层数据可视化色板 Token（Graphic Fill vs Text Ink）
在 `src/styles/tokens.css` 顶层（`:root` 与 `:root.dark`）新增专用于数据可视化的语义图表令牌，并让主系列自动响应 13 套主题预设的 `--primary`：

| Token | 浅色模式值 | 深色模式值 | 职责 |
| :--- | :--- | :--- | :--- |
| `--sk-chart-primary` | `var(--primary)` | `var(--primary)` | 趋势折线、选中态、品牌主轴（自动适配 13 套主题） |
| `--sk-chart-primary-soft` | `color-mix(in srgb, var(--primary) 15%, transparent)` | `color-mix(in srgb, var(--primary) 24%, transparent)` | 主色柔和柱底 / 框选高亮带 |
| `--sk-chart-ok` | `#10B981`（清透翠绿） | `#34D399` | 达标/正确柱条、进度条、花瓣扇区 |
| `--sk-chart-ok-soft` | `rgba(16, 185, 129, 0.14)` | `rgba(52, 211, 153, 0.18)` | 达标柔和底色 |
| `--sk-chart-ok-ink` | `#047857` | `#6EE7B7` | 达标百分比数字（保证文本 ≥4.5:1） |
| `--sk-chart-warn` | `#F59E0B`（明澄琥珀金） | `#FBBF24` | 关注/中等/预警柱条、进度条、花瓣扇区、预算参考线（彻底消除泥棕色！） |
| `--sk-chart-warn-soft` | `rgba(245, 158, 11, 0.16)` | `rgba(251, 191, 36, 0.20)` | 关注区间清透暖金底色 |
| `--sk-chart-warn-ink` | `#B45309` | `#FDE68A` | 预警百分比数字（纯净深琥珀、清晰锐利） |
| `--sk-chart-core` | `#F43F5E`（清润珊瑚红） | `#FB7185` | 薄弱/超时卡壳/高危柱条与告警标记 |
| `--sk-chart-core-soft` | `rgba(244, 63, 94, 0.14)` | `rgba(251, 113, 133, 0.18)` | 薄弱柔和底色 |
| `--sk-chart-core-ink` | `#BE123C` | `#FDA4AF` | 薄弱百分比数字 |
| `--sk-chart-accent` | `#0EA5E9`（晴空天青） | `#38BDF8` | 多系列次级对比色（如移动均线/辅助系列） |

- 在 `src/components/charts/chart-primitives.ts` 中将 `CHART_COLORS` 映射至上述 `--sk-chart-*` 令牌，拆分：
  - `scorePctFillColor(pct)`：用于进度条、柱子、圆点、花瓣扇区填充；
  - `scorePctInkColor(pct)`：用于文字百分比标签与热力格文字；
  - 保留 `scorePctColor` 作为向后兼容导出指向 `scorePctInkColor`（或明确语义区分）。
- 同步排查并升级 `OlapCharts.tsx`（含 `GapFirstNightingaleRoseChart` 花瓣扇区描边与填充透明度调优：`fillOpacity` 由呆板实色优化为 `0.78` 悬停 `0.95` + 清晰细描边，呈现精致透亮感）和 `SvgCharts.tsx` 中所有图表色彩引用。
- 同步检查 `src/lib/appearance.ts` 中 5 套浅色主题预设的 `semWarnSoft`（改为更清透干净的暖金淡底如 `#FFFBEB` / `#FEF9E7`，不发灰发褐），且保证原有 13 套主题 WCAG AA ≥ 4.5:1 单元测试 100% 通过！

### 2.2 「全卷逐题答题节奏」下方新增数据洞察区（根治 220px 留白）
在 `PacingPulseChart` 底部（与 Hover 提示条衔接）新增两块克制且高信噪比的区域，实现 Zone 3 左右列高度自然对称：
1. **4 格节奏微指标条（`grid-cols-2 sm:grid-cols-4` 发丝线网格，零圆角卡片套娃）**：
   - **均题用时 vs 预算**：展示 `均 100s / 预算 120s` 及差值比率（如 `-17% 充裕` 或 `+28% 偏紧`）；
   - **超时卡壳峰值**：列出超时最重的 Top 2 题号按钮（如 `Q7 · 172s`、`Q5 · 145s`），**点击直接打开右侧单题抽屉复盘**！
   - **三段耐力曲线**：展示 `前 67% → 中 67% → 后 100%` + 耐力定性微标（`稳健` / `慢热渐佳` / `后程滑坡`）；
   - **低效耗损题（Time Sink）**：统计耗时 >1.5× 建议时间且最终失分的题数与浪费时间总计，点击一键过滤。
2. **「答题节奏专项诊断卡」**：接入 Spec 05 的 `<ChartInsightBanner>`，自动输出节奏定性 + 具体题号归因 + 下场考场时间分配微动作建议。
- 同步检查 `TypeTimingDrilldownChart` 与 `ConceptLongitudinalChart` 在 Zone 3 左侧展开时的底部填充，同样挂载对应 `<ChartInsightBanner>`，保证所有状态均无空洞留白。

---

## 3. 验收标准
- 浅色 5 套主题 + 深色 8 套主题下，柱状图、难度阶梯、花瓣图、预测图、热力格完全告别泥棕色，呈现清透现代数据美学；主题切换时主曲线与高光带随 `--primary` 实时适配。
- `tests/v22` / `appearance.test.ts` 13 套主题 WCAG AA ≥ 4.5:1 校验全部通过。
- `ExamDiagnosticWorkspace` Zone 3 左右两列高度基本对齐，答题节奏下方留白消除，超时峰值题号可点击在右侧抽屉打开原题。
