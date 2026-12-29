---
id: mod-02-concurrency
order: 2
week: 2
estimatedMinutes: 40
title:
  en: "Concurrency Control, Serializability & MVCC"
  zh: "并发控制、冲突可串行化与多版本隔离"
summary:
  en: "Formalizing concurrent schedule correctness via precedence graphs, locking protocols (Strict 2PL), and snapshot isolation (MVCC)."
  zh: "系统掌握并发异常分类、基于前驱图的冲突可串行化判定、严格两阶段锁（Strict 2PL）以及多版本快照隔离（MVCC）与写偏斜异常。"
objectives:
  - "Classify dirty read, non-repeatable read, phantom read, and write skew anomalies."
  - "Construct a precedence graph for an interleaved schedule and determine conflict serializability."
  - "Contrast Strict 2PL (pessimistic locking) against MVCC Snapshot Isolation (optimistic multi-versioning)."
prerequisites:
  - mod-01-transactions
sources:
  - id: lec02
    label: "Week 2 Slides (p.1–34)"
  - id: ddia
    label: "DDIA Ch. 7 · Weak Isolation Levels"
---

## 1. Concurrency Anomalies · 并发读写异常分类

::::bilingual
:::en
Running transactions one-by-one guarantees isolation but wastes multi-core CPUs and stalls on I/O. Interleaving operations boosts throughput yet introduces subtle anomalies unless controlled.
:::
:::zh
逐个串行执行事务虽能天然保证隔离性，却会浪费多核 CPU 并在磁盘 I/O 时陷入停顿。交错并发执行可以大幅提升吞吐量，但若缺乏严格控制，就会引发多种隐蔽的读写异常。
:::
::::

::::concept{id="isolation-anomalies" titleEn="Read & Write Isolation Anomalies" titleZh="隔离级别并发异常" priority="core" prereqs="tx-definition" src="lec02:p5-10" reason="SQL 标准隔离级别与锁粒度设计的直接考题来源"}
:::en
- **Dirty Read (WR conflict):** $T_2$ reads a value written by uncommitted $T_1$; if $T_1$ aborts, $T_2$ acted on ==non-existent state::核心危害==.
- **Non-Repeatable Read (RW conflict):** $T_1$ reads $X$ twice and observes two different values because $T_2$ ==updated and committed $X$::触发条件== in between.
- **Phantom Read:** $T_1$ re-executes a range predicate (`WHERE dept='CS'`) and sees newly ==inserted or deleted rows::幻读本质== matching the predicate.
- **Write Skew:** Two transactions read overlapping rows from a shared snapshot, then update ==disjoint rows::写偏斜特征== in a way that violates a cross-row invariant.
:::
:::zh
- **脏读（Dirty Read · WR 冲突）：** $T_2$ 读取了未提交事务 $T_1$ 写入的值；一旦 $T_1$ 回滚，$T_2$ 便基于==从未生效的虚假状态::核心危害==做出决策。
- **不可重复读（Non-Repeatable Read · RW 冲突）：** $T_1$ 对同一行 $X$ 两次读取结果不同，原因是期间 $T_2$ ==修改并提交了 $X$::触发条件==。
- **幻读（Phantom Read）：** $T_1$ 两次执行相同范围查询（如 `WHERE dept='CS'`），结果集行数因并发==插入或删除了满足谓词的新行::幻读本质==而变化。
- **写偏斜（Write Skew）：** 两个事务读取同一快照中的重叠集合，随后各自更新==互不相交的不同行::写偏斜特征==，共同破坏跨行业务不变量。
:::
::::

## 2. Conflict Serializability & Precedence Graphs · 冲突可串行化与前驱图

::::bilingual
:::en
Two operations in an interleaved schedule $S$ **conflict** if and only if all three conditions hold:
1. They belong to **different** transactions ($T_i \neq T_j$),
2. They access the **same** data item ($X$), and
3. **At least one** of them is a write ($W$).
:::
:::zh
在交错调度 $S$ 中，两个操作构成 **冲突（conflict）** 当且仅当同时满足以下三个条件：
1. 它们属于**不同**的事务（$T_i \neq T_j$）；
2. 它们访问**同一个**数据项（$X$）；
3. 其中**至少有一个**是写操作（$W$）。
:::
::::

::::concept{id="conflict-serializability" titleEn="Conflict Serializability & Precedence Graph Test" titleZh="冲突可串行化与前驱图判据" priority="core" prereqs="isolation-anomalies" src="lec02:p14-19" reason="笔试高频必考作图与调度判定核心定理"}
:::en
- **Conflict Equivalence:** Schedules $S_1$ and $S_2$ are conflict-equivalent iff they contain the same operations and order every pair of ==conflicting operations::等价要件== identically.
- **Conflict Serializability Theorem:** A schedule $S$ is conflict-serializable **if and only if** its :term[precedence graph]{id="precedence-graph"} $G(S) = (V, E)$ is ==acyclic (a DAG)::充要条件==.
- **Equivalent Serial Order:** Any ==topological sort::等价串行顺序== of $G(S)$ yields a valid equivalent serial schedule.
:::
:::zh
- **冲突等价（Conflict Equivalence）：** 调度 $S_1$ 与 $S_2$ 冲突等价，当且仅当两者包含相同操作集合，且每一对==冲突操作::等价要件==的先后顺序完全一致。
- **冲突可串行化定理：** 调度 $S$ 是冲突可串行化的**当且仅当**其 :term[前驱图（Precedence Graph）]{id="precedence-graph"} $G(S)=(V,E)$ ==无环（为 DAG）::充要条件==。
- **等价串行序列：** 对无环前驱图 $G(S)$ 任意执行一次==拓扑排序（topological sort）::等价串行顺序==，即得一个合法等价串行顺序。
:::
::::

::::example{title="Precedence Graph Cycle Check · 调度前驱图判环例题" kind="worked" fade="true" concepts="conflict-serializability"}
:::en
Given schedule $S$: $R_1(A),\; W_2(A),\; R_2(B),\; W_1(B)$. Is $S$ conflict-serializable?

1. **List all conflicting pairs on item $A$:** $R_1(A)$ precedes $W_2(A)$ (RW conflict) $\implies$ add directed edge $T_1 \to T_2$.
2. **List all conflicting pairs on item $B$:** $R_2(B)$ precedes $W_1(B)$ (RW conflict) $\implies$ add directed edge $T_2 \to T_1$.
3. **Inspect graph for cycles:** Edges $T_1 \to T_2$ and $T_2 \to T_1$ form a cycle $T_1 \leftrightarrow T_2$.
4. **Conclusion:** Because $G(S)$ contains a cycle, $S$ is **NOT conflict-serializable**.
:::
:::zh
给定调度 $S$：$R_1(A),\; W_2(A),\; R_2(B),\; W_1(B)$。试判断调度 $S$ 是否冲突可串行化？

1. **列出数据项 $A$ 上的冲突操作对：** $R_1(A)$ 先于 $W_2(A)$（RW 冲突）$\implies$ 添加有向边 $T_1 \to T_2$。
2. **列出数据项 $B$ 上的冲突操作对：** $R_2(B)$ 先于 $W_1(B)$（RW 冲突）$\implies$ 添加有向边 $T_2 \to T_1$。
3. **检查前驱图是否存在环：** 有向边 $T_1 \to T_2$ 与 $T_2 \to T_1$ 形成有向环 $T_1 \leftrightarrow T_2$。
4. **结论：** 由于前驱图 $G(S)$ 包含环路，调度 $S$ **不是冲突可串行化的**。
:::
::::

## 3. Strict 2PL vs. MVCC Snapshot Isolation · 严格两阶段锁与多版本快照隔离

::::concept{id="two-phase-locking" titleEn="Two-Phase Locking (2PL) & Strict 2PL" titleZh="两阶段锁与严格两阶段锁" priority="core" prereqs="conflict-serializability" src="lec02:p22-26" reason="悲观并发控制基石，必考基本 2PL 与 Strict 2PL 区别"}
:::en
- **Basic 2PL:** Every transaction executes in two phases—(1) **Growing phase** (acquire locks, release none) and (2) **Shrinking phase** (release locks, acquire none). Guarantees ==conflict serializability::基本保证==, but still permits ==cascading aborts::遗留缺陷== and deadlocks.
- **Strict 2PL:** Extends Basic 2PL by holding all ==exclusive (X) locks::严格约束== until the transaction commits or aborts, eliminating cascading aborts and :term[dirty reads]{id="dirty-read"}.
:::
:::zh
- **基本两阶段锁（Basic 2PL）：** 事务严格分为（1）**增长阶段**（只加锁不放锁）与（2）**收缩阶段**（只放锁不加锁）。可保证==冲突可串行化::基本保证==，但仍可能发生==级联回滚（cascading aborts）::遗留缺陷==和死锁。
- **严格两阶段锁（Strict 2PL）：** 要求全部==排他锁（X 锁）::严格约束==一直持有到事务提交或中止才释放，从而杜绝级联回滚与 :term[脏读]{id="dirty-read"}。
:::
::::

::::concept{id="mvcc-snapshot" titleEn="MVCC & Snapshot Isolation" titleZh="多版本并发控制与快照隔离" priority="important" prereqs="isolation-anomalies,two-phase-locking" src="lec02:p28-33" reason="PostgreSQL / MySQL InnoDB 生产默认引擎核心机制，重点辨析写偏斜"}
:::en
- **Core Idea:** Each write creates a new timestamped physical version rather than overwriting in place; readers read the latest committed version with $\text{ts} \le \text{snapshot\_ts}$, so ==readers never block writers and writers never block readers::核心优势==.
- **Conflict Rule (First-Committer-Wins):** If two concurrent transactions update the **same** row, the second committer aborts.
- **Limitation:** Standard Snapshot Isolation prevents dirty/non-repeatable reads and lost updates, yet remains vulnerable to ==write skew::核心盲区== because updates target disjoint rows.
:::
:::zh
- **核心思想：** 每次写入生成带时间戳的新物理版本而非原地覆盖；只读事务按 $\text{ts} \le \text{snapshot\_ts}$ 读取最近已提交快照，实现==读不阻塞写、写不阻塞读::核心优势==。
- **写写冲突规则（先提交者胜）：** 两个并发事务修改**同一行**时，后提交者触发冲突中止回滚。
- **隔离盲区：** 标准快照隔离可防止脏读、不可重复读与丢失更新，但仍可能出现==写偏斜（write skew）::核心盲区==（因双方修改的是不同行）。
:::
::::

```mermaid caption="Strict 2PL 与 MVCC 快照隔离的并发执行路径差异"
graph TD
  REQ[Concurrent Read + Write on Row X] --> CHOICE{Concurrency Strategy}
  CHOICE -->|Strict 2PL| LOCK[Acquire S/X Lock]
  LOCK --> BLOCK[Reader blocks Writer / Writer blocks Reader]
  BLOCK --> SER[Conflict Serializable + Deadlock Possible]
  CHOICE -->|MVCC Snapshot| VER[Read Version ts <= snap_ts]
  VER --> NOBLOCK[Zero Read-Write Blocking]
  NOBLOCK --> SKEW[Prevents Dirty Read · Watch out for Write Skew]
```

::::compare{title="Strict 2PL vs. MVCC Snapshot Isolation · 悲观锁与多版本快照全面对比" concepts="two-phase-locking,mvcc-snapshot"}
:::en
| Comparison Dimension | Strict 2PL | MVCC Snapshot Isolation |
| :--- | :--- | :--- |
| [!] **Read-Write Blocking** | Readers & writers **block each other** via S/X locks | **Readers never block writers** (non-blocking snapshots) |
| [!] **Serializability** | Always **conflict-serializable** (without phantoms if predicate/gap locked) | **Not fully serializable** — allows **Write Skew** (unless upgraded to SSI) |
| **Deadlocks** | Possible; needs wait-for graph detection or timeout | Much rarer (only write-write lock waits on same row) |
| **Storage Overhead** | Minimal (single in-place row version) | Extra version chains; requires **GC / VACUUM** |
:::
:::zh
| 对比维度 | 严格两阶段锁（Strict 2PL） | 多版本快照隔离（MVCC Snapshot Isolation） |
| :--- | :--- | :--- |
| [!] **读写阻塞特性** | 读与写通过 S/X 锁**相互阻塞** | **读不阻塞写、写不阻塞读**（无阻塞快照读） |
| [!] **可串行化保证** | 始终保证**冲突可串行化**（配合谓词锁/间隙锁可防幻读） | **非完全可串行化**——允许**写偏斜（Write Skew）**（除非升级为 SSI） |
| **死锁风险** | 可能发生；需等待图（wait-for graph）检测或超时中止 | 罕见得多（仅限同行写写锁等待） |
| **存储开销** | 极低（单版本原地更新） | 需维护多版本链并依赖 **GC / VACUUM** 垃圾回收 |
:::
::::

::::intuition{title="Intuition: Why Snapshot Isolation Misses On-Call Doctor Write Skew · 直觉类比：为什么快照隔离挡不住「值班医生写偏斜」？"}
:::en
Suppose a hospital enforces the invariant *"at least 1 doctor must remain on call,"* and both Alice and Bob are currently on duty. Both open the leave portal simultaneously, each reading a snapshot showing 2 doctors on call ($\ge 2$). Alice updates *her own row* to off-duty, while Bob updates *his own row* to off-duty. Because their writes modify **disjoint rows**, Snapshot Isolation's First-Committer-Wins check detects no write-write conflict—both commits succeed and the ward is left unstaffed! That is classic **Write Skew**.
:::
:::zh
假设医院规定「至少留 1 名医生值班」，目前 Alice 和 Bob 都在岗。两人同时打开请假页面，快照都显示“当前有 2 人值班”（满足 $\ge 2$），于是 Alice 把自己改为休假，Bob 也把自己改为休假。因为他们改的是**各自那一行（互不相交）**，快照隔离的“同行写写冲突检查”完全不报警，结果两人全请假成功——病房空了！这就是经典的 **Write Skew（写偏斜）**。
:::
::::
