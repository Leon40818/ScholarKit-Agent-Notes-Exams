import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { hydrateStudioBundle, type SerializedStudioBundle } from '@schema/bundle-codec';
import type { CompiledCourse, MasteryStatus, StudioBundle } from '@schema/index';
import type { ConceptProgressRecord, ExamAttemptRecord, StoredFsrsCard } from '../src/engine/db';
import { buildFullShowcaseSnapshot } from '../src/demo/showcase-seed';
import { toggleMultiSelectKey } from '../src/components/charts/InteractiveChartLegend';
import {
  buildConceptPenetrationMatrix,
  buildCrossExamTypeDrift,
  buildSamePaperLongitudinalSeries,
} from '../src/lib/exam-longitudinal';
import {
  SCENE_IDLE_THRESHOLD_MS,
  StudyFocusClock,
  formatFocusDuration,
  sceneToDurationMode,
} from '../src/lib/study-focus-timer';
import {
  buildAiStudyPlanPrompt,
  buildDeterministicStudyPlan,
  parseStudyPlanActionTokens,
  splitMarkdownTableRow,
  splitTextByStudyPlanActionTokens,
  studyPlanActionToAppRoute,
} from '../src/lib/study-planner';
import {
  buildSupportiveExitCopy,
  shouldPromptSupportiveExit,
} from '../src/components/ui/supportive-exit-dialog';
import {
  auditUiConsistency,
  auditUiConsistencyFromEntries,
} from '../scripts/audit-ui-consistency';

const ROOT = path.resolve(process.cwd());

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadHydratedStudioBundle(): StudioBundle {
  const raw = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'src/generated/studio-bundle.json'), 'utf8'),
  ) as SerializedStudioBundle;
  return hydrateStudioBundle(raw);
}

function formatLocalDateTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function assertAllNumbersFinite(value: unknown, label: string, loc = ''): void {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `${label} emitted non-finite number at ${loc}: ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertAllNumbersFinite(item, label, `${loc}[${idx}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      assertAllNumbersFinite(v, label, loc ? `${loc}.${k}` : k);
    }
  }
}

// ---------------------------------------------------------------------------
// V33-1: Physical Spring SegmentedControl, Embedded Icons, Overview 2-Row / h-8,
//        6-Page C12 De-Carding & Generalized Rule 13 Negative Trap
// ---------------------------------------------------------------------------

test('V33-1: Physical spring SegmentedControl, 3 embedded Calendar icons, Overview 2-row + h-8, C12 de-carding & generalized Rule 13', () => {
  // 1) Physical spring SegmentedControl invariants
  const segSrc = readRepoFile('src/components/ui/segmented-control.tsx');
  assert.ok(segSrc.includes('p-[3px]'), 'SegmentedControl must use symmetric 3px rail padding');
  assert.ok(
    segSrc.includes('top-[3px] bottom-[3px]'),
    'SegmentedControl thumb must anchor symmetrically at top-[3px] bottom-[3px]',
  );
  assert.ok(segSrc.includes('translate3d('), 'SegmentedControl thumb must animate via GPU translate3d');
  assert.ok(segSrc.includes('ResizeObserver') && segSrc.includes('observer.disconnect()'));
  assert.ok(segSrc.includes('motion-reduce:transition-none'), 'SegmentedControl must honor prefers-reduced-motion');

  // 2) All 3 former floating <Calendar> icons are embedded via UnifiedSelect leadingIcon
  const colFilterSrc = readRepoFile('src/components/retention/CollectionsInlineFilterPanel.tsx');
  const errSrc = readRepoFile('src/components/retention/ErrorNotebook.tsx');
  assert.ok(
    /leadingIcon=\{\s*<Calendar\b/.test(colFilterSrc),
    'CollectionsInlineFilterPanel must embed Calendar via UnifiedSelect leadingIcon',
  );
  const errCalendarLeadingMatches = errSrc.match(/leadingIcon=\{\s*<Calendar\b/g) ?? [];
  assert.ok(
    errCalendarLeadingMatches.length >= 2,
    'ErrorNotebook must embed Calendar via UnifiedSelect leadingIcon on both tabs',
  );

  // 3) Overview 2-row mastery/flag split + net-color countdown with 2-row UnifiedDateTimePicker + compact CTA (v4.8.7)
  const dashSrc = readRepoFile('src/components/retention/MasteryDashboard.tsx');
  const heroSrc = readRepoFile('src/components/retention/ExamUrgencyHeroPanel.tsx');
  assert.ok(dashSrc.includes('data-testid="dashboard-mastery-row"'));
  assert.ok(dashSrc.includes('data-testid="dashboard-flag-collection-row"'));
  assert.ok(dashSrc.includes('<ExamUrgencyHeroPanel'));
  assert.ok(dashSrc.includes('<StudyPlanPanel'));
  assert.ok(heroSrc.includes('data-testid="dashboard-exam-countdown"'));
  assert.ok(heroSrc.includes('data-testid="exam-urgency-digits"'));
  assert.ok(heroSrc.includes('data-testid="exam-urgency-dual-track"'));
  assert.ok(heroSrc.includes('<UnifiedDateTimePicker'), 'ExamUrgencyHeroPanel must use shared <UnifiedDateTimePicker>');
  assert.ok(heroSrc.includes('bg-transparent'), 'ExamUrgencyHeroPanel must keep net-color transparent container surface');
  assert.equal(heroSrc.includes('type="datetime-local"'), false, 'ExamUrgencyHeroPanel must not use native datetime-local input');

  // 4) Contract C12 flat surface on InlineCollapsibleFilterBar (v4.8.8 Implied Boundary: borderless collapsed bar + internal expanded divider) + Collections dedup + Graph unified shell
  const barSrc = readRepoFile('src/components/ui/inline-collapsible-filter-bar.tsx');
  const barCodeOnly = barSrc
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
  assert.ok(barSrc.includes("surface?: 'card' | 'flat'"));
  assert.ok(
    barCodeOnly.includes('rounded-none bg-transparent'),
    'InlineCollapsibleFilterBar surface="flat" must keep borderless transparent collapsed shell',
  );
  assert.equal(
    /\bborder-y\b/.test(barCodeOnly),
    false,
    'InlineCollapsibleFilterBar surface="flat" must not render collapsed border-y double hairlines',
  );
  assert.ok(
    barCodeOnly.includes("open ? 'border-border/55' : 'border-transparent'"),
    'InlineCollapsibleFilterBar surface="flat" must preserve subtle internal divider only when expanded',
  );
  const colViewSrc = readRepoFile('src/components/retention/CollectionsView.tsx');
  assert.equal(colViewSrc.includes('collections-cloze-toggle'), false);
  assert.ok(colViewSrc.includes('collections-cloze-banner'));
  const graphFilterSrc = readRepoFile('src/components/study/GraphInlineFilterPanel.tsx');
  assert.ok(graphFilterSrc.includes('surface="flat"'));

  // 5) Live audit:ui passes with 0 violations and generalized Rule 13 catches floating <Calendar> / <Filter>
  const live = auditUiConsistency(ROOT);
  assert.equal(live.status, 'ok', `Live audit:ui failed:\n${live.violations.join('\n')}`);

  const trapCalendar = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/MockDateBar.tsx',
        content: `
          <div className="flex items-center gap-1">
            <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />
            <UnifiedSelect size="xs" value={v} onChange={fn} options={[]} />
          </div>
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapCalendar.status, 'fail');
  assert.ok(trapCalendar.violations.some((v) => v.includes('floating <Calendar>')));

  const trapFilter = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/MockFilterBar.tsx',
        content: `
          <div>
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <UnifiedSelect size="sm" value={v} onChange={fn} options={[]} />
          </div>
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapFilter.status, 'fail');
  assert.ok(trapFilter.violations.some((v) => v.includes('floating <SlidersHorizontal>')));
});

// ---------------------------------------------------------------------------
// V33-2: Flashcard Flow Scroll, Sticky Dock/Rail, Circular Undo, Optical Centering,
//        Dual-Source Isolated Detail Modal & Rule 17 Negative Traps
// ---------------------------------------------------------------------------

test('V33-2: Flashcard whole-page flow, circular undo isomorphism, centered filter modal, dual-source Detail Modal & Rule 17 traps', () => {
  const stageSrc = readRepoFile('src/components/retention/flashcards/VerticalFeedStage.tsx');
  assert.ok(stageSrc.includes('scrollMode="flow"'), 'VerticalFeedStage must pass scrollMode="flow" to FlashcardCardFace');
  assert.equal(
    stageSrc.includes('h-[min(74dvh,640px)] overflow-hidden'),
    false,
    'VerticalFeedStage must not lock hero card height with overflow-hidden',
  );
  assert.ok(
    stageSrc.includes('sticky bottom-3 z-20') && stageSrc.includes('sk-safe-bottom'),
    'VerticalFeedStage must render sticky bottom floating 4-rating dock with safe-area padding',
  );
  assert.ok(
    stageSrc.includes('sticky top-16 self-start'),
    'VerticalFeedStage right rail must follow smoothly via sticky positioning',
  );
  assert.ok(
    stageSrc.includes('data-testid="feed-flow-undo-badge"'),
    'Circular undo button must render dedicated 1/5..5/5 badge',
  );

  // Centered immersive filter modal + shortcut modal guard + sessionDoneCount reset
  const flashSrc = readRepoFile('src/components/retention/FlashcardSession.tsx');
  assert.ok(
    flashSrc.includes('left-[var(--sk-left-sidebar-offset,0px)]'),
    'Immersive filter modal backdrop must deduct --sk-left-sidebar-offset for optical centering',
  );
  assert.ok(
    flashSrc.includes('setSessionDoneCount(0)'),
    'FlashcardSession must reset sessionDoneCount when entering immersive studying',
  );

  // Dual-source isolated FlashcardDetailEditModal
  const detailSrc = readRepoFile('src/components/retention/flashcards/FlashcardDetailEditModal.tsx');
  assert.ok(detailSrc.includes("entrySource?: FlashcardDetailEntrySource"));
  assert.ok(detailSrc.includes('scholarkit:fc-detail-browse-editor-open:v1'));
  assert.ok(detailSrc.includes('data-testid="fc-detail-toggle-editor-btn"'));
  assert.ok(detailSrc.includes("if (entrySource === 'browse')"), 'Only browse entry may persist editor open preference');

  // Rule 17 negative traps
  const trapSeg = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/ui/segmented-control.tsx',
        content: 'export function SegmentedControl() { return <div className="p-0.5" />; }',
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapSeg.status, 'fail');
  assert.ok(trapSeg.violations.some((v) => v.includes('Rule 17')));

  const trapCenter = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/FlashcardSession.tsx',
        content: `
          export function FlashcardSession() {
            return <div data-testid="flashcard-immersive-filter-backdrop" className="fixed inset-0 flex items-center justify-center" />;
          }
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapCenter.status, 'fail');
  assert.ok(trapCenter.violations.some((v) => v.includes('--sk-left-sidebar-offset')));

  const trapUndo = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/retention/flashcards/VerticalFeedStage.tsx',
        content: `
          export function VerticalFeedStage() {
            return (
              <div>
                <FlashcardCardFace card={c} />
                <div data-testid="feed-flow-pill" className="rounded-2xl"><button data-testid="feed-flow-up-btn" /></div>
              </div>
            );
          }
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(trapUndo.status, 'fail');
  assert.ok(trapUndo.violations.some((v) => v.includes('scrollMode="flow"')));
  assert.ok(trapUndo.violations.some((v) => v.includes('rounded-2xl')));
});

// ---------------------------------------------------------------------------
// V33-3: Custom Brush Pill, Interactive Chart Legend, Cross-Filter Self-Exclusion
//        & Multi-Dimensional Longitudinal Analytics Engine
// ---------------------------------------------------------------------------

test('V33-3: PacingPulse custom brush pill, InteractiveChartLegend multi-select & 4-layer longitudinal analytics engine', () => {
  // 1) Interactive legend pure multi-select helper
  assert.deepEqual(toggleMultiSelectKey([], 'correct'), ['correct']);
  assert.deepEqual(toggleMultiSelectKey(['correct'], 'missed'), ['correct', 'missed']);
  assert.deepEqual(toggleMultiSelectKey(['correct', 'missed'], 'correct'), ['missed']);
  assert.deepEqual(toggleMultiSelectKey(['missed'], 'missed'), []);

  // 2) Source invariants: PacingPulse custom pill, no duplicate over-budget pill, self-exclusion filters
  const olapSrc = readRepoFile('src/components/charts/OlapCharts.tsx');
  assert.ok(olapSrc.includes('data-testid="pacing-range-custom-pill"'));
  assert.ok(olapSrc.includes('data-testid="pacing-range-custom-clear"'));
  assert.ok(olapSrc.includes('data-testid="pacing-custom-brush-tooltip"'));
  assert.equal(olapSrc.includes('仅看超时题'), false, 'Duplicate over-budget pill must be removed');
  assert.ok(olapSrc.includes('speed-quadrant-card-'), 'All 4 speed quadrants must be interactive');

  const diagWsSrc = readRepoFile('src/components/exam/ExamDiagnosticWorkspace.tsx');
  const applyCount = (diagWsSrc.match(/applyExtraWorkspaceFilters\(/g) ?? []).length;
  assert.ok(
    applyCount >= 5,
    `Expected applyExtraWorkspaceFilters across filteredFacts + all self-exclusion chart reports, found ${applyCount}`,
  );

  // 3) Real compiled studio bundle + AI301 5 attempts + database-systems 6 attempts
  const bundle = loadHydratedStudioBundle();
  const ai301 = bundle.courses.find((c) => c.meta.id === 'ml-transformer-demo') as CompiledCourse;
  const dbCourse = bundle.courses.find((c) => c.meta.id === 'database-systems') as CompiledCourse;
  assert.ok(ai301 && dbCourse);

  const seed = buildFullShowcaseSnapshot(bundle.courses, Date.now());
  const aiProg: Record<string, ConceptProgressRecord> = {};
  for (const p of seed.conceptProgress) {
    if (p.courseId === ai301.meta.id) aiProg[p.conceptId] = p;
  }
  const getAiStatus = (cid: string): MasteryStatus => aiProg[cid]?.status ?? 'unassessed';
  const aiAtts = seed.examAttempts.filter((a) => a.courseId === ai301.meta.id);
  const aiCards = seed.fsrsCards.filter((c) => c.courseId === ai301.meta.id);

  // Zero-attempt safety
  const sp0 = buildSamePaperLongitudinalSeries({ attempts: [], course: ai301, getConceptStatus: getAiStatus, fsrsCards: [] });
  const td0 = buildCrossExamTypeDrift({ attempts: [], course: ai301, getConceptStatus: getAiStatus });
  const pm0 = buildConceptPenetrationMatrix({ attempts: [], course: ai301, conceptProgress: {}, fsrsCards: [] });
  assertAllNumbersFinite({ sp0, td0, pm0 }, 'zero-attempt-longitudinal');
  assert.equal(sp0.papers.length, 0);
  assert.equal(td0.assessmentTypes.length, 0);
  assert.equal(pm0.rows.length, 0);

  // AI301 full showcase longitudinal checks + Kimball additivity
  const spAi = buildSamePaperLongitudinalSeries({
    attempts: aiAtts,
    course: ai301,
    getConceptStatus: getAiStatus,
    fsrsCards: aiCards,
  });
  const tdAi = buildCrossExamTypeDrift({
    attempts: aiAtts,
    course: ai301,
    getConceptStatus: getAiStatus,
    fsrsCards: aiCards,
  });
  const pmAi = buildConceptPenetrationMatrix({
    attempts: aiAtts,
    course: ai301,
    conceptProgress: aiProg,
    fsrsCards: aiCards,
  });
  assertAllNumbersFinite({ spAi, tdAi, pmAi }, 'ai301-longitudinal');
  assert.ok(spAi.papers.length >= 2, 'AI301 showcase must have >=2 repeated papers');
  for (const paper of spAi.papers) {
    for (const funnel of [paper.firstToLatestFunnel, paper.previousToLatestFunnel]) {
      const sum =
        funnel.newlyMastered.length +
        funnel.steadyMastered.length +
        funnel.persistentMissed.length +
        funnel.regressed.length;
      assert.equal(sum, funnel.sharedQuestionCount, `Funnel additivity mismatch on ${paper.examId}`);
    }
  }
  assert.ok(tdAi.assessmentTypes.length >= 8, 'AI301 must surface rich cross-exam assessment types');
  assert.ok(tdAi.difficultyBands.length >= 4, 'AI301 must cover multiple difficulty bands');
  const cohortSum = Object.values(pmAi.countsByCohort).reduce((a, b) => a + b, 0);
  assert.equal(cohortSum, pmAi.rows.length, 'Penetration cohort counts must sum strictly to rows.length');
  assert.ok(pmAi.countsByCohort.false_mastery_blindspot > 0, 'AI301 must detect false mastery blindspots');

  // Ungraded subjective guard in buildSamePaperLongitudinalSeries
  const dbExam = dbCourse.exams[0];
  const subjQ = dbExam.questions.find((q) => q.type === 'short_answer' || (q.rubric && q.rubric.length > 0));
  const objQ = dbExam.questions.find((q) => q.type === 'single_choice');
  assert.ok(subjQ && objQ);
  const baseAtt: ExamAttemptRecord = {
    id: 'ungraded-1',
    courseId: dbCourse.meta.id,
    examId: dbExam.id,
    title: dbExam.title,
    mode: 'exam',
    startedAt: '2026-01-01T10:00:00Z',
    finishedAt: '2026-01-01T10:25:00Z',
    elapsedSec: 1500,
    earnedMarks: 0,
    totalMarks: dbExam.totalMarks || 100,
    passingPercent: 60,
    responses: {
      [subjQ.id]: {
        questionId: subjQ.id,
        answer: 'ungraded text',
        earnedMarks: 0,
        isCorrect: false,
        rubricSelfGraded: false,
      },
      [objQ.id]: {
        questionId: objQ.id,
        answer: 'wrong',
        earnedMarks: 0,
        isCorrect: false,
      },
    },
  };
  const secondAtt: ExamAttemptRecord = {
    ...baseAtt,
    id: 'ungraded-2',
    finishedAt: '2026-01-02T10:25:00Z',
    responses: {
      [subjQ.id]: {
        questionId: subjQ.id,
        answer: 'still ungraded',
        earnedMarks: 0,
        isCorrect: false,
        rubricSelfGraded: false,
      },
      [objQ.id]: {
        questionId: objQ.id,
        answer: objQ.answer,
        earnedMarks: objQ.marks,
        isCorrect: true,
      },
    },
  };
  const spUngraded = buildSamePaperLongitudinalSeries({
    attempts: [baseAtt, secondAtt],
    course: dbCourse,
    getConceptStatus: () => 'unassessed',
    fsrsCards: [],
  });
  const ungradedFunnel = spUngraded.papers[0].firstToLatestFunnel;
  assert.equal(
    ungradedFunnel.persistentMissed.some((x) => x.questionId === subjQ.id),
    false,
    'Ungraded subjective question must never be classified as persistentMissed',
  );
  assert.equal(
    ungradedFunnel.newlyMastered.some((x) => x.questionId === objQ.id),
    true,
    'Objective wrong->right transition must be recorded in newlyMastered',
  );

  // Course without assessmentType annotations still retains difficulty drift & non-cold-start insight
  const dbAtts = seed.examAttempts.filter((a) => a.courseId === dbCourse.meta.id);
  const tdDb = buildCrossExamTypeDrift({
    attempts: dbAtts,
    course: dbCourse,
    getConceptStatus: () => 'unassessed',
  });
  assert.ok(tdDb.attemptCount >= 2 && tdDb.difficultyBands.length > 0);
  assert.notEqual(tdDb.insight.tone, 'neutral', 'Difficulty-band course with attempts must not show cold-start tone');
});

// ---------------------------------------------------------------------------
// V33-4: Dual-Mode Study Planner, Anti-AFK Focus Clock & Supportive Exit Dialog
// ---------------------------------------------------------------------------

test('V33-4: Study Planner 4 regimes + XSS/table safety, Anti-AFK Focus Clock & SupportiveExitDialog gate', () => {
  const bundle = loadHydratedStudioBundle();
  const ai301 = bundle.courses.find((c) => c.meta.id === 'ml-transformer-demo') as CompiledCourse;
  const seed = buildFullShowcaseSnapshot(bundle.courses, Date.now());
  const aiProg: Record<string, ConceptProgressRecord> = {};
  for (const p of seed.conceptProgress) {
    if (p.courseId === ai301.meta.id) aiProg[p.conceptId] = p;
  }
  const getStatus = (cid: string): MasteryStatus => aiProg[cid]?.status ?? 'unassessed';
  const cards = seed.fsrsCards.filter((c) => c.courseId === ai301.meta.id);
  const wrongs = seed.wrongItems.filter((w) => w.courseId === ai301.meta.id);
  const atts = seed.examAttempts.filter((a) => a.courseId === ai301.meta.id);
  const daily = seed.dailyStudyStats.filter((d) => d.courseId === ai301.meta.id);

  const nowMs = Date.now();
  const sprintPlan = buildDeterministicStudyPlan({
    course: ai301,
    examDateTime: formatLocalDateTime(nowMs + 24 * 3600_000),
    fsrsCards: cards,
    dueFsrsCards: cards.slice(0, 6),
    wrongItems: wrongs,
    conceptProgress: aiProg,
    getConceptStatus: getStatus,
    examAttempts: atts,
    dailyStudyStats: daily,
    locale: 'zh-CN',
    nowMs,
  });
  const pushPlan = buildDeterministicStudyPlan({
    course: ai301,
    examDateTime: formatLocalDateTime(nowMs + 7 * 24 * 3600_000),
    fsrsCards: cards,
    dueFsrsCards: cards.slice(0, 6),
    wrongItems: wrongs,
    conceptProgress: aiProg,
    getConceptStatus: getStatus,
    examAttempts: atts,
    dailyStudyStats: daily,
    locale: 'zh-CN',
    nowMs,
  });
  const steadyPlan = buildDeterministicStudyPlan({
    course: ai301,
    examDateTime: formatLocalDateTime(nowMs + 30 * 24 * 3600_000),
    fsrsCards: cards,
    dueFsrsCards: cards.slice(0, 6),
    wrongItems: wrongs,
    conceptProgress: aiProg,
    getConceptStatus: getStatus,
    examAttempts: atts,
    dailyStudyStats: daily,
    locale: 'zh-CN',
    nowMs,
  });
  const coldPlan = buildDeterministicStudyPlan({
    course: ai301,
    examDateTime: '',
    fsrsCards: cards.map((c: StoredFsrsCard) => ({ ...c, reps: 0 })),
    dueFsrsCards: [],
    wrongItems: [],
    conceptProgress: {},
    getConceptStatus: () => 'unassessed',
    examAttempts: [],
    dailyStudyStats: [],
    locale: 'zh-CN',
    nowMs,
  });

  assert.equal(sprintPlan.regime, 'final_sprint');
  assert.equal(pushPlan.regime, 'pre_exam_push');
  assert.equal(steadyPlan.regime, 'steady_build');
  assert.equal(coldPlan.regime, 'cold_start');
  assert.equal(sprintPlan.sevenDaySchedule.length, 7);
  assert.ok(sprintPlan.todayItems.length >= 3 && sprintPlan.todayItems.length <= 5);
  assertAllNumbersFinite({ sprintPlan, pushPlan, steadyPlan, coldPlan }, 'study-planner-regimes');

  // AI prompt & action token XSS / whitelist / table-row safety
  const prompt = buildAiStudyPlanPrompt(
    {
      course: ai301,
      examDateTime: formatLocalDateTime(nowMs + 5 * 24 * 3600_000),
      fsrsCards: cards,
      dueFsrsCards: cards.slice(0, 5),
      wrongItems: wrongs,
      conceptProgress: aiProg,
      getConceptStatus: getStatus,
      examAttempts: atts,
      dailyStudyStats: daily,
      locale: 'zh-CN',
      nowMs,
    },
    pushPlan,
  );
  assert.ok(prompt.systemPrompt.includes('[[action:flashcards'));
  assert.ok(prompt.userPrompt.includes(ai301.meta.id));

  const validMods = new Set(ai301.modules.map((m) => m.meta.id));
  const validExams = new Set(ai301.exams.map((e) => e.id));
  const firstModId = ai301.modules[0].meta.id;
  const firstExamId = ai301.exams[0].id;
  const untrustedMd = [
    '[[action:javascript:alert(1)|BadJS]]',
    '[[action:https://evil.example|BadUrl]]',
    '[[action:module:../secret|Traversal]]',
    '[[action:module:ghost-mod|GhostMod]]',
    `[[action:module:${firstModId}|StudyMod]]`,
    `[[action:exam:${firstExamId}|RunExam]]`,
    '[[action:flashcards:sprint|<script>x</script>]]',
  ].join(' ');
  const safeTokens = parseStudyPlanActionTokens(untrustedMd, {
    validModuleIds: validMods,
    validExamIds: validExams,
  });
  assert.equal(safeTokens.length, 3);
  assert.deepEqual(studyPlanActionToAppRoute(safeTokens[0].target), {
    view: 'module',
    moduleId: firstModId,
  });
  assert.deepEqual(studyPlanActionToAppRoute(safeTokens[1].target), {
    view: 'exam',
    examId: firstExamId,
  });
  assert.equal(safeTokens[2].label.includes('<'), false, 'Angle brackets must be stripped from labels');
  assert.equal(safeTokens[2].label.includes('>'), false);

  const tableCells = splitMarkdownTableRow(
    `| Day 1 | \`A | B\` & x \\| y | [[action:flashcards:sprint|启动冲刺]] + [[action:errors|重刷错题]] |`,
  );
  assert.equal(tableCells.length, 3);
  const segs = splitTextByStudyPlanActionTokens(tableCells[2]);
  assert.equal(segs.filter((s) => s.kind === 'action').length, 2);

  // StudyFocusClock: scene thresholds, deep-reading preservation, idle tail rebate, sleep discard & bg rebate
  assert.equal(SCENE_IDLE_THRESHOLD_MS.module, 150_000);
  assert.equal(SCENE_IDLE_THRESHOLD_MS.exam, 180_000);
  assert.equal(SCENE_IDLE_THRESHOLD_MS.flashcards, 90_000);
  assert.equal(sceneToDurationMode('module'), 'reading');
  assert.equal(formatFocusDuration(3665), '1:01:05');

  // 1) Deep reading 130s (< 150s) -> stays running and promotes on interaction; 20m sleep discarded
  let now1 = 1_000_000;
  const flushes1: Array<{ activeDurationSec: number; durationByMode: Record<string, number> }> = [];
  const clock1 = new StudyFocusClock({
    now: () => now1,
    initialScene: 'module',
    onFlush: (p) => flushes1.push(p),
  });
  for (let i = 0; i < 130; i++) {
    now1 += 1000;
    clock1.tick();
  }
  assert.equal(clock1.getSnapshot().status, 'running');
  clock1.recordActivity();
  assert.equal(clock1.getSnapshot().sessionActiveSec, 130);
  now1 += 20 * 60 * 1000; // 20-minute lid-close sleep jump
  clock1.tick();
  assert.equal(clock1.getSnapshot().sleepJumpsDiscarded, 1);
  assert.equal(clock1.getSnapshot().sessionActiveSec, 130);

  // 2) Flashcards idle timeout (90s) -> rebates trailing 60s provisional silence, preserves 30s confirmed grace
  let now2 = 2_000_000;
  const flushes2: number[] = [];
  const clock2 = new StudyFocusClock({
    now: () => now2,
    initialScene: 'flashcards',
    onFlush: (p) => flushes2.push(p.activeDurationSec),
  });
  for (let i = 0; i < 91; i++) {
    now2 += 1000;
    clock2.tick();
  }
  const snapIdle = clock2.getSnapshot();
  assert.equal(snapIdle.status, 'idle_paused');
  assert.equal(snapIdle.sessionActiveSec, 30);
  assert.equal(snapIdle.rebatedSecTotal, 59);
  assert.equal(flushes2.reduce((a, b) => a + b, 0), 30);

  // 3) Background pause rebates unconfirmed provisional tail so returning 10m later never promotes pre-away idle time
  let now3 = 3_000_000;
  const flushes3: number[] = [];
  const clock3 = new StudyFocusClock({
    now: () => now3,
    initialScene: 'flashcards',
    onFlush: (p) => flushes3.push(p.activeDurationSec),
  });
  for (let i = 0; i < 80; i++) {
    now3 += 1000;
    clock3.tick();
  }
  clock3.setVisibility(false);
  now3 += 10 * 60 * 1000;
  clock3.setVisibility(true);
  clock3.recordActivity();
  const snapBg = clock3.getSnapshot();
  assert.equal(snapBg.rebatedSecTotal, 50);
  assert.equal(snapBg.sessionActiveSec, 30);
  assert.equal(flushes3.reduce((a, b) => a + b, 0), 30);

  // 4) Zero per-second StudyContext re-render architecture invariant
  const ctxSrc = readRepoFile('src/engine/study-context.tsx');
  const badgeSrc = readRepoFile('src/components/ui/study-focus-timer-badge.tsx');
  assert.ok(ctxSrc.includes('studyFocusClockRef'), 'StudyContext must hold StudyFocusClock in a stable ref');
  assert.ok(ctxSrc.includes('courseIdOverride'), 'StudyContext must isolate flushed seconds per courseId on course switch');
  assert.ok(badgeSrc.includes('useSyncExternalStore'), 'StudyFocusTimerBadge must subscribe via useSyncExternalStore');

  // 5) SupportiveExitDialog smart gate & warm copy routing
  assert.equal(shouldPromptSupportiveExit({ activeSec: 0, completedCount: 0 }), false);
  assert.equal(shouldPromptSupportiveExit({ activeSec: 19, completedCount: 0 }), false);
  assert.equal(shouldPromptSupportiveExit({ activeSec: 20, completedCount: 0 }), true);
  assert.equal(shouldPromptSupportiveExit({ activeSec: 4, completedCount: 1 }), true);
  assert.equal(shouldPromptSupportiveExit({ activeSec: Number.NaN, completedCount: 0 }), false);

  const nearFinish = buildSupportiveExitCopy({
    context: 'flashcards',
    activeSec: 120,
    completedCount: 12,
    remainingCount: 3,
    locale: 'zh-CN',
  });
  assert.ok(nearFinish.encouragement.includes('3') && nearFinish.reassurance.includes('本地'));

  const longFocus = buildSupportiveExitCopy({
    context: 'exam',
    activeSec: 1600,
    completedCount: 15,
    remainingCount: 10,
    locale: 'en',
  });
  assert.equal(longFocus.isLongFocus, true);
  assert.ok(longFocus.continueLabel === 'Continue Studying');
});
