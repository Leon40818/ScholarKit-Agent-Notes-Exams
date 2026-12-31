---
id: mod-01-kv-adrs
order: 1
week: 1
estimatedMinutes: 20
title:
  en: "KV-Cache Memory Pool ADRs & Latency Postmortems"
  zh: "KV 显存池架构决策演进与尾延迟事故复盘"
summary:
  en: "How our serving cluster migrated from static contiguous KV slabs (superseded) to paged FP8 blocks and established Byte-0 prefix-cache hygiene after a P99 latency incident."
  zh: "记录推理集群如何从静态连续 KV 预分配池（已废止）演进至 PagedAttention + FP8 块池，并复盘一次 Byte-0 缓存击穿与长提示词阻塞事故的根因治理。"
objectives:
  - "Trace superseded architecture decisions via typed `supersedes` relations and automatic outdated-decision banners."
  - "Review structured `:::adr` and `:::postmortem` engineering records inside a non-course `kbType: adr` workspace."
prerequisites: []
sources:
  - id: ops2026
    label: "Inference Platform Engineering Log · 2026 Q3–Q4"
---

## 1. KV-Cache Allocator Evolution · KV 显存分配架构演进

::::concept{id="adr-001-static-kv-slab" titleEn="ADR-001: Static Contiguous KV Slab Reservation (Legacy)" titleZh="ADR-001：静态连续 KV 显存预留池（旧方案）" priority="background" importance="48" src="ops2026:adr-001" reason="早期基线方案，已被 ADR-002 Paged FP8 Block Pool 正式取代"}
:::en
- **Legacy policy:** Allocated one contiguous FP16 buffer sized to $S_{\max} = 8192$ tokens upon request arrival using :term[static KV slabs]{id="kv-slab"}.
- **Observed failure mode:** Average actual response length was $720$ tokens, leaving **74% of reserved GPU HBM idle** due to internal fragmentation and capping cluster batch size at $B = 8$.
:::
:::zh
- **旧版策略：** 请求到达时按最大上下文 $S_{\max} = 8192$ 一次性预留连续 FP16 显存块（:term[静态连续 KV 预分配池]{id="kv-slab"}）。
- **线上失效特征：** 实际平均生成长度仅 $720$ tokens，内部碎片导致 **74% 已分配 HBM 闲置**，单卡并发被锁死在 $B = 8$。
:::
::::

::::concept{id="adr-002-paged-fp8-pool" titleEn="ADR-002: PagedAttention + FP8 KV Block Pool" titleZh="ADR-002：PagedAttention 分页 + FP8 KV 块池" priority="core" importance="94" prereqs="adr-001-static-kv-slab" relations="supersedes:adr-001-static-kv-slab" src="ops2026:adr-002" reason="正式替代 ADR-001 的生产标准显存池架构"}
:::en
- **Superseding decision:** Replaces static slabs with 16-token non-contiguous physical KV blocks managed via per-request block tables and **FP8 (E4M3)** storage with per-channel Key scaling.
- **Measured impact:** Effective concurrency climbed from $B = 8$ to **$B = 52$** ($6.5\times$ gain) with $< 0.08$ perplexity delta on 32K legal benchmarks.
:::
:::zh
- **替代决策：** 以 16-token 非连续物理块表 + **FP8（E4M3）**（Key 按通道缩放）全面替代静态连续预分配池。
- **线上实测收益：** 有效并发批大小从 $B = 8$ 跃升至 **$B = 52$**（$6.5\times$ 提升），32K 评测集困惑度漂移低于 $0.08$。
:::
::::

::::adr{titleEn="ADR-002 · Adopt Paged FP8 KV Block Pool" titleZh="ADR-002 · 采用分页 FP8 KV 块池" status="accepted" date="2026-10-12"}
:::en
- **Context:** Peak traffic saturated GPU HBM at 31% Tensor Core utilization under ADR-001 static slabs.
- **Decision:** Standardize all production Llama/Qwen serving pools on 16-token PagedAttention blocks with FP8 KV-Cache and Copy-on-Write system prefix sharing.
- **Consequences:** Immediate $6.5\times$ batch capacity increase; requires Hopper/Ada FP8 kernel support and automated nightly perplexity drift checks.
:::
:::zh
- **背景：** 在 ADR-001 静态分配下，高峰流量在算力仅用 31% 时即触发 HBM OOM。
- **决策：** 全部线上 Llama/Qwen 推理节点统一采用 16-token PagedAttention 分页块 + FP8 KV-Cache + 写时复制系统前缀共享。
- **影响与约束：** 批容量立即提升 $6.5\times$；依赖 Hopper/Ada 架构 FP8 算子支持并纳入每日自动困惑度回归门禁。
:::
::::

## 2. Prefix Cache & Tail-Latency Incident · 前缀缓存击穿与尾延迟复盘

::::concept{id="adr-003-prefix-pinning" titleEn="ADR-003: Byte-0 Prefix Invariance & Chunked Prefill SLO Guard" titleZh="ADR-003：Byte-0 前缀不变性与分块预填充 SLO 守卫" priority="core" importance="90" prereqs="adr-002-paged-fp8-pool" relations="implements:adr-002-paged-fp8-pool" src="ops2026:adr-003" reason="固化线上零缓存击穿与 P99 TPOT 守卫红线"}
:::en
- **:term[Byte-0 invariance]{id="byte0-invariance"}:** Prompt templates must freeze system instructions, JSON tool schemas, and few-shot exemplars at Byte 0; dynamic timestamps and trace IDs are strictly appended to the final user turn.
- **Chunked prefill budget:** Cap per-iteration prefill chunks at `max_num_batched_tokens = 1024` so 24K RAG prompts never starve co-scheduled decode batches.
:::
:::zh
- **:term[Byte-0 前缀不变性]{id="byte0-invariance"}：** 提示词模板须将静态系统指令、工具 Schema 与少样本示例锁死在 Byte 0；动态时间戳与追踪 ID 必须置于最后一条用户消息尾部。
- **分块预填充预算：** 将单次迭代预填充预算锁在 `max_num_batched_tokens = 1024`，杜绝 24K RAG 长文拖垮并发解码批次。
:::
::::

::::postmortem{titleEn="INC-2026-1104 · 0% Prefix Cache Hit & 190ms P99 TPOT Spike" titleZh="INC-2026-1104 · 前缀缓存命中率归零与 P99 TPOT 飙升复盘" status="resolved" date="2026-11-04"}
:::en
- **Trigger:** Release `v2.14` prepended `[Server Time: 2026-11-04T09:14:22Z]` ahead of the 4K-token system prompt while simultaneously raising max prompt length to 24K without chunking.
- **Root Cause:** Leading dynamic bytes invalidated RadixAttention block-0 hashes on 100% of requests, triggering full 24K prefills that stalled co-located decode iterations for ~170 ms.
- **Remediation:** Enforced CI prompt-prefix linter (verifying Byte-0 determinism) and enabled Chunked Prefill (`1024` token cap); prefix hit rate recovered to **87%** and P99 TPOT dropped back to **21 ms**.
:::
:::zh
- **事故触发：** `v2.14` 发布在 4K 系统提示词前注入了 `[Server Time: ...]`，同时将最大输入放宽至 24K 却未启用分块预填充。
- **根因定位：** 头部动态字符令 100% 请求的 RadixAttention 第 0 块哈希失效，引发全量 24K 预填充反复阻塞同卡解码迭代约 170 ms。
- **根治措施：** 接入 CI 提示词 Byte-0 确定性门禁并开启 Chunked Prefill（`1024` 上限）；前缀命中率恢复至 **87%**，P99 TPOT 回落至 **21 ms**。
:::
::::
