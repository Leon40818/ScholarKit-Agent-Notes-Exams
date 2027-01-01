# Spec 02 · 闪卡瀑布流回归等宽、正面无损去重展示与工坊/详情/精读渲染一致性根治

> 对应 Wave 2（`W2-T1`, `W2-T2`, `W2-T3`）· 解决用户图 5 / 图 6 / 图 7 反馈。

---

## 1. 完整 Bug 定位链（正面渲染如何产生、为何截断、为何与编辑器不一致）

### 1.1 瀑布流列宽参差与正面被拦腰截断（图 5）
- **列宽不齐**：`src/lib/flashcard-preview.ts:502-507` 的 `MASONRY_COLUMN_TEMPLATES` 使用了不对称权重 `1.09fr / 0.90fr / 1.06fr / 0.95fr`，导致视觉不整齐。
- **正面截断 + 标题重复双 Bug**：
  - `src/components/retention/flashcards/FlashcardMasonrySkimView.tsx:368` 已渲染一遍 `<h3>{displayTitle}</h3>`，紧接着第 392 行又将完整的 `card.frontHtml` 塞入硬限高 `max-h-[8.5rem]`（136px）+ `overflow-hidden` 容器，且**双面模式下未渲染底部渐隐遮罩**；
  - 对系统概念卡而言，`concept-cues.ts` 生成的 `frontHtml` 开头又重复了「概念主动回忆 + 大号中文标题 + 英文副标题」，这 3 行立刻占满 136px，导致后面的「考查重心」刚显示到第二行就被 `overflow-hidden` 一刀生硬切断！

### 1.2 闪卡工坊编辑器（图 6）与详情页/挖空卡（图 7）预览不一致的三大根因
1. **`htmlToEditableMarkdown`（`src/lib/minimal-text-patch.ts:817-875`）三处结构破坏**：
   - **破坏 A（结构徽标粘连）**：`buildConceptCardFrontHtml()` 输出 `<div class="mt-2 flex flex-wrap gap-1.5"><span>含 3 条核心要点</span><span>含 13 处核心公式/推导</span><span>衔接 2 个先修知识点</span></div>`，剥离 HTML 标签时 `<span>` 之间无任何分隔符，直接拼成 `含 3 条核心要点含 13 处核心公式/推导衔接 2 个先修知识点`（图 6 实锤）！
   - **破坏 B（嵌套 KaTeX 的 `.sk-cloze` 被非贪婪正则撕碎 + 丢色标）**：第 839 行正则 `/<span[^>]*class="[^"]*\bsk-cloze\b[^"]*"[^>]*>([\s\S]*?)<\/span>/gi` 遇到挖空内部包含 KaTeX `<span>` 时会提前匹配第一个 `</span>`，导致挖空公式错乱，且完全未提取 `data-cloze-color`（丢失 `{{@color|...}}`）。
   - **破坏 C（标题/考查重心语义丢失）**：概念卡用 `<p class="text-lg font-semibold">` 作为标题而非 `<h2>`，且考查重心框无语义标记，导致提取成纯 Markdown 后全部退化为平淡普通段落。
2. **`ClozeStudioModal.tsx` 硬覆写卡片身份与强制用简化编译覆盖未改动原 HTML**：
   - 第 1004 行 `previewCard` 无视原卡类型，直接把 `cardType` 写死为 `'cloze'`、`sourceOrigin` 写死为 `'custom_cloze'`；
   - 第 1138 行弹窗标题硬编码为 `t('clozeStudio.titleEdit')`（「编辑个人挖空闪卡」），编辑系统概念卡/系统挖空卡时标题与内容严重错位；
   - 即使打开系统卡**未作任何修改**，预览区也不渲染原始 `editingCard.frontHtml`，而是渲染经有损转换后再二次编译的降级 HTML，导致**工坊预览 ≠ 详情页预览 ≠ 沉浸精读**！

---

## 2. 技术设计方案

### 2.1 `W2-T1`：瀑布流回归严格等宽 + 正面去重防截断
- **严格等宽多列模板**（`src/lib/flashcard-preview.ts`）：
  - `MASONRY_COLUMN_TEMPLATES` 全部改为严格等宽：
    - `1`: `repeat(1, minmax(0, 1fr))`
    - `2`: `repeat(2, minmax(0, 1fr))`
    - `3`: `repeat(3, minmax(0, 1fr))`
    - `4`: `repeat(4, minmax(0, 1fr))`
    - `5`: `repeat(5, minmax(0, 1fr))`（在「宽 / 铺满」档位且容器宽度 `>= 1480px` 时自动启用 5 列，充分利用大屏空间！）
  - 保留每列独立随机高度种子与真实内容高度驱动的自然错落感，同时更新上下文提示文案（去除「宽窄错落」字样，改为「等宽列 · 按内容与高度自然错落」）。
- **瀑布流正面去重 + 优雅防拦腰截断**（`FlashcardMasonrySkimView.tsx`）：
  - 新增纯函数 `stripRedundantConceptFrontHeaderHtml(html: string)`（仅对 `cardType === 'concept'` 且未被用户完全改写顶部的系统概念卡生效）：剥离与瀑布流卡顶栏 `<h3>{displayTitle}</h3>` 重复的「概念主动回忆 kicker + 重复大号主标题」，保留英文副标、考查重心框、3 个结构徽标 pill 与回忆提示；
  - 将双面模式（`!hideAnswers`）下的正面最大高度由窒息的 `max-h-[8.5rem]` 放宽至合理自适应高度（或 `max-h-[13.5rem]`，并在实际溢出时统一添加柔和的底部渐隐遮罩 `bg-gradient-to-t from-surface` + 清晰省略提示），杜绝半行腰斩！

### 2.2 `W2-T2`：无损语义 `htmlToEditableMarkdown` + 富样式 `compileFlashcardMarkdown`
- **概念卡 HTML 语义注解**（`src/lib/concept-cues.ts`）：
  - `buildConceptCardFrontHtml` 为结构元素添加稳定语义属性：`data-sk-kicker="concept"`、`data-sk-card-title="primary"`、`data-sk-card-subtitle="secondary"`、`data-sk-callout="focus"`、`data-sk-cue-pills="true"`、`data-sk-cue-pill="true"`（样式视觉保持与图 7 100% 一致）。
- **升级 `htmlToEditableMarkdown`**（`src/lib/minimal-text-patch.ts`）：
  1. **平衡标签提取 `.sk-cloze`**：用嵌套深度计数替换非贪婪正则，先将内嵌 KaTeX 还原为 `$...$`，同时读取 `data-cloze-color` 与 `data-hint`，精确还原为 `{{@color|answer::hint}}` / `{{answer::hint}}` / `{{answer}}`，保证挖空卡内含公式零损毁、颜色不丢失；
  2. **概念卡结构无损映射**：
     - `data-sk-card-title="primary"` -> `## 标题`
     - `data-sk-callout="focus"` -> `> **考查重心**：...`
     - `data-sk-cue-pills="true"` 内多个 `<span>` 项 -> 以 `` `含 3 条核心要点` · `含 13 处核心公式/推导` · `衔接 2 个先修知识点` ``（清晰分隔的 inline badge 语法）输出，**彻底杜绝标签粘连**！
     - 通用回退：任何 `inline-flex`/`rounded` 兄弟 `<span>` 之间也自动补入空格分隔，永不粘字。
- **增强 `compileFlashcardMarkdown`**（`src/lib/flashcard-markdown.ts`）：
  - 新增支持标准 Markdown 引用块 `> ...` 编译为 `<blockquote class="sk-fc-callout ...">`（与概念卡「考查重心」灰底左框视觉一致），保持严格线性 `O(n)`、零回溯正则、全经 `sanitizeStudyHtml` 净化；
  - 统一 `FlashcardCardFace` 与 `ClozeStudioModal` 对 `.sk-prose`、`.sk-cloze`、`blockquote`、`code` 标签的渲染样式。

### 2.3 `W2-T3`：工坊编辑器弹窗身份准确 + 未改动 100% 保真预览 + 编辑后四处同源一致
- **弹窗标题按卡类型精准区分**（`ClozeStudioModal.tsx`）：
  - 编辑系统概念卡：「编辑系统概念闪卡」/ `Edit System Concept Card`
  - 编辑系统挖空卡：「编辑系统挖空闪卡」/ `Edit System Cloze Card`
  - 编辑个人闪卡：「编辑个人挖空闪卡」/ `Edit Personal Cloze Card`
  - 新建个人闪卡：「新建个人挖空闪卡」/ `Create Personal Cloze Card`
- **预览区 100% 同源保真**：
  - `previewCard` 保留原卡真实的 `cardType` 与 `sourceOrigin`（不再强行覆写成 `'cloze'`/`'custom_cloze'`）；
  - 当编辑系统卡且当前 `frontMarkdown === baseline.frontSource`（或 `backMarkdown === baseline.backSource`）未发生改动时，预览该面直接复用原始 `editingCard.frontHtml` / `editingCard.backHtml`，**打开瞬间即与图 7 详情页 / 沉浸精读 100% 像素级一致**！
  - 一旦用户编辑正文，由统一升级后的 `compileFlashcardMarkdown` 实时编译并与保存后的 `replaySystemCardPatch` 共享同一套渲染管线，确保保存前后所见即所得，挖空颜色、公式、考查重心与结构徽标在「工坊 / 详情 / 精读 / 瀑布流」四处完全一致！

---

## 3. 验收标准
- 瀑布流所有列宽 100% 相等（实测每列像素宽差 `<= 1px`），概念卡不重复渲染标题、不腰斩截断；
- 打开任意系统概念卡/系统挖空卡进入工坊编辑器，标题准确、3 个结构徽标独立分隔不粘连、含 KaTeX 的系统挖空完整还原为 `{{@color|$...$::hint}}`、右侧预览与详情页/精读页高度一致。
