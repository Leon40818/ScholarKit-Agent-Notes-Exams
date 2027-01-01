# Spec 03 · 统一单题不离场抽屉与历史练习报告按钮缺失修复

> **对应用户反馈**：#4（知识点底部 `关联练习题` 点击改为抽屉显示单题）、#5（练习报告逐题分析点击查看原题改为抽屉显示单题 + 修复从学习分析重新查看历史报告时按钮消失 Bug）  
> **同类举一反三**：`AnalyticsDemoApp` 假 Toast、`ErrorNotebook` 错题列表硬跳转、`CommandPalette` 题目搜索命中硬跳转、`QuestionCard` 抽屉内点关联知识点未入历史栈

---

## 1. 根因定位总结

| 位置 | 当前行为 / Bug 根因 |
| :--- | :--- |
| `src/components/study/KnowledgeCard.tsx:1792–1812` | `关联练习题` 芯片直接调用 `navigate({ view: 'exam', examId, questionId: qId })`，打断讲义阅读硬跳至完整试卷页。 |
| `src/components/exam/ExamWorkbench.tsx:1218–1222` | 交卷诊断报告的 `onJumpToQuestion` 调用 `setShowReport(false); setCurrentIndex(idx)`，直接销毁诊断报告视图、丢失筛选/滚动/展开状态。 |
| `src/components/retention/AnalyticsDashboard.tsx:1563–1586` | 重新打开历史测验诊断报告 `<ExamDiagnosticWorkspace>` 时**完全漏传 `onJumpToQuestion`**！而 `OlapCharts.tsx:2196` 仅在 `onJumpReview` 为真时渲染「查看原题与解析」按钮，导致按钮彻底消失，且 `PacingPulseChart` / `TypeTimingDrilldownChart` 点击单题静默无响应！ |
| `src/demo/AnalyticsDemoApp.tsx:526–532` | 演示页 `onJumpToQuestion` 仅弹出假 `showToast`，未接通已挂载的 `<ContextDrawer />`。 |
| `src/components/retention/ErrorNotebook.tsx:813–825` | 错题本列表项「去重做」直接硬跳 `navigate({ view: 'exam', ... })`。 |
| `src/components/shell/CommandPalette.tsx:916–918` | 全局检索命中 `doc.kind === 'question'` 直接硬跳试卷页（而 `term` 命中已走不离场抽屉）。 |
| `src/components/exam/QuestionCard.tsx:1366` | 点击题卡关联知识点调用 `openConceptDrawer(cid)` 未传 `{ fromDrawer: true }`，在抽屉中复用时会清空回溯栈。 |

---

## 2. 统一 `ContextDrawer` 单题预览与复盘架构（`H9`）

### 2.1 状态模型升级（`src/engine/study-context.tsx`）
1. **统一溯源条目类型**：
   ```ts
   export interface DrawerQuestionPayload {
     examId: string;
     questionId: string;
     /** 可选快照题面（兼容历史自定义专项组卷 / 演示数据） */
     question?: CompiledQuestion;
     examTitle?: string;
     /** 若从测验报告/历史作答打开，传入该次作答记录以还原答题详情与判分 */
     response?: QuestionResponse;
     attemptId?: string;
     /** 是否默认直接展开答案与解析（报告复盘=true；随堂小练=false） */
     revealSolution?: boolean;
   }

   export type DrawerContextEntry =
     | { kind: 'concept'; conceptId: string }
     | { kind: 'question'; payload: DrawerQuestionPayload };
   ```
2. **向后兼容的状态与方法**：
   - 保留 `drawerConceptId`（当当前 `drawerTarget?.kind === 'concept'` 时等于其 `conceptId`，否则 `null`）确保既有消费端零破坏；
   - 新增 `drawerQuestion: DrawerQuestionPayload | null`（当 `drawerTarget?.kind === 'question'` 时有值）；
   - 将 `drawerHistory` 升级为 `DrawerContextEntry[]`，使 **`知识点 → 关联练习题 → 题目关联考点 → 返回原题 → 返回原知识点`** 任意深度双向无损回溯！
   - 新增 `openQuestionDrawer(payload: DrawerQuestionPayload, options?: { fromDrawer?: boolean })`：
     - 将 `rightPanelTab` 切至 `'context'`，更新 `drawerTarget`，若 `fromDrawer` 为真且当前已有 `drawerTarget` 则压入 `drawerHistory`；
     - `drawerOpen` 判定包含 `Boolean(drawerTarget)`；`closeRightPanel` 同步清空 `drawerTarget` 与 `drawerHistory`。

### 2.2 抽屉单题承载组件（`src/components/shell/DrawerQuestionPreview.tsx` + `ContextDrawer.tsx`）
1. **题面解析策略**：优先从 `payload.question` 取题，否则按 `activeCourse.exams` 中 `examId` 匹配，最后兜底全课试卷按 `questionId` 检索；若题库已被删除给出友好提示。
2. **双态交互体验（复用 `<QuestionCard inDrawer />`）**：
   - **复盘模式（`revealSolution: true` 或 `payload.response?.submitted`）**：
     - 完整还原用户本次所选答案/填空/自评 Rubric、得分徽标、正确答案、详尽解析与关联知识点；
     - 顶部工具条提供 **「再练一次」** 按钮，点击后在抽屉本地重置草稿进入随堂交互练习模式（不影响原历史测验记录！），也可一键「切回本次作答」。
   - **随堂练习模式（从知识卡 `关联练习题` / 错题本 / `Cmd+K` 打开）**：
     - 支持直接在抽屉内选答案/填空/点击「提交核对」实时调用 `evaluateQuestion` 判分（并可选择计入/更新错题状态或纯本地演练）；
     - 同时提供一键 **「直接看解析」** 快捷按钮，方便只想对照题干和解析的学习者零阻力查看。
3. **不离场联动闭环**：
   - `QuestionCard.tsx` 新增 `inDrawer?: boolean` 属性：
     - 当 `inDrawer` 为 `true` 时，点击底部关联知识点芯片调用 `openConceptDrawer(cid, { fromDrawer: true })`（不清空历史栈！）；
     - 点击「问 AI」无缝切到同一抽屉的 Tab 3（`ai`）并自动携带该题上下文；
     - 保留 `data-question-id` / `data-exam-id` 属性，确保 `SelectionAskBar` 保护逻辑一致。
   - `ContextDrawer` 副头部工具栏：
     - 左侧：「返回上一条」（当 `drawerHistory.length > 0`）+ 试卷标题 / 题号；
     - 右侧：次级外链按钮 **「前往原卷 ↗」**（`closeRightPanel(); navigate({ view: 'exam', examId, questionId })`），保留需要进整套试卷时的显式通道。

---

## 3. 全站单题入口统一接入与历史报告修复（`H10`）

| 消费端文件 | 修改方式 |
| :--- | :--- |
| `src/components/study/KnowledgeCard.tsx:1792–1812` | `关联练习题` 芯片改为调用 `openQuestionDrawer({ examId, questionId: qId, revealSolution: false }, { fromDrawer: inDrawer })`；移除 `!inDrawer` 限制，使抽屉内知识卡也能继续下钻关联习题。 |
| `src/components/exam/ExamWorkbench.tsx:1218–1222` | 交卷诊断报告 `onJumpToQuestion` 改为调用 `openQuestionDrawer({ examId: activeExam.id, questionId: qid, examTitle: pickText(activeExam.title), response: responses[qid], revealSolution: true })`，保留完整诊断报告视图状态。 |
| `src/components/retention/AnalyticsDashboard.tsx:1563–1586` | 给历史诊断报告 `<ExamDiagnosticWorkspace>` 补齐 `onJumpToQuestion`，调用 `openQuestionDrawer({ examId: openedAttemptPayload.attempt.examId, questionId: qid, examTitle: ..., response: openedAttemptPayload.attempt.responses?.[qid], attemptId: openedAttemptPayload.attempt.id, revealSolution: true })` — 立即恢复逐题分析「查看原题与解析」按钮及两个图表的单题下钻！ |
| `src/demo/AnalyticsDemoApp.tsx:526–532` | 将占位 `showToast` 替换为真正的 `openQuestionDrawer`，与已挂载的 `<ContextDrawer />` 闭环。 |
| `src/components/retention/ErrorNotebook.tsx:813–825` | 错题列表项「查看/重做」按钮默认打开 `openQuestionDrawer` 不离场练习与看解析（抽屉顶部可「前往原卷」）。 |
| `src/components/shell/CommandPalette.tsx:916–918` | 全局检索命中 `doc.kind === 'question'` 改为调用 `openQuestionDrawer`（关闭命令面板后在抽屉展示单题）。 |

---

## 4. 验收检查项
- [ ] 点击知识卡底部 `关联练习题` 在右侧抽屉显示单题（支持作答核对 & 直接看解析 & 前往原卷），不跳离讲义。
- [ ] 交卷后报告点击「查看原题与解析」在右侧抽屉显示该题及本次作答，关闭抽屉后报告筛选/展开行完整保留。
- [ ] 从「学习分析」重新打开任意历史练习报告时，逐题分析「查看原题与解析」按钮正常显示，且点击按钮或点击图表柱条均在抽屉中准确回显当时作答记录与解析。
- [ ] 抽屉内「知识卡 → 关联习题 → 题目考点 → 返回上一条」回溯栈完整畅通。
- [ ] `AnalyticsDemoApp`、`ErrorNotebook`、`CommandPalette` 全部统一走单题抽屉不离场。
