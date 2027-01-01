---
id: mod-01-attention
order: 1
week: 1
estimatedMinutes: 40
title:
  en: "Self-Attention & Transformer Architecture"
  zh: "自注意力机制与 Transformer 核心架构"
summary:
  en: "How Scaled Dot-Product Attention, Multi-Head subspaces, causal masking, and positional encodings replace sequential recurrence with parallel global token interaction."
  zh: "深入剖析缩放点积注意力、多头子空间分解、自回归因果掩码、位置编码以及二次复杂度权衡，建立现代大模型底层架构的完整直觉与数学推导。"
objectives:
  - "Derive the variance scaling factor 1/sqrt(d_k) in Scaled Dot-Product Attention and explain how omitting it destabilizes softmax gradients."
  - "Explain why Multi-Head Attention projects Q, K, and V into h parallel subspaces without inflating parameter count or FLOPs relative to a single full-width head."
  - "Apply causal masking before softmax using -inf and distinguish Bidirectional Self-Attention, Causal Self-Attention, and Cross-Attention."
  - "Analyze why pure self-attention is permutation-equivariant and evaluate its O(n^2 d) vs. O(n d^2) scaling trade-off against recurrent architectures."
prerequisites: []
sources:
  - id: vaswani2017
    label: "Vaswani et al. (2017) · Attention Is All You Need (Sec. 3–4)"
---

## 1. From Recurrence to Scaled Dot-Product Attention · 从循环结构到缩放点积注意力

::::bilingual
:::en
Recurrent neural networks (RNNs and LSTMs) process tokens strictly one step at a time, compressing arbitrarily long prefixes into a fixed-size hidden state $h_t$. This sequential dependency blocks parallel training across sequence positions and forces long-range signals to traverse $O(n)$ recurrent steps. The Transformer eliminates recurrence by letting every token attend directly to every other token in $O(1)$ path length via **Scaled Dot-Product Attention**.
:::
:::zh
循环神经网络（RNN 与 LSTM）严格按时间步逐个处理 token，将任意长度的历史前缀压缩进固定维度的隐藏状态 $h_t$。这种串行依赖既阻碍了序列维度的并行训练，又迫使长距离依赖信号跨越 $O(n)$ 步递推路径。Transformer 彻底摒弃循环结构，借助 **缩放点积注意力**（Scaled Dot-Product Attention）让任意两个 token 在 $O(1)$ 路径长度内直接交互。
:::
::::

```mermaid caption="Scaled Dot-Product Attention 与多头投影核心数据流"
graph LR
  X["Input Hidden States X"] --> Q["Linear W_Q -> Q"]
  X --> K["Linear W_K -> K"]
  X --> V["Linear W_V -> V"]
  Q --> MM["MatMul Q K^T"]
  K --> MM
  MM --> SC["Scale by 1 / sqrt(d_k)"]
  SC --> MK["Optional Causal Mask (+ -inf)"]
  MK --> SM["Row-wise Softmax -> Weights P"]
  SM --> AG["Weighted Sum P V"]
  V --> AG
  AG --> WO["Concat Heads & Linear W_O"]
```

::::concept{id="attn-scaled-dot" titleEn="Scaled Dot-Product Attention" titleZh="缩放点积注意力" priority="core" importance="96" relations="supersedes:attn-rnn-historical-context" src="vaswani2017:sec3.2.1" reason="Transformer 的核心计算原语，方差缩放是高频推导与梯度稳定考点"}
:::en
- **Core formulation:** Given query matrix $Q \in \mathbb{R}^{n \times d_k}$, key matrix $K \in \mathbb{R}^{m \times d_k}$, and value matrix $V \in \mathbb{R}^{m \times d_v}$, :term[Scaled Dot-Product Attention]{id="scaled-dot-product"} computes: $$\text{Attention}(Q, K, V) = \text{softmax}\!\left(\frac{QK^\top}{\sqrt{d_k}}\right)V$$
- **Variance stabilization:** If components of $q, k \in \mathbb{R}^{d_k}$ are i.i.d. with mean $0$ and variance $1$, their dot product $q \cdot k$ has variance ==$d_k$::未缩放点积方差==; dividing by ==$\sqrt{d_k}$::缩放因子== restores unit variance ($\mathrm{Var} = 1$).
- **Gradient safeguard:** Without scaling, large $d_k$ produces extreme pre-softmax logits that push softmax into ==saturated regions::梯度退化原因== where gradients vanish ($\partial \text{softmax} \to 0$).
:::
:::zh
- **核心公式：** 给定查询矩阵 $Q \in \mathbb{R}^{n \times d_k}$、键矩阵 $K \in \mathbb{R}^{m \times d_k}$ 与值矩阵 $V \in \mathbb{R}^{m \times d_v}$，:term[缩放点积注意力]{id="scaled-dot-product"} 计算为：$$\text{Attention}(Q, K, V) = \text{softmax}\!\left(\frac{QK^\top}{\sqrt{d_k}}\right)V$$
- **方差稳定化：** 若 $q, k \in \mathbb{R}^{d_k}$ 各分量独立同分布且均值为 $0$、方差为 $1$，则点积 $q \cdot k$ 的方差等于 ==$d_k$::未缩放点积方差==；除以 ==$\sqrt{d_k}$::缩放因子== 可将方差拉回 $1$。
- **梯度保护机制：** 若省略该缩放，当 $d_k$ 较大时进入 softmax 的 logits 幅值会剧烈膨胀，将 softmax 推入 ==饱和区（saturated regions）::梯度退化原因==，导致反向传播梯度趋近于零。
:::
::::

::::proof{titleEn="Proof of Variance Scaling 1 / sqrt(d_k)" titleZh="方差缩放因子 1 / sqrt(d_k) 的严格推导"}
:::en
Let $q = (q_1, \dots, q_{d_k})$ and $k = (k_1, \dots, k_{d_k})$ have mutually independent components with $\mathbb{E}[q_i] = \mathbb{E}[k_i] = 0$ and $\mathrm{Var}(q_i) = \mathrm{Var}(k_i) = 1$.

1. **Zero Mean:** By linearity and independence, $\mathbb{E}[q \cdot k] = \sum_{i=1}^{d_k} \mathbb{E}[q_i]\,\mathbb{E}[k_i] = 0$.
2. **Variance Growth ($d_k$):** Since the terms $q_i k_i$ are independent with zero mean, $\mathrm{Var}(q \cdot k) = \sum_{i=1}^{d_k} \mathbb{E}[q_i^2]\,\mathbb{E}[k_i^2] = \sum_{i=1}^{d_k} 1 \cdot 1 = d_k$.
3. **Unit Variance Restoration:** Dividing by standard deviation $\sqrt{d_k}$ yields $\mathrm{Var}(q \cdot k / \sqrt{d_k}) = \frac{1}{d_k}\mathrm{Var}(q \cdot k) = 1$. Because the softmax Jacobian is $J = \mathrm{diag}(p) - p p^\top$, unscaled logits drive $p_j \to 1$ and $J \to 0$, causing vanishing gradients.
:::
:::zh
设 $q = (q_1, \dots, q_{d_k})$ 与 $k = (k_1, \dots, k_{d_k})$ 的各个分量相互独立，且满足 $\mathbb{E}[q_i] = \mathbb{E}[k_i] = 0$ 与 $\mathrm{Var}(q_i) = \mathrm{Var}(k_i) = 1$。

1. **零均值验证：** 由线性性与独立性，得 $\mathbb{E}[q \cdot k] = \sum_{i=1}^{d_k} \mathbb{E}[q_i]\,\mathbb{E}[k_i] = 0$。
2. **方差按 $d_k$ 膨胀：** 因各项 $q_i k_i$ 彼此独立且均值为零，故 $\mathrm{Var}(q \cdot k) = \sum_{i=1}^{d_k} \mathbb{E}[q_i^2]\,\mathbb{E}[k_i^2] = \sum_{i=1}^{d_k} 1 \cdot 1 = d_k$。
3. **恢复单位方差：** 将点积除以标准差 $\sqrt{d_k}$ 得 $\mathrm{Var}(q \cdot k / \sqrt{d_k}) = \frac{1}{d_k}\mathrm{Var}(q \cdot k) = 1$。由于 softmax 雅可比矩阵为 $J = \mathrm{diag}(p) - p p^\top$，若未缩放导致某项概率 $p_j \to 1$，则 $J \to 0$，梯度彻底消失。
:::
::::

## 2. Multi-Head Subspaces & Causal Masking · 多头子空间与自回归因果掩码

::::bilingual
:::en
A single attention map computes only one weighted average over values, which forces syntactic agreement, entity co-reference, and positional proximity to compete inside one softmax distribution. Splitting the representation into multiple parallel attention heads resolves this bottleneck, while adding a causal mask adapts attention for autoregressive language generation.
:::
:::zh
单一注意力分布只能对值向量做一次加权平均，迫使句法依存、指代消解与局部搭配等多种关系挤在同一个 softmax 权重里互相竞争。将表示拆分至多个并行注意力头即可化解这一表达瓶颈；而引入因果掩码则使自注意力能够安全地用于自回归语言生成。
:::
::::

::::concept{id="attn-multi-head" titleEn="Multi-Head Attention (MHA)" titleZh="多头注意力机制" priority="core" importance="88" prereqs="attn-scaled-dot" relations="extends:attn-scaled-dot" src="vaswani2017:sec3.2.2" reason="现代 Transformer 标准组件，且是理解后续 MQA/GQA 显存压缩的直接基线"}
:::en
- **Parallel subspace projection:** :term[Multi-Head Attention]{id="multi-head-attention"} projects inputs into $h$ independent heads of width $d_k = d_v = d_{\text{model}} / h$, computes attention in parallel, concatenates all heads, and mixes them via $W^O$: $$\text{MHA}(Q,K,V) = \text{Concat}(\text{head}_1, \dots, \text{head}_h)\,W^O$$
- **Constant cost invariant:** Because each head shrinks width by a factor of ==$1/h$::单头宽度比例==, total projection parameter count ($4\,d_{\text{model}}^2$) and total attention FLOPs remain ==equivalent to a single full-dimensional head::参数与计算量不变量==.
- **Expressive benefit:** Distinct heads specialize in different relational patterns (e.g., long-range syntax, adjacent token copying, or semantic alignment) simultaneously without mutual averaging interference.
:::
:::zh
- **并行子空间投影：** :term[多头注意力（MHA）]{id="multi-head-attention"} 将输入分别线性投影到 $h$ 个宽度为 $d_k = d_v = d_{\text{model}} / h$ 的独立子空间并行计算注意力，拼接全部头输出后经 $W^O$ 融合：$$\text{MHA}(Q,K,V) = \text{Concat}(\text{head}_1, \dots, \text{head}_h)\,W^O$$
- **恒定开销不变量：** 由于每个头的维度按比例缩小为 ==$1/h$::单头宽度比例==，全层线性投影总参数量（$4\,d_{\text{model}}^2$）与总计算量与 ==单个全维度注意力头持平::参数与计算量不变量==。
- **表达收益：** 不同注意力头可并行专注不同语义或句法关系（如长距指代、局部搭配、语义对齐），避免单一分布下的信息平均稀释。
:::
::::

::::concept{id="attn-causal-mask" titleEn="Causal (Autoregressive) Attention Masking" titleZh="自回归因果注意力掩码" priority="core" importance="94" prereqs="attn-scaled-dot" relations="extends:attn-scaled-dot,contrasts:attn-multi-head" src="vaswani2017:sec3.2.3" reason="决定 Decoder 训练无信息泄露，同时也是推理阶段启用 KV-Cache 的数学前提"}
:::en
- **Autoregressive constraint:** When predicting $P(x_t \mid x_{<t})$, position $i$ may attend only to positions $j \le i$; all future positions $j > i$ are strictly forbidden.
- **Exact mask placement:** An upper-triangular :term[causal mask]{id="causal-mask"} sets entries with $j > i$ to ==$-\infty$::非法未来位置填充值== **strictly ==before softmax::掩码生效时机==**, so $\exp(-\infty) = 0$ yields exact zero future weights while valid history weights still sum to $1$.
- **Bridge to KV-Cache:** Because causal masking prevents future tokens from ever altering past representations, previously computed $K$ and $V$ vectors remain ==invariant across future decode steps::缓存复用前提==.
:::
:::zh
- **自回归约束：** 建模条件概率 $P(x_t \mid x_{<t})$ 时，位置 $i$ 仅可关注 $j \le i$ 的当前及历史位置，严格禁止窥探任意未来位置 $j > i$。
- **精确掩码位置：** 上三角 :term[因果掩码（Causal Mask）]{id="causal-mask"} 必须 **严格在 ==softmax 之前::掩码生效时机==** 将 $j > i$ 的缩放得分设为 ==$-\infty$::非法未来位置填充值==，从而借由 $\exp(-\infty) = 0$ 使未来权重精确归零且合法历史权重和仍严格等于 $1$。
- **通向 KV-Cache 的桥梁：** 正因为因果掩码阻断了未来 token 对过去隐藏状态的反向影响，已算出的历史 $K$ 与 $V$ 向量在后续生成步中 ==保持完全不变::缓存复用前提==。
:::
::::

::::bilingual
:::en
The PyTorch implementation below highlights the critical masking boundary (Lines 16–22): scale first, fill upper-triangular future entries with `float("-inf")` **strictly before** `F.softmax`, then aggregate values:
:::
:::zh
下方 PyTorch 实现高亮标出了关键掩码边界（第 16–22 行）：先缩放点积，再在 **`F.softmax` 之前** 用 `float("-inf")` 屏蔽上三角未来位置，最后对值矩阵加权求和：
:::
::::

```python {16-22} showLineNumbers
import math
import torch
import torch.nn.functional as F


def scaled_dot_product_attention(
    q: torch.Tensor,  # [B, H, S_q, d_k]
    k: torch.Tensor,  # [B, H, S_k, d_k]
    v: torch.Tensor,  # [B, H, S_k, d_v]
    causal: bool = True,
) -> tuple[torch.Tensor, torch.Tensor]:
    d_k = q.size(-1)
    # 1. Compute scaled similarity logits
    scores = torch.matmul(q, k.transpose(-2, -1)) / math.sqrt(d_k)

    # 2. Apply upper-triangular causal mask BEFORE softmax using -inf
    if causal:
        s_q, s_k = scores.size(-2), scores.size(-1)
        future_mask = torch.triu(
            torch.ones((s_q, s_k), dtype=torch.bool, device=scores.device),
            diagonal=1,
        )
        scores = scores.masked_fill(future_mask, float("-inf"))

    # 3. Normalize along key dimension and aggregate value vectors
    weights = F.softmax(scores, dim=-1)
    output = torch.matmul(weights, v)
    return output, weights
```

::::compare{titleEn="Bidirectional Self-Attention vs. Causal Self-Attention vs. Cross-Attention" titleZh="三类注意力核心辨析" concepts="attn-scaled-dot,attn-multi-head,attn-causal-mask"}
:::en
| Comparison Dimension | Bidirectional Self-Attention | Causal Self-Attention | Cross-Attention |
| :--- | :--- | :--- | :--- |
| [!] **Source of Q, K, V** | All three from the **same encoder sequence** | All three from the **same decoder sequence** | **Q** from decoder; **K, V** from encoder memory |
| [!] **Attention Mask** | Padding mask only (full $n \times n$ visibility) | **Upper-triangular $-\infty$ causal mask** ($j \le i$ only) | Padding mask on source keys (no causal restriction) |
| [!] **Incremental KV-Cache** | Not applicable (full sequence encoded once) | **Append-only growing KV-Cache** across decode steps | **Static KV-Cache** computed once from encoder output |
| **Representative Models** | BERT, RoBERTa, ViT encoders | GPT, Llama, Qwen decoder-only LLMs | Original Transformer, T5, Whisper encoder-decoder |
:::
:::zh
| 对比维度 | 双向自注意力 | 因果自注意力 | 交叉注意力 |
| :--- | :--- | :--- | :--- |
| [!] **Q、K、V 来源** | 三者均来自**同一编码器序列** | 三者均来自**同一解码器序列** | **Q** 来自解码器；**K、V** 来自编码器记忆 |
| [!] **注意力掩码** | 仅 Padding 掩码（全 $n \times n$ 可见） | **上三角 $-\infty$ 因果掩码**（仅 $j \le i$ 可见） | 仅源序列 Padding 掩码（对源端无因果限制） |
| [!] **增量 KV-Cache** | 不适用（整段序列一次编码） | 解码步**持续追加增长的 KV-Cache** | 编码器输出一次算完的**静态 KV-Cache** |
| **典型代表模型** | BERT、RoBERTa、ViT 编码器 | GPT、Llama、Qwen 纯解码器大模型 | 原始 Transformer、T5、Whisper 编解码器 |
:::
::::

::::example{titleEn="Worked Numerical Trace: 2-Token Causal Attention (d_k = 4)" titleZh="因果缩放点积注意力手算追踪（d_k = 4）" kind="worked" fade="true" concepts="attn-scaled-dot,attn-causal-mask"}
:::en
Suppose a single causal head has $n = 2$ tokens, head dimension $d_k = 4$ (so $\sqrt{d_k} = 2$), and projected matrices:
$$Q = \begin{bmatrix} 2 & 0 & 0 & 0 \\ 1 & 1 & 0 & 0 \end{bmatrix}, \quad K = \begin{bmatrix} 2 & 0 & 0 & 0 \\ 0 & 2 & 0 & 0 \end{bmatrix}, \quad V = \begin{bmatrix} 10 & 0 \\ 0 & 20 \end{bmatrix}.$$

1. **Compute Raw Dot Products ($Q K^\top$):** Multiply each query row by each key row to obtain $Q K^\top = \begin{bmatrix} 4 & 0 \\ 2 & 2 \end{bmatrix}$.
2. **Divide by $\sqrt{d_k} = 2$:** Scale every entry to stabilize variance, giving $S = \frac{Q K^\top}{2} = \begin{bmatrix} 2 & 0 \\ 1 & 1 \end{bmatrix}$.
3. **Apply Upper-Triangular Causal Mask ($j > i \to -\infty$):** Entry $(1, 2)$ corresponds to token 1 attending to future token 2, so replace it with $-\infty$: $\tilde{S} = \begin{bmatrix} 2 & -\infty \\ 1 & 1 \end{bmatrix}$.
4. **Row-Wise Softmax & Value Aggregation:** Row 1 yields $\text{softmax}([2, -\infty]) = [1,\, 0] \implies \text{out}_1 = [10, 0]$ (zero future leakage). Row 2 yields $\text{softmax}([1, 1]) = [0.5,\, 0.5] \implies \text{out}_2 = [5, 10]$.
:::
:::zh
设单个因果注意力头处理 $n = 2$ 个 token，单头维度 $d_k = 4$（即 $\sqrt{d_k} = 2$），投影后矩阵为：
$$Q = \begin{bmatrix} 2 & 0 & 0 & 0 \\ 1 & 1 & 0 & 0 \end{bmatrix}, \quad K = \begin{bmatrix} 2 & 0 & 0 & 0 \\ 0 & 2 & 0 & 0 \end{bmatrix}, \quad V = \begin{bmatrix} 10 & 0 \\ 0 & 20 \end{bmatrix}.$$

1. **计算原始点积（$Q K^\top$）：** 逐行计算查询与键的内积，得 $Q K^\top = \begin{bmatrix} 4 & 0 \\ 2 & 2 \end{bmatrix}$。
2. **除以缩放因子 $\sqrt{d_k} = 2$：** 将全部元素缩放以稳方差，得 $S = \frac{Q K^\top}{2} = \begin{bmatrix} 2 & 0 \\ 1 & 1 \end{bmatrix}$。
3. **施加因果掩码（$j > i \to -\infty$）：** 元素 $(1, 2)$ 代表 token 1 窥探未来 token 2，须替换为 $-\infty$，得 $\tilde{S} = \begin{bmatrix} 2 & -\infty \\ 1 & 1 \end{bmatrix}$。
4. **按行 Softmax 与值向量加权：** 第 1 行得 $\text{softmax}([2, -\infty]) = [1,\, 0] \implies \text{out}_1 = [10, 0]$（零未来泄露）；第 2 行得 $\text{softmax}([1, 1]) = [0.5,\, 0.5] \implies \text{out}_2 = [5, 10]$。
:::
::::

::::pitfall{titleEn="Double Trap: Masking with 0.0 or Applying Mask After Softmax" titleZh="易错警示：用 0 替代 -inf 或在 Softmax 后加掩码的双重陷阱"}
:::en
- **Common Mistake:** Assuming future positions can be hidden by setting upper-triangular logits to `0.0` (`masked_fill(mask, 0.0)`), or multiplying softmax probabilities by a `0/1` mask afterwards.
- **Why Both Fail:** (1) Since $\exp(0) = 1 \neq 0$, logits `[2.0, 0.0]` still allocate $\frac{1}{e^2 + 1} \approx 11.9\%$ attention weight to the forbidden future token. (2) Zeroing probabilities after softmax without renormalizing leaves valid weights summing to strictly less than $1$, distorting output magnitude.
- **Verification Rule:** Causal masking requires two invariants together: **strictly before softmax**, using **$-\infty$**.
:::
:::zh
- **典型误判表现：** 误以为屏蔽未来位置只需把上三角分数清零（`masked_fill(mask, 0.0)`），或者先做完 softmax 再乘 `0/1` 掩码。
- **真实错因与反例：** ① 若在 softmax 前填 `0.0`，由于 $\exp(0) = 1 \neq 0$，logits `[2.0, 0.0]` 经 softmax 后未来位置权重仍高达 $\frac{1}{e^2+1} \approx 11.9\%$，造成严重信息泄露；② 若在 softmax 之后乘 `0/1` 掩码而不重归一化，合法历史权重和将严格小于 $1$，扭曲输出幅度。
- **防错判据：** 牢记因果掩码两要素——**位置在 softmax 之前**，**屏蔽值必须为 $-\infty$**。
:::
::::

::::intuition{titleEn="Library Retrieval Analogy for Q/K/V and Multi-Head Attention" titleZh="直觉类比：用「多专家并发检索图书馆」理解 Q/K/V 与多头注意力"}
:::en
Imagine context tokens as books on library shelves: each spine index is a **Key**, the book's contents are the **Value**, and your question is the **Query**. Single-head attention dispatches one generalist reader using one rubric; **Multi-Head Attention** dispatches $h$ specialists (syntax, coreference, entity roles) in smaller subspaces concurrently and concatenates their findings—keeping total staffing cost unchanged while capturing multi-layered structure.
:::
:::zh
把上下文想象成书架上的书籍：每本书封面的索引标签是 **Key**，书里承载的知识正文是 **Value**，你此刻查的问题是 **Query**。单头注意力就像只派一位通才按单一标准挑书；**多头注意力**则是同时派出 $h$ 位专长各异的专家（语法、指代、实体关系）在更精炼的子空间并发检索再拼接结论——总人手成本不变，却能同时看清句子的多层结构。
:::
::::

## 3. Positional Encodings & Complexity Scaling · 位置编码与复杂度权衡

::::bilingual
:::en
Because matrix multiplication and row-wise softmax treat input tokens as an unordered set, permuting the input rows simply permutes the output rows identically. To distinguish *"dog bites man"* from *"man bites dog"*, Transformers inject explicit order information via positional encodings—while confronting an inherent $O(n^2)$ cost as sequence length $n$ grows.
:::
:::zh
由于矩阵乘法与按行 softmax 本质上将输入 token 视作无序集合，打乱输入行的顺序只会以完全相同的方式打乱输出行。为了区分“狗咬人”与“人咬狗”，Transformer 必须显式注入位置编码；与此同时，随着序列长度 $n$ 增长，全连接自注意力也带来了固有的 $O(n^2)$ 复杂度挑战。
:::
::::

::::concept{id="attn-positional" titleEn="Permutation Equivariance & Positional Encodings (Sinusoidal vs. RoPE)" titleZh="置换等变性与位置编码（正弦与旋转位置编码）" priority="important" importance="74" prereqs="attn-scaled-dot" relations="relates:attn-scaled-dot" src="vaswani2017:sec3.5" reason="理解为何纯自注意力缺乏顺序感知，以及现代大模型普遍采用 RoPE 的核心动因"}
:::en
- **Order blindness:** Without position signals, unmasked self-attention is ==permutation-equivariant::无位置编码时的代数性质== ($f(\Pi X) = \Pi f(X)$), meaning it cannot encode token order by itself.
- **Sinusoidal encoding (Vaswani 2017):** Adds deterministic multi-frequency $\sin/\cos$ vectors directly to token embeddings at the input layer so relative shifts correspond to linear transformations.
- **Rotary Position Embedding (:term[RoPE]{id="rope"}):** Multiplies paired 2D features of $Q$ and $K$ by rotation matrices $R_{\Theta, m}$ at every attention layer so the inner product $(R_{\Theta, m} q_m)^\top (R_{\Theta, n} k_n) = q_m^\top R_{\Theta, n-m} k_n$ depends strictly on ==relative token distance $(m - n)$::RoPE 核心性质==, naturally supporting long-context extrapolation and KV-Cache storage.
:::
:::zh
- **顺序盲区：** 在不加位置信号且无因果掩码时，自注意力满足 ==置换等变性（permutation-equivariant）::无位置编码时的代数性质==（$f(\Pi X) = \Pi f(X)$），自身无法感知词序。
- **正弦绝对位置编码（Vaswani 2017）：** 在输入嵌入层叠加多频率确定性 $\sin/\cos$ 向量，使相对位置平移可表示为线性变换。
- **旋转位置编码（:term[RoPE]{id="rope"}）：** 在每层注意力中对 $Q$ 与 $K$ 的二维特征对乘以旋转矩阵 $R_{\Theta, m}$，使内积 $(R_{\Theta, m} q_m)^\top (R_{\Theta, n} k_n) = q_m^\top R_{\Theta, n-m} k_n$ 严格仅依赖 ==相对位置距离 $(m - n)$::RoPE 核心性质==，天然契合长上下文外推与 KV-Cache 缓存。
:::
::::

::::concept{id="attn-complexity" titleEn="Self-Attention Complexity & Path-Length Trade-Off" titleZh="自注意力复杂度与信号路径权衡" priority="background" importance="62" prereqs="attn-scaled-dot,attn-multi-head" relations="relates:attn-multi-head" src="vaswani2017:sec4" reason="揭示标准自注意力在长上下文下的二次算力与显存瓶颈，直接引出第 2 周的推理系统优化"}
:::en
- **Time complexity per layer:** Combining linear Q/K/V/O projections ($O(n d^2)$) and pairwise attention multiplication ($O(n^2 d)$) yields total cost ==$O(n^2 d + n d^2)$::单层总时间复杂度== for sequence length $n$ and hidden width $d = d_{\text{model}}$.
- **Memory & path length:** Materializing the full attention matrix requires ==$O(n^2)$::标准注意力矩阵显存== activation memory per head, in exchange for ==$O(1)$::任意两 token 最长信号路径== maximum signal path length and full parallelizability across sequence length (vs. $O(n)$ sequential steps in RNNs).
- **Crossover regime:** Projection cost $O(n d^2)$ dominates for short sequences ($n \ll d$), whereas quadratic attention $O(n^2 d)$ and $O(n^2)$ memory dominate for long contexts ($n \gg d$).
:::
:::zh
- **单层时间复杂度：** 合并线性 Q/K/V/O 投影开销 $O(n d^2)$ 与两两注意力矩阵乘开销 $O(n^2 d)$，长度为 $n$、隐层宽度为 $d = d_{\text{model}}$ 时的单层总计算复杂度为 ==$O(n^2 d + n d^2)$::单层总时间复杂度==。
- **显存与路径长度：** 显式构造完整注意力权重矩阵需占用每头 ==$O(n^2)$::标准注意力矩阵显存== 激活显存，换取任意两 token 之间仅 ==$O(1)$::任意两 token 最长信号路径== 的最长信息路径与全序列并行训练能力（对比 RNN 的 $O(n)$ 串行步）。
- **瓶颈拐点：** 短序列（$n \ll d$）时线性投影 $O(n d^2)$ 占主导；长上下文（$n \gg d$）时二次注意力 $O(n^2 d)$ 与 $O(n^2)$ 显存成为核心瓶颈。
:::
::::

::::concept{id="attn-rnn-historical-context" titleEn="Historical Sequence Baselines: RNN, LSTM & Seq2Seq Bottlenecks" titleZh="历史序列基线：RNN、LSTM 与 Seq2Seq 信息瓶颈" priority="background" importance="22" relations="relates:attn-complexity" src="vaswani2017:sec1" reason="了解前 Transformer 时代的循环序列建模背景与历史演进脉络"}
:::en
- **Sequential recurrence barrier:** Classical RNNs and LSTMs compute hidden state $h_t = f(h_{t-1}, x_t)$ strictly left-to-right, capping training parallelism at ==$O(n)$ sequential steps::循环结构并行限制==.
- **Fixed-width context bottleneck:** Early Seq2Seq encoders compressed the entire source sentence into one final hidden vector, losing fine-grained detail on long sentences before additive attention appeared.
- **Legacy niche:** Understanding RNN history clarifies why self-attention's $O(1)$ path length was transformative, though exam focus stays on Transformer mechanisms.
:::
:::zh
- **串行递推壁垒：** 经典 RNN 与 LSTM 严格按时间步递推计算隐藏状态 $h_t = f(h_{t-1}, x_t)$，训练期被迫经历 ==$O(n)$ 串行计算步::循环结构并行限制==，难以吃满现代 GPU 矩阵算力。
- **定长向量瓶颈：** 早期 Seq2Seq 编码器将整句源文本压进单个末态隐藏向量，长句细节在传递末尾严重衰减，由此催生了注意力机制。
- **背景定位：** 回顾 RNN 历史有助于体会自注意力 $O(1)$ 信号路径的范式跃迁，但在本课程考核中属于了解型背景知识。
:::
::::

::::condition{titleEn="Transition Boundary: When Does O(n^2) Become a Systems Bottleneck?" titleZh="适用边界与过渡：何时 O(n^2) 会成为系统级瓶颈？"}
:::en
As context windows stretch from hundreds to $32\text{K}$–$128\text{K}$ tokens in production serving, pure algorithmic formulas hit two physical GPU walls:
1. **The $O(n^2)$ HBM I/O wall** of standard attention (solved in Week 2 by **FlashAttention** SRAM tiling);
2. **The autoregressive decode memory-capacity & bandwidth wall** (solved in Weeks 2–3 by **KV-Cache**, **GQA**, **PagedAttention**, and **Speculative Decoding**).
:::
:::zh
当上下文长度从数百扩展到 $32\text{K}$–$128\text{K}$ 且进入在线大模型推理部署时，单靠算法公式本身无法突破两道物理硬件墙：
1. **标准注意力对慢速 GPU HBM 的 $O(n^2)$ 读写墙**（第 2 周通过 **FlashAttention** 分块片上融合化解）；
2. **自回归逐 token 生成的显存容量与带宽墙**（第 2–3 周通过 **KV-Cache**、**GQA**、**PagedAttention** 与 **投机解码**协同化解）。
:::
::::
