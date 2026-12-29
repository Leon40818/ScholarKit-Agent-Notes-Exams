import { useMemo } from 'react';
import {
  Award,
  BookOpen,
  Clock,
  Download,
  RotateCcw,
  Sparkles,
  Target,
} from 'lucide-react';
import type { CognitiveLevel, CompiledQuestion } from '@schema/index';
import type { QuestionResponse } from '@/engine/db';
import { useStudy } from '@/engine/study-context';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { formatTimer } from '@/lib/utils';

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
  title,
  questions,
  responses,
  elapsedSec,
  passingPercent,
  onReviewAll,
  onRetryWrong,
}: {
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
    wrongItems,
    openConceptDrawer,
    openAiTutor,
    openExportCenter,
    navigate,
  } = useStudy();
  const { locale, pickText } = useI18n();

  const stats = useMemo(() => {
    const totalMarks = questions.reduce((s, q) => s + q.marks, 0);
    const earnedMarks = questions.reduce(
      (s, q) => s + (responses[q.id]?.earnedMarks ?? 0),
      0,
    );
    const pct = totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 100) : 0;

    const byConcept = new Map<string, { earned: number; total: number }>();
    const byCog = new Map<CognitiveLevel, { earned: number; total: number }>();
    const wrongOrWeak: CompiledQuestion[] = [];

    for (const q of questions) {
      const r = responses[q.id];
      const earned = r?.earnedMarks ?? 0;
      if (!r?.isCorrect || r?.confidence === 'guess' || r?.flagged) {
        wrongOrWeak.push(q);
      }

      for (const cid of q.conceptIds) {
        const cur = byConcept.get(cid) ?? { earned: 0, total: 0 };
        cur.earned += earned;
        cur.total += q.marks;
        byConcept.set(cid, cur);
      }

      const cog = byCog.get(q.cognitiveLevel) ?? { earned: 0, total: 0 };
      cog.earned += earned;
      cog.total += q.marks;
      byCog.set(q.cognitiveLevel, cog);
    }

    const avgSec = questions.length > 0 ? Math.round(elapsedSec / questions.length) : 0;
    const slowest = questions
      .map((q, idx) => ({
        idx,
        id: q.id,
        sec: responses[q.id]?.timeSpentSec ?? 0,
        budget: q.estimatedSec,
      }))
      .sort((a, b) => b.sec - a.sec)[0];

    return {
      totalMarks,
      earnedMarks,
      pct,
      avgSec,
      slowest: slowest && slowest.sec > 0 ? slowest : null,
      passed: pct >= passingPercent,
      wrongOrWeak,
      conceptRows: Array.from(byConcept.entries())
        .map(([cid, v]) => ({
          cid,
          pct: v.total > 0 ? Math.round((v.earned / v.total) * 100) : 0,
          ...v,
        }))
        .sort((a, b) => a.pct - b.pct),
      cogRows: Array.from(byCog.entries()).map(([level, v]) => ({
        level,
        pct: v.total > 0 ? Math.round((v.earned / v.total) * 100) : 0,
        ...v,
      })),
    };
  }, [questions, responses, passingPercent, elapsedSec]);

  const drillPayload = useMemo(() => {
    const currentExamId = route.view === 'exam' ? route.examId : undefined;
    const wrongItemIds: string[] = [];
    const seenWrongIds = new Set<string>();
    const conceptIdSet = new Set<string>();

    for (const q of stats.wrongOrWeak) {
      for (const cid of q.conceptIds) conceptIdSet.add(cid);

      const matchedRecord =
        wrongItems.find(
          (w) =>
            w.questionId === q.id &&
            (!currentExamId || w.examId === currentExamId),
        ) ?? wrongItems.find((w) => w.questionId === q.id);

      let resolvedId = matchedRecord?.id;
      if (!resolvedId) {
        const ownerExamId =
          currentExamId ??
          activeCourse.exams.find((e) => e.questions.some((eq) => eq.id === q.id))?.id;
        if (ownerExamId) {
          resolvedId = `${activeCourse.meta.id}:${ownerExamId}:${q.id}`;
        }
      }
      if (resolvedId && !seenWrongIds.has(resolvedId)) {
        seenWrongIds.add(resolvedId);
        wrongItemIds.push(resolvedId);
      }
    }

    return {
      wrongItemIds,
      conceptIds: Array.from(conceptIdSet),
    };
  }, [stats.wrongOrWeak, wrongItems, route, activeCourse.meta.id, activeCourse.exams]);

  const handleLaunchAiDrill = () => {
    if (stats.wrongOrWeak.length === 0) return;
    openAiTutor({
      wrongItemIds: drillPayload.wrongItemIds,
      conceptIds: drillPayload.conceptIds,
      promptModeId: 'drill_from_errors',
      sourceLabel: locale === 'en' ? 'Wrong-Item Variant Drill' : '错题变式补题',
      promptPreset:
        locale === 'en'
          ? 'Based on my missed items and weak concepts from this exam, generate 5 high-quality variant practice questions (without copying original stems verbatim). Present the questions first, then include item-by-item explanations and common traps at the end.'
          : '请基于我当前的错题记录与薄弱知识点，为我针对性补充 5 道高质量变式练习题（不照搬原题干，先出题再在文末附逐项解析与易错点对照）。',
      autoSubmit: true,
    });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 py-6 px-4">
      {/* Top Score Banner */}
      <div className="rounded-xl border border-border bg-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <Badge variant={stats.passed ? 'ok' : 'warn'}>
              {stats.passed
                ? locale === 'en'
                  ? 'Target mastery reached'
                  : '达到目标掌握线'
                : locale === 'en'
                  ? 'Review weak concepts first'
                  : '建议优先回看薄弱知识点'}
            </Badge>
            <h2 className="mt-2 text-xl font-semibold tracking-tight">
              {locale === 'en' ? `${title} · Diagnostic Report` : `${title} · 考情诊断报告`}
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {locale === 'en'
                ? 'Missed items and guesses have been automatically logged to Error Notebook and your FSRS queue.'
                : '答错与标记「蒙的」的题目已自动入库错题本与 FSRS 间隔复习队列。'}
            </p>
          </div>
          <div className="text-right tabular-nums">
            <div className="text-3xl font-bold text-primary">
              {stats.earnedMarks}{' '}
              <span className="text-base font-normal text-muted-foreground">
                {locale === 'en' ? `/ ${stats.totalMarks} pts` : `/ ${stats.totalMarks} 分`}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-end gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Award className="h-3.5 w-3.5" strokeWidth={1.75} />
                {locale === 'en' ? `Score ${stats.pct}%` : `得分率 ${stats.pct}%`}
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
                {locale === 'en'
                  ? `Elapsed ${formatTimer(elapsedSec)} (avg ${stats.avgSec}s/Q)`
                  : `用时 ${formatTimer(elapsedSec)}（均 ${stats.avgSec}s/题）`}
              </span>
            </div>
            {stats.slowest && (
              <div className="mt-1 text-[11px] text-muted-foreground">
                {locale === 'en'
                  ? `Slowest: Q${stats.slowest.idx + 1} (${stats.slowest.sec}s / est. ${stats.slowest.budget}s)`
                  : `最耗时题：Q${stats.slowest.idx + 1}（${stats.slowest.sec}s / 建议 ${stats.slowest.budget}s）`}
              </div>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-border pt-4">
          <Button variant="default" onClick={onReviewAll}>
            {locale === 'en' ? 'Review All Explanations' : '逐题复盘全部解析'}
          </Button>
          {stats.wrongOrWeak.length > 0 && (
            <>
              <Button
                variant="outline"
                onClick={() => onRetryWrong(stats.wrongOrWeak)}
              >
                <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
                {locale === 'en'
                  ? `Retry Missed & Flagged (${stats.wrongOrWeak.length})`
                  : `仅重刷错题与存疑题 (${stats.wrongOrWeak.length})`}
              </Button>
              <Button
                variant="outline"
                data-testid="exam-report-ai-drill-btn"
                onClick={handleLaunchAiDrill}
              >
                <Sparkles className="h-4 w-4" strokeWidth={1.75} />
                {locale === 'en' ? 'AI Variant Drill' : 'AI 基于错题补充出题'}
              </Button>
            </>
          )}
          <Button
            variant="outline"
            data-testid="exam-report-export-ai-btn"
            onClick={() => openExportCenter('ai_pack')}
          >
            <Download className="h-4 w-4" strokeWidth={1.75} />
            {locale === 'en' ? 'Export for External AI' : '导出错题给外部 AI'}
          </Button>
          <Button
            variant="outline"
            onClick={() => navigate({ view: 'flashcards' })}
          >
            <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            {locale === 'en' ? 'FSRS Flashcards' : '前往 FSRS 抽认卡巩固'}
          </Button>
        </div>
      </div>

      {/* Diagnostic Breakdown Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {/* Concept Breakdown */}
        <section className="rounded-xl border border-border bg-surface p-5 space-y-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Target className="h-4 w-4 text-primary" strokeWidth={1.75} />
            {locale === 'en'
              ? 'Weakest Concepts First (Click to Inspect)'
              : '知识点薄弱排序（点击直接抽屉复习）'}
          </div>
          <div className="space-y-3">
            {stats.conceptRows.map((row) => {
              const concept = activeCourse.concepts[row.cid]?.concept;
              const conceptLabel = concept
                ? pickText({ en: concept.titleEn, zh: concept.titleZh }, row.cid)
                : row.cid;
              const barColor =
                row.pct >= 80 ? 'bg-sem-ok' : row.pct >= 50 ? 'bg-sem-warn' : 'bg-sem-core';
              return (
                <div key={row.cid} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => openConceptDrawer(row.cid)}
                      className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary cursor-pointer"
                    >
                      <BookOpen className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                      {conceptLabel}
                    </button>
                    <span className="font-mono text-muted-foreground tabular-nums">
                      {row.earned}/{row.total} ({row.pct}%)
                    </span>
                  </div>
                  <Progress value={row.pct} indicatorClassName={barColor} />
                </div>
              );
            })}
          </div>
        </section>

        {/* Cognitive Level Breakdown */}
        <section className="rounded-xl border border-border bg-surface p-5 space-y-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Award className="h-4 w-4 text-primary" strokeWidth={1.75} />
            {locale === 'en' ? 'Cognitive Level Breakdown' : '认知能力维度诊断'}
          </div>
          <div className="space-y-3">
            {stats.cogRows.map((row) => (
              <div key={row.level} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    {getCognitiveLabel(row.level, locale)}
                  </span>
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {row.earned}/{row.total} ({row.pct}%)
                  </span>
                </div>
                <Progress value={row.pct} />
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
