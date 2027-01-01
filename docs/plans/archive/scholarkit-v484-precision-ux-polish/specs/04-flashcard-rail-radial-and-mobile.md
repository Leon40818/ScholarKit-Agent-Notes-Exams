# Spec 04 · 闪卡单轴圆形向下折叠、同心 5 等分熟练度圆环、零快捷键阻断与窄屏底置操作栏

## 1. 定位根因
1. **「更多」按钮仍弹出顶部矩形浮窗并阻塞全部快捷键**（`src/components/retention/flashcards/VerticalFeedStage.tsx:862–875` + `src/lib/shortcuts.ts:1727` + `FlashcardSession.tsx:759/857/893/1002`）：
   - 矩形白框定位在 `top-1`，与底部的「更多」圆形按钮相距 300px+ 且形态与圆形单轴轨割裂；
   - `feed-more-column` 标注了 `data-sk-popover="true"`，触发 `isShortcutBlockedTarget` 拦截全页翻面（Space/Enter）、切题（J/K/←/→）、标旗（6–0/F）、收藏（S）；
   - 切卡或执行操作时反复调用 `setFeedMoreMenuOpen(false)`，无法维持展开状态。
2. **窄屏辅助操作栏位于卡片顶部**（`VerticalFeedStage.tsx:530–615`）：
   - `<840px` 时辅助工具条在卡片最上方，而 4 档熟练度评分按钮在卡片最底部，单手操作被迫跨屏往返。

## 2. 修复方案
- **W4-T1（单轴圆形轨向下折叠展开 + 持久状态 + 零快捷键阻断）**：
  - 彻底废除 `feed-more-column` 矩形浮窗与 `data-sk-popover="true"`！
  - 在 `VerticalFeedStage` 的 `56px` 单轴右轨中，展开「更多」时直接于原圆形按钮下方以 **`w-8 border-t border-border` 发丝线分隔**，在同一单轴列中向下顺延展示**样式完全一致的圆形线性图标按钮**：
    - 同步熟练度（触发同心圆环，已标记直接显示分值 `1–5` 与对应语义环色）
    - 分组标签（`Tag`）
    - 今天跳过（`EyeOff`）
    - 暂停此卡（`PauseCircle`）
    - 个人卡专属：编辑（`Edit3`）、删除（`Trash2`）
  - 展开后「收起」按钮（`ChevronUp`）自动移动至次级按钮最底端，绝不夹在中间；
  - 展开状态跨卡片持久保持（并记忆到 `localStorage`，仅在用户再次点击收起时折叠），点击按钮不留焦点干扰 `Space`/`Enter`，且不挂载 `data-sk-popover="true"`，确保展开态下翻面/切题/评分/标旗/收藏快捷键 **100% 畅通**！
- **W4-T2（同心 5 等分圆环熟练度选择器 `<RadialMasteryRing>`）**：
  - 新建共享组件 `src/components/ui/radial-mastery-ring.tsx`：
    - 触发钮外观与单轴圆形按钮 100% 一致：未评估显示线性仪表图标 +「熟练」；已标记 `1–5` 时圆圈内直接醒目渲染分值数字 + 对应 `MASTERY_LEVELS` 语义边框与浅底色；
    - 点击或按住触发钮后，以按钮正圆心为中心平滑展开 **5 等分同心扇形圆环**（外半径 68px、内半径 24px，SVG 精确 72° 扇区，顺时针排布 `1 陌生 / 2 较弱 / 3 模糊 / 4 熟练 / 5 精通`）；
    - 支持「点击后滑动指针指向扇区 → 实时高亮预览 → 轻点选中」及「按住拖向扇区松手即选」双交互模式；点当前已选扇区可清空为未评估；中心圆区或 Esc / 外部点击关闭（仅在圆环实际打开的瞬间才响应 Esc，绝不阻断常规刷卡流）。
- **W4-T3（窄屏操作栏下移至评分按钮与卡片底部下方）**：
  - `<840px` 时将辅助工具栏移至 `feed-hero-card`（即 4 档熟练度评分按钮及提示条）正下方，形成统一的单手底部操作热区；展开「更多」在操作栏下方以发丝线分隔顺延展示（含同心圆环熟练度入口与撤回钮），全程 0px 遮挡卡片正文。
- **W4-T4（v1.2.0 · 复习设置「界面与操作栏」：小眼睛显隐 + 拖拽/上下排序 + 可拖动 `>-------<` 分界虚线 + 左侧双列实时预览）**：
  - 在 `FsrsDeckSettings`（`src/lib/fsrs-session.ts`）新增 `railLayout?: FlashcardRailLayoutConfig`：
    - `order: FlashcardRailActionId[]`（统一管理全部 **11 项**标准操作：`flag | star | notes | mnemonic | origin | mastery | tags | bury | suspend | edit | delete`）；
    - `hiddenIds: FlashcardRailActionId[]`（通过小眼睛关闭隐藏的按钮）；
    - `moreDividerIndex: number`（可拖动的 `>-------<` 灰色虚线槽位下标 `0..order.length`：虚线上方可见项常态显示，下方可见项进入「更多」；拖至最底或下方无可见项时，**「更多」为 0 个按钮**，彻底不渲染「更多」按钮与发丝线！）。
  - 在 `DeckSettingsDialog.tsx` 新增第 3 个正交 Tab **`界面与操作栏`**（左预览 + 右编排双栏结构）：
    - **左侧双列实时预览（36%）**：并排展示真实圆形单轴 **「未展开态」** 与 **「展开态」** 两列预览，实时响应右侧每一次小眼睛开关、条目排序或虚线移动；
    - **右侧精简操作列表（64%）**：零冗余重复三态胶囊——每行仅配备 **拖拽手柄 + 线性图标/名称 + 小眼睛显隐开关（关闭即整行置灰） + 上下微调箭头（支持鼠标直接拖拽插入排序）**；列表中嵌入可自由上下拖动（亦支持键盘/按钮微调）的灰色 **`>-------<`** 分界虚线（可置于任意两项之间或最顶/最底）。
- **W4-T5（v1.3.0 · 系统闪卡最短编辑路径补丁 Overlay 重播 + Tombstone 逻辑删除与恢复，详规见 [specs/04b-system-card-minimal-patch-overlay.md](04b-system-card-minimal-patch-overlay.md)）**：
  - 新增纯算法模块 `src/lib/minimal-text-patch.ts`（前后缀剥离 + Myers $O(ND)$ 字符/行级最短编辑脚本 + 相邻 Op 归并 + 体积最优择优 + $O(N+K)$ 单趟线性重播 + 课件微调安全 Rebase）；
  - 每次编辑保存永远拿「最终内容」对照「原始课件基线」压扁生成**唯一 1 份最简 `contentPatch`**（如 `ABCDEF → ABBBEF → ABCBEF` 仅存 1 条 `{ o: 3, d: 1, i: "B", x: "D" }`；改回原版自动清零 `contentPatch`），零多步重放膨胀、零重复 HTML 落盘；
  - `StoredFsrsCard` 新增轻量 `contentPatch?: SystemCardContentPatch` 与 `deletedAt?: string`（Tombstone 逻辑删），全站复习队列/网格/瀑布流统一过滤 `!card.deletedAt`，系统卡与个人卡统一支持直编、逻辑删除撤销、准备台随时恢复及一键「还原课件原版」。
