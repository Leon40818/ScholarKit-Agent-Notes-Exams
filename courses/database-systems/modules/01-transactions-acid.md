---
id: mod-01-transactions
order: 1
week: 1
estimatedMinutes: 35
title:
  en: "Transactions, ACID & Write-Ahead Logging"
  zh: "事务基础、ACID 性质与预写日志"
summary:
  en: "How storage engines turn unreliable crashes and multi-step updates into all-or-nothing durable transactions."
  zh: "解析存储引擎如何通过事务抽象与预写日志（WAL），在进程崩溃与断电风险下保障全有或全无及持久落盘。"
objectives:
  - "Define transaction boundaries and distinguish all four ACID guarantees under concrete failure scenarios."
  - "Explain the buffer-pool Steal / No-Force policy trade-off and why it demands both Undo and Redo logging."
  - "Apply the two Write-Ahead Logging (WAL) rules to judge whether a crash recovery trace preserves Atomicity and Durability."
prerequisites: []
sources:
  - id: lec01
    label: "Week 1 Slides (p.1–28)"
  - id: ddia
    label: "DDIA Ch. 7 · Transactions"
---

## 1. Why Transactions Exist · 为什么需要事务抽象

::::bilingual
:::en
Real-world storage engines keep hot data pages in a volatile RAM buffer pool while writing asynchronously to SSD/HDD. If power fails halfway through a multi-row update—or two clients mutate the same balance simultaneously—raw page writes leave the database permanently corrupted. A **transaction** groups multiple reads and writes into one logical unit of work.
:::
:::zh
真实世界的存储引擎会将热点数据页缓存在易失内存缓冲池（buffer pool）中，并异步刷写至 SSD/HDD。如果在多行更新执行到一半时发生断电，或两个客户端并发修改同一账户余额，裸数据页写入会导致数据库永久损坏。**事务（Transaction）** 将多步读写操作封装为单一逻辑工作单元。
:::
::::

::::concept{id="tx-definition" titleEn="Transaction & Execution Outcomes" titleZh="事务定义与终态" priority="core" src="lec01:p4" reason="整门课一切恢复与并发机制的统一对象边界"}
:::en
- **Transaction ($T$):** A finite sequence of read ($R(X)$) and write ($W(X)$) operations bounded by `BEGIN` and either ==`COMMIT`::成功终态== or ==`ABORT`::回滚终态==.
- **Closed outcomes:** Every transaction must eventually reach exactly one terminal state; an uncommitted transaction active during a crash is treated as ==aborted::崩溃默认态== during recovery.
:::
:::zh
- **事务（Transaction，$T$）：** 由 `BEGIN` 开启、以 ==`COMMIT`（提交）::成功终态== 或 ==`ABORT`（中止）::回滚终态== 结束的有限读写操作序列 $R(X), W(X)$。
- **终态封闭性：** 每个事务最终只能进入唯一终态；系统崩溃时仍处于活跃未提交状态的事务，在故障恢复阶段统一按 ==中止回滚（aborted）::崩溃默认态== 处理。
:::
::::

## 2. ACID Guarantees · ACID 四大保证

::::concept{id="acid-atomicity" titleEn="Atomicity" titleZh="原子性" priority="core" prereqs="tx-definition" src="lec01:p6-8" reason="常与持久性混淆，且直接决定 Undo 日志的设计边界"}
:::en
- **Definition:** A transaction executes ==all of its operations or none==; if it aborts or crashes before `COMMIT`, the engine must leave ==no partial effects::核心约束== observable to other transactions.
- **Primary mechanism:** Enforced by ==undo logging::恢复手段== (or shadow paging) that restores pre-update images (*before-images*).
:::
:::zh
- **定义：** 事务中的全部操作要么==全部生效，要么全部不生效==；若在 `COMMIT` 前中止或宕机，引擎不得留下任何==部分修改痕迹::核心约束==。
- **核心机制：** 依赖 ==撤销日志（undo logging）::恢复手段==（或影子分页）按前像（before-image）恢复旧值。
:::
::::

::::concept{id="acid-durability" titleEn="Durability" titleZh="持久性" priority="core" prereqs="tx-definition" src="lec01:p9" reason="决定提交确认时机与 Redo 日志的强制刷盘策略"}
:::en
- **Definition:** Once the DBMS acknowledges ==`COMMIT`::生效前提== to the client, the transaction's modifications must survive subsequent ==power loss or OS crashes::故障边界==.
- **Necessary condition:** Committed state (or its ==redo log records::持久化载体==) must be flushed to non-volatile stable storage (`fsync`) **before** returning commit success.
:::
:::zh
- **定义：** 一旦数据库向客户端确认 ==`COMMIT`::生效前提== 成功，该事务的修改必须在后续==断电或系统崩溃::故障边界==后依然完整保留。
- **必要条件：** 在向客户端返回提交成功**之前**，必须将已提交数据或其 ==重做日志（redo log）::持久化载体== 通过 `fsync` 强制落盘至非易失存储。
:::
::::

::::compare{title="Atomicity vs. Durability · 原子性与持久性核心辨析" concepts="acid-atomicity,acid-durability"}
:::en
| Comparison Dimension | Atomicity | Durability |
| :--- | :--- | :--- |
| [!] **Failure Timing** | Failure occurs **before** `COMMIT` | Failure occurs **after** `COMMIT` |
| [!] **Core Guarantee** | Zero partial updates remain | Zero committed updates are lost |
| **Log Direction** | Backward pass using **Undo** (before-image) | Forward pass using **Redo** (after-image) |
| **Buffer Policy Trigger** | Required whenever **STEAL** is allowed | Required whenever **NO-FORCE** is used |
:::
:::zh
| 对比维度 | 原子性（Atomicity） | 持久性（Durability） |
| :--- | :--- | :--- |
| [!] **故障发生时机** | 故障发生在 `COMMIT` **之前** | 故障发生在 `COMMIT` **之后** |
| [!] **核心保证目标** | 不残留任何部分修改 | 已提交修改绝不丢失 |
| **日志恢复方向** | 基于前像（before-image）的逆向 **Undo** | 基于后像（after-image）的正向 **Redo** |
| **触发该需求的缓冲池策略** | 允许 **STEAL（窃取未提交脏页）** 时必需 | 采用 **NO-FORCE（提交时不强制刷页）** 时必需 |
:::
::::

::::pitfall{title="Common Pitfall: Atomicity ≠ Concurrency Isolation · 易错警示：原子性不是并发隔离"}
:::en
In operating systems and multithreading, "atomic" typically refers to an *indivisible concurrent operation*. In database **ACID** semantics, however, **Atomicity strictly describes all-or-nothing abortability upon failure or rollback**, whereas preventing visibility interference between concurrent transactions belongs to **Isolation**. Conflating the two in exam short answers is a classic deduction trap.
:::
:::zh
在操作系统与多线程语境中，“atomic” 常指“不可被并发线程打断的原子操作”；但在数据库 **ACID** 语境中，**Atomicity（原子性）只描述故障或回滚时的全有或全无（Abortability）**，而并发事务间的可见性干扰属于 **Isolation（隔离性）**！英文简答题里混用这两个概念会被直接扣分。
:::
::::

## 3. Buffer Pool Policy & Write-Ahead Logging · 缓冲池策略与预写日志

::::bilingual
:::en
To maximize throughput, modern OLTP engines (PostgreSQL, InnoDB, ARIES) adopt **STEAL / NO-FORCE**:
- **STEAL**: The buffer manager *may* evict and write an uncommitted dirty page to disk to free RAM.
- **NO-FORCE**: At `COMMIT`, the engine does *not* force all modified random-access data pages to disk immediately—only sequential log records are flushed.
:::
:::zh
为了最大化吞吐量，现代 OLTP 存储引擎（PostgreSQL、InnoDB、ARIES）普遍采用 **STEAL / NO-FORCE** 缓冲池策略：
- **STEAL（允许窃取）**：缓冲池管理器*可以*在事务尚未提交时，提前淘汰未提交脏页写回磁盘以腾出内存空间。
- **NO-FORCE（不强制刷页）**：在 `COMMIT` 时刻，引擎*不会*同步把全部随机分布的修改数据页刷盘，只需顺序刷写日志记录。
:::
::::

```mermaid caption="STEAL / NO-FORCE 下的缓冲池与 WAL 协同路径"
graph LR
  TX[Active Tx T1] -->|1. Append Undo/Redo| LB[Log Buffer]
  TX -->|2. Mutate Page| BP[RAM Buffer Pool]
  LB -->|3. fsync WAL first| LOG[(Stable WAL Disk)]
  BP -.->|4. Lazy Flush after WAL| DATA[(Data Pages Disk)]
  LOG -->|Crash Recovery| REC[ARIES Redo + Undo]
```

::::concept{id="wal-protocol" titleEn="Write-Ahead Logging (WAL) Protocol" titleZh="预写日志协议（WAL）" priority="core" prereqs="acid-atomicity,acid-durability" src="lec01:p18-22" reason="连接 STEAL/NO-FORCE 性能策略与 ACID 正确性的桥梁"}
:::en
- **Rule 1 (Undo-before-Data / Atomicity):** Before any dirty page is evicted to disk (`STEAL`), all ==undo log records::规则一载体== describing uncommitted updates on that page with $\text{pageLSN} \le \text{flushedLSN}$ must already be on stable storage.
- **Rule 2 (Redo-before-Commit / Durability):** Before a transaction is acknowledged as `COMMIT` (`NO-FORCE`), all of its ==redo log records and commit record::规则二载体== must be flushed to stable storage.
- **Performance insight:** Replaces many random data-page I/Os at commit time with a single ==sequential append::性能本质== to the log file: $$T_{\text{commit}} = \frac{t_{\text{fsync}}}{b} + t_{\text{seq}} \ll k \cdot t_{\text{rand}}$$ where batch size $b$ amortizes `fsync` latency across concurrent commits.
:::
:::zh
- **规则 1（先写撤销日志再刷脏页 · 保原子性）：** 在 `STEAL` 策略将任意脏页换出写盘前，该页上所有未提交修改对应的 ==撤销日志（undo log）::规则一载体==（满足 $\text{pageLSN} \le \text{flushedLSN}$）必须先落盘。
- **规则 2（先写重做日志再确认提交 · 保持久性）：** 在 `NO-FORCE` 策略向客户端确认 `COMMIT` 前，该事务的全部 ==重做日志与提交记录::规则二载体== 必须先落盘。
- **性能本质：** 将提交时刻的大量随机数据页写盘，转化为对日志文件的一次 ==顺序追加写（sequential append）::性能本质==：$$T_{\text{commit}} = \frac{t_{\text{fsync}}}{b} + t_{\text{seq}} \ll k \cdot t_{\text{rand}}$$ 其中批大小 $b$ 将 `fsync` 开销均摊到多个并发提交中。
:::
::::

::::bilingual
:::en
Look at how a minimal WAL guard enforces the LSN invariant (`pageLSN <= flushedLSN`) before flushing any dirty page in storage-engine code:
:::
:::zh
下面这段最小存储引擎守卫代码展示了在落盘任意脏页之前，如何强制检查并满足 `pageLSN <= flushedLSN` 这一 WAL 规则 1 不变量：
:::
::::

```typescript
interface PageHeader {
  pageId: number;
  pageLSN: number; // LSN of the latest log record that modified this page
  dirty: boolean;
}

/**
 * Enforces WAL Rule 1 (STEAL safety): never flush a dirty page
 * whose modifying log records have not yet reached stable disk.
 */
export function flushPageWithWalGuard(
  page: PageHeader,
  flushedLSN: number,
  flushWalUpTo: (targetLsn: number) => void,
  writePageToDisk: (pageId: number) => void,
): void {
  if (!page.dirty) return;
  if (page.pageLSN > flushedLSN) {
    flushWalUpTo(page.pageLSN); // Satisfy pageLSN <= flushedLSN first
  }
  writePageToDisk(page.pageId);
  page.dirty = false;
}
```

::::example{title="Bank Transfer Crash Trace · 银行转账崩溃恢复分步追踪" kind="trace" fade="true" concepts="acid-atomicity,wal-protocol"}
:::en
Assume `Account A = 100`, `Account B = 50`, and a :term[WAL]{id="wal"} engine uses `STEAL / NO-FORCE`. Transaction `T1` transfers `$20` from `A` to `B`.

1. **Log & Mutate A:** Append `<LSN=10, T1, A, old=100, new=80>` to log buffer and update RAM page `A = 80` (`pageLSN = 10`).
2. **Buffer Pressure Triggers STEAL:** Before `T1` updates `B`, RAM is full and evicts page `A`. WAL Rule 1 forces `LSN=10` to disk *first*, then writes `A = 80` to the data file.
3. **Power Loss Before Commit:** System crashes before `T1` writes `B` or commits. On disk right now: `A = 80`, `B = 50` (inconsistent!).
4. **Recovery Pass:** Recovery scans the durable WAL, finds `T1` has no `<COMMIT>` record, and replays `LSN=10`'s undo image to restore `A = 100`. Atomicity holds!
:::
:::zh
假设初始余额为 `Account A = 100`、`Account B = 50`，采用 :term[预写日志（WAL）]{id="wal"} 的存储引擎运行在 `STEAL / NO-FORCE` 策略下。事务 `T1` 执行从 `A` 向 `B` 转账 `$20`。

1. **记录日志并修改 A：** 先向日志缓冲区追加 `<LSN=10, T1, A, old=100, new=80>`，再更新内存页为 `A = 80`（设置 `pageLSN = 10`）。
2. **内存紧张触发 STEAL：** 在 `T1` 尚未更新 `B` 时，内存缓冲池已满并淘汰脏页 `A`。WAL 规则 1 强制先将 `LSN=10` 刷盘，随后再把 `A = 80` 写入数据文件。
3. **提交前突发断电：** 在 `T1` 写入 `B` 或提交之前系统崩溃。此时磁盘上的状态为 `A = 80`、`B = 50`（明显不一致！）。
4. **崩溃恢复回滚：** 恢复流程扫描持久化 WAL，发现 `T1` 没有 `<COMMIT>` 记录，于是重放 `LSN=10` 的撤销前像将 `A` 恢复为 `100`，原子性得以保全！
:::
::::

::::proof{title="Why Sequential WAL Outperforms FORCE Random Flushes · 为什么顺序写 WAL 的吞吐远高于 FORCE 随机刷盘？"}
:::en
Suppose a single transaction modifies $k$ randomly scattered data pages, where random-page write latency is $t_{\text{rand}}$ and sequential log-record append latency is $t_{\text{seq}}$ (with concurrent transactions amortized into a single `fsync` via Group Commit of batch size $b$).
- **FORCE commit latency:** $T_{\text{force}} \approx k \cdot t_{\text{rand}}$
- **NO-FORCE + Group Commit (batch size $b$) amortized commit latency:**
$$
T_{\text{wal}} \approx \frac{t_{\text{fsync}} + b \cdot t_{\text{seq}}}{b} = \frac{t_{\text{fsync}}}{b} + t_{\text{seq}} \ll k \cdot t_{\text{rand}}
$$
As concurrent batch size $b$ grows, the per-transaction durability overhead is amortized down toward a single sequential append.
:::
:::zh
设单事务修改 $k$ 个随机分布的数据页，HDD/SSD 随机写延迟为 $t_{\text{rand}}$，顺序追加写单条日志延迟为 $t_{\text{seq}}$（且多个并发事务可经 Group Commit 合并为一次 `fsync`）。
- **FORCE 策略提交延迟：** $T_{\text{force}} \approx k \cdot t_{\text{rand}}$
- **NO-FORCE + Group Commit（批大小 $b$）均摊提交延迟：**
$$
T_{\text{wal}} \approx \frac{t_{\text{fsync}} + b \cdot t_{\text{seq}}}{b} = \frac{t_{\text{fsync}}}{b} + t_{\text{seq}} \ll k \cdot t_{\text{rand}}
$$
当并发批大小 $b$ 增大时，单事务的持久化开销被显著摊薄。
:::
::::
