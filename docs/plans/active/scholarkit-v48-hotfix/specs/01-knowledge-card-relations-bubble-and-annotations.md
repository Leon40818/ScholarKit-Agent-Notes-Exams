# Spec 01 · 知识卡三组关系条、纸墨轮廓批注气泡、批注视觉重构与全站计数/C3 入口治理

> **对应用户反馈**：#1（关系条三组独立换行 + 超过 2 行折叠）、#2（划词批注气泡样式与图标重设计）、#12（批注视觉焦点归位、消除重复配色入口、修复批注计数 `2 vs 1` Bug）  
> **同类举一反三**：左侧导航 `错题与薄弱本` 漏计薄弱知识点、`单卡挖空 N` 单语计数口径、`ExportCenterDialog` / `FlagPickerPopover` / `ClozeStudioModal` 重复 `<Palette>` 入口、`KnowledgeCard` 预览条把个人批注硬标为“AI 问答”、`CommandPalette` 孤立未迁移笔记

---

## 1. 知识卡顶部三组独立关系条（`H1`）

### 1.1 根因定位
- `src/components/study/KnowledgeCard.tsx:1551–1682` 使用单一跨组贪心预算 `DEFAULT_VISIBLE_LINKS = 6`（按 `prereqs -> unlocks -> confusablePeers` 依次扣减），导致三组挤在同一流中，且在有 1 前置 + 4 解锁后续时只剩 1 个配额给 `易混邻近`（甚至有 9 个关联时直接吞掉整个 `易混邻近` 标签）。
- `concept.prereqs` 未像 `topo.directParents` 那样做存在性校验与去重；`解锁后续 (${unlocks.length})：` 在被切片后仍展示总数。

### 1.2 修复设计
1. **三组独立成行**：将 `concept-bidirectional-links` 容器由单行 `flex-wrap` 改为竖向三行容器（`flex flex-col gap-1.5 w-full border-t border-border/55 pt-2`）：
   - 第 1 组：前置知识（对 `concept.prereqs` 去重并保留有效顺序）
   - 第 2 组：解锁后续（`topo?.directChildren ?? []`）
   - 第 3 组：易混邻近（`!compact` 时的去重 `sharedParentSiblings + sameLayerPeers`）
   - 任一组为空时不渲染该行，零多余空白。
2. **按组真实两行溢出才折叠（`<RelationChipRow>` 内部子组件）**：
   - 每行结构：`flex items-start gap-2`（左侧固定标签 `shrink-0 leading-6`，右侧芯片容器 `flex-1 min-w-0 flex flex-wrap items-center gap-1.5`）。
   - **真实 2 行测量算法**：
     - 挂载 `ResizeObserver` 监听芯片容器宽度变化，在 `useLayoutEffect` 中读取每个芯片子元素的 `offsetTop`（按 `Math.abs(top - rowTop) > 4` 归并不同视觉行）。
     - 若全部芯片总行数 `<= 2`：完整展示全部芯片，**不渲染折叠按钮**（`isOverflowing = false`）。
     - 若总行数 `> 2`：计算出恰好填满前 2 行且留出末位「展开其余 N 项 ▾」按钮空间的可见截断索引 `visibleLimit`；折叠态仅展示 `items.slice(0, visibleLimit)` + `[展开其余 N 项 ▾]`，展开态展示全部芯片 + `[收起 ▴]`。
     - **SSR / JSDOM 零布局回退**：当容器 `offsetWidth === 0` 时不误判折叠（默认全显，等有真实宽度后精确测量）。
   - 同步适配 `ContextDrawer` 内的 `<KnowledgeCard inDrawer />`（窄抽屉下同样按真实 2 行自动收敛）。
3. **测试适配**：更新 `tests/v25-v46-layout-search-workflow-designsystem.test.ts:185–187` 旧的 `DEFAULT_VISIBLE_LINKS = 6` 字符串硬断言，改为验证三组独立行结构与按组两行溢出折叠逻辑。

---

## 2. 划词批注气泡样式重设计（`H2`）

### 2.1 根因定位
- `src/lib/text-decorations.ts:710` 在 `data-badge-label` 写入原生彩色 Emoji `💬 ${spec.count}`，配合 `src/styles/tokens.css:1146–1211` 胶囊药丸样式渲染，跨平台视觉粗糙且违背全站 100% 线性图标零 Emoji 规范。

### 2.2 修复设计（严格还原图 3 纸墨极简线性轮廓气泡）
1. **移除 Emoji，保留 100% 剪贴板洁净与零 `data:` URI（严守 C10/CSP 红线）**：
   - `src/lib/text-decorations.ts:697–726`（`createAnnotationBadgeElement`）：将 `data-badge-label` 改为纯数字 `String(spec.count)`（保留 `data-count`、`data-color`、`data-sk-ann-group`、`aria-label` 与 `title`），DOM 内部依然零文本子节点，确保 `window.getSelection().toString()` 100% 洁净。
2. **纯 CSS 轮廓对话气泡 + 左下角尖尾（`src/styles/tokens.css`）**：
   - `.sk-ann-badge`：
     - `position: relative; display: inline-flex; align-items: center; justify-content: center; vertical-align: 0.22em;`
     - `min-width: 1.32rem; height: 1.06rem; padding: 0 0.28rem; margin-left: 0.24rem; margin-bottom: 0.14rem;`
     - `border-radius: 0.34rem;`（圆角矩形而非大椭圆药丸）
     - `border: 1.25px solid color-mix(in srgb, var(--sk-ann-bubble-ink) 58%, var(--border));`
     - `background: color-mix(in srgb, var(--sk-ann-bubble-ink) 6%, var(--surface));`（纸墨低饱和轻底）
     - `color: color-mix(in srgb, var(--sk-ann-bubble-ink) 82%, var(--foreground));`
     - `font-family: var(--sk-font-sans); font-size: 0.64rem; font-weight: 560; line-height: 1; font-variant-numeric: tabular-nums;`
   - **纯 CSS 左下角尖尾（`::before`）**：
     - 定位在 `left: 0.24rem; bottom: -0.22rem;` 的 `0.32rem × 0.32rem` 旋转菱形（`transform: rotate(-45deg); border-left: 1.25px solid inherit; border-bottom: 1.25px solid inherit; background: inherit; border-bottom-left-radius: 1px;`），视觉上无缝融合成参考图 3 的一体化线性对话气泡轮廓！
   - **居中数字（`::after`）**：`content: attr(data-count); position: relative; z-index: 1;`
   - **五色映射（`red | yellow | green | blue | purple` + 兼容 `violet | rose`）**：通过局部 CSS 变量 `--sk-ann-bubble-ink` 驱动边框、背景与文字，明暗双主题均符合 Soft Ink 柔和对比度。
   - **Hover / Focus 态**：柔和提亮边框与背景并微上浮 `translateY(-0.5px)`，焦点环走 `focus-visible`。

---

## 3. 批注计数分裂 Bug 根治与全站计数口径统一（`H3`）

### 3.1 根因定位
- `migrateLegacyConceptNote(rec)`（`src/engine/db.ts:1356–1383`）仅在 `hydrateFromLocalSnapshot`（本地文件挂载路径）被调用；常规启动 `reloadStorage()`（`study-context.tsx:2338`）、`loadAllProgress()`（`db.ts:3461`）、`mergeProgressSnapshots()`（`db.ts:4402`）全部跳过了迁移！
- 导致旧数据 / `showcase-seed.ts` 同时含有 `rec.note` 与 `rec.annotations[]` 时：
  - `KnowledgeCard.tsx:375–380` 算 `(hasNote ? 1 : 0) + annotationCount = 2`；
  - `ConceptAnnotationsPanel.tsx` / `ContextDrawer.tsx` 只读 `getConceptAnnotations(id)` 算 `1`（且对于仅含 `rec.note` 的 ~10 张卡片，右轨显 `1` 点进去却显 `共 0 条`）。

### 3.2 修复设计
1. **单一真相源迁移收口**：
   - 在 `loadAllProgress()`（`src/engine/db.ts`）、`mergeProgressSnapshots()`（`src/engine/db.ts`）以及 `reloadStorage()`（`src/engine/study-context.tsx`）统一执行 `migrateLegacyConceptNote(normalizeConceptProgressRecord(rec))`；
   - 在 `reloadStorage()` 中，若检测到任何记录被迁移（`changed === true`），异步批量回写 Dexie 持久化表并同步镜像，彻底消除历史遗留 `rec.note`；
   - 在 `KnowledgeCard.tsx:375–380` 移除 `(hasNote ? 1 : 0)` 双重累加，**全站所有批注计数（知识卡右轨、批注预览条、抽屉 Tab 角标、批注面板顶部与子页签、闪卡面）全部唯一读取 `getConceptAnnotations(concept.id).length`**；
   - 修复 `KnowledgeCard.tsx:1706–1713` 批注预览条把个人批注硬标为 `"AI 问答"` 的文案 bug（改为动态按 `origin` 显示准确统计，如“1 条批注”或“2 条批注 · 含 1 条 AI”）；
   - `CommandPalette.tsx:575–585`：搜索索引统一从迁移后的 `annotations[]` 读取，彻底消除点击无结果的幽灵 `legacy note` 命中项。
2. **全站同类计数口径统一修复**：
   - **`AppShell.tsx:266, 891`（左侧导航「错题与薄弱本」角标）**：原先仅计算 `unresolvedWrongCount`，漏计 `weakAggregation.totalCount`。改为统一展示待处理错题与薄弱点汇总数（`unresolvedWrongCount + weakOnlyCount` 或与 `ErrorNotebook` 双 Tab 之和对齐，并在 `title` 中清晰标明“X 道错题 · Y 个薄弱知识点”）。
   - **`KnowledgeCard.tsx:360–364`（`单卡挖空 N` 计数）**：按当前有效语言视角过滤统计（`effectiveLang === 'en'` 只计 EN 挖空，`effectiveLang === 'zh'` 只计 ZH 挖空，双语对照计双语总数），与正文实际可见挖空 1:1 吻合。

---

## 4. 批注卡片视觉层级重构与全站配色说明 C3 单一入口整治（`H4`）

### 4.1 根因定位
- `ConceptAnnotationsPanel.tsx:1022–1095` 在每条划词批注的引文与正文之间横插了一整排高饱和 5 色圆点 + `<Palette>` 按钮，完全抢走批注正文焦点，并造成同屏 `1 + N` 个 `<Palette>` 重复入口。
- 全仓审计另外发现 3 处违反 C3 单页单入口的重复 `<Palette>` 入口：`ExportCenterDialog.tsx`、`FlagPickerPopover.tsx`、`ClozeStudioModal.tsx`。

### 4.2 修复设计
1. **批注卡片内容优先重构（`ConceptAnnotationsPanel.tsx:870–1195`）**：
   - 视觉顺序重排为：
     1. **紧凑顶部元信息行**：轻量来源标签（个人笔记 / AI 问答）+ 语种标记 + 置顶标记；右侧为低对比度操作图标（置顶 / 编辑 / 删除）。
     2. **原文引文条**（如有）：紧凑单行/双行引文，左侧 `2.5px` 竖线直接体现当前波浪线色标语义，悬停触发正文呼吸闪烁、点击定位。
     3. **批注正文（绝对视觉主角）**：紧接引文下方，适当增强文字清晰度（`text-[13px] leading-relaxed text-foreground`），无任何色块打断视线！
     4. **底部静音脚注行**：左侧时间戳，右侧仅放**单个轻量当前色标切换胶囊**（`8px` 小圆点 + 当前色标备注名 + 极小 `▾` 箭头）。默认折叠 5 色盘；点击后原地展开紧凑 5 色微切换条（选色后自动收起），**完全不包含 `<Palette>` 按钮**！
   - 保留面板顶部工具栏唯一「配色说明」入口 `annotations-header-color-legend-btn`（L593）。
2. **全站 3 处同类重复 `<Palette>` 入口同步清零**：
   - `src/components/shell/ExportCenterDialog.tsx:1514`：移除 `ai_pack` 页签内与 `GranularExportFilterSection`（L2454）重复的 `ai-pack-flag-legend-btn`，只保留统一筛选区内的唯一入口；
   - `src/components/study/FlagPickerPopover.tsx:291, 387`：无自定义备注时，底部引导条直接替代顶部孤立小图标（或顶部图标仅在已有备注时展示），确保弹窗内永远只有 **1 个**配色说明入口；
   - `src/components/retention/flashcards/ClozeStudioModal.tsx:1115, 1483`：保留唯一配色说明入口（高亮色下拉菜单内不再重复出现与外层横幅并存的第二入口）。

---

## 5. 验收检查项
- [ ] `KnowledgeCard` 关系条三组各占独立一行；任意组 `<= 2` 行时无折叠按钮，实测 `> 2` 行时仅该组显示折叠按钮。
- [ ] 划词批注气泡呈现图 3 风格极简圆角轮廓 + 左下角尖尾 + 居中纯数字，零 Emoji、零 `data:` URI、复制文本完全洁净。
- [ ] 含旧 `note` + 新 `annotations` 的知识卡在启动/合并后自动完成迁移，右轨、抽屉 Tab、面板顶部计数 100% 一致；导航栏「错题与薄弱本」角标涵盖薄弱知识点；`单卡挖空 N` 匹配当前可见语种。
- [ ] 批注卡片正文紧随引文展示且视觉优先级最高，5 色选择器默认折叠为底部轻量胶囊；全站 4 处页面/弹窗均严格仅 1 个配色说明入口。
