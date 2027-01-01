---
id: mod-03-serving-frontier
order: 3
week: 3
estimatedMinutes: 45
title:
  en: "Frontier Serving: Continuous Batching, Speculative Decoding & Quantization"
  zh: "前沿推理引擎：连续批处理、投机解码与低精度量化"
summary:
  en: "Scaling real-world LLM throughput and tail latency via iteration-level scheduling, chunked prefill, lossless speculative decoding, FP8/INT8 KV-Cache quantization, radix prefix caching, and Prefill-Decode disaggregation."
  zh: "面向生产级吞吐与尾延迟治理，系统掌握迭代级连续批处理、分块预填充、无损投机解码、FP8/INT8 KV 量化、基数树前缀缓存与 PD 分离调度架构。"
objectives:
  - "Contrast static request-level batching against continuous iteration-level batching and explain how chunked prefill mitigates decode stalls."
  - "Derive the expected accepted token yield and lossless rejection-sampling invariant of Speculative Decoding."
  - "Quantify combined HBM savings when stacking GQA with FP8/INT8 KV-Cache quantization and evaluate quantization accuracy boundaries."
  - "Explain when RadixAttention prefix caching and Prefill-Decode disaggregation outperform monolithic serving replicas."
prerequisites:
  - mod-02-llm-inference
sources:
  - id: yu2022
    label: "Yu et al. (2022) · Orca Continuous Batching (OSDI 2022)"
  - id: leviathan2023
    label: "Leviathan et al. (2023) · Fast Inference via Speculative Decoding (ICML 2023)"
  - id: zhong2024
    label: "Zhong et al. (2024) · DistServe PD Disaggregation (OSDI 2024)"
---

## 1. Continuous Batching & Chunked Prefill · 连续批处理与分块预填充

::::bilingual
:::en
Even with PagedAttention freeing HBM capacity, traditional **static (request-level) batching** leaves GPUs under-utilized because all requests in a batch must wait for the single longest sequence to emit `<EOS>` before any slot is recycled. Modern serving engines (Orca, vLLM, SGLang) switch scheduling granularity from whole requests down to **single decode iterations**.
:::
:::zh
即便 PagedAttention 释放了显存容量，传统的 **静态（请求级）批处理** 仍会导致 GPU 大量空转——同一批次内提前结束的短请求必须原地干等最长序列输出 `<EOS>` 才能释放槽位。现代推理引擎（Orca、vLLM、SGLang）将调度粒度从整条请求细化至 **单步解码迭代（Iteration Level）**。
:::
::::

::::concept{id="srv-continuous-batching" titleEn="Continuous Batching & Chunked Prefill" titleZh="连续批处理与分块预填充" priority="core" importance="91" prereqs="inf-prefill-decode,inf-paged-attention" relations="extends:inf-prefill-decode,implements:inf-paged-attention" src="yu2022:sec3" reason="线上推理吞吐提升数倍且治理 P99 尾延迟的关键调度底座"}
:::en
- **:term[Iteration-level scheduling]{id="continuous-batching"}:** At every single decode step, the scheduler evicts finished sequences immediately and inserts waiting prompts into freed slots, eliminating static-batch ==bubble padding waste::静态批处理的核心浪费==.
- **Prefill-decode interference:** Admitting a single long 16K-token prompt directly into an active decode batch monopolizes GPU compute for hundreds of milliseconds, causing a sharp ==TPOT latency spike::长提示词插队后果== for every co-scheduled user.
- **Chunked prefill:** Splits long prompts into fixed token chunks (e.g., 512 tokens) piggybacked alongside active decode tokens inside one fused batch, smoothing TPOT while keeping Tensor Cores near the ==roofline compute ceiling::分块预填充的算力收益==.
:::
:::zh
- **:term[迭代级连续批处理]{id="continuous-batching"}：** 在每一次解码迭代边界即刻清退已完成序列并填入排队新请求，彻底消除静态批处理等待最长序列的 ==尾部气泡填充浪费（bubble padding）::静态批处理的核心浪费==。
- **预填充阻塞干扰：** 若把一条 16K 长提示词整段插入正在解码的批次，会独占数百毫秒 GPU 算力，导致同批其他用户的 ==单字延迟（TPOT）剧烈毛刺飙升::长提示词插队后果==。
- **分块预填充（Chunked Prefill）：** 将长提示词切分为固定预算块（如 512 tokens）与正在进行的 Decode token 混合拼批执行，既平滑 TPOT 尾延迟，又借预填充算力把 Tensor Core 推近 ==屋顶线算力上限::分块预填充的算力收益==。
:::
::::

```python {6-14} showLineNumbers
# Diff conceptual contrast: Static Batching (-) vs. Continuous Iteration-Level Batching (+)
def scheduler_step(running_batch, waiting_queue, max_tokens_budget=2048):
    # - Static: block until ALL sequences in running_batch hit EOS (severe idle bubbles)
    # + Continuous: evict finished sequences immediately after EVERY single step
    active = [req for req in running_batch if not req.finished]

    # + Chunked Prefill: fill remaining token budget without stalling active decodes
    used_tokens = len(active)  # 1 decode token per active request
    while waiting_queue and used_tokens < max_tokens_budget:
        nxt = waiting_queue[0]
        chunk = min(nxt.remaining_prefill_tokens, max_tokens_budget - used_tokens)
        nxt.schedule_prefill_chunk(chunk)
        used_tokens += chunk
        if nxt.remaining_prefill_tokens == 0:
            active.append(waiting_queue.popleft())
    return active
```

## 2. Lossless Speculative Decoding · 无损投机解码

::::bilingual
:::en
During small-batch interactive serving, decode steps remain deeply memory-bandwidth-bound: Tensor Cores execute only a tiny fraction of peak FLOPs while waiting on HBM weight reads. **Speculative Decoding** turns those idle FLOPs into latency reduction by verifying $\gamma$ draft tokens in **one parallel target-model forward pass**—without changing the target output distribution by even a single bit.
:::
:::zh
在低并发交互场景下，解码阶段深度受限于 HBM 显存带宽，GPU Tensor Core 在搬运模型权重的间隙大量闲置。**投机解码（Speculative Decoding）** 巧妙地把这些闲置算力转化为延迟缩减：仅用 **1 次目标模型并行前向传播** 批量验证 $\gamma$ 个草稿 token，且在数学上严格保持目标输出分布零偏移。
:::
::::

![Speculative Decoding Draft-Verify Pipeline](../assets/speculative-decoding-pipeline.svg)

::::concept{id="srv-speculative-decoding" titleEn="Speculative Decoding & Lossless Rejection Sampling" titleZh="投机解码与无损拒绝采样" priority="core" importance="89" prereqs="attn-causal-mask,inf-prefill-decode" relations="contrasts:inf-prefill-decode,relates:inf-kv-cache" src="leviathan2023:sec2" reason="突破单请求自回归串行瓶颈的代表性算法，高频考察无损分布证明与大 Batch 失效边界"}
:::en
- **Draft-then-verify loop:** A lightweight draft model $M_q$ proposes $\gamma$ candidate tokens autoregressively; the target model $M_p$ evaluates all $\gamma + 1$ positions in **==one parallel forward pass::目标模型单步开销==**, reading target HBM weights only once.
- **Exact distribution invariance:** Each draft token $d_i$ is accepted with probability $\min\!\left(1, \frac{p(d_i)}{q(d_i)}\right)$; on the first rejection, a replacement token is drawn from the residual distribution ==$\text{norm}(\max(0, p - q))$::拒绝后的残差重采样分布==, guaranteeing the final output matches $M_p$ **mathematically identically**.
- **Expected token yield:** With per-token acceptance rate $\alpha$, one target pass produces $\mathbb{E}[\#\text{tokens}] =$ ==$\frac{1 - \alpha^{\gamma + 1}}{1 - \alpha}$::单次验证期望产出公式== tokens (at least $1$ token even if all $\gamma$ drafts are rejected!).
:::
:::zh
- **草稿-并行验证循环：** 轻量草稿模型 $M_q$ 先快速串行提出 $\gamma$ 个候选 token，随后目标大模型 $M_p$ 在 **==单次并行前向传播::目标模型单步开销==** 中同步评估全部 $\gamma + 1$ 个位置，仅从 HBM 读取一次完整目标权重。
- **分布严格无损不变量：** 每个草稿 token $d_i$ 以概率 $\min\!\left(1, \frac{p(d_i)}{q(d_i)}\right)$ 被接受；在首次拒绝处从残差分布 ==$\text{norm}(\max(0, p - q))$::拒绝后的残差重采样分布== 重采样一个修正 token，严格保证最终输出分布与 $M_p$ **数学完全一致**。
- **单步期望产出：** 设单步平均接受率为 $\alpha$，一次目标模型验证期望产出 $\mathbb{E}[\#\text{tokens}] =$ ==$\frac{1 - \alpha^{\gamma + 1}}{1 - \alpha}$::单次验证期望产出公式== 个 token（即使全部 $\gamma$ 个草稿均被拒，也能保底产出 $1$ 个正确 token）。
:::
::::

::::proof{titleEn="Why Modified Rejection Sampling Preserves Target Distribution p(x) Exactly" titleZh="修正拒绝采样为何严格保持目标分布 p(x) 无损"}
:::en
Consider any vocabulary token $x$. The probability that $x$ is emitted equals the sum of two disjoint events:
1. **Direct Acceptance:** $x$ is proposed by $q(x)$ and accepted with probability $\min(1, p(x)/q(x))$, contributing $q(x)\min(1, p(x)/q(x)) = \min(p(x), q(x))$.
2. **Rejection + Residual Resampling:** Total rejection probability is $\beta = 1 - \sum_{y} \min(p(y), q(y)) = \sum_{y} \max(0, p(y) - q(y))$. Drawing from $\text{norm}(\max(0, p - q))$ then outputs $x$ with probability $\beta \cdot \frac{\max(0, p(x) - q(x))}{\beta} = \max(0, p(x) - q(x))$.
3. **Exact Identity:** Adding both cases gives $\min(p(x), q(x)) + \max(0, p(x) - q(x)) = p(x)$ for every $x$.
:::
:::zh
对词表中任意 token $x$，最终输出 $x$ 由两个互斥事件组成：
1. **直接接受概率：** 由草稿模型采样出 $x$ 且被接受，概率为 $q(x)\min(1, p(x)/q(x)) = \min(p(x), q(x))$。
2. **拒绝后残差重采样概率：** 总拒绝概率为 $\beta = 1 - \sum_y \min(p(y), q(y)) = \sum_y \max(0, p(y) - q(y))$；拒绝后从 $\text{norm}(\max(0, p - q))$ 采样出 $x$ 的贡献为 $\beta \cdot \frac{\max(0, p(x) - q(x))}{\beta} = \max(0, p(x) - q(x))$。
3. **精确恒等：** 两项相加恒等于 $\min(p(x), q(x)) + \max(0, p(x) - q(x)) = p(x)$，对任意 $x$ 零偏差。
:::
::::

::::example{titleEn="Worked Speedup Trace: Speculative Decoding Wall-Clock Gain" titleZh="投机解码实测加速比手算追踪" kind="worked" fade="true" concepts="srv-speculative-decoding,inf-prefill-decode"}
:::en
Suppose a 70B target model takes $T_p = 30\text{ ms}$ per step, a 1B draft model takes $T_q = 2.5\text{ ms}$ per step ($c = T_q / T_p = 1/12$), draft length is $\gamma = 4$, and average acceptance rate is $\alpha = 0.80$.

1. **Expected Tokens per Cycle:** Compute $\mathbb{E}[\#\text{tokens}] = \frac{1 - 0.8^5}{1 - 0.8} = \frac{1 - 0.32768}{0.2} = \mathbf{3.36\text{ tokens}}$.
2. **Total Wall-Clock Time per Cycle:** $\gamma$ serial draft steps plus $1$ parallel target verification step take $4 \times 2.5 + 30 = \mathbf{40.0\text{ ms}}$ (in the memory-bandwidth-bound regime, verifying 5 tokens costs $\approx T_p$).
3. **Effective TPOT:** Divide cycle latency by expected tokens: $40.0 / 3.36 \approx \mathbf{11.9\text{ ms/token}}$.
4. **Net Speedup:** Compare against baseline $30\text{ ms/token}$: $30.0 / 11.9 \approx \mathbf{2.52\times}$ faster with **zero accuracy loss**.
:::
:::zh
设 70B 目标模型单步耗时 $T_p = 30\text{ ms}$，1B 草稿模型单步耗时 $T_q = 2.5\text{ ms}$（开销比 $c = 1/12$），草稿长度 $\gamma = 4$，平均接受率 $\alpha = 0.80$。

1. **单周期期望产出 Token 数：** 计算 $\mathbb{E}[\#\text{tokens}] = \frac{1 - 0.8^5}{1 - 0.8} = \frac{1 - 0.32768}{0.2} = \mathbf{3.36\text{ tokens}}$。
2. **单周期总墙钟耗时：** $\gamma$ 次草稿串行步加上 $1$ 次目标并行验证共耗时 $4 \times 2.5 + 30 = \mathbf{40.0\text{ ms}}$（显存带宽受限区并行验 5 个 token 耗时近似等于 $T_p$）。
3. **等效单字延迟（TPOT）：** 用周期耗时除以期望产出：$40.0 / 3.36 \approx \mathbf{11.9\text{ ms/token}}$。
4. **净加速比：** 对比基线 $30\text{ ms/token}$，实现 $30.0 / 11.9 \approx \mathbf{2.52\times}$ 提速且 **精度严格无损**。
:::
::::

## 3. KV Quantization, Prefix Caching & PD Disaggregation · 量化、前缀缓存与 PD 分离

::::concept{id="srv-kv-quantization" titleEn="Weight & FP8/INT8 KV-Cache Quantization" titleZh="权重量化与 FP8/INT8 KV-Cache 压缩" priority="important" importance="84" prereqs="inf-kv-cache,inf-mha-mqa-gqa" relations="extends:inf-mha-mqa-gqa,relates:inf-paged-attention" src="kwon2023:sec4" reason="在 GQA 基础上再叠加 2x–4x 显存与带宽压缩的生产必备手段"}
:::en
- **W4A16 weight-only quantization:** Compresses model weights from FP16 to 4-bit integers (e.g., AWQ/GPTQ) while dequantizing on the fly in registers—cutting Decode HBM weight reads by ==$4\times$::W4A16 权重带宽收益== at low batch size.
- **:term[FP8 / INT8 KV-Cache]{id="kv-quantization"}:** Drops precision factor $b$ in the KV-Cache formula from $2\text{ B}$ (FP16) to ==$1\text{ B}$ (FP8/INT8)::单字节精度系数==, doubling maximum concurrency $B_{\max}$ and halving KV HBM reads directly on top of GQA.
- **Outlier sensitivity:** Key tensors exhibit persistent channel-wise outliers, so **per-channel K / per-token V** quantization preserves long-context perplexity far better than naive per-tensor scaling.
:::
:::zh
- **W4A16 权重量化：** 将模型权重从 FP16 压缩至 4-bit（如 AWQ/GPTQ）并在寄存器中实时反量化，在低并发 Decode 下将权重 HBM 读取量直降 ==$4\times$::W4A16 权重带宽收益==。
- **:term[FP8 / INT8 KV-Cache]{id="kv-quantization"}：** 直接将 KV 显存公式中的字节宽度 $b$ 从 $2\text{ B}$（FP16）压降至 ==$1\text{ B}$（FP8/INT8）::单字节精度系数==，在 GQA 之上再次将最大并发批大小 $B_{\max}$ 翻倍、KV 访存减半。
- **离群值敏感边界：** Key 张量往往存在显著的通道级离群值，因此采用 **Key 按通道（per-channel）+ Value 按 token（per-token）** 缩放，远比粗放的全张量量化更能保住长上下文精度。
:::
::::

::::concept{id="srv-prefix-caching" titleEn="RadixAttention & Automatic Prefix Caching" titleZh="基数树注意力与自动前缀缓存" priority="important" importance="48" prereqs="inf-paged-attention,attn-causal-mask" relations="extends:inf-paged-attention" src="kwon2023:sec4" reason="多轮对话、Agent 工具循环与长系统提示词场景下大幅压低 TTFT 的核心机制"}
:::en
- **Prefix reuse invariant:** Because causal attention ensures prefix tokens $[x_1, \dots, x_k]$ never depend on later tokens, any request sharing that exact prefix can directly reuse its immutable physical KV blocks via ==content-addressed hashing or a Radix Tree::前缀匹配索引结构==.
- **LRU eviction pool:** Instead of freeing KV blocks immediately when a chat turn ends, :term[RadixAttention]{id="prefix-caching"} retains leaf blocks in an LRU cache so subsequent multi-turn user messages skip almost the entire Prefill stage.
- **Cache-busting pitfall:** Injecting dynamic timestamps or random IDs at **byte 0** of a system prompt invalidates the entire prefix hash chain, dropping cache hit rate to ==$0\%$::前缀失效后果==.
:::
:::zh
- **前缀复用不变量：** 由因果注意力可知前缀 $[x_1, \dots, x_k]$ 的 KV 状态绝不受后文影响，任意共享相同前缀的请求均可通过 ==内容寻址哈希或基数树（Radix Tree）::前缀匹配索引结构== 直接复用只读物理 KV 块。
- **LRU 块缓存池：** 单轮对话结束后并不立刻销毁 KV 块，而是由 :term[RadixAttention]{id="prefix-caching"} 留在显存 LRU 池中，多轮追问到来时可直接跳过绝大部分 Prefill 计算。
- **破坏缓存陷阱：** 若在系统提示词**最开头（Byte 0）**插入动态时间戳或随机请求 ID，将导致整条前缀哈希链断裂，缓存命中率瞬间跌至 ==$0\%$::前缀失效后果==。
:::
::::

::::concept{id="srv-disaggregated-serving" titleEn="Prefill-Decode Disaggregation (DistServe)" titleZh="PD 分离推理架构（Prefill-Decode Disaggregation）" priority="background" importance="42" prereqs="inf-prefill-decode,srv-continuous-batching" relations="extends:srv-continuous-batching,contrasts:srv-prefix-caching" src="zhong2024:sec3" reason="超大规模集群中彻底消除 TTFT 与 TPOT 相互干扰的下一代服务架构"}
:::en
- **Why colocation fails at scale:** Prefill needs high compute parallelism (low TP, compute-dense GPUs) to meet **TTFT** SLOs, whereas Decode needs high aggregate HBM capacity and bandwidth to meet **TPOT** SLOs.
- **:term[Physical disaggregation]{id="pd-disaggregation"}:** Splits the cluster into dedicated **Prefill pool** and **Decode pool** connected by high-bandwidth interconnects (NVLink / RDMA), transferring the computed KV-Cache once after prefill finishes.
- **Bottleneck trade-off:** Completely eliminates prefill-induced decode stalls, provided network KV-transfer latency stays smaller than the saved queuing/interference delay.
:::
:::zh
- **混布架构的固有矛盾：** Prefill 追求高算力吞吐以守住 **TTFT** SLO，而 Decode 追求大 HBM 容量与高带宽以守住 **TPOT** SLO，二者在同一张卡上必然互相抢占。
- **:term[物理 PD 分离]{id="pd-disaggregation"}：** 将集群拆分为专职 **Prefill 实例池** 与 **Decode 实例池**，预填充完成后经由 NVLink / RDMA 高速互联一次性将 KV-Cache 移交至解码节点。
- **工程权衡边界：** 彻底杜绝长提示词阻塞解码尾延迟，但前提是跨节点 KV 传输耗时须远低于混布排队与干扰开销。
:::
::::

::::concept{id="srv-moe-expert-parallelism" titleEn="MoE Expert Parallelism & All-to-All Serving Bottlenecks" titleZh="MoE 专家并行与 All-to-All 推理通信瓶颈" priority="important" importance="76" prereqs="inf-prefill-decode,srv-disaggregated-serving" relations="extends:srv-disaggregated-serving,relates:trn-swiglu-moe" src="shazeer2020:sec3" reason="稀疏大模型在线部署核心系统考点，涉及专家负载均衡与跨卡通信延迟"}
:::en
- **Expert Parallelism (EP):** Shards the $E$ feed-forward experts of a sparse Mixture-of-Experts layer across GPUs so each device stores $E / \text{EP}$ experts, dispatching tokens via ==All-to-All collective communication::跨卡专家令牌路由原语== and gathering results back.
- **Decode batch amplification:** Because each token only activates top-$k$ experts (e.g. $k=2$ out of $E=64$), small-batch Decode leaves most experts starved with tiny GEMVs; combining **Data Parallelism for Attention + Expert Parallelism for FFN** pools tokens across replicas to raise expert arithmetic intensity.
- **Straggler & load-imbalance risk:** Skewed router distributions cause one hot GPU to process $3\times$–$5\times$ more tokens than peers, turning **All-to-All synchronization** into the dominant TPOT tail-latency bottleneck unless mitigated by capacity factors or redundant hot-expert placement.
:::
:::zh
- **专家并行（EP）：** 将稀疏混合专家层的 $E$ 个前馈专家切分到多张 GPU 上（每卡存 $E / \text{EP}$ 个），推理时经由 ==All-to-All 集合通信::跨卡专家令牌路由原语== 把每个 token 路由到目标专家卡，算完再发回原卡。
- **Decode 批聚合收益：** 每个 token 仅激活 top-$k$ 个专家（如 64 选 2），小并发 Decode 下单个专家收到的 token 极少；生产系统常将 **注意力层数据并行（DP）+ 专家层专家并行（EP）** 组合，把多副本 token 汇聚后再送入专家提升算术强度。
- **热点专家与长尾风险：** 路由偏斜会使个别热点专家卡负载暴增 $3\times$–$5\times$，导致全集群在 **All-to-All 同步栅栏**处等待最慢卡，必须依赖负载均衡损失或推理期热点专家冗余副本来守住 TPOT。
:::
::::

```mermaid caption="生产级大模型推理引擎端到端调度与 PD 分离数据流"
graph LR
  U["Incoming Prompts"] --> RT["Prefix-Aware Router"]
  RT -->|Prefix Cache Hit| D1["Decode Pool (PagedAttention + FP8 KV)"]
  RT -->|Prefix Cache Miss| P1["Prefill Pool (FlashAttention + Chunked Prefill)"]
  P1 -->|RDMA / NVLink KV Transfer| D1
  D1 --> SD["Optional Speculative Verify (Low-B Interactive)"]
  SD --> OUT["Streamed Output Tokens"]
```

::::compare{titleEn="Serving Optimization Techniques Across Hardware Regimes" titleZh="四大推理优化技术的瓶颈定位与权衡对比" concepts="srv-continuous-batching,srv-speculative-decoding,srv-kv-quantization,srv-disaggregated-serving"}
:::en
| Dimension | Continuous Batching | Speculative Decoding | FP8 KV Quantization | PD Disaggregation |
| :--- | :--- | :--- | :--- | :--- |
| [!] **Primary Target** | Eliminate static-batch bubbles | Slash single-stream **TPOT** | Cut KV HBM footprint $2\times$ | Decouple **TTFT** & **TPOT** SLOs |
| [!] **Best Batch Regime** | High concurrency ($B \gg 1$) | **Low/Medium $B$ (bandwidth-bound)** | Long context & large $B$ | Large multi-GPU serving clusters |
| [!] **Output Exactness** | Exact ($100\%$ identical) | **Mathematically lossless** | Slight quantization error | Exact ($100\%$ identical) |
| **Main Overhead** | Dynamic slot & chunk scheduler | Draft forward + KV rollback | Scale calibration / dequant | Cross-node KV transfer bandwidth |
:::
:::zh
| 对比维度 | 连续批处理 | 投机解码 | FP8 KV 量化 | PD 分离架构 |
| :--- | :--- | :--- | :--- | :--- |
| [!] **首要优化目标** | 消除静态批次尾部气泡 | 压低单流生成延迟 **TPOT** | KV 显存占用与带宽减半 | 彻底解耦 **TTFT** 与 **TPOT** SLO |
| [!] **最佳并发区间** | 高并发吞吐（$B \gg 1$） | **低/中并发（带宽受限区）** | 长上下文与大并发 $B$ | 大规模多机多卡集群 |
| [!] **输出分布保真度** | 严格一致（$100\%$ 等价） | **数学严格无损** | 轻微量化误差（需控离群值） | 严格一致（$100\%$ 等价） |
| **主要新增开销** | 动态槽位与分块调度器 | 草稿步耗时与拒绝回滚 | 缩放因子校准与反量化 | 跨节点 KV 传输网络带宽 |
:::
::::

::::pitfall{titleEn="Two Subtle Production Pitfalls: High-Batch Speculative Degradation & Byte-0 Cache Busting" titleZh="易错警示：大并发投机解码反减速与 Byte-0 破坏前缀缓存"}
:::en
1. **Speculative Decoding at Saturated Batch Size:** Once batch size $B$ crosses the GPU compute roofline, verifying $\gamma + 1$ draft tokens consumes extra Tensor Core FLOPs that directly increase step latency, shrinking or even reversing speedup.
2. **Dynamic System Prompts Breaking Prefix Cache:** Placing `Current Time: 14:32:07` at the very start of the system prompt changes the first block's hash on every request, nullifying RadixAttention / KV Prefix Cache reuse. Always place static instructions first and dynamic metadata last.
:::
:::zh
1. **大并发下盲目开启投机解码反降速：** 一旦批大小 $B$ 跨过 GPU 算力屋顶线进入算力受限区，并行验证 $\gamma + 1$ 个草稿 token 会直接增加计算耗时，导致加速比骤降甚至负优化。
2. **动态时间戳放在 System Prompt 开头击穿前缀缓存：** 把 `当前时间：14:32:07` 写在提示词 Byte 0 会导致每条请求第 0 块哈希全变，令 RadixAttention 前缀缓存命中率归零——务必把静态指令置顶、动态上下文置尾。
:::
::::

::::note{titleEn="Exam Revision Synthesis Anchor" titleZh="考前速记总览锚点"}
:::en
Switch the topbar reading mode to **Cram** (`速记`) and toggle **Cloze** (`Alt+C`) to drill all 24 atomic concepts across Weeks 1–4 with zero narrative filler, or open the **Knowledge Graph** (`知识图谱`) to inspect both the **Prerequisite DAG** and the **VOSviewer Semantic Bubble Network** across all four clusters.
:::
:::zh
将顶栏切换为 **速记（Cram）** 并开启 **挖空（`Alt+C`）**，即可零铺垫速刷第 1–4 周全部 24 张核心概念卡；或打开 **知识图谱** 在「先修依赖 DAG」与「VOSviewer 语义气泡网络」之间一键切换，俯瞰四大知识簇的依赖脉络与 S–D 五档重要度梯度。
:::
::::
