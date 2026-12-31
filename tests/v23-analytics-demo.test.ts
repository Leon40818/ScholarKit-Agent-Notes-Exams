import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { hydrateStudioBundle, type SerializedStudioBundle } from '@schema/bundle-codec';
import type { StudioBundle } from '@schema/index';
import {
  buildAnalyticsDemoDataset,
  DEMO_SCENARIOS,
  enrichCourseForAnalyticsDemo,
} from '../src/demo/analytics-mock-data';
import {
  compareAttempts,
  computeExamDiagnostics,
  resolveAttemptQuestions,
} from '../src/lib/exam-diagnostics';
import { buildAnalyticsSnapshot } from '../src/lib/learning-analytics';
import { setDemoSandboxMemoryOnly, isLocalFileOnlyActive } from '../src/engine/local-file-mount';

const BUNDLE_PATH = path.resolve(process.cwd(), 'src/generated/studio-bundle.json');
const studioData = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf8')) as
  | StudioBundle
  | SerializedStudioBundle;
const baseCourse = hydrateStudioBundle(studioData).courses[0];

test('V23-1: buildAnalyticsDemoDataset generates valid, complete data for all 3 scenarios', () => {
  setDemoSandboxMemoryOnly(true);
  assert.equal(isLocalFileOnlyActive(), true, 'sandbox flag must block browser IDB persistence');

  const fixedNow = Date.UTC(2026, 11, 30, 12, 0, 0);

  for (const sc of DEMO_SCENARIOS) {
    const bundle = buildAnalyticsDemoDataset(baseCourse, sc.id, fixedNow);
    assert.equal(bundle.course.meta.id, baseCourse.meta.id);
    assert.ok(bundle.snapshot.examAttempts.length >= 2, `${sc.id} must have >=2 attempts`);
    assert.ok(bundle.snapshot.dailyStudyStats.length >= 10, `${sc.id} must have daily stats`);
    assert.ok(bundle.snapshot.fsrsCards.length >= Object.keys(baseCourse.concepts).length);
    assert.ok(bundle.snapshot.fsrsReviewLogs.length > 0);
    assert.ok(bundle.snapshot.studyReports.length >= 2);

    // Every attempt must feed cleanly into computeExamDiagnostics without NaN
    const progressMap = Object.fromEntries(
      bundle.snapshot.conceptProgress.map((p) => [p.key, p]),
    );
    const getConceptStatus = (cid: string) =>
      progressMap[`${bundle.course.meta.id}:${cid}`]?.status ?? 'unassessed';
    const reports = bundle.snapshot.examAttempts.map((att) => {
      const qs = resolveAttemptQuestions(att, bundle.course);
      assert.ok(qs.length > 0);
      const report = computeExamDiagnostics({
        course: bundle.course,
        examId: att.examId,
        title: att.title || att.examId,
        questions: qs,
        responses: att.responses,
        elapsedSec: att.elapsedSec,
        passingPercent: att.passingPercent ?? 60,
        getConceptStatus,
        fsrsCards: bundle.snapshot.fsrsCards,
        previousAttempts: bundle.snapshot.examAttempts,
        currentAttemptId: att.id,
      });
      assert.ok(Number.isFinite(report.scorePct));
      assert.ok(report.scorePct >= 0 && report.scorePct <= 100);
      assert.ok(report.assessmentTypes.length > 0);
      return report;
    });

    // Cross-attempt comparison works between earliest & latest attempt
    const diff = compareAttempts({
      attemptA: bundle.snapshot.examAttempts[0],
      attemptB: bundle.snapshot.examAttempts[bundle.snapshot.examAttempts.length - 1],
      course: bundle.course,
      getConceptStatus,
      fsrsCards: bundle.snapshot.fsrsCards,
    });
    assert.ok(Number.isFinite(diff.scoreDeltaPct));

    // Learning Analytics snapshot computes cleanly across all 7 chart datasets
    const analytics = buildAnalyticsSnapshot(bundle.course, {
      conceptProgress: progressMap,
      fsrsCards: bundle.snapshot.fsrsCards,
      fsrsReviewLogs: bundle.snapshot.fsrsReviewLogs,
      dailyStudyStats: bundle.snapshot.dailyStudyStats,
      examAttempts: bundle.snapshot.examAttempts,
      wrongItems: bundle.snapshot.wrongItems,
      nowMs: fixedNow,
    });
    assert.ok(analytics.heatmapDays.length > 0);
    assert.ok(analytics.forecast30d.length === 30);
    assert.ok(analytics.moduleMastery.length === bundle.course.modules.length);
    assert.equal(analytics.examTrend.length, bundle.snapshot.examAttempts.length);

    if (sc.id === 'touch_degraded') {
      const latestReport = reports[reports.length - 1];
      assert.equal(latestReport.adaptiveProfile.explicitConfidenceTier, 'degraded');
      assert.equal(latestReport.adaptiveProfile.mouseDwellTier, 'degraded');
      assert.equal(latestReport.adaptiveProfile.masteryRatingTier, 'degraded');
    } else if (sc.id === 'sprint_full') {
      const latestReport = reports[reports.length - 1];
      assert.equal(latestReport.adaptiveProfile.explicitConfidenceTier, 'full');
      assert.equal(latestReport.adaptiveProfile.mouseDwellTier, 'full');
      assert.ok(
        latestReport.adaptiveProfile.masteryRatingTier !== 'degraded',
        'sprint_full should include self-rated mastery',
      );
      // Regression guard: masteryScore must be on 0..100 percentage scale (not raw 1..5 level)
      const ratedMod = latestReport.moduleRollup.find((m) => m.masteryRatedCount > 0);
      assert.ok(ratedMod && ratedMod.masteryScore >= 20 && ratedMod.masteryScore <= 100);
      const ratedConcept = latestReport.conceptMatrix.find(
        (c) => c.masteryStatus !== 'unassessed',
      );
      assert.ok(ratedConcept && ratedConcept.masteryScore >= 20 && ratedConcept.masteryScore <= 100);
    }
  }

  setDemoSandboxMemoryOnly(false);
});

test('V23-2: enrichCourseForAnalyticsDemo never mutates original course exams', () => {
  const originalFirstQ = baseCourse.exams[0]?.questions[0];
  const enriched = enrichCourseForAnalyticsDemo(baseCourse);
  assert.notEqual(enriched.exams, baseCourse.exams);
  assert.ok(enriched.exams[0]?.questions[0]?.assessmentType);
  assert.ok(
    typeof enriched.exams[0]?.questions[0]?.difficultyScore === 'number' &&
      enriched.exams[0].questions[0].difficultyScore >= 1 &&
      enriched.exams[0].questions[0].difficultyScore <= 10,
  );
  assert.equal(baseCourse.exams[0]?.questions[0], originalFirstQ);
});
