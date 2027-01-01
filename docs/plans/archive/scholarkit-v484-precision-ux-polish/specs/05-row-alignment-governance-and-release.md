# Spec 05 · 同行同列组件高度与图标位置强一致性、跨页对齐治理、CI 守卫与线上重部署

## 1. 定位根因（全仓展廊 & 字典横向扫描）
1. **图标游离在 `<UnifiedSelect>` 外部（全仓 5 处）**：
   - `FlashcardCatalogGrid.tsx:183`（图四实拍：`ArrowUpDown` 在按钮外）
   - `CollectionsInlineFilterPanel.tsx:543`
   - `ErrorNotebook.tsx:778` & `1223`
   - `DateFilterSortBar.tsx:166`
2. **同行控件高度混用（全仓 2 大核心工具条）**：
   - `FlashcardCatalogGrid.tsx:184–237`：`<UnifiedSelect size="xs">` (`h-7`) 与同排 `Button size="sm"` (`h-8`) 高度差 4px；
   - `GraphInlineFilterPanel.tsx:557–725`：同排搜索框/下拉/隐藏低优全为 `h-8`，但 `<UnifiedFilterTrigger size="xs">` 和重置钮为 `h-7`。

## 2. 修复方案
- **W5-T1（`<UnifiedSelect>` 原生 `leadingIcon` + 全仓 5 处游离图标与同行高度彻底齐平）**：
  - 为 `src/components/ui/unified-select.tsx` 新增可选 `leadingIcon?: React.ReactNode` 插槽（与内部文字和右侧箭头垂直精准居中对齐）；
  - 统一改造上述 5 处游离 `<ArrowUpDown>` 收入 `<UnifiedSelect leadingIcon={...} />` 内部；
  - 拉齐 `FlashcardCatalogGrid` 工具条全行统一 `size="sm"` (`h-8`)，拉齐 `GraphInlineFilterPanel` 折叠顶行全行统一 `h-8` (`size="sm"`)，全面核查 `FlashcardInlineFilterPanel` / `CollectionsInlineFilterPanel` / `ErrorNotebook` 同行控件高度与圆角 100% 齐平。
- **W5-T2（将「同行同列视觉对齐与跨页强一致」写入 C11 宪章、验收手册、AGENTS.md、Storybook 与 CI 守卫）**：
  - 更新 `docs/component-gallery-and-business-dictionary.md`（扩展 C11 增加「同行同列等高同构、图标内嵌统一、跨页同功能高相似」条款）、`docs/development-acceptance-handbook.md`（Section E 追加同行/同列/图标内嵌核验项）、隔离工作树 `AGENTS.md`、`docs/architecture/feature-ui-registry.json`、`docs/feature-ui-dictionary.md` 与 `StorybookApp.tsx`；
  - 升级 `scripts/audit-ui-consistency.ts` 新增 **Rule 13**（严禁 `<ArrowUpDown` 等排序图标游离在 `<UnifiedSelect` 外部）与 **Rule 14**（严禁内嵌 `<FlashcardCardFace>` 在非全屏滚动容器内缺失 `scrollMode="flow"` 造成滚轮锁死 + 严禁 `FlashcardCatalogGrid` 工具条混用 `size="xs"` 与 `size="sm"`）。
- **W5-T3（新增 `tests/v31-v484-precision-ux-polish.test.ts` + 全量 `verify:release` + GitHub Pages 重新部署与计划归档）**：
  - 覆盖全部 11 项初始反馈、全部补充需求（删冗余胶囊、顶栏合体 Split 控件 + 极简 3 态全局覆写单卡挖空显示模式、系统闪卡 Overlay 编辑重播 + Tombstone 逻辑删与恢复、复习设置小眼睛+拖拽排序+`>-------<` 分界虚线+双列实时预览）与 6 处横向同类修复的自动化回归测试 + CI 新规则正负样本测试；
  - 验证 `audit:feature-map` Check 3 自动覆盖新增的 `FsrsDeckSettings.railLayout` 字段零孤儿；
  - 运行全量 `pnpm run verify:release`，推送 `origin/fix/v4.8-bugfix`，触发 `pages.yml` 部署并实测 4 URL HTTP 200，最后严格验收归档计划并确认主工作区与 `origin/main` 零改动。
