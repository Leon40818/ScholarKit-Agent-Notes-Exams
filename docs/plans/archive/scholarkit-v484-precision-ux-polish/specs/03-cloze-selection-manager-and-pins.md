# Spec 03 · 知识卡挖空头尾顺滑划选、多挖空批量透明反馈、无闪烁挖空管理与批注置顶同步

## 1. 定位根因
1. **挖空头尾 1–2 字难以选中**（`src/styles/tokens.css:932–949` + `packages/compiler/markdown.ts:512` + `src/lib/text-decorations.ts:1028`）：
   - 明文态 `.sk-cloze` 同时具备 `padding: 0.04em 0.34em`（左右 ~5.5px 空白垫片）与 `tabindex="0"`，光标靠近首尾字符边缘按下拖动时易落入 padding 空白或触发 focusable inline 元素焦点抢占，导致浏览器选区锚点跳出字符边界；
   - 一次框选多处挖空时，`SelectionAskBar` 已实现全部删除，但三端菜单按钮文案固定为「删除挖空」未标明数量，用户无法预知影响范围。
2. **单卡挖空管理浮卡极难使用且易消失**（`src/components/study/KnowledgeCard.tsx:504–517, 1157–1167` + `src/lib/popover-stack.ts:458`）：
   - `hoveredClozeKey && 'opacity-25'` 导致鼠标移向删除按钮时浮卡瞬间发虚难以操作；
   - 悬停触发 `pulseClozeInDom(..., { scrollIntoView: true })` 引发页面自动滚屏，将顶栏锚点滚出视窗（`rect.bottom < 0`），直接触发 `useStackedAnchoredPopover` 自动关闭浮卡！
3. **批注置顶未反映在预览区**（`KnowledgeCard.tsx:1896` + 同类 bug `FlashcardCardFace.tsx:104`）：
   - 知识卡取 `annotations[annotations.length - 1]`，闪卡背面仅按时间倒序，两者均忽略 `ann.pinned` 置顶优先级。

## 2. 修复方案
- **W3-T1（挖空头尾字符无阻力划选 + 多挖空删除明确计数与完整撤销）**：
  - `tokens.css`：将明文态 `.sk-cloze` 的 `padding` 压缩为 `0.02em 0.08em`（视觉宽裕感改由 `box-shadow: 0 0 0 2px ...` 零占位渲染，光标落在文字外缘 1px 处仍精准命中首尾字符！）；
  - `RichHtml.tsx`：对未遮挡明文态 `.sk-cloze` 动态移除 `tabindex`（仅遮挡态恢复 `tabindex="0"` 支持键盘掀开），彻底消除鼠标拖选头尾字时的焦点争夺；
  - `SelectionAskBar.tsx`：三端「删除挖空」按钮在命中 `total >= 2` 处时明确显示 **`删除 ${total} 处挖空`**（`Delete ${total} Clozes`），清晰告知全部删除语义。
- **W3-T2（单卡挖空管理重构为非遮挡内联流式管理面板）**：
  - 彻底废除浮在正文之上的 `concept-cloze-manager-popover`、`opacity-25` 悬停降透与悬停自动 `scrollIntoView`；
  - 改为紧贴知识卡标题与正文之间的 **C1 发丝线单层内联折叠展开面板**（与「个人批注」条视觉同源），0px 遮挡正文、0% 滚屏自动消失风险、删除按钮 100% 稳定清晰；
  - 鼠标悬停条目仅柔和静态高亮正文对应挖空（绝不滚屏、绝不降透），同时为个人挖空与默认挖空双区均配备显式「定位」线性按钮（点击后平滑滚至正文并脉冲提示）。
- **W3-T3（抽离 `sortAnnotationsPinnedFirst` 全站同步批注置顶优先级）**：
  - 在 `src/lib/text-decorations.ts`（或专用 `annotation-order.ts`）导出纯函数 `sortAnnotationsPinnedFirst`（`pinned` 优先，再按 `updatedAt ?? createdAt` 降序）；
  - 同步接入 `KnowledgeCard.tsx` 折叠笔记预览条（置顶时附 `Pin` 线性小图标标识）与 `FlashcardCardFace.tsx` 背面「关联批注精华」。
- **W3-T4（v1.2.0 · 全局顶栏合体 Split 控件 + 单卡极简 3 态挖空显示模式，全局覆写单卡 & 全隐藏去冗余）**：
  - **极简 3 态模型（取消「跟随全局」）**：全局与单卡共享同一 3 态 **`ClozeVisibilityMode = 'all' | 'custom_only' | 'none'`**（`全部 | 仅我的 | 隐藏`）。全局模式持久化于 `scholarkit:prefs:v1`，单卡局部覆盖持久化于 `scholarkit:card-cloze-vis:v1`；**每当用户切换全局模式时，自动清空所有单卡局部覆盖并覆写对齐为当前全局值**，单卡再调整仅影响该卡。
  - **顶部菜单栏合体布局（`AppShell.tsx` Group 2，零拥挤、与知识卡同构）**：
    - 当 `clozeVisibilityMode !== 'none'`（`all` 或 `custom_only`）时：渲染为一个与周围控件严格等高（`h-8 xl:h-7`）的 **Split 合体圆角控件**：左半段为定宽零位移「全页挖空 / 仅我的挖空」显隐开关 (`topbar-cloze-toggle`)，经 `1px` 发丝竖线连接右半段 `24px` 下拉箭头 (`topbar-cloze-mode-trigger`) 弹出 3 态纸墨菜单；
    - 当切换为 `'none'`（隐藏全部挖空效果）时：**自动隐藏左半段显隐开关**，收缩为单一低调胶囊 `挖空: 隐藏 ▾` 供随时切回；同时自动隐藏 `ModuleView` 批量揭晓横幅、`CollectionsView` 挖空显隐开关与无局部覆盖的 `KnowledgeCard` 顶栏显隐开关。
  - **单卡控制（与 W3-T2 内联挖空管理面板顶部合体）**：
    - 面板顶部放置 `<SegmentedControl size="xs">` 3 态切换（`全部 | 仅我的 | 隐藏`），无多余「跟随全局」选项；
    - 本卡为 `'none'` 或 `'custom_only'` 且个人挖空为 0 时，自动隐藏知识卡顶栏「单卡挖空 N」显隐钮，仅留「挖空管理」按钮；
    - `decorateHtmlOffscreen` Stage 0 展平被剔除的挖空节点，**100% 完整保留高亮与批注波浪线**。
