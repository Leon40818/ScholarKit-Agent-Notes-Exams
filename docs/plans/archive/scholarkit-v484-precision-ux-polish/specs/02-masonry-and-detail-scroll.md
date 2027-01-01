# Spec 02 · 真参差瀑布流重设计 & 详情弹窗滚轮彻底修复

## 1. 定位根因
1. **瀑布流失去参差节奏感**（`src/components/retention/flashcards/FlashcardMasonrySkimView.tsx` + `src/lib/flashcard-preview.ts`）：
   - `extractFlashcardBackExcerpt` 把多行列表/段落全压成单段纯文本，每卡再强制固定 6 段框架与统一 `line-clamp-6`，导致所有卡片高度高度雷同，观感近似「商品网格拉长版」。
2. **详情弹窗左侧滚轮完全失效**（`src/components/retention/flashcards/FlashcardDetailEditModal.tsx:207–223` + `src/components/retention/flashcards/FlashcardCardFace.tsx:159`）：
   - 外层预览区已有 `overflow-y-auto sk-scroll-pane`，但内层 `<FlashcardCardFace />` 根节点自带 `overflow-y-auto overscroll-contain`，在 Chromium 中未受高度限制的内层容器配合 `overscroll-contain` 直接截断了滚轮滚动链（scroll chaining），导致必须拖动滚动条滑块才能滚动。

## 2. 修复方案
- **W2-T1（真正长短错落的 Pinterest 级瀑布流速览）**：
  - 在 `src/lib/flashcard-preview.ts` 新增 `extractFlashcardBackBlocks(card, maxBlocks = 6, maxChars = 640)`，保留自然段落与要点列表层级（区分短定义卡 1 句 vs 多点推导卡 3–5 条要点 vs 长解析卡）；
  - 重构 `FlashcardMasonrySkimView.tsx`：
    - 移除重复冗余的「题面」「答案要点」全大写硬标签头，改用清晰排版对比（粗体题干 + 轻发丝线 + 自然呼吸答案要点列表/段落），让每张卡依据真实内容长度自然舒展；
    - 短卡紧凑精干（~140–180px），中卡展示完整多条要点（~240–340px），超长卡设 `max-h-[24rem]` + 柔和底部纸色渐变渐隐与省略号 `…`，列与列之间形成真正错落有致的 Masonry 视觉韵律；
    - 严守零熟练度打分按钮、左 `3px` S–D 重要度色脊与 4 槽空间语义。
- **W2-T2（根治详情弹窗及全仓嵌套 `overscroll-contain` 滚轮锁死）**：
  - `FlashcardCardFace` 新增 `scrollMode?: 'internal' | 'flow'`（默认 `'internal'`）；
  - 在 `FlashcardDetailEditModal`（及检查 `ClozeStudioModal`）传入 `scrollMode="flow"`，移除内层 `overflow-y-auto overscroll-contain` 与 `flex-1`，让外层单一滚动容器承接全区域鼠标滚轮与触控板惯性滚动。
