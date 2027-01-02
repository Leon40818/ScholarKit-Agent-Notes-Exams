# Spec 11 · 阶段开发验收手册、自动化治理审计脚本与 CI 门禁流水线

> **归属阶段**：Phase B · Wave 9（任务 `G4`）  
> **目标**：把本次 16 项修复 + 组件展廊 + 双向功能字典沉淀为**可机读、可自动拦截、低维护成本**的工程质量护城河，彻底杜绝未来迭代中的组件样式分叉、重复入口、死链与回归。

---

## 1. 阶段开发与变更验收手册（`docs/development-acceptance-handbook.md`）

编制面向人类开发者与 AI Agent 的严格工程手册，划分为 4 个强制阶段：

1. **阶段 0 · 需求与设计准入（改前 3 查）**：
   - 查 `docs/component-gallery-and-business-dictionary.md`（Part A C1–C10 宪章 + Part B 共享原语清单）；
   - 查 `docs/feature-ui-dictionary.md`（确认改动波及的全部兄弟页面与状态真相源）；
   - 查控件选型决策树：**互斥 2–4 态模式 → `<SegmentedControl>`；页面/弹窗多视图页签 → `<UnderlineTabs>`；布尔开关 → 固定宽度 Toggle / `<LinearSwitch>`（严禁点击变身或增删兄弟按钮）；工作台多维筛选 → `<InlineCollapsibleFilterBar>`；窄侧栏/长列表筛选 → `<UnifiedFilterPopover>`；页面说明 → 标题旁 `<PageInfoButton>`；单题/单卡查验 → `<ContextDrawer>` 不离场**。
2. **阶段 1 · 开发实现规范**：
   - 严禁手写野生 `role="tablist"`、野生 `bg-surface-subtle p-0.5` 滑块、弹窗内圆角 `<fieldset>` 套盒、重复 `<Palette>` 入口、裸写 `Digit0..9`/`KeyF` 监听、裸 Emoji 替代线性图标、静态 `data:` URI；
   - 凡新增页面/按钮/设置项/快捷键，必须同步更新 `feature-ui-registry.json` 与 Storybook 展示用例。
3. **阶段 2 · 强制发布验收 Checklist（逐项勾选留痕）**：
   - **A. 功能与数据完整性**：核心路径、撤销/回退、边界空态、Dexie/`localStorage`/隐私模式/JSON 导出/本地挂载一致性；
   - **B. 跨页 UI/UX 一致性**：顶栏/筛选/弹窗/按钮/色标与 Storybook 基线对齐，零布局跳动、零截断、零重叠；
   - **C. 三端响应式 & 无障碍**：Desktop (1440px) / Tablet (1024px) / Mobile (390px)、键盘 `Tab`/`Esc` LIFO/方向键、浅深双主题 WCAG 对比度；
   - **D. 安全与离线构建**：7 槽 Vault 禁明文、零外链 `portable.html`、零内联脚本 CSP 边缘 `/demo.html`。
4. **阶段 3 · 版本归档与回流规程**：
   - 计划按 `plan_ctl.py check --strict` 全绿后归档；面向个人模板仓同步补丁的校验步骤。

---

## 2. 自动化审计脚本、治理门禁测试与一键命令

### 2.1 新增自动化审计脚本
1. **`scripts/audit-ui-consistency.ts`**（UI 样式与契约静态巡检，违规直接以非 0 退出码阻断）：
   - 拦截非白名单的野生 `bg-surface-subtle p-0.5`（杜绝假滑块与重复造轮子）；
   - 拦截非白名单的 `<fieldset className="...rounded-...border...">`（杜绝圆角套盒回潮）；
   - 拦截任何弹窗头部 `sm:px-*` 覆写 `pr-12` 的关闭按钮重叠陷阱；
   - 拦截 `.sk-cloze-dismiss-btn` 悬停删除回潮、`💬` 气泡 Emoji 回潮、手写无 `role="tablist"` 灰底药丸 Tab 回潮；
   - 拦截同组件/同弹窗内出现多个 `openColorLegendEditor` 同屏并发入口（维护精确白名单）；
   - 校验全站主页面 `<PageInfoButton>` 覆盖率与零硬编码遗留「牌组设置 / Deck Options」。
2. **`scripts/audit-feature-ui-map.ts`**（功能 ↔ UI 双向覆盖与死链守卫）：
   - 校验 `docs/architecture/feature-ui-registry.json` Schema 合法、引用的源码文件与 `data-testid` 100% 真实存在（零过时文档漂移！）；
   - 校验 `src/components/` 所有导出组件均已被引用或登记在白名单（零未挂载孤儿组件）；
   - 校验 `src/lib/shortcuts.ts` 注册的全部动作与 `FsrsDeckSettings` 字段均在功能字典中有明确登记（零未登记隐藏功能）；
   - 校验 `src/styles/tokens.css` 自定义 `.sk-*` 类名与源码使用的一致性（零废弃 CSS 死类）。

### 2.2 强化自动化回归测试套件
- **`tests/v26-component-governance.test.ts`**：升级纳入新契约（`DeckSettingsDialog` `<UnderlineTabs>`、`CollectionsView` & `ConceptGraph` & `ErrorNotebook` C10 载体 B、`CommandPalette` 折叠 `<FilterSection>`、顶栏零跳动挖空开关、`<PageInfoButton>` 全站覆盖）。
- **`tests/v28-v481-hotfix-regression.test.ts`**：针对全部 16 项修复 + 全站同类问题编写端到端逻辑与 DOM/CSS 守卫单测（涵盖旧 `note` 迁移防双重计数、三组独立关系条超 2 行折叠、图 3 纯 CSS 气泡零 Emoji、1 字符划词删挖空与点击切换、自适应遮挡提示零截断、闪卡工坊 Undo/Redo、单题抽屉双向回溯栈、历史报告按钮存在性、沉浸横版闪卡左右滑与 5 步撤回、`quickNextRating` 持久化、搜索中心快捷动作置顶可搜、顶栏黄金顺序、图谱近邻禁空白误退、左右侧栏调宽与目录按小节折叠）。

### 2.3 `package.json` 统一脚本入口
```json
{
  "dev:storybook": "tsx packages/compiler/index.ts build && vite --open /storybook.html",
  "build:storybook": "tsx packages/compiler/index.ts build && vite build --config vite.storybook.config.ts",
  "audit:ui": "tsx scripts/audit-ui-consistency.ts",
  "audit:feature-map": "tsx scripts/audit-feature-ui-map.ts",
  "verify:governance": "pnpm run audit:ui && pnpm run audit:feature-map && node --import tsx --test tests/v26-component-governance.test.ts",
  "verify:release": "pnpm run check && pnpm run compile && pnpm run typecheck && pnpm run verify:governance && pnpm test && pnpm run build && pnpm run build:demo && pnpm run build:storybook"
}
```

---

## 3. 嵌入式 GitHub Actions CI 流水线（`.github/workflows/ci.yml`）
在现有 `verify` Job 中无缝增加 4 道自动门禁步骤（零外部付费服务，全程快速跑通）：
1. **UI 一致性与设计契约审计**：`pnpm run audit:ui`
2. **功能 ↔ UI 双向映射与孤儿检查**：`pnpm run audit:feature-map`
3. **Storybook 展廊构建验证**：`pnpm run build:storybook`
4. **Demo 边缘（零内联脚本 CSP）与离线双构建验证**：`pnpm run build:demo`

与现有 `check`、`compile`、`typecheck`、`test`、`build`（Studio + Portable）及 Python 技能测试串联，任何一次未来 PR 只要违反组件一致性、引入重复入口、遗漏功能字典登记或破坏构建，CI 立即精准报错阻断！

---

## 4. 验收检查项
- [ ] `docs/development-acceptance-handbook.md` 完成并路由至 `README.md`。
- [ ] `pnpm run audit:ui` 与 `pnpm run audit:feature-map` 全部 0 违规通过（并在单测中验证负样本可被准确拦截）。
- [ ] `pnpm run verify:release` 全量一次性全绿（`check` + `compile` + `typecheck` + `verify:governance` + 全量 `test` + `build:studio` + `build:portable` + `build:demo` + `build:storybook`）。
- [ ] `.github/workflows/ci.yml` 已嵌入全部自动化治理与构建门禁步骤且 YAML 语法有效。
