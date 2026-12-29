---
name: lecture-notes-making
description: Create weekly self-study course handbooks or exam revision collections from lecture slides and course notes using the ScholarKit React/HTML component system. Produces bilingual English-primary knowledge cards with interactive cloze recall, KaTeX math, Shiki code, Mermaid diagrams, prerequisite graphs, and offline portable HTML. Exercises require a separate request.
---

# 从课件制作课程知识手册（ScholarKit）

完整周讲义流程仅在用户明确调用 `$lecture-notes-making` 或指定整理课程讲义/复习手册时进入；本次调用包含 PDF OCR 阅读与 ScholarKit 组件化构建授权。普通 PDF 阅读、项目记录与常规 Markdown 编辑继续使用对应能力。

## 知识点合集与考前速记

用户要求基于现有课程笔记整理知识点合集、考前速记或背诵版时，直接进入本模式：
- 读取指定周次的课件文本与已有 `outputs/modules/*.md` 讲义。
- 按[内容分层规范](references/learning-layers.md)与[双语呈现规范](references/bilingual-presentation.md)，提取可独立回忆的定义、分类、公式、必要条件、近邻辨析与易错警示，汇总为新的模块文件（例如 `outputs/modules/99-exam-revision.md`），省去长段教学铺垫与背景故事；保留已有勘误与来源页码。
- ScholarKit 原生支持前端一键切换「考前速记模式（Cram）」「主动回忆挖空模式（Cloze）」与「FSRS 间隔重复抽认卡」，因此合集与常规周讲义共用同一套 Schema v1.0 源稿与 `course_tools.py build` 构建流程。只有用户明确要求出题或模拟考时才加载 `course-exam-making`。

## 流程

1. **确定课程与周次。** 检查当前工作区的 `outputs/course.yaml` 与 `outputs/modules/`；一周或一主题一份 `.md` 源稿，同周多份课件合并。无法可靠确定归属时询问，不能按文件位置猜测课程或覆盖其他周。首次初始化课程目录与构建命令见[课程维护约定](references/course-workflow.md)。
2. **先 OCR，再读文本（可选 OCR 桥接）。** 若工作区同级安装了[PDF阅读技能](../pdf-image-reader/SKILL.md)，执行 `scripts/prepare_lecture.py <原PDF> --workspace <任务工作区根目录>`，按顺序完成 `prepare → extract` 并将阅读产物收纳到根目录 `<课件名>.ocr/`。返回 `text_ready` 后先读 `index_file` 和分页 `text_file`，不预先逐页看图；仅当文本暴露图表、复杂公式、乱码或待核引文时，才对指定页 `render` 并查看，局部细节仍不清时调用可选同级[图像细查技能](../image-detail-inspector/SKILL.md)高 DPI 裁剪放大并记录核对页码与结论。若未安装 OCR 技能且已提供可读文本/讲义源稿，则直接读取文本材料继续，未读/未核实范围必须披露。
3. **确定教学范围与重点。** 分析课件章节目标、概念术语、教师强调与先修依赖，建立完整覆盖映射。课件决定范围与课程口径，不直接决定讲解顺序；优先级（`core` / `important` / `background`）同时考虑后续依赖、关键机制与应用价值，明确区分教师强调与整理判断。
4. **建立学习主线并查教材。** 围绕本章要解决的核心问题确定概念依赖与教学顺序。按[双语与讲解规范](references/knowledge-writing.md)主动查阅指定教材或可靠公开教材/官方文档；不可得时披露缺口，不把未经查证的记忆冒充教材依据。
5. **编写 ScholarKit Schema v1.0 双语讲义。** 必读[双语与讲解规范](references/knowledge-writing.md)、[内容分层规范](references/learning-layers.md)与[双语呈现规范](references/bilingual-presentation.md)，以[周讲义模板](templates/week.md)为起点编写 `outputs/modules/<NN>-<slug>.md`：
   - **单源真值**：YAML Frontmatter、`::::concept` 原子卡、`==答案::提示==` 挖空标记与 `:term[术语]{id="..."}` 行内术语即唯一真值；构建器自动抽取知识卡索引、FSRS 抽认卡、先修依赖 DAG 图谱与离线中英 `Cmd+K` 检索索引，无需手工双份维护。
   - **全块英文主线 + 中文忠实对照**：不仅每张 `::::concept` 卡片与小节衔接导读 `::::bilingual` 块，**所有对比矩阵 `::::compare`、分步例题 `::::example` 及提醒/证明/直觉块（`::::pitfall`、`::::condition`、`::::intuition`、`::::proof`、`::::note`）都必须采用 `::::` 外层配齐 `:::en` 与 `:::zh` 双语子块**（标题统一写成 `English Title · 中文标题` 或显式 `titleEn`/`titleZh`；严禁把小节过渡段或对比/例题/警示写成单语块）。中英文条目/表格行列/例题步骤逐项一一对应，英文完整承担定义、分类、机制、条件与推导，中文忠实翻译并在专业术语首次出现时写作“中文名称（English term）”。前端在 `en` 模式仅示纯英、在 `en_zh`/`split` 模式自动以堆叠 EN+ZH 渲染 `compare`/`example`/`callout`、在 `zh` 模式渲染纯中文。完成后执行“隐藏中文”检查：仅读英文仍能完整解释概念、复现步骤、说明条件与关系。
   - **独立条目与富媒体原生支持**：每项独立定义/判据/公式单独成项，必要条件随命题；直接编写标准 LaTeX 公式（`$...$` / `$$...$$`）、带语言标识的代码块（构建期 Shiki 双主题高亮）、Mermaid 架构/流程图（构建期 `beautiful-mermaid` 双主题 SVG）与本地插图（自动 Base64 内联），所有插图与流程图在前端均支持内联缩放及一键非阻塞「对照放大」分屏（上下对照 / 左右对照 / 全屏），无需退化为截图或私有颜色符号。
   - **教学组件分层与考向辨析锚点**：近邻辨析用双语 `::::compare` 对比矩阵（`:::en` 与 `:::zh` 各放一张行列一一对应的 Markdown 表格，首列 `[!]` 标出把近邻概念彻底分开的决定性边界）；分步例题/代码追踪用双语 `::::example{fade="true"}`（`:::en` 与 `:::zh` 保持相同引言、有序步骤数与可选尾注，支持样例衰减按步同步双语揭晓）；易错反例、微细节不变量（标签/方向/阶段/例外边界）、无标题读图维护线索与多约束组合触发分别融入双语 `::::concept`、`::::pitfall`、`::::condition`、`::::intuition`、`::::proof` 与 `::::note`（详见[双语与讲解规范](references/knowledge-writing.md)），让自学自然对齐真实考试深度而不塞入未请求习题。
6. **按请求分流。** 默认到知识讲义与可交互自学页面为止。仅当用户明确要求出题、练习或模拟考时，通过个人技能路由加载 `course-exam-making`，在 `outputs/exams/*.yaml` 命制独立题库并回链讲义中的 `conceptIds`；“自学”“复习整理”本身不构成出题请求。讲义中可保留教学型 `:::example` 例题。
7. **校验与双模构建。** 按[课程维护约定](references/course-workflow.md)同步更新 `outputs/course.yaml`（来源与补充术语表），随后运行 `scripts/course_tools.py check` 与 `scripts/course_tools.py build`。构建默认产出两类零外链产物：
   - **便携单文件离线 HTML**：`outputs/index.html`（双击 `file://` 即开即用，包含完整讲义、四视图切换、离线中英检索、FSRS 记忆卡、先修图谱与本地进度导入导出）。
   - **完整静态站点包**：`outputs/site/`（可直接本地静态预览或部署到 GitHub/Cloudflare Pages）。
   - 如需单章独立发给他人或平板离线精读，可额外执行 `course_tools.py portable --target module:<module-id>`。
8. **验收并交付。** 依[验收清单](references/acceptance.md)检查英文独立完整性、中英条目对应、Cloze 挖空无源码泄漏、KaTeX/Shiki/Mermaid 渲染、术语浮窗与先修图谱跳转、以及 `check`/`build` 实际结果。返回课程源稿路径、`outputs/index.html`、`outputs/site/`、验证范围与待核事项。

## 路径与兼容约定

- `course_tools.py` 按跨平台优先级自动定位 ScholarKit 引擎：`--engine-root` > 环境变量 `SCHOLARKIT_ROOT` > 自动检测 monorepo 根目录（`<repo-root>/packages/compiler/workspace-cli.ts`）> 当前工作目录。
- `prepare_lecture.py` 为可选 OCR 桥接脚本，在同级安装了 `pdf-image-reader`（及可选 `image-detail-inspector`）技能时自动生效；无 OCR 技能时也可直接基于已有文本/Markdown 源稿运行 `course_tools.py`。
- 所有课程阅读产物写入 `<用户任务工作区>/<课件名>.ocr/`，正式讲义与构建产物写入 `<用户任务工作区>/outputs/`，绝不写回技能安装目录或污染 ScholarKit 引擎仓库。
- 新课程统一采用 ScholarKit Schema v1.0（`course.yaml` + `modules/*.md` + `exams/*.yaml`）；默认同时保证桌面端三栏精读、非阻塞分屏「对照放大」与窄屏/平板基本可用性。
