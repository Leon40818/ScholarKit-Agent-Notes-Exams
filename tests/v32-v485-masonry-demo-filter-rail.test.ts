import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { hydrateStudioBundle, type SerializedStudioBundle } from '@schema/bundle-codec';
import type { StudioBundle } from '@schema/index';
import type { StoredFsrsCard } from '../src/engine/db';
import {
  MASONRY_COLUMN_TEMPLATES,
  computeColumnSeededMasonryProfile,
  distributeMasonryColumns,
  extractFlashcardFrontBlocks,
} from '../src/lib/flashcard-preview';
import { getCourseConceptImportanceMap } from '../src/lib/concept-importance';
import {
  computeExamDiagnostics,
  computeTypeTimingDrilldown,
  resolveAttemptQuestions,
} from '../src/lib/exam-diagnostics';
import { buildFullShowcaseSnapshot, SHOWCASE_SEED_VERSION } from '../src/demo/showcase-seed';
import { setDemoSandboxMemoryOnly } from '../src/engine/local-file-mount';
import { auditUiConsistencyFromEntries } from '../scripts/audit-ui-consistency';

const ROOT = path.resolve(process.cwd());

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function makeCard(overrides: Partial<StoredFsrsCard> = {}): StoredFsrsCard {
  return {
    id: 'ml-transformer-demo:concept:inf-kv-cache',
    courseId: 'ml-transformer-demo',
    cardType: 'concept',
    refId: 'inf-kv-cache',
    conceptId: 'inf-kv-cache',
    moduleId: 'mod-02-llm-inference',
    title: 'KV-Cache Mechanism',
    frontHtml: '<p>Recall the exact KV-Cache formula and scaling factors.</p>',
    backHtml: '<p>KV Bytes = 2 * L * n_kv * d_h * S * B * b</p>',
    dueAt: Date.UTC(2027, 0, 1),
    reps: 2,
    lapses: 0,
    cardJson: '{}',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('V32-1: Equal-width 1..5 multi-column templates, 1.5x (33rem) seeded height ceiling & spoiler-free front blocks', () => {
  // 1) Strictly equal-width templates for 1..5 columns (upgraded in v4.8.7 while keeping per-column seeded height modulation)
  assert.equal(MASONRY_COLUMN_TEMPLATES[1], 'repeat(1, minmax(0, 1fr))');
  assert.equal(MASONRY_COLUMN_TEMPLATES[2], 'repeat(2, minmax(0, 1fr))');
  assert.equal(MASONRY_COLUMN_TEMPLATES[3], 'repeat(3, minmax(0, 1fr))');
  assert.equal(MASONRY_COLUMN_TEMPLATES[4], 'repeat(4, minmax(0, 1fr))');
  assert.equal(MASONRY_COLUMN_TEMPLATES[5], 'repeat(5, minmax(0, 1fr))');

  // 2) Independent per-column deterministic seeds produce distinct height modulation & scale up to 33rem (1.5x)
  const pCol0 = computeColumnSeededMasonryProfile('card-alpha', 0, false);
  const pCol1 = computeColumnSeededMasonryProfile('card-alpha', 1, false);
  const pCol2 = computeColumnSeededMasonryProfile('card-alpha', 2, false);
  const pCol3 = computeColumnSeededMasonryProfile('card-alpha', 3, false);
  assert.equal(
    new Set([pCol0.columnSeed, pCol1.columnSeed, pCol2.columnSeed, pCol3.columnSeed]).size,
    4,
    'All 4 columns must have independent seed salts',
  );
  // Deterministic replay
  assert.deepEqual(
    computeColumnSeededMasonryProfile('card-alpha', 2, false),
    pCol2,
    'Profile calculation must be 100% deterministic across renders',
  );

  // Sample across 120 IDs to confirm expanded 33rem (1.5x of legacy 22rem) dynamic range
  let maxObservedBackRem = 0;
  let minObservedBackRem = Infinity;
  let maxObservedFrontRem = 0;
  for (let i = 0; i < 120; i++) {
    const prof = computeColumnSeededMasonryProfile(`sample-card-${i}`, i % 4, false);
    maxObservedBackRem = Math.max(maxObservedBackRem, prof.maxBackHeightRem);
    minObservedBackRem = Math.min(minObservedBackRem, prof.maxBackHeightRem);
    maxObservedFrontRem = Math.max(maxObservedFrontRem, prof.maxFrontHeightRem);
  }
  assert.ok(maxObservedBackRem >= 31.5 && maxObservedBackRem <= 33.0, `Expected max back height near 33rem, got ${maxObservedBackRem}`);
  assert.ok(maxObservedBackRem - minObservedBackRem >= 10, 'Expected substantial staggered height span');
  assert.ok(maxObservedFrontRem >= 21.0, `Expected expanded front-only ceiling >= 21rem, got ${maxObservedFrontRem}`);

  // 3) Greedy shortest-column packing distributes items smoothly without losing order or items
  const sampleItems = Array.from({ length: 12 }, (_, idx) => ({ id: `c-${idx}`, h: idx % 3 === 0 ? 420 : 180 }));
  const cols = distributeMasonryColumns(sampleItems, 4, (item) => item.h);
  assert.equal(cols.length, 4);
  assert.equal(
    cols.reduce((sum, c) => sum + c.length, 0),
    12,
  );
  assert.equal(cols[0][0].index, 0);
  assert.equal(cols[1][0].index, 1);
  assert.equal(cols[2][0].index, 2);
  assert.equal(cols[3][0].index, 3);

  // 4) Spoiler-free front block extractor preserves multi-paragraph structure without leaking cloze answers
  const personalCard = makeCard({
    id: 'personal-1',
    frontMarkdown:
      '## Exam Prompt\n- Step 1: recall {{@red|SECRET_ANSWER::hint label}} carefully.\n- Step 2: explain why HBM bandwidth caps decode throughput at small batch sizes.\nAdditional multi-line context ensuring front-only cards expand organically instead of collapsing to 3 lines.',
    frontHtml: '',
  });
  const frontPreview = extractFlashcardFrontBlocks(personalCard, { maxBlocks: 6, maxChars: 520 });
  const joined = frontPreview.blocks.map((b) => b.text).join(' ');
  assert.ok(frontPreview.blocks.length >= 3, 'Should extract multiple structured front blocks');
  assert.equal(joined.includes('SECRET_ANSWER'), false, 'Front blocks MUST NEVER leak cloze answers');
  assert.ok(joined.includes('[hint label]'), 'Front blocks should preserve spoiler-free cloze hint');

  // 5) Masonry component wires explicit asymmetric grid and zero uniform line-clamp-3 collapse
  const masonrySrc = readRepoFile('src/components/retention/flashcards/FlashcardMasonrySkimView.tsx');
  assert.ok(masonrySrc.includes('MASONRY_COLUMN_TEMPLATES'));
  assert.ok(masonrySrc.includes('distributeMasonryColumns'));
  assert.ok(masonrySrc.includes('computeColumnSeededMasonryProfile'));
  assert.ok(masonrySrc.includes('extractFlashcardFrontBlocks'));
  assert.equal(masonrySrc.includes('line-clamp-3'), false, 'Must not collapse front-only view with uniform line-clamp-3');
  assert.equal(masonrySrc.includes('columns-1'), false, 'Must replace equal-width CSS columns with explicit asymmetric columns');
});

test('V32-2: Expanded AI301 4-week 24-concept showcase course, 32-question mock exam & live IQR unlock', () => {
  setDemoSandboxMemoryOnly(true);
  const rawBundle = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'src/generated/studio-bundle.json'), 'utf8'),
  ) as StudioBundle | SerializedStudioBundle;
  const courses = hydrateStudioBundle(rawBundle).courses;
  const ai301 = courses.find((c) => c.meta.id === 'ml-transformer-demo');
  assert.ok(ai301, 'Flagship ml-transformer-demo course must exist in compiled studio bundle');

  // 4 modules, 24 concepts covering ALL 5 S/A/B/C/D importance tiers
  assert.equal(ai301.modules.length, 4, 'AI301 must have 4 weekly modules');
  assert.equal(Object.keys(ai301.concepts).length, 24, 'AI301 must have 24 bilingual concepts');

  const importanceMap = getCourseConceptImportanceMap(ai301);
  const tierCounts: Record<'S' | 'A' | 'B' | 'C' | 'D', number> = { S: 0, A: 0, B: 0, C: 0, D: 0 };
  for (const rec of importanceMap.values()) {
    tierCounts[rec.tier] += 1;
  }
  for (const tier of ['S', 'A', 'B', 'C', 'D'] as const) {
    assert.ok(
      tierCounts[tier] >= 1,
      `Importance tier ${tier} must be populated in AI301 showcase (got ${JSON.stringify(tierCounts)})`,
    );
  }

  // Dual expanded mock exams (32 + 16 questions) with >= 3 primary assessment types hitting N >= 6
  const mock = ai301.exams.find((e) => e.id === 'llm-systems-mock');
  const sprint = ai301.exams.find((e) => e.id === 'serving-systems-sprint');
  assert.ok(mock && mock.questions.length >= 32, `llm-systems-mock must have >=32 questions, got ${mock?.questions.length}`);
  assert.ok(sprint && sprint.questions.length >= 16, `serving-systems-sprint must have >=16 questions, got ${sprint?.questions.length}`);

  const typeCounts = new Map<string, number>();
  for (const q of mock.questions) {
    if (q.assessmentType) {
      typeCounts.set(q.assessmentType, (typeCounts.get(q.assessmentType) ?? 0) + 1);
    }
  }
  const highSampleTypes = Array.from(typeCounts.entries()).filter(([, cnt]) => cnt >= 6);
  assert.ok(
    highSampleTypes.length >= 3,
    `Expected >=3 assessment types with N>=6 in single mock exam to unlock IQR box plots, got ${JSON.stringify(highSampleTypes)}`,
  );

  // Showcase seed produces 5 progressive attempts ending on 32-Q full mock, real IQR intervals & patched system card
  assert.equal(SHOWCASE_SEED_VERSION, 'v4.8.12-ai301-exam-workbench-1');
  const snap = buildFullShowcaseSnapshot(courses, Date.UTC(2027, 0, 1, 12, 0, 0));
  const aiAttempts = snap.examAttempts.filter((a) => a.courseId === 'ml-transformer-demo');
  assert.equal(aiAttempts.length, 5, 'AI301 showcase should pre-seed 5 progressive attempts');

  const latest = aiAttempts[aiAttempts.length - 1];
  assert.equal(latest.examId, 'llm-systems-mock', 'Latest showcase attempt must be the 32-Q full mock exam');

  const progressByConcept = new Map(
    snap.conceptProgress
      .filter((p) => p.courseId === 'ml-transformer-demo')
      .map((p) => [p.conceptId, p.status]),
  );
  const report = computeExamDiagnostics({
    course: ai301,
    examId: latest.examId,
    title: latest.title || latest.examId,
    questions: resolveAttemptQuestions(latest, ai301),
    responses: latest.responses,
    elapsedSec: latest.elapsedSec,
    passingPercent: latest.passingPercent ?? 70,
    getConceptStatus: (cid) => progressByConcept.get(cid) ?? 'unassessed',
    fsrsCards: snap.fsrsCards,
    previousAttempts: aiAttempts,
    currentAttemptId: latest.id,
  });

  for (const primaryType of ['calculation_trace', 'boundary_discrimination', 'misconception_critique'] as const) {
    const drill = computeTypeTimingDrilldown(report.facts, primaryType);
    assert.ok(drill.items.length >= 6, `${primaryType} should have >=6 questions in latest report`);
    assert.ok(drill.typicalRange !== null, `${primaryType} must unlock real non-null IQR typicalRange`);
    assert.ok(drill.typicalRange.q1Sec <= drill.typicalRange.medianSec && drill.typicalRange.medianSec <= drill.typicalRange.q3Sec);
  }

  const patchedSystemCards = snap.fsrsCards.filter(
    (c) => c.courseId === 'ml-transformer-demo' && Boolean(c.contentPatch),
  );
  assert.ok(patchedSystemCards.length >= 1, 'Showcase seed must include >=1 system flashcard with a real Myers contentPatch');
});

test('V32-3: InlineCollapsibleFilterBar removes duplicate Done & collapse button across all callers + CI guard', () => {
  const barSrc = readRepoFile('src/components/ui/inline-collapsible-filter-bar.tsx');
  assert.equal(barSrc.includes('完成并收起'), false);
  assert.equal(barSrc.includes('Done & collapse'), false);
  assert.equal(barSrc.includes('doneTestId'), false);
  assert.equal(barSrc.includes('doneLabel'), false);

  const flashFilter = readRepoFile('src/components/retention/flashcards/FlashcardInlineFilterPanel.tsx');
  const graphFilter = readRepoFile('src/components/study/GraphInlineFilterPanel.tsx');
  assert.equal(flashFilter.includes('doneTestId'), false);
  assert.equal(graphFilter.includes('doneTestId'), false);

  // CI guard catches regression if duplicate Done & collapse button is re-added
  const badAudit = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/ui/inline-collapsible-filter-bar.tsx',
        content: 'export function InlineCollapsibleFilterBar() { return <button>完成并收起</button>; }',
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(badAudit.status, 'fail');
  assert.ok(badAudit.violations.some((v) => v.includes('Done & collapse')));
});

test('V32-4: DeckSettingsDialog & ColorLegendEditorDialog edge-triggered tab persistence + refined >-------< divider', () => {
  const deckSrc = readRepoFile('src/components/retention/flashcards/DeckSettingsDialog.tsx');
  const legendSrc = readRepoFile('src/components/ui/color-legend-editor-dialog.tsx');

  // 1) Both multi-tab dialogs use prevOpenRef edge-trigger so editing settings never jumps tabs
  assert.ok(deckSrc.includes('prevOpenRef') && deckSrc.includes('if (open && !prevOpenRef.current)'));
  assert.ok(deckSrc.includes('learningStepsKey'));
  assert.ok(legendSrc.includes('prevOpenRef') && legendSrc.includes('if (open && !prevOpenRef.current)'));

  // 2) Refined >-------< divider: keyboard-focusable separator, wider (-mx-1.5), borderless center label, zero trailing arrows
  assert.ok(deckSrc.includes('data-testid="rail-more-divider"'));
  assert.ok(deckSrc.includes('role="separator"') && deckSrc.includes('tabIndex={0}'));
  assert.ok(deckSrc.includes("e.key === 'ArrowUp'") && deckSrc.includes("e.key === 'ArrowDown'"));
  assert.ok(deckSrc.includes('-mx-1.5'));
  assert.equal(deckSrc.includes('rail-divider-up'), false, 'Redundant rail-divider-up button must be removed');
  assert.equal(deckSrc.includes('rail-divider-down'), false, 'Redundant rail-divider-down button must be removed');
  assert.equal(
    deckSrc.includes('rounded-full border border-dashed border-border-strong'),
    false,
    'Center divider label must not wrap in a redundant dashed capsule border',
  );

  // 3) CI Rule 16 catches both divider arrow button regressions and missing prevOpenRef
  const badDeckAudit = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/flashcards/DeckSettingsDialog.tsx',
        content: 'export function DeckSettingsDialog() { return <button data-testid="rail-divider-up" />; }',
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(badDeckAudit.status, 'fail');
  assert.ok(badDeckAudit.violations.length >= 2);
});
