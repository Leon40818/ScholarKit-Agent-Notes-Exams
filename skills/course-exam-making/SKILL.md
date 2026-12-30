---
name: course-exam-making
description: Make requested university-style course exercises and interactive mock exams for the ScholarKit platform. Produces Zod-validated Schema v1.2 YAML exam banks with 1-10 anchored difficulty scores, 16 cross-disciplinary assessment types, upper-intermediate English stems and options, per-option Chinese distractor rationales, bilingual subjective rubrics, 3-layer anti-gaming audit, non-disruptive knowledge drawer links, and standalone offline HTML exams.
---

# 独立课程练习与交互式模拟考试（ScholarKit v2.0 / Schema v1.2）

自然语言明确要求出题、练习或模拟考试即可使用；不要求用户知道技能名。单纯整理笔记、自学资料或复习知识时不调用。它是 `lecture-notes-making` 的按需子技能，也可基于已有课程讲义（`outputs/course.yaml` 与 `outputs/modules/*.md`）独立命制题库，不重新生成讲义正文。

## 默认制作规范

新题库统一采用 **ScholarKit Exam YAML Schema v1.2**（存放在 `outputs/exams/<exam-id>.yaml`）：
- **1–10 分制难度标尺（`difficultyScore: 1..10`，5 桶 × 桶内高低锚点）**：`1–2 简单` / `3–4 中下` / `5–6 中等` / `7–8 中上` / `9–10 困难`；严格单调控制词数与推理跳数（剔除 `media[]`），**严禁把低难包装成冗长伪情景，严禁用冷门历史数字、规则编号或课件笔误充难**（详见[1–10 难度标尺、16 类考察类型与实质命题范式](references/exam-craft-and-difficulty.md)）。
- **16 类跨学科考察类型（`assessmentType`）**：独立于表面题型，精准刻画思维考法（客观 9 类：`concept_definition`, `boundary_discrimination`, `clue_evidence`, `logical_inference`, `scenario_selection`, `visual_data_transfer`, `calculation_trace`, `exception_violation`, `misconception_critique`；主观/大题 7 类：`scenario_recall_definition`, `scenario_calculation`, `trace_execution`, `comparative_tradeoff`, `diagnosis_and_fix`, `solution_design`, `proof_and_argument`，支持综合大题 `parts[]` 小问级标注）。
- **防剧透呈现与 Layer 3 意图骨架**：`difficultyScore` / `assessmentType` 保留至前端供交卷后 8 维诊断分析与错题定向筛选（全真模考期间默认隐藏防剧透）；作者可选填写 `scenarioRole`、`distractorBasis`、`waivers[]` 辅助质量审计，**编译器在构建期 100% 剥离这些审计字段，绝不进入前端产物**。
- 全分值坚守**零稻草人干扰项、零极性泄密、同域同质选项与情境必要性**四条不可妥协底线；客观题写齐逐项 `rationaleZh`（错因 + 正确归属）与深度 `explanationZh`，主观题配齐 `referenceAnswerEn`、`referenceAnswerZh` 与分值闭合的双语 `rubric`。

## 工作流

1. **确定范围、难度配比与校准口径。** 核实模块范围、学习目标、难度档位（默认 `standard`，支持 `easier` / `harder`）与题型/限时要求；读取实际 `outputs/modules/*.md` 讲义与课件文本。
2. **规划独立命题蓝图。** 必读[考试蓝图](references/blueprint.md)与[实质命题范式与 1–10 难度标尺](references/exam-craft-and-difficulty.md)，先将内容 × 认知层次 × `difficultyScore (1–10)` × `assessmentType (16 类)` × 分值/用时写入独立蓝图 `outputs/practice/<exam-id>-blueprint.md`。
3. **按实质范式与 1–10 锚点命题。** 必读[实质命题范式与 1–10 难度标尺](references/exam-craft-and-difficulty.md)与[题干与题型](references/item-design.md)。复杂日志/表格/图谱放入 `media[]`（默认 `layout: above`，兼容 `layout: side`，图注严禁剧透答案）。低难（1–2 / 3–4）保持直问简洁、禁用粘贴复读的装饰情景和 4 条长罗马题；高难（9–10）来自多步权衡与反事实诊断。
4. **编写教学型深度解析与独立试解。** 必读[答案评分与试解](references/scoring.md)与[客观题与语言约定](references/objective-items.md)；遮住答案独立试解，验证唯一性与数据边界。
5. **写入 Exam YAML 并运行三层防过拟合审计（`check` + `audit`）。**
   - `scripts/exam_tools.py check --course-dir outputs --exam-id <exam-id>`
   - `scripts/exam_tools.py audit --course-dir outputs --exam-id <exam-id> --require-v42-meta`
     - **Layer 1 硬门禁（Exit 2）**：Schema 与分值闭合、KaTeX 语法、`difficultyScore` & `assessmentType` 合法性、图注防剧透、时间可行性（`0.45–1.15×`）、答案字母防崩塌（`≤ 55%`）、有界豁免上限（`≤ 20%`）—— 必须 **100% 清零**；
     - **Layer 2 分布带雷达（Exit 0 + JSON）**：1–10 词数单调梯度（剔除 `media[]`）、考察类型多样性熵、开场 3-gram 伪场景复读、选项长度宽容带 `[0.60, 1.60]` + 反注水天花板 `medianOptionWords ≤ 24`、极性词不对称检测；**最多执行 2 轮校准**防震荡，确有正当教学例外可用有界 `waivers[]`（总豁免 `≤ 20%`）。
6. **双模构建与交付。** 运行 `scripts/exam_tools.py build --course-dir outputs --exam-id <exam-id>`，交付蓝图、`outputs/exams/<exam-id>.yaml`、`outputs/practice/<exam-id>.html`、更新后的全课程 `outputs/index.html` / `outputs/site/` 以及 `audit` JSON 结论。

## 工具与路径约定

脚本通过同级 `lecture-notes-making` 共享的 ScholarKit 引擎定位器自动解析路径（优先级：`--engine-root` > 环境变量 `SCHOLARKIT_ROOT` > 自动检测 monorepo 根目录 > 当前工作目录）完成校验、审计与打包。
