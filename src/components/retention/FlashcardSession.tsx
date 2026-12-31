import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  Edit3,
  EyeOff,
  Filter,
  Flag,
  Info,
  Layers,
  LayoutList,
  Lightbulb,
  MessageSquare,
  PauseCircle,
  Plus,
  RotateCcw,
  RotateCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import type { ImportanceTier, MasteryStatus } from '@schema/index';
import type { StoredFsrsCard } from '@/engine/db';
import {
  useColorLegends,
  useConceptFilter,
  useInlineClozes,
  useStudy,
  useToast,
} from '@/engine/study-context';
import { deserializeCard, type ReviewGradeKey } from '@/engine/fsrs';
import { useListView } from '@/hooks/useListView';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import type { MultiSelectOption } from '@/components/ui/searchable-multi-select';
import { formatStudyColorTooltip } from '@/lib/annotation-colors';
import { buildConceptCardFrontHtml } from '@/lib/concept-cues';
import {
  CORE_FOCUS_IMPORTANCE_TIERS,
  HIDE_LOW_IMPORTANCE_TIERS,
  IMPORTANCE_TIERS,
  IMPORTANCE_TIER_META,
  formatImportanceEvidenceTooltip,
  getCourseConceptImportanceMap,
} from '@/lib/concept-importance';
import {
  EXAM_DATE_CHANGE_EVENT,
  computeSprintCappedQueue,
  formatRemainingExamTime,
  getDaysUntilExam,
  getRemainingHoursUntilExam,
} from '@/lib/exam-sprint';
import {
  advanceCramQueueWithoutReschedule,
  buildDualTrackFsrsQueue,
  filterCardsForCramDeck,
  getLocalYmd,
  isCardBuriedToday,
  isCardSuspended,
  loadDailyNewStudiedCount,
  previewDualTrackGrades,
  pushUndoEntry,
  updateDailyNewStudiedCount,
  type FilteredCramCriteria,
  type FsrsDeckSettings,
  type FsrsUndoEntry,
} from '@/lib/fsrs-session';
import { resolveExamHorizonPhase } from '@/lib/srs-formula';
import { isLocalFileOnlyActive } from '@/engine/local-file-mount';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { Progress } from '@/components/ui/progress';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { FlagPickerPopover, notifyFlagFeedback } from '@/components/study/FlagPickerPopover';
import { FLAG_META, type FlagColor } from '@/lib/flags';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { formatUxTerm, useInterfaceMode } from '@/lib/ux-mode';
import { isAcademicCourseKb, shouldShowAcademicExamChrome } from '@/lib/kb-type';
import { isWeakMastery, MASTERY_LEVELS, masteryToScore } from '@/lib/mastery';
import {
  formatShortcutCombo,
  isShortcutBlockedTarget,
  matchFlagShortcutAction,
  matchesShortcutAction,
  matchesShortcutEvent,
  useShortcutBindings,
  type ShortcutActionId,
} from '@/lib/shortcuts';
import { sortFsrsQueueByUrgency } from '@/lib/weakness-engine';
import { cn } from '@/lib/utils';
import { DeckSettingsDialog, type SettingsDialogTab } from './flashcards/DeckSettingsDialog';
import { FlashcardCardFace } from './flashcards/FlashcardCardFace';
import {
  FlashcardInlineFilterPanel,
  getFlashcardTypeFilterLabel,
  type DeckScopeMode,
  type FlashcardFilterChipItem,
  type FlashcardTypeFilter,
} from './flashcards/FlashcardInlineFilterPanel';
import { VerticalFeedStage } from './flashcards/VerticalFeedStage';

const FLASHCARD_SCOPE_KEY = 'scholarkit:flashcards-scope:v1';
const EMPTY_FSRS_CARDS: StoredFsrsCard[] = [];

interface SavedFlashcardScope {
  selectedModuleIds: string[];
  cardTypeFilter: FlashcardTypeFilter;
  importanceTiers?: ImportanceTier[];
}

function isPersonalFlashcard(card: StoredFsrsCard): boolean {
  return (
    card.sourceOrigin === 'custom_cloze' ||
    card.sourceOrigin === 'custom_note' ||
    card.id.includes(':custom:')
  );
}

function sameImportanceTiers(
  a: readonly ImportanceTier[],
  b: readonly ImportanceTier[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const VALID_IMPORTANCE_TIER_SET = new Set<ImportanceTier>(IMPORTANCE_TIERS);

function formatLocalizedRelativeDue(dueAtMs: number, nowMs: number, locale: UiLocale): string {
  const diffSec = Math.round((dueAtMs - nowMs) / 1000);
  if (diffSec <= 45) return locale === 'en' ? 'Now' : '立即复习';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) {
    return locale === 'en' ? `in ${diffMin}m` : `${diffMin} 分钟后`;
  }
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) {
    return locale === 'en' ? `in ${diffHr}h` : `${diffHr} 小时后`;
  }
  const diffDay = Math.round(diffHr / 24);
  return locale === 'en' ? `in ${diffDay}d` : `${diffDay} 天后`;
}

function getCardBadgeLabel(card: StoredFsrsCard, locale: UiLocale): string {
  if (isPersonalFlashcard(card)) {
    if (card.sourceOrigin === 'custom_note') {
      return locale === 'en' ? 'Personal Note' : '个人补充';
    }
    return locale === 'en' ? 'Personal Cloze' : '个人挖空';
  }
  if (card.cardType === 'question') return locale === 'en' ? 'Wrong Item' : '错题回炉';
  if (card.cardType === 'cloze') return locale === 'en' ? 'Cloze Recall' : '挖空回忆';
  return locale === 'en' ? 'Core Concept' : '核心概念';
}

function getGradeLabel(key: ReviewGradeKey, t: (key: string) => string): string {
  switch (key) {
    case 'again':
      return t('flashcards.gradeAgain');
    case 'hard':
      return t('flashcards.gradeHard');
    case 'good':
      return t('flashcards.gradeGood');
    case 'easy':
      return t('flashcards.gradeEasy');
  }
}

function normalizeSavedCardTypeFilter(raw: unknown): FlashcardTypeFilter {
  if (raw === 'concept' || raw === 'system_cloze' || raw === 'personal_cloze' || raw === 'question') {
    return raw;
  }
  if (raw === 'cloze') return 'system_cloze';
  return 'all';
}

function loadFlashcardScope(courseId: string, validModuleIds: string[]): SavedFlashcardScope {
  try {
    const raw = localStorage.getItem(FLASHCARD_SCOPE_KEY);
    if (!raw) return { selectedModuleIds: [], cardTypeFilter: 'all' };
    const all = JSON.parse(raw) as Record<string, Partial<SavedFlashcardScope> & { cardTypeFilter?: unknown }>;
    const entry = all[courseId];
    if (!entry) return { selectedModuleIds: [], cardTypeFilter: 'all' };
    const validSet = new Set(validModuleIds);
    const selectedModuleIds = Array.isArray(entry.selectedModuleIds)
      ? entry.selectedModuleIds.filter((id) => validSet.has(id))
      : [];
    const cardTypeFilter = normalizeSavedCardTypeFilter(entry.cardTypeFilter);
    const importanceTiers: ImportanceTier[] = Array.isArray(entry.importanceTiers)
      ? IMPORTANCE_TIERS.filter((t) =>
          entry.importanceTiers!.includes(t) && VALID_IMPORTANCE_TIER_SET.has(t),
        )
      : [];
    return { selectedModuleIds, cardTypeFilter, importanceTiers };
  } catch {
    return { selectedModuleIds: [], cardTypeFilter: 'all', importanceTiers: [] };
  }
}

function stripHtmlPlain(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function FlashcardSession() {
  const { locale, t, pickText } = useI18n();
  const { mode: interfaceMode } = useInterfaceMode();
  const isEn = locale === 'en';
  const {
    fsrsCards,
    wrongItems,
    rateFsrsCard,
    undoFsrsRating,
    updateFsrsCardMeta,
    addCustomFsrsCard,
    deleteCustomFsrsCard,
    openConceptDrawer,
    openConceptAnnotationsDrawer,
    openAiTutor,
    activeCourse,
    getConceptStatus,
    getConceptAnnotations,
    getConceptUserMnemonic,
    setConceptMastery,
    lastUsedFlagColor,
    fsrsDeckSettings,
    saveCourseFsrsDeckSettings,
    srsAutomationRules,
    saveCourseSrsAutomationRules,
    courseExamDateTime,
    saveCourseExamDateTime,
    flashcardUiPrefs,
    saveFlashcardUiPrefs,
    route,
    navigate,
    showToast,
  } = useStudy();
  const { clearToast } = useToast();
  const { filterBarOpen, setFilterBarOpen } = useConceptFilter();
  const { colorLegends } = useColorLegends();
  const {
    openClozeStudio,
    getCardLinkedInlineClozes,
    syncCardLinkedInlineClozes,
  } = useInlineClozes();

  const scopedConceptIds =
    route.view === 'flashcards' && route.conceptIds && route.conceptIds.length > 0
      ? route.conceptIds
      : null;
  const scopedConceptSet = useMemo(
    () => (scopedConceptIds ? new Set(scopedConceptIds) : null),
    [scopedConceptIds],
  );
  const scopedLabel = route.view === 'flashcards' ? route.scopeLabel : undefined;

  const initialScope = useMemo(
    () =>
      loadFlashcardScope(
        activeCourse.meta.id,
        activeCourse.modules.map((m) => m.meta.id),
      ),
    [activeCourse.meta.id, activeCourse.modules],
  );

  const isCourseKb = isAcademicCourseKb(activeCourse.meta.kbType);
  const showAcademicExamChrome = shouldShowAcademicExamChrome(
    activeCourse.meta,
    activeCourse.exams.length,
  );

  const [scope, setScope] = useState<DeckScopeMode>(() =>
    route.view === 'flashcards' &&
    route.initialScope &&
    (route.initialScope !== 'sprint' || showAcademicExamChrome)
      ? route.initialScope
      : 'due',
  );
  const [pullBoosted, setPullBoosted] = useState(true);
  const [showMatureCues, setShowMatureCues] = useState(false);
  const [activeRhythmPreset, setActiveRhythmPreset] = useState<
    'daily' | 'sprint' | 'mistakes' | 'light' | null
  >(null);

  // Synced settings & UI prefs backed by Dexie userSettings (privacy-mode safe)
  const deckSettings = fsrsDeckSettings;
  const examDate = courseExamDateTime;
  const viewMode = flashcardUiPrefs.viewMode;

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsDialogTab>('schedule');
  const [guideOpen, setGuideOpen] = useState(false);
  const [newStudiedToday, setNewStudiedToday] = useState<number>(() =>
    loadDailyNewStudiedCount(activeCourse.meta.id, undefined, {
      memoryOnly: isLocalFileOnlyActive(),
    }),
  );
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [undoStack, setUndoStack] = useState<FsrsUndoEntry[]>([]);
  const [readonlyUndoStack, setReadonlyUndoStack] = useState<
    Array<{ queueIds: string[]; cardId: string }>
  >([]);
  const [swipeUndoUsed, setSwipeUndoUsed] = useState(0);
  const [pinnedUndoCardId, setPinnedUndoCardId] = useState<string | null>(null);
  const [expiredBannerDismissedFor, setExpiredBannerDismissedFor] = useState<string | null>(null);
  const [automationToast, setAutomationToast] = useState<{
    labels: string[];
    undoEntry: FsrsUndoEntry;
  } | null>(null);
  const [feedMoreMenuOpen, setFeedMoreMenuOpen] = useState(false);
  const [showFrontAnnotations, setShowFrontAnnotations] = useState(false);
  const automationToastTimerRef = useRef<number | null>(null);
  const feedBodyScrollRef = useRef<HTMLDivElement | null>(null);
  const ratingInFlightRef = useRef(false);
  const flagButtonRef = useRef<HTMLButtonElement | null>(null);
  const feedFlagButtonRef = useRef<HTMLButtonElement | null>(null);
  const feedFlagAnchorRef = useRef<HTMLDivElement | null>(null);
  const lastFlashcardFlagRef = useRef<FlagColor>(lastUsedFlagColor ?? 'red');

  useEffect(() => {
    if (lastUsedFlagColor) {
      lastFlashcardFlagRef.current = lastUsedFlagColor;
    }
  }, [lastUsedFlagColor]);

  // Unified signal & filtered cram deck criteria (rescheduleLongTerm default OFF protects memory curve)
  const [cramCriteria, setCramCriteria] = useState<FilteredCramCriteria>(() => ({
    rescheduleLongTerm: false,
    ...(route.view === 'flashcards' ? route.initialCramFilter : {}),
  }));
  const [localCramQueueIds, setLocalCramQueueIds] = useState<string[] | null>(null);
  const [selectedImportanceTiers, setSelectedImportanceTiers] = useState<ImportanceTier[]>(
    initialScope.importanceTiers ?? [],
  );

  // Card-level mnemonic / custom deck tags editing & flag picker popover
  const [editingMnemonicCardId, setEditingMnemonicCardId] = useState<string | null>(null);
  const [mnemonicDraft, setMnemonicDraft] = useState('');
  const [editingTagsCardId, setEditingTagsCardId] = useState<string | null>(null);
  const [tagsDraft, setTagsDraft] = useState('');
  const [flagMenuOpen, setFlagMenuOpen] = useState(false);

  const [cardTypeFilter, setCardTypeFilter] = useState<FlashcardTypeFilter>(
    initialScope.cardTypeFilter,
  );

  const routeInitialScope = route.view === 'flashcards' ? route.initialScope : undefined;
  const routeInitialCramFilter = route.view === 'flashcards' ? route.initialCramFilter : undefined;

  useEffect(() => {
    setNewStudiedToday(loadDailyNewStudiedCount(activeCourse.meta.id));
    setUndoStack([]);
    setReadonlyUndoStack([]);
    setPinnedUndoCardId(null);
    setLocalCramQueueIds(null);
    setAutomationToast(null);
  }, [activeCourse.meta.id]);

  useEffect(() => {
    if (routeInitialScope) {
      setScope(
        routeInitialScope === 'sprint' && !showAcademicExamChrome ? 'due' : routeInitialScope,
      );
      setPinnedUndoCardId(null);
      setFlipped(false);
    }
    if (routeInitialCramFilter) {
      setCramCriteria((prev) => ({ ...prev, ...routeInitialCramFilter }));
      setLocalCramQueueIds(null);
    }
  }, [routeInitialScope, routeInitialCramFilter, showAcademicExamChrome]);

  useEffect(() => {
    if (!showAcademicExamChrome && scope === 'sprint') {
      setScope('due');
    }
    if (!showAcademicExamChrome && cardTypeFilter === 'question') {
      setCardTypeFilter('all');
    }
  }, [showAcademicExamChrome, scope, cardTypeFilter]);

  // Listen for cross-view exam datetime change events and refresh clock immediately
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncExamDate = () => setClockTick(Date.now());
    window.addEventListener(EXAM_DATE_CHANGE_EVENT, syncExamDate);
    return () => window.removeEventListener(EXAM_DATE_CHANGE_EVENT, syncExamDate);
  }, [activeCourse.meta.id, activeCourse.meta.examDate]);

  const remainingExamHours = useMemo(
    () => getRemainingHoursUntilExam(examDate, clockTick),
    [examDate, clockTick],
  );
  const remainingExamLabel = useMemo(
    () => (examDate ? formatRemainingExamTime(examDate, clockTick, isEn) : ''),
    [examDate, clockTick, isEn],
  );
  const examHorizonPhase = useMemo(
    () => (showAcademicExamChrome ? resolveExamHorizonPhase(examDate, clockTick).phase : 'no_exam'),
    [showAcademicExamChrome, examDate, clockTick],
  );
  const daysUntilExam = useMemo(() => getDaysUntilExam(examDate), [examDate]);
  const isLast30mReadonly =
    showAcademicExamChrome &&
    examHorizonPhase === 'last_30m_readonly' &&
    (deckSettings.schedulingMode === 'cram' || scope === 'sprint');
  const isExamCramActive =
    showAcademicExamChrome &&
    examHorizonPhase !== 'no_exam' &&
    examHorizonPhase !== 'expired' &&
    examHorizonPhase !== 'last_30m_readonly' &&
    (deckSettings.schedulingMode === 'cram' ||
      scope === 'sprint' ||
      (remainingExamHours !== null && remainingExamHours > 0.5 && remainingExamHours <= 72));

  // Auto-unlock expired exam cram mode so user is never trapped in post-exam compression
  useEffect(() => {
    if (examHorizonPhase === 'expired' && deckSettings.schedulingMode === 'cram') {
      void saveCourseFsrsDeckSettings({ ...deckSettings, schedulingMode: 'fsrs' });
    }
  }, [examHorizonPhase, deckSettings, saveCourseFsrsDeckSettings]);

  // 30-second live heartbeat within last 24h before exam so due previews & countdown never go stale
  useEffect(() => {
    if (
      !showAcademicExamChrome ||
      remainingExamHours === null ||
      remainingExamHours <= 0 ||
      remainingExamHours > 24
    ) {
      return;
    }
    const id = window.setInterval(() => setClockTick(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [showAcademicExamChrome, remainingExamHours]);

  useEffect(() => {
    return () => {
      if (automationToastTimerRef.current !== null) {
        window.clearTimeout(automationToastTimerRef.current);
      }
    };
  }, []);
  const [selectedModuleIds, setSelectedModuleIds] = useState<string[]>(
    initialScope.selectedModuleIds,
  );
  const [flipped, setFlipped] = useState(false);
  const [sessionDoneCount, setSessionDoneCount] = useState(0);
  const cardShownAtRef = useRef<number>(Date.now());

  useEffect(() => {
    setSelectedModuleIds(initialScope.selectedModuleIds);
    setCardTypeFilter(initialScope.cardTypeFilter);
    setSelectedImportanceTiers(initialScope.importanceTiers ?? []);
    setFlipped(false);
  }, [initialScope]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(FLASHCARD_SCOPE_KEY);
      const all = raw ? (JSON.parse(raw) as Record<string, SavedFlashcardScope>) : {};
      all[activeCourse.meta.id] = {
        selectedModuleIds,
        cardTypeFilter,
        importanceTiers: selectedImportanceTiers,
      };
      localStorage.setItem(FLASHCARD_SCOPE_KEY, JSON.stringify(all));
    } catch {
      // ignore quota errors
    }
  }, [activeCourse.meta.id, selectedModuleIds, cardTypeFilter, selectedImportanceTiers]);

  const getCardModuleIds = useCallback(
    (card: StoredFsrsCard): string[] => {
      if (card.moduleIds && card.moduleIds.length > 0) return card.moduleIds;
      if (card.moduleId) return [card.moduleId];
      const fromConcept = activeCourse.concepts[card.conceptId]?.concept.moduleId;
      return fromConcept ? [fromConcept] : [];
    },
    [activeCourse.concepts],
  );

  const wrongConceptIds = useMemo(() => {
    const s = new Set<string>();
    for (const w of wrongItems) {
      if (!w.resolved) {
        for (const cid of w.conceptIds) s.add(cid);
      }
    }
    return s;
  }, [wrongItems]);

  const todayYmd = getLocalYmd(clockTick);

  const moduleStats = useMemo(() => {
    return activeCourse.modules.map((mod) => {
      const modCards = fsrsCards.filter((c) => getCardModuleIds(c).includes(mod.meta.id));
      const dueCount = modCards.filter(
        (c) => !isCardSuspended(c) && !isCardBuriedToday(c, todayYmd) && c.dueAt <= clockTick,
      ).length;
      const weakConceptCount = mod.conceptIds.filter((cid) =>
        isWeakMastery(getConceptStatus(cid)),
      ).length;
      return {
        id: mod.meta.id,
        week: mod.meta.week,
        order: mod.meta.order,
        title: mod.meta.title,
        totalCards: modCards.length,
        dueCards: dueCount,
        weakConceptCount,
      };
    });
  }, [activeCourse.modules, fsrsCards, getCardModuleIds, getConceptStatus, clockTick, todayYmd]);

  const suspendedCards = useMemo(() => fsrsCards.filter((c) => isCardSuspended(c)), [fsrsCards]);
  const buriedTodayCards = useMemo(
    () => fsrsCards.filter((c) => !isCardSuspended(c) && isCardBuriedToday(c, todayYmd)),
    [fsrsCards, todayYmd],
  );

  const courseImportanceMap = useMemo(
    () => getCourseConceptImportanceMap(activeCourse),
    [activeCourse],
  );

  // Base scope by unit, card type (distinguishing system_cloze vs personal_cloze) & optional external concept set
  const unitAndTypeCards = useMemo(() => {
    return fsrsCards.filter((c) => {
      if (isCardSuspended(c)) return false;
      if (cardTypeFilter !== 'all') {
        const personal = isPersonalFlashcard(c);
        if (cardTypeFilter === 'personal_cloze') {
          if (!personal) return false;
        } else if (cardTypeFilter === 'system_cloze') {
          if (personal || c.cardType !== 'cloze') return false;
        } else if (cardTypeFilter === 'concept') {
          if (personal || c.cardType !== 'concept') return false;
        } else if (cardTypeFilter === 'question') {
          if (personal || c.cardType !== 'question') return false;
        }
      }
      if (scopedConceptSet) {
        return Boolean(c.conceptId && scopedConceptSet.has(c.conceptId));
      }
      if (selectedModuleIds.length === 0) return true;
      const cMods = getCardModuleIds(c);
      return cMods.some((m) => selectedModuleIds.includes(m));
    });
  }, [fsrsCards, selectedModuleIds, cardTypeFilter, getCardModuleIds, scopedConceptSet]);

  const hasSignalFilters = useMemo(
    () =>
      Boolean(
        (cramCriteria.minLapses && cramCriteria.minLapses > 0) ||
          cramCriteria.maxRetrievability !== undefined ||
          cramCriteria.weakMasteryOnly ||
          cramCriteria.wrongItemsOnly ||
          (cramCriteria.flagColors && cramCriteria.flagColors.length > 0) ||
          cramCriteria.starredOnly ||
          cramCriteria.dueWithinDays !== undefined ||
          Boolean(cramCriteria.deckTag),
      ),
    [cramCriteria],
  );

  // Apply active signal/flag/tag filters uniformly across ALL queue modes (due / all / sprint / cram)
  const signalFilteredBaseCards = useMemo(() => {
    if (!hasSignalFilters) return unitAndTypeCards;
    return filterCardsForCramDeck(unitAndTypeCards, cramCriteria, {
      nowMs: clockTick,
      getConceptStatus,
      wrongConceptIds,
    });
  }, [unitAndTypeCards, hasSignalFilters, cramCriteria, clockTick, getConceptStatus, wrongConceptIds]);

  // Disjunctive importance facet counts (computed under current unit + cardType + signal filters)
  const importanceFacetCounts = useMemo(() => {
    const counts: Record<ImportanceTier, number> = { S: 0, A: 0, B: 0, C: 0, D: 0 };
    for (const c of signalFilteredBaseCards) {
      const tier = c.conceptId ? courseImportanceMap.get(c.conceptId)?.tier : undefined;
      if (tier) counts[tier]++;
    }
    return counts;
  }, [signalFilteredBaseCards, courseImportanceMap]);

  // Final unified filtered pool used across Due / All / Sprint / High-Frequency Cram
  // Preserve unlinked personal custom cards when user only asked to "Hide Low Importance (S–B)" or selected all 5 tiers
  const unitScopedCards = useMemo(() => {
    if (selectedImportanceTiers.length === 0) return signalFilteredBaseCards;
    const tierSet = new Set(selectedImportanceTiers);
    const keepUnlinkedCustom =
      sameImportanceTiers(selectedImportanceTiers, HIDE_LOW_IMPORTANCE_TIERS) ||
      selectedImportanceTiers.length === IMPORTANCE_TIERS.length;
    return signalFilteredBaseCards.filter((c) => {
      if (!c.conceptId) return keepUnlinkedCustom;
      const tier = courseImportanceMap.get(c.conceptId)?.tier;
      return Boolean(tier && tierSet.has(tier));
    });
  }, [signalFilteredBaseCards, selectedImportanceTiers, courseImportanceMap]);

  // Dual-Track Anki Queue (Track A UTC + Track B Intra-day Learn Ahead & single wakeup timer)
  const dualTrack = useMemo(
    () =>
      buildDualTrackFsrsQueue(unitScopedCards, {
        nowMs: clockTick,
        settings: deckSettings,
        newStudiedToday,
        todayYmd,
        includeBoostedUpcomingHours: pullBoosted ? 72 : 0,
      }),
    [unitScopedCards, clockTick, deckSettings, newStudiedToday, todayYmd, pullBoosted],
  );

  // Single precision timer + visibilitychange wakeup for intra-day learning reflow
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setClockTick(Date.now());
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    let timerId: number | null = null;
    if (dualTrack.nextWakeupAtMs !== null) {
      const delayMs = Math.max(500, Math.min(3_600_000, dualTrack.nextWakeupAtMs - Date.now() + 250));
      timerId = window.setTimeout(() => {
        setClockTick(Date.now());
      }, delayMs);
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [dualTrack.nextWakeupAtMs]);

  const boostedUpcomingCount = useMemo(() => {
    const cutoff = clockTick + 72 * 3_600_000;
    return unitScopedCards.filter(
      (c) =>
        !isCardBuriedToday(c, todayYmd) &&
        c.dueAt > clockTick &&
        (c.priorityBoost ?? 0) > 0 &&
        c.dueAt <= cutoff,
    ).length;
  }, [unitScopedCards, clockTick, todayYmd]);

  const availableDeckTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of fsrsCards) {
      if (isCardSuspended(c)) continue;
      for (const tag of c.deckTags ?? []) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, [fsrsCards]);

  // Filtered Cram Deck cards — lazily computed ONLY when `scope === 'cram'` (`specs/03` §1.3 · R1-P1-5)
  const cramMatchedCards = useMemo(() => {
    if (scope !== 'cram') return EMPTY_FSRS_CARDS;
    const criteriaWithScope: FilteredCramCriteria = scopedConceptIds
      ? { ...cramCriteria, conceptIds: cramCriteria.conceptIds ?? scopedConceptIds }
      : cramCriteria;
    return filterCardsForCramDeck(unitScopedCards, criteriaWithScope, {
      nowMs: clockTick,
      getConceptStatus,
      wrongConceptIds,
    });
  }, [scope, unitScopedCards, cramCriteria, scopedConceptIds, clockTick, getConceptStatus, wrongConceptIds]);

  const cardByIdMap = useMemo(() => {
    const m = new Map<string, StoredFsrsCard>();
    for (const c of fsrsCards) m.set(c.id, c);
    return m;
  }, [fsrsCards]);

  const activeCramQueue = useMemo(() => {
    if (localCramQueueIds !== null) {
      return localCramQueueIds
        .map((id) => cardByIdMap.get(id))
        .filter((c): c is StoredFsrsCard => Boolean(c && !isCardSuspended(c)));
    }
    return cramMatchedCards;
  }, [localCramQueueIds, cardByIdMap, cramMatchedCards]);

  const baseQueue = useMemo(() => {
    if (isLast30mReadonly) {
      if (localCramQueueIds !== null) {
        return localCramQueueIds
          .map((id) => cardByIdMap.get(id))
          .filter((c): c is StoredFsrsCard => Boolean(c && !isCardSuspended(c)));
      }
      return sortFsrsQueueByUrgency(
        unitScopedCards.filter((c) => !isCardBuriedToday(c, todayYmd)),
        clockTick,
      );
    }
    if (scope === 'due') {
      if (cramCriteria.dueWithinDays && cramCriteria.dueWithinDays > 0) {
        const cutoff = clockTick + cramCriteria.dueWithinDays * 86_400_000;
        const seenIds = new Set(dualTrack.queue.map((c) => c.id));
        const upcomingWithinWindow = unitScopedCards
          .filter(
            (c) =>
              !seenIds.has(c.id) &&
              !isCardBuriedToday(c, todayYmd) &&
              c.dueAt > clockTick &&
              c.dueAt <= cutoff,
          )
          .sort((a, b) => a.dueAt - b.dueAt);
        return [...dualTrack.queue, ...upcomingWithinWindow];
      }
      return dualTrack.queue;
    }
    if (scope === 'cram') return activeCramQueue;
    if (scope === 'sprint') {
      return computeSprintCappedQueue(
        unitScopedCards.filter((c) => !isCardBuriedToday(c, todayYmd)),
        {
          examDateIso: examDate || undefined,
          nowMs: clockTick,
          dailyCap: 30,
          getConceptStatus,
        },
      );
    }
    return sortFsrsQueueByUrgency(
      unitScopedCards.filter((c) => !isCardBuriedToday(c, todayYmd)),
      clockTick,
    );
  }, [
    isLast30mReadonly,
    localCramQueueIds,
    cardByIdMap,
    scope,
    dualTrack.queue,
    activeCramQueue,
    unitScopedCards,
    todayYmd,
    examDate,
    clockTick,
    getConceptStatus,
    cramCriteria.dueWithinDays,
  ]);

  // Deterministic undo lock: pin the just-undone card to index 0 until next rating/filter change
  const queue = useMemo(() => {
    if (!pinnedUndoCardId) return baseQueue;
    const pinnedCard = cardByIdMap.get(pinnedUndoCardId);
    if (!pinnedCard || isCardSuspended(pinnedCard)) return baseQueue;
    return [pinnedCard, ...baseQueue.filter((c) => c.id !== pinnedUndoCardId)];
  }, [baseQueue, pinnedUndoCardId, cardByIdMap]);

  const currentCard = queue[0] ?? null;
  const nextCard = queue[1] ?? null;

  useEffect(() => {
    setFlipped(false);
    setShowMatureCues(false);
    setShowFrontAnnotations(false);
    setFeedMoreMenuOpen(false);
  }, [currentCard?.id]);

  useEffect(() => {
    cardShownAtRef.current = Date.now();
    setFlagMenuOpen(false);
    setEditingMnemonicCardId(null);
    setEditingTagsCardId(null);
  }, [currentCard?.id]);

  const { gradePreviews, previewNowMs } = useMemo(() => {
    if (!currentCard) return { gradePreviews: [], previewNowMs: clockTick };
    const now = new Date(Math.max(Date.now(), clockTick));
    return {
      gradePreviews: previewDualTrackGrades(
        currentCard,
        now,
        deckSettings,
        showAcademicExamChrome && examDate ? examDate : undefined,
      ),
      previewNowMs: now.getTime(),
    };
  }, [currentCard, deckSettings, examDate, clockTick, showAcademicExamChrome]);

  const updateDeckSettingsPatch = (patch: Partial<FsrsDeckSettings>) => {
    void saveCourseFsrsDeckSettings({ ...deckSettings, ...patch });
  };

  const handleOpenCreatePersonalCard = useCallback(() => {
    openClozeStudio({
      mode: 'create',
      courseId: activeCourse.meta.id,
      moduleId: selectedModuleIds[0],
      conceptId: scopedConceptIds?.[0],
    });
  }, [activeCourse.meta.id, openClozeStudio, scopedConceptIds, selectedModuleIds]);

  const handleOpenEditPersonalCard = useCallback(
    (card: StoredFsrsCard) => {
      openClozeStudio({
        mode: 'edit',
        editingCardId: card.id,
        courseId: card.courseId || activeCourse.meta.id,
        moduleId: card.moduleId || getCardModuleIds(card)[0],
        conceptId: card.conceptId || undefined,
      });
    },
    [activeCourse.meta.id, getCardModuleIds, openClozeStudio],
  );

  const handleDeletePersonalCard = useCallback(
    async (card: StoredFsrsCard) => {
      const linkedRows = getCardLinkedInlineClozes(card.id);
      if (linkedRows.length > 0 && card.conceptId) {
        await syncCardLinkedInlineClozes({
          linkedCardId: card.id,
          courseId: card.courseId || activeCourse.meta.id,
          moduleId: card.moduleId,
          conceptId: card.conceptId,
          lang: isEn ? 'en' : 'zh',
          syncToBody: false,
        });
      }
      await deleteCustomFsrsCard(card.id);
      setFlipped(false);
      setFeedMoreMenuOpen(false);
      showToast(
        linkedRows.length > 0
          ? isEn
            ? 'Deleted personal card and removed linked inline clozes'
            : '已删除该个人闪卡并同步移除正文关联挖空'
          : isEn
            ? 'Deleted custom card'
            : '已删除该个人闪卡',
      );
    },
    [
      activeCourse.meta.id,
      deleteCustomFsrsCard,
      getCardLinkedInlineClozes,
      isEn,
      showToast,
      syncCardLinkedInlineClozes,
    ],
  );

  const isReadonlySessionMode =
    (scope === 'cram' && !cramCriteria.rescheduleLongTerm) || isLast30mReadonly;

  const totalUndoCount = isReadonlySessionMode
    ? readonlyUndoStack.length + undoStack.length
    : undoStack.length + readonlyUndoStack.length;

  // Vertical swipe / ∧ backtrack strictly capped at 5 steps while Ctrl+Z retains full 10-step stack
  const swipeUndoAvailableCount = Math.max(0, Math.min(5 - swipeUndoUsed, totalUndoCount));

  const handleRate = async (grade: ReviewGradeKey) => {
    if (!currentCard || ratingInFlightRef.current) return;
    ratingInFlightRef.current = true;
    try {
      const durationMs = Math.max(0, Math.min(120_000, Date.now() - cardShownAtRef.current));
      setFlipped(false);
      setPinnedUndoCardId(null);
      setSwipeUndoUsed(0);
      setFeedMoreMenuOpen(false);
      setSessionDoneCount((c) => c + 1);

      // Read-only Filtered Cram or Last-30m Pre-Exam Quick Glance NEVER mutates long-term schedule
      if (isReadonlySessionMode) {
        const currentIds = queue.map((c) => c.id);
        setReadonlyUndoStack((prev) =>
          [{ queueIds: currentIds, cardId: currentCard.id }, ...prev].slice(0, 10),
        );
        const nextQueue = advanceCramQueueWithoutReschedule(queue, grade);
        setLocalCramQueueIds(nextQueue.map((c) => c.id));
        return;
      }

      const undoEntry = await rateFsrsCard(currentCard.id, grade, durationMs, {
        requestRetention: deckSettings.requestRetention,
        learningStepsMinutes: deckSettings.learningStepsMinutes,
        leechThreshold: deckSettings.leechThreshold,
        buryRelatedClozeSiblings: deckSettings.buryRelatedClozeSiblings,
        todayYmd,
        schedulingMode: deckSettings.schedulingMode,
        customFormula: deckSettings.customFormula,
        customFormulaEnabled: deckSettings.customFormulaEnabled,
        examDateTime: showAcademicExamChrome && examDate ? examDate : undefined,
      });
      if (undoEntry) {
        setUndoStack((prev) => pushUndoEntry(prev, undoEntry));
        if (undoEntry.wasNewCard) {
          setNewStudiedToday(
            updateDailyNewStudiedCount(activeCourse.meta.id, 1, todayYmd, {
              memoryOnly: isLocalFileOnlyActive(),
            }),
          );
        }
        if (undoEntry.triggeredRuleLabels && undoEntry.triggeredRuleLabels.length > 0) {
          setAutomationToast({ labels: undoEntry.triggeredRuleLabels, undoEntry });
          if (automationToastTimerRef.current !== null) {
            window.clearTimeout(automationToastTimerRef.current);
          }
          automationToastTimerRef.current = window.setTimeout(() => {
            setAutomationToast(null);
          }, 3500);
        }
      }
      if (scope === 'cram') {
        setLocalCramQueueIds((prev) =>
          (prev ?? activeCramQueue.map((c) => c.id)).filter((id) => id !== currentCard.id),
        );
      }
      setClockTick(Date.now());
    } finally {
      ratingInFlightRef.current = false;
    }
  };

  const handleUndo = useCallback(async () => {
    if (isReadonlySessionMode && readonlyUndoStack.length > 0) {
      const [top, ...rest] = readonlyUndoStack;
      setReadonlyUndoStack(rest);
      setLocalCramQueueIds(top.queueIds);
      setPinnedUndoCardId(top.cardId);
      setSessionDoneCount((c) => Math.max(0, c - 1));
      setFlipped(false);
      showToast(isEn ? 'Returned to previous card' : '已回到上一张卡片');
      return;
    }
    if (undoStack.length === 0) {
      if (readonlyUndoStack.length > 0) {
        const [top, ...rest] = readonlyUndoStack;
        setReadonlyUndoStack(rest);
        setLocalCramQueueIds(top.queueIds);
        setPinnedUndoCardId(top.cardId);
        setSessionDoneCount((c) => Math.max(0, c - 1));
        setFlipped(false);
        showToast(isEn ? 'Returned to previous card' : '已回到上一张卡片');
      }
      return;
    }
    const [latest, ...rest] = undoStack;
    const ok = await undoFsrsRating(latest);
    if (ok) {
      setUndoStack(rest);
      setAutomationToast(null);
      setPinnedUndoCardId(latest.cardId);
      setSessionDoneCount((c) => Math.max(0, c - 1));
      if (latest.wasNewCard) {
        setNewStudiedToday(
          updateDailyNewStudiedCount(activeCourse.meta.id, -1, todayYmd, {
            memoryOnly: isLocalFileOnlyActive(),
          }),
        );
      }
      setFlipped(false);
      setClockTick(Date.now());
      showToast(isEn ? 'Undid last rating (restored review state)' : '已撤销上次评分并还原复习状态');
    }
  }, [
    isReadonlySessionMode,
    readonlyUndoStack,
    undoStack,
    undoFsrsRating,
    activeCourse.meta.id,
    todayYmd,
    isEn,
    showToast,
  ]);

  const handleSwipeUndo = useCallback(async () => {
    if (swipeUndoAvailableCount <= 0) return;
    setSwipeUndoUsed((c) => Math.min(5, c + 1));
    await handleUndo();
  }, [swipeUndoAvailableCount, handleUndo]);

  const handleUndoAutomationEntry = useCallback(
    async (targetEntry: FsrsUndoEntry) => {
      const ok = await undoFsrsRating(targetEntry);
      setAutomationToast(null);
      if (ok) {
        setUndoStack((prev) =>
          prev.filter(
            (e) =>
              !(
                e.cardId === targetEntry.cardId &&
                e.createdAt === targetEntry.createdAt &&
                e.reviewLogId === targetEntry.reviewLogId
              ),
          ),
        );
        setPinnedUndoCardId(targetEntry.cardId);
        setSessionDoneCount((c) => Math.max(0, c - 1));
        if (targetEntry.wasNewCard) {
          setNewStudiedToday(
            updateDailyNewStudiedCount(activeCourse.meta.id, -1, todayYmd, {
              memoryOnly: isLocalFileOnlyActive(),
            }),
          );
        }
        setFlipped(false);
        setClockTick(Date.now());
        showToast(
          isEn
            ? 'Undid automated tag and restored previous card state'
            : '已安全撤销该条自动标注并还原卡片状态',
        );
      }
    },
    [undoFsrsRating, activeCourse.meta.id, todayYmd, isEn, showToast],
  );

  const handleSplitLeechCard = async (card: StoredFsrsCard) => {
    const plainFront = stripHtmlPlain(card.frontHtml);
    const plainBack = stripHtmlPlain(card.backHtml);
    const halfIdx = Math.max(20, Math.floor(plainBack.length / 2));
    const partA = plainBack.slice(0, halfIdx).trim() || plainBack;
    const partB = plainBack.slice(halfIdx).trim() || plainBack;
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    await addCustomFsrsCard({
      conceptId: card.conceptId,
      moduleId: card.moduleId,
      title: `${card.title} (Part 1/2)`,
      frontHtml: `<p>${esc(plainFront)} — ${isEn ? 'Core Mechanism (Part 1)' : '核心机制（拆解 1/2）'}</p>`,
      backHtml: `<p>${esc(partA)}</p>`,
    });
    await addCustomFsrsCard({
      conceptId: card.conceptId,
      moduleId: card.moduleId,
      title: `${card.title} (Part 2/2)`,
      frontHtml: `<p>${esc(plainFront)} — ${isEn ? 'Boundary & Consequence (Part 2)' : '边界条件与后果（拆解 2/2）'}</p>`,
      backHtml: `<p>${esc(partB)}</p>`,
    });
    showToast(
      isEn
        ? 'Split stubborn card into 2 atomic personal flashcards'
        : '已将该硬骨头卡片拆分为 2 张原子个人闪卡并加入队列',
    );
    setClockTick(Date.now());
  };

  const { bindings: shortcutBindings } = useShortcutBindings();
  const flipKeyLabel = formatShortcutCombo(shortcutBindings['flashcard-flip']);
  const undoKeyLabel = formatShortcutCombo(shortcutBindings['flashcard-undo']);
  const filterBarKeyLabel = formatShortcutCombo(shortcutBindings['toggle-filter-bar']);

  const applyCurrentCardFlag = useCallback(
    (nextColor: FlagColor | null, options?: { emitToast?: boolean }) => {
      if (!currentCard) return;
      const prevColor = currentCard.flagColor ?? null;
      if (nextColor) {
        lastFlashcardFlagRef.current = nextColor;
      }
      void updateFsrsCardMeta(currentCard.id, { flagColor: nextColor });
      if (options?.emitToast !== false) {
        notifyFlagFeedback(prevColor, nextColor, { locale, showToast, clearToast });
      }
    },
    [currentCard, updateFsrsCardMeta, locale, showToast, clearToast],
  );

  // Layer-2 Flashcard active-view shortcut router (v4.7 B4 / E11):
  // All bindings routed through shortcuts.ts (`matchesShortcutAction` / `matchFlagShortcutAction` / `isShortcutBlockedTarget`).
  // Strictly silent whenever any popover, modal, input, or right drawer is open.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isShortcutBlockedTarget(e)) return;

      const isFeedAtTop = () => {
        const scroller = feedBodyScrollRef.current;
        if (!scroller) return true;
        return scroller.scrollTop <= 2;
      };
      const isFeedAtBottom = () => {
        const scroller = feedBodyScrollRef.current;
        if (!scroller) return true;
        return scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      };

      // Compatibility: Ctrl+Z / Cmd+Z atomic undo (works even on empty completion state)
      if (matchesShortcutEvent(e, 'Mod+KeyZ')) {
        if (totalUndoCount > 0) {
          e.preventDefault();
          void handleUndo();
        }
        return;
      }

      // Flashcard undo / flip-back (`KeyZ` or `ArrowUp` alias via registry)
      if (matchesShortcutAction(e, 'flashcard-undo', shortcutBindings)) {
        const isArrowUp = e.code === 'ArrowUp' || e.key === 'ArrowUp';
        if (isArrowUp) {
          if (currentCard && flipped) {
            if (viewMode !== 'vertical_feed' || isFeedAtTop()) {
              e.preventDefault();
              setFlipped(false);
            }
          } else if (viewMode === 'vertical_feed') {
            if (swipeUndoAvailableCount > 0) {
              e.preventDefault();
              void handleSwipeUndo();
            }
          } else if (totalUndoCount > 0) {
            e.preventDefault();
            void handleUndo();
          }
          return;
        }
        if (totalUndoCount > 0) {
          e.preventDefault();
          void handleUndo();
        } else if (currentCard && flipped) {
          e.preventDefault();
          setFlipped(false);
        }
        return;
      }

      if (!currentCard) return;

      // Flip / Vertical-Feed bottom Good advance (`Space` or `ArrowDown` alias via registry)
      if (matchesShortcutAction(e, 'flashcard-flip', shortcutBindings)) {
        const isArrowDown = e.code === 'ArrowDown' || e.key === 'ArrowDown';
        if (!flipped) {
          e.preventDefault();
          setFlipped(true);
        } else if (viewMode === 'vertical_feed') {
          if (isFeedAtBottom()) {
            e.preventDefault();
            void handleRate('good');
          }
        } else if (!isArrowDown) {
          e.preventDefault();
          setFlipped(false);
        }
        return;
      }

      // Rating 1–4 (active ONLY after flipping to back)
      if (flipped) {
        const rateActions: ReadonlyArray<readonly [ShortcutActionId, ReviewGradeKey]> = [
          ['flashcard-rate-1', 'again'],
          ['flashcard-rate-2', 'hard'],
          ['flashcard-rate-3', 'good'],
          ['flashcard-rate-4', 'easy'],
        ];
        for (const [actionId, grade] of rateActions) {
          if (matchesShortcutAction(e, actionId, shortcutBindings)) {
            e.preventDefault();
            void handleRate(grade);
            return;
          }
        }
      }

      // 6–0 direct 5-color flag (works both before AND after flipping; same color clears)
      const directFlagColor = matchFlagShortcutAction(e, 'flashcards', shortcutBindings);
      if (directFlagColor) {
        e.preventDefault();
        const prevColor = currentCard.flagColor ?? null;
        const nextColor = prevColor === directFlagColor ? null : directFlagColor;
        applyCurrentCardFlag(nextColor);
        return;
      }

      // Shift+F opens shared 5-color <FlagPickerPopover> (works both before AND after flipping)
      if (matchesShortcutAction(e, 'flashcard-flag-picker', shortcutBindings)) {
        e.preventDefault();
        setFlagMenuOpen((v) => !v);
        return;
      }

      // F quick-toggles flag: clears if flagged, otherwise applies last used flag color (default red)
      if (matchesShortcutAction(e, 'flashcard-flag', shortcutBindings)) {
        e.preventDefault();
        const prevColor = currentCard.flagColor ?? null;
        const nextColor = prevColor ? null : (lastFlashcardFlagRef.current ?? lastUsedFlagColor ?? 'red');
        applyCurrentCardFlag(nextColor);
        return;
      }

      // S toggles star/bookmark on active flashcard (matchesShortcutAction strictly rejects Ctrl/Cmd+S)
      if (matchesShortcutAction(e, 'flashcard-bookmark', shortcutBindings)) {
        e.preventDefault();
        const nextStarred = !currentCard.starred;
        void updateFsrsCardMeta(currentCard.id, { starred: nextStarred });
        showToast(
          nextStarred
            ? isEn
              ? 'Starred flashcard'
              : '已收藏星标闪卡'
            : isEn
              ? 'Removed flashcard star'
              : '已取消闪卡星标',
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const totalSession = sessionDoneCount + queue.length;
  const pct = totalSession > 0 ? Math.round((sessionDoneCount / totalSession) * 100) : 100;
  const currentCardMod = currentCard
    ? activeCourse.modules.find((m) => getCardModuleIds(currentCard).includes(m.meta.id))
    : null;
  const currentCardModLabel = currentCardMod ? pickText(currentCardMod.meta.title) : null;
  const currentCardTitle = useMemo(() => {
    if (!currentCard) return '';
    if (currentCard.cardType === 'concept' && currentCard.conceptId) {
      const concept = activeCourse.concepts[currentCard.conceptId]?.concept;
      if (concept) {
        return pickText({ en: concept.titleEn, zh: concept.titleZh }, currentCard.title);
      }
    }
    return currentCard.title;
  }, [currentCard, activeCourse.concepts, pickText]);

  const linkedConcept = currentCard?.conceptId
    ? activeCourse.concepts[currentCard.conceptId]?.concept
    : undefined;
  const linkedMasteryStatus: MasteryStatus | null = currentCard?.conceptId
    ? getConceptStatus(currentCard.conceptId)
    : null;
  const linkedMasteryLevel = linkedMasteryStatus ? masteryToScore(linkedMasteryStatus) : 0;

  const isCurrentLeech = Boolean(
    currentCard &&
      (currentCard.leechFlagged || currentCard.lapses >= deckSettings.leechThreshold),
  );

  const hasWeakModules = moduleStats.some((m) => m.weakConceptCount > 0);
  const toggleImportanceTier = useCallback((tier: ImportanceTier) => {
    setLocalCramQueueIds(null);
    setFlipped(false);
    setSelectedImportanceTiers((prev) => {
      const next = prev.includes(tier) ? prev.filter((t) => t !== tier) : [...prev, tier];
      return IMPORTANCE_TIERS.filter((t) => next.includes(t));
    });
  }, []);

  const applyQuickImportanceTiers = useCallback((targetTiers: readonly ImportanceTier[]) => {
    setLocalCramQueueIds(null);
    setFlipped(false);
    setSelectedImportanceTiers((prev) =>
      sameImportanceTiers(prev, targetTiers) ? [] : [...targetTiers],
    );
  }, []);

  const resetAllFilters = useCallback(() => {
    setScope('due');
    setSelectedModuleIds([]);
    setCardTypeFilter('all');
    setSelectedImportanceTiers([]);
    setCramCriteria({ rescheduleLongTerm: false });
    setLocalCramQueueIds(null);
    setFlipped(false);
  }, []);

  const handleScopeChange = useCallback((nextScope: DeckScopeMode) => {
    setScope(nextScope);
    setLocalCramQueueIds(null);
    setFlipped(false);
  }, []);

  const handleSelectedModuleIdsChange = useCallback((nextIds: string[]) => {
    setSelectedModuleIds(nextIds);
    setLocalCramQueueIds(null);
    setFlipped(false);
  }, []);

  const handleCardTypeFilterChange = useCallback((nextType: FlashcardTypeFilter) => {
    setCardTypeFilter(nextType);
    setLocalCramQueueIds(null);
    setFlipped(false);
  }, []);

  const handleToggleFlagColor = useCallback((color: FlagColor, checked: boolean) => {
    setLocalCramQueueIds(null);
    setFlipped(false);
    setCramCriteria((prev) => {
      const list = prev.flagColors ?? [];
      const next = checked
        ? Array.from(new Set([...list, color]))
        : list.filter((c) => c !== color);
      return { ...prev, flagColors: next.length > 0 ? next : undefined };
    });
  }, []);

  const handleUpdateSignalCriteria = useCallback((patch: Partial<FilteredCramCriteria>) => {
    setLocalCramQueueIds(null);
    setFlipped(false);
    setCramCriteria((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleToggleRescheduleLongTerm = useCallback(() => {
    setCramCriteria((prev) => {
      const nextUpdating = !prev.rescheduleLongTerm;
      showToast(
        nextUpdating
          ? t('flashcards.cramCurveUpdating')
          : t('flashcards.cramCurveProtected'),
      );
      return { ...prev, rescheduleLongTerm: nextUpdating };
    });
  }, [showToast, t]);

  const handleResetLocalCramPass = useCallback(() => {
    setLocalCramQueueIds(null);
  }, []);

  const handleOpenExamScheduleSettings = useCallback(() => {
    setSettingsTab('schedule');
    setSettingsOpen(true);
  }, []);

  // Value-stabilize module unit options so 30s/60s `clockTick` never busts FlashcardInlineFilterPanel's React.memo
  const unitOptionsSig = useMemo(
    () =>
      moduleStats
        .map(
          (m) =>
            `${m.id}:${m.dueCards}:${m.totalCards}:${m.weakConceptCount}:${pickText(m.title)}`,
        )
        .join('|'),
    [moduleStats, pickText],
  );

  const unitOptions = useMemo<readonly MultiSelectOption[]>(
    () =>
      moduleStats.map(
        (mod): MultiSelectOption => ({
          id: mod.id,
          label: `${mod.week ? `W${mod.week}` : `U${mod.order}`} ${pickText(mod.title)}`,
          sublabel: isEn
            ? `${mod.dueCards} due / ${mod.totalCards} cards`
            : `到期 ${mod.dueCards} / 共 ${mod.totalCards} 张`,
          count: mod.totalCards,
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [unitOptionsSig, isEn],
  );

  const weakUnitIds = useMemo<readonly string[] | undefined>(() => {
    if (!hasWeakModules) return undefined;
    return moduleStats.filter((m) => m.weakConceptCount > 0).map((m) => m.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasWeakModules, unitOptionsSig]);

  const activeFilterChips = useMemo<readonly FlashcardFilterChipItem[]>(() => {
    const chips: FlashcardFilterChipItem[] = [];
    if (!scopedConceptSet && selectedModuleIds.length > 0) {
      const label =
        selectedModuleIds.length === 1
          ? (() => {
              const mod = moduleStats.find((m) => m.id === selectedModuleIds[0]);
              return mod
                ? `${mod.week ? `W${mod.week}` : `U${mod.order}`} ${pickText(mod.title)}`
                : selectedModuleIds[0];
            })()
          : isEn
            ? `${selectedModuleIds.length} units`
            : `已选 ${selectedModuleIds.length} 个单元`;
      chips.push({
        id: 'units',
        label,
        onRemove: () => {
          setSelectedModuleIds([]);
          setLocalCramQueueIds(null);
          setFlipped(false);
        },
      });
    }
    if (cardTypeFilter !== 'all') {
      chips.push({
        id: 'card-type',
        label: getFlashcardTypeFilterLabel(cardTypeFilter, locale),
        onRemove: () => {
          setCardTypeFilter('all');
          setLocalCramQueueIds(null);
          setFlipped(false);
        },
      });
    }
    if (selectedImportanceTiers.length > 0) {
      const label = sameImportanceTiers(selectedImportanceTiers, HIDE_LOW_IMPORTANCE_TIERS)
        ? isEn
          ? 'S·A·B Only'
          : '仅看 S·A·B'
        : sameImportanceTiers(selectedImportanceTiers, CORE_FOCUS_IMPORTANCE_TIERS)
          ? isEn
            ? 'Key (S/A)'
            : '只看重点 (S/A)'
          : isEn
            ? `Importance ${selectedImportanceTiers.join('/')}`
            : `重要度 ${selectedImportanceTiers.join('/')}`;
      chips.push({
        id: 'importance',
        label,
        toneClass: sameImportanceTiers(selectedImportanceTiers, CORE_FOCUS_IMPORTANCE_TIERS)
          ? 'border-sem-core/40 bg-sem-core-soft/45 text-sem-core'
          : 'border-primary/35 bg-primary-soft/40 text-primary',
        onRemove: () => {
          setSelectedImportanceTiers([]);
          setLocalCramQueueIds(null);
          setFlipped(false);
        },
      });
    }
    if (cramCriteria.minLapses && cramCriteria.minLapses > 0) {
      chips.push({
        id: 'sig-lapses',
        label: isEn ? `Lapses ≥${cramCriteria.minLapses}` : `高遗忘 ≥${cramCriteria.minLapses}`,
        onRemove: () => {
          setLocalCramQueueIds(null);
          setFlipped(false);
          setCramCriteria((p) => ({ ...p, minLapses: undefined }));
        },
      });
    }
    if (cramCriteria.maxRetrievability !== undefined) {
      chips.push({
        id: 'sig-ret',
        label: isEn ? 'Retention <80%' : '保留率 <80%',
        onRemove: () => {
          setLocalCramQueueIds(null);
          setFlipped(false);
          setCramCriteria((p) => ({ ...p, maxRetrievability: undefined }));
        },
      });
    }
    if (cramCriteria.weakMasteryOnly) {
      chips.push({
        id: 'sig-weak',
        label: isEn ? 'Concept Lv.1–2' : '关联知识点 1–2 分',
        onRemove: () => {
          setLocalCramQueueIds(null);
          setFlipped(false);
          setCramCriteria((p) => ({ ...p, weakMasteryOnly: false }));
        },
      });
    }
    if (cramCriteria.wrongItemsOnly) {
      chips.push({
        id: 'sig-wrong',
        label: isEn ? 'Wrong Items Linked' : '错题关联',
        onRemove: () => {
          setLocalCramQueueIds(null);
          setFlipped(false);
          setCramCriteria((p) => ({ ...p, wrongItemsOnly: false }));
        },
      });
    }
    if (cramCriteria.starredOnly) {
      chips.push({
        id: 'sig-starred',
        label: isEn ? 'Starred Only' : '收藏星标',
        onRemove: () => {
          setLocalCramQueueIds(null);
          setFlipped(false);
          setCramCriteria((p) => ({ ...p, starredOnly: false }));
        },
      });
    }
    if (cramCriteria.dueWithinDays) {
      chips.push({
        id: 'sig-due3d',
        label: isEn ? `Due ≤${cramCriteria.dueWithinDays}d` : `未来 ${cramCriteria.dueWithinDays} 天到期`,
        onRemove: () => {
          setLocalCramQueueIds(null);
          setFlipped(false);
          setCramCriteria((p) => ({ ...p, dueWithinDays: undefined }));
        },
      });
    }
    if (cramCriteria.flagColors && cramCriteria.flagColors.length > 0) {
      const label = cramCriteria.flagColors
        .map((c) => formatStudyColorTooltip('flag', c, colorLegends, locale))
        .join(' / ');
      chips.push({
        id: 'sig-flags',
        label,
        onRemove: () => {
          setLocalCramQueueIds(null);
          setFlipped(false);
          setCramCriteria((p) => ({ ...p, flagColors: undefined }));
        },
      });
    }
    if (cramCriteria.deckTag) {
      chips.push({
        id: 'sig-tag',
        label: `#${cramCriteria.deckTag}`,
        onRemove: () => {
          setLocalCramQueueIds(null);
          setFlipped(false);
          setCramCriteria((p) => ({ ...p, deckTag: undefined }));
        },
      });
    }
    return chips;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    scopedConceptSet,
    selectedModuleIds,
    unitOptionsSig,
    pickText,
    cardTypeFilter,
    locale,
    selectedImportanceTiers,
    cramCriteria,
    colorLegends,
    isEn,
  ]);

  const isCoreFocusImportanceActive = sameImportanceTiers(
    selectedImportanceTiers,
    CORE_FOCUS_IMPORTANCE_TIERS,
  );

  // Explicit count separation (`specs/03` §1.3):
  // - `hiddenActiveCount`: rules living inside the collapsible body (never double-counts top-row quick slots)
  // - `totalActiveCount`: all active filter dimensions across top-row + expanded body + non-default scope
  const hiddenActiveCount = useMemo(() => {
    let count = 0;
    if (cardTypeFilter !== 'all') count++;
    if (selectedImportanceTiers.length > 0 && !isCoreFocusImportanceActive) count++;
    if (cramCriteria.flagColors && cramCriteria.flagColors.length > 0) count++;
    if (cramCriteria.minLapses && cramCriteria.minLapses > 0) count++;
    if (cramCriteria.maxRetrievability !== undefined) count++;
    if (cramCriteria.weakMasteryOnly) count++;
    if (cramCriteria.wrongItemsOnly) count++;
    if (cramCriteria.starredOnly) count++;
    if (cramCriteria.dueWithinDays) count++;
    if (cramCriteria.deckTag) count++;
    return count;
  }, [cardTypeFilter, cramCriteria, isCoreFocusImportanceActive, selectedImportanceTiers.length]);

  const activeFilterCount = activeFilterChips.length;
  const totalActiveCount = activeFilterChips.length + (scope !== 'due' ? 1 : 0);

  const waitingWakeupMin =
    dualTrack.nextWakeupAtMs !== null
      ? Math.max(1, Math.ceil((dualTrack.nextWakeupAtMs - clockTick) / 60_000))
      : null;

  return (
    <div className="mx-auto w-full max-w-[924px] space-y-4 pb-12">
      {/* Clean Header: Title on left; ONLY 3-Color Counters + Undo + Deck Options + New Card on right */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
            <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            {interfaceMode === 'standard'
              ? isEn
                ? `${formatUxTerm('fsrs', 'standard', locale)} · ${Math.round(deckSettings.requestRetention * 100)}% Recall Goal`
                : `${formatUxTerm('fsrs', 'standard', locale)} · 目标记住率 ${Math.round(deckSettings.requestRetention * 100)}%`
              : isEn
                ? `Dual-Track Spaced-Review Engine · ${Math.round(deckSettings.requestRetention * 100)}% Target Retention`
                : `专业双轨智能复习引擎 · 目标留存率 ${Math.round(deckSettings.requestRetention * 100)}%`}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            {isEn ? 'Active Recall Flashcards' : '主动回忆抽认卡'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {isEn ? (
              <>
                Press{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  {flipKeyLabel}
                </kbd>{' '}
                to flip,{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  1–4
                </kbd>{' '}
                to rate,{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  6–0 / F
                </kbd>{' '}
                to flag, and{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  {undoKeyLabel}
                </kbd>{' '}
                to undo.
              </>
            ) : (
              <>
                按{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  {flipKeyLabel}
                </kbd>{' '}
                翻面，按{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  1–4
                </kbd>{' '}
                评级，按{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  6–0 / F
                </kbd>{' '}
                标旗，按{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  {undoKeyLabel}
                </kbd>{' '}
                一键撤销。
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {/* Dual Mode Switcher: Standard (Horizontal Card) | Vertical Feed (TikTok-style Flow) */}
          <SegmentedControl<'standard' | 'vertical_feed'>
            data-testid="flashcard-mode-switcher"
            size="xs"
            ariaLabel={isEn ? 'Flashcard display mode' : '闪卡展示模式'}
            value={viewMode}
            onChange={(nextMode) =>
              void saveFlashcardUiPrefs({ ...flashcardUiPrefs, viewMode: nextMode })
            }
            items={[
              {
                id: 'standard',
                label: isEn ? 'Classic' : '横卡',
                icon: <LayoutList className="h-3 w-3" strokeWidth={1.75} />,
                'data-testid': 'flashcard-mode-toggle-standard',
              },
              {
                id: 'vertical_feed',
                label: isEn ? 'Feed' : '刷卡流',
                icon: <Layers className="h-3 w-3" strokeWidth={1.75} />,
                'data-testid': 'flashcard-mode-toggle-feed',
              },
            ]}
          />

          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="flashcard-guide-btn"
            onClick={() => setGuideOpen(true)}
            title={isEn ? 'Controls & shortcuts guide' : '查看操作与手势指引'}
          >
            <Info className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span className="hidden sm:inline">{isEn ? 'Guide' : '使用指引'}</span>
          </Button>

          {/* Classic 3-Color Live Queue Counters: Blue (New) · Red (Learning) · Green (Review) */}
          <div
            data-testid="fsrs-three-color-counters"
            className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-1 text-[11px] font-mono tabular-nums"
            title={
              isEn
                ? 'Blue: New cards today · Red: Intra-day learning/relearning · Green: Long-term reviews due'
                : '蓝：今日待学新卡 · 红：当日巩固/重学 · 绿：到期长期复习'
            }
          >
            <span className="inline-flex items-center gap-1 text-primary font-semibold">
              <span className="h-2 w-2 rounded-full bg-primary" />
              {dualTrack.counts.newReady}
            </span>
            <span className="text-border">·</span>
            <span className="inline-flex items-center gap-1 text-sem-core font-semibold">
              <span className="h-2 w-2 rounded-full bg-sem-core" />
              {dualTrack.counts.learningActive}
            </span>
            <span className="text-border">·</span>
            <span className="inline-flex items-center gap-1 text-sem-ok font-semibold">
              <span className="h-2 w-2 rounded-full bg-sem-ok" />
              {dualTrack.counts.reviewReady}
            </span>
          </div>

          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="fsrs-undo-btn"
            disabled={totalUndoCount === 0}
            onClick={() => void handleUndo()}
            title={isEn ? 'Undo last rating (Ctrl+Z)' : '撤销上次评分（Ctrl+Z）'}
          >
            <Undo2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{isEn ? 'Undo' : '撤销'}</span>
            {totalUndoCount > 0 && (
              <span className="font-mono text-[10px] opacity-75">({totalUndoCount})</span>
            )}
          </Button>

          <Button
            type="button"
            size="xs"
            variant={settingsOpen ? 'soft' : 'outline'}
            data-testid="fsrs-deck-settings-btn"
            onClick={() => {
              setSettingsTab('schedule');
              setSettingsOpen((v) => !v);
            }}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isEn ? 'Deck Options' : '牌组设置'}
          </Button>

          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="fsrs-new-custom-card-btn"
            onClick={handleOpenCreatePersonalCard}
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isEn ? 'New Card' : '新建闪卡'}
          </Button>
        </div>
      </div>

      {/* Unified Deck Settings Dialog (hosts Study Rhythm Presets + Schedule/Exam + Auto Rules + Custom Formula) */}
      <DeckSettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        initialTab={settingsTab}
        isEn={isEn}
        showExamControls={showAcademicExamChrome}
        deckSettings={deckSettings}
        onSaveDeckSettings={(next) => saveCourseFsrsDeckSettings(next)}
        examDateTime={examDate}
        onSaveExamDateTime={(next) => saveCourseExamDateTime(next)}
        automationRules={srsAutomationRules}
        onSaveAutomationRules={(next) => saveCourseSrsAutomationRules(next)}
        suspendedCount={suspendedCards.length}
        onResumeAllSuspended={() => {
          for (const card of suspendedCards) {
            void updateFsrsCardMeta(card.id, { suspended: false, paused: false });
          }
          setClockTick(Date.now());
          showToast(isEn ? 'Resumed all suspended cards' : '已恢复全部暂停闪卡');
        }}
        rhythmPresetsNode={
          <section
            data-testid="fsrs-deck-settings-panel"
            className="rounded-xl border border-border bg-surface-subtle/40 p-3 space-y-2.5"
          >
            <div
              data-testid="fsrs-rhythm-presets"
              className="flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-muted-foreground mr-1">
                  {isEn ? 'Quick Study Rhythm:' : '复习节奏预设：'}
                </span>
                {(
                  [
                    {
                      id: 'daily' as const,
                      zh: '日常巩固',
                      en: 'Daily Steady',
                      apply: () => {
                        updateDeckSettingsPatch({
                          schedulingMode: 'fsrs',
                          requestRetention: 0.9,
                          dailyNewLimit: 20,
                          buryRelatedClozeSiblings: true,
                        });
                        setPullBoosted(true);
                        setScope('due');
                      },
                    },
                    {
                      id: 'sprint' as const,
                      zh: '考前冲刺',
                      en: 'Exam Sprint',
                      apply: () => {
                        updateDeckSettingsPatch({
                          schedulingMode: showAcademicExamChrome ? 'cram' : 'fsrs',
                          requestRetention: 0.94,
                          dailyNewLimit: 40,
                          buryRelatedClozeSiblings: true,
                        });
                        setPullBoosted(true);
                        setScope(showAcademicExamChrome ? 'sprint' : 'due');
                      },
                    },
                    {
                      id: 'mistakes' as const,
                      zh: '错题攻坚',
                      en: 'Mistake Focus',
                      apply: () => {
                        setLocalCramQueueIds(null);
                        setCramCriteria({ wrongItemsOnly: true, rescheduleLongTerm: false });
                        setScope('cram');
                      },
                    },
                    {
                      id: 'light' as const,
                      zh: '轻装速览',
                      en: 'Light Review',
                      apply: () => {
                        updateDeckSettingsPatch({
                          schedulingMode: 'long_term',
                          requestRetention: 0.85,
                          dailyNewLimit: 10,
                          buryRelatedClozeSiblings: true,
                        });
                        setScope('due');
                      },
                    },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`fsrs-preset-${preset.id}`}
                    onClick={() => {
                      preset.apply();
                      setActiveRhythmPreset(preset.id);
                      setFlipped(false);
                    }}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                      activeRhythmPreset === preset.id
                        ? 'border-primary bg-primary-soft/65 text-primary'
                        : 'border-border bg-surface text-foreground hover:border-primary/40',
                    )}
                  >
                    {isEn ? preset.en : preset.zh}
                  </button>
                ))}
              </div>
              <FilterCheckbox
                data-testid="fsrs-pull-boosted-toggle"
                checked={pullBoosted}
                onChange={(checked) => {
                  setPullBoosted(checked);
                  setFlipped(false);
                }}
                size="xs"
                tone="primary"
                icon={<Zap className="h-3 w-3 text-sem-warn" strokeWidth={1.75} />}
                label={isEn ? 'Pull boosted (72h)' : '提前拉取高优卡 (72h)'}
                count={boostedUpcomingCount > 0 ? boostedUpcomingCount : undefined}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
              <span>
                {isEn
                  ? `Studied today: ${newStudiedToday} new · Switching rhythm never harms long-term memory.`
                  : `今日已学新卡 ${newStudiedToday} 张 · 随时切换节奏，绝不损伤已有长期记忆曲线。`}
              </span>
              {showAcademicExamChrome && daysUntilExam !== null && daysUntilExam >= 0 && (
                <span className="font-mono text-primary">
                  {isEn ? `${remainingExamLabel || `${daysUntilExam}d`} left` : `距开考 ${remainingExamLabel || `${daysUntilExam} 天`}`}
                </span>
              )}
            </div>
          </section>
        }
      />

      {/* Pre-Exam Awareness Banners & Clickable Cram Pill (v4.5 T8.2) */}
      {showAcademicExamChrome && (
        <>
          {examHorizonPhase === 'expired' &&
            examDate &&
            expiredBannerDismissedFor !== examDate && (
              <div
                data-testid="flashcard-exam-expired-banner"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sem-warn/40 bg-sem-warn-soft/35 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2 text-foreground">
                  <Clock className="h-4 w-4 shrink-0 text-sem-warn" strokeWidth={1.75} />
                  <span>
                    {isEn
                      ? 'The previous exam date has passed — returned to normal spaced review.'
                      : '上次设置的考试时间已过，已恢复常规复习节奏'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setSettingsTab('schedule');
                      setSettingsOpen(true);
                    }}
                  >
                    {isEn ? 'Update' : '更新'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      void saveCourseExamDateTime('');
                      setExpiredBannerDismissedFor(examDate);
                    }}
                  >
                    {isEn ? 'Clear' : '清除'}
                  </Button>
                  <button
                    type="button"
                    onClick={() => setExpiredBannerDismissedFor(examDate)}
                    aria-label={isEn ? 'Dismiss notice' : '关闭提示'}
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            )}

          {isLast30mReadonly && (
            <div
              data-testid="flashcard-last30m-readonly-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sem-core/40 bg-sem-core-soft/30 px-3.5 py-2.5 text-xs"
            >
              <div className="flex items-center gap-2 text-sem-core font-medium">
                <Zap className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span>
                  {isEn
                    ? `Last 30 min quick glance (${remainingExamLabel || '<30m left'}) — read-only weak-first order; long-term memory intervals are untouched.`
                    : `临考最后 30 分钟速览保护中（${remainingExamLabel || '距开考不足 30 分钟'}）— 按薄弱度优先排序，不改写长期记忆间隔`}
                </span>
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  setSettingsTab('schedule');
                  setSettingsOpen(true);
                }}
              >
                {isEn ? 'Adjust Exam Time' : '调整考试时间'}
              </Button>
            </div>
          )}

          {!isLast30mReadonly && isExamCramActive && remainingExamLabel && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="flashcard-exam-cram-pill"
                onClick={() => {
                  setSettingsTab('schedule');
                  setSettingsOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-sem-warn/45 bg-sem-warn-soft/45 px-3 py-1 text-[11.5px] font-medium text-sem-warn hover:bg-sem-warn-soft/70 transition-colors cursor-pointer"
              >
                <Zap className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>
                  {isEn
                    ? `Pre-exam accelerated review (${remainingExamLabel}) — tap for schedule`
                    : `考前加密复习中（${remainingExamLabel}）· 点击查看节奏说明`}
                </span>
              </button>
            </div>
          )}
        </>
      )}

      {/* Automation Rule 3.5s Undoable Feedback Pill (v4.5 T8.3) */}
      {automationToast && (
        <div
          data-testid="flashcard-automation-toast"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary-soft/40 px-3.5 py-2 text-xs text-foreground shadow-xs"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Zap className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
            <span>
              {isEn ? 'Auto-action: ' : '自动标注：'}
              {automationToast.labels.join(' · ')}
            </span>
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="flashcard-automation-undo-btn"
              onClick={() => void handleUndoAutomationEntry(automationToast.undoEntry)}
            >
              <Undo2 className="h-3 w-3" strokeWidth={1.75} />
              {isEn ? 'Undo this tag' : '撤销此标注'}
            </Button>
            <button
              type="button"
              onClick={() => setAutomationToast(null)}
              aria-label={isEn ? 'Close' : '关闭'}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      {/* Scoped Collection / Remediation Banner (preserved cleanly when navigated from Collections / ConceptFilterBar) */}
      {scopedConceptSet && (
        <section
          data-testid="flashcard-scope-banner"
          className="rounded-xl border border-primary/35 bg-primary-soft/35 px-4 py-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-primary">
              <Bookmark className="h-4 w-4 shrink-0 fill-current" strokeWidth={1.75} />
              <span>
                {isEn ? (
                  <>
                    Focused deck mode: <strong>{scopedLabel || 'Custom Concept Set'}</strong> (
                    <span className="font-mono tabular-nums">{scopedConceptSet.size}</span>{' '}
                    concepts ·{' '}
                    <span className="font-mono tabular-nums">{unitScopedCards.length}</span> cards)
                  </>
                ) : (
                  <>
                    当前处于专项记忆卡模式：<strong>{scopedLabel || '自定义知识点集合'}</strong>
                    （涉及 <span className="font-mono tabular-nums">{scopedConceptSet.size}</span>{' '}
                    个知识点 ·{' '}
                    <span className="font-mono tabular-nums">{unitScopedCards.length}</span> 张卡）
                  </>
                )}
              </span>
            </div>
            <Button
              size="xs"
              variant="outline"
              data-testid="flashcard-restore-full-btn"
              onClick={() => {
                setFlipped(false);
                navigate({ view: 'flashcards' });
              }}
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              {isCourseKb
                ? isEn
                  ? 'Restore Full Course'
                  : '恢复全课复习'
                : isEn
                  ? 'Restore All Sections'
                  : '恢复全部单元'}
            </Button>
          </div>
        </section>
      )}

      {/* In-Flow Dual-State Collapsible Filter Bar (C10 Carrier B · V48-3 — React.memo isolated from clockTick & flipped) */}
      <FlashcardInlineFilterPanel
        open={filterBarOpen}
        onOpenChange={setFilterBarOpen}
        isEn={isEn}
        locale={locale}
        showAcademicExamChrome={showAcademicExamChrome}
        isScopedConceptMode={Boolean(scopedConceptSet)}
        scope={scope}
        onScopeChange={handleScopeChange}
        dueCount={dualTrack.queue.length}
        allCount={unitScopedCards.length}
        cramCount={cramMatchedCards.length}
        queueCount={queue.length}
        matchedCount={unitScopedCards.length}
        examDateTime={examDate}
        daysUntilExam={daysUntilExam}
        remainingExamLabel={remainingExamLabel}
        onSaveExamDateTime={saveCourseExamDateTime}
        onOpenExamScheduleSettings={handleOpenExamScheduleSettings}
        rescheduleLongTerm={Boolean(cramCriteria.rescheduleLongTerm)}
        onToggleRescheduleLongTerm={handleToggleRescheduleLongTerm}
        hasLocalCramPass={localCramQueueIds !== null}
        onResetLocalCramPass={handleResetLocalCramPass}
        unitOptions={unitOptions}
        totalUnitCount={activeCourse.modules.length}
        weakUnitIds={weakUnitIds}
        selectedModuleIds={selectedModuleIds}
        onSelectedModuleIdsChange={handleSelectedModuleIdsChange}
        cardTypeFilter={cardTypeFilter}
        onCardTypeFilterChange={handleCardTypeFilterChange}
        selectedImportanceTiers={selectedImportanceTiers}
        importanceFacetCounts={importanceFacetCounts}
        onToggleImportanceTier={toggleImportanceTier}
        onApplyQuickImportanceTiers={applyQuickImportanceTiers}
        cramCriteria={cramCriteria}
        onToggleFlagColor={handleToggleFlagColor}
        onUpdateSignalCriteria={handleUpdateSignalCriteria}
        availableDeckTags={availableDeckTags}
        hiddenActiveCount={hiddenActiveCount}
        totalActiveCount={totalActiveCount}
        activeFilterChips={activeFilterChips}
        shortcutHint={shortcutBindings['toggle-filter-bar'] ? filterBarKeyLabel : undefined}
        onResetAll={resetAllFilters}
      />

      {/* Suspended & Buried-Today Recovery Strip (All card types supported) */}
      {(suspendedCards.length > 0 || buriedTodayCards.length > 0) && (
        <div
          data-testid="fsrs-paused-cards-strip"
          className="rounded-xl border border-border bg-surface-subtle/50 px-3.5 py-2.5 text-xs space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-medium text-foreground">
              <PauseCircle className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
              <span>
                {isEn
                  ? `${suspendedCards.length} suspended · ${buriedTodayCards.length} buried today`
                  : `已暂停 ${suspendedCards.length} 张 · 今日搁置 ${buriedTodayCards.length} 张`}
              </span>
            </span>
            <div className="flex items-center gap-3">
              {buriedTodayCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    void Promise.all(
                      buriedTodayCards.map((c) =>
                        updateFsrsCardMeta(c.id, { buriedUntilDate: undefined }),
                      ),
                    ).then(() => {
                      setClockTick(Date.now());
                      showToast(isEn ? 'Unburied today’s cards' : '已解除全部今日搁置卡片');
                    });
                  }}
                  className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                >
                  {isEn ? 'Unbury All' : '取消全部搁置'}
                </button>
              )}
              {suspendedCards.length > 0 && (
                <button
                  type="button"
                  data-testid="fsrs-resume-all-paused-btn"
                  onClick={() => {
                    void Promise.all(
                      suspendedCards.map((c) =>
                        updateFsrsCardMeta(c.id, { suspended: false, paused: false }),
                      ),
                    ).then(() => {
                      setClockTick(Date.now());
                      showToast(isEn ? 'Resumed all suspended cards' : '已恢复全部暂停闪卡');
                    });
                  }}
                  className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
                >
                  {isEn ? 'Resume All Suspended' : '恢复全部暂停'}
                </button>
              )}
            </div>
          </div>
          {suspendedCards.length > 0 && (
            <SuspendedCardsPaginatedList
              cards={suspendedCards}
              isEn={isEn}
              onResume={(card) => {
                void updateFsrsCardMeta(card.id, { suspended: false, paused: false }).then(() =>
                  setClockTick(Date.now()),
                );
                showToast(isEn ? `Resumed "${card.title}"` : `已恢复「${card.title}」`);
              }}
            />
          )}
        </div>
      )}

      {/* Session Progress Bar */}
      <div className="mx-auto w-full max-w-[900px] space-y-1.5">
        <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
          <span>
            {isEn
              ? `Reviewed ${sessionDoneCount} this session`
              : `本轮已完成 ${sessionDoneCount} 张`}
            {scope === 'due' && dualTrack.frontIsLearnAhead && (
              <span className="ml-2 text-sem-warn font-medium">
                {isEn
                  ? `· Learn Ahead (${deckSettings.learnAheadMinutes}m buffer)`
                  : `· 提前巩固（Learn Ahead ${deckSettings.learnAheadMinutes}m 缓冲）`}
              </span>
            )}
          </span>
          <span>
            {isEn
              ? `${queue.length} remaining in queue`
              : `当前队列剩余 ${queue.length} 张`}
          </span>
        </div>
        <Progress value={pct} />
      </div>

      {/* Active Flashcard OR Waiting Reflow / Completion State */}
      {!currentCard ? (
        <div className="rounded-2xl border border-border bg-surface p-10 text-center space-y-3">
          {scope === 'due' && waitingWakeupMin !== null ? (
            <>
              <Clock className="mx-auto h-10 w-10 text-sem-warn" strokeWidth={1.75} />
              <h2 className="text-lg font-semibold">
                {isEn
                  ? `Next short-term card returns in ~${waitingWakeupMin} min`
                  : `下一张当日巩固卡将在约 ${waitingWakeupMin} 分钟后自动回流`}
              </h2>
              <p className="text-sm text-muted-foreground">
                {isEn
                  ? 'Stay on this page or come back later — the timer will automatically bring learning cards back when due.'
                  : '单定时器已挂载，切回标签页时自动唤醒回流；也可以调大 Learn Ahead 缓冲或提前浏览全部卡片。'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  variant="soft"
                  onClick={() => {
                    updateDeckSettingsPatch({
                      learnAheadMinutes: Math.min(60, Math.max(deckSettings.learnAheadMinutes + 15, waitingWakeupMin + 1)),
                    });
                    setClockTick(Date.now());
                  }}
                >
                  {isEn ? 'Pull Learning Card Now' : '立即提前拉取巩固卡'}
                </Button>
                <Button variant="outline" onClick={() => setScope('all')}>
                  {isEn ? 'Preview All in Scope' : '预览本范围全部卡片'}
                </Button>
              </div>
            </>
          ) : unitScopedCards.length === 0 && activeFilterCount > 0 ? (
            <>
              <Filter className="mx-auto h-10 w-10 text-muted-foreground" strokeWidth={1.75} />
              <h2 className="text-lg font-semibold">
                {isEn ? 'No cards match current filters' : '当前筛选条件下暂无匹配卡片'}
              </h2>
              <p className="text-sm text-muted-foreground">
                {isEn
                  ? 'Try relaxing one of the active filter criteria or reset all filters to return to your review queue.'
                  : '可以放宽部分筛选条件（如重要度、单元或学习信号），或一键重置恢复默认复习队列。'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button variant="soft" data-testid="flashcard-empty-reset-btn" onClick={resetAllFilters}>
                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Reset All Filters' : '重置全部筛选'}
                </Button>
                <Button variant="outline" onClick={() => setFilterBarOpen(true)}>
                  {isEn ? 'Adjust Filters' : '调整筛选条件'}
                </Button>
              </div>
            </>
          ) : (
            <>
              <CheckCircle2 className="mx-auto h-10 w-10 text-sem-ok" strokeWidth={1.75} />
              <h2 className="text-lg font-semibold">
                {sessionDoneCount > 0 ? t('flashcards.sessionComplete') : t('flashcards.emptyQueue')}
              </h2>
              <p className="text-sm text-muted-foreground">
                {scope === 'cram'
                  ? isEn
                    ? 'You finished this high-frequency pass. Adjust filters or reset the cram queue to drill again.'
                    : '本轮高频强化已完成！你可以调整筛选条件或点击「重刷本组」继续练习。'
                  : scope === 'due' && unitScopedCards.length > 0 && activeFilterCount > 0
                    ? isEn
                      ? `${unitScopedCards.length} card(s) match your active filters, with 0 due today. Switch to All Cards or High-Frequency Focus to practice ahead.`
                      : `当前筛选共命中 ${unitScopedCards.length} 张卡片，但今日暂无到期。可切换到「全部卡片」或「高频薄弱加练」提前练习。`
                    : sessionDoneCount > 0
                      ? isEn
                        ? `You completed ${sessionDoneCount} card(s) this session. All due cards in scope are scheduled on your memory curve.`
                        : `本轮已完成 ${sessionDoneCount} 张卡片复习！当前范围到期卡片均已排入长期记忆曲线。`
                      : isEn
                        ? 'All due cards in the selected scope are scheduled. Switch queue mode in Filter to study ahead.'
                        : '当前选定范围内的到期卡片均已排入后续计划。可在「筛选」中切换模式继续加练。'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {scope === 'cram' && cramMatchedCards.length > 0 && (
                  <Button variant="soft" onClick={() => setLocalCramQueueIds(null)}>
                    {isEn ? 'Restart High-Frequency Pass' : '重刷本组过滤牌组'}
                  </Button>
                )}
                {scope === 'due' && unitScopedCards.length > 0 && (
                  <>
                    <Button variant="soft" onClick={() => setScope('cram')}>
                      {isEn ? 'Switch to High-Frequency Focus' : '切换高频薄弱加练'}
                    </Button>
                    <Button variant="outline" onClick={() => setScope('all')}>
                      {isEn ? `Study All Matched (${unitScopedCards.length})` : `练习全部命中卡 (${unitScopedCards.length})`}
                    </Button>
                  </>
                )}
                {scopedConceptSet ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setFlipped(false);
                      navigate({ view: 'flashcards' });
                    }}
                  >
                    {isEn ? 'Restore Full Course' : '恢复全课复习'}
                  </Button>
                ) : (
                  activeFilterCount > 0 && (
                    <Button variant="outline" onClick={resetAllFilters}>
                      {isEn ? 'Reset All Filters' : '重置全部筛选'}
                    </Button>
                  )
                )}
              </div>
            </>
          )}
        </div>
      ) : (() => {
        const effectiveFrontHtml =
          currentCard.cardType === 'concept' &&
          linkedConcept &&
          !isPersonalFlashcard(currentCard)
            ? buildConceptCardFrontHtml(linkedConcept, locale)
            : currentCard.frontHtml;
        const parsedStability = (() => {
          try {
            return Number(deserializeCard(currentCard.cardJson)?.stability ?? 0);
          } catch {
            return 0;
          }
        })();
        const isMatureConceptCard =
          currentCard.cardType === 'concept' &&
          (currentCard.reps >= 4 || parsedStability >= 21) &&
          effectiveFrontHtml.includes('data-sk-recall-cues');
        const cuesHidden = isMatureConceptCard && !showMatureCues;
        const resolvedMnemonic =
          currentCard.userMnemonic ||
          (currentCard.conceptId ? getConceptUserMnemonic(currentCard.conceptId) : undefined) ||
          linkedConcept?.memoryAnchor;
        const currentCardAnnotations = currentCard.conceptId
          ? getConceptAnnotations(currentCard.conceptId)
          : [];
        const r5Rule = srsAutomationRules.find((r) => r.id === 'builtin_pass_autocool');
        const cooldownTarget = Math.max(1, r5Rule?.threshold ?? 3);
        const nextCardPreviewTitle = nextCard
          ? nextCard.cardType === 'concept' && nextCard.conceptId && activeCourse.concepts[nextCard.conceptId]
            ? pickText(
                {
                  en: activeCourse.concepts[nextCard.conceptId].concept.titleEn,
                  zh: activeCourse.concepts[nextCard.conceptId].concept.titleZh,
                },
                nextCard.title,
              )
            : nextCard.title
          : null;

        const cardBadgeAndTitleNode = (
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={
                currentCard.cardType === 'question'
                  ? 'core'
                  : currentCard.cardType === 'cloze' || isPersonalFlashcard(currentCard)
                    ? 'primary'
                    : 'ok'
              }
            >
              {getCardBadgeLabel(currentCard, locale)}
            </Badge>
            {currentCardModLabel && <Badge variant="neutral">{currentCardModLabel}</Badge>}
            {currentCard.conceptId &&
              (() => {
                const impRec = courseImportanceMap.get(currentCard.conceptId);
                if (!impRec) return null;
                const impMeta = IMPORTANCE_TIER_META[impRec.tier];
                return (
                  <span
                    data-testid="flashcard-importance-badge"
                    title={formatImportanceEvidenceTooltip(impRec, locale)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-tight tabular-nums whitespace-nowrap',
                      impMeta.pillClass,
                    )}
                  >
                    <span>{impRec.tier}</span>
                    <span aria-hidden="true" className="opacity-60">
                      ·
                    </span>
                    <span>{impRec.score}</span>
                  </span>
                );
              })()}
            {(currentCard.priorityBoost ?? 0) > 0 &&
              (() => {
                const reasonLabel =
                  currentCard.boostReasons?.[0] ||
                  (isEn ? 'Recently missed or weak' : '近期模考答错');
                const remainingPasses = Math.max(
                  1,
                  cooldownTarget - (currentCard.consecutivePassCount ?? 0),
                );
                return (
                  <span
                    data-testid="fsrs-priority-boost-pill"
                    className="inline-flex items-center gap-1 rounded-full border border-sem-warn/45 bg-sem-warn-soft/55 px-2.5 py-0.5 text-[11px] font-medium text-sem-warn tabular-nums"
                  >
                    <Zap className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                    <span>
                      {isEn
                        ? `${reasonLabel} · ${remainingPasses} more consecutive passes to cool down`
                        : `${reasonLabel} · 再连续答对 ${remainingPasses} 次解除加练`}
                    </span>
                  </span>
                );
              })()}
            <span className="text-xs font-medium text-muted-foreground">{currentCardTitle}</span>
          </div>
        );

        const cardInlineEditorsNode = (
          <>
            {isCurrentLeech && (
              <div
                data-testid="fsrs-leech-banner"
                className="flex flex-wrap items-center justify-between gap-2 border-b border-sem-core/30 bg-sem-core-soft/30 px-4 py-2 text-xs"
              >
                <div className="inline-flex items-center gap-1.5 text-sem-core font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span>
                    {isEn
                      ? `Leech Card (${currentCard.lapses} lapses) — Repeated forgetting detected.`
                      : `高频遗忘提醒（累计遗忘 ${currentCard.lapses} 次）— 建议拆解记忆负担或用直觉类比攻克`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="fsrs-leech-ai-btn"
                    onClick={() => {
                      openAiTutor({
                        conceptId: currentCard.conceptId || undefined,
                        promptPreset: isEn
                          ? `I keep forgetting this flashcard ("${currentCardTitle}", ${currentCard.lapses} lapses). Give me a concrete everyday analogy, the single decisive discriminator, and a 1-line mnemonic.`
                          : `这张闪卡「${currentCardTitle}」我已反复遗忘 ${currentCard.lapses} 次。请用通俗生活类比帮我重新建立直觉、指出最易混的边界分水岭，并给我一句 15 字以内的速记口诀。`,
                        startNewThread: false,
                      });
                    }}
                  >
                    <Sparkles className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'AI Analogy Breakdown' : '让 AI 用生活类比拆解'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="fsrs-leech-split-btn"
                    onClick={() => void handleSplitLeechCard(currentCard)}
                  >
                    <Scissors className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Split Into 2 Atomic Cards' : '一键拆为 2 张原子卡'}
                  </Button>
                </div>
              </div>
            )}

            {editingTagsCardId === currentCard.id && (
              <div className="flex flex-wrap items-center gap-2 border-b border-border bg-primary-soft/20 px-4 py-2 text-xs">
                <Tag className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                <input
                  type="text"
                  data-testid="fsrs-card-tags-input"
                  value={tagsDraft}
                  onChange={(e) => setTagsDraft(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Comma-separated tags (e.g. exam-must, formula)...'
                      : '输入自定义分组标签，用逗号分隔（如：考前必背, 高频公式）…'
                  }
                  className="h-7 flex-1 min-w-[180px] rounded border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="fsrs-card-tags-save-btn"
                  onClick={() => {
                    const nextTags = Array.from(
                      new Set(
                        tagsDraft
                          .split(/[,，\n]+/)
                          .map((s) => s.trim())
                          .filter(Boolean),
                      ),
                    );
                    void updateFsrsCardMeta(currentCard.id, {
                      deckTags: nextTags.length > 0 ? nextTags : undefined,
                    });
                    setEditingTagsCardId(null);
                    showToast(isEn ? 'Updated deck tags' : '已更新自定义分组标签');
                  }}
                >
                  {isEn ? 'Save' : '保存'}
                </Button>
              </div>
            )}

            {editingMnemonicCardId === currentCard.id && (
              <div className="flex flex-wrap items-center gap-2 border-b border-border bg-primary-soft/20 px-4 py-2 text-xs">
                <Lightbulb className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                <input
                  type="text"
                  data-testid="fsrs-card-mnemonic-input"
                  value={mnemonicDraft}
                  onChange={(e) => setMnemonicDraft(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Write a 1-line personal mnemonic or recall cue...'
                      : '输入一句卡片级个人速记口诀或助记线索…'
                  }
                  className="h-7 flex-1 min-w-[180px] rounded border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    void updateFsrsCardMeta(currentCard.id, {
                      userMnemonic: mnemonicDraft.trim() || undefined,
                    });
                    setEditingMnemonicCardId(null);
                    showToast(isEn ? 'Saved mnemonic cue' : '已保存卡片口诀');
                  }}
                >
                  {isEn ? 'Save' : '保存'}
                </Button>
              </div>
            )}
          </>
        );

        const isCurrentPersonalCard = isPersonalFlashcard(currentCard);
        const currentFlagTooltip = currentCard.flagColor
          ? formatStudyColorTooltip(
              'flag',
              currentCard.flagColor,
              colorLegends,
              locale,
              t('flags.buttonTooltip'),
            )
          : t('flags.buttonTooltip');

        if (viewMode === 'vertical_feed') {
          const feedMoreMenu = feedMoreMenuOpen ? (
            <div
              data-sk-popover="true"
              className="flex flex-wrap items-center gap-1.5 border-b border-border bg-surface-subtle/65 px-4 py-2 text-xs"
            >
              {/* Shared 5-color flag picker trigger (wires user custom color legend tooltip & inline label) */}
              <Button
                ref={feedFlagButtonRef}
                type="button"
                size="xs"
                variant="outline"
                data-testid="fsrs-feed-flag-picker-btn"
                title={currentFlagTooltip}
                onClick={() => setFlagMenuOpen((v) => !v)}
              >
                <Flag
                  className={cn(
                    'h-3 w-3',
                    currentCard.flagColor
                      ? cn('fill-current', FLAG_META[currentCard.flagColor].textClass)
                      : 'text-muted-foreground',
                  )}
                  strokeWidth={1.75}
                />
                <span>
                  {currentCard.flagColor
                    ? formatStudyColorTooltip('flag', currentCard.flagColor, colorLegends, locale)
                    : isEn
                      ? 'Flag'
                      : '5 色标旗'}
                </span>
              </Button>

              {currentCard.conceptId && activeCourse.concepts[currentCard.conceptId] && (
                <div className="inline-flex items-center gap-0.5 rounded-md border border-border bg-surface px-1 py-0.5">
                  {MASTERY_LEVELS.map((lv) => (
                    <button
                      key={lv.level}
                      type="button"
                      onClick={() => void setConceptMastery(currentCard.conceptId, lv.status)}
                      className={cn(
                        'inline-flex h-5 w-5 items-center justify-center rounded text-[10.5px] font-mono cursor-pointer',
                        linkedMasteryLevel === lv.level
                          ? 'bg-primary text-primary-foreground font-semibold'
                          : 'text-muted-foreground hover:bg-surface-subtle',
                      )}
                    >
                      {lv.level}
                    </button>
                  ))}
                </div>
              )}

              {/* Folded low-frequency actions accessible inside More on <=780px short viewports */}
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="feed-more-mnemonic-btn"
                className="[@media(min-height:781px)]:hidden"
                onClick={() => {
                  setMnemonicDraft(currentCard.userMnemonic ?? '');
                  setEditingMnemonicCardId((prev) =>
                    prev === currentCard.id ? null : currentCard.id,
                  );
                  setEditingTagsCardId(null);
                  setFeedMoreMenuOpen(false);
                }}
              >
                <Lightbulb className="h-3 w-3" strokeWidth={1.75} />
                {isEn ? 'Mnemonic' : '口诀'}
              </Button>

              {currentCard.conceptId && activeCourse.concepts[currentCard.conceptId] && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="feed-more-origin-btn"
                  className="[@media(min-height:781px)]:hidden"
                  onClick={() => {
                    openConceptDrawer(currentCard.conceptId);
                    setFeedMoreMenuOpen(false);
                  }}
                >
                  <BookOpen className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Source Card' : '原卡'}
                </Button>
              )}

              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  setTagsDraft((currentCard.deckTags ?? []).join(', '));
                  setEditingTagsCardId((prev) => (prev === currentCard.id ? null : currentCard.id));
                  setEditingMnemonicCardId(null);
                }}
              >
                <Tag className="h-3 w-3" strokeWidth={1.75} />
                {isEn ? 'Tags' : '标签'}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  void updateFsrsCardMeta(currentCard.id, { buriedUntilDate: todayYmd }).then(() =>
                    setClockTick(Date.now()),
                  );
                  setFlipped(false);
                  setFeedMoreMenuOpen(false);
                  showToast(isEn ? 'Buried card until tomorrow' : '已搁置至明日再出现');
                }}
              >
                <EyeOff className="h-3 w-3" strokeWidth={1.75} />
                {isEn ? 'Skip Today' : '今天先跳过'}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  void updateFsrsCardMeta(currentCard.id, {
                    suspended: true,
                    paused: true,
                  }).then(() => setClockTick(Date.now()));
                  setFlipped(false);
                  setFeedMoreMenuOpen(false);
                  showToast(isEn ? 'Suspended card' : '已暂停此闪卡');
                }}
              >
                <PauseCircle className="h-3 w-3" strokeWidth={1.75} />
                {isEn ? 'Suspend' : '暂停'}
              </Button>
              {isCurrentPersonalCard && (
                <>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="feed-more-edit-personal-card"
                    onClick={() => {
                      handleOpenEditPersonalCard(currentCard);
                      setFeedMoreMenuOpen(false);
                    }}
                  >
                    <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Edit Personal Card' : '编辑此个人闪卡'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="feed-more-delete-personal-card"
                    onClick={() => void handleDeletePersonalCard(currentCard)}
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Delete' : '删除'}
                  </Button>
                </>
              )}
              <button
                type="button"
                onClick={() => setFeedMoreMenuOpen(false)}
                className="ml-auto inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          ) : null;

          return (
            <div className="relative">
              <div
                ref={feedFlagAnchorRef}
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-3 h-0 w-0"
              />
              <VerticalFeedStage
                card={currentCard}
                nextCardPreviewTitle={nextCardPreviewTitle}
                linkedConcept={linkedConcept ?? null}
                cardHeaderNode={cardBadgeAndTitleNode}
                frontHtml={effectiveFrontHtml}
                backHtml={currentCard.backHtml}
                flipped={flipped}
                isEn={isEn}
                gradePreviews={gradePreviews}
                resolvedMnemonic={resolvedMnemonic}
                annotations={currentCardAnnotations}
                undoAvailableCount={swipeUndoAvailableCount}
                showFirstTimeBanner={!flashcardUiPrefs.feedGuideSeen}
                onDismissFirstTimeBanner={() =>
                  void saveFlashcardUiPrefs({ ...flashcardUiPrefs, feedGuideSeen: true })
                }
                onFlipToBack={() => setFlipped(true)}
                onFlipToFront={() => setFlipped(false)}
                onRate={(grade) => void handleRate(grade)}
                onUndoSwipe={() => void handleSwipeUndo()}
                onToggleFlag={() => {
                  const nextColor: FlagColor | null = currentCard.flagColor
                    ? null
                    : (lastFlashcardFlagRef.current ?? lastUsedFlagColor ?? 'red');
                  applyCurrentCardFlag(nextColor);
                }}
                onToggleStar={() => {
                  const nextStarred = !currentCard.starred;
                  void updateFsrsCardMeta(currentCard.id, { starred: nextStarred });
                }}
                onOpenAnnotations={() => {
                  if (currentCard.conceptId) {
                    openConceptAnnotationsDrawer(currentCard.conceptId);
                  } else {
                    showToast(
                      isEn
                        ? 'Personal custom card without linked concept'
                        : '此个人闪卡暂未关联知识卡批注',
                    );
                  }
                }}
                onEditMnemonic={() => {
                  setMnemonicDraft(currentCard.userMnemonic ?? '');
                  setEditingMnemonicCardId((prev) =>
                    prev === currentCard.id ? null : currentCard.id,
                  );
                  setEditingTagsCardId(null);
                }}
                onOpenOriginCard={
                  currentCard.conceptId && activeCourse.concepts[currentCard.conceptId]
                    ? () => openConceptDrawer(currentCard.conceptId)
                    : undefined
                }
                onEditPersonalCard={
                  isCurrentPersonalCard
                    ? () => handleOpenEditPersonalCard(currentCard)
                    : undefined
                }
                onOpenMoreActions={() => setFeedMoreMenuOpen((v) => !v)}
                onOpenDeckSettings={() => {
                  setSettingsTab('schedule');
                  setSettingsOpen(true);
                }}
                moreMenuNode={feedMoreMenu}
                extraOverlayNode={cardInlineEditorsNode}
                guideOpen={guideOpen}
                onGuideOpenChange={setGuideOpen}
                externalBodyScrollRef={feedBodyScrollRef}
              />
            </div>
          );
        }

        // Mode A: Classic Horizontal Card Stage (reusing shared FlashcardCardFace, matching 820px hero width)
        return (
        <div
          data-testid="standard-flashcard-stage"
          className="mx-auto w-full max-w-[820px] rounded-2xl border border-border bg-surface overflow-hidden"
        >
          {/* Leech Banner + Inline Tag/Mnemonic Editors */}
          {cardInlineEditorsNode}

          {/* Top Governance Bar (All Card Types: Flags, Star, Bidirectional Mastery 1–5, Bury, Suspend, Mnemonic) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/50 px-5 py-3">
            {cardBadgeAndTitleNode}

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Bidirectional 1-5 Concept Mastery Sync */}
              {currentCard.conceptId && activeCourse.concepts[currentCard.conceptId] && (
                <div
                  data-testid="fsrs-mastery-sync-bar"
                  className="inline-flex items-center gap-0.5 rounded-md border border-border bg-surface px-1 py-0.5"
                  title={isEn ? 'Sync linked concept mastery (1–5)' : '双向同步关联知识点掌握度 (1–5)'}
                >
                  {MASTERY_LEVELS.map((lv) => {
                    const active = linkedMasteryLevel === lv.level;
                    return (
                      <button
                        key={lv.level}
                        type="button"
                        onClick={() => void setConceptMastery(currentCard.conceptId, lv.status)}
                        className={cn(
                          'inline-flex h-5 w-5 items-center justify-center rounded text-[10.5px] font-mono transition-colors cursor-pointer',
                          active
                            ? 'bg-primary text-primary-foreground font-semibold'
                            : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                        )}
                      >
                        {lv.level}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Star / Favorite Toggle (All cards) */}
              <button
                type="button"
                data-testid="fsrs-card-star-btn"
                title={isEn ? 'Star / Favorite card' : '收藏星标'}
                onClick={() => {
                  const next = !currentCard.starred;
                  void updateFsrsCardMeta(currentCard.id, { starred: next });
                }}
                className={cn(
                  'inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface transition-colors cursor-pointer',
                  currentCard.starred
                    ? 'text-sem-warn border-sem-warn/50 bg-sem-warn-soft/35'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Star
                  className={cn('h-3.5 w-3.5', currentCard.starred && 'fill-current')}
                  strokeWidth={1.75}
                />
              </button>

              {/* Shared 5-Color Flag Picker Trigger (wires user custom color legend tooltip; Shift+F / 6–0 / F) */}
              <button
                ref={flagButtonRef}
                type="button"
                data-testid="fsrs-card-flag-btn"
                aria-haspopup="menu"
                aria-expanded={flagMenuOpen}
                title={currentFlagTooltip}
                onClick={() => setFlagMenuOpen((v) => !v)}
                className={cn(
                  'inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  currentCard.flagColor
                    ? FLAG_META[currentCard.flagColor].textClass
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Flag
                  className={cn('h-3.5 w-3.5', currentCard.flagColor && 'fill-current')}
                  strokeWidth={1.75}
                />
              </button>

              {/* Card-level Custom Deck Tags Toggle */}
              <button
                type="button"
                data-testid="fsrs-card-tags-btn"
                title={isEn ? 'Edit custom deck tags' : '编辑自定义分组标签'}
                onClick={() => {
                  setTagsDraft((currentCard.deckTags ?? []).join(', '));
                  setEditingTagsCardId((prev) =>
                    prev === currentCard.id ? null : currentCard.id,
                  );
                  setEditingMnemonicCardId(null);
                }}
                className={cn(
                  'inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface transition-colors cursor-pointer',
                  (currentCard.deckTags?.length ?? 0) > 0
                    ? 'text-primary border-primary/40 bg-primary-soft/30'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Tag className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>

              {/* Card-level Mnemonic Toggle */}
              <button
                type="button"
                data-testid="fsrs-card-mnemonic-btn"
                title={isEn ? 'Edit personal mnemonic cue' : '添加/编辑个人速记口诀'}
                onClick={() => {
                  setMnemonicDraft(currentCard.userMnemonic ?? '');
                  setEditingMnemonicCardId((prev) =>
                    prev === currentCard.id ? null : currentCard.id,
                  );
                }}
                className={cn(
                  'inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface transition-colors cursor-pointer',
                  currentCard.userMnemonic
                    ? 'text-primary border-primary/40 bg-primary-soft/30'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Lightbulb className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>

              {/* Annotations Quick Access (with Front Spoiler Guard) */}
              {currentCard.conceptId && (
                <button
                  type="button"
                  data-testid="fsrs-card-annotations-btn"
                  title={
                    isEn
                      ? `Open concept annotations (${currentCardAnnotations.length})`
                      : `打开知识点批注与笔记（${currentCardAnnotations.length}）`
                  }
                  onClick={() => {
                    if (!flipped && currentCardAnnotations.length > 0 && !showFrontAnnotations) {
                      setShowFrontAnnotations(true);
                      return;
                    }
                    openConceptAnnotationsDrawer(currentCard.conceptId);
                  }}
                  className={cn(
                    'inline-flex h-6 items-center gap-1 rounded border border-border bg-surface px-1.5 text-[10.5px] font-mono transition-colors cursor-pointer',
                    currentCardAnnotations.length > 0
                      ? 'text-primary border-primary/35 bg-primary-soft/25'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <MessageSquare className="h-3 w-3" strokeWidth={1.75} />
                  {currentCardAnnotations.length > 0 && <span>{currentCardAnnotations.length}</span>}
                </button>
              )}

              {/* Bury Today (All cards) */}
              <button
                type="button"
                data-testid="fsrs-card-bury-btn"
                title={isEn ? 'Skip until tomorrow' : '今天先跳过（明日再出现）'}
                onClick={() => {
                  void updateFsrsCardMeta(currentCard.id, { buriedUntilDate: todayYmd }).then(() =>
                    setClockTick(Date.now()),
                  );
                  setFlipped(false);
                  showToast(isEn ? 'Buried card until tomorrow' : '已搁置至明日再出现');
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>

              {/* Permanent Suspend (All cards) */}
              <button
                type="button"
                data-testid="fsrs-card-suspend-btn"
                title={isEn ? 'Suspend card permanently' : '永久暂停此闪卡'}
                onClick={() => {
                  void updateFsrsCardMeta(currentCard.id, {
                    suspended: true,
                    paused: true,
                  }).then(() => setClockTick(Date.now()));
                  setFlipped(false);
                  showToast(isEn ? 'Suspended card (recoverable above)' : '已暂停此闪卡（可在上方恢复）');
                }}
                className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <PauseCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>

              {isCurrentPersonalCard && (
                <>
                  <button
                    type="button"
                    data-testid="fsrs-edit-custom-card-btn"
                    title={isEn ? 'Edit personal flashcard' : '编辑此个人闪卡'}
                    onClick={() => handleOpenEditPersonalCard(currentCard)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    data-testid="fsrs-delete-custom-card-btn"
                    title={isEn ? 'Delete personal flashcard' : '删除此个人闪卡'}
                    onClick={() => void handleDeletePersonalCard(currentCard)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:text-sem-core cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </>
              )}

              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {isEn ? `${currentCard.reps}×` : `${currentCard.reps}次`}
              </span>

              {currentCard.conceptId && activeCourse.concepts[currentCard.conceptId] && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => openConceptDrawer(currentCard.conceptId)}
                >
                  <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Concept' : '原知识卡'}
                </Button>
              )}
            </div>
          </div>

          {/* Front Anti-Spoiler Annotation Confirmation Strip */}
          {!flipped && showFrontAnnotations && currentCard.conceptId && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sem-warn/30 bg-sem-warn-soft/25 px-5 py-2 text-xs">
              <span className="text-muted-foreground">
                {isEn
                  ? 'Annotations may reveal the answer before you recall. Open anyway?'
                  : '当前在提问面，直接查看批注可能提前剧透答案。确定打开批注抽屉吗？'}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setShowFrontAnnotations(false);
                    openConceptAnnotationsDrawer(currentCard.conceptId);
                  }}
                >
                  {isEn ? 'Open Annotations' : '继续查看批注'}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setShowFrontAnnotations(false)}
                >
                  {t('common.cancel')}
                </Button>
              </div>
            </div>
          )}

          {/* Shared Front/Back Card Content Face (Mode A & Mode B share identical rendering) */}
          <div className={cn('p-6 sm:p-8 min-h-[200px] space-y-3', cuesHidden && '[&_[data-sk-recall-cues]]:hidden')}>
            {isMatureConceptCard && !flipped && (
              <div className="flex justify-end">
                <button
                  type="button"
                  data-testid="fsrs-toggle-mature-cues-btn"
                  onClick={() => setShowMatureCues((v) => !v)}
                  className="rounded-md border border-border bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary-soft/40 transition-colors cursor-pointer"
                >
                  {showMatureCues
                    ? isEn
                      ? 'Hide recall hints'
                      : '收起回忆提示'
                    : isEn
                      ? 'Show recall hints'
                      : '显示回忆提示'}
                </button>
              </div>
            )}

            <FlashcardCardFace
              card={currentCard}
              linkedConcept={linkedConcept ?? null}
              frontHtml={effectiveFrontHtml}
              backHtml={currentCard.backHtml}
              flipped={flipped}
              isEn={isEn}
              resolvedMnemonic={resolvedMnemonic}
              annotations={currentCardAnnotations}
              enableTapFrontToFlip
              onFlipToBack={() => setFlipped(true)}
              onOpenAnnotations={
                currentCard.conceptId
                  ? () => openConceptAnnotationsDrawer(currentCard.conceptId)
                  : undefined
              }
            />

            {(currentCard.deckTags?.length ?? 0) > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {currentCard.deckTags!.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle px-2 py-0.5 text-[11px] text-muted-foreground"
                  >
                    <Tag className="h-2.5 w-2.5" strokeWidth={1.75} />
                    <span>{tag}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Classic Bottom Action / Rating Bar */}
          {flipped ? (
            <div className="border-t border-border bg-surface-subtle/35 p-5 sm:p-6">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {gradePreviews.map((g) => {
                  const tone =
                    g.key === 'again'
                      ? 'border-sem-core/40 hover:bg-sem-core-soft text-sem-core'
                      : g.key === 'hard'
                        ? 'border-sem-warn/40 hover:bg-sem-warn-soft text-sem-warn'
                        : g.key === 'good'
                          ? 'border-sem-ok/40 hover:bg-sem-ok-soft text-sem-ok'
                          : 'border-primary/40 hover:bg-primary-soft text-primary';
                  const cramLabel = isReadonlySessionMode
                    ? g.key === 'again'
                      ? isEn
                        ? 'Re-queue soon'
                        : '稍后重出'
                      : g.key === 'hard'
                        ? isEn
                          ? 'End of pass'
                          : '队尾巩固'
                        : isEn
                          ? 'Done this pass'
                          : '本轮通过'
                    : formatLocalizedRelativeDue(g.dueAt, previewNowMs, locale);
                  return (
                    <button
                      key={g.key}
                      type="button"
                      data-testid={`fsrs-rate-${g.key}`}
                      onClick={() => void handleRate(g.key)}
                      className={cn(
                        'flex flex-col items-center justify-center rounded-xl border bg-surface px-3 py-3 transition-colors cursor-pointer',
                        tone,
                      )}
                    >
                      <span className="text-sm font-semibold">
                        {getGradeLabel(g.key, t)}{' '}
                        <kbd className="ml-1 rounded border border-current/25 px-1 font-mono text-[10px]">
                          {g.shortcut}
                        </kbd>
                      </span>
                      <span className="mt-1 text-[11px] text-muted-foreground">{cramLabel}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="border-t border-border bg-surface-subtle/40 px-6 py-4 text-center">
              <Button onClick={() => setFlipped(true)} className="w-full sm:w-auto px-8">
                <RotateCw className="h-4 w-4" strokeWidth={1.75} />
                {shortcutBindings['flashcard-flip']
                  ? isEn
                    ? `Recall mentally, then flip to check (${flipKeyLabel})`
                    : `先在脑中完整复述，然后翻面核对 (${flipKeyLabel})`
                  : isEn
                    ? 'Recall mentally, then flip to check'
                    : '先在脑中完整复述，然后翻面核对'}
              </Button>
            </div>
          )}
        </div>
        );
      })()}

      {/* Classic Mode Guide Modal (Vertical Feed hosts its own guide modal; Classic mode uses this) */}
      {viewMode === 'standard' &&
        guideOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-sk-popover="true"
            data-sk-modal-keys="true"
            className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-black/45 p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setGuideOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              data-testid="flashcard-guide-dialog"
              className="w-full max-w-md rounded-2xl border border-border-strong bg-surface p-5 shadow-2xl space-y-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Info className="h-4 w-4 text-primary" strokeWidth={1.75} />
                  {isEn ? 'Flashcard Controls & Modes' : '闪卡复习模式与操作指引'}
                </span>
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
              <ul className="space-y-2 text-muted-foreground leading-relaxed">
                <li>
                  <strong className="text-foreground">{isEn ? 'Flip & Grade:' : '翻面与评分：'}</strong>{' '}
                  {isEn
                    ? `Click card blank space or press ${flipKeyLabel} / ↓ to show answer; press 1–4 to rate; press ${undoKeyLabel} / ↑ / Ctrl+Z to undo.`
                    : `轻点卡片空白处或按 ${flipKeyLabel} / ↓ 键看答案；按 1–4 精准评分；按 ${undoKeyLabel} / ↑ / Ctrl+Z 一键撤销回退。`}
                </li>
                <li>
                  <strong className="text-foreground">{isEn ? 'Flags, Star & Filter:' : '标旗、收藏与筛选：'}</strong>{' '}
                  {isEn
                    ? `Press 6–0 for 5-color flags, F to quick-toggle flag, Shift+F to open the flag picker, S to star, and ${filterBarKeyLabel} to toggle filters.`
                    : `按 6–0 切 5 色旗标，F 快速开关旗标，Shift+F 展开选色浮层，S 星标收藏，按 ${filterBarKeyLabel} 随时展开多维筛选。`}
                </li>
                <li>
                  <strong className="text-foreground">{isEn ? 'Vertical Feed Mode:' : '刷卡流模式：'}</strong>{' '}
                  {isEn
                    ? 'Switch to "Feed" on top right for TikTok-style single-hand swipe up/down flashcards.'
                    : '在右上角切换「刷卡流」，支持单手上下滑翻面、良好切卡与下滑回看上一张。'}
                </li>
                <li>
                  <strong className="text-foreground">{isEn ? 'Exam Countdown & Rules:' : '考前加密与自动标注：'}</strong>{' '}
                  {isEn
                    ? 'Click "Deck Options" to set exact exam date & time, auto-flagging rules, or custom spacing formula.'
                    : '点击右上角「牌组设置」可设定精确开考时间、连续简单/遗忘自动标注规则与自定义间隔公式。'}
                </li>
              </ul>
              <div className="flex justify-end pt-1">
                <Button type="button" size="xs" onClick={() => setGuideOpen(false)}>
                  {isEn ? 'Got it' : '知道了'}
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Shared Layer-1 5-Color Flag Picker Popover (6–0 / Backspace / LIFO Escape) */}
      {currentCard && (
        <FlagPickerPopover
          open={flagMenuOpen}
          onOpenChange={setFlagMenuOpen}
          anchorRef={
            viewMode === 'vertical_feed'
              ? feedFlagButtonRef.current
                ? feedFlagButtonRef
                : feedFlagAnchorRef
              : flagButtonRef
          }
          currentColor={currentCard.flagColor ?? null}
          onSelect={(nextColor) => {
            applyCurrentCardFlag(nextColor, { emitToast: false });
          }}
          emitMicroToast
        />
      )}
    </div>
  );
}

function SuspendedCardsPaginatedList({
  cards,
  isEn,
  onResume,
}: {
  cards: StoredFsrsCard[];
  isEn: boolean;
  onResume: (card: StoredFsrsCard) => void;
}) {
  const listView = useListView({
    items: cards,
    initialPageSize: 10,
  });

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {listView.pageItems.map((card) => (
          <span
            key={card.id}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground"
          >
            <span className="max-w-[180px] truncate text-foreground">{card.title}</span>
            <button
              type="button"
              data-testid={`fsrs-resume-card-${card.id}`}
              onClick={() => onResume(card)}
              className="font-medium text-primary hover:underline cursor-pointer"
            >
              {isEn ? 'Resume' : '恢复'}
            </button>
          </span>
        ))}
      </div>
      <ListPaginationBar
        totalItems={listView.filteredCount}
        page={listView.page}
        totalPages={listView.totalPages}
        pageSize={listView.pageSize}
        startIndex={listView.startIndex}
        endIndex={listView.endIndex}
        onPageChange={listView.setPage}
        onPageSizeChange={listView.setPageSize}
      />
    </div>
  );
}
