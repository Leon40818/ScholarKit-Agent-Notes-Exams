# ScholarKit 题库格式规范（Exam YAML Schema v1.0）与工具接口

## 数据位置与契约

输入：已有课程目录 `outputs/`（含 `course.yaml` 与 `modules/*.md` 中的稳定 `concept.id`）；每套练习或模拟卷存为 `outputs/exams/<exam-id>.yaml`，独立命题蓝图另存为 `outputs/practice/<exam-id>-blueprint.md`（不内嵌于学生作答页，防剧透）。

### 顶层字段（Zod 强校验）

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `^[a-z0-9-]+$` | 是 | 模拟卷唯一 ID，建议与文件名一致（如 `midterm-practice`） |
| `courseId` | `^[a-z0-9-]+$` | 是 | 必须与 `outputs/course.yaml` 中的 `id` 一致 |
| `title` | `string` | 是 | 模拟卷主标题 |
| `subtitle` | `string` | 否 | 覆盖范围与题型说明 |
| `modeDefault` | `'practice' \| 'exam'` | 否 | 默认进入随堂练习（即做即判）或全真模考（限时交卷），默认 `practice` |
| `timeLimitMinutes` | `int > 0` | 是 | 全真模考限时（分钟） |
| `passingPercent` | `0..100` | 否 | 考后诊断目标掌握线，默认 `70` |
| `instructions` | `string` (Markdown) | 否 | 考前说明 |
| `questions` | `Question[]` (至少 1 题) | 是 | 题目列表 |

### 单题字段（`questions[]`）

- 通用必填：`id`（`^[a-z0-9-]+$`）、`type`、`marks`（正数）、`estimatedSec`（默认 `90`）、`cognitiveLevel`（`recall` / `understanding` / `application` / `analysis`）、`conceptIds`（至少 1 个，必须真实存在于课程 `::::concept` 卡片中）、`stem`（英文题干，支持 Markdown / KaTeX / Shiki / Mermaid）、`explanationZh`（核心中文解析，专业术语首次写作“中文（English）”）。
- 通用可选：`sourceRef`（如 `lec02:p17`）、`hints`（字符串列表，练习模式可按需展开）、`media`（图文材料数组，任意题型通用）。
- **图文材料（`media[]`，统一单列全宽流 + 非阻塞「对照放大」分屏视图）**：
  - 每项含 `id`（可选）、`type`（`'image' | 'mermaid' | 'code'`）、`layout`（`'above' | 'side'`，默认 **`'above'`**，向后兼容旧稿 `'side'`）、`caption`（图注）、`alt`（图片替代文本）。
  - 考场统一采用**标准试卷单列全宽流**：全部图文、流程图与代码材料均全宽清晰呈现于题干正上方（内联支持游标缩放、拖拽平移与 1:1 / 适配控制），并可一键点击 **`对照放大`** 打开**非阻塞可调分屏视图（上下对照 / 左右对照，可拖拽分隔条调整比例，亦可一键切全屏）**——看清细节的同时题干、选项与快捷键全程实时可滚动可作答，按 `Esc` 或切题自动收起。
  - `type: image` 填 `src`（相对于课程目录 `outputs/` 的路径，如 `assets/fig-01.png` 或 `assets/timeline.svg`）；编译期自动校验文件存在并 Base64 内联进双模 HTML，离线零外链可用。
  - `type: mermaid` 填 `code`（编译期生成亮/暗双主题 SVG，支持内联缩放与「对照放大」分屏）；`type: code` 填 `code` 与 `lang`（Shiki 静态高亮 + 一键复制）。
  - 题干、选项与解析中直接写标准 Markdown `![alt](assets/...)` 同样会自动 Base64 内联并支持点击「对照放大」。
- **八类受支持题型（`type`）与专属校验规则**：
  1. `single_choice` / `multi_choice` / `true_false` / `roman_combo`：
     - 必填 `options`（每项含 `key`、`text`、`rationaleZh`，至少 2 项；`true_false` 固定 `T`/`F` 或 `A`/`B`）与 `answer`（正确键数组，每项必须在 `options[].key` 中存在）。
     - `roman_combo` 额外填写 `statements`（罗马数字陈述字符串数组，前端以独立高亮框展示在选项上方）。
  2. `fill_blank`（单空 / 图文多空填空）：
     - 单空写法：必填 `acceptedAnswers`（可接受等价答案数组，前端判分自动忽略多余空格与箭头两侧空格）。
     - 多空写法：填写 `blanks[]`（每项含 `id`、`label`、`marks`、`acceptedAnswers`，可选 `placeholder`、`hint`、`caseSensitive`），校验器强制要求 **`sum(blanks[].marks) === marks`**；前端逐空标示正误并按空累计部分得分。
  3. `code_trace` / `short_answer`（主观题 · Rubric 自评工作台）：
     - 扁平写法：必填 `referenceAnswerEn`（完整英文参考答案）与 `rubric`（数组，每项含 `id`、`marks`、`criterionEn`、`criterionZh`），且校验器强制要求 **`sum(rubric[].marks) === marks`**；强烈建议填写 `referenceAnswerZh`（忠实中文译文对照，前端可折叠展开）。
     - 也支持直接拆分为多小问 `parts[]`（规则见第 4 类）。
  4. `composite`（图文分小问综合大题）：
     - 必填 `parts[]`（至少 1 个小问），校验器强制要求 **`sum(parts[].marks) === marks`**。
     - 每个小问含 `id`、`label`（如 `"(a)"`）、`marks`、`kind`（`'fill_blank' | 'short_answer' | 'calculation' | 'code_trace'`）、`prompt`（小问英文题干）：
       - `kind: fill_blank` 填写 `blanks[]`（校验 `sum(blanks[].marks) === part.marks`）或单空 `acceptedAnswers`，系统自动判分；
       - 其他主观小问填写 `referenceAnswerEn`、可选 `referenceAnswerZh` 与 `rubric[]`（校验 `sum(rubric[].marks) === part.marks`），前端为每小问提供独立草稿框与 Rubric 勾选器，并自动汇总全部小问得分。

## 工具命令

使用跨平台 `python3`（Windows 下若未映射 `python3` 可改用 `python`）运行 `<repo-root>/skills/course-exam-making/scripts/exam_tools.py`：

```bash
# 如将技能安装到外部目录，可先设置 ScholarKit 仓库路径（在 monorepo 内运行时可省略）
# export SCHOLARKIT_ROOT=/path/to/ScholarKit-Agent-Notes-Exams

# 1. 校验指定模拟卷（Zod Schema、选项/答案闭合、Rubric 总分与课程知识点引用）
python3 -B -X utf8 <repo-root>/skills/course-exam-making/scripts/exam_tools.py check \
  --course-dir ./outputs --exam-id midterm-practice

# 2. 构建独立单卷离线模拟考 HTML（outputs/practice/midterm-practice.html）并同步更新整课站点与 index.html
python3 -B -X utf8 <repo-root>/skills/course-exam-making/scripts/exam_tools.py build \
  --course-dir ./outputs --exam-id midterm-practice

# 3. 仅导出单卷离线模拟考 HTML（不重建整课 site/ 与 index.html）
python3 -B -X utf8 <repo-root>/skills/course-exam-making/scripts/exam_tools.py build \
  --course-dir ./outputs --exam-id midterm-practice --exam-only
```

- 引擎路径按以下优先级自动解析：`--engine-root <path>` > 环境变量 `SCHOLARKIT_ROOT` > 自动检测 monorepo 根目录 > 当前工作目录。
- 交互功能默认随产物自带：随堂练习/全真模考切换、温和倒计时（剩余 10 分钟琥珀/1 分钟低饱和红、可隐藏）、右键划除干扰项、三档置信度标记、全键盘流（`1–5`/`A–D`/`J`/`K`/`F`/`Enter`/`?`）、非阻塞「对照放大」分屏看图、数字草稿纸、主观题草稿 + Rubric 逐条勾选自动算分、右侧知识抽屉不离场查阅原知识卡、考后多维诊断报告、错题与低置信度题自动入 FSRS 间隔复习队列。
