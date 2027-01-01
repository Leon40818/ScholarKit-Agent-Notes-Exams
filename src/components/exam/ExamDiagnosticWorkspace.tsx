import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  GitBranch,
  RotateCcw,
  Share2,
  Sparkles,
  Target,
  X,
  Zap,
} from 'lucide-react';
import type { AssessmentType, CompiledQuestion, DifficultyBand } from '@schema/index';
import type { ConfidenceLevel, ExamAttemptRecord, QuestionResponse } from '@/engine/db';
import { getActiveAiProfile, isProfileReady, loadAiConfig } from '@/engine/ai-config';
import { useStudy } from '@/engine/study-context';
import {
  aggregateDiagnostics,
  computeConceptLongitudinalHistory,
  computeTypeTimingDrilldown,
  extractQuestionFacts,
  filterQuestionFacts,
  hasActiveSliceFilter,
  LOSS_REASON_META,
  type ConceptRemediationRow,
  type DiagnosticSliceFilter,
  type DifficultyTier3,
  type LossReasonKey,
  type QuestionDiagnosticFact,
  type SpeedAccuracyQuadrant,
} from '@/lib/exam-diagnostics';
import { getBehavioralCertaintyLabel, type BehavioralCertainty } from '@/lib/exam-telemetry';
import { buildExamCoachPrompt } from '@/lib/exam-report-export';
import { getDaysUntilExam, loadCourseExamDate } from '@/lib/exam-sprint';
import { ASSESSMENT_TYPE_META, DIFFICULTY_BAND_META } from '@/lib/exam-taxonomy';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { useI18n } from '@/lib/i18n';
import { ExamShareStudioDialog } from './ExamShareStudioDialog';
import {
  AssessmentTypeDualAxisChart,
  ConceptLongitudinalChart,
  ConfidenceAndHabitsPanel,
  DifficultyLadderAndMatrixChart,
  GapFirstNightingaleRoseChart,
  getFactPacingSeries,
  MultiConceptComparisonDock,
  MultiTypeComparisonDock,
  PACING_SERIES_COMPATIBLE_QUADRANTS,
  PacingPulseChart,
  QuestionBehaviorInlineDetail,
  SelfVsExamDumbbellChart,
  TypeTimingDrilldownChart,
  type PacingBarSeriesKey,
} from '@/components/charts/OlapCharts';
import { ChartInsightBanner } from '@/components/charts/ChartInsightBanner';
import { ChartResetButton } from '@/components/charts/ChartResetButton';
import { PageSheet } from '@/components/ui/page-sheet';
import {
  routeAssessmentTypeInsight,
  routeDifficultyMatrixInsight,
  routeHabitsCertaintyInsight,
  routePacingPulseInsight,
  routeSelfVsExamInsight,
  routeWeaknessRoseInsight,
  type ChartInsightAction,
} from '@/lib/chart-insight-router';
import {
  DataLedgerTable,
  type DataLedgerColumn,
  type DataLedgerFilterChip,
} from '@/components/ui/data-ledger-table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { cn, formatTimer } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Unified Cross-Filter & Drill-Down State Machine (useReducer)
// ---------------------------------------------------------------------------

export interface WorkspaceFilterState {
  filter: DiagnosticSliceFilter;
  pacingSeries?: PacingBarSeriesKey[];
  speedQuadrants?: SpeedAccuracyQuadrant[];
  confidenceLevels?: ConfidenceLevel[];
  onlyAnswerChanged?: boolean;
  zone2LeftTab: 'type_dual' | 'difficulty_matrix';
  zone2RightTab: 'rose' | 'dumbbell';
  zone3Stage:
    | { kind: 'pacing' }
    | { kind: 'habits' }
    | { kind: 'type_drill'; type: AssessmentType }
    | { kind: 'multi_type_compare' }
    | { kind: 'concept_profile'; conceptId: string }
    | { kind: 'multi_concept_compare' };
  ledgerMode: 'questions' | 'concepts';
}

export type WorkspaceAction =
  | { type: 'TOGGLE_ASSESSMENT_TYPE'; value: AssessmentType }
  | { type: 'TOGGLE_DIFFICULTY_BAND'; value: DifficultyBand }
  | { type: 'TOGGLE_MODULE'; value: string }
  | { type: 'TOGGLE_CONCEPT'; value: string; openProfile?: boolean }
  | { type: 'TOGGLE_LOSS_REASON'; value: LossReasonKey }
  | { type: 'TOGGLE_CERTAINTY'; value: BehavioralCertainty }
  | { type: 'TOGGLE_PACING_SERIES'; value: PacingBarSeriesKey; facts?: readonly QuestionDiagnosticFact[] }
  | { type: 'TOGGLE_SPEED_QUADRANT'; value: SpeedAccuracyQuadrant; facts?: readonly QuestionDiagnosticFact[] }
  | { type: 'TOGGLE_CONFIDENCE_LEVEL'; value: ConfidenceLevel }
  | { type: 'TOGGLE_ANSWER_CHANGED' }
  | { type: 'SET_MATRIX_CELL'; moduleId?: string; tier?: DifficultyTier3; assessmentType: AssessmentType }
  | { type: 'SET_INDEX_RANGE'; range: [number, number] | undefined }
  | { type: 'TOGGLE_OVER_BUDGET' }
  | { type: 'TOGGLE_ONLY_WRONG' }
  | { type: 'SET_SEARCH'; query: string }
  | { type: 'APPLY_FILTER_PRESET'; filter: DiagnosticSliceFilter }
  | { type: 'RESET_PACING_PANEL' }
  | { type: 'RESET_HABITS_PANEL' }
  | { type: 'RESET_TYPE_PANEL' }
  | { type: 'RESET_MODULE_PANEL' }
  | { type: 'CLEAR_ALL' }
  | { type: 'SET_ZONE2_LEFT'; tab: 'type_dual' | 'difficulty_matrix' }
  | { type: 'SET_ZONE2_RIGHT'; tab: 'rose' | 'dumbbell' }
  | { type: 'SET_ZONE3_STAGE'; stage: WorkspaceFilterState['zone3Stage'] }
  | { type: 'SET_LEDGER_MODE'; mode: 'questions' | 'concepts' };

export const INITIAL_WORKSPACE_STATE: WorkspaceFilterState = {
  filter: {},
  zone2LeftTab: 'type_dual',
  zone2RightTab: 'rose',
  zone3Stage: { kind: 'pacing' },
  ledgerMode: 'questions',
};

function hasSeriesQuadrantOverlap(
  series: PacingBarSeriesKey,
  quad: SpeedAccuracyQuadrant,
  facts?: readonly QuestionDiagnosticFact[],
): boolean {
  if (!PACING_SERIES_COMPATIBLE_QUADRANTS[series].includes(quad)) return false;
  if (facts && facts.length > 0) {
    return facts.some(
      (f) => f.quadrant === quad && getFactPacingSeries(f) === series,
    );
  }
  return true;
}

function toggleArrayItem<T>(arr: readonly T[] | undefined, item: T): T[] | undefined {
  const cur = arr ? [...arr] : [];
  const idx = cur.indexOf(item);
  if (idx >= 0) cur.splice(idx, 1);
  else cur.push(item);
  return cur.length > 0 ? cur : undefined;
}

export function workspaceReducer(
  state: WorkspaceFilterState,
  action: WorkspaceAction,
): WorkspaceFilterState {
  switch (action.type) {
    case 'TOGGLE_ASSESSMENT_TYPE': {
      const next = toggleArrayItem(state.filter.assessmentTypes, action.value);
      return {
        ...state,
        filter: { ...state.filter, assessmentTypes: next },
        zone3Stage:
          next && next.length === 1
            ? { kind: 'type_drill', type: next[0] }
            : next && next.length >= 2
              ? { kind: 'multi_type_compare' }
              : state.zone3Stage.kind === 'type_drill' || state.zone3Stage.kind === 'multi_type_compare'
                ? { kind: 'pacing' }
                : state.zone3Stage,
      };
    }
    case 'TOGGLE_DIFFICULTY_BAND':
      return {
        ...state,
        filter: {
          ...state.filter,
          difficultyBands: toggleArrayItem(state.filter.difficultyBands, action.value),
        },
      };
    case 'TOGGLE_MODULE':
      return {
        ...state,
        filter: {
          ...state.filter,
          moduleIds: toggleArrayItem(state.filter.moduleIds, action.value),
        },
      };
    case 'TOGGLE_CONCEPT': {
      const next = toggleArrayItem(state.filter.conceptIds, action.value);
      return {
        ...state,
        filter: { ...state.filter, conceptIds: next },
        zone3Stage:
          next && next.length >= 2
            ? { kind: 'multi_concept_compare' }
            : next && next.length === 1
              ? action.openProfile || state.zone3Stage.kind === 'concept_profile' || state.zone3Stage.kind === 'multi_concept_compare'
                ? { kind: 'concept_profile', conceptId: next[0] }
                : state.zone3Stage
              : state.zone3Stage.kind === 'concept_profile' || state.zone3Stage.kind === 'multi_concept_compare'
                ? { kind: 'pacing' }
                : state.zone3Stage,
      };
    }
    case 'TOGGLE_LOSS_REASON':
      return {
        ...state,
        filter: {
          ...state.filter,
          lossReasons: toggleArrayItem(state.filter.lossReasons, action.value),
        },
      };
    case 'TOGGLE_CERTAINTY':
      return {
        ...state,
        filter: {
          ...state.filter,
          behavioralCertainties: toggleArrayItem(state.filter.behavioralCertainties, action.value),
        },
      };
    case 'TOGGLE_PACING_SERIES': {
      const nextSeries = toggleArrayItem(state.pacingSeries, action.value);
      const added = Boolean(nextSeries?.includes(action.value));
      let nextQuads = state.speedQuadrants;
      if (added && nextQuads && nextQuads.length > 0) {
        const intersectsClicked = nextQuads.some((q) =>
          hasSeriesQuadrantOverlap(action.value, q, action.facts),
        );
        if (!intersectsClicked) {
          nextQuads = undefined;
        } else {
          const compatibleQuads = nextQuads.filter((q) =>
            nextSeries!.some((s) => hasSeriesQuadrantOverlap(s, q, action.facts)),
          );
          nextQuads = compatibleQuads.length > 0 ? compatibleQuads : undefined;
        }
      }
      return {
        ...state,
        pacingSeries: nextSeries,
        speedQuadrants: nextQuads,
      };
    }
    case 'TOGGLE_SPEED_QUADRANT': {
      const nextQuads = toggleArrayItem(state.speedQuadrants, action.value);
      const added = Boolean(nextQuads?.includes(action.value));
      let nextSeries = state.pacingSeries;
      if (added && nextSeries && nextSeries.length > 0) {
        const intersectsClicked = nextSeries.some((s) =>
          hasSeriesQuadrantOverlap(s, action.value, action.facts),
        );
        if (!intersectsClicked) {
          nextSeries = undefined;
        } else {
          const compatibleSeries = nextSeries.filter((s) =>
            nextQuads!.some((q) => hasSeriesQuadrantOverlap(s, q, action.facts)),
          );
          nextSeries = compatibleSeries.length > 0 ? compatibleSeries : undefined;
        }
      }
      return {
        ...state,
        speedQuadrants: nextQuads,
        pacingSeries: nextSeries,
      };
    }
    case 'TOGGLE_CONFIDENCE_LEVEL':
      return {
        ...state,
        confidenceLevels: toggleArrayItem(state.confidenceLevels, action.value),
      };
    case 'TOGGLE_ANSWER_CHANGED':
      return {
        ...state,
        onlyAnswerChanged: !state.onlyAnswerChanged,
      };
    case 'SET_MATRIX_CELL':
      return {
        ...state,
        filter: {
          ...state.filter,
          assessmentTypes: [action.assessmentType],
          ...(action.moduleId ? { moduleIds: [action.moduleId] } : {}),
          ...(action.tier ? { difficultyTiers: [action.tier] } : {}),
        },
      };
    case 'SET_INDEX_RANGE':
      return {
        ...state,
        filter: {
          ...state.filter,
          questionIndexRange: action.range,
          onlyOverBudget: false,
        },
      };
    case 'TOGGLE_OVER_BUDGET':
      return {
        ...state,
        filter: {
          ...state.filter,
          onlyOverBudget: !state.filter.onlyOverBudget,
          questionIndexRange: undefined,
        },
      };
    case 'TOGGLE_ONLY_WRONG':
      return {
        ...state,
        filter: { ...state.filter, onlyWrong: !state.filter.onlyWrong },
      };
    case 'SET_SEARCH':
      return {
        ...state,
        filter: { ...state.filter, searchQuery: action.query || undefined },
      };
    case 'APPLY_FILTER_PRESET':
      return {
        ...state,
        filter: { ...action.filter },
        pacingSeries: undefined,
        speedQuadrants: undefined,
        confidenceLevels: undefined,
        onlyAnswerChanged: false,
      };
    case 'RESET_PACING_PANEL':
      return {
        ...state,
        filter: {
          ...state.filter,
          questionIndexRange: undefined,
          onlyOverBudget: false,
        },
        pacingSeries: undefined,
      };
    case 'RESET_HABITS_PANEL': {
      const remainingLossReasons = state.filter.lossReasons?.filter(
        (r) => r !== 'eliminated_correct',
      );
      return {
        ...state,
        filter: {
          ...state.filter,
          behavioralCertainties: undefined,
          lossReasons:
            remainingLossReasons && remainingLossReasons.length > 0
              ? remainingLossReasons
              : undefined,
        },
        speedQuadrants: undefined,
        confidenceLevels: undefined,
        onlyAnswerChanged: false,
      };
    }
    case 'RESET_TYPE_PANEL':
      return {
        ...state,
        filter: {
          ...state.filter,
          assessmentTypes: undefined,
          difficultyBands: undefined,
          difficultyTiers: undefined,
        },
        zone3Stage:
          state.zone3Stage.kind === 'type_drill' ||
          state.zone3Stage.kind === 'multi_type_compare'
            ? { kind: 'pacing' }
            : state.zone3Stage,
      };
    case 'RESET_MODULE_PANEL':
      return {
        ...state,
        filter: {
          ...state.filter,
          moduleIds: undefined,
          conceptIds: undefined,
        },
        zone3Stage:
          state.zone3Stage.kind === 'concept_profile' ||
          state.zone3Stage.kind === 'multi_concept_compare'
            ? { kind: 'pacing' }
            : state.zone3Stage,
      };
    case 'CLEAR_ALL':
      return {
        ...state,
        filter: {},
        pacingSeries: undefined,
        speedQuadrants: undefined,
        confidenceLevels: undefined,
        onlyAnswerChanged: false,
        zone3Stage: { kind: 'pacing' },
      };
    case 'SET_ZONE2_LEFT':
      return { ...state, zone2LeftTab: action.tab };
    case 'SET_ZONE2_RIGHT':
      return { ...state, zone2RightTab: action.tab };
    case 'SET_ZONE3_STAGE':
      return { ...state, zone3Stage: action.stage };
    case 'SET_LEDGER_MODE':
      return { ...state, ledgerMode: action.mode };
  }
}

// ---------------------------------------------------------------------------
// Component Props
// ---------------------------------------------------------------------------

export interface ExamDiagnosticWorkspaceProps {
  examId: string;
  currentAttemptId?: string;
  title: string;
  questions: CompiledQuestion[];
  responses: Record<string, QuestionResponse>;
  elapsedSec: number;
  passingPercent: number;
  /** Optional list of selectable attempts for quick switching (e.g. from Analytics Archive). */
  availableAttempts?: readonly ExamAttemptRecord[];
  onSelectAttempt?: (attemptId: string) => void;
  /** When embedded inside an outer width-constrained shell (AnalyticsDashboard / AnalyticsDemoApp), drop duplicate horizontal padding & max-width so edges align 1:1. */
  embedded?: boolean;
  onBack?: () => void;
  onReviewAll?: () => void;
  onJumpToQuestion?: (questionId: string) => void;
  onRetryWrong?: (wrongQuestions: CompiledQuestion[]) => void;
}

export function ExamDiagnosticWorkspace({
  examId,
  currentAttemptId,
  title,
  questions,
  responses,
  elapsedSec,
  passingPercent,
  availableAttempts,
  onSelectAttempt,
  embedded = false,
  onBack,
  onReviewAll,
  onJumpToQuestion,
  onRetryWrong,
}: ExamDiagnosticWorkspaceProps) {
  const {
    activeCourse,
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
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const [state, dispatch] = useReducer(workspaceReducer, INITIAL_WORKSPACE_STATE);
  const [hoveredSpeedQuadrant, setHoveredSpeedQuadrant] = useState<SpeedAccuracyQuadrant | null>(null);
  const [showBudgetLine, setShowBudgetLine] = useState(true);
  const [showMaLine, setShowMaLine] = useState(true);
  const [pacingHasPinned, setPacingHasPinned] = useState(false);
  const [pacingResetSignal, setPacingResetSignal] = useState(0);
  const [typeResetSignal, setTypeResetSignal] = useState(0);
  const [moduleResetSignal, setModuleResetSignal] = useState(0);
  const [typeChartDirty, setTypeChartDirty] = useState(false);
  const [difficultyChartDirty, setDifficultyChartDirty] = useState(false);
  const [roseChartDirty, setRoseChartDirty] = useState(false);
  const [dumbbellChartDirty, setDumbbellChartDirty] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [dropMasteryOnApply, setDropMasteryOnApply] = useState(false);
  const [step1Applied, setStep1Applied] = useState(false);
  const [copiedCoachPrompt, setCopiedCoachPrompt] = useState(false);
  const [stagePulse, setStagePulse] = useState(false);
  const [scopeChipsExpanded, setScopeChipsExpanded] = useState(false);
  const zone3Ref = useRef<HTMLDivElement | null>(null);

  const handleResetAll = useCallback(() => {
    setScopeChipsExpanded(false);
    setShowBudgetLine(true);
    setShowMaLine(true);
    setPacingHasPinned(false);
    setPacingResetSignal((n) => n + 1);
    setTypeResetSignal((n) => n + 1);
    setModuleResetSignal((n) => n + 1);
    dispatch({ type: 'CLEAR_ALL' });
  }, []);

  const handleResetPacingPanel = useCallback(() => {
    setShowBudgetLine(true);
    setShowMaLine(true);
    setPacingHasPinned(false);
    setPacingResetSignal((n) => n + 1);
    dispatch({ type: 'RESET_PACING_PANEL' });
  }, []);

  const handleResetHabitsPanel = useCallback(() => {
    setHoveredSpeedQuadrant(null);
    dispatch({ type: 'RESET_HABITS_PANEL' });
  }, []);

  const handleResetTypePanel = useCallback(() => {
    setTypeResetSignal((n) => n + 1);
    dispatch({ type: 'RESET_TYPE_PANEL' });
  }, []);

  const handleResetModulePanel = useCallback(() => {
    setModuleResetSignal((n) => n + 1);
    dispatch({ type: 'RESET_MODULE_PANEL' });
  }, []);

  // Reset filter & transient flags when switching attempts
  useEffect(() => {
    handleResetAll();
    setStep1Applied(false);
  }, [examId, currentAttemptId, handleResetAll]);

  const pulseZone3 = useCallback(() => {
    // v4.8.3: Never hijack viewport scroll — in-place Focus Strip renders directly below Layer 2
    setStagePulse(true);
    window.setTimeout(() => setStagePulse(false), 900);
  }, []);

  // 1. Atomic fact extraction + ONCE-evaluated AdaptiveSignalProfile on complete base set
  const { facts: baseFacts, adaptiveProfile } = useMemo(
    () =>
      extractQuestionFacts({
        attemptId: currentAttemptId,
        examId,
        course: activeCourse,
        questions,
        responses,
        getConceptStatus,
      }),
    [currentAttemptId, examId, activeCourse, questions, responses, getConceptStatus],
  );

  // 2. Full base report (used for export/share & source-chart comparisons)
  const baseReport = useMemo(
    () =>
      aggregateDiagnostics({
        examId,
        currentAttemptId,
        title,
        course: activeCourse,
        facts: baseFacts,
        adaptiveProfile,
        elapsedSec,
        passingPercent,
        previousAttempts: examAttempts,
        getConceptStatus,
        fsrsCards,
        baseQuestionCount: baseFacts.length,
      }),
    [
      examId,
      currentAttemptId,
      title,
      activeCourse,
      baseFacts,
      adaptiveProfile,
      elapsedSec,
      passingPercent,
      examAttempts,
      getConceptStatus,
      fsrsCards,
    ],
  );

  const applyExtraWorkspaceFilters = useCallback(
    (
      facts: readonly QuestionDiagnosticFact[],
      opts?: {
        skipPacingSeries?: boolean;
        skipQuadrants?: boolean;
        skipConfidences?: boolean;
        skipAnswerChanged?: boolean;
      },
    ) => {
      const series = opts?.skipPacingSeries ? undefined : state.pacingSeries;
      const quads = opts?.skipQuadrants ? undefined : state.speedQuadrants;
      const confs = opts?.skipConfidences ? undefined : state.confidenceLevels;
      const onlyChanged = opts?.skipAnswerChanged ? false : Boolean(state.onlyAnswerChanged);
      if (!series?.length && !quads?.length && !confs?.length && !onlyChanged) return [...facts];
      return facts.filter((f) => {
        if (series && series.length > 0 && !series.includes(getFactPacingSeries(f))) return false;
        if (quads && quads.length > 0 && !quads.includes(f.quadrant)) return false;
        if (confs && confs.length > 0 && (!f.confidence || !confs.includes(f.confidence))) return false;
        if (onlyChanged && f.answerChangeCount <= 0) return false;
        return true;
      });
    },
    [state.pacingSeries, state.speedQuadrants, state.confidenceLevels, state.onlyAnswerChanged],
  );

  // 3. Strictly additive sliced report (recomputed from atomic facts on any cross-filter)
  const hasExtraFilter = Boolean(
    state.pacingSeries?.length ||
      state.speedQuadrants?.length ||
      state.confidenceLevels?.length ||
      state.onlyAnswerChanged,
  );
  const isFiltered = hasActiveSliceFilter(state.filter) || hasExtraFilter;
  const filteredFacts = useMemo(() => {
    if (!isFiltered) return baseFacts;
    const core = filterQuestionFacts(baseFacts, state.filter);
    return applyExtraWorkspaceFilters(core);
  }, [baseFacts, state.filter, isFiltered, applyExtraWorkspaceFilters]);
  const activeReport = useMemo(() => {
    if (!isFiltered) return baseReport;
    return aggregateDiagnostics({
      examId,
      currentAttemptId,
      title,
      course: activeCourse,
      facts: filteredFacts,
      adaptiveProfile,
      elapsedSec,
      passingPercent,
      previousAttempts: examAttempts,
      getConceptStatus,
      fsrsCards,
      baseQuestionCount: baseFacts.length,
    });
  }, [
    isFiltered,
    baseReport,
    examId,
    currentAttemptId,
    title,
    activeCourse,
    filteredFacts,
    adaptiveProfile,
    elapsedSec,
    passingPercent,
    examAttempts,
    getConceptStatus,
    fsrsCards,
    baseFacts.length,
  ]);

  // Source-chart self-exclusion reports (so clicking a bar keeps sibling bars visible for comparison)
  const typeChartReport = useMemo(() => {
    if (!isFiltered || !state.filter.assessmentTypes?.length) return activeReport;
    const exclFacts = applyExtraWorkspaceFilters(
      filterQuestionFacts(baseFacts, state.filter, 'assessmentTypes'),
    );
    return aggregateDiagnostics({
      examId,
      currentAttemptId,
      title,
      course: activeCourse,
      facts: exclFacts,
      adaptiveProfile,
      elapsedSec,
      passingPercent,
      previousAttempts: examAttempts,
      getConceptStatus,
      fsrsCards,
      baseQuestionCount: baseFacts.length,
    });
  }, [
    isFiltered,
    state.filter,
    activeReport,
    baseFacts,
    applyExtraWorkspaceFilters,
    examId,
    currentAttemptId,
    title,
    activeCourse,
    adaptiveProfile,
    elapsedSec,
    passingPercent,
    examAttempts,
    getConceptStatus,
    fsrsCards,
  ]);

  const moduleChartReport = useMemo(() => {
    if (!isFiltered || (!state.filter.moduleIds?.length && !state.filter.conceptIds?.length)) {
      return activeReport;
    }
    const exclFacts = applyExtraWorkspaceFilters(
      filterQuestionFacts(
        baseFacts,
        { ...state.filter, moduleIds: undefined, conceptIds: undefined },
      ),
    );
    return aggregateDiagnostics({
      examId,
      currentAttemptId,
      title,
      course: activeCourse,
      facts: exclFacts,
      adaptiveProfile,
      elapsedSec,
      passingPercent,
      previousAttempts: examAttempts,
      getConceptStatus,
      fsrsCards,
      baseQuestionCount: baseFacts.length,
    });
  }, [
    isFiltered,
    state.filter,
    activeReport,
    baseFacts,
    applyExtraWorkspaceFilters,
    examId,
    currentAttemptId,
    title,
    activeCourse,
    adaptiveProfile,
    elapsedSec,
    passingPercent,
    examAttempts,
    getConceptStatus,
    fsrsCards,
  ]);

  const difficultyChartReport = useMemo(() => {
    if (!isFiltered || !state.filter.difficultyBands?.length) return activeReport;
    const exclFacts = applyExtraWorkspaceFilters(
      filterQuestionFacts(baseFacts, state.filter, 'difficultyBands'),
    );
    return aggregateDiagnostics({
      examId,
      currentAttemptId,
      title,
      course: activeCourse,
      facts: exclFacts,
      adaptiveProfile,
      elapsedSec,
      passingPercent,
      previousAttempts: examAttempts,
      getConceptStatus,
      fsrsCards,
      baseQuestionCount: baseFacts.length,
    });
  }, [
    isFiltered,
    state.filter,
    activeReport,
    baseFacts,
    applyExtraWorkspaceFilters,
    examId,
    currentAttemptId,
    title,
    activeCourse,
    adaptiveProfile,
    elapsedSec,
    passingPercent,
    examAttempts,
    getConceptStatus,
    fsrsCards,
  ]);

  const pacingChartReport = useMemo(() => {
    if (
      !isFiltered ||
      (!state.filter.questionIndexRange &&
        !state.filter.onlyOverBudget &&
        !state.pacingSeries?.length &&
        !state.speedQuadrants?.length)
    ) {
      return activeReport;
    }
    const core = filterQuestionFacts(baseFacts, {
      ...state.filter,
      questionIndexRange: undefined,
      onlyOverBudget: undefined,
    });
    const exclFacts = applyExtraWorkspaceFilters(core, {
      skipPacingSeries: true,
      skipQuadrants: true,
    });
    return aggregateDiagnostics({
      examId,
      currentAttemptId,
      title,
      course: activeCourse,
      facts: exclFacts,
      adaptiveProfile,
      elapsedSec,
      passingPercent,
      previousAttempts: examAttempts,
      getConceptStatus,
      fsrsCards,
      baseQuestionCount: baseFacts.length,
    });
  }, [
    isFiltered,
    state.filter,
    state.pacingSeries,
    state.speedQuadrants,
    activeReport,
    baseFacts,
    applyExtraWorkspaceFilters,
    examId,
    currentAttemptId,
    title,
    activeCourse,
    adaptiveProfile,
    elapsedSec,
    passingPercent,
    examAttempts,
    getConceptStatus,
    fsrsCards,
  ]);

  const habitsChartReport = useMemo(() => {
    if (
      !isFiltered ||
      (!state.pacingSeries?.length &&
        !state.speedQuadrants?.length &&
        !state.confidenceLevels?.length &&
        !state.onlyAnswerChanged &&
        !state.filter.behavioralCertainties?.length)
    ) {
      return activeReport;
    }
    const core = filterQuestionFacts(baseFacts, state.filter, 'behavioralCertainties');
    return aggregateDiagnostics({
      examId,
      currentAttemptId,
      title,
      course: activeCourse,
      facts: core,
      adaptiveProfile,
      elapsedSec,
      passingPercent,
      previousAttempts: examAttempts,
      getConceptStatus,
      fsrsCards,
      baseQuestionCount: baseFacts.length,
    });
  }, [
    isFiltered,
    state.filter,
    state.pacingSeries,
    state.speedQuadrants,
    state.confidenceLevels,
    state.onlyAnswerChanged,
    activeReport,
    baseFacts,
    examId,
    currentAttemptId,
    title,
    activeCourse,
    adaptiveProfile,
    elapsedSec,
    passingPercent,
    examAttempts,
    getConceptStatus,
    fsrsCards,
  ]);

  // Reactive rule-routed pedagogical insights for all 6 diagnostic charts (updates live on cross-filter)
  const diagnosticInsights = useMemo(
    () => ({
      assessmentType: routeAssessmentTypeInsight(
        typeChartReport.assessmentTypes,
        typeChartReport.scorePct,
      ),
      difficultyMatrix: routeDifficultyMatrixInsight(
        difficultyChartReport.difficultyBands,
        difficultyChartReport.difficultyCliff,
        baseReport.crossMatrices.unitByType,
        baseReport.crossMatrices.difficultyTierByType,
      ),
      weaknessRose: routeWeaknessRoseInsight(
        moduleChartReport.moduleRollup,
        moduleChartReport.conceptMatrix,
        activeReport.rootCauseCandidates,
      ),
      selfVsExam: routeSelfVsExamInsight(
        moduleChartReport.moduleRollup,
        adaptiveProfile.masteryRatingTier !== 'degraded',
      ),
      pacingPulse: routePacingPulseInsight(pacingChartReport.pacing),
      habitsCertainty: routeHabitsCertaintyInsight(
        filteredFacts,
        activeReport.confidenceCalibration,
        activeReport.eliminationAudit,
        activeReport.answerChangeAudit,
        activeReport.scorePct,
        activeReport.trueMasteryPct,
      ),
    }),
    [
      typeChartReport,
      difficultyChartReport,
      baseReport.crossMatrices,
      moduleChartReport,
      activeReport,
      adaptiveProfile.masteryRatingTier,
      pacingChartReport,
      filteredFacts,
    ],
  );

  const handleDiagnosticInsightAction = useCallback(
    (action: ChartInsightAction) => {
      switch (action.kind) {
        case 'filter_type':
          if (action.payload) {
            dispatch({ type: 'TOGGLE_ASSESSMENT_TYPE', value: action.payload as AssessmentType });
            pulseZone3();
          }
          break;
        case 'filter_band':
          if (action.payload) {
            dispatch({ type: 'TOGGLE_DIFFICULTY_BAND', value: action.payload as DifficultyBand });
          }
          break;
        case 'filter_module':
          if (action.payload) {
            dispatch({ type: 'TOGGLE_MODULE', value: action.payload });
          }
          break;
        case 'filter_concept':
          if (action.payload) {
            dispatch({ type: 'TOGGLE_CONCEPT', value: action.payload, openProfile: true });
            pulseZone3();
          }
          break;
        case 'filter_over_budget':
          dispatch({ type: 'TOGGLE_OVER_BUDGET' });
          break;
        case 'filter_eliminated':
          dispatch({ type: 'TOGGLE_LOSS_REASON', value: 'eliminated_correct' });
          break;
        case 'open_concept':
          if (action.payload) openConceptDrawer(action.payload);
          break;
        case 'open_question':
          if (action.payload && onJumpToQuestion) onJumpToQuestion(action.payload);
          break;
        case 'jump_flashcards':
          navigate({ view: 'flashcards' });
          break;
        default:
          break;
      }
    },
    [navigate, onJumpToQuestion, openConceptDrawer, pulseZone3],
  );

  // Selected Step-1 remediation concepts
  const [selectedStep1Ids, setSelectedStep1Ids] = useState<string[]>(
    () => baseReport.prescription.step1ConceptIds,
  );
  const step1Sig = baseReport.prescription.step1ConceptIds.join('|');
  useEffect(() => {
    setSelectedStep1Ids(baseReport.prescription.step1ConceptIds);
    setStep1Applied(false);
  }, [examId, currentAttemptId, step1Sig]);

  const aiProfileReady = useMemo(() => {
    const cfg = loadAiConfig();
    return isProfileReady(getActiveAiProfile(cfg));
  }, []);

  const daysUntilExam = useMemo(
    () => getDaysUntilExam(loadCourseExamDate(activeCourse.meta.id, activeCourse.meta.examDate)),
    [activeCourse.meta.id, activeCourse.meta.examDate],
  );

  // Drill-down computed data for Zone 3
  const typeDrilldownData = useMemo(() => {
    if (state.zone3Stage.kind !== 'type_drill') return null;
    return computeTypeTimingDrilldown(baseFacts, state.zone3Stage.type);
  }, [state.zone3Stage, baseFacts]);

  const conceptProfileData = useMemo(() => {
    if (state.zone3Stage.kind !== 'concept_profile') return null;
    const targetConceptId = state.zone3Stage.conceptId;
    const row = baseReport.conceptMatrix.find((c) => c.conceptId === targetConceptId);
    if (!row) return null;
    const history = computeConceptLongitudinalHistory(
      row.conceptId,
      examAttempts,
      activeCourse,
    );
    return { row, history };
  }, [state.zone3Stage, baseReport.conceptMatrix, examAttempts, activeCourse]);

  const multiConceptCompareRows = useMemo(() => {
    const selectedIds = state.filter.conceptIds ?? [];
    if (selectedIds.length < 2) return [];
    const idSet = new Set(selectedIds);
    return baseReport.conceptMatrix.filter((c) => idSet.has(c.conceptId));
  }, [state.filter.conceptIds, baseReport.conceptMatrix]);

  const multiTypeCompareRows = useMemo(() => {
    const selectedTypes = state.filter.assessmentTypes ?? [];
    if (selectedTypes.length < 2) return [];
    const typeSet = new Set(selectedTypes);
    return baseReport.assessmentTypes.filter((t) => typeSet.has(t.type));
  }, [state.filter.assessmentTypes, baseReport.assessmentTypes]);

  // Active filter chips for sticky scope bar & DataLedgerTable
  const activeFilterChips: DataLedgerFilterChip[] = useMemo(() => {
    const chips: DataLedgerFilterChip[] = [];
    for (const t of state.filter.assessmentTypes ?? []) {
      const m = ASSESSMENT_TYPE_META[t];
      chips.push({
        id: `type:${t}`,
        label: `${isEn ? 'Type' : '考法'}: ${isEn ? m.shortEn : m.shortZh}`,
        onRemove: () => dispatch({ type: 'TOGGLE_ASSESSMENT_TYPE', value: t }),
      });
    }
    for (const b of state.filter.difficultyBands ?? []) {
      const m = DIFFICULTY_BAND_META[b];
      chips.push({
        id: `band:${b}`,
        label: `${isEn ? 'Diff' : '难度'}: ${m.rangeLabel} ${isEn ? m.labelEn : m.labelZh}`,
        onRemove: () => dispatch({ type: 'TOGGLE_DIFFICULTY_BAND', value: b }),
      });
    }
    for (const mid of state.filter.moduleIds ?? []) {
      const mod = activeCourse.modules.find((m) => m.meta.id === mid);
      chips.push({
        id: `mod:${mid}`,
        label: `${isEn ? 'Unit' : '单元'}: ${mod ? (isEn ? mod.meta.title.en : mod.meta.title.zh) : mid}`,
        onRemove: () => dispatch({ type: 'TOGGLE_MODULE', value: mid }),
      });
    }
    for (const cid of state.filter.conceptIds ?? []) {
      const c = activeCourse.concepts[cid]?.concept;
      chips.push({
        id: `cid:${cid}`,
        label: `${isEn ? 'Concept' : '知识点'}: ${c ? (isEn ? c.titleEn : c.titleZh) : cid}`,
        onRemove: () => dispatch({ type: 'TOGGLE_CONCEPT', value: cid }),
      });
    }
    for (const lr of state.filter.lossReasons ?? []) {
      const m = LOSS_REASON_META[lr];
      chips.push({
        id: `loss:${lr}`,
        label: isEn ? m.shortEn : m.shortZh,
        onRemove: () => dispatch({ type: 'TOGGLE_LOSS_REASON', value: lr }),
      });
    }
    for (const bc of state.filter.behavioralCertainties ?? []) {
      chips.push({
        id: `cert:${bc}`,
        label: getBehavioralCertaintyLabel(bc, locale),
        onRemove: () => dispatch({ type: 'TOGGLE_CERTAINTY', value: bc }),
      });
    }
    const pacingSeriesLabels: Record<PacingBarSeriesKey, { zh: string; en: string }> = {
      correct: { zh: '正确', en: 'Correct' },
      missed: { zh: '失分', en: 'Missed' },
      time_sink: { zh: '超时卡壳', en: 'Time sink' },
    };
    for (const s of state.pacingSeries ?? []) {
      chips.push({
        id: `series:${s}`,
        label: `${isEn ? 'Series' : '节奏'}: ${isEn ? pacingSeriesLabels[s].en : pacingSeriesLabels[s].zh}`,
        onRemove: () => dispatch({ type: 'TOGGLE_PACING_SERIES', value: s, facts: baseFacts }),
      });
    }
    const quadLabels: Record<SpeedAccuracyQuadrant, { zh: string; en: string }> = {
      fast_right: { zh: '快而准', en: 'Fast & Right' },
      slow_right: { zh: '稳而慢', en: 'Slow & Right' },
      fast_wrong: { zh: '冲动快错', en: 'Rushed Miss' },
      slow_wrong: { zh: '死磕慢错', en: 'Slow Miss' },
    };
    for (const q of state.speedQuadrants ?? []) {
      chips.push({
        id: `quad:${q}`,
        label: `${isEn ? 'Pace' : '象限'}: ${isEn ? quadLabels[q].en : quadLabels[q].zh}`,
        onRemove: () => dispatch({ type: 'TOGGLE_SPEED_QUADRANT', value: q, facts: baseFacts }),
      });
    }
    const confLabels: Record<ConfidenceLevel, { zh: string; en: string }> = {
      sure: { zh: '确定', en: 'Confident' },
      unsure: { zh: '犹豫', en: 'Unsure' },
      guess: { zh: '蒙的', en: 'Guess' },
    };
    for (const c of state.confidenceLevels ?? []) {
      chips.push({
        id: `conf:${c}`,
        label: `${isEn ? 'Confidence' : '把握度'}: ${isEn ? confLabels[c].en : confLabels[c].zh}`,
        onRemove: () => dispatch({ type: 'TOGGLE_CONFIDENCE_LEVEL', value: c }),
      });
    }
    if (state.onlyAnswerChanged) {
      chips.push({
        id: 'answer-changed',
        label: isEn ? 'Revised answer' : '改过答案',
        onRemove: () => dispatch({ type: 'TOGGLE_ANSWER_CHANGED' }),
      });
    }
    if (state.filter.questionIndexRange) {
      const [lo, hi] = state.filter.questionIndexRange;
      chips.push({
        id: 'range',
        label: `Q${lo + 1}–Q${hi + 1}`,
        onRemove: () => dispatch({ type: 'SET_INDEX_RANGE', range: undefined }),
      });
    }
    if (state.filter.onlyOverBudget) {
      chips.push({
        id: 'over-budget',
        label: isEn ? 'Over budget' : '仅超时题',
        onRemove: () => dispatch({ type: 'TOGGLE_OVER_BUDGET' }),
      });
    }
    if (state.filter.onlyWrong) {
      chips.push({
        id: 'only-wrong',
        label: isEn ? 'Missed only' : '仅失分题',
        onRemove: () => dispatch({ type: 'TOGGLE_ONLY_WRONG' }),
      });
    }
    if (state.filter.searchQuery && state.filter.searchQuery.trim()) {
      chips.push({
        id: 'search',
        label: `${isEn ? 'Search' : '搜索'}: "${state.filter.searchQuery.trim()}"`,
        onRemove: () => dispatch({ type: 'SET_SEARCH', query: '' }),
      });
    }
    return chips;
  }, [
    state.filter,
    state.pacingSeries,
    state.speedQuadrants,
    state.confidenceLevels,
    state.onlyAnswerChanged,
    baseFacts,
    activeCourse,
    isEn,
    locale,
  ]);

  // Actions
  const handleBoostConceptsToFlashcards = async (conceptIds: string[], toastLabel?: string) => {
    if (conceptIds.length === 0) return;
    for (const cid of conceptIds) {
      await markConceptWeakness(cid, {
        source: 'wrong_item',
        reason: isEn ? `Exam diagnostic (${title})` : `考后诊断 (${title})`,
        boostFsrs: true,
        boostLevel: 2,
        lowerMasteryTo2: dropMasteryOnApply,
      });
    }
    setStep1Applied(true);
    showToast(
      toastLabel ??
        (isEn
          ? `Boosted flashcards for ${conceptIds.length} weak concept(s) (+2)`
          : `已为 ${conceptIds.length} 个薄弱知识点加入今日闪卡优先强化 (+2)`),
    );
  };

  const handleJumpWeakFlashcards = (targetIds?: string[]) => {
    const ids =
      targetIds && targetIds.length > 0
        ? targetIds
        : selectedStep1Ids.length > 0
          ? selectedStep1Ids
          : baseReport.prescription.step1ConceptIds;
    navigate({
      view: 'flashcards',
      conceptIds: ids.length > 0 ? ids : undefined,
      scopeLabel: isEn ? `${title} · Weak Cards` : `${title} · 本场薄弱闪卡`,
      initialScope: 'cram',
      initialCramFilter: {
        conceptIds: ids.length > 0 ? ids : undefined,
        rescheduleLongTerm: true,
      },
    });
  };

  const handlePracticeWeakestTypeCrossExam = () => {
    const weakType = baseReport.weakestAssessmentType;
    if (!weakType) return;
    const matched: CompiledQuestion[] = [];
    for (const ex of activeCourse.exams) {
      for (const q of ex.questions) {
        if (
          q.assessmentType === weakType.type ||
          Boolean(q.parts?.some((p) => p.assessmentType === weakType.type))
        ) {
          matched.push(q);
        }
      }
    }
    if (matched.length === 0) return;
    navigate({
      view: 'exam',
      examId: `type-${weakType.type}`,
      customTitle: isEn
        ? `Focused Drill · ${weakType.labelEn}`
        : `薄弱考法专项练 · ${weakType.labelZh}`,
      customQuestions: matched,
    });
  };

  const handleLaunchExamCoach = async () => {
    const promptText = buildExamCoachPrompt(baseReport, activeCourse, {
      locale,
      dueFsrsCount: dueFsrsCards.length,
      daysUntilExam,
    });
    if (aiProfileReady) {
      openAiTutor({
        promptModeId: 'exam_coach',
        conceptIds: baseReport.prescription.step1ConceptIds,
        sourceLabel: isEn ? 'Post-Exam Study Coach' : '考后复盘规划师',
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
            ? 'Copied diagnostic prompt — paste into any AI chat for a study plan.'
            : '已复制完整考后复盘提示词，粘贴到任意 AI 对话即可生成复习计划。',
        );
      } catch {
        showToast(isEn ? 'Copy failed' : '复制失败，请检查剪贴板权限');
      }
    }
  };

  // Ledger Columns: Questions View
  const questionColumns: DataLedgerColumn<QuestionDiagnosticFact>[] = useMemo(
    () => [
      {
        id: 'index',
        header: isEn ? 'Item' : '题号',
        sortBy: (f) => f.index,
        cell: (f) => (
          <div className="flex items-center gap-1.5">
            <span className="font-mono font-semibold text-foreground">Q{f.index + 1}</span>
            {baseReport.persistentMissQuestionIds.includes(f.questionId) && (
              <span
                title={isEn ? 'Missed across multiple attempts' : '跨场反复失分'}
                className="rounded bg-sem-core-soft px-1 py-0.5 text-[10px] font-medium text-sem-core"
              >
                {isEn ? 'Repeat' : '顽固'}
              </span>
            )}
          </div>
        ),
      },
      {
        id: 'outcome',
        header: isEn ? 'Score' : '得分',
        align: 'right',
        sortBy: (f) => (f.totalMarks > 0 ? f.earnedMarks / f.totalMarks : 0),
        cell: (f) => (
          <span
            className={cn(
              'font-mono font-semibold',
              f.isCorrect ? 'text-sem-ok' : f.earnedMarks > 0 ? 'text-sem-warn' : 'text-sem-core',
            )}
          >
            {f.earnedMarks}/{f.totalMarks}
          </span>
        ),
      },
      {
        id: 'type',
        header: isEn ? 'Type' : '考察类型',
        hideBelow: 'md',
        sortBy: (f) => f.assessmentTypeSlices[0]?.type ?? '',
        cell: (f) => {
          const t = f.assessmentTypeSlices[0]?.type;
          if (!t) return <span className="text-muted-foreground">—</span>;
          const m = ASSESSMENT_TYPE_META[t];
          return <span className="text-foreground/85">{isEn ? m.shortEn : m.shortZh}</span>;
        },
      },
      {
        id: 'diff',
        header: isEn ? 'Diff' : '难度',
        align: 'center',
        hideBelow: 'lg',
        sortBy: (f) => f.difficultyScore,
        cell: (f) => (
          <span className="font-mono text-[11px] text-muted-foreground">
            {f.difficultyScore}/10
          </span>
        ),
      },
      {
        id: 'time',
        header: isEn ? 'Focus Time' : '专注用时',
        align: 'right',
        sortBy: (f) => f.activeTimeSec,
        cell: (f) => (
          <span
            className={cn(
              'font-mono',
              f.isTimeSink ? 'font-semibold text-sem-core' : f.isOverBudget ? 'text-sem-warn' : 'text-foreground/85',
            )}
          >
            {f.activeTimeSec}s
            <span className="text-[10.5px] text-muted-foreground">/{f.estimatedSec}s</span>
          </span>
        ),
      },
      {
        id: 'certainty',
        header: isEn ? 'State' : '答题状态',
        hideBelow: 'sm',
        sortBy: (f) => f.behavioralCertainty,
        cell: (f) => (
          <Badge
            variant={
              f.behavioralCertainty === 'decisive'
                ? 'ok'
                : f.behavioralCertainty === 'rapid_guess' || f.behavioralCertainty === 'stalled'
                  ? 'warn'
                  : 'neutral'
            }
          >
            {getBehavioralCertaintyLabel(f.behavioralCertainty, locale)}
          </Badge>
        ),
      },
      {
        id: 'reason',
        header: isEn ? 'Key Finding' : '主要诊断',
        sortBy: (f) => f.primaryLossReason ?? 'zzz',
        cell: (f) => {
          if (!f.primaryLossReason) {
            return (
              <span className="inline-flex items-center gap-1 text-sem-ok">
                <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                {isEn ? 'Solid' : '稳健得分'}
              </span>
            );
          }
          const m = LOSS_REASON_META[f.primaryLossReason];
          return <Badge variant={m.tone}>{isEn ? m.shortEn : m.shortZh}</Badge>;
        },
      },
    ],
    [isEn, locale, baseReport.persistentMissQuestionIds],
  );

  // Ledger Columns: Concepts View
  const conceptColumns: DataLedgerColumn<ConceptRemediationRow>[] = useMemo(
    () => [
      {
        id: 'concept',
        header: isEn ? 'Concept' : '知识点',
        sortBy: (c) => (isEn ? c.titleEn : c.titleZh),
        cell: (c) => (
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate font-medium text-foreground">
              {isEn ? c.titleEn : c.titleZh}
            </span>
            {c.persistentMissAttempts >= 2 && (
              <Badge variant="core" className="shrink-0">
                {isEn ? `${c.persistentMissAttempts}× miss` : `连错 ${c.persistentMissAttempts} 场`}
              </Badge>
            )}
          </div>
        ),
      },
      {
        id: 'score',
        header: isEn ? 'Exam Score' : '实考得分率',
        align: 'right',
        sortBy: (c) => c.scorePct,
        cell: (c) => (
          <span
            className={cn(
              'font-mono font-semibold',
              c.scorePct >= 80 ? 'text-sem-ok' : c.scorePct >= 60 ? 'text-sem-warn' : 'text-sem-core',
            )}
          >
            {c.scorePct}% ({c.earnedMarks}/{c.totalMarks})
          </span>
        ),
      },
      {
        id: 'missed',
        header: isEn ? 'Missed' : '失分题数',
        align: 'right',
        hideBelow: 'sm',
        sortBy: (c) => c.missedQuestionIds.length,
        cell: (c) => (
          <span className="font-mono text-muted-foreground">
            {c.missedQuestionIds.length}/{c.questionIds.length}
          </span>
        ),
      },
      {
        id: 'cards',
        header: isEn ? 'Flashcards' : '关联闪卡',
        align: 'right',
        hideBelow: 'md',
        sortBy: (c) => c.dueCardCount,
        cell: (c) => (
          <span className="font-mono text-muted-foreground">
            {c.linkedCardCount}
            {c.dueCardCount > 0 && (
              <span className="ml-1 text-sem-warn">({c.dueCardCount} {isEn ? 'due' : '待复习'})</span>
            )}
          </span>
        ),
      },
      {
        id: 'priority',
        header: isEn ? 'Priority' : '修复紧迫度',
        align: 'right',
        sortBy: (c) => c.remediationPriority,
        cell: (c) => (
          <div className="inline-flex items-center gap-1.5">
            <span className="font-mono text-[11px] font-semibold text-foreground">
              {c.remediationPriority.toFixed(1)}
            </span>
            <Button
              size="xs"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                dispatch({ type: 'SET_ZONE3_STAGE', stage: { kind: 'concept_profile', conceptId: c.conceptId } });
                pulseZone3();
              }}
            >
              {isEn ? 'Trend' : '看走势'}
            </Button>
            <Button
              size="xs"
              variant="soft"
              onClick={(e) => {
                e.stopPropagation();
                openConceptDrawer(c.conceptId);
              }}
            >
              {isEn ? 'Note' : '笔记'}
            </Button>
          </div>
        ),
      },
    ],
    [isEn, openConceptDrawer, pulseZone3],
  );

  const primaryRetryList = baseReport.wrongOrWeakQuestions;
  const top3ConceptIds = useMemo(() => {
    const set = new Set<string>();
    for (const v of baseReport.topVerdicts) {
      for (const cid of v.conceptIds) {
        if (set.size < 3) set.add(cid);
      }
    }
    if (set.size === 0) {
      for (const c of baseReport.conceptMatrix.slice(0, 3)) set.add(c.conceptId);
    }
    return Array.from(set);
  }, [baseReport.topVerdicts, baseReport.conceptMatrix]);

  const typePanelActive = Boolean(
    state.filter.assessmentTypes?.length ||
      state.filter.difficultyBands?.length ||
      state.filter.difficultyTiers?.length ||
      (state.zone2LeftTab === 'type_dual' ? typeChartDirty : difficultyChartDirty) ||
      state.zone3Stage.kind === 'type_drill' ||
      state.zone3Stage.kind === 'multi_type_compare',
  );

  const modulePanelActive = Boolean(
    state.filter.moduleIds?.length ||
      state.filter.conceptIds?.length ||
      (state.zone2RightTab === 'rose' ? roseChartDirty : dumbbellChartDirty) ||
      state.zone3Stage.kind === 'concept_profile' ||
      state.zone3Stage.kind === 'multi_concept_compare',
  );

  // Strictly panel-local reset ownership: `chart-reset-pacing` tracks and resets only left-panel
  // pacing controls (range brush, over-budget, series legend, ref lines, pinned bar); right-panel
  // `speedQuadrants` are owned by `chart-reset-habits` (while workspace Reset All clears both).
  const pacingPanelActive = Boolean(
    state.filter.questionIndexRange ||
      state.filter.onlyOverBudget ||
      state.pacingSeries?.length ||
      !showBudgetLine ||
      !showMaLine ||
      pacingHasPinned,
  );

  const habitsPanelActive = Boolean(
    state.speedQuadrants?.length ||
      state.confidenceLevels?.length ||
      state.onlyAnswerChanged ||
      state.filter.behavioralCertainties?.length ||
      state.filter.lossReasons?.includes('eliminated_correct'),
  );

  // Score Hero Semantic Threshold Tone ("破形" Scale Break + Dark Cockpit Restraint)
  const scoreHeroTextClass =
    activeReport.scorePct >= 80
      ? 'text-sem-ok'
      : activeReport.scorePct >= 60
        ? 'text-sem-warn'
        : 'text-sem-core';
  const scoreHeroBarClass =
    activeReport.scorePct >= 80
      ? 'bg-sem-ok'
      : activeReport.scorePct >= 60
        ? 'bg-sem-warn'
        : 'bg-sem-core';
  const luckyGuessGapPct = Math.max(0, activeReport.scorePct - activeReport.trueMasteryPct);
  const paceDeviationPct = activeReport.pacing.paceDeviationPct;
  const hasPaceBudget = activeReport.pacing.avgEstimatedSec > 0;

  // Peak-End Rule ("Peak"): Deterministic Strength Anchor protecting Bandura Self-Efficacy
  const peakHighlight = useMemo(() => {
    const strongType = [...activeReport.assessmentTypes]
      .filter((item) => item.questionCount > 0 && item.accuracyPct >= 80)
      .sort((a, b) => b.accuracyPct - a.accuracyPct || b.totalMarks - a.totalMarks)[0];
    const strongConcept = [...activeReport.conceptMatrix]
      .filter((c) => c.totalMarks > 0 && c.scorePct >= 80)
      .sort((a, b) => b.scorePct - a.scorePct || b.totalMarks - a.totalMarks)[0];
    const positiveDelta =
      activeReport.deltaFromHistoryPct !== null && activeReport.deltaFromHistoryPct > 0
        ? activeReport.deltaFromHistoryPct
        : null;

    if (strongType) {
      const typeLabel = isEn ? strongType.labelEn : strongType.labelZh;
      const secondaryNote =
        positiveDelta !== null
          ? isEn
            ? `Up +${positiveDelta}% vs previous`
            : `较上次提升 +${positiveDelta}%`
          : strongConcept
            ? isEn
              ? `Top concept: ${strongConcept.titleEn} (${strongConcept.scorePct}%)`
              : `稳健考点「${strongConcept.titleZh}」(${strongConcept.scorePct}%)`
            : null;
      return {
        primary: isEn
          ? `${typeLabel} hit ${strongType.accuracyPct}% (${strongType.earnedMarks}/${strongType.totalMarks} pts)`
          : `「${typeLabel}」得分率高达 ${strongType.accuracyPct}%（${strongType.earnedMarks}/${strongType.totalMarks} 分）`,
        secondary: secondaryNote,
      };
    }

    if (positiveDelta !== null) {
      return {
        primary: isEn
          ? `Score jumped +${positiveDelta}% compared to your previous baseline`
          : `实考得分较上次基线跃升 +${positiveDelta}%，复习投入已兑现`,
        secondary: strongConcept
          ? isEn
            ? `Mastered: ${strongConcept.titleEn} (${strongConcept.scorePct}%)`
            : `已稳拿「${strongConcept.titleZh}」(${strongConcept.scorePct}%)`
          : null,
      };
    }

    if (strongConcept) {
      return {
        primary: isEn
          ? `Solid mastery on "${strongConcept.titleEn}" (${strongConcept.scorePct}%)`
          : `核心考点「${strongConcept.titleZh}」发挥稳健（${strongConcept.scorePct}%）`,
        secondary:
          activeReport.engagedRatePct >= 85
            ? isEn
              ? `${activeReport.engagedRatePct}% engaged focus`
              : `认真作答率 ${activeReport.engagedRatePct}%`
            : null,
      };
    }

    const bestType = [...activeReport.assessmentTypes]
      .filter((item) => item.questionCount > 0)
      .sort((a, b) => b.accuracyPct - a.accuracyPct || b.totalMarks - a.totalMarks)[0];
    if (bestType && bestType.accuracyPct > 0) {
      return {
        primary: isEn
          ? `Strongest anchor: ${bestType.labelEn} (${bestType.accuracyPct}%) · ${activeReport.correctCount}/${activeReport.questionCount} solved`
          : `当前相对优势项：「${bestType.labelZh}」(${bestType.accuracyPct}%)，已稳拿 ${activeReport.correctCount}/${activeReport.questionCount} 题`,
        secondary:
          activeReport.engagedRatePct >= 80
            ? isEn
              ? `Engaged answer rate ${activeReport.engagedRatePct}%`
              : `认真作答率达 ${activeReport.engagedRatePct}%`
            : null,
      };
    }

    return {
      primary: isEn
        ? `Completed ${activeReport.answeredCount}/${activeReport.questionCount} items with full diagnostic telemetry captured`
        : `已完成 ${activeReport.answeredCount}/${activeReport.questionCount} 题诊断采样，薄弱点已精准定位`,
      secondary: null,
    };
  }, [activeReport, isEn]);

  // Peak-End Rule ("End"): Forward-looking closing action summary (shared duration between heading & body)
  const closingAction = useMemo(() => {
    const topWeakConcept =
      baseReport.prescription.step2TopConcepts[0] ??
      baseReport.conceptMatrix.find((c) => c.missedQuestionIds.length > 0) ??
      null;
    const conceptTitle = topWeakConcept
      ? isEn
        ? topWeakConcept.titleEn
        : topWeakConcept.titleZh
      : null;
    const weakCount = primaryRetryList.length;
    const estMin = Math.max(2, Math.min(5, baseReport.prescription.step1EstimatedMin || 3));

    let summary: string;
    if (conceptTitle && weakCount > 0) {
      summary = isEn
        ? `Spend ${estMin} min closing the top gap "${conceptTitle}", then drill ${weakCount} weak item${weakCount === 1 ? '' : 's'} to lock in the gain.`
        : `先花 ${estMin} 分钟攻克失分最多的「${conceptTitle}」，并集中重刷 ${weakCount} 道薄弱题完成闭环。`;
    } else if (conceptTitle) {
      summary = isEn
        ? `Spend ${estMin} min reinforcing "${conceptTitle}" flashcards to convert this exam gap into durable memory.`
        : `先花 ${estMin} 分钟强化「${conceptTitle}」对应闪卡，把本场暴露的边界漏洞转化为长期记忆。`;
    } else if (weakCount > 0) {
      summary = isEn
        ? `Spend ${estMin} min reviewing ${weakCount} missed item${weakCount === 1 ? '' : 's'} in the Error Notebook while the problem context is still fresh.`
        : `趁记忆新鲜花 ${estMin} 分钟复盘这 ${weakCount} 道错题，即可迅速消解本卷失分项。`;
    } else {
      summary = isEn
        ? `Clean performance (${activeReport.scorePct}%). Consolidate edge details with a quick ${estMin}-min flashcard pass or advance to the next mock.`
        : `本场发挥扎实（${activeReport.scorePct}%），可用 ${estMin} 分钟闪卡巩固边界细节，或直接推进下一套测验。`;
    }

    return { estMin, summary };
  }, [activeReport.scorePct, baseReport, isEn, primaryRetryList.length]);

  const insightBadgeContrastClass =
    '[--sk-chart-core-ink:#9F1239] [--sk-chart-core-soft:rgba(244,63,94,0.12)] [--sk-chart-warn-ink:#92400E] [--sk-chart-warn-soft:rgba(245,158,11,0.14)] [--sk-chart-ok-ink:#065F46] [--sk-chart-ok-soft:rgba(16,185,129,0.13)] dark:[--sk-chart-core-ink:#FFE4E6] dark:[--sk-chart-core-soft:rgba(159,18,57,0.58)] dark:[--sk-chart-warn-ink:#FEF3C7] dark:[--sk-chart-warn-soft:rgba(146,64,14,0.55)] dark:[--sk-chart-ok-ink:#D1FAE5] dark:[--sk-chart-ok-soft:rgba(6,95,70,0.55)]';

  const workspaceBody = (
    <>
      {/* ZONE 1: Compact Decision Header + 4 Hairline KPIs + Loss Bar + Top-3 Verdict Strip */}
      <header className="rounded-xl border border-border/75 bg-surface overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 border-b border-border">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {onBack && (
                <Button size="xs" variant="ghost" onClick={onBack} className="-ml-1.5">
                  <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Back' : '返回'}
                </Button>
              )}
              <h1 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">
                {title}
              </h1>
              <Badge variant={activeReport.passed ? 'ok' : 'core'}>
                {activeReport.passed
                  ? isEn
                    ? `Passed (≥${passingPercent}%)`
                    : `已达标 (≥${passingPercent}%)`
                  : isEn
                    ? `Below target (${passingPercent}%)`
                    : `未达及格线 (${passingPercent}%)`}
              </Badge>
              {baseReport.badges.slice(0, 2).map((b) => (
                <Badge key={b.id} variant={b.tone} className="hidden sm:inline-flex">
                  <Award className="mr-1 h-3 w-3" strokeWidth={1.75} />
                  {isEn ? b.labelEn : b.labelZh}
                </Badge>
              ))}
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {isEn ? activeReport.strategyOneLinerEn : activeReport.strategyOneLinerZh}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Optional Historical Attempt Switcher */}
            {availableAttempts && availableAttempts.length > 1 && onSelectAttempt && (
              <UnifiedSelect<string>
                size="sm"
                align="end"
                value={currentAttemptId ?? ''}
                onChange={onSelectAttempt}
                ariaLabel={isEn ? 'Switch historical attempt' : '切换历史测验记录'}
                className="w-full sm:w-auto sm:min-w-[240px] max-w-[360px]"
                triggerClassName="bg-surface-subtle/60 hover:bg-surface-subtle"
                preferredPopoverWidth={360}
                wrapOptionLabels
                options={availableAttempts.map((att) => {
                  const pct =
                    att.totalMarks > 0 ? Math.round((att.earnedMarks / att.totalMarks) * 100) : 0;
                  const dt = (att.finishedAt ?? att.startedAt).slice(5, 10);
                  return {
                    value: att.id,
                    label: `${dt} · ${att.title || att.examId}`,
                    badge: `${pct}%`,
                  };
                })}
              />
            )}

            {/* Secondary actions tucked cleanly beside single primary CTA */}
            {onRetryWrong && primaryRetryList.length > 0 && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => onRetryWrong(primaryRetryList)}
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                {isEn
                  ? `Retry ${primaryRetryList.length} weak`
                  : `重刷 ${primaryRetryList.length} 题`}
              </Button>
            )}

            <Button size="xs" variant="outline" onClick={() => setShareOpen(true)}>
              <Share2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              {isEn ? 'Export' : '更多导出'}
            </Button>

            {/* STRICTLY 1 PRIMARY CTA in Header */}
            {onReviewAll ? (
              <Button size="xs" onClick={onReviewAll}>
                {isEn ? 'Review Questions' : '逐题复盘错题'}
              </Button>
            ) : (
              <Button size="xs" onClick={() => handleJumpWeakFlashcards()}>
                <Zap className="h-3.5 w-3.5" strokeWidth={1.75} />
                {isEn ? 'Drill Weak Cards' : '强化本场薄弱卡'}
              </Button>
            )}
          </div>
        </div>

        {/* Asymmetric lg:grid-cols-12 Diagnostic Ribbon (Score Hero Scale Break + Micro-Comparators) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border tabular-nums">
          {/* Cell 1 (lg:col-span-4): Exam Score Hero — Typographic Scale Break ("破形") + 3px Baseline */}
          <div className="relative lg:col-span-4 flex flex-col justify-between gap-2 px-5 pt-4 pb-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted-foreground">
                {isEn ? 'Exam Score' : '实考得分率'}
              </span>
              {activeReport.deltaFromHistoryPct !== null && (
                <span
                  className={cn(
                    'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold',
                    activeReport.deltaFromHistoryPct >= 0
                      ? 'bg-sem-ok-soft text-sem-ok'
                      : 'bg-sem-core-soft text-sem-core',
                  )}
                >
                  {activeReport.deltaFromHistoryPct >= 0 ? (
                    <ArrowUpRight className="h-3 w-3" strokeWidth={2} />
                  ) : (
                    <ArrowDownRight className="h-3 w-3" strokeWidth={2} />
                  )}
                  {activeReport.deltaFromHistoryPct >= 0 ? '+' : ''}
                  {activeReport.deltaFromHistoryPct}%{' '}
                  {isEn ? 'vs prev' : '较上次'}
                </span>
              )}
            </div>

            <div className="flex items-baseline justify-between gap-3">
              <div className="flex items-baseline gap-1">
                <span
                  className={cn(
                    'font-mono text-4xl sm:text-5xl font-black tracking-tighter leading-[0.88]',
                    scoreHeroTextClass,
                  )}
                >
                  {activeReport.scorePct}
                </span>
                <span
                  className={cn(
                    'font-mono text-lg font-bold leading-none opacity-80',
                    scoreHeroTextClass,
                  )}
                >
                  %
                </span>
              </div>
              <div className="flex items-baseline gap-1 font-mono text-xs text-muted-foreground">
                <span className="font-semibold text-foreground/85">
                  {activeReport.earnedMarks}/{activeReport.totalMarks}
                </span>
                <span>{isEn ? 'pts' : '分'}</span>
              </div>
            </div>

            {/* Crisp 3px semantic score progress baseline anchored to bottom edge */}
            <div
              aria-hidden="true"
              className="absolute inset-x-0 bottom-0 h-[3px] bg-surface-subtle overflow-hidden"
            >
              <div
                className={cn('h-full transition-[width] duration-300', scoreHeroBarClass)}
                style={{ width: `${Math.max(0, Math.min(100, activeReport.scorePct))}%` }}
              />
              {passingPercent > 0 && passingPercent < 100 && (
                <span
                  className="absolute top-0 bottom-0 w-[1.5px] bg-foreground/40"
                  style={{ left: `${passingPercent}%` }}
                />
              )}
            </div>
          </div>

          {/* Cells 2-4 (lg:col-span-8): Subordinate Metrics with Explicit Comparators */}
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border">
            {/* Cell 2: True Mastery + Lucky-Guess Gap */}
            <div className="flex flex-col justify-between gap-1.5 px-5 py-4">
              <div className="text-[11px] font-medium text-muted-foreground">
                {isEn ? 'True Mastery (excl. guesses)' : '真实掌握率（扣除蒙对）'}
              </div>
              <div className="flex items-baseline gap-1">
                <span className="font-mono text-2xl font-bold tracking-tight leading-none text-foreground">
                  {activeReport.trueMasteryPct}
                </span>
                <span className="text-xs font-medium text-muted-foreground">%</span>
              </div>
              <div className="text-[11px]">
                {luckyGuessGapPct >= 5 ? (
                  <span className="inline-flex items-center rounded bg-sem-warn-soft px-1.5 py-0.5 font-mono font-semibold text-sem-warn">
                    -{luckyGuessGapPct}% {isEn ? 'lucky-guess gap' : '蒙对虚高'}
                  </span>
                ) : activeReport.confidenceCalibration.luckyGuesses.length > 0 ? (
                  <span className="text-muted-foreground">
                    {isEn
                      ? `${activeReport.confidenceCalibration.luckyGuesses.length} lucky guess${activeReport.confidenceCalibration.luckyGuesses.length === 1 ? '' : 'es'}`
                      : `含 ${activeReport.confidenceCalibration.luckyGuesses.length} 题蒙对`}
                  </span>
                ) : (
                  <span className="font-medium text-sem-ok">
                    {isEn ? 'Zero lucky-guess inflation' : '零蒙对水分'}
                  </span>
                )}
              </div>
            </div>

            {/* Cell 3: Avg Focus Time + Paper Budget Pace Comparator */}
            <div className="flex flex-col justify-between gap-1.5 px-5 py-4">
              <div className="text-[11px] font-medium text-muted-foreground">
                {isEn ? 'Avg Focus Time / Item' : '均题专注用时'}
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold tracking-tight leading-none text-foreground">
                  {activeReport.avgActiveSecPerQuestion}
                </span>
                <span className="text-xs font-medium text-muted-foreground">s</span>
                <span className="ml-auto font-mono text-[11px] text-muted-foreground">
                  {isEn
                    ? `total ${formatTimer(activeReport.totalActiveSec || elapsedSec)}`
                    : `总计 ${formatTimer(activeReport.totalActiveSec || elapsedSec)}`}
                </span>
              </div>
              <div className="text-[11px]">
                {hasPaceBudget ? (
                  paceDeviationPct <= -5 ? (
                    <span className="font-medium text-sem-ok">
                      {isEn
                        ? `${Math.abs(paceDeviationPct)}% faster than budget`
                        : `较预算快 ${Math.abs(paceDeviationPct)}%`}
                    </span>
                  ) : paceDeviationPct >= 10 ? (
                    <span className="font-medium text-sem-warn">
                      {isEn
                        ? `${paceDeviationPct}% slower than budget`
                        : `较预算偏慢 ${paceDeviationPct}%`}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">
                      {isEn
                        ? `On pace (budget ~${activeReport.pacing.avgEstimatedSec}s)`
                        : `贴合预算（均标 ${activeReport.pacing.avgEstimatedSec}s）`}
                    </span>
                  )
                ) : (
                  <span className="text-muted-foreground">
                    {isEn ? 'Active question dwell' : '题目有效停留均值'}
                  </span>
                )}
              </div>
            </div>

            {/* Cell 4: Engaged Answer Rate */}
            <div className="flex flex-col justify-between gap-1.5 px-5 py-4">
              <div className="text-[11px] font-medium text-muted-foreground">
                {isEn ? 'Engaged Answer Rate' : '认真作答率'}
              </div>
              <div className="flex items-baseline gap-1">
                <span
                  className={cn(
                    'font-mono text-2xl font-bold tracking-tight leading-none',
                    activeReport.engagedRatePct < 75 ? 'text-sem-warn' : 'text-foreground',
                  )}
                >
                  {activeReport.engagedRatePct}
                </span>
                <span className="text-xs font-medium text-muted-foreground">%</span>
              </div>
              <div className="font-mono text-[11px] text-muted-foreground">
                {activeReport.answeredCount}/{activeReport.questionCount}
                {isEn ? ' answered' : ' 已答'}
                {activeReport.questionCount > activeReport.answeredCount && (
                  <span className="ml-1.5 text-sem-warn">
                    {isEn
                      ? `· ${activeReport.questionCount - activeReport.answeredCount} blank`
                      : `· 未答 ${activeReport.questionCount - activeReport.answeredCount} 题`}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Peak-End Rule ("Peak"): Deterministic Strength Anchor balancing Loss Breakdown */}
        <div
          data-testid="exam-report-peak-highlight"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-sem-ok-soft/30 px-5 py-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 font-semibold text-sem-ok shrink-0">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              {isEn ? 'Peak Strength:' : '本卷高光：'}
            </span>
            <span className="font-medium text-foreground">{peakHighlight.primary}</span>
          </div>
          {peakHighlight.secondary && (
            <span className="font-mono text-[11px] text-sem-ok/90 tabular-nums shrink-0">
              {peakHighlight.secondary}
            </span>
          )}
        </div>

        {/* Clickable Loss-Reason Distribution Strip */}
        {baseReport.lossReasonBreakdown.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border bg-surface-subtle/30 px-5 py-2.5 text-xs">
            <span className="text-[11px] font-medium text-muted-foreground shrink-0">
              {isEn ? 'Loss breakdown:' : '失分去向分布：'}
            </span>
            {baseReport.lossReasonBreakdown.map((item) => {
              const active = state.filter.lossReasons?.includes(item.reason) ?? false;
              return (
                <button
                  key={item.reason}
                  type="button"
                  onClick={() => dispatch({ type: 'TOGGLE_LOSS_REASON', value: item.reason })}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer tabular-nums',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-surface text-foreground hover:border-primary/45',
                  )}
                >
                  <span>{isEn ? item.shortEn : item.shortZh}</span>
                  <span className="font-mono opacity-80">
                    {item.questionCount}
                    {isEn ? 'q' : '题'}
                  </span>
                  {item.lostMarks > 0 && (
                    <span className="font-mono text-[10.5px] opacity-75">-{item.lostMarks}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Top-3 Above-the-Fold Priority Verdict Strip */}
        {baseReport.topVerdicts.length > 0 && (
          <div className="border-t border-border bg-surface-subtle/20 px-5 py-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Target className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                {isEn ? 'Top Priority Findings' : '本场最值得先修的 3 个关键发现'}
              </span>
              {top3ConceptIds.length > 0 && (
                <Button
                  size="xs"
                  variant="soft"
                  onClick={() =>
                    void handleBoostConceptsToFlashcards(
                      top3ConceptIds,
                      isEn
                        ? `Added top ${top3ConceptIds.length} weak concepts to today's flashcards`
                        : `已将最关键的 ${top3ConceptIds.length} 个薄弱点加入今日闪卡优先队列`,
                    )
                  }
                >
                  <Zap className="h-3 w-3" strokeWidth={1.75} />
                  {isEn
                    ? `Boost top ${top3ConceptIds.length} to flashcards`
                    : `把这 ${top3ConceptIds.length} 个薄弱点加入今日闪卡`}
                </Button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {baseReport.topVerdicts.map((v, idx) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    if (v.actionFilter) {
                      dispatch({ type: 'APPLY_FILTER_PRESET', filter: v.actionFilter });
                      pulseZone3();
                    }
                  }}
                  className="flex flex-col justify-between rounded-lg border border-border/80 bg-surface p-3 text-left transition-colors hover:border-primary/50 cursor-pointer"
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={cn(
                          'inline-flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-bold',
                          v.severity === 'high'
                            ? 'bg-sem-core-soft text-sem-core'
                            : 'bg-sem-warn-soft text-sem-warn',
                        )}
                      >
                        {idx + 1}
                      </span>
                      <span className="text-xs font-semibold text-foreground leading-snug">
                        {isEn ? v.titleEn : v.titleZh}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                      {isEn ? v.detailEn : v.detailZh}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* Sticky Active Scope Bar (Zero redundant trend/type chips; pinned top-right 1-click Reset All) */}
      {isFiltered && (
        <div
          data-testid="workspace-sticky-scope-bar"
          className="sticky top-[calc(var(--sk-topbar-h,3rem)+6px)] z-20 flex items-start justify-between gap-2.5 rounded-xl border border-primary/40 bg-surface/95 px-4 py-2.5 shadow-sm backdrop-blur-md"
        >
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-xs">
            <span className="font-semibold text-primary shrink-0">
              {isEn ? 'Focused scope:' : '正在深入查看：'}
            </span>
            {(scopeChipsExpanded ? activeFilterChips : activeFilterChips.slice(0, 4)).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={chip.onRemove}
                className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary-soft px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary-soft/80 transition-colors cursor-pointer"
              >
                <span className="max-w-[220px] truncate">{chip.label}</span>
                <X className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              </button>
            ))}
            {activeFilterChips.length > 4 && (
              <button
                type="button"
                data-testid="workspace-scope-chips-toggle"
                onClick={() => setScopeChipsExpanded((v) => !v)}
                className="inline-flex items-center rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {scopeChipsExpanded
                  ? isEn
                    ? 'Collapse'
                    : '收起'
                  : isEn
                    ? `+${activeFilterChips.length - 4} more`
                    : `+${activeFilterChips.length - 4} 项`}
              </button>
            )}
            <span className="ml-0.5 font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap">
              ({filteredFacts.length}/{baseFacts.length} {isEn ? 'items' : '题'} · {activeReport.scorePct}%)
            </span>
          </div>
          <Button
            size="xs"
            variant="outline"
            data-testid="workspace-reset-all-btn"
            className="self-start shrink-0"
            onClick={handleResetAll}
          >
            <RotateCcw className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span>
              {isEn
                ? `Reset All (${activeFilterChips.length})`
                : `一键重置全部 (${activeFilterChips.length})`}
            </span>
          </Button>
        </div>
      )}

      {/* LAYER 2: Macro Structure Diagnosis (CSS Subgrid 3-Row Alignment + In-Place Zero-Scroll Focus Strip) */}
      <section
        data-testid="exam-layer2-structure"
        className="rounded-xl border border-border/75 bg-surface overflow-hidden"
      >
        <div className="sk-diag-subgrid grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-border/75">
          {/* Layer 2 Left: Assessment Type Dual-Axis <-> Difficulty Ladder & Cross-Matrices */}
          <div className="sk-diag-subgrid-col p-4 sm:p-5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm font-semibold tracking-tight text-foreground">
                  {state.zone2LeftTab === 'type_dual'
                    ? isEn
                      ? 'Assessment Type Time & Score'
                      : '各考察类型用时与得分率'
                    : isEn
                      ? 'Difficulty Ladder & Breakdown'
                      : '难度阶梯与交叉分布'}
                </h2>
                <ChartResetButton
                  testId="chart-reset-type"
                  active={typePanelActive}
                  onReset={handleResetTypePanel}
                  ariaLabel={
                    isEn
                      ? 'Reset assessment type & difficulty filters'
                      : '重置考察类型与难度筛选及默认视图'
                  }
                />
              </div>
              <SegmentedControl<'type_dual' | 'difficulty_matrix'>
                size="xs"
                ariaLabel={isEn ? 'Left chart panel switch' : '左侧分析图表切换'}
                value={state.zone2LeftTab}
                onChange={(tab) => dispatch({ type: 'SET_ZONE2_LEFT', tab })}
                items={[
                  { id: 'type_dual', label: isEn ? 'By Type' : '考察类型' },
                  { id: 'difficulty_matrix', label: isEn ? 'Difficulty / Matrix' : '难度与矩阵' },
                ]}
              />
            </div>

            <div className="flex min-w-0 flex-col">
              {state.zone2LeftTab === 'type_dual' ? (
                <AssessmentTypeDualAxisChart
                  types={typeChartReport.assessmentTypes}
                  selectedTypes={state.filter.assessmentTypes ?? []}
                  resetSignal={typeResetSignal}
                  onDirtyChange={setTypeChartDirty}
                  onSelectType={(type) => {
                    dispatch({ type: 'TOGGLE_ASSESSMENT_TYPE', value: type });
                    pulseZone3();
                  }}
                  onDrillType={(type) => {
                    dispatch({ type: 'SET_ZONE3_STAGE', stage: { kind: 'type_drill', type } });
                    pulseZone3();
                  }}
                />
              ) : (
                <DifficultyLadderAndMatrixChart
                  bands={difficultyChartReport.difficultyBands}
                  cliff={difficultyChartReport.difficultyCliff}
                  selectedBands={state.filter.difficultyBands ?? []}
                  onSelectBand={(band) => dispatch({ type: 'TOGGLE_DIFFICULTY_BAND', value: band })}
                  unitByType={baseReport.crossMatrices.unitByType}
                  difficultyTierByType={baseReport.crossMatrices.difficultyTierByType}
                  selectedModules={state.filter.moduleIds ?? []}
                  selectedTypes={state.filter.assessmentTypes ?? []}
                  selectedTiers={state.filter.difficultyTiers ?? []}
                  resetSignal={typeResetSignal}
                  onDirtyChange={setDifficultyChartDirty}
                  onSelectMatrixCell={({ moduleId, tier, type }) => {
                    dispatch({ type: 'SET_MATRIX_CELL', moduleId, tier, assessmentType: type });
                    dispatch({ type: 'SET_ZONE3_STAGE', stage: { kind: 'type_drill', type } });
                    pulseZone3();
                  }}
                />
              )}
            </div>

            <ChartInsightBanner
              insight={
                state.zone2LeftTab === 'type_dual'
                  ? diagnosticInsights.assessmentType
                  : diagnosticInsights.difficultyMatrix
              }
              onAction={handleDiagnosticInsightAction}
              className={insightBadgeContrastClass}
              compact
            />
          </div>

          {/* Layer 2 Right: Gap-First Nightingale Rose (248px) <-> Self-vs-Exam Dumbbell */}
          <div className="sk-diag-subgrid-col p-4 sm:p-5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm font-semibold tracking-tight text-foreground">
                  {state.zone2RightTab === 'rose'
                    ? isEn
                      ? 'Weakness Gap Distribution'
                      : '单元与知识点失分缺口分布'
                    : isEn
                      ? 'Self-Rating vs Exam Reality'
                      : '自以为会 vs 实考表现对照'}
                </h2>
                <ChartResetButton
                  testId="chart-reset-module"
                  active={modulePanelActive}
                  onReset={handleResetModulePanel}
                  ariaLabel={
                    isEn
                      ? 'Reset module & concept gap filters'
                      : '重置单元与知识点筛选及默认视图'
                  }
                />
              </div>
              <SegmentedControl<'rose' | 'dumbbell'>
                size="xs"
                ariaLabel={isEn ? 'Right chart panel switch' : '右侧分析图表切换'}
                value={state.zone2RightTab}
                onChange={(tab) => dispatch({ type: 'SET_ZONE2_RIGHT', tab })}
                items={[
                  { id: 'rose', label: isEn ? 'Gap Rose' : '薄弱花瓣图' },
                  { id: 'dumbbell', label: isEn ? 'Self vs Exam' : '自评对照' },
                ]}
              />
            </div>

            <div className="flex min-w-0 flex-col">
              {state.zone2RightTab === 'rose' ? (
                <GapFirstNightingaleRoseChart
                  modules={moduleChartReport.moduleRollup}
                  concepts={moduleChartReport.conceptMatrix}
                  selectedModuleIds={state.filter.moduleIds ?? []}
                  selectedConceptIds={state.filter.conceptIds ?? []}
                  resetSignal={moduleResetSignal}
                  onDirtyChange={setRoseChartDirty}
                  onSelectModule={(mid) => {
                    dispatch({ type: 'TOGGLE_MODULE', value: mid });
                  }}
                  onSelectConcept={(cid) => {
                    dispatch({ type: 'TOGGLE_CONCEPT', value: cid, openProfile: true });
                    pulseZone3();
                  }}
                />
              ) : (
                <SelfVsExamDumbbellChart
                  modules={moduleChartReport.moduleRollup}
                  adaptiveProfile={adaptiveProfile}
                  selectedModuleIds={state.filter.moduleIds ?? []}
                  resetSignal={moduleResetSignal}
                  onDirtyChange={setDumbbellChartDirty}
                  onSelectModule={(mid) => dispatch({ type: 'TOGGLE_MODULE', value: mid })}
                />
              )}
            </div>

            <ChartInsightBanner
              insight={
                state.zone2RightTab === 'rose'
                  ? diagnosticInsights.weaknessRose
                  : diagnosticInsights.selfVsExam
              }
              onAction={handleDiagnosticInsightAction}
              className={insightBadgeContrastClass}
              compact
            />
          </div>
        </div>

        {/* In-Place Focus+Context Drill-Down Strip (Single Deep-Dive OR Multi-Selection Comparison — zero scroll jump!) */}
        {((state.zone3Stage.kind === 'type_drill' && typeDrilldownData) ||
          (state.zone3Stage.kind === 'multi_type_compare' && multiTypeCompareRows.length >= 2) ||
          (state.zone3Stage.kind === 'concept_profile' && conceptProfileData) ||
          (state.zone3Stage.kind === 'multi_concept_compare' && multiConceptCompareRows.length >= 2)) && (
          <div
            ref={zone3Ref}
            data-testid="exam-layer2-focus-dock"
            className={cn(
              'border-t border-border bg-surface-subtle/25 p-4 sm:p-5 transition-colors duration-300',
              stagePulse && 'bg-primary-soft/20',
            )}
          >
            {state.zone3Stage.kind === 'type_drill' && typeDrilldownData ? (
              <TypeTimingDrilldownChart
                drilldown={typeDrilldownData}
                onClickQuestion={onJumpToQuestion}
                onBack={() =>
                  dispatch({
                    type: 'SET_ZONE3_STAGE',
                    stage:
                      multiTypeCompareRows.length >= 2
                        ? { kind: 'multi_type_compare' }
                        : { kind: 'pacing' },
                  })
                }
              />
            ) : state.zone3Stage.kind === 'multi_type_compare' && multiTypeCompareRows.length >= 2 ? (
              <MultiTypeComparisonDock
                types={multiTypeCompareRows}
                onDrillSingleType={(type) =>
                  dispatch({ type: 'SET_ZONE3_STAGE', stage: { kind: 'type_drill', type } })
                }
                onClose={() => dispatch({ type: 'SET_ZONE3_STAGE', stage: { kind: 'pacing' } })}
              />
            ) : state.zone3Stage.kind === 'concept_profile' && conceptProfileData ? (
              <ConceptLongitudinalChart
                conceptRow={conceptProfileData.row}
                history={conceptProfileData.history}
                onOpenNote={(cid) => openConceptDrawer(cid)}
                onBack={() =>
                  dispatch({
                    type: 'SET_ZONE3_STAGE',
                    stage:
                      multiConceptCompareRows.length >= 2
                        ? { kind: 'multi_concept_compare' }
                        : { kind: 'pacing' },
                  })
                }
              />
            ) : state.zone3Stage.kind === 'multi_concept_compare' && multiConceptCompareRows.length >= 2 ? (
              <MultiConceptComparisonDock
                rows={multiConceptCompareRows}
                onDrillSingle={(conceptId) =>
                  dispatch({ type: 'SET_ZONE3_STAGE', stage: { kind: 'concept_profile', conceptId } })
                }
                onOpenNote={(cid) => openConceptDrawer(cid)}
                onClose={() => dispatch({ type: 'SET_ZONE3_STAGE', stage: { kind: 'pacing' } })}
              />
            ) : null}
          </div>
        )}
      </section>

      {/* LAYER 3: Process & Time Psychology (Balanced Side-by-Side: Pacing Pulse | Speed×Accuracy Quadrants & Habits) */}
      <section
        data-testid="exam-layer3-process"
        className="rounded-xl border border-border/75 bg-surface overflow-hidden"
      >
        <div className="sk-diag-subgrid grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] divide-y lg:divide-y-0 lg:divide-x divide-border/75">
          {/* Layer 3 Left: Full-Exam Pacing Pulse + 4-KPI Strip + Pacing Insight */}
          <div className="sk-diag-subgrid-col p-4 sm:p-5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm font-semibold tracking-tight text-foreground">
                  {isEn ? 'Full-Exam Pacing Pulse' : '全卷逐题答题节奏'}
                </h2>
                <ChartResetButton
                  testId="chart-reset-pacing"
                  active={pacingPanelActive}
                  onReset={handleResetPacingPanel}
                  ariaLabel={
                    isEn
                      ? 'Reset pacing chart filters, series & reference lines'
                      : '重置答题节奏图筛选、图例、参考线与锁定题号'
                  }
                />
              </div>
              <span className="text-[11px] text-muted-foreground">
                {isEn ? 'Drag bars to slice · Click peak Q# for drawer' : '拖拽框选题段 · 点击峰值题号抽屉复盘'}
              </span>
            </div>

            <div className="flex min-w-0 flex-col justify-between">
              <PacingPulseChart
                pacing={pacingChartReport.pacing}
                totalQuestionCount={baseFacts.length}
                activeRange={state.filter.questionIndexRange}
                onlyOverBudget={state.filter.onlyOverBudget}
                highlightedQuadrants={state.speedQuadrants}
                hoveredQuadrant={hoveredSpeedQuadrant}
                onHoverQuadrant={setHoveredSpeedQuadrant}
                selectedSeries={state.pacingSeries ?? []}
                onToggleSeries={(series) =>
                  dispatch({ type: 'TOGGLE_PACING_SERIES', value: series, facts: baseFacts })
                }
                showBudgetLine={showBudgetLine}
                onToggleBudgetLine={() => setShowBudgetLine((v) => !v)}
                showMaLine={showMaLine}
                onToggleMaLine={() => setShowMaLine((v) => !v)}
                resetSignal={pacingResetSignal}
                onPinnedChange={setPacingHasPinned}
                onSelectRange={(range) => dispatch({ type: 'SET_INDEX_RANGE', range })}
                onToggleOverBudget={() => dispatch({ type: 'TOGGLE_OVER_BUDGET' })}
                onClickQuestion={onJumpToQuestion}
              />
            </div>

            <ChartInsightBanner
              insight={diagnosticInsights.pacingPulse}
              onAction={handleDiagnosticInsightAction}
              className={insightBadgeContrastClass}
              compact
            />
          </div>

          {/* Layer 3 Right: Speed×Accuracy Quadrants + Confidence, Elimination & Answer-Change Habits */}
          <div className="sk-diag-subgrid-col p-4 sm:p-5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm font-semibold tracking-tight text-foreground">
                  {isEn ? 'Speed Quadrants, Certainty & Habits' : '速度象限、把握度与做题习惯'}
                </h2>
                <ChartResetButton
                  testId="chart-reset-habits"
                  active={habitsPanelActive}
                  onReset={handleResetHabitsPanel}
                  ariaLabel={
                    isEn
                      ? 'Reset speed quadrants, confidence & habit filters'
                      : '重置速度象限、把握度与做题习惯筛选'
                  }
                />
              </div>
              <span className="text-[11px] text-muted-foreground">
                {isEn ? 'Multi-select quadrants · Hover links pacing chart' : '四象限可多选筛题 · 悬停联动左侧节奏图'}
              </span>
            </div>

            <div className="flex min-w-0 flex-col justify-between">
              <ConfidenceAndHabitsPanel
                facts={filteredFacts}
                adaptiveProfile={adaptiveProfile}
                confidenceCalibration={habitsChartReport.confidenceCalibration}
                eliminationAudit={habitsChartReport.eliminationAudit}
                answerChangeAudit={habitsChartReport.answerChangeAudit}
                quadrants={habitsChartReport.quadrants}
                selectedQuadrants={state.speedQuadrants ?? []}
                onToggleQuadrant={(q) =>
                  dispatch({ type: 'TOGGLE_SPEED_QUADRANT', value: q, facts: baseFacts })
                }
                highlightedPacingSeries={state.pacingSeries ?? []}
                hoveredQuadrant={hoveredSpeedQuadrant}
                onHoverQuadrant={setHoveredSpeedQuadrant}
                selectedCertainties={state.filter.behavioralCertainties ?? []}
                onSelectCertainty={(c) => dispatch({ type: 'TOGGLE_CERTAINTY', value: c })}
                selectedConfidences={state.confidenceLevels ?? []}
                onToggleConfidence={(c) => dispatch({ type: 'TOGGLE_CONFIDENCE_LEVEL', value: c })}
                onFilterEliminatedCorrect={() =>
                  dispatch({ type: 'TOGGLE_LOSS_REASON', value: 'eliminated_correct' })
                }
                eliminatedCorrectActive={Boolean(
                  state.filter.lossReasons?.includes('eliminated_correct'),
                )}
                onFilterAnswerChanges={() => dispatch({ type: 'TOGGLE_ANSWER_CHANGED' })}
                answerChangesActive={Boolean(state.onlyAnswerChanged)}
                onFilterLossReason={(reason) =>
                  dispatch({ type: 'TOGGLE_LOSS_REASON', value: reason })
                }
              />
            </div>

            <ChartInsightBanner
              insight={diagnosticInsights.habitsCertainty}
              onAction={handleDiagnosticInsightAction}
              className={insightBadgeContrastClass}
              compact
            />
          </div>
        </div>
      </section>

      {/* LAYER 4: Dedicated Horizontal 3-Column Post-Exam Action Plan (Natural Decision Closure) */}
      <section
        data-testid="exam-layer4-action-plan"
        className="rounded-xl border border-border/75 bg-surface overflow-hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/20 px-4 sm:px-5 py-3">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-primary shrink-0" strokeWidth={1.75} />
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              {isEn ? '3-Step Post-Exam Action Plan' : '考后 3 步提分行动清单'}
            </h2>
          </div>
          <Button size="xs" variant="ghost" onClick={() => void handleLaunchExamCoach()}>
            {copiedCoachPrompt ? (
              <Check className="h-3.5 w-3.5 text-sem-ok" strokeWidth={2} />
            ) : aiProfileReady ? (
              <Sparkles className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            {aiProfileReady
              ? isEn
                ? 'AI Coach'
                : 'AI 复盘规划'
              : isEn
                ? 'Copy Prompt'
                : '复制 AI 提示词'}
          </Button>
        </div>

        {/* Optional Horizontal Upstream Root-Cause Strip */}
        {baseReport.rootCauseCandidates.length > 0 && (
          <div className="border-b border-border bg-sem-core-soft/25 px-4 sm:px-5 py-3 space-y-2 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-sem-core">
              <GitBranch className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              {isEn ? 'Upstream Prerequisite Root Causes' : '连锁失分的前置根因知识点（建议优先打通）'}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {baseReport.rootCauseCandidates.slice(0, 2).map((rc) => (
                <div
                  key={rc.conceptId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-sem-core/25 bg-surface px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-foreground">
                      {isEn ? rc.titleEn : rc.titleZh}
                    </div>
                    <div className="text-[10.5px] text-muted-foreground">
                      {isEn
                        ? `Impacts ${rc.downstreamMissedCount} downstream missed concepts`
                        : `影响下游 ${rc.downstreamMissedCount} 个失分知识点`}
                    </div>
                  </div>
                  <Button
                    size="xs"
                    variant="soft"
                    onClick={() => openConceptDrawer(rc.conceptId)}
                  >
                    {isEn ? 'Review' : '补基础'}
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Horizontal 3-Column Remediation Steps */}
        <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-border text-xs">
          {/* Step 1: Boost Weak Flashcards */}
          <div className="p-4 sm:p-5 flex flex-col justify-between gap-3">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">
                  {isEn ? '1. Reinforce Weak Flashcards' : '1. 强化薄弱点闪卡'}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {baseReport.prescription.step1CardCount} {isEn ? 'cards' : '张'} · ~
                  {baseReport.prescription.step1EstimatedMin}m
                </span>
              </div>
              {baseReport.prescription.step1ConceptIds.length > 0 ? (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {baseReport.prescription.step1ConceptIds.map((cid) => {
                      const c = activeCourse.concepts[cid]?.concept;
                      const checked = selectedStep1Ids.includes(cid);
                      return (
                        <button
                          key={cid}
                          type="button"
                          onClick={() =>
                            setSelectedStep1Ids((prev) =>
                              prev.includes(cid) ? prev.filter((x) => x !== cid) : [...prev, cid],
                            )
                          }
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer',
                            checked
                              ? 'border-primary/45 bg-primary-soft text-primary font-medium'
                              : 'border-border bg-surface text-muted-foreground',
                          )}
                        >
                          {checked && <Check className="h-3 w-3" strokeWidth={2} />}
                          {c ? (isEn ? c.titleEn : c.titleZh) : cid}
                        </button>
                      );
                    })}
                  </div>
                  <FilterCheckbox
                    size="xs"
                    checked={dropMasteryOnApply}
                    onChange={setDropMasteryOnApply}
                    label={
                      isEn
                        ? 'Also lower note mastery rating to Needs Review (L2)'
                        : '同时将笔记掌握度下调为「需巩固 (L2)」（默认保留原自评）'
                    }
                  />
                </>
              ) : (
                <p className="text-[11.5px] text-muted-foreground">
                  {isEn
                    ? 'All concepts met target accuracy on this attempt.'
                    : '本场全部知识点均已达标，继续保持日常复习节奏即可。'}
                </p>
              )}
            </div>

            {baseReport.prescription.step1ConceptIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  size="xs"
                  variant={step1Applied ? 'outline' : 'soft'}
                  disabled={selectedStep1Ids.length === 0}
                  onClick={() => void handleBoostConceptsToFlashcards(selectedStep1Ids)}
                >
                  {step1Applied ? (
                    <Check className="h-3 w-3 text-sem-ok" strokeWidth={2} />
                  ) : (
                    <Zap className="h-3 w-3" strokeWidth={1.75} />
                  )}
                  {step1Applied
                    ? isEn
                      ? 'Added to queue'
                      : '已加入强化队列'
                    : isEn
                      ? `Boost ${selectedStep1Ids.length} concepts`
                      : `加入今日优先闪卡 (${selectedStep1Ids.length})`}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => handleJumpWeakFlashcards(selectedStep1Ids)}
                >
                  {isEn ? 'Start Flashcards' : '立即刷卡'}
                </Button>
              </div>
            )}
          </div>

          {/* Step 2: Revisit Top Weak Concept Notes */}
          <div className="p-4 sm:p-5 space-y-2.5">
            <div className="font-semibold text-foreground">
              {isEn ? '2. Re-read Priority Concept Notes' : '2. 回看最薄弱的 3 个知识卡'}
            </div>
            {baseReport.prescription.step2TopConcepts.length > 0 ? (
              <div className="space-y-1.5">
                {baseReport.prescription.step2TopConcepts.map((c) => (
                  <div
                    key={c.conceptId}
                    className="flex items-center justify-between gap-2 rounded-md border border-border/80 bg-surface-subtle/20 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-foreground">
                        {isEn ? c.titleEn : c.titleZh}
                      </div>
                      <div className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                        {isEn ? `Score ${c.scorePct}%` : `得分率 ${c.scorePct}%`} ·{' '}
                        {c.missedQuestionIds.length} {isEn ? 'missed' : '题失分'}
                      </div>
                    </div>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => openConceptDrawer(c.conceptId)}
                    >
                      <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {isEn ? 'Open' : '查看'}
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11.5px] text-muted-foreground">
                {isEn ? 'No urgent concept gaps.' : '暂无急需回看的薄弱概念。'}
              </p>
            )}
          </div>

          {/* Step 3: Cross-Exam Weakest Type Drill */}
          <div className="p-4 sm:p-5 flex flex-col justify-between gap-3">
            <div className="space-y-2">
              <div className="font-semibold text-foreground">
                {isEn ? '3. Focused Weak-Type Practice' : '3. 同类薄弱考法跨卷专项练'}
              </div>
              {baseReport.weakestAssessmentType &&
              baseReport.prescription.step3WeakTypeQuestionCount > 0 ? (
                <div className="rounded-lg border border-border/80 bg-surface-subtle/20 px-3 py-2.5 space-y-1">
                  <div className="font-medium text-foreground">
                    {isEn
                      ? baseReport.weakestAssessmentType.labelEn
                      : baseReport.weakestAssessmentType.labelZh}
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    {isEn
                      ? `${baseReport.prescription.step3WeakTypeQuestionCount} matching items across course`
                      : `全课共 ${baseReport.prescription.step3WeakTypeQuestionCount} 道同类考法题可专项突破`}
                  </div>
                </div>
              ) : (
                <p className="text-[11.5px] text-muted-foreground">
                  {isEn
                    ? 'Use "Retry weak" above to practice missed questions directly.'
                    : '可使用顶部「重刷错题」直接针对本场失分题巩固。'}
                </p>
              )}
            </div>
            {baseReport.weakestAssessmentType &&
              baseReport.prescription.step3WeakTypeQuestionCount > 0 && (
                <div>
                  <Button size="xs" variant="outline" onClick={handlePracticeWeakestTypeCrossExam}>
                    {isEn ? 'Start Weak-Type Drill' : '开启同类专项刷题'}
                  </Button>
                </div>
              )}
          </div>
        </div>
      </section>

      {/* ZONE 4: Full-Width Industrial Ledger Table (Questions <-> Concepts + Inline Behavior Detail) */}
      {state.ledgerMode === 'questions' ? (
        <DataLedgerTable<QuestionDiagnosticFact>
          id="exam-questions"
          title={isEn ? 'Question-by-Question Ledger' : '逐题表现明细表'}
          subtitle={
            isEn
              ? 'Click any row to expand attention distribution, answer stages, and linked concepts.'
              : '点击任意题目行可展开阅读停留分布、答题过程时间线与关联知识卡。'
          }
          rows={filteredFacts}
          getRowId={(f) => f.questionId}
          columns={questionColumns}
          defaultPageSize={10}
          searchPlaceholder={isEn ? 'Filter Q# or keyword (/)' : '筛题号或关键词 (/)'}
          searchQuery={state.filter.searchQuery ?? ''}
          onSearchQueryChange={(q) => dispatch({ type: 'SET_SEARCH', query: q })}
          activeFilterChips={activeFilterChips}
          onClearAllFilters={handleResetAll}
          leftControls={
            <SegmentedControl<'questions' | 'concepts'>
              size="xs"
              ariaLabel={isEn ? 'Ledger view mode' : '明细汇总维度切换'}
              value={state.ledgerMode}
              onChange={(mode) => dispatch({ type: 'SET_LEDGER_MODE', mode })}
              items={[
                { id: 'questions', label: isEn ? 'By Question' : '按题目明细' },
                { id: 'concepts', label: isEn ? 'By Concept' : '按知识点汇总' },
              ]}
            />
          }
          rightControls={
            <button
              type="button"
              onClick={() => dispatch({ type: 'TOGGLE_ONLY_WRONG' })}
              className={cn(
                'h-7 rounded-md border px-2.5 text-xs font-medium cursor-pointer transition-colors',
                state.filter.onlyWrong
                  ? 'border-sem-core/45 bg-sem-core-soft text-sem-core'
                  : 'border-border bg-surface text-muted-foreground hover:text-foreground',
              )}
            >
              {isEn ? 'Missed only' : '只看失分题'}
            </button>
          }
          renderExpandedRow={(fact) => (
            <QuestionBehaviorInlineDetail
              fact={fact}
              course={activeCourse}
              onOpenConcept={(cid) => openConceptDrawer(cid)}
              onJumpReview={onJumpToQuestion}
              onAskAi={(f) =>
                openAiTutor({
                  examId: f.examId,
                  questionId: f.questionId,
                  conceptId: f.conceptIds[0],
                  sourceLabel: `Q${f.index + 1}`,
                })
              }
            />
          )}
        />
      ) : (
        <DataLedgerTable<ConceptRemediationRow>
          id="exam-concepts"
          title={isEn ? 'Concept Mastery Summary' : '按知识点汇总表'}
          subtitle={
            isEn
              ? 'Sorted by remediation priority; click any row to inspect longitudinal trend.'
              : '按修复紧迫度排序；点击任意行可在上方查看该知识点的跨次测验变化曲线。'
          }
          rows={activeReport.conceptMatrix}
          getRowId={(c) => c.conceptId}
          columns={conceptColumns}
          defaultSort={{ columnId: 'priority', dir: 'desc' }}
          defaultPageSize={10}
          searchPlaceholder={isEn ? 'Filter concept (/)' : '筛知识点 (/)'}
          searchPredicate={(c, q) =>
            `${c.titleEn} ${c.titleZh} ${c.conceptId}`.toLowerCase().includes(q)
          }
          activeFilterChips={activeFilterChips}
          onClearAllFilters={handleResetAll}
          leftControls={
            <SegmentedControl<'questions' | 'concepts'>
              size="xs"
              ariaLabel={isEn ? 'Ledger view mode' : '明细汇总维度切换'}
              value={state.ledgerMode}
              onChange={(mode) => dispatch({ type: 'SET_LEDGER_MODE', mode })}
              items={[
                { id: 'questions', label: isEn ? 'By Question' : '按题目明细' },
                { id: 'concepts', label: isEn ? 'By Concept' : '按知识点汇总' },
              ]}
            />
          }
          onRowClick={(c) => {
            dispatch({
              type: 'SET_ZONE3_STAGE',
              stage: { kind: 'concept_profile', conceptId: c.conceptId },
            });
            pulseZone3();
          }}
        />
      )}

      {/* Peak-End Rule ("End"): Calm 3-Minute Forward-Looking Closure Action Strip */}
      <section
        data-testid="exam-report-closing-action"
        aria-label={isEn ? 'Closing next-step recommendation' : '本卷复盘收口建议'}
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border/75 bg-surface-subtle/35 px-5 py-4"
      >
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
            <Target className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="min-w-0 space-y-0.5">
            <div className="text-xs font-semibold text-foreground">
              {isEn
                ? `Next ${closingAction.estMin}-Minute High-Leverage Step`
                : `本卷复盘收口建议（约 ${closingAction.estMin} 分钟）`}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{closingAction.summary}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button size="xs" onClick={() => handleJumpWeakFlashcards()}>
            <Zap className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isEn ? 'Drill Weak Cards' : '强化本场薄弱闪卡'}
          </Button>
          {onRetryWrong && primaryRetryList.length > 0 && (
            <Button
              size="xs"
              variant="outline"
              onClick={() => onRetryWrong(primaryRetryList)}
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
              {isEn
                ? `Retry ${primaryRetryList.length} Weak`
                : `重刷 ${primaryRetryList.length} 道错题`}
            </Button>
          )}
          <Button
            size="xs"
            variant="outline"
            onClick={() => navigate({ view: 'errors' })}
          >
            {isEn ? 'Open Errors' : '打开错题本复盘'}
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </Button>
        </div>
      </section>

      {/* Share & Export Studio Modal */}
      <ExamShareStudioDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        report={baseReport}
        course={activeCourse}
        onToast={showToast}
      />
    </>
  );

  if (embedded) {
    return (
      <div
        data-testid="exam-diagnostic-workspace"
        className="w-full space-y-8 pb-6"
      >
        {workspaceBody}
      </div>
    );
  }

  return (
    <PageSheet
      data-testid="exam-diagnostic-workspace"
      maxWidthVariant="page"
      padding="standard"
      className="my-5 mb-14"
    >
      {workspaceBody}
    </PageSheet>
  );
}
