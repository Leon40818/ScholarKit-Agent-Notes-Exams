# ScholarKit 阶段开发与变更验收手册（Development & Acceptance Handbook）

> **适用对象**：所有人类开发者与 AI Coding Agent  
> **生效范围**：ScholarKit 前端 UI、状态引擎、双构建产物、Storybook 与 CI 流水线  
> **核心理念**：通过「改前 3 查 → 控件决策树 → 自动化治理审计 → 发布 Checklist → CI 硬门禁」，将跨页组件一致性与零死链维护成本降至最低。

---

## 阶段 0 · 需求与设计准入（改前 3 查）

在编写任何一行新页面、弹窗、按钮或设置项代码之前，**必须**先完成以下 3 项核查：

1. **查全局宪章与共享原语**：阅读 [docs/component-gallery-and-business-dictionary.md](component-gallery-and-business-dictionary.md)（Part A `C1–C10` 宪章 + Part B 共享原语清单），禁止重复造轮子。
2. **查双向功能字典与波及面**：阅读 [docs/feature-ui-dictionary.md](feature-ui-dictionary.md) 与 [docs/architecture/feature-ui-registry.json](architecture/feature-ui-registry.json)，确认当前改动影响的所有兄弟页面、存储真相源与抽屉回溯入口。
3. **打开原生 Storybook 并排对齐**：运行 `pnpm run dev:storybook`（`/storybook.html`），在「**9 大页面骨架并排对齐**」Tab 中对照同类型旧页面，确认新页面的页头位置、筛选载体、切换控件与分页规范完全一致。

### 强制控件选型决策树（严禁随意混用）

| 交互场景 | 唯一强制选型 | 严禁的错误做法 |
| :--- | :--- | :--- |
| **2–4 项互斥模式 / 视图切换**（必选且仅选 1 项） | `<SegmentedControl>`（控制 `tabpanel` 时传 `role="tablist"`） | 严禁手写 `bg-surface-subtle p-0.5` 野生滑块 |
| **弹窗 / 页面多视图页签切换**（整块内容替换） | `<UnderlineTabs>` | 严禁手写灰底药丸胶囊 Tab 或裸 `role="tablist"` |
| **独立布尔开关**（如全页挖空、隐藏低优） | 定宽零位移 Toggle Button 或 `<LinearSwitch>` | 严禁点击后变形为滑块或动态插删兄弟按钮造成顶栏跳动 |
| **全页工作台多维筛选**（闪卡/收藏/错题/图谱） | C10 载体 B `<InlineCollapsibleFilterBar>` + `<FilterSection>` + `<FilterCheckbox>` | 严禁弹出遮挡内容的浮动大浮层、严禁同页双搜索/双重置 |
| **顶栏或窄侧栏多维筛选**（讲义顶栏/批注抽屉） | C10 载体 A `<UnifiedFilterTrigger>` + `<UnifiedFilterPopover>` | 严禁在筛选按钮外包 `bg-surface-subtle p-0.5` 双层套壳 |
| **1–5 分语义彩色熟练度评分**（再点清空） | `<MasteryRatingStrip>` | 严禁在各页面复制粘贴评分按钮循环 |
| **页面 / 复杂弹窗功能说明** | 紧贴 `h1` 或弹窗标题右侧挂载 `<PageInfoButton>` | 严禁将「使用说明」按钮混入功能操作栏中间 |
| **单题 / 单概念深入查验** | `openQuestionDrawer` / `openConceptDrawer`（`ContextDrawer` 不离场） | 严禁直接整页跳转打断讲义阅读或丢失考后诊断报告 |
| **弹窗分组区块** | `<FilterSection>` 或顶部 `border-t border-border/70` 发丝线 | 严禁圆角卡片套圆角 `<fieldset>` 或嵌套灰底圆角框 |
| **弹窗关闭按钮 `×` 避让** | `.sk-modal-header` 或显式 `pr-12` | 严禁在同元素写 `sm:px-5` 覆写 `pr-12` 导致标题/徽标与 `×` 重叠 |

---

## 阶段 1 · 开发实现红线

1. **零静态违规**：
   - 严禁出现 `.sk-cloze-dismiss-btn` 悬停小 `×` 回潮（删除挖空统一走划词 1 字符菜单）；
   - 严禁使用裸 Emoji（如 `💬`）替代纯 CSS/Lucide 图标，严禁在静态 `tokens.css` 写入 `data:image/svg+xml`；
   - 严禁在同屏/同弹窗内放置超过 1 个 `<Palette>` 色标说明入口；
   - 严禁绕过 `src/lib/shortcuts.ts` 私写 `Digit0..9` / `KeyF` 监听（仅 `FlagPickerPopover` 模态打开态豁免）；
   - 严禁在面向学生的 UI 中出现「牌组设置 / Deck Options」或开发/数仓/考培黑话。
2. **同步登记义务**：
   - 凡新增页面、核心按钮、快捷键或设置字段，必须在同一个 PR 中更新 `docs/architecture/feature-ui-registry.json` 与 `src/storybook/StorybookApp.tsx`，否则 `pnpm run audit:feature-map` 将直接报错阻断。

---

## 阶段 2 · 强制发布验收 Checklist

每次合并或发布前，须按以下 4 组逐项核验并通过 `pnpm run verify:release`：

### A. 功能与数据完整性
- [ ] 核心交互、撤销/回退（如闪卡工坊 Undo/Redo、闪卡 5 步清空评分回退、图谱近邻防误退）全部实测正常。
- [ ] 空态、单条态、超长文本态（如挖空超长提示自适应伸展零截断）均无溢出或 `0/0` 假数据。
- [ ] Dexie、`localStorage`、隐私模式、JSON 导入导出与本地文件挂载快照无损兼容，且 7 槽 AI 密钥永久剥离。

### B. 跨页 UI/UX 一致性
- [ ] `pnpm run audit:ui` 通过（0 野生滑块、0 圆角 `<fieldset>` 套盒、0 关闭钮重叠、0 重复色标入口、8 处 `<PageInfoButton>` 齐全）。
- [ ] `pnpm run audit:feature-map` 通过（`feature-ui-registry.json` 100% 匹配真实源码与 `data-testid`，0 未处置正反向孤儿，0 空 `onClick` 假按钮）。
- [ ] `pnpm run build:storybook` 构建通过，且在 Storybook 并排对照器中确认跨页风格统一。

### C. 三端响应式与无障碍
- [ ] Desktop (1440px)、Tablet (1024px)、Mobile (390px) 无横向溢出；桌面侧栏拖拽调宽恒定保证主阅读区 `>= 520px`。
- [ ] 浅色与深色（`:root.dark`）及 13 套主题预设均满足 WCAG AA 对比度；`Tab`、`Esc`（LIFO 弹层栈）、方向键与 `role="separator"` 键盘可达。

### D. 构建与安全门禁
- [ ] `pnpm run verify:release` 一键全绿：
  - `pnpm run check`（课程/考卷 Schema 与链接 0 警告）
  - `pnpm run compile`（编译产物同步）
  - `pnpm run typecheck`（TypeScript 7 严格 0 错误）
  - `pnpm run verify:governance`（`audit:ui` + `audit:feature-map` + `v26` 治理单测全绿）
  - `pnpm test`（全量单元测试含 `v28` 回归全绿）
  - `pnpm run build`（Studio + Portable 零 CDN 单文件构建全绿）
  - `pnpm run build:demo`（边缘零内联脚本 CSP `/demo.html` + 离线演示包全绿）
  - `pnpm run build:storybook`（交互式 Storybook 构建全绿）

---

## 阶段 3 · 计划归档与模板回流规程

1. 多阶段计划位于 `docs/plans/active/<plan-id>/`，全部检查项验证完毕后执行 `plan_ctl.py check --strict` 确认零漂移。
2. 将已完成计划完整归档至 `docs/plans/archive/<plan-id>/`（只读留存），禁止在无验证证据时手改 `TASKS.json` 勾选状态。
3. 从隔离热修工作树向主开发分支合并或 Cherry-Pick 前，须先在目标分支复跑 `pnpm run verify:release` 确保零回归。
