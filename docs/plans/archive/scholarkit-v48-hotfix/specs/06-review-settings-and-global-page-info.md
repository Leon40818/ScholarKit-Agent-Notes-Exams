# Spec 06 · 复习策略设置重命名与易用性重构 + 全站统一 `<PageInfoButton>` 体系

> **对应用户反馈**：#13（智能记忆复习「牌组设置」易歧义重命名、设置页去繁就简并补齐实践配置与公式引擎指导、全站多处缺失 Info 页面介绍按钮补齐）  
> **同类举一反三**：`DeckSettingsDialog` 手写灰底药丸 Tab（C10 违背）、9 处嵌套圆角套盒（C1 违背）、自定义公式开关保存陷阱、全站 7 个主要视图 + 复习设置弹窗补齐统一 Info 入口

---

## 1. 命名统一消除歧义（「牌组设置」→「复习设置 / 复习策略」）
- 全仓替换面向用户的「牌组设置 / Deck Options」文案为清晰无歧义的 **「复习设置」**（英文 `Review Settings`），弹窗标题升级为 **「复习策略与自动标注设置」**（`Review Strategy & Automation`）：
  - `src/components/retention/FlashcardSession.tsx`（入口按钮 `fsrs-deck-settings-btn` 与指引文案）
  - `src/components/retention/flashcards/DeckSettingsDialog.tsx`（弹窗标题与 `aria-label`）
  - `src/demo/analytics-mock-data.ts`（示例文本对齐）

---

## 2. `DeckSettingsDialog.tsx` 结构降噪、C1/C10 合规与新手友好指导重构（`H11`）

### 2.1 修复 C10 & C1 视觉规范违背
1. **升级 3-Tab 为 C10 `<UnderlineTabs>`**：替换 `DeckSettingsDialog.tsx:263–305` 手写的灰底药丸按钮为标准 `<UnderlineTabs>`（自带 `role="tablist"`、方向键 roving tabindex 与焦点环），并纳入 `tests/v26-component-governance.test.ts` `underlineTabsConsumers` 永久守卫。
2. **清除嵌套圆角套盒（C1）**：移除 3 个 Tab 中 9 处 `rounded-xl border bg-surface-subtle/*` 嵌套大盒，改为通栏发丝线分隔（`border-t border-border/75 pt-4`）与清爽留白，严格遵循 C9 `1:2:3` 间距标尺。

### 2.2 补齐白话实践指导与渐进披露（降低复杂度）
1. **Tab 1 · 节奏与复习行为（`schedule`）**：
   - **顶部内置实践速览**：4 个一键预设（`日常巩固` / `考前冲刺` / `错题攻坚` / `轻装速览`）自带简洁副标或实时摘要，明确告知点击后会自动配置哪套节奏模式、新卡量与保留率；
   - **新增「快捷下一题动作绑定」（响应反馈 #14）**：
     - 在 `FsrsDeckSettings`（`src/lib/fsrs-session.ts`）新增持久化字段 `quickNextRating: 'good' | 'easy' | 'hard' | 'skip'`（默认 `'good'`「良好」），自动进入 IndexedDB、`localStorage`、跨标签同步、JSON 备份与本地挂载；
     - 在 Tab 1 清晰提供单选分段切换：**`良好（推荐默认）` / `简单` / `困难` / `仅跳过（不评分）`**，并附白话说明：“在闪卡页按 `→` / `J` 或移动端左滑切下一题时，自动按此选项记录；切回上一题时自动撤销该标记”；
   - **进阶调度参数收折 + 白话解释**：将 4 个参数（每日新卡上限、目标记忆保留率、提前复习窗口、硬骨头遗忘阈值）以及「提前拉取高优卡 (72h)」配上简明 1 句话白话解释与推荐区间，并用 `<CollapsibleAdvancedSection>` 按标准/进阶渐进披露，标准视角保持清爽不压迫。
2. **Tab 2 · 条件自动标注（`automation`）**：
   - 顶部增加 3 条白话实践说明：规则在每次提交熟练度后自动检查、同一优先级组互斥覆盖、为何开启「跨自然日（04:00）」可防止同一天误点反复触发。
3. **Tab 3 · 高级公式引擎（`formula`）**：
   - **补齐公式引擎交互式入门指南**：清晰解释 4 个变量含义（特别是 `score` 0–100 随 4 档评分的升降规则、`remainingHours` 未设考期时的默认值）及支持运算符；
   - **内置 3 套可一键套用的实战模板**：考前半衰期冲刺 / 稳健指数巩固 / 错题遗忘加权惩罚；
   - **新增实时沙盒试算预览表**：输入合法公式后，即时试算并展示典型卡片状态（新学低分、巩固中分、高分熟悉、多次遗忘）的输出间隔（小时/天），零盲写风险；
   - **修复开关保存陷阱（`L806–811`）**：切换启用开关时若公式已通过校验则即时保存生效（无合法公式时提示先填入模板或公式），并在草稿未保存时显式标红提示。

---

## 3. 全站统一 `<PageInfoButton>` 信息指引原语（`H11`）

### 3.1 共享组件设计（`src/components/ui/page-info-button.tsx`）
- **形态与位置规范**：
  - 统一渲染为极简低噪音的线性 `<Info />` 图标按钮（`size="xs" variant="ghost"`，悬停显柔和边框，紧贴页面 `<h1>` 标题右侧，绝不混入操作按钮集群）；
  - 点击后以 C2/C9 标准居中弹窗呈现清晰 3 段白话指引：① **本页定位**（1 句话说清用途）；② **高效使用路径**（3–4 条操作要点）；③ **常用快捷键 / 联动提示**（无开发黑话，符合 C6）。
- **全站统一挂载落点（8 处）**：
  1. `MasteryDashboard.tsx`（课程总览）
  2. `ModuleView.tsx`（讲义精读与主动回忆）
  3. `FlashcardSession.tsx`（智能记忆复习 — 统一取代原 2 套分裂指引弹窗）
  4. `DeckSettingsDialog.tsx`（复习策略、实践参数与公式引擎入门说明）
  5. `ExamWorkbench.tsx`（全真模拟与随堂刷题）
  6. `CollectionsView.tsx`（收藏夹与五色标旗管理）
  7. `ErrorNotebook.tsx`（错题本与薄弱知识点回炉）
  8. `AnalyticsDashboard.tsx`（多维学习分析看板）
  *(注：`ConceptGraph` 已在画布 HUD 拥有 `说明` 弹窗，保持单页单一入口不重复叠放。)*

---

## 4. 验收检查项
- [ ] 全站不再出现易歧义的「牌组设置 / Deck Options」，统一为「复习设置 / Review Settings」。
- [ ] `DeckSettingsDialog` 使用 `<UnderlineTabs>`、零圆角套圆角、含「快捷下一题动作绑定」、每个参数/规则/公式均配有白话指导与公式实时试算预览。
- [ ] 全站 8 处核心视图与设置弹窗均在标题旁配备统一样式的 `<PageInfoButton>`。
