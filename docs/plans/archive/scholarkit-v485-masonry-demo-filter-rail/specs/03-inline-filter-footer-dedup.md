# Spec 03 · 内联过滤器删除右下角重复「完成并收起」按钮与全站同步

## 1. 根因定位（横向全仓扫描）
- `src/components/ui/inline-collapsible-filter-bar.tsx:371-385` 在展开态默认 `footer` 右下角硬编码渲染了「完成并收起 `^`」按钮；
- 而顶部右侧始终已有高亮的 `<UnifiedFilterTrigger variant="inline-expand">`（「收起筛选 `^`」），造成同一筛选容器内出现上下 2 个功能完全重复的收起按钮，直接违背 **Contract C11 单页单一入口原则**；
- 全仓 5 处内联筛选栏共享该原语：
  1. `FlashcardInlineFilterPanel.tsx`（闪卡准备台 & 沉浸筛选弹窗）
  2. `CollectionsInlineFilterPanel.tsx`（收藏夹页）
  3. `GraphInlineFilterPanel.tsx`（知识图谱页）
  4. `ErrorNotebook.tsx`（错题本页签）
  5. `ErrorNotebook.tsx`（薄弱知识点页签）
- 另核查浮动筛选器（`ConceptFilterBar.tsx` / `ConceptAnnotationsPanel.tsx`）：底栏仅承载业务接力或清空与命中统计，无重复收起按钮。

## 2. 修复方案（W3-T1）
1. 在 `src/components/ui/inline-collapsible-filter-bar.tsx` 中：
   - 彻底删除默认底栏右下角的「完成并收起」按钮（并清理冗余 `doneLabel` / `doneTestId` / `resolvedDoneText` / `ChevronUp` / `handleCollapse`）；
   - 仅当 `footerSummary` / `summary` 非空或需要底部重置入口时渲染精简的单行底栏（左侧展示命中统计与业务快捷接力，右侧仅在 `totalActiveCount > 0 && onReset` 时按需提供重置，无任何重复收起键；若两者皆空则连底栏分隔线一并省略，零多余留白）；
2. 同步清理全部调用方残余属性：
   - `FlashcardInlineFilterPanel.tsx` 移除 `doneTestId="flashcard-filter-done-btn"`；
   - `GraphInlineFilterPanel.tsx` 移除 `doneTestId="graph-inline-filter-done"`；
   - 核对 `CollectionsInlineFilterPanel.tsx`、`ErrorNotebook.tsx`（2 处）与 `StorybookApp.tsx` 展台样式 100% 同步一致；
3. 在 `scripts/audit-ui-consistency.ts` 追加守卫规则，防止 `InlineCollapsibleFilterBar` 再次引入冗余收起按钮。
