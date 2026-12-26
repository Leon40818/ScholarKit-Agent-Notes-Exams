---
name: course-exam-making
description: Make requested university-style course exercises and interactive mock exams for the ScholarKit platform. Produces Zod-validated YAML exam banks with upper-intermediate English stems and options, per-option Chinese distractor rationales, bilingual subjective rubrics, non-disruptive knowledge drawer links, FSRS wrong-item review, and standalone offline HTML exams.
---

# 独立课程练习与交互式模拟考试（ScholarKit）

自然语言明确要求出题、练习或模拟考试即可使用；不要求用户知道技能名。单纯整理笔记、自学资料或复习知识时不调用。它是 `lecture-notes-making` 的按需子技能，也可基于已有课程讲义（`outputs/course.yaml` 与 `outputs/modules/*.md`）独立命制题库，不重新生成讲义正文。

## 默认制作规范

用户只需说明课程范围和出题目标。新题库统一采用 **ScholarKit Exam YAML Schema v1.0**（存放在 `outputs/exams/<exam-id>.yaml`），由 ScholarKit 刷题模拟平台渲染为交互式考场工作台，同时接入整门课的 `outputs/index.html`、`outputs/site/` 与独立单卷离线文件 `outputs/practice/<exam-id>.html`。

默认采用 **`standard`（标准档）** 大学闭卷考试难度与实质命题质量（亦支持用户明确要求的 `easier` 降难与 `harder` 升难，详见[实质命题范式与三档难度标准](references/exam-craft-and-difficulty.md)）：无论升降难度，均严格执行**零稻草人干扰项、零极性泄密、同域同质选项与情境必要性**底线；重点运用近邻正话辨析、近邻孪生边界诊断、手术式微改罗马数字组合、无标题图表/代码二阶迁移、双约束有序组合与高精度 `EXCEPT`/`NOT` 排除。题干、材料、罗马数字陈述和选项使用自然英文（原生支持 KaTeX 公式、Shiki 代码块与 Mermaid 流程图）。客观题为每个选项撰写 `rationaleZh` 逐选项中文排错理由与核心 `explanationZh`，专业术语首次出现写作“中文术语 (English term)”。主观题与代码追踪题提供完整英文参考答案 `referenceAnswerEn`、忠实中文译文 `referenceAnswerZh`、中文解析 `explanationZh` 与可逐条勾选计分的双语 `rubric`。命题蓝图单独保存（`outputs/practice/<exam-id>-blueprint.md`），避免作答前泄露考点。用户本次明确指定的语言、难度档位、题型或限时优先。

## 工作流

1. **确定范围、难度档位与校准口径。** 核实已教模块范围、学习目标、难度档位（默认 `standard`，可按需指定 `easier` 或 `harder`）及题型/限时要求。已有真题、样题或教师规则时优先对齐其考察方式、推理跳数与干扰项密度；无真题时直接采用 `standard` 默认基准并标为自拟练习，不推断必考。读取已选范围的实际 `outputs/modules/*.md` 讲义与课件文本，不能仅凭术语表命题。
2. **规划独立命题蓝图。** 必读[考试蓝图](references/blueprint.md)与[实质命题范式与三档难度标准](references/exam-craft-and-difficulty.md)。先将内容 × 认知任务（`recall` / `understanding` / `application` / `analysis`）× 转化范式（P1–P7）× 目标难度档位、分值与预计用时写入独立蓝图文档 `outputs/practice/<exam-id>-blueprint.md`；覆盖指定目标，范围过大时说明取样边界。
3. **按七类实质范式设计高质量题干、材料与干扰项。** 必读[实质命题范式与三档难度标准](references/exam-craft-and-difficulty.md)与[题干与题型](references/item-design.md)，按需选用 `single_choice`、`multi_choice`、`true_false`、`roman_combo`、`fill_blank`（支持单空与 `blanks[]` 图文多空部分给分）、`code_trace`、`short_answer`、`composite`（分小问综合大题）八类受支持题型；需要看图作答、架构/时序分析或代码对照时，在题干中配置 `media[]`（本地图片自动 Base64 离线内联、无泄密标题的 Mermaid 流程图或 Shiki 代码材料；默认 `layout: above` 统一单列全宽呈现于题干上方，向后兼容旧稿 `layout: side`，前端一键「对照放大」进入非阻塞可调分屏视图，边缩放看图边作答不中断）。严禁使用常识可秒排的稻草人干扰项，哪怕试卷前几题也须保持同质高迷惑干扰项；案例信息必须实质改变解题判断。
4. **同步编写教学型深度解析、评分标准并独立试解。** 必读[答案评分与试解](references/scoring.md)，客观题另读[客观题与语言约定](references/objective-items.md)。每个错误选项的 `rationaleZh` 须同时写清“为何本题不成立 + 该项原本对应的正确知识点（或对应哪一步典型算错）”；`explanationZh` 按“推导链/逐条纠错 → 易错陷阱解剖 → 核心防错锚点”组织，确保做一题能速学整组近邻概念；多空填空 `blanks[]`、主观题 `rubric` 及综合大题 `parts[]` 分值加总均严格等于对应总分。写完后遮住答案独立试解，核查数据、条件边界与唯一性。
5. **实质质量四维复核。** 必读[难度与质量](references/quality.md)与[实质命题范式与三档难度标准](references/exam-craft-and-difficulty.md)。严禁只核对答案字母分布与选项字数长短等表层指标；必须逐题审计稻草人清零、极性清零、罗马微改隐蔽度、情境必要性、盲解唯一性与目标难度体感匹配，并将发现的问题全部返修到位。预估难度不冒充统计难度或区分度。
6. **写入 Exam YAML 并执行校验与双模构建。** 按[题库格式与工具接口](references/format.md)与[模拟卷模板](templates/exam.yaml)保存 `outputs/exams/<exam-id>.yaml`；运行 `scripts/exam_tools.py check` 与 `scripts/exam_tools.py build`。
   - `check` 执行 Zod Schema 校验、题型与选项/答案闭合、本地配图文件存在性校验、多空 `blanks[]` / 综合大题 `parts[]` / 主观题 `rubric` 分值总和校验、`conceptIds` 与课程知识卡锚点闭合、KaTeX/Shiki/Mermaid 编译校验。
   - `build` 同步产出：独立单卷零外链离线模拟考页面 `outputs/practice/<exam-id>.html`（双击即直接进入该套模拟卷，且内置全部关联知识卡供右侧抽屉不离场溯源），以及更新后的全课程 `outputs/index.html` 与 `outputs/site/`。
7. **抽查与交付。** 核查练习模式即时判分、全真模考限时交卷、干扰项划除、主观题 Rubric 逐条勾选算分、右侧知识抽屉不离场展开与总分/分值一致性。交付独立蓝图、`outputs/exams/<exam-id>.yaml`、`outputs/practice/<exam-id>.html`、试解质量结论及未验证边界。自动校验只证明结构与引用闭合，不证明教学质量。

## 工具与路径约定

脚本通过同级 `lecture-notes-making` 共享的 ScholarKit 引擎定位器自动解析路径（优先级：`--engine-root` > 环境变量 `SCHOLARKIT_ROOT` > 自动检测 monorepo 根目录 > 当前工作目录）完成编译校验与打包。默认同时交付 YAML 源稿、独立单卷离线 HTML 与同步更新的整课构建产物；若用户明确只需要文本源稿，执行 `check` 而不运行 `build`。
