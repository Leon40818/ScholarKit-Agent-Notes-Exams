import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Flag,
  History,
  Keyboard,
  NotebookPen,
  RotateCcw,
  Send,
} from 'lucide-react';
import type { CompiledExam, CompiledQuestion } from '@schema/index';
import type { ExamAttemptRecord, ExamDraftRecord, QuestionResponse } from '@/engine/db';
import { useStudy } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { MediaSplitLayout } from '@/components/study/MediaInspector';
import { QuestionCard } from './QuestionCard';
import { ExamReport } from './ExamReport';
import { evaluateQuestion, hasQuestionAnswer } from './grading';
import {
  formatShortcutCombo,
  matchesShortcutEvent,
  useShortcutBindings,
} from '@/lib/shortcuts';
import { cn, formatTimer, isObjectiveType } from '@/lib/utils';

export function ExamWorkbench({
  exam,
  initialQuestionId,
  customTitle,
  customQuestions,
}: {
  exam: CompiledExam;
  initialQuestionId?: string;
  customTitle?: string;
  customQuestions?: CompiledQuestion[];
}) {
  const {
    navigate,
    recordQuestionOutcome,
    saveExamAttempt,
    getExamDraft,
    saveExamDraftState,
    clearExamDraftState,
    drawerOpen,
    inspectedMedia,
    inspectorDock,
    closeMediaInspector,
    showToast,
  } = useStudy();
  const questions = customQuestions ?? exam.questions;
  const displayTitle = customTitle ?? exam.title;
  const persistable = !customQuestions;
  const { bindings: shortcutBindings } = useShortcutBindings();

  // Synchronously hydrate saved mid-exam draft on first render (zero flash)
  const initialDraft = useMemo(
    () => (persistable ? getExamDraft(exam.id) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const [mode, setMode] = useState<'practice' | 'exam'>(
    initialDraft?.mode ?? (customQuestions ? 'practice' : exam.modeDefault),
  );
  const [currentIndex, setCurrentIndex] = useState(() => {
    if (initialQuestionId) {
      const idx = questions.findIndex((q) => q.id === initialQuestionId);
      if (idx >= 0) return idx;
    }
    if (initialDraft) {
      return Math.min(Math.max(0, initialDraft.currentIndex), Math.max(0, questions.length - 1));
    }
    return 0;
  });
  const [responses, setResponses] = useState<Record<string, QuestionResponse>>(
    () => initialDraft?.responses ?? {},
  );
  const [elapsedSec, setElapsedSec] = useState(() => initialDraft?.elapsedSec ?? 0);
  const [hideTimer, setHideTimer] = useState(() => initialDraft?.hideTimer ?? false);
  const [finished, setFinished] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [paletteFilter, setPaletteFilter] = useState<'all' | 'unanswered' | 'flagged'>('all');
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [scratchpadText, setScratchpadText] = useState(() => initialDraft?.scratchpadText ?? '');
  const [attemptId, setAttemptId] = useState(
    () => initialDraft?.attemptId ?? `${exam.id}-${Date.now()}`,
  );
  const [startedAt, setStartedAt] = useState(
    () => initialDraft?.startedAt ?? new Date().toISOString(),
  );
  const [resumedBannerOpen, setResumedBannerOpen] = useState(() =>
    Boolean(
      initialDraft &&
        (Object.keys(initialDraft.responses).length > 0 ||
          initialDraft.currentIndex > 0 ||
          initialDraft.elapsedSec > 0 ||
          initialDraft.scratchpadText.trim()),
    ),
  );

  const latestRef = useRef({
    mode,
    currentIndex,
    elapsedSec,
    hideTimer,
    scratchpadText,
    responses,
    attemptId,
    startedAt,
    finished,
  });
  latestRef.current = {
    mode,
    currentIndex,
    elapsedSec,
    hideTimer,
    scratchpadText,
    responses,
    attemptId,
    startedAt,
    finished,
  };
  const skipPersistOnUnmountRef = useRef(false);

  const hasMeaningfulProgress = useCallback(
    (s: typeof latestRef.current) => {
      const anyResponseTouched = Object.entries(s.responses).some(([qid, r]) => {
        const q = questions.find((item) => item.id === qid);
        return (
          (q ? hasQuestionAnswer(q, r) : Boolean(r.submitted)) ||
          Boolean(r.flagged) ||
          Boolean(r.confidence) ||
          Boolean(r.eliminatedKeys && r.eliminatedKeys.length > 0)
        );
      });
      return (
        anyResponseTouched ||
        s.currentIndex > 0 ||
        Boolean(s.scratchpadText.trim())
      );
    },
    [questions],
  );

  const flushDraftNow = useCallback(() => {
    if (!persistable) return;
    const s = latestRef.current;
    if (s.finished || skipPersistOnUnmountRef.current) return;
    if (!hasMeaningfulProgress(s)) return;
    const draft: ExamDraftRecord = {
      id: `${exam.courseId}:${exam.id}`,
      courseId: exam.courseId,
      examId: exam.id,
      mode: s.mode,
      currentIndex: s.currentIndex,
      elapsedSec: s.elapsedSec,
      hideTimer: s.hideTimer,
      scratchpadText: s.scratchpadText,
      responses: s.responses,
      attemptId: s.attemptId,
      startedAt: s.startedAt,
      updatedAt: new Date().toISOString(),
    };
    saveExamDraftState(draft);
  }, [persistable, exam.courseId, exam.id, hasMeaningfulProgress, saveExamDraftState]);

  // Persist immediately on any meaningful state change
  useEffect(() => {
    if (!persistable || finished) return;
    skipPersistOnUnmountRef.current = false;
    flushDraftNow();
  }, [persistable, finished, mode, currentIndex, hideTimer, scratchpadText, responses, flushDraftNow]);

  // Periodically flush elapsed timer every 3s while active
  useEffect(() => {
    if (!persistable || finished || elapsedSec === 0 || elapsedSec % 3 !== 0) return;
    flushDraftNow();
  }, [persistable, finished, elapsedSec, flushDraftNow]);

  // Flush synchronously on tab close / hide / refresh / unmount
  useEffect(() => {
    if (!persistable) return;
    const onHide = () => flushDraftNow();
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') flushDraftNow();
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onHide);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onHide);
      document.removeEventListener('visibilitychange', onVisChange);
      flushDraftNow();
    };
  }, [persistable, flushDraftNow]);

  const handleRestartExam = useCallback(async () => {
    skipPersistOnUnmountRef.current = true;
    await clearExamDraftState(exam.id);
    setResponses({});
    setCurrentIndex(0);
    setElapsedSec(0);
    setHideTimer(false);
    setScratchpadText('');
    setFinished(false);
    setShowReport(false);
    setResumedBannerOpen(false);
    setPaletteFilter('all');
    setAttemptId(`${exam.id}-${Date.now()}`);
    setStartedAt(new Date().toISOString());
    showToast('已清空本卷进度，重新开始作答');
  }, [clearExamDraftState, exam.id, showToast]);

  const handleExitExam = useCallback(() => {
    if (persistable && !finished && hasMeaningfulProgress(latestRef.current)) {
      flushDraftNow();
      showToast('已自动保存当前作答进度，下次进入可继续');
    }
    navigate({ view: 'dashboard' });
  }, [persistable, finished, hasMeaningfulProgress, flushDraftNow, showToast, navigate]);

  const currentQuestion = questions[currentIndex] ?? questions[0];
  const currentResp: QuestionResponse = responses[currentQuestion.id] ?? {
    questionId: currentQuestion.id,
  };

  // Auto-clear split media inspector when switching questions, viewing report, or exiting ExamWorkbench
  const prevQuestionIdRef = useRef(currentQuestion.id);
  useEffect(() => {
    if (prevQuestionIdRef.current !== currentQuestion.id) {
      prevQuestionIdRef.current = currentQuestion.id;
      closeMediaInspector({ preserveScroll: false });
    }
  }, [currentQuestion.id, closeMediaInspector]);

  useEffect(() => {
    if (showReport) {
      closeMediaInspector({ preserveScroll: false });
    }
  }, [showReport, closeMediaInspector]);

  useEffect(() => {
    return () => {
      closeMediaInspector({ preserveScroll: false });
    };
  }, [closeMediaInspector]);

  // Timer tick (tracks both exam elapsed time and active per-question timeSpentSec)
  useEffect(() => {
    if (finished || showReport) return;
    const activeQid = currentQuestion.id;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
      setResponses((prev) => {
        const cur = prev[activeQid] ?? { questionId: activeQid };
        return {
          ...prev,
          [activeQid]: { ...cur, timeSpentSec: (cur.timeSpentSec ?? 0) + 1 },
        };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [finished, showReport, currentQuestion.id]);

  const timeLimitSec = exam.timeLimitMinutes * 60;
  const remainingSec = Math.max(0, timeLimitSec - elapsedSec);
  const isWarnTime = mode === 'exam' && remainingSec <= 600 && remainingSec > 60;
  const isCriticalTime = mode === 'exam' && remainingSec <= 60;

  // Auto-unhide timer when <= 5 min left in exam mode
  useEffect(() => {
    if (mode === 'exam' && remainingSec <= 300 && hideTimer) {
      setHideTimer(false);
    }
  }, [mode, remainingSec, hideTimer]);

  const updateCurrentResponse = useCallback(
    (patch: Partial<QuestionResponse>) => {
      setResponses((prev) => {
        const cur = prev[currentQuestion.id] ?? { questionId: currentQuestion.id };
        return {
          ...prev,
          [currentQuestion.id]: { ...cur, ...patch },
        };
      });
    },
    [currentQuestion.id],
  );

  const handleCheckPractice = useCallback(() => {
    const evaluated = evaluateQuestion(currentQuestion, currentResp);
    setResponses((prev) => ({
      ...prev,
      [currentQuestion.id]: evaluated,
    }));
    const isWrong = evaluated.isCorrect === false;
    const isLowConf = evaluated.confidence === 'guess';
    if (isWrong || isLowConf) {
      void recordQuestionOutcome(exam.id, currentQuestion, isWrong, isLowConf);
    }
  }, [currentQuestion, currentResp, exam.id, recordQuestionOutcome]);

  const finalizeExam = useCallback(async () => {
    const nextResponses: Record<string, QuestionResponse> = {};
    let earnedMarks = 0;
    const totalMarks = questions.reduce((s, q) => s + q.marks, 0);

    for (const q of questions) {
      const evaluated = evaluateQuestion(q, responses[q.id] ?? { questionId: q.id });
      nextResponses[q.id] = evaluated;
      earnedMarks += evaluated.earnedMarks ?? 0;
      const isWrong = evaluated.isCorrect === false;
      const isLowConf = evaluated.confidence === 'guess';
      if (isWrong || isLowConf) {
        await recordQuestionOutcome(exam.id, q, isWrong, isLowConf);
      }
    }

    setResponses(nextResponses);
    setFinished(true);
    setShowReport(true);
    setConfirmSubmitOpen(false);

    const record: ExamAttemptRecord = {
      id: attemptId,
      examId: exam.id,
      courseId: exam.courseId,
      mode,
      startedAt,
      finishedAt: new Date().toISOString(),
      elapsedSec,
      responses: nextResponses,
      earnedMarks,
      totalMarks,
    };
    await saveExamAttempt(record);
    if (persistable) {
      skipPersistOnUnmountRef.current = true;
      await clearExamDraftState(exam.id);
    }
    showToast('交卷完成，已生成考情诊断报告');
  }, [
    questions,
    responses,
    exam.id,
    exam.courseId,
    attemptId,
    mode,
    startedAt,
    elapsedSec,
    persistable,
    recordQuestionOutcome,
    saveExamAttempt,
    clearExamDraftState,
    showToast,
  ]);

  // Power-user keyboard shortcuts (disabled when typing, recording shortcuts, or when any modal dialog is open)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (document.querySelector('[data-sk-shortcut-recording="true"]')) return;

      const target = e.target as HTMLElement | null;
      const activeEl = document.activeElement as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          target.getAttribute('role') === 'separator');
      const inOverlay = Boolean(
        target?.closest('[data-testid="context-drawer"], [data-testid="concept-collection-popover"]') ||
          activeEl?.closest('[data-testid="context-drawer"], [data-testid="concept-collection-popover"]'),
      );
      if (isTyping || inOverlay || confirmSubmitOpen || scratchpadOpen) return;

      const hasModalDialog = Boolean(
        document.querySelector('[role="dialog"], [role="alertdialog"]'),
      );

      if (matchesShortcutEvent(e, shortcutBindings['toggle-shortcut-help'])) {
        if (hasModalDialog && !shortcutsOpen) return;
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (shortcutsOpen || hasModalDialog || showReport) return;

      const noMods = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
      const key = e.key.toLowerCase();

      if (
        matchesShortcutEvent(e, shortcutBindings['exam-next']) ||
        (noMods && e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        setCurrentIndex((i) => Math.min(questions.length - 1, i + 1));
      } else if (
        matchesShortcutEvent(e, shortcutBindings['exam-prev']) ||
        (noMods && e.key === 'ArrowLeft')
      ) {
        e.preventDefault();
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (matchesShortcutEvent(e, shortcutBindings['exam-flag'])) {
        e.preventDefault();
        updateCurrentResponse({ flagged: !currentResp.flagged });
      } else if (noMods && key === 'enter' && mode === 'practice' && !currentResp.submitted) {
        if (
          target?.closest(
            'button, a, summary, [role="button"], [role="menuitem"], [role="option"]',
          )
        ) {
          return;
        }
        e.preventDefault();
        handleCheckPractice();
      } else if (noMods && isObjectiveType(currentQuestion.type) && currentQuestion.options) {
        const numIdx = ['1', '2', '3', '4', '5'].indexOf(key);
        const byLetter = currentQuestion.options.find(
          (o) => o.key.toLowerCase() === key,
        );
        const targetOpt =
          numIdx >= 0 ? currentQuestion.options[numIdx] : byLetter;
        const isLocked =
          finished || (mode === 'practice' && Boolean(currentResp.submitted));
        if (targetOpt && !isLocked) {
          e.preventDefault();
          const curSel = currentResp.selectedKeys ?? [];
          if (currentQuestion.type === 'multi_choice') {
            const next = curSel.includes(targetOpt.key)
              ? curSel.filter((k) => k !== targetOpt.key)
              : [...curSel, targetOpt.key];
            updateCurrentResponse({ selectedKeys: next });
          } else {
            updateCurrentResponse({ selectedKeys: [targetOpt.key] });
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutBindings,
    confirmSubmitOpen,
    scratchpadOpen,
    shortcutsOpen,
    showReport,
    questions.length,
    currentQuestion,
    currentResp,
    mode,
    finished,
    updateCurrentResponse,
    handleCheckPractice,
  ]);

  const summary = useMemo(() => {
    let answered = 0;
    let flagged = 0;
    for (const q of questions) {
      const r = responses[q.id];
      if (hasQuestionAnswer(q, r)) answered++;
      if (r?.flagged) flagged++;
    }
    return { answered, unanswered: questions.length - answered, flagged };
  }, [questions, responses]);

  const filteredIndices = useMemo(() => {
    return questions
      .map((q, idx) => ({ q, idx }))
      .filter(({ q }) => {
        const r = responses[q.id];
        const hasAns = hasQuestionAnswer(q, r);
        if (paletteFilter === 'unanswered') return !hasAns;
        if (paletteFilter === 'flagged') return Boolean(r?.flagged);
        return true;
      });
  }, [questions, responses, paletteFilter]);

  const isSplitActive =
    !showReport && Boolean(inspectedMedia && inspectorDock !== 'fullscreen');
  const isSplitLeft = isSplitActive && inspectorDock === 'left';

  return (
    <div
      className={cn(
        'bg-background sk-drawer-aware-main',
        isSplitActive ? 'flex h-[100dvh] flex-col overflow-hidden' : 'min-h-screen',
      )}
    >
      {/* Compact Distraction-Free Exam Header */}
      <header
        className={cn(
          'z-30 flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/95 px-3 py-1.5 sm:flex-nowrap sm:px-5 backdrop-blur-md',
          isSplitActive ? 'shrink-0' : 'sticky top-0',
        )}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Button
            size="xs"
            variant="ghost"
            onClick={handleExitExam}
            className="shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            退出
          </Button>
          <span className="truncate text-sm font-semibold text-foreground">
            {displayTitle}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Practice / Timed Exam Switcher */}
          {!finished && (
            <div className="hidden md:inline-flex items-center rounded-md border border-border bg-surface-subtle p-0.5 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setMode('practice')}
                className={cn(
                  'rounded px-2 py-0.5 whitespace-nowrap cursor-pointer',
                  mode === 'practice'
                    ? 'bg-surface font-medium text-primary shadow-xs'
                    : 'text-muted-foreground',
                )}
              >
                随堂练习
              </button>
              <button
                type="button"
                onClick={() => setMode('exam')}
                className={cn(
                  'rounded px-2 py-0.5 whitespace-nowrap cursor-pointer',
                  mode === 'exam'
                    ? 'bg-surface font-medium text-primary shadow-xs'
                    : 'text-muted-foreground',
                )}
              >
                全真模考
              </button>
            </div>
          )}

          {/* Calm Timer */}
          <div
            className={cn(
              'inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle px-2 py-1 font-mono text-xs tabular-nums whitespace-nowrap',
              isWarnTime && 'border-sem-warn/50 bg-sem-warn-soft text-sem-warn font-semibold',
              isCriticalTime && 'border-sem-core/50 bg-sem-core-soft text-sem-core font-semibold',
            )}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" />
            {hideTimer ? (
              <span>已隐藏</span>
            ) : (
              <span>
                {mode === 'exam' ? `剩余 ${formatTimer(remainingSec)}` : formatTimer(elapsedSec)}
              </span>
            )}
            <button
              type="button"
              onClick={() => setHideTimer((v) => !v)}
              title="显示/隐藏计时器"
              className="ml-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {hideTimer ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
            </button>
          </div>

          <Button
            size="icon"
            variant="ghost"
            onClick={() => setScratchpadOpen(true)}
            title="数字草稿纸"
            aria-label="打开草稿纸"
            className="hidden sm:inline-flex"
          >
            <NotebookPen className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setShortcutsOpen(true)}
            title="快捷键说明 (?)"
            aria-label="查看快捷键"
            className="hidden sm:inline-flex"
          >
            <Keyboard className="h-4 w-4" />
          </Button>

          {!finished ? (
            <>
              {persistable && (summary.answered > 0 || elapsedSec >= 3) && (
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => void handleRestartExam()}
                  title="清空进度并重新开始本卷"
                  aria-label="重新开始本卷"
                  className="hidden sm:inline-flex"
                >
                  <RotateCcw className="h-4 w-4" />
                </Button>
              )}
              <Button size="xs" onClick={() => setConfirmSubmitOpen(true)}>
                <Send className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">交卷结算</span>
                <span className="sm:hidden">交卷</span>
              </Button>
            </>
          ) : (
            <div className="flex items-center gap-1.5">
              {persistable && (
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => void handleRestartExam()}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  再刷一次
                </Button>
              )}
              <Button
                size="xs"
                variant={showReport ? 'outline' : 'default'}
                onClick={() => setShowReport((v) => !v)}
              >
                {showReport ? '逐题复盘' : '诊断报告'}
              </Button>
            </div>
          )}
        </div>
      </header>

      {/* Main Stage or Post-Exam Report */}
      {showReport ? (
        <ExamReport
          title={displayTitle}
          questions={questions}
          responses={responses}
          elapsedSec={elapsedSec}
          passingPercent={exam.passingPercent}
          onReviewAll={() => setShowReport(false)}
          onRetryWrong={(wrongQs) => {
            navigate({
              view: 'exam',
              examId: exam.id,
              customTitle: `${displayTitle} · 错题与存疑专项重刷`,
              customQuestions: wrongQs,
            });
          }}
        />
      ) : (
        <MediaSplitLayout active={!showReport}>
          <div
            className={cn(
              'mx-auto grid max-w-[78rem] grid-cols-1 gap-6 px-4',
              isSplitActive ? 'py-5' : 'py-6',
              isSplitLeft || drawerOpen ? '2xl:grid-cols-[1fr_248px]' : 'lg:grid-cols-[1fr_256px]',
            )}
          >
            {/* Primary Single-Column Paper-Style Question Area */}
            <div className="min-w-0 space-y-6">
              {resumedBannerOpen && !finished && (
                <div
                  data-testid="exam-resumed-banner"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary-soft/45 px-4 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2 text-primary font-medium">
                    <History className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      已自动恢复上次未完成的{mode === 'exam' ? '全真模考' : '随堂练习'}进度（已答{' '}
                      <span className="font-mono tabular-nums">
                        {summary.answered}/{questions.length}
                      </span>{' '}
                      题 · 用时 <span className="font-mono tabular-nums">{formatTimer(elapsedSec)}</span>）
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button size="xs" variant="outline" onClick={() => void handleRestartExam()}>
                      <RotateCcw className="h-3 w-3" />
                      重新开始本卷
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setResumedBannerOpen(false)}
                    >
                      知道了
                    </Button>
                  </div>
                </div>
              )}

              <QuestionCard
                examId={exam.id}
                question={currentQuestion}
                index={currentIndex}
                total={questions.length}
                mode={mode}
                examFinished={finished}
                response={currentResp}
                onUpdateResponse={updateCurrentResponse}
                onCheckPractice={handleCheckPractice}
              />

              {/* Bottom Prev / Next Bar */}
              <div className="flex items-center justify-between border-t border-border pt-4">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                >
                  <ChevronLeft className="h-4 w-4" />
                  上一题 (K)
                </Button>
                <span className="text-xs text-muted-foreground tabular-nums">
                  已作答 {summary.answered} / {questions.length} · 标旗 {summary.flagged}
                </span>
                <Button
                  variant={currentIndex === questions.length - 1 ? 'soft' : 'default'}
                  size="sm"
                  onClick={() => {
                    if (currentIndex === questions.length - 1) {
                      setConfirmSubmitOpen(true);
                    } else {
                      setCurrentIndex((i) => Math.min(questions.length - 1, i + 1));
                    }
                  }}
                >
                  {currentIndex === questions.length - 1 ? '完成并交卷' : '下一题 (J)'}
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Right Question Navigator Palette */}
            <aside
              className={cn(
                'h-fit rounded-xl border border-border bg-surface p-4 space-y-4',
                isSplitLeft || drawerOpen
                  ? isSplitActive
                    ? '2xl:sticky 2xl:top-5'
                    : '2xl:sticky 2xl:top-16'
                  : isSplitActive
                    ? 'lg:sticky lg:top-5'
                    : 'lg:sticky lg:top-16',
              )}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-foreground">答题卡导航</h3>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {summary.answered}/{questions.length}
                </span>
              </div>

              {/* Filter Tabs */}
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-surface-subtle p-0.5 text-[11px]">
                {(
                  [
                    ['all', `全部 ${questions.length}`],
                    ['unanswered', `未答 ${summary.unanswered}`],
                    ['flagged', `标旗 ${summary.flagged}`],
                  ] as const
                ).map(([f, label]) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setPaletteFilter(f)}
                    className={cn(
                      'rounded py-1 transition-colors cursor-pointer tabular-nums',
                      paletteFilter === f
                        ? 'bg-surface font-medium text-foreground shadow-xs'
                        : 'text-muted-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Palette Grid */}
              <div className="grid grid-cols-5 gap-2">
                {filteredIndices.map(({ q, idx }) => {
                  const r = responses[q.id];
                  const isCur = idx === currentIndex;
                  const hasAns = hasQuestionAnswer(q, r);
                  const flagged = Boolean(r?.flagged);

                  let styleCls = 'border-border bg-surface-subtle text-muted-foreground';
                  if (finished || (mode === 'practice' && r?.submitted)) {
                    styleCls = r?.isCorrect
                      ? 'border-sem-ok/60 bg-sem-ok-soft text-sem-ok font-semibold'
                      : 'border-sem-core/60 bg-sem-core-soft text-sem-core font-semibold';
                  } else if (hasAns) {
                    styleCls = 'border-primary/50 bg-primary-soft text-primary font-semibold';
                  }

                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIndex(idx)}
                      className={cn(
                        'relative flex h-9 items-center justify-center rounded-lg border font-mono text-xs tabular-nums transition-all cursor-pointer',
                        styleCls,
                        isCur && 'ring-2 ring-primary ring-offset-1 ring-offset-surface',
                      )}
                    >
                      {idx + 1}
                      {flagged && (
                        <Flag className="absolute -right-1 -top-1 h-3 w-3 fill-sem-warn text-sem-warn" />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="flex flex-wrap gap-2 border-t border-border pt-3 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-primary-soft border border-primary/50" />
                  已答
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-surface-subtle border border-border" />
                  未答
                </span>
                <span className="inline-flex items-center gap-1">
                  <Flag className="h-2.5 w-2.5 fill-sem-warn text-sem-warn" />
                  标旗
                </span>
              </div>

              {!finished && (
                <Button
                  className="w-full"
                  size="sm"
                  onClick={() => setConfirmSubmitOpen(true)}
                >
                  交卷并生成诊断报告
                </Button>
              )}
            </aside>
          </div>
        </MediaSplitLayout>
      )}

      {/* Failsafe Submission Gate Dialog */}
      <Dialog open={confirmSubmitOpen} onOpenChange={setConfirmSubmitOpen}>
        <DialogContent>
          <DialogTitle>确认交卷并结算成绩？</DialogTitle>
          <DialogDescription className="mt-1.5">
            交卷后将锁定本轮作答并生成知识点与认知能力诊断报告（主观题可在复盘中继续勾选 Rubric 自评）。
          </DialogDescription>
          <div className="mt-4 grid grid-cols-3 gap-2.5 text-center tabular-nums">
            <div className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="text-lg font-bold text-primary">{summary.answered}</div>
              <div className="text-[11px] text-muted-foreground">已作答</div>
            </div>
            <div className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="text-lg font-bold text-sem-core">{summary.unanswered}</div>
              <div className="text-[11px] text-muted-foreground">未作答</div>
            </div>
            <div className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="text-lg font-bold text-sem-warn">{summary.flagged}</div>
              <div className="text-[11px] text-muted-foreground">存疑标旗</div>
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmSubmitOpen(false)}>
              继续检查
            </Button>
            <Button onClick={() => void finalizeExam()}>确认交卷</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Scratchpad Modal */}
      <Dialog open={scratchpadOpen} onOpenChange={setScratchpadOpen}>
        <DialogContent>
          <DialogTitle>数字草稿纸 · Exam Scratchpad</DialogTitle>
          <DialogDescription className="mt-1">
            用于推演前驱图边、计算 LSN 或列提纲，本场考试期间保持不清空。
          </DialogDescription>
          <textarea
            rows={8}
            value={scratchpadText}
            onChange={(e) => setScratchpadText(e.target.value)}
            placeholder="例如：T1 -> T2 (X: R1->W2), T2 -> T1 (Y: R2->W1) => 有环..."
            className="mt-3 w-full rounded-lg border border-border bg-background p-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
          />
        </DialogContent>
      </Dialog>

      {/* Shortcuts Help Modal */}
      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent>
          <DialogTitle>刷题快捷键一览</DialogTitle>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            {[
              ['1–5 / A–D', '选择或勾选选项'],
              [
                shortcutBindings['exam-next']
                  ? `${formatShortcutCombo(shortcutBindings['exam-next'])} / →`
                  : '→',
                '跳转下一题',
              ],
              [
                shortcutBindings['exam-prev']
                  ? `${formatShortcutCombo(shortcutBindings['exam-prev'])} / ←`
                  : '←',
                '返回上一题',
              ],
              [formatShortcutCombo(shortcutBindings['exam-flag']), '标记/取消存疑标旗'],
              ['Enter', '随堂模式下检查本题'],
              ['Esc', '收起溯源抽屉 / 对照大图'],
              ['右键选项', '划除/恢复干扰项'],
              [
                formatShortcutCombo(shortcutBindings['toggle-shortcut-help']),
                '打开/关闭本快捷键浮层',
              ],
            ].map(([k, desc]) => (
              <div
                key={k}
                className="flex items-center justify-between rounded-lg border border-border bg-surface-subtle px-3 py-2"
              >
                <span className="text-muted-foreground">{desc}</span>
                <Badge variant="default" className="font-mono">
                  {k}
                </Badge>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
