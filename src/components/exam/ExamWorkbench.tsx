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
import { AI_CONFIG_CHANGE_EVENT, loadAiConfig } from '@/engine/ai-config';
import { useStudy } from '@/engine/study-context';
import {
  deriveContestedOptionPair,
  normalizeQuestionTelemetry,
  type QuestionTelemetry,
  type TelemetryInputModality,
} from '@/lib/exam-telemetry';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { PageInfoButton } from '@/components/ui/page-info-button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { StudyFocusTimerBadge } from '@/components/ui/study-focus-timer-badge';
import {
  SupportiveExitDialog,
  shouldPromptSupportiveExit,
} from '@/components/ui/supportive-exit-dialog';
import { MediaSplitLayout } from '@/components/study/MediaInspector';
import { QuestionCard } from './QuestionCard';
import { ExamDiagnosticWorkspace } from './ExamDiagnosticWorkspace';
import { evaluateQuestion, hasQuestionAnswer } from './grading';
import { useI18n } from '@/lib/i18n';
import {
  formatShortcutCombo,
  isShortcutBlockedTarget,
  matchesShortcutAction,
  useShortcutBindings,
  type ShortcutActionId,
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
    wrongItems,
    toggleWrongResolved,
    recordQuestionOutcome,
    saveExamAttempt,
    getExamDraft,
    saveExamDraftState,
    clearExamDraftState,
    drawerOpen,
    openQuestionDrawer,
    inspectedMedia,
    inspectorDock,
    closeMediaInspector,
    getActiveSessionMetrics,
    resetFocusSession,
    showToast,
  } = useStudy();
  const questions = customQuestions ?? exam.questions;
  const displayTitle = customTitle ?? exam.title;
  const draftExamId = useMemo(() => {
    if (!customQuestions) return exam.id;
    const key = customQuestions.map((q) => q.id).sort().join(',');
    let h = 0x811c9dc5;
    for (let i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return `custom:${exam.id}:${(h >>> 0).toString(16)}`;
  }, [customQuestions, exam.id]);
  const persistable = questions.length > 0;
  const { bindings: shortcutBindings } = useShortcutBindings();
  const { locale, t } = useI18n();

  const formatCombo = useCallback(
    (combo: string | undefined) => {
      if (!combo || !combo.trim()) return t('shortcuts.unbound');
      const formatted = formatShortcutCombo(combo);
      return locale === 'en' && /[\u4e00-\u9fff]/.test(formatted)
        ? t('shortcuts.unbound')
        : formatted;
    },
    [locale, t],
  );

  // Synchronously hydrate saved mid-exam draft on first render (zero flash)
  const initialDraft = useMemo(
    () => (persistable ? getExamDraft(draftExamId) : null),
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
  const submittingRef = useRef(false);
  const finishedAtRef = useRef<string | undefined>(undefined);
  // BUG-10 FIX: Track per-question elapsed seconds in a ref so the 1Hz timer does not mutate
  // `responses` state every second and trigger 1Hz disk/IndexedDB draft write thrashing.
  const questionTimeSpentRef = useRef<Record<string, number>>(
    (() => {
      const init: Record<string, number> = {};
      for (const [qid, r] of Object.entries(initialDraft?.responses ?? {})) {
        if (typeof r.timeSpentSec === 'number' && r.timeSpentSec > 0) {
          init[qid] = r.timeSpentSec;
        }
      }
      return init;
    })(),
  );

  // Release B1: High-SNR 4-signal local behavioral telemetry (pure Ref, zero re-render, zero pointermove)
  type MutableTelemetryState = {
    activeMs: number;
    idleMs: number;
    visitCount: number;
    timeToFirstActionSec?: number;
    eliminationHistory: string[];
    zoneDwellMs: Record<string, number>;
    optionHoverAlternations: number;
    modalities: Set<'mouse' | 'touch' | 'keyboard'>;
    lastOptZone?: string;
    lastOptEnterAt?: number;
  };
  const telemetryEnabledRef = useRef<boolean>(loadAiConfig().examTelemetryEnabled !== false);
  useEffect(() => {
    const syncTelemetryFlag = () => {
      telemetryEnabledRef.current = loadAiConfig().examTelemetryEnabled !== false;
    };
    window.addEventListener(AI_CONFIG_CHANGE_EVENT, syncTelemetryFlag);
    return () => window.removeEventListener(AI_CONFIG_CHANGE_EVENT, syncTelemetryFlag);
  }, []);

  const telemetryMapRef = useRef<Record<string, MutableTelemetryState>>(
    (() => {
      const init: Record<string, MutableTelemetryState> = {};
      for (const [qid, r] of Object.entries(initialDraft?.responses ?? {})) {
        const tel = r.telemetry;
        if (!tel) continue;
        const modalities = new Set<'mouse' | 'touch' | 'keyboard'>();
        if (tel.inputModality === 'mouse' || tel.inputModality === 'touch' || tel.inputModality === 'keyboard') {
          modalities.add(tel.inputModality);
        } else if (tel.inputModality === 'mixed') {
          modalities.add('mouse');
          modalities.add('keyboard');
        }
        init[qid] = {
          activeMs: (tel.activeTimeSec ?? 0) * 1000,
          idleMs: (tel.idleTimeSec ?? 0) * 1000,
          visitCount: Math.max(1, tel.visitCount ?? 1),
          timeToFirstActionSec: tel.timeToFirstActionSec,
          eliminationHistory: [...(tel.eliminationSequence ?? [])],
          zoneDwellMs: { ...(tel.zoneDwellMs ?? {}) },
          optionHoverAlternations: tel.optionHoverAlternations ?? 0,
          modalities,
        };
      }
      const firstQ = questions[
        initialQuestionId
          ? Math.max(0, questions.findIndex((q) => q.id === initialQuestionId))
          : initialDraft
            ? Math.min(Math.max(0, initialDraft.currentIndex), Math.max(0, questions.length - 1))
            : 0
      ];
      if (firstQ && !init[firstQ.id]) {
        init[firstQ.id] = {
          activeMs: 0,
          idleMs: 0,
          visitCount: 1,
          eliminationHistory: [],
          zoneDwellMs: {},
          optionHoverAlternations: 0,
          modalities: new Set(),
        };
      }
      return init;
    })(),
  );

  const getOrCreateTelemetry = useCallback((qid: string): MutableTelemetryState => {
    let st = telemetryMapRef.current[qid];
    if (!st) {
      st = {
        activeMs: 0,
        idleMs: 0,
        visitCount: 1,
        eliminationHistory: [],
        zoneDwellMs: {},
        optionHoverAlternations: 0,
        modalities: new Set(),
      };
      telemetryMapRef.current[qid] = st;
    }
    return st;
  }, []);

  const lastActivityAtRef = useRef<number>(typeof performance !== 'undefined' ? performance.now() : Date.now());
  const activeZoneSessionRef = useRef<{ qid: string; zone: string; startedAt: number } | null>(null);

  const flushActiveZoneDwell = useCallback(
    (recordDwell = true, keepSession = false) => {
      const cur = activeZoneSessionRef.current;
      if (!cur) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (!keepSession) {
        activeZoneSessionRef.current = null;
      }
      if (!recordDwell || !telemetryEnabledRef.current) return;
      const deltaMs = Math.max(0, Math.min(60_000, now - cur.startedAt));
      if (deltaMs >= 80) {
        const st = getOrCreateTelemetry(cur.qid);
        st.zoneDwellMs[cur.zone] = (st.zoneDwellMs[cur.zone] ?? 0) + deltaMs;
        if (keepSession) {
          cur.startedAt = now;
        }
      }
    },
    [getOrCreateTelemetry],
  );

  const buildQuestionTelemetry = useCallback(
    (qid: string, question?: CompiledQuestion, resp?: QuestionResponse): QuestionTelemetry | undefined => {
      if (!telemetryEnabledRef.current) return resp?.telemetry;
      const st = telemetryMapRef.current[qid];
      if (!st) return resp?.telemetry;
      const activeTimeSec = Math.round(st.activeMs / 1000);
      const idleTimeSec = Math.round(st.idleMs / 1000);
      const mods = st.modalities;
      let inputModality: TelemetryInputModality | undefined;
      if (mods.size > 1) inputModality = 'mixed';
      else if (mods.size === 1) inputModality = Array.from(mods)[0];

      const elimSet = new Set<string>(st.eliminationHistory);
      for (const k of resp?.eliminatedKeys ?? []) elimSet.add(k);
      const elimSeq = Array.from(elimSet).slice(0, 6);
      const answerKeys = question?.answer ?? [];
      const eliminatedCorrectKey =
        answerKeys.length > 0 && elimSeq.some((k) => answerKeys.includes(k)) ? true : undefined;

      const contestedPair = deriveContestedOptionPair(st.zoneDwellMs, st.optionHoverAlternations);
      return normalizeQuestionTelemetry({
        activeTimeSec,
        idleTimeSec: idleTimeSec > 0 ? idleTimeSec : undefined,
        visitCount: st.visitCount,
        timeToFirstActionSec: st.timeToFirstActionSec,
        eliminatedCount: elimSet.size > 0 ? elimSet.size : undefined,
        eliminatedCorrectKey,
        eliminationSequence: elimSeq.length > 0 ? elimSeq : undefined,
        inputModality,
        zoneDwellMs: Object.keys(st.zoneDwellMs).length > 0 ? st.zoneDwellMs : undefined,
        optionHoverAlternations: st.optionHoverAlternations > 0 ? st.optionHoverAlternations : undefined,
        contestedPair,
      });
    },
    [],
  );

  const mergeResponsesWithTimeSpent = useCallback(
    (source: Record<string, QuestionResponse>, finalize = false): Record<string, QuestionResponse> => {
      // Keep active hover session alive during periodic draft snapshots; end it only when finalizing/submitting.
      flushActiveZoneDwell(true, !finalize);
      const merged: Record<string, QuestionResponse> = {};
      for (const [qid, resp] of Object.entries(source)) {
        const tracked = questionTimeSpentRef.current[qid];
        const qObj = questions.find((item) => item.id === qid);
        const telemetry = buildQuestionTelemetry(qid, qObj, resp);
        merged[qid] = {
          ...resp,
          ...(tracked !== undefined && tracked > (resp.timeSpentSec ?? 0)
            ? { timeSpentSec: tracked }
            : {}),
          ...(telemetry ? { telemetry } : {}),
        };
      }
      for (const [qid, sec] of Object.entries(questionTimeSpentRef.current)) {
        if (!merged[qid] && sec > 0) {
          const qObj = questions.find((item) => item.id === qid);
          const telemetry = buildQuestionTelemetry(qid, qObj);
          merged[qid] = {
            questionId: qid,
            timeSpentSec: sec,
            ...(telemetry ? { telemetry } : {}),
          };
        }
      }
      return merged;
    },
    [flushActiveZoneDwell, buildQuestionTelemetry, questions],
  );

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
      id: `${exam.courseId}:${draftExamId}`,
      courseId: exam.courseId,
      examId: draftExamId,
      mode: s.mode,
      currentIndex: s.currentIndex,
      elapsedSec: s.elapsedSec,
      hideTimer: s.hideTimer,
      scratchpadText: s.scratchpadText,
      responses: mergeResponsesWithTimeSpent(s.responses),
      attemptId: s.attemptId,
      startedAt: s.startedAt,
      updatedAt: new Date().toISOString(),
    };
    saveExamDraftState(draft);
  }, [
    persistable,
    exam.courseId,
    draftExamId,
    hasMeaningfulProgress,
    mergeResponsesWithTimeSpent,
    saveExamDraftState,
  ]);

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
    submittingRef.current = false;
    finishedAtRef.current = undefined;
    questionTimeSpentRef.current = {};
    telemetryMapRef.current = {};
    activeZoneSessionRef.current = null;
    if (questions[0]) {
      getOrCreateTelemetry(questions[0].id).visitCount = 1;
    }
    await clearExamDraftState(draftExamId);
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
    resetFocusSession();
    showToast(
      locale === 'en'
        ? 'Exam progress cleared. Starting over.'
        : '已清空本卷进度，重新开始作答',
    );
  }, [clearExamDraftState, draftExamId, exam.id, locale, resetFocusSession, showToast]);

  const [exitDialogOpen, setExitDialogOpen] = useState(false);
  const [exitSnapshot, setExitSnapshot] = useState<{
    activeSec: number;
    completedCount: number;
    remainingCount: number;
  }>({ activeSec: 0, completedCount: 0, remainingCount: questions.length });

  useEffect(() => {
    resetFocusSession();
  }, [exam.id, customTitle, resetFocusSession]);

  const performExitExam = useCallback(() => {
    if (persistable && !finished && hasMeaningfulProgress(latestRef.current)) {
      flushDraftNow();
      showToast(
        locale === 'en'
          ? 'Progress saved automatically. You can resume next time.'
          : '已自动保存当前作答进度，下次进入可继续',
      );
    }
    navigate({ view: 'dashboard' });
  }, [persistable, finished, hasMeaningfulProgress, flushDraftNow, locale, showToast, navigate]);

  const handleExitExam = useCallback(() => {
    if (finished || showReport) {
      performExitExam();
      return;
    }
    const metrics = getActiveSessionMetrics();
    const latestResponses = latestRef.current.responses;
    let answeredCount = 0;
    for (const q of questions) {
      if (hasQuestionAnswer(q, latestResponses[q.id])) answeredCount++;
    }
    if (
      !shouldPromptSupportiveExit({
        activeSec: metrics.activeSec,
        completedCount: answeredCount,
      })
    ) {
      performExitExam();
      return;
    }
    setExitSnapshot({
      activeSec: metrics.activeSec,
      completedCount: answeredCount,
      remainingCount: Math.max(0, questions.length - answeredCount),
    });
    setExitDialogOpen(true);
  }, [finished, showReport, performExitExam, getActiveSessionMetrics, questions]);

  const currentQuestion: CompiledQuestion | undefined = questions[currentIndex] ?? questions[0];
  const currentQuestionId = currentQuestion?.id ?? '';
  const currentResp: QuestionResponse = currentQuestion
    ? (responses[currentQuestion.id] ?? { questionId: currentQuestion.id })
    : { questionId: '' };

  // Explicit-navigation handler (StrictMode-safe visitCount increment)
  const navigateToQuestion = useCallback(
    (nextIndex: number) => {
      const clamped = Math.max(0, Math.min(questions.length - 1, nextIndex));
      if (clamped === latestRef.current.currentIndex) return;
      flushActiveZoneDwell(true);
      const nextQ = questions[clamped];
      if (nextQ && telemetryEnabledRef.current) {
        const st = getOrCreateTelemetry(nextQ.id);
        st.visitCount += 1;
      }
      setCurrentIndex(clamped);
    },
    [questions, flushActiveZoneDwell, getOrCreateTelemetry],
  );

  const handleTelemetryZoneChange = useCallback(
    (zone: string | null, pointerType?: string) => {
      if (!telemetryEnabledRef.current || latestRef.current.finished || !currentQuestionId) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      lastActivityAtRef.current = now;
      const isFocused = document.visibilityState === 'visible' && document.hasFocus();
      const prevSession = activeZoneSessionRef.current;
      flushActiveZoneDwell(isFocused);
      if (zone && pointerType === 'mouse') {
        const st = getOrCreateTelemetry(currentQuestionId);
        st.modalities.add('mouse');
        if (zone.startsWith('opt:')) {
          const prevOpt = st.lastOptZone;
          const prevEnter = st.lastOptEnterAt ?? 0;
          if (prevOpt && prevOpt !== zone && now - prevEnter >= 120) {
            st.optionHoverAlternations += 1;
          }
          st.lastOptZone = zone;
          st.lastOptEnterAt = now;
        }
        if (isFocused) {
          activeZoneSessionRef.current = { qid: currentQuestionId, zone, startedAt: now };
        }
      } else if (prevSession) {
        activeZoneSessionRef.current = null;
      }
    },
    [currentQuestionId, flushActiveZoneDwell, getOrCreateTelemetry],
  );

  const handleTelemetryModality = useCallback(
    (modality: 'mouse' | 'touch' | 'keyboard') => {
      if (!telemetryEnabledRef.current || latestRef.current.finished || !currentQuestionId) return;
      lastActivityAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
      getOrCreateTelemetry(currentQuestionId).modalities.add(modality);
    },
    [currentQuestionId, getOrCreateTelemetry],
  );

  // Passive activity heartbeat (zero pointermove — only discrete user interactions)
  useEffect(() => {
    if (finished || showReport) return;
    const markActivity = () => {
      lastActivityAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    };
    const onBlur = () => flushActiveZoneDwell(true);
    window.addEventListener('pointerdown', markActivity, { passive: true });
    window.addEventListener('keydown', markActivity, { passive: true });
    window.addEventListener('wheel', markActivity, { passive: true });
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointerdown', markActivity);
      window.removeEventListener('keydown', markActivity);
      window.removeEventListener('wheel', markActivity);
      window.removeEventListener('blur', onBlur);
    };
  }, [finished, showReport, flushActiveZoneDwell]);

  // Auto-clear split media inspector when switching questions, viewing report, or exiting ExamWorkbench
  const prevQuestionIdRef = useRef(currentQuestionId);
  useEffect(() => {
    if (prevQuestionIdRef.current !== currentQuestionId) {
      prevQuestionIdRef.current = currentQuestionId;
      closeMediaInspector({ preserveScroll: false });
    }
  }, [currentQuestionId, closeMediaInspector]);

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

  // Timer tick (tracks exam elapsedSec + ref-based per-question timeSpentSec + L1 Active/Idle telemetry)
  useEffect(() => {
    if (finished || showReport || !currentQuestionId) return;
    const activeQid = currentQuestionId;
    let lastTick = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const timer = window.setInterval(() => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const rawDelta = Math.max(0, now - lastTick);
      lastTick = now;

      setElapsedSec((s) => s + 1);
      questionTimeSpentRef.current[activeQid] = (questionTimeSpentRef.current[activeQid] ?? 0) + 1;

      if (telemetryEnabledRef.current) {
        const st = getOrCreateTelemetry(activeQid);
        const isFocused = document.visibilityState === 'visible' && document.hasFocus();
        const isRecentlyActive = now - lastActivityAtRef.current <= 45_000;
        if (isFocused && isRecentlyActive && rawDelta <= 5_000) {
          st.activeMs += Math.min(rawDelta, 2_000);
        } else {
          st.idleMs += Math.min(rawDelta, 60_000);
          flushActiveZoneDwell(false);
        }
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [finished, showReport, currentQuestionId, getOrCreateTelemetry, flushActiveZoneDwell]);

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
      if (!currentQuestionId) return;
      const prevMap = latestRef.current.responses;
      const cur = prevMap[currentQuestionId] ?? { questionId: currentQuestionId };

      // M6 Answer-Change Audit: record objective selection revisions silently and locally
      let nextAnswerChanges = cur.answerChanges;
      if (
        patch.selectedKeys &&
        cur.selectedKeys &&
        cur.selectedKeys.length > 0 &&
        patch.selectedKeys.length > 0
      ) {
        const prevSorted = [...cur.selectedKeys].sort().join('|');
        const nextSorted = [...patch.selectedKeys].sort().join('|');
        if (prevSorted !== nextSorted) {
          nextAnswerChanges = [
            ...(cur.answerChanges ?? []),
            {
              atMs: Date.now(),
              from: [...cur.selectedKeys],
              to: [...patch.selectedKeys],
            },
          ].slice(-20);
        }
      }

      // Release B1: L2 Reading Latency (timeToFirstActionSec) & L3 Elimination Sequence Audit
      if (telemetryEnabledRef.current && !latestRef.current.finished) {
        lastActivityAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const st = getOrCreateTelemetry(currentQuestionId);
        const isSubstantiveAction =
          patch.selectedKeys !== undefined ||
          patch.eliminatedKeys !== undefined ||
          patch.fillText !== undefined ||
          patch.draftText !== undefined ||
          patch.blankValues !== undefined ||
          patch.partDrafts !== undefined ||
          patch.partFillValues !== undefined ||
          patch.partBlankValues !== undefined ||
          patch.checkedRubricIds !== undefined ||
          patch.partCheckedRubricIds !== undefined;
        if (isSubstantiveAction && st.timeToFirstActionSec === undefined) {
          st.timeToFirstActionSec = Math.round(st.activeMs / 1000);
        }
        if (patch.eliminatedKeys) {
          const prevElim = new Set(cur.eliminatedKeys ?? []);
          for (const key of patch.eliminatedKeys) {
            if (!prevElim.has(key) && !st.eliminationHistory.includes(key)) {
              st.eliminationHistory.push(key);
            }
          }
        }
      }

      const updatedResp: QuestionResponse = {
        ...cur,
        ...patch,
        ...(nextAnswerChanges ? { answerChanges: nextAnswerChanges } : {}),
        ...(questionTimeSpentRef.current[currentQuestionId]
          ? { timeSpentSec: questionTimeSpentRef.current[currentQuestionId] }
          : {}),
      };
      const nextMap = { ...prevMap, [currentQuestionId]: updatedResp };
      setResponses(nextMap);

      // Persist updated subjective rubric scores back to ExamAttemptRecord & sync wrongItems
      if (latestRef.current.finished) {
        const currentQ = questions.find((item) => item.id === currentQuestionId);
        const rubricTouched =
          patch.earnedMarks !== undefined ||
          patch.isCorrect !== undefined ||
          patch.checkedRubricIds !== undefined ||
          patch.partCheckedRubricIds !== undefined ||
          patch.partEarnedMarks !== undefined ||
          patch.rubricSelfGraded !== undefined;
        if (currentQ && rubricTouched) {
          const sourceExamId = currentQ.examId || exam.id;
          const isWrong = updatedResp.isCorrect === false;
          const isLowConf = updatedResp.confidence === 'guess';
          if (isWrong || isLowConf) {
            void recordQuestionOutcome(sourceExamId, currentQ, isWrong, isLowConf);
          } else if (updatedResp.isCorrect === true) {
            const wrongId = `${exam.courseId}:${sourceExamId}:${currentQ.id}`;
            const existingWrong = wrongItems.find((w) => w.id === wrongId && !w.resolved);
            if (existingWrong) {
              void toggleWrongResolved(wrongId, true);
            }
          }
        }
        const totalMarks = questions.reduce((s, q) => s + q.marks, 0);
        const earnedMarks = questions.reduce(
          (s, q) => s + (nextMap[q.id]?.earnedMarks ?? 0),
          0,
        );
        const record: ExamAttemptRecord = {
          id: latestRef.current.attemptId,
          examId: exam.id,
          courseId: exam.courseId,
          title: displayTitle,
          isCustomDrill: Boolean(customQuestions),
          passingPercent: exam.passingPercent,
          questionRefs: questions.map((q) => ({ examId: q.examId || exam.id, questionId: q.id })),
          mode: latestRef.current.mode,
          startedAt: latestRef.current.startedAt,
          finishedAt: finishedAtRef.current ?? new Date().toISOString(),
          elapsedSec: latestRef.current.elapsedSec,
          responses: mergeResponsesWithTimeSpent(nextMap),
          earnedMarks,
          totalMarks,
        };
        void saveExamAttempt(record);
      }
    },
    [
      currentQuestionId,
      questions,
      exam.id,
      exam.courseId,
      exam.passingPercent,
      displayTitle,
      customQuestions,
      mergeResponsesWithTimeSpent,
      saveExamAttempt,
      recordQuestionOutcome,
      wrongItems,
      toggleWrongResolved,
    ],
  );

  const handleCheckPractice = useCallback(() => {
    if (!currentQuestion) return;
    flushActiveZoneDwell(true);
    const telemetry = buildQuestionTelemetry(currentQuestion.id, currentQuestion, currentResp);
    const withTime: QuestionResponse = {
      ...currentResp,
      ...(questionTimeSpentRef.current[currentQuestion.id]
        ? { timeSpentSec: questionTimeSpentRef.current[currentQuestion.id] }
        : {}),
      ...(telemetry ? { telemetry } : {}),
    };
    const evaluated = evaluateQuestion(currentQuestion, withTime);
    setResponses((prev) => ({
      ...prev,
      [currentQuestion.id]: evaluated,
    }));
    const isWrong = evaluated.isCorrect === false;
    const isLowConf = evaluated.confidence === 'guess';
    if (isWrong || isLowConf) {
      void recordQuestionOutcome(currentQuestion.examId || exam.id, currentQuestion, isWrong, isLowConf);
    }
  }, [
    currentQuestion,
    currentResp,
    exam.id,
    recordQuestionOutcome,
    flushActiveZoneDwell,
    buildQuestionTelemetry,
  ]);

  const finalizeExam = useCallback(async () => {
    // BUG-10 FIX: Guard against duplicate submissions (e.g. clicking submit button twice or post-finish)
    if (submittingRef.current || latestRef.current.finished || questions.length === 0) return;
    submittingRef.current = true;
    try {
      const mergedResponses = mergeResponsesWithTimeSpent(latestRef.current.responses, true);
      const nextResponses: Record<string, QuestionResponse> = {};
      let earnedMarks = 0;
      const totalMarks = questions.reduce((s, q) => s + q.marks, 0);

      for (const q of questions) {
        const evaluated = evaluateQuestion(q, mergedResponses[q.id] ?? { questionId: q.id });
        nextResponses[q.id] = evaluated;
        earnedMarks += evaluated.earnedMarks ?? 0;
        const isWrong = evaluated.isCorrect === false;
        const isLowConf = evaluated.confidence === 'guess';
        if (isWrong || isLowConf) {
          await recordQuestionOutcome(q.examId || exam.id, q, isWrong, isLowConf);
        }
      }

      const finishedAtIso = new Date().toISOString();
      finishedAtRef.current = finishedAtIso;
      setResponses(nextResponses);
      setFinished(true);
      setShowReport(true);
      setConfirmSubmitOpen(false);

      const record: ExamAttemptRecord = {
        id: attemptId,
        examId: exam.id,
        courseId: exam.courseId,
        title: displayTitle,
        isCustomDrill: Boolean(customQuestions),
        passingPercent: exam.passingPercent,
        questionRefs: questions.map((q) => ({ examId: q.examId || exam.id, questionId: q.id })),
        mode,
        startedAt,
        finishedAt: finishedAtIso,
        elapsedSec,
        responses: nextResponses,
        earnedMarks,
        totalMarks,
      };
      await saveExamAttempt(record);
      if (persistable) {
        skipPersistOnUnmountRef.current = true;
        await clearExamDraftState(draftExamId);
      }
      showToast(
        locale === 'en'
          ? 'Exam submitted. Diagnostic report is ready.'
          : '交卷完成，已生成考情诊断报告',
      );
    } finally {
      submittingRef.current = false;
    }
  }, [
    questions,
    mergeResponsesWithTimeSpent,
    exam.id,
    draftExamId,
    exam.courseId,
    exam.passingPercent,
    displayTitle,
    customQuestions,
    attemptId,
    mode,
    startedAt,
    elapsedSec,
    persistable,
    locale,
    recordQuestionOutcome,
    saveExamAttempt,
    clearExamDraftState,
    showToast,
  ]);

  // Layer-2 Exam Keyboard Routing via central shortcuts registry (preserves 5 options: 1–5 / A–E; 6–0 & Shift+F stay silent)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmSubmitOpen || scratchpadOpen) return;

      const target = e.target as HTMLElement | null;
      const activeEl = document.activeElement as HTMLElement | null;
      if (target?.getAttribute('role') === 'separator') return;
      if (
        activeEl?.closest('[data-testid="context-drawer"], [data-sk-popover="true"]')
      ) {
        return;
      }

      if (matchesShortcutAction(e, 'toggle-shortcut-help', shortcutBindings)) {
        if (isShortcutBlockedTarget(e, { allowWhenDialogOpen: shortcutsOpen })) return;
        const otherModal = document.querySelector(
          '[role="dialog"]:not([data-testid="exam-shortcuts-dialog"]), [role="alertdialog"]',
        );
        if (otherModal) return;
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      if (shortcutsOpen || showReport || exitDialogOpen) return;
      if (isShortcutBlockedTarget(e)) return;

      if (matchesShortcutAction(e, 'exam-next', shortcutBindings)) {
        e.preventDefault();
        navigateToQuestion(latestRef.current.currentIndex + 1);
        return;
      }

      if (matchesShortcutAction(e, 'exam-prev', shortcutBindings)) {
        e.preventDefault();
        navigateToQuestion(latestRef.current.currentIndex - 1);
        return;
      }

      if (matchesShortcutAction(e, 'exam-flag', shortcutBindings)) {
        e.preventDefault();
        updateCurrentResponse({ flagged: !currentResp.flagged });
        return;
      }

      const noMods = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
      if (noMods && e.key.toLowerCase() === 'enter' && mode === 'practice' && !currentResp.submitted) {
        if (
          target?.closest(
            'button, a, summary, [role="button"], [role="menuitem"], [role="option"]',
          )
        ) {
          return;
        }
        e.preventDefault();
        handleCheckPractice();
        return;
      }

      if (
        currentQuestion &&
        isObjectiveType(currentQuestion.type) &&
        currentQuestion.options
      ) {
        const isLocked =
          finished || (mode === 'practice' && Boolean(currentResp.submitted));
        if (isLocked) return;

        for (let optIdx = 0; optIdx < 5; optIdx++) {
          const actionId = `exam-option-${optIdx + 1}` as ShortcutActionId;
          if (!matchesShortcutAction(e, actionId, shortcutBindings)) continue;
          const targetOpt = currentQuestion.options[optIdx];
          if (!targetOpt) return;
          e.preventDefault();
          handleTelemetryModality('keyboard');
          const curSel = currentResp.selectedKeys ?? [];
          if (currentQuestion.type === 'multi_choice') {
            const next = curSel.includes(targetOpt.key)
              ? curSel.filter((k) => k !== targetOpt.key)
              : [...curSel, targetOpt.key];
            updateCurrentResponse({ selectedKeys: next });
          } else {
            updateCurrentResponse({ selectedKeys: [targetOpt.key] });
          }
          return;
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
    exitDialogOpen,
    showReport,
    questions.length,
    currentQuestion,
    currentResp,
    mode,
    finished,
    navigateToQuestion,
    handleTelemetryModality,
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
  const prevKeyLabel = shortcutBindings['exam-prev']
    ? formatCombo(shortcutBindings['exam-prev'])
    : '←';
  const nextKeyLabel = shortcutBindings['exam-next']
    ? formatCombo(shortcutBindings['exam-next'])
    : '→';

  // BUG-10 FIX: Graceful empty-exam fallback instead of crashing when questions array is empty
  if (questions.length === 0 || !currentQuestion) {
    return (
      <div className="min-h-screen bg-background sk-drawer-aware-main flex flex-col items-center justify-center p-6 text-center space-y-4">
        <h2 className="text-lg font-semibold text-foreground">{displayTitle}</h2>
        <p className="text-sm text-muted-foreground">
          {locale === 'en'
            ? 'This exam currently contains no questions.'
            : '当前试卷暂无可用题目。'}
        </p>
        <Button size="sm" variant="outline" onClick={() => navigate({ view: 'dashboard' })}>
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          {locale === 'en' ? 'Back to overview' : '返回课程总览'}
        </Button>
      </div>
    );
  }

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
            data-testid="exam-exit-btn"
            onClick={handleExitExam}
            className="shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
            {locale === 'en' ? 'Exit' : '退出'}
          </Button>
          <span className="truncate text-sm font-semibold text-foreground">
            {displayTitle}
          </span>
          <PageInfoButton
            data-testid="exam-info-btn"
            title={locale === 'en' ? 'Exam & Practice Workbench' : '模拟考试与随堂练习台'}
            summary={
              locale === 'en'
                ? 'Switch between instant-feedback Practice mode and timed Mock Exam mode, then review deep diagnostic reports without leaving the workspace.'
                : '支持「随堂练习（逐题核对）」与「全真模拟（计时交卷）」双模式，交卷后自动生成多维诊断报告并可在右侧抽屉逐题复盘。'
            }
            steps={
              locale === 'en'
                ? [
                    'Mark confidence ("Confident / Unsure / Guess") so lucky guesses are captured into your weakness queue.',
                    'After submitting, click any item in the diagnostic table or chart bars to inspect the original question in the side drawer.',
                    'Use "Retry Missed Items" to generate an instant focused drill from missed or low-confidence questions.',
                  ]
                : [
                    '作答时标记把握度（确定 / 犹豫 / 蒙的），系统会自动把「低把握蒙对」纳入薄弱队列防虚假熟练。',
                    '交卷报告中点击任意题目或图表柱条，直接在右侧抽屉回看原题、作答快照与解析，不丢失报告筛选状态。',
                    '点击「错题专项重刷」可一键抽出本次失分与存疑题目立即复练。',
                  ]
            }
            tips={
              locale === 'en'
                ? ['Use Left/Right arrow keys to navigate questions and click the keyboard icon for all exam shortcuts.']
                : ['使用左右方向键切换题目，点击顶栏键盘图标可查看全部做题快捷键。']
            }
          />
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Practice / Timed Exam Switcher (Visible on both Mobile & Desktop) */}
          {!finished && (
            <SegmentedControl<'practice' | 'exam'>
              data-testid="exam-mode-switcher"
              ariaLabel={locale === 'en' ? 'Exam session mode' : '答题模式切换'}
              size="xs"
              value={mode}
              onChange={setMode}
              items={[
                {
                  id: 'practice',
                  label: locale === 'en' ? 'Practice' : '练习',
                  'data-testid': 'exam-mode-practice-btn',
                },
                {
                  id: 'exam',
                  label: locale === 'en' ? 'Exam' : '模考',
                  'data-testid': 'exam-mode-exam-btn',
                },
              ]}
            />
          )}

          {/* Anti-AFK Global Study Focus Timer */}
          <StudyFocusTimerBadge
            scene="exam"
            compact
            data-testid="exam-focus-timer-badge"
          />

          {/* Calm Timer */}
          <div
            className={cn(
              'inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle px-2 py-1 font-mono text-xs tabular-nums whitespace-nowrap',
              isWarnTime && 'border-sem-warn/50 bg-sem-warn-soft text-sem-warn font-semibold',
              isCriticalTime && 'border-sem-core/50 bg-sem-core-soft text-sem-core font-semibold',
            )}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            {hideTimer ? (
              <span>{locale === 'en' ? 'Hidden' : '已隐藏'}</span>
            ) : (
              <span>
                {mode === 'exam'
                  ? locale === 'en'
                    ? `${formatTimer(remainingSec)} left`
                    : `剩余 ${formatTimer(remainingSec)}`
                  : formatTimer(elapsedSec)}
              </span>
            )}
            <button
              type="button"
              onClick={() => setHideTimer((v) => !v)}
              title={locale === 'en' ? 'Show/hide timer' : '显示/隐藏计时器'}
              aria-label={
                locale === 'en'
                  ? hideTimer
                    ? 'Show timer'
                    : 'Hide timer'
                  : hideTimer
                    ? '显示计时器'
                    : '隐藏计时器'
              }
              className="ml-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {hideTimer ? (
                <Eye className="h-3 w-3" strokeWidth={1.75} />
              ) : (
                <EyeOff className="h-3 w-3" strokeWidth={1.75} />
              )}
            </button>
          </div>

          <Button
            size="icon"
            variant="ghost"
            onClick={() => setScratchpadOpen(true)}
            title={locale === 'en' ? 'Exam scratchpad' : '数字草稿纸'}
            aria-label={locale === 'en' ? 'Open scratchpad' : '打开草稿纸'}
            className="hidden sm:inline-flex"
          >
            <NotebookPen className="h-4 w-4" strokeWidth={1.75} />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            onClick={() => setShortcutsOpen(true)}
            title={locale === 'en' ? 'Keyboard shortcuts (?)' : '快捷键说明 (?)'}
            aria-label={locale === 'en' ? 'View keyboard shortcuts' : '查看快捷键'}
            className="hidden sm:inline-flex"
          >
            <Keyboard className="h-4 w-4" strokeWidth={1.75} />
          </Button>

          {!finished ? (
            <>
              {persistable && (summary.answered > 0 || elapsedSec >= 3) && (
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => void handleRestartExam()}
                  title={
                    locale === 'en'
                      ? 'Clear progress and restart exam'
                      : '清空进度并重新开始本卷'
                  }
                  aria-label={locale === 'en' ? 'Restart exam' : '重新开始本卷'}
                  className="hidden sm:inline-flex"
                >
                  <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
                </Button>
              )}
              <Button size="xs" onClick={() => setConfirmSubmitOpen(true)}>
                <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span className="hidden sm:inline">
                  {locale === 'en' ? t('exam.submitExam') : '交卷结算'}
                </span>
                <span className="sm:hidden">{locale === 'en' ? 'Submit' : '交卷'}</span>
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
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {locale === 'en' ? t('exam.retakeExam') : '再刷一次'}
                </Button>
              )}
              <Button
                size="xs"
                variant={showReport ? 'outline' : 'default'}
                onClick={() => setShowReport((v) => !v)}
              >
                {showReport
                  ? locale === 'en'
                    ? 'Review questions'
                    : '逐题复盘'
                  : locale === 'en'
                    ? 'View report'
                    : '诊断报告'}
              </Button>
            </div>
          )}
        </div>
      </header>

      {/* Main Stage or Post-Exam Diagnostic Workspace */}
      {showReport ? (
        <ExamDiagnosticWorkspace
          examId={exam.id}
          currentAttemptId={attemptId}
          title={displayTitle}
          questions={questions}
          responses={responses}
          elapsedSec={elapsedSec}
          passingPercent={exam.passingPercent}
          onReviewAll={() => setShowReport(false)}
          onJumpToQuestion={(qid) => {
            const targetQ = questions.find((q) => q.id === qid);
            openQuestionDrawer({
              examId: exam.id,
              questionId: qid,
              question: targetQ,
              examTitle: displayTitle,
              response: responses[qid],
              attemptId,
              revealSolution: true,
            });
          }}
          onRetryWrong={(wrongQs) => {
            navigate({
              view: 'exam',
              examId: exam.id,
              customTitle:
                locale === 'en'
                  ? `${displayTitle} · Mistakes & Low-Confidence Drill`
                  : `${displayTitle} · 错题与存疑专项重刷`,
              customQuestions: wrongQs,
            });
          }}
        />
      ) : (
        <MediaSplitLayout active={!showReport}>
          <div
            className={cn(
              'mx-auto grid max-w-6xl grid-cols-1 gap-6',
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
                    <History className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span>
                      {locale === 'en' ? (
                        <>
                          Resumed your unfinished {mode === 'exam' ? 'timed exam' : 'practice'}{' '}
                          draft (
                          <span className="font-mono tabular-nums">
                            {summary.answered}/{questions.length}
                          </span>{' '}
                          answered · elapsed{' '}
                          <span className="font-mono tabular-nums">
                            {formatTimer(elapsedSec)}
                          </span>
                          )
                        </>
                      ) : (
                        <>
                          已自动恢复上次未完成的{mode === 'exam' ? '全真模考' : '随堂练习'}
                          进度（已答{' '}
                          <span className="font-mono tabular-nums">
                            {summary.answered}/{questions.length}
                          </span>{' '}
                          题 · 用时{' '}
                          <span className="font-mono tabular-nums">
                            {formatTimer(elapsedSec)}
                          </span>
                          ）
                        </>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button size="xs" variant="outline" onClick={() => void handleRestartExam()}>
                      <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                      {locale === 'en' ? 'Restart exam' : '重新开始本卷'}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setResumedBannerOpen(false)}
                    >
                      {locale === 'en' ? 'Dismiss' : '知道了'}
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
                onTelemetryZoneChange={handleTelemetryZoneChange}
                onTelemetryModality={handleTelemetryModality}
              />

              {/* Bottom Prev / Next Bar */}
              <div className="flex items-center justify-between border-t border-border pt-4">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={currentIndex === 0}
                  onClick={() => navigateToQuestion(currentIndex - 1)}
                >
                  <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
                  {locale === 'en'
                    ? `${t('exam.prevQuestion')} (${prevKeyLabel})`
                    : `上一题 (${prevKeyLabel})`}
                </Button>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {locale === 'en'
                    ? `Answered ${summary.answered} / ${questions.length} · Flagged ${summary.flagged}`
                    : `已作答 ${summary.answered} / ${questions.length} · 标旗 ${summary.flagged}`}
                </span>
                <Button
                  variant={currentIndex === questions.length - 1 ? 'soft' : 'secondary'}
                  size="sm"
                  onClick={() => {
                    if (currentIndex === questions.length - 1) {
                      if (finished) {
                        setShowReport(true);
                      } else {
                        setConfirmSubmitOpen(true);
                      }
                    } else {
                      navigateToQuestion(currentIndex + 1);
                    }
                  }}
                >
                  {currentIndex === questions.length - 1
                    ? finished
                      ? locale === 'en'
                        ? 'View diagnostic report'
                        : '查看诊断报告'
                      : locale === 'en'
                        ? 'Finish & submit'
                        : '完成并交卷'
                    : locale === 'en'
                      ? `${t('exam.nextQuestion')} (${nextKeyLabel})`
                      : `下一题 (${nextKeyLabel})`}
                  <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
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
                <h3 className="text-xs font-semibold text-foreground">
                  {locale === 'en' ? 'Question Navigator' : '答题卡导航'}
                </h3>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {summary.answered}/{questions.length}
                </span>
              </div>

              {/* Filter Tabs */}
              <SegmentedControl<'all' | 'unanswered' | 'flagged'>
                size="xs"
                ariaLabel={locale === 'en' ? 'Question palette filter' : '答题卡筛选'}
                className="w-full [&>button]:flex-1"
                value={paletteFilter}
                onChange={setPaletteFilter}
                items={[
                  {
                    id: 'all',
                    label: locale === 'en' ? `All ${questions.length}` : `全部 ${questions.length}`,
                  },
                  {
                    id: 'unanswered',
                    label:
                      locale === 'en'
                        ? `Unanswered ${summary.unanswered}`
                        : `未答 ${summary.unanswered}`,
                  },
                  {
                    id: 'flagged',
                    label:
                      locale === 'en'
                        ? `Flagged ${summary.flagged}`
                        : `标旗 ${summary.flagged}`,
                  },
                ]}
              />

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
                      onClick={() => navigateToQuestion(idx)}
                      aria-label={locale === 'en' ? `Question ${idx + 1}` : `第 ${idx + 1} 题`}
                      className={cn(
                        'relative flex h-9 items-center justify-center rounded-lg border font-mono text-xs tabular-nums transition-all cursor-pointer',
                        styleCls,
                        isCur && 'ring-2 ring-primary ring-offset-1 ring-offset-surface',
                      )}
                    >
                      {idx + 1}
                      {flagged && (
                        <Flag
                          className="absolute -right-1 -top-1 h-3 w-3 fill-sem-warn text-sem-warn"
                          strokeWidth={1.75}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="flex flex-wrap gap-2 border-t border-border pt-3 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-primary-soft border border-primary/50" />
                  {locale === 'en' ? 'Answered' : '已答'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-sm bg-surface-subtle border border-border" />
                  {locale === 'en' ? 'Unanswered' : '未答'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Flag
                    className="h-2.5 w-2.5 fill-sem-warn text-sem-warn"
                    strokeWidth={1.75}
                  />
                  {locale === 'en' ? 'Flagged' : '标旗'}
                </span>
              </div>

              {!finished && (
                <Button
                  className="w-full"
                  size="sm"
                  variant="outline"
                  onClick={() => setConfirmSubmitOpen(true)}
                >
                  {locale === 'en' ? 'Submit & generate report' : '交卷并生成诊断报告'}
                </Button>
              )}
            </aside>
          </div>
        </MediaSplitLayout>
      )}

      {/* Failsafe Submission Gate Dialog */}
      <Dialog open={confirmSubmitOpen} onOpenChange={setConfirmSubmitOpen}>
        <DialogContent size="narrow">
          <DialogTitle className="pr-8">
            {locale === 'en' ? 'Submit exam and grade responses?' : '确认交卷并结算成绩？'}
          </DialogTitle>
          <DialogDescription className="mt-1.5">
            {locale === 'en'
              ? 'Submitting locks your answers and generates a concept and cognitive-level diagnostic report (you can still self-grade subjective rubrics during review).'
              : '交卷后将锁定本轮作答并生成知识点与认知能力诊断报告（主观题可在复盘中继续勾选 Rubric 自评）。'}
          </DialogDescription>
          <div className="mt-4 grid grid-cols-3 gap-2.5 text-center tabular-nums">
            <div className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="text-lg font-bold text-primary">{summary.answered}</div>
              <div className="text-[11px] text-muted-foreground">
                {locale === 'en' ? 'Answered' : '已作答'}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="text-lg font-bold text-sem-core">{summary.unanswered}</div>
              <div className="text-[11px] text-muted-foreground">
                {locale === 'en' ? 'Unanswered' : '未作答'}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="text-lg font-bold text-sem-warn">{summary.flagged}</div>
              <div className="text-[11px] text-muted-foreground">
                {locale === 'en' ? 'Flagged' : '存疑标旗'}
              </div>
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmSubmitOpen(false)}>
              {locale === 'en' ? 'Keep checking' : '继续检查'}
            </Button>
            <Button onClick={() => void finalizeExam()}>
              {locale === 'en' ? 'Confirm submit' : '确认交卷'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Scratchpad Modal (Domain-Neutral Cross-Disciplinary Copy) */}
      <Dialog open={scratchpadOpen} onOpenChange={setScratchpadOpen}>
        <DialogContent size="narrow">
          <DialogTitle className="pr-8">
            {locale === 'en' ? 'Exam Scratchpad' : '数字草稿纸 · Exam Scratchpad'}
          </DialogTitle>
          <DialogDescription className="mt-1">
            {locale === 'en'
              ? 'Jot down intermediate calculations, outline key reasoning steps, or record option elimination notes. Preserved throughout this session.'
              : '用于列提纲、演算中间步骤、记录边界条件或整理排除依据，本场考试期间保持不清空。'}
          </DialogDescription>
          <textarea
            rows={8}
            value={scratchpadText}
            onChange={(e) => setScratchpadText(e.target.value)}
            placeholder={
              locale === 'en'
                ? 'e.g. Constraints -> Eliminate A & C -> Verify edge case -> Final outline...'
                : '例如：核心约束 -> 排除 A/C 理由 -> 核对边界条件 -> 简答要点提纲…'
            }
            className="mt-3 w-full rounded-lg border border-border bg-background p-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
          />
        </DialogContent>
      </Dialog>

      {/* Shortcuts Help Modal */}
      <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
        <DialogContent size="standard" data-testid="exam-shortcuts-dialog">
          <DialogTitle className="pr-8">
            {locale === 'en' ? 'Exam Keyboard Shortcuts' : '刷题快捷键一览'}
          </DialogTitle>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            {[
              [
                '1–5 / A–E',
                locale === 'en' ? 'Select or toggle option' : '选择或勾选选项',
              ],
              [
                shortcutBindings['exam-next']
                  ? `${formatCombo(shortcutBindings['exam-next'])} / →`
                  : '→',
                locale === 'en' ? 'Next question' : '跳转下一题',
              ],
              [
                shortcutBindings['exam-prev']
                  ? `${formatCombo(shortcutBindings['exam-prev'])} / ←`
                  : '←',
                locale === 'en' ? 'Previous question' : '返回上一题',
              ],
              [
                formatCombo(shortcutBindings['exam-flag']),
                locale === 'en' ? 'Flag / unflag question' : '标记/取消存疑标旗',
              ],
              [
                'Enter',
                locale === 'en' ? 'Check answer in practice mode' : '随堂模式下检查本题',
              ],
              [
                'Esc',
                locale === 'en'
                  ? 'Close source drawer / media zoom'
                  : '收起溯源抽屉 / 对照大图',
              ],
              [
                locale === 'en' ? 'Right-click option' : '右键选项',
                locale === 'en' ? 'Strike out / restore distractor' : '划除/恢复干扰项',
              ],
              [
                formatCombo(shortcutBindings['toggle-shortcut-help']),
                locale === 'en' ? 'Toggle this shortcuts overlay' : '打开/关闭本快捷键浮层',
              ],
            ].map(([k, desc]) => (
              <div
                key={desc}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle px-3 py-2"
              >
                <span className="text-muted-foreground">{desc}</span>
                <Badge variant="default" className="font-mono shrink-0">
                  {k}
                </Badge>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <SupportiveExitDialog
        open={exitDialogOpen}
        onOpenChange={setExitDialogOpen}
        context="exam"
        activeSec={exitSnapshot.activeSec}
        completedCount={exitSnapshot.completedCount}
        remainingCount={exitSnapshot.remainingCount}
        onContinue={() => setExitDialogOpen(false)}
        onConfirmExit={performExitExam}
      />
    </div>
  );
}
