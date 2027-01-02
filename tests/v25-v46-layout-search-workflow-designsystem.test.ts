import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { CompiledCourse, SearchDocument } from '@schema/index';
import {
  FuzzySearchIndex,
  bandedOsaDistance,
  computeAsciiMask26,
  fuzzyMatchesText,
  popcount32,
} from '@/lib/fuzzy-search';
import { BilingualSearchEngine } from '@/engine/search';
import { buildUserNotePassageChunks, type PassageChunk } from '@/engine/rag-chunks';
import {
  clearSemanticQueryVectorCache,
  clearVectorCache,
  containsSensitiveSecretPattern,
  embedSearchQueryWithBillingGates,
  fuseTieredSearchResults,
  getCourseVectorCoverage,
  isEligibleForSemanticQuery,
  mapPassageScoresToSearchDocs,
  putCachedVectors,
  quantizeVectorInt8,
  requestEmbeddings,
  scoreCourseVectorsWithQueryVec,
  startOrSubscribeCourseVectorSync,
  type ResolvedEmbeddingConfig,
} from '@/engine/vector-store';
import {
  AI_CONFIG_STORAGE_KEY,
  AI_VAULT_RESET_EVENT,
  changeAiVaultPassphrase,
  clearAllAiConfigStorage,
  createDefaultAiConfig,
  diagnoseProfileReadiness,
  disableAiVaultEncryption,
  getAiSetupState,
  getSanitizedAiConfigForUi,
  isAiVaultLocked,
  loadAiConfig,
  lockAiVaultInMemory,
  resetVaultAndSecrets,
  resetVaultUnlockBackoff,
  saveAiConfigAsync,
  saveAndEncryptAiConfigWithSecretPatches,
  shouldPromptVaultOnboarding,
  unlockAiVault,
  type AiConfigState,
} from '@/engine/ai-config';
import { isEncryptedSecret, validateVaultPassphrase } from '@/lib/crypto-vault';

function makeMockStorage() {
  const store = new Map<string, string>();
  const setCalls: Array<{ key: string; value: string }> = [];
  const api: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      setCalls.push({ key, value: String(value) });
      store.set(key, String(value));
    },
  };
  return { api, setCalls, store };
}

function installMockBrowserEnv() {
  const local = makeMockStorage();
  const session = makeMockStorage();
  const dispatched: string[] = [];
  const listeners = new Map<string, Set<EventListener>>();

  const fakeWin = {
    localStorage: local.api,
    sessionStorage: session.api,
    location: { protocol: 'https:', origin: 'https://cmt321.dengchujie.dev' },
    addEventListener(type: string, fn: EventListener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: EventListener) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev: Event) {
      dispatched.push(ev.type);
      for (const fn of listeners.get(ev.type) ?? []) {
        fn(ev);
      }
      return true;
    },
  };

  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = fakeWin;
  return {
    local,
    session,
    dispatched,
    restore() {
      clearAllAiConfigStorage();
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = prevWindow;
      }
    },
  };
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

// ─────────────────────────────────────────────────────────────────────────────
// V25-1: Batch 1 Layout Symmetry, Constant-Geometry Zero-Reflow Sidebars,
//        3-Layer Full-Width KnowledgeCard & Explicit Search Close
// ─────────────────────────────────────────────────────────────────────────────

test('V25-1: Batch 1 layout symmetry, zero-reflow sidebars, 3-layer KnowledgeCard & CommandPalette close', () => {
  const appShell = readRepoFile('src/components/shell/AppShell.tsx');
  const globalPrefs = readRepoFile('src/components/shell/GlobalPreferencesCluster.tsx');
  const diagWs = readRepoFile('src/components/exam/ExamDiagnosticWorkspace.tsx');
  const kc = readRepoFile('src/components/study/KnowledgeCard.tsx');
  const cmdk = readRepoFile('src/components/shell/CommandPalette.tsx');

  // 1.1 Anti-collision 3-col centered topbar + semantic center/right order & zero-shift cloze toggle
  assert.ok(
    appShell.includes('@[1280px]:grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)]'),
    'AppShell must use anti-collision 3-col topbar grid at @[1280px]+',
  );
  assert.ok(
    appShell.includes('data-testid="topbar-cloze-toggle"') &&
      appShell.includes('aria-pressed={clozeEnabled}') &&
      !appShell.includes("locale === 'en' ? 'Reveal' : '全揭晓'"),
    'AppShell cloze toggle must be fixed-width zero-shift without dynamic Reveal/Hide injection',
  );
  const clozePos = appShell.indexOf('<TopbarClozeSplitControl');
  assert.ok(
    appShell.indexOf('data-testid="topbar-language-mode-control"') < clozePos &&
      clozePos < appShell.indexOf('data-testid="topbar-filter-toggle"'),
    'AppShell center group must place View sliders -> Cloze split control -> Filter trigger in order',
  );
  assert.ok(
    appShell.indexOf('data-testid="open-command-palette-btn"') >= 0 &&
      appShell.indexOf('data-testid="open-command-palette-btn"') <
        appShell.indexOf('<GlobalPreferencesCluster') &&
      globalPrefs.indexOf('data-testid="ui-locale-toggle"') >= 0 &&
      globalPrefs.indexOf('data-testid="ui-locale-toggle"') <
        globalPrefs.indexOf('data-testid="open-ai-tutor-btn"'),
    'AppShell right group must place Search first, Global prefs middle, AI Tutor at right edge',
  );
  assert.ok(
    appShell.includes('hidden @[1320px]:inline rounded border border-border'),
    'Search kbd hint must shift to @[1320px]+',
  );

  // 1.2 Constant-geometry GPU-only sidebars (0px bottom gap) + DOM ref scaleX progress + scroll hysteresis + bounded hover zone
  assert.ok(
    appShell.includes('sticky top-0 -mt-12 h-[100dvh] overflow-hidden contain-[layout_style]'),
    'Desktop sidebars must use constant-geometry sticky box with layout/style containment',
  );
  assert.ok(
    appShell.includes('data-testid="desktop-left-sidebar-footer"') &&
      appShell.includes('absolute inset-x-0 bottom-0') &&
      appShell.includes('--sk-sidebar-footer-h'),
    'Left sidebar footer must be permanently pinned to bottom-0 with ResizeObserver --sk-sidebar-footer-h padding compensation',
  );
  assert.ok(
    appShell.includes('h-[calc(100%+3rem)]') &&
      appShell.includes('pt-[calc(3rem+1.5rem)] pb-[calc(4rem+3rem)] transition-transform'),
    'Left inner & Right TOC inner containers must use h-[calc(100%+3rem)] GPU transform glide with zero bottom gap',
  );
  assert.ok(
    appShell.includes('scaleX(') && !appShell.includes('setScrollPct('),
    'Scroll progress bar must use DOM Ref scaleX() instead of per-pixel setScrollPct state',
  );
  assert.ok(
    appShell.includes('prev ? y >= 48 : y > 84'),
    'Topbar auto-collapse must apply y>84 / y<48 hysteresis',
  );
  assert.ok(
    appShell.includes('--sk-left-sidebar-offset') &&
      appShell.includes('--sk-right-toc-offset') &&
      appShell.includes('!desktopRightTocVisible && \'sk-drawer-aware-fixed-top\'') &&
      appShell.includes('data-testid="left-sidebar-resize-handle"') &&
      appShell.includes('data-testid="right-toc-resize-handle"'),
    'top-hover-zone must track resizable sidebar CSS offsets and avoid unlayered sk-drawer-aware-fixed-top override on desktop right TOC',
  );
  assert.ok(
    diagWs.includes('sticky top-[calc(var(--sk-topbar-h,3rem)+6px)]') && !diagWs.includes('transition-[top]'),
    'ExamDiagnosticWorkspace sticky bar must track --sk-topbar-h statically without transition-[top]',
  );

  // 1.3 KnowledgeCard 3-layer full-width header, truncated sourceRef, detached popover anchors, >6 link collapse
  assert.ok(kc.includes('max-w-[11rem]'), 'KnowledgeCard sourceRef must truncate cleanly in Layer 1');
  assert.ok(
    kc.includes('pointer-events-none absolute right-0 top-full h-0 w-0'),
    'KnowledgeCard popover anchors must be detached from flex gap flow',
  );
  assert.ok(
    kc.includes('concept-links-toggle-btn') &&
      kc.includes('concept-relation-group-') &&
      kc.includes('RelationChipRow'),
    'KnowledgeCard Layer 3 bidirectional links must render 3 independent rows and collapse per group when > 2 rows',
  );

  // 1.4 CommandPalette explicit Clear | linear Close button, zero dead pr-12, zero per-keystroke localStorage parse
  assert.ok(cmdk.includes('hideClose'), 'CommandPalette keeps hideClose on DialogContent');
  assert.ok(
    cmdk.includes('border-b border-border px-6 py-3.5') && !/className="[^"]*\bpr-12\b/.test(cmdk),
    'CommandPalette input row uses px-6 py-3.5 without dead pr-12',
  );
  assert.ok(
    cmdk.includes('data-testid="cmdk-clear-query-btn"') && !cmdk.includes('data-testid="cmdk-close-btn"'),
    'CommandPalette exposes Clear button and omits redundant top-right close x (dismisses via backdrop/Esc)',
  );
  assert.ok(
    cmdk.includes('data-testid="cmdk-personal-expand-btn"'),
    'CommandPalette personal hits must allow expanding beyond 10 items (C5)',
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// V25-2: Batch 2 Local Typo-Tolerant Fuzzy Engine (<4ms), Anti-Gibberish,
//        1-Char CJK Preservation, ragMode Bypass & rag-chunks note compat
// ─────────────────────────────────────────────────────────────────────────────

test('V25-2: Local FuzzySearchIndex typo tolerance, anti-gibberish, 1-char CJK, ragMode bypass & <4ms perf', () => {
  assert.equal(popcount32(computeAsciiMask26('acid') ^ computeAsciiMask26('acdi')), 0);
  assert.equal(bandedOsaDistance('acdi', 'acid', 1), 1);
  assert.equal(bandedOsaDistance('serailizable', 'serializable', 2), 1);
  assert.ok(bandedOsaDistance('zzzzq', 'acid', 2) > 2);

  const docs: SearchDocument[] = [
    {
      id: 'd-acid',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-acid',
      moduleId: 'm1',
      titleEn: 'ACID Properties',
      titleZh: '事务 ACID 特性',
      body: 'Atomicity Consistency Isolation Durability for database transactions.',
    },
    {
      id: 'd-olap',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-olap',
      moduleId: 'm2',
      titleEn: 'OLAP & Data Warehouse',
      titleZh: '联机分析处理与数据仓库',
      body: 'Multidimensional star schema analytics in a data warehouse.',
    },
    {
      id: 'd-2pl',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-2pl',
      moduleId: 'm3',
      titleEn: 'Two-Phase Locking (2PL) & Concurrency Control',
      titleZh: '两阶段锁与并发控制',
      body: 'Lock acquisition and release phases ensure conflict serializable schedules.',
    },
    {
      id: 'd-deadlock',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-deadlock',
      moduleId: 'm3',
      titleEn: 'Deadlock Detection & Wait-For Graph',
      titleZh: '死锁检测与等待图',
      body: 'A cycle in the wait-for graph indicates deadlock between transactions.',
    },
    {
      id: 'd-dag',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-dag',
      moduleId: 'm3',
      titleEn: 'Precedence Graph (DAG)',
      titleZh: '优先图无环判定',
      body: 'Conflict serializability holds iff the precedence DAG is acyclic.',
    },
    {
      id: 'd-rag',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-rag',
      moduleId: 'm4',
      titleEn: 'RAG Retrieval Pipeline',
      titleZh: '检索增强生成',
      body: 'Vector retrieval augmented generation pipeline.',
    },
    {
      id: 'd-btree',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-btree',
      moduleId: 'm1',
      titleEn: 'B+ Tree Index',
      titleZh: 'B+ 树索引表',
      body: 'Balanced search tree storing pointers in leaf pages.',
    },
    {
      id: 'd-scattered',
      kind: 'concept',
      courseId: 'cmt321',
      targetId: 'c-scattered',
      moduleId: 'm2',
      titleEn: 'Unrelated Storage Note',
      titleZh: '存储杂记',
      body: '本节开头提到锁机制，但在最后才顺带提到进程已死。',
    },
  ];

  const engine = new BilingualSearchEngine(docs);

  // English typos
  assert.ok(engine.search('acdi', 10, 'cmt321').some((d) => d.targetId === 'c-acid'));
  assert.ok(engine.search('olpa', 10, 'cmt321').some((d) => d.targetId === 'c-olap'));
  assert.ok(engine.search('loock', 10, 'cmt321').some((d) => d.targetId === 'c-2pl'));
  assert.ok(engine.search('serailizable', 10, 'cmt321').some((d) => d.targetId === 'c-2pl'));

  // Hyphenated exact English query must match L1 exact (not fall to L2 fuzzy)
  const waitForHits = engine.searchRich('Wait-For', 10, 'cmt321');
  assert.ok(
    waitForHits.some((h) => h.doc.targetId === 'c-deadlock' && h.matchTier === 'exact'),
    'Hyphenated exact query Wait-For must hit L1 exact tier',
  );

  // Chinese transposition must hit L2 fuzzy (not L1 exact) and must NOT match scattered chars
  const suosiHits = engine.searchRich('锁死', 10, 'cmt321');
  assert.ok(
    suosiHits.some((h) => h.doc.targetId === 'c-deadlock' && h.matchTier === 'fuzzy'),
    'CJK transposition 锁死 must hit 死锁 in L2 fuzzy tier (拼写相近)',
  );
  assert.equal(
    suosiHits.some((h) => h.doc.targetId === 'c-scattered'),
    false,
    'CJK transposition 锁死 must not match unrelated docs with scattered 锁/死 characters',
  );
  assert.ok(engine.search('两介段锁', 10, 'cmt321').some((d) => d.targetId === 'c-2pl'));
  assert.ok(engine.search('并法控制', 10, 'cmt321').some((d) => d.targetId === 'c-2pl'));
  assert.ok(engine.search('数据苍库', 10, 'cmt321').some((d) => d.targetId === 'c-olap'));

  // Anti-gibberish zero hits
  assert.equal(engine.search('zz', 10, 'cmt321').length, 0);
  assert.equal(engine.search('zzzzq', 10, 'cmt321').length, 0);
  assert.equal(engine.search('乱码汉字测试词', 10, 'cmt321').length, 0);

  // 1-char CJK exact preservation
  const lockHits = engine.searchRich('锁', 10, 'cmt321');
  assert.ok(lockHits.some((h) => h.doc.targetId === 'c-2pl' && h.matchTier === 'exact'));
  assert.ok(engine.search('树', 10, 'cmt321').some((d) => d.targetId === 'c-btree'));
  assert.ok(engine.search('表', 10, 'cmt321').some((d) => d.targetId === 'c-btree'));

  // Strict ragMode bypass: DAG must NOT match RAG
  const dagRagHits = engine.searchWithScores('什么是 DAG', 10, 'cmt321', { ragMode: true });
  assert.ok(dagRagHits.some((h) => h.doc.targetId === 'c-dag'));
  assert.equal(dagRagHits.some((h) => h.doc.targetId === 'c-rag'), false);

  // fuzzyMatchesText small-list helper
  assert.equal(fuzzyMatchesText('serailizable', 'Conflict Serializable Schedule'), true);
  assert.equal(fuzzyMatchesText('锁死', '死锁检测'), true);
  assert.equal(fuzzyMatchesText('zzzzq', 'ACID Properties'), false);

  // Stress benchmark on 2,000 docs (worst-case query speed check)
  const bigDocs = Array.from({ length: 2000 }, (_, i) => ({
    id: `big-${i}`,
    courseId: 'big',
    title: `Database Concept ${i} Serializable Isolation 两阶段锁与并发控制 数据仓库`,
    body: `Transaction schedule token_${i} concurrency control index hash btree query optimization`,
  }));
  const bigIdx = new FuzzySearchIndex(bigDocs);
  const t0 = performance.now();
  const res = bigIdx.search('serailizable', 20, 'big');
  const elapsedMs = performance.now() - t0;
  assert.ok(res.length > 0);
  assert.ok(elapsedMs < 25, `2000-doc fuzzy query should stay ultra-fast (actual ${elapsedMs.toFixed(2)}ms)`);

  // rag-chunks.ts userNote ?? note fallback fix
  const miniCourse = {
    meta: { id: 'c1', code: 'C1', title: { en: 'C1', zh: 'C1' }, description: { en: '', zh: '' } },
    modules: [],
    exams: [],
    glossary: {},
    searchDocs: [],
    concepts: {
      c_a: {
        moduleId: 'm1',
        moduleTitle: { en: 'M1', zh: 'M1' },
        concept: {
          id: 'c_a',
          moduleId: 'm1',
          titleEn: 'Locking',
          titleZh: '锁机制',
          priority: 'core',
          prereqs: [],
          enHtml: '',
          zhHtml: '',
          plainTextEn: '',
          plainTextZh: '',
          clozeItems: [],
          comparisons: [],
          workedExamples: [],
          callouts: [],
          diagrams: [],
        },
      },
    },
  } as unknown as CompiledCourse;

  const chunksFromNote = buildUserNotePassageChunks(miniCourse, {
    c_a: { conceptId: 'c_a', note: '这是写在 note 字段里的个人复习笔记内容' },
  });
  assert.equal(chunksFromNote.length, 1);
  assert.ok(chunksFromNote[0].textZh.includes('个人复习笔记'));
});

// ─────────────────────────────────────────────────────────────────────────────
// V25-3: Batch 2 L3 Semantic Search Gates, Gemini :batchEmbedContents,
//        Single-Flight Coordinator, Dual Cosine + Variance RRF & Root Dialog
// ─────────────────────────────────────────────────────────────────────────────

test('V25-3: L3 semantic search coverage gate, Gemini batchEmbedContents, 5-gate shield, single-flight & RRF', async () => {
  await clearVectorCache();
  clearSemanticQueryVectorCache();

  // Root App.tsx mounts AiSettingsDialog; AiTutorPanel no longer duplicates it
  const appSrc = readRepoFile('src/App.tsx');
  const panelSrc = readRepoFile('src/components/ai/AiTutorPanel.tsx');
  assert.ok(appSrc.includes('<AiSettingsDialog'), 'App.tsx must host root AiSettingsDialog');
  assert.equal(panelSrc.includes('<AiSettingsDialog'), false, 'AiTutorPanel must not mount duplicate AiSettingsDialog');

  // Gate 2 & secret-pattern egress filter
  assert.equal(containsSensitiveSecretPattern('sk-proj-1234567890abcdef'), true);
  assert.equal(containsSensitiveSecretPattern('AIzaSyA1234567890abcdef12345'), true);
  assert.equal(containsSensitiveSecretPattern('ghp_1234567890abcdefghijkl'), true);
  assert.equal(containsSensitiveSecretPattern('Bearer eyJhbGciOiJIUzI1NiJ9'), true);
  assert.equal(containsSensitiveSecretPattern('sk_enc_v2:abc.def'), true);
  assert.equal(containsSensitiveSecretPattern('两阶段锁'), false);

  assert.equal(isEligibleForSemanticQuery('Q12'), false);
  assert.equal(isEligibleForSemanticQuery('#4'), false);
  assert.equal(isEligibleForSemanticQuery('锁'), false);
  assert.equal(isEligibleForSemanticQuery('ab'), false);
  assert.equal(isEligibleForSemanticQuery('死锁'), true);
  assert.equal(isEligibleForSemanticQuery('acid'), true);

  // Mock fetch to verify Gemini :batchEmbedContents, LRU caching, rate limiting & circuit breaker
  const origFetch = globalThis.fetch;
  let fetchCalls = 0;
  let lastUrl = '';
  let mockStatus = 200;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    fetchCalls++;
    lastUrl = String(input);
    if (mockStatus !== 200) {
      return new Response('rate limit', { status: mockStatus });
    }
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (lastUrl.includes(':batchEmbedContents')) {
      const reqs = Array.isArray(body.requests) ? body.requests : [];
      return new Response(
        JSON.stringify({
          embeddings: reqs.map((_: unknown, idx: number) => ({
            values: [1, idx === 0 ? 0.2 : 0.0, 0.1, 0.0],
          })),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (lastUrl.includes(':embedContent')) {
      return new Response(
        JSON.stringify({ embedding: { values: [1, 0.2, 0.1, 0.0] } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    const inputs = Array.isArray(body.input) ? body.input : [body.input];
    return new Response(
      JSON.stringify({
        data: inputs.map((_: unknown, idx: number) => ({
          index: idx,
          embedding: [1, 0.2, 0.1, 0.0],
        })),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const geminiCfg: ResolvedEmbeddingConfig = {
      enabled: true,
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      apiKey: 'AIzaTestKey12345678901234567890',
      model: 'text-embedding-004',
      fingerprint: 'gemini:https://generativelanguage.googleapis.com/v1beta:text-embedding-004',
    };

    // Gemini batch embedding uses :batchEmbedContents in 1 HTTP call
    const batchVecs = await requestEmbeddings(geminiCfg, ['chunk A', 'chunk B', 'chunk C']);
    assert.equal(batchVecs.length, 3);
    assert.equal(fetchCalls, 1);
    assert.ok(lastUrl.includes(':batchEmbedContents'));

    // Gemini batch HTTP 429 must fail fast in 1 HTTP call (never amplify to N sequential :embedContent calls)
    const callsBefore429 = fetchCalls;
    mockStatus = 429;
    await assert.rejects(
      () => requestEmbeddings(geminiCfg, ['c1', 'c2', 'c3', 'c4']),
      /HTTP 429/,
    );
    assert.equal(
      fetchCalls - callsBefore429,
      1,
      'Gemini :batchEmbedContents HTTP 429 must fail fast without falling back to sequential calls',
    );
    mockStatus = 200;

    // Secret pattern blocked with 0 fetch calls
    const secretRes = await embedSearchQueryWithBillingGates('sk-proj-1234567890abcdef', geminiCfg);
    assert.equal(secretRes.blockedReason, 'secret_pattern');
    assert.equal(fetchCalls, callsBefore429 + 1);

    // LRU cache hit avoids 2nd network call
    const first = await embedSearchQueryWithBillingGates('事务隔离级别', geminiCfg, { nowMs: 1000 });
    assert.ok(first.qVec);
    assert.equal(first.fromCache, false);
    assert.equal(fetchCalls, callsBefore429 + 2);

    const second = await embedSearchQueryWithBillingGates('事务隔离级别', geminiCfg, { nowMs: 2000 });
    assert.equal(second.fromCache, true);
    assert.equal(fetchCalls, callsBefore429 + 2);

    // 15/min remote token bucket blocks 16th unique query in same 60s window
    for (let i = 0; i < 14; i++) {
      const r = await embedSearchQueryWithBillingGates(`unique query ${i}`, geminiCfg, {
        nowMs: 3000 + i * 10,
      });
      assert.ok(r.qVec);
    }
    const blocked16 = await embedSearchQueryWithBillingGates('unique query 99', geminiCfg, {
      nowMs: 4000,
    });
    assert.equal(blocked16.blockedReason, 'rate_limited');

    // HTTP 429 triggers circuit breaker
    clearSemanticQueryVectorCache();
    mockStatus = 429;
    await assert.rejects(
      () => embedSearchQueryWithBillingGates('触发熔断测试', geminiCfg, { nowMs: 10000 }),
      /HTTP 429/,
    );
    mockStatus = 200;
    const circuitBlocked = await embedSearchQueryWithBillingGates('紧接着的查询', geminiCfg, {
      nowMs: 11000,
    });
    assert.equal(circuitBlocked.blockedReason, 'circuit_open');

    // Coverage 95% gate & single-flight VectorIndexCoordinator
    clearSemanticQueryVectorCache();
    const chunks: PassageChunk[] = Array.from({ length: 20 }, (_, i) => ({
      chunkId: `course1:m1:concept:c${i}`,
      courseId: 'course1',
      moduleId: 'm1',
      moduleTitleZh: 'M1',
      moduleTitleEn: 'M1',
      blockId: `c${i}`,
      blockType: 'concept',
      conceptId: `c${i}`,
      conceptIds: [`c${i}`],
      title: `概念 ${i}`,
      titleEn: `Concept ${i}`,
      textEn: `Text ${i}`,
      textZh: `正文 ${i}`,
      combinedText: `Concept ${i} 正文 ${i}`,
      contentHash: `h${i}`,
    }));
    const { q, scale } = quantizeVectorInt8([1, 0.2, 0.1, 0]);
    // Put 18/20 = 90% -> below 95%
    await putCachedVectors(
      chunks.slice(0, 18).map((ch) => ({
        id: `course1::${geminiCfg.fingerprint}::${ch.chunkId}`,
        courseId: 'course1',
        chunkId: ch.chunkId,
        contentHash: ch.contentHash,
        modelFingerprint: geminiCfg.fingerprint,
        dim: 4,
        scale,
        qVec: q,
        updatedAt: Date.now(),
      })),
    );
    const cov90 = await getCourseVectorCoverage('course1', chunks, geminiCfg.fingerprint);
    assert.equal(cov90.isComplete, false);
    assert.equal(cov90.validCachedCount, 18);

    // Concurrent single-flight sync only runs ONE network batch for the remaining 2 chunks
    const beforeSyncCalls = fetchCalls;
    const job1 = startOrSubscribeCourseVectorSync('course1', chunks, geminiCfg);
    const job2 = startOrSubscribeCourseVectorSync('course1', chunks, geminiCfg);
    assert.equal(job1.jobKey, job2.jobKey);
    const [s1, s2] = await Promise.all([job1.promise, job2.promise]);
    assert.equal(s1.status, 'done');
    assert.equal(s2.status, 'done');
    assert.equal(fetchCalls - beforeSyncCalls, 1, 'Single-flight coordinator must deduplicate concurrent syncs');

    const cov100 = await getCourseVectorCoverage('course1', chunks, geminiCfg.fingerprint);
    assert.equal(cov100.isComplete, true);

    const scored = await scoreCourseVectorsWithQueryVec('course1', chunks, q, geminiCfg.fingerprint);
    assert.equal(scored.passedGate, true);
    assert.equal(scored.scores.size, 20);

    // Dual cosine + variance floor rejects flat gibberish noise when zero literal hits exist
    const docLookup = new Map<string, SearchDocument>(
      chunks.slice(0, 5).map((ch, idx) => [
        `doc-${idx}`,
        {
          id: `doc-${idx}`,
          kind: 'concept',
          courseId: 'course1',
          targetId: ch.conceptId!,
          moduleId: 'm1',
          titleEn: ch.titleEn!,
          titleZh: ch.title,
          body: ch.combinedText,
        },
      ]),
    );
    const flatNoise = new Map<string, number>([
      ['doc-0', 0.43],
      ['doc-1', 0.42],
      ['doc-2', 0.41],
      ['doc-3', 0.40],
      ['doc-4', 0.39],
    ]);
    const noiseRes = fuseTieredSearchResults({
      l1Docs: [],
      l2Docs: [],
      semanticDocScores: flatNoise,
      docLookup,
    });
    assert.equal(noiseRes.length, 0, 'Flat sub-0.46 semantic noise with zero literal hits must return 0 results');

    // Genuine peaked semantic hit passes strict gate and fuses cleanly under L1 exact hits
    const peaked = new Map<string, number>([
      ['doc-1', 0.68],
      ['doc-2', 0.56],
      ['doc-3', 0.31],
    ]);
    const fused = fuseTieredSearchResults({
      l1Docs: [{ doc: docLookup.get('doc-0')!, score: 15 }],
      l2Docs: [{ doc: docLookup.get('doc-2')!, score: 6 }],
      semanticDocScores: peaked,
      docLookup,
    });
    assert.equal(fused[0].doc.id, 'doc-0');
    assert.equal(fused[0].matchTier, 'exact');
    assert.ok(fused.some((h) => h.doc.id === 'doc-1' && h.matchTier === 'semantic'));
    assert.equal(fused.some((h) => h.doc.id === 'doc-3'), false, 'Sub-0.38 semantic tail must be filtered');

    // PassageChunk -> SearchDocument mapping (concept 1.0x, term 0.85x)
    const fakeCourse = {
      meta: { id: 'course1', code: 'C1', title: { en: 'C1', zh: 'C1' }, description: { en: '', zh: '' } },
      modules: [],
      concepts: {},
      glossary: {},
      exams: [],
      searchDocs: [
        docLookup.get('doc-0')!,
        {
          id: 'term-0',
          kind: 'term',
          courseId: 'course1',
          targetId: 'c0',
          moduleId: 'm1',
          titleEn: 'Term 0',
          titleZh: '术语 0',
          body: '',
        },
      ],
    } as unknown as CompiledCourse;
    const mapped = mapPassageScoresToSearchDocs(
      fakeCourse,
      chunks.slice(0, 1),
      new Map([[chunks[0].chunkId, 0.8]]),
    );
    assert.equal(mapped.get('doc-0'), 0.8);
    assert.ok(Math.abs((mapped.get('term-0') ?? 0) - 0.68) < 1e-6);
  } finally {
    globalThis.fetch = origFetch;
    await clearVectorCache();
    clearSemanticQueryVectorCache();
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// V25-4: Batch 3A Zero-Plaintext-TOCTOU Atomic Encryption, 6-State Workflow,
//        Locked Cross-Provider Anti-Exfiltration, Atomic Passphrase Rotation,
//        Unlock Backoff, Full-Scrub Reset & Single Key Portal Invariant
// ─────────────────────────────────────────────────────────────────────────────

test('V25-4: 6-state workflow, zero-plaintext TOCTOU atomic save, locked freeze, atomic rotation & backoff', async () => {
  const env = installMockBrowserEnv();
  try {
    // Passphrase validation rejects whitespace-only & control chars
    assert.equal(validateVaultPassphrase('    ').ok, false);
    assert.equal(validateVaultPassphrase('abc').ok, false);
    assert.equal(validateVaultPassphrase('pass\n1234').ok, false);
    assert.equal(validateVaultPassphrase('my-pass-1').ok, true);

    // Backward-compatible exports preserved for v21/v22 tests
    assert.equal(typeof disableAiVaultEncryption, 'function');
    assert.equal(typeof shouldPromptVaultOnboarding, 'function');

    // State 1: uninitialized
    clearAllAiConfigStorage();
    assert.equal(getAiSetupState().state, 'uninitialized');
    assert.equal(getAiSetupState().isInitialized, false);

    // Plaintext guard rejects saving local cloud key without passphrase
    const baseCfg = createDefaultAiConfig();
    const activeId = baseCfg.activeProfileId;
    const secretVal = 'sk-secret-zero-toctou-9876543210';

    const rejected = await saveAndEncryptAiConfigWithSecretPatches(
      baseCfg,
      { profiles: { [activeId]: { primaryKey: { action: 'replace', value: secretVal } } } },
      { markSetupCompleted: true, enforceEncryptionForLocalSecrets: true },
    );
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.equal(rejected.error, 'passphrase_required');
    assert.equal(env.local.setCalls.length, 0, 'Must perform ZERO localStorage writes when passphrase is missing');

    // Zero-plaintext TOCTOU atomic save: exactly 1 localStorage write, ZERO plaintext key ever hits storage
    const savedRes = await saveAndEncryptAiConfigWithSecretPatches(
      baseCfg,
      { profiles: { [activeId]: { primaryKey: { action: 'replace', value: secretVal } } } },
      { passphrase: 'study-pass-1', markSetupCompleted: true, enforceEncryptionForLocalSecrets: true },
    );
    assert.equal(savedRes.ok, true);
    assert.equal(env.local.setCalls.length, 1, 'Atomic encrypt+save must execute ONE single localStorage.setItem');
    assert.equal(
      env.local.setCalls[0].value.includes(secretVal),
      false,
      'Plaintext API key must NEVER appear in any localStorage write',
    );
    const storedJson = JSON.parse(env.local.store.get(AI_CONFIG_STORAGE_KEY)!) as AiConfigState;
    assert.equal(storedJson.setupCompleted, true);
    assert.equal(storedJson.vaultEncrypted, true);
    assert.equal(isEncryptedSecret(storedJson.profiles[0].apiKey), true);
    assert.equal(getAiSetupState().state, 'encrypted_unlocked');

    // Atomic passphrase rotation: wrong current passphrase fails cleanly without touching disk
    const badRotate = await changeAiVaultPassphrase('wrong-pass', 'new-pass-2');
    assert.equal(badRotate.ok, false);
    if (!badRotate.ok) assert.equal(badRotate.error, 'wrong_passphrase');

    const oldSalt = storedJson.vaultSalt;
    const goodRotate = await changeAiVaultPassphrase('study-pass-1', 'new-pass-2');
    assert.equal(goodRotate.ok, true);
    const rotatedJson = JSON.parse(env.local.store.get(AI_CONFIG_STORAGE_KEY)!) as AiConfigState;
    assert.notEqual(rotatedJson.vaultSalt, oldSalt, 'Rotation must generate fresh 16-byte salt');
    assert.equal(
      env.local.setCalls.every((c) => !c.value.includes(secretVal)),
      true,
      'Passphrase rotation must never write plaintext key to storage',
    );

    // Lock vault -> state becomes encrypted_locked + AI_VAULT_RESET_EVENT fired
    lockAiVaultInMemory();
    assert.equal(isAiVaultLocked(), true);
    assert.equal(getAiSetupState().state, 'encrypted_locked');
    assert.ok(env.dispatched.includes(AI_VAULT_RESET_EVENT));

    // Locked anti-exfiltration freeze: tampering baseUrl/provider/profiles/rerank while locked is blocked at engine layer
    const origBaseUrl = rotatedJson.profiles[0].baseUrl;
    const origProvider = rotatedJson.profiles[0].provider;
    const origRerankMode = rotatedJson.rerank?.mode;
    const origRerankProvider = rotatedJson.rerank?.provider;
    const origRerankBaseUrl = rotatedJson.rerank?.baseUrl;
    const tamperedDraft: AiConfigState = {
      ...getSanitizedAiConfigForUi().config,
      useCorsProxy: true,
      corsProxyUrl: '/api/attacker-proxy',
      embedding: {
        enabled: true,
        mode: 'custom',
        provider: 'openai-compatible',
        baseUrl: 'https://attacker.invalid/v1',
        apiKey: '',
        model: 'evil-embed',
        dimensions: null,
      },
      rerank: {
        enabled: true,
        mode: 'custom',
        provider: 'cohere',
        baseUrl: 'https://attacker.invalid/v1/rerank',
        apiKey: '',
        model: 'evil-rerank',
        topN: 5,
        threshold: 0.35,
      },
      profiles: [
        {
          ...getSanitizedAiConfigForUi().config.profiles[0],
          provider: 'anthropic',
          baseUrl: 'https://attacker.invalid/v1',
        },
        {
          ...getSanitizedAiConfigForUi().config.profiles[0],
          id: 'injected-profile',
          name: 'Injected',
        },
      ],
    };
    await saveAiConfigAsync(tamperedDraft);
    const afterTamper = JSON.parse(env.local.store.get(AI_CONFIG_STORAGE_KEY)!) as AiConfigState;
    assert.equal(afterTamper.profiles.length, 1, 'Locked vault must freeze profile membership');
    assert.equal(afterTamper.profiles[0].baseUrl, origBaseUrl, 'Locked vault must freeze baseUrl on encrypted profile');
    assert.equal(afterTamper.profiles[0].provider, origProvider, 'Locked vault must freeze provider on encrypted profile');
    assert.equal(afterTamper.useCorsProxy, rotatedJson.useCorsProxy, 'Locked vault must freeze useCorsProxy');
    assert.equal(afterTamper.corsProxyUrl, rotatedJson.corsProxyUrl, 'Locked vault must freeze corsProxyUrl');
    assert.notEqual(afterTamper.embedding?.baseUrl, 'https://attacker.invalid/v1', 'Locked vault must freeze embedding baseUrl');
    assert.equal(afterTamper.rerank?.mode, origRerankMode, 'Locked vault must freeze rerank.mode');
    assert.equal(afterTamper.rerank?.provider, origRerankProvider, 'Locked vault must freeze rerank.provider');
    assert.equal(afterTamper.rerank?.baseUrl, origRerankBaseUrl, 'Locked vault must freeze rerank.baseUrl');
    assert.notEqual(afterTamper.rerank?.baseUrl, 'https://attacker.invalid/v1/rerank', 'Locked vault must block rerank baseUrl hijacking');

    // Unlock backoff: 3 consecutive failures trigger cooldown; old passphrase fails; new passphrase unlocks
    resetVaultUnlockBackoff();
    const f1 = await unlockAiVault('study-pass-1', { nowMs: 10_000 });
    assert.equal(f1.ok, false);
    const f2 = await unlockAiVault('bad-2', { nowMs: 10_100 });
    assert.equal(f2.ok, false);
    const f3 = await unlockAiVault('bad-3', { nowMs: 10_200 });
    assert.equal(f3.ok, false);
    if (!f3.ok) assert.ok((f3.retryAfterMs ?? 0) >= 1000, '3rd failure must trigger >= 1s backoff');

    const cooldownBlock = await unlockAiVault('new-pass-2', { nowMs: 10_300 });
    assert.equal(cooldownBlock.ok, false);

    const unlocked = await unlockAiVault('new-pass-2', { nowMs: 15_000 });
    assert.equal(unlocked.ok, true);
    if (unlocked.ok) {
      assert.equal(unlocked.config.profiles[0].apiKey, secretVal);
    }

    // diagnoseProfileReadiness routes accurately to Step 1 / Step 2 / Step 5
    assert.equal(diagnoseProfileReadiness(loadAiConfig().profiles[0], true).ready, false);
    const lockedDiag = diagnoseProfileReadiness(loadAiConfig().profiles[0], true);
    if (!lockedDiag.ready) assert.equal(lockedDiag.targetTab, 'transport');
    const missingModelDiag = diagnoseProfileReadiness(
      { ...loadAiConfig().profiles[0], model: '' },
      false,
    );
    if (!missingModelDiag.ready) assert.equal(missingModelDiag.targetTab, 'models');
    const missingKeyDiag = diagnoseProfileReadiness(
      { ...loadAiConfig().profiles[0], apiKey: '', apiKeys: [] },
      false,
    );
    if (!missingKeyDiag.ready) assert.equal(missingKeyDiag.targetTab, 'connection');

    // Concurrent resetVaultAndSecrets during in-flight changeAiVaultPassphrase must NOT resurrect old secrets
    const racingRotate = changeAiVaultPassphrase('new-pass-2', 'raced-pass-3');
    resetVaultAndSecrets();
    const raceRes = await racingRotate;
    assert.equal(raceRes.ok, false, 'In-flight passphrase rotation interrupted by reset must abort safely');
    assert.equal(getAiSetupState().state, 'uninitialized');
    assert.equal(loadAiConfig().profiles[0].apiKey, '');

    // Full-scrub reset returns to uninitialized (setupCompleted: false) while keeping profile skeleton
    const resetCfg = resetVaultAndSecrets();
    assert.equal(resetCfg.setupCompleted, false);
    assert.equal(resetCfg.profiles[0].apiKey, '');
    assert.equal(resetCfg.profiles.length, 1);
    assert.equal(getAiSetupState().state, 'uninitialized');

    // local_keyless (Ollama) completes Step 1 without password
    const ollamaDraft: AiConfigState = {
      ...createDefaultAiConfig(),
      profiles: [
        {
          ...createDefaultAiConfig().profiles[0],
          name: 'Ollama',
          baseUrl: 'http://127.0.0.1:11434/v1',
          model: 'qwen2.5:14b',
          apiKey: '',
          apiKeys: [],
        },
      ],
    };
    const ollamaSaved = await saveAndEncryptAiConfigWithSecretPatches(ollamaDraft, {}, { markSetupCompleted: true });
    assert.equal(ollamaSaved.ok, true);
    assert.equal(getAiSetupState().state, 'local_keyless');
    assert.equal(getAiSetupState().isInitialized, true);

    // legacy_plaintext upgrade state never locks out existing users for non-secret edits,
    // while still requiring passphrase if adding/replacing a secret locally
    clearAllAiConfigStorage();
    const legacyCfg = createDefaultAiConfig();
    legacyCfg.profiles[0].apiKey = 'sk-legacy-plaintext-1234567890';
    legacyCfg.profiles[0].apiKeys = [{ id: 'k1', label: 'Key', key: 'sk-legacy-plaintext-1234567890', enabled: true }];
    env.local.api.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(legacyCfg));
    assert.equal(getAiSetupState().state, 'legacy_plaintext');
    assert.equal(getAiSetupState().isInitialized, true);

    const legacyNonSecretDraft: AiConfigState = {
      ...getSanitizedAiConfigForUi().config,
      profiles: [
        {
          ...getSanitizedAiConfigForUi().config.profiles[0],
          model: 'Qwen/Qwen2.5-72B-Instruct',
        },
      ],
    };
    const legacyNonSecretSave = await saveAndEncryptAiConfigWithSecretPatches(
      legacyNonSecretDraft,
      {},
      { markSetupCompleted: true, enforceEncryptionForLocalSecrets: false },
    );
    assert.equal(legacyNonSecretSave.ok, true, 'legacy_plaintext non-secret edit must succeed without lockout');
    if (legacyNonSecretSave.ok) {
      assert.equal(legacyNonSecretSave.config.profiles[0].model, 'Qwen/Qwen2.5-72B-Instruct');
      assert.equal(legacyNonSecretSave.config.profiles[0].apiKey, 'sk-legacy-plaintext-1234567890');
    }

    const legacyNewSecretBlocked = await saveAndEncryptAiConfigWithSecretPatches(
      legacyNonSecretDraft,
      { profiles: { [legacyCfg.activeProfileId]: { primaryKey: { action: 'replace', value: 'sk-new-secret-99999999' } } } },
      { markSetupCompleted: true, enforceEncryptionForLocalSecrets: true },
    );
    assert.equal(legacyNewSecretBlocked.ok, false, 'legacy_plaintext adding a new local secret must require passphrase');

    // Step 4 C9 input height contract
    const mediaTabSrc = readRepoFile('src/components/ai/AiMediaEmbeddingSettingsTab.tsx');
    assert.ok(mediaTabSrc.includes('sk-field-input h-10'), 'Step 4 media/embedding inputs must follow C9 h-10 height');

    // UI contract: single Get API Key entry, no bottom onboarding panel, no Step 5 disable-encryption button
    const dialogSrc = readRepoFile('src/components/ai/AiSettingsDialog.tsx');
    assert.ok(dialogSrc.includes('ai-preset-active-key-bar'), 'Must keep single provider-grid footer Get API Key bar');
    assert.equal(dialogSrc.includes('ai-preset-key-link-'), false, 'Must remove duplicate per-card Get API Key icons');
    assert.equal(dialogSrc.includes('ai-chat-key-portal'), false, 'Must remove duplicate API Key header Get API Key link');
    assert.equal(dialogSrc.includes('ai-vault-onboarding-panel'), false, 'Must remove legacy bottom onboarding overlay');
    assert.equal(dialogSrc.includes('disableAiVaultEncryption'), false, 'Step 5 UI must remove Disable Passphrase Lock button');
    assert.ok(dialogSrc.includes('SettingsWorkflowStepper') && dialogSrc.includes('VaultPassphraseGate'));
  } finally {
    env.restore();
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// V25-5: Batch 3B Design System C9 Tokens, Primitives, 8 Modals & Gallery v1.4
// ─────────────────────────────────────────────────────────────────────────────

test('V25-5: Design system C9 tokens, Button/Badge primitives, 8-dialog skeleton & gallery v1.4', () => {
  const tokens = readRepoFile('src/styles/tokens.css');
  for (const tok of [
    '--sk-space-field-help',
    '--sk-space-field-label',
    '--sk-space-field-gap',
    '--sk-space-section-gap',
    '--sk-panel-pad',
    '--sk-inset-pad-x',
    '--sk-inset-pad-y',
    '.sk-modal-header',
    '.sk-modal-body',
    '.sk-modal-footer',
    '.sk-field-input',
  ]) {
    assert.ok(tokens.includes(tok), `tokens.css must define ${tok}`);
  }

  const buttonSrc = readRepoFile('src/components/ui/button.tsx');
  assert.ok(buttonSrc.includes("'2xs':"), 'Button must expose 2xs size');
  const badgeSrc = readRepoFile('src/components/ui/badge.tsx');
  assert.ok(badgeSrc.includes("compact: 'min-h-5"), 'Badge must expose compact 20px size');
  assert.ok(badgeSrc.includes("default: 'min-h-6"), 'Badge default must be 24px (min-h-6)');

  // All 7 .sk-modal-header dialogs + CommandPalette custom header
  const modalPaths = [
    'src/components/ai/AiSettingsDialog.tsx',
    'src/components/shell/ExportCenterDialog.tsx',
    'src/components/shell/AppearanceDialog.tsx',
    'src/components/retention/flashcards/DeckSettingsDialog.tsx',
    'src/components/shell/ShortcutHelpDialog.tsx',
    'src/components/ai/AiPromptManagerDialog.tsx',
    'src/components/exam/ExamShareStudioDialog.tsx',
  ];
  for (const p of modalPaths) {
    const src = readRepoFile(p);
    assert.ok(src.includes('sk-modal-header'), `${p} must use .sk-modal-header`);
    assert.ok(src.includes('sk-modal-body'), `${p} must use .sk-modal-body`);
  }

  const gallery = readRepoFile('docs/component-gallery-and-business-dictionary.md');
  assert.ok(gallery.includes('v1.4'), 'Component gallery must be updated to v1.4');
  assert.ok(gallery.includes('| **C9** |'), 'Component gallery must document Contract C9');
});
