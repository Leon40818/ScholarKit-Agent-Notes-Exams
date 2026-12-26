# 英文主线、中文译文与术语呈现规范（ScholarKit）

## 两种中文职责

1. **忠实中文译文（`:::zh`）**：位于每张 `::::concept` 卡片**以及每段小节衔接/卡外讲解 `::::bilingual` 块**的 `:::zh` 内，与 `:::en` 逐项（段落或列表项）一一对应，完整保留定义、分类、条件、公式与 `==挖空==` 位，不在中文里偷偷补入英文缺失的新结论。前端在 `双栏` 模式下会自动将对应小点顶部对齐并以较高一侧为共同行高。
2. **补充理解块（卡外）**：中文直觉类比、熟悉情境举例或易错提醒放在知识卡外的 `:::intuition` 或 `:::pitfall` 中，明确标明用途，不与忠实译文混装。
3. **小节衔接段禁止裸写单语英文**：除纯代码展示、图表或公式外，所有小节导入、承上启下与卡外机制讲解都应使用 `::::bilingual`（内含 `:::en` 与 `:::zh`），从而自动响应顶栏四态语言切换（`纯英 / 英+中 / 双栏 / 仅中文`）及块内局部切换；在 `双栏` 模式下小节导读以**无分割线上下两栏（先英后中）**呈现，与知识卡的左右逐项双栏清晰区分，且在 `速记` 模式下自动隐藏。

专业术语在中文译文首次出现时采用“中文名称（English term）”格式；英文正文中需即时释义的术语使用 `:term[Display]{id="term-id"}` 挂载 Hovercard，避免满屏括号打断英文阅读流畅性。

## 四态全局双语透镜

ScholarKit 前端统一提供顶部全局语言控制，无需为每张卡写私有页签或重复锚点后缀：
- **纯英（`en`）**：仅展示英文知识卡与英文讲解，检验全英文考试独立阅读能力。
- **英+中（`en_zh`，默认）**：英文核心知识默认展示，中文精准译文置于 `hidden="until-found"` 可展开区——点击即可展开，且浏览器原生 `Ctrl+F` 即使在折叠状态下也能搜出中文术语并自动展开。
- **双栏对照（`split`）**：桌面宽屏下左侧 English、右侧中文精准对照并排呈现，且按列表项/段落逐项顶部对齐、以较高一侧作为共同行高，避免长列表滚动时中英文错位。
- **仅中文（`zh`）**：快速中文总览，仍可单卡局部切回 EN 或对照。

## 书写示例

```markdown
::::bilingual
:::en
Explain in clear English why WAL is needed to bridge STEAL/NO-FORCE buffer management with ACID guarantees.
:::
:::zh
说明为何需要通过预写日志（WAL）在 STEAL/NO-FORCE 缓冲池策略与 ACID 保证之间架起桥梁。
:::
::::

::::concept{id="wal-protocol" titleEn="Write-Ahead Logging (WAL)" titleZh="预写日志协议" priority="core" prereqs="acid-atomicity,acid-durability" src="lec01:p18-22" reason="保障 STEAL/NO-FORCE 下的原子性与持久性"}
:::en
- **Rule 1 (Atomicity):** Flush ==undo log records::规则一载体== ($\text{pageLSN} \le \text{flushedLSN}$) before evicting any dirty page.
- **Rule 2 (Durability):** Flush ==redo and commit log records::规则二载体== before acknowledging `COMMIT`.
:::
:::zh
- **规则 1（原子性）：** 换出脏页落盘前，必须先刷写对应的 ==撤销日志（undo log）::规则一载体==（$\text{pageLSN} \le \text{flushedLSN}$）。
- **规则 2（持久性）：** 向客户端确认 `COMMIT` 前，必须先刷写 ==重做与提交日志::规则二载体==。
:::
::::
```

## 隐藏中文验收

完成后执行“隐藏中文”检查（可直接切到 `纯英` 模式验收）：仅读英文仍能完整回答概念定义、成立条件、机制因果、对比差异与例题步骤，中文不是英文缺失推理的补丁。
