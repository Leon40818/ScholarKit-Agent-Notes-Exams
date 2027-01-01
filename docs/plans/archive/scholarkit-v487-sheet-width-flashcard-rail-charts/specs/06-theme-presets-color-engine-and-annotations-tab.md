# Spec 06 · 跨色系成熟主题扩充、ACV 主题色彩适配计算引擎与一级「标注与色标」同色域微调面板

> 对应新增独立轨道（`W6-T1`, `W6-T2`, `W6-T3` · `v1.2.0`）· 解决用户外观主题截图反馈与暗紫/纯黑主题下五色标注失配问题。

---

## 1. 问题根因定位

1. **现有亮色主题数量少且 5 套中有 4 套高度撞色**
   - 文件：`src/lib/appearance.ts:242-510`
   - 根因：现有 5 套亮色主题里，`default-light` (`#2F5CE0`)、`catppuccin-latte` (`#1E66F5`)、`everforest-light` (`#2B77A3`)、`solarized-light` (`#1D70B8`) 全部使用蓝色作为主强调色，仅微调了底色黄度/灰度，视觉辨识度极低。
2. **「标注与配色说明」深埋底部且触发二跳模态窗（Modal-on-Modal）**
   - 文件：`src/components/shell/AppearanceDialog.tsx:555-610` & `src/components/ui/color-legend-editor-dialog.tsx`
   - 根因：作为高频核心个人学习规则，「标注与配色说明」被挤在「配色主题」Tab 最底端，且点击按钮还需关闭当前窗口另弹独立弹窗，无法边看主题边配注和调色。
3. **插旗、高亮、画线在暗紫/纯黑/自定义主题下严重失配（实锤代码 Bug）**
   - 文件：`src/styles/tokens.css:121-139, 204-223` & `src/lib/appearance.ts:1375-1460`
   - 根因 A：`--hl-red..purple`、`--sk-ann-red..purple`、`--sk-fg-red..purple` 在 `tokens.css` 中仅写死了浅色 1 套 + 暗色 1 套固定 Hex / 固定 `rgba`，`appearance.ts` 的 `resolveThemeTokens()` **从未动态计算或下发这 15 个变量**！切到 Dracula（暗紫）、Catppuccin Mocha（紫灰）、Vesper（纯黑）、Gruvbox（暖棕）时，高亮与波浪画线与底色撞色、发灰或刺眼！
   - 根因 B：用户自定义核心种子色（`customSeedsLight` / `customSeedsDark`）时，`resolveThemePalette()` 从未重算 `--flag-*` 与 `--sem-*`，导致插旗柔底在自定义暗/亮背景下与背景失衡。

---

## 2. 技术设计方案

### 2.1 `W6-T1`：跨色系成熟主题库扩充（10 套亮色 + 12 套暗色，全色系零撞色）
- **10 套高辨识度经典亮色主题**（全部来自成熟开源设计体系，主强调色覆盖蓝/玫瑰/靛紫/森绿/琥珀橙/青瓷/朱砂/紫罗兰/赤陶/湖青，绝不撞蓝）：
  1. `default-light` **静谧纸墨 (Quiet Paper)**：`#F8F9FB` → `#FFFFFF`，主色 `#2F5CE0`（钴蓝）
  2. `rose-pine-dawn` **玫瑰晨曦 (Rosé Pine Dawn)**：`#FAF4ED` → `#FFFAF3`，主色 `#B4637A`（复古玫瑰红）
  3. `tokyo-night-day` **晴空紫藤 (Tokyo Night Day)**：`#E9ECF4` → `#F7F8FC`，主色 `#6D3FD1`（紫藤深紫）
  4. `everforest-light` **常青松林 (Everforest Light)**：`#F4F7F2` → `#FCFDFA`，主色 `#3F7D4C`（常青松绿 · 修正原版误用蓝主色）
  5. `ayu-light` **晴日琥珀 (Ayu Light)**：`#F8F8FA` → `#FFFFFF`，主色 `#D97706`（暖金琥珀橙）
  6. `kanagawa-lotus` **神奈川莲青 (Kanagawa Lotus)**：`#F4F1E4` → `#FCFBF4`，主色 `#2E7D78`（浮世青瓷）
  7. `flexoki-light` **墨韵朱砂 (Flexoki Light)**：`#F8F5EB` → `#FFFCF0`，主色 `#AF3029`（朱砂印泥红）
  8. `catppuccin-latte` **薰衣草拿铁 (Catppuccin Latte)**：`#EFF1F5` → `#F9FAFD`，主色 `#8839EF`（卡布奇诺紫罗兰）
  9. `gruvbox-light` **复古暖陶 (Gruvbox Material Light)**：`#F6EED3` → `#FBF7E6`，主色 `#AF3A03`（赤陶赭棕）
  10. `solarized-light` **青碧书斋 (Solarized Light)**：`#F7F1DF` → `#FFFDF5`，主色 `#1C857D`（Solarized 湖青）
- **12 套经典暗色主题**（保留原 8 套 `nord`, `tokyo-night`, `catppuccin-mocha`, `one-dark-pro`, `dracula`, `everforest-dark`, `gruvbox-dark`, `vesper`，新增 4 套差异化鲜明名作）：
  9. `rose-pine` **玫瑰星夜 (Rosé Pine)**：`#191724` → `#1F1D2E`，主色 `#EB6F92`（玫瑰粉）
  10. `kanagawa-wave` **神奈川浪墨 (Kanagawa Wave)**：`#1F1F28` → `#262632`，主色 `#7AA89F`（浮世浪青）
  11. `monokai-pro` **霓虹炭影 (Monokai Pro)**：`#2D2A2E` → `#353237`，主色 `#FF6188`（霓虹玫红）
  12. `flexoki-dark` **墨黑青玉 (Flexoki Dark)**：`#100F0F` → `#1C1B1A`，主色 `#3AA99F`（青玉）

### 2.2 `W6-T2`：复刻并升级 ACV 组件 UI 配色适配计算引擎（`src/lib/study-color-engine.ts`）
参考本机 `Antigravity Context Viewer/src/renderer/colors.js` 的核心算法：
1. **核心数学基元**：
   - 复刻 **`solveContrastColor(preferredHex, anchorHex, surfaces[], minRatio)`**（18 步二分精确收敛，计算所有承载面 `worstRatio`，在保色相的最短路径上确保 WCAG 对比度铁达标）；
   - 复刻 **`computeAccentContrastTokens(accentHex, surfaces)`**（自适应推导 `softBg`、`border >= 3.2:1`、`onSoft >= 4.8:1`、`text >= 4.5:1`）及表面极性判定 `prefersDarkPanelInk` + `isTintedLight` / `isMidDarkTrap`（中灰暗陷阱保护）+ `computeHexChroma`；
   - 配备轻量 LRU 缓存保证切主题 / 拖滑块 60fps 零卡顿。
2. **五色严格同色域约束与防黑白/防透明不可见护栏**：
   - 为 `red / yellow / green / blue / purple` 定义不可跨越的严格 Hue 区间与 S/L/Alpha 硬边界：
     - `red`: `340°–360° ∪ 0°–16°`，`S ∈ [42%, 94%]`
     - `yellow`: `32°–56°`，`S ∈ [45%, 95%]`
     - `green`: `118°–168°`，`S ∈ [38%, 88%]`
     - `blue`: `198°–236°`，`S ∈ [42%, 92%]`
     - `purple`: `262°–302°`，`S ∈ [38%, 90%]`
   - 任何用户微调输入（色相偏移/彩度/浓度或手动值）必须经 **`clampToStudyColorGamut(color, input, themeSurfaces)`** 夹紧：
     - **色相锁死**：红旗永远在红色域内，绝不可变成蓝/绿/紫；
     - **防黑白坍缩**：禁止低饱和灰黑/纯白，明度由 `solveContrastColor` 针对当前 `[background, surface, surfaceSubtle]` 双向钳制；
     - **防高亮不透明遮字 & 全透明不可见**：高亮底色混合强度锁定在安全区间（浅底 `0.18–0.38`、深底 `0.20–0.38`），**强制校验正文 `foreground` 覆于高亮底上对比度 `>= 4.5:1`**，同时校验高亮底与 `surface` 存在明显可见分离度（绝不透明消失）。
   - **背景同色相撞色自动避让**（专治 Dracula/Rosé Pine 暗紫底撞紫标、Vesper 纯黑底暗淡）：当承载面底色具备明显色度（`chroma > 10`）且与某色标色相夹角 `< 35°` 时，自动提升明度分离度与边界锐度（仍在合法同色域内），保证紫底上的紫旗/紫高亮/紫画线依然一目了然！
3. **全令牌统一下发**（`resolveThemeTokens` in `src/lib/appearance.ts`）：
   - 每次切换主题、修改自定义种子或微调五色标注时，由 `study-color-engine.ts` 动态计算并统一下发全部 **25 个标注与插旗 CSS 变量**：
     - `--flag-{c}`、`--flag-{c}-soft`（×5）
     - `--hl-{c}`（×5）
     - `--sk-ann-{c}`（×5，同步驱动波浪画线与批注气泡边框）
     - `--sk-fg-{c}`（×5，同步驱动富文本闪卡五色文字）
   - 在 `AppearanceConfig` 新增 `studyColorTuningLight` / `studyColorTuningDark`（分浅/深模式独立存储用户对 5 色 × 3 通道或统一色标的微调参数，自动持久化与一键重置）。

### 2.3 `W6-T3`：「标注与色标」晋升为 `AppearanceDialog` 一级 Tab（原地直配 + 实时同色域微调）
- 将 `AppearanceDialog.tsx` 升级为 **4 个一级页签**：**`配色主题` | `标注与色标` | `三域排版` | `界面语言`**；
- **移除「配色主题」底部冗余的「标注与配色说明」跳转卡片**，告别 Modal-on-Modal 割裂体验；
- 抽出共享核心组件 `StudyColorLegendAndTuningPanel`（供 `AppearanceDialog` 的「标注与色标」Tab 直接渲染）：
  1. 顶部 `旗帜 (5)` / `高亮 (5)` / `画线 (5)` 分段/下划线子切换 + **当前主题实时效果预览条**（展示在当前 `surface` 上的真实旗帜徽标、高亮段落与波浪下划线）；
  2. 5 行固定顺序（红/黄/绿/蓝/紫）一体化配置：
     - 左侧：实时色标预览 + 不可变颜色名前缀；
     - 中间：IME 安全 ≤10 字个人备注输入框 + `N/10` 计数 + 清除 `×`（实时保存或一键保存，兼容原有全部备注逻辑）；
     - 右侧：**同色域微调色点按钮**（展开精简内联微调条：锁定同色相域渐变色相滑块 + 鲜艳度/浓度滑块 + 3–4 个同色域精选预设点 + 实时 `WCAG AA` 对比度徽标 + 单色恢复主题自适应默认）；
  3. 页脚提供「重置本通道颜色」「清空本通道备注」清晰区分的轻量动作。
- **单一入口收敛**：`study-context.tsx` 的 `openColorLegendEditor(channel)` 改为直接打开 `AppearanceDialog` 并精准切至 `activeTab = 'annotations'` + 指定 `channel`（消除第二套孤立弹窗分叉，保留 `ColorLegendEditorDialog` 导出兼容既有引用与单元测试）。

---

## 3. 验收标准
- 亮色主题扩充至 **10 套跨全色系成熟配色**（红/粉/紫/蓝/青/绿/橙/陶全覆盖、视觉差异鲜明），暗色主题扩充至 **12 套**；
- 切换任意亮色/暗色主题（尤其是 Dracula 暗紫、Rosé Pine 暮紫、Vesper/Flexoki 纯黑、Gruvbox 暖纸）或自定义任意种子色时，5 色插旗/高亮/画线全部由 ACV 算法动态重算，实测对比度全达标且零融入背景；
- 「标注与色标」作为 `AppearanceDialog` 一级 Tab 直接原地配置备注与同色域微调，无二次弹窗；任意极端输入经同色域护栏夹紧后绝不跨色相、不黑化/白化/透明不可见。
