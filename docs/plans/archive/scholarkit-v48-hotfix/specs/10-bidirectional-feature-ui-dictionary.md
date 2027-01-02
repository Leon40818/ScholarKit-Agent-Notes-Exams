# Spec 10 · 原子级双向功能字典重构与正反向死链/孤儿全量审计

> **归属阶段**：Phase B · Wave 8（任务 `G3`）  
> **前置条件**：Wave 7（`G1`、`G2`）完成全站组件拆解与一致性收敛后执行。

---

## 1. 按页面原子级功能字典重构（Feature ↔ UI Complete Registry）

### 1.1 双产物结构（机读 JSON + 人读 Markdown，100% 同步防腐烂）
- **机读真相源**：`docs/architecture/feature-ui-registry.json`（由自动化校验脚本校验完整度，可被 CI 直接断言）
- **人读权威字典**：`docs/feature-ui-dictionary.md` + 更新 `docs/component-gallery-and-business-dictionary.md` 升级至 **`v2.0`**（严格保留 v1.4–v1.7 历史日志）

### 1.2 原子级拆解颗粒度（按页面逐页全覆盖）
针对全部 **9 大页面 + 全局外壳（顶栏/左右侧栏/抽屉/命令面板）+ 14 个弹窗/抽屉**，逐项登记 6 维字段：

| 字段 | 拆解粒度要求 |
| :--- | :--- |
| **页面 / 模块归属** | 精确到 route view、Tab、弹窗或抽屉上下文 |
| **UI 交互入口（原子级）** | 小到页面内**每一个按钮、每一个开关/滑块/输入框/下拉框、每一个点击区域、每一个快捷键、每一个手势**（含 `data-testid` / 组件路径 / 复用原语名） |
| **用户可执行操作** | 简明白话描述用户点击/拖拽/按键后的精确预期交互 |
| **绑定引擎与状态真相源** | 对应的 `StudyContext` / `engine/*` / `lib/*` 方法名、Dexie 表或 `localStorage` 键、快照/本地挂载分区 |
| **页面跳转与跨组件联动** | 抽屉打开/回溯栈、route 跳转、全局事件、关联受影响的兄弟页面 |
| **治理状态标签** | `bound`（双向健康绑定）/ `internal-only`（有明确理由仅内部引擎使用）/ `deprecated` |

---

## 2. 正向 & 反向双向孤儿审计（Bidirectional Orphan & Dead-Link Audit）

### 2.1 正向检索（功能 → UI：找出“存在代码功能但没有绑定 UI 入口”的项）
扫描对象：
- `src/engine/study-context.tsx` 导出的全部 Context 方法与状态；
- `src/lib/shortcuts.ts` 注册的全部 50+ 快捷键动作；
- `src/lib/fsrs-session.ts`、`src/lib/ai-config.ts`、`src/lib/appearance.ts`、`src/engine/db.ts` 定义的全部用户设置字段；
- `src/engine/*` 导出的业务动作函数。

已预检捕获示例（将在 `G3` 全量扫描并逐项闭环）：
- `FsrsDeckSettings.learningStepsMinutes`（引擎、校验、持久化全链路存在，但 UI 零配置入口 → 决策：在 `DeckSettingsDialog` 进阶区补白话入口或登记为标准预设内部参数）；
- 排查其余任何未接线或仅遗留兼容的设置项、快捷键动作和 Context setter。

### 2.2 反向检索（UI → 功能：找出“存在 UI 组件/按钮/Prop 但没有绑定有效业务功能”的项）
扫描对象：
- `src/components/**/*.tsx` 导出的全部组件与 Props（通过 TypeScript AST / 静态引用图扫描）；
- 所有页面内 `<button>` / `<Button>` 的 `onClick` 绑定有效性（拦截空回调 `() => {}`、占位 `showToast` 假动作、未解构死 Prop）；
- `src/styles/tokens.css` 自定义 `.sk-*` 类名与组件实际引用对齐（清零废弃 CSS 死类）。

已预检捕获示例（将在 `G3` 全量扫描并逐项闭环）：
- `VerticalFeedStage.tsx:54` 声明且由 `FlashcardSession.tsx:2798` 传入的死 Prop `onOpenDeckSettings`（组件内部未解构未使用）；
- `AnalyticsDemoApp.tsx:526` 原占位 `showToast` 假回调（已在 Wave 3 修复为真抽屉）。

### 2.3 审计处置闭环
- 产出 **`docs/architecture/feature-ui-orphan-report.md`**，每一条正向/反向孤儿都给出明确归属处置：
  1. **补齐真实 UI / 真实业务绑定**（用户真正需要却漏接的功能）；
  2. **彻底删除死代码 / 死组件 / 死 Prop / 死样式**（降低维护债）；
  3. **显式登记白名单并写明理由**（如兼容旧备份迁移字段、底层引擎内部回调）。

---

## 3. 验收检查项
- [ ] 完成覆盖全站 9 大页面 + 全局外壳 + 14 弹窗/抽屉的原子级 `feature-ui-registry.json` 与 `docs/feature-ui-dictionary.md`。
- [ ] 正向（功能 → UI）与反向（UI → 功能）全量孤儿审计完成，0 未处置孤儿，所有白名单项均附明确工程理由。
- [ ] `docs/component-gallery-and-business-dictionary.md` 升级至 `v2.0` 并与原子字典、Storybook 入口完整互链。
