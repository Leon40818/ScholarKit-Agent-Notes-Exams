# Scholarkit: Agent使用的基于网页实现的笔记与习题制作模板与技能

> **面向 AI Agent 与 Agent Skills 的网页端双语学习笔记（`笔记制作` / `课件笔记`）、主动回忆、FSRS 间隔重复与交互式模拟考卷（`习题制作` / `模拟卷` / `刷题`）开源模板与技能包。**

[![CI](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Vite 8](https://img.shields.io/badge/Vite-8-646cff)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6)

[English](README.md) | **简体中文**

---

**ScholarKit**（*Scholarkit: Agent使用的基于网页实现的笔记与习题制作模板与技能*）是一套专为 **AI Agent / Agent Skills** 打造的网页端 **双语学习笔记（`lecture-notes` / `笔记制作` / `课件笔记`）** 与 **交互式模拟考试（`mock-exam` / `习题制作` / `模拟卷` / `刷题`）** 工程模板与技能集合，原生集成 **KaTeX** 公式、**Shiki** 代码高亮、**Mermaid** 矢量图与 **FSRS** 间隔重复算法。

它将语义化课程 Markdown（`modules/*.md`）与 Zod 强校验题库 YAML（`exams/*.yaml`）编译为两类零外链产物：

1. **多课静态工作台（`dist/studio/`）** — 完整静态站点包，可直接本地预览或托管至 GitHub Pages / Cloudflare Pages。
2. **便携单文件离线 HTML（`dist/portable/portable.html`）** — 零外链自包含离线单文件，双击 `file://` 即开即用，完整内联数学字体、代码高亮、矢量图与本地插图。

除核心编译引擎与内置双语示范课（`courses/database-systems`）外，本仓库还在 [`skills/`](skills/) 下随附两个跨平台 **AI Agent 技能**（`lecture-notes-making` 与 `course-exam-making`），可配合 Codex、Claude Code、Antigravity 等智能体将课件与讲义自动制作成经过强校验的 ScholarKit 课程手册与大学级模拟考卷。

## 核心特性

### 1. 双语主动回忆自学工作台
- **构建期零运行时预渲染**：使用 `unified` + `katex@0.19` + `shiki` + `beautiful-mermaid` 在构建期静态预渲染数学公式、亮暗双主题代码高亮与矢量流程图；本地插图（`.png`/`.jpg`/`.webp`/`.gif`/`.svg`）自动 Base64 内联，离线单文件零外链可用。
- **四态双语透镜 × 解耦阅读模式**：自由组合 **精读 / 考前速记**、**全局一键挖空（`Alt+C`）**（`==答案::提示==`）、**四态语言透镜**（`纯英` / `英+中` / `双栏` / `仅中文`）与 **掌握度过滤**。知识卡在双栏模式下逐项顶部对齐，小节导读块 `::::bilingual` 采用清晰的无分割线上下两栏排布。
- **非阻塞可调分屏「对照放大」视图**：在讲义或考场中点击任意插图或 Mermaid 流程图，即可打开支持 `25%–400%` 滚轮锚点缩放与拖拽平移的**上下对照 / 左右对照 / 全屏**视图（含可拖拽比例分隔条），放大核查局部细节的同时正文、题干与答题快捷键全程实时可用。
- **教学级语义组件**：分步衰减例题（`:::example{fade="true"}`）、近邻概念对比矩阵（`:::compare`，行首 `[!]` 支持「仅突出核心差异」）、语义附注块（`:::pitfall`、`:::condition`、`:::intuition`、`:::proof`、`:::note`）、术语 Hovercard（`:term[...]{id="..."}`）、右侧不离场知识溯源抽屉与交互式先修依赖 DAG 图谱。
- **OKLCH 纸墨 / 石板双主题（零 FOUC）**：同步 `<head>` 主题脚本防闪烁、双字体栈切换与印刷友好样式。

### 2. 标准试卷单列模拟考场与间隔重复闭环
- **标准试卷单列全宽流（默认 `layout: above`）**：所有题目图文/流程图/代码材料均全宽清晰呈现于题干上方（向后兼容旧稿 `layout: side`），需要细看局部时一键进入非阻塞「对照放大」分屏，边看大图边作答不中断。
- **8 类完整题型**：支持 `single_choice`、`multi_choice`、`true_false`、`roman_combo`、`fill_blank`（单空或按空部分给分 `blanks[]`）、`code_trace`、`short_answer`、`composite`（自动判分填空与 Rubric 自评主观小问混合的综合大题）。
- **随堂练习 / 全真限时模考**：随堂练习逐题即时判分并展示逐选项中文排错理由；全真模考配备温和倒计时与考后多维诊断报告；自动保存未完成草稿并支持一键续答/重开；支持右键划除干扰项、三档置信度标记、双语 Rubric 逐条勾选自动算分及全键盘流（`1–4` / `A–D`、`J/K`、`F`、`?`）。
- **FSRS 间隔重复与离线检索**：内置 `ts-fsrs` 抽认卡（支持按模块、含薄弱点单元与卡片类型筛选）、错题与低置信度薄弱本、跨章穿插抽题、`MiniSearch` + `Intl.Segmenter` 离线中英 `Cmd+K` 分面检索，以及 **Dexie IndexedDB v2 + `localStorage`** 双保险本地持久化与 JSON / Chromium 本地文件绑定同步。

### 3. 随附 AI Agent 技能包
- [`skills/lecture-notes-making/`](skills/lecture-notes-making/SKILL.md)：将课件与讲义整理为 ScholarKit Schema v1.0 双语课程手册（`course.yaml` + `modules/*.md`），通过 `course_tools.py` 自动完成校验与 Studio + 便携单文件构建；搭配同级 `pdf-image-reader` 技能时可使用可选 OCR 桥接脚本 `prepare_lecture.py`。
- [`skills/course-exam-making/`](skills/course-exam-making/SKILL.md)：基于课程知识点命制大学闭卷水准模拟卷（`exams/*.yaml`）与防剧透独立蓝图，严格执行零稻草人干扰项与双语 Rubric 校验，通过 `exam_tools.py` 构建独立单卷离线 HTML 与整课同步包。
- **零配置跨平台引擎自动发现**：技能 Python CLI 自动按顺序解析 ScholarKit 引擎路径：`--engine-root` -> `SCHOLARKIT_ROOT` 环境变量 -> 自动识别 monorepo 根目录 -> 当前工作目录。

## 快速上手

### 环境要求
- **Node.js** `>= 22`
- **pnpm** `10+`
- **Python** `3.10+`（用于运行随附技能 CLI 与单元测试）

### 安装、校验、开发与双模构建

```bash
# 1. 克隆仓库
git clone https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams.git
cd ScholarKit-Agent-Notes-Exams

# 2. 安装依赖
pnpm install --frozen-lockfile

# 3. 静态校验全部课程 Schema、知识点锚点、本地插图与题库 Rubric 分值
pnpm run check

# 4. 启动本地实时开发工作台（http://localhost:5173）
pnpm run dev

# 5. 类型检查并构建 Studio 站点（dist/studio/）与便携单文件（dist/portable/portable.html）
pnpm run typecheck
pnpm run build
```

### 按单章或单卷定向导出离线单文件

```bash
# 导出指定章节离线单文件 HTML
pnpm exec tsx packages/compiler/index.ts portable --target module:mod-01-transactions
pnpm exec vite build --config vite.portable.config.ts

# 导出指定模拟卷离线单文件 HTML（自动内联关联知识卡供右侧抽屉不离场溯源）
pnpm exec tsx packages/compiler/index.ts portable --target exam:midterm-practice
pnpm exec vite build --config vite.portable.config.ts
```

## 使用随附 AI Agent 技能

### 方式一：在仓库内直接运行（零配置自动发现）

克隆并运行 `pnpm install` 后，在仓库内调用技能脚本无需传 `--engine-root`：

```bash
# 校验内置示范课与模拟卷
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/database-systems
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/database-systems --exam-id midterm-practice

# 初始化并构建任意外部课程工作区
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py init \
  --course-dir ./my-course/outputs \
  --id algorithms \
  --title-en "Algorithms" \
  --title-zh "算法设计与分析" \
  --code CS2040

python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py build --course-dir ./my-course/outputs
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py build --course-dir ./my-course/outputs --exam-id midterm-01
```

*（Windows PowerShell 如未映射 `python3`，可将命令中的 `python3` 替换为 `python`。）*

### 方式二：安装到 Agent 技能目录

将 `skills/lecture-notes-making` 与 `skills/course-exam-making` 复制或软链接为**同级目录**放入你的 Agent 技能目录（如 `~/.codex/skills/`、`~/.claude/skills/` 或 `<workspace>/.agents/skills/`），然后配置 `SCHOLARKIT_ROOT` 指向本机 `ScholarKit-Agent-Notes-Exams` 仓库路径：

```bash
# macOS / Linux
export SCHOLARKIT_ROOT="/path/to/ScholarKit-Agent-Notes-Exams"

# Windows PowerShell
$env:SCHOLARKIT_ROOT = "C:\path\to\ScholarKit-Agent-Notes-Exams"
```

也可以在单次执行时通过 `--engine-root /path/to/ScholarKit-Agent-Notes-Exams` 显式覆盖。

## 架构与目录结构

```text
ScholarKit-Agent-Notes-Exams/
├── .github/workflows/ci.yml      # GitHub Actions CI（verify：Node/pnpm + Python unittest）
├── courses/
│   └── database-systems/         # 内置合成双语示范课（2 章讲义 + 9 题全题型模拟卷）
├── docs/
│   └── authoring-guide.md        # ScholarKit Schema v1.0 讲义与题库编写规范
├── packages/
│   ├── schema/                   # Zod 数据契约与编译产物类型定义
│   └── compiler/                 # unified AST 编译器、静态预渲染管线与跨工作区 CLI
├── src/
│   ├── components/
│   │   ├── exam/                 # 单列全宽考场工作台、自动/Rubric 评分与考情诊断报告
│   │   ├── retention/            # 课程看板、ts-fsrs 抽认卡与错题薄弱本
│   │   ├── shell/                # AppShell、Cmd+K 检索面板与右侧知识溯源抽屉
│   │   ├── study/                # 知识卡、非阻塞分屏放大视图、图/表视口与先修 DAG 图谱
│   │   └── ui/                   # Radix / shadcn 基础交互原语
│   ├── engine/                   # Dexie 存储、FSRS 调度、MiniSearch、文件同步与全局状态
│   ├── entries/                  # Studio 与 Portable 双模构建入口
│   └── styles/                   # Tailwind v4 OKLCH 视觉令牌与打印样式
└── skills/
    ├── lecture-notes-making/     # 双语课程讲义 AI 技能、跨平台 CLI 与单元测试
    └── course-exam-making/       # 大学模拟考试 AI 技能、跨平台 CLI 与单元测试
```

| 目录 / 模块 | 职责说明 |
| :--- | :--- |
| [`packages/schema`](packages/schema/index.ts) | `course.yaml`、模块 Frontmatter、8 类题型、Rubric 与运行时编译包的 Zod 强校验契约 |
| [`packages/compiler`](packages/compiler/index.ts) | 单源真值编译器、挖空/术语提取、KaTeX/Shiki/Mermaid/插图静态打包及跨工作区 `workspace-cli.ts` |
| [`src/components/study`](src/components/study/MediaInspector.tsx) | 双语讲义视图、主动回忆挖空、非阻塞分屏「对照放大」、对比矩阵、分步例题与先修 DAG |
| [`src/components/exam`](src/components/exam/QuestionCard.tsx) | 单列全宽考场工作台、多空部分给分、分小问综合大题、Rubric 自评与考后多维诊断 |
| [`src/engine`](src/engine/study-context.tsx) | Dexie v2 + `localStorage` 双保险状态持久化、`ts-fsrs` 调度、中英检索与本地同步 |
| [`docs/authoring-guide.md`](docs/authoring-guide.md) | 面向作者与 AI 智能体的 Schema v1.0 完整语法速查指南 |
| [`skills/`](skills/) | 跨平台 `lecture-notes-making` 与 `course-exam-making` 技能包及自动化测试套件 |

## 验证与持续集成

每次推送或提交 PR 至 `main` 分支，GitHub Actions [`verify`](.github/workflows/ci.yml) 工作流均会在 `ubuntu-latest` 上自动执行以下全链路校验：

```bash
pnpm install --frozen-lockfile
pnpm run check
pnpm run typecheck
pnpm run build
python3 -B -X utf8 -m unittest discover -s skills/lecture-notes-making/tests -v
python3 -B -X utf8 -m unittest discover -s skills/course-exam-making/tests -v
```

## 开源许可

本项目基于 [MIT License](LICENSE) 开源。Copyright (c) 2026 Leon40818.
