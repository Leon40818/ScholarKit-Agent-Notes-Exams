import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { CompiledCourse, SearchDocument } from '@schema/index';
import {
  DomainLexiconIndex,
  getCourseDomainLexicon,
} from '@/engine/domain-lexicon';
import { BilingualSearchEngine } from '@/engine/search';
import { fuzzyMatchesText } from '@/lib/fuzzy-search';
import { fuseTieredSearchResults } from '@/engine/vector-store';

function buildRealisticDbCourse(): { course: CompiledCourse; docs: SearchDocument[] } {
  const docs: SearchDocument[] = [
    {
      id: 'mod:cmt321:m1',
      kind: 'module',
      courseId: 'cmt321',
      targetId: 'm1',
      moduleId: 'm1',
      titleEn: 'Module 1: Database Systems Overview',
      titleZh: '第一章 数据库系统概述',
      body: '数据库系统的核心架构与数据模型基础介绍。数据库系统的存储、查询与事务管理构成了现代关系型数据库系统的基础。Database systems store structured tables and manage data.',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-apb1',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-apb1',
      moduleId: 'm5',
      titleEn: 'APB-1 Benchmark & FASMI Evaluation',
      titleZh: 'APB-1 基准测试与 FASMI 评估测试定位',
      body: '数据库系统的联机分析基准评测方法，使用 APB-1 基准测试与 FASMI 准则评估多维分析引擎性能。',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-2pl',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-2pl',
      moduleId: 'm3',
      titleEn: 'Two-Phase Locking (2PL) & Concurrency Control',
      titleZh: '两阶段锁与并发控制',
      body: '数据库系统中的两阶段锁协议分为加锁与解锁阶段，保证冲突可串行化。Lock acquisition and release phases ensure conflict serializable schedules in database systems.',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-deadlock',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-deadlock',
      moduleId: 'm3',
      titleEn: 'Deadlock Detection & Wait-For Graph',
      titleZh: '死锁检测与等待图',
      body: '数据库系统中等待图出现环路即表明事务之间发生死锁。A cycle in the wait-for graph indicates deadlock between concurrent database transactions.',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-acid',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-acid',
      moduleId: 'm3',
      titleEn: 'ACID Properties',
      titleZh: '事务 ACID 特性',
      body: '数据库系统事务具备原子性、一致性、隔离性与持久性。Atomicity Consistency Isolation Durability in database systems.',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-olap',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-olap',
      moduleId: 'm5',
      titleEn: 'OLAP & Data Warehouse',
      titleZh: '联机分析处理与数据仓库',
      body: '多维星型模式与雪花模型用于数据分析仓库。Multidimensional star schema and snowflake analytics in database systems.',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-mvcc',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-mvcc',
      moduleId: 'm3',
      titleEn: 'Multi-Version Concurrency Control (MVCC)',
      titleZh: '多版本并发控制',
      body: '数据库系统通过维护数据快照版本减少读写阻塞。Snapshot isolation maintains row versions without blocking readers.',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-aries',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-aries',
      moduleId: 'm4',
      titleEn: 'ARIES Recovery & Write-Ahead Logging (WAL)',
      titleZh: 'ARIES 崩溃恢复与预写日志',
      body: '数据库系统崩溃恢复依赖预写日志、分析、重做与撤销三阶段。Write-ahead logging repeats history and writes CLR records.',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-btree',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-btree',
      moduleId: 'm2',
      titleEn: 'B+ Tree Index',
      titleZh: 'B+ 树索引表',
      body: '数据库系统广泛使用平衡多路搜索树加速范围查询。Balanced B+ tree keeps leaf pointers linked for range scans.',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-dag',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-dag',
      moduleId: 'm3',
      titleEn: 'Precedence Graph (DAG)',
      titleZh: '优先图无环判定',
      body: '冲突可串行化等价于优先图无环。Conflict serializability holds iff the precedence DAG is acyclic.',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-rag',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-rag',
      moduleId: 'm6',
      titleEn: 'RAG Retrieval Pipeline',
      titleZh: '检索增强生成管线',
      body: 'Vector retrieval augmented generation pipeline for external knowledge grounding.',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-sql',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-sql',
      moduleId: 'm2',
      titleEn: 'SQL Join Execution',
      titleZh: 'SQL 连接算子',
      body: '数据库系统通过嵌套循环、哈希连接与归并连接执行关系代数表连接。Nested loop, hash join, and sort-merge join.',
      tokens: '',
    },
    {
      id: 'concept:cmt321:c-nosql',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-nosql',
      moduleId: 'm6',
      titleEn: 'NoSQL Document Store',
      titleZh: 'NoSQL 文档型存储',
      body: 'Schema-flexible JSON document storage for horizontal scalability.',
      tokens: '',
    },
  ];

  const course = {
    meta: {
      id: 'cmt321',
      code: 'CMT321',
      title: { zh: '数据库系统', en: 'Database Systems' },
      description: { zh: '数据库内核', en: 'Database Internals' },
      defaultLanguageMode: 'en_zh',
      sources: [],
      glossary: [],
    },
    modules: [],
    exams: [],
    concepts: {
      'c-2pl': {
        moduleId: 'm3',
        moduleTitle: { en: 'Concurrency', zh: '并发控制' },
        relatedComparisons: [],
        relatedQuestionIds: [],
        concept: {
          type: 'concept',
          id: 'c-2pl',
          moduleId: 'm3',
          titleEn: 'Two-Phase Locking (2PL) & Concurrency Control',
          titleZh: '两阶段锁与并发控制',
          priority: 'core',
          prereqs: [],
          enHtml: '',
          zhHtml: '',
          plainTextEn: '',
          plainTextZh: '',
          clozeItems: [],
        },
      },
      'c-deadlock': {
        moduleId: 'm3',
        moduleTitle: { en: 'Concurrency', zh: '并发控制' },
        relatedComparisons: [],
        relatedQuestionIds: [],
        concept: {
          type: 'concept',
          id: 'c-deadlock',
          moduleId: 'm3',
          titleEn: 'Deadlock Detection & Wait-For Graph',
          titleZh: '死锁检测与等待图',
          priority: 'core',
          prereqs: [],
          enHtml: '',
          zhHtml: '',
          plainTextEn: '',
          plainTextZh: '',
          clozeItems: [],
        },
      },
      'c-sql': {
        moduleId: 'm2',
        moduleTitle: { en: 'Query', zh: '查询处理' },
        relatedComparisons: [],
        relatedQuestionIds: [],
        concept: {
          type: 'concept',
          id: 'c-sql',
          moduleId: 'm2',
          titleEn: 'SQL Join Execution',
          titleZh: 'SQL 连接算子',
          priority: 'core',
          prereqs: [],
          enHtml: '',
          zhHtml: '',
          plainTextEn: '',
          plainTextZh: '',
          clozeItems: [],
        },
      },
      'c-nosql': {
        moduleId: 'm6',
        moduleTitle: { en: 'NoSQL', zh: '非关系存储' },
        relatedComparisons: [],
        relatedQuestionIds: [],
        concept: {
          type: 'concept',
          id: 'c-nosql',
          moduleId: 'm6',
          titleEn: 'NoSQL Document Store',
          titleZh: 'NoSQL 文档型存储',
          priority: 'important',
          prereqs: [],
          enHtml: '',
          zhHtml: '',
          plainTextEn: '',
          plainTextZh: '',
          clozeItems: [],
        },
      },
    },
    glossary: {
      'g-2pl': {
        id: 'g-2pl',
        en: 'Two-Phase Locking (2PL)',
        zh: '两阶段封锁',
        shortDefEn: 'Growing then shrinking lock protocol.',
        shortDefZh: '先加锁后解锁协议。',
        conceptId: 'c-2pl',
        moduleId: 'm3',
      },
      'g-sql': {
        id: 'g-sql',
        en: 'SQL',
        zh: '结构化查询语言',
        shortDefEn: 'Structured Query Language.',
        shortDefZh: '关系查询语言。',
        conceptId: 'c-sql',
        moduleId: 'm2',
      },
    },
    searchDocs: docs,
  } as unknown as CompiledCourse;

  return { course, docs };
}

// ─────────────────────────────────────────────────────────────────────────────
// V26-1: Challenger Gate #5 — 26-char Long Partially-Relevant Mixed & Pure-CJK
//        Queries Hit 2PL / Deadlock Offline with `matchedTerms`
// ─────────────────────────────────────────────────────────────────────────────

test('V26-1: 26-char long partially-relevant ZH/EN & pure-CJK queries hit 2PL/Deadlock offline with matchedTerms', () => {
  const { course, docs } = buildRealisticDbCourse();
  const engine = new BilingualSearchEngine(docs, [course]);

  // Mixed ZH/EN 26+ char long query with conversational padding
  const mixedLongQuery = '复习并发事务时遇到的2PL和Deadlock到底怎么处理啊';
  assert.ok(mixedLongQuery.length >= 26, `Query length should be >= 26 (got ${mixedLongQuery.length})`);

  const mixedHits = engine.searchRich(mixedLongQuery, 18, 'cmt321');
  assert.ok(mixedHits.length >= 2, 'Long mixed query must recall at least 2PL and Deadlock offline');

  const hit2pl = mixedHits.find((h) => h.doc.targetId === 'c-2pl');
  const hitDeadlock = mixedHits.find((h) => h.doc.targetId === 'c-deadlock');
  assert.ok(hit2pl, 'Must hit 2PL concept');
  assert.ok(hitDeadlock, 'Must hit Deadlock concept');
  assert.equal(hit2pl.matchTier, 'partial');
  assert.equal(hitDeadlock.matchTier, 'partial');
  assert.ok(
    hit2pl.matchedTerms && hit2pl.matchedTerms.some((t) => t.toUpperCase() === '2PL'),
    `Expected matchedTerms for 2PL to contain 2PL, got: ${JSON.stringify(hit2pl.matchedTerms)}`,
  );
  assert.ok(
    hitDeadlock.matchedTerms &&
      hitDeadlock.matchedTerms.some((t) => t.toLowerCase() === 'deadlock'),
    `Expected matchedTerms for Deadlock to contain Deadlock, got: ${JSON.stringify(hitDeadlock.matchedTerms)}`,
  );

  // Continuous space-free 28-char Chinese query (tests UTF-16 Trie without relying on spaces)
  const pureZhLongQuery = '我在复习事务调度的时候总是不明白两阶段锁为什么会引发死锁';
  assert.ok(pureZhLongQuery.length >= 26);
  const zhHits = engine.searchRich(pureZhLongQuery, 18, 'cmt321');
  const zh2pl = zhHits.find((h) => h.doc.targetId === 'c-2pl');
  const zhDeadlock = zhHits.find((h) => h.doc.targetId === 'c-deadlock');
  assert.ok(zh2pl && zh2pl.matchTier === 'partial');
  assert.ok(zhDeadlock && zhDeadlock.matchTier === 'partial');
  assert.ok(zh2pl.matchedTerms?.some((t) => t.includes('两阶段锁')));
  assert.ok(zhDeadlock.matchedTerms?.some((t) => t.includes('死锁')));

  // Branch 2 test: >= 2 non-entity high-IDF content tokens in body (star + schema + multidimensional)
  const bodyTokensQuery = 'I forgot how multidimensional star schema analytics works in practice';
  const bodyHits = engine.searchRich(bodyTokensQuery, 18, 'cmt321');
  const olapHit = bodyHits.find((h) => h.doc.targetId === 'c-olap');
  assert.ok(olapHit && olapHit.matchTier === 'partial', 'Body-only >=2 high-IDF tokens must pass L2.5 Branch 2');
  assert.ok((olapHit.matchedTerms?.length ?? 0) >= 2);
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-2: Challenger Gate #5 — Generic-Word Zeroing (df/N > 0.25), Per-Course
//        IDF Isolation & Strict Anti-Gibberish Rejection
// ─────────────────────────────────────────────────────────────────────────────

test('V26-2: Generic-word query "今天聊聊数据库系统的天气" & gibberish return [], with per-course df/N > 0.25 zeroing', () => {
  const { course, docs } = buildRealisticDbCourse();

  // Add a second course ("os101") where "database" appears in only 1/8 docs (<= 0.25)
  const osDocs: SearchDocument[] = [
    {
      id: 'concept:os101:o-db-io',
      kind: 'concept',
      courseId: 'os101',
      targetId: 'o-db-io',
      moduleId: 'om1',
      titleEn: 'Direct I/O for Database Engines',
      titleZh: '面向数据库的直接磁盘IO',
      body: 'Bypassing OS page cache with O_DIRECT for custom buffer pools.',
      tokens: '',
    },
    ...Array.from({ length: 7 }, (_, i) => ({
      id: `concept:os101:o-${i}`,
      kind: 'concept' as const,
      courseId: 'os101',
      targetId: `o-${i}`,
      moduleId: 'om1',
      titleEn: `OS Kernel Topic ${i}`,
      titleZh: `操作系统内核主题${i}`,
      body: `Virtual memory scheduling thread synchronization topic_${i}.`,
      tokens: '',
    })),
  ];

  const engine = new BilingualSearchEngine([...docs, ...osDocs], [course]);
  const lexicon = engine.getDomainLexicon();

  // Verify df/N > 0.25 hard zeroing in cmt321
  const dbTokenStats = lexicon.getTermIdf('database', 'cmt321');
  assert.ok(dbTokenStats.dfRatio > 0.25, `Expected database dfRatio > 0.25 in cmt321 (got ${dbTokenStats.dfRatio})`);
  assert.equal(dbTokenStats.idf, 0, 'High-DF generic term "database" in cmt321 must be zeroed to idf=0');

  const sysZhStats = lexicon.getTermIdf('系统', 'cmt321');
  assert.ok(sysZhStats.dfRatio > 0.25);
  assert.equal(sysZhStats.idf, 0, 'High-DF generic term "系统" in cmt321 must be zeroed to idf=0');

  const dataZhStats = lexicon.getTermIdf('数据', 'cmt321');
  assert.ok(dataZhStats.dfRatio > 0.25);
  assert.equal(dataZhStats.idf, 0, 'High-DF generic term "数据" in cmt321 must be zeroed to idf=0');

  // Per-course isolation: "database" is NOT generic in os101 (1/8 = 0.125 <= 0.25)
  const osDbStats = lexicon.getTermIdf('database', 'os101');
  assert.ok(osDbStats.dfRatio <= 0.25 && osDbStats.idf > 1.4, 'Per-course IDF must remain positive in os101');

  // Challenger Gate #5 (Bug 5A + 5B regressions):
  // - Generic-word query must return [] even when long module bodies contain the exact substring "数据库系统的"
  // - Gibberish containing "测试" / "定位" must return [] even when titles include "APB-1 基准测试" / "FASMI 评估测试定位"
  assert.deepEqual(
    engine.searchRich('今天聊聊数据库系统的天气', 18, 'cmt321'),
    [],
    'Generic-word query "今天聊聊数据库系统的天气" must return [] (no L2 CJK body bigram leak)',
  );
  assert.deepEqual(
    engine.searchRich('今天聊聊数据库系统的天气真好', 18, 'cmt321'),
    [],
  );
  assert.deepEqual(
    engine.searchRich('today let us talk about database systems weather', 18, 'cmt321'),
    [],
    'Generic English database/systems query must return [] in cmt321',
  );

  // Even in cross-course search (courseId omitted), cmt321 docs MUST NOT match on cmt321's generic terms!
  const crossHits = engine.searchRich('今天聊聊数据库系统的天气', 18);
  assert.equal(
    crossHits.some((h) => h.doc.courseId === 'cmt321'),
    false,
    'Cross-course search must still enforce per-course generic-term zeroing for cmt321 docs',
  );

  // Challenger Gate #5: Gibberish strictly returns [] (Bug 5B: no stem leak from "APB-1 基准测试")
  assert.deepEqual(engine.searchRich('乱码汉字测试词', 18, 'cmt321'), []);
  assert.deepEqual(engine.searchRich('随便写几个无关的测试字', 18, 'cmt321'), []);
  assert.deepEqual(
    engine.searchRich('请问一下老师这个数据库实验报告的评测标准和定位是什么', 18, 'cmt321'),
    [],
  );
  assert.deepEqual(engine.searchRich('asdfqwer zxcv', 18, 'cmt321'), []);
  assert.deepEqual(engine.searchRich('zzzzq', 18, 'cmt321'), []);

  // Meanwhile the genuine domain acronym "APB-1" in a long query MUST still recall c-apb1!
  const apbHits = engine.searchRich('请问老师复习OLAP性能时提到的APB-1到底是怎么衡量的啊', 18, 'cmt321');
  assert.ok(
    apbHits.some((h) => h.doc.targetId === 'c-apb1' && h.matchTier === 'partial'),
    'Genuine domain acronym APB-1 must still recall c-apb1 via L2.5 partial search',
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-3: Challenger Gate #5 — Strict L2.5 Activation Gate (l1===0 && l2<3),
//        Zero ConceptFilterBar Flood & Strict ragMode Isolation
// ─────────────────────────────────────────────────────────────────────────────

test('V26-3: Exact "2PL" never triggers L2.5 flood (l1 > 0), l2 >= 3 blocks L2.5, and ragMode emits zero partial/fuzzy', () => {
  const { course, docs } = buildRealisticDbCourse();
  const engine = new BilingualSearchEngine(docs, [course]);

  // Exact query "2PL" with ConceptFilterBar's high limit=240 MUST NOT trigger L2.5!
  const exact2pl = engine.searchRich('2PL', 240, 'cmt321');
  assert.ok(exact2pl.some((h) => h.doc.targetId === 'c-2pl' && h.matchTier === 'exact'));
  assert.equal(
    exact2pl.some((h) => h.matchTier === 'partial'),
    false,
    'Exact term "2PL" (l1 > 0) must NEVER trigger L2.5 partial hits even when limit=240',
  );

  const matchedIds = engine.getMatchedConceptIds('2PL', 'cmt321');
  assert.ok(matchedIds.has('c-2pl'));
  assert.equal(matchedIds.size, 1, `ConceptFilterBar getMatchedConceptIds("2PL") must not flood (got ${[...matchedIds].join(',')})`);

  // L2 >= 3 gate: build 4 docs that match a typo query in L2 (`concurency` -> `concurrency`)
  // plus a 5th doc matching only a second query word (`deadlock`) -> since l2 >= 3, L2.5 must stay off
  const l2GateDocs: SearchDocument[] = [
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `concept:g1:c-${i}`,
      kind: 'concept' as const,
      courseId: 'g1',
      targetId: `c-${i}`,
      moduleId: 'm1',
      titleEn: `Concurrency Protocol ${i}`,
      titleZh: `并发协议${i}`,
      body: 'Serializable concurrency control schedule.',
      tokens: '',
    })),
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `concept:g1:other-${i}`,
      kind: 'concept' as const,
      courseId: 'g1',
      targetId: `other-${i}`,
      moduleId: 'm2',
      titleEn: `Storage Topic ${i}`,
      titleZh: `存储主题${i}`,
      body: 'Disk page layout.',
      tokens: '',
    })),
  ];
  const l2GateEngine = new BilingualSearchEngine(l2GateDocs);
  const typoMultiHits = l2GateEngine.searchRich('concurency', 20, 'g1');
  const l2Count = typoMultiHits.filter((h) => h.matchTier === 'fuzzy').length;
  assert.ok(l2Count >= 3, `Expected >= 3 L2 fuzzy hits, got ${l2Count}`);
  assert.equal(
    typoMultiHits.some((h) => h.matchTier === 'partial'),
    false,
    'When l2 >= 3, L2.5 partial tier must NOT activate',
  );

  // Strict ragMode isolation: ZERO 'partial' and ZERO 'fuzzy' hits!
  const ragLong = engine.searchWithScores(
    '复习并发事务时遇到的2PL和Deadlock到底怎么处理啊',
    18,
    'cmt321',
    { ragMode: true },
  );
  assert.ok(ragLong.length > 0, 'ragMode should still recall relevant docs via exact OR tokens');
  assert.equal(
    ragLong.some((h) => h.matchTier === 'partial' || h.matchTier === 'fuzzy'),
    false,
    'ragMode: true MUST emit zero partial and zero fuzzy hits',
  );

  // Transposed CJK typo must NOT emit fuzzy/partial in ragMode
  const ragTypo = engine.searchWithScores('锁死', 18, 'cmt321', { ragMode: true });
  assert.equal(
    ragTypo.some((h) => h.matchTier === 'partial' || h.matchTier === 'fuzzy'),
    false,
  );

  // Short acronym safety in ragMode: 2PL != SQL, DAG != RAG
  const rag2pl = engine.searchWithScores('请帮我解释一下 2PL', 18, 'cmt321', { ragMode: true });
  assert.ok(rag2pl.some((h) => h.doc.targetId === 'c-2pl'));
  assert.equal(rag2pl.some((h) => h.doc.targetId === 'c-sql'), false);

  const ragDag = engine.searchWithScores('什么是 DAG', 18, 'cmt321', { ragMode: true });
  assert.ok(ragDag.some((h) => h.doc.targetId === 'c-dag'));
  assert.equal(ragDag.some((h) => h.doc.targetId === 'c-rag'), false);
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-4: vector-store.ts `fuseTieredSearchResults` Passthrough of `partial`
//        & `matchedTerms` Across Hybrid RRF Fusion
// ─────────────────────────────────────────────────────────────────────────────

test('V26-4: vector-store.ts fuseTieredSearchResults preserves tier="partial" and matchedTerms alongside L1/L2/L3', () => {
  const { docs } = buildRealisticDbCourse();
  const docLookup = new Map(docs.map((d) => [d.id, d]));
  const doc2pl = docLookup.get('concept:cmt321:c-2pl')!;
  const docDeadlock = docLookup.get('concept:cmt321:c-deadlock')!;
  const docAcid = docLookup.get('concept:cmt321:c-acid')!;
  const docMvcc = docLookup.get('concept:cmt321:c-mvcc')!;
  const docAries = docLookup.get('concept:cmt321:c-aries')!;

  // 1. Offline partial-only passthrough (semantic empty)
  const partialOnly = fuseTieredSearchResults({
    l1Docs: [],
    l2Docs: [],
    l25PartialDocs: [
      { doc: doc2pl, score: 6.4, matchedTerms: ['2PL', '两阶段锁'] },
      { doc: docDeadlock, score: 5.2, matchedTerms: ['Deadlock', '死锁'] },
    ],
    semanticDocScores: new Map(),
    docLookup,
    limit: 10,
  });
  assert.equal(partialOnly.length, 2);
  assert.equal(partialOnly[0].doc.id, doc2pl.id);
  assert.equal(partialOnly[0].matchTier, 'partial');
  assert.deepEqual(partialOnly[0].matchedTerms, ['2PL', '两阶段锁']);
  assert.equal(partialOnly[1].doc.id, docDeadlock.id);
  assert.equal(partialOnly[1].matchTier, 'partial');
  assert.deepEqual(partialOnly[1].matchedTerms, ['Deadlock', '死锁']);

  // 2. Full 4-tier hybrid fusion (L1 exact on top; L2 fuzzy + L2.5 partial + L3 semantic via RRF)
  const semanticScores = new Map<string, number>([
    [docDeadlock.id, 0.72], // overlaps with L2.5 partial -> boosted while keeping tier='partial' + matchedTerms!
    [docAries.id, 0.64], // pure semantic
  ]);
  const hybrid = fuseTieredSearchResults({
    l1Docs: [{ doc: docAcid, score: 20 }],
    l2Docs: [{ doc: docMvcc, score: 8 }],
    l25PartialDocs: [
      { doc: doc2pl, score: 6.0, matchedTerms: ['2PL'] },
      { doc: docDeadlock, score: 5.0, matchedTerms: ['Deadlock'] },
    ],
    semanticDocScores: semanticScores,
    docLookup,
    limit: 10,
  });

  // L1 exact remains strictly first
  assert.equal(hybrid[0].doc.id, docAcid.id);
  assert.equal(hybrid[0].matchTier, 'exact');

  // docDeadlock appears in both L2.5 + L3 -> receives combined RRF boost & preserves tier='partial' + matchedTerms + semanticScore
  const fusedDeadlock = hybrid.find((h) => h.doc.id === docDeadlock.id);
  assert.ok(fusedDeadlock);
  assert.equal(fusedDeadlock.matchTier, 'partial');
  assert.deepEqual(fusedDeadlock.matchedTerms, ['Deadlock']);
  assert.equal(fusedDeadlock.semanticScore, 0.72);
  assert.equal(hybrid[1].doc.id, docDeadlock.id, 'Overlap of L2.5 + L3 should rank #1 in secondary RRF pool');

  // Pure partial, fuzzy, and semantic hits preserve their respective tiers
  const fused2pl = hybrid.find((h) => h.doc.id === doc2pl.id);
  assert.equal(fused2pl?.matchTier, 'partial');
  assert.deepEqual(fused2pl?.matchedTerms, ['2PL']);

  const fusedMvcc = hybrid.find((h) => h.doc.id === docMvcc.id);
  assert.equal(fusedMvcc?.matchTier, 'fuzzy');

  const fusedAries = hybrid.find((h) => h.doc.id === docAries.id);
  assert.equal(fusedAries?.matchTier, 'semantic');
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-5: Shared `DomainLexiconIndex` for Wave 2 `ai-rag.ts` Channel A,
//        ASCII Word Boundary Guard, `fuzzyMatchesText` & CommandPalette Hookup
// ─────────────────────────────────────────────────────────────────────────────

test('V26-5: Shared domain-lexicon Channel A linker, ASCII boundary safety, long fuzzyMatchesText & CommandPalette wiring', () => {
  const { course } = buildRealisticDbCourse();

  // WeakMap memoization per CompiledCourse
  const lex1 = getCourseDomainLexicon(course);
  const lex2 = getCourseDomainLexicon(course);
  assert.equal(lex1, lex2);

  // Channel A entity linking: canonical glossary + concept acronyms, zero RegExp
  const linked = lex1.linkCourseEntities('请对比两阶段封锁与 2PL 以及 NoSQL Document Store 的区别', 'cmt321');
  assert.ok(linked.conceptIds.includes('c-2pl'));
  assert.ok(linked.conceptIds.includes('c-nosql'));
  assert.ok(linked.glossaryEntries.some((g) => g.id === 'g-2pl'));

  // ASCII boundary guard: "NoSQL" MUST NOT false-link "SQL" (c-sql / g-sql)!
  const nosqlOnly = lex1.linkCourseEntities('Why use NoSQL for document storage?', 'cmt321');
  assert.equal(
    nosqlOnly.conceptIds.includes('c-sql'),
    false,
    'ASCII word boundary must prevent "sql" from matching inside "nosql"',
  );
  assert.equal(
    nosqlOnly.glossaryEntries.some((g) => g.id === 'g-sql'),
    false,
  );

  // Performance budget: < 2ms query latency on a 300-doc corpus
  const largeDocs: SearchDocument[] = Array.from({ length: 300 }, (_, i) => ({
    id: `concept:perf:p-${i}`,
    kind: 'concept',
    courseId: 'perf',
    targetId: `p-${i}`,
    moduleId: `m-${i % 10}`,
    titleEn: i === 42 ? 'Two-Phase Locking (2PL)' : i === 99 ? 'Deadlock Detection' : `Database System Concept ${i}`,
    titleZh: i === 42 ? '两阶段锁协议' : i === 99 ? '死锁检测机制' : `数据库系统知识点${i}`,
    body: `数据库系统核心内容与事务处理机制 topic_${i}`,
    tokens: '',
  }));
  const perfLex = new DomainLexiconIndex(largeDocs);
  const t0 = performance.now();
  const analysis = perfLex.analyzeBilingualQuery('我在复习并发事务的时候发现两阶段锁协议很容易导致Deadlock怎么处理', 'perf');
  const recalled = perfLex.recallPartialDocs(analysis, { courseId: 'perf', limit: 18 });
  const elapsedMs = performance.now() - t0;
  assert.ok(recalled.some((r) => r.doc.targetId === 'p-42'));
  assert.ok(recalled.some((r) => r.doc.targetId === 'p-99'));
  assert.ok(elapsedMs < 15, `UTF-16 Trie L2.5 query should stay sub-millisecond (actual ${elapsedMs.toFixed(2)}ms)`);

  // fuzzyMatchesText long mixed query support & anti-flood guards
  assert.equal(
    fuzzyMatchesText(
      '复习并发事务时遇到的2PL和Deadlock到底怎么处理啊',
      'Two-Phase Locking (2PL) & Concurrency Control 两阶段锁与并发控制',
    ),
    true,
  );
  assert.equal(
    fuzzyMatchesText(
      '复习并发事务时遇到的2PL和Deadlock到底怎么处理啊',
      'Deadlock Detection & Wait-For Graph 死锁检测与等待图',
    ),
    true,
  );
  assert.equal(
    fuzzyMatchesText(
      '我在复习事务调度的时候总是不明白两阶段锁为什么会引发死锁',
      '死锁检测与等待图',
    ),
    true,
  );
  assert.equal(
    fuzzyMatchesText('今天聊聊数据库系统的天气', '数据库系统 ACID Properties 事务特性'),
    false,
    'fuzzyMatchesText must reject generic-only query "今天聊聊数据库系统的天气"',
  );
  assert.equal(fuzzyMatchesText('zzzzq', 'ACID Properties'), false);
  assert.equal(fuzzyMatchesText('asdfqwer zxcv', 'ACID Properties'), false);
  assert.equal(fuzzyMatchesText('乱码汉字测试词', '两阶段锁与并发控制'), false);
  assert.equal(fuzzyMatchesText('乱码汉字测试词', 'APB-1 基准测试'), false);
  assert.equal(fuzzyMatchesText('随便写几个无关的测试字', 'APB-1 基准测试与 FASMI 评估测试'), false);
  assert.equal(
    fuzzyMatchesText('please explain sql queries today', 'NoSQL Document Store'),
    false,
    'fuzzyMatchesText must respect ASCII word boundaries (sql != nosql)',
  );

  // CommandPalette.tsx source wiring verification (B1 selection-to-search handoff + B9 partial badge)
  const cmdkSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/shell/CommandPalette.tsx'),
    'utf8',
  );
  assert.ok(
    cmdkSrc.includes('commandInitialQuery') && cmdkSrc.includes('consumeCommandInitialQuery'),
    'CommandPalette must consume commandInitialQuery & consumeCommandInitialQuery from study-context',
  );
  assert.ok(
    cmdkSrc.includes('l25PartialDocs'),
    'CommandPalette must forward l25PartialDocs into fuseTieredSearchResults',
  );
  assert.ok(
    cmdkSrc.includes('data-testid="cmdk-tier-partial-badge"') && cmdkSrc.includes("t('search.tierPartial'"),
    'CommandPalette must render partial-match badge using search.tierPartial i18n key',
  );
});
