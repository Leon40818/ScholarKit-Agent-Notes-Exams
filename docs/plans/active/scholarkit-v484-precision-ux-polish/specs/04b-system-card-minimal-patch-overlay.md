# Spec 04b · 系统闪卡最短编辑路径补丁（Squashed Minimal Edit Patch Overlay）与逻辑删除技术规范

> **设计目标**：在不修改课件编译产物（只读源）的前提下，让系统内置闪卡与个人自建闪卡一样原生支持编辑与删除；同时彻底避免 append-only 操作日志导致的**存储量激增**与**多步重放渲染变慢**，始终以原始基线为基准实时压扁为**单步最短编辑脚本（Minimal Edit Script）**。

---

## 1. 核心算法原则：State-Diff Squashing（状态对比压扁，永不累加历史步骤）

假设课件原始系统卡某字段内容为 `base = "ABCDEF"`：
1. **第 1 次编辑**：将 `CD` 改为 `BB` → 最终文本 `"ABBBEF"`  
   `diff("ABCDEF", "ABBBEF")` → `[ { o: 2, d: 2, i: "BB", x: "CD" } ]`
2. **第 2 次编辑**：将其中的一个 `B` 还原为 `C` → 最终文本 `"ABCBEF"`  
   **绝不**在旧补丁后追加第二步操作，而是重新拿当前最终文本与原始基线求最短编辑脚本：  
   `diff("ABCDEF", "ABCBEF")` → **`[ { o: 3, d: 1, i: "B", x: "D" } ]`**（仅存 1 条操作：`offset=3` 删 1 字符 `"D"` 插 `"B"`！）
3. **第 3 次编辑**：若用户把 `B` 改回 `D` → 最终文本 `"ABCDEF"`  
   `diff("ABCDEF", "ABCDEF")` → `[]`（空脚本）→ **自动删除整份 `contentPatch`**，零字节残留！

**数学保证**：无论用户反复修改 2 次还是 200 次，存储的永远只有 **1 份相对于原始基线的最短合并脚本**，渲染重播永远只需 **1 趟线性拼接**。

---

## 2. 最短编辑路径算法实现（`src/lib/minimal-text-patch.ts`）

零外部依赖、Strict CSP 安全、纯确定性算法，分 4 阶段执行：

### Stage 1 · $O(\min(N, M))$ 前后缀公共部分剥离
- 计算最长公共前缀长度 `prefixLen` 与最长公共后缀长度 `suffixLen`（确保不重叠）。
- 若 `prefixLen + suffixLen === base.length && base.length === target.length`，直接返回空数组 `[]`。
- 仅对中间发生变化的 core slice `[baseMid, targetMid]` 进行差分，常见局部修改（改词/改公式/改标点）窗口极小，耗时 $< 0.05\text{ms}$。

### Stage 2 · Myers $O(ND)$ 字符级最小编辑脚本 + 体积最优回退
- **路径 A（字符级 Myers $O(ND)$）**：当 `baseMid.length <= 4096 && targetMid.length <= 4096` 时，运行经典 Myers 贪心对角线最短编辑脚本算法（上限守卫 `maxD = 512`，防极端重写阻塞主线程），保证数学意义上的最短编辑距离；
- **路径 B（行级 Myers）**：对较长多行文本同时计算行级最小编辑脚本（当核心窗口 $> 4096$ 或 `D > 512` 时生效）；
- **路径 C（单条整体替换 Op）**：`[{ o: prefixLen, d: baseMid.length, i: targetMid }]`；
- **相邻归并（Coalescing）**：同一偏移处相邻的 `delete` 与 `insert` 合并为单条 `{ o, d, i }`，剔除冗余字段（纯删除省略 `i`）；
- **严格体积最优择优**：比较候选脚本的 JSON 字节长度 `JSON.stringify(ops).length`，永远选取**序列化字节数最小**的方案，数学保证补丁体积**严格 $\le$ 单条替换长度且绝不膨胀**！

### Stage 3 · 往返恒等校验（Round-Trip Safety）
- 生成后执行 $O(N)$ 验证 `applyMinimalEditOps(base, ops) === target`；若任何异常则自动回退到单条替换 Op，100% 保证内容零损。

### Stage 4 · $O(N + K)$ 单趟线性重播 + 课件升级安全迁移（Rebase）
- **正常路径（`baseHash` 一致）**：单趟顺序切片拼接 `parts.push(base.slice(cursor, op.o), op.i ?? '')`，单卡重播耗时 **$< 0.05\text{ms}$**；
- **课件升级路径（`baseHash` 变化，例如作者修正了原始讲义错别字）**：
  - 每条 Op 在删除字符数 `1 <= d <= 24` 时附带极短期望片段 `x`（被删原片段），重播前先校验 `base.slice(op.o, op.o + op.d) === op.x`；
  - 若偏移漂移但在邻近窗口 `±120` 字符内唯一命中 `op.x`，自动平滑重定位（Rebase）并应用用户修改；
  - 若对应原句已被课件彻底重写而无法安全匹配，则安全保留当前新版或触发兜底提示，绝不产生乱码截断。

---

## 3. 极简数据结构与零冗余存储协议（`src/engine/db.ts` & `src/lib/concept-cues.ts`）

```ts
export interface MinimalEditOp {
  /** UTF-16 start offset in baseline string */
  o: number;
  /** Number of baseline UTF-16 code units deleted */
  d: number;
  /** Inserted replacement text (omitted for pure deletion) */
  i?: string;
  /** Optional short deleted snippet (<= 24 chars) for safe rebase when course updates */
  x?: string;
}

export interface FieldMinimalPatch {
  /** FNV-1a 32-bit hash of canonical baseline string */
  baseHash: string;
  /** Strictly ascending, non-overlapping squashed edit ops */
  ops: MinimalEditOp[];
}

export interface SystemCardContentPatch {
  v: 1;
  title?: FieldMinimalPatch;
  front?: FieldMinimalPatch;
  back?: FieldMinimalPatch;
  autoDeriveBackFromFront?: boolean;
}
```

### 存储与同步边界
1. **`StoredFsrsCard` 新增仅 2 个轻量字段**：
   - `contentPatch?: SystemCardContentPatch;`（仅系统卡存在编辑覆写时非空；改回原版自动置 `undefined`）；
   - `deletedAt?: string;`（系统卡逻辑删除 Tombstone ISO 时间戳）。
2. **零冗余落盘**：
   - `isPersistableFsrsCard(card)` 纳入 `Boolean(card.contentPatch) || Boolean(card.deletedAt)`；
   - 对系统卡持久化到 Dexie / JSON 导出 / 本地挂载文件时，仅保存极小体积的 `contentPatch`（典型修改仅 40–150 B）与进度字段；
   - 刷新或课程重新编译合流时，由确定性基线提取器 `extractCanonicalSystemCardBaseline(seededCard)` 生成基线三元组 `(title, frontSource, backSource)`，单趟重播 `contentPatch` 并经 LRU 缓存编译出最终 `frontHtml` / `backHtml`，完全保留原 FSRS 复习历史！
3. **逻辑删除与一键恢复 / 还原原版**：
   - 全站闪卡队列、商品网格、瀑布流速览、到期统计统一过滤 `!card.deletedAt`；
   - 删除系统卡写入 `deletedAt` 并弹撤销 Toast；在准备台恢复折叠区（与已暂停/搁置同列）可随时一键恢复已删系统卡；
   - 对带 `contentPatch` 的系统卡，在 `FlashcardDetailEditModal` 与 `ClozeStudioModal` 显示「已自定义修改」柔和标识并提供一键 **「还原课件原版」**（置 `contentPatch = undefined`，不伤复习进度）。

---

## 4. 验收测试矩阵（纳入 `tests/v31-v484-precision-ux-polish.test.ts`）
1. **用户原例精确验证**：`ABCDEF` → 改 `CD` 为 `BB`（`ABBBEF`）→ 再还原一个 `B` 为 `C`（`ABCBEF`），最终对基线生成的补丁严格仅含 **1 条 Op**：`{ o: 3, d: 1, i: "B", x: "D" }`，且 `applyMinimalEditOps("ABCDEF", ops) === "ABCBEF"`；
2. **改回原版自动清零**：再把 `B` 改回 `D` 得 `ABCDEF`，`computeMinimalEditPatch` 返回 `null`（`ops.length === 0`），自动移除 `contentPatch`；
3. **大改动体积上界守卫**：整段重写时序列化体积严格 $\le$ 单条替换长度，无内存/性能退化；
4. **课件基线微调 Rebase 安全迁移**：原课件前部插入 5 个字后，依赖 `x` 锚点仍准确重定位应用修改；
5. **逻辑删除过滤与恢复**：带 `deletedAt` 的系统卡从所有队列/网格/瀑布流中隐藏，刷新合并后绝不复活，点击恢复后完整保留原 FSRS `reps`/`lapses`/`cardJson`。
