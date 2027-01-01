---
id: mod-02-llm-inference
order: 2
week: 2
estimatedMinutes: 45
title:
  en: "LLM Inference Systems, KV-Cache & Memory Optimization"
  zh: "大模型推理系统、KV 缓存与显存带宽优化"
summary:
  en: "Analyzing the Prefill vs. Decode roofline split, deriving exact KV-Cache memory footprints, and combining GQA, FlashAttention, and PagedAttention for high-throughput LLM serving."
  zh: "从硬件屋顶线视角拆解 Prefill 与 Decode 阶段瓶颈分化，掌握 KV-Cache 精确显存核算公式，并系统贯通 GQA、FlashAttention 与 PagedAttention 三大核心推理优化技术。"
objectives:
  - "Diagnose why Prefill is compute-bound (governing TTFT) while Decode is memory-bandwidth-bound (governing TPOT) using arithmetic intensity."
  - "Calculate exact KV-Cache memory capacity in GiB for both MHA and GQA architectures under varying batch sizes, sequence lengths, and precisions."
  - "Contrast MHA, MQA, and GQA along KV head count, HBM bandwidth load, and model quality trade-offs."
  - "Explain how FlashAttention (IO-aware SRAM tiling) and PagedAttention (virtual-memory block tables) eliminate orthogonal HBM bottlenecks."
prerequisites:
  - mod-01-attention
sources:
  - id: dao2022
    label: "Dao et al. (2022) · FlashAttention (Sec. 3)"
  - id: ainslie2023
    label: "Ainslie et al. (2023) · GQA (Sec. 2)"
  - id: kwon2023
    label: "Kwon et al. (2023) · PagedAttention / vLLM (Sec. 2, 4)"
---

## 1. Two-Phase LLM Inference & KV-Cache · 双阶段推理架构与键值缓存

::::bilingual
:::en
In Week 1 we saw that causal masking guarantees past token representations never depend on future tokens. While training processes an entire sequence in one parallel pass, **autoregressive inference** splits into two sharply different hardware regimes: a parallel **Prefill** phase that ingests the prompt, followed by a sequential **Decode** phase that emits one token per step.
:::
:::zh
在第 1 周我们看到，因果掩码保证历史 token 的隐藏表示绝不受未来 token 影响。训练阶段可以一次性并行前向传播整段序列，但 **自回归推理**（Autoregressive Inference）会分裂为两个硬件特性截然相反的执行阶段：并行消化提示词的 **预填充（Prefill）** 阶段，以及逐 token 串行生成的 **解码（Decode）** 阶段。
:::
::::

![Prefill vs Decode and KV-Cache Architecture](../assets/kv-cache-prefill-decode.svg)

::::concept{id="inf-prefill-decode" titleEn="Prefill vs. Decode Phases & Arithmetic Intensity" titleZh="预填充与解码阶段及算术强度分化" priority="core" importance="95" prereqs="attn-causal-mask,attn-complexity" relations="extends:attn-complexity" src="kwon2023:sec2" reason="决定 LLM 服务调度策略、批处理扩容与 TTFT/TPOT 延迟调优的底层屋顶线原理"}
:::en
- **:term[Prefill phase]{id="prefill-phase"}:** Processes all $S$ prompt tokens in parallel (`[B, S, d_model]`) via dense matrix-matrix multiplication (**GEMM**), yielding high arithmetic intensity (FLOPs per byte). It is ==compute-bound::阶段 1 硬件瓶颈== and directly governs ==TTFT (Time to First Token)::首字延迟指标==.
- **:term[Decode phase]{id="decode-phase"}:** Generates one token per step (`[B, 1, d_model]`) via matrix-vector operations (**GEMV**) that must stream full model weights and cached $K, V$ tensors from GPU HBM. Because arithmetic intensity is low, it is ==memory-bandwidth-bound::阶段 2 硬件瓶颈== and directly governs ==TPOT (Time Per Output Token)::单字生成延迟==.
- **Batching implication:** Increasing batch size $B$ during Decode amortizes shared model-weight HBM reads across more concurrent requests, boosting total tokens/s throughput until arithmetic intensity crosses the GPU ==roofline ridge point::算力与带宽拐点==.
:::
:::zh
- **:term[预填充阶段（Prefill）]{id="prefill-phase"}：** 通过密集矩阵-矩阵乘（**GEMM**）一次性并行处理全部 $S$ 个提示词 token（`[B, S, d_model]`），算术强度（FLOPs/Byte）极高，属于 ==算力受限（compute-bound）::阶段 1 硬件瓶颈==，直接决定 ==首字延迟（TTFT）::首字延迟指标==。
- **:term[解码阶段（Decode）]{id="decode-phase"}：** 每步仅输入 1 个新 token（`[B, 1, d_model]`），执行矩阵-向量乘（**GEMV**）却需从 GPU HBM 搬运全部模型权重与历史 KV-Cache，算术强度极低，属于 ==显存带宽受限（memory-bandwidth-bound）::阶段 2 硬件瓶颈==，直接决定 ==单字生成延迟（TPOT）::单字生成延迟==。
- **批处理启示：** 在解码阶段适度增大批大小 $B$，可将每次从 HBM 读取的共享模型权重均摊到更多并发请求上，在算术强度触及 GPU ==屋顶线拐点（roofline ridge point）::算力与带宽拐点== 前显著提升总吞吐量。
:::
::::

::::concept{id="inf-kv-cache" titleEn="KV-Cache Mechanism & Exact Memory Footprint" titleZh="KV-Cache 机制与精确显存公式" priority="core" importance="98" prereqs="attn-causal-mask,inf-prefill-decode" relations="implements:attn-causal-mask" src="kwon2023:sec2" reason="必考显存容量核算公式，且是评估最大并发批大小的核心约束"}
:::en
- **Computational savings:** By persisting historical Key and Value tensors in GPU HBM, :term[KV-Cache]{id="kv-cache"} avoids re-projecting all prior tokens at every decode step; each new token only projects $q_t, k_t, v_t$, appends $(k_t, v_t)$, and attends $q_t$ over the cached sequence.
- **Exact capacity formula:** Across $L$ transformer layers, $n_{\mathrm{kv}}$ KV heads per layer, head width $d_h$, total sequence length $S$, batch size $B$, and precision width $b$ bytes per element (e.g., $2$ bytes for FP16/BF16): $\text{KV Bytes} =$ ==$2 \cdot L \cdot n_{\mathrm{kv}} \cdot d_h \cdot S \cdot B \cdot b$::精确字节公式==.
- **Factor discipline:** The leading factor of ==$2$::首项常数含义== accounts for storing **both** Key and Value tensors; under GQA/MQA, you must substitute ==$n_{\mathrm{kv}}$::头数参数选择== rather than the query head count $n_q$.
:::
:::zh
- **计算节省机理：** 通过在 GPU HBM 中持久化保存历史 Key 与 Value 张量，:term[KV-Cache]{id="kv-cache"} 避免了每步解码重复投影全部上文；新 token 只需投影自身的 $q_t, k_t, v_t$，将 $(k_t, v_t)$ 追加进缓存后用 $q_t$ 与缓存序列做注意力加权。
- **精确容量公式：** 设网络共 $L$ 层、每层有 $n_{\mathrm{kv}}$ 个 KV 头、单头维度 $d_h$、总序列长度 $S$、批大小 $B$、单元素字节数 $b$（如 FP16/BF16 为 $2\text{ B}$）：$\text{KV Bytes} =$ ==$2 \cdot L \cdot n_{\mathrm{kv}} \cdot d_h \cdot S \cdot B \cdot b$::精确字节公式==。
- **因子纪律：** 最前面的系数 ==$2$::首项常数含义== 源于同时存储 **Key 与 Value** 两个张量；在 GQA/MQA 模型中必须代入 ==$n_{\mathrm{kv}}$::头数参数选择== 而非查询头数 $n_q$。
:::
::::

::::bilingual
:::en
The PyTorch snippet below illustrates one autoregressive decode step appending $(k_t, v_t)$ to the per-layer KV-Cache and aligning GQA KV heads with $n_q$ query heads (Lines 14–20 highlighted):
:::
:::zh
下方 PyTorch 代码展示了单步自回归解码如何将新投影的 $(k_t, v_t)$ 追加进本层 KV-Cache，并在 GQA 下将 KV 头与 $n_q$ 个查询头对齐计算注意力（高亮第 14–20 行）：
:::
::::

```python {14-20} showLineNumbers
import math
import torch
import torch.nn.functional as F


def decode_attention_step(
    q_t: torch.Tensor,         # [B, n_q, 1, d_h]
    k_t: torch.Tensor,         # [B, n_kv, 1, d_h]
    v_t: torch.Tensor,         # [B, n_kv, 1, d_h]
    k_cache: torch.Tensor,     # [B, n_kv, S_prev, d_h]
    v_cache: torch.Tensor,     # [B, n_kv, S_prev, d_h]
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    # 1. Append current step's K and V into persistent cache
    k_full = torch.cat([k_cache, k_t], dim=2)
    v_full = torch.cat([v_cache, v_t], dim=2)

    # 2. Align GQA groups (production kernels broadcast on-the-fly without materializing copies)
    group_size = q_t.size(1) // k_full.size(1)
    k_attn = k_full.repeat_interleave(group_size, dim=1) if group_size > 1 else k_full
    v_attn = v_full.repeat_interleave(group_size, dim=1) if group_size > 1 else v_full

    # 3. Single-query attention against all cached history (no future tokens exist yet)
    scores = torch.matmul(q_t, k_attn.transpose(-2, -1)) / math.sqrt(q_t.size(-1))
    out_t = torch.matmul(F.softmax(scores, dim=-1), v_attn)
    return out_t, k_full, v_full
```

## 2. Compressing KV-Cache with GQA · 分组查询注意力（GQA）压缩键值缓存

::::bilingual
:::en
While KV-Cache eliminates redundant decode projections, its HBM footprint grows linearly with sequence length $S$ and batch size $B$. For large models using standard Multi-Head Attention, KV-Cache quickly rivals or exceeds model weights in size and saturates HBM bandwidth. **Grouped-Query Attention (GQA)** modifies the attention architecture to shrink both cache capacity and decode memory traffic.
:::
:::zh
尽管 KV-Cache 消除了重复投影，但其 HBM 显存占用随序列长度 $S$ 与批大小 $B$ 线性膨胀。对于采用标准多头注意力（MHA）的大模型，KV-Cache 很快会逼近甚至超过模型权重本身并打满显存带宽。**分组查询注意力（GQA）** 从模型架构层面同时压缩了缓存体积与解码期带宽压力。
:::
::::

::::concept{id="inf-mha-mqa-gqa" titleEn="MHA vs. MQA vs. GQA (Grouped-Query Attention)" titleZh="多头、多查询与分组查询注意力对比" priority="core" importance="92" prereqs="attn-multi-head,inf-kv-cache" relations="extends:attn-multi-head,contrasts:attn-multi-head" src="ainslie2023:sec2" reason="现代开源大模型标配架构选择，直接决定 KV-Cache 压缩比与最大并发批大小"}
:::en
- **Architecture spectrum:** All three variants retain full $n_q$ query heads ($W_Q$ unchanged) and vary only the number of Key/Value head pairs $n_{\mathrm{kv}}$: **MHA** uses $n_{\mathrm{kv}} = n_q$; **MQA** uses $n_{\mathrm{kv}} = 1$; **:term[GQA]{id="gqa"}** uses $1 < n_{\mathrm{kv}} < n_q$ with group ratio $G = n_q / n_{\mathrm{kv}}$.
- **Memory & bandwidth compression:** Sharing each KV head pair across $G$ query heads reduces both KV-Cache capacity and per-step KV HBM read volume by a factor of ==$G = n_q / n_{\mathrm{kv}}$::压缩倍数公式==.
- **Quality-efficiency sweet spot:** Whereas extreme MQA ($n_{\mathrm{kv}} = 1$) can degrade generation quality and training stability, GQA achieves ==near-MHA accuracy::质量表现== while unlocking multi-fold larger serving batch sizes.
:::
:::zh
- **架构演进谱系：** 三种变体均完整保留 $n_q$ 个查询头（$W_Q$ 维度不变），仅改变键值头数量 $n_{\mathrm{kv}}$：**MHA** 取 $n_{\mathrm{kv}} = n_q$；**MQA** 取 $n_{\mathrm{kv}} = 1$；**:term[GQA]{id="gqa"}** 取 $1 < n_{\mathrm{kv}} < n_q$，每 $G = n_q / n_{\mathrm{kv}}$ 个查询头共享 1 组 K/V 头。
- **显存与带宽压缩：** 每组 $G$ 个查询头共享一套 K/V 投影，可将 KV-Cache 显存占用与解码期 KV 的 HBM 读取量同步缩减 ==$G = n_q / n_{\mathrm{kv}}$ 倍::压缩倍数公式==。
- **质量与吞吐平衡点：** 相比极端 MQA（$n_{\mathrm{kv}} = 1$）可能带来的精度下滑与训练不稳定，GQA 在保持 ==逼近 MHA 精度::质量表现== 的同时，将线上最大并发批大小成倍放大。
:::
::::

::::compare{titleEn="MHA vs. GQA vs. MQA Comparison Matrix" titleZh="多头、分组查询与多查询注意力全面对比" concepts="inf-mha-mqa-gqa,inf-kv-cache"}
:::en
| Comparison Dimension | MHA (Multi-Head) | GQA (Grouped-Query) | MQA (Multi-Query) |
| :--- | :--- | :--- | :--- |
| [!] **KV Head Count ($n_{\mathrm{kv}}$)** | $n_{\mathrm{kv}} = n_q$ (1 KV per Q) | $1 < n_{\mathrm{kv}} < n_q$ ($G$ Qs per KV) | $n_{\mathrm{kv}} = 1$ (all Qs share 1 KV) |
| [!] **KV-Cache Reduction Factor** | $1\times$ (baseline) | **$G = n_q / n_{\mathrm{kv}}\times$ smaller** | **$n_q\times$ smaller** (maximum) |
| [!] **Decode HBM KV Traffic** | Highest (bottlenecks batch size early) | **Low** (enables large $B$ & high throughput) | Lowest possible per token |
| **Query Projection ($W_Q$)** | Full $n_q \cdot d_h$ output width | Full $n_q \cdot d_h$ (unchanged) | Full $n_q \cdot d_h$ (unchanged) |
| **Quality vs. Stability** | Highest reference quality | **Near-MHA quality** (Llama-3 / Qwen standard) | Slight quality drop; harder to stabilize |
:::
:::zh
| 对比维度 | MHA（多头注意力） | GQA（分组查询注意力） | MQA（多查询注意力） |
| :--- | :--- | :--- | :--- |
| [!] **KV 头数量 ($n_{\mathrm{kv}}$)** | $n_{\mathrm{kv}} = n_q$（每 Q 独享 1 组 KV） | $1 < n_{\mathrm{kv}} < n_q$（每 $G$ 个 Q 共享 1 组 KV） | $n_{\mathrm{kv}} = 1$（全部 Q 共享 1 组 KV） |
| [!] **KV-Cache 压缩倍数** | $1\times$（基线） | **缩减 $G = n_q / n_{\mathrm{kv}}$ 倍** | **缩减 $n_q$ 倍**（极致压缩） |
| [!] **解码 HBM KV 访存流量** | 最高（极早卡死并发批大小） | **较低**（显著放大 $B$ 与吞吐） | 理论最低 |
| **查询投影矩阵 ($W_Q$)** | 完整 $n_q \cdot d_h$ 输出宽度 | 完整 $n_q \cdot d_h$（保持不变） | 完整 $n_q \cdot d_h$（保持不变） |
| **模型质量与训练稳定性** | 最高参考基线 | **逼近 MHA 质量**（Llama-3 / Qwen 标配） | 质量略有下滑；训练较难稳定 |
:::
::::

::::example{titleEn="Worked Calculation: 7B GQA Model KV-Cache Footprint" titleZh="7B GQA 模型 KV-Cache 显存精确核算" kind="worked" fade="true" concepts="inf-kv-cache,inf-mha-mqa-gqa"}
:::en
Calculate the exact FP16 ($b = 2\text{ Bytes}$) KV-Cache footprint for a Llama-style 7B GQA model with $L = 32$ layers, $n_q = 32$ query heads, $n_{\mathrm{kv}} = 8$ KV heads ($G = 4$), head width $d_h = 128$, sequence length $S = 4096$, and batch size $B = 4$.

1. **Per-Token, Per-Layer KV Bytes:** Multiply K+V factor ($2$), KV heads ($n_{\mathrm{kv}} = 8$), head dimension ($d_h = 128$), and FP16 size ($2\text{ B}$): $2 \times 8 \times 128 \times 2 = 4{,}096\text{ Bytes} = 4\text{ KiB}$.
2. **Per-Token Across All 32 Layers:** Multiply by $L = 32$ layers: $32 \times 4\text{ KiB} = 128\text{ KiB/token}$.
3. **Single Request ($S = 4096$ Tokens):** Multiply by sequence length: $4096 \times 128\text{ KiB} = 524{,}288\text{ KiB} = 512\text{ MiB} = 0.5\text{ GiB/request}$.
4. **Full Batch ($B = 4$) & MHA Contrast:** Multiply by $B = 4$ to obtain **$2.0\text{ GiB}$** total KV-Cache ($2^{31}\text{ Bytes}$). Under equivalent MHA ($n_{\mathrm{kv}} = 32$), the same batch would consume $4\times$ as much (**$8.0\text{ GiB}$**).
:::
:::zh
计算一个 Llama 风格 7B GQA 模型在 FP16（$b = 2\text{ B}$）下的精确 KV-Cache 占用：层数 $L = 32$，查询头 $n_q = 32$，KV 头 $n_{\mathrm{kv}} = 8$（$G = 4$），单头维 $d_h = 128$，序列长 $S = 4096$，批大小 $B = 4$。

1. **单 Token 单层 KV 字节数：** 将 K+V 系数（$2$）、KV 头数（$n_{\mathrm{kv}} = 8$）、单头维度（$d_h = 128$）与 FP16 字节数（$2\text{ B}$）相乘：$2 \times 8 \times 128 \times 2 = 4{,}096\text{ B} = 4\text{ KiB}$。
2. **单 Token 全模型 32 层：** 乘以层数 $L = 32$，得 $32 \times 4\text{ KiB} = 128\text{ KiB/token}$。
3. **单条请求（$S = 4096$）：** 乘以序列长度，得 $4096 \times 128\text{ KiB} = 512\text{ MiB} = 0.5\text{ GiB/请求}$。
4. **整批并发（$B = 4$）与 MHA 对比：** 乘以 $B = 4$ 得总 KV-Cache 为 **$2.0\text{ GiB}$**；若换为等效 MHA（$n_{\mathrm{kv}} = 32$），同配置显存将暴涨 $4\times$ 至 **$8.0\text{ GiB}$**。
:::
::::

## 3. Systems-Level HBM Optimizations: FlashAttention & PagedAttention · 系统级显存优化

::::bilingual
:::en
Architecture changes like GQA reduce the *theoretical* size of the KV-Cache, yet two severe systems-level HBM bottlenecks remain: (1) standard attention repeatedly materializes $O(N^2)$ score matrices to slow HBM during long-context prefill and training, and (2) contiguous static KV-Cache allocation wastes 60%–80% of reserved GPU memory through fragmentation. **FlashAttention** and **PagedAttention** solve these two orthogonal problems.
:::
:::zh
GQA 等架构改进降低了 KV-Cache 的*理论*体积，但系统层面仍残留两道严峻的 HBM 墙：（1）长上下文预填充与训练时，标准注意力反复把 $O(N^2)$ 规模的中间得分矩阵写回慢速 HBM；（2）传统引擎按最大长度预分配连续 KV 显存，造成 60%–80% 的严重碎片浪费。**FlashAttention** 与 **PagedAttention** 分别从算子 IO 层与运行时显存管理层正交化解这两大难题。
:::
::::

::::concept{id="inf-flash-attention" titleEn="FlashAttention: IO-Aware Tiling & Online Softmax" titleZh="FlashAttention：IO 感知分块与在线 Softmax" priority="important" importance="87" prereqs="attn-scaled-dot,attn-complexity" relations="implements:attn-scaled-dot,contrasts:inf-paged-attention" src="dao2022:sec3" reason="消除长序列 HBM 读写瓶颈的事实标准内核，常考精确性、FLOPs 不变与 O(N) 显存"}
:::en
- **GPU memory hierarchy insight:** On modern GPUs, on-chip **SRAM** is orders of magnitude faster than off-chip **HBM** (e.g., ~19 TB/s vs. ~2–3 TB/s) but holds only tens of megabytes. Standard attention wastes time shuttling $N \times N$ matrices ($S$ and $P$) back and forth to HBM.
- **Tiling + online softmax:** :term[FlashAttention]{id="flash-attention"} loads small tiles of $Q, K, V$ into SRAM, fuses matmul/scale/mask/softmax/value aggregation in one kernel, and uses ==online softmax::核心数值技巧== (tracking running row maximum $m$ and normalizer $\ell$) to rescale partial outputs without ever storing the $N \times N$ matrix in HBM.
- **Exactness & complexity:** FlashAttention computes **==mathematically exact::精度保证==** attention (not an approximation), keeps arithmetic complexity at $O(N^2 d)$ FLOPs, and cuts extra HBM activation memory from $O(N^2)$ down to ==$O(N)$::显存复杂度== (recomputing blocks in SRAM during backward pass).
:::
:::zh
- **GPU 存储层级洞察：** 现代 GPU 的片上高速 **SRAM** 带宽远高于片外 **HBM**（数量级差异），但容量仅数十 MB。标准注意力把 $N \times N$ 中间矩阵（$S$ 与 $P$）反复落盘 HBM，导致严重 IO 瓶颈。
- **分块融合 + 在线 Softmax：** :term[FlashAttention]{id="flash-attention"} 将 $Q, K, V$ 切块载入 SRAM，在单内核内融合矩阵乘、缩放、掩码、softmax 与加权求和，并利用 ==在线 Softmax（online softmax）::核心数值技巧==（动态维护行最大值 $m$ 与归一化分母 $\ell$ 增量重缩放）完成累加，全程不向 HBM 写出 $N \times N$ 矩阵。
- **精确性与复杂度：** FlashAttention 输出与标准注意力 **==数学完全等价（exact）::精度保证==**（绝非近似算法），理论浮点运算量仍为 $O(N^2 d)$，但额外 HBM 显存从 $O(N^2)$ 骤降至 ==$O(N)$::显存复杂度==（反向传播时在 SRAM 中按需重算）。
:::
::::

::::concept{id="inf-paged-attention" titleEn="PagedAttention & Virtual-Memory KV Block Tables" titleZh="PagedAttention 与虚拟内存 KV 分页管理" priority="important" importance="90" prereqs="inf-kv-cache,inf-mha-mqa-gqa" relations="implements:inf-kv-cache,relates:inf-flash-attention" src="kwon2023:sec4" reason="vLLM 等现代推理引擎核心机制，重点理解非连续物理块映射与写时复制前缀共享"}
:::en
- **Fragmentation problem:** Because output length is unknown at request arrival, pre-allocating a contiguous KV buffer of size $S_{\max}$ per sequence causes massive ==internal fragmentation::传统静态分配缺陷== and reservation waste (often 60%–80% unused HBM).
- **OS virtual-memory paging:** :term[PagedAttention]{id="paged-attention"} splits each sequence's KV-Cache into fixed-size logical blocks (e.g., 16 tokens/block) mapped via a per-request **==Block Table::核心映射数据结构==** to ==non-contiguous physical blocks::物理存储特征== allocated strictly on demand, bounding memory waste to less than one block per sequence.
- **Copy-on-Write prefix sharing:** Multiple requests sharing a system prompt or parallel beam-search candidates point their logical Block 0 to the **same physical block** (with reference counting), only copying a block on write when token streams diverge.
:::
:::zh
- **显存碎片痛点：** 由于请求到达时无法预知最终输出长度，为每个序列按最大上下文 $S_{\max}$ 预先分配连续 KV 缓冲区会导致严重的 ==内部碎片（internal fragmentation）::传统静态分配缺陷== 与预留浪费（常浪费 60%–80% 显存）。
- **操作系统分页思想：** :term[PagedAttention]{id="paged-attention"} 将每个序列的 KV-Cache 切分为固定大小的逻辑块（如每块 16 tokens），通过请求专属的 **==块表（Block Table）::核心映射数据结构==** 映射到按需分配的 ==非连续物理显存块::物理存储特征==，将每条序列的尾部浪费压缩至不足 1 个块。
- **写时复制（Copy-on-Write）前缀共享：** 共享相同系统提示词的多条并发请求或束搜索（Beam Search）分支可将逻辑块 0 指向**同一物理块**（配合引用计数），仅在后续生成内容分叉写入时才触发块复制。
:::
::::

```mermaid caption="PagedAttention 逻辑块表到非连续物理显存块的映射与前缀共享"
graph LR
  subgraph ReqA["Request A · Logical KV Blocks"]
    LA0["Logical 0: System Prompt"]
    LA1["Logical 1: User Query A"]
    LA2["Logical 2: Gen Tokens A"]
  end
  subgraph ReqB["Request B · Logical KV Blocks"]
    LB0["Logical 0: System Prompt"]
    LB1["Logical 1: User Query B"]
  end
  subgraph HBM["GPU HBM · Non-Contiguous Physical KV Pool"]
    P7["Phys Block #7 (Ref=2 · Shared CoW)"]
    P1["Phys Block #1 (Req A · Blk 1)"]
    P5["Phys Block #5 (Req B · Blk 1)"]
    P3["Phys Block #3 (Req A · Blk 2)"]
  end
  LA0 -->|Block Table A| P7
  LB0 -->|Block Table B| P7
  LA1 -->|Block Table A| P1
  LB1 -->|Block Table B| P5
  LA2 -->|Block Table A| P3
```

::::pitfall{titleEn="Three High-Frequency Misconceptions in LLM Inference Optimization" titleZh="易错警示：大模型推理优化中的三大高频误区"}
:::en
1. **Double Omission in KV-Cache Sizing:** Forgetting the factor of $2$ (for both K and V) or substituting $n_q$ instead of $n_{\mathrm{kv}}$ in a GQA model under- or over-estimates HBM by $2\times$–$4\times$. Always write all seven factors: $2 \cdot L \cdot n_{\mathrm{kv}} \cdot d_h \cdot S \cdot B \cdot b$.
2. **Swapping Prefill/Decode Bottlenecks:** Believing KV-Cache reduces FLOPs on an unshared Prefill or that Decode is compute-bound. Prefill is compute-bound GEMM (KV-Cache only writes); Decode is memory-bandwidth-bound GEMV.
3. **Treating FlashAttention as Approximate:** Assuming $O(N)$ memory means sparse approximation or linear $O(Nd)$ FLOPs. FlashAttention is **mathematically exact** with $O(N^2 d)$ FLOPs, accelerating execution by cutting HBM I/O.
:::
:::zh
1. **显存核算双漏项：** 容易忘记同时存 K 与 V 的系数 $2$，或把查询头 $n_q$ 直接代入 GQA 模型导致 $2\times$–$4\times$ 偏差。写公式必核对七项因子：$2 \cdot L \cdot n_{\mathrm{kv}} \cdot d_h \cdot S \cdot B \cdot b$。
2. **混淆 Prefill 与 Decode 受限类型：** 误以为 KV-Cache 能减少无共享前缀的单次 Prefill FLOPs 或 Decode 是算力受限。Prefill 是算力受限 GEMM（KV 只写不省算力）；Decode 才是显存带宽受限 GEMV。
3. **误将 FlashAttention 当作近似注意力：** 误以为 $O(N)$ 显存必然牺牲精度或把 FLOPs 降成 $O(Nd)$。FlashAttention 是 **IO 感知精确算子**，FLOPs 仍为 $O(N^2 d)$，精度零妥协。
:::
::::

::::condition{titleEn="Orthogonal Synergy: Why Production Stacks Enable GQA + FlashAttention + PagedAttention Together" titleZh="协同部署边界：为什么生产引擎同时启用 GQA + FlashAttention + PagedAttention？"}
:::en
These three techniques optimize orthogonal layers and multiply each other rather than competing:
- **GQA (Model Architecture):** Cuts theoretical KV bytes per token by $G = n_q / n_{\mathrm{kv}}$ before deployment.
- **FlashAttention (Operator Kernel):** Eliminates $O(N^2)$ HBM read/write traffic during long-context prefill and training.
- **PagedAttention (Runtime Allocator):** Eliminates 60%–80% static-reservation fragmentation during concurrent decode and unlocks Copy-on-Write prefix sharing.
:::
:::zh
三项技术作用于完全正交的维度，互不替代而呈乘数叠加：
- **GQA（模型架构层）：** 训练/部署前即将每 token 的理论 KV 字节数压缩 $G = n_q / n_{\mathrm{kv}}$ 倍；
- **FlashAttention（算子内核层）：** 在长上下文 Prefill 与训练期消除 $O(N^2)$ HBM 读写与显存峰值；
- **PagedAttention（运行时显存管理层）：** 在动态多并发 Decode 期消除预分配碎片并支持多请求前缀共享，把剩余 HBM 真正转化为有效批大小 $B$。
:::
::::

::::intuition{titleEn="OS Virtual Memory & Restaurant Kitchen Analogies" titleZh="直觉类比：用「操作系统虚拟内存」与「餐厅后厨」串联推理系统"}
:::en
- **Prefill vs. Decode = Prep vs. A-la-Carte:** Prefill chops an entire crate of vegetables in one burst (compute-bound, sets TTFT); Decode walks back to the cold room for the whole spice rack to cook one dish per ticket (HBM bandwidth-bound, sets TPOT).
- **PagedAttention = GPU Virtual Memory:** Just as an OS never demands a single contiguous 16 GB RAM slab per process and instead maps 4 KB pages via page tables, PagedAttention brings identical page-table indirection to GPU KV-Cache pools.
:::
:::zh
- **Prefill vs. Decode 像后厨备菜与零点上菜：** Prefill 是开餐前一次性切好一整箱蔬菜（算力拉满，决定首字延迟 TTFT）；Decode 是每来一张零散加菜小票就跑冷库搬全套调料只炒一盘菜（显存带宽受限，决定单字延迟 TPOT）。
- **PagedAttention 就是 GPU 版的 OS 虚拟内存分页：** 操作系统从不要求每个进程占满一整块连续 16 GB 物理内存，而是按 4 KB 页表动态映射物理页框；PagedAttention 把完全相同的页表哲学搬进了 KV-Cache 显存池。
:::
::::

::::concept{id="inf-roofline-hardware-basics" titleEn="GPU Memory Hierarchy & Roofline Hardware Model" titleZh="GPU 显存层级与屋顶线硬件性能模型" priority="background" importance="24" relations="relates:inf-prefill-decode" src="dao2022:sec2" reason="补充 GPU SRAM/HBM 带宽层级与屋顶线算术强度拐点的硬件背景常识"}
:::en
- **Two-tier GPU memory:** High-bandwidth off-chip HBM provides tens of GB capacity (~2–3.35 TB/s on H100), whereas on-chip SRAM holds only tens of MB at **>10× higher bandwidth** (~19 TB/s).
- **Roofline ridge point:** A kernel's achievable throughput is bounded by $\min(\text{Peak FLOP/s},\; \text{Arithmetic Intensity} \times \text{HBM Bandwidth})$; the hardware ==ridge point::屋顶线算力带宽拐点== occurs at $\text{AI}^* = \text{Peak FLOP/s} / \text{HBM BW}$ (~295 FLOPs/Byte on H100 FP16).
- **Background utility:** Knowing this hardware constant quickly explains why small-batch Decode ($AI \approx 1$) stalls on HBM while Prefill ($AI \gg 300$) saturates Tensor Cores.
:::
:::zh
- **GPU 两级存储鸿沟：** 片外 HBM 容量高达数十 GB（H100 带宽约 3.35 TB/s），而片上 SRAM 容量仅数十 MB 但带宽高出 **一个数量级以上**（约 19 TB/s）。
- **屋顶线拐点（Ridge Point）：** 任意核函数的实际吞吐受限于 $\min(\text{峰值算力},\; \text{算术强度} \times \text{HBM 带宽})$，硬件 ==屋顶线拐点::屋顶线算力带宽拐点== 位于 $\text{AI}^* = \text{Peak FLOP/s} / \text{HBM BW}$（H100 FP16 下约 295 FLOPs/Byte）。
- **背景参考价值：** 掌握该硬件常数可直觉判断小批 Decode（$\text{AI} \approx 1$）必然卡显存带宽，而长提示 Prefill（$\text{AI} \gg 300$）必然打满 Tensor Core。
:::
::::
