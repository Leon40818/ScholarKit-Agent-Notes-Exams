import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import type {
  CompiledCalloutBlock,
  CompiledCompareBlock,
  CompiledExampleBlock,
} from '@schema/index';
import {
  compileModuleMarkdown,
  resolveBilingualTitle,
} from '../packages/compiler/markdown';
import { compileCourseDir } from '../packages/compiler/index';
import { BilingualSearchEngine } from '@/engine/search';
import { buildAiRagContext } from '@/engine/ai-rag';

const BASE_FRONTMATTER = `---
id: mod-test
order: 1
week: 1
estimatedMinutes: 20
title:
  en: "Test Module"
  zh: "测试模块"
summary:
  en: "Summary EN"
  zh: "中文摘要"
objectives:
  - "Test bilingual directives"
prerequisites: []
sources: []
---
`;

// ─────────────────────────────────────────────────────────────────────────────
// 1. Automatic titleEn / titleZh Resolution
// ─────────────────────────────────────────────────────────────────────────────

test('1. resolveBilingualTitle: auto-splits EN · ZH and ZH · EN while preserving title & honoring explicit attrs', () => {
  // Standard EN · ZH
  const enZh = resolveBilingualTitle(
    { title: '2PC vs. 3PC · 两阶段提交与三阶段提交' },
    'Fallback',
  );
  assert.equal(enZh.title, '2PC vs. 3PC · 两阶段提交与三阶段提交');
  assert.equal(enZh.titleEn, '2PC vs. 3PC');
  assert.equal(enZh.titleZh, '两阶段提交与三阶段提交');

  // Reversed ZH · EN (e.g. default callout titles)
  const zhEn = resolveBilingualTitle(
    { title: '易错警示 · Common Pitfall' },
    'Fallback',
  );
  assert.equal(zhEn.title, '易错警示 · Common Pitfall');
  assert.equal(zhEn.titleEn, 'Common Pitfall');
  assert.equal(zhEn.titleZh, '易错警示');

  // Multi-segment EN · EN · ZH
  const multi = resolveBilingualTitle(
    { title: 'Part A · Part B · 中文总览' },
    'Fallback',
  );
  assert.equal(multi.titleEn, 'Part A · Part B');
  assert.equal(multi.titleZh, '中文总览');

  // Explicit titleEn / titleZh override auto-split and synthesize title if absent
  const explicitOnly = resolveBilingualTitle(
    { titleEn: 'Custom EN', titleZh: '自定义中文' },
    'Fallback',
  );
  assert.equal(explicitOnly.title, 'Custom EN · 自定义中文');
  assert.equal(explicitOnly.titleEn, 'Custom EN');
  assert.equal(explicitOnly.titleZh, '自定义中文');

  const explicitOverride = resolveBilingualTitle(
    {
      title: '2PC vs. 3PC · 两阶段提交与三阶段提交',
      titleEn: 'Two-Phase vs Three-Phase Commit',
    },
    'Fallback',
  );
  assert.equal(explicitOverride.title, '2PC vs. 3PC · 两阶段提交与三阶段提交');
  assert.equal(explicitOverride.titleEn, 'Two-Phase vs Three-Phase Commit');
  assert.equal(explicitOverride.titleZh, '两阶段提交与三阶段提交');

  // Monolingual titles containing ' · ' must NOT be erroneously split
  const monoEn = resolveBilingualTitle({ title: 'Part A · Part B' }, 'Fallback');
  assert.equal(monoEn.titleEn, undefined);
  assert.equal(monoEn.titleZh, undefined);

  const monoZh = resolveBilingualTitle({ title: '第一章 · 事务基础' }, 'Fallback');
  assert.equal(monoZh.titleEn, undefined);
  assert.equal(monoZh.titleZh, undefined);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Bilingual ::::compare Compilation, Column Clamping & Legacy Fallback
// ─────────────────────────────────────────────────────────────────────────────

test('2. compare: compiles bilingual ::::compare (:::en + :::zh), bare EN + :::zh, column mismatch safety & legacy :::compare', async () => {
  const md = `${BASE_FRONTMATTER}
::::compare{id="cmp-bilingual" title="2PC vs. 3PC · 两阶段提交与三阶段提交" concepts="c1,c2"}
:::en
| Dimension | 2PC | 3PC |
| :--- | :--- | :--- |
| [!] **Blocking** | Blocks if coordinator crashes in commit phase | Adds pre-commit phase to avoid single-node blocking |
| **Message Rounds** | $2$ rounds ($4n$ messages) | $3$ rounds ($6n$ messages) |
| **Network Partition** | Safe under partition | Can diverge under split-brain partition |
:::
:::zh
| 对比维度 | 两阶段提交（2PC） | 三阶段提交（3PC） |
| :--- | :--- | :--- |
| **阻塞特性** | 协调者在提交阶段宕机时会阻塞 | 引入预提交阶段以避免单点阻塞 |
| **通信轮次** | $2$ 轮（$4n$ 条消息） | $3$ 轮（$6n$ 条消息） |
| [!] **网络分区安全性** | 分区下仍保证一致性 | 脑裂分区下可能产生不一致 |
:::
::::

::::compare{id="cmp-bare-fallback" title="Static vs. Dynamic · 静态与动态对比"}
| Dim | Static | Dynamic |
| :--- | :--- | :--- |
| **Cost** | Low | High |

:::zh
| 维度 | 静态 |
| :--- | :--- |
| **开销** | 低 |
:::
::::

:::compare{id="cmp-legacy" title="Legacy Compare Matrix"}
| Dimension | Option A | Option B |
| :--- | :--- | :--- |
| [!] **Speed** | Fast | Slow |
:::
`;

  const mod = await compileModuleMarkdown(md, 'test-course', '/tmp/test/modules/01.md');
  const compares = mod.blocks.filter((b): b is CompiledCompareBlock => b.type === 'compare');
  assert.equal(compares.length, 3);

  // 2a. Full bilingual compare
  const bi = compares[0];
  assert.equal(bi.id, 'cmp-bilingual');
  assert.equal(bi.title, '2PC vs. 3PC · 两阶段提交与三阶段提交');
  assert.equal(bi.titleEn, '2PC vs. 3PC');
  assert.equal(bi.titleZh, '两阶段提交与三阶段提交');
  assert.deepEqual(bi.headers, ['Dimension', '2PC', '3PC']);
  assert.deepEqual(bi.headersZh, ['对比维度', '两阶段提交（2PC）', '三阶段提交（3PC）']);
  assert.equal(bi.rows.length, 3);

  // Row 0: [!] on EN side -> isKeyDiff preserved
  assert.equal(bi.rows[0].dimension, 'Blocking');
  assert.equal(bi.rows[0].dimensionZh, '阻塞特性');
  assert.equal(bi.rows[0].isKeyDiff, true);
  assert.equal(bi.rows[0].cellsHtml.length, 2);
  assert.equal(bi.rows[0].cellsZhHtml?.length, 2);
  assert.ok(bi.rows[0].cellsZhHtml![0].includes('协调者在提交阶段宕机'));

  // Row 1: KaTeX rendered in both EN and ZH cells
  assert.equal(bi.rows[1].isKeyDiff, false);
  assert.ok(bi.rows[1].cellsHtml[0].includes('katex'));
  assert.ok(bi.rows[1].cellsZhHtml![0].includes('katex'));

  // Row 2: [!] on ZH side -> isKeyDiff preserved via OR!
  assert.equal(bi.rows[2].dimension, 'Network Partition');
  assert.equal(bi.rows[2].dimensionZh, '网络分区安全性');
  assert.equal(bi.rows[2].isKeyDiff, true);

  // 2b. Bare EN table + :::zh table with mismatched column count (2 cols vs 3 cols -> safely padded)
  const fallback = compares[1];
  assert.equal(fallback.titleEn, 'Static vs. Dynamic');
  assert.equal(fallback.titleZh, '静态与动态对比');
  assert.deepEqual(fallback.headers, ['Dim', 'Static', 'Dynamic']);
  assert.deepEqual(fallback.headersZh, ['维度', '静态', 'Dynamic']);
  assert.equal(fallback.rows[0].dimensionZh, '开销');
  assert.equal(fallback.rows[0].cellsZhHtml?.length, 2);
  assert.ok(fallback.rows[0].cellsZhHtml![0].includes('低'));
  assert.equal(fallback.rows[0].cellsZhHtml![1], '');

  // 2c. Legacy single-language compare remains 100% backward-compatible
  const legacy = compares[2];
  assert.equal(legacy.title, 'Legacy Compare Matrix');
  assert.equal(legacy.titleEn, undefined);
  assert.equal(legacy.titleZh, undefined);
  assert.equal(legacy.headersZh, undefined);
  assert.equal(legacy.rows[0].dimension, 'Speed');
  assert.equal(legacy.rows[0].dimensionZh, undefined);
  assert.equal(legacy.rows[0].cellsZhHtml, undefined);
  assert.equal(legacy.rows[0].isKeyDiff, true);
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Bilingual ::::example Compilation (Intro, Paired Fade Steps, Trailing Notes,
//    Unordered ZH Fallback & Legacy Fallback)
// ─────────────────────────────────────────────────────────────────────────────

test('3. example: compiles intro, paired multi-step fade, trailing notes, non-list ZH fallback & legacy :::example', async () => {
  const md = `${BASE_FRONTMATTER}
::::example{id="ex-full" title="Schedule Trace · 调度追踪例题" kind="trace" fade="true" concepts="c1"}
:::en
Initial state: $A = 10$, $B = 20$.

1. **Read A:** Transaction $T_1$ reads $A = 10$.
2. **Write A:** Transaction $T_1$ writes $A = 30$.

Trailing note: Final state satisfies $A + B = 50$.
:::
:::zh
初始状态：$A = 10$，$B = 20$。

1. **读取 A：** 事务 $T_1$ 读取 $A = 10$。
2. **写入 A：** 事务 $T_1$ 写入 $A = 30$。

补充尾注：最终状态满足 $A + B = 50$。
:::
::::

::::example{id="ex-zh-nolist" title="Non-List ZH Fallback · 无列表中文回退" kind="worked"}
:::en
Setup $x = 1$.

1. **Double:** $x = 2$.
2. **Square:** $x = 4$.
:::
:::zh
先将初始值 $x=1$ 翻倍得 $2$，再平方得到最终结果 $4$。
:::
::::

:::example{id="ex-legacy" title="Legacy Worked Example" fade="false"}
Given $n = 3$.

1. **Compute:** $n^2 = 9$.
:::
`;

  const mod = await compileModuleMarkdown(md, 'test-course', '/tmp/test/modules/01.md');
  const examples = mod.blocks.filter((b): b is CompiledExampleBlock => b.type === 'example');
  assert.equal(examples.length, 3);

  // 3a. Full bilingual example with intro, paired fade steps, and trailing notes
  const full = examples[0];
  assert.equal(full.titleEn, 'Schedule Trace');
  assert.equal(full.titleZh, '调度追踪例题');
  assert.equal(full.fade, true);
  assert.ok(full.introHtml?.includes('Initial state'));
  assert.ok(full.introZhHtml?.includes('初始状态'));
  assert.equal(full.steps.length, 2);
  assert.equal(full.steps[0].label, 'Read A:');
  assert.equal(full.steps[0].labelZh, '读取 A：');
  assert.ok(full.steps[0].bodyHtml.includes('reads'));
  assert.ok(full.steps[0].bodyZhHtml?.includes('读取'));
  assert.equal(full.steps[1].label, 'Write A:');
  assert.equal(full.steps[1].labelZh, '写入 A：');
  assert.ok(full.steps[1].bodyZhHtml?.includes('写入'));
  assert.ok(full.bodyHtml?.includes('Trailing note'));
  assert.ok(full.bodyZhHtml?.includes('补充尾注'));

  // 3b. ZH container without ordered list preserves compiled ZH in bodyZhHtml (no data loss)
  const noList = examples[1];
  assert.equal(noList.steps.length, 2);
  assert.equal(noList.steps[0].bodyZhHtml, undefined);
  assert.ok(noList.bodyZhHtml?.includes('翻倍得'));
  assert.ok(noList.bodyZhHtml?.includes('平方得到最终结果'));

  // 3c. Legacy single-language example
  const legacy = examples[2];
  assert.equal(legacy.fade, false);
  assert.equal(legacy.titleEn, undefined);
  assert.equal(legacy.titleZh, undefined);
  assert.equal(legacy.introZhHtml, undefined);
  assert.equal(legacy.bodyZhHtml, undefined);
  assert.equal(legacy.steps.length, 1);
  assert.equal(legacy.steps[0].labelZh, undefined);
  assert.equal(legacy.steps[0].bodyZhHtml, undefined);
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Bilingual ::::callout Variants & Legacy Single-Language Fallback
// ─────────────────────────────────────────────────────────────────────────────

test('4. callout: compiles bilingual pitfall/note/condition/proof/intuition, bare EN + :::zh fallback & legacy single-language callouts', async () => {
  const md = `${BASE_FRONTMATTER}
::::pitfall{id="c-pitfall" title="Common Pitfall: Dirty Write · 易错警示：脏写"}
:::en
Dirty writes overwrite uncommitted values from another transaction.
:::
:::zh
脏写会覆盖另一未提交事务写入的值。
:::
::::

::::condition{id="c-cond" titleEn="Preconditions" titleZh="成立前提"}
:::en
Requires strict 2PL and no phantom insertions.
:::
:::zh
要求严格两阶段锁且不存在幻读插入。
:::
::::

::::proof{id="c-proof"}
:::en
By induction on the number of edges $k$ in the precedence graph.
:::
:::zh
对前驱图中的边数 $k$ 施以数学归纳法即可证毕。
:::
::::

::::note{id="c-bare-zh" title="Quick Tip · 快速提示"}
Bare English explanation before the Chinese container.

:::zh
紧跟在裸英文后面的中文补充说明。
:::
::::

:::pitfall{id="c-legacy-pitfall" title="仅中文旧版警示"}
这是一条传统单语警示块。
:::
`;

  const mod = await compileModuleMarkdown(md, 'test-course', '/tmp/test/modules/01.md');
  const callouts = mod.blocks.filter((b): b is CompiledCalloutBlock => b.type === 'callout');
  assert.equal(callouts.length, 5);

  // pitfall
  assert.equal(callouts[0].variant, 'pitfall');
  assert.equal(callouts[0].titleEn, 'Common Pitfall: Dirty Write');
  assert.equal(callouts[0].titleZh, '易错警示：脏写');
  assert.equal(callouts[0].collapsible, false);
  assert.ok(callouts[0].bodyHtml.includes('Dirty writes overwrite'));
  assert.ok(callouts[0].bodyZhHtml?.includes('脏写会覆盖'));

  // condition with explicit titleEn/titleZh
  assert.equal(callouts[1].variant, 'condition');
  assert.equal(callouts[1].title, 'Preconditions · 成立前提');
  assert.equal(callouts[1].titleEn, 'Preconditions');
  assert.equal(callouts[1].titleZh, '成立前提');
  assert.ok(callouts[1].bodyHtml.includes('strict 2PL'));
  assert.ok(callouts[1].bodyZhHtml?.includes('严格两阶段锁'));

  // proof with default bilingual title ("推导与证明 · Derivation / Proof") and collapsible=true
  assert.equal(callouts[2].variant, 'proof');
  assert.equal(callouts[2].collapsible, true);
  assert.equal(callouts[2].titleZh, '推导与证明');
  assert.equal(callouts[2].titleEn, 'Derivation / Proof');
  assert.ok(callouts[2].bodyHtml.includes('katex'));
  assert.ok(callouts[2].bodyZhHtml?.includes('数学归纳法'));

  // note with bare EN + :::zh fallback
  assert.equal(callouts[3].variant, 'note');
  assert.equal(callouts[3].titleEn, 'Quick Tip');
  assert.equal(callouts[3].titleZh, '快速提示');
  assert.ok(callouts[3].bodyHtml.includes('Bare English explanation'));
  assert.ok(callouts[3].bodyZhHtml?.includes('紧跟在裸英文后面的中文补充说明'));

  // legacy single-language pitfall
  assert.equal(callouts[4].variant, 'pitfall');
  assert.equal(callouts[4].title, '仅中文旧版警示');
  assert.equal(callouts[4].titleEn, undefined);
  assert.equal(callouts[4].titleZh, undefined);
  assert.ok(callouts[4].bodyHtml.includes('传统单语警示块'));
  assert.equal(callouts[4].bodyZhHtml, undefined);
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Built-in Demo Course (`courses/database-systems`) 100% Bilingual Coverage,
//    Search Indexing & AI RAG Integration Verification
// ─────────────────────────────────────────────────────────────────────────────

test('5. database-systems demo course: 100% bilingual coverage on all compare/example/callout blocks + search & AI RAG', async () => {
  const courseDir = path.resolve(process.cwd(), 'courses', 'database-systems');
  const { course, warnings } = await compileCourseDir(courseDir);

  assert.equal(warnings.length, 0);
  assert.equal(course.modules.length, 2);

  let compareCount = 0;
  let exampleCount = 0;
  let calloutCount = 0;

  for (const mod of course.modules) {
    for (const block of mod.blocks) {
      if (block.type === 'compare') {
        compareCount++;
        assert.ok(block.titleEn && block.titleEn.length > 0, `${block.id} missing titleEn`);
        assert.ok(block.titleZh && block.titleZh.length > 0, `${block.id} missing titleZh`);
        assert.ok(block.headersZh, `${block.id} missing headersZh`);
        assert.equal(block.headersZh.length, block.headers.length);
        assert.ok(block.rows.length > 0);
        for (const row of block.rows) {
          assert.ok(row.dimensionZh && row.dimensionZh.length > 0, `${block.id} row missing dimensionZh`);
          assert.ok(row.cellsZhHtml, `${block.id} row missing cellsZhHtml`);
          assert.equal(row.cellsZhHtml.length, row.cellsHtml.length);
          for (const zhCell of row.cellsZhHtml) {
            assert.ok(zhCell.trim().length > 0, `${block.id} has empty ZH cell`);
          }
        }
      } else if (block.type === 'example') {
        exampleCount++;
        assert.ok(block.titleEn && block.titleEn.length > 0, `${block.id} missing titleEn`);
        assert.ok(block.titleZh && block.titleZh.length > 0, `${block.id} missing titleZh`);
        assert.ok(block.introHtml && block.introZhHtml, `${block.id} missing bilingual intro`);
        assert.ok(block.steps.length >= 4, `${block.id} expected >= 4 steps`);
        for (const step of block.steps) {
          assert.ok(step.labelZh && step.labelZh.length > 0, `${block.id} step ${step.index} missing labelZh`);
          assert.ok(step.bodyZhHtml && step.bodyZhHtml.trim().length > 0, `${block.id} step ${step.index} missing bodyZhHtml`);
        }
      } else if (block.type === 'callout') {
        calloutCount++;
        assert.ok(block.titleEn && block.titleEn.length > 0, `${block.id} missing titleEn`);
        assert.ok(block.titleZh && block.titleZh.length > 0, `${block.id} missing titleZh`);
        assert.ok(block.bodyHtml.trim().length > 0, `${block.id} missing EN bodyHtml`);
        assert.ok(block.bodyZhHtml && block.bodyZhHtml.trim().length > 0, `${block.id} missing ZH bodyZhHtml`);
      }
    }
  }

  assert.equal(compareCount, 2);
  assert.equal(exampleCount, 2);
  assert.equal(calloutCount, 3);

  // Search index covers ZH & EN text from compare/example/callout blocks
  const searchEngine = new BilingualSearchEngine(course.searchDocs);
  const doctorHits = searchEngine.search('值班医生', 10, course.meta.id);
  assert.ok(
    doctorHits.some((d) => d.kind === 'module' && d.moduleId === 'mod-02-concurrency'),
    'Expected ZH callout text "值班医生" to be searchable in mod-02-concurrency',
  );

  const bankHits = searchEngine.search('银行转账', 10, course.meta.id);
  assert.ok(
    bankHits.some((d) => d.kind === 'module' && d.moduleId === 'mod-01-transactions'),
    'Expected ZH example text "银行转账" to be searchable in mod-01-transactions',
  );

  const groupCommitHits = searchEngine.search('Group Commit', 10, course.meta.id);
  assert.ok(
    groupCommitHits.some((d) => d.kind === 'module' && d.moduleId === 'mod-01-transactions'),
    'Expected EN proof text "Group Commit" to be searchable in mod-01-transactions',
  );

  // AI RAG formats bilingual comparison & example cleanly in zh & en modes
  const ragZh = buildAiRagContext({
    course,
    searchEngine,
    userQuery: '请对比 Atomicity 和 Durability 的区别并解释转账崩溃案例',
    seed: { conceptId: 'acid-atomicity' },
    enableNoteRag: true,
    languageMode: 'zh',
    promptModeId: 'exam_trap',
  });
  assert.ok(ragZh.turnContextBlock.includes('故障发生时机'));
  assert.ok(ragZh.turnContextBlock.includes('原子性与持久性核心辨析'));

  const ragEn = buildAiRagContext({
    course,
    searchEngine,
    userQuery: 'Compare Atomicity vs Durability and explain the bank transfer trace',
    seed: { conceptId: 'acid-atomicity' },
    enableNoteRag: true,
    languageMode: 'en',
    promptModeId: 'step_derivation',
  });
  assert.ok(ragEn.turnContextBlock.includes('Bank Transfer Crash Trace'));
  assert.ok(ragEn.turnContextBlock.includes('Log & Mutate A'));
});
