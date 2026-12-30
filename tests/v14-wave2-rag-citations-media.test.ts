import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { CompiledCourse } from '../packages/schema/index';
import {
  centerExcerptAroundQuery,
  extractCoursePassageChunks,
  getCoursePassageIndex,
  tokenizeHybridText,
} from '../src/engine/rag-chunks';
import {
  cosineSimilarityInt8,
  decodeSkembBundle,
  encodeSkembBundle,
  quantizeVectorInt8,
  querySemanticScoresWithCoverageGate,
  resolveEffectiveEmbeddingConfig,
  suggestEmbeddingModelForProfile,
} from '../src/engine/vector-store';
import {
  buildImageGenRequest,
  parseImageGenDirectives,
  resolveEffectiveImageGenConfig,
} from '../src/engine/ai-image';
import {
  buildPlantUmlImageUrl,
  encodePlantUmlBytes,
  encodePlantUmlSource,
} from '../src/lib/plantuml-encode';
import { stripHallucinatedCitations } from '../src/components/ai/AiMarkdown';
import { buildAiRagContext } from '../src/engine/ai-rag';
import { BilingualSearchEngine } from '../src/engine/search';
import { createDefaultAiConfig, normalizeAiConfig } from '../src/engine/ai-config';
import { mergeProgressSnapshots, type ProgressSnapshot } from '../src/engine/db';

function makeRichWave2Course(): CompiledCourse {
  const longZhBody =
    '前导介绍段落非常长。'.repeat(25) +
    '关键核心机制：ARIES 恢复算法采用 Write-Ahead Logging（WAL）并执行 Analysis、Redo、Undo 三个阶段。' +
    '末尾补充背景。'.repeat(25);
  return {
    meta: {
      id: 'w2-course',
      code: 'CS321',
      title: { zh: '数据库系统原理', en: 'Database Systems' },
      subtitle: { zh: 'Wave 2 测试', en: 'Wave 2 Test' },
      description: { zh: '全块 RAG 验证', en: 'Full-block RAG test' },
      defaultLanguageMode: 'bilingual',
      modules: ['m1'],
      exams: [],
      tags: [],
    },
    modules: [
      {
        meta: {
          id: 'm1',
          order: 1,
          title: { zh: '事务与恢复', en: 'Transactions & Recovery' },
          summary: { zh: '恢复与隔离', en: 'Recovery & Isolation' },
          estimatedMinutes: 40,
          keyTakeaways: [],
        },
        toc: [],
        blocks: [
          {
            type: 'concept',
            id: 'c-aries',
            moduleId: 'm1',
            titleEn: 'ARIES Recovery Algorithm',
            titleZh: 'ARIES 恢复算法',
            priority: 'core',
            prereqs: [],
            tags: ['aries', 'wal'],
            enHtml: '<p>ARIES uses Repeating History during Redo and CLRs during Undo.</p>',
            zhHtml: `<p>${longZhBody}</p>`,
            plainTextEn: 'ARIES uses Repeating History during Redo and CLRs during Undo.',
            plainTextZh: longZhBody,
            clozeItems: [],
          },
          {
            type: 'compare',
            id: 'cmp-steal-force',
            title: 'STEAL vs NO-FORCE',
            titleZh: 'STEAL 与 NO-FORCE 缓冲策略对比',
            titleEn: 'STEAL vs NO-FORCE Comparison',
            conceptIds: ['c-aries'],
            headers: ['STEAL', 'NO-FORCE'],
            rows: [
              {
                dimension: 'Flush Policy',
                dimensionZh: '刷盘时机',
                cellsHtml: ['<p>Uncommitted dirty page may flush early (needs Undo)</p>', '<p>Committed page need not flush immediately (needs Redo)</p>'],
                cellsZhHtml: ['<p>未提交脏页可提前刷盘，因此必须支持 Undo</p>', '<p>已提交页不必立刻刷盘，因此必须支持 Redo</p>'],
                isKeyDiff: true,
              },
            ],
          },
          {
            type: 'example',
            id: 'ex-checkpoint',
            kind: 'worked',
            fade: false,
            conceptIds: ['c-aries'],
            steps: [],
            title: 'Fuzzy Checkpoint Trace',
            titleZh: '模糊检查点演算样例',
            titleEn: 'Fuzzy Checkpoint Trace',
            bodyHtml: '<p>Dirty Page Table records recLSN for each dirty page.</p>',
            bodyZhHtml: '<p>脏页表 DirtyPageTable 记录每个脏页最早变脏的 recLSN。</p>',
          },
          {
            type: 'callout',
            id: 'co-clr-pitfall',
            variant: 'pitfall',
            collapsible: false,
            title: 'CLR Never Undone',
            titleZh: '易错点：CLR 补偿日志永不再撤销',
            bodyHtml: '<p>Compensation Log Records carry UndoNextLSN so crash during Undo never loops.</p>',
            bodyZhHtml: '<p>补偿日志记录 CLR 携带 UndoNextLSN，确保 Undo 期间再次崩溃不会无限循环。</p>',
          },
          {
            type: 'prose',
            id: 'p-intro',
            html: '<p>BufferPoolManager coordinates dirty pages and pageLSN invariants.</p>',
            plainText: 'BufferPoolManager coordinates dirty pages and pageLSN invariants.',
          },
        ],
        conceptIds: ['c-aries'],
        glossaryTermIds: [],
        rawMarkdown: '',
      },
    ],
    exams: [],
    concepts: {
      'c-aries': {
        concept: {
          type: 'concept',
          id: 'c-aries',
          moduleId: 'm1',
          titleEn: 'ARIES Recovery Algorithm',
          titleZh: 'ARIES 恢复算法',
          priority: 'core',
          prereqs: [],
          tags: ['aries', 'wal'],
          enHtml: '<p>ARIES uses Repeating History during Redo and CLRs during Undo.</p>',
          zhHtml: `<p>${longZhBody}</p>`,
          plainTextEn: 'ARIES uses Repeating History during Redo and CLRs during Undo.',
          plainTextZh: longZhBody,
          clozeItems: [],
        },
        moduleTitle: { zh: '事务与恢复', en: 'Transactions & Recovery' },
        relatedQuestionIds: [],
      },
    },
    glossary: [],
    searchDocs: [],
  };
}

test('W2-1: Full-block PassageChunk extraction, 3-layer tokenizer, centered window, abstention & monolingual budget fix', () => {
  const course = makeRichWave2Course();
  const chunks = extractCoursePassageChunks(course);
  const blockTypes = new Set(chunks.map((c) => c.blockType));
  assert.ok(blockTypes.has('concept'));
  assert.ok(blockTypes.has('compare'));
  assert.ok(blockTypes.has('example'));
  assert.ok(blockTypes.has('callout'));
  assert.ok(blockTypes.has('prose'));

  // 3-layer tokenizer splits camelCase/snake_case, stems English, and creates CJK bigrams
  const toks = tokenizeHybridText('DirtyPageTable no_force 补偿日志');
  assert.ok(toks.includes('dirty'));
  assert.ok(toks.includes('page'));
  assert.ok(toks.includes('table'));
  assert.ok(toks.includes('force'));
  assert.ok(toks.includes('补偿'));

  // Query hitting a callout block (`CLR` / `UndoNextLSN`) must retrieve callout chunk
  const idx = getCoursePassageIndex(course);
  const hitRes = idx.retrieve('UndoNextLSN 补偿日志 为什么不循环');
  assert.ok(hitRes.hits.length > 0);
  assert.equal(hitRes.lowConfidence, false);
  assert.ok(
    hitRes.hits.some((h) => h.chunk.blockType === 'callout' && h.chunk.blockId === 'co-clr-pitfall'),
  );

  // Unrelated out-of-domain query triggers low-confidence abstention guard
  const missRes = idx.retrieve('量子纠缠与暗物质宇宙微波背景');
  assert.equal(missRes.lowConfidence, true);

  // Query-centered excerpt finds middle match instead of blindly clipping from char 0
  const centered = centerExcerptAroundQuery(
    course.concepts['c-aries'].concept.plainTextZh,
    'ARIES Analysis Redo Undo',
    120,
  );
  assert.ok(centered.includes('ARIES'), `Expected centered excerpt to preserve ARIES, got: ${centered}`);

  // Monolingual zh mode gets full maxBody budget (no 50% English budget waste) and deterministic [S#] citations
  const ragZh = buildAiRagContext({
    course,
    searchEngine: new BilingualSearchEngine([]),
    userQuery: 'CLR UndoNextLSN 和 STEAL NO-FORCE 区别',
    seed: null,
    enableNoteRag: true,
    languageMode: 'zh',
  });
  assert.ok(ragZh.sourceCitations.length >= 2);
  assert.equal(ragZh.sourceCitations[0].num, 1);
  assert.ok(ragZh.turnContextBlock.includes('[S1]'));
  assert.ok(!ragZh.turnContextBlock.includes('**English Note**:'));
});

test('W2-2: Tier 1 Int8 .skemb quantization + Tier 2 reuse/custom resolver & >=95% coverage gate', async () => {
  const v1 = [0.9, 0.1, -0.4, 0.7, 0.2, -0.8, 0.5, 0.3];
  const v2 = [0.88, 0.12, -0.39, 0.68, 0.22, -0.78, 0.49, 0.31];
  const q1 = quantizeVectorInt8(v1);
  const q2 = quantizeVectorInt8(v2);
  const sim = cosineSimilarityInt8(q1.q, q2.q);
  assert.ok(sim > 0.99, `Expected high cosine similarity after Int8 quantization, got ${sim}`);

  const bundle = encodeSkembBundle('w2-course', 'openai:sf:bge-m3', [
    { chunkId: 'ch-1', contentHash: 'a1b2c3d4', vector: v1 },
  ]);
  const decoded = decodeSkembBundle(bundle);
  assert.equal(decoded.length, 1);
  assert.equal(decoded[0].chunkId, 'ch-1');
  assert.equal(decoded[0].dim, 8);

  // 3A+3B Unified Embedding Config Resolver
  assert.equal(
    suggestEmbeddingModelForProfile({
      provider: 'openai-compatible',
      baseUrl: 'https://api.siliconflow.com/v1',
    }).model,
    'BAAI/bge-m3',
  );
  assert.equal(
    suggestEmbeddingModelForProfile({
      provider: 'openai-compatible',
      baseUrl: 'http://127.0.0.1:11434/v1',
    }).model,
    'nomic-embed-text',
  );

  const cfg = normalizeAiConfig({
    ...createDefaultAiConfig(),
    profiles: [
      {
        ...createDefaultAiConfig().profiles[0],
        id: 'p-sf',
        baseUrl: 'https://api.siliconflow.com/v1',
        apiKey: 'sk-test-reuse-key',
      },
    ],
    activeProfileId: 'p-sf',
    embedding: {
      enabled: true,
      mode: 'reuse_chat',
      provider: 'openai-compatible',
      baseUrl: '',
      apiKey: '',
      model: '',
      dimensions: null,
    },
  });
  const reused = resolveEffectiveEmbeddingConfig(cfg);
  assert.ok(reused);
  assert.equal(reused.model, 'BAAI/bge-m3');
  assert.equal(reused.apiKey, 'sk-test-reuse-key');

  // Coverage gate: 0% cached vectors -> passedGate === false (never calls network!)
  const course = makeRichWave2Course();
  const chunks = extractCoursePassageChunks(course);
  const gateRes = await querySemanticScoresWithCoverageGate(
    course.meta.id,
    chunks,
    'ARIES recovery',
    reused,
  );
  assert.equal(gateRes.passedGate, false);
  assert.equal(gateRes.coverageRatio, 0);
});

test('W2-3: [S#] hallucination stripping, PlantUML local encoder & privacy default', async () => {
  const validNums = new Set([1, 2]);
  const cleaned = stripHallucinatedCitations(
    'WAL 要求日志先落盘 [S1]，而 CLR 不会二次撤销 [S2]；幻觉来源 [S9] 和 [S42] 必须消失。',
    validNums,
  );
  assert.ok(cleaned.includes('[S1]'));
  assert.ok(cleaned.includes('[S2]'));
  assert.ok(!cleaned.includes('[S9]'));
  assert.ok(!cleaned.includes('[S42]'));

  // PlantUML pure-JS encoder produces URL-safe PlantUML 64-char alphabet
  const b64 = encodePlantUmlBytes(new Uint8Array([1, 2, 3, 4, 5, 6]));
  assert.match(b64, /^[0-9A-Za-z_-]+$/);
  const encoded = await encodePlantUmlSource('@startuml\nAlice -> Bob: WAL\n@enduml');
  assert.ok(encoded.length > 6);
  assert.match(encoded, /^[0-9A-Za-z_-]+$/);
  const url = buildPlantUmlImageUrl('https://kroki.io/plantuml/svg/', encoded);
  assert.equal(url, `https://kroki.io/plantuml/svg/${encoded}`);

  // Privacy default: PlantUML remote auto-render MUST be off by default
  const defCfg = createDefaultAiConfig();
  assert.equal(defCfg.plantuml?.rememberAllowRemote, false);
});

test('W2-4: Image generation 3-protocol adaptation, directive parser & zero key/vector/image leak to JSON backup', () => {
  const md = [
    '下面为你生成 WAL 原理类比图：',
    '<!--sk-image-gen:{"prompt":"Clean flat editorial diagram of Write-Ahead Logging notebook before vault","aspectRatio":"16:9","caption":"WAL 预写日志类比"}-->',
  ].join('\n');
  const directives = parseImageGenDirectives(md);
  assert.equal(directives.length, 1);
  assert.equal(directives[0].aspectRatio, '16:9');
  assert.equal(directives[0].caption, 'WAL 预写日志类比');

  // SiliconFlow uses `image_size`, OpenAI uses `size`, Gemini uses `responseModalities`
  const sfReq = buildImageGenRequest(
    {
      enabled: true,
      protocol: 'siliconflow-images',
      baseUrl: 'https://api.siliconflow.com/v1',
      apiKey: 'sk-sf',
      model: 'black-forest-labs/FLUX.1-schnell',
      defaultAspectRatio: '16:9',
      autoTriggerPolicy: 'confirm_card',
    },
    directives[0],
  );
  assert.equal(sfReq.url, 'https://api.siliconflow.com/v1/images/generations');
  assert.equal(sfReq.body.image_size, '1024x576');

  const oaiReq = buildImageGenRequest(
    {
      enabled: true,
      protocol: 'openai-images',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-oai',
      model: 'gpt-image-1',
      defaultAspectRatio: '16:9',
      autoTriggerPolicy: 'confirm_card',
    },
    directives[0],
  );
  assert.equal(oaiReq.body.size, '1536x1024');

  const gemReq = buildImageGenRequest(
    {
      enabled: true,
      protocol: 'gemini-image',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: 'AIza-test',
      model: 'gemini-2.5-flash-image',
      defaultAspectRatio: '16:9',
      autoTriggerPolicy: 'confirm_card',
    },
    directives[0],
  );
  assert.match(gemReq.url, /:generateContent$/);
  assert.deepEqual(
    (gemReq.body.generationConfig as { responseModalities: string[] }).responseModalities,
    ['TEXT', 'IMAGE'],
  );

  // Disabled imageGen returns null cleanly
  assert.equal(resolveEffectiveImageGenConfig(createDefaultAiConfig()), null);

  // ProgressSnapshot JSON merge strictly excludes embedding/image API keys, vectors, and media blobs
  const emptySnap: ProgressSnapshot = {
    schemaVersion: 1,
    exportedAt: '2026-12-30T00:00:00.000Z',
    conceptProgress: [],
    fsrsCards: [],
    examAttempts: [],
    wrongItems: [],
  };
  const { merged } = mergeProgressSnapshots(emptySnap, {
    schemaVersion: 1,
    includedSections: ['prompt_presets'],
    userSettings: [
      {
        key: 'ai_config_embedding_api_key',
        scope: 'global',
        kind: 'ai_config',
        updatedAt: '2026-12-30T00:00:00.000Z',
        valueJson: '{"apiKey":"sk-must-never-leak"}',
      },
    ],
  });
  assert.equal((merged.userSettings ?? []).length, 0);

  // Verify CMT321 proxy script allowlist if present on this machine
  const proxyScript = 'F:\\大学课程\\大三上\\321数据库\\artifacts\\swarm-prep\\deploy-cloudflare.ps1';
  if (fs.existsSync(proxyScript)) {
    const content = fs.readFileSync(proxyScript, 'utf8');
    assert.ok(content.includes('\\/embeddings'));
    assert.ok(content.includes('\\/images\\/generations'));
    assert.ok(content.includes(':predict'));
  }
});
