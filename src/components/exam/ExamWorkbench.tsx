import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type * as React from 'react';
import * as HoverCard from '@radix-ui/react-hover-card';
import {
  ArrowLeft,
  Calculator,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  FileBarChart2,
  History,
  LayoutGrid,
  Maximize2,
  NotebookPen,
  PanelTop,
  PauseCircle,
  RotateCcw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type { CompiledExam, CompiledQuestion } from '@schema/index';
import {
  clearExamScratchpads,
  type ExamAttemptRecord,
  type ExamDraftRecord,
  type QuestionResponse,
} from '@/engine/db';
import { AI_CONFIG_CHANGE_EVENT, loadAiConfig } from '@/engine/ai-config';
import { useStudy } from '@/engine/study-context';
import {
  deriveContestedOptionPair,
  normalizeQuestionTelemetry,
  type QuestionTelemetry,
  type TelemetryInputModality,
} from '@/lib/exam-telemetry';
import {
  formatFocusDuration,
  formatHumanFocusDuration,
  resolveExamQuestionIdleLimitSec,
  type StudyFocusClock,
} from '@/lib/study-focus-timer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DoubtTriangleFlagIcon } from '@/components/ui/doubt-triangle-flag-icon';
import { PageInfoButton } from '@/components/ui/page-info-button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import {
  SupportiveExitDialog,
  shouldPromptSupportiveExit,
} from '@/components/ui/supportive-exit-dialog';
import { GlobalPreferencesCluster } from '@/components/shell/GlobalPreferencesCluster';
import { MediaSplitLayout } from '@/components/study/MediaInspector';
import { ExamBriefingDialog } from './ExamBriefingDialog';
import { FloatingCalculatorWindow } from './FloatingCalculatorWindow';
import { QuestionCard } from './QuestionCard';
import { ExamDiagnosticWorkspace } from './ExamDiagnosticWorkspace';
import { ScratchpadDrawer, type ScratchpadPendingInsert } from './ScratchpadDrawer';
import { evaluateQuestion, hasQuestionAnswer } from './grading';
import { useI18n, type UiLocale } from '@/lib/i18n';
import {
  formatShortcutCombo,
  isShortcutBlockedTarget,
  matchesShortcutAction,
  useShortcutBindings,
  type ShortcutActionId,
} from '@/lib/shortcuts';
import { cn, formatTimer, isObjectiveType } from '@/lib/utils';

type ExamNavAvoidanceMode = 'collapse-top-strip' | 'auto-hide-drawer';

const EXAM_SCRATCHPAD_WIDTH_KEY = 'scholarkit:exam-scratchpad-width:v1';
const EXAM_NAV_AVOIDANCE_KEY = 'scholarkit:exam-nav-avoidance-mode:v1';
const DEFAULT_SCRATCHPAD_WIDTH_PX = 460;

function loadStoredScratchpadWidth(): number {
  if (typeof window === 'undefined') return DEFAULT_SCRATCHPAD_WIDTH_PX;
  try {
    const raw = window.localStorage.getItem(EXAM_SCRATCHPAD_WIDTH_KEY);
    if (!raw) return DEFAULT_SCRATCHPAD_WIDTH_PX;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 320 && parsed <= 1400) {
      return Math.round(parsed);
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SCRATCHPAD_WIDTH_PX;
}

function loadStoredNavAvoidanceMode(): ExamNavAvoidanceMode {
  if (typeof window === 'undefined') return 'collapse-top-strip';
  try {
    const raw = window.localStorage.getItem(EXAM_NAV_AVOIDANCE_KEY);
    if (raw === 'auto-hide-drawer' || raw === 'collapse-top-strip') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'collapse-top-strip';
}

function formatIdleThresholdLabel(seconds: number, locale: UiLocale): string {
  const safeSec = Math.max(1, Math.round(seconds));
  const mins = Math.floor(safeSec / 60);
  const remSec = safeSec % 60;
  if (locale === 'en') {
    if (mins === 0) return `${safeSec}s`;
    return remSec === 0 ? `${mins} min (${safeSec}s)` : `${mins}m ${remSec}s`;
  }
  if (mins === 0) return `${safeSec} 秒`;
  return remSec === 0 ? `${mins} 分钟（${safeSec} 秒）` : `${mins} 分 ${remSec} 秒`;
}

/**
 * Isolated single merged Exam + Focus clock pill.
 * Subscribes directly to `StudyFocusClock` via `useSyncExternalStore` so 1Hz focus updates
 * never trigger unnecessary re-renders of the full `ExamWorkbench`.
 */
function ExamUnifiedClockPill({
  clock,
  mode,
  elapsedSec,
  remainingSec,
  hideTimer,
  isWarnTime,
  isCriticalTime,
  onToggleHideTimer,
  locale,
}: {
  clock: StudyFocusClock;
  mode: 'practice' | 'exam';
  elapsedSec: number;
  remainingSec: number;
  hideTimer: boolean;
  isWarnTime: boolean;
  isCriticalTime: boolean;
  onToggleHideTimer: () => void;
  locale: UiLocale;
}) {
  const isEn = locale === 'en';
  const snapshot = useSyncExternalStore(
    clock.subscribe,
    () => clock.getSnapshot(),
    () => clock.getSnapshot(),
  );

  const isRunning = snapshot.status === 'running';
  const isIdlePaused = snapshot.status === 'idle_paused';

  const statusText = isRunning
    ? isEn
      ? 'Focused'
      : '专注中'
    : isIdlePaused
      ? isEn
        ? 'Paused (idle)'
        : '空闲暂停'
      : isEn
        ? 'Paused (away)'
        : '切出暂停';

  const formattedSession = formatFocusDuration(snapshot.sessionActiveSec);
  const formattedToday = formatHumanFocusDuration(snapshot.todayTotalSec, locale);
  const formattedIdleLimit = formatIdleThresholdLabel(snapshot.idleThresholdSec, locale);

  return (
    <HoverCard.Root openDelay={150} closeDelay={120}>
      <HoverCard.Trigger asChild>
        <div
          data-testid="exam-unified-clock"
          data-focus-status={snapshot.status}
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-surface-subtle px-2.5 font-mono text-xs tabular-nums whitespace-nowrap transition-colors',
            isWarnTime && 'border-sem-warn/50 bg-sem-warn-soft text-sem-warn font-semibold',
            isCriticalTime && 'border-sem-core/50 bg-sem-core-soft text-sem-core font-semibold',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'inline-block h-1.5 w-1.5 shrink-0 rounded-full',
              isRunning
                ? 'bg-sem-ok animate-pulse motion-reduce:animate-none'
                : isIdlePaused
                  ? 'bg-sem-warn'
                  : 'bg-muted-foreground/55',
            )}
          />
          {isRunning ? (
            <Clock className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.75} />
          ) : (
            <PauseCircle className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.75} />
          )}
          <span>
            {hideTimer
              ? isEn
                ? 'Hidden'
                : '已隐藏'
              : mode === 'exam'
                ? isEn
                  ? `${formatTimer(remainingSec)} left`
                  : `剩余 ${formatTimer(remainingSec)}`
                : formatTimer(elapsedSec)}
          </span>
          <button
            type="button"
            data-testid="exam-clock-visibility-toggle"
            onClick={() => {
              clock.recordActivity();
              onToggleHideTimer();
            }}
            title={isEn ? 'Show/hide timer' : '显示/隐藏计时器'}
            aria-label={
              isEn
                ? hideTimer
                  ? 'Show timer'
                  : 'Hide timer'
                : hideTimer
                  ? '显示计时器'
                  : '隐藏计时器'
            }
            className="ml-0.5 inline-flex items-center text-muted-foreground hover:text-foreground cursor-pointer"
          >
            {hideTimer ? (
              <Eye className="h-3 w-3" strokeWidth={1.75} />
            ) : (
              <EyeOff className="h-3 w-3" strokeWidth={1.75} />
            )}
          </button>
        </div>
      </HoverCard.Trigger>

      <HoverCard.Portal>
        <HoverCard.Content
          sideOffset={8}
          align="end"
          data-testid="exam-unified-clock-hovercard"
          className="z-[55] w-72 rounded-xl border border-border bg-surface p-3 text-left text-xs text-foreground shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
            <span className="font-semibold text-foreground">
              {isEn ? 'Exam & Focus Clock' : '考场与专注融合时钟'}
            </span>
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium',
                isRunning
                  ? 'bg-sem-ok-soft text-sem-ok'
                  : isIdlePaused
                    ? 'bg-sem-warn-soft text-sem-warn'
                    : 'bg-surface-subtle text-muted-foreground',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  isRunning
                    ? 'bg-sem-ok'
                    : isIdlePaused
                      ? 'bg-sem-warn'
                      : 'bg-muted-foreground/60',
                )}
              />
              {statusText}
            </span>
          </div>

          <div className="mt-2 space-y-1.5 text-[11.5px] tabular-nums">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>
                {mode === 'exam'
                  ? isEn
                    ? 'Exam remaining / elapsed'
                    : '本卷剩余 / 已用'
                  : isEn
                    ? 'Exam elapsed'
                    : '本卷已用时间'}
              </span>
              <span className="font-mono font-semibold text-foreground">
                {mode === 'exam'
                  ? `${formatTimer(remainingSec)} / ${formatTimer(elapsedSec)}`
                  : formatTimer(elapsedSec)}
              </span>
            </div>

            <div className="flex items-center justify-between text-muted-foreground">
              <span>{isEn ? 'Verified focus (session)' : '本次有效专注'}</span>
              <span className="font-mono font-semibold text-foreground">{formattedSession}</span>
            </div>

            <div className="flex items-center justify-between text-muted-foreground">
              <span>{isEn ? 'Today cumulative focus' : '今日累计专注'}</span>
              <span className="font-semibold text-foreground">{formattedToday}</span>
            </div>

            <div className="flex items-center justify-between text-muted-foreground">
              <span>{isEn ? 'Long-thinking allowance' : '本题长考保护上限'}</span>
              <span className="font-mono font-medium text-primary">{formattedIdleLimit}</span>
            </div>
          </div>

          <div className="mt-2.5 flex items-start gap-1.5 border-t border-border/65 pt-2 text-[11px] leading-relaxed text-muted-foreground">
            <ShieldCheck
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-ok"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>
              {isEn
                ? 'Adapts idle allowance per question type, grants 90s visible blur grace, and retroactively credits silent thinking when you answer.'
                : '按题型自动放宽长考静思上限，切出可见窗口保留 90 秒宽限，并在作答本题时自动回溯补记思考时长。'}
            </span>
          </div>
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}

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
    studyFocusClock,
    setExamQuestionIdleLimitSec,
    creditExamLongThinking,
    setStrictExamMode,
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
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [scratchpadWidth, setScratchpadWidth] = useState<number>(() =>
    loadStoredScratchpadWidth(),
  );
  const [scratchTextEditing, setScratchTextEditing] = useState(false);
  const [pendingCalcInsert, setPendingCalcInsert] = useState<ScratchpadPendingInsert | null>(null);
  const [scratchpadClearRev, setScratchpadClearRev] = useState(0);
  const [navAvoidanceMode, setNavAvoidanceMode] = useState<ExamNavAvoidanceMode>(() =>
    loadStoredNavAvoidanceMode(),
  );
  const [avoidancePopoverOpen, setAvoidancePopoverOpen] = useState(false);
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false,
  );
  const [scratchpadText, setScratchpadText] = useState(() => initialDraft?.scratchpadText ?? '');
  const pendingInsertTimerRef = useRef<number | null>(null);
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
    await clearExamScratchpads(exam.courseId, draftExamId).catch(() => {});
    setScratchpadClearRev((rev) => rev + 1);
    setResponses({});
    setCurrentIndex(0);
    setElapsedSec(0);
    setHideTimer(false);
    setScratchpadText('');
    setCalcOpen(false);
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
  }, [clearExamDraftState, draftExamId, exam.courseId, exam.id, getOrCreateTelemetry, locale, questions, resetFocusSession, showToast]);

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

  const isStrictExam = mode === 'exam' && !finished && !showReport;

  // Sync strictExamMode into global StudyContext (gates SelectionAskBar & AI Tutor hotkey)
  useEffect(() => {
    setStrictExamMode(isStrictExam);
  }, [isStrictExam, setStrictExamMode]);

  // Track browser Fullscreen API state and cleanly exit fullscreen + strict mode on unmount
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncFullscreen = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      setStrictExamMode(false);
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      }
      if (pendingInsertTimerRef.current !== null) {
        window.clearTimeout(pendingInsertTimerRef.current);
        pendingInsertTimerRef.current = null;
      }
    };
  }, [setStrictExamMode]);

  // Sync per-question adaptive long-thinking idle threshold to StudyFocusClock
  useEffect(() => {
    if (finished || showReport || !currentQuestion) {
      setExamQuestionIdleLimitSec(null, null);
      return;
    }
    const limitSec = resolveExamQuestionIdleLimitSec(currentQuestion);
    setExamQuestionIdleLimitSec(limitSec, currentQuestion.id);
  }, [finished, showReport, currentQuestion, setExamQuestionIdleLimitSec]);

  useEffect(() => {
    return () => {
      setExamQuestionIdleLimitSec(null, null);
    };
  }, [setExamQuestionIdleLimitSec]);

  const handleToggleBrowserFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const handleModeChangeRequest = useCallback(
    (nextMode: 'practice' | 'exam') => {
      if (nextMode === mode) return;
      if (nextMode === 'exam') {
        setBriefingOpen(true);
        return;
      }
      setMode('practice');
      setStrictExamMode(false);
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      }
    },
    [mode, setStrictExamMode],
  );

  const handleConfirmStrictExam = useCallback(() => {
    setBriefingOpen(false);
    setMode('exam');
    setStrictExamMode(true);
    if (typeof document !== 'undefined' && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, [setStrictExamMode]);

  const handleScratchpadWidthChange = useCallback((nextWidth: number) => {
    setScratchpadWidth(nextWidth);
    try {
      window.localStorage.setItem(EXAM_SCRATCHPAD_WIDTH_KEY, String(Math.round(nextWidth)));
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleToggleNavAvoidanceMode = useCallback(() => {
    setAvoidancePopoverOpen(false);
    setNavAvoidanceMode((prev) => {
      const next: ExamNavAvoidanceMode =
        prev === 'collapse-top-strip' ? 'auto-hide-drawer' : 'collapse-top-strip';
      try {
        window.localStorage.setItem(EXAM_NAV_AVOIDANCE_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleInsertCalcToScratchpad = useCallback(
    (text: string) => {
      if (!text.trim()) return;
      if (pendingInsertTimerRef.current !== null) {
        window.clearTimeout(pendingInsertTimerRef.current);
        pendingInsertTimerRef.current = null;
      }
      if (scratchpadOpen) {
        setPendingCalcInsert({ id: Date.now(), text });
        return;
      }
      setScratchpadOpen(true);
      pendingInsertTimerRef.current = window.setTimeout(() => {
        pendingInsertTimerRef.current = null;
        setPendingCalcInsert({ id: Date.now(), text });
      }, 120);
    },
    [scratchpadOpen],
  );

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
    const idleLimitMs = resolveExamQuestionIdleLimitSec(currentQuestion) * 1000;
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
        const isRecentlyActive = now - lastActivityAtRef.current <= idleLimitMs;
        if (isFocused && isRecentlyActive && rawDelta <= 5_000) {
          st.activeMs += Math.min(rawDelta, 2_000);
        } else {
          st.idleMs += Math.min(rawDelta, 60_000);
          flushActiveZoneDwell(false);
        }
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    finished,
    showReport,
    currentQuestionId,
    currentQuestion,
    getOrCreateTelemetry,
    flushActiveZoneDwell,
  ]);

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

      // Retroactively credit long-thinking focus seconds when the learner answers the active question
      if (!latestRef.current.finished && isSubstantiveAction) {
        creditExamLongThinking(currentQuestionId);
      }

      // Release B1: L2 Reading Latency (timeToFirstActionSec) & L3 Elimination Sequence Audit
      if (telemetryEnabledRef.current && !latestRef.current.finished) {
        lastActivityAtRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const st = getOrCreateTelemetry(currentQuestionId);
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
      creditExamLongThinking,
      getOrCreateTelemetry,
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
        // Doubt marks are live in-exam triage only — automatically clear on final submission
        const finalizedResponse: QuestionResponse = {
          ...evaluated,
          flagged: false,
        };
        nextResponses[q.id] = finalizedResponse;
        earnedMarks += finalizedResponse.earnedMarks ?? 0;
        const isWrong = finalizedResponse.isCorrect === false;
        const isLowConf = finalizedResponse.confidence === 'guess';
        if (isWrong || isLowConf) {
          await recordQuestionOutcome(q.examId || exam.id, q, isWrong, isLowConf);
        }
      }

      const finishedAtIso = new Date().toISOString();
      finishedAtRef.current = finishedAtIso;
      await clearExamScratchpads(exam.courseId, draftExamId).catch(() => {});
      setScratchpadClearRev((rev) => rev + 1);
      setPaletteFilter('all');
      setResponses(nextResponses);
      setFinished(true);
      setShowReport(true);
      setConfirmSubmitOpen(false);
      setScratchpadOpen(false);
      setCalcOpen(false);
      setAvoidancePopoverOpen(false);
      setStrictExamMode(false);
      if (typeof document !== 'undefined' && document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      }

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
    setStrictExamMode,
    showToast,
  ]);

  // Layer-2 Exam Keyboard Routing via central shortcuts registry (preserves 5 options: 1–5 / A–E; 6–0 & Shift+F stay silent)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && avoidancePopoverOpen) {
        e.preventDefault();
        setAvoidancePopoverOpen(false);
        return;
      }

      if (confirmSubmitOpen || briefingOpen || scratchTextEditing) return;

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

      if (!finished && matchesShortcutAction(e, 'exam-flag', shortcutBindings)) {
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
    briefingOpen,
    scratchTextEditing,
    avoidancePopoverOpen,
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

  const pageInfoGuide = useMemo(() => {
    const isEn = locale === 'en';
    if (showReport) {
      return {
        title: isEn ? 'Diagnostic Exam Report' : '考后多维诊断报告',
        summary: isEn
          ? 'Review accuracy, concept mastery gaps, timing patterns, and inspect any item in the side drawer without losing your report filters.'
          : '从正确率、知识点缺口、作答节奏与把握度偏差四个维度复盘本次考试，点击任意题目可直接在右侧抽屉回看原题。',
        steps: isEn
          ? [
              'Click any question row or chart bar to open the original stem, your snapshot response, and explanation in the right drawer.',
              'Use "Retry Missed Items" to launch a focused drill over missed and low-confidence questions.',
              'Switch to "Review questions" in the report header to walk through questions sequentially and refine subjective rubrics.',
            ]
          : [
              '点击报告中的任意题目或图表柱条，在右侧抽屉原位查看题干、作答快照与解析。',
              '点击「错题与低把握重练」一键抽出本次薄弱题目立即巩固。',
              '点击「逐题复盘」可回到单题视图继续勾选主观题 Rubric 自评或添加 5 色标签。',
            ],
        tips: isEn
          ? ['Doubt marks from the live exam are automatically cleared on submission to keep post-exam review clean.']
          : ['考中「存疑」标记已在交卷时自动清零，可直接使用 5 色题目标签进行长期归类复习。'],
      };
    }
    if (isStrictExam) {
      return {
        title: isEn ? 'Strict CBT Mock Exam' : '全真严格模考模式',
        summary: isEn
          ? 'Simulated exam environment: AI Tutor, selection bar, difficulty badges, confidence chips, and tags stay hidden until final submission.'
          : '真实机考沉浸模式：交卷前隐藏 AI 助教、划词菜单、难度/考法标签、把握度与题目标签，保留考场桌面工具。',
        steps: isEn
          ? [
              'Use Mark Doubt (F) and right-click option strikethrough to triage tricky questions quickly.',
              'Open the Floating Scientific Calculator or Fabric Drawing Scratchpad from the right navigator card.',
              'Native text selection and Ctrl+C remain active so you can paste numbers directly into the scratchpad via Ctrl+V.',
            ]
          : [
              '使用「标记存疑 (F)」与右键划除干扰项快速排雷，交卷时存疑标记将自动清零。',
              '从右侧悬浮答题卡随时开启独立科学计算器或可调宽手写/贴字草稿本。',
              '原生划选与 Ctrl+C 复制保持可用，支持将题干数字直接 Ctrl+V 贴入草稿本演算。',
            ],
        tips: isEn
          ? ['Hover the top clock pill to inspect verified focus time and per-question long-thinking allowance.']
          : ['悬停顶栏融合时钟可查看本次有效专注时长与本题自适应长考保护上限。'],
      };
    }
    return {
      title: isEn ? 'Exam & Practice Workbench' : '模拟考试与随堂练习台',
      summary: isEn
        ? 'Instant-feedback Practice mode with adaptive long-thinking focus clock, floating scientific calculator, drawing scratchpad, and 5-color tags.'
        : '支持随堂逐题核对与全屏严格模考双模式，配套融合专注时钟、科学计算器、手写草稿本与 5 色题目标签。',
      steps: isEn
        ? [
            'Mark confidence ("Confident / Unsure / Guess") when needed so lucky guesses enter your weakness queue (click again to clear).',
            'Open the Calculator or Scratchpad from the right floating navigator; opening the scratchpad automatically collapses the navigator into a top strip.',
            'Switch to "Exam" in the top bar to review the CBT briefing and enter fullscreen strict mock mode.',
          ]
        : [
            '作答时可按需选择把握度（确定 / 犹豫 / 蒙的，再次点击可取消），防「蒙对」掩盖知识漏洞。',
            '从右侧悬浮答题卡打开科学计算器或手写草稿本，展开草稿本时答题卡将自动避让为顶部紧凑题号条。',
            '点击顶栏「模考」可核对题型分值考前须知并进入全屏严格模考。',
          ],
      tips: isEn
        ? ['Use arrow keys to switch questions, F to mark doubt, and ? to open the shortcuts reference.']
        : ['使用左右方向键切题、F 键标记存疑，按 ? 查看全部考场快捷键。'],
    };
  }, [locale, showReport, isStrictExam]);

  const renderPaletteGridButtons = (compact = false, onSelectAfter?: () => void) =>
    filteredIndices.map(({ q, idx }) => {
      const r = responses[q.id];
      const isCur = idx === currentIndex;
      const hasAns = hasQuestionAnswer(q, r);
      const isDoubt = Boolean(r?.flagged);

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
          onClick={() => {
            navigateToQuestion(idx);
            onSelectAfter?.();
          }}
          aria-label={locale === 'en' ? `Question ${idx + 1}` : `第 ${idx + 1} 题`}
          className={cn(
            'relative flex items-center justify-center rounded-lg border font-mono text-xs tabular-nums transition-all cursor-pointer',
            compact ? 'h-7 min-w-7 px-2 shrink-0' : 'h-9',
            styleCls,
            isCur && 'ring-2 ring-primary ring-offset-1 ring-offset-surface',
          )}
        >
          {idx + 1}
          {isDoubt && (
            <DoubtTriangleFlagIcon
              active
              className={cn(
                'pointer-events-none absolute',
                compact ? '-right-1 -top-1 h-2.5 w-2.5' : '-right-1 -top-1 h-3 w-3',
              )}
            />
          )}
        </button>
      );
    });

  return (
    <div
      className={cn(
        'bg-background sk-drawer-aware-main',
        isSplitActive ? 'flex h-[100dvh] flex-col overflow-hidden' : 'min-h-screen',
      )}
    >
      {/* Unified Distraction-Free Exam Header */}
      <header
        className={cn(
          'z-30 flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-border bg-surface/95 px-3 py-1.5 sm:flex-nowrap sm:px-5 backdrop-blur-md',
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
            title={pageInfoGuide.title}
            summary={pageInfoGuide.summary}
            steps={pageInfoGuide.steps}
            tips={pageInfoGuide.tips}
          />
          {isStrictExam && !isBrowserFullscreen && (
            <Button
              size="2xs"
              variant="soft"
              data-testid="exam-reenter-fullscreen-btn"
              onClick={handleToggleBrowserFullscreen}
              className="shrink-0"
            >
              <Maximize2 className="h-3 w-3" strokeWidth={1.75} />
              <span>{locale === 'en' ? 'Re-enter Fullscreen' : '重进全屏模考'}</span>
            </Button>
          )}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Practice / Strict Mock Exam Switcher (Visible on both Mobile & Desktop) */}
          {!finished && (
            <SegmentedControl<'practice' | 'exam'>
              data-testid="exam-mode-switcher"
              ariaLabel={locale === 'en' ? 'Exam session mode' : '答题模式切换'}
              size="xs"
              value={mode}
              onChange={handleModeChangeRequest}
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

          {/* Single Merged Exam / Focus Clock Pill */}
          <ExamUnifiedClockPill
            clock={studyFocusClock}
            mode={mode}
            elapsedSec={elapsedSec}
            remainingSec={remainingSec}
            hideTimer={hideTimer}
            isWarnTime={isWarnTime}
            isCriticalTime={isCriticalTime}
            onToggleHideTimer={() => setHideTimer((v) => !v)}
            locale={locale}
          />

          <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px bg-border sm:inline-block" />

          {/* Shared Global Preferences Cluster (Parity with AppShell; AI Tutor auto-hidden in Strict Exam) */}
          <GlobalPreferencesCluster
            onOpenShortcuts={() => setShortcutsOpen(true)}
            shortcutsOpen={shortcutsOpen}
            showFullscreenToggle
            isFullscreen={isBrowserFullscreen}
            onToggleFullscreen={handleToggleBrowserFullscreen}
            hideAiTutor={isStrictExam}
          />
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
        <div
          style={
            scratchpadOpen
              ? ({ '--sk-scratchpad-w': `${scratchpadWidth}px` } as React.CSSProperties)
              : undefined
          }
          className={cn(
            isSplitActive && 'min-h-0 flex-1 flex flex-col',
            scratchpadOpen && 'lg:pr-[var(--sk-scratchpad-w,460px)]',
          )}
        >
          <MediaSplitLayout active={!showReport}>
            <div
              className={cn(
                'mx-auto px-3 sm:px-5',
                isSplitActive ? 'py-5' : 'py-6',
                scratchpadOpen
                  ? 'max-w-4xl space-y-4'
                  : cn(
                      'grid max-w-6xl grid-cols-1 gap-6',
                      isSplitLeft || drawerOpen
                        ? '2xl:grid-cols-[1fr_252px]'
                        : 'lg:grid-cols-[1fr_264px]',
                    ),
              )}
            >
              {/* Primary Single-Column Paper-Style Question Area */}
              <div className="min-w-0 space-y-5">
                {/* Auto-Avoidance Compact Sticky Strip (Shown ONLY when ScratchpadDrawer is open) */}
                {scratchpadOpen && (
                  <div
                    data-testid="exam-nav-avoidance-strip"
                    data-avoidance-mode={navAvoidanceMode}
                    className={cn(
                      'relative z-20 flex items-center justify-between gap-2 rounded-xl border border-border bg-surface/95 px-3 py-2 shadow-sm backdrop-blur-md',
                      isSplitActive ? 'sticky top-2' : 'sticky top-16',
                    )}
                  >
                    {navAvoidanceMode === 'collapse-top-strip' ? (
                      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5 sk-no-scrollbar">
                        {questions.map((q, idx) => {
                          const r = responses[q.id];
                          const isCur = idx === currentIndex;
                          const hasAns = hasQuestionAnswer(q, r);
                          const isDoubt = Boolean(r?.flagged);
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
                                'relative flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md border px-2 font-mono text-xs tabular-nums transition-all cursor-pointer',
                                styleCls,
                                isCur && 'ring-2 ring-primary ring-offset-1 ring-offset-surface',
                              )}
                            >
                              {idx + 1}
                              {isDoubt && (
                                <DoubtTriangleFlagIcon
                                  active
                                  className="pointer-events-none absolute -right-1 -top-1 h-2.5 w-2.5"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Button
                          size="xs"
                          variant="outline"
                          data-testid="exam-nav-avoidance-popover-trigger"
                          aria-expanded={avoidancePopoverOpen}
                          onClick={() => setAvoidancePopoverOpen((v) => !v)}
                        >
                          <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span className="font-mono tabular-nums">
                            {locale === 'en'
                              ? `Questions (${currentIndex + 1}/${questions.length})`
                              : `展开题号 (${currentIndex + 1}/${questions.length})`}
                          </span>
                          <ChevronDown
                            className={cn(
                              'h-3 w-3 transition-transform',
                              avoidancePopoverOpen && 'rotate-180',
                            )}
                            strokeWidth={1.75}
                          />
                        </Button>
                        <span className="hidden text-[11px] text-muted-foreground tabular-nums sm:inline">
                          {locale === 'en'
                            ? `${summary.answered} answered · ${summary.flagged} doubt`
                            : `已答 ${summary.answered} · 存疑 ${summary.flagged}`}
                        </span>
                      </div>
                    )}

                    {/* Strip Right Controls: Mode Switch + Calculator + Sole Submit/Report */}
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        size="icon"
                        variant="ghost"
                        data-testid="exam-nav-avoidance-mode-toggle"
                        onClick={handleToggleNavAvoidanceMode}
                        className="h-7 w-7"
                        title={
                          navAvoidanceMode === 'collapse-top-strip'
                            ? locale === 'en'
                              ? 'Switch to auto-hide popover mode'
                              : '切换为「自动隐藏按需展开」模式'
                            : locale === 'en'
                              ? 'Switch to inline question strip'
                              : '切换为「折叠为题号条」模式'
                        }
                        aria-label={
                          navAvoidanceMode === 'collapse-top-strip'
                            ? locale === 'en'
                              ? 'Auto-hide question strip'
                              : '自动隐藏题号条'
                            : locale === 'en'
                              ? 'Show question strip'
                              : '展开紧凑题号条'
                        }
                      >
                        {navAvoidanceMode === 'collapse-top-strip' ? (
                          <PanelTop className="h-3.5 w-3.5" strokeWidth={1.75} />
                        ) : (
                          <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} />
                        )}
                      </Button>

                      <Button
                        size="xs"
                        variant={calcOpen ? 'soft' : 'outline'}
                        data-testid="exam-strip-calculator-btn"
                        onClick={() => setCalcOpen((v) => !v)}
                      >
                        <Calculator className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span className="hidden sm:inline">
                          {locale === 'en' ? 'Calc' : '计算器'}
                        </span>
                      </Button>

                      {!finished ? (
                        <Button
                          size="xs"
                          data-testid="exam-strip-submit-btn"
                          onClick={() => setConfirmSubmitOpen(true)}
                        >
                          <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span>{locale === 'en' ? 'Submit' : '交卷结算'}</span>
                        </Button>
                      ) : (
                        <Button
                          size="xs"
                          data-testid="exam-strip-report-btn"
                          onClick={() => setShowReport(true)}
                        >
                          <FileBarChart2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span>{locale === 'en' ? 'Report' : '返回诊断报告'}</span>
                        </Button>
                      )}
                    </div>

                    {/* On-Demand Question Matrix Popover for Auto-Hide Mode */}
                    {navAvoidanceMode === 'auto-hide-drawer' && avoidancePopoverOpen && (
                      <div
                        data-testid="exam-nav-avoidance-popover"
                        className="absolute left-0 right-0 top-full z-30 mt-2 rounded-2xl border border-border bg-surface p-3.5 shadow-xl space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <SegmentedControl<'all' | 'unanswered' | 'flagged'>
                            size="xs"
                            ariaLabel={locale === 'en' ? 'Question palette filter' : '答题卡筛选'}
                            value={paletteFilter}
                            onChange={setPaletteFilter}
                            items={[
                              {
                                id: 'all',
                                label:
                                  locale === 'en'
                                    ? `All ${questions.length}`
                                    : `全部 ${questions.length}`,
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
                                    ? `Doubt ${summary.flagged}`
                                    : `存疑 ${summary.flagged}`,
                              },
                            ]}
                          />
                          {!finished && persistable && (summary.answered > 0 || elapsedSec >= 3) && (
                            <Button
                              size="2xs"
                              variant="ghost"
                              onClick={() => {
                                setAvoidancePopoverOpen(false);
                                void handleRestartExam();
                              }}
                            >
                              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                              {locale === 'en' ? 'Restart' : '清空重来'}
                            </Button>
                          )}
                        </div>
                        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-8">
                          {renderPaletteGridButtons(false, () => setAvoidancePopoverOpen(false))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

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
                  courseId={exam.courseId}
                  examId={exam.id}
                  question={currentQuestion}
                  index={currentIndex}
                  total={questions.length}
                  mode={mode}
                  examFinished={finished}
                  finished={finished}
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
                      ? `Answered ${summary.answered} / ${questions.length} · Doubt ${summary.flagged}`
                      : `已作答 ${summary.answered} / ${questions.length} · 存疑 ${summary.flagged}`}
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

              {/* Standalone Rounded Sticky Floating Answer-Card Navigator (Default when Scratchpad is CLOSED) */}
              {!scratchpadOpen && (
                <aside
                  data-testid="exam-sticky-navigator"
                  className={cn(
                    'h-fit rounded-2xl border border-border bg-surface p-4 shadow-sm space-y-4',
                    isSplitLeft || drawerOpen
                      ? isSplitActive
                        ? '2xl:sticky 2xl:top-5'
                        : '2xl:sticky 2xl:top-16'
                      : isSplitActive
                        ? 'lg:sticky lg:top-5'
                        : 'lg:sticky lg:top-16',
                  )}
                >
                  {/* Top Dual Desk-Tool Launchers */}
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      size="xs"
                      variant={calcOpen ? 'soft' : 'outline'}
                      data-testid="exam-open-calculator-btn"
                      onClick={() => setCalcOpen((v) => !v)}
                      className="w-full"
                    >
                      <Calculator className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>{locale === 'en' ? 'Calculator' : '计算器'}</span>
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      data-testid="exam-open-scratchpad-btn"
                      onClick={() => setScratchpadOpen(true)}
                      className="w-full"
                    >
                      <NotebookPen className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>{locale === 'en' ? 'Scratchpad' : '草稿本'}</span>
                    </Button>
                  </div>

                  <div className="flex items-center justify-between border-t border-border pt-3">
                    <h3 className="text-xs font-semibold text-foreground">
                      {locale === 'en' ? 'Question Navigator' : '答题卡导航'}
                    </h3>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {summary.answered}/{questions.length}
                    </span>
                  </div>

                  {/* 3-Tab Filter */}
                  <SegmentedControl<'all' | 'unanswered' | 'flagged'>
                    size="xs"
                    ariaLabel={locale === 'en' ? 'Question palette filter' : '答题卡筛选'}
                    className="w-full [&>button]:flex-1"
                    value={paletteFilter}
                    onChange={setPaletteFilter}
                    items={[
                      {
                        id: 'all',
                        label:
                          locale === 'en' ? `All ${questions.length}` : `全部 ${questions.length}`,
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
                            ? `Doubt ${summary.flagged}`
                            : `存疑 ${summary.flagged}`,
                      },
                    ]}
                  />

                  {/* Palette Grid */}
                  <div className="grid grid-cols-5 gap-2">
                    {renderPaletteGridButtons()}
                  </div>

                  {/* Legend */}
                  <div className="flex flex-wrap gap-2.5 border-t border-border pt-3 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-primary-soft border border-primary/50" />
                      {locale === 'en' ? 'Answered' : '已答'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-sm bg-surface-subtle border border-border" />
                      {locale === 'en' ? 'Unanswered' : '未答'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <DoubtTriangleFlagIcon active className="h-3 w-3" />
                      {locale === 'en' ? 'Doubt' : '存疑'}
                    </span>
                  </div>

                  {/* Sole Primary Exam Actions */}
                  <div className="space-y-2 border-t border-border pt-3">
                    {!finished ? (
                      <>
                        <Button
                          className="w-full"
                          size="sm"
                          data-testid="exam-nav-submit-btn"
                          onClick={() => setConfirmSubmitOpen(true)}
                        >
                          <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {locale === 'en' ? 'Submit & generate report' : '交卷并生成诊断报告'}
                        </Button>
                        {persistable && (summary.answered > 0 || elapsedSec >= 3) && (
                          <Button
                            className="w-full"
                            size="xs"
                            variant="ghost"
                            data-testid="exam-nav-restart-btn"
                            onClick={() => void handleRestartExam()}
                          >
                            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {locale === 'en' ? 'Clear progress & restart' : '清空进度重来'}
                          </Button>
                        )}
                      </>
                    ) : (
                      <>
                        <Button
                          className="w-full"
                          size="sm"
                          data-testid="exam-nav-report-btn"
                          onClick={() => setShowReport(true)}
                        >
                          <FileBarChart2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {locale === 'en' ? 'Back to diagnostic report' : '返回诊断报告'}
                        </Button>
                        {persistable && (
                          <Button
                            className="w-full"
                            size="xs"
                            variant="outline"
                            data-testid="exam-nav-retake-btn"
                            onClick={() => void handleRestartExam()}
                          >
                            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {locale === 'en' ? t('exam.retakeExam') : '再刷一次'}
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </aside>
              )}
            </div>
          </MediaSplitLayout>
        </div>
      )}

      {/* Fabric.js v6 Resizable Drawing Scratchpad Drawer */}
      <ScratchpadDrawer
        open={scratchpadOpen && !showReport}
        onClose={() => setScratchpadOpen(false)}
        courseId={exam.courseId}
        examId={draftExamId}
        questionId={currentQuestionId}
        questionLabel={`Q${currentIndex + 1}`}
        widthPx={scratchpadWidth}
        onWidthChange={handleScratchpadWidthChange}
        onTextEditingChange={setScratchTextEditing}
        pendingInsertText={pendingCalcInsert}
        clearRevision={scratchpadClearRev}
      />

      {/* Independent Draggable Floating Scientific Calculator */}
      <FloatingCalculatorWindow
        open={calcOpen && !showReport}
        onClose={() => setCalcOpen(false)}
        isTextInputActive={scratchTextEditing}
        scratchpadOpen={scratchpadOpen && !showReport}
        onInsertToScratchpad={handleInsertCalcToScratchpad}
      />

      {/* CBT Strict Mock Exam Pre-Exam Briefing Dialog */}
      <ExamBriefingDialog
        open={briefingOpen}
        onOpenChange={setBriefingOpen}
        exam={exam}
        questions={questions}
        displayTitle={displayTitle}
        onConfirmStart={handleConfirmStrictExam}
      />

      {/* Failsafe Submission Gate Dialog */}
      <Dialog open={confirmSubmitOpen} onOpenChange={setConfirmSubmitOpen}>
        <DialogContent size="narrow">
          <DialogTitle className="pr-8">
            {locale === 'en' ? 'Submit exam and grade responses?' : '确认交卷并结算成绩？'}
          </DialogTitle>
          <DialogDescription className="mt-1.5">
            {locale === 'en'
              ? 'Submitting locks your answers, clears live doubt marks, and generates a concept and cognitive-level diagnostic report.'
              : '交卷后将锁定本轮作答、自动清空存疑标记，并生成知识点与认知能力诊断报告（主观题可在复盘中继续勾选 Rubric 自评）。'}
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
              <div className="text-lg font-bold text-flag-red">{summary.flagged}</div>
              <div className="text-[11px] text-muted-foreground">
                {locale === 'en' ? 'Marked Doubt' : '标记存疑'}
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
                locale === 'en' ? 'Mark / clear doubt on question' : '标记 / 取消标记存疑',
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
