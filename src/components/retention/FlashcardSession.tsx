import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  EyeOff,
  Filter,
  Flag,
  Lightbulb,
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
import { useStudy } from '@/engine/study-context';
import { deserializeCard, type ReviewGradeKey } from '@/engine/fsrs';
import { useListView } from '@/hooks/useListView';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import { SearchableMultiSelect, type MultiSelectOption } from '@/components/ui/searchable-multi-select';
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
  getDaysUntilExam,
  loadCourseExamDate,
  saveCourseExamDate,
} from '@/lib/exam-sprint';
import {
  advanceCramQueueWithoutReschedule,
  buildDualTrackFsrsQueue,
  filterCardsForCramDeck,
  getLocalYmd,
  isCardBuriedToday,
  isCardSuspended,
  loadDailyNewStudiedCount,
  loadFsrsDeckSettings,
  previewDualTrackGrades,
  pushUndoEntry,
  saveFsrsDeckSettings,
  updateDailyNewStudiedCount,
  type FilteredCramCriteria,
  type FsrsDeckSettings,
  type FsrsUndoEntry,
} from '@/lib/fsrs-session';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterCheckbox, LinearSwitch } from '@/components/ui/filter-checkbox';
import { Progress } from '@/components/ui/progress';
import { RichHtml } from '@/components/study/RichHtml';
import { FLAG_COLORS, FLAG_META, type FlagColor } from '@/lib/flags';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { formatUxTerm, useInterfaceMode } from '@/lib/ux-mode';
import { isAcademicCourseKb, shouldShowAcademicExamChrome } from '@/lib/kb-type';
import { isWeakMastery, MASTERY_LEVELS, masteryToScore } from '@/lib/mastery';
import {
  formatShortcutCombo,
  isShortcutBlockedTarget,
  matchesShortcutEvent,
  useShortcutBindings,
} from '@/lib/shortcuts';
import { sortFsrsQueueByUrgency } from '@/lib/weakness-engine';
import { cn } from '@/lib/utils';

type CardTypeFilter = 'all' | 'concept' | 'cloze' | 'question';
type DeckScopeMode = 'due' | 'all' | 'sprint' | 'cram';

const FLASHCARD_SCOPE_KEY = 'scholarkit:flashcards-scope:v1';

interface SavedFlashcardScope {
  selectedModuleIds: string[];
  cardTypeFilter: CardTypeFilter;
  importanceTiers?: ImportanceTier[];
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

function getCardTypeFilterLabel(
  type: CardTypeFilter,
  locale: UiLocale,
  t: (key: string) => string,
): string {
  switch (type) {
    case 'all':
      return t('common.all');
    case 'concept':
      return locale === 'en' ? 'Core Concepts' : '核心概念';
    case 'cloze':
      return locale === 'en' ? 'Cloze Recall' : '挖空回忆';
    case 'question':
      return locale === 'en' ? 'Wrong Items' : '错题回炉';
  }
}

function getCardBadgeLabel(cardType: StoredFsrsCard['cardType'], locale: UiLocale): string {
  if (cardType === 'question') return locale === 'en' ? 'Wrong Item' : '错题回炉';
  if (cardType === 'cloze') return locale === 'en' ? 'Cloze Recall' : '挖空回忆';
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

function loadFlashcardScope(courseId: string, validModuleIds: string[]): SavedFlashcardScope {
  try {
    const raw = localStorage.getItem(FLASHCARD_SCOPE_KEY);
    if (!raw) return { selectedModuleIds: [], cardTypeFilter: 'all' };
    const all = JSON.parse(raw) as Record<string, Partial<SavedFlashcardScope>>;
    const entry = all[courseId];
    if (!entry) return { selectedModuleIds: [], cardTypeFilter: 'all' };
    const validSet = new Set(validModuleIds);
    const selectedModuleIds = Array.isArray(entry.selectedModuleIds)
      ? entry.selectedModuleIds.filter((id) => validSet.has(id))
      : [];
    const cardTypeFilter: CardTypeFilter =
      entry.cardTypeFilter === 'concept' ||
      entry.cardTypeFilter === 'cloze' ||
      entry.cardTypeFilter === 'question'
        ? entry.cardTypeFilter
        : 'all';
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
    updateCustomFsrsCard,
    deleteCustomFsrsCard,
    openConceptDrawer,
    openAiTutor,
    activeCourse,
    getConceptStatus,
    setConceptMastery,
    route,
    navigate,
    showToast,
  } = useStudy();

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
  const [examDate, setExamDate] = useState<string>(() =>
    loadCourseExamDate(activeCourse.meta.id, activeCourse.meta.examDate),
  );

  // Dual-track Anki deck settings + daily new-card tracker + single-timer wakeup clock
  const [deckSettings, setDeckSettings] = useState<FsrsDeckSettings>(() =>
    loadFsrsDeckSettings(activeCourse.meta.id),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [newStudiedToday, setNewStudiedToday] = useState<number>(() =>
    loadDailyNewStudiedCount(activeCourse.meta.id),
  );
  const [clockTick, setClockTick] = useState(() => Date.now());
  const [undoStack, setUndoStack] = useState<FsrsUndoEntry[]>([]);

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

  // Personal custom card create/edit modal
  const [customFormOpen, setCustomFormOpen] = useState(false);
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);
  const [customTitle, setCustomTitle] = useState('');
  const [customFront, setCustomFront] = useState('');
  const [customBack, setCustomBack] = useState('');
  const [cardTypeFilter, setCardTypeFilter] = useState<CardTypeFilter>(
    initialScope.cardTypeFilter,
  );

  const routeInitialScope = route.view === 'flashcards' ? route.initialScope : undefined;
  const routeInitialCramFilter = route.view === 'flashcards' ? route.initialCramFilter : undefined;

  useEffect(() => {
    setDeckSettings(loadFsrsDeckSettings(activeCourse.meta.id));
    setNewStudiedToday(loadDailyNewStudiedCount(activeCourse.meta.id));
    setUndoStack([]);
    setLocalCramQueueIds(null);
  }, [activeCourse.meta.id]);

  useEffect(() => {
    if (routeInitialScope) {
      setScope(
        routeInitialScope === 'sprint' && !showAcademicExamChrome ? 'due' : routeInitialScope,
      );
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

  useEffect(() => {
    const syncExamDate = () =>
      setExamDate(loadCourseExamDate(activeCourse.meta.id, activeCourse.meta.examDate));
    syncExamDate();
    if (typeof window === 'undefined') return;
    window.addEventListener(EXAM_DATE_CHANGE_EVENT, syncExamDate);
    return () => window.removeEventListener(EXAM_DATE_CHANGE_EVENT, syncExamDate);
  }, [activeCourse.meta.id, activeCourse.meta.examDate]);

  const daysUntilExam = useMemo(() => getDaysUntilExam(examDate), [examDate]);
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

  // Base scope by unit, card type & optional external concept set (excluding suspended)
  const unitAndTypeCards = useMemo(() => {
    return fsrsCards.filter((c) => {
      if (isCardSuspended(c)) return false;
      if (cardTypeFilter !== 'all' && c.cardType !== cardTypeFilter) return false;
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

  // Filtered Cram Deck cards
  const cramMatchedCards = useMemo(() => {
    const criteriaWithScope: FilteredCramCriteria = scopedConceptIds
      ? { ...cramCriteria, conceptIds: cramCriteria.conceptIds ?? scopedConceptIds }
      : cramCriteria;
    return filterCardsForCramDeck(unitScopedCards, criteriaWithScope, {
      nowMs: clockTick,
      getConceptStatus,
      wrongConceptIds,
    });
  }, [unitScopedCards, cramCriteria, scopedConceptIds, clockTick, getConceptStatus, wrongConceptIds]);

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

  const queue = useMemo(() => {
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

  const currentCard = queue[0] ?? null;

  useEffect(() => {
    setFlipped(false);
    setShowMatureCues(false);
  }, [currentCard?.id]);

  useEffect(() => {
    cardShownAtRef.current = Date.now();
    setFlagMenuOpen(false);
    setEditingMnemonicCardId(null);
    setEditingTagsCardId(null);
  }, [currentCard?.id]);

  const { gradePreviews, previewNowMs } = useMemo(() => {
    if (!currentCard) return { gradePreviews: [], previewNowMs: Date.now() };
    const now = new Date();
    return {
      gradePreviews: previewDualTrackGrades(currentCard.cardJson, now, deckSettings),
      previewNowMs: now.getTime(),
    };
  }, [currentCard, deckSettings]);

  const updateDeckSettingsPatch = (patch: Partial<FsrsDeckSettings>) => {
    const saved = saveFsrsDeckSettings(activeCourse.meta.id, { ...deckSettings, ...patch });
    setDeckSettings(saved);
  };

  const handleSaveCustomCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const front = customFront.trim();
    const back = customBack.trim();
    if (!front || !back) return;
    const escapeHtml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const title = customTitle.trim() || (isEn ? 'Personal Flashcard' : '个人自定义闪卡');
    const frontHtml = `<p>${escapeHtml(front).replace(/\n/g, '<br/>')}</p>`;
    const backHtml = `<p>${escapeHtml(back).replace(/\n/g, '<br/>')}</p>`;
    if (editingCustomId) {
      await updateCustomFsrsCard(editingCustomId, { title, frontHtml, backHtml });
      showToast(isEn ? 'Updated custom flashcard' : '已更新个人闪卡');
    } else {
      await addCustomFsrsCard({
        moduleId: selectedModuleIds[0],
        title,
        frontHtml,
        backHtml,
      });
      showToast(isEn ? 'Created personal flashcard' : '已新建个人闪卡并加入队列');
    }
    setCustomFormOpen(false);
    setEditingCustomId(null);
    setCustomTitle('');
    setCustomFront('');
    setCustomBack('');
    setClockTick(Date.now());
  };

  const handleRate = async (grade: ReviewGradeKey) => {
    if (!currentCard) return;
    const durationMs = Math.max(0, Math.min(120_000, Date.now() - cardShownAtRef.current));
    setFlipped(false);
    setSessionDoneCount((c) => c + 1);

    // Filtered Cram Deck with `rescheduleLongTerm === false` NEVER mutates underlying ts-fsrs cardJson
    if (scope === 'cram' && !cramCriteria.rescheduleLongTerm) {
      const nextQueue = advanceCramQueueWithoutReschedule(activeCramQueue, grade);
      setLocalCramQueueIds(nextQueue.map((c) => c.id));
      return;
    }

    const undoEntry = await rateFsrsCard(currentCard.id, grade, durationMs, {
      requestRetention: deckSettings.requestRetention,
      learningStepsMinutes: deckSettings.learningStepsMinutes,
      leechThreshold: deckSettings.leechThreshold,
      buryRelatedClozeSiblings: deckSettings.buryRelatedClozeSiblings,
      todayYmd,
    });
    if (undoEntry) {
      setUndoStack((prev) => pushUndoEntry(prev, undoEntry));
      if (undoEntry.wasNewCard) {
        setNewStudiedToday(updateDailyNewStudiedCount(activeCourse.meta.id, 1, todayYmd));
      }
    }
    if (scope === 'cram') {
      setLocalCramQueueIds((prev) =>
        (prev ?? activeCramQueue.map((c) => c.id)).filter((id) => id !== currentCard.id),
      );
    }
    setClockTick(Date.now());
  };

  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0) return;
    const [latest, ...rest] = undoStack;
    const ok = await undoFsrsRating(latest);
    if (ok) {
      setUndoStack(rest);
      setSessionDoneCount((c) => Math.max(0, c - 1));
      if (latest.wasNewCard) {
        setNewStudiedToday(updateDailyNewStudiedCount(activeCourse.meta.id, -1, todayYmd));
      }
      setFlipped(false);
      setClockTick(Date.now());
      showToast(isEn ? 'Undid last rating (restored review state)' : '已撤销上次评分并还原复习状态');
    }
  }, [undoStack, undoFsrsRating, activeCourse.meta.id, todayYmd, isEn, showToast]);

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
        ? 'Split leech card into 2 atomic personal flashcards'
        : '已将该水蛭卡拆分为 2 张原子个人闪卡并加入队列',
    );
    setClockTick(Date.now());
  };

  const { bindings: shortcutBindings } = useShortcutBindings();
  const flipKeyLabel = formatShortcutCombo(shortcutBindings['flashcard-flip']);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isShortcutBlockedTarget(e)) return;
      const target = e.target as HTMLElement | null;
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        target?.closest('[data-testid="context-drawer"], [data-testid="concept-collection-popover"], [data-sk-popover="true"]') ||
        activeEl?.closest('[data-testid="context-drawer"], [data-testid="concept-collection-popover"], [data-sk-popover="true"]')
      ) {
        return;
      }

      // Ctrl+Z / Cmd+Z atomic undo (up to 10 steps)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z') {
        if (undoStack.length > 0) {
          e.preventDefault();
          void handleUndo();
        }
        return;
      }

      if (!currentCard) return;

      if (matchesShortcutEvent(e, shortcutBindings['flashcard-flip'])) {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (flipped && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const map: Record<string, ReviewGradeKey> = {
          '1': 'again',
          '2': 'hard',
          '3': 'good',
          '4': 'easy',
        };
        if (map[e.key]) {
          e.preventDefault();
          void handleRate(map[e.key]);
        }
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
  const cardTypeOptions: readonly CardTypeFilter[] = showAcademicExamChrome
    ? ['all', 'concept', 'cloze', 'question']
    : ['all', 'concept', 'cloze'];

  const toggleImportanceTier = (tier: ImportanceTier) => {
    setLocalCramQueueIds(null);
    setFlipped(false);
    setSelectedImportanceTiers((prev) => {
      const next = prev.includes(tier) ? prev.filter((t) => t !== tier) : [...prev, tier];
      return IMPORTANCE_TIERS.filter((t) => next.includes(t));
    });
  };

  const applyQuickImportanceTiers = (targetTiers: readonly ImportanceTier[]) => {
    setLocalCramQueueIds(null);
    setFlipped(false);
    setSelectedImportanceTiers((prev) =>
      sameImportanceTiers(prev, targetTiers) ? [] : [...targetTiers],
    );
  };

  const resetAllFilters = () => {
    setScope('due');
    setSelectedModuleIds([]);
    setCardTypeFilter('all');
    setSelectedImportanceTiers([]);
    setCramCriteria({ rescheduleLongTerm: false });
    setLocalCramQueueIds(null);
    setFlipped(false);
  };

  const getScopeModeLabel = (mode: DeckScopeMode): string => {
    if (mode === 'due') return isEn ? 'Due Today' : '今日到期';
    if (mode === 'all') return isEn ? 'All Cards' : '全部卡片';
    if (mode === 'sprint') return isEn ? 'Exam Sprint (≤30)' : '考前冲刺 (≤30)';
    return isEn ? 'High-Frequency Focus' : '高频薄弱加练';
  };

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; toneClass?: string; onRemove: () => void }> =
      [];
    if (scope !== 'due') {
      chips.push({
        id: 'scope',
        label: isEn ? `Queue: ${getScopeModeLabel(scope)}` : `模式：${getScopeModeLabel(scope)}`,
        toneClass: 'border-primary/40 bg-primary-soft/45 text-primary',
        onRemove: () => {
          setScope('due');
          setFlipped(false);
        },
      });
    }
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
        label: getCardTypeFilterLabel(cardTypeFilter, locale, t),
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
          ? 'Hide Low Priority (S–B)'
          : '已隐藏低重要度 (S·A·B)'
        : sameImportanceTiers(selectedImportanceTiers, CORE_FOCUS_IMPORTANCE_TIERS)
          ? isEn
            ? 'Must-Know Only (S–A)'
            : '仅看必考重点 (S·A)'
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
        .map((c) => (isEn ? FLAG_META[c].enLabel : FLAG_META[c].label))
        .join('/');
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
  }, [
    scope,
    scopedConceptSet,
    selectedModuleIds,
    moduleStats,
    pickText,
    cardTypeFilter,
    locale,
    t,
    selectedImportanceTiers,
    cramCriteria,
    isEn,
  ]);

  const activeFilterCount = activeFilterChips.length;
  const isHideLowImportanceActive = sameImportanceTiers(
    selectedImportanceTiers,
    HIDE_LOW_IMPORTANCE_TIERS,
  );
  const isCoreFocusImportanceActive = sameImportanceTiers(
    selectedImportanceTiers,
    CORE_FOCUS_IMPORTANCE_TIERS,
  );

  const waitingWakeupMin =
    dualTrack.nextWakeupAtMs !== null
      ? Math.max(1, Math.ceil((dualTrack.nextWakeupAtMs - clockTick) / 60_000))
      : null;

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-12">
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
                to rate, and{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  Ctrl+Z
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
                  Ctrl+Z
                </kbd>{' '}
                一键撤销评分。
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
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
            disabled={undoStack.length === 0}
            onClick={() => void handleUndo()}
            title={isEn ? 'Undo last rating (Ctrl+Z)' : '撤销上次评分（Ctrl+Z）'}
          >
            <Undo2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{isEn ? 'Undo' : '撤销'}</span>
            {undoStack.length > 0 && (
              <span className="font-mono text-[10px] opacity-75">({undoStack.length})</span>
            )}
          </Button>

          <Button
            type="button"
            size="xs"
            variant={settingsOpen ? 'soft' : 'outline'}
            data-testid="fsrs-deck-settings-btn"
            onClick={() => setSettingsOpen((v) => !v)}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isEn ? 'Deck Options' : '牌组设置'}
          </Button>

          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid="fsrs-new-custom-card-btn"
            onClick={() => {
              setEditingCustomId(null);
              setCustomTitle('');
              setCustomFront('');
              setCustomBack('');
              setCustomFormOpen((v) => !v);
            }}
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isEn ? 'New Card' : '新建闪卡'}
          </Button>
        </div>
      </div>

      {/* Collapsible Deck Settings Drawer (Study Rhythm Presets + Retention / Daily New Cap / Learn Ahead / Sibling Bury) */}
      {settingsOpen && (
        <section
          data-testid="fsrs-deck-settings-panel"
          className="rounded-xl border border-border-strong bg-surface p-4 space-y-3.5 shadow-xs"
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <SlidersHorizontal className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
              {isEn ? 'Deck Options & Study Rhythm' : '牌组设置与复习节奏预设'}
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>

          {/* 4 Scenario Study Rhythm Presets (cleanly tucked inside Deck Options) */}
          <div
            data-testid="fsrs-rhythm-presets"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3 text-xs"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground mr-1">
                {isEn ? 'Study Rhythm:' : '复习节奏预设：'}
              </span>
              {(
                [
                  {
                    id: 'daily' as const,
                    zh: '日常巩固',
                    en: 'Daily Steady',
                    apply: () => {
                      updateDeckSettingsPatch({ requestRetention: 0.9, dailyNewLimit: 20, buryRelatedClozeSiblings: true });
                      setPullBoosted(true);
                      setScope('due');
                    },
                  },
                  {
                    id: 'sprint' as const,
                    zh: '考前冲刺',
                    en: 'Exam Sprint',
                    apply: () => {
                      updateDeckSettingsPatch({ requestRetention: 0.94, dailyNewLimit: 40, buryRelatedClozeSiblings: true });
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
                      updateDeckSettingsPatch({ requestRetention: 0.85, dailyNewLimit: 10, buryRelatedClozeSiblings: true });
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
                      : 'border-border bg-surface-subtle/60 text-foreground hover:border-primary/40',
                  )}
                >
                  {isEn ? preset.en : preset.zh}
                </button>
              ))}
            </div>
            <span className="text-[10.5px] text-muted-foreground">
              {isEn
                ? 'Switch anytime — never harms your long-term memory curve'
                : '可随时切换，绝不损伤已有长期记忆曲线'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
            <label className="space-y-1">
              <span className="flex items-center justify-between text-[11px] font-medium text-foreground">
                <span>{isEn ? 'Target Retention' : '目标记忆留存率'}</span>
                <span className="font-mono text-primary">
                  {Math.round(deckSettings.requestRetention * 100)}%
                </span>
              </span>
              <input
                type="range"
                min={80}
                max={95}
                step={1}
                value={Math.round(deckSettings.requestRetention * 100)}
                onChange={(e) =>
                  updateDeckSettingsPatch({ requestRetention: Number(e.target.value) / 100 })
                }
                className="w-full accent-primary cursor-pointer"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-foreground">
                {isEn
                  ? `Daily New Limit (studied today: ${newStudiedToday})`
                  : `每日新卡上限（今日已学 ${newStudiedToday}）`}
              </span>
              <input
                type="number"
                min={0}
                max={200}
                value={deckSettings.dailyNewLimit}
                onChange={(e) =>
                  updateDeckSettingsPatch({ dailyNewLimit: Number(e.target.value) || 0 })
                }
                className="h-8 w-full rounded-md border border-border bg-surface-subtle/50 px-2.5 font-mono text-xs text-foreground"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] font-medium text-foreground">
                {isEn ? 'Learn Ahead Buffer (min)' : '提前复习缓冲（分钟）'}
              </span>
              <input
                type="number"
                min={0}
                max={60}
                value={deckSettings.learnAheadMinutes}
                onChange={(e) =>
                  updateDeckSettingsPatch({ learnAheadMinutes: Number(e.target.value) || 0 })
                }
                className="h-8 w-full rounded-md border border-border bg-surface-subtle/50 px-2.5 font-mono text-xs text-foreground"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-2.5">
            <div className="flex items-center gap-2 text-xs">
              <LinearSwitch
                size="sm"
                checked={deckSettings.buryRelatedClozeSiblings}
                onCheckedChange={(checked) =>
                  updateDeckSettingsPatch({ buryRelatedClozeSiblings: checked })
                }
                aria-label={isEn ? 'Bury sibling cloze cards' : '同源挖空兄弟卡次日搁置'}
              />
              <span className="text-[11.5px] text-foreground">
                {isEn
                  ? 'Auto-bury sibling cloze cards from the same concept until tomorrow (anti-spoiler)'
                  : '开启「同源挖空兄弟卡自动搁置至明日」（防同日互透剧透）'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {showAcademicExamChrome && (
                <label className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface-subtle/50 px-2 text-[11px] text-muted-foreground">
                  <Calendar className="h-3 w-3 shrink-0 text-primary" strokeWidth={1.75} />
                  <span>
                    {daysUntilExam !== null && daysUntilExam >= 0
                      ? isEn
                        ? `${daysUntilExam}d left`
                        : `距考 ${daysUntilExam} 天`
                      : isEn
                        ? 'Exam date'
                        : '考试日'}
                  </span>
                  <input
                    type="date"
                    data-testid="fsrs-exam-date-input"
                    value={examDate}
                    onChange={(e) => {
                      setExamDate(e.target.value);
                      saveCourseExamDate(activeCourse.meta.id, e.target.value);
                    }}
                    className="bg-transparent text-[11px] text-foreground focus:outline-none cursor-pointer"
                  />
                </label>
              )}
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
          </div>
        </section>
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

      {/* True Single-Entry Unified Filter Row + One Expandable Filter Panel (C3 parity with CollectionsView/ConceptFilterBar) */}
      <div className="space-y-2.5">
        <div
          data-testid="flashcard-unified-filter-row"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="inline-flex h-7 shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5">
              <button
                type="button"
                data-testid="flashcard-unified-filter-toggle"
                aria-expanded={filterPanelOpen}
                onClick={() => setFilterPanelOpen((v) => !v)}
                className={cn(
                  'inline-flex h-full items-center gap-1 rounded-md px-2 text-[11px] whitespace-nowrap transition-colors cursor-pointer',
                  filterPanelOpen
                    ? 'bg-surface font-medium text-foreground shadow-xs ring-1 ring-border-strong'
                    : activeFilterCount > 0
                      ? 'bg-surface font-medium text-foreground shadow-xs'
                      : 'text-foreground/85 hover:bg-surface hover:text-foreground',
                )}
              >
                <Filter className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>{isEn ? 'Filter' : '筛选'}</span>
                {activeFilterCount > 0 && (
                  <span className="rounded-full bg-foreground px-1.5 font-mono text-[10px] font-semibold text-background tabular-nums">
                    {activeFilterCount}
                  </span>
                )}
                {filterPanelOpen ? (
                  <ChevronUp className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
                ) : (
                  <ChevronDown className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
                )}
              </button>
            </div>

            <span
              data-testid="flashcard-active-summary"
              className="text-[11.5px] text-muted-foreground tabular-nums whitespace-nowrap"
            >
              {isEn
                ? `Scope: ${getScopeModeLabel(scope)} · ${queue.length} queued / ${unitScopedCards.length} matched`
                : `范围：${getScopeModeLabel(scope)} · ${queue.length} 张待练 / ${unitScopedCards.length} 张命中`}
            </span>

            {activeFilterChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {activeFilterChips.map((chip) => (
                  <span
                    key={chip.id}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium',
                      chip.toneClass ?? 'border-border bg-surface-subtle text-foreground',
                    )}
                  >
                    <span>{chip.label}</span>
                    <button
                      type="button"
                      onClick={chip.onRemove}
                      aria-label={isEn ? `Remove ${chip.label}` : `移除 ${chip.label}`}
                      className="inline-flex h-3.5 w-3.5 items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/15 cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {activeFilterCount > 0 && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              data-testid="flashcard-filter-reset-all"
              onClick={resetAllFilters}
              className="h-6 shrink-0 px-2 text-[11px] text-muted-foreground hover:text-sem-core"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              {isEn ? 'Reset all' : '全部重置'}
            </Button>
          )}
        </div>

        {/* Single Expandable Unified Filter Panel */}
        {filterPanelOpen && (
          <section
            data-testid="flashcard-unified-filter-panel"
            aria-label={isEn ? 'Unified flashcard filter panel' : '闪卡统一筛选面板'}
            className="rounded-xl border border-border-strong/75 bg-surface p-3.5 shadow-sm space-y-2.5 text-xs"
          >
            {/* 1. Review Queue Mode (+ inline curve-protection toggle when cram selected) */}
            <fieldset className="rounded-lg border border-border/70 bg-surface-subtle/30 px-3 py-2.5">
              <legend className="sr-only">
                {isEn ? 'Review Queue Mode' : '复习队列模式'}
              </legend>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {isEn ? 'Review Queue Mode' : '复习队列模式'}
                </span>
                {scope === 'cram' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label
                      data-testid="fsrs-cram-reschedule-toggle"
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] cursor-pointer"
                    >
                      <LinearSwitch
                        size="xs"
                        checked={cramCriteria.rescheduleLongTerm}
                        onCheckedChange={(checked) =>
                          setCramCriteria((prev) => ({ ...prev, rescheduleLongTerm: checked }))
                        }
                        aria-label={
                          isEn ? 'Update long-term memory curve' : '本次加练更新长期记忆曲线'
                        }
                      />
                      <span className="font-medium text-foreground">
                        {isEn ? 'Update long-term memory curve' : '本次加练更新长期记忆曲线'}
                      </span>
                      {!cramCriteria.rescheduleLongTerm && (
                        <Badge variant="ok">{isEn ? 'Protected' : '安全保护中'}</Badge>
                      )}
                    </label>
                    {localCramQueueIds !== null && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => setLocalCramQueueIds(null)}
                      >
                        {isEn ? 'Reset Cram Queue' : '重装过滤队列'}
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    [
                      'due',
                      isEn
                        ? `Due Today (${dualTrack.queue.length})`
                        : `今日到期 (${dualTrack.queue.length})`,
                    ],
                    [
                      'all',
                      isEn
                        ? `All Cards (${unitScopedCards.length})`
                        : `全部卡片 (${unitScopedCards.length})`,
                    ],
                    ...(showAcademicExamChrome
                      ? ([
                          [
                            'sprint',
                            isEn ? 'Exam Sprint (≤30)' : '考前冲刺 (≤30)',
                          ],
                        ] as const)
                      : []),
                    [
                      'cram',
                      isEn
                        ? `High-Frequency Focus (${cramMatchedCards.length})`
                        : `高频薄弱加练 (${cramMatchedCards.length})`,
                    ],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    data-testid={`fsrs-scope-${k}`}
                    data-active={scope === k ? 'true' : 'false'}
                    onClick={() => {
                      setScope(k);
                      setLocalCramQueueIds(null);
                      setFlipped(false);
                    }}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-[11px] transition-colors cursor-pointer tabular-nums',
                      scope === k
                        ? 'border-primary bg-primary-soft/65 font-semibold text-primary'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {/* 2. Units */}
              <fieldset className="rounded-lg border border-border/70 bg-surface-subtle/30 px-3 py-2.5 min-w-0">
                <legend className="sr-only">{isEn ? 'Units' : '课程单元'}</legend>
                <div className="mb-2 text-[11px] font-semibold text-muted-foreground">
                  {isEn ? 'Units' : '课程单元'}
                </div>
                {scopedConceptSet ? (
                  <p className="text-[11px] text-muted-foreground">
                    {isEn
                      ? 'Unit selector locked while viewing a focused concept set.'
                      : '专项知识点集合模式下已锁定范围，点击上方可恢复全课。'}
                  </p>
                ) : (
                  <SearchableMultiSelect
                    testId="flashcard-unit-multiselect"
                    options={moduleStats.map(
                      (mod): MultiSelectOption => ({
                        id: mod.id,
                        label: `${mod.week ? `W${mod.week}` : `U${mod.order}`} ${pickText(mod.title)}`,
                        sublabel: isEn
                          ? `${mod.dueCards} due / ${mod.totalCards} cards`
                          : `到期 ${mod.dueCards} / 共 ${mod.totalCards} 张`,
                        count: mod.totalCards,
                      }),
                    )}
                    selectedIds={selectedModuleIds}
                    onChange={(nextIds) => {
                      setSelectedModuleIds(nextIds);
                      setLocalCramQueueIds(null);
                      setFlipped(false);
                    }}
                    allLabel={
                      isEn
                        ? `All Units (${activeCourse.modules.length})`
                        : `全部单元（${activeCourse.modules.length}）`
                    }
                    quickPresetLabel={isEn ? 'Weak units' : '薄弱单元'}
                    quickPresetIds={
                      hasWeakModules
                        ? moduleStats.filter((m) => m.weakConceptCount > 0).map((m) => m.id)
                        : undefined
                    }
                  />
                )}
              </fieldset>

              {/* 3. Card Type */}
              <fieldset className="rounded-lg border border-border/70 bg-surface-subtle/30 px-3 py-2.5 min-w-0">
                <legend className="sr-only">{isEn ? 'Card Type' : '卡片类型'}</legend>
                <div className="mb-2 text-[11px] font-semibold text-muted-foreground">
                  {isEn ? 'Card Type' : '卡片类型'}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {cardTypeOptions.map((k) => (
                    <button
                      key={k}
                      type="button"
                      data-testid={`flashcard-type-${k}`}
                      onClick={() => {
                        setCardTypeFilter(k);
                        setLocalCramQueueIds(null);
                        setFlipped(false);
                      }}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-[11px] transition-colors cursor-pointer',
                        cardTypeFilter === k
                          ? 'border-primary bg-primary-soft/65 font-semibold text-primary'
                          : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {getCardTypeFilterLabel(k, locale, t)}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>

            {/* 4. Quantified Importance (S–D) + Hide Low Importance quick toggle */}
            <fieldset className="rounded-lg border border-border/70 bg-surface-subtle/30 px-3 py-2.5">
              <legend className="sr-only">
                {isEn ? 'Quantified Importance (S–D)' : '量化重要度 (S–D)'}
              </legend>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {isEn ? 'Quantified Importance (S–D)' : '量化重要度 (S–D)'}
                </span>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    data-testid="flashcard-hide-low-importance-btn"
                    onClick={() => applyQuickImportanceTiers(HIDE_LOW_IMPORTANCE_TIERS)}
                    className={cn(
                      'cursor-pointer transition-colors hover:text-foreground',
                      isHideLowImportanceActive
                        ? 'font-semibold text-primary underline underline-offset-2'
                        : 'text-muted-foreground',
                    )}
                  >
                    {isEn ? 'Hide Low Importance (S–B)' : '隐藏低重要度 (仅看 S·A·B)'}
                  </button>
                  <span aria-hidden="true" className="text-border-strong">
                    ·
                  </span>
                  <button
                    type="button"
                    data-testid="flashcard-core-focus-btn"
                    onClick={() => applyQuickImportanceTiers(CORE_FOCUS_IMPORTANCE_TIERS)}
                    className={cn(
                      'cursor-pointer transition-colors hover:text-foreground',
                      isCoreFocusImportanceActive
                        ? 'font-semibold text-sem-core underline underline-offset-2'
                        : 'text-muted-foreground',
                    )}
                  >
                    {isEn ? 'Must-Know Only (S–A)' : '仅看必考重点 (S·A)'}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                {IMPORTANCE_TIERS.map((tier) => {
                  const meta = IMPORTANCE_TIER_META[tier];
                  return (
                    <FilterCheckbox
                      key={tier}
                      size="xs"
                      data-testid={`flashcard-importance-${tier}`}
                      checked={selectedImportanceTiers.includes(tier)}
                      onChange={() => toggleImportanceTier(tier)}
                      title={`${isEn ? meta.labelEn : meta.labelZh} (${meta.rangeLabel})`}
                      icon={
                        <span
                          aria-hidden="true"
                          className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)}
                        />
                      }
                      label={`${tier} (${meta.rangeLabel})`}
                      count={importanceFacetCounts[tier]}
                    />
                  );
                })}
              </div>
            </fieldset>

            {/* 5. Memory & Study Signals + Flags + Custom Deck Tags */}
            <fieldset className="rounded-lg border border-border/70 bg-surface-subtle/30 px-3 py-2.5 space-y-2">
              <legend className="sr-only">
                {isEn ? 'Memory & Study Signals' : '记忆与学习信号'}
              </legend>
              <div className="text-[11px] font-semibold text-muted-foreground">
                {isEn ? 'Memory & Study Signals' : '记忆与学习信号'}
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-lapses"
                  checked={Boolean(cramCriteria.minLapses && cramCriteria.minLapses > 0)}
                  onChange={(checked) => {
                    setLocalCramQueueIds(null);
                    setFlipped(false);
                    setCramCriteria((p) => ({ ...p, minLapses: checked ? 2 : undefined }));
                  }}
                  label={isEn ? 'High Lapses (≥2)' : '高遗忘次数 (≥2)'}
                />
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-retention"
                  checked={Boolean(cramCriteria.maxRetrievability)}
                  onChange={(checked) => {
                    setLocalCramQueueIds(null);
                    setFlipped(false);
                    setCramCriteria((p) => ({
                      ...p,
                      maxRetrievability: checked ? 0.8 : undefined,
                    }));
                  }}
                  label={isEn ? 'Retention < 80%' : '记忆保留率 < 80%'}
                />
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-weak"
                  checked={Boolean(cramCriteria.weakMasteryOnly)}
                  onChange={(checked) => {
                    setLocalCramQueueIds(null);
                    setFlipped(false);
                    setCramCriteria((p) => ({ ...p, weakMasteryOnly: checked }));
                  }}
                  label={isEn ? 'Linked Concept Lv.1–2' : '关联知识点 1–2 分'}
                />
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-wrong"
                  checked={Boolean(cramCriteria.wrongItemsOnly)}
                  onChange={(checked) => {
                    setLocalCramQueueIds(null);
                    setFlipped(false);
                    setCramCriteria((p) => ({ ...p, wrongItemsOnly: checked }));
                  }}
                  label={isEn ? 'Wrong Items Linked' : '错题关联'}
                />
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-starred"
                  checked={Boolean(cramCriteria.starredOnly)}
                  onChange={(checked) => {
                    setLocalCramQueueIds(null);
                    setFlipped(false);
                    setCramCriteria((p) => ({ ...p, starredOnly: checked }));
                  }}
                  label={isEn ? 'Starred Only' : '收藏星标'}
                />
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-due3d"
                  checked={Boolean(cramCriteria.dueWithinDays)}
                  onChange={(checked) => {
                    setLocalCramQueueIds(null);
                    setFlipped(false);
                    setCramCriteria((p) => ({ ...p, dueWithinDays: checked ? 3 : undefined }));
                  }}
                  label={isEn ? 'Due Within 3 Days' : '未来 3 天到期'}
                />
              </div>

              {/* 5-Color Flags */}
              <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
                <span className="text-[11px] font-medium text-muted-foreground mr-1">
                  {isEn ? 'Flags:' : '旗标：'}
                </span>
                {FLAG_COLORS.map((color) => {
                  const active = Boolean(cramCriteria.flagColors?.includes(color));
                  return (
                    <button
                      key={color}
                      type="button"
                      data-testid={`flashcard-signal-flag-${color}`}
                      onClick={() => {
                        setLocalCramQueueIds(null);
                        setFlipped(false);
                        setCramCriteria((prev) => {
                          const list = prev.flagColors ?? [];
                          const next = list.includes(color)
                            ? list.filter((c) => c !== color)
                            : [...list, color];
                          return { ...prev, flagColors: next.length > 0 ? next : undefined };
                        });
                      }}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer',
                        active
                          ? 'border-primary bg-surface font-medium text-foreground shadow-xs'
                          : 'border-border bg-surface-subtle/60 text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Flag className={cn('h-3 w-3', FLAG_META[color].textClass)} strokeWidth={1.75} />
                      <span>{isEn ? FLAG_META[color].enLabel : FLAG_META[color].label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Custom Deck Tags */}
              {availableDeckTags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                    <Tag className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Deck Tags:' : '自定义分组：'}
                  </span>
                  {availableDeckTags.map(({ tag, count }) => {
                    const active = cramCriteria.deckTag === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        data-testid={`fsrs-cram-tag-${tag}`}
                        onClick={() => {
                          setLocalCramQueueIds(null);
                          setFlipped(false);
                          setCramCriteria((prev) => ({
                            ...prev,
                            deckTag: prev.deckTag === tag ? undefined : tag,
                          }));
                        }}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer tabular-nums',
                          active
                            ? 'border-primary bg-primary-soft text-primary font-medium'
                            : 'border-border bg-surface-subtle/60 text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <span>{tag}</span>
                        <span className="opacity-75">({count})</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </fieldset>
          </section>
        )}
      </div>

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

      {/* Personal Custom Flashcard Form */}
      {customFormOpen && (
        <form
          data-testid="fsrs-custom-card-form"
          onSubmit={(e) => void handleSaveCustomCard(e)}
          className="rounded-xl border border-border-strong bg-surface p-4 space-y-2.5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground">
              {editingCustomId
                ? isEn
                  ? 'Edit Personal Flashcard'
                  : '编辑个人闪卡'
                : isEn
                  ? 'Create Personal Flashcard'
                  : '新建个人复习闪卡'}
            </span>
            <button
              type="button"
              onClick={() => setCustomFormOpen(false)}
              className="text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
          <input
            type="text"
            value={customTitle}
            onChange={(e) => setCustomTitle(e.target.value)}
            placeholder={isEn ? 'Card title (optional)...' : '卡片标题（可选）…'}
            className="h-8 w-full rounded-md border border-border bg-surface-subtle/50 px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
          />
          <textarea
            rows={2}
            required
            value={customFront}
            onChange={(e) => setCustomFront(e.target.value)}
            placeholder={isEn ? 'Front prompt / question...' : '正面提问 / 挖空提示…'}
            className="w-full rounded-md border border-border bg-surface-subtle/50 px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
          />
          <textarea
            rows={2}
            required
            value={customBack}
            onChange={(e) => setCustomBack(e.target.value)}
            placeholder={isEn ? 'Back answer / explanation...' : '背面答案 / 要点解析…'}
            className="w-full rounded-md border border-border bg-surface-subtle/50 px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" size="xs" variant="ghost" onClick={() => setCustomFormOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" size="xs" variant="default" data-testid="fsrs-custom-card-save">
              <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
              {isEn ? 'Save Card' : '保存闪卡'}
            </Button>
          </div>
        </form>
      )}

      {/* Session Progress Bar */}
      <div className="space-y-1.5">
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
                <Button variant="outline" onClick={() => setFilterPanelOpen(true)}>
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
      ) : (
        <div className="rounded-2xl border border-border bg-surface overflow-hidden">
          {/* Leech Diagnostic Banner (triggered at lapses >= threshold) */}
          {isCurrentLeech && (
            <div
              data-testid="fsrs-leech-banner"
              className="flex flex-wrap items-center justify-between gap-2 border-b border-sem-core/30 bg-sem-core-soft/30 px-5 py-2.5 text-xs"
            >
              <div className="inline-flex items-center gap-1.5 text-sem-core font-medium">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>
                  {isEn
                    ? `Leech Card (${currentCard.lapses} lapses) — Repeated forgetting detected.`
                    : `水蛭卡预警（累计遗忘 ${currentCard.lapses} 次）— 建议拆解记忆负担或用直觉类比攻克`}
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
                        : `这张闪卡「${currentCardTitle}」我已反复遗忘 ${currentCard.lapses} 次（水蛭卡）。请用通俗生活类比帮我重新建立直觉、指出最易混的边界分水岭，并给我一句 15 字以内的速记口诀。`,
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

          {/* Top Governance Bar (All Card Types: Flags, Star, Bidirectional Mastery 1–5, Bury, Suspend, Mnemonic) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/50 px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={
                  currentCard.cardType === 'question'
                    ? 'core'
                    : currentCard.cardType === 'cloze'
                      ? 'primary'
                      : 'ok'
                }
              >
                {getCardBadgeLabel(currentCard.cardType, locale)}
              </Badge>
              {currentCardModLabel && (
                <Badge variant="neutral">{currentCardModLabel}</Badge>
              )}
              {currentCard.conceptId && (() => {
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
                    <span aria-hidden="true" className="opacity-60">·</span>
                    <span>{impRec.score}</span>
                  </span>
                );
              })()}
              {(currentCard.priorityBoost ?? 0) > 0 && (() => {
                const reasonLabel =
                  currentCard.boostReasons?.[0] ||
                  (isEn ? 'Recently missed or weak' : '近期模考答错');
                const remainingPasses = Math.max(1, 2 - (currentCard.consecutivePassCount ?? 0));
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
              <span className="text-xs font-medium text-muted-foreground">
                {currentCardTitle}
              </span>
            </div>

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

              {/* 5-Color Flag Picker (All cards) */}
              <div className="relative">
                <button
                  type="button"
                  data-testid="fsrs-card-flag-btn"
                  title={isEn ? '5-color flag' : '5 色插旗标记'}
                  onClick={() => setFlagMenuOpen((v) => !v)}
                  className={cn(
                    'inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface transition-colors cursor-pointer',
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
                {flagMenuOpen && (
                  <div
                    data-sk-popover="true"
                    className="absolute right-0 top-7 z-30 flex items-center gap-1 rounded-lg border border-border-strong bg-surface p-1.5 shadow-md"
                  >
                    {FLAG_COLORS.map((color: FlagColor) => (
                      <button
                        key={color}
                        type="button"
                        title={isEn ? FLAG_META[color].enLabel : FLAG_META[color].label}
                        onClick={() => {
                          void updateFsrsCardMeta(currentCard.id, {
                            flagColor: currentCard.flagColor === color ? null : color,
                          });
                          setFlagMenuOpen(false);
                        }}
                        className={cn(
                          'inline-flex h-6 w-6 items-center justify-center rounded hover:bg-surface-subtle cursor-pointer',
                          FLAG_META[color].textClass,
                          currentCard.flagColor === color && 'ring-1 ring-current',
                        )}
                      >
                        <Flag className="h-3.5 w-3.5 fill-current" strokeWidth={1.75} />
                      </button>
                    ))}
                    {currentCard.flagColor && (
                      <button
                        type="button"
                        title={isEn ? 'Clear flag' : '清除旗帜'}
                        onClick={() => {
                          void updateFsrsCardMeta(currentCard.id, { flagColor: null });
                          setFlagMenuOpen(false);
                        }}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                      >
                        <X className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                )}
              </div>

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

              {/* Bury Today (All cards) */}
              <button
                type="button"
                data-testid="fsrs-card-bury-btn"
                title={isEn ? 'Bury until tomorrow' : '今日搁置（明日再出现）'}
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

              {currentCard.id.includes(':custom:') && (
                <>
                  <button
                    type="button"
                    title={isEn ? 'Edit custom card' : '编辑此自定义闪卡'}
                    onClick={() => {
                      setEditingCustomId(currentCard.id);
                      setCustomTitle(currentCard.title);
                      setCustomFront(stripHtmlPlain(currentCard.frontHtml));
                      setCustomBack(stripHtmlPlain(currentCard.backHtml));
                      setCustomFormOpen(true);
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    title={isEn ? 'Delete custom card' : '删除此自定义闪卡'}
                    onClick={() => {
                      void deleteCustomFsrsCard(currentCard.id);
                      setFlipped(false);
                      showToast(isEn ? 'Deleted custom card' : '已删除该个人闪卡');
                    }}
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

          {/* Card-level Custom Deck Tags Editor */}
          {editingTagsCardId === currentCard.id && (
            <div className="flex flex-wrap items-center gap-2 border-b border-border bg-primary-soft/20 px-5 py-2.5 text-xs">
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
                className="h-7 flex-1 min-w-[200px] rounded border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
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

          {/* Card-level Mnemonic Editor */}
          {editingMnemonicCardId === currentCard.id && (
            <div className="flex flex-wrap items-center gap-2 border-b border-border bg-primary-soft/20 px-5 py-2.5 text-xs">
              <Lightbulb className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
              <input
                type="text"
                value={mnemonicDraft}
                onChange={(e) => setMnemonicDraft(e.target.value)}
                placeholder={
                  isEn
                    ? 'Write a 1-line personal mnemonic or recall cue...'
                    : '输入一句卡片级个人速记口诀或助记线索…'
                }
                className="h-7 flex-1 min-w-[200px] rounded border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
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

          {/* Front Prompt (sanitized against imported XSS; concept cards live-render localized non-spoiler cues) */}
          {(() => {
            const effectiveFrontHtml =
              currentCard.cardType === 'concept' &&
              linkedConcept &&
              !currentCard.id.includes(':custom:')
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
            return (
              <div className="p-6 sm:p-8 min-h-[180px] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-muted-foreground">
                    {isEn ? 'Front · Prompt' : '正面提问 · Prompt'}
                  </p>
                  {isMatureConceptCard && (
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
                  )}
                </div>
                <div className={cn(cuesHidden && '[&_[data-sk-recall-cues]]:hidden')}>
                  <RichHtml html={effectiveFrontHtml} sanitize />
                </div>
                {(currentCard.deckTags?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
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
                {(currentCard.userMnemonic || linkedConcept?.memoryAnchor) && (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary-soft/25 px-3 py-1.5 text-xs text-foreground">
                    <Lightbulb className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                    <span className="font-medium text-primary">
                      {isEn ? 'Memory Cue:' : '速记口诀：'}
                    </span>
                    <span>{currentCard.userMnemonic || linkedConcept?.memoryAnchor}</span>
                  </div>
                )}
              </div>
            );
          })()}

          {/* Back Answer */}
          {flipped ? (
            <div className="border-t border-border bg-surface-subtle/35 p-6 sm:p-8 space-y-6">
              <div>
                <p className="mb-3 text-[11px] font-semibold text-primary">
                  {isEn ? 'Back · Reference Recall' : '背面核对 · Reference Recall'}
                </p>
                <RichHtml html={currentCard.backHtml} sanitize />
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 pt-2">
                {gradePreviews.map((g) => {
                  const tone =
                    g.key === 'again'
                      ? 'border-sem-core/40 hover:bg-sem-core-soft text-sem-core'
                      : g.key === 'hard'
                        ? 'border-sem-warn/40 hover:bg-sem-warn-soft text-sem-warn'
                        : g.key === 'good'
                          ? 'border-sem-ok/40 hover:bg-sem-ok-soft text-sem-ok'
                          : 'border-primary/40 hover:bg-primary-soft text-primary';
                  const cramLabel =
                    scope === 'cram' && !cramCriteria.rescheduleLongTerm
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
                      <span className="mt-1 text-[11px] text-muted-foreground">
                        {cramLabel}
                      </span>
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
