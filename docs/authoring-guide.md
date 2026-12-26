# ScholarKit 内容编写与课程扩展指南（Schema v1.0）

本指南面向人工编写课程笔记/题库，以及后续升级 AI 笔记/出题技能生成标准源稿。所有规则与 [`packages/schema/index.ts`](../packages/schema/index.ts) 及 [`packages/compiler/markdown.ts`](../packages/compiler/markdown.ts) 保持严格同步。

## 1. 新建一门课程

在 `courses/<course-slug>/` 下创建以下目录结构：

```text
courses/<course-slug>/
├── course.yaml            # 课程清单、参考资料与全局术语表
├── assets/                # 可选本地课程/题目图片（.png/.jpg/.webp/.svg，编译期自动内联离线）
├── modules/
│   ├── 01-topic-one.md    # 每周或每主题一份语义 Markdown
│   └── 02-topic-two.md
└── exams/
    └── midterm-01.yaml    # Zod 强校验题库/模拟卷
```

## 2. 语义 Markdown 指令速查（`modules/*.md`）

1. **YAML Frontmatter**：必填 `id`、`order`、`title.{en,zh}`、`summary.{en,zh}`；可选 `week`、`estimatedMinutes`、`objectives`、`prerequisites`、`sources`。
2. **核心知识原子卡（外层 4 冒号 `::::concept`，内层 3 冒号 `:::en` / `:::zh`）**：
   ```markdown
   ::::concept{id="stable-id" titleEn="English Title" titleZh="中文术语" priority="core" prereqs="prev-id" src="lec01:p5" reason="核心原因"}
   :::en
   - **Definition:** Use ==cloze answer::可选提示== to mark active-recall targets and :term[Term]{id="term-id"} for hovercards.
   :::
   :::zh
   - **定义：** 使用 ==挖空词::可选提示== 标记主动回忆位，自动同步至挖空模式与 FSRS 记忆卡。
   :::
   ::::
   ```
3. **小节衔接与卡外双语讲解（外层 4 冒号 `::::bilingual`，内层 `:::en` / `:::zh`）**：
   - 所有小节之间的过渡说明、问题背景与卡外因果衔接，均应写入 `::::bilingual` 块，前端自动跟随顶栏四态语言透镜（`纯英` / `英+中` / `双栏` / `仅中文`）并支持本块独立切换；在 `双栏` 模式下采用**无分割线上下两栏（先英文、后中文）**呈现，与知识卡的左右逐项对照清晰区分（`速记`模式下自动隐藏）。
   ```markdown
   ::::bilingual
   :::en
   Explain why the next concept is needed in clear English.
   :::
   :::zh
   用忠实中文说明为何需要引入下一个概念及上下文衔接。
   :::
   ::::
   ```
4. **分步衰减例题（`:::example`）**：
   - 属性：`title`、`kind="worked|trace|derivation|case"`、`fade="true|false"`、`concepts="id1,id2"`。
   - 正文使用有序列表 `1. **Step Title:** ...`，自动拆分为可逐步揭晓的推理步骤。
5. **近邻概念对比矩阵（`:::compare`）**：
   - 内嵌标准 GFM 表格；首列维度前加 `[!]` 表示核心高频辨析维度，支持前端「仅突出核心差异」过滤。
6. **语义附注块**：`:::pitfall`（易错警示）、`:::condition`（适用边界）、`:::intuition`（中文直觉）、`:::proof`（默认可折叠证明）、`:::note`（补充说明）。
7. **理工原生块与本地插图**：
   - 数学公式：`$inline$` 与 `$$block$$`（构建期 KaTeX 预渲染，0 运行时 JS）。
   - 代码高亮：标准围栏代码块（构建期 Shiki 亮/暗双主题静态高亮，前端带一键复制）。
   - 图表：```` ```mermaid caption="图注" ````（构建期 `beautiful-mermaid` 预渲染双主题内联 SVG，支持内联缩放/平移与一键「对照放大」非阻塞分屏对照）。
   - 本地插图：标准 Markdown `![图注](assets/fig-01.png)`（支持 `.png`/`.jpg`/`.webp`/`.gif`/`.svg`），编译期自动 Base64 内联进双模构建（`portable.html` 零外链离线可用），前端点击任意插图或流程图即可进入非阻塞「上下对照 / 左右对照」分屏放大视图（亦支持一键切全屏）。

## 3. 题库 YAML 规范（`exams/*.yaml`）

支持 **8 类题型**：`single_choice`、`multi_choice`、`true_false`、`roman_combo`、`fill_blank`（单空 / 图文多空）、`code_trace`、`short_answer`、`composite`（图文分小问综合大题）。

- **图文材料（`media[]`，任意题型通用可选）**：支持 `type: image | mermaid | code` 与 `layout: above | side`（默认 **`above`**，兼容旧稿 `side`）。考场统一采用**标准试卷单列全宽流**：所有图示/流程图/代码材料均全宽清晰呈现于题干正上方（内联支持游标缩放、拖拽平移与 1:1 / 适配控制），并可一键点击 **`对照放大`** 打开**非阻塞分屏对照视图（上下对照 / 左右对照，可拖拽分隔条调整比例，亦可一键切全屏）**——看清局部细节的同时题干、选项与快捷键全程实时可滚动可作答，按 `Esc` 或切题自动收起；本地 `image.src`（如 `assets/wal-recovery-timeline.svg`）编译期自动内联并校验文件存在。
- 所有题干、选项、小问、解析、参考答案均支持完整 Markdown、本地插图、KaTeX 公式、Shiki 代码块与内联 Mermaid 图。
- 客观题必须为每个选项提供 `rationaleZh`（逐选项中文排错理由）与合法 `answer` 键列表。
- **填空题（`fill_blank`）**：支持传统单空 `acceptedAnswers`，或结构化多空 **`blanks[]`**（每空含 `id`、`label`、`marks`、`acceptedAnswers`，可选 `placeholder`/`hint`/`caseSensitive`）；编译器强制校验 `sum(blanks[].marks) === question.marks`，前端支持逐空正误标示与按空部分给分。
- **主观题与分小问综合大题（`short_answer`、`code_trace`、`composite`）**：
  - 扁平主观题提供 `referenceAnswerEn` + `rubric[]`（强制 `sum(rubric[].marks) === question.marks`）。
  - 结构化分小问大题提供 **`parts[]`**（强制 `sum(parts[].marks) === question.marks`）：每个小问可设为 `kind: fill_blank`（自动判分，支持单空或 `blanks[]`）或 `kind: short_answer | calculation | code_trace`（独立草稿框 + 双语参考答案 + 小问级 `rubric[]`，前端自动汇总各小问得分）。
- 每题的 `conceptIds` 必须在课程中真实存在，否则 `pnpm run check` 直接报错拦截。

## 4. 校验与双模导出命令

```powershell
# 1. 静态 Schema + 锚点 + 分值完整性校验
pnpm run check

# 2. 启动本地实时开发工作台
pnpm run dev

# 3. 构建完整静态工作台 -> dist/studio/
pnpm run build:studio

# 4. 导出整门课便携单文件离线 HTML -> dist/portable/portable.html
pnpm run build:portable

# 5. 按指定章节或单套模拟卷导出精简离线单文件 HTML
pnpm exec tsx packages/compiler/index.ts portable --target module:mod-01-transactions
pnpm exec vite build --config vite.portable.config.ts

pnpm exec tsx packages/compiler/index.ts portable --target exam:midterm-practice
pnpm exec vite build --config vite.portable.config.ts
```
