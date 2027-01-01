import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createDefaultAiConfig } from '../src/engine/ai-config.ts';
import { generateAiImage } from '../src/engine/ai-image.ts';
import {
  clearMediaCache,
  computeImagePromptKey,
  getLatestCachedImageByPromptKey,
  putCachedImageBlob,
} from '../src/engine/media-cache.ts';
import {
  getKbUiCopy,
  isAcademicCourseKb,
  resolveKbType,
  shouldShowAcademicExamChrome,
} from '../src/lib/kb-type.ts';
import {
  TEXT_HIGHLIGHTS_STORAGE_KEY,
  addTextHighlight,
  clearTextHighlightsLocalStorage,
  loadCourseTextHighlights,
  removeTextHighlight,
  replaceAllTextHighlights,
  setTextHighlightsMemoryOnly,
} from '../src/lib/text-highlights.ts';
import {
  EXAM_DATE_STORAGE_KEY,
  PERSONAL_CARDS_STORAGE_KEY,
  clearExamDatesLocalStorage,
  clearPersonalCardsLocalStorage,
  deletePersonalCard,
  getDaysUntilExam,
  loadCourseExamDate,
  loadCoursePersonalCards,
  replaceAllPersonalCards,
  saveCourseExamDate,
  setExamDatesMemoryOnly,
  setPersonalCardsMemoryOnly,
  upsertPersonalCard,
} from '../src/lib/exam-sprint.ts';
import {
  applyLoadFilters,
  clearBrowserStudyTables,
  loadAllProgress,
  mergeProgressSnapshots,
  persistFallbackSnapshot,
  replaceAllProgress,
  resolveImportSections,
  type ProgressSnapshot,
} from '../src/engine/db.ts';
import { buildModularSnapshotPayload } from '../src/engine/sync.ts';
import {
  getLiveCombinedSnapshot,
  importSnapshotInLocalFileOnlyMode,
  mountExistingLocalFile,
  setLocalFileOnlyMode,
  unmountLocalFile,
} from '../src/engine/local-file-mount.ts';

function installMockBrowserEnv() {
  const store = new Map<string, string>();
  const dispatched: Array<{ type: string; detail: unknown }> = [];
  const mockLocalStorage = {
    getItem(k: string) {
      return store.has(k) ? store.get(k)! : null;
    },
    setItem(k: string, v: string) {
      store.set(k, String(v));
    },
    removeItem(k: string) {
      store.delete(k);
    },
    clear() {
      store.clear();
    },
    key(i: number) {
      return Array.from(store.keys())[i] ?? null;
    },
    get length() {
      return store.size;
    },
  };

  const prevWindow = (globalThis as unknown as { window?: unknown }).window;
  const prevLS = (globalThis as unknown as { localStorage?: unknown }).localStorage;
  const prevCE = (globalThis as unknown as { CustomEvent?: unknown }).CustomEvent;

  class MockCustomEvent<T = unknown> {
    type: string;
    detail: T;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail as T;
    }
  }

  const mockWin = {
    localStorage: mockLocalStorage,
    dispatchEvent(evt: { type: string; detail?: unknown }) {
      dispatched.push({ type: evt.type, detail: evt.detail });
      return true;
    },
    addEventListener() {},
    removeEventListener() {},
    location: { protocol: 'https:', origin: 'https://example.test' },
  };

  (globalThis as unknown as { window: unknown }).window = mockWin;
  (globalThis as unknown as { localStorage: unknown }).localStorage = mockLocalStorage;
  (globalThis as unknown as { CustomEvent: unknown }).CustomEvent = MockCustomEvent;

  return {
    store,
    dispatched,
    mockWin,
    restore() {
      (globalThis as unknown as { window?: unknown }).window = prevWindow;
      (globalThis as unknown as { localStorage?: unknown }).localStorage = prevLS;
      (globalThis as unknown as { CustomEvent?: unknown }).CustomEvent = prevCE;
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Bug A: Stable directive slot key + edited prompt/aspectRatio remount persistence + auto_execute gate
// ─────────────────────────────────────────────────────────────────────────────

test('Bug A: generateAiImage persists edited prompt & aspectRatio under stable original directiveKey', async () => {
  await clearMediaCache();
  const cfg = createDefaultAiConfig();
  cfg.imageGen = {
    enabled: true,
    mode: 'independent',
    protocol: 'openai-images',
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-img-test',
    model: 'gpt-image-1',
    defaultAspectRatio: '16:9',
    autoTriggerPolicy: 'auto_execute',
  };

  const originalDirective = {
    prompt: 'Original B+ tree split diagram',
    aspectRatio: '16:9' as const,
    caption: 'B+ Tree Split',
  };
  const directiveKey = computeImagePromptKey(
    originalDirective.prompt,
    originalDirective.aspectRatio,
  );

  const img1Bytes = Buffer.from('fake-png-v1').toString('base64');
  const img2Bytes = Buffer.from('fake-png-v2-edited').toString('base64');
  let callCount = 0;

  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    callCount++;
    const b64 = callCount === 1 ? img1Bytes : img2Bytes;
    return new Response(JSON.stringify({ data: [{ b64_json: b64 }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const first = await generateAiImage(cfg, originalDirective, { promptKey: directiveKey });
    assert.ok(first.blobId);

    const editedDirective = {
      prompt: 'Edited B+ tree split diagram with leaf sibling pointers and bold keys',
      aspectRatio: '4:3' as const,
      caption: 'B+ Tree Split',
    };
    const second = await generateAiImage(cfg, editedDirective, { promptKey: directiveKey });
    assert.ok(second.blobId);
    assert.notEqual(second.blobId, first.blobId);

    // On remount, AiImageGenBlock queries by the original directive slot key
    const hydrated = await getLatestCachedImageByPromptKey(directiveKey);
    assert.ok(hydrated, 'must hydrate latest image by original directiveKey');
    assert.equal(hydrated.id, second.blobId, 'must return the newly regenerated edited image');
    assert.equal(hydrated.prompt, editedDirective.prompt, 'must preserve edited prompt draft');
    assert.equal(hydrated.aspectRatio, '4:3', 'must preserve edited aspectRatio');
  } finally {
    globalThis.fetch = origFetch;
    await clearMediaCache();
  }
});

test('Bug A: rapid same-millisecond putCachedImageBlob uses monotonic ordering so latest always wins', async () => {
  await clearMediaCache();
  const slotKey = computeImagePromptKey('Same-ms slot', '16:9');
  const a = await putCachedImageBlob({
    promptKey: slotKey,
    rawBlob: new Blob([new Uint8Array([1, 1])], { type: 'image/webp' }),
    prompt: 'First prompt',
    aspectRatio: '16:9',
  });
  const b = await putCachedImageBlob({
    promptKey: slotKey,
    rawBlob: new Blob([new Uint8Array([2, 2, 2])], { type: 'image/webp' }),
    prompt: 'Second edited prompt',
    aspectRatio: '3:4',
  });
  assert.ok(b.createdAt > a.createdAt, 'timestamps must increase strictly monotonically');
  const latest = await getLatestCachedImageByPromptKey(slotKey);
  assert.equal(latest?.id, b.id);
  assert.equal(latest?.prompt, 'Second edited prompt');
  assert.equal(latest?.aspectRatio, '3:4');
  await clearMediaCache();
});

test('Bug A: AiDiagramBlocks delegates image execution to decoupled AiImageTaskManager, blocks typing triggers, and disambiguates duplicate slots', async () => {
  const [src, mgrSrc, mdSrc] = await Promise.all([
    fs.readFile(path.join(process.cwd(), 'src/components/ai/AiDiagramBlocks.tsx'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/engine/ai-image-task-manager.ts'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/components/ai/AiMarkdown.tsx'), 'utf8'),
  ]);
  assert.ok(src.includes('useSyncExternalStore'));
  assert.ok(src.includes('aiImageTaskManager.subscribe'));
  assert.ok(src.includes('aiImageTaskManager.ensureHydratedTask'));
  assert.ok(src.includes('editingPrompt'));
  assert.ok(src.includes('aiImageTaskManager.cancelTask'));
  assert.ok(mgrSrc.includes('getLatestCachedImageByPromptKey(directiveKey)'));
  assert.ok(mgrSrc.includes('promptKey: snap.directiveKey'));
  assert.ok(mgrSrc.includes('normalizeAspectRatio'));
  assert.ok(mdSrc.includes('slotSuffix={occ > 0 ? `occ-${occ}` : undefined}'));
});

// ─────────────────────────────────────────────────────────────────────────────
// Gap B: Non-course kbType shell adaptation + Dashboard Exam Countdown & Sprint jump
// ─────────────────────────────────────────────────────────────────────────────

test('Gap B: kb-type helpers adapt labels cleanly and gate academic exam chrome properly', () => {
  assert.equal(resolveKbType(undefined), 'course');
  assert.equal(isAcademicCourseKb(undefined), true);
  assert.equal(isAcademicCourseKb('course'), true);
  assert.equal(isAcademicCourseKb('codebase'), false);
  assert.equal(isAcademicCourseKb('project_log'), false);
  assert.equal(isAcademicCourseKb('adr'), false);
  assert.equal(isAcademicCourseKb('research'), false);

  assert.equal(shouldShowAcademicExamChrome({ kbType: 'course' }, 0), true);
  assert.equal(shouldShowAcademicExamChrome({ kbType: 'codebase' }, 0), false);
  assert.equal(shouldShowAcademicExamChrome({ kbType: 'project_log' }, 0), false);
  assert.equal(shouldShowAcademicExamChrome({ kbType: 'adr' }, 0), false);
  assert.equal(shouldShowAcademicExamChrome({ kbType: 'research' }, 0), false);
  assert.equal(shouldShowAcademicExamChrome({ kbType: 'codebase' }, 2), true);

  for (const kb of ['codebase', 'project_log', 'adr', 'research'] as const) {
    const en = getKbUiCopy(kb, 'en');
    const zh = getKbUiCopy(kb, 'zh');
    assert.equal(en.isCourse, false);
    assert.ok(!/Study Studio|Course Modules/i.test(en.brandSubtitle + ' ' + en.modulesNav));
    assert.ok(!/课程章节|双语精学工作台/.test(zh.brandSubtitle + ' ' + zh.modulesNav));
    assert.ok(en.kbBadgeLabel && zh.kbBadgeLabel);
  }
});

test('Gap B: AppShell & MasteryDashboard wire kbType adaptation and Dashboard Exam Countdown sprint CTA', async () => {
  const [shellSrc, dashSrc, heroSrc, flashSrc] = await Promise.all([
    fs.readFile(path.join(process.cwd(), 'src/components/shell/AppShell.tsx'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/components/retention/MasteryDashboard.tsx'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/components/retention/ExamUrgencyHeroPanel.tsx'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/components/retention/FlashcardSession.tsx'), 'utf8'),
  ]);

  assert.ok(shellSrc.includes('activeCourse.meta.kbType'));
  assert.ok(shellSrc.includes('shouldShowAcademicExamChrome'));
  assert.ok(shellSrc.includes('data-kb-type={kbCopy.kbType}'));
  assert.ok(dashSrc.includes('<ExamUrgencyHeroPanel'), 'MasteryDashboard must mount ExamUrgencyHeroPanel');
  assert.ok(heroSrc.includes('data-testid="dashboard-exam-countdown"'));
  assert.ok(heroSrc.includes('data-testid="dashboard-exam-date-input"'));
  assert.ok(heroSrc.includes("navigate({ view: 'flashcards', initialScope: 'sprint' })"));
  assert.ok(flashSrc.includes('route.initialScope'));
  assert.ok(flashSrc.includes('EXAM_DATE_CHANGE_EVENT'));
});

// ─────────────────────────────────────────────────────────────────────────────
// Gap C: Single-row AiComposer footer on 480px drawers
// ─────────────────────────────────────────────────────────────────────────────

test('Gap C: AiComposer footer uses single-row flex-nowrap layout with compact distill icon button', async () => {
  const [composerSrc, modelSrc, pickerSrc] = await Promise.all([
    fs.readFile(path.join(process.cwd(), 'src/components/ai/tutor/AiComposer.tsx'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/components/ai/tutor/ComposerModelSwitcher.tsx'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/components/ai/tutor/AgentSkillPicker.tsx'), 'utf8'),
  ]);

  assert.ok(composerSrc.includes('data-testid="ai-composer-footer"'));
  assert.ok(composerSrc.includes('flex flex-nowrap items-center justify-between'));
  assert.ok(composerSrc.includes('data-testid="ai-distill-memory-btn"'));
  assert.ok(!composerSrc.includes("hidden sm:inline\">{t('ai.distillMemory')}"), 'must not render wide text label that causes 2-row wrapping');
  assert.ok(modelSrc.includes('inline-flex min-w-0 items-center'));
  assert.ok(pickerSrc.includes('inline-flex min-w-0 items-center'));
});

// ─────────────────────────────────────────────────────────────────────────────
// Gap D: Offline Text Highlights & Personal Supplement Cards Snapshot Portability
// ─────────────────────────────────────────────────────────────────────────────

test('Gap D: mergeProgressSnapshots & applyLoadFilters handle textHighlights and personalCards with backward compatibility', () => {
  const base: ProgressSnapshot = {
    schemaVersion: 1,
    exportedAt: '2026-01-01T00:00:00.000Z',
    conceptProgress: [],
    fsrsCards: [],
    examAttempts: [],
    wrongItems: [],
    textHighlights: [
      {
        id: 'hl-c1',
        courseId: 'course-a',
        moduleId: 'm1',
        conceptId: 'wal',
        text: 'WAL flushes log before dirty page',
        color: 'yellow',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'hl-c2',
        courseId: 'course-b',
        moduleId: 'm1',
        conceptId: 'other',
        text: 'Other course highlight',
        color: 'green',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    personalCards: [
      {
        id: 'pc-c1',
        courseId: 'course-a',
        moduleId: 'm1',
        title: 'ARIES Gotcha',
        bodyMarkdown: 'Undo precedes dirty page eviction under STEAL.',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'pc-c2',
        courseId: 'course-b',
        moduleId: 'm1',
        title: 'Course B Card',
        bodyMarkdown: 'Keep untouched when scoped to course-a.',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
  };

  // 1. Legacy snapshot without textHighlights / personalCards must preserve local data
  const legacyMerge = mergeProgressSnapshots(base, {
    schemaVersion: 1,
    includedSections: ['mastery_notes'],
    conceptProgress: [],
  });
  assert.equal(legacyMerge.merged.textHighlights?.length, 2);
  assert.equal(legacyMerge.merged.personalCards?.length, 2);

  // 2. Scoped course-a import replaces course-a while keeping course-b intact
  const scopedMerge = mergeProgressSnapshots(base, {
    schemaVersion: 1,
    exportedCourseId: 'course-a',
    includedSections: ['mastery_notes'],
    conceptProgress: [],
    textHighlights: [
      {
        id: 'hl-new',
        courseId: 'course-a',
        moduleId: 'm2',
        conceptId: 'ckpt',
        text: 'Fuzzy checkpoint stores ATT and DPT',
        color: 'red',
        createdAt: '2026-02-01T00:00:00.000Z',
      },
    ],
    personalCards: [
      {
        id: 'pc-new',
        courseId: 'course-a',
        moduleId: 'm2',
        title: 'Checkpoint Recap',
        bodyMarkdown: 'Redo begins at min(recLSN) from DPT.',
        createdAt: '2026-02-01T00:00:00.000Z',
        updatedAt: '2026-02-01T00:00:00.000Z',
      },
    ],
  });
  assert.deepEqual(
    scopedMerge.merged.textHighlights?.map((h) => h.id).sort(),
    ['hl-c2', 'hl-new'],
  );
  assert.deepEqual(
    scopedMerge.merged.personalCards?.map((c) => c.id).sort(),
    ['pc-c2', 'pc-new'],
  );

  // 3. Section inference recognizes textHighlights / personalCards under mastery_notes
  assert.deepEqual(
    resolveImportSections({ schemaVersion: 1, textHighlights: [] }),
    ['mastery_notes'],
  );
  assert.deepEqual(
    resolveImportSections({ schemaVersion: 1, personalCards: [] }),
    ['mastery_notes'],
  );

  // 4. applyLoadFilters respects courseId & conceptIdsFilter
  const filtered = applyLoadFilters(base, {
    courseId: 'course-a',
    conceptIdsFilter: ['wal'],
  });
  assert.equal(filtered.textHighlights?.length, 1);
  assert.equal(filtered.textHighlights?.[0].id, 'hl-c1');
  assert.equal(filtered.personalCards?.length, 1);
  assert.equal(filtered.personalCards?.[0].id, 'pc-c1');
});

test('Gap D: Normal mode & Local-File-Only Privacy Mode round-trip textHighlights and personalCards cleanly', async () => {
  const env = installMockBrowserEnv();
  setTextHighlightsMemoryOnly(false);
  setPersonalCardsMemoryOnly(false);
  replaceAllTextHighlights([], { persistToStorage: true, source: 'hydrate' });
  replaceAllPersonalCards([], { persistToStorage: true, source: 'hydrate' });

  try {
    // Normal mode: add highlight & personal card -> export modular mastery_notes slice
    const hl = addTextHighlight({
      courseId: 'cmt321',
      moduleId: 'm1',
      conceptId: 'wal',
      text: 'Undo log record precedes dirty page flush',
      color: 'yellow',
    });
    assert.ok(hl);
    const pc = upsertPersonalCard({
      courseId: 'cmt321',
      moduleId: 'm1',
      title: 'STEAL vs NO-FORCE Cheat Sheet',
      bodyMarkdown: 'STEAL => Undo; NO-FORCE => Redo.',
      sourceRef: 'Slides p.14',
    });
    assert.ok(pc);

    // Flags-only slice MUST NOT leak highlights or personal cards
    const flagsSlice = await buildModularSnapshotPayload({
      sections: ['flags_collections'],
      courseId: 'cmt321',
    });
    assert.equal(flagsSlice.payloadObj.textHighlights, undefined);
    assert.equal(flagsSlice.payloadObj.personalCards, undefined);

    // Mastery slice MUST include highlights & personal cards
    const masterySlice = await buildModularSnapshotPayload({
      sections: ['mastery_notes'],
      courseId: 'cmt321',
    });
    assert.equal(masterySlice.payloadObj.textHighlights?.length, 1);
    assert.equal(masterySlice.payloadObj.personalCards?.length, 1);

    // Wipe browser state and restore via replaceAllProgress
    await clearBrowserStudyTables();
    assert.equal(env.store.get(TEXT_HIGHLIGHTS_STORAGE_KEY), undefined);
    assert.equal(env.store.get(PERSONAL_CARDS_STORAGE_KEY), undefined);
    assert.equal(loadCourseTextHighlights('cmt321').length, 0);
    assert.equal(loadCoursePersonalCards('cmt321').length, 0);

    await replaceAllProgress(masterySlice.payloadObj);
    assert.equal(loadCourseTextHighlights('cmt321').length, 1);
    assert.equal(loadCourseTextHighlights('cmt321')[0].text, hl.text);
    assert.equal(loadCoursePersonalCards('cmt321').length, 1);
    assert.equal(loadCoursePersonalCards('cmt321')[0].title, pc.title);

    // Local-File-Only Privacy Mode round-trip via mock FileSystemFileHandle
    let diskJson = JSON.stringify(masterySlice.payloadObj);
    const mockHandle = {
      name: 'device-sync.scholarkit.json',
      async queryPermission() {
        return 'granted' as const;
      },
      async requestPermission() {
        return 'granted' as const;
      },
      async getFile() {
        return new File([diskJson], 'device-sync.scholarkit.json', { type: 'application/json' });
      },
      async createWritable() {
        let buf = '';
        return {
          async write(data: Blob | string) {
            buf = typeof data === 'string' ? data : await data.text();
          },
          async close() {
            diskJson = buf;
          },
        };
      },
    };
    (env.mockWin as unknown as Record<string, unknown>).showOpenFilePicker = async () => [mockHandle];
    (env.mockWin as unknown as Record<string, unknown>).showSaveFilePicker = async () => mockHandle;

    const mounted = await mountExistingLocalFile();
    assert.equal(mounted.ok, true);

    // Turn ON Local-File-Only Privacy Mode -> browser localStorage cleared, memory & disk retain both
    const onRes = await setLocalFileOnlyMode(true);
    assert.equal(onRes.ok, true);
    assert.equal(env.store.get(TEXT_HIGHLIGHTS_STORAGE_KEY), undefined, 'localStorage highlights must be cleared in privacy mode');
    assert.equal(env.store.get(PERSONAL_CARDS_STORAGE_KEY), undefined, 'localStorage personal cards must be cleared in privacy mode');
    assert.equal(loadCourseTextHighlights('cmt321').length, 1);
    assert.equal(loadCoursePersonalCards('cmt321').length, 1);

    const diskParsed = JSON.parse(diskJson) as ProgressSnapshot;
    assert.equal(diskParsed.textHighlights?.length, 1);
    assert.equal(diskParsed.personalCards?.length, 1);

    // User adds another highlight & personal card while in privacy mode -> stays out of localStorage, included in live snapshot
    const hl2 = addTextHighlight({
      courseId: 'cmt321',
      moduleId: 'm2',
      conceptId: '2pl',
      text: 'Strict 2PL holds exclusive locks until commit',
      color: 'green',
    });
    assert.ok(hl2);
    const pc2 = upsertPersonalCard({
      courseId: 'cmt321',
      moduleId: 'm2',
      title: 'Strict 2PL vs Rigorous 2PL',
      bodyMarkdown: 'Rigorous 2PL holds both S and X locks until EOT.',
    });
    assert.ok(pc2);
    assert.equal(env.store.get(TEXT_HIGHLIGHTS_STORAGE_KEY), undefined);
    assert.equal(env.store.get(PERSONAL_CARDS_STORAGE_KEY), undefined);

    const liveSnap = await getLiveCombinedSnapshot();
    assert.equal(liveSnap.textHighlights?.length, 2);
    assert.equal(liveSnap.personalCards?.length, 2);

    // Importing a new snapshot in privacy mode hydrates memory & flushes disk without leaking to localStorage
    const importRes = await importSnapshotInLocalFileOnlyMode({
      schemaVersion: 1,
      includedSections: ['mastery_notes'],
      conceptProgress: [],
      textHighlights: [hl2],
      personalCards: [pc2],
    });
    assert.equal(importRes.written, true);
    assert.equal(env.store.get(TEXT_HIGHLIGHTS_STORAGE_KEY), undefined);
    assert.equal(loadCourseTextHighlights('cmt321').length, 1);
    assert.equal(loadCourseTextHighlights('cmt321')[0].id, hl2.id);
    assert.equal(loadCoursePersonalCards('cmt321').length, 1);
    assert.equal(loadCoursePersonalCards('cmt321')[0].id, pc2.id);

    // Turning OFF privacy mode restores highlights & personal cards back into browser localStorage
    const offRes = await setLocalFileOnlyMode(false);
    assert.equal(offRes.ok, true);
    assert.ok(env.store.get(TEXT_HIGHLIGHTS_STORAGE_KEY)?.includes(hl2.id));
    assert.ok(env.store.get(PERSONAL_CARDS_STORAGE_KEY)?.includes(pc2.id));

    await unmountLocalFile();
  } finally {
    setTextHighlightsMemoryOnly(false);
    setPersonalCardsMemoryOnly(false);
    setExamDatesMemoryOnly(false);
    clearTextHighlightsLocalStorage();
    clearPersonalCardsLocalStorage();
    clearExamDatesLocalStorage();
    replaceAllTextHighlights([], { persistToStorage: false, source: 'hydrate' });
    replaceAllPersonalCards([], { persistToStorage: false, source: 'hydrate' });
    env.restore();
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Hardening Regressions (Review Round 2): Date Math, Route Gates, Overflow, Fallback Delete & Privacy Reload
// ─────────────────────────────────────────────────────────────────────────────

test('Gap B hardening: getDaysUntilExam uses exact calendar days (0 all day on exam day) and rejects invalid dates', () => {
  const morning8am = new Date(2026, 11, 30, 8, 0, 0).getTime();
  const night11pm = new Date(2026, 11, 30, 23, 55, 0).getTime();

  assert.equal(getDaysUntilExam('2026-12-30', morning8am), 0);
  assert.equal(getDaysUntilExam('2026-12-30', night11pm), 0);
  assert.equal(getDaysUntilExam('2026-12-31', morning8am), 1);
  assert.equal(getDaysUntilExam('2026-12-29', morning8am), -1);
  assert.equal(getDaysUntilExam('2026-02-31', morning8am), null);
  assert.equal(getDaysUntilExam('2026-13-01', morning8am), null);
  assert.equal(getDaysUntilExam('', morning8am), null);
});

test('Gap B hardening: clearing exam date stays cleared even when course meta defines examDate, and respects privacy mode', () => {
  const env = installMockBrowserEnv();
  setExamDatesMemoryOnly(false);
  clearExamDatesLocalStorage();
  try {
    assert.equal(loadCourseExamDate('cmt321', '2027-01-15'), '2027-01-15');
    saveCourseExamDate('cmt321', '');
    assert.equal(loadCourseExamDate('cmt321', '2027-01-15'), '');

    setExamDatesMemoryOnly(true);
    clearExamDatesLocalStorage();
    saveCourseExamDate('cmt321', '2027-01-20');
    assert.equal(loadCourseExamDate('cmt321', '2027-01-15'), '2027-01-20');
    assert.equal(
      env.store.get(EXAM_DATE_STORAGE_KEY),
      undefined,
      'exam dates must never leak to localStorage during Local-File-Only Privacy Mode',
    );
  } finally {
    setExamDatesMemoryOnly(false);
    clearExamDatesLocalStorage();
    env.restore();
  }
});

test('Gap B & C hardening: non-course routes/flashcards are gated and composer pills guard narrow overflow', async () => {
  const [appSrc, ctxSrc, flashSrc, composerSrc, modelSrc, pickerSrc] = await Promise.all([
    fs.readFile(path.join(process.cwd(), 'src/App.tsx'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/engine/study-context.tsx'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/components/retention/FlashcardSession.tsx'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/components/ai/tutor/AiComposer.tsx'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/components/ai/tutor/ComposerModelSwitcher.tsx'), 'utf8'),
    fs.readFile(path.join(process.cwd(), 'src/components/ai/tutor/AgentSkillPicker.tsx'), 'utf8'),
  ]);

  assert.ok(appSrc.includes('shouldShowAcademicExamChrome(activeCourse.meta, activeCourse.exams.length)'));
  assert.ok(ctxSrc.includes('shouldShowAcademicExamChrome(course.meta, course.exams.length)'));
  assert.ok(ctxSrc.includes('if (isLocalFileOnlyActive())'), 'reloadStorage must never overwrite privacy-mode state from empty IDB');
  assert.ok(flashSrc.includes('shouldShowAcademicExamChrome'));
  assert.ok(flashSrc.includes('showAcademicExamChrome && ('));
  assert.ok(composerSrc.includes('@container flex flex-nowrap items-center justify-between'));
  assert.ok(modelSrc.includes('overflow-hidden'));
  assert.ok(pickerSrc.includes('overflow-hidden'));
});

test('Gap D hardening: deleting last highlight/personal card does not resurrect in fallback mode, and clearBrowserStudyTables wipes examDates', async () => {
  const env = installMockBrowserEnv();
  setTextHighlightsMemoryOnly(false);
  setPersonalCardsMemoryOnly(false);
  setExamDatesMemoryOnly(false);
  clearTextHighlightsLocalStorage();
  clearPersonalCardsLocalStorage();
  clearExamDatesLocalStorage();
  try {
    const hl = addTextHighlight({
      courseId: 'cmt321',
      moduleId: 'm1',
      conceptId: 'wal',
      text: 'WAL guarantees durability before page eviction',
      color: 'yellow',
    });
    assert.ok(hl);
    const pc = upsertPersonalCard({
      courseId: 'cmt321',
      moduleId: 'm1',
      title: 'ARIES Phases',
      bodyMarkdown: 'Analysis -> Redo -> Undo',
    });
    const beforeDelete = await loadAllProgress();
    await persistFallbackSnapshot(beforeDelete);
    assert.equal(beforeDelete.textHighlights?.length, 1);
    assert.equal(beforeDelete.personalCards?.length, 1);

    removeTextHighlight(hl.id);
    deletePersonalCard(pc.id);

    const afterDelete = await loadAllProgress();
    assert.equal(afterDelete.textHighlights?.length, 0, 'deleted last highlight must not resurrect from LS_FALLBACK_KEY');
    assert.equal(afterDelete.personalCards?.length, 0, 'deleted last personal card must not resurrect from LS_FALLBACK_KEY');

    saveCourseExamDate('cmt321', '2027-02-01');
    assert.ok(env.store.get(EXAM_DATE_STORAGE_KEY));
    await clearBrowserStudyTables();
    assert.equal(env.store.get(EXAM_DATE_STORAGE_KEY), undefined, 'clearBrowserStudyTables must wipe exam dates from localStorage');
  } finally {
    setTextHighlightsMemoryOnly(false);
    setPersonalCardsMemoryOnly(false);
    setExamDatesMemoryOnly(false);
    clearTextHighlightsLocalStorage();
    clearPersonalCardsLocalStorage();
    clearExamDatesLocalStorage();
    env.restore();
  }
});
