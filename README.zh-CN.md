# ScholarKit — 双语课程笔记、模拟考场与 AI 学习工作台

> **将高密度课件 PDF、教材与工程文档一键转化为零外链、可交互的网页端双语自学笔记（`笔记制作` / `双语学习笔记`）、大学级模拟考试刷题平台（`习题制作` / `模拟考卷`）、多维 OLAP 学习分析报表与净室 BYOK AI 助教——基于 React 19、Vite 8、Tailwind v4 (OKLCH)、KaTeX、Shiki、Mermaid、`ts-fsrs`，并随附跨平台 AI Agent Skills（`lecture-notes-making` 与 `course-exam-making`）。**

[![在线演示主站](https://img.shields.io/badge/在线体验-ScholarKit_完整工作台-2563eb?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/)
[![三画像报表沙箱](https://img.shields.io/badge/数据报表沙箱-三学生画像对比分析-10b981?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/demo.html)
[![离线单文件版](https://img.shields.io/badge/零外链离线版-AI301_单文件_HTML-f59e0b?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/portable.html)

[![CI](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml)
[![GitHub Pages 部署](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/pages.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Vite 8](https://img.shields.io/badge/Vite-8-646cff)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6)
![单测通过](https://img.shields.io/badge/单元测试-197_全部通过-10b981)

[English](README.md) | **简体中文**

---

<p align="center">
  <img src="docs/assets/showcase/01-hero-study-workbench.png" alt="ScholarKit v4.8 双栏精读工作台实机全景：AI301 示范课双栏对齐、5 色高亮与批注、1–5 级数字熟练度、构建期 KaTeX 公式与右侧 5 色加权熟练度目录" width="100%" />
  <br />
  <em><strong>实机浏览器截屏（v4.8 · AI301 旗舰示范课）：</strong>逐项顶部对齐的双栏双语知识卡、5 色荧光高亮与波浪画线、顶置个人批注预览栏、<code>1–5</code> 级数字熟练度、构建期 KaTeX 数学公式、主动回忆挖空，以及右侧 5 色标旗统计与加权均分大纲。</em>
</p>

## 在线实时体验（已挂载全套模拟学习与报表数据）

无需部署、无需登录、纯静态浏览器直开——打开即见全功能真实交互效果：

| 在线演示入口 | 开箱即体验的完整能力 |
| :--- | :--- |
| **[ScholarKit 完整工作台](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/)** | 内置 3 大互补知识库（**`AI301`** 3 周旗舰示范课 + **`COMP3021`** 数据库系统 + **`ADR-OPS`** 工程架构决策库），已预置 1–5 级熟练度、5 色标旗与自定义图例、5 色高亮/波浪画线、Cloze Studio 个人挖空卡、3 个自定义收藏夹、3 场逐次进步模考记录、45 天学习分析报表、FSRS 流媒体刷卡流、DAG ⇄ VOSviewer 语义气泡图谱，以及零 API Key 即可查看的示范 AI 助教对话（含 `[S#]` 引文回跳与内联 Mermaid）。 |
| **[三学生画像数据报表沙箱 (`/demo.html`)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/demo.html)** | 纯内存隔离沙箱，一键对比 **3 类典型学生画像**（*桌面全信号冲刺* / *触屏零标注自适应降级* / *考前高危红警急救*），完整展示客观 × 主观四象限诊断、1–10 难度阶梯、改选/误排正解漏斗、30 天复习负荷预测波峰与已存档 AI 深度诊断报告。 |
| **[AI301 零外链便携单文件 HTML (`/portable.html`)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/portable.html)** | 单文件完整内联 React、KaTeX `.woff2` 字体、Shiki 双主题代码、Mermaid 矢量 SVG 与 Base64 本地架构图；右键「另存为」后双击 `file://` 断网即用，零外部网络请求。 |

---

## 端到端三阶段学习闭环

ScholarKit 将**强类型零运行时静态编译引擎**与两套跨平台 **AI Agent Skills**（`lecture-notes-making` 与 `course-exam-making`）合二为一，开箱适配 **Codex**、**Claude Code** 与 **Antigravity**：

```mermaid
flowchart LR
  subgraph S1["阶段 1 · 提取与核验课件 (lecture-notes-making)"]
    A1["原始课件 PDF / 文档"] --> A2["按需 OCR 与局部看图核查<br/>prepare_lecture.py / pdf-image-reader"]
    A2 --> A3["权威教材/论文交叉核验<br/>自动标出课件勘误与边界"]
    A3 --> A4["原子概念分层 (0–100 重要度)<br/>+ 6 类有向语义关系建模"]
  end

  subgraph S2["阶段 2 · 双语精读与主动回忆 (Study Workbench)"]
    B1["Schema v1.0 语义 Markdown<br/>modules/*.md + course.yaml"] --> B2["构建期零运行时静态预渲染<br/>KaTeX · Shiki · Mermaid · Base64"]
    B2 --> B3["四态双语透镜 · 交互挖空工坊<br/>5 色标注系统 · 收藏夹 · AI RAG"]
  end

  subgraph S3["阶段 3 · 模考诊断与长效巩固 (Retention Loop)"]
    C1["Zod 强校验题库 YAML<br/>8 类全题型 + 难度与考察维度"] --> C2["随堂练习 / 全真限时模考<br/>对照放大 · 划除干扰项 · 双语 Rubric"]
    C2 --> C3["OLAP 多维报表与巩固闭环<br/>ts-fsrs 刷卡流 · 错题本 · 气泡图谱"]
  end

  A4 --> B1
  B3 -. "conceptIds 锚点回链与零模糊知识抽屉" .-> C1
  C3 -. "薄弱信号汇聚与 FSRS 优先调度" .-> B3
```

---

## 完整能力全景展示

> 全文坚持**高清实机静态截图为主**以便清晰检视每处细节与数据图表，仅在具备明确多步交互流与过渡动效处配以 **3 支精炼 GIF**。

### 一、双语精读、主动回忆、统一 5 色标注与交互式挖空工坊

每章编译讲义都将阅读密度（精读 / 速记）、四态语言透镜（纯英 / 英+中 / 双栏 / 仅中文）、主动回忆挖空（`Alt+C`）与个人标注体系正交解耦：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/02-bilingual-blocks-widgets.png" alt="全组件双语堆叠对比矩阵、分步衰减数值例题与易错警示块" width="100%" />
      <br />
      <strong>全组件双语堆叠语义块（<code>::::compare</code> / <code>::::example</code> / 提醒块）</strong><br />
      <sub>配对 <code>:::en</code> / <code>:::zh</code> 对比矩阵支持一键突出 <code>[!]</code> 核心差异；分步衰减例题逐阶揭晓推理；附可折叠证明、易错警示与 <code>:term</code> 双语术语浮窗。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/03-selection-askbar.png" alt="v4.8 自适应划词工具条：5 色荧光高亮与波浪画线、划词批注、制作挖空、搜笔记与 5 个 AI 预填动作" width="100%" />
      <br />
      <strong>v4.8 三端自适应划词工具条与统一 5 色标注体系</strong><br />
      <sub>划选正文即弹出<strong>红/黄/绿/蓝/紫</strong>统一 5 色高亮与波浪画线（支持 <code>ColorLegendEditorDialog</code> <code>&lt;= 10</code> 字自定义备注）、划词批注、制作挖空、搜笔记，以及直出含「问 AI」在内的 <strong>5 个 AI 预填动作</strong>（绝不自动发请求）。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/04-cloze-studio-modal.png" alt="v4.8 交互式挖空闪卡工坊 ClozeStudioModal：左右分屏编辑、实时遮蔽/揭晓预览、高亮按颜色联动转挖空与系统挖空可逆隐藏" width="100%" />
      <br />
      <strong>v4.8 交互式挖空闪卡工坊（<code>&lt;ClozeStudioModal&gt;</code>）</strong><br />
      <sub>左右分屏实时预览 + 12 格式单趟编辑器；选区高亮按颜色一键联动转为保留色彩指纹的 <code>{{@red|...}}</code> 个人挖空并同步生成 FSRS 闪卡，同时支持对系统内置挖空可逆隐藏。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/05-composable-filter-bar.png" alt="鼠标优先双控 5 组正交线性复选组合筛选栏：旗帜、掌握度、量化重要度、学习信号、收藏夹与定向任务直发" width="100%" />
      <br />
      <strong>5 组正交组合筛选栏（<code>\</code>）与范围任务直发</strong><br />
      <sub>自由叠加 5 色旗标、<code>1–5</code> 熟练度与未评估、0–100 量化重要度梯队、学习信号（有批注/错题/到期 FSRS）与自定义收藏夹，命中子集一键发起定向抽背、组卷或 AI 串讲。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/06-collections-workbench.png" alt="多分组自定义收藏夹工作台：展示全部已收藏、全部已标旗、重点收藏与自定义色标分组，以及一键发起本组 FSRS 抽背与组卷刷题" width="100%" />
  <br />
  <em><strong>多分组自定义收藏夹工作台（<code>我的收藏夹</code>）：</strong>将高频考点归类至色标自定义分组（<code>重点收藏</code>、<code>考前必背 · 公式推导</code>、<code>推理系统高频坑</code>），与虚拟视图 <code>全部已收藏</code> / <code>全部已标旗</code> 无缝切换，直接针对本组启动 FSRS 抽背或专项模考。</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/demo-active-recall-and-cloze.gif" alt="操作演示 GIF：双栏精读切换 Alt+C 全局挖空、单空揭晓与打开交互式挖空闪卡工坊实时预览" width="92%" />
  <br />
  <em><strong>主动回忆与挖空工坊操作演示：</strong>一键开启全局挖空（<code>Alt+C</code>）&rarr; 逐空自测揭晓 &rarr; 打开 <code>&lt;ClozeStudioModal&gt;</code> 实时编辑并双面预览个人挖空闪卡。</em>
</p>

---

### 二、大学级全真模拟考场、非阻塞对照放大与零模糊知识抽屉

完整支持 **8 类题型**（单选、多选、判断、罗马数字组合、多空部分给分填空、代码追踪、简答与混合分小问 `composite` 综合大题）、随堂练习 / 全真限时模考、未交卷自动保存续答、右键划除干扰项、三档置信度与全键盘作答流：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/07-exam-split-zoom.png" alt="模拟考场左右分屏对照放大架构图与右侧实时判分及逐选项中文排错解析" width="100%" />
      <br />
      <strong>非阻塞左右分屏对照放大（<code>对照放大</code>）× 逐选项排错</strong><br />
      <sub>将单列全宽架构图一键展开为上下/左右可调分屏放大视口（最高 <code>400%</code> 游标缩放拖拽），同时右侧实时审题、判分并核对逐选项中文排错理由（<code>rationaleZh</code>）。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/08-exam-composite-rubric-drawer.png" alt="综合大题主观小问与可逐条勾选的双语 Rubric 自评，并排停靠右侧零模糊可调宽知识溯源抽屉" width="100%" />
      <br />
      <strong>分小问综合大题双语 Rubric × 零模糊可调宽抽屉</strong><br />
      <sub>同一道 <code>composite</code> 综合大题融合自动判分填空与主观推导 Rubric 勾选计分；点击考点胶囊在右侧并排停靠<strong>零模糊、零锁死</strong>的知识溯源抽屉（支持 <code>360px</code>–<code>72vw</code> 拖拽拓宽展开对比表）。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/demo-exam-split-zoom-drawer.gif" alt="考场动效与工作流演示 GIF：判分查看逐选项解析、展开左右分屏对照放大，并在综合大题旁顺滑拓宽零模糊知识溯源抽屉" width="92%" />
  <br />
  <em><strong>考场图文分屏与零模糊抽屉动效演示：</strong>作答并即时判分 &rarr; 一键展开左右分屏对照放大 &rarr; 切换综合大题勾选 Rubric 并在右侧顺滑拓宽零模糊知识溯源抽屉。</em>
</p>

---

### 三、多维考情诊断报表、学习分析中心与三画像对比沙箱

基于 Kimball 可加原子遥测事实与纯手写零依赖响应式 SVG 图表引擎（`OlapCharts.tsx` + `SvgCharts.tsx`），在线 GitHub Pages 演示站已直接挂载完整模拟数据，打开即见全部报表：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/09-exam-diagnostic-workspace.png" alt="考后多维诊断工作台 ExamDiagnosticWorkspace：展示 3 场历史模考档案表与跨卷选择题 vs 大题四象限诊断矩阵" width="100%" />
      <br />
      <strong>测验诊断档案 × 跨卷「客观题 vs 主观大题」四象限诊断</strong><br />
      <sub>清晰对比历次模考成绩曲线、定位「看得懂写不出 / 懂原理踩细节坑」四象限盲区、1–10 难度阶梯、犹豫改错/误排正解告警与单题超时卡壳归因。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/10-analytics-overview-charts.png" alt="学习分析全局概览：4 张核心 KPI 卡片、45 天学习活跃热力图、闪卡成熟度分布与三画像沙箱直达入口" width="100%" />
      <br />
      <strong>全局学习概览（45 天活跃热力图与冲刺 KPI）</strong><br />
      <sub>零冷启动安全 KPI 卡片、45 天连续学习热力图、记忆卡成熟度拆解、考前就绪度预测，以及一键直达三画像对比沙箱入口。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/10b-analytics-retention-dumbbell.png" alt="未来 30 天复习负荷波峰预测、实测与理论记忆保留率曲线、记忆强度分布常忘卡速达与分章掌握堆叠条" width="100%" />
      <br />
      <strong>30 天负荷波峰预测、实测保留率曲线与分章掌握分布</strong><br />
      <sub>提前洞察未来 30 天复习波峰、对比实测与理论记忆保留率、直达高遗忘顽固卡（Leech），并对照「笔记自评 vs 实考表现」暴露高估盲区。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/11-analytics-3persona-sandbox.png" alt="独立三学生画像分析沙箱 /demo.html：支持桌面全信号冲刺、触屏零标注降级与考前高危急救三套画像一键切换与 4 亮点导览" width="100%" />
      <br />
      <strong>独立三学生画像分析沙箱（<code>/demo.html</code>）</strong><br />
      <sub>一键切换<em>桌面全信号冲刺</em>、<em>触屏零标注自适应降级</em>与<em>考前高危急救</em>三类画像，体验 4 大亮点直达导览与已存档 AI 诊断报告。</sub>
    </td>
  </tr>
</table>

---

### 四、课程总控看板、v4.8 流媒体 FSRS 刷卡流与双标签错题薄弱本

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/12-mastery-dashboard.png" alt="课程总控看板 MasteryDashboard：1–5 级与未评估过滤芯片、5 色旗标统计、4 张核心指标卡、考前倒计时与分周进度" width="100%" />
      <br />
      <strong>课程总控看板 × 跨章穿插抽题（Interleaving）</strong><br />
      <sub>顶部 <code>1–5分 + 未评估</code> 与 5 色旗标芯片一键直达讲义，集成加权均分、今日到期 FSRS、未攻克错题与考前冲刺倒计时。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/13-flashcards-vertical-feed.png" alt="v4.8 流媒体竖屏 FSRS 抽认卡刷卡流 VerticalFeedStage：背面参考解析、56px 单轴右轨与底部 4 档防误触评分托盘" width="100%" />
      <br />
      <strong>v4.8 流媒体式 FSRS 刷卡流（<code>&lt;VerticalFeedStage&gt;</code>）</strong><br />
      <sub>全神贯注的竖屏刷卡体验：配备 <code>56px</code> 单轴同中线右轨、嵌入式双态折叠筛选栏、冲刺内联改期，以及翻转后独立呈现的 4 档防误触间隔评分托盘。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/14-error-weakness-notebook.png" alt="双标签错题与薄弱点工作台：聚合错题与存疑题、薄弱知识点本、难度与题型筛选以及一键专项重练" width="100%" />
  <br />
  <em><strong>双标签错题与薄弱本（<code>错题与薄弱点</code>）：</strong>统一汇聚模考错题/低置信度蒙对题、AI 误区记忆、低熟练度（<code>1–3分</code>）与高遗忘 FSRS 信号，在不修改底层 <code>cardJson</code> 调度状态的前提下智能提升薄弱卡的复习优先级。</em>
</p>

---

### 五、双视图知识图谱（先修 DAG ⇄ VOSviewer 语义气泡网）、13 主题工坊与非课程知识库

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/15-knowledge-graph-dag-dark.png" alt="Nord 极夜深色主题先修依赖 DAG 图谱：3 周 15 节点 4 层拓扑、熟练度数字徽章、旗标胶囊与左下角缩略图" width="100%" />
      <br />
      <strong>交互式先修依赖 DAG 图谱（Nord 极夜深色主题）</strong><br />
      <sub>跨 3 周 15 个概念自动拓扑分层，按 5 步熟练度色阶与数字徽章着色；支持点击锁定高亮上下游链路、缩略图导航与双击打开右侧零模糊抽屉。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/16-semantic-bubble-vosviewer.png" alt="VOSviewer 语义关联气泡网：15 个气泡、32 条连线、5 个自动聚簇、缩略图与右侧 0-100 知识点重要度排行侧栏" width="100%" />
      <br />
      <strong>VOSviewer 语义关联气泡网 × 0–100 重要度排行</strong><br />
      <sub>基于确定性 Louvain 聚类 + ForceAtlas2/VOS 布局呈现 6 类有向语义关系（<code>prereq</code> / <code>extends</code> / <code>contrasts</code> / <code>implements</code> / <code>relates</code> / <code>supersedes</code>），右侧实时联动 0–100 S/A/B/C/D 知识点重要度排行榜。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/19-appearance-13themes-i18n.png" alt="外观与排版工坊 AppearanceDialog：13 套精选浅/深零 FOUC 主题、自定义色种实时派生、三域字体排版与中英界面国际化" width="100%" />
      <br />
      <strong>13 套精选主题工坊、自定义色种与中英界面国际化</strong><br />
      <sub>内置 <strong>5 浅 + 8 深</strong>精选零 FOUC 主题（Paper、Nord、Tokyo Night、Catppuccin、Dracula、Everforest、Gruvbox、One Dark Pro、Solarized、Vesper），支持自定义十六进制色种派生、正文/AI/代码三域字体与独立 <code>zh-CN</code> / <code>en</code> 界面切换。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/20-adr-noncourse-kb.png" alt="非课程 ADR 工程知识库示范（kbType: adr）：展示 ADR-001 自动过时警示徽章、:::adr 决策卡与自适应无考场侧栏" width="100%" />
      <br />
      <strong>非课程通用知识库（<code>kbType: adr</code> / <code>codebase</code> / <code>research</code>）</strong><br />
      <sub>面对工程架构决策、科研日志与代码库文档自动隐藏考试外壳，原生支持 <code>::::adr</code>、<code>::::postmortem</code> 容器、基于 <code>supersedes</code> 关系的自动「已被更新方案替代」警示以及跨库 <code>Cmd+K</code> 检索。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/demo-graph-vosviewer-and-themes.gif" alt="图谱切换、检索与主题动效 GIF：VOSviewer 语义气泡网 -> Cmd+K 离线双语搜索 -> 先修依赖 DAG -> Paper Light / Nord Dark / Tokyo Night 零闪烁主题切换" width="92%" />
  <br />
  <em><strong>跨库检索、双视图图谱与主题切换动效演示：</strong><code>Cmd+K</code> 毫秒级离线双语检索 &rarr; 在 VOSviewer 语义气泡网与先修 DAG 之间无缝切换 &rarr; 零闪烁切换多套精选浅/深主题。</em>
</p>

---

### 六、现代净室 AI 助教工作台、工业级配置台与 5 阶段高精度 RAG 测试台

保持**纯静态零后端 BYOK** 架构：API 密钥全程隔离在 **7 槽位只写 PBKDF2 WebCrypto 加密库（`sk_enc_v2`）**中，绝不写入 IndexedDB 或导出快照：

<p align="center">
  <img src="docs/assets/showcase/17-ai-tutor-workbench-rag.png" alt="现代 AI 助教工作台：左侧 AI301 讲义零模糊伴读，右侧停靠多会话侧栏、流式 KaTeX、内联本地 Mermaid 流程图、可点击 [S1]-[S4] 引文回跳胶囊与 TTFT/tok-s/Cache 遥测" width="100%" />
  <br />
  <em><strong>现代 AI 助教工作台（零模糊双标签侧栏）：</strong>自适应多会话侧栏、按供应商分组的内联模型快切与 6 档能力守卫思考滑块（<code>EffortVisualSlider</code>）、6 专家 × 3 风格 × 6 个 <code>/</code> 技能、流式 KaTeX + <strong>本地内联 Mermaid 架构图渲染</strong>、可点击回跳原文的 <code>[S1]–[S4]</code> 引文胶囊（支持 <code>Alt+←</code> 返回）、双轨清洗自动记忆与实时 <code>TTFT</code> / <code>tokens/s</code> / Prompt Cache 遥测。</em>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/18a-ai-provider-settings.png" alt="工业级 AI 服务商 5 步配置台 Step 1：17 套预设、4 大协议端点归一化与 # 原样覆写、多 Key 轮询池与 sk_enc_v2 加密库" width="100%" />
      <br />
      <strong>5 步工业级 AI 服务商配置台与 <code>sk_enc_v2</code> 加密库</strong><br />
      <sub>内置 17 套预设覆盖 <strong>4 大协议</strong>（OpenAI Chat / OpenAI Responses / Gemini / Anthropic + 本地 Ollama/LM Studio），支持 <code>#</code> 端点原样覆写、多 Key 轮询与 4 层首包前容灾、在线拉取 <code>/models</code> 与 7 槽位只写加密隔离。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/18-ai-settings-rag-sandbox.png" alt="Step 4 向量与生图中的 5 阶段高精度 RAG 与 Rerank 设置及 0ms 零计费本地检索命中测试台（14ms 返回 5 条 RRF 排序命中片段）" width="100%" />
      <br />
      <strong>v4.8 5 阶段高精度 RAG、Rerank 与零计费命中测试台</strong><br />
      <sub>融合离线 BM25+ / 多跳图谱扩散 / MMR、<code>.skemb</code> Int8 向量、自带 Embedding、多厂商 <code>/rerank</code> 精排 + <code>0.35</code> 拒答防注水、有界本地 <code>kb_search</code>/<code>kb_read</code> 工具，并内置即时<strong>零计费检索命中测试台</strong>（<code>14ms</code> 查看 RRF 排序片段）。</sub>
    </td>
  </tr>
</table>

---

## 完整核心能力矩阵（v1.0 – v4.8）

| 能力域 | 核心实现细节 |
| :--- | :--- |
| **双语精读与挖空回忆** | 四态语言透镜（`纯英` / `英+中` / `双栏` / `仅中文`）、解耦式精读 / 速记、全组件双语堆叠块（`::::compare` / `::::example{fade="true"}` / `::::pitfall` / `::::condition` / `::::intuition` / `::::proof` / `::::note`）、全局与单卡挖空（`Alt+C`）、**v4.8 `<ClozeStudioModal>`**（左右分屏实时预览、12 格式编辑器、选区高亮按颜色联动转 `{{@color|...}}` 挖空、系统挖空可逆隐藏）、1–5 级数字熟练度、顶置行内批注、`:term` 术语浮窗、GPU `translate3d` 零缝侧栏滑动。 |
| **统一 5 色标注、筛选与收藏夹** | 旗帜/高亮/波浪画线统一中性 **5 色 `StudyColor`**（红/黄/绿/蓝/紫）+ **`<ColorLegendEditorDialog>`**（`<= 10` 字素自定义备注）；**v4.8 三端自适应 `<SelectionAskBar>`**（离线标注 + 5 个 AI 预填动作）；鼠标优先 **5 组正交 `<ConceptFilterBar>`**（`\`）+ 页内嵌入式双态 **`<InlineCollapsibleFilterBar>`**；**多分组自定义收藏夹**一键发起本组抽背/组卷。 |
| **全真模拟考场与 OLAP 诊断（v4.2–v4.5）** | 标准试卷单列流（`layout: above`）、**全 8 类题型**（多空部分给分、`composite` 分小问双语 Rubric、显式 `difficultyScore: 1–10` 与 9 客观 / 7 主观考察维度）、随堂练习 / 全真限时模考、自动草稿续答、右键划除干扰项、三档置信度、非阻塞**对照放大（`25%–400%`）**、零模糊可调宽 **`ContextDrawer`**，以及统一 **`ExamDiagnosticWorkspace`**（客观 × 主观四象限、难度阶梯、改选/误排正解漏斗、三画像自适应降级）。 |
| **FSRS 间隔重复与学习分析** | `ts-fsrs` 双轨调度（Anki 短期学习步、顽固卡识别、考前倒计时冲刺与内联改期、SRS 自动化规则）、**v4.8 `<VerticalFeedStage>`**（`56px` 单轴右轨 + 背面独立 4 档防误触评分托盘）、**双标签错题薄弱本**（非破坏性提权保 `cardJson` 不可变）、Dexie v5 遥测日志、**零依赖 SVG 分析图表套组**（45 天热力图、30 天负荷波峰、保留率曲线、自评 vs 实考哑铃图）、已存档 AI 诊断报告与独立 **`/demo.html`** 三画像沙箱。 |
| **双视图图谱与多领域知识库** | **先修依赖 DAG ⇄ VOSviewer 语义关联气泡网**（确定性 Louvain 聚类 + ForceAtlas2/VOS、0–100 S/A/B/C/D 重要度排行榜侧栏、缩略图、锁定上下游）；6 类有向语义关系（`prereq` / `extends` / `contrasts` / `supersedes` / `implements` / `relates`）；非课程 **`kbType`**（`course` / `codebase` / `project_log` / `adr` / `research`）、`::::adr` 与 `::::postmortem`、自动过时决策警示及跨库 3 级 `Cmd+K` 检索。 |
| **现代 AI 助教、5 阶段 RAG 与密钥库（v4.0–v4.8）** | 净室 MIT 5 步 `AiSettingsDialog`（4 协议、17 预设、`#` 原样覆写、多 Key 轮询池、在线 `/models`、4 层首包前容灾）、**7 槽位只写 `sk_enc_v2` PBKDF2 WebCrypto 加密库**（锁库冻结 rerank/search/embedding/key 篡改）、6 档视觉思考滑块、6 专家 × 3 风格 × 6 `/` 技能、多模态 PDF/图片附件与混合媒体画廊、本地内联 Mermaid / 隐私门控 PlantUML / 两阶段生图、**5 阶段高精度 RAG + `/rerank` + `0.35` 拒答防注水 + 本地 `kb_search`/`kb_read` 工具 + 0ms 零计费命中测试台**、Byte-0 KV-Cache 前缀一致、ACV 启发式上下文压缩与 `[S#]` 原文回跳。 |
| **设计系统、本地持久化与零外链产物** | 中性优先视觉体系与 100% Lucide 线性图标（契约 C1–C10 见 `docs/component-gallery-and-business-dictionary.md`）、**13 套精选浅/深零 FOUC 主题 + 自定义色种**、三域排版、解耦式 `zh-CN`/`en` 界面国际化、可录制自定义快捷键（`?`）、Dexie v5 + `localStorage` + **File System Access API 本地文件挂载**（支持「仅本地文件」隐私模式）+ **三标签导出中心**（模块化 JSON + 精细筛选 AI 学习包）、**Studio**（`dist/studio/`）+ **Portable** 零外链单文件 HTML（`dist/portable/portable.html`）+ 单章/单卷切片导出。 |

---

## 内置示范知识库

| 课程 / 知识库目录 | 代码与名称 | 类型 | 规模与亮点 |
| :--- | :--- | :--- | :--- |
| [`courses/ml-transformer-demo`](courses/ml-transformer-demo/course.yaml) | **`AI301`** · *Transformer 架构与大模型推理系统* | `course`（旗舰） | **3 周模块 · 15 知识卡 · 15 术语 · 双套模拟卷（20 题 · 全 8 题型 · 显式 `1–10` 难度与考察维度）。** 在线演示与本文全部截图的源课程，贯通 Attention、RoPE、Prefill/Decode 屋顶线、KV-Cache、GQA、FlashAttention、PagedAttention、连续批处理、投机解码、FP8 量化、前缀缓存与 PD 分离。 |
| [`courses/database-systems`](courses/database-systems/course.yaml) | **`COMP3021`** · *数据库系统：事务处理与并发控制* | `course` | **2 周模块 · 8 知识卡 · 5 术语 · 1 套模拟卷（9 题 · 全 8 题型）。** 覆盖 ACID、Steal/No-Force、WAL 恢复时间线、冲突可串行化、Strict 2PL 与 MVCC 快照隔离。 |
| [`courses/llm-serving-adr`](courses/llm-serving-adr/course.yaml) | **`ADR-OPS`** · *大模型推理架构决策（ADR）与线上复盘库* | `adr`（非课程） | **1 模块 · 3 张工程决策/复盘卡。** 演示自适应无考场侧栏、`::::adr`、`::::postmortem` 与 `supersedes` 触发的自动过时警示。 |

---

## 快速上手

### 环境要求
- **Node.js** `>= 22` · **pnpm** `10+` · **Python** `3.10+`（运行随附 AI Agent 技能 CLI 与单元测试）

```bash
# 1. 克隆并安装依赖
git clone https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams.git
cd ScholarKit-Agent-Notes-Exams
pnpm install --frozen-lockfile

# 2. 校验全部 3 个知识库 Schema、语义指令、本地矢量图与题库 Rubric 分值
pnpm run check

# 3. 启动本地实时开发工作台（http://localhost:5173）
pnpm run dev
# 提示：访问 http://localhost:5173/?demo=1 可在本地一键挂载满配模拟演示数据；
# 运行 `pnpm run dev:demo` 可直接打开三画像分析报表沙箱。

# 4. 运行类型检查、197 项单元测试与双模生产构建
pnpm run typecheck
pnpm test
pnpm run build        # -> dist/studio/（含 index.html 与 demo.html）+ dist/portable/portable.html
```

### 定向导出单门课 / 单章 / 单套模拟卷离线 HTML

```bash
# 将 AI301 整门导出为零外链便携离线单文件 HTML
pnpm exec tsx packages/compiler/index.ts portable --target ml-transformer-demo
pnpm exec vite build --config vite.portable.config.ts

# 定向导出单章讲义或独立单套模拟卷（自动内联关联知识卡供右侧抽屉溯源）
pnpm exec tsx packages/compiler/index.ts portable --target module:mod-01-attention
pnpm exec vite build --config vite.portable.config.ts

pnpm exec tsx packages/compiler/index.ts portable --target exam:llm-systems-mock
pnpm exec vite build --config vite.portable.config.ts
```

---

## 安装与使用随附 AI Agent 技能

### 方式一：在仓库内直接运行（零配置自动发现）

```bash
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/ml-transformer-demo
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/ml-transformer-demo --exam-id llm-systems-mock
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/ml-transformer-demo --exam-id serving-systems-sprint

# 初始化并构建任意外部课程工作区
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py init \
  --course-dir ./my-course/outputs --id algorithms \
  --title-en "Algorithms & Complexity" --title-zh "算法设计与分析" --code CS2040
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py build --course-dir ./my-course/outputs
```

*（Windows PowerShell 若未映射 `python3`，可将命令中的 `python3` 替换为 `python`。）*

### 方式二：安装到 Codex / Claude Code / Antigravity

将 `skills/` 下的 `lecture-notes-making` 与 `course-exam-making` 复制或软链接为**同级目录**放入你的 Agent 技能目录（如 `~/.codex/skills/`、`~/.claude/skills/` 或 `<workspace>/.agents/skills/`），再配置环境变量 `SCHOLARKIT_ROOT`：

```bash
# macOS / Linux
export SCHOLARKIT_ROOT="/path/to/ScholarKit-Agent-Notes-Exams"

# Windows PowerShell
$env:SCHOLARKIT_ROOT = "C:\path\to\ScholarKit-Agent-Notes-Exams"
```

<details>
<summary><strong>可直接复制粘贴的 Agent 制课与命题提示词示例</strong></summary>

- **制作双语周讲义：** `请使用 $lecture-notes-making 技能，将 ./slides/week03-serving.pdf 整理为 ScholarKit 双语模块写入 ./my-course/outputs。对照原论文核验公式、采用配对双语 ::::compare / ::::example / ::::pitfall 块与 6 类语义关系，最后运行 check 与 build。`
- **命制大学闭卷模拟卷：** `请使用 $course-exam-making 技能，针对 ./my-course/outputs 的 mod-01..mod-03 命制一套 45 分钟标准难度模拟卷，显式标注 difficultyScore (1–10) 与考察维度，图示使用 layout: above，零稻草人干扰项并写全逐选项中文排错理由与分小问双语 Rubric。`

</details>

---

## 架构与目录结构

```text
ScholarKit-Agent-Notes-Exams/
├── .github/workflows/
│   ├── ci.yml                     # CI verify：pnpm check、typecheck、197 项 TS 单测、构建与 Python 技能单测
│   └── pages.yml                  # GitHub Pages 自动构建与部署（完整工作台 + /demo.html + /portable.html）
├── courses/
│   ├── ml-transformer-demo/       # AI301 3 周旗舰示范课 + 2 张矢量架构图 + 2 套全维度模拟卷
│   ├── database-systems/          # COMP3021 数据库系统示范课 + 模拟卷
│   └── llm-serving-adr/           # ADR-OPS 非课程工程知识库（kbType: adr、:::adr、:::postmortem）
├── docs/
│   ├── authoring-guide.md         # Schema v1.0 讲义与题库完整语法规范
│   ├── component-gallery-and-business-dictionary.md  # 全局组件展廊、契约 C1–C10 与业务术语字典
│   └── assets/showcase/           # 22 张实机验证高清 PNG 截图 + 3 支精选交互动效 GIF
├── packages/
│   ├── schema/                    # 权威 Zod 数据契约与编译包脱水/复水编解码器
│   └── compiler/                  # unified AST 编译器、KaTeX/Shiki/Mermaid 预渲染与 3 层审计
├── src/
│   ├── components/                # ai/、charts/（OlapCharts + SvgCharts）、exam/、retention/（flashcards/）、shell/、study/、ui/
│   ├── demo/                      # AnalyticsDemoApp（/demo.html）、analytics-mock-data.ts 与 showcase-seed.ts
│   ├── engine/                    # Dexie v5、本地文件挂载、FSRS、混合 RAG/Rerank、4 协议 AI 客户端与加密库
│   ├── entries/                   # studio-main.tsx、portable-main.tsx、analytics-demo-main.tsx
│   └── lib/                       # 熟练度、5 色 StudyColor、自定义挖空、诊断引擎、考察维度、13 主题与 i18n
├── tests/                         # 29 套测试文件（197 项全绿，覆盖 v2.0–v4.8）
├── NOTICE.md                      # MIT 开源许可声明与净室设计灵感致谢
└── skills/                        # 跨平台 lecture-notes-making 与 course-exam-making 技能包
```

---

## 致谢与开源合规

本项目基于 **[MIT License](LICENSE)** 开源（Copyright (c) 2026 Leon40818），完整合规声明与核心依赖致谢请参阅 **[NOTICE.md](NOTICE.md)**。

- **架构与交互设计灵感致谢**：衷心致谢 **[Cherry Studio](https://github.com/CherryHQ/cherry-studio)**（基于 **AGPL-3.0** 协议）为 ScholarKit 工业级 AI 服务商配置模式（Master–Detail 供应商工作台、协议感知端点归一化与 `#` 原样覆写、多 API Key 轮询池与分 Key 健康检查、在线 `/models` 发现、显式采样参数开关、多层级首包前容灾故障转移、清除上下文分割线、响应遥测及中性优先设计原则）提供的架构与 UX 设计灵感。
- **净室 MIT 声明**：**ScholarKit 未复制、移植或改写任何 Cherry Studio 的源代码、资源或衍生文件。** 项目全部 TypeScript/React 代码均为基于 MIT 协议独立编写的 100% 原创净室实现。
