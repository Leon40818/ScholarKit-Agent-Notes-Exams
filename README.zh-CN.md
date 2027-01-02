# ScholarKit — 双语课程笔记、模拟考场与 AI 学习工作台

> **将高密度课件 PDF、教材与工程文档一键转化为零外链、可交互的网页端双语自学笔记（`笔记制作` / `双语学习笔记`）、大学级模拟考试刷题平台（`习题制作` / `模拟考卷`）、多维 OLAP 学习分析报表、FSRS 主动回忆抽认卡工坊与净室 BYOK AI 助教——基于 React 19、Vite 8、Tailwind v4 (OKLCH)、KaTeX、Shiki、Mermaid、`ts-fsrs`，并随附跨平台 AI Agent Skills（`lecture-notes-making` 与 `course-exam-making`）。**

[![在线演示主站](https://img.shields.io/badge/在线体验-ScholarKit_完整工作台-2563eb?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/)
[![三画像报表沙箱](https://img.shields.io/badge/数据报表沙箱-三学生画像对比分析-10b981?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/demo.html)
[![离线单文件版](https://img.shields.io/badge/零外链离线版-AI301_单文件_HTML-f59e0b?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/portable.html)
[![原生组件展廊](https://img.shields.io/badge/设计系统-Native_Storybook-7c3aed?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/storybook/)

[![CI](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml)
[![GitHub Pages 部署](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/pages.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Vite 8](https://img.shields.io/badge/Vite-8-646cff)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6)
![单测通过](https://img.shields.io/badge/单元测试-252_全部通过-10b981)
![主题与ACV](https://img.shields.io/badge/主题工坊-22_套_ACV_自适应-6366f1)
![UI治理](https://img.shields.io/badge/UI_治理-C1--C13_%C2%B7_21_条门禁-0ea5e9)

[English](README.md) | **简体中文**

---

<p align="center">
  <img src="docs/assets/showcase/01-hero-study-workbench.png" alt="ScholarKit 双栏双语精读工作台实机全景：AI301 示范课双栏对照、独立成行关系组、置顶个人批注、纯 CSS 纸墨轮廓批注气泡、5 色高亮画线、KaTeX 公式、零跳转关联题抽屉与可拖拽调宽折叠大纲" width="100%" />
  <br />
  <em><strong>实机浏览器截屏（AI301 旗舰示范课 · 双栏对照精读）：</strong>逐项对齐的双语知识卡、独立成行的先修/解锁/易混关系组、置顶个人批注预览、纯 CSS 纸墨轮廓批注气泡、ACV 自适应 5 色荧光高亮与波浪画线、构建期 KaTeX 公式、关联练习题零跳转单题抽屉，以及支持自由拖拽调宽与按小节折叠的 5 色加权目录轨。</em>
</p>

## 在线实时体验（已挂载高样本真实学习与考情数据）

无需部署、无需登录、纯静态浏览器直开——打开即体验全部交互功能：

| 在线演示入口 | 开箱即体验的完整能力 |
| :--- | :--- |
| **[ScholarKit 完整工作台](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/)** | 内置 3 大互补知识库（**`AI301`** 4 周 24 知识点 + 48 题双模考旗舰课 + **`COMP3021`** 数据库系统 + **`ADR-OPS`** 工程架构决策库），完整挂载破形考前倒计时、规则+AI 双模 7 日计划、1–5 级熟练度、22 套 ACV 主题与 5 色标色微调、Cloze Studio 挖空工坊、自定义收藏夹、5 场渐进模考档案与时序攻克漏斗、45 天热力图与零 LLM 教育心理学规则解读、FSRS 准备台网格 / 加权无界瀑布流 / 多形态沉浸精刷轨、DAG ⇄ VOSviewer 语义气泡网，以及零 API Key 示范 AI 助教对话。 |
| **[三学生画像数据报表沙箱 (`/demo.html`)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/demo.html)** | 纯内存隔离沙箱，一键对比 **3 类典型学生画像**（*桌面全信号冲刺* / *触屏零标注自适应降级* / *考前高危红警急救*），完整展示 Scale Break 考情总览、客观 × 主观四象限诊断、1–10 难度阶梯、改选/误排正解漏斗、30 天复习负荷预测波峰与已存档 AI 诊断报告。 |
| **[AI301 零外链便携单文件 HTML (`/portable.html`)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/portable.html)** | 单文件完整内联 React、KaTeX `.woff2` 字体、Shiki 双主题代码、Mermaid 矢量 SVG 与 Base64 本地架构图；右键「另存为」后双击 `file://` 断网即用，零外部网络请求。 |
| **[原生组件与页面 Storybook (`/storybook/`)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/storybook/)** | 基于 Vite 8 构建的交互式设计系统展廊，一键切换 `1440`/`1024`/`390` 三档视口与 22 套 ACV 主题，实机对照 **C1–C13 契约** 与 9 大核心页面骨架对齐效果。 |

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
    B2 --> B3["四态双语透镜 · 交互挖空工坊<br/>ACV 5 色标注 · 收藏夹 · AI RAG"]
  end

  subgraph S3["阶段 3 · 模考诊断与长效巩固 (Retention Loop)"]
    C1["Zod 强校验题库 YAML<br/>8 类全题型 + 难度与考察维度"] --> C2["随堂练习 / 全真限时模考<br/>对照放大 · 划除干扰项 · 双语 Rubric"]
    C2 --> C3["OLAP 与规则路由诊断<br/>FSRS 网格/瀑布流/精刷 · 双视图图谱"]
  end

  A4 --> B1
  B3 -. "conceptIds 锚点回链与零跳转单题/知识抽屉" .-> C1
  C3 -. "薄弱信号、有效学时计时与 FSRS 优先闭环" .-> B3
```

---

## 完整能力全景展示

> 全文精选 **27 张浅/深双主题实机高清截图** 以便逐像素检视视觉细节与数据报表，并配以 **5 支聚焦多步交互流的精炼 GIF**（单支仅 `500 KB–1.1 MB`）。

### 一、课程学习总览：Scale Break 考前倒计时、统一指标带与双模 7 日计划

全站采用统一页面底板（彻底消除无意义嵌套卡片堆叠），融合视觉传达与认知心理学设计——以 **Scale Break 破形大字倒计时** 强化紧迫感、**蔡格尼克未完成闭环** 驱动 80% 达标线推进，并支持无 LLM 规则路由与 AI 固定计划双模切换：

<p align="center">
  <img src="docs/assets/showcase/12-mastery-dashboard.png" alt="课程学习总览：08 天 18 时破形考前倒计时、内置预设 UnifiedDateTimePicker、非对称四列统一指标带、熟练度与旗标直达芯片，以及智能规则与 AI 定制双模 7 天学习计划" width="100%" />
  <br />
  <em><strong>课程学习总览（<code>学习总览</code>）：</strong>破形大字倒计时配双轨推进条（<code>考前窗口推进</code> vs. <code>核心必考点就绪度 S/A</code>）、内嵌考期预设的定制 <code>&lt;UnifiedDateTimePicker&gt;</code>、非对称四列统一指标带、1–5 级熟练度与 5 色旗标一键直达芯片，以及可一键切换/固定的<strong>智能规则计划 × AI 定制 7 日学习计划</strong>。</em>
</p>

---

### 二、双语精读、主动回忆挖空、统一 5 色标注与收藏夹工作台

每章讲义将阅读密度（精读 / 速记）、四态语言透镜（纯英 / 英+中 / 双栏 / 仅中文）、全局与单卡三态挖空过滤（全部挖空 / 仅个人挖空 / 关闭挖空）、可自由拖拽调宽的左右侧栏、可折叠小节大纲以及统一 5 色标注正交解耦：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/02-bilingual-blocks-widgets.png" alt="全组件双语堆叠对比矩阵、分步衰减数值例题与易错警示块" width="100%" />
      <br />
      <strong>全组件双语堆叠语义块（<code>::::compare</code> / <code>::::example</code> / 提醒块）</strong><br />
      <sub>配对 <code>:::en</code> / <code>:::zh</code> 对比矩阵支持一键突出 <code>[!]</code> 核心差异；分步衰减例题逐阶揭晓推理；附可折叠证明、易错警示与 <code>:term</code> 双语术语浮窗。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/03-selection-askbar.png" alt="自适应划词工具条：5 色荧光高亮与波浪画线、划词批注、制作/安全批量删除挖空、搜笔记与 5 个 AI 预填动作" width="100%" />
      <br />
      <strong>自适应划词工具条 × 纯 CSS 纸墨批注气泡</strong><br />
      <sub>划选正文（含跨挖空局部选区）即弹出 <strong>ACV 5 色</strong>高亮/波浪画线、纯 CSS 纸墨轮廓批注气泡、创建或批量安全删除挖空（告别易误触的悬停 <code>×</code>）、搜笔记，以及直出 <strong>5 个 AI 预填动作</strong>。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/04-cloze-studio-modal.png" alt="交互式挖空闪卡工坊 ClozeStudioModal：左右分屏自动撑高预览、Undo/Redo、个人优先挖空管理与系统卡最小路径增量覆写" width="100%" />
      <br />
      <strong>交互式挖空工坊（<code>&lt;ClozeStudioModal&gt;</code>）+ 撤回/重做</strong><br />
      <sub>随文自动撑高的左右分屏预览、完整 <code>Undo/Redo</code>、个人挖空置顶管理、按颜色联动转为 <code>{{@red|...}}</code> 闪卡，并通过<strong>最小路径 Myers 差异补丁引擎</strong>支持对系统卡进行无损覆写与可逆逻辑删除。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/05-composable-filter-bar.png" alt="鼠标优先 5 组正交线性复选组合筛选栏与顶部快捷动作重构版 Cmd+K 检索中心" width="100%" />
      <br />
      <strong>5 组正交组合筛选栏（<code>\</code>）× 快捷置顶检索中心</strong><br />
      <sub>自由叠加 5 色旗标、<code>1–5</code> 熟练度与未评估、S/A/B/C/D 重要度梯队、学习信号与收藏夹；并配合顶部常驻快捷动作的重构版 <code>Cmd+K</code> 全局检索中心。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/06-collections-workbench.png" alt="多分组自定义收藏夹工作台：统一单底板、无重复入口、页内折叠筛选、双栏知识卡、独立关系行与置顶批注优先展示" width="100%" />
  <br />
  <em><strong>多分组自定义收藏夹工作台（<code>收藏夹</code>）：</strong>统一单底板零重复入口设计，支持色标自定义分组（<code>重点收藏</code>、<code>考前必背 · 公式推导</code>、<code>推理系统高频坑</code>、<code>训练显存与后训练对齐</code>）、嵌入式折叠多维筛选、置顶批注优先显示，并一键发起本组 FSRS 抽背或组卷刷题。</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/demo-active-recall-and-cloze.gif" alt="主动回忆与挖空操作演示 GIF：双栏精读切换全页挖空并逐空点击切换显隐" width="92%" />
  <br />
  <em><strong>主动回忆挖空交互演示：</strong>在双栏精读中一键开启全页挖空 &rarr; 直接单击单个挖空在「挖空 / 揭晓答案」间切换，同时完整保留首尾精准划词体验。</em>
</p>

---

### 三、FSRS 智能记忆复习套件：准备台网格、加权瀑布流与多形态沉浸精刷

基于视觉传达与认知心理学原则重构整套记忆体验——**固定宽左缘视觉锚点（`S/A/B/C/D`）+ 形态/长度聚类 + 学习者优先加权瀑布流 + 四档内容宽度 + 可定制多形态操作轨**：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/13-flashcards-setup-catalog.png" alt="闪卡准备台商品卡片网格：左上角严格按固定宽等级锚点 [S/A/B/C] -> 掌握状态 [易忘 ×6] -> 四色题型 [概念] 排布，右侧独立星标与旗标槽位，一键进入考前速览或沉浸精刷" width="100%" />
      <br />
      <strong>闪卡准备台商品网格（固定宽视觉锚点 × 形态聚类）</strong><br />
      <sub>每张卡左上角统一以等宽 <code>20×20px</code> <strong>等级徽标（<code>S/A/B/C/D</code>）</strong>建立纵向眼动锚线，紧邻同类宽胶囊 <code>[掌握/易忘状态]</code> + <code>[四色题型]</code>；右侧独立星标/旗标槽位零混用，直观预览筛选结果并一键直达<strong>考前速览</strong>或<strong>沉浸精刷</strong>。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/13b-flashcards-masonry-skim.png" alt="Nord 深色主题考前无界加权瀑布流：等宽错落多列、正背双面同时展开、KaTeX 公式与 ACV 暗色下划线自适应，卡片高度按学习者薄弱权重 65% + 重要度 35% 错落分布" width="100%" />
      <br />
      <strong>考前无界加权瀑布流（Nord 深色主题）</strong><br />
      <sub>专攻考前快速扫盲的只读双面瀑布流：等宽多列自然错落，按<strong>学习者薄弱度 65%（遗忘次数/低熟练度/超期）+ 考点重要度 35%</strong>决定视觉权重；单击任一卡片弹出双面对照详情页（右侧编辑面板默认折叠、独立记忆展开状态）。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/13c-flashcards-immersive-rail.png" alt="沉浸精刷主舞台：四档页面宽度居中呈现、翻面 KaTeX 参考解析、有效学时计时器、右侧操作轨与底部吸底四档评分条" width="100%" />
      <br />
      <strong>沉浸精刷主舞台 × 吸底评分条 × 5 等分圆环</strong><br />
      <sub>整页自然滚动 + 吸底四档间隔评分条（<code>重来/困难/良好/简单</code>），支持 <code>J/K</code> / <code>←/→</code> / 移动端左右滑切题、单击正反双向翻面、5 步撤回记忆、<strong>5 等分同心熟练度圆环</strong>、防挂机学时计时与鼓励式退出确认弹窗。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/13d-deck-settings-rail-dnd.png" alt="光学居中宽模态复习设置台：左侧/右侧/顶部粘滞/底部粘滞四方位、5 种操作轨形态（含方形与圆形极简纯图标）、双态实时预览、外延虚线零抖动拖拽排序与页签级 Info" width="100%" />
      <br />
      <strong>光学居中宽设置台 × 多形态操作轨拖拽 × 页签级 Info</strong><br />
      <sub>自由选择<strong>左 / 右 / 顶部粘滞 / 底部粘滞</strong>停靠方位与 5 种轨型（单列圆、双列对齐、蜂窝双列交错、紧凑矩形、<strong>方形/圆形极简纯图标</strong>）；通过零抖动拖拽与外延虚线分割线（<code>&gt;----&lt;</code>）实时双态预览常态/更多按钮，并配备<strong>页签级 Info 指导</strong>。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/demo-flashcards-immersive-masonry.gif" alt="闪卡套件全流程操作演示 GIF：准备台网格 -> 考前无界瀑布流 -> 沉浸精刷翻面 -> 打开复习设置切换圆形极简图标轨与页签级 Info" width="92%" />
  <br />
  <em><strong>FSRS 智能记忆套件全流程演示：</strong>筛选浏览商品网格 &rarr; 切换考前无界瀑布流快速扫盲 &rarr; 进入沉浸精刷翻面 &rarr; 打开光学居中复习设置自定义圆形极简操作轨并查看页签级使用指引。</em>
</p>

---

### 四、大学级全真模拟考场、非阻塞对照放大与 Scale Break 考后诊断报告

完整支持 **8 类题型**（单选、多选、判断、罗马数字组合、多空部分给分填空、代码追踪、简答与混合分小问 `composite` 综合大题）、随堂练习 / 全真限时模考、未交卷自动续答、右键划除干扰项、三档置信度与**零跳转单题复盘抽屉**：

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
  <img src="docs/assets/showcase/09-exam-diagnostic-workspace.png" alt="Scale Break 峰终考后多维诊断报告：77% 破形实考得分、70% 真实掌握率、92s 均题专注用时、本卷高光、失分去向分布、最值得先修的 3 个关键发现与双联动态诊断图谱" width="100%" />
  <br />
  <em><strong>Scale Break 峰终考后多维诊断报告（<code>ExamDiagnosticWorkspace</code>）：</strong>首屏即见破形得分（<code>77%</code> vs. 扣除蒙对后真实掌握率 <code>70%</code>）、本卷高光激励、6 类失分归因与 3 个最高杠杆关键发现；下方联动「考察题型 × 薄弱花瓣图 × 答题节奏直方图」，支持拖拽框选题段、图例多选点亮、一键圆圈重置与<strong>零跳转单题复盘抽屉</strong>。</em>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/demo-exam-split-zoom-drawer.gif" alt="考场分屏对照放大与零模糊抽屉动效演示" width="100%" />
      <br />
      <strong>考场图文分屏与零模糊抽屉演示</strong><br />
      <sub>即时判分核对逐选项理由 &rarr; 展开左右分屏对照放大 &rarr; 切换综合大题勾选 Rubric 并拖宽知识溯源抽屉。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/demo-exam-report-drilldown.gif" alt="测验诊断档案一键钻取完整考后多维诊断报告与双联图表演示" width="100%" />
      <br />
      <strong>测验档案钻取与多维报告联动演示</strong><br />
      <sub>从历史测验档案一键进入完整诊断报告 &rarr; 检视破形总览、双联题型/花瓣图与全卷答题节奏分析。</sub>
    </td>
  </tr>
</table>

---

### 五、学习分析中心、同卷时序演进档案、错题薄弱本与三画像沙箱

基于 Kimball 可加原子遥测事实、**防挂机有效学习计时引擎**、**不依赖 LLM 的教育心理学规则路由专项解读**与零依赖响应式 SVG 图表引擎（`OlapCharts.tsx` + `SvgCharts.tsx`）：

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/10-analytics-overview-charts.png" alt="学习分析全局概览：非对称四列核心指标带、5 色盘 45 天学习热力图（滚轮贯通页面无卡顿）与零 LLM 规则路由诊断解读栏" width="100%" />
      <br />
      <strong>全局学习概览 × 规则路由教育心理学解读</strong><br />
      <sub>非对称四列核心指标带、支持 5 套色盘切换与垂直滚轮顺畅贯通的 45 天活跃热力图、无模型依赖的间隔分布规则解读与下一步建议，以及一键直达三画像沙箱入口。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/10b-analytics-longitudinal-archive.png" alt="历史测验诊断档案与同卷多次时序演进攻克漏斗：5 场渐进模考、加长型试卷下拉选择、得分率从 53% 提升至 77%（+24%）、均题提速 21s 与 7 道错题闭环修复" width="100%" />
      <br />
      <strong>历史测验档案 × 同卷多次时序演进与逐题攻克漏斗</strong><br />
      <sub>支持勾选任意 2 场纵向对比，并通过加长下拉选择器透视同一套卷多次复刷轨迹（<code>53% → 77%</code> 提分 <code>+24%</code>、均题提速 <code>21s</code>、已修复 <code>7</code> 道历史错题与待闭环顽固题直达复盘）。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/10b-analytics-retention-dumbbell.png" alt="未来 30 天复习负荷波峰预测、实测与理论记忆保留率曲线、记忆强度分布常忘卡速达与分章掌握堆叠条" width="100%" />
      <br />
      <strong>30 天负荷波峰预测、实测保留率曲线与自评-实考哑铃图</strong><br />
      <sub>提前洞察未来 30 天复习波峰、对比实测与理论记忆保留率、直达高遗忘顽固卡（Leech），并对照「笔记自评 vs 实考表现」暴露高估盲区。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/11-analytics-3persona-sandbox.png" alt="独立三学生画像分析沙箱 /demo.html：桌面全信号冲刺、触屏零标注自适应降级与考前高危急救三套画像一键切换与 4 亮点导览" width="100%" />
      <br />
      <strong>独立三学生画像分析沙箱（<code>/demo.html</code>）</strong><br />
      <sub>一键切换<em>桌面全信号冲刺</em>、<em>触屏零标注自适应降级</em>与<em>考前高危急救</em>三类画像，体验 5 场高样本模考、4 大亮点直达导览与已存档 AI 诊断报告。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/14-error-weakness-notebook.png" alt="双标签错题与薄弱点工作台：聚合错题与存疑题、薄弱知识点本、内置有效学习计时器与一键专项重练" width="100%" />
  <br />
  <em><strong>双标签错题与薄弱本（<code>错题与薄弱点</code>）：</strong>统一汇聚模考错题/低置信度蒙对题、AI 误区记忆、低熟练度（<code>1–3分</code>）与高遗忘 FSRS 信号，非破坏性提升薄弱卡复习优先级，并内置防挂机有效学习计时器同步汇总至分析报表。</em>
</p>

---

### 六、零遮挡双视图知识图谱、22 套 ACV 主题工坊、非课程知识库与原生 Storybook

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/15-knowledge-graph-dag-dark.png" alt="Nord 极夜深色主题先修依赖 DAG 图谱：24 知识点 36 条先修链、右上角固定零遮挡缩放控制栏、5 步熟练度色阶与右下角缩略图" width="100%" />
      <br />
      <strong>交互式先修依赖 DAG（Nord 深色 · 24 节点 / 36 先修链）</strong><br />
      <sub>跨 4 周自动拓扑分层，配备右上角固定零遮挡缩放 HUD、稳定底部锁定栏、5 步熟练度色阶与右下角缩略图；近邻聚焦模式点击空白防误退，仅由显式「恢复全图」或 <code>Esc</code> 退出。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/16-semantic-bubble-vosviewer.png" alt="VOSviewer 语义关联气泡网：24 气泡 49 关联 7 主题组、右上角零遮挡 HUD、底部稳定操作栏自动安全避让平移、右下角缩略图与侧栏内平滑滚动的 0-100 重要度排行榜" width="100%" />
      <br />
      <strong>VOSviewer 语义气泡网 × 自动安全避让 × 重要度排行</strong><br />
      <sub>确定性 Louvain 聚类 + ForceAtlas2/VOS 呈现 6 类语义关系；点击靠下气泡自动触发平滑安全避让留出底部操作栏视野，右侧 0–100 S/A/B/C/D 排行榜仅在侧栏内部滚动联动、绝不拉扯主视口。</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/19-appearance-22themes-acv.png" alt="外观与排版工坊：22 套精选浅色（10）与深色（12）零 FOUC 主题、ACV 5 色标注自适应与同色域微调、4 档全局内容宽度、三域排版与页签级 Info" width="100%" />
      <br />
      <strong>22 套精选主题工坊 × ACV 5 色感知适配 × 4 档内容宽度</strong><br />
      <sub>内置 <strong>10 浅 + 12 深</strong>精选零 FOUC 主题与自定义色种；集成 <strong>ACV 感知对比度计算引擎</strong>自动适配红/黄/绿/蓝/紫 5 色标色并支持同色域安全微调；新增<strong>窄 / 标准 / 宽 / 铺满</strong> 4 档全局内容宽度与页签级 Info。</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/21-storybook-gallery.png" alt="原生 Vite 8 组件与页面 Storybook 工作室：支持 1440/1024/390 三视口切换、22 主题实时切换、C1-C13 原子契约矩阵、纯 CSS 纸墨批注气泡与 9 大页面骨架并排对齐" width="100%" />
      <br />
      <strong>原生 Vite 8 组件与页面 Storybook（<code>/storybook/</code>）</strong><br />
      <sub>实时演练全部原子与复合原语、<strong>契约 <code>C1–C13</code></strong>、22 套 ACV 主题、<code>1440</code>/<code>1024</code>/<code>390</code> 视口与 9 大核心页面骨架并排一致性验收。</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/20-adr-noncourse-kb.png" alt="非课程 ADR 工程知识库示范（kbType: adr）：展示 ADR-001 自动过时警示徽章、:::adr 决策卡与自适应无考场侧栏" width="100%" />
  <br />
  <em><strong>非课程通用知识库（<code>kbType: adr</code> / <code>codebase</code> / <code>research</code>）：</strong>面对工程架构决策、科研日志与代码库文档自动隐藏考试外壳，原生支持 <code>::::adr</code>、<code>::::postmortem</code> 容器、基于 <code>supersedes</code> 关系的自动「已被更新方案替代」警示以及跨库 <code>Cmd+K</code> 检索。</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/demo-graph-vosviewer-and-themes.gif" alt="图谱近邻隔离、22 主题 ACV 标色微调与页签级 Info 演示 GIF" width="92%" />
  <br />
  <em><strong>双视图图谱、22 套 ACV 主题与页签级 Info 演示：</strong>锁定气泡并仅看近邻 &rarr; 无缝切换先修 DAG &rarr; 打开外观工坊检视 10 浅 / 12 深主题、ACV 5 色标色微调、页签级 Info 与零闪烁深色主题切换。</em>
</p>

---

### 七、现代净室 AI 助教工作台、工业级配置台与 5 阶段高精度 RAG 测试台

保持**纯静态零后端 BYOK** 架构：API 密钥全程隔离在 **7 槽位只写 PBKDF2 WebCrypto 加密库（`sk_enc_v2`）**中，绝不写入 IndexedDB 或导出快照：

<p align="center">
  <img src="docs/assets/showcase/17-ai-tutor-workbench-rag.png" alt="现代 AI 助教工作台：左侧 AI301 讲义零模糊伴读，右侧停靠多会话侧栏、流式 KaTeX、内联本地 Mermaid 流程图、可点击 [S1]-[S4] 引文回跳胶囊与 TTFT/tok-s/Cache 遥测" width="100%" />
  <br />
  <em><strong>现代 AI 助教工作台（零模糊双标签侧栏）：</strong>自适应多会话侧栏、按供应商分组的内联模型快切与 6 档能力守卫思考滑块（<code>EffortVisualSlider</code>）、6 专家 × 3 风格 × 6 个 <code>/</code> 技能、一键生成并固定 7 日学习计划至总览页、流式 KaTeX + <strong>本地内联 Mermaid 架构图渲染</strong>、可点击回跳原文的 <code>[S1]–[S4]</code> 引文胶囊（支持 <code>Alt+←</code> 返回）、双轨清洗自动记忆与实时 <code>TTFT</code> / <code>tokens/s</code> / Prompt Cache 遥测。</em>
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
      <strong>5 阶段高精度 RAG、Rerank 与零计费命中测试台</strong><br />
      <sub>融合离线 BM25+ / 多跳图谱扩散 / MMR、<code>.skemb</code> Int8 向量、自带 Embedding、多厂商 <code>/rerank</code> 精排 + <code>0.35</code> 拒答防注水、有界本地 <code>kb_search</code>/<code>kb_read</code> 工具，并内置即时<strong>零计费检索命中测试台</strong>（<code>14ms</code> 查看 RRF 排序片段）。</sub>
    </td>
  </tr>
</table>

---

## 完整核心能力矩阵

| 能力域 | 核心实现细节 |
| :--- | :--- |
| **双语精读、挖空工坊与批注** | 四态语言透镜（`纯英`/`英+中`/`双栏`/`仅中文`）、精读/速记解耦、全组件双语堆叠块（`::::compare`/`::::example`/`::::pitfall` 等）、独立成行关系组（前置/解锁/易混）、三态全局与单卡挖空过滤（全部/仅个人/隐藏）、首尾无阻碍划词与批量安全删除挖空、**`<ClozeStudioModal>`**（`Undo/Redo`、自动撑高预览、个人优先排序、色彩指纹挖空）、**纯 CSS 纸墨批注气泡**、置顶批注优先展示、可自由调宽左右侧栏与可折叠小节大纲，以及**最小路径 Myers 差异补丁引擎**（UTF-16 代理对安全 + 上下文锚定单调 Rebase + 可逆逻辑删除，支持编辑/逻辑删系统卡）。 |
| **ACV 5 色标注、筛选与收藏夹** | **ACV 感知对比度 5 色引擎**（红/黄/绿/蓝/紫）跨 22 套主题自动适配对比度 + 同色域安全微调 + `<ColorLegendEditorDialog>`；三端自适应 `<SelectionAskBar>`（离线标注 + 5 个 AI 预填动作）；快捷动作置顶重构版 `Cmd+K` 检索中心；5 组正交 `<ConceptFilterBar>`（`\`）+ `<InlineCollapsibleFilterBar>`；统一单底板多分组自定义**收藏夹**。 |
| **FSRS 闪卡套件（网格·瀑布流·精刷）** | `ts-fsrs` 双轨调度（Anki 短期学习步、顽固卡检测、考前冲刺改期、条件自动标注）；**准备台商品网格**落实**固定宽左缘视觉锚点（`[S/A/B/C/D] → [掌握状态] → [四色题型]`）**与形态/长度聚类；**考前无界加权瀑布流**（等宽错落双面展开，权重 **65% 学习者薄弱 + 35% 考点重要度**）；**沉浸精刷**（整页滚动 + 吸底四档评分条、5 步撤回、`J/K`/`←/→`/手势滑切、**5 等分熟练度圆环**、可折叠详情编辑面板、鼓励式退出弹窗）；**可定制多形态操作轨**（左/右/顶粘滞/底粘滞 × 5 形态含方形/圆形极简纯图标 + 零抖动外延虚线拖拽）。 |
| **全真模拟考场与 Scale Break 诊断** | 标准单列试卷流（`layout: above`）、**全 8 类题型**（多空部分给分、`composite` 分小问双语 Rubric、显式 `1–10` 难度与 9 客观/7 主观考察维度）、随堂练习 / 限时模考、自动续答、右键划除干扰项、三档置信度、非阻塞**对照放大（`25%–400%`）**、零模糊可调宽 **`ContextDrawer`**、**零跳转单题复盘抽屉**，以及 **Scale Break 峰终考后诊断工作台**（题型/花瓣/答题节奏三图联动、框选题段、图例多选、一键重置与规则路由专项解读）。 |
| **学习分析、时序档案与课程总览** | 统一单底板**学习总览**（破形大字倒计时、内置预设 `<UnifiedDateTimePicker>`、非对称指标带、**智能规则 + AI 固定双模 7 日学习计划**）；跨页面**防挂机有效学时计时器**；**历史测验档案与同卷时序演进攻克漏斗**；5 色盘 45 天热力图（垂直滚轮顺畅贯通）；30 天负荷波峰、保留率曲线与自评-实考哑铃图；**双标签错题薄弱本**；独立 **`/demo.html`** 三画像沙箱。 |
| **双视图图谱与多领域知识库** | **先修依赖 DAG ⇄ VOSviewer 语义关联气泡网**（确定性 Louvain + ForceAtlas2/VOS 覆盖 6 类语义关系、固定右上角零遮挡缩放 HUD、稳定底部锁定栏与自动**安全避让平移**、防误退近邻聚焦、缩略图、侧栏内滚动联动的 0–100 S/A/B/C/D 重要度排行）；非课程 **`kbType`**（`course`/`codebase`/`project_log`/`adr`/`research`）、`::::adr`/`::::postmortem`、自动过时警示及跨库检索。 |
| **现代 AI 助教、5 阶段 RAG 与密钥库** | 净室 MIT 5 步 `AiSettingsDialog`（4 协议、17 预设、`#` 原样覆写、多 Key 轮询池、在线 `/models`、4 层首包前容灾）、**7 槽位只写 `sk_enc_v2` PBKDF2 WebCrypto 加密库**、6 档视觉思考滑块、6 专家 × 3 风格 × 6 `/` 技能、多模态 PDF/图片附件、本地内联 Mermaid / 隐私门控 PlantUML / 两阶段生图、**5 阶段高精度 RAG + `/rerank` + `0.35` 拒答防注水 + 本地 `kb_search`/`kb_read` 工具 + 0ms 命中测试台**、Byte-0 KV-Cache 前缀一致、ACV 启发式上下文压缩与 `[S#]` 原文回跳。 |
| **设计系统、工程治理与零外链产物** | **22 套精选浅（10）/深（12）零 FOUC 主题** + 自定义色种、**4 档全局内容宽度**（窄/标准/宽/铺满）、三域排版、解耦式 `zh-CN`/`en` 界面国际化、覆盖全部 11 个多页签宿主的**页签级 `PageInfoButton`**、光学居中 4 档模态宽度（`C13`）、**契约 `C1–C13` + 21 条 CI 静态治理门禁 + 视觉传达与认知心理学大纲（`v1.3`，`V1–V17`）**、**原生 Vite 8 Storybook**、Dexie v5 + 本地文件挂载 + 三标签导出中心，以及 **Studio + Portable 零外链单文件 HTML + Storybook** 三套产物。 |

---

## 内置示范知识库

| 课程 / 知识库目录 | 代码与名称 | 类型 | 规模与亮点 |
| :--- | :--- | :--- | :--- |
| [`courses/ml-transformer-demo`](courses/ml-transformer-demo/course.yaml) | **`AI301`** · *Transformer 架构与大模型推理系统* | `course`（旗舰） | **4 周模块 · 24 原子知识卡 · 2 套高样本模拟卷（32 题 + 16 题 = 48 题 · 全 8 题型 · 显式 `1–10` 难度与考察维度）。** 在线演示与本文全部截图源课程，贯通 Attention、RoPE/YaRN/Ring Attention、Prefill/Decode 屋顶线、KV-Cache、GQA、FlashAttention、PagedAttention、连续批处理、投机解码、FP8 量化、MoE All-to-All、BF16/ZeRO Stage 1–3 与 RLHF/DPO。 |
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

# 4. 启动原生交互式组件与页面 Storybook（支持 9 大页面骨架并排对齐）
pnpm run dev:storybook

# 5. 运行全量发布门禁（check、compile、typecheck、21 条 UI 治理与功能字典审计、
#    252 项单测，以及 Studio + Portable + Demo + Storybook 全量构建）
pnpm run verify:release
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
│   ├── ci.yml                     # CI verify：check、typecheck、21 条 UI 治理、252 项 TS 单测、构建与 Python 技能单测
│   └── pages.yml                  # GitHub Pages 自动部署（完整工作台 + /demo.html + /portable.html + /storybook/）
├── courses/
│   ├── ml-transformer-demo/       # AI301 4 周旗舰示范课（24 知识点）+ 矢量图 + 2 套高样本模拟卷（48 题）
│   ├── database-systems/          # COMP3021 数据库系统示范课（8 知识点）+ 模拟卷（9 题）
│   └── llm-serving-adr/           # ADR-OPS 非课程工程知识库（kbType: adr、:::adr、:::postmortem）
├── docs/
│   ├── authoring-guide.md         # Schema v1.0 讲义与题库完整语法规范
│   ├── component-gallery-and-business-dictionary.md  # 全局组件展廊、契约 C1–C13 与业务术语字典（v2.9）
│   ├── visual-design-psychology-guidelines.md        # 11 章视觉传达与认知心理学设计大纲 + V1–V17 验收清单（v1.3）
│   ├── feature-ui-dictionary.md   # 原子级双向功能 <-> UI 映射字典（与 feature-ui-registry.json 同步）
│   ├── development-acceptance-handbook.md            # 阶段开发规范、原语决策树与 CI 发布清单
│   ├── architecture/              # ui-consistency-audit.md、feature-ui-registry.json、feature-ui-orphan-report.md
│   └── assets/showcase/           # 27 张实机验证浅/深双主题高清 PNG 截图 + 5 支精选交互动效 GIF
├── packages/
│   ├── schema/                    # 权威 Zod 数据契约与编译包脱水/复水编解码器
│   └── compiler/                  # unified AST 编译器、KaTeX/Shiki/Mermaid 预渲染与 3 层审计
├── src/
│   ├── components/                # ai/、charts/（OlapCharts + SvgCharts）、exam/、retention/（flashcards/）、shell/、study/、ui/
│   ├── demo/                      # AnalyticsDemoApp（/demo.html）、analytics-mock-data.ts 与 showcase-seed.ts
│   ├── engine/                    # Dexie v5、本地文件挂载、FSRS、混合 RAG/Rerank、4 协议 AI 客户端与加密库
│   ├── entries/                   # studio-main.tsx、portable-main.tsx、analytics-demo-main.tsx、storybook-main.tsx
│   ├── storybook/                 # 原生 Vite 8 组件与 9 大页面并排对齐 Storybook 工作室
│   └── lib/                       # 熟练度、22 套 ACV 主题、最小路径补丁引擎、规则路由诊断、学时计时与 i18n
├── tests/                         # 37 套测试文件（252 项全绿，覆盖 v2.0–v4.8.11）
├── NOTICE.md                      # MIT 开源许可声明与净室设计灵感致谢
└── skills/                        # 跨平台 lecture-notes-making 与 course-exam-making 技能包
```

---

## 致谢与开源合规

本项目基于 **[MIT License](LICENSE)** 开源（Copyright (c) 2026 Leon40818），完整合规声明与核心依赖致谢请参阅 **[NOTICE.md](NOTICE.md)**。

- **架构与交互设计灵感致谢**：衷心致谢 **[Cherry Studio](https://github.com/CherryHQ/cherry-studio)**（基于 **AGPL-3.0** 协议）为 ScholarKit 工业级 AI 服务商配置模式（Master–Detail 供应商工作台、协议感知端点归一化与 `#` 原样覆写、多 API Key 轮询池与分 Key 健康检查、在线 `/models` 发现、显式采样参数开关、多层级首包前容灾故障转移、清除上下文分割线、响应遥测及中性优先设计原则）提供的架构与 UX 设计灵感。
- **净室 MIT 声明**：**ScholarKit 未复制、移植或改写任何 Cherry Studio 的源代码、资源或衍生文件。** 项目全部 TypeScript/React 代码均为基于 MIT 协议独立编写的 100% 原创净室实现。
