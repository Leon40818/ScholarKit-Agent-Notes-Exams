import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FileQuestion,
  History,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type { CompiledQuestion } from '@schema/index';
import type { QuestionResponse } from '@/engine/db';
import { useStudy, type DrawerQuestionPayload } from '@/engine/study-context';
import { useI18n } from '@/lib/i18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { QuestionCard } from '@/components/exam/QuestionCard';
import { evaluateQuestion } from '@/components/exam/grading';

export interface ResolvedDrawerQuestion {
  question: CompiledQuestion | null;
  examId: string;
  examTitle: string;
  index: number;
  total: number;
  examExistsInCourse: boolean;
}

export function resolveDrawerQuestion(
  course: ReturnType<typeof useStudy>['activeCourse'],
  payload: DrawerQuestionPayload,
): ResolvedDrawerQuestion {
  const matchedExam = course.exams.find((e) => e.id === payload.examId);
  if (matchedExam) {
    const idx = matchedExam.questions.findIndex((q) => q.id === payload.questionId);
    const resolvedQ = payload.question ?? (idx >= 0 ? matchedExam.questions[idx] : null);
    return {
      question: resolvedQ,
      examId: matchedExam.id,
      examTitle: payload.examTitle || matchedExam.title,
      index: idx >= 0 ? idx : 0,
      total: matchedExam.questions.length || 1,
      examExistsInCourse: true,
    };
  }

  for (const ex of course.exams) {
    const idx = ex.questions.findIndex((q) => q.id === payload.questionId);
    if (idx >= 0) {
      return {
        question: payload.question ?? ex.questions[idx],
        examId: ex.id,
        examTitle: payload.examTitle || ex.title,
        index: idx,
        total: ex.questions.length || 1,
        examExistsInCourse: true,
      };
    }
  }

  return {
    question: payload.question ?? null,
    examId: payload.examId,
    examTitle: payload.examTitle || payload.examId,
    index: 0,
    total: 1,
    examExistsInCourse: false,
  };
}

function createEmptyResponse(questionId: string): QuestionResponse {
  return {
    questionId,
    submitted: false,
  };
}

export function DrawerQuestionPreview({ payload }: { payload: DrawerQuestionPayload }) {
  const { activeCourse } = useStudy();
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const resolved = useMemo(
    () => resolveDrawerQuestion(activeCourse, payload),
    [activeCourse, payload],
  );

  const hasAttemptSnapshot = Boolean(payload.response);
  const entryKey = `${payload.examId}:${payload.questionId}:${payload.attemptId ?? ''}:${payload.revealSolution ? '1' : '0'}`;

  const [viewMode, setViewMode] = useState<'review' | 'practice'>(() =>
    hasAttemptSnapshot ? 'review' : 'practice',
  );
  const [revealAnswerDirectly, setRevealAnswerDirectly] = useState<boolean>(() =>
    Boolean(payload.revealSolution && !hasAttemptSnapshot),
  );
  const [localResponse, setLocalResponse] = useState<QuestionResponse>(() =>
    createEmptyResponse(payload.questionId),
  );

  useEffect(() => {
    setViewMode(hasAttemptSnapshot ? 'review' : 'practice');
    setRevealAnswerDirectly(Boolean(payload.revealSolution && !hasAttemptSnapshot));
    setLocalResponse(createEmptyResponse(payload.questionId));
  }, [entryKey, hasAttemptSnapshot, payload.questionId, payload.revealSolution]);

  if (!resolved.question) {
    return (
      <div
        data-testid="drawer-question-missing"
        className="rounded-xl border border-dashed border-border-strong bg-surface-subtle/40 p-6 text-center space-y-2.5"
      >
        <FileQuestion className="mx-auto h-7 w-7 text-muted-foreground" strokeWidth={1.75} />
        <div className="text-sm font-semibold text-foreground">
          {isEn ? 'Question not found in current course' : '当前课程题库中未找到该题目'}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {isEn
            ? `Question ${payload.questionId.toUpperCase()} may have been removed or renamed after this record was created.`
            : `题目 ${payload.questionId.toUpperCase()} 可能已被修订或移出当前课程题库。`}
        </p>
      </div>
    );
  }

  const question = resolved.question;
  const isReviewMode = viewMode === 'review' && Boolean(payload.response);
  const activeResponse = isReviewMode ? payload.response! : localResponse;
  const effectiveFinished = isReviewMode || revealAnswerDirectly;

  const handleUpdateLocalResponse = (patch: Partial<QuestionResponse>) => {
    if (isReviewMode) return;
    setLocalResponse((prev) => ({
      ...prev,
      ...patch,
      questionId: question.id,
    }));
  };

  const handleCheckPractice = () => {
    if (isReviewMode) return;
    setLocalResponse((prev) => evaluateQuestion(question, { ...prev, questionId: question.id }));
  };

  const handleStartLocalRetry = () => {
    setViewMode('practice');
    setRevealAnswerDirectly(false);
    setLocalResponse(createEmptyResponse(question.id));
  };

  const attemptEarned = payload.response?.earnedMarks;
  const attemptCorrect =
    payload.response?.isCorrect ??
    (attemptEarned !== undefined ? attemptEarned >= question.marks : undefined);

  return (
    <div
      data-testid="drawer-question-preview"
      data-drawer-question-mode={isReviewMode ? 'review' : 'practice'}
      className="space-y-3"
    >
      {/* Mode & Action Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle/60 px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
          {isReviewMode ? (
            <>
              <Badge variant={attemptCorrect ? 'primary' : 'warn'} className="gap-1">
                {attemptCorrect ? (
                  <CheckCircle2 className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                ) : (
                  <XCircle className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                )}
                {isEn ? 'Attempt Snapshot' : '本次作答回看'}
              </Badge>
              {attemptEarned !== undefined && (
                <span className="font-mono text-[11px] font-semibold text-foreground tabular-nums">
                  {attemptEarned}/{question.marks} {isEn ? 'pts' : '分'}
                </span>
              )}
            </>
          ) : (
            <span className="text-[11.5px] font-medium text-muted-foreground">
              {revealAnswerDirectly
                ? isEn
                  ? 'Viewing reference answer & explanation'
                  : '当前为直接看解析模式'
                : isEn
                  ? 'In-drawer quick practice (does not overwrite exam records)'
                  : '抽屉内随堂演练（不影响原测验记录）'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {isReviewMode ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="drawer-question-retry-btn"
              onClick={handleStartLocalRetry}
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              {isEn ? 'Retry once' : '再练一次'}
            </Button>
          ) : (
            <>
              {hasAttemptSnapshot && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-testid="drawer-question-back-to-snapshot-btn"
                  onClick={() => {
                    setViewMode('review');
                    setRevealAnswerDirectly(false);
                  }}
                >
                  <History className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Back to attempt' : '切回本次作答'}
                </Button>
              )}

              {localResponse.submitted && !revealAnswerDirectly && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="drawer-question-reset-practice-btn"
                  onClick={() => setLocalResponse(createEmptyResponse(question.id))}
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Clear & retry' : '重做本题'}
                </Button>
              )}

              <Button
                type="button"
                size="xs"
                variant={revealAnswerDirectly ? 'soft' : 'outline'}
                data-testid="drawer-question-toggle-solution-btn"
                onClick={() => setRevealAnswerDirectly((v) => !v)}
              >
                {revealAnswerDirectly ? (
                  <>
                    <EyeOff className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Hide solution' : '隐藏解析作答'}
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Show solution' : '直接看解析'}
                  </>
                )}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Reused Full QuestionCard in Drawer Mode */}
      <div className="rounded-xl border border-border bg-surface p-4 shadow-xs">
        <QuestionCard
          courseId={activeCourse.meta.id}
          examId={resolved.examId}
          question={question}
          index={resolved.index}
          total={resolved.total}
          mode={isReviewMode ? 'exam' : 'practice'}
          examFinished={effectiveFinished}
          finished={effectiveFinished}
          response={activeResponse}
          onUpdateResponse={handleUpdateLocalResponse}
          onCheckPractice={handleCheckPractice}
          inDrawer
        />
      </div>
    </div>
  );
}
