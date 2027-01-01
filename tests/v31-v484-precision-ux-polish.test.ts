import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  applyFieldMinimalPatch,
  applyMinimalEditOps,
  computeFieldMinimalPatch,
  computeMinimalEditOps,
  computeSystemCardContentPatch,
  extractCanonicalSystemCardBaseline,
  hasLoneSurrogate,
  replaySystemCardPatch,
  sanitizeSystemCardContentPatch,
} from '../src/lib/minimal-text-patch';
import { mergeSeededSystemCardPreservingProgress } from '../src/lib/concept-cues';
import {
  DEFAULT_FLASHCARD_RAIL_LAYOUT,
  FLASHCARD_RAIL_ACTION_IDS,
  normalizeFlashcardRailLayout,
  resolveVisibleRailBuckets,
} from '../src/lib/fsrs-session';
import { extractFlashcardBackBlocks } from '../src/lib/flashcard-preview';
import { sortAnnotationsPinnedFirst } from '../src/lib/text-decorations';
import { auditUiConsistency, auditUiConsistencyFromEntries } from '../scripts/audit-ui-consistency';
import type { StoredFsrsCard } from '../src/engine/db';

const ROOT = path.resolve(process.cwd());

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeSeededSystemCard(overrides: Partial<StoredFsrsCard> = {}): StoredFsrsCard {
  return {
    id: 'course1:concept:c1',
    courseId: 'course1',
    cardType: 'concept',
    refId: 'c1',
    conceptId: 'c1',
    moduleId: 'm1',
    moduleIds: ['m1'],
    title: 'ABCDEF',
    frontHtml: '<p>ABCDEF</p>',
    backHtml: '<p>Original detailed answer with formula.</p>',
    dueAt: Date.now(),
    reps: 0,
    lapses: 0,
    cardJson: '{}',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// V31-1: Minimal-Edit-Script State-Diff Squashing (ABCDEF -> ABBBEF -> ABCBEF)
// ---------------------------------------------------------------------------

test('V31-1: Myers minimal-edit-script squashes successive edits strictly against baseline and clears on revert', () => {
  const base = 'ABCDEF';

  // Edit 1: CD -> BB => ABBBEF (d=2 < 4 carries left/right context anchors lc/rc)
  const ops1 = computeMinimalEditOps(base, 'ABBBEF');
  assert.equal(applyMinimalEditOps(base, ops1), 'ABBBEF');
  assert.equal(ops1.length, 1);
  assert.deepEqual(ops1[0], { o: 2, d: 2, i: 'BB', x: 'CD', lc: 'AB', rc: 'EF' });

  // Edit 2: Restore one B back to C => ABCBEF (MUST squash to 1 single op D -> B!)
  const ops2 = computeMinimalEditOps(base, 'ABCBEF');
  assert.equal(applyMinimalEditOps(base, ops2), 'ABCBEF');
  assert.equal(ops2.length, 1, 'Repeated edits must squash to a single op against baseline');
  assert.deepEqual(ops2[0], { o: 3, d: 1, i: 'B', x: 'D', lc: 'ABC', rc: 'EF' });

  // Edit 3: Revert back to baseline ABCDEF => empty ops & null field patch (0 bytes)
  const patchBackToOriginal = computeFieldMinimalPatch(base, 'ABCDEF');
  assert.equal(patchBackToOriginal, null, 'Reverting to baseline must clear patch completely');

  // Large rewrite byte-size upper bound guarantee: never bloats beyond single replace
  const longBase = 'Line 1 original content.\n'.repeat(40);
  const longTarget = 'Completely rewritten paragraph with new examples.\n'.repeat(30);
  const longOps = computeMinimalEditOps(longBase, longTarget);
  assert.equal(applyMinimalEditOps(longBase, longOps), longTarget);
  const singleReplaceBytes = JSON.stringify([{ o: 0, d: longBase.length, i: longTarget }]).length;
  assert.ok(
    JSON.stringify(longOps).length <= singleReplaceBytes + 96,
    'Serialized minimal patch must never bloat past single-replace upper bound (plus bounded dual-end anchor metadata)',
  );
});

// ---------------------------------------------------------------------------
// V31-2: Upstream Course Update Rebase + Replay + Tombstone Soft-Delete Merge
// ---------------------------------------------------------------------------

test('V31-2: System card patch rebases across upstream course edits & preserves FSRS progress and deletedAt tombstone', () => {
  const baseText = 'Attention scales dot-products by 1/sqrt(d_k) before softmax.';
  const editedText = 'Attention scales dot-products by 1/sqrt(d_head) before softmax.';
  const fieldPatch = computeFieldMinimalPatch(baseText, editedText);
  assert.ok(fieldPatch);

  // Upstream author inserts prefix text shifting offsets by +12 chars
  const updatedCourseText = '[Updated] Attention scales dot-products by 1/sqrt(d_k) before softmax.';
  const rebased = applyFieldMinimalPatch(updatedCourseText, fieldPatch);
  assert.equal(rebased.rebased, true);
  assert.equal(
    rebased.text,
    '[Updated] Attention scales dot-products by 1/sqrt(d_head) before softmax.',
  );

  // Full system card patch compute + replay + sanitize + merge preserving progress & tombstone
  const seeded = makeSeededSystemCard();
  const baseline = extractCanonicalSystemCardBaseline(seeded);
  const patch = computeSystemCardContentPatch(baseline, {
    title: 'ABCBEF',
    frontSource: 'ABCBEF',
    backSource: baseline.backSource,
  });
  assert.ok(patch);
  assert.deepEqual(patch.title?.ops, [{ o: 3, d: 1, i: 'B', x: 'D', lc: 'ABC', rc: 'EF' }]);
  assert.deepEqual(patch.front?.ops, [{ o: 3, d: 1, i: 'B', x: 'D', lc: 'ABC', rc: 'EF' }]);
  assert.equal(patch.back, undefined, 'Untouched back field must not emit a patch');
  assert.ok(sanitizeSystemCardContentPatch(patch));

  const replayed = replaySystemCardPatch(seeded, patch);
  assert.equal(replayed.title, 'ABCBEF');
  assert.ok(replayed.frontHtml.includes('ABCBEF'));
  assert.equal(replayed.backHtml, seeded.backHtml, 'Untouched face preserves original course HTML');

  const persistedWithProgressAndDelete: StoredFsrsCard = {
    ...seeded,
    reps: 7,
    lapses: 1,
    cardJson: '{"reps":7}',
    contentPatch: patch,
    deletedAt: '2027-01-01T11:00:00.000Z',
  };
  const merged = mergeSeededSystemCardPreservingProgress(persistedWithProgressAndDelete, seeded);
  assert.equal(merged.reps, 7);
  assert.equal(merged.cardJson, '{"reps":7}');
  assert.equal(merged.title, 'ABCBEF');
  assert.equal(merged.deletedAt, '2027-01-01T11:00:00.000Z');
});

// ---------------------------------------------------------------------------
// V31-3: 3-State Cloze Visibility Preserves Highlights/Annotations & Pinned Sort
// ---------------------------------------------------------------------------

test('V31-3: ClozeVisibilityMode (all/custom_only/none) filters clozes cleanly while keeping highlights & pinned notes first', () => {
  const decoSrc = readRepoFile('src/lib/text-decorations.ts');
  const studyCtxSrc = readRepoFile('src/engine/study-context.tsx');
  const moduleViewSrc = readRepoFile('src/components/study/ModuleView.tsx');
  const collectionsSrc = readRepoFile('src/components/retention/CollectionsView.tsx');

  // Stage 0 flattens system clozes when mode !== 'all', skips custom clozes when mode === 'none',
  // and leaves highlights + annotations untouched in every mode
  assert.ok(decoSrc.includes("const hideAllSystemClozes = clozeVisibilityMode !== 'all'"));
  assert.ok(decoSrc.includes("const hideAllCustomClozes = clozeVisibilityMode === 'none'"));
  assert.ok(decoSrc.includes('if (hideAllSystemClozes || suppressedSet.has(clozeId))'));

  // Global visibility switch directly overwrites all per-card overrides (no 4th "follow global" state)
  assert.ok(studyCtxSrc.includes('setCardClozeVisibilityMap({})'));
  assert.ok(moduleViewSrc.includes("clozeVisibilityMode !== 'none'"));
  assert.ok(collectionsSrc.includes("clozeVisibilityMode !== 'none'"));

  // Pinned annotations sort strictly ahead of newer unpinned annotations
  const sorted = sortAnnotationsPinnedFirst([
    { id: 'a1', pinned: false, updatedAt: '2027-01-03T00:00:00.000Z' },
    { id: 'a2', pinned: true, updatedAt: '2027-01-01T00:00:00.000Z' },
    { id: 'a3', pinned: false, updatedAt: '2027-01-04T00:00:00.000Z' },
  ]);
  assert.equal(sorted[0].id, 'a2');
  assert.equal(sorted[1].id, 'a3');
});

// ---------------------------------------------------------------------------
// V31-4: Rail Layout Customizer (0-item More, Eye Hide, Order & Divider)
// ---------------------------------------------------------------------------

test('V31-4: FlashcardRailLayoutConfig normalizes all 11 actions and yields 0 More items when divider at bottom', () => {
  const norm = normalizeFlashcardRailLayout(undefined);
  assert.equal(norm.order.length, FLASHCARD_RAIL_ACTION_IDS.length);
  assert.equal(norm.moreDividerIndex, DEFAULT_FLASHCARD_RAIL_LAYOUT.moreDividerIndex);

  const defaultBuckets = resolveVisibleRailBuckets(norm);
  assert.equal(defaultBuckets.pinned.length, 5);
  assert.equal(defaultBuckets.more.length, 6);

  // Moving divider to bottom puts 0 actions in More
  const allPinned = resolveVisibleRailBuckets({
    order: [...FLASHCARD_RAIL_ACTION_IDS],
    hiddenIds: ['bury', 'suspend'],
    moreDividerIndex: FLASHCARD_RAIL_ACTION_IDS.length,
  });
  assert.equal(allPinned.more.length, 0);
  assert.equal(allPinned.pinned.includes('bury'), false);
  assert.equal(allPinned.pinned.includes('suspend'), false);
  assert.equal(allPinned.pinned.length, FLASHCARD_RAIL_ACTION_IDS.length - 2);
});

// ---------------------------------------------------------------------------
// V31-5: Organic Masonry Blocks + Exam Diagnostics + Detail Scroll + Radial Ring + Rail Wiring
// ---------------------------------------------------------------------------

test('V31-5: Wave 1–5 structural & UX wiring invariants across Exam, Masonry, Cloze, Rail & Settings', () => {
  // Wave 1: Rose chart deduplication & untruncated fullLabel, sticky bar Reset All, multi-compare docks, Pacing drag guard
  const olap = readRepoFile('src/components/charts/OlapCharts.tsx');
  const diagWs = readRepoFile('src/components/exam/ExamDiagnosticWorkspace.tsx');
  assert.ok(olap.includes('data-testid="rose-detail-strip"') && olap.includes('fullLabel'));
  assert.ok(olap.includes('export function MultiConceptComparisonDock') && olap.includes('export function MultiTypeComparisonDock'));
  assert.ok(olap.includes('data-testid="pacing-open-pinned-question-btn"'));
  assert.ok(diagWs.includes('data-testid="workspace-reset-all-btn"'));
  assert.equal(diagWs.includes('知识点走势：'), false, 'Redundant trend chip must be removed from sticky bar');

  // Wave 2: Organic staggered masonry blocks & detail flow scroll
  const shortBlocks = extractFlashcardBackBlocks(
    makeSeededSystemCard({ backHtml: '<p>Short answer</p>' }),
  );
  const richBlocks = extractFlashcardBackBlocks(
    makeSeededSystemCard({
      backHtml:
        '<h3>Mechanism</h3><ul><li>Step 1 detail describing prefill compute bound phase</li><li>Step 2 detail describing decode memory bandwidth bound phase</li><li>Step 3 detail describing KV-Cache paging and block alignment</li></ul><p>Detailed explanation paragraph with extra architectural context, complexity formulas, and practical system trade-offs under long context workloads.</p>',
    }),
  );
  assert.equal(shortBlocks.density, 'compact');
  assert.equal(richBlocks.density, 'rich');
  assert.ok(richBlocks.blocks.length >= 3);

  const masonry = readRepoFile('src/components/retention/flashcards/FlashcardMasonrySkimView.tsx');
  const face = readRepoFile('src/components/retention/flashcards/FlashcardCardFace.tsx');
  const detailModal = readRepoFile('src/components/retention/flashcards/FlashcardDetailEditModal.tsx');
  assert.ok(
    masonry.includes('extractFlashcardBackBlocks') &&
      masonry.includes('MASONRY_COLUMN_TEMPLATES') &&
      masonry.includes('distributeMasonryColumns'),
  );
  assert.ok(face.includes("scrollMode = 'internal'") && detailModal.includes('scrollMode="flow"'));

  // Wave 3: Cloze edge selection, multi-delete count, inline non-dimming manager, 3-state split topbar, pinned preview
  const tokensCss = readRepoFile('src/styles/tokens.css');
  const askBar = readRepoFile('src/components/ai/SelectionAskBar.tsx');
  const kc = readRepoFile('src/components/study/KnowledgeCard.tsx');
  const appShell = readRepoFile('src/components/shell/AppShell.tsx');
  assert.ok(tokensCss.includes('padding: 0.02em 0.06em'));
  assert.ok(askBar.includes('删除 ${total} 处挖空'));
  assert.ok(
    kc.includes('data-testid="concept-cloze-manager-panel"') &&
      kc.includes('data-testid="card-cloze-visibility-control"') &&
      kc.includes('sortAnnotationsPinnedFirst') &&
      !kc.includes('opacity-25'),
  );
  assert.ok(appShell.includes('data-testid="topbar-cloze-split-group"'));

  // Wave 4: Single-axis circular fold-down, RadialMasteryRing, mobile bottom bar, 3-tab settings customizer
  const feedStage = readRepoFile('src/components/retention/flashcards/VerticalFeedStage.tsx');
  const radialRing = readRepoFile('src/components/ui/radial-mastery-ring.tsx');
  const deckSettings = readRepoFile('src/components/retention/flashcards/DeckSettingsDialog.tsx');
  assert.ok(feedStage.includes('data-testid="feed-rail-more-divider"') && feedStage.includes('data-testid="feed-rail-more-collapse"'));
  assert.ok(feedStage.includes('data-testid="feed-mobile-bottom-tools"'));
  assert.equal(feedStage.includes('data-testid="feed-mobile-top-tools"'), false);
  assert.equal(feedStage.includes('data-sk-popover="true"'), false);
  assert.ok(radialRing.includes('radial-mastery-ring-overlay') && radialRing.includes('radial-mastery-sector-'));
  assert.ok(
    deckSettings.includes('deck-settings-tab-rail') &&
      deckSettings.includes('rail-preview-collapsed') &&
      deckSettings.includes('rail-preview-expanded') &&
      deckSettings.includes('rail-more-divider'),
  );

  // Wave 5: UnifiedSelect leadingIcon + row height uniformity
  const unifiedSelect = readRepoFile('src/components/ui/unified-select.tsx');
  const catalog = readRepoFile('src/components/retention/flashcards/FlashcardCatalogGrid.tsx');
  assert.ok(unifiedSelect.includes('leadingIcon?: React.ReactNode'));
  assert.ok(catalog.includes('leadingIcon={<ArrowUpDown'));
});

// ---------------------------------------------------------------------------
// V31-6: CI Governance Audit Rules 13 & 14 Positive + Negative Trap Tests
// ---------------------------------------------------------------------------

test('V31-6: audit:ui passes live codebase with 0 violations and catches Rule 13 & 14 regressions', () => {
  const live = auditUiConsistency(ROOT);
  assert.equal(live.status, 'ok', `Live audit:ui violations: ${live.violations.join('\n')}`);

  // Negative trap for Rule 13: floating <ArrowUpDown> right outside <UnifiedSelect>
  const trap13 = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/MockToolbar.tsx',
        content: `
          <div className="inline-flex items-center gap-1">
            <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
            <UnifiedSelect size="sm" value={v} onChange={fn} options={[]} />
          </div>
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trap13.status, 'fail');
  assert.ok(trap13.violations.some((v) => v.includes('floating <ArrowUpDown>')));

  // Negative trap for Rule 14a: FlashcardCardFace in FlashcardDetailEditModal missing scrollMode="flow"
  const trap14a = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/flashcards/FlashcardDetailEditModal.tsx',
        content: `export function FlashcardDetailEditModal() { return <FlashcardCardFace card={c} />; }`,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trap14a.status, 'fail');
  assert.ok(trap14a.violations.some((v) => v.includes('scrollMode="flow"')));

  // Negative trap for Rule 14b: FlashcardCatalogGrid mixing size="xs" sort select with size="sm" buttons
  const trap14b = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/flashcards/FlashcardCatalogGrid.tsx',
        content: `export function FlashcardCatalogGrid() { return <UnifiedSelect data-testid="flashcard-catalog-sort" size="xs" />; }`,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trap14b.status, 'fail');
  assert.ok(trap14b.violations.some((v) => v.includes('same-row height violation')));

  // Negative trap for Rule 11 v4.8.4: VerticalFeedStage attaching data-sk-popover="true"
  const trap11 = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/flashcards/VerticalFeedStage.tsx',
        content: `export function VerticalFeedStage() { return <div data-sk-popover="true" />; }`,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trap11.status, 'fail');
  assert.ok(trap11.violations.some((v) => v.includes('data-sk-popover="true"')));
});

// ---------------------------------------------------------------------------
// V31-7: Hardened Minimal-Patch Engine (5 Industrial Edge-Case Defenses)
// ---------------------------------------------------------------------------

test('V31-7: Patch engine handles pure-insertion context, dual-end long-delete safety, UTF-16 surrogates, monotonic rebase & short-anchor confidence', () => {
  // 1. Pure insertion (d === 0) carries lc/rc context anchors & rebases cleanly without breaking syntax
  const insertBase = 'Scaled dot-product attention computes $\\text{softmax}(QK^T / \\sqrt{d_k})V$.';
  const insertTarget =
    'Scaled dot-product attention computes $\\text{softmax}(QK^T / \\sqrt{d_k})V$ (key scaling prevents gradient vanishing).';
  const insertPatch = computeFieldMinimalPatch(insertBase, insertTarget);
  assert.ok(insertPatch && insertPatch.ops.length === 1);
  assert.equal(insertPatch.ops[0].d, 0);
  assert.ok(insertPatch.ops[0].lc && insertPatch.ops[0].lc.length >= 4);
  assert.ok(insertPatch.ops[0].rc === '.');
  assert.ok(sanitizeSystemCardContentPatch({ v: 1, front: insertPatch }));

  // Upstream author prepends revision notice shifting offsets by +16 chars
  const insertUpdatedCourse = `[2027 Revision] ${insertBase}`;
  const insertRebased = applyFieldMinimalPatch(insertUpdatedCourse, insertPatch);
  assert.equal(insertRebased.rebased, true);
  assert.equal(insertRebased.partial, false);
  assert.equal(insertRebased.conflictCount, 0);
  assert.equal(insertRebased.text, `[2027 Revision] ${insertTarget}`);

  // When upstream completely rewrites the area around insertion, refuse to corrupt text
  const insertConflict = applyFieldMinimalPatch('Unrelated new sentence in course v2.', insertPatch);
  assert.equal(insertConflict.partial, true);
  assert.equal(insertConflict.conflictCount, 1);
  assert.equal(insertConflict.text, 'Unrelated new sentence in course v2.');

  // 2. Long deletion (d > 24): dual-end anchor (x head + xt tail) + 32-bit hash xh prevents over-deletion
  const longSentence =
    'The KV-Cache memory grows linearly with sequence length and layer count across all attention heads.';
  const keepTail = ' Keep this critical paragraph intact!';
  const longDelBase = `Intro. ${longSentence}${keepTail}`;
  const longDelTarget = `Intro.${keepTail}`;
  const longDelPatch = computeFieldMinimalPatch(longDelBase, longDelTarget);
  assert.ok(longDelPatch && longDelPatch.ops.length === 1);
  const longOp = longDelPatch.ops[0];
  assert.ok(longOp.d > 24);
  assert.ok(longOp.x && longOp.x.length <= 12);
  assert.ok(longOp.xt && longOp.xt.length <= 12);
  assert.ok(longOp.xh && /^[0-9a-f]{8}$/.test(longOp.xh));

  // 2a. Author keeps first half of sentence but shortens second half -> MUST NOT eat keepTail!
  const shortenedUpstream =
    'Intro. The KV-Cache memory grows linearly with context length. Keep this critical paragraph intact! Extra trailing context to exceed original length.';
  const longDelGuard = applyFieldMinimalPatch(shortenedUpstream, longDelPatch);
  assert.equal(longDelGuard.partial, true);
  assert.equal(longDelGuard.conflictCount, 1);
  assert.equal(
    longDelGuard.text,
    shortenedUpstream,
    'Shortened upstream sentence must fail safely as conflict rather than over-deleting valid prose',
  );

  // 2b. Author shifts the intact sentence right by +20 chars -> rebases cleanly
  const shiftedLongUpstream = `[Section 2 updated] ${longDelBase}`;
  const longDelShifted = applyFieldMinimalPatch(shiftedLongUpstream, longDelPatch);
  assert.equal(longDelShifted.rebased, true);
  assert.equal(longDelShifted.partial, false);
  assert.equal(longDelShifted.text, `[Section 2 updated] ${longDelTarget}`);

  // 3. UTF-16 Surrogate-Pair Protection (shared high-surrogate Emoji 📌/🔥/🎉 & Math ℝ/𝑥/𝑦)
  // 3a. Stage 1 prefix/suffix boundary alignment on adjacent shared-high-surrogate Emoji
  const adjacentEmojiOps = computeMinimalEditOps('📌🔥🚀', '📌🎉🚀');
  assert.equal(applyMinimalEditOps('📌🔥🚀', adjacentEmojiOps), '📌🎉🚀');
  assert.equal(adjacentEmojiOps.length, 1);
  assert.equal(adjacentEmojiOps[0].o, 2);
  assert.equal(adjacentEmojiOps[0].d, 2);
  assert.equal(adjacentEmojiOps[0].x, '🔥');
  assert.equal(adjacentEmojiOps[0].i, '🎉');
  assert.equal(adjacentEmojiOps[0].lc, '📌');
  assert.equal(adjacentEmojiOps[0].rc, '🚀');
  assert.equal(hasLoneSurrogate(JSON.stringify(adjacentEmojiOps)), false);

  // 3b. Stage 2A code-point Myers across spaced Emoji + Unicode math symbols
  const middleGap = ' 完整保留中间足够长的双语公式推导说明文本防止合并触发 ';
  const emojiBase = `📌🔥🚀${middleGap}映射关系 ℝ → 𝑥 与 𝑦`;
  const emojiTarget = `📌🎉🚀${middleGap}映射关系 ℝ → 𝑧 与 𝑦`;
  const emojiOps = computeMinimalEditOps(emojiBase, emojiTarget);
  assert.equal(applyMinimalEditOps(emojiBase, emojiOps), emojiTarget);
  assert.equal(emojiOps.length, 2, 'Should isolate exactly 🔥->🎉 and 𝑥->𝑧 without splitting surrogates');
  for (const op of emojiOps) {
    assert.equal(hasLoneSurrogate(op.i ?? ''), false, 'Inserted text must never have lone surrogate');
    assert.equal(hasLoneSurrogate(op.x ?? ''), false, 'Snippet x must never have lone surrogate');
    assert.equal(hasLoneSurrogate(op.xt ?? ''), false, 'Tail xt must never have lone surrogate');
    assert.equal(hasLoneSurrogate(op.lc ?? ''), false, 'Left context lc must never have lone surrogate');
    assert.equal(hasLoneSurrogate(op.rc ?? ''), false, 'Right context rc must never have lone surrogate');
  }
  assert.equal(emojiOps[0].x, '🔥');
  assert.equal(emojiOps[0].i, '🎉');
  assert.equal(emojiOps[1].x, '𝑥');
  assert.equal(emojiOps[1].i, '𝑧');

  // 4. Monotonic cursor `lastEnd` prevents overlapping / reversed multi-op rebase corruption
  const multiBase = 'Header. [Alpha block one] Middle. [Beta block two] Footer.';
  const multiTarget = 'Header. [ALPHA_EDITED] Middle. [BETA_EDITED] Footer.';
  const multiPatch = computeFieldMinimalPatch(multiBase, multiTarget);
  assert.ok(multiPatch && multiPatch.ops.length === 2);

  // Upstream author swaps the order of Alpha & Beta blocks!
  const swappedUpstream = 'Header. [Beta block two] Middle. [Alpha block one] Footer.';
  const swappedResult = applyFieldMinimalPatch(swappedUpstream, multiPatch);
  assert.equal(
    swappedResult.partial,
    true,
    'Second op behind monotonic lastEnd must trigger safe conflict instead of overlapping/reversing',
  );
  assert.equal(swappedResult.conflictCount, 1);
  assert.equal(
    swappedResult.text,
    'Header. [Beta block two] Middle. [ALPHA_EDITED] Footer.',
  );

  // 5. Short-text (< 4 chars) false-unique hit defense (single variable `a` -> `b` & comma `,`)
  const shortBase = 'Formula: $y = a + 1$. Note: keep another a untouched.';
  const shortTarget = 'Formula: $y = b + 1$. Note: keep another a untouched.';
  const shortPatch = computeFieldMinimalPatch(shortBase, shortTarget);
  assert.ok(shortPatch && shortPatch.ops.length === 1);
  assert.equal(shortPatch.ops[0].x, 'a');
  assert.ok(shortPatch.ops[0].lc && shortPatch.ops[0].rc);

  // 5a. Author rewrites the formula removing its `a`, leaving ONLY ONE unrelated `a` in the note
  const falseUniqueUpstream = 'Formula: $y = z + 2$. Note: keep another a untouched.';
  const falseUniqueRes = applyFieldMinimalPatch(falseUniqueUpstream, shortPatch);
  assert.equal(falseUniqueRes.partial, true);
  assert.equal(falseUniqueRes.conflictCount, 1);
  assert.equal(
    falseUniqueRes.text,
    falseUniqueUpstream,
    'Must refuse bare 1-char false-unique mis-graft onto unrelated letter "a"',
  );

  // 5b. Author only prepends heading leaving formula context intact -> rebases cleanly via lc+x+rc
  const safeShortUpstream = `## Recap\n${shortBase}`;
  const safeShortRes = applyFieldMinimalPatch(safeShortUpstream, shortPatch);
  assert.equal(safeShortRes.rebased, true);
  assert.equal(safeShortRes.partial, false);
  assert.equal(safeShortRes.text, `## Recap\n${shortTarget}`);
});
