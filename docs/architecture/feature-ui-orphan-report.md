# ScholarKit 正反向功能 ↔ UI 孤儿全量审计与清零闭环报告

> **审计工具**：自动化全仓静态引用图脚本（`scripts/audit-feature-ui-map.ts`，已接入 `pnpm run audit:feature-map` 与 CI 门禁）  
> **审计结果**：**未处置正向孤儿 = `0` · 未处置反向孤儿 = `0` · 空回调假按钮 = `0`**

---

## 一、正向审计（功能 → UI：扫描引擎、设置项、快捷键、Context API）

| 扫描域 | 扫描总量 | 发现的孤儿 / 未接线项 | 审计处置方式 | 最终状态 |
| :--- | :-: | :--- | :--- | :-: |
| **快捷键注册表** (`src/lib/shortcuts.ts`) | 52 项动作 | 0 项死快捷键（含 Wave 4 新增的 `flashcard-next` / `flashcard-prev`，全部已绑定监听） | 100% 实测绑定 | **已清零 (0)** |
| **复习设置字段** (`FsrsDeckSettings`) | 10 项字段 | 原存在 `learningStepsMinutes`（引擎/持久化齐全但 UI 零入口） | Wave 4 在 `DeckSettingsDialog` 进阶区补齐白话配置入口并新增 `quickNextRating` | **已补齐 (0)** |
| **历史报告单题回调** (`ExamDiagnosticWorkspace.onJumpToQuestion`) | 3 处挂载点 | 原 `AnalyticsDashboard` 未传 `onJumpToQuestion` 导致按钮消失；`AnalyticsDemoApp` 为假 Toast | Wave 3 全部接入真实 `openQuestionDrawer` | **已补齐 (0)** |
| **`StudyContext` 导出成员** (`src/engine/study-context.tsx`) | 全部状态与方法 | 检出 6 组历史兼容/迁移保留成员：`fontPreset/setFontPreset`、`setAppearance`、`setConceptNote`、`isConceptFlagged/toggleConceptFlag`、`flashcardUiPrefs/saveFlashcardUiPrefs`、`isLowConfidence/closeConceptDrawer/aiPanelOpen/closeAiSettings` | 为保障旧 JSON 备份与本地快照无损导入兼容，已显式登记入 `feature-ui-registry.json#whitelists.contextCompatApis` 并附工程理由 | **白名单闭环 (0)** |

---

## 二、反向审计（UI → 功能：扫描组件导出、Props、按钮回调与 `.sk-*` CSS 类）

| 扫描域 | 扫描范围 | 发现的孤儿 / 死代码 | 审计处置方式 | 最终状态 |
| :--- | :--- | :--- | :--- | :-: |
| **组件死 Props** | `src/components/**/*.tsx` | `VerticalFeedStage.onOpenDeckSettings`（由 `FlashcardSession` 传入但组件未解构使用） | Wave 4 物理删除接口定义与多余传参 | **已删除 (0)** |
| **已废弃分裂模式代码** | `FlashcardSession.tsx` | 原横/竖双模式切换器 (`flashcard-mode-switcher`) 及重复 Mode A 渲染分支 | Wave 4 统一为沉浸横版并删除死分支 | **已删除 (0)** |
| **重复按钮/筛选控件** | 全站弹窗与图谱 | 4 处同屏重复 `<Palette>`；图谱右侧排行栏 4 处重复搜索/筛选/重置按钮；闪卡工坊顶部冗余默认挖空勾选条 | Wave 1/2/6 全部物理移除并纳入 `V26-GOV-9` 静态防回潮 | **已删除 (0)** |
| **空 `onClick` 假按钮** | 全仓非 Storybook `src/` | 0 处 `onClick={() => {}}` | 自动化门禁持续拦截 | **已清零 (0)** |
| **零外部引用组件导出** | `src/components/**/*.tsx` | 13 项均为常量导出（测试断言用）、Radix 桶导出（`DialogTrigger/Close/Overlay`）或内部复用导出（`ChartCardShell`），0 个废弃未挂载页面组件 | 全量核实并登记入 `feature-ui-registry.json#whitelists.exportedSymbols`，今后新增任何未挂载孤儿组件将由 `audit:feature-map` 立即报错拦截 | **白名单闭环 (0)** |
| **静态扫描未见字面量的 `.sk-*` CSS 类** | `src/styles/tokens.css` | 15 项（5 项动态拼接 `sk-cloze-hl-${color}`、5 项编译器 `markdown.ts` 生成、2 项旧备份兼容 `sk-ann-wave-rose/violet`、2 项 `@layer components` 无障碍焦点环工具类、1 项图谱 SVG 兼容类） | 全量溯源确认并登记入 `feature-ui-registry.json#whitelists.skCssClasses`，今后新增任何无主死 CSS 类将由 `audit:feature-map` 报错拦截 | **白名单闭环 (0)** |
