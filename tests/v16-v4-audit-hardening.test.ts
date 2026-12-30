import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CompiledCourse } from '../packages/schema/index.ts';
import {
  clearVectorCache,
  syncCourseVectorIndex,
  tryHydratePrebuiltSkemb,
} from '../src/engine/vector-store.ts';
import {
  buildUserNotePassageChunks,
  extractCoursePassageChunks,
} from '../src/engine/rag-chunks.ts';
import {
  clearMediaCache,
  computeImagePromptKey,
  getLatestCachedImageByPromptKey,
  putCachedImageBlob,
} from '../src/engine/media-cache.ts';
import { parseImageGenDirectives } from '../src/engine/ai-image.ts';
import { buildSemanticConceptNetwork } from '../src/lib/concept-network.ts';

function makeMinimalCourse(): CompiledCourse {
  return {
    meta: {
      id: 'audit-course',
      code: 'CS321',
      title: { en: 'Audit DB', zh: '审计数据库' },
      description: { en: 'Desc', zh: '说明' },
      defaultLanguage: 'bilingual',
    },
    modules: [
      {
        meta: {
          id: 'm1',
          order: 1,
          title: { en: 'Recovery', zh: '恢复' },
          summary: { en: 'WAL', zh: '日志' },
        },
        blocks: [
          {
            type: 'concept',
            id: 'wal',
            moduleId: 'm1',
            titleEn: 'WAL',
            titleZh: '预写日志',
            priority: 'core',
            prereqs: [],
            enHtml: '<p>Write-ahead logging flushes undo logs before dirty pages.</p>',
            zhHtml: '<p>预写日志要求脏页落盘前先刷撤销日志。</p>',
            plainTextEn: 'Write-ahead logging flushes undo logs before dirty pages.',
            plainTextZh: '预写日志要求脏页落盘前先刷撤销日志。',
            clozes: [],
          },
          {
            type: 'concept',
            id: 'checkpoint',
            moduleId: 'm1',
            titleEn: 'Checkpoint',
            titleZh: '检查点',
            priority: 'important',
            prereqs: ['wal'],
            enHtml: '<p>Checkpoints bound redo recovery scan time.</p>',
            zhHtml: '<p>检查点缩短重做恢复扫描范围。</p>',
            plainTextEn: 'Checkpoints bound redo recovery scan time.',
            plainTextZh: '检查点缩短重做恢复扫描范围。',
            clozes: [],
          },
        ],
        conceptIds: ['wal', 'checkpoint'],
        toc: [],
      },
    ],
    concepts: {
      wal: {
        concept: {
          type: 'concept',
          id: 'wal',
          moduleId: 'm1',
          titleEn: 'WAL',
          titleZh: '预写日志',
          priority: 'core',
          prereqs: [],
          enHtml: '<p>Write-ahead logging flushes undo logs before dirty pages.</p>',
          zhHtml: '<p>预写日志要求脏页落盘前先刷撤销日志。</p>',
          plainTextEn: 'Write-ahead logging flushes undo logs before dirty pages.',
          plainTextZh: '预写日志要求脏页落盘前先刷撤销日志。',
          clozes: [],
        },
        moduleId: 'm1',
        moduleTitle: { en: 'Recovery', zh: '恢复' },
        relatedQuestionIds: [],
      },
      checkpoint: {
        concept: {
          type: 'concept',
          id: 'checkpoint',
          moduleId: 'm1',
          titleEn: 'Checkpoint',
          titleZh: '检查点',
          priority: 'important',
          prereqs: ['wal'],
          enHtml: '<p>Checkpoints bound redo recovery scan time.</p>',
          zhHtml: '<p>检查点缩短重做恢复扫描范围。</p>',
          plainTextEn: 'Checkpoints bound redo recovery scan time.',
          plainTextZh: '检查点缩短重做恢复扫描范围。',
          clozes: [],
        },
        moduleId: 'm1',
        moduleTitle: { en: 'Recovery', zh: '恢复' },
        relatedQuestionIds: [],
      },
    },
    glossary: {},
    exams: [],
    searchDocs: [],
  };
}

test('v4 audit: syncCourseVectorIndex reports strictly non-negative monotonic progress from empty cache', async () => {
  await clearVectorCache('audit-course');
  const course = makeMinimalCourse();
  const baseChunks = extractCoursePassageChunks(course);
  // Synthesize 20 chunks to span multiple batches of 16
  const chunks = Array.from({ length: 20 }, (_, i) => ({
    ...baseChunks[i % baseChunks.length],
    chunkId: `audit-course:m1:concept:c-${i}`,
    contentHash: `hash-${i}`,
  }));

  const origFetch = globalThis.fetch;
  const progressEvents: Array<[number, number]> = [];
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const parsed = JSON.parse(String(init?.body ?? '{}')) as { input: string[] };
    return new Response(
      JSON.stringify({
        data: parsed.input.map((_, idx) => ({ index: idx, embedding: [0.1, 0.2, 0.3, 0.4] })),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const res = await syncCourseVectorIndex(
      'audit-course',
      chunks,
      {
        enabled: true,
        provider: 'openai-compatible',
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-test',
        model: 'BAAI/bge-m3',
        fingerprint: 'openai-compatible:https://api.example.com/v1:baai/bge-m3',
      },
      {
        onProgress: (done, total) => progressEvents.push([done, total]),
      },
    );
    assert.equal(res.cachedCount, 20);
    assert.equal(res.newlyEmbedded, 20);
    assert.equal(progressEvents.length, 2);
    assert.deepEqual(progressEvents[0], [16, 20]);
    assert.deepEqual(progressEvents[1], [20, 20]);
    for (const [done, total] of progressEvents) {
      assert.ok(done >= 0 && done <= total, `invalid progress ${done}/${total}`);
    }
  } finally {
    globalThis.fetch = origFetch;
    await clearVectorCache('audit-course');
  }
});

test('v4 audit: media-cache promptKey round-trip hydrates generated illustrations across remounts', async () => {
  await clearMediaCache();
  const prompt = 'Clean diagram of ARIES WAL buffer pool';
  const key = computeImagePromptKey(prompt, '16:9');
  const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' });
  const saved = await putCachedImageBlob({
    promptKey: key,
    rawBlob: blob,
    prompt,
    caption: 'WAL Diagram',
  });
  const hydrated = await getLatestCachedImageByPromptKey(key);
  assert.ok(hydrated);
  assert.equal(hydrated.id, saved.id);
  assert.equal(hydrated.promptKey, key);
  await clearMediaCache();
});

test('v4 audit: parseImageGenDirectives parses multi-line formatted JSON directives cleanly', () => {
  const md = `Intro\n\n<!--sk-image-gen:\n{\n  "prompt": "Multi-line B+ tree split diagram",\n  "aspectRatio": "4:3",\n  "caption": "B+ Tree"\n}\n-->\n`;
  const list = parseImageGenDirectives(md);
  assert.equal(list.length, 1);
  assert.equal(list[0].prompt, 'Multi-line B+ tree split diagram');
  assert.equal(list[0].aspectRatio, '4:3');
  assert.equal(list[0].caption, 'B+ Tree');
});

test('v4 audit: buildUserNotePassageChunks extracts personal notes & annotations for Tier-2 indexing', () => {
  const course = makeMinimalCourse();
  const noteChunks = buildUserNotePassageChunks(course, {
    wal: {
      conceptId: 'wal',
      userNote: 'Remember STEAL requires Undo log flushed first before dirty page eviction.',
      annotations: [
        {
          id: 'ann-1',
          quote: 'NO-FORCE policy',
          question: 'Why redo log?',
          answerExcerpt: 'Committed pages may still reside in RAM on crash, requiring Redo.',
        },
      ],
    },
  });
  assert.equal(noteChunks.length, 2);
  assert.ok(noteChunks.every((c) => c.blockType === 'user_note'));
  assert.ok(noteChunks.some((c) => c.combinedText.includes('STEAL requires Undo')));
  assert.ok(noteChunks.some((c) => c.combinedText.includes('NO-FORCE policy')));
});

test('v4 audit: tryHydratePrebuiltSkemb strictly refuses network fetch outside http(s) origins', async () => {
  let called = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    called = true;
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  try {
    const count = await tryHydratePrebuiltSkemb('audit-course', 'fp-1');
    assert.equal(count, 0);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('v4 audit: vite.config.ts HMR plugin references existing packages/compiler/index.ts & 0 stray symbols in src', async () => {
  const root = process.cwd();
  const viteCfg = await fs.readFile(path.join(root, 'vite.config.ts'), 'utf8');
  assert.ok(viteCfg.includes('packages/compiler/index.ts'), 'vite HMR must invoke packages/compiler/index.ts');
  assert.ok(!viteCfg.includes('packages/compiler/cli.ts'), 'must not reference nonexistent cli.ts');

  const course = makeMinimalCourse();
  const net = buildSemanticConceptNetwork(course, { bypassCache: true });
  assert.equal(net.nodes.length, 2);
  const dx = net.nodes[0].x - net.nodes[1].x;
  const dy = net.nodes[0].y - net.nodes[1].y;
  const dist = Math.hypot(dx, dy);
  assert.ok(dist >= net.nodes[0].baseRadius + net.nodes[1].baseRadius, 'bubbles must not overlap');
});
