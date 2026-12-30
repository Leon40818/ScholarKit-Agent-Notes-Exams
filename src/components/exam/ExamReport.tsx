import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Flame,
  Gauge,
  Layers,
  RotateCcw,
  Share2,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type { CognitiveLevel, CompiledQuestion } from '@schema/index';
import type { QuestionResponse } from '@/engine/db';
import { getActiveAiProfile, isProfileReady, loadAiConfig } from '@/engine/ai-config';
import { useStudy } from '@/engine/study-context';
import { computeExamDiagnostics } from '@/lib/exam-diagnostics';
import { buildExamCoachPrompt } from '@/lib/exam-report-export';
import { getDaysUntilExam, loadCourseExamDate } from '@/lib/exam-sprint';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { ExamShareStudioDialog } from './ExamShareStudioDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { Progress } from '@/components/ui/progress';
import { cn, formatTimer } from '@/lib/utils';

function getCognitiveLabel(level: CognitiveLevel, locale: UiLocale): string {
  if (locale === 'en') {
    switch (level) {
      case 'recall':
        return 'Recall';
      case 'understanding':
        return 'Understanding';
      case 'application':
        return 'Application';
      case 'analysis':
        return 'Analysis';
    }
  }
  switch (level) {
    case 'recall':
      return '记忆提取 · Recall';
    case 'understanding':
      return '概念理解 · Understanding';
    case 'application':
      return '应用推演 · Application';
    case 'analysis':
      return '分析诊断 · Analysis';
  }
}

export function ExamReport({
  currentAttemptId,
  title,
  questions,
  responses,
  elapsedSec,
  passingPercent,
  onReviewAll,
  onRetryWrong,
}: {
  currentAttemptId?: string;
  title: string;
  questions: CompiledQuestion[];
  responses: Record<string, QuestionResponse>;
  elapsedSec: number;
  passingPercent: number;
  onReviewAll: () => void;
  onRetryWrong: (wrongQuestions: CompiledQuestion[]) => void;
}) {
  const {
    activeCourse,
    route,
    examAttempts,
    fsrsCards,
    dueFsrsCards,
    getConceptStatus,
    markConceptWeakness,
    openConceptDrawer,
    openAiTutor,
    navigate,
    showToast,
  } = useStudy();
  const { locale, pickText } = useI18n();
  const isEn = locale === 'en';

  const currentExamId = route.view === 'exam' ? route.examId : 'custom-exam';

  const diagnostics = useMemo(
    () =>
      computeExamDiagnostics({
        examId: currentExamId,
        currentAttemptId,
        title,
        course: activeCourse,
        questions,
        responses,
        elapsedSec,
        passingPercent,
        previousAttempts: examAttempts,
        getConceptStatus,
        fsrsCards,
      }),
    [
      currentExamId,
      currentAttemptId,
      title,
      activeCourse,
      questions,
      responses,
      elapsedSec,
      passingPercent,
      examAttempts,
      getConceptStatus,
      fsrsCards,
    ],
  );

  const [shareOpen, setShareOpen] = useState(false);
  const [selectedStep1Ids, setSelectedStep1Ids] = useState<string[]>(
    () => diagnostics.prescription.step1ConceptIds,
  );
  const [dropMasteryOnApply, setDropMasteryOnApply] = useState(true);
  const [step1Applied, setStep1Applied] = useState(false);
  const [reviewedConceptIds, setReviewedConceptIds] = useState<Record<string, boolean>>({});
  const [copiedCoachPrompt, setCopiedCoachPrompt] = useState(false);

  const step1Signature = diagnostics.prescription.step1ConceptIds.join('|');
  useEffect(() => {
    setSelectedStep1Ids(diagnostics.prescription.step1ConceptIds);
    setStep1Applied(false);
    setReviewedConceptIds({});
  }, [currentExamId, currentAttemptId, step1Signature]);

  const aiProfileReady = useMemo(() => {
    const cfg = loadAiConfig();
    return isProfileReady(getActiveAiProfile(cfg));
  }, []);

  const daysUntilExam = useMemo(
    () => getDaysUntilExam(loadCourseExamDate(activeCourse.meta.id, activeCourse.meta.examDate)),
    [activeCourse.meta.id, activeCourse.meta.examDate],
  );

  const handleApplyStep1Remediation = async () => {
    if (selectedStep1Ids.length === 0) return;
    for (const cid of selectedStep1Ids) {
      await markConceptWeakness(cid, {
        source: 'wrong_item',
        reason: isEn ? `Post-exam diagnostic (${title})` : `考后诊断 (${title})`,
        boostFsrs: true,
        boostLevel: 2,
        lowerMasteryTo2: dropMasteryOnApply,
      });
    }
    setStep1Applied(true);
    showToast(
      isEn
        ? `Synced ${selectedStep1Ids.length} concept(s) & boosted linked flashcards (+2)`
        : `已同步 ${selectedStep1Ids.length} 个薄弱知识点掌握度，并为关联闪卡注入优先强化 (+2)`,
    );
  };

  const handleJumpWeakFlashcards = () => {
    const targetIds =
      selectedStep1Ids.length > 0 ? selectedStep1Ids : diagnostics.prescription.step1ConceptIds;
    navigate({
      view: 'flashcards',
      conceptIds: targetIds.length > 0 ? targetIds : undefined,
      scopeLabel: isEn ? `${title} · Weak Concepts` : `${title} · 本场薄弱闪卡强化`,
      initialScope: 'cram',
      initialCramFilter: {
        conceptIds: targetIds.length > 0 ? targetIds : undefined,
        rescheduleLongTerm: true,
      },
    });
  };

  const handlePracticeWeakestTypeCrossExam = () => {
    const weakType = diagnostics.weakestAssessmentType;
    if (!weakType) return;
    const matched: CompiledQuestion[] = [];
    for (const ex of activeCourse.exams) {
      for (const q of ex.questions) {
        const matchesTop = q.assessmentType === weakType.type;
        const matchesPart = Boolean(q.parts?.some((p) => p.assessmentType === weakType.type));
        if (matchesTop || matchesPart) matched.push(q);
      }
    }
    if (matched.length === 0) return;
    navigate({
      view: 'exam',
      examId: `type-${weakType.type}`,
      customTitle: isEn
        ? `Focused Drill · ${weakType.labelEn}`
        : `薄弱考察类型专项练 · ${weakType.labelZh}`,
      customQuestions: matched,
    });
  };

  const handleLaunchExamCoach = async () => {
    const promptText = buildExamCoachPrompt(diagnostics, activeCourse, {
      locale,
      dueFsrsCount: dueFsrsCards.length,
      daysUntilExam,
    });
    if (aiProfileReady) {
      openAiTutor({
        promptModeId: 'exam_coach',
        conceptIds: diagnostics.prescription.step1ConceptIds,
        sourceLabel: isEn ? 'Post-Exam Study Coach' : '考后诊断与学习规划师',
        promptPreset: promptText,
        startNewThread: true,
        autoSubmit: true,
      });
    } else {
      try {
        await navigator.clipboard.writeText(promptText);
        setCopiedCoachPrompt(true);
        window.setTimeout(() => setCopiedCoachPrompt(false), 2000);
        showToast(
          isEn
            ? 'Copied full 8-dimension diagnostic prompt — paste into ChatGPT / DeepSeek!'
            : '已复制完整 8 维考后规划提示词，直接粘贴到 ChatGPT / DeepSeek 即可生成学习计划！',
        );
      } catch {
        showToast(isEn ? 'Copy failed' : '复制失败，请检查剪贴板权限');
      }
    }
  };

  // Pure SVG Pacing Curve geometry
  const pacingPts = diagnostics.pacing.points;
  const maxPaceSec = Math.max(
    60,
    ...pacingPts.map((p) => Math.max(p.actualSec, p.estimatedSec)),
  );
  const svgW = 540;
  const svgH = 160;
  const padX = 24;
  const padY = 18;
  const plotW = svgW - padX * 2;
  const plotH = svgH - padY * 2;

  return (
    <div
      data-testid="exam-diagnostic-report"
      className="mx-auto max-w-5xl space-y-6 py-6 px-4 pb-16"
    >
      {/* ==================== SCREEN 1: ACV HERO + BENTO KPI OVERVIEW ==================== */}
      <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={diagnostics.passed ? 'ok' : 'warn'}>
                {diagnostics.passed
                  ? isEn
                    ? `Target Reached (+${diagnostics.deltaFromPassing}%)`
                    : `达到目标掌握线 (+${diagnostics.deltaFromPassing}%)`
                  : isEn
                    ? `${Math.abs(diagnostics.deltaFromPassing)}% Below Target`
                    : `距及格线差 ${Math.abs(diagnostics.deltaFromPassing)}%`}
              </Badge>
              {diagnostics.deltaFromHistoryPct !== null && (
                <Badge variant={diagnostics.deltaFromHistoryPct >= 0 ? 'ok' : 'core'}>
                  {diagnostics.deltaFromHistoryPct >= 0 ? (
                    <TrendingUp className="h-3 w-3" strokeWidth={1.75} />
                  ) : (
                    <TrendingDown className="h-3 w-3" strokeWidth={1.75} />
                  )}
                  <span>
                    {diagnostics.deltaFromHistoryPct >= 0 ? '+' : ''}
                    {diagnostics.deltaFromHistoryPct}%{' '}
                    {diagnostics.historyCompareBasis === 'same_exam'
                      ? isEn
                        ? 'vs last attempt'
                        : '较上次同卷'
                      : isEn
                        ? 'vs 3-exam avg'
                        : '较近3次均值'}
                  </span>
                </Badge>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
              {isEn ? `${title} · 8D Diagnostic Report` : `${title} · 8 维考情诊断战报`}
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed text-muted-foreground">
              {isEn ? diagnostics.strategyOneLinerEn : diagnostics.strategyOneLinerZh}
            </p>

            {/* Honor Badges */}
            {diagnostics.badges.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {diagnostics.badges.map((b) => (
                  <span
                    key={b.id}
                    title={isEn ? b.detailEn : b.detailZh}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                      b.tone === 'ok'
                        ? 'border-sem-ok/40 bg-sem-ok-soft/45 text-sem-ok'
                        : b.tone === 'warn'
                          ? 'border-sem-warn/40 bg-sem-warn-soft/45 text-sem-warn'
                          : 'border-primary/40 bg-primary-soft/45 text-primary',
                    )}
                  >
                    <Award className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                    <span>{isEn ? b.labelEn : b.labelZh}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="text-right tabular-nums">
            <div className="text-4xl font-bold tracking-tight text-primary">
              {diagnostics.scorePct}%
            </div>
            <div className="mt-0.5 text-sm font-medium text-foreground">
              {diagnostics.earnedMarks}{' '}
              <span className="text-xs font-normal text-muted-foreground">
                / {diagnostics.totalMarks} {isEn ? 'pts' : '分'}
              </span>
            </div>
            <div className="mt-1 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>
                {formatTimer(elapsedSec)} · {diagnostics.avgSecPerQuestion}s/Q
              </span>
            </div>
          </div>
        </div>

        {/* 4-Cell Bento KPI Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-border bg-surface-subtle/40 p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              {isEn ? 'Item Accuracy' : '题目正确率'}
            </div>
            <div className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
              {diagnostics.accuracyPct}%
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
              {diagnostics.correctCount} / {diagnostics.questionCount}{' '}
              {isEn ? 'correct' : '题正确'}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface-subtle/40 p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              {isEn ? 'Pacing Deviation' : '节奏耗时偏差'}
            </div>
            <div
              className={cn(
                'mt-1 text-2xl font-semibold tabular-nums',
                diagnostics.pacing.timeSinks.length > 0 ? 'text-sem-warn' : 'text-foreground',
              )}
            >
              {diagnostics.pacing.paceDeviationPct >= 0 ? '+' : ''}
              {diagnostics.pacing.paceDeviationPct}%
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
              {isEn
                ? `${diagnostics.pacing.timeSinks.length} time-sink(s)`
                : `时间沉没黑洞 ${diagnostics.pacing.timeSinks.length} 题`}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface-subtle/40 p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              {isEn ? 'High-Risk Blindspots' : '确定却答错（高危）'}
            </div>
            <div
              className={cn(
                'mt-1 text-2xl font-semibold tabular-nums',
                diagnostics.confidenceCalibration.highRiskBlindspots.length > 0
                  ? 'text-sem-core'
                  : 'text-sem-ok',
              )}
            >
              {diagnostics.confidenceCalibration.highRiskBlindspots.length}
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
              {isEn
                ? `Lucky guesses: ${diagnostics.confidenceCalibration.luckyGuesses.length}`
                : `蒙对伪掌握：${diagnostics.confidenceCalibration.luckyGuesses.length} 题`}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-surface-subtle/40 p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">
              {isEn ? 'Answer-Change Net' : '换答案净收益'}
            </div>
            <div
              className={cn(
                'mt-1 text-2xl font-semibold tabular-nums',
                diagnostics.answerChangeAudit.netGainQuestions > 0
                  ? 'text-sem-ok'
                  : diagnostics.answerChangeAudit.netGainQuestions < 0
                    ? 'text-sem-core'
                    : 'text-foreground',
              )}
            >
              {diagnostics.answerChangeAudit.netGainQuestions >= 0 ? '+' : ''}
              {diagnostics.answerChangeAudit.netGainQuestions}
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
              {isEn
                ? `${diagnostics.answerChangeAudit.wrongToRight} saved · ${diagnostics.answerChangeAudit.rightToWrong} lost`
                : `救回 ${diagnostics.answerChangeAudit.wrongToRight} · 改错 ${diagnostics.answerChangeAudit.rightToWrong}`}
            </div>
          </div>
        </div>

        {/* Action Strip (Strict Single Primary CTA) */}
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <Button variant="default" onClick={onReviewAll}>
            {isEn ? 'Review All Explanations' : '逐题复盘全部解析'}
          </Button>
          <Button
            variant="outline"
            data-testid="exam-report-share-studio-btn"
            onClick={() => setShareOpen(true)}
          >
            <Share2 className="h-4 w-4" strokeWidth={1.75} />
            {isEn ? 'Share & Export Studio' : '战报分享与导出工坊'}
          </Button>
          <Button
            variant="outline"
            data-testid="exam-report-ai-coach-btn"
            onClick={() => void handleLaunchExamCoach()}
          >
            {aiProfileReady ? (
              <Sparkles className="h-4 w-4 text-primary" strokeWidth={1.75} />
            ) : copiedCoachPrompt ? (
              <Check className="h-4 w-4 text-sem-ok" strokeWidth={1.75} />
            ) : (
              <Copy className="h-4 w-4" strokeWidth={1.75} />
            )}
            {aiProfileReady
              ? isEn
                ? 'AI Study Plan (exam_coach)'
                : '让 AI 转为专属学习规划'
              : copiedCoachPrompt
                ? isEn
                  ? 'Copied Planning Prompt!'
                  : '已复制规划提示词'
                : isEn
                  ? 'Copy Prompt for ChatGPT / DeepSeek'
                  : '一键复制规划词给 ChatGPT / DeepSeek'}
          </Button>
          {diagnostics.wrongOrWeakQuestions.length > 0 && (
            <Button
              variant="outline"
              onClick={() => onRetryWrong(diagnostics.wrongOrWeakQuestions)}
            >
              <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
              {isEn
                ? `Retry Missed & Guesses (${diagnostics.wrongOrWeakQuestions.length})`
                : `重刷错题与蒙对题 (${diagnostics.wrongOrWeakQuestions.length})`}
            </Button>
          )}
        </div>
      </section>

      {/* ==================== SCREEN 2: 2-COLUMN 8D VISUAL DIAGNOSTICS ==================== */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* LEFT COLUMN: M2 Difficulty Ladder + M3 AssessmentType Bento Grid */}
        <div className="space-y-5">
          {/* M2: 1-10 Difficulty Ladder & Cliff Detector */}
          <section
            data-testid="exam-report-difficulty-ladder"
            className="rounded-2xl border border-border bg-surface p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-sm font-semibold">
                <Gauge className="h-4 w-4 text-primary" strokeWidth={1.75} />
                <span>
                  {isEn ? '1–10 Difficulty Ladder & Avg Pace' : '1–10 难度阶梯正确率与题均耗时'}
                </span>
              </div>
              <span className="text-[11px] text-muted-foreground">
                {isEn ? 'GRE Difficulty Bands' : '对标 GRE 难度分档'}
              </span>
            </div>

            {diagnostics.difficultyCliff && (
              <div className="flex items-start gap-2 rounded-lg border border-sem-core/35 bg-sem-core-soft/30 px-3 py-2 text-xs text-foreground">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-core" strokeWidth={1.75} />
                <span>
                  {isEn
                    ? diagnostics.difficultyCliff.summaryEn
                    : diagnostics.difficultyCliff.summaryZh}
                </span>
              </div>
            )}

            <div className="space-y-3">
              {diagnostics.difficultyBands.map((b) => {
                const barCls =
                  b.accuracyPct >= 75
                    ? 'bg-sem-ok'
                    : b.accuracyPct >= 50
                      ? 'bg-sem-warn'
                      : 'bg-sem-core';
                return (
                  <div key={b.band} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                      <span className="font-medium text-foreground">
                        <span className="mr-1.5 font-mono text-[11px] text-muted-foreground">
                          {b.rangeLabel}
                        </span>
                        {isEn ? b.labelEn : b.labelZh}
                        <span className="ml-1.5 text-[11px] text-muted-foreground">
                          ({b.correctCount}/{b.questionCount})
                        </span>
                      </span>
                      <span className="font-mono text-[11.5px] text-muted-foreground">
                        <strong className="text-foreground">{b.accuracyPct}%</strong> · {b.avgTimeSec}s/Q
                      </span>
                    </div>
                    <Progress value={b.accuracyPct} indicatorClassName={barCls} />
                  </div>
                );
              })}
            </div>
          </section>

          {/* M3: Cross-Disciplinary AssessmentType Bento Grid */}
          <section
            data-testid="exam-report-assessment-bento"
            className="rounded-2xl border border-border bg-surface p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-sm font-semibold">
                <Layers className="h-4 w-4 text-primary" strokeWidth={1.75} />
                <span>
                  {isEn ? 'Assessment-Type Weakness Bento' : '考察类型薄弱分布（Bento 排行）'}
                </span>
              </div>
              {diagnostics.weakestAssessmentType &&
                diagnostics.prescription.step3WeakTypeQuestionCount > 0 && (
                  <button
                    type="button"
                    onClick={handlePracticeWeakestTypeCrossExam}
                    className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                  >
                    {isEn ? 'Drill Weakest Type →' : '定向补练最弱项 →'}
                  </button>
                )}
            </div>

            {diagnostics.assessmentTypes.length === 0 ? (
              <div className="space-y-2.5">
                <p className="text-xs text-muted-foreground">
                  {isEn
                    ? 'This legacy exam does not carry explicit v4.2 assessmentType tags; showing Bloom cognitive breakdown instead:'
                    : '该旧版试卷尚未标注 v4.2 考察类型标签，以下展示 Bloom 认知能力维度诊断：'}
                </p>
                {diagnostics.cognitiveRows.map((row) => (
                  <div key={row.level} className="space-y-1">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-medium text-foreground">
                        {getCognitiveLabel(row.level, locale)}
                      </span>
                      <span className="font-mono text-muted-foreground">
                        {row.earned}/{row.total} ({row.pct}%)
                      </span>
                    </div>
                    <Progress value={row.pct} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {diagnostics.assessmentTypes.map((item, idx) => {
                  const isWeak = item.accuracyPct < 70 && item.lostMarks > 0;
                  return (
                    <div
                      key={item.type}
                      className={cn(
                        'rounded-xl border p-3 space-y-1.5',
                        isWeak
                          ? 'border-sem-core/40 bg-sem-core-soft/20'
                          : 'border-border bg-surface-subtle/35',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground leading-snug">
                          #{idx + 1} {isEn ? item.labelEn : item.labelZh}
                        </span>
                        <span
                          className={cn(
                            'font-mono text-xs font-bold tabular-nums',
                            item.accuracyPct >= 80
                              ? 'text-sem-ok'
                              : item.accuracyPct >= 55
                                ? 'text-sem-warn'
                                : 'text-sem-core',
                          )}
                        >
                          {item.accuracyPct}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                        <span>
                          {item.questionCount} {isEn ? 'items' : '题'} · {item.earnedMarks}/
                          {item.totalMarks}
                        </span>
                        {item.lostSharePct > 0 && (
                          <span className="text-sem-core">
                            {isEn ? `${item.lostSharePct}% of lost pts` : `占总失分 ${item.lostSharePct}%`}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* RIGHT COLUMN: M4 Pacing Curve + M5 4-Quadrant + M6 Answer-Change + M7 Confidence Matrix */}
        <div className="space-y-5">
          {/* M4: GMAT Pacing & Stamina Curve */}
          <section
            data-testid="exam-report-pacing-curve"
            className="rounded-2xl border border-border bg-surface p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-sm font-semibold">
                <Activity className="h-4 w-4 text-primary" strokeWidth={1.75} />
                <span>
                  {isEn ? 'Pacing & Stamina Curve (Q1 → QN)' : 'GMAT 题序耗时节奏与疲劳曲线'}
                </span>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {isEn
                  ? `Early ${diagnostics.pacing.earlyAccuracyPct}% · Mid ${diagnostics.pacing.midAccuracyPct}% · Late ${diagnostics.pacing.lateAccuracyPct}%`
                  : `前 ${diagnostics.pacing.earlyAccuracyPct}% · 中 ${diagnostics.pacing.midAccuracyPct}% · 尾 ${diagnostics.pacing.lateAccuracyPct}%`}
              </span>
            </div>

            <div className="overflow-x-auto rounded-xl border border-border/70 bg-surface-subtle/35 p-2">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="h-40 w-full min-w-[320px]"
                role="img"
                aria-label={isEn ? 'Question pacing chart' : '题序耗时节奏曲线图'}
              >
                {/* Reference dashed budget polyline */}
                <polyline
                  fill="none"
                  stroke="var(--muted-foreground)"
                  strokeWidth="1.25"
                  strokeDasharray="4 4"
                  opacity="0.65"
                  points={pacingPts
                    .map((p, i) => {
                      const x = padX + (pacingPts.length <= 1 ? plotW / 2 : (i / (pacingPts.length - 1)) * plotW);
                      const y = padY + plotH - Math.min(1, p.estimatedSec / maxPaceSec) * plotH;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
                {/* Actual time polyline */}
                <polyline
                  fill="none"
                  stroke="var(--primary)"
                  strokeWidth="2"
                  points={pacingPts
                    .map((p, i) => {
                      const x = padX + (pacingPts.length <= 1 ? plotW / 2 : (i / (pacingPts.length - 1)) * plotW);
                      const y = padY + plotH - Math.min(1, p.actualSec / maxPaceSec) * plotH;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
                {/* Colored dots: green=correct, red=wrong, orange ring=>1.5x over budget */}
                {pacingPts.map((p, i) => {
                  const x = padX + (pacingPts.length <= 1 ? plotW / 2 : (i / (pacingPts.length - 1)) * plotW);
                  const y = padY + plotH - Math.min(1, p.actualSec / maxPaceSec) * plotH;
                  return (
                    <g key={p.questionId}>
                      <circle
                        cx={x}
                        cy={y}
                        r={p.isOverBudget ? 5.5 : 4}
                        fill={p.isCorrect ? 'var(--sem-ok)' : 'var(--sem-core)'}
                        stroke={p.isOverBudget ? 'var(--sem-warn)' : 'var(--surface)'}
                        strokeWidth={p.isOverBudget ? 2.2 : 1.2}
                      >
                        <title>
                          {`Q${i + 1}: ${p.actualSec}s / est ${p.estimatedSec}s (${p.isCorrect ? 'OK' : 'Miss'})`}
                        </title>
                      </circle>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-sem-ok" />
                  {isEn ? 'Correct' : '答对'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-sem-core" />
                  {isEn ? 'Missed' : '答错'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full border-2 border-sem-warn" />
                  {isEn ? '>1.5× Budget' : '超时 >1.5×'}
                </span>
              </div>
              {diagnostics.pacing.endCollapseDetected && (
                <span className="font-medium text-sem-core">
                  {isEn ? 'End-of-section stamina drop detected' : '检测到后半程体能/时间崩盘'}
                </span>
              )}
            </div>
          </section>

          {/* M5: Speed x Accuracy 4 Quadrants */}
          <section
            data-testid="exam-report-speed-quadrants"
            className="rounded-2xl border border-border bg-surface p-5 space-y-3"
          >
            <div className="text-sm font-semibold">
              {isEn ? 'Speed × Accuracy 4-Quadrant Diagnosis' : '速度 × 准确度四象限诊断'}
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-sem-ok/35 bg-sem-ok-soft/25 p-3">
                <div className="font-semibold text-sem-ok">
                  {isEn ? 'Fast & Right (Mastered)' : '① 快而准（已稳固）'}
                </div>
                <div className="mt-1 text-xl font-bold tabular-nums text-foreground">
                  {diagnostics.quadrants.counts.fast_right}
                </div>
              </div>
              <div className="rounded-xl border border-primary/35 bg-primary-soft/25 p-3">
                <div className="font-semibold text-primary">
                  {isEn ? 'Slow & Right (Build Speed)' : '② 慢而准（需提熟练度）'}
                </div>
                <div className="mt-1 text-xl font-bold tabular-nums text-foreground">
                  {diagnostics.quadrants.counts.slow_right}
                </div>
              </div>
              <div className="rounded-xl border border-sem-warn/40 bg-sem-warn-soft/25 p-3">
                <div className="font-semibold text-sem-warn">
                  {isEn ? 'Fast & Wrong (Quick Win!)' : '③ 快而错（审题/盲区，最易提分）'}
                </div>
                <div className="mt-1 text-xl font-bold tabular-nums text-foreground">
                  {diagnostics.quadrants.counts.fast_wrong}
                </div>
              </div>
              <div className="rounded-xl border border-sem-core/40 bg-sem-core-soft/25 p-3">
                <div className="font-semibold text-sem-core">
                  {isEn ? 'Slow & Wrong (Core Blocker)' : '④ 慢而错（核心卡点，需回炉）'}
                </div>
                <div className="mt-1 text-xl font-bold tabular-nums text-foreground">
                  {diagnostics.quadrants.counts.slow_wrong}
                </div>
              </div>
            </div>
          </section>

          {/* M6 Answer-Change Audit + M7 Confidence Calibration Matrix */}
          <section
            data-testid="exam-report-metacognition"
            className="rounded-2xl border border-border bg-surface p-5 space-y-4"
          >
            {/* M6 */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-sm font-semibold">
                <span>{isEn ? 'Answer-Change Audit (GMAT Review)' : '换答案审计（复核收益分析）'}</span>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {isEn
                    ? `${diagnostics.answerChangeAudit.totalChanges} edits`
                    : `共改 ${diagnostics.answerChangeAudit.totalChanges} 次`}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
                <div className="rounded-lg border border-sem-ok/35 bg-sem-ok-soft/20 py-1.5">
                  <div className="text-[10.5px] text-muted-foreground">
                    {isEn ? 'Wrong → Right' : '错改对 (+救回)'}
                  </div>
                  <div className="font-bold text-sem-ok">
                    +{diagnostics.answerChangeAudit.wrongToRight}
                  </div>
                </div>
                <div className="rounded-lg border border-sem-core/35 bg-sem-core-soft/20 py-1.5">
                  <div className="text-[10.5px] text-muted-foreground">
                    {isEn ? 'Right → Wrong' : '对改错 (-自我怀疑)'}
                  </div>
                  <div className="font-bold text-sem-core">
                    -{diagnostics.answerChangeAudit.rightToWrong}
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-surface-subtle/50 py-1.5">
                  <div className="text-[10.5px] text-muted-foreground">
                    {isEn ? 'Wrong → Wrong' : '错改错 (空白)'}
                  </div>
                  <div className="font-bold text-foreground">
                    {diagnostics.answerChangeAudit.wrongToWrong}
                  </div>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {isEn
                  ? diagnostics.answerChangeAudit.verdictEn
                  : diagnostics.answerChangeAudit.verdictZh}
              </p>
            </div>

            {/* M7 */}
            <div className="space-y-2 border-t border-border pt-3.5">
              <div className="inline-flex items-center gap-1.5 text-sm font-semibold">
                <ShieldAlert className="h-4 w-4 text-sem-core" strokeWidth={1.75} />
                <span>
                  {isEn ? 'Confidence Calibration Matrix' : '元认知置信度校准矩阵'}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-border text-left text-muted-foreground">
                      <th className="py-1.5 font-medium">{isEn ? 'Confidence' : '作答把握'}</th>
                      <th className="py-1.5 text-center font-medium">{isEn ? 'Correct' : '答对'}</th>
                      <th className="py-1.5 text-center font-medium">{isEn ? 'Missed' : '答错'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-border/60">
                      <td className="py-1.5 font-medium">{isEn ? 'Sure' : '确定 (Sure)'}</td>
                      <td className="py-1.5 text-center font-mono text-sem-ok">
                        {diagnostics.confidenceCalibration.matrix.sure.right}
                      </td>
                      <td
                        className={cn(
                          'py-1.5 text-center font-mono',
                          diagnostics.confidenceCalibration.matrix.sure.wrong > 0
                            ? 'rounded bg-sem-core-soft/50 font-bold text-sem-core'
                            : 'text-muted-foreground',
                        )}
                      >
                        {diagnostics.confidenceCalibration.matrix.sure.wrong}
                        {diagnostics.confidenceCalibration.matrix.sure.wrong > 0 &&
                          (isEn ? ' (Blindspot!)' : '（高危盲区）')}
                      </td>
                    </tr>
                    <tr className="border-b border-border/60">
                      <td className="py-1.5 font-medium">{isEn ? 'Unsure' : '犹豫 (Unsure)'}</td>
                      <td className="py-1.5 text-center font-mono">
                        {diagnostics.confidenceCalibration.matrix.unsure.right}
                      </td>
                      <td className="py-1.5 text-center font-mono text-sem-warn">
                        {diagnostics.confidenceCalibration.matrix.unsure.wrong}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-1.5 font-medium">{isEn ? 'Guess' : '蒙的 (Guess)'}</td>
                      <td
                        className={cn(
                          'py-1.5 text-center font-mono',
                          diagnostics.confidenceCalibration.matrix.guess.right > 0
                            ? 'rounded bg-sem-warn-soft/50 font-bold text-sem-warn'
                            : 'text-muted-foreground',
                        )}
                      >
                        {diagnostics.confidenceCalibration.matrix.guess.right}
                        {diagnostics.confidenceCalibration.matrix.guess.right > 0 &&
                          (isEn ? ' (Lucky!)' : '（伪掌握）')}
                      </td>
                      <td className="py-1.5 text-center font-mono text-muted-foreground">
                        {diagnostics.confidenceCalibration.matrix.guess.wrong}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {isEn
                  ? diagnostics.confidenceCalibration.calibrationNoteEn
                  : diagnostics.confidenceCalibration.calibrationNoteZh}
              </p>
            </div>
          </section>
        </div>
      </div>

      {/* ==================== SCREEN 3: ZERO-AI 3-STEP PRESCRIPTION + M8 4D MATRIX ==================== */}
      <section
        data-testid="exam-report-zero-ai-prescription"
        className="rounded-2xl border border-primary/35 bg-primary-soft/15 p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
              <Flame className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>
                {isEn
                  ? 'Zero-AI Deterministic 3-Step Remediation Loop'
                  : '免 AI 程序自带 3 步确定性补救处方（错题 ↔ 知识点 ↔ 闪卡 ↔ 掌握度）'}
              </span>
            </div>
            <h3 className="mt-1 text-base font-semibold text-foreground">
              {isEn ? 'Execute Right Now Without Needing Any API Key' : '无需配置任何大模型密钥，立即按序落地提分闭环'}
            </h3>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Step 1: Opt-In Mastery Sync + Flashcard Boost */}
          <div className="rounded-xl border border-border bg-surface p-4 flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                  1
                </span>
                <span>{isEn ? 'Sync Mastery & Boost Flashcards' : '第 1 步 · 一键同步掌握度与闪卡加频'}</span>
              </div>
              {diagnostics.prescription.step1ConceptIds.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {isEn
                    ? 'No weak concepts detected this attempt — great mastery!'
                    : '本场无明显薄弱知识点，继续保持常规 FSRS 节奏即可。'}
                </p>
              ) : (
                <>
                  <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                    {isEn
                      ? 'Confirm which missed concepts to mark weak (Lv.2) and boost linked flashcards (+2):'
                      : '勾选确认需联动处理的薄弱知识点（绝不未经确认自动篡改数据）：'}
                  </p>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                    {diagnostics.conceptMatrix
                      .filter((c) => diagnostics.prescription.step1ConceptIds.includes(c.conceptId))
                      .map((row) => (
                        <FilterCheckbox
                          key={row.conceptId}
                          size="xs"
                          checked={selectedStep1Ids.includes(row.conceptId)}
                          onChange={(checked) =>
                            setSelectedStep1Ids((prev) =>
                              checked
                                ? [...prev, row.conceptId]
                                : prev.filter((id) => id !== row.conceptId),
                            )
                          }
                          label={isEn ? row.titleEn : row.titleZh}
                          count={row.linkedCardCount > 0 ? row.linkedCardCount : undefined}
                        />
                      ))}
                  </div>
                  <FilterCheckbox
                    size="xs"
                    checked={dropMasteryOnApply}
                    onChange={setDropMasteryOnApply}
                    label={
                      isEn
                        ? 'Also set mastery to Lv.2 (Weak)'
                        : '同时下调勾选知识点掌握度至 2 分·较弱'
                    }
                  />
                </>
              )}
            </div>

            {diagnostics.prescription.step1ConceptIds.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-border/70">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="w-full"
                  disabled={selectedStep1Ids.length === 0 || step1Applied}
                  data-testid="prescription-step1-apply-btn"
                  onClick={() => void handleApplyStep1Remediation()}
                >
                  {step1Applied ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-sem-ok" strokeWidth={1.75} />
                      {isEn ? 'Synced & Boosted' : '已完成掌握度与闪卡同步'}
                    </>
                  ) : (
                    <>
                      <Zap className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
                      {isEn
                        ? `Confirm Sync (${selectedStep1Ids.length} concepts)`
                        : `确认同步掌握度与加频 (${selectedStep1Ids.length} 项)`}
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="soft"
                  className="w-full"
                  data-testid="prescription-step1-flashcards-btn"
                  onClick={handleJumpWeakFlashcards}
                >
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn
                    ? `Drill Weak Flashcards (${diagnostics.prescription.step1CardCount} cards · ~${diagnostics.prescription.step1EstimatedMin}m)`
                    : `立即开始薄弱闪卡强化 (${diagnostics.prescription.step1CardCount} 张 · 约 ${diagnostics.prescription.step1EstimatedMin} 分钟)`}
                </Button>
              </div>
            )}
          </div>

          {/* Step 2: Top 3 Highest-ROI Knowledge Gaps */}
          <div className="rounded-xl border border-border bg-surface p-4 flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                  2
                </span>
                <span>{isEn ? 'Patch Top 3 Highest-ROI Gaps' : '第 2 步 · 补齐 Top 3 最高性价比缺口'}</span>
              </div>
              {diagnostics.prescription.step2TopConcepts.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {isEn ? 'All tested concepts passed cleanly.' : '本场全部知识点均已过关。'}
                </p>
              ) : (
                <div className="space-y-2">
                  {diagnostics.prescription.step2TopConcepts.map((row) => {
                    const done = Boolean(reviewedConceptIds[row.conceptId]);
                    return (
                      <div
                        key={row.conceptId}
                        className={cn(
                          'rounded-lg border p-2.5 text-xs space-y-1',
                          done
                            ? 'border-sem-ok/40 bg-sem-ok-soft/20'
                            : 'border-border bg-surface-subtle/40',
                        )}
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => openConceptDrawer(row.conceptId)}
                            className="inline-flex items-center gap-1 text-left font-medium text-foreground hover:text-primary cursor-pointer"
                          >
                            <BookOpen className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                            <span>{isEn ? row.titleEn : row.titleZh}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReviewedConceptIds((prev) => ({
                                ...prev,
                                [row.conceptId]: !prev[row.conceptId],
                              }))
                            }
                            className={cn(
                              'shrink-0 rounded border px-1.5 py-0.5 text-[10px] cursor-pointer',
                              done
                                ? 'border-sem-ok text-sem-ok font-medium'
                                : 'border-border text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {done ? (isEn ? 'Reviewed' : '已复盘') : isEn ? 'Mark Done' : '标已复盘'}
                          </button>
                        </div>
                        {row.sampleMistake && (
                          <div className="text-[11px] text-muted-foreground tabular-nums">
                            {isEn
                              ? `Missed Q${row.sampleMistake.questionIndex + 1}${row.sampleMistake.selectedKeys?.length ? ` (chose ${row.sampleMistake.selectedKeys.join(',')})` : ''} · ${row.sampleMistake.timeSpentSec}s`
                              : `栽在 Q${row.sampleMistake.questionIndex + 1}${row.sampleMistake.selectedKeys?.length ? `（当时选 ${row.sampleMistake.selectedKeys.join(',')}）` : ''} · 耗时 ${row.sampleMistake.timeSpentSec}s`}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {isEn
                ? 'Click any item to open the concept card & comparison matrix in the non-blocking drawer.'
                : '点击任意缺口即可在右侧抽屉直接滑出原知识卡与辨析矩阵，读完原地打卡。'}
            </p>
          </div>

          {/* Step 3: Targeted Local Re-Practice */}
          <div className="rounded-xl border border-border bg-surface p-4 flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                  3
                </span>
                <span>{isEn ? 'Targeted Local Re-Practice' : '第 3 步 · 针对薄弱类型本地再练'}</span>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {diagnostics.weakestAssessmentType
                  ? isEn
                    ? `Weakest assessment type: "${diagnostics.weakestAssessmentType.labelEn}" (${diagnostics.weakestAssessmentType.accuracyPct}%). Drill your misses or pull matching items across all course exams.`
                    : `本场最薄弱考察类型：「${diagnostics.weakestAssessmentType.labelZh}」（得分率 ${diagnostics.weakestAssessmentType.accuracyPct}%），建议立刻定向再练巩固解题节奏。`
                  : isEn
                    ? 'Retry missed & guessed items immediately to lock in correct discrimination.'
                    : '趁热打铁重刷本场错题与蒙对题，彻底固化正确辨析路径。'}
              </p>
            </div>
            <div className="space-y-1.5 pt-2 border-t border-border/70">
              {diagnostics.wrongOrWeakQuestions.length > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="w-full"
                  onClick={() => onRetryWrong(diagnostics.wrongOrWeakQuestions)}
                >
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn
                    ? `Retry Missed & Guesses (${diagnostics.wrongOrWeakQuestions.length})`
                    : `重刷本场错题与蒙对题 (${diagnostics.wrongOrWeakQuestions.length} 题)`}
                </Button>
              )}
              {diagnostics.weakestAssessmentType &&
                diagnostics.prescription.step3WeakTypeQuestionCount > 0 && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="w-full"
                    data-testid="prescription-step3-weak-type-btn"
                    onClick={handlePracticeWeakestTypeCrossExam}
                  >
                    <Target className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                    {isEn
                      ? `Cross-Exam "${diagnostics.weakestAssessmentType.shortEn}" (${diagnostics.prescription.step3WeakTypeQuestionCount}Q)`
                      : `跨卷抽取「${diagnostics.weakestAssessmentType.shortZh}」(${diagnostics.prescription.step3WeakTypeQuestionCount} 题)`}
                  </Button>
                )}
            </div>
          </div>
        </div>
      </section>

      {/* ==================== M8: 4D CONCEPT-ERROR-FLASHCARD-MASTERY MATRIX ==================== */}
      <section
        data-testid="exam-report-concept-4d-table"
        className="rounded-2xl border border-border bg-surface p-5 space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 text-sm font-semibold">
            <Target className="h-4 w-4 text-primary" strokeWidth={1.75} />
            <span>
              {isEn
                ? '4D Concept × Mistake × Flashcard × Mastery Table'
                : '知识点—错题—闪卡—掌握度四维穿透表'}
            </span>
          </div>
          <span className="text-[11px] text-muted-foreground">
            {isEn ? 'Sorted by Remediation Priority' : '按补救优先级从高到低排序'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border text-left text-muted-foreground">
                <th className="py-2 pr-3 font-medium">{isEn ? 'Concept' : '知识点'}</th>
                <th className="py-2 px-2 text-center font-medium">{isEn ? 'Score' : '本场得分'}</th>
                <th className="py-2 px-2 text-center font-medium">{isEn ? 'Mastery' : '当前掌握度'}</th>
                <th className="py-2 px-2 text-center font-medium">{isEn ? 'FSRS Cards' : '关联闪卡'}</th>
                <th className="py-2 px-2 text-center font-medium">{isEn ? 'Priority' : '补救权重'}</th>
                <th className="py-2 pl-2 text-right font-medium">{isEn ? 'Action' : '一键操作'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {diagnostics.conceptMatrix.map((row) => {
                const concept = activeCourse.concepts[row.conceptId]?.concept;
                const label = concept
                  ? pickText({ en: concept.titleEn, zh: concept.titleZh }, row.conceptId)
                  : row.conceptId;
                return (
                  <tr key={row.conceptId} className="hover:bg-surface-subtle/35">
                    <td className="py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => openConceptDrawer(row.conceptId)}
                        className="inline-flex items-center gap-1.5 text-left font-medium text-foreground hover:text-primary cursor-pointer"
                      >
                        <BookOpen className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                        <span>{label}</span>
                      </button>
                      {(row.highRiskCount > 0 || row.luckyGuessCount > 0) && (
                        <div className="mt-0.5 flex flex-wrap gap-1.5 text-[10.5px]">
                          {row.highRiskCount > 0 && (
                            <span className="text-sem-core font-medium">
                              {isEn ? `${row.highRiskCount} blindspot` : `${row.highRiskCount} 高危盲区`}
                            </span>
                          )}
                          {row.luckyGuessCount > 0 && (
                            <span className="text-sem-warn font-medium">
                              {isEn ? `${row.luckyGuessCount} lucky guess` : `${row.luckyGuessCount} 蒙对`}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono tabular-nums">
                      <span
                        className={cn(
                          'font-semibold',
                          row.scorePct >= 80
                            ? 'text-sem-ok'
                            : row.scorePct >= 50
                              ? 'text-sem-warn'
                              : 'text-sem-core',
                        )}
                      >
                        {row.scorePct}%
                      </span>
                      <div className="text-[10.5px] text-muted-foreground">
                        {row.earnedMarks}/{row.totalMarks}
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono tabular-nums">
                      {row.masteryScore > 0 ? `${row.masteryScore}/5` : '—'}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono tabular-nums text-muted-foreground">
                      {row.linkedCardCount}{' '}
                      {row.dueCardCount > 0 && (
                        <span className="text-sem-warn">({row.dueCardCount} {isEn ? 'due' : '到期'})</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono tabular-nums">
                      {row.remediationPriority > 0 ? (
                        <Badge variant={row.remediationPriority >= 3 ? 'core' : 'warn'}>
                          {row.remediationPriority}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">0</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => openConceptDrawer(row.conceptId)}
                        >
                          {isEn ? 'Card' : '看卡'}
                        </Button>
                        {row.linkedCardCount > 0 && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() =>
                              navigate({
                                view: 'flashcards',
                                conceptIds: [row.conceptId],
                                scopeLabel: label,
                                initialScope: 'cram',
                                initialCramFilter: { conceptIds: [row.conceptId], rescheduleLongTerm: true },
                              })
                            }
                          >
                            {isEn ? 'Drill' : '刷卡'}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <ExamShareStudioDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        report={diagnostics}
        course={activeCourse}
        onToast={showToast}
      />
    </div>
  );
}
