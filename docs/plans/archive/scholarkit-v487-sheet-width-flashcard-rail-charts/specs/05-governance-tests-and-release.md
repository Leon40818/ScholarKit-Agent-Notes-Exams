# Spec 05 · 契约与展廊字典升级、CI 护栏、v34 全覆盖回归测试与双对抗验收发布

> 对应 Wave 5（`W5-T1`, `W5-T2`, `W5-T3`）。

---

## 1. 治理文档与展廊同步（`W5-T1`）

1. **升级契约 C12 -> C12 v2（统一白底页面承载板 + Gestalt 4× 呼吸律 + 语义卡片克制法则）**：
   - 更新 `docs/component-gallery-and-business-dictionary.md`（升级至 **v2.6**）：
     - 明确 L0 浅灰背景 -> L1 统一白底 `<PageSheet>` -> L2 语义独立实体细边子卡的三层视觉模型；
     - 写入 **4× 组间距铁律**（组内 8px / 组间 32px）与 4 档可调页面宽度契约（`narrow` / `standard` / `wide` / `full`）；
     - 登记新原语：`<PageSheet>`、`<UnifiedDateTimePicker>`（清零全仓原生 `date`/`datetime-local` 与双日历图标）、`<ChartResetButton>`、4 方位单/双轨 `FlashcardRailLayoutConfig`、`htmlToEditableMarkdown` 平衡提取契约。
2. **同步功能字典与 Storybook**：
   - 更新 `docs/architecture/feature-ui-registry.json`（升级至 **v2.6.0**）与 `docs/feature-ui-dictionary.md`：登记「统一自定义日期时间选择器 `<UnifiedDateTimePicker>`」「全局 4 档显示宽度」「闪卡操作栏 4 方位与单/双轨配置」「图表标题一键重置按钮」「同卷多刷加长下拉切换」；
   - 更新 `src/storybook/StorybookApp.tsx`（升级至 **v4.8.7**）：展示 `<PageSheet>` 4 档宽度对比、净色考前倒计时与 `<UnifiedDateTimePicker>`（内置快捷预设 + `date`/`datetime` 双模）、`<ChartResetButton>` 静默/激活态与 4 方位双轨操作栏示例。

---

## 2. 自动化测试与 CI 护栏（`W5-T2`）

1. **新增 `tests/v34-v487-sheet-width-flashcard-rail-charts.test.ts`**：
   - `V34-1`：验证 `ExamUrgencyHeroPanel` 去除着色底板与「上长矩形日期选择 + 下短矩形冲刺按钮」结构、`<UnifiedDateTimePicker>` 替换全仓 11 处原生 `date`/`datetime-local`（无双图标、快捷预设内置）、`ContentWidthId` 4 档预设映射与持久化、`<PageSheet>` 在 6 大核心页接入；
   - `V34-2`：验证 `MASONRY_COLUMN_TEMPLATES` 全等宽（无不对称 `fr` 权重）、概念卡瀑布流去重不腰斩、`htmlToEditableMarkdown` 平衡提取嵌套 KaTeX 挖空与结构徽标零粘连、`ClozeStudioModal` 按卡类型显示标题且未改动系统卡保真预览；
   - `V34-3`：验证 `FlashcardRailLayoutConfig` 4 方位（`left`/`right`/`top`/`bottom`）与单/双轨（`single`/`split`）规范化与兼容降级、`DeckSettingsDialog` 零 HTML5 `draggable` 跳动空隙（Pointer 拖拽）；
   - `V34-4`：验证 `SamePaperLongitudinalPanel` 使用 `<UnifiedSelect>`、左右图表筛选冲突自解耦（绝无 0 柱死锁）与 `<ChartResetButton>` 接入全站交互图表；
   - `V34-5`：验证 10 亮 + 12 暗跨色系主题库、ACV 主题色彩计算引擎在暗紫/纯黑/暖纸/自定义种子下自动输出全部 25 个 `--flag-*`/`--hl-*`/`--sk-ann-*`/`--sk-fg-*` 令牌且 WCAG 对比度达标、同色域微调硬夹紧护栏（禁止跨色相、防黑化/白化/不可见）以及 `AppearanceDialog` 一级「标注与色标」Tab 无二跳弹窗。
2. **升级 `scripts/audit-ui-consistency.ts`**：
   - 同步核查 C12 v2 契约、禁止新增裸 `<input type="date" | "datetime-local">`（统一走 `<UnifiedDateTimePicker>`）、等宽瀑布流断言、零拖拽占位条回退与 `<ChartResetButton>` 一致性；
   - 执行 `pnpm run verify:release` 达到 0 错误、0 警告、0 违规、全量测试与 4 套构建全绿。

---

## 3. Swarm 并发协作、双对抗验收与线上重部署（`W5-T3`）

待用户确认本计划并触发执行（如使用 `/swarm`）：
- **Phase A（5 路严格文件正交并发开发）**：
  - `w1-sheet-picker`：Wave 1（`<PageSheet>` + 4× 组间距 + 倒计时净色 + 全站 `<UnifiedDateTimePicker>` 清零 11 处原生日期框 + 6 大核心页与讲义/诊断页统一改造）；
  - `w2-masonry-editor`：Wave 2（瀑布流等宽防截断 + 无损 `htmlToEditableMarkdown` + 工坊/详情/精读同源一致）；
  - `w3-rail-dnd`：Wave 3（操作栏 4 方位 × 单/双轨 + 无抖动无重影 Pointer Events 拖拽）；
  - `w4-charts-reset`：Wave 4（同卷多刷加长下拉 + 试卷分析左右联动消冲突 + 全站 `<ChartResetButton>`）；
  - `w5-theme-color`：Wave 1 (`W1-T2` 4 档显示宽度引擎) + Wave 6（10 亮 + 12 暗跨色系主题库 + 复刻 ACV 主题色彩计算引擎 + 同色域微调护栏 + `AppearanceDialog` 一级「标注与色标」Tab 与单一入口收敛）。
- **Phase B（双对抗验收）**：
  - **`challenger-qa`**：全量功能边界、互斥死锁测试、补丁无损回环、4 档宽度状态与零性能回退审验，并补全 Wave 5 CI 守卫与 v34 测试；
  - **`visual-helium`（`Gemini Helium High`）**：实机浏览器截图逐页验收（浅/深双主题、`1440px` / `768px`）：确认倒计时无彩色底板、统一白底 `<PageSheet>` + 32px 呼吸距（对标图 3/图 4）、4 档宽度切换生效、瀑布流等宽无截断、工坊与详情页视觉一致、短卡双列/横向操作栏与拖拽无重影跳动、同卷多刷下拉框与图表重置圆圈箭头全部达标。
- **Phase C（推送、线上验证与严格归档）**：
  - 严格锁定在 `D:\software\Antigravity\workspaces\scholarkit-v4.8-hotfix`（分支 `fix/v4.8-bugfix`），绝不触碰 `F:\大学课程\笔记模板` 与 `origin/main`；
  - 推送触发 GitHub Pages 部署，实测 4 个线上入口 HTTP 200，完成 `plan_ctl.py check --strict` 与 `archive`。
