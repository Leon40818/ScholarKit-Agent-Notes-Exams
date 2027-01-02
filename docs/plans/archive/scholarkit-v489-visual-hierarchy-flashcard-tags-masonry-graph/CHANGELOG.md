# Changelog — ScholarKit v4.8.9 五阶视觉信息层级、闪卡左上角语义标签、学习者主权瀑布流权重、顶部紧凑间距与气泡图防遮挡重构

## v1.0.0 (2027-01-02)

- Initialized modular versioned plan directory with structured `TASKS.json` completion ledger (0 task(s)).

## v1.1.0 (2027-01-02)
- **图谱 HUD 改为固定空间记忆方案**：采纳用户反馈（避免详情卡一会儿在左上角一会儿在底部破坏空间记忆），将 `GraphViewportShell` 的缩放/全览/说明工具栏永久上移至画布空白右上角（`top-3 right-3`），缩略图贴底右下角（`bottom-3 right-3`），节点锁定详情浮卡永久稳停底部，并保留极轻柔的边缘/禁区最小平移防节点自身被遮挡。
- **新增 Spec 05（操作栏纵/横极简纯图标方圆双形态 + 全站页签级动态 PageInfoButton）**：
  - 闪卡操作栏纵向同步支持 `icon-strip`（极简纯图标纵列），且横/纵极简纯图标均可选 `square`（方形极简）或 `circle`（圆形极简），同步实时预览与沉浸态渲染；
  - 升级 `<PageInfoButton>` 支持 `tabGuides` + `activeTabKey` 动态联动，按「能做什么 / 达到什么效果 / 怎么做」三段式覆盖全站 11 个多页签页面、设置模态窗与复合抽屉。

## v1.2.0 (2027-01-02)
- **定位并纳入热力图滚轮阻断 Bug 修复（`W4B-T4`）**：根因定位为 `SvgCharts.tsx:724`（`ActivityHeatmapSvg`）在横向滚动容器 `overflow-x-auto` 上叠加了 `.sk-scroll-pane`（`overscroll-behavior: contain`），导致浏览器按 CSS Overflow 规范隐式提升 `overflow-y: auto` 并因 `overscroll-behavior-y: contain` 切断竖向滚轮冒泡链。新增 `.sk-scroll-x-pane`（`overflow-y: hidden; overscroll-behavior-y: auto`）与 `.sk-thin-scrollbar` 分离页面内嵌滚动与弹窗独立滚动语义，同步排查修复 `SvgCharts`/`OlapCharts`/`AnalyticsDashboard` 内嵌滚容器并加入 Challenger CDP 滚轮穿透实测。
