import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  CompiledCompareBlock,
  CompiledConceptBlock,
  CompiledCourse,
  CompiledExam,
  CompiledModule,
  CompiledQuestion,
  Priority,
  SearchDocument,
} from '@schema/index';
import {
  computeCourseTopology,
  computeSubsetLayers,
  formatTopologySummary,
  getConceptTopologyNeighborhood,
} from '@/lib/concept-topology';
import {
  DEFAULT_CONCEPT_FILTER,
  type ConceptFilterState,
} from '@/lib/concept-filter';
import {
  SHORTCUT_GROUPS,
  isShortcutBlockedTarget,
} from '@/lib/shortcuts';
import {
  GLOBAL_MEMORY_COURSE_ID,
  LS_FALLBACK_KEY,
  loadAllProgress,
  mergeProgressSnapshots,
  normalizeAiThreadRecord,
  normalizeConceptProgressRecord,
  persistFallbackSnapshot,
  type AiMemoryRecord,
  type AiThreadRecord,
  type ConceptAnnotationRecord,
  type ConceptCollectionRecord,
  type ConceptProgressRecord,
  type ExamAttemptRecord,
  type ProgressImportSnapshot,
  type ProgressSnapshot,
  type StoredFsrsCard,
  type WrongItemRecord,
} from '@/engine/db';
import {
  getLastHydratedLocalSnapshot,
  inspectStoredMountHandle,
  mountNewLocalFile,
  setLocalFileOnlyMode,
  supportsLocalFileMount,
  unmountLocalFile,
  writeSnapshotToMountedFile,
} from '@/engine/local-file-mount';
import { buildModularSnapshotPayload } from '@/engine/sync';
import { buildAiStudyPackMarkdown } from '@/engine/export-ai-pack';
import { buildAiRagContext } from '@/engine/ai-rag';
import { BilingualSearchEngine } from '@/engine/search';
import {
  computeDrawerPushOffset,
  getMaxDrawerWidth,
  getViewportTier,
} from '@/engine/study-context';

// ─────────────────────────────────────────────────────────────────────────────
// Realistic Multi-Module CMT321-like DAG Fixture
// ─────────────────────────────────────────────────────────────────────────────

function makeConcept(
  id: string,
  moduleId: string,
  titleEn: string,
  titleZh: string,
  prereqs: string[] = [],
  priority: Priority = 'core',
  bodyEn = '',
  bodyZh = '',
): CompiledConceptBlock {
  const plainEn = bodyEn || `${titleEn} formal mechanism and properties in module ${moduleId}.`;
  const plainZh = bodyZh || `${titleZh}的核心机制与考试辨析要点（所属模块 ${moduleId}）。`;
  return {
    type: 'concept',
    id,
    moduleId,
    titleEn,
    titleZh,
    priority,
    prereqs,
    enHtml: `<p>${plainEn}</p>`,
    zhHtml: `<p>${plainZh}</p>`,
    plainTextEn: plainEn,
    plainTextZh: plainZh,
    clozeItems: [],
  };
}

function makeModule(
  id: string,
  order: number,
  titleEn: string,
  titleZh: string,
  concepts: CompiledConceptBlock[],
  compares: CompiledCompareBlock[] = [],
): CompiledModule {
  return {
    meta: {
      id,
      order,
      estimatedMinutes: 45,
      title: { en: titleEn, zh: titleZh },
      summary: { en: titleEn, zh: titleZh },
      objectives: [],
      prerequisites: [],
      sources: [],
    },
    courseId: 'cmt321',
    blocks: [...concepts, ...compares],
    toc: [],
    conceptIds: concepts.map((c) => c.id),
  };
}

function makeCmt321TopologyCourse(): CompiledCourse {
  // Module 1 (order 1): Unrelated ER modeling nodes (including global L1 noise)
  const m1Root = makeConcept('m1-er-root', 'm1', 'ER Model', 'ER 实体联系模型', []);
  const m1L1Noise = makeConcept(
    'm1-eer-l1',
    'm1',
    'Enhanced ER Specialization',
    '扩展 ER 特化继承',
    ['m1-er-root'],
  );

  // Module 3 (order 3): Concurrency Control (shared-parent siblings + same-layer peers)
  const m3Root = makeConcept('m3-cc-root', 'm3', 'Concurrency Control', '并发控制基础', []);
  const m3PessOpt = makeConcept(
    'm3-pess-opt',
    'm3',
    'Pessimistic vs Optimistic CC',
    '悲观与乐观并发控制',
    ['m3-cc-root'],
  );
  const m3TsRoot = makeConcept(
    'm3-ts-root',
    'm3',
    'Timestamp Ordering Basics',
    '时间戳排序基础',
    ['m3-cc-root'],
  );
  // Shared-parent siblings at L2 (all under m3-pess-opt):
  const m3Locks = makeConcept(
    'm3-2pl',
    'm3',
    'Two-Phase Locking (2PL)',
    '两阶段锁协议',
    ['m3-pess-opt'],
    'core',
    '2PL acquires all locks before releasing any lock, guaranteeing conflict serializability.',
    '两阶段锁（2PL）分为增长与缩减两阶段，保证冲突可串行化但可能死锁。',
  );
  const m3Bto = makeConcept(
    'm3-bto',
    'm3',
    'Basic Timestamp Ordering (BTO)',
    '基本时间戳排序协议',
    ['m3-pess-opt'],
    'core',
    'BTO assigns transaction timestamps to avoid deadlocks via abort/restart.',
    '基本时间戳排序（BTO）通过读写时间戳防止死锁，但可能出现级联回滚与饥饿。',
  );
  const m3Occ = makeConcept(
    'm3-occ',
    'm3',
    'Optimistic Concurrency Control (OCC)',
    '乐观并发控制验证协议',
    ['m3-pess-opt'],
    'core',
    'OCC executes in read, validation, and write phases assuming low conflict.',
    '乐观并发控制（OCC）分为读、验证、写三阶段，适合读多写少低冲突场景。',
  );
  // Same-layer (L2) same-module (M3) peer with DIFFERENT direct parent (m3-ts-root):
  const m3Thomas = makeConcept(
    'm3-thomas-write',
    'm3',
    'Thomas Write Rule',
    '托马斯写规则',
    ['m3-ts-root'],
    'important',
    'Thomas Write Rule ignores obsolete writes to allow view-serializable schedules.',
    '托马斯写规则忽略过时写操作，支持视图可串行化并减少不必要回滚。',
  );

  // Module 4 (order 4): Recovery evolution chain + shared-parent siblings at L3
  const m4Recovery = makeConcept('m4-recovery', 'm4', 'Database Recovery', '数据库恢复基础', []);
  const m4Wal = makeConcept('m4-wal', 'm4', 'Write-Ahead Logging (WAL)', '预写式日志 WAL', [
    'm4-recovery',
  ]);
  const m4Checkpoints = makeConcept('m4-checkpoints', 'm4', 'Checkpoints', '检查点机制', [
    'm4-wal',
  ]);
  const m4Deferred = makeConcept(
    'm4-deferred',
    'm4',
    'Deferred Update (NO-UNDO/REDO)',
    '延迟更新恢复',
    ['m4-checkpoints'],
  );
  const m4Immediate = makeConcept(
    'm4-immediate',
    'm4',
    'Immediate Update (UNDO/REDO)',
    '立即更新恢复',
    ['m4-checkpoints'],
  );
  const m4Aries = makeConcept(
    'm4-aries',
    'm4',
    'ARIES Recovery Algorithm',
    'ARIES 恢复算法',
    ['m4-checkpoints'],
    'core',
    'ARIES uses Analysis, Redo (repeating history), and Undo with CLRs.',
    'ARIES 包含分析、重做历史与撤销三阶段，使用 CLR 保证幂等恢复。',
  );

  // Module 7 (order 7): Unrelated Distributed Tx nodes at L1 & L2
  const m7DistRoot = makeConcept('m7-dist-root', 'm7', 'Distributed DBMS', '分布式数据库基础', []);
  const m7FragL1 = makeConcept('m7-frag-l1', 'm7', 'Data Fragmentation', '数据分片策略', [
    'm7-dist-root',
  ]);
  const m7TwoPcL2 = makeConcept(
    'm7-2pc-l2',
    'm7',
    'Two-Phase Commit (2PC)',
    '两阶段提交协议',
    ['m7-frag-l1'],
  );
  const m7SharedCompareL2 = makeConcept(
    'm7-dist-occ-l2',
    'm7',
    'Distributed OCC Validation',
    '分布式乐观验证',
    ['m7-frag-l1'],
  );

  // Modules 11 -> 12 -> 13: Multi-hop cross-module evolution chain (6 nodes, L0..L5)
  const m11Inmon = makeConcept('m11-inmon', 'm11', 'Inmon Data Warehouse', 'Inmon 数据仓库架构', []);
  const m11DimModel = makeConcept(
    'm11-dim-model',
    'm11',
    'Dimensional Modeling',
    '维度建模（星型/雪花）',
    ['m11-inmon'],
  );
  const m12OlapCube = makeConcept(
    'm12-olap-cube',
    'm12',
    'OLAP Data Cube',
    'OLAP 多维数据立方体',
    ['m11-dim-model'],
  );
  const m12MolapRolap = makeConcept(
    'm12-molap-rolap',
    'm12',
    'MOLAP vs ROLAP Storage',
    'MOLAP 与 ROLAP 存储架构',
    ['m12-olap-cube'],
  );
  const m12Sql2011 = makeConcept(
    'm12-sql2011',
    'm12',
    'SQL:2011 OLAP Extensions',
    'SQL:2011 窗口与分组扩展',
    ['m12-molap-rolap'],
  );
  const m13Mining = makeConcept(
    'm13-mining',
    'm13',
    'Data Mining Association Rules',
    '数据挖掘关联规则',
    ['m12-sql2011'],
  );

  const cmpCc: CompiledCompareBlock = {
    type: 'compare',
    id: 'cmp-cc-protocols',
    title: '2PL vs BTO vs OCC 并发控制对比',
    conceptIds: ['m3-2pl', 'm3-bto', 'm3-occ'],
    headers: ['2PL', 'BTO', 'OCC'],
    rows: [
      {
        dimension: '死锁风险',
        cellsHtml: ['<p>可能死锁</p>', '<p>无死锁</p>', '<p>无死锁</p>'],
        isKeyDiff: true,
      },
    ],
  };

  // Explicit cross-module ComparisonMatrix linking m3-occ and m7-dist-occ-l2 at L2
  const cmpCrossOcc: CompiledCompareBlock = {
    type: 'compare',
    id: 'cmp-local-vs-dist-occ',
    title: '单机 OCC vs 分布式 OCC',
    conceptIds: ['m3-occ', 'm7-dist-occ-l2'],
    headers: ['单机 OCC', '分布式 OCC'],
    rows: [
      {
        dimension: '全局验证',
        cellsHtml: ['<p>本地验证</p>', '<p>协调者跨节点验证</p>'],
        isKeyDiff: true,
      },
    ],
  };

  const modules: CompiledModule[] = [
    makeModule('m1', 1, 'ER Modeling', 'ER 建模', [m1Root, m1L1Noise]),
    makeModule(
      'm3',
      3,
      'Concurrency Control',
      '并发控制',
      [m3Root, m3PessOpt, m3TsRoot, m3Locks, m3Bto, m3Occ, m3Thomas],
      [cmpCc, cmpCrossOcc],
    ),
    makeModule('m4', 4, 'Recovery', '故障恢复', [
      m4Recovery,
      m4Wal,
      m4Checkpoints,
      m4Deferred,
      m4Immediate,
      m4Aries,
    ]),
    makeModule('m7', 7, 'Distributed DBMS', '分布式数据库', [
      m7DistRoot,
      m7FragL1,
      m7TwoPcL2,
      m7SharedCompareL2,
    ]),
    makeModule('m11', 11, 'Data Warehousing', '数据仓库', [m11Inmon, m11DimModel]),
    makeModule('m12', 12, 'OLAP Systems', 'OLAP 分析', [m12OlapCube, m12MolapRolap, m12Sql2011]),
    makeModule('m13', 13, 'Data Mining', '数据挖掘', [m13Mining]),
  ];

  const allConcepts = modules.flatMap((m) =>
    m.blocks.filter((b): b is CompiledConceptBlock => b.type === 'concept'),
  );

  const conceptsMap: CompiledCourse['concepts'] = {};
  for (const mod of modules) {
    for (const blk of mod.blocks) {
      if (blk.type !== 'concept') continue;
      const relatedComparisons: CompiledCompareBlock[] = [];
      if (cmpCc.conceptIds.includes(blk.id)) relatedComparisons.push(cmpCc);
      if (cmpCrossOcc.conceptIds.includes(blk.id)) relatedComparisons.push(cmpCrossOcc);
      conceptsMap[blk.id] = {
        concept: blk,
        moduleTitle: mod.meta.title,
        relatedComparisons,
        relatedQuestionIds: blk.id === 'm3-2pl' ? ['exam-1:q-2pl'] : [],
      };
    }
  }

  const q2pl: CompiledQuestion = {
    id: 'q-2pl',
    examId: 'exam-1',
    courseId: 'cmt321',
    type: 'single_choice',
    marks: 4,
    estimatedSec: 60,
    cognitiveLevel: 'analysis',
    conceptIds: ['m3-2pl'],
    stemHtml: '<p>Which CC protocol can suffer from deadlock?</p>',
    stemPlain: 'Which CC protocol can suffer from deadlock?',
    options: [
      { key: 'A', html: '<p>2PL</p>', plainText: '2PL', rationaleHtml: '<p>2PL 可能产生死锁。</p>' },
      { key: 'B', html: '<p>BTO</p>', plainText: 'BTO', rationaleHtml: '<p>BTO 无死锁。</p>' },
    ],
    answer: ['A'],
    explanationHtml: '<p>2PL 等待锁可能成环导致死锁。</p>',
    hints: [],
  };
  const qAries: CompiledQuestion = {
    id: 'q-aries',
    examId: 'exam-2',
    courseId: 'cmt321',
    type: 'single_choice',
    marks: 4,
    estimatedSec: 60,
    cognitiveLevel: 'understanding',
    conceptIds: ['m4-aries'],
    stemHtml: '<p>Which phase comes first in ARIES?</p>',
    stemPlain: 'Which phase comes first in ARIES?',
    options: [
      { key: 'A', html: '<p>Analysis</p>', plainText: 'Analysis', rationaleHtml: '<p>分析阶段最先执行。</p>' },
      { key: 'B', html: '<p>Undo</p>', plainText: 'Undo', rationaleHtml: '<p>撤销在最后。</p>' },
    ],
    answer: ['A'],
    explanationHtml: '<p>ARIES 顺序为 Analysis -> Redo -> Undo。</p>',
    hints: [],
  };

  const exams: CompiledExam[] = [
    {
      id: 'exam-1',
      courseId: 'cmt321',
      title: '并发控制测验',
      modeDefault: 'practice',
      timeLimitMinutes: 30,
      passingPercent: 70,
      totalMarks: 4,
      questions: [q2pl],
    },
    {
      id: 'exam-2',
      courseId: 'cmt321',
      title: '故障恢复测验',
      modeDefault: 'practice',
      timeLimitMinutes: 30,
      passingPercent: 70,
      totalMarks: 4,
      questions: [qAries],
    },
  ];

  const searchDocs: SearchDocument[] = allConcepts.map((c) => ({
    id: `concept:cmt321:${c.id}`,
    kind: 'concept',
    courseId: 'cmt321',
    targetId: c.id,
    moduleId: c.moduleId,
    titleEn: c.titleEn,
    titleZh: c.titleZh,
    body: `${c.plainTextEn} ${c.plainTextZh}`,
    priority: c.priority,
    tokens: '',
  }));

  return {
    meta: {
      id: 'cmt321',
      code: 'CMT321',
      title: { en: 'Advanced Database Systems', zh: '高级数据库系统' },
      description: { en: 'CMT321 fixture', zh: 'CMT321 拓扑夹具' },
      defaultLanguageMode: 'en_zh',
      sources: [],
      glossary: [],
    },
    modules,
    exams,
    concepts: conceptsMap,
    glossary: {},
    searchDocs,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Concept Topology: Evolution Chains, Shared-Parent Siblings & Zero Global Noise
// ─────────────────────────────────────────────────────────────────────────────

test('1. concept-topology: multi-hop evolution chains, shared-parent siblings, and strict zero-pollution same-layer peers', () => {
  const course = makeCmt321TopologyCourse();

  // Memoized WeakMap singleton per CompiledCourse
  const topo1 = computeCourseTopology(course);
  const topo2 = computeCourseTopology(course);
  assert.strictEqual(topo1, topo2);
  assert.equal(topo1.maxLayer, 5);
  assert.equal(topo1.layers.get('m11-inmon'), 0);
  assert.equal(topo1.layers.get('m12-molap-rolap'), 3);
  assert.equal(topo1.layers.get('m13-mining'), 5);

  // Subset helper produces identical longest-path layers for full subset
  const subsetLayers = computeSubsetLayers(course, new Set(Object.keys(course.concepts)));
  assert.equal(subsetLayers.get('m4-aries'), 3);
  assert.equal(subsetLayers.get('m13-mining'), 5);

  // 1a. Multi-hop cross-module evolution: 3-hop ancestors + 2-hop cross-module descendants
  const olapNb = getConceptTopologyNeighborhood(course, 'm12-molap-rolap')!;
  assert.ok(olapNb);
  assert.equal(olapNb.layer, 3);
  assert.deepEqual(olapNb.ancestorChain, ['m11-inmon', 'm11-dim-model', 'm12-olap-cube']);
  assert.deepEqual(olapNb.descendantChain, ['m12-sql2011', 'm13-mining']);

  // 1b. Recovery shared-parent cluster: Checkpoints -> Deferred | Immediate | ARIES
  const ariesNb = getConceptTopologyNeighborhood(course, 'm4-aries')!;
  assert.equal(ariesNb.layer, 3);
  assert.deepEqual(ariesNb.ancestorChain, ['m4-recovery', 'm4-wal', 'm4-checkpoints']);
  assert.deepEqual(ariesNb.sharedParentSiblings.sort(), ['m4-deferred', 'm4-immediate']);
  // Must NOT pull unrelated L3 node `m12-molap-rolap` into sameLayerPeers!
  assert.equal(ariesNb.sameLayerPeers.includes('m12-molap-rolap'), false);

  // 1c. Concurrency Control L2 cluster: shared-parent siblings + same-layer same-module peer
  const twoPlNb = getConceptTopologyNeighborhood(course, 'm3-2pl')!;
  assert.equal(twoPlNb.layer, 2);
  assert.deepEqual(twoPlNb.sharedParentSiblings.sort(), ['m3-bto', 'm3-occ']);
  // Thomas Write Rule is same-layer (L2) and same-module (M3) with a different parent -> sameLayerPeers!
  assert.deepEqual(twoPlNb.sameLayerPeers, ['m3-thomas-write']);
  // Unrelated global L2 nodes from M7 & M12 MUST NOT pollute siblings or peers!
  assert.equal(twoPlNb.sameLayerPeers.includes('m7-2pc-l2'), false);
  assert.equal(twoPlNb.sameLayerPeers.includes('m12-olap-cube'), false);

  // 1d. Cross-module same-layer peer IS allowed ONLY when sharing a ComparisonMatrix
  const occNb = getConceptTopologyNeighborhood(course, 'm3-occ')!;
  assert.ok(occNb.sameLayerPeers.includes('m7-dist-occ-l2'));
  assert.ok(occNb.sameLayerPeers.includes('m3-thomas-write'));
  assert.equal(occNb.sameLayerPeers.includes('m7-2pc-l2'), false);
  assert.equal(occNb.sameLayerPeers.includes('m12-olap-cube'), false);

  // 1e. L1 unrelated global nodes MUST NOT pollute M3 L1 node
  const pessOptNb = getConceptTopologyNeighborhood(course, 'm3-pess-opt')!;
  assert.equal(pessOptNb.layer, 1);
  assert.equal(pessOptNb.sameLayerPeers.includes('m1-eer-l1'), false);
  assert.equal(pessOptNb.sameLayerPeers.includes('m7-frag-l1'), false);
  assert.equal(pessOptNb.sameLayerPeers.includes('m11-dim-model'), false);

  // 1f. L0 root nodes strictly have empty sameLayerPeers (never dump global L0 roots)
  const rootNb = getConceptTopologyNeighborhood(course, 'm4-recovery')!;
  assert.equal(rootNb.layer, 0);
  assert.deepEqual(rootNb.sameLayerPeers, []);

  // 1g. formatTopologySummary emits concise 3-line Chinese evolution + sibling map
  const summary = formatTopologySummary(twoPlNb, course);
  const lines = summary.split('\n');
  assert.equal(lines.length, 3);
  assert.ok(lines[0].startsWith('演进上游'));
  assert.ok(lines[1].startsWith('演进下游'));
  assert.ok(lines[2].startsWith('同列/同父易混对比节点'));
  assert.ok(lines[2].includes('基本时间戳排序协议'));
  assert.ok(lines[2].includes('托马斯写规则'));
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Upgraded ai-rag.ts: Topology Injection, Sibling Weighting, Cross-Module Pinned & Annotations
// ─────────────────────────────────────────────────────────────────────────────

test('2. ai-rag: topology summary injection, exam_trap sibling weighting, cross-module pinnedConceptIds & annotations', () => {
  const course = makeCmt321TopologyCourse();
  const engine = new BilingualSearchEngine(course.searchDocs);

  const annotationsMap: Record<string, ConceptAnnotationRecord[]> = {
    'm3-2pl': [
      {
        id: 'ann-2pl-1',
        quote: 'Basic 2PL guarantees conflict serializability',
        question: '为什么 2PL 仍会发生级联回滚？',
        answerExcerpt: '因为读脏数据后若写事务回滚，基础 2PL 允许提前释放写锁，需要 Strict 2PL 避免。',
        createdAt: '2026-03-01T10:00:00.000Z',
      },
    ],
  };

  // 2a. exam_trap mode on m3-2pl boosts confusable siblings (BTO, OCC) + injects topology + annotations
  const examTrapRag = buildAiRagContext({
    course,
    searchEngine: engine,
    userQuery: '帮我辨析一下这个协议的高频考试陷阱',
    seed: { conceptId: 'm3-2pl' },
    promptModeId: 'exam_trap',
    contextDepth: 'standard',
    enableNoteRag: true,
    getConceptAnnotations: (cid) => annotationsMap[cid] ?? [],
  });

  assert.ok(examTrapRag.turnContextBlock.includes('【知识拓扑脉络（演进与同列易混）】'));
  assert.ok(examTrapRag.turnContextBlock.includes('演进上游'));
  assert.ok(examTrapRag.turnContextBlock.includes('同列/同父易混对比节点'));
  assert.ok(examTrapRag.turnContextBlock.includes('【同列/同父易混节点速览（用于精准对比辨析）】'));
  assert.ok(examTrapRag.turnContextBlock.includes('结构化问答批注'));
  assert.ok(examTrapRag.turnContextBlock.includes('Strict 2PL'));
  assert.ok(examTrapRag.diagnostics.topologySiblings.includes('m3-bto'));
  assert.ok(examTrapRag.diagnostics.topologySiblings.includes('m3-occ'));
  assert.ok(examTrapRag.diagnostics.topologyAncestors.includes('m3-pess-opt'));
  assert.ok(examTrapRag.citedConcepts.some((c) => c.conceptId === 'm3-bto'));
  assert.ok(examTrapRag.citedConcepts.some((c) => c.conceptId === 'm3-occ'));

  // 2b. Cross-module pinnedConceptIds carryover across M4 + M11 + M12
  const crossModuleRag = buildAiRagContext({
    course,
    searchEngine: engine,
    userQuery: '把数据仓库、OLAP 与恢复机制放在一起串讲一下',
    seed: { conceptId: 'm4-aries' },
    pinnedConceptIds: ['m11-dim-model', 'm12-olap-cube'],
    promptModeId: 'tutor_balanced',
    contextDepth: 'deep',
    enableNoteRag: true,
  });

  assert.equal(crossModuleRag.diagnostics.pinnedConceptCount, 2);
  assert.ok(crossModuleRag.turnContextBlock.includes('【跨章节置顶携带知识点（共 2 项）】'));
  assert.ok(crossModuleRag.turnContextBlock.includes('维度建模（星型/雪花）'));
  assert.ok(crossModuleRag.turnContextBlock.includes('OLAP 多维数据立方体'));
  assert.ok(crossModuleRag.turnContextBlock.includes('跨章先修桥接'));
  assert.ok(crossModuleRag.citedConcepts.some((c) => c.conceptId === 'm11-dim-model'));
  assert.ok(crossModuleRag.citedConcepts.some((c) => c.conceptId === 'm12-olap-cube'));
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. ConceptAnnotationRecord Normalization & Preservation Across Partial Imports
// ─────────────────────────────────────────────────────────────────────────────

test('3. db: ConceptAnnotationRecord normalization, flags_collections preservation, and mastery_notes dedup merge', () => {
  const ann1: ConceptAnnotationRecord = {
    id: 'ann-1',
    quote: '  WAL rule  ',
    question: '  必须先写日志吗？ ',
    answerExcerpt: '  是的，刷脏页前必须先落盘日志记录。 ',
    sourceThreadId: 'thr-a',
    createdAt: '2026-03-01T08:00:00.000Z',
  };
  const ann2: ConceptAnnotationRecord = {
    id: 'ann-2',
    answerExcerpt: 'CLR 记录撤销操作本身，避免重复 undo。',
    createdAt: '2026-03-02T08:00:00.000Z',
  };

  // Normalization strips invalid entries, trims strings, and deduplicates by id
  const normalized = normalizeConceptProgressRecord({
    key: 'cmt321:m4-aries',
    courseId: 'cmt321',
    conceptId: 'm4-aries',
    status: 'level_3',
    note: '核心三阶段',
    flagColor: 'red',
    flagged: true,
    annotations: [
      ann1,
      { id: '', answerExcerpt: 'invalid empty id', createdAt: '2026-03-01T00:00:00.000Z' },
      { id: 'ann-bad', answerExcerpt: '   ', createdAt: '2026-03-01T00:00:00.000Z' },
      { ...ann1, answerExcerpt: '更新后的 WAL 规则摘要。' },
    ],
    updatedAt: '2026-03-01T09:00:00.000Z',
  });
  assert.equal(normalized.annotations?.length, 1);
  assert.equal(normalized.annotations?.[0].quote, 'WAL rule');
  assert.equal(normalized.annotations?.[0].answerExcerpt, '更新后的 WAL 规则摘要。');

  // AiMessageRecord & AiThreadRecord v3 extensions normalization
  const normalizedThread = normalizeAiThreadRecord({
    id: 'thr-cross',
    courseId: 'cmt321',
    title: '跨章节对比',
    pinnedConceptIds: ['m3-2pl', 'm4-aries', 'm3-2pl', ''],
    messages: [
      {
        id: 'msg-1',
        role: 'assistant',
        content: '这是回答内容',
        selectedQuote: '  2PL growing phase  ',
        anchorConceptId: 'm3-2pl',
        createdAt: 1000,
      },
    ],
    messageCount: 1,
    createdAt: 1000,
    updatedAt: 2000,
  });
  assert.ok(normalizedThread);
  assert.deepEqual(normalizedThread.pinnedConceptIds, ['m3-2pl', 'm4-aries']);
  assert.equal(normalizedThread.messages[0].selectedQuote, '2PL growing phase');
  assert.equal(normalizedThread.messages[0].anchorConceptId, 'm3-2pl');

  const currentSnap: ProgressSnapshot = {
    schemaVersion: 1,
    exportedAt: '2026-03-01T00:00:00.000Z',
    conceptProgress: [
      {
        key: 'cmt321:m4-aries',
        courseId: 'cmt321',
        conceptId: 'm4-aries',
        status: 'level_3',
        note: '原有个人笔记',
        flagColor: 'yellow',
        flagged: true,
        annotations: [ann1],
        updatedAt: '2026-03-01T09:00:00.000Z',
      },
    ],
    fsrsCards: [],
    examAttempts: [],
    wrongItems: [],
  };

  // 3a. flags_collections slice import MUST NEVER wipe annotations!
  const flagsImport: ProgressImportSnapshot = {
    schemaVersion: 1,
    includedSections: ['flags_collections'],
    conceptProgress: [
      {
        key: 'cmt321:m4-aries',
        courseId: 'cmt321',
        conceptId: 'm4-aries',
        status: 'unassessed',
        note: '',
        flagColor: 'red',
        flagged: true,
        updatedAt: '2026-03-02T09:00:00.000Z',
      },
    ],
    collections: [],
  };
  const { merged: afterFlags } = mergeProgressSnapshots(currentSnap, flagsImport);
  const ariesAfterFlags = afterFlags.conceptProgress.find((r) => r.key === 'cmt321:m4-aries')!;
  assert.equal(ariesAfterFlags.flagColor, 'red');
  assert.equal(ariesAfterFlags.note, '原有个人笔记');
  assert.equal(ariesAfterFlags.annotations?.length, 1);
  assert.equal(ariesAfterFlags.annotations?.[0].id, 'ann-1');

  // 3b. mastery_notes slice import merges annotations deduplicated by id while preserving flag!
  const masteryImport: ProgressImportSnapshot = {
    schemaVersion: 1,
    includedSections: ['mastery_notes'],
    conceptProgress: [
      {
        key: 'cmt321:m4-aries',
        courseId: 'cmt321',
        conceptId: 'm4-aries',
        status: 'level_4',
        note: '更新后的笔记',
        annotations: [ann2, { ...ann1, answerExcerpt: '合并更新后的 ann-1' }],
        updatedAt: '2026-03-03T09:00:00.000Z',
      },
    ],
  };
  const { merged: afterMastery } = mergeProgressSnapshots(afterFlags, masteryImport);
  const ariesAfterMastery = afterMastery.conceptProgress.find((r) => r.key === 'cmt321:m4-aries')!;
  assert.equal(ariesAfterMastery.status, 'level_4');
  assert.equal(ariesAfterMastery.flagColor, 'red'); // preserved!
  assert.equal(ariesAfterMastery.annotations?.length, 2);
  assert.deepEqual(
    ariesAfterMastery.annotations?.map((a) => a.id),
    ['ann-1', 'ann-2'],
  );
  assert.equal(ariesAfterMastery.annotations?.[0].answerExcerpt, '合并更新后的 ann-1');
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Fine-Grained conceptIdsFilter in loadAllProgress / sync & customFilter in export-ai-pack
// ─────────────────────────────────────────────────────────────────────────────

test('4. fine-grained filter export: Red Flag + Mastery=3 in loadAllProgress, sync payload & AI study pack', async () => {
  const course = makeCmt321TopologyCourse();

  const ann2pl: ConceptAnnotationRecord = {
    id: 'ann-red-3',
    quote: 'growing phase and shrinking phase',
    question: '锁点是什么？',
    answerExcerpt: '锁点是事务获得最后一个锁的时刻，决定等价串行顺序。',
    createdAt: '2026-03-05T10:00:00.000Z',
  };

  // m3-2pl: Red Flag + Mastery = 3 (SHOULD MATCH!)
  // m3-bto: Red Flag + Mastery = 2 (MUST NOT MATCH!)
  // m4-aries: Blue Flag + Mastery = 3 (MUST NOT MATCH!)
  const cpList: ConceptProgressRecord[] = [
    {
      key: 'cmt321:m3-2pl',
      courseId: 'cmt321',
      conceptId: 'm3-2pl',
      status: 'level_3',
      note: '红旗3分重点复习',
      flagColor: 'red',
      flagged: true,
      annotations: [ann2pl],
      updatedAt: '2026-03-05T10:00:00.000Z',
    },
    {
      key: 'cmt321:m3-bto',
      courseId: 'cmt321',
      conceptId: 'm3-bto',
      status: 'level_2',
      note: '红旗2分',
      flagColor: 'red',
      flagged: true,
      updatedAt: '2026-03-05T10:00:00.000Z',
    },
    {
      key: 'cmt321:m4-aries',
      courseId: 'cmt321',
      conceptId: 'm4-aries',
      status: 'level_3',
      note: '蓝旗3分',
      flagColor: 'blue',
      flagged: true,
      updatedAt: '2026-03-05T10:00:00.000Z',
    },
  ];

  const fsrsCards: StoredFsrsCard[] = [
    {
      id: 'cmt321:concept:m3-2pl',
      courseId: 'cmt321',
      cardType: 'concept',
      refId: 'm3-2pl',
      conceptId: 'm3-2pl',
      title: '2PL',
      frontHtml: '',
      backHtml: '',
      dueAt: 1000,
      reps: 1,
      lapses: 0,
      cardJson: '{}',
      updatedAt: '2026-03-05T10:00:00.000Z',
    },
    {
      id: 'cmt321:concept:m4-aries',
      courseId: 'cmt321',
      cardType: 'concept',
      refId: 'm4-aries',
      conceptId: 'm4-aries',
      title: 'ARIES',
      frontHtml: '',
      backHtml: '',
      dueAt: 1000,
      reps: 1,
      lapses: 0,
      cardJson: '{}',
      updatedAt: '2026-03-05T10:00:00.000Z',
    },
  ];

  const wrongItems: WrongItemRecord[] = [
    {
      id: 'cmt321:exam-1:q-2pl',
      courseId: 'cmt321',
      examId: 'exam-1',
      questionId: 'q-2pl',
      conceptIds: ['m3-2pl'],
      wrongCount: 2,
      lowConfidenceCount: 0,
      lastTriggeredAt: '2026-03-05T10:00:00.000Z',
      resolved: false,
    },
    {
      id: 'cmt321:exam-2:q-aries',
      courseId: 'cmt321',
      examId: 'exam-2',
      questionId: 'q-aries',
      conceptIds: ['m4-aries'],
      wrongCount: 1,
      lowConfidenceCount: 0,
      lastTriggeredAt: '2026-03-05T10:00:00.000Z',
      resolved: false,
    },
  ];

  const examAttempts: ExamAttemptRecord[] = [
    {
      id: 'att-exam-1',
      examId: 'exam-1',
      courseId: 'cmt321',
      mode: 'practice',
      startedAt: '2026-03-05T09:00:00.000Z',
      finishedAt: '2026-03-05T09:10:00.000Z',
      elapsedSec: 600,
      earnedMarks: 0,
      totalMarks: 4,
      responses: { 'q-2pl': { questionId: 'q-2pl', selectedKeys: ['B'], submitted: true } },
    },
    {
      id: 'att-exam-2',
      examId: 'exam-2',
      courseId: 'cmt321',
      mode: 'practice',
      startedAt: '2026-03-05T09:20:00.000Z',
      finishedAt: '2026-03-05T09:30:00.000Z',
      elapsedSec: 600,
      earnedMarks: 0,
      totalMarks: 4,
      responses: { 'q-aries': { questionId: 'q-aries', selectedKeys: ['B'], submitted: true } },
    },
  ];

  const collections: ConceptCollectionRecord[] = [
    {
      id: 'cmt321:default',
      courseId: 'cmt321',
      name: '重点收藏',
      conceptIds: ['m3-2pl', 'm4-aries'],
      isDefault: true,
      createdAt: '2026-03-01T00:00:00.000Z',
      updatedAt: '2026-03-05T10:00:00.000Z',
    },
    {
      id: 'cmt321:recovery-only',
      courseId: 'cmt321',
      name: '恢复专题',
      conceptIds: ['m4-aries'],
      isDefault: false,
      createdAt: '2026-03-01T00:00:00.000Z',
      updatedAt: '2026-03-05T10:00:00.000Z',
    },
  ];

  const memories: AiMemoryRecord[] = [
    {
      id: 'mem-global-pref',
      courseId: GLOBAL_MEMORY_COURSE_ID,
      kind: 'preference',
      title: '对比表格偏好',
      content: '优先使用表格总结易混概念',
      conceptIds: [],
      tags: ['风格'],
      pinned: true,
      enabled: true,
      useCount: 1,
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'mem-2pl',
      courseId: 'cmt321',
      kind: 'misconception',
      title: '2PL 死锁误区',
      content: '2PL 不能防死锁',
      conceptIds: ['m3-2pl'],
      tags: ['2PL'],
      pinned: false,
      enabled: true,
      useCount: 1,
      createdAt: 2,
      updatedAt: 2,
    },
    {
      id: 'mem-aries',
      courseId: 'cmt321',
      kind: 'mnemonic',
      title: 'ARIES 口诀',
      content: '分析重做再撤销',
      conceptIds: ['m4-aries'],
      tags: ['ARIES'],
      pinned: false,
      enabled: true,
      useCount: 1,
      createdAt: 3,
      updatedAt: 3,
    },
  ];

  // 4a. Test loadAllProgress + buildModularSnapshotPayload with conceptIdsFilter via fallback storage
  const storageMap = new Map<string, string>();
  const originalLs = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage: Storage }).localStorage = {
    get length() {
      return storageMap.size;
    },
    clear: () => storageMap.clear(),
    getItem: (k: string) => storageMap.get(k) ?? null,
    key: (i: number) => Array.from(storageMap.keys())[i] ?? null,
    removeItem: (k: string) => {
      storageMap.delete(k);
    },
    setItem: (k: string, v: string) => {
      storageMap.set(k, v);
    },
  };

  try {
    const fullSnap: ProgressSnapshot = {
      schemaVersion: 1,
      exportedAt: '2026-03-05T10:00:00.000Z',
      conceptProgress: cpList,
      fsrsCards,
      examAttempts,
      wrongItems,
      collections,
      aiMemories: memories,
      userSettings: [],
    };
    await persistFallbackSnapshot(fullSnap);
    assert.ok(storageMap.has(LS_FALLBACK_KEY));

    // Unfiltered keeps both examAttempts
    const unfiltered = await loadAllProgress({ courseId: 'cmt321' });
    assert.equal(unfiltered.examAttempts.length, 2);

    // Filtered ONLY to ['m3-2pl'] (Red Flag + Mastery = 3)
    const filtered = await loadAllProgress({
      courseId: 'cmt321',
      conceptIdsFilter: ['m3-2pl'],
      filterDescription: '红旗 且 掌握度=3分',
    });
    assert.deepEqual(filtered.conceptIdsFilter, ['m3-2pl']);
    assert.equal(filtered.filterDescription, '红旗 且 掌握度=3分');
    assert.deepEqual(
      filtered.conceptProgress.map((r) => r.conceptId),
      ['m3-2pl'],
    );
    assert.deepEqual(
      filtered.fsrsCards.map((c) => c.conceptId),
      ['m3-2pl'],
    );
    assert.deepEqual(
      filtered.wrongItems.map((w) => w.questionId),
      ['q-2pl'],
    );
    // Empty collection `cmt321:recovery-only` omitted; `cmt321:default` trimmed to ['m3-2pl']!
    assert.equal(filtered.collections?.length, 1);
    assert.deepEqual(filtered.collections?.[0].conceptIds, ['m3-2pl']);
    // Memories keep global preference + matching concept memory only
    assert.deepEqual(
      filtered.aiMemories?.map((m) => m.id).sort(),
      ['mem-2pl', 'mem-global-pref'],
    );
    // Only examAttempt linked to retained wrongItem (`q-2pl`) is kept!
    assert.deepEqual(
      filtered.examAttempts.map((a) => a.id),
      ['att-exam-1'],
    );

    // buildModularSnapshotPayload forwards conceptIdsFilter & preserves annotations in mastery_notes slice
    const { payloadObj } = await buildModularSnapshotPayload({
      courseId: 'cmt321',
      sections: ['mastery_notes'],
      conceptIdsFilter: ['m3-2pl'],
      filterDescription: '红旗 且 掌握度=3分',
    });
    assert.deepEqual(payloadObj.conceptIdsFilter, ['m3-2pl']);
    assert.equal(payloadObj.filterDescription, '红旗 且 掌握度=3分');
    assert.equal(payloadObj.conceptProgress?.length, 1);
    assert.equal(payloadObj.conceptProgress?.[0].annotations?.[0].id, 'ann-red-3');
  } finally {
    if (originalLs === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage: Storage }).localStorage = originalLs;
    }
  }

  // 4b. Test buildAiStudyPackMarkdown with Lightroom customFilter (ONLY Red Flag + Mastery = 3)
  const redLevel3Filter: ConceptFilterState = {
    ...DEFAULT_CONCEPT_FILTER,
    flagMode: 'colors',
    flagColors: ['red'],
    mastery: {
      mode: 'comparator',
      comparator: 'eq',
      level: 3,
      includeUnassessed: false,
    },
  };

  const progressMap: Record<string, ConceptProgressRecord> = {};
  for (const r of cpList) progressMap[r.conceptId] = r;

  const md = buildAiStudyPackMarkdown({
    course,
    templateId: 'weakness_diagnosis',
    includeWrongItems: true,
    includeFlagged: true,
    includeCollections: true,
    includeWeakConcepts: true,
    includePersonalNotes: true,
    includeMemories: true,
    includeAiThreads: false,
    customFilter: redLevel3Filter,
    moduleIds: ['m3', 'm4'],
    conceptProgress: progressMap,
    collections,
    wrongItems,
    examAttempts,
    memories,
  });

  // MUST include m3-2pl (Red Flag + Mastery 3) and its structured annotation + wrong question
  assert.ok(md.includes('两阶段锁协议'));
  assert.ok(md.includes('结构化问答批注'));
  assert.ok(md.includes('growing phase and shrinking phase'));
  assert.ok(md.includes('锁点是事务获得最后一个锁的时刻'));
  assert.ok(md.includes('Which CC protocol can suffer from deadlock?'));
  assert.ok(md.includes('对比表格偏好')); // global preference kept
  assert.ok(md.includes('2PL 死锁误区')); // matched memory kept

  // MUST strictly exclude m3-bto (Red Flag + Mastery 2) and m4-aries (Blue Flag + Mastery 3)!
  assert.equal(md.includes('基本时间戳排序协议'), false);
  assert.equal(md.includes('ARIES 恢复算法'), false);
  assert.equal(md.includes('Which phase comes first in ARIES?'), false);
  assert.equal(md.includes('ARIES 口诀'), false);
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Shortcuts Registry, isShortcutBlockedTarget & Responsive Drawer Push Width Math
// ─────────────────────────────────────────────────────────────────────────────

test('5. shortcuts & responsive drawer layout math: strict guard + Tablet 1024px leaves >= 520px reading area', () => {
  // Verify single-source derived v2 shortcut groups (1–5 mastery, 6–0 flags, S star bookmark)
  assert.equal(SHORTCUT_GROUPS.length, 3);
  const allKeys = SHORTCUT_GROUPS.flatMap((g) => g.items.flatMap((item) => item.keys));
  for (const requiredKey of [
    '[',
    ']',
    '\\',
    '/',
    'J',
    'K',
    'F',
    'Shift+F',
    'S',
    'N',
    'A',
    '1',
    '5',
    '6',
    '0',
    'Alt+A',
    'Alt+C',
    'Esc',
    '?',
  ]) {
    assert.ok(allKeys.includes(requiredKey), `Missing shortcut key: ${requiredKey}`);
  }

  // isShortcutBlockedTarget guard checks
  assert.equal(isShortcutBlockedTarget({ defaultPrevented: true, target: { tagName: 'DIV' } }), true);
  assert.equal(isShortcutBlockedTarget({ isComposing: true, target: { tagName: 'DIV' } }), true);
  assert.equal(isShortcutBlockedTarget({ target: { tagName: 'INPUT' } }), true);
  assert.equal(isShortcutBlockedTarget({ target: { tagName: 'textarea' } }), true);
  assert.equal(isShortcutBlockedTarget({ target: { tagName: 'SELECT' } }), true);
  assert.equal(isShortcutBlockedTarget({ target: { tagName: 'DIV', isContentEditable: true } }), true);
  assert.equal(
    isShortcutBlockedTarget({
      target: {
        tagName: 'SPAN',
        closest: (sel: string) => (sel.includes('data-sk-popover') ? {} : null),
      },
    }),
    true,
  );
  assert.equal(
    isShortcutBlockedTarget({
      target: {
        tagName: 'DIV',
        closest: (sel: string) => (sel.includes('role="dialog"') ? {} : null),
      },
    }),
    true,
  );
  assert.equal(
    isShortcutBlockedTarget(
      { target: { tagName: 'DIV', closest: () => null } },
      { documentRef: { querySelector: (sel: string) => (sel.includes('alertdialog') ? {} : null) } },
    ),
    true,
  );
  // Plain non-editing target with no open dialogs MUST NOT be blocked
  assert.equal(
    isShortcutBlockedTarget(
      { target: { tagName: 'DIV', isContentEditable: false, closest: () => null } },
      { documentRef: { querySelector: () => null } },
    ),
    false,
  );

  // Responsive Viewport Tiers & Drawer Push Width Math
  assert.equal(getViewportTier(1440), 'desktop');
  assert.equal(getViewportTier(1280), 'desktop');
  assert.equal(getViewportTier(1024), 'tablet');
  assert.equal(getViewportTier(768), 'tablet');
  assert.equal(getViewportTier(390), 'mobile');

  // Desktop 1440px: pushes main content while keeping >= 520px reading area
  const desktop = computeDrawerPushOffset({
    drawerOpen: true,
    viewportWidth: 1440,
    requestedWidth: 520,
    tabletDrawerMode: 'overlay',
  });
  assert.equal(desktop.tier, 'desktop');
  assert.equal(desktop.shouldPushMain, true);
  assert.equal(desktop.pushOffsetPx, 520);
  assert.ok(desktop.mainContentWidthPx >= 520);

  // Tablet 1024px default overlay mode: ZERO push offset, full 1024px main reading width!
  const tabletOverlay = computeDrawerPushOffset({
    drawerOpen: true,
    viewportWidth: 1024,
    requestedWidth: 700,
    tabletDrawerMode: 'overlay',
  });
  assert.equal(tabletOverlay.tier, 'tablet');
  assert.equal(tabletOverlay.shouldPushMain, false);
  assert.equal(tabletOverlay.pushOffsetPx, 0);
  assert.equal(tabletOverlay.mainContentWidthPx, 1024);
  assert.ok(tabletOverlay.mainContentWidthPx >= 520);

  // Tablet 1024px explicit split mode: drawer capped <= min(400, 44vw) so main area >= 624px >= 520px!
  assert.ok(getMaxDrawerWidth(1024, 'split') <= 400);
  const tabletSplit = computeDrawerPushOffset({
    drawerOpen: true,
    viewportWidth: 1024,
    requestedWidth: 760, // even if user previously dragged wide on desktop
    tabletDrawerMode: 'split',
  });
  assert.equal(tabletSplit.tier, 'tablet');
  assert.equal(tabletSplit.shouldPushMain, true);
  assert.ok(tabletSplit.effectiveWidth <= 400);
  assert.ok(tabletSplit.pushOffsetPx <= 400);
  assert.ok(
    tabletSplit.mainContentWidthPx >= 520,
    `Expected >= 520px reading area on 1024px tablet split, got ${tabletSplit.mainContentWidthPx}px`,
  );

  // Mobile 390px: never pushes main content
  const mobile = computeDrawerPushOffset({
    drawerOpen: true,
    viewportWidth: 390,
    requestedWidth: 480,
    tabletDrawerMode: 'split',
  });
  assert.equal(mobile.tier, 'mobile');
  assert.equal(mobile.shouldPushMain, false);
  assert.equal(mobile.pushOffsetPx, 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Local File Mount Safety Guards & End-to-End Privacy Mode Lifecycle
// ─────────────────────────────────────────────────────────────────────────────

test('6. local-file-mount: graceful unsupported/unmounted behavior & end-to-end privacy mode lifecycle', async () => {
  assert.equal(supportsLocalFileMount(), false);
  const status = await inspectStoredMountHandle();
  assert.equal(status.supported, false);
  assert.equal(status.mounted, false);
  assert.equal(status.permissionState, 'unsupported');

  const wrote = await writeSnapshotToMountedFile({
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    conceptProgress: [],
    fsrsCards: [],
    examAttempts: [],
    wrongItems: [],
  });
  assert.equal(wrote, false);

  // Enabling privacy mode while unmounted MUST refuse so browser data is never wiped
  const privacyResult = await setLocalFileOnlyMode(true);
  assert.equal(privacyResult.ok, false);

  // Simulate Chromium File System Access API + localStorage fallback to verify privacy mode flush & clear
  let diskContent = '';
  const mockHandle = {
    name: 'cmt321-study.scholarkit.json',
    queryPermission: async () => 'granted' as PermissionState,
    requestPermission: async () => 'granted' as PermissionState,
    getFile: async () =>
      ({
        text: async () => diskContent,
      }) as unknown as File,
    createWritable: async () => ({
      write: async (data: Blob | string) => {
        diskContent = typeof data === 'string' ? data : await data.text();
      },
      close: async () => undefined,
    }),
  };

  const storageMap = new Map<string, string>();
  const origWindow = (globalThis as { window?: unknown }).window;
  const origLs = (globalThis as { localStorage?: Storage }).localStorage;

  (globalThis as { localStorage: Storage }).localStorage = {
    get length() {
      return storageMap.size;
    },
    clear: () => storageMap.clear(),
    getItem: (k: string) => storageMap.get(k) ?? null,
    key: (i: number) => Array.from(storageMap.keys())[i] ?? null,
    removeItem: (k: string) => {
      storageMap.delete(k);
    },
    setItem: (k: string, v: string) => {
      storageMap.set(k, v);
    },
  };
  (globalThis as { window: unknown }).window = {
    showOpenFilePicker: async () => [mockHandle],
    showSaveFilePicker: async () => mockHandle,
    dispatchEvent: () => true,
  };

  try {
    const initialSnap: ProgressSnapshot = {
      schemaVersion: 1,
      exportedAt: '2026-03-06T00:00:00.000Z',
      conceptProgress: [
        {
          key: 'cmt321:m4-aries',
          courseId: 'cmt321',
          conceptId: 'm4-aries',
          status: 'level_4',
          note: '敏感个人笔记',
          flagColor: 'red',
          flagged: true,
          updatedAt: '2026-03-06T00:00:00.000Z',
        },
      ],
      fsrsCards: [],
      examAttempts: [],
      wrongItems: [],
    };
    await persistFallbackSnapshot(initialSnap);
    assert.ok(storageMap.has(LS_FALLBACK_KEY));

    const mounted = await mountNewLocalFile(initialSnap);
    assert.equal(mounted.ok, true);
    assert.equal(mounted.fileName, 'cmt321-study.scholarkit.json');
    assert.ok(diskContent.includes('敏感个人笔记'));

    // Turning ON Local-File-Only Privacy Mode flushes to disk FIRST, then clears browser tables!
    const onRes = await setLocalFileOnlyMode(true);
    assert.equal(onRes.ok, true);
    assert.equal(storageMap.has(LS_FALLBACK_KEY), false); // Browser study fallback cleared!
    assert.ok(diskContent.includes('敏感个人笔记')); // Disk file holds full data!

    // Simulating reload when permission remains granted silently hydrates from disk
    const inspected = await inspectStoredMountHandle();
    assert.equal(inspected.mounted, true);
    assert.equal(inspected.localFileOnlyMode, true);
    assert.equal(getLastHydratedLocalSnapshot()?.conceptProgress[0].conceptId, 'm4-aries');

    // Unmount clears stored handle without deleting disk file
    await unmountLocalFile();
    assert.ok(diskContent.includes('敏感个人笔记'));
    const afterUnmount = await inspectStoredMountHandle();
    assert.equal(afterUnmount.mounted, false);
    assert.equal(afterUnmount.hasStoredHandle, false);
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window: unknown }).window = origWindow;
    }
    if (origLs === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      (globalThis as { localStorage: Storage }).localStorage = origLs;
    }
  }
});
