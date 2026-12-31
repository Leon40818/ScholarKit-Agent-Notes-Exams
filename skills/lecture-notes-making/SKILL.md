---
name: lecture-notes-making
description: Create weekly self-study course handbooks or exam revision collections from lecture slides and course notes using the ScholarKit React/HTML component system. Produces atomic bilingual English-primary knowledge cards with precision cloze recall, intuition analogies, KaTeX math, Shiki code, Mermaid diagrams, prerequisite graphs, 3-layer pedagogical audit, and offline portable HTML. Exercises require a separate request.
---

# 从课件制作课程知识手册（ScholarKit v2.0 / Schema v1.2）

完整周讲义流程仅在用户明确调用 `$lecture-notes-making` 或指定整理课程讲义/复习手册时进入；本次调用包含 PDF OCR 阅读与 ScholarKit 组件化构建授权。普通 PDF 阅读、项目记录与常规 Markdown 编辑继续使用对应能力。

## 知识点合集与考前速记

用户要求基于现有课程笔记整理知识点合集、考前速记或背诵版时，直接进入本模式：
- 读取指定周次的课件文本与已有 `outputs/modules/*.md` 讲义。
- 严格拆分为**原子速记卡**（单卡总字符 ≤ 1,200 字符、英文 ≤ 140 词），杜绝上万字符的“巨型单卡”；配合 `memoryAnchor="..."` 速记口诀与 2–4 个精准短空（单空 ≤ 4 词），禁止把整句定义挖空或在同章反复复读同一条规则。
- 课件笔误与教材口径考据统一隔离进折叠块 `::::note{collapsible="true"}`，绝不打断主线记忆流。
- 只有用户明确要求出题或模拟考时才加载 `course-exam-making`。

## 流程

1. **确定课程与周次。** 检查当前工作区的 `outputs/course.yaml` 与 `outputs/modules/`；一周或一主题一份 `.md` 源稿，同周多份课件合并。首次初始化课程目录与构建命令见[课程维护约定](references/course-workflow.md)。
2. **先 OCR，再读文本（可选 OCR 桥接）。** 若工作区同级安装了[PDF阅读技能](../pdf-image-reader/SKILL.md)，执行 `scripts/prepare_lecture.py <原PDF> --workspace <任务工作区根目录>`，按顺序完成 `prepare → extract` 并将阅读产物收纳到 `<课件名>.ocr/`。返回 `text_ready` 后先读 `index_file` 和分页 `text_file`，仅在文本暴露图表、复杂公式、乱码或待核引文时对指定页 `render` 查看或调用[图像细查技能](../image-detail-inspector/SKILL.md)。未读/未核实范围必须披露。
3. **确定教学范围与重点。** 围绕本章核心问题确定概念依赖与教学顺序；优先级（`core` / `important` / `background`）区分教师强调与整理判断，并支持可选 `importance="0-100"` 量化重要度属性（对应 5 档：`S 85–100 必考核心` / `A 70–84 高频重点` / `B 55–69 常规常考` / `C 40–54 补充细节` / `D 0–39 低重要度`；省略时引擎自动按大纲权重 + 模拟卷实证考频 + 图谱枢纽 + 教学密度客观量化），主动查阅指定教材或可靠公开文档。
4. **编写 ScholarKit Schema v1.2 记忆/理解/辨析双语讲义。** 必读[双语与讲解规范](references/knowledge-writing.md)、[内容分层规范](references/learning-layers.md)与[双语呈现规范](references/bilingual-presentation.md)，以[周讲义模板](templates/week.md)为起点编写 `outputs/modules/<NN>-<slug>.md`：
   - **原子概念卡（Atomic Card Discipline）**：每张 `::::concept` 聚焦单一核心机制/概念，英文正文建议 **≤ 140 词**（考前速记单卡总字符 ≤ 1,200），支持可选 `memoryAnchor="一句话口诀"` 作为记忆锚点及可选 `importance="0-100"` 显式量化分（支持全站「隐藏低重要度 C/D」筛选）；超载时拆分为多张通过 `prereqs` / `relations` 互联的原子卡，绝不堆砌巨型长卡。
   - **精准主动回忆挖空（Precision Cloze）**：每张 `::::concept` 挖 **2–4 空**、单空 **≤ 4 英文词**（仅挖决定性判据、关键术语、公式核心项），FSRS 以主语种单份抽卡，严禁整句挖空或全章清零挖空凑低均值。
   - **核心机制直觉三步弧（Intuition Arc）**：凡含 ≥ 3 个核心概念的机制章节，配置 **2–3 个双语 `::::intuition` 块**，遵循「生活锚点 → 映射机制 → 边界失效点」三步法建立深度理解，绝不省略直觉直接抛公式。
   - **精炼近邻辨析矩阵（Scannable `::::compare`）**：列数 **≤ 4 列**、单格中位 **≤ 10 英文词**，首列 `[!]` 行写清 **1 条二元决策规则**；`::::compare` / `::::example` / `::::pitfall` / `::::condition` / `::::intuition` / `::::proof` / `::::note` 全块统一 `::::` 外层 + `:::en` / `:::zh` 双语成对子块。
   - **勘误与教材考据折叠隔离**：课件笔误、版本差异与考据说明一律放入 `::::note{collapsible="true"}`，保持正文干净聚焦。
5. **按请求分流。** 默认到知识讲义与可交互自学页面为止；仅在用户明确要求出题、练习或模拟考时加载 `course-exam-making`。
6. **三层防过拟合审计与双模构建。** 更新 `outputs/course.yaml` 后依次执行：
   - `scripts/course_tools.py check --course-dir outputs`（基础 Schema 与编译闭合）
   - `scripts/course_tools.py audit --course-dir outputs --scope notes`：
     - **Layer 1 硬门禁（Exit 2）**：KaTeX 语法错、未闭合/空/整句挖空、未知指令拼错、双语缺侧、`compare` 行列失配、DAG 环、悬空 `prereqs`、豁免比例 `> 20%` —— 必须 **100% 清零**；
     - **Layer 2 分布带雷达（Exit 0 + JSON）**：检查原子卡词数、挖空密度（含反清零警卫）、直觉块覆盖、`compare` 简洁度、双语比 `[1.10, 2.85]`；最多执行 **2 轮校准**防震荡，确有正当教学例外可在 frontmatter `waivers[]` 中有界声明（全课总豁免 `≤ 20%`）。
   - `scripts/course_tools.py build --course-dir outputs`：产出零外链单文件离线版 `outputs/index.html` 与静态站点 `outputs/site/`（单章离线切片可用 `course_tools.py portable --target module:<id>`）。
7. **验收并交付。** 依[验收清单](references/acceptance.md)与 `audit` JSON 报告交付课程源稿、`outputs/index.html`、`outputs/site/` 与验证结论。

## 路径与兼容约定

- `course_tools.py` 按跨平台优先级自动定位 ScholarKit 引擎：`--engine-root` > 环境变量 `SCHOLARKIT_ROOT` > 自动检测 monorepo 根目录（`<repo-root>/packages/compiler/workspace-cli.ts`）> 当前工作目录。
- 所有课程阅读产物写入 `<用户任务工作区>/<课件名>.ocr/`，正式讲义与构建产物写入 `<用户任务工作区>/outputs/`，绝不写回技能安装目录或污染 ScholarKit 引擎仓库。
