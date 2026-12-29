# 英文主线、中文译文与术语呈现规范（ScholarKit）

## 全组件双语职责（v3.2 标准）

1. **知识卡与导读的忠实中文译文（`::::concept` / `::::bilingual`）**：每张 `::::concept` 卡片与每段小节衔接/卡外讲解 `::::bilingual` 块均必须配齐 `:::en` 与 `:::zh`，逐项（段落或列表项）一一对应，完整保留定义、分类、条件、公式与 `==挖空==` 位，不在中文里偷偷补入英文缺失的新结论。前端在 `双栏` 模式下会自动将知识卡对应小点顶部对齐并以较高一侧为共同行高。
2. **对比矩阵、分步例题与提醒块全面双语化（`::::compare` / `::::example` / `::::pitfall` / `::::condition` / `::::intuition` / `::::proof` / `::::note`）**：
   - 所有上述块统一使用 `::::` 四冒号外层 + 内嵌 `:::en` 与 `:::zh` 子块；标题使用 `English Title · 中文标题`（编译器自动切分 `titleEn` / `titleZh` 并保留完整 `title`）或显式提供 `titleEn="..." titleZh="..."`。
   - **`::::compare`**：`:::en` 与 `:::zh` 中各自提供一张**行数、列数一一对应**的 Markdown 表格，首列 `[!]` 标出核心差异维度；无需在单一英文表格单元格内夹杂括号中文。
   - **`::::example`**：`:::en` 与 `:::zh` 中各自提供结构对齐的题干引言、有序编号步骤列表（`1. **Step Label:** ...` / `1. **步骤标签：** ...`）与可选尾部总结，确保样例衰减（`fade="true"`）逐步揭晓时每步均可同步中英对照。
   - **`::::pitfall` / `::::condition` / `::::intuition` / `::::proof` / `::::note`**：英文直觉/反例/边界/证明写在 `:::en`，忠实对应的中文表述写在 `:::zh`，严禁写成仅中文或仅英文的单语块（直觉类比可贴合各自语境，但核心前提与结论必须在英文中完整独立成立）。
3. **小节衔接段禁止裸写单语英文**：除纯代码展示、图表或公式外，所有小节导入、承上启下与卡外机制讲解都应使用 `::::bilingual`（内含 `:::en` 与 `:::zh`），从而自动响应顶栏四态语言切换（`纯英 / 英+中 / 双栏 / 仅中文`）及块内局部切换；在 `双栏` 模式下小节导读以**无分割线上下两栏（先英后中）**呈现，与知识卡的左右逐项双栏清晰区分，且在 `速记` 模式下自动隐藏。

专业术语在中文译文首次出现时采用“中文名称（English term）”格式；英文正文中需即时释义的术语使用 `:term[Display]{id="term-id"}` 挂载 Hovercard，避免满屏括号打断英文阅读流畅性。

## 四态全局双语透镜

ScholarKit 前端统一提供顶部全局语言控制，无需为每张卡写私有页签或重复锚点后缀：
- **纯英（`en`）**：全页仅展示英文标题、英文知识卡、英文导读、英文对比矩阵、英文分步例题与英文提醒/证明块，用于直接验收全英文考试独立阅读能力。
- **英+中（`en_zh`，默认）**：英文核心知识默认展示，知识卡中文精准译文置于 `hidden="until-found"` 可展开区（`Ctrl+F` 可搜出并自动展开）；`::::compare`、`::::example` 与 `::::pitfall`/`::::condition`/`::::intuition`/`::::proof`/`::::note` 自动以**堆叠 EN + ZH** 呈现（每个单元格、每条衰减步骤、每张提醒卡片均为先英后中紧邻对照）。
- **双栏对照（`split`）**：桌面宽屏下知识卡采用左英右中逐项顶部对齐呈现；`::::compare`、`::::example` 与 `::::callout` 同样以**堆叠 EN + ZH** 保持清晰可读的横向表格与步骤版式，避免多列表格被压窄错位。
- **仅中文（`zh`）**：全页切换为纯净中文呈现（中文标题、中文知识卡、中文对比表、中文例题步骤、中文提醒/推导正文），仍可按需切回英文或双语对照。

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

::::compare{title="Atomicity vs. Durability · 原子性与持久性核心辨析" concepts="acid-atomicity,acid-durability"}
:::en
| Dimension | Atomicity | Durability |
| :--- | :--- | :--- |
| [!] **Failure Timing** | Failure occurs **before** `COMMIT` | Failure occurs **after** `COMMIT` |
| **Log Direction** | Backward pass (**Undo**) | Forward pass (**Redo**) |
:::
:::zh
| 对比维度 | 原子性（Atomicity） | 持久性（Durability） |
| :--- | :--- | :--- |
| [!] **故障发生时机** | 故障发生在 `COMMIT` **之前** | 故障发生在 `COMMIT` **之后** |
| **日志恢复方向** | 逆向扫描（**Undo**） | 正向扫描（**Redo**） |
:::
::::

::::example{title="Precedence Graph Cycle Check · 前驱图判环例题" kind="worked" fade="true" concepts="conflict-serializability"}
:::en
Given schedule $S$: $R_1(A),\; W_2(A),\; R_2(B),\; W_1(B)$.

1. **Conflict on $A$:** $R_1(A) \to W_2(A)$ adds edge $T_1 \to T_2$.
2. **Conflict on $B$:** $R_2(B) \to W_1(B)$ adds edge $T_2 \to T_1$, forming a cycle $\implies$ not conflict-serializable.
:::
:::zh
给定调度 $S$：$R_1(A),\; W_2(A),\; R_2(B),\; W_1(B)$。

1. **$A$ 上的冲突：** $R_1(A) \to W_2(A)$ 引入有向边 $T_1 \to T_2$。
2. **$B$ 上的冲突：** $R_2(B) \to W_1(B)$ 引入有向边 $T_2 \to T_1$，形成环路 $\implies$ 非冲突可串行化。
:::
::::

::::pitfall{title="Common Pitfall: Atomicity ≠ Isolation · 易错警示：原子性不是并发隔离"}
:::en
In database ACID, **Atomicity** means all-or-nothing rollback upon failure, not concurrency isolation between parallel transactions (**Isolation**).
:::
:::zh
在数据库 ACID 语境中，**原子性（Atomicity）** 指故障/回滚时的全有或全无，而非并发事务间的可见性隔离（**Isolation**）。
:::
::::
```

## 隐藏中文验收

完成后执行“隐藏中文”检查（可直接切到 `纯英` 模式验收）：仅读英文仍能完整回答概念定义、成立条件、机制因果、对比差异、例题步骤与常见误区，中文不是英文缺失推理的补丁；同时切到 `仅中文` 模式验收：所有对比矩阵、分步例题与提醒块均完整呈现忠实中文，无大段未译英文残留。
