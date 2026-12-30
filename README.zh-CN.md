# Scholarkit: Agent使用的基于网页实现的笔记与习题制作模板与技能

> **将高密度课件与 PDF 一键转化为零外链、可交互的网页端双语自学笔记（`笔记制作` / `课件笔记` / `双语学习笔记`）与大学级模拟考试刷题平台（`习题制作` / `模拟卷` / `模拟考卷` / `刷题`）——基于 React 19、Vite 8、Tailwind v4、KaTeX、Shiki、Mermaid、FSRS，并随附跨平台 AI Agent Skills（`lecture-notes-making` 与 `course-exam-making`）。**

[![CI](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Vite 8](https://img.shields.io/badge/Vite-8-646cff)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6)
![FSRS](https://img.shields.io/badge/间隔重复-ts--fsrs-10b981)
![零外链离线](https://img.shields.io/badge/离线产物-零外链单文件HTML-f59e0b)

[English](README.md) | **简体中文**

---

<p align="center">
  <img src="docs/assets/showcase/01-hero-study-split.png" alt="ScholarKit 双栏精读工作台实机全景：多课切换、1–5 级数字熟练度条、顶置个人批注预览栏、KaTeX 公式、主动回忆挖空、术语浮窗与右侧 5 色加权熟练度目录" width="100%" />
  <br />
  <em>内置示范课 <code>AI301：Transformer 架构与大模型推理系统</code> 实机浏览器截屏——逐项顶部对齐的双栏双语知识卡、<code>1–5</code> 级数字熟练度评分条、顶置个人批注预览栏、构建期 KaTeX 公式、交互式挖空，以及右侧 5 色大纲与加权均分进度条。</em>
</p>

## 为什么选择 ScholarKit？

**ScholarKit**（*Scholarkit: Agent使用的基于网页实现的笔记与习题制作模板与技能*）专为打通「原始课件 PDF &rarr; 高质量双语学习笔记（`lecture-notes`）&rarr; 实战刷题模考（`mock-exam`）&rarr; FSRS 科学巩固」全链路而生。不同于静态 Markdown 文档或传统 PDF 阅读器，ScholarKit 将**强类型网页编译引擎**与两套经过深度打磨的 **AI Agent Skills**（`lecture-notes-making` &amp; `course-exam-making`）合二为一，开箱适配 **Codex**、**Claude Code**、**Antigravity** 等主流编程智能体。

只需把课程课件 PDF 或讲义交给 AI Agent，ScholarKit 即可将语义化 Markdown（`modules/*.md`）与 Zod 强校验题库 YAML（`exams/*.yaml`）编译为**两类零 CDN 零外链产物**：

1. **多课静态工作台（`dist/studio/`）** — 完整多课程交互式网页应用，支持本地实时预览（`pnpm run dev`）或零成本部署至 GitHub Pages / Cloudflare Pages。
2. **便携单文件离线 HTML（`dist/portable/portable.html`）** — 完整内联 KaTeX 数学字体、Shiki 亮暗双主题代码高亮、Mermaid 矢量 SVG 与 Base64 本地插图，双击 `file://` 断网即开；并支持按**单章讲义**或**单套模拟卷**定向切片导出。

---

## 端到端三阶段学习闭环

ScholarKit 以「单源真值」贯穿提取重点、精读记忆与实战检验三大阶段，无需手工维护多份材料：

```mermaid
flowchart LR
  subgraph S1["阶段 1 · 提取课件重点 (lecture-notes-making)"]
    A1["原始课件 PDF / 讲义"] --> A2["按需 OCR 与局部看图核查<br/>prepare_lecture.py / pdf-image-reader"]
    A2 --> A3["权威教材交叉核验<br/>自动标出课件勘误与边界"]
    A3 --> A4["原子概念分层 (core/important/bg)<br/>+ 先修依赖 DAG 建模"]
  end

  subgraph S2["阶段 2 · 制作与精读双语笔记 (Study Workbench)"]
    B1["Schema v1.0 语义 Markdown<br/>modules/*.md + course.yaml"] --> B2["构建期零运行时静态预渲染<br/>KaTeX · Shiki · Mermaid · Base64"]
    B2 --> B3["四态双语透镜 × 考前速记<br/>全局挖空 (Alt+C) · 术语浮窗 · 组件"]
  end

  subgraph S3["阶段 3 · 实战刷题与科学巩固 (Exam & Retention)"]
    C1["Zod 强校验题库 YAML<br/>8 类全题型 + 防剧透独立蓝图"] --> C2["随堂练习 / 全真限时模考<br/>对照放大 · 划除干扰项 · 双语 Rubric"]
    C2 --> C3["多维考情诊断与长效巩固<br/>ts-fsrs · 错题薄弱本 · Cmd+K · DAG"]
  end

  A4 --> B1
  B3 -. "conceptIds 锚点回链与不离场抽屉" .-> C1
  C3 -. "薄弱点直达讲义与 FSRS 调度闭环" .-> B3
```

---

### 阶段 1：提取课件重点（AI Agent 自动化精炼）

随附的 [`lecture-notes-making`](skills/lecture-notes-making/SKILL.md) 技能引导 AI Agent 按大学助教级标准处理课件，而非简单罗列摘要：

- **按需 OCR 与低上下文开销读图**：同级安装 `pdf-image-reader`（及可选 `image-detail-inspector`）时，`scripts/prepare_lecture.py` 先顺序完成分页文本提取（`prepare -> extract`），仅在文本暴露复杂公式、架构图或待核细节时才按页渲染裁剪放大；若已有可读文本/Markdown 讲义，则直接零依赖启动。
- **教材交叉核验与课件勘误标注**：主动对照权威教材或经典论文核实定义、推导前提与边界条件，明确标注课件中的笔误、符号歧义与口语化省略，不盲目复读错误。
- **原子概念分层与先修图谱建模**：将知识点拆分为可独立回忆的 `::::concept` 原子卡，标注 `core` / `important` / `background` 优先级与 `prereqs` 先修关系；同时内置**零废话考前速记合集（Cram Synthesis）**模式，直接从同一份源稿切换，避免重复整理。
- **严格「英文完整主线 + 中文忠实对照」**：强制通过「隐藏中文」自检——单看英文即可应对全英文授课与闭卷考试，中文与英文逐条一一对应，实现双栏模式下的精准顶部对齐。

<details>
<summary><strong>可直接复制粘贴的 Codex / Claude Code / Antigravity 真实提示词示例</strong></summary>

**1. 从原始课件 PDF 制作双语周讲义与离线网页：**
```text
请使用 $lecture-notes-making 技能，将 ./slides/week03-transformers.pdf 整理为 ScholarKit 双语模块，写入 ./my-course/outputs。
请对照 Vaswani et al. (2017) 交叉核查缩放点积方差推导与因果掩码细节，显式标出课件中任何笔误，建模与前序章节的先修依赖 DAG，并执行 check 与双模构建（Studio 站点 + 便携离线 HTML）。本次先不出习题。
```

**2. 一键汇总零废话考前速记合集：**
```text
请以「知识点合集与考前速记」模式调用 $lecture-notes-making，基于 ./my-course/outputs/modules/ 第 1–4 周讲义生成 99-exam-revision.md。
仅保留可独立回忆的定义、核心公式、必要条件、近邻对比矩阵与易错警示，省去背景铺垫，保留原有勘误与页码来源，随后运行 check 与 build。
```

**3. 基于已有双语讲义命制全真大学模拟考卷：**
```text
请使用 $course-exam-making 技能，针对 ./my-course/outputs 的 mod-01 和 mod-02 命制一套 35 分钟标准难度（standard）大学闭卷模拟卷。
独立保存防剧透命题蓝图，图示统一采用 layout: above，覆盖客观题、多空填空、代码追踪与分小问 Rubric 综合大题，严格零稻草人干扰项并写全逐选项中文排错理由，最后校验并构建独立单卷离线 HTML。
```

</details>

---

### 阶段 2：制作与精读高质量双语笔记（主动回忆工作台）

编译生成的每章讲义都是高度可交互的主动回忆工作台，语言呈现、考点筛选与阅读舒适度彼此正交解耦：

<p align="center">
  <img src="docs/assets/showcase/demo-bilingual-recall.gif" alt="交互演示：四态双语透镜切换、Alt+C 全局挖空主动回忆、1–5 级数字熟练度点击实时推进加权进度条，以及顶置个人批注一键展开自动聚焦与收起预览栏" width="100%" />
  <br />
  <em><strong>四态双语透镜 × 主动回忆挖空 × 1–5 级熟练度 × 顶置批注：</strong>自由切换 <code>英+中</code>、逐项顶部对齐 <code>双栏</code> 与 <code>纯英</code> 视图；按 <code>Alt+C</code> 全局挖空自测；点击 <strong><code>1–5</code> 级数字熟练度</strong>实时推进右侧加权进度条与均分；一键展开<strong>顶置行内个人批注</strong>（标题下方即时展开并自动聚焦），输入后再次点击开关即收起为精致预览条。</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/demo-theme-and-widgets.gif" alt="交互演示：对比矩阵核心差异过滤、分步衰减例题逐步揭晓、术语双语 Hovercard 与 OKLCH 浅深主题及衬线字体切换" width="100%" />
  <br />
  <em><strong>教学级交互组件 × 阅读人体工学：</strong>在 <code>:::compare</code> 对比矩阵一键开启 <code>[!]</code> 核心差异过滤、逐阶推进 <code>:::example{fade="true"}</code> 分步数值例题、悬停 <code>:term</code> 查看双语术语卡，并流畅切换 OKLCH 纸墨浅色 / 石板深色主题与编辑衬线字体。</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/03-pedagogical-components.png" alt="结构化教学组件截图：对比矩阵、分步衰减数值追踪例题与易错警示块" width="100%" />
  <br />
  <em><strong>结构化教学语义块实景：</strong>近邻概念对比表、分步衰减数值追踪例题（已展开 <code>1 / 4 步</code>）与高对比度 <code>:::pitfall</code> 易错反例剖析——全部由清晰易读的语义化 Markdown 自动编译而成。</em>
</p>

#### 标旗快速定位 × 多分组自定义收藏夹 × 零后端 BYOK AI 助教

在保持**纯静态、零后端、零外链离线**架构的前提下，ScholarKit 现已补齐个人考点归档与课程级 AI 伴读闭环：

<p align="center">
  <img src="docs/assets/showcase/demo-ai-flags-collections.gif" alt="AI301 实机交互录屏：卡片一键标旗与右侧大纲实时出现旗标导航、多分组下拉归档至考前必背、正文划词弹出 SelectionAskBar、点击通俗解释滑出零模糊 AI 助教流式渲染 KaTeX 公式与参考笔记胶囊、点击胶囊切至原知识溯源再切回保留对话，最后打开我的收藏夹多分组工作台" width="100%" />
  <br />
  <em><strong>标旗 × 收藏夹 × 划词 AI 助教全链路实机演示：</strong>一键为知识卡标旗（卡片徽章与右侧大纲旗标实时同步）&rarr; 展开悬浮分组选择器加入自定义收藏夹 <code>考前必背</code> &rarr; 在正文划选难点唤起 <code>SelectionAskBar</code> &rarr; 点击 <code>通俗解释</code> 滑出零模糊 <code>AI 助教</code> 并基于课程笔记 RAG 流式输出 KaTeX 公式讲解 &rarr; 点击 <code>参考笔记</code> 胶囊跳转 <code>原知识溯源</code>，切回 <code>AI 助教</code> 对话完好保留 &rarr; 进入 <strong>我的收藏夹</strong> 集中冲刺复习。</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/10-collections-and-flags.png" alt="浅色主题 AI301 我的收藏夹工作台：展示全部已收藏、全部已标旗、默认重点收藏与自定义色标分组，顶部一键发起本组 FSRS 记忆卡抽背与按本组考点组卷刷题，组内薄弱与标旗筛选，以及带标旗、1–5 熟练度和顶置批注的完整交互知识卡" width="100%" />
  <br />
  <em><strong>多分组自定义收藏夹与标旗工作台（<code>我的收藏夹</code>）：</strong>将高频考点与易错公式归档到自定义色标分组（<code>重点收藏</code>、<code>考前必背 · 公式推导</code>、<code>推理系统高频</code>），与虚拟视图 <code>全部已收藏</code>、<code>全部已标旗</code> 无缝切换；支持组内筛选<code>仅看薄弱 1–3分</code> / <code>仅看已标旗</code>，并直接针对本组一键启动<strong>仅抽本组 FSRS 记忆卡</strong>或<strong>按本组考点组卷刷题</strong>。</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/11-ai-tutor-sidebar.png" alt="浅色主题 AI301 讲义在左侧保持 100% 清晰零模糊，右侧停靠 540px 非阻塞双标签侧边栏（AI 助教激活），展示供应商与模型徽章、已启用的笔记 RAG 开关、划词语境引文卡片、可点击的参考笔记胶囊，以及带清晰 KaTeX 数学公式的流式结构化双语讲解" width="100%" />
  <br />
  <em><strong>零模糊自带 API 的 AI 助教侧边栏 × 零后端笔记 RAG：</strong>右侧可调宽双标签侧边栏（<code>原知识溯源 | AI 助教</code>）与左侧讲义并排停靠、全程零遮罩无模糊；划选文本自动锁定聚焦引文卡片，客户端 <code>MiniSearch</code> 课程笔记 RAG 自动检索相关知识点与术语表，在流式 XSS 安全 KaTeX 回复上方附上可点击的<strong><code>参考笔记</code></strong>溯源胶囊。</em>
</p>

- **纯净 5 色 Lightroom 标旗 × 鼠标优先双控线性复选筛选（`5色标旗 × 双控组合筛选`）**：通过视口自适应弹窗（`FlagPickerPopover`）为任意知识卡标注**红 / 黄 / 绿 / 蓝 / 紫** 5 色旗标（支持键盘 `1–5` 快选，旧版单色标旗自动无损迁移至黄旗）；直接从顶栏鼠标优先双控开关（`topbar-filter-toggle` 或 `\`）展开 **5 组正交线性复选框筛选栏**（5 色旗标、`1–5` 熟练度与未评估切换、优先级、`有批注`/`有错题`/`待复习FSRS` 学习信号、自定义收藏夹），并与 `Cmd+K` 命令面板的 **4 组线性复选框**保持一致体验，支持保存筛选预设并直接对命中子集一键启动 FSRS 抽背、组卷刷题或 AI 串讲。
- **多分组自定义收藏夹（Multi-Group Custom Collections）**：卡片右上角采用双段式书签控件——左侧一键加入/移出默认 `重点收藏`，右侧小箭头展开视口自适应 Portal 分组选择器（支持多选归档与行内即时新建收藏夹）；配合独立 `我的收藏夹` 工作台，一键针对任意分组或已标旗集合启动定向 **FSRS 抽背**与**按考点组卷刷题**。
- **v2.2 工业级净室 AI 服务商工作台 × 清除上下文 × 响应遥测（Cherry 启发净室 MIT 实现）**：受 Cherry Studio 架构与 UX 启发并以 100% 原创 MIT TypeScript/React 净室实现，`AiSettingsDialog` 全面升级为 **Master–Detail 供应商配置工作台**，原生支持 **4 大协议**（**OpenAI Chat**、**OpenAI Responses**、**Google Gemini**、**Anthropic Claude**）及主流官方/云托管/本机 Ollama 与 LM Studio 模板——具备协议感知端点 URL 自动归一化与 `#` 原样覆写实时预览、**多 API Key 轮询池**与分 Key 并发健康检查、在线 `/models` 列表拉取与家族分组/能力标签（`推理`/`视觉`/`函数调用`/`免费`）、采样参数显式开关（`temperature`/`top_p`/惩罚项按需发送）、`-1` 不限输出 Token、思考参数与自定义 `extra_body`/请求头 JSON，以及 **4 层首包前容灾故障转移**（思考参数 400 自动修复 &rarr; 同渠道多 Key 切换 &rarr; 瞬时退避重试 &rarr; 跨渠道/跨模型备用切换）。在零模糊 IndexedDB v5 多会话侧边栏中，新增非破坏性**「清除上下文」分割线**、实时 **`TTFT` / 总耗时 / `tokens/s` 响应遥测**、**PDF 式 AI 回答划词批注**、带**学习遥测自动降温静音**的轻量**个人记忆库**、针对 **KV Prefix Cache** 优化的**拓扑感知双通道混合 RAG** 及 **7 种内置教学模式**；API Key 严格隔离在 `localStorage` / `sessionStorage`，绝不写入 IndexedDB 或导出快照，并支持可选同源 `/api/ai-proxy`（含安全 `GET /models`）。
- **v3.0 上下文窗口监控与结构化压缩 × 缓存遥测 × AI-to-FSRS 薄弱闭环 × 零依赖 SVG 学习分析**：
  - **上下文窗口监控与 ACV 启发式结构化压缩/复水（Compaction / Rehydration）**：在 AI 助教内置实时 Token 预算指示器（`当前预算` / `模型上限` 与分项拆解），支持一键或高水位触发结构化压缩、代码围栏与 KaTeX 公式自动闭合、防死循环保护（Stall Guard）及降级/LLM 重建复水。
  - **SiliconFlow / DeepSeek `stream_options.include_usage` 与 4 协议缓存命中遥测**：为 OpenAI 兼容流式请求自动开启真实 Usage 回报（遇 HTTP 400 自动兼容降级修复），跨 4 大协议统一统计 Prompt Cache 命中率与会话加权缓存节省。
  - **AI-to-FSRS 非破坏性优先调度闭环与双标签薄弱本**：汇聚 4 类薄弱信号（AI 误区记忆、错题与蒙对题、低熟练度 `1–3` 分、FSRS 困难/重来记录），在双标签 `错题与薄弱本`（`错题与存疑` + `薄弱知识点`）中统一管理，并**在不修改 `cardJson` 调度状态的前提下**按紧迫度加权排序 FSRS 复习队列。
  - **Dexie v5 学习分析日志 × 7 张零依赖 SVG 图表 × BYOK AI 诊断报告**：全本地记录学习/抽背/考试/AI 事件日志，在 `学习分析` 看板中以 4 张有限值 KPI 卡片 + **7 张纯手写零依赖响应式 SVG 图表**直观呈现活跃热力图、遗忘/可提取率曲线与能力分布，支持一键复制诊断数据包与可选 BYOK AI 诊断报告。
- **v3.1 Nord 深色主题 × 可交互自定义快捷键 × 侧边栏可发现存储设置入口**：
  - **Nord 极夜 / 雪暴 / 霜冻深色主题**：深色模式全面升级为统一的 **Nord** 色板（极夜底色 `#2E3440`、浮层 `#3B4252`、雪暴正文 `#D8DEE9`、霜冻主强调 `#88C0D0`），在知识卡、Shiki 代码块、SVG 学习图表、弹窗与轻提示中保持柔和而清晰的视觉对比度。
  - **可交互自定义快捷键与作用域冲突检测**：将 `ShortcutHelpDialog`（`?`）升级为可搜索的快捷键定制工作台，支持实时按键组合录制、**作用域感知冲突检测**（一键替换冲突绑定或取消）、单项与全局恢复默认，并将自定义方案持久化至 `localStorage`。
  - **侧边栏可发现存储设置入口**：将左下角 `storage-status-badge` 升级为清晰的两行可点击设置卡片，直观展示当前存储模式与切换提示，点击后直接打开 `ExportCenterDialog` 的**「保存方式与挂载」**标签页（含双栏存储模式总览）。
- **v3.2 统一 AI 作曲框 × 全组件双语堆叠 × 可扩展界面国际化 × 13 套主题工坊 × 三域精细排版**：
  - **统一 AI 作曲框引文托盘与可拖拽高度**：将划词引文与追问片段统一收束至输入框上方的可关闭引文托盘（`ai-composer-context-tray`），搭配舒适 `14px` 编辑字号与顶部拖拽手柄（`ai-composer-resize-handle`），实时调节并持久化输入框高度。
  - **全组件双语堆叠渲染（`::::compare` / `::::example` / 全提醒块）**：将 `:::en` / `:::zh` 双语成对结构全面扩展至对比矩阵、分步衰减例题及全部提醒/证明块（`::::pitfall`、`::::condition`、`::::intuition`、`::::proof`、`::::note`），在 `英+中` 与 `双栏` 模式下呈现清晰的上英下中堆叠对照（`data-bilingual-stacked="true"`），在 `纯英` / `仅中文` 模式下纯净单语呈现。
  - **可扩展界面国际化（`zh-CN` / `en`）**：内置零依赖强类型多语言字典（`src/lib/i18n.ts`）与顶栏一键语言切换按钮（`ui-locale-toggle`），全面覆盖侧栏导航、弹窗、AI 助教、模拟考场、FSRS 闪卡与学习分析界面，并与笔记内容语言透镜完全解耦。
  - **Antigravity 启发 13 套多主题与自定义色种工坊（`AppearanceDialog`）**：通过外观按钮（`open-appearance-btn`）提供 **5 套精选浅色主题**（Paper Light、Catppuccin Latte、Everforest Light、Gruvbox Light、Solarized Light）与 **8 套精选深色主题**（Nord、Tokyo Night、Catppuccin Mocha、One Dark Pro、Dracula、Everforest Dark、Gruvbox Dark、Vesper），并支持亮/暗分模式自定义**背景 / 前景 / 主色**十六进制色种实时派生与零 FOUC 持久化。
  - **三域精细字体排版 + 双档独立字号**：分别独立配置**正文讲义**（5 套精选字体栈）、**AI 助教对话**（4 套字体栈，支持跟随正文）与**代码等宽**（5 套编程字体栈），并支持**讲义正文**与 **AI 对话** 各自独立的 4 档字号调节（紧凑 / 标准 / 舒适 / 大号）。
- **v4.0 现代 AI 工作台 × 三级混合 RAG × 行内 `[S#]` 引文回跳 × 图解/生图 × VOSviewer 语义气泡图谱 × 通用知识库**：
  - **现代 AI 工作台与思考强度能力守卫**：将 `AiTutorPanel` 模块化解耦至 `tutor/` 子模块（含 `React.memo` 消息卡），新增自适应左侧对话栏（`<680px` 覆盖抽屉 / `>=680px` 常驻分栏 + 5 秒删除撤销）、38px 单行顶栏、按供应商分组且带能力守卫的**内联模型快切器与 6 档思考深度滑块**、**6 核心专家模式 × 3 组风格滑块 × 6 个可挂载 `/` 技能**，以及**双轨自动记忆**（KV 缓存友好的 Track A `<learner_profile>` + 经凭据清洗与原话核验的 Track B，支持 `staging` 待审核箱 / `auto_safe` 自动安全入库切换及 `ai_memories` / `prompt_presets` 独立导出切片）。
  - **双区划词工具条（离线标注区 | AI 预填区）**：左侧离线标注区无需 AI 即可使用 3 色持久化正文荧光笔、快捷笔记与 `+ 个人完形卡片`；右侧 AI 预填区（`问 AI` / `解释` / `对比` / `出题`）全部严格仅预填输入框与引文托盘，绝不自动发出网络请求。
  - **三级混合 RAG 与行内 `[S#]` 精确引文回跳**：Tier 0 全块离线混合检索（中文二元切词 + 英文词干 + 代码驼峰/下划线拆分 BM25+、Top-3 多跳图谱扩散、MMR 去重与低置信度拒答守卫）+ Tier 1 `.skemb` Int8 预计算向量 + Tier 2 自带向量 API（支持一键复用当前对话供应商如硅基流动 `BAAI/bge-m3` 或独立配置自定义 Embedding API）；AI 回复中的 `[S#]` 引用胶囊支持 3 行悬停预览、点击跳至左侧源码块（含折叠块临时揭示）以及浮动 `返回原阅读位置`（`Alt+←`）回跳栈。
  - **AI 内联 Mermaid、隐私门控 PlantUML 与两阶段概念配图**：AI 回复中的 Mermaid 代码块按需懒加载本地 `beautiful-mermaid` 渲染（构建期自动剥离远程 Google Fonts 保持零静默外联），支持分屏放大、下载 SVG 与「让 AI 修复」；PlantUML 默认严格离线隐私门控并支持一键转为本地 Mermaid；独立生图 API 面板支持两阶段提示词确认与 `IndexedDB` LRU WebP 缓存。
  - **双视图知识图谱（先修依赖 DAG ⇄ VOSviewer 语义气泡网络）**：一键在拓扑依赖链（DAG）与确定性 Louvain 聚类 + ForceAtlas2/VOS 双向语义气泡网络之间切换，内置气泡大小 / 气泡着色 / 连线阈值 3 项学术可视化编码控件、悬停共现证据浮窗与点击「让 AI 讲解该簇」。
  - **非课程通用知识库（`kbType`）与全人群学习闭环**：支持 `course` / `technical` / `project_log` / `adr` / `research` 知识库类型、6 类有向语义关系（`prereq` / `extends` / `contrasts` / `supersedes` / `implements` / `relates`）与自动 `supersededBy` 过时决策警示、`:::adr` 与 `:::postmortem` 容器、Shiki 代码行号/高亮/Diff 样式、错题本与收藏夹日期记录/区间筛选/多维排序、零漂移右侧抽屉锚定、考前倒计时只读冲刺模式、个人自定义闪卡与补充卡片，以及跨知识库 `Cmd+K` 全局检索。
- **中性优先层级 × 100% 线性图标 × 独立侧栏折叠 × 三档响应式**：全站贯彻克制的中性优先视觉体系、**单主操作（Single Primary CTA）层级**与 **100% Lucide 线性图标规范（零 Emoji 图标）**；左右侧栏支持独立折叠（`[` / `]`），覆盖全流程键盘快捷键（`j`/`k`、`1–5`、`f`、`b`、`n`、`a`、`?`），并完整适配 **Desktop / Tablet / Mobile 三档响应式布局**。
- **三标签导出与备份中心 × 精细筛选导出 × 本地文件挂载（`ExportCenterDialog`）**：支持按数据类别精细勾选导出/恢复**模块化 JSON 备份**（严格剔除 API Key）、按**组合筛选条件精细过滤**并生成经凭据脱敏与 Token 估算的 **AI Markdown 学习数据包**（三大内置模板），并新增 Tab 3 **File System Access API 本地文件挂载**，支持写回自动同步与**「仅本地文件」隐私模式**（将数据仅保留在挂载的本地磁盘文件中）。

#### 完整教学语法速查表（Schema v1.0）

| 语义指令 / 语法 | 前端教学交互作用 | 编译器自动化处理 |
| :--- | :--- | :--- |
| `::::concept{id titleEn titleZh priority prereqs src}` | 原子知识卡（`core` / `important` / `background`），内含 `:::en` 与 `:::zh` | 自动生成双栏逐项对齐行、侧栏目录、掌握度状态、DAG 节点、`Cmd+K` 索引与抽屉溯源卡片 |
| `::::bilingual` | 小节导读与卡外因果衔接（`:::en` + `:::zh`） | 双栏模式下无分割线上下排布，与知识卡清晰区分；速记（Cram）模式下自动隐藏 |
| `==答案::提示==` | 行内主动回忆挖空位与可选线索 | 同步驱动 `Alt+C` 全局/单卡挖空测试，并自动抽取为 **FSRS 挖空抽认卡** |
| `:term[术语]{id="glossary-id"}` | 行内专业术语双向锚点 | 渲染 Radix 交互式双语 **Hovercard**，展示简明中英定义并一键跳至所属知识卡 |
| `::::compare` + 行首 `[!]` | 近邻概念双语对比矩阵（配对 `:::en` / `:::zh` GFM 表格，兼容旧版 `:::compare`） | `英+中`/`双栏` 呈现上英下中堆叠单元格（`纯英`/`仅中文` 纯净单语），并支持一键 **「仅突出核心差异（`[!]`）」** 过滤 |
| `::::example{fade="true" kind="..."}` | 双语分步衰减例题（`worked` / `trace` / `derivation` / `case`，配对 `:::en` / `:::zh`） | 自动将有序步骤拆分为同步双语逐阶揭晓检查点，附带关联知识点胶囊标签 |
| `::::pitfall` / `::::condition` / `::::intuition` | 双语易错警示、适用边界条件与直觉类比块（`:::en` + `:::zh`） | 双语模式下自动堆叠 EN+ZH、`纯英`/`仅中文` 单语切换；兼顾精读理解与考前避坑 |
| `::::proof` / `::::note` | 双语严格数学证明与补充说明（`:::en` + `:::zh`） | `::::proof` 默认折叠收起保持版面清爽，需要推导细节时一键展开 |
| `$...$` / `$$...$$` | 行内与块级 LaTeX 数学公式 | **构建期 `katex@0.19` 静态预渲染**——零运行时公式 JS，离线字体完整内联 |
| `` ```lang `` 围栏代码 | 多语言代码与伪代码片段 | **构建期 `shiki` 亮/暗双主题静态高亮** + 前端一键复制 |
| `` ```mermaid caption="..." `` | 架构图、流程图与状态机图 | **构建期 `beautiful-mermaid` 双主题内联 SVG** + 滚轮缩放/拖拽 + 非阻塞分屏放大 |
| `![图注](assets/fig.svg)` | 本地课程或题目插图（`.png`/`.jpg`/`.webp`/`.gif`/`.svg`） | **构建期自动 Base64 离线内联** + 文件存在性强校验 + 一键「对照放大」 |

---

### 阶段 3：实战刷题与科学巩固闭环（考场 × 诊断 × FSRS）

需要以考促学时，[`course-exam-making`](skills/course-exam-making/SKILL.md) 基于真实讲义命制大学闭卷水准模拟卷（`exams/*.yaml`），独立保存防剧透命题蓝图，严格执行**零稻草人干扰项**与 Zod 总分闭合校验，并在贴近真实试卷体验的考场中作答：

<p align="center">
  <img src="docs/assets/showcase/demo-split-zoom-exam.gif" alt="考场交互演示：单列全宽试题插图一键进入非阻塞对照放大分屏、右键划除干扰项、逐选项中文排错解析，以及右侧零模糊非阻塞知识溯源抽屉实时拖拽拓宽展开对比表" width="100%" />
  <br />
  <em><strong>标准试卷单列流 × 对照放大 × 非阻塞可调宽知识抽屉：</strong>单列全宽图示一键展开为上下/左右分屏放大视口（最高 <code>400%</code>），实时右键划除干扰项、提交判分并查看逐选项中文 <code>rationaleZh</code>，随后在右侧并排停靠<strong>零模糊、零锁死的知识溯源抽屉</strong>并向左实时拖拽边界拓宽，完整舒展关联对比矩阵的同时保持左侧考题全程清晰可交互。</em>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/04-exam-split-zoom.png" alt="左右分屏对照放大 151% 与右侧实时已判分单选题及逐选项中文排错解析" width="100%" />
      <br />
      <strong>非阻塞左右分屏对照放大（151%）× 逐选项排错</strong><br />
      <sub>左侧支持游标锚点缩放、拖拽平移与比例分隔条，放大看清架构图每个数值与箭头的同时，右侧实时审题作答并核对每个错误选项的中文排错解析（<code>rationaleZh</code>）。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/05-exam-rubric-composite.png" alt="综合大题主观小问作答区、双语参考答案与可逐条勾选自动计分的 4/4 分 Rubric 评分标准" width="100%" />
      <br />
      <strong>分小问综合大题 × 双语 Rubric 勾选自动算分</strong><br />
      <sub>同一道 <code>composite</code> 大题可混合自动判分填空与主观推导小问，提供完整英文参考答案、可折叠忠实中文译文对照，逐条勾选评分点即自动汇总得分（<code>4 / 4 分</code>）。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/09-context-drawer-side-by-side.png" alt="左侧已判分模拟题与逐选项中文排错解析并排停靠右侧 620px 零模糊可拖拽知识溯源抽屉，清晰呈现 1–5 数字熟练度控制条、顶置个人批注预览栏与完整展开的 4 列 MHA vs. GQA vs. MQA 对比矩阵" width="100%" />
  <br />
  <em><strong>零模糊、零锁死并排停靠的可调宽知识溯源抽屉（ContextDrawer）：</strong>点击任意知识点标签即可在右侧并排展开原知识卡与关联对比表，左侧考题/讲义全程零遮罩、可自由滚动与交互；左边界支持 <code>360px</code>–<code>72vw/1080px</code> 顺滑拖拽调宽并跨会话持久化记忆，借助 CSS <code>@container</code> 容器查询自动适配全宽卡片标题、<code>1–5</code> 熟练度条、顶置个人批注预览/编辑区与宽幅 <code>ComparisonMatrix</code> 表格，并内置抽屉内先修链路回退导航（<code>← 返回上一条</code>）。</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/06-exam-diagnostics.png" alt="考后多维考情诊断报告：总分、最耗时题定位、按知识点薄弱排序与按认知维度能力诊断" width="100%" />
  <br />
  <em><strong>考后多维考情诊断报告：</strong>自动呈现得分率、最耗时题预警、认知能力维度剖析（<code>Understanding</code> / <code>Application</code> / <code>Analysis</code>）、点击直接弹抽屉复习的薄弱知识点排序，以及一键<strong>仅重刷错题与存疑题</strong>。</em>
</p>

#### 考场核心能力一览
- **完整覆盖 8 类题型**：`single_choice`（单选）、`multi_choice`（多选）、`true_false`（判断）、`roman_combo`（罗马数字组合）、`fill_blank`（单空或按空部分给分 `blanks[]`）、`code_trace`（代码追踪）、`short_answer`（简答）、`composite`（自动判分填空与主观 Rubric 混合的分小问综合大题）。
- **随堂练习 vs. 全真限时模考**：随堂练习逐题即时反馈、提示与逐选项中文排错理由；全真模考配备温和倒计时、交卷前隐藏答案，交卷后生成多维诊断报告。
- **高效率考试交互细节**：未交卷草稿自动保存并支持一键续答、右键点击选项划除干扰项、三档置信度标记（`sure` 笃定 / `unsure` 模糊 / `guess` 蒙的）、题目标旗复核、以及全键盘作答流（`1–4` / `A–D` 选答、`J/K` 切题、`F` 标旗、`?` 查看快捷键面板）。
- **零模糊非阻塞可调宽知识抽屉**：点击题目关联的知识点胶囊即可右侧并排停靠原 `KnowledgeCard` 与关联对比矩阵，**无背景遮罩模糊、不锁死左侧题目交互**；支持拖拽左边界在 `360px`–`72vw/1080px` 间调宽并自动持久化，经 CSS `@container` 查询自适应宽表与双栏排版，抽屉内连续追踪先修概念时可随时点击 `← 返回上一条` 回退。

#### FSRS 间隔重复、离线双语检索、先修图谱与总控看板

每道错题、低置信度「蒙对」题与讲义挖空都会自动汇入长效记忆闭环：

<p align="center">
  <img src="docs/assets/showcase/demo-fsrs-search-graph.gif" alt="巩固闭环交互录屏：Cmd+K 离线中英检索直达知识卡、交互式先修依赖 DAG 图谱与 FSRS 间隔重复抽认卡评分" width="100%" />
  <br />
  <em><strong>检索 &rarr; 图谱 &rarr; 间隔重复闭环：</strong><code>Cmd+K</code> 毫秒级离线中英分面检索（<code>MiniSearch</code> + <code>Intl.Segmenter</code>）直达知识卡，在先修依赖 DAG 中理清知识脉络，再由 <code>ts-fsrs</code> 按遗忘曲线精准安排抽认卡复习。</em>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/02-dashboard-overview.png" alt="课程总控看板：1分–5分与未评估 6 枚可点击直达芯片、均分与加权熟练度卡片、今日到期 FSRS 记忆卡、未攻克错题与蒙对数、最高模考得分与分周加权进度条" width="100%" />
      <br />
      <strong>5 级熟练度总控看板 &amp; 跨章穿插抽题（Interleaving）</strong><br />
      <sub>顶部 6 枚 <code>1分–5分 + 未评估</code> 芯片一键按档直达讲义，一目了然呈现全课加权熟练度与均分（<code>/ 5</code>）、到期 FSRS 卡片数、错题/蒙对库存与分章进度条；并支持启动跨章穿插抽题强化迁移提取。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/07-fsrs-flashcards.png" alt="FSRS 间隔重复抽认卡界面：按模块与卡片类型筛选、正面挖空提示、背面参考答案与四档科学间隔按钮" width="100%" />
      <br />
      <strong><code>ts-fsrs</code> 科学间隔重复抽认卡</strong><br />
      <sub>支持按章节、薄弱单元与卡片类型（核心概念 / 挖空回忆 / 错题回炉）精准筛选，正面提示 + 背面参考对照，提供四档动态间隔评分（<code>重来</code> / <code>困难</code> / <code>记得</code> / <code>轻松</code>）。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/08-knowledge-graph-dark.png" alt="深色石板 OKLCH 主题交互式先修依赖 DAG 图谱：5 步熟练度色阶图例与筛选芯片、10 个跨模块节点按 1–5 分着色并附数字徽章、上下游高亮、全局缩略图与锁定节点熟练度浮窗" width="100%" />
  <br />
  <em><strong>交互式先修依赖 DAG 图谱（Slate Dark 石板深色 OKLCH 主题）：</strong>跨章节清晰呈现先修拓扑层级（<code>10 节点 · 15 依赖边</code>），按 5 步 OKLCH 色阶（<code>1分–5分</code> + <code>未评估</code>）与节点数字徽章直观映射掌握度，支持按档位或薄弱项（<code>1–3分</code>）筛选、点击锁定高亮上下游依赖链、左下角缩略图导航，以及双击节点在右侧零模糊可调宽知识抽屉中并排预览。</em>
</p>

---

## 完整核心特性矩阵

| 能力维度 | 详细特性 |
| :--- | :--- |
| **双语精读与主动回忆** | 四态语言透镜（`纯英` / `英+中` / `双栏` / `仅中文`）、解耦式 **精读 / 考前速记（Cram）**、全局与单卡挖空（`Alt+C`）、**5 级数字熟练度体系（`1–5`分）**（`1分·生疏` &rarr; `5分·精通`，OKLCH 5 步语义色阶，贯穿大纲 TOC / 总控看板 / 先修 DAG / `Cmd+K` 的加权熟练度进度与均分统计，自动无损迁移旧版 3 档进度）、**顶置行内个人批注**（一键在卡片标题正下方即时展开并自动聚焦、真正可展开/收起的双向开关与紧凑已保存预览条、本地 IndexedDB 自动持久化）、`:term` 双语 Hovercard、**零模糊非阻塞可调宽知识溯源抽屉**（`360px`–`72vw/1080px` 拖拽持久化调宽、CSS `@container` 自适应排版、抽屉内 `← 返回上一条` 先修历史回退） |
| **5 色标旗、线性筛选与收藏夹** | **纯净 5 色 Lightroom 标旗**（红/黄/绿/蓝/紫，键盘 `1–5`，旧版无损迁移）+ **鼠标优先双控组合筛选栏**（`topbar-filter-toggle` / `\`，含 **5 组正交线性复选框**：旗标、`1–5` 熟练度、优先级、学习信号、收藏夹）+ `Cmd+K` **4 组线性复选框**、筛选预设与范围任务直发；**多分组自定义收藏夹**（`重点收藏` + 自定义色标分组），在 `我的收藏夹` 一键启动本组抽背与组卷 |
| **工业级 AI 工作台、容灾与遥测（v2.2）** | **Master–Detail `AiSettingsDialog`** 完整覆盖 **4 协议**（**OpenAI Chat** / **OpenAI Responses** / **Gemini** / **Anthropic**），支持 `#` 原样覆写与实时端点预览、**多 Key 轮询池**与分 Key 健康检查、在线 `/models` 发现（家族分组 + 能力标签）、显式采样开关与 **4 层首包前容灾故障转移**；右侧零模糊双标签侧栏（`原知识溯源 \| AI 助教`）支持 IndexedDB v5 多会话、**清除上下文分割线**、**`TTFT`/`tokens/s` 遥测**、**PDF 式划词批注**、自动降温**个人记忆库**、**KV 缓存友好拓扑 RAG**、7 种内置教学模式、Key 严格隔离与可选 `/api/ai-proxy` |
| **v3.0 上下文压缩、薄弱闭环与 SVG 学习分析** | **上下文窗口监控**与 **ACV 启发式结构化压缩/复水**（围栏/公式安全闭合 + 防停滞保护）；**SiliconFlow/DeepSeek `stream_options.include_usage`**（HTTP 400 自动兼容修复）与 **4 协议缓存命中遥测**；**AI-to-FSRS 非破坏性优先闭环**（保持 `cardJson` 不可变）与**双标签薄弱本**；**Dexie v5 分析日志**、**7 张零依赖 SVG 图表**、诊断包一键复制与 **BYOK AI 诊断报告** |
| **v3.2 全组件双语堆叠、界面国际化、13 主题工坊与三域排版** | `::::compare`、`::::example` 与全类提醒块（`::::pitfall`/`::::condition`/`::::intuition`/`::::proof`/`::::note`）原生双语堆叠对照；**统一 AI 作曲框**配可关闭引文托盘、`14px` 舒适编辑与可持久化拖拽调高；**可扩展界面国际化（`zh-CN` / `en`）**与笔记语言解耦；**Antigravity 启发 `AppearanceDialog`**：**13 套精选浅/深主题 + 自定义色种派生**及**正文/AI/代码三域排版 + 双档 4 级字号** |
| **v4.0 现代 AI 工作台、三级 RAG、图解/生图与 VOSviewer 气泡图谱** | 自适应侧栏 + 按供应商分组**内联模型快切与 6 档能力守卫思考滑块**、**6 专家 × 3 风格 × 6 `/` 技能**、**双轨安全自动记忆**、**离线标注 \| AI 预填双区划词条**；**三级混合 RAG**（离线全块 BM25+多跳+MMR、`.skemb` Int8 与一键复用/独立 Embedding API）配 `[S#]` 引文回跳与 `Alt+←` 返回栈；本地懒加载 **Mermaid**、隐私门控 **PlantUML** 与两阶段**独立生图 API**；**DAG ⇄ VOSviewer 语义气泡网络**；通用 **`kbType` / ADR / 6 类关系**、日期区间筛选排序、零漂移抽屉锚定、自定义闪卡与跨库 `Cmd+K` |
| **阅读体验、设计系统与全键盘流** | **中性优先表面色板**、**单主操作 CTA 层级**、**100% Lucide 线性图标（零 Emoji 图标）**、顶栏随滚动自动收纳 + 连续阅读进度条与图钉固定、**左右侧栏独立折叠（`[` / `]`）**、**可交互自定义全键盘流**（`j`/`k`、`1–5`、`f`、`b`、`n`、`a`、`?`，实时录制、作用域冲突检测与单项/全局恢复默认）、**Desktop / Tablet / Mobile 三档响应式**、**专注阅读模式**、**13 套精选浅/深零 FOUC 主题与自定义色种**、**正文/AI/代码三域字体与双档字号**、印刷友好样式表 |
| **理工富媒体与看图** | 构建期 `katex@0.19` 数学公式、`shiki` 双主题代码高亮与一键复制、`beautiful-mermaid` 双主题矢量图、本地插图自动 Base64 离线内联、`25%–400%` 游标缩放拖拽、**非阻塞可调分屏「对照放大」**（上下 / 左右 / 全屏） |
| **模拟考场工作台** | 标准试卷单列全宽流（默认 `layout: above`，兼容旧稿 `side`）、**8 类完整题型**（含多空部分给分与分小问 `composite` 综合大题）、随堂练习 / 全真限时模考、未完成草稿自动保存与一键续答、右键划除干扰项、三档置信度、双语 Rubric 勾选算分、全键盘流（`1–4`/`A–D`、`J/K`、`F`、`?`）、考后多维诊断 |
| **科学巩固与检索发现** | `ts-fsrs` 间隔重复调度（按章节/薄弱点/卡片类型筛选）、**错题与低置信度薄弱本**、**跨章穿插抽题（Interleaving）**、`Cmd+K` 离线中英分面检索（`MiniSearch` + `Intl.Segmenter`）、带全局缩略图的先修依赖 DAG 图谱与课程总控看板 |
| **持久化、精细筛选导出与本地文件挂载** | **Dexie IndexedDB v5 + `localStorage`** 双引擎本地持久化（熟练度、批注、5 色标旗、多分组收藏、草稿、FSRS、AI 多会话、个人记忆库与 v5 学习分析日志）、**左下角可发现存储设置卡片**（`storage-status-badge`，直达「保存方式与挂载」与双栏模式总览）、**三标签导出中心**（**模块化 JSON 备份/恢复**严格剔除 API Key + **组合筛选精细范围 AI Markdown 学习数据包**三大模板自动脱敏与 Token 估算 + **File System Access API 本地文件挂载**写回同步与**「仅本地文件」隐私模式**） |
| **零外链双模产物** | **Studio** 多课静态工作台（`dist/studio/`）+ **Portable** 零外链离线单文件 HTML（`dist/portable/portable.html`）+ 按**单章（`module:<id>`）**与**单卷（`exam:<id>`）**定向切片导出 |
| **AI Agent 技能体系** | 随附跨平台 [`lecture-notes-making`](skills/lecture-notes-making/SKILL.md) 与 [`course-exam-making`](skills/course-exam-making/SKILL.md) 技能，零配置自动发现引擎（`--engine-root` &rarr; `SCHOLARKIT_ROOT` &rarr; monorepo 根目录 &rarr; 当前工作目录），内置可选 OCR 桥接脚本（`prepare_lecture.py`）与 Python `unittest` 测试套件 |

---

## 内置双语示范课程

克隆仓库即可直接体验 **两门完整通过 Zod 强校验的双语示范课**：

| 课程目录 | 课程代码与名称 | 讲义规模 | 配套模拟卷 | 亮点说明 |
| :--- | :--- | :--- | :--- | :--- |
| [`courses/ml-transformer-demo`](courses/ml-transformer-demo/course.yaml) | **`AI301`** · *Transformer 架构与大模型推理系统* | 2 周模块 · 10 知识卡 · 56 挖空 · 10 术语 | `llm-systems-mock`（9 题 · 32 分 · 35 分钟 · 全 8 题型） | **本文全部实机截图与动图的演示课程。** 严格由随附技能工作流制作，涵盖缩放点积注意力、MHA、因果掩码、RoPE、Prefill/Decode 屋顶线、KV-Cache 显存核算、GQA、FlashAttention 与 PagedAttention。 |
| [`courses/database-systems`](courses/database-systems/course.yaml) | **`COMP3021`** · *数据库系统：事务处理与并发控制* | 2 周模块 · 8 知识卡 · 48 挖空 · 5 术语 | `midterm-practice`（9 题 · 31 分 · 45 分钟 · 全 8 题型） | 经典系统类示范课，涵盖 ACID、Steal/No-Force、WAL 恢复时间线、冲突可串行化、严格两阶段锁（Strict 2PL）与 MVCC 快照隔离。 |

```bash
# 在多课工作台中实时预览全部两门内置课程（http://localhost:5173）
pnpm run dev

# 将 AI301 示范课整门导出为便携零外链离线单文件 HTML
pnpm exec tsx packages/compiler/index.ts portable --target ml-transformer-demo
pnpm exec vite build --config vite.portable.config.ts

# 或定向导出 AI301 单个章节 / 独立单套模拟卷（自动内联关联知识卡供抽屉溯源）
pnpm exec tsx packages/compiler/index.ts portable --target module:mod-01-attention
pnpm exec vite build --config vite.portable.config.ts

pnpm exec tsx packages/compiler/index.ts portable --target exam:llm-systems-mock
pnpm exec vite build --config vite.portable.config.ts
```

---

## 快速上手

### 环境要求
- **Node.js** `>= 22`
- **pnpm** `10+`
- **Python** `3.10+`（用于运行随附 AI Agent 技能 CLI 与单元测试）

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

---

## 安装与使用随附 AI Agent 技能

### 方式一：在仓库内直接运行（零配置自动发现）

运行 `pnpm install` 后，在仓库内调用技能 CLI 无需传递 `--engine-root`：

```bash
# 使用技能 CLI 校验两门内置示范课与模拟卷
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/ml-transformer-demo
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/ml-transformer-demo --exam-id llm-systems-mock

python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/database-systems
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/database-systems --exam-id midterm-practice

# 初始化并构建任意外部课程工作区
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py init \
  --course-dir ./my-course/outputs \
  --id algorithms \
  --title-en "Algorithms & Complexity" \
  --title-zh "算法设计与分析" \
  --code CS2040

python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py build --course-dir ./my-course/outputs
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py build --course-dir ./my-course/outputs --exam-id midterm-01
```

*（Windows PowerShell 若未映射 `python3`，可将命令中的 `python3` 替换为 `python`。）*

### 方式二：安装到 Agent 技能目录

将 `skills/` 下的 `lecture-notes-making` 与 `course-exam-making` 复制或软链接为**同级目录**放入你的 Agent 技能发现目录（例如 `~/.codex/skills/`、`~/.claude/skills/` 或 `<workspace>/.agents/skills/`），然后配置 `SCHOLARKIT_ROOT` 指向本机 `ScholarKit-Agent-Notes-Exams` 仓库路径：

```bash
# macOS / Linux
export SCHOLARKIT_ROOT="/path/to/ScholarKit-Agent-Notes-Exams"

# Windows PowerShell
$env:SCHOLARKIT_ROOT = "C:\path\to\ScholarKit-Agent-Notes-Exams"
```

引擎自动发现优先级：`--engine-root` &rarr; 环境变量 `SCHOLARKIT_ROOT` &rarr; 自动检测 monorepo 根目录 &rarr; 当前工作目录。

---

## 架构与目录结构

```text
ScholarKit-Agent-Notes-Exams/
├── .github/workflows/ci.yml      # GitHub Actions CI（verify：Node/pnpm + Python unittest + CLI 冒烟）
├── courses/
│   ├── ml-transformer-demo/      # AI301 双语 Transformer 与大模型推理示范课 + 全 8 题型模拟卷
│   └── database-systems/         # COMP3021 双语数据库系统示范课 + 全 8 题型模拟卷
├── docs/
│   ├── authoring-guide.md        # ScholarKit Schema v1.0 讲义与题库完整编写规范
│   └── assets/showcase/          # 实机浏览器高清截屏（11 张 PNG）与交互演示动图（5 个 GIF）
├── packages/
│   ├── schema/                   # Zod 数据契约与运行时编译产物类型定义
│   └── compiler/                 # unified AST 编译器、KaTeX/Shiki/Mermaid 预渲染与跨工作区 CLI
├── src/
│   ├── components/
│   │   ├── ai/                   # 多会话 AI 助教侧栏、上下文监控与压缩、AiMemoryDrawer、AiPromptManagerDialog、划词提问条与配置弹窗
│   │   ├── charts/               # 7 张零依赖响应式 SVG 学习分析图表（SvgCharts.tsx）
│   │   ├── exam/                 # 单列全宽考场工作台、自动/Rubric 评分与多维考情诊断
│   │   ├── retention/            # 课程总控看板、学习分析看板（AnalyticsDashboard）、我的收藏夹、ts-fsrs 抽认卡与双标签错题薄弱本
│   │   ├── shell/                # AppShell（三档响应式 + [/] 侧栏折叠）、AppearanceDialog（13 套主题与三域排版）、三标签 ExportCenterDialog、ShortcutHelpDialog、Cmd+K 与 ContextDrawer
│   │   ├── study/                # 知识卡、5 色 FlagPickerPopover、Lightroom 组合筛选栏 ConceptFilterBar、对照放大与 DAG
│   │   └── ui/                   # Radix / shadcn 无障碍交互原语与线性 FilterCheckbox
│   ├── engine/                   # Dexie v5 + localStorage、本地文件挂载、FSRS、检索、4 协议 AI 客户端/容灾/压缩/RAG/记忆与精细筛选导出
│   ├── hooks/                    # 共享交互 Hooks（useAnchoredPopover）
│   ├── lib/                      # 5 级熟练度色阶、5 色标旗、组合筛选、概念拓扑、上下文指标、薄弱引擎、学习分析、快捷键、appearance（13 套主题与色种）与 i18n（zh-CN/en）
│   ├── entries/                  # Studio 与 Portable 双模构建入口
│   └── styles/                   # Tailwind v4 13 套主题与 5 色标旗令牌、三域字体变量与打印样式
├── tests/                        # 核心单元测试套件（`v2`–`v15`：4 协议 AI、容灾、压缩复水、缓存遥测、薄弱闭环、学习分析、快捷键、双语块、i18n/外观工坊与 v4.0 工作台/RAG/图解/气泡图谱）
├── NOTICE.md                     # MIT 开源许可声明、Cherry Studio 架构/交互设计灵感致谢与第三方开源清单
└── skills/
    ├── lecture-notes-making/     # 双语课程讲义 AI 技能、course_tools.py、prepare_lecture.py 与测试
    └── course-exam-making/       # 大学模拟考试 AI 技能、exam_tools.py 与测试
```

| 目录 / 模块 | 职责说明 |
| :--- | :--- |
| [`packages/schema`](packages/schema/index.ts) | `course.yaml`、模块 Frontmatter、8 类题型、Rubric 与运行时编译包的 Zod 强校验契约 |
| [`packages/compiler`](packages/compiler/index.ts) | 单源真值编译器、挖空/术语提取、KaTeX/Shiki/Mermaid/插图静态打包及跨工作区 `workspace-cli.ts` |
| [`src/components/ai`](src/components/ai/AiTutorPanel.tsx) | 持久化多会话 AI 助教侧栏（`AiTutorPanel`）、`AiMemoryDrawer`、`AiPromptManagerDialog`（7 种内置模式 + 自定义）、划词条 `SelectionAskBar`、`AiSettingsDialog` 与 XSS 安全 `AiMarkdown` |
| [`src/components/study`](src/components/study/MediaInspector.tsx) | 双语精读视图、主动回忆挖空、5 色 `FlagPickerPopover`、Lightroom `ConceptFilterBar`、非阻塞「对照放大」、对比矩阵、分步衰减例题与先修 DAG |
| [`src/components/exam`](src/components/exam/QuestionCard.tsx) | 标准试卷单列考场、多空部分给分、分小问综合大题、双语 Rubric 自评与考后多维诊断 |
| [`src/engine`](src/engine/study-context.tsx) | Dexie v4 + `localStorage` 双持久化状态引擎、5 色标旗与多分组收藏夹、`ts-fsrs` 调度、中英检索、双通道混合 AI RAG/记忆/模式/多会话（`ai-client.ts`、`ai-memory.ts`、`ai-prompts.ts`、`ai-rag.ts`、`ai-store.ts`）与模块化 JSON / AI 学习包导出（`sync.ts`、`export-ai-pack.ts`） |
| [`docs/authoring-guide.md`](docs/authoring-guide.md) | 面向人类作者与 AI 智能体的 Schema v1.0 完整语法速查手册 |
| [`skills/`](skills/) | 跨平台 `lecture-notes-making` 与 `course-exam-making` 技能包及自动化 `unittest` 套件 |

---

## 验证与持续集成

每次推送或提交 PR 至 `main` 分支，GitHub Actions [`verify`](.github/workflows/ci.yml) 工作流均会在 `ubuntu-latest` 上自动执行以下全链路校验：

```bash
pnpm install --frozen-lockfile
pnpm run check
pnpm run typecheck
pnpm run build
python3 -B -X utf8 -m unittest discover -s skills/lecture-notes-making/tests -v
python3 -B -X utf8 -m unittest discover -s skills/course-exam-making/tests -v
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/database-systems
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/database-systems --exam-id midterm-practice
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/ml-transformer-demo
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/ml-transformer-demo --exam-id llm-systems-mock
```

## 致谢与开源合规

本项目基于 **[MIT License](LICENSE)** 开源（Copyright (c) 2026 Leon40818），完整合规声明与核心依赖致谢请参阅 **[NOTICE.md](NOTICE.md)**。

- **架构与交互设计灵感致谢**：衷心致谢 **[Cherry Studio](https://github.com/CherryHQ/cherry-studio)**（基于 **AGPL-3.0** 协议）为 ScholarKit v2.2 的工业级 AI 服务商配置模式（Master–Detail 供应商工作台、协议感知端点归一化与 `#` 原样覆写、多 API Key 轮询池与分 Key 健康检查、在线 `/models` 发现、显式采样参数开关、多层级首包前容灾故障转移、清除上下文分割线、响应遥测及中性优先设计原则）提供的架构与 UX 设计灵感。
- **净室 MIT 声明**：**ScholarKit 未复制、移植或改写任何 Cherry Studio 的源代码、资源或衍生文件。** 项目全部 TypeScript/React 代码均为基于 MIT 协议独立编写的 100% 原创净室实现。
