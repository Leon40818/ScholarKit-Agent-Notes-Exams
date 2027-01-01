# ScholarKit v4.8.1 全站体验精修、单题抽屉、挖空与图谱重构修复计划

> **当前版本**：`v1.2.0`  
> **维护位置**：`docs/plans/active/scholarkit-v48-hotfix/`（完成后归档至 `docs/plans/archive/scholarkit-v48-hotfix/`）  
> **修改铁律**：严禁全文件覆写塌缩细节；仅通过局部增量编辑或新增 `specs/*.md` / `reviews/*.md` 演进，任务状态必须经 `plan_ctl.py` 带实证原子更新。

## 一、全站诊断摘要与核心修复原则

本计划严格运行于基于 V4.8 基线（commit `771853e`）开辟的独立干净工作树 `D:\software\Antigravity\workspaces\scholarkit-v4.8-hotfix`（分支 `fix/v4.8-bugfix`），**全程零触碰**并行升级中的 Desktop v5.0 工作区。

围绕用户 **16 项体验反馈**及 `docs/component-gallery-and-business-dictionary.md`（v1.6）全仓排查结果，确立 7 条修复主线：
1. **数据单一真相源与视觉降噪**：彻底闭环 `migrateLegacyConceptNote` 迁移缺口（根治批注角标 `2 vs 1` 与幽灵笔记），同步修正导航「错题与薄弱本」角标漏计薄弱点及单语 `单卡挖空 N` 口径；重构批注卡片焦点与图 3 纸墨轮廓气泡，清零全站 4 处同屏重复 `<Palette>` 入口。
2. **直觉防误触挖空体系**：彻底移除悬停 `×` 误触按钮；统一系统默认挖空（运行期无损覆盖层）与个人自建挖空的用户心智，支持划选任意 1 字符在菜单一键删除挖空并 4.5s 撤销；正文点击自由切换遮挡/答案；根治遮挡提示左右双端裁切；补齐 `ClozeStudioModal` Undo/Redo、防重叠头部与无冗余勾选；单卡挖空管理个人置顶并支持悬停降透+正文呼吸闪烁。
3. **全站单题不离场抽屉闭环**：扩展 `ContextDrawer` 支持「知识卡 ↔ 单题」双向回溯栈；修复学习分析历史报告漏传 `onJumpToQuestion` 导致「查看原题与解析」消失 Bug；同步收口知识卡 `关联练习题`、交卷报告、历史报告、演示沙箱、错题本与 `Cmd+K` 全局搜索为不离场单题抽屉。
4. **C3 单页单入口 + C10 载体 B 全站工作台统一**：收藏夹、知识图谱与错题本全面升级为页内双态嵌入式 `<InlineCollapsibleFilterBar>`，彻底消灭漂移左上角的顶部浮层、空组 `命中 0 / 0`、一页 3 搜索框与右侧排行重复控件；同步修复讲义页 `TopCenterFilterPopover` 忽略左栏宽度的偏移问题。
5. **沉浸单横版闪卡 + 复习策略易用化 + 全站 Info 体系**：废除横/竖双模分裂，融合右轨操作打造「开局配置 → 沉浸复习（杂项收进侧边抽屉/弹窗）」两段式单横版闪卡；「更多」改为右轨同列/并列展开并删除重复「标旗」；正反两面支持点击卡片与 `Space`/`Enter` 翻面翻回；移动端左右滑 & 桌面端 `J`/`K` & `←`/`→` 未翻面/已翻面均可切换上下题（上一题自动清空评分最多 5 步记忆，下一题默认「良好」且支持自定义绑定，点熟练度自动下一题）；重命名「牌组设置」为「复习设置」并补齐新手指导、公式试算与全站 8 处统一 `<PageInfoButton>`。
6. **搜索中心与顶部菜单栏直觉重设计**：`CommandPalette` 默认折叠无套盒 `<FilterSection>` 过滤区（释放 200px+ 高度），空查询置顶「快捷动作」且接入关键词过滤；`AppShell` 顶栏基于现代 Web 空间隐喻重排（中央：`[精读|速记] [语言视角] | [全页挖空(零跳动开关)] [筛选]`；右侧：`[🔍 检索] | [🌐 中 🌙 🎨 ⌨] | [📌 ⤢ 📑] [✨ AI 助教]`），并同步整治 `CollectionsView` 同款变身挖空钮与 `ExportCenterDialog` 6 处嵌套 `<fieldset>`。
7. **空间掌控与专注交互**：知识图谱（DAG + 语义气泡网）只看近邻模式禁点击空白误退全图、修复双层全屏与居中缩放；浏览知识点时左右侧栏支持无障碍自由拖拽调宽并记忆持久化（保持顶栏隐藏 0px 贴底不变量），右侧章节目录支持按小节折叠与 ScrollSpy 优雅联动。
8. **组件原子拆解 + 交互式 Storybook + 双向功能字典 + CI 门禁体系（Phase B）**：修复收官后按页面正向 + Tailwind 样式反向全量拆解并清理全部 15+ 处残余跨页样式分叉，构建交互式 Component & Page Storybook 供肉眼逐页核验；重构按页面细化至单按钮/操作的双向功能字典并完成正反向孤儿审计清零；编制阶段开发验收手册、自动化审计脚本（`audit:ui`、`audit:feature-map`）并嵌入 `.github/workflows/ci.yml` 永久守护一致性。

## 二、子文档路由表

| 模块文档 | 职责摘要 | 覆盖波次 | 状态 |
| :--- | :--- | :---: | :---: |
| [CHANGELOG.md](CHANGELOG.md) | 版本增量演进日志（只追加） | 全周期 | Active |
| [specs/01-knowledge-card-relations-bubble-and-annotations.md](specs/01-knowledge-card-relations-bubble-and-annotations.md) | 知识卡三组独立关系条（超 2 行折叠）、图 3 纸墨轮廓批注气泡、批注计数单一真相源与全站计数/C3 配色入口治理 | Wave 1 | Active |
| [specs/02-cloze-interaction-studio-and-manager.md](specs/02-cloze-interaction-studio-and-manager.md) | 移除悬停 `×`、划词 1 字符删挖空、点击切遮挡/答案、自适应提示容器、闪卡工坊 Undo/Redo/防重叠/去冗余勾选、单卡挖空管理个人置顶+悬停降透呼吸闪烁 | Wave 2 | Active |
| [specs/03-question-drawer-and-report-parity.md](specs/03-question-drawer-and-report-parity.md) | 统一单题不离场 `ContextDrawer`（双向回溯栈 + 复盘/随堂练习）、历史报告缺失按钮修复与全站单题入口统一抽屉化 | Wave 3 | Active |
| [specs/04-flashcards-collections-and-filter-unification.md](specs/04-flashcards-collections-and-filter-unification.md) | 收藏夹 C10 载体 B 页内折叠筛选栏迁移（修 `0/0` 与重复条）、`TopCenterFilterPopover` 左栏偏移修复与错题本筛选统一 | Wave 4 | Active |
| [specs/06-review-settings-and-global-page-info.md](specs/06-review-settings-and-global-page-info.md) | 「牌组设置」重命名为「复习设置」、`<UnderlineTabs>` + 去套盒重构、实践指导与公式实时试算、新增快捷下一题评分绑定、全站 8 处 `<PageInfoButton>` | Wave 4 | Active |
| [specs/07-flashcard-unified-horizontal-immersive.md](specs/07-flashcard-unified-horizontal-immersive.md) | 废除横/竖分裂统一沉浸横版（开局配置→沉浸专注）、融合右轨「更多」同/并列展开与去重标旗、正反双面点击翻回、左右滑 & `J`/`K`/`←`/`→` 切题与 5 步自动撤销闭环 | Wave 4 | Active |
| [specs/08-command-palette-and-topbar-redesign.md](specs/08-command-palette-and-topbar-redesign.md) | 搜索中心 `CommandPalette` 折叠无套盒筛选与快捷动作置顶/关键词匹配；顶栏基于空间隐喻黄金重排与零跳动挖空开关重构（含 `CollectionsView` & `ExportCenterDialog` 同类整治） | Wave 5 | Active |
| [specs/05-graph-redesign-and-resizable-sidebars.md](specs/05-graph-redesign-and-resizable-sidebars.md) | 图谱近邻模式禁空白误退、DAG/气泡网去重全面重构（唯一搜索/范围/筛选 + 瘦身排行 + 全屏/缩放对齐）、左右侧栏拖拽调宽、右侧目录按小节折叠与 Phase A 回归验收 | Wave 6 | Active |
| [specs/09-component-anatomy-consistency-and-storybook.md](specs/09-component-anatomy-consistency-and-storybook.md) | 全站 9 页面 + 14 弹窗/抽屉原子拆解、Tailwind 反向聚类审计与残余分叉收敛、原生交互式 Component & Page Storybook 展廊建设 | Wave 7 | Active |
| [specs/10-bidirectional-feature-ui-dictionary.md](specs/10-bidirectional-feature-ui-dictionary.md) | 按页面原子级功能字典重构（`feature-ui-registry.json` + `feature-ui-dictionary.md` + Gallery v2.0）与正反向功能↔UI 孤儿全量审计清零 | Wave 8 | Active |
| [specs/11-acceptance-handbook-and-ci-gates.md](specs/11-acceptance-handbook-and-ci-gates.md) | 阶段开发验收手册（Checklist）、自动化审计脚本（`audit:ui` / `audit:feature-map`）、全量治理回归测试与 `.github/workflows/ci.yml` 永久门禁嵌入 | Wave 9 | Active |

## 三、任务完成情况表单（plan_ctl 自动同步）

<!-- plan-tasks:start -->
> **完成表单状态**：`17/17` 已验收（跳过 `0` · 进度 `100%` · 进行中 `0` · 待验证 `0` · 失败 `0` · 受阻 `0` · 待开始 `0`）｜**门禁判定**：全部验收通过 · 可归档  
> **状态图例**：`[x]` 已验收 · `[?]` 待验证 · `[~]` 进行中 · `[!]` 失败 · `[!B]` 受阻 · `[-]` 跳过 · `[ ]` 待开始（**严禁手改勾选框**，经 `plan_ctl.py` 原子更新）


<details><summary>已验收 / 跳过任务（17 项）</summary>

- `H1` `[x]` 重构知识卡三组独立关系条（每组独立成行 + 超 2 行实测折叠） — Wave 1 H1 verified: tsc 0 errors, 197/197 tests passed
- `H2` `[x]` 重设计划词批注纯 CSS 纸墨轮廓气泡（还原图 3、零 Emoji、剪贴板洁净） — Wave 1 H2 verified: tsc 0 errors, 197/197 tests passed
- `H3` `[x]` 闭环遗留 note 迁移根治批注计数 2 vs 1 并统一全站角标口径 — Wave 1 H3 verified: tsc 0 errors, 197/197 tests passed
- `H4` `[x]` 重构批注卡片视觉层级并清零全站 4 处同屏重复配色说明入口 — Wave 1 H4 verified: tsc 0 errors, 197/197 tests passed
- `H5` `[x]` 移除挖空悬停小 x、支持划词 1 字符菜单删挖空与正文点击切换遮挡/答案 — Wave 2 H5 verified: tsc 0 errors, 197/197 tests passed
- `H6` `[x]` 根治遮挡提示左右截断、补齐闪卡工坊 Undo/Redo/头部防重叠并去顶部冗余勾选 — Wave 2 H6 verified: tsc 0 errors, 197/197 tests passed
- `H7` `[x]` 重构单卡挖空管理（个人置顶 + 已移除默认可恢复 + 悬停降透与正文呼吸闪烁） — Wave 2 H7 verified: tsc 0 errors, 197/197 tests passed
- `H8` `[x]` 落地 ContextDrawer 单题不离场抽屉、修复历史报告按钮消失并全站统一抽屉化 — Wave 3 H8 verified: tsc 0 errors, 197/197 tests passed
- `H9` `[x]` 将收藏夹与错题本迁移为页内折叠筛选栏并修复 TopCenterFilterPopover 左栏偏移 — Wave 4 H9 verified: tsc 0 errors, 197/197 pass
- `H10` `[x]` 重构知识图谱（禁近邻空白误退 + 去重布局 + C10 页内筛选）、可调宽侧栏、可折叠目录与全量治理验收 — Wave 6 H10 verified: check 0 warnings, tsc 0 errors, 204/204 tests, s…
- `H11` `[x]` 重命名并重构复习设置（UnderlineTabs/去套盒/实践指导/公式试算/快捷下一题绑定）与全站 8 处统一 Pa… — Wave 4 H11 verified: tsc 0 errors, 197/197 pass
- `H12` `[x]` 闪卡统一为融合右轨的沉浸横版（开局配置→沉浸专注、右轨更多去重、双击/点击翻回、左右滑与 J/K 切题及 5 步回退） — Wave 4 H12 verified: tsc 0 errors, 197/197 pass
- `H13` `[x]` 重设计搜索中心（折叠无套盒筛选 + 快捷动作置顶与关键词检索）及顶部菜单栏语义分组与零跳动挖空开关 — Wave 5 H13 verified: tsc 0 errors, 197/197 tests passed
- `G1` `[x]` 全站 9 页面+14 弹窗组件原子拆解、Tailwind 反向聚类审计与残余跨页分叉统一收敛 — Wave 7 G1 verified: tsc 0 errors, 204/204 tests pass
- `G2` `[x]` 构建原生交互式 Component & Page Storybook 工作室（原子/原语/页面骨架三层 + 浅深色/三… — Wave 7 G2 verified: tsc 0 errors, build:storybook pass, 204/204 tests…
- `G3` `[x]` 按页面原子级重构双向功能字典并完成正向（功能→UI）与反向（UI→功能）全量孤儿审计清零 — Wave 8 G3 verified: audit-feature-ui-map.ts rc=0 (10 pages, 39/39 ent…
- `G4` `[x]` 编制阶段开发验收手册与 Checklist、落地自动化治理审计脚本及全量回归单测并嵌入 CI 门禁流水线 — Wave 9 G4 verified: pnpm run verify:release rc=0, 205/205 tests passe…

</details>
<!-- plan-tasks:end -->
