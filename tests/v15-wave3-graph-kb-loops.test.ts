import test from 'node:test';
import assert from 'node:assert/strict';
import type { CompiledCourse } from '../packages/schema/index';
import { compileModuleMarkdown } from '../packages/compiler/markdown';
import {
  buildSemanticConceptNetwork,
  detectGraphCyclesTarjan,
} from '../src/lib/concept-network';
import {
  computeSprintCappedQueue,
  exportPersonalCardsToMarkdown,
  getDaysUntilExam,
} from '../src/lib/exam-sprint';
import { buildAiRagContext } from '../src/engine/ai-rag';
import { BilingualSearchEngine } from '../src/engine/search';
import { createInitialFsrsCard, serializeCard } from '../src/engine/fsrs';
import type { StoredFsrsCard } from '../src/engine/db';

function makeLargeSyntheticCourse(nodeCount: number): CompiledCourse {
  const concepts: CompiledCourse['concepts'] = {};
  const modules: CompiledCourse['modules'] = [];
  const modCount = 6;
  const perMod = Math.ceil(nodeCount / modCount);

  for (let m = 0; m < modCount; m++) {
    const modId = `mod-${m + 1}`;
    const conceptIds: string[] = [];
    for (let k = 0; k < perMod; k++) {
      const idx = m * perMod + k;
      if (idx >= nodeCount) break;
      const cid = `c-${idx + 1}`;
      conceptIds.push(cid);
      const prereqs: string[] = [];
      if (k > 0) prereqs.push(`c-${idx}`);
      if (k > 2) prereqs.push(`c-${idx - 2}`);
      concepts[cid] = {
        concept: {
          type: 'concept',
          id: cid,
          moduleId: modId,
          titleEn: `Topic ${m + 1} Concept ${k + 1}`,
          titleZh: `主题${m + 1} 概念${k + 1}`,
          priority: k % 3 === 0 ? 'core' : 'important',
          prereqs,
          enHtml: `<p>Shared domain cluster ${m + 1} mechanism ${k + 1}.</p>`,
          zhHtml: `<p>主题星团${m + 1} 核心机制说明 ${k + 1}。</p>`,
          plainTextEn: `Shared domain cluster ${m + 1} mechanism ${k + 1}`,
          plainTextZh: `主题星团${m + 1} 核心机制说明 ${k + 1}`,
          clozeItems: [],
        },
        moduleTitle: { zh: `第 ${m + 1} 章`, en: `Module ${m + 1}` },
        relatedQuestionIds: [],
      };
    }
    modules.push({
      meta: {
        id: modId,
        order: m + 1,
        title: { zh: `第 ${m + 1} 章`, en: `Module ${m + 1}` },
        summary: { zh: '摘要', en: 'Summary' },
        estimatedMinutes: 30,
        objectives: [],
        prerequisites: [],
        sources: [],
      },
      toc: [],
      blocks: [],
      conceptIds,
      rawMarkdown: '',
    });
  }

  return {
    meta: {
      id: 'w3-scale-147',
      title: { zh: '147 节点大规模测试课', en: '147-Node Benchmark Course' },
      description: { zh: '图谱性能验证', en: 'Graph benchmark' },
      defaultLanguageMode: 'en_zh',
      sources: [],
      glossary: [],
    },
    modules,
    exams: [],
    concepts,
    glossary: {},
    searchDocs: [],
  };
}

test('W3-1: VOSviewer semantic bubble network (147 nodes) converges deterministically with clusters & multi-dim evidences', () => {
  const course = makeLargeSyntheticCourse(147);
  const net1 = buildSemanticConceptNetwork(course, { bypassCache: true });
  const net2 = buildSemanticConceptNetwork(course, { bypassCache: true });

  assert.equal(net1.nodes.length, 147);
  assert.ok(net1.edges.length >= 100, `Expected rich semantic links, got ${net1.edges.length}`);
  assert.ok(net1.clusters.length >= 2, `Expected Louvain clusters >= 2, got ${net1.clusters.length}`);

  // Deterministic seeded coordinates: 100% identical across runs
  for (let i = 0; i < net1.nodes.length; i++) {
    assert.equal(net1.nodes[i].x, net2.nodes[i].x);
    assert.equal(net1.nodes[i].y, net2.nodes[i].y);
    assert.equal(net1.nodes[i].clusterId, net2.nodes[i].clusterId);
  }

  // Performance check: generous CI bound (< 250ms in Node/tsx even on cold JIT; typically ~20-45ms)
  assert.ok(
    net1.computeMs < 250,
    `Expected fast VOS layout convergence, got ${net1.computeMs}ms`,
  );

  // Every edge carries structured human-readable evidence
  for (const edge of net1.edges.slice(0, 20)) {
    assert.ok(edge.weight > 0 && edge.weight <= 1);
    assert.ok(edge.evidences.length >= 1);
  }
});

test('W3-2: Tarjan cycle detection, :::adr / :::postmortem compilation, 6 typed relations & supersedes RAG guard', async () => {
  const cycles = detectGraphCyclesTarjan(
    ['a', 'b', 'c', 'd'],
    new Map([
      ['a', ['b']],
      ['b', ['c']],
      ['c', ['a']],
      ['d', ['b']],
    ]),
  );
  assert.equal(cycles.length, 1);
  assert.deepEqual(new Set(cycles[0]), new Set(['a', 'b', 'c']));

  const md = `---
id: adr-log
order: 1
title:
  en: Architecture Decisions
  zh: 架构决策记录
summary:
  en: ADRs and Postmortems
  zh: 架构决策与事故复盘
---

:::concept{id="new-wal" titleEn="WAL v2" titleZh="预写日志 v2" priority="core" relations="supersedes:old-wal, extends:base-io" date="2026-12-28" src="src/engine/wal.ts:42"}
:::en
Uses group commit and CRC32C checksums.
:::
:::zh
采用组提交与 CRC32C 校验和。
:::
:::

:::adr{title="ADR-014 Adopt IndexedDB Vector Cache" status="Accepted" date="2026-12-29"}
Keep vector embeddings isolated from progress JSON backups.
:::

:::postmortem{title="PM-003 Write Race on Local File Mount" date="2026-12-30"}
Root cause: concurrent createWritable() calls without FIFO serialization.
:::
`;

  const compiled = await compileModuleMarkdown(md, 'w3-adr-course', 'adr-log.md');
  const concept = compiled.blocks.find((b) => b.type === 'concept');
  assert.ok(concept && concept.type === 'concept');
  assert.equal(concept.date, '2026-12-28');
  assert.equal(concept.sourceRef, 'src/engine/wal.ts:42');
  assert.deepEqual(concept.relations, [
    { type: 'supersedes', targetId: 'old-wal' },
    { type: 'extends', targetId: 'base-io' },
  ]);

  const adr = compiled.blocks.find((b) => b.type === 'callout' && b.variant === 'adr');
  const pm = compiled.blocks.find((b) => b.type === 'callout' && b.variant === 'postmortem');
  assert.ok(adr && adr.type === 'callout' && adr.status === 'Accepted' && adr.date === '2026-12-29');
  assert.ok(pm && pm.type === 'callout' && pm.date === '2026-12-30');

  // Verify RAG injects outdated-decision warning when concept has `supersededBy`
  const miniCourse = makeLargeSyntheticCourse(2);
  miniCourse.concepts['c-1'].concept.supersededBy = ['c-2'];
  const rag = buildAiRagContext({
    course: miniCourse,
    searchEngine: new BilingualSearchEngine([]),
    userQuery: 'Topic 1 Concept 1',
    seed: { conceptId: 'c-1' },
    enableNoteRag: true,
  });
  assert.match(rag.turnContextBlock, /过时决策警示/);
  assert.ok(rag.turnContextBlock.includes('c-2'));
});

test('W3-3: Capped pre-exam sprint queue preserves ts-fsrs cardJson immutability & personal card Markdown export', () => {
  const nowMs = new Date('2026-12-30T10:00:00Z').getTime();
  const examIso = '2027-01-05';
  assert.equal(getDaysUntilExam(examIso, nowMs), 6);

  const cards: StoredFsrsCard[] = [];
  for (let i = 0; i < 45; i++) {
    const baseCard = createInitialFsrsCard(new Date(nowMs));
    cards.push({
      id: `c:concept:c-${i}`,
      courseId: 'c',
      cardType: 'concept',
      refId: `c-${i}`,
      conceptId: `c-${i}`,
      title: `Card ${i}`,
      frontHtml: '<p>Front</p>',
      backHtml: '<p>Back</p>',
      // Mix of already due, due before exam, due far in future, and paused (>5y)
      dueAt:
        i === 44
          ? nowMs + 10 * 365 * 24 * 60 * 60 * 1000
          : nowMs + (i - 5) * 24 * 60 * 60 * 1000,
      reps: 1,
      lapses: i % 4 === 0 ? 3 : 0,
      cardJson: serializeCard(baseCard),
      updatedAt: new Date(nowMs).toISOString(),
    });
  }

  const beforeJsons = cards.map((c) => c.cardJson);
  const sprintQueue = computeSprintCappedQueue(cards, {
    examDateIso: examIso,
    nowMs,
    dailyCap: 20,
    getConceptStatus: (cid) => (cid === 'c-10' ? 'level_1' : 'level_4'),
  });

  assert.equal(sprintQueue.length, 20);
  // Paused card (>5y future) MUST be excluded
  assert.ok(!sprintQueue.some((c) => c.id === 'c:concept:c-44'));
  // Underlying ts-fsrs cardJson stability MUST remain 100% untouched
  assert.deepEqual(
    cards.map((c) => c.cardJson),
    beforeJsons,
  );

  // Personal supplement card export produces valid ScholarKit :::concept Markdown
  const mdOut = exportPersonalCardsToMarkdown(
    [
      {
        id: 'pcard-1',
        courseId: 'db101',
        moduleId: 'm1',
        title: 'WAL Flush Rule',
        bodyMarkdown: 'Always flush log record before dirty page.',
        sourceRef: 'Lecture 7 p.18',
        createdAt: '2026-12-30T00:00:00.000Z',
        updatedAt: '2026-12-30T00:00:00.000Z',
      },
    ],
    'CMT321',
  );
  assert.match(mdOut, /:::concept\{/);
  assert.match(mdOut, /src="Lecture 7 p\.18"/);
  assert.match(mdOut, /Always flush log record before dirty page\./);
});
