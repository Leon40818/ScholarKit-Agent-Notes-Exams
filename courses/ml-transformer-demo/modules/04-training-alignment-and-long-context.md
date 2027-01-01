---
id: mod-04-training-alignment
order: 4
week: 4
estimatedMinutes: 55
title:
  en: "Modern LLM Architecture, Distributed Training & Alignment"
  zh: "现代大模型架构演进、分布式训练显存与后训练对齐"
summary:
  en: "Completes the full LLM lifecycle by examining Pre-LN/RMSNorm stability, SwiGLU and sparse MoE FFN design, YaRN long-context RoPE scaling, mixed-precision BF16 & ZeRO Stage 1–3 optimizer sharding, RLHF vs. DPO alignment, and evaluation benchmark hygiene."
  zh: "贯通大模型全生命周期最后一环：深入剖析 Pre-LN/RMSNorm 训练稳定性、SwiGLU 与稀疏 MoE 前馈架构、YaRN/Ring Attention 长上下文外推、BF16 与 ZeRO 1–3 阶显存精算、RLHF vs. DPO 偏好对齐以及评测基准陷阱。"
objectives:
  - "Contrast Pre-LN + RMSNorm against original Post-LN LayerNorm in terms of residual gradient flow and kernel latency."
  - "Analyze SwiGLU parameter dimensions and sparse Mixture-of-Experts (MoE) top-k routing versus load-balancing auxiliary losses."
  - "Explain why naive linear RoPE interpolation blurs local positions and how YaRN frequency-band scaling plus Ring Attention unlock 128K+ context windows."
  - "Calculate exact training memory for BF16 + FP32 AdamW states (16 bytes/parameter baseline) and derive per-GPU savings across ZeRO Stages 1, 2, and 3."
  - "Compare RLHF (PPO) against Direct Preference Optimization (DPO) in stability, memory footprint, and implicit reward formulation."
prerequisites:
  - mod-01-attention
  - mod-02-llm-inference
sources:
  - id: zhang2019
    label: "Zhang & Sennrich (2019) · RMSNorm"
  - id: shazeer2020
    label: "Shazeer (2020) · SwiGLU & Sparse MoE"
  - id: peng2023
    label: "Peng et al. (2023) · YaRN Long-Context RoPE"
  - id: rajbhandari2020
    label: "Rajbhandari et al. (2020) · ZeRO Memory Sharding"
  - id: rafailov2023
    label: "Rafailov et al. (2023) · Direct Preference Optimization (DPO)"
  - id: hendrycks2021
    label: "Hendrycks et al. (2021) · LLM Evaluation & Benchmarks"
---

## 1. Normalization Stability, SwiGLU & Sparse MoE · 归一化稳定性、SwiGLU 与稀疏混合专家

::::bilingual
:::en
While the original 2017 Transformer laid the foundation with Post-LN LayerNorm and ReLU MLPs, every modern frontier LLM (Llama 3, DeepSeek, Qwen, Mistral) adopts **Pre-LN RMSNorm** and **SwiGLU** (often scaled horizontally via **Sparse Mixture-of-Experts**) to stabilize multi-hundred-layer optimization and decouple parameter capacity from per-token FLOPs.
:::
:::zh
尽管 2017 年原始 Transformer 确立了 Post-LN LayerNorm 与 ReLU 前馈层，但当代几乎全部前沿大模型（Llama 3、DeepSeek、Qwen、Mistral）均已全面转向 **Pre-LN RMSNorm** 与 **SwiGLU**（并常以 **稀疏混合专家 MoE** 横向扩容），以保障百层网络梯度稳定并将参数容量与单 token 算力解耦。
:::
::::

```mermaid caption="现代大模型训练到对齐的全链路架构演进"
graph LR
  X["Token Embeddings"] --> N1["Pre-LN RMSNorm"]
  N1 --> ATTN["GQA + YaRN RoPE + FlashAttn"]
  ATTN --> ADD1["Residual Highway (+)"]
  X --> ADD1
  ADD1 --> N2["Pre-LN RMSNorm"]
  N2 --> MOE["SwiGLU / Top-k Sparse MoE"]
  MOE --> ADD2["Residual Highway (+)"]
  ADD1 --> ADD2
  ADD2 --> ZERO["BF16 + ZeRO Stage 1-3 Pretraining"]
  ZERO --> DPO["Post-Training: SFT -> DPO / RLHF"]
```

::::concept{id="trn-rmsnorm-preln" titleEn="Pre-LN vs. Post-LN & RMSNorm Training Stability" titleZh="Pre-LN 与 Post-LN 及 RMSNorm 训练稳定性" priority="core" importance="88" prereqs="attn-scaled-dot,attn-multi-head" relations="extends:attn-multi-head,contrasts:attn-scaled-dot" src="zhang2019:sec3" reason="现代百层 Transformer 摆脱严格 warmup 依赖与梯度爆炸的核心架构改进"}
:::en
- **Residual highway (Pre-LN):** Placing normalization **inside** the sub-layer branch ($x_{\ell+1} = x_\ell + F(\text{Norm}(x_\ell))$) preserves an uninterrupted ==identity residual path::Pre-LN 梯度直通机制== from loss back to layer 1, preventing early gradient explosion without fragile warmup tuning (unlike Post-LN where $\text{Norm}(x_\ell + F(x_\ell))$ attenuates residual gradients).
- **:term[RMSNorm]{id="rmsnorm"} simplification:** Removes the mean-subtraction step of LayerNorm and normalizes solely by root-mean-square magnitude: $$\text{RMSNorm}(x) = \frac{x}{\sqrt{\frac{1}{d}\sum_{i=1}^d x_i^2 + \epsilon}} \odot \gamma$$
- **Systems speedup:** Eliminating mean re-centering saves one reduction pass over activations, trimming normalization kernel time by ==10%–40%::RMSNorm 核函数耗时收益== with identical convergence quality.
:::
:::zh
- **残差直通高速路（Pre-LN）：** 将归一化前置到子层分支内部（$x_{\ell+1} = x_\ell + F(\text{Norm}(x_\ell))$），为主干保留一条无阻断的 ==恒等残差梯度通道::Pre-LN 梯度直通机制==，显著降低深层网络训练发散风险（而 Post-LN 在残差相加之后归一化，极易在早期引发梯度爆炸或依赖极长 warmup）。
- **:term[RMSNorm]{id="rmsnorm"} 简化公式：** 省去 LayerNorm 的减均值中心化步骤，仅按均方根幅度缩放：$$\text{RMSNorm}(x) = \frac{x}{\sqrt{\frac{1}{d}\sum_{i=1}^d x_i^2 + \epsilon}} \odot \gamma$$
- **系统性能红利：** 去掉均值归约后减少一次显存统计同步，将归一化算子耗时压低 ==10%–40%::RMSNorm 核函数耗时收益==，且收敛精度与标准 LayerNorm 持平。
:::
::::

::::concept{id="trn-swiglu-moe" titleEn="SwiGLU FFN & Sparse Mixture-of-Experts (MoE) Routing" titleZh="SwiGLU 前馈层与稀疏混合专家（MoE）路由" priority="core" importance="91" prereqs="attn-multi-head,attn-complexity" relations="extends:attn-multi-head,relates:srv-moe-expert-parallelism" src="shazeer2020:sec2" reason="现代大模型标配前馈层与十倍级参数扩容不增单 token 算力的核心机制"}
:::en
- **:term[SwiGLU]{id="swiglu-moe"} gated FFN:** Replaces 2-matrix ReLU MLPs with three projections $\text{SwiGLU}(x) = (\text{SiLU}(x W_{\text{gate}}) \odot x W_{\text{up}}) W_{\text{down}}$. To keep total parameter count equal to a standard $4 d_{\text{model}}$ FFN ($8 d^2$ params), the hidden width is scaled to ==$\frac{8}{3} d_{\text{model}}$::SwiGLU 参数守恒隐层宽度==.
- **Sparse MoE decoupling:** Replaces one dense FFN with $E$ parallel experts and a lightweight router $G(x) = \text{TopK}(\text{softmax}(x W_g), k)$; each token executes only ==$k \ll E$ active experts::稀疏激活核心优势== (e.g., $k=2$ of $E=64$), decoupling total knowledge capacity from per-token FLOPs.
- **Routing collapse defense:** Without regularization, routers collapse onto 1–2 popular experts; training adds an ==auxiliary load-balancing loss::防止路由塌缩机制== (or auxiliary-loss-free bias balancing) so token traffic stays evenly distributed across experts.
:::
:::zh
- **:term[SwiGLU]{id="swiglu-moe"} 门控前馈层：** 用三矩阵门控结构 $\text{SwiGLU}(x) = (\text{SiLU}(x W_{\text{gate}}) \odot x W_{\text{up}}) W_{\text{down}}$ 替代经典两矩阵 ReLU MLP。为与标准 $4 d_{\text{model}}$ 前馈层保持总参数量守恒（均为 $8 d^2$），中间隐藏维度通常缩放为 ==$\frac{8}{3} d_{\text{model}}$::SwiGLU 参数守恒隐层宽度==。
- **稀疏 MoE 算力容量解耦：** 用 $E$ 个并行专家网络与轻量路由器 $G(x) = \text{TopK}(\text{softmax}(x W_g), k)$ 取代单个稠密 FFN，每个 token 仅激活 ==$k \ll E$ 个专家::稀疏激活核心优势==（如 64 选 2），实现「总参数暴涨数倍而单 token FLOPs 恒定」。
- **路由塌缩防线：** 若无约束，路由器极易把绝大部分 token 涌向少数热门专家；训练期须引入 ==辅助负载均衡损失（Auxiliary Load-Balancing Loss）::防止路由塌缩机制==（或无损偏置动态均衡）防止专家闲置与显存爆卡。
:::
::::

## 2. Long-Context Extension & Distributed Training Memory · 长上下文外推与分布式训练显存精算

::::bilingual
:::en
Extending a 4K-pretrained Transformer to 128K+ context windows requires fixing out-of-distribution RoPE rotation angles while distributing activations across multiple GPUs. Simultaneously, pretraining 7B–70B models exposes a brutal optimizer-state memory wall that **BF16 mixed precision** and **ZeRO Stage 1–3 sharding** are explicitly engineered to dismantle.
:::
:::zh
将 4K 预训练窗口扩展至 128K+ 长上下文，既需化解 RoPE 旋转角分布外漂移，又需把超长序列激活分散到多卡协同计算；而训练 7B–70B 参数模型时，真正撑爆显存的往往不是权重本身而是优化器状态，这正是 **BF16 混合精度** 与 **ZeRO 1–3 阶分片** 的用武之地。
:::
::::

::::concept{id="trn-long-context-yarn" titleEn="Long-Context RoPE Extrapolation: YaRN & Ring Attention" titleZh="长上下文 RoPE 外推：YaRN 与 Ring Attention" priority="important" importance="83" prereqs="attn-positional,inf-flash-attention" relations="extends:attn-positional,implements:inf-flash-attention" src="peng2023:sec3" reason="长文档与代码库场景突破预训练窗口限制的高频考点，衔接 RoPE 与 FlashAttention"}
:::en
- **Why naive linear Position Interpolation (PI) degrades:** Uniformly dividing every RoPE frequency by scale factor $s = L'/L$ compresses high-frequency dimensions too aggressively, blurring ==fine-grained local token order::线性插值核心缺陷==.
- **:term[YaRN (NTK-by-parts)]{id="yarn-rope"}:** Partitions RoPE dimensions by wavelength—leaving **high-frequency** local dimensions unscaled, smoothly interpolating **low-frequency** global dimensions, and applying an attention logit temperature factor $\sqrt{1/t} \approx 0.1\ln(s)+1$ to preserve softmax entropy.
- **Ring Attention (Sequence Parallelism):** Splits a 1M-token sequence across $P$ GPUs arranged in a logical ring, overlapping FlashAttention block computation with asynchronous ==peer-to-peer K/V block passing::Ring Attention 通信隐藏机制== so communication hides behind compute.
:::
:::zh
- **线性位置插值（PI）的弊端：** 将所有 RoPE 频率统一除以缩放因子 $s = L'/L$ 会过度压缩高频维度，导致模型分辨相邻词序的 ==局部精细位置分辨力受损::线性插值核心缺陷==。
- **:term[YaRN 分频段外推]{id="yarn-rope"}：** 按波长将 RoPE 维度分带处理——**高频局部维不缩放**以保近邻精度，**低频全局维做平滑插值**以延展上下文跨度，并配套施加注意力温度修正 $\sqrt{1/t} \approx 0.1\ln(s)+1$ 稳住长序列 softmax 熵值。
- **Ring Attention 序列并行：** 将百万 token 长序列切分到组成逻辑环的 $P$ 张 GPU 上，在每卡执行本地 FlashAttention 块计算的同时，异步进行 ==环形点对点 K/V 块传递::Ring Attention 通信隐藏机制==，使跨卡通信延迟被计算完全掩盖。
:::
::::

::::concept{id="trn-bf16-zero-memory" titleEn="Mixed-Precision BF16 & ZeRO Stage 1–3 Optimizer Memory" titleZh="混合精度 BF16 与 ZeRO Stage 1–3 优化器显存核算" priority="important" importance="86" prereqs="inf-kv-cache,inf-prefill-decode" relations="contrasts:inf-kv-cache,relates:srv-kv-quantization" src="rajbhandari2020:sec3" reason="必考训练显存 16Ψ 核算公式与 ZeRO 三阶段切分对比，直接对应工程集群规划"}
:::en
- **BF16 vs. FP16 dynamic range:** BFloat16 preserves FP32's full ==8-bit exponent::BF16 防溢出关键== (vs. FP16's 5-bit exponent), eliminating dynamic loss scaling and gradient underflow/overflow at the cost of a smaller 7-bit mantissa.
- **16$\Psi$ AdamW mixed-precision baseline:** For a model with $\Psi$ parameters, storing BF16 weights ($2\Psi$), BF16 gradients ($2\Psi$), plus FP32 master weights ($4\Psi$) and FP32 Adam momentum/variance ($4\Psi + 4\Psi$) requires ==$16\Psi$ bytes::标准混合精度训练静态显存== before activations (e.g., $7\text{B} \times 16 = 112\text{ GB}$).
- **:term[ZeRO Stage 1 / 2 / 3]{id="zero-optimizer"} sharding across $N_d$ GPUs:**
  - **Stage 1 ($P_{os}$):** Shards $12\Psi$ FP32 optimizer+master states $\Rightarrow 4\Psi + \frac{12\Psi}{N_d}$ (same comm volume as DDP).
  - **Stage 2 ($P_{os+g}$):** Also shards $2\Psi$ gradients $\Rightarrow 2\Psi + \frac{14\Psi}{N_d}$ (same comm volume as DDP).
  - **Stage 3 ($P_{os+g+p}$):** Shards parameters too $\Rightarrow \frac{16\Psi}{N_d}$ linearly, at the cost of ==$1.5\times$ communication volume::ZeRO-3 通信代价== (extra AllGather before forward/backward).
:::
:::zh
- **BF16 与 FP16 数值边界：** BFloat16 完整保留了 FP32 的 ==8 位指数位::BF16 防溢出关键==（FP16 仅 5 位指数），无需复杂的动态 Loss Scaling 即可杜绝梯度上溢/下溢，仅以较低的 7 位尾数精度换取训练稳定性。
- **16$\Psi$ 混合精度 AdamW 显存基线：** 对 $\Psi$ 参数模型，BF16 权重（$2\Psi$）+ BF16 梯度（$2\Psi$）+ FP32 主权重副本（$4\Psi$）+ FP32 一阶/二阶动量（$4\Psi + 4\Psi$），不含激活即占用 ==$16\Psi$ 字节::标准混合精度训练静态显存==（7B 模型高达 $112\text{ GB}$）。
- **:term[ZeRO Stage 1 / 2 / 3]{id="zero-optimizer"} 跨 $N_d$ 卡切分：**
  - **Stage 1：** 仅切分 $12\Psi$ 优化器与主权重状态 $\Rightarrow 4\Psi + \frac{12\Psi}{N_d}$（通信量与标准 DDP 持平）；
  - **Stage 2：** 再切分 $2\Psi$ 梯度 $\Rightarrow 2\Psi + \frac{14\Psi}{N_d}$（通信量仍与 DDP 持平）；
  - **Stage 3：** 连同参数一起全切分 $\Rightarrow \frac{16\Psi}{N_d}$ 线性压缩，代价是总通信量增至 DDP 的 ==$1.5\times$::ZeRO-3 通信代价==（前/反向前均需 AllGather 参数）。
:::
::::

::::example{titleEn="Worked Sizing: 7B Model Static Training Memory Across DDP vs. ZeRO-1/2/3 on 8×80GB GPUs" titleZh="分步算例：7B 模型在 8×80GB GPU 上 DDP 与 ZeRO-1/2/3 的单卡静态显存对比"}
::::step{label="Step 1 · Standard DDP Baseline" labelZh="第一步 · 标准 DDP 基准核算"}
:::en
With $\Psi = 7 \times 10^9$, total static model+optimizer state is $16\Psi = 112\text{ GB}$ per GPU (ignoring activations). Standard DDP replicates all $112\text{ GB}$ on every GPU — immediately **OOM** on 80 GB H100/A100 cards!
:::
:::zh
取 $\Psi = 7 \times 10^9$，单卡静态状态总量为 $16\Psi = 112\text{ GB}$（尚不含激活）。标准 DDP 在每张卡完整复制 $112\text{ GB}$，在 80 GB 显存卡上立刻 **OOM**！
:::
::::
::::step{label="Step 2 · Apply ZeRO Stage 1, 2, and 3 (N_d = 8)" labelZh="第二步 · 代入 N_d = 8 计算 ZeRO 各阶段单卡占用"}
:::en
- **ZeRO-1:** $4\Psi + \frac{12\Psi}{8} = 5.5\Psi = \mathbf{38.5\text{ GB}}$ (fits on 80 GB with ~41 GB left for activations).
- **ZeRO-2:** $2\Psi + \frac{14\Psi}{8} = 3.75\Psi = \mathbf{26.25\text{ GB}}$ (zero extra communication vs. DDP — sweet spot for 8-GPU nodes!).
- **ZeRO-3:** $\frac{16\Psi}{8} = 2\Psi = \mathbf{14.0\text{ GB}}$ (maximum activation headroom at $1.5\times$ communication).
:::
:::zh
- **ZeRO-1：** $4\Psi + \frac{12\Psi}{8} = 5.5\Psi = \mathbf{38.5\text{ GB}}$（成功装入 80 GB 卡，剩余约 41 GB 给激活值）；
- **ZeRO-2：** $2\Psi + \frac{14\Psi}{8} = 3.75\Psi = \mathbf{26.25\text{ GB}}$（相对 DDP 通信量零增加，是单机 8 卡性价比最高的甜点区）；
- **ZeRO-3：** $\frac{16\Psi}{8} = 2\Psi = \mathbf{14.0\text{ GB}}$（单卡显存压至极限，代价是通信量增至 $1.5\times$）。
:::
::::
::::

## 3. Post-Training Alignment & Evaluation Hygiene · 后训练偏好对齐与评测基准规范

::::bilingual
:::en
Pretraining teaches next-token prediction, not helpfulness or safety. Post-training aligns model behavior via Supervised Fine-Tuning (SFT) followed by preference optimization (**RLHF PPO** or **DPO**), while rigorous evaluation guards against perplexity illusions and benchmark data contamination.
:::
:::zh
预训练只赋予模型续写下一 token 的语言能力，并不天然保证遵循指令与安全边界。后训练阶段通过监督微调（SFT）叠加偏好优化（**RLHF PPO** 或 **DPO**）对齐人类意图；同时严谨的评测体系必须防范困惑度幻觉与测试集数据污染。
:::
::::

::::concept{id="trn-rlhf-dpo-alignment" titleEn="Post-Training Alignment: RLHF (PPO) vs. Direct Preference Optimization" titleZh="后训练对齐：RLHF（PPO）与直接偏好优化（DPO）" priority="important" importance="74" prereqs="attn-causal-mask" relations="extends:attn-causal-mask,contrasts:trn-rmsnorm-preln" src="rafailov2023:sec4" reason="大模型后训练核心对齐范式对比，常考四模型显存代价与隐式奖励闭式推导"}
:::en
- **RLHF (PPO) 4-model complexity:** Classic online RLHF keeps **4 models** in memory simultaneously (Policy $\pi_\theta$, frozen Reference $\pi_{\text{ref}}$, Reward Model $r_\phi$, and Critic/Value model $V_\psi$) and optimizes $\mathbb{E}[r_\phi(x, y)] - \beta\, D_{\mathrm{KL}}(\pi_\theta \| \pi_{\text{ref}})$ via online rollouts.
- **:term[Direct Preference Optimization (DPO)]{id="dpo-alignment"}:** Exploits the closed-form optimal policy mapping $r(x, y) = \beta \log \frac{\pi_\theta(y|x)}{\pi_{\text{ref}}(y|x)} + \beta \log Z(x)$ to cancel the intractable partition function $Z(x)$, turning preference alignment into a single supervised binary cross-entropy loss over chosen/rejected pairs $(y_w, y_l)$: $$\mathcal{L}_{\text{DPO}} = -\mathbb{E}\!\left[\log \sigma\!\left(\beta \log\frac{\pi_\theta(y_w|x)}{\pi_{\text{ref}}(y_w|x)} - \beta \log\frac{\pi_\theta(y_l|x)}{\pi_{\text{ref}}(y_l|x)}\right)\right]$$
- **KL regularization role:** The coefficient ==$\beta$::DPO/RLHF 偏离惩罚系数== anchors $\pi_\theta$ near $\pi_{\text{ref}}$ to prevent **reward hacking** and catastrophic degeneration into repetitive gibberish.
:::
:::zh
- **RLHF（PPO）四模型开销：** 经典在线 RLHF 需同时驻留 **4 个模型**（策略模型 $\pi_\theta$、冻结参考模型 $\pi_{\text{ref}}$、奖励模型 $r_\phi$ 与价值 Critic 模型 $V_\psi$），并通过在线采样最大化 $\mathbb{E}[r_\phi(x, y)] - \beta\, D_{\mathrm{KL}}(\pi_\theta \| \pi_{\text{ref}})$。
- **:term[直接偏好优化（DPO）]{id="dpo-alignment"}：** 利用 KL 约束下的最优策略闭式解 $r(x, y) = \beta \log \frac{\pi_\theta(y|x)}{\pi_{\text{ref}}(y|x)} + \beta \log Z(x)$ 巧妙消去配分函数 $Z(x)$，无需训练独立奖励模型与 Critic，直接对偏好对 $(y_w, y_l)$ 最小化二元交叉熵损失：$$\mathcal{L}_{\text{DPO}} = -\mathbb{E}\!\left[\log \sigma\!\left(\beta \log\frac{\pi_\theta(y_w|x)}{\pi_{\text{ref}}(y_w|x)} - \beta \log\frac{\pi_\theta(y_l|x)}{\pi_{\text{ref}}(y_l|x)}\right)\right]$$
- **KL 约束防线：** 温度系数 ==$\beta$::DPO/RLHF 偏离惩罚系数== 控制策略相对 $\pi_{\text{ref}}$ 的漂移上限，防止模型为了刷高隐式/显式奖励而发生 **奖励黑客（Reward Hacking）** 与语言能力崩塌。
:::
::::

::::compare{titleEn="RLHF (PPO) vs. DPO Post-Training Trade-Offs" titleZh="RLHF（PPO）与 DPO 后训练范式核心权衡对比" concepts="trn-rlhf-dpo-alignment,trn-bf16-zero-memory"}
:::en
| Dimension | RLHF (PPO) | Direct Preference Optimization (DPO) |
| :--- | :--- | :--- |
| [!] **Models in HBM** | **4 models** (Policy, Ref, Reward, Critic) | **2 models** (Policy + frozen Reference only) |
| [!] **Data Regime** | **Online** on-policy rollouts & exploration | **Offline** static preference pairs $(x, y_w, y_l)$ |
| [!] **Training Stability** | Sensitive to advantage scaling & RL variance | High stability (pure supervised gradient) |
| **Failure Mode** | Reward hacking on proxy reward model | Distribution shift when off-policy pairs age |
:::
:::zh
| 对比维度 | RLHF（PPO） | 直接偏好优化（DPO） |
| :--- | :--- | :--- |
| [!] **显存驻留模型数** | **4 个模型**（Policy、Ref、Reward、Critic） | **仅 2 个模型**（Policy + 冻结 Ref） |
| [!] **采样数据范式** | **在线（On-policy）** 实时生成探索 | **离线（Offline）** 静态偏好对 $(x, y_w, y_l)$ |
| [!] **训练稳定性** | 对优势估计与超参敏感、方差大 | 稳定性极高（等价有监督分类梯度） |
| **典型失效风险** | 奖励黑客（钻代理奖励模型漏洞） | 离线偏好数据分布漂移导致泛化偏弱 |
:::
::::

::::concept{id="trn-eval-benchmarks-history" titleEn="LLM Evaluation Benchmarks, Perplexity Pitfalls & Contamination" titleZh="大模型评测基准、困惑度陷阱与数据污染背景" priority="background" importance="25" relations="relates:trn-rlhf-dpo-alignment" src="hendrycks2021:sec2" reason="补充大模型评测口径、词表不可比与基准污染常识，作为扩展阅读背景"}
:::en
- **Tokenizer-bound perplexity:** Perplexity $\text{PPL} = \exp(-\frac{1}{N}\sum \log p(x_t|x_{<t}))$ depends directly on the tokenizer's subword granularity; comparing raw PPL across models with ==different vocabularies::困惑度横向对比前提== is mathematically invalid without normalizing to bits-per-byte (BPB).
- **Benchmark contamination:** Accidentally including public test suites (MMLU, GSM8K, HumanEval) inside web-scale pretraining corpora inflates leaderboard scores via memorization rather than reasoning.
- **Background scope:** Important hygiene when reading papers and model cards, though secondary to architectural and systems derivations in exams.
:::
:::zh
- **困惑度的词表依赖陷阱：** 困惑度 $\text{PPL} = \exp(-\frac{1}{N}\sum \log p(x_t|x_{<t}))$ 直接受分词器粒度影响；对使用 ==不同词表（Tokenizer）::困惑度横向对比前提== 的模型直接比拼原始 PPL 毫无意义，必须换算为每字节比特数（Bits-per-Byte, BPB）。
- **基准测试集污染（Contamination）：** 若海量网页预训练语料无意混入公开考题（MMLU、GSM8K、HumanEval），榜单高分可能仅反映死记硬背而非真实泛化推理。
- **背景定位：** 阅读模型技术报告时的必备评测常识，但在课程核心系统考试中属于低权重背景了解项。
:::
::::

::::pitfall{titleEn="Two High-Yield Week 4 Traps: SwiGLU Dimension & ZeRO-2 vs. ZeRO-3 Communication" titleZh="易错警示：SwiGLU 参数维度与 ZeRO-2/3 通信开销误判"}
:::en
1. **Using $4 d_{\text{model}}$ for SwiGLU:** Because SwiGLU introduces **3** linear matrices ($W_{\text{gate}}, W_{\text{up}}, W_{\text{down}}$) instead of 2, keeping $d_{\text{ff}} = 4 d_{\text{model}}$ inflates FFN parameters by **1.5×** ($12 d^2$ vs. $8 d^2$). Always scale $d_{\text{ff}} = \frac{8}{3} d_{\text{model}}$ for parameter parity.
2. **Assuming ZeRO-2 Adds Communication Overhead:** Both ZeRO-1 and ZeRO-2 maintain the **exact same $2\Psi$ total communication volume** as standard DDP (replacing AllReduce with ReduceScatter + AllGather); only **ZeRO-3** adds an extra $1\Psi$ AllGather ($1.5\times$ total communication).
:::
:::zh
1. **忘记缩放 SwiGLU 中间层宽度：** SwiGLU 含 3 个投影矩阵而非 2 个，若仍沿用 $d_{\text{ff}} = 4 d_{\text{model}}$ 会让前馈参数暴涨 **1.5 倍**（$12 d^2$ vs. $8 d^2$）；参数守恒必须设为 $\frac{8}{3} d_{\text{model}}$。
2. **误以为 ZeRO-2 会增加集群通信量：** ZeRO-1 与 ZeRO-2 仅把标准 DDP 的 AllReduce 拆成 ReduceScatter + AllGather，**总通信量仍严格等于 $2\Psi$**；真正带来 $1.5\times$ 额外通信代价的是切分了模型参数的 **ZeRO-3**。
:::
::::
