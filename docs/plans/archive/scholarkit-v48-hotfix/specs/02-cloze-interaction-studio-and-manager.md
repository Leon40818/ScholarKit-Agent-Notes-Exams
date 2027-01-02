# Spec 02 · 统一划词删挖空、点击切遮挡、自适应挖空提示、闪卡工坊修复与单卡挖空管理重构

> **对应用户反馈**：#3（去掉悬停小 `×`、选中任意字符在菜单栏删除挖空、点击挖空在显示答案与挖空间切换）、#10（系统默认挖空为何不能删的解释与统一化、单卡挖空管理个人置顶、悬停降透+正文呼吸闪烁）、#11（闪卡工坊 Undo/Redo、右上角 `×` 与 Badge 重叠、遮挡提示截断、移除顶部默认挖空勾选）  
> **同类举一反三**：遮挡截断同时修复 `FlashcardCardFace` 与讲义正文、全站 `ExamWorkbench` / `MediaInspector` 弹窗标题右侧防重叠、`RichHtml` 强改 `[Click to reveal]` 撑爆短挖空、`SelectionAskBar` 退化匹配 bug、`FlashcardSession` 全部恢复与已删默认挖空不同步

---

## 1. 架构答疑与统一心智模型：系统默认挖空为何之前不能“真删除”？

### 1.1 历史技术原因
- 课件默认挖空（源 Markdown 中的 `==answer::hint==`）是在**构建期**由 `packages/compiler/markdown.ts` 预渲染进只读静态课程包 `src/generated/*.json`（以及单文件 `portable.html`）的 `<span class="sk-cloze" data-cloze-id="...">`；浏览器运行期无法直接修改编译后的静态课程 HTML 文件。
- 因此 v4.8 引入了一套运行期覆盖层 `SuppressedSystemClozeRecord`（持久化在 Dexie + `localStorage` + 本地挂载备份），渲染期 Stage 0 将其展平为普通文本 `<span data-sk-suppressed-cloze-id="...">`，并暂停关联的系统 FSRS 卡片——但在 UI 上将其包装为“不可删、只能开关隐藏”。

### 1.2 统一后的无损“可删除 + 可恢复”心智模型
- 对用户而言，**无论挖空是课件自带还是个人新建，都应该通过完全一致的交互直接“删除”**：
  1. **划词删除一视同仁**：选中命中个人挖空或课件默认挖空（哪怕仅 1 个字符）→ 划词菜单统一显示 **「删除挖空」** 按钮 → 点击后个人挖空直接删除，课件默认挖空立即写入移除覆盖层、正文瞬间展平为普通文本、单卡挖空计数实时减 1、关联系统闪卡自动暂停，并弹出 4.5s 轻量「撤销」提示条。
  2. **管理面板干净且可反悔**：在「单卡挖空管理」中，上方显示「我新建的挖空（个人挖空）」，下方显示「当前生效的课件默认挖空」（均支持直接移除），已被删除的课件默认挖空默认收拢至最底部低干扰折叠区 **「已移除的课件默认挖空 (N)」**，支持一键「恢复」或「全部恢复」——日常视图干净直观，且 100% 保护只读课程源数据与离线单文件架构！
  3. **修复同类同步 Bug**：`FlashcardSession.tsx:1749–1755` 的「恢复全部暂停卡片」跳过与 `SuppressedSystemClozeRecord` 绑定的已删默认挖空卡，防止已删除的默认挖空卡片被悄悄复活。

---

## 2. 正文挖空交互重构（`H5`）

### 2.1 移除悬停 `×` 与触屏误触删除
- **删除注入点**：移除 `src/lib/text-decorations.ts` 中 `DISMISS_BTN_CLASS` / `createClozeDismissButton` 及其在 Stage 1（L1197–1201）和 Stage 2 Pass B（L1049, 1078, 1086）的 DOM 注入，一并消除每个挖空右侧白白占用的 ~18px 空白缝隙。
- **清理点击拦截**：移除 `src/components/study/RichHtml.tsx` 中 Priority (1) `.sk-cloze-dismiss-btn` 拦截逻辑及旧 `TouchClozeChipState` 中易误触的直删浮片（保留触控选词直接呼出 `SelectionAskBar` 的统一路径）。

### 2.2 划词 1 字符即命中挖空 + 菜单栏新增「删除挖空」
- **扩展 `extractBilingualSelectionAnchors`（`src/lib/text-decorations.ts:1322–1755`）**：
  - 新增 `resolveNodeCustomClozeMeta(textNode)` 匹配 `.sk-cloze[data-user-cloze-id]`，产出 `detectedCustomClozes`（含 `userClozeId`, `text`, `hint`, `start`, `end`），与 `detectedSystemClozes` 同步记录。
  - 修复 `SelectionAskBar.tsx:903–939` fallback 的 2 个 bug：① 去掉错误的 `selectedText.indexOf(text) < 0`（局部选词时必然 `< 0`），改为直接通过 `range.intersectsNode` + 文本节点非空切片判定；② 修正 `data-cloze-hint` 拼写错误为 `data-hint`。
- **单字符选词特例放行（`SelectionAskBar.tsx:1286`）**：
  - 正常文本仍保持 `rawText.length < 2` 不弹窗以防误触；
  - **当 `rawText.length === 1` 且选区命中任意 `.sk-cloze[data-cloze-id]` 或 `.sk-cloze[data-user-cloze-id]` 时放行呼出 `SelectionAskBar`**，完美满足“例如 `abcdefg`，选中全部或任意一个字母即可在菜单中删除挖空”！
- **三端菜单统一接入「删除挖空」按钮**：
  - 在 `FloatingSelectionState` 新增 `matchedSystemClozeIds: string[]` 与 `matchedCustomClozeIds: string[]`；
  - 当 `matchedClozeCount > 0` 时，在 `SelectionAskBar.tsx` 的 **Desktop / Tablet / Mobile** 三端离线操作行均显示清晰的 **「删除挖空 / Remove Cloze」** 按钮（带 `Eraser` / `Trash2` 线性图标，标注命中数量若 `>1`）；
  - 点击执行：对全部 `matchedCustomClozeIds` 调用 `removeCustomInlineCloze(id, { alsoDeleteLinkedCard: false })`（保留高亮与闪卡，并在撤销提示中说明），对全部 `matchedSystemClozeIds` 调用 `suppressSystemCloze(...)`，弹出 4.5s 一键撤销条并关闭划词菜单。

### 2.3 知识卡正文直接点击挖空在「显示答案 ↔ 挖空遮挡」间切换
- **双向状态统一（`RichHtml.tsx` + `tokens.css`）**：
  - 维护两个稳定键集合：
    - `revealedClozeKeysRef`（当整卡处于挖空态 `masked = true` 时，记录哪些空被用户点开显示答案 → `data-revealed="true"`）；
    - `localMaskedClozeKeysRef`（当整卡处于阅读态 `masked = false` 时，记录哪些空被用户点成了局部遮挡 → `data-local-masked="true"`）。
  - 切换整卡 `masked` 时自动清空对应反向局部覆盖集，避免状态打架。
  - **点击守卫**：在 `RichHtml.tsx` 点击 `.sk-cloze` 时，先检查 `window.getSelection()?.isCollapsed !== false`（用户刚拖选完文字时绝不误触发切换！），然后无论 `masked` 为 `true` 还是 `false`，直接单次点击即可在「显示答案」和「挖空遮挡」之间丝滑切换！
  - `tokens.css` 统一使用共享选择器 `.sk-cloze-masked .sk-cloze:not([data-revealed="true"]), .sk-cloze[data-local-masked="true"]` 驱动遮挡视觉。

---

## 3. 遮挡提示文本自适应容器根治（`H6`）

### 3.1 根因定位
- `src/styles/tokens.css:798–843` 用 `position: absolute; inset: 0; display: inline-flex; justify-content: center; overflow: hidden; text-overflow: ellipsis;` 渲染 `::after` 提示词：
  1. 遮挡盒宽被隐藏答案宽度锁死，提示词稍长就溢出；
  2. `text-overflow: ellipsis` 对 `inline-flex` 规范无效，结合居中对齐直接左右双端硬切（例如 `[5th concurrent property]` 被切成 `a concurrent prope`）！
- `src/components/study/RichHtml.tsx:341–349` 无条件把无提示挖空改写成超长的 `[Click to reveal]`（17 字符），进一步放大截断。
- 此 Bug 同时影响 `ClozeStudioModal` 预览、`FlashcardCardFace` 闪卡复习页、以及讲义正文三处。

### 3.2 修复设计
- **纯 CSS 自适应容器（`src/styles/tokens.css`）**：
  - 遮挡态（`.sk-cloze-masked .sk-cloze:not([data-revealed="true"]), .sk-cloze[data-local-masked="true"]`）：
    - 自身设为 `display: inline; font-size: 0; line-height: inherit; padding: 0; border: 0; background: transparent;`（或 `display: inline-flex; align-items: baseline; max-width: 100%;` 隐藏原文本节点：`font-size: 0; color: transparent;` 且 `> * { display: none !important; }`）；
    - `::after` 改为**正常文档流内渲染**：
      ```css
      content: attr(data-hint-label);
      position: static;
      display: inline-block;
      min-width: 3.6em;
      max-width: 100%;
      padding: 0.08rem 0.45rem;
      border-radius: 0.35rem;
      border: 1px dashed var(--primary);
      background: var(--primary-soft);
      color: var(--primary);
      font-size: 0.82rem;
      font-weight: 560;
      line-height: 1.45;
      white-space: normal;
      overflow-wrap: anywhere;
      text-align: center;
      vertical-align: baseline;
      ```
    - 容器宽度由提示文本自然撑开，超长提示在窄容器内优雅换行，**零左右裁切、零被原答案宽度锁死**！
- **精简无提示默认标签（`RichHtml.tsx:341–349`）**：
  - 无 `data-hint` 时统一使用精简 `[...]` 作为 `data-hint-label`（与 `flashcard-markdown.ts:441` 对齐），同时在 `title` / `aria-label` 保留完整「点击揭晓答案 / Click to reveal」。

---

## 4. 闪卡制作工坊 (`ClozeStudioModal`) 修复与全站弹窗防重叠整治（`H7`）

### 4.1 补齐完整 Undo / Redo（工具栏 + 快捷键）
- 在 `ClozeStudioModal.tsx` 为 `front` 与 `back` 各自维护历史栈 Hook（`useMarkdownHistory`，最多 100 步，记录 `{ value, selectionStart, selectionEnd }`）：
  - 键盘连续输入 400ms 节流合并为一条历史快照；
  - 所有程序化变更（设为挖空、取消挖空、加粗/斜体/下划线/删除线/上标/下标/高亮/字体色/列表/表格/自动修复语法）立即同步压栈，彻底解决 React 受控 textarea 破坏原生撤销栈的问题；
  - 在格式化工具栏最左侧新增 `Undo2` / `Redo2` 按钮（遵循现代 Web `role="toolbar"` 规范，使用 `aria-disabled` 保持键盘可达性）并绑定 `Mod+Z`、`Mod+Shift+Z` / `Mod+Y`（兼容 Windows & macOS），恢复文本同时精准还原光标选区！

### 4.2 修复右上角 `×` 与来源 Badge 重叠 + 全站同类弹窗审计修复
- **`ClozeStudioModal.tsx:948`**：将 `px-4 py-3 pr-12 sm:px-5` 修正为 `px-4 py-3 pr-12 sm:pl-5 sm:pr-12`（消除 `sm:px-5` 在 `>=640px` 覆盖 `pr-12` 的 Tailwind 级联 Bug），来源 Badge 增加 `min-w-0 max-w-[16rem] truncate`。
- **全站同类弹窗防碰撞同步加固**：
  - `src/components/exam/ExamWorkbench.tsx:1496, 1538, 1563`：3 处弹窗的 `<DialogTitle>` 补充 `pr-8`；
  - `src/components/study/MediaInspector.tsx:684`：头部补充 `pr-10` 保证分屏按钮组与关闭 `×` 在任何宽度均留足呼吸距。

### 4.3 移除顶部冗余「选区内包含 N 处课件默认挖空」勾选面板
- 移除 `ClozeStudioModal.tsx:1174–1205` 的默认挖空顶部勾选框面板及 `hideSystemClozesInNotes` 勾选框（及伴随的 `handleToggleDetectedSystemCloze` 脆弱正则逻辑）。
- 保留打开工坊时将选区内已有默认挖空自动带入编辑区 `{{answer::hint}}` 的初始化逻辑——用户直接在下方编辑区通过「取消挖空」按钮或常规编辑/Undo 即可随心增删！
- **连带根除 2 个深层隐藏 Bug**：
  1. 不再出现 `handleSave` 忽略勾选状态无条件隐藏全部默认挖空的 bug；
  2. `handleSave` 同步正文自定义挖空时，**显式跳过与当前未隐藏系统默认挖空完全重合的词条**，彻底杜绝保存出不可见“幽灵自定义挖空”拉高单卡挖空计数的问题！

---

## 5. 单卡挖空管理浮窗重构（`H8`）

### 5.1 个人挖空置顶 + 清晰分层
- `src/components/study/KnowledgeCard.tsx:1054–1384`：
  1. **第一区（置顶）**：「我新建的挖空 (N)」+ 右上 `+ 新建` 按钮（不再被几十条课件默认挖空挤到滚动条最底部！）；
  2. **第二区**：「课件默认挖空 (生效 N)」：每条默认挖空支持一键移除（`Trash2` / `×` 语义按钮，调用 `suppressSystemCloze` 并可撤销）；
  3. **第三区（仅在有已移除项时显示，默认折叠）**：「已移除的默认挖空 (M) ▾」：展开后可一键单条「恢复」或「全部恢复」。

### 5.2 悬停降透透视 + 正文对应挖空呼吸闪烁定位
- **DOM 零重渲染脉冲引擎（`src/lib/text-decorations.ts` + `src/styles/tokens.css`）**：
  - 新增 `pulseClozeInDom(kind: 'system' | 'custom', clozeId: string, opts?: { conceptId?: string; scrollIntoView?: boolean; durationMs?: number })` 与 `clearClozePulse()`：
    - 精确定位 `[data-concept-id="..."]` 内的 `.sk-cloze[data-cloze-id="..."]`、`[data-sk-suppressed-cloze-id="..."]` 或 `.sk-cloze[data-user-cloze-id="..."]`；
    - 添加 `.sk-cloze-pulse` 类并按需 `scrollIntoView({ behavior: 'smooth', block: 'center' })`；
  - `tokens.css` 新增 `@keyframes sk-cloze-breathe` 与 `.sk-cloze-pulse`（采用 `box-shadow` 外环 + 背景柔光呼吸动画，**完全不碰 `::after` 提示层**，在遮挡态与显示答案态下同样醒目，兼容 `prefers-reduced-motion`）。
- **浮窗悬停降透交互（`KnowledgeCard.tsx`）**：
  - 维护 `hoveredClozeKey: string | null`；
  - 鼠标 `onMouseEnter` 悬停在管理列表内任意具体挖空项（个人或默认）时：
    - 设置 `hoveredClozeKey`，使整个管理浮窗平滑降至低透明度（`opacity-25` + `transition-opacity duration-150`，保持 `pointer-events-auto` 防鼠标穿透丢失事件）；
    - 若目标挖空在另一语种列，自动感知并提示；对当前可见目标立刻调用 `pulseClozeInDom(..., { conceptId: concept.id, scrollIntoView: true })` 启动呼吸闪烁！
  - `onMouseLeave` / 关闭浮窗 / 组件卸载时立即恢复透明度并 `clearClozePulse()`。

---

## 6. 验收检查项
- [ ] 正文挖空零悬停 `×`、零右侧多余空白；单选或局部选中任意 1 字符命中系统/个人挖空时，`SelectionAskBar` 三端均出现「删除挖空」按钮并生效。
- [ ] 正文直接点击挖空可在「显示答案 ↔ 挖空遮挡」间自由切换（无论全局挖空开关开或关），且拖选划词零误触。
- [ ] 长提示挖空（如 `[5th concurrent property]`）在闪卡工坊、闪卡复习台、知识卡正文三处均随提示长度自动伸展换行，零截断。
- [ ] `ClozeStudioModal` 完整支持 `Ctrl+Z` / `Ctrl+Y` / `Ctrl+Shift+Z` 与工具栏撤销重做，右上角 `×` 与来源 Badge 零重叠，顶部冗余默认挖空勾选面板已移除。
- [ ] 单卡挖空管理面板「我新建的挖空」置顶；悬停具体项时管理卡平滑降透且正文对应挖空呼吸闪烁。
