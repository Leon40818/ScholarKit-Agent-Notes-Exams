import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Edit3,
  Layers,
  PauseCircle,
  Plus,
  RotateCw,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { StoredFsrsCard } from '@/engine/db';
import { useStudy } from '@/engine/study-context';
import { deserializeCard, previewCardGrades, type ReviewGradeKey } from '@/engine/fsrs';
import {
  EXAM_DATE_CHANGE_EVENT,
  computeSprintCappedQueue,
  getDaysUntilExam,
  loadCourseExamDate,
  saveCourseExamDate,
} from '@/lib/exam-sprint';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { Progress } from '@/components/ui/progress';
import { RichHtml } from '@/components/study/RichHtml';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { isAcademicCourseKb, shouldShowAcademicExamChrome } from '@/lib/kb-type';
import { isWeakMastery } from '@/lib/mastery';
import {
  formatShortcutCombo,
  isShortcutBlockedTarget,
  matchesShortcutEvent,
  useShortcutBindings,
} from '@/lib/shortcuts';
import { sortFsrsQueueByUrgency } from '@/lib/weakness-engine';
import { cn } from '@/lib/utils';

type CardTypeFilter = 'all' | 'concept' | 'cloze' | 'question';

const FLASHCARD_SCOPE_KEY = 'scholarkit:flashcards-scope:v1';

interface SavedFlashcardScope {
  selectedModuleIds: string[];
  cardTypeFilter: CardTypeFilter;
}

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
    return { selectedModuleIds, cardTypeFilter };
  } catch {
    return { selectedModuleIds: [], cardTypeFilter: 'all' };
  }
}

export function FlashcardSession() {
  const { locale, t, pickText } = useI18n();
  const {
    fsrsCards,
    rateFsrsCard,
    addCustomFsrsCard,
    updateCustomFsrsCard,
    deleteCustomFsrsCard,
    openConceptDrawer,
    activeCourse,
    getConceptStatus,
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

  const [scope, setScope] = useState<'due' | 'all' | 'sprint'>(() =>
    route.view === 'flashcards' &&
    route.initialScope &&
    (route.initialScope !== 'sprint' || showAcademicExamChrome)
      ? route.initialScope
      : 'due',
  );
  const [pullBoosted, setPullBoosted] = useState(false);
  const [examDate, setExamDate] = useState<string>(() =>
    loadCourseExamDate(activeCourse.meta.id, activeCourse.meta.examDate),
  );
  const [customFormOpen, setCustomFormOpen] = useState(false);
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);
  const [customTitle, setCustomTitle] = useState('');
  const [customFront, setCustomFront] = useState('');
  const [customBack, setCustomBack] = useState('');
  const [cardTypeFilter, setCardTypeFilter] = useState<CardTypeFilter>(
    initialScope.cardTypeFilter,
  );

  const routeInitialScope = route.view === 'flashcards' ? route.initialScope : undefined;
  useEffect(() => {
    if (routeInitialScope) {
      setScope(
        routeInitialScope === 'sprint' && !showAcademicExamChrome ? 'due' : routeInitialScope,
      );
      setFlipped(false);
    }
  }, [routeInitialScope, showAcademicExamChrome]);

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
  // Empty set = all units selected; non-empty = strictly review cards from selected modules
  const [selectedModuleIds, setSelectedModuleIds] = useState<string[]>(
    initialScope.selectedModuleIds,
  );
  const [flipped, setFlipped] = useState(false);
  const [sessionDoneCount, setSessionDoneCount] = useState(0);
  const cardShownAtRef = useRef<number>(Date.now());

  // Sync saved scope when switching courses
  useEffect(() => {
    setSelectedModuleIds(initialScope.selectedModuleIds);
    setCardTypeFilter(initialScope.cardTypeFilter);
    setFlipped(false);
  }, [initialScope]);

  // Persist selected study units & card-type filter per course in localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(FLASHCARD_SCOPE_KEY);
      const all = raw ? (JSON.parse(raw) as Record<string, SavedFlashcardScope>) : {};
      all[activeCourse.meta.id] = { selectedModuleIds, cardTypeFilter };
      localStorage.setItem(FLASHCARD_SCOPE_KEY, JSON.stringify(all));
    } catch {
      // ignore quota errors
    }
  }, [activeCourse.meta.id, selectedModuleIds, cardTypeFilter]);

  // Resolve module ID(s) for any card (backward-compatible with stored cards lacking moduleIds)
  const getCardModuleIds = (card: StoredFsrsCard): string[] => {
    if (card.moduleIds && card.moduleIds.length > 0) return card.moduleIds;
    if (card.moduleId) return [card.moduleId];
    const fromConcept = activeCourse.concepts[card.conceptId]?.concept.moduleId;
    return fromConcept ? [fromConcept] : [];
  };

  // Compute per-module card totals & due counts for clear unit selector chips
  const moduleStats = useMemo(() => {
    const now = Date.now();
    return activeCourse.modules.map((mod) => {
      const modCards = fsrsCards.filter((c) => getCardModuleIds(c).includes(mod.meta.id));
      const dueCount = modCards.filter((c) => c.dueAt <= now).length;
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
  }, [activeCourse.modules, activeCourse.concepts, fsrsCards, getConceptStatus]);

  const pausedCards = useMemo(
    () =>
      fsrsCards.filter(
        (c) =>
          Boolean(c.paused) ||
          (c.refId.startsWith('custom-') && c.dueAt > Date.now() + 365 * 5 * 24 * 60 * 60 * 1000),
      ),
    [fsrsCards],
  );
  const pausedIdSet = useMemo(() => new Set(pausedCards.map((c) => c.id)), [pausedCards]);

  // Cards scoped strictly to collection/flagged conceptIds (when active) OR selected units + card type filter
  const unitScopedCards = useMemo(() => {
    return fsrsCards.filter((c) => {
      if (pausedIdSet.has(c.id)) return false;
      if (cardTypeFilter !== 'all' && c.cardType !== cardTypeFilter) return false;
      if (scopedConceptSet) {
        return Boolean(c.conceptId && scopedConceptSet.has(c.conceptId));
      }
      if (selectedModuleIds.length === 0) return true;
      const cMods = getCardModuleIds(c);
      return cMods.some((m) => selectedModuleIds.includes(m));
    });
  }, [fsrsCards, pausedIdSet, selectedModuleIds, cardTypeFilter, activeCourse.concepts, scopedConceptSet]);

  const queueNowMs = useMemo(
    () => Date.now(),
    [
      unitScopedCards,
      pullBoosted,
      scope,
      sessionDoneCount,
    ],
  );

  const boostedUpcomingCount = useMemo(() => {
    const cutoff = queueNowMs + 72 * 3_600_000;
    return unitScopedCards.filter(
      (c) => c.dueAt > queueNowMs && (c.priorityBoost ?? 0) > 0 && c.dueAt <= cutoff,
    ).length;
  }, [unitScopedCards, queueNowMs]);

  const scopedDueCards = useMemo(() => {
    return sortFsrsQueueByUrgency(unitScopedCards, queueNowMs, {
      includeBoostedUpcomingHours: pullBoosted ? 72 : 0,
    });
  }, [unitScopedCards, queueNowMs, pullBoosted]);

  const queue = useMemo(() => {
    if (scope === 'due') return scopedDueCards;
    if (scope === 'sprint') {
      return computeSprintCappedQueue(unitScopedCards, {
        examDateIso: examDate || undefined,
        nowMs: queueNowMs,
        dailyCap: 30,
        getConceptStatus,
      });
    }
    return sortFsrsQueueByUrgency(unitScopedCards, queueNowMs);
  }, [scope, scopedDueCards, unitScopedCards, queueNowMs, examDate, getConceptStatus]);

  const handleSaveCustomCard = async (e: React.FormEvent) => {
    e.preventDefault();
    const front = customFront.trim();
    const back = customBack.trim();
    if (!front || !back) return;
    const escapeHtml = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const title = customTitle.trim() || (locale === 'en' ? 'Personal Flashcard' : '个人自定义闪卡');
    const frontHtml = `<p>${escapeHtml(front).replace(/\n/g, '<br/>')}</p>`;
    const backHtml = `<p>${escapeHtml(back).replace(/\n/g, '<br/>')}</p>`;
    if (editingCustomId) {
      await updateCustomFsrsCard(editingCustomId, { title, frontHtml, backHtml });
      showToast(locale === 'en' ? 'Updated custom flashcard' : '已更新个人闪卡');
    } else {
      await addCustomFsrsCard({
        moduleId: selectedModuleIds[0],
        title,
        frontHtml,
        backHtml,
      });
      showToast(locale === 'en' ? 'Created personal flashcard' : '已新建个人闪卡并加入队列');
    }
    setCustomFormOpen(false);
    setEditingCustomId(null);
    setCustomTitle('');
    setCustomFront('');
    setCustomBack('');
  };

  const currentCard = queue[0] ?? null;

  // Reset card viewing/thinking duration timer whenever active card changes
  useEffect(() => {
    cardShownAtRef.current = Date.now();
  }, [currentCard?.id]);

  const { gradePreviews, previewNowMs } = useMemo(() => {
    if (!currentCard) return { gradePreviews: [], previewNowMs: Date.now() };
    const now = new Date();
    return {
      gradePreviews: previewCardGrades(deserializeCard(currentCard.cardJson), now),
      previewNowMs: now.getTime(),
    };
  }, [currentCard]);

  const toggleModuleSelection = (moduleId: string) => {
    setFlipped(false);
    setSelectedModuleIds((prev) =>
      prev.includes(moduleId) ? prev.filter((id) => id !== moduleId) : [...prev, moduleId],
    );
  };

  const selectWeakModules = () => {
    const weakMods = moduleStats.filter((m) => m.weakConceptCount > 0).map((m) => m.id);
    if (weakMods.length > 0) {
      setFlipped(false);
      setSelectedModuleIds(weakMods);
    }
  };

  const handleRate = async (grade: ReviewGradeKey) => {
    if (!currentCard) return;
    const durationMs = Math.max(0, Math.min(120_000, Date.now() - cardShownAtRef.current));
    setFlipped(false);
    setSessionDoneCount((c) => c + 1);
    await rateFsrsCard(currentCard.id, grade, durationMs);
  };

  const { bindings: shortcutBindings } = useShortcutBindings();
  const flipKeyLabel = formatShortcutCombo(shortcutBindings['flashcard-flip']);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!currentCard) return;
      if (isShortcutBlockedTarget(e)) return;
      const target = e.target as HTMLElement | null;
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        target?.closest('[data-testid="context-drawer"], [data-testid="concept-collection-popover"], [data-sk-popover="true"]') ||
        activeEl?.closest('[data-testid="context-drawer"], [data-testid="concept-collection-popover"], [data-sk-popover="true"]')
      ) {
        return;
      }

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
  const hasWeakModules = moduleStats.some((m) => m.weakConceptCount > 0);
  const cardTypeOptions: readonly CardTypeFilter[] = showAcademicExamChrome
    ? ['all', 'concept', 'cloze', 'question']
    : ['all', 'concept', 'cloze'];

  return (
    <div className="mx-auto max-w-3xl space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
            <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            {locale === 'en'
              ? 'FSRS Spaced Repetition Engine (ts-fsrs · 90% Target Retention)'
              : 'FSRS 间隔重复记忆引擎（ts-fsrs · 目标留存率 90%）'}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            {locale === 'en' ? 'Active Recall Flashcards' : '主动回忆抽认卡'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {locale === 'en' ? (
              <>
                {isCourseKb
                  ? 'Select course units to focus your review.'
                  : 'Select sections to focus your review.'}{' '}
                Press{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  {flipKeyLabel}
                </kbd>{' '}
                to flip, and{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  1–4
                </kbd>{' '}
                to rate and schedule your next review.
              </>
            ) : (
              <>
                支持按单元勾选要背诵的章节范围。按{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  {flipKeyLabel}
                </kbd>{' '}
                翻面，按{' '}
                <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px]">
                  1–4
                </kbd>{' '}
                评级调度下次复习。
              </>
            )}
          </p>
        </div>

        {/* Due / All Queue Toggle + Boosted Upcoming Toggle */}
        <div className="flex flex-col items-end gap-1.5">
          <div className="inline-flex rounded-lg border border-border bg-surface-subtle p-0.5 text-xs">
            {(
              [
                [
                  'due',
                  locale === 'en'
                    ? `Due in Scope (${scopedDueCards.length})`
                    : `当前范围到期 (${scopedDueCards.length})`,
                ],
                [
                  'all',
                  locale === 'en'
                    ? `All in Scope (${unitScopedCards.length})`
                    : `当前范围全部 (${unitScopedCards.length})`,
                ],
                ...(showAcademicExamChrome
                  ? ([
                      [
                        'sprint',
                        locale === 'en'
                          ? `Exam Sprint (Cap 30)`
                          : `考前封顶冲刺 (≤30)`,
                      ],
                    ] as const)
                  : []),
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                data-testid={`fsrs-scope-${k}`}
                data-active={scope === k ? 'true' : 'false'}
                onClick={() => {
                  setScope(k);
                  setFlipped(false);
                }}
                className={cn(
                  'rounded-md px-2.5 py-1 transition-colors cursor-pointer tabular-nums',
                  scope === k
                    ? 'bg-surface font-medium text-primary shadow-xs'
                    : 'text-muted-foreground',
                )}
              >
                {label}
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
            label={
              locale === 'en'
                ? 'Pull high-priority weak cards (72h)'
                : '提前拉取高优薄弱卡 (72h内)'
            }
            count={boostedUpcomingCount > 0 ? boostedUpcomingCount : undefined}
            title={
              locale === 'en'
                ? 'Pull priority-boosted weak cards due within the next 72 hours into the active due queue, sorted by urgency'
                : '将带有薄弱加权且在未来 72 小时内到期的卡片提前拉入当前到期队列，按紧急度优先复习'
            }
            className="border-border/80 bg-surface-subtle/50"
          />

          {/* Exam Countdown & Capped Pre-Exam Sprint Date Selector (Academic/Exam KBs) + New Personal Card */}
          <div className="flex flex-wrap items-center gap-1.5">
            {showAcademicExamChrome && (
              <label
                data-testid="fsrs-exam-countdown-bar"
                className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-[11px] text-muted-foreground"
                title={
                  locale === 'en'
                    ? 'Optional exam date for capped pre-exam sprint queue (never alters underlying ts-fsrs stability)'
                    : '可选考试日期：用于考前倒计时与封顶冲刺队列（绝不篡改底层 ts-fsrs 长期稳定性）'
                }
              >
                <Calendar className="h-3 w-3 shrink-0 text-primary" strokeWidth={1.75} />
                <span className="whitespace-nowrap">
                  {daysUntilExam !== null
                    ? daysUntilExam > 0
                      ? locale === 'en'
                        ? `${daysUntilExam}d to exam`
                        : `距考 ${daysUntilExam} 天`
                      : daysUntilExam === 0
                        ? locale === 'en'
                          ? 'Exam today'
                          : '今日考试'
                        : locale === 'en'
                          ? 'Exam passed'
                          : '已过考试日'
                    : locale === 'en'
                      ? 'Exam date'
                      : '考试日'}
                </span>
                <input
                  type="date"
                  data-testid="fsrs-exam-date-input"
                  value={examDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setExamDate(val);
                    saveCourseExamDate(activeCourse.meta.id, val);
                  }}
                  className="bg-transparent text-[11px] text-foreground focus:outline-none cursor-pointer"
                />
                {examDate && (
                  <button
                    type="button"
                    data-testid="fsrs-exam-date-clear-btn"
                    aria-label={locale === 'en' ? 'Clear exam date' : '清除考试日期'}
                    title={locale === 'en' ? 'Clear exam date' : '清除考试日期'}
                    onClick={(e) => {
                      e.preventDefault();
                      setExamDate('');
                      saveCourseExamDate(activeCourse.meta.id, '');
                    }}
                    className="inline-flex h-4 w-4 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                )}
              </label>
            )}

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
              {locale === 'en' ? 'New Card' : '新建闪卡'}
            </Button>
          </div>
        </div>
      </div>

      {/* Scoped Collection / Flagged Review Banner OR Unit Multi-Selector */}
      {scopedConceptSet ? (
        <section
          data-testid="flashcard-scope-banner"
          className="rounded-xl border border-primary/35 bg-primary-soft/35 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-primary">
              <Bookmark className="h-4 w-4 shrink-0 fill-current" strokeWidth={1.75} />
              <span>
                {locale === 'en' ? (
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
                ? locale === 'en'
                  ? 'Restore Full Course'
                  : '恢复全课复习'
                : locale === 'en'
                  ? 'Restore All Sections'
                  : '恢复全部单元'}
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-primary/15 pt-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-[11px] text-muted-foreground">
                {locale === 'en' ? 'Card type:' : '卡片类型:'}
              </span>
              {cardTypeOptions.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setCardTypeFilter(k);
                    setFlipped(false);
                  }}
                  className={cn(
                    'rounded px-2 py-0.5 text-[11px] transition-colors cursor-pointer',
                    cardTypeFilter === k
                      ? 'bg-primary text-primary-foreground font-medium'
                      : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                  )}
                >
                  {getCardTypeFilterLabel(k, locale, t)}
                </button>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <section className="rounded-xl border border-border bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Layers className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
            {locale === 'en'
              ? 'Filter Study Scope by Unit (multi-select)'
              : '按单元划分背诵范围（可多选）'}
          </div>
          <div className="flex items-center gap-1.5">
            {hasWeakModules && (
              <Button size="xs" variant="outline" onClick={selectWeakModules}>
                {locale === 'en' ? 'Weak Units Only' : '仅选含薄弱点单元'}
              </Button>
            )}
            {selectedModuleIds.length > 0 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setSelectedModuleIds([]);
                  setFlipped(false);
                }}
              >
                {isCourseKb
                  ? locale === 'en'
                    ? `All Units (${activeCourse.modules.length})`
                    : `恢复全课 (${activeCourse.modules.length} 单元)`
                  : locale === 'en'
                    ? `All Sections (${activeCourse.modules.length})`
                    : `全部单元 (${activeCourse.modules.length})`}
              </Button>
            )}
          </div>
        </div>

        {/* Selectable Unit Chips */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedModuleIds([]);
              setFlipped(false);
            }}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors cursor-pointer tabular-nums',
              selectedModuleIds.length === 0
                ? 'border-primary bg-primary-soft text-primary font-medium'
                : 'border-border bg-surface-subtle text-muted-foreground hover:text-foreground',
            )}
          >
            {selectedModuleIds.length === 0 && <Check className="h-3.5 w-3.5" strokeWidth={1.75} />}
            <span>{locale === 'en' ? 'All Units' : '全部单元'}</span>
            <span className="opacity-75">({fsrsCards.length})</span>
          </button>

          {moduleStats.map((mod) => {
            const checked = selectedModuleIds.includes(mod.id);
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => toggleModuleSelection(mod.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors cursor-pointer tabular-nums',
                  checked
                    ? 'border-primary bg-primary-soft text-primary font-medium ring-1 ring-primary/25'
                    : 'border-border bg-surface-subtle/75 text-foreground/85 hover:border-primary/40 hover:bg-surface-subtle',
                )}
              >
                <span
                  className={cn(
                    'inline-flex h-3.5 w-3.5 items-center justify-center rounded border',
                    checked
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border-strong bg-background',
                  )}
                >
                  {checked && <Check className="h-2.5 w-2.5" strokeWidth={1.75} />}
                </span>
                <span className="font-mono text-[11px] opacity-75">
                  {mod.week ? `W${mod.week}` : `U${mod.order}`}
                </span>
                <span>{pickText(mod.title)}</span>
                <span className="text-[11px] text-muted-foreground">
                  {mod.dueCards}/{mod.totalCards}
                </span>
              </button>
            );
          })}
        </div>

        {/* Card Type Sub-Filter */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-[11px] text-muted-foreground">
              {locale === 'en' ? 'Card type:' : '卡片类型:'}
            </span>
            {cardTypeOptions.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setCardTypeFilter(k);
                  setFlipped(false);
                }}
                className={cn(
                  'rounded px-2 py-0.5 text-[11px] transition-colors cursor-pointer',
                  cardTypeFilter === k
                    ? 'bg-primary text-primary-foreground font-medium'
                    : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                )}
              >
                {getCardTypeFilterLabel(k, locale, t)}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {selectedModuleIds.length === 0
              ? locale === 'en'
                ? `Scope: All ${activeCourse.modules.length} units`
                : `当前范围：全部 ${activeCourse.modules.length} 个单元`
              : locale === 'en'
                ? `Scope: ${selectedModuleIds.length} units · ${unitScopedCards.length} cards`
                : `当前范围：已选 ${selectedModuleIds.length} 个单元 · 共 ${unitScopedCards.length} 张卡`}
          </span>
        </div>
      </section>
      )}

      {/* Paused Personal Cards Recovery Strip */}
      {pausedCards.length > 0 && (
        <div
          data-testid="fsrs-paused-cards-strip"
          className="rounded-xl border border-border bg-surface-subtle/50 px-3.5 py-2.5 text-xs space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <PauseCircle className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
              <span>
                {locale === 'en'
                  ? `${pausedCards.length} paused personal card${pausedCards.length > 1 ? 's' : ''}`
                  : `已暂停 ${pausedCards.length} 张个人闪卡`}
              </span>
            </span>
            <button
              type="button"
              data-testid="fsrs-resume-all-paused-btn"
              onClick={() => {
                void Promise.all(
                  pausedCards.map((c) => updateCustomFsrsCard(c.id, { paused: false })),
                ).then(() =>
                  showToast(
                    locale === 'en' ? 'Resumed all paused cards' : '已恢复全部暂停闪卡',
                  ),
                );
              }}
              className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
            >
              {locale === 'en' ? 'Resume All' : '全部恢复'}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {pausedCards.slice(0, 6).map((card) => (
              <span
                key={card.id}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground"
              >
                <span className="max-w-[180px] truncate text-foreground">{card.title}</span>
                <button
                  type="button"
                  data-testid={`fsrs-resume-card-${card.id}`}
                  onClick={() => {
                    void updateCustomFsrsCard(card.id, { paused: false });
                    showToast(
                      locale === 'en'
                        ? `Resumed "${card.title}"`
                        : `已恢复「${card.title}」`,
                    );
                  }}
                  className="font-medium text-primary hover:underline cursor-pointer"
                >
                  {locale === 'en' ? 'Resume' : '恢复'}
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Session Progress */}
      {customFormOpen && (
        <form
          data-testid="fsrs-custom-card-form"
          onSubmit={(e) => void handleSaveCustomCard(e)}
          className="rounded-xl border border-border-strong bg-surface p-4 space-y-2.5 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground">
              {editingCustomId
                ? locale === 'en'
                  ? 'Edit Personal Flashcard'
                  : '编辑个人闪卡'
                : locale === 'en'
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
            placeholder={locale === 'en' ? 'Card title (optional)...' : '卡片标题（可选）…'}
            className="h-8 w-full rounded-md border border-border bg-surface-subtle/50 px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
          />
          <textarea
            rows={2}
            required
            value={customFront}
            onChange={(e) => setCustomFront(e.target.value)}
            placeholder={locale === 'en' ? 'Front prompt / question...' : '正面提问 / 挖空提示…'}
            className="w-full rounded-md border border-border bg-surface-subtle/50 px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
          />
          <textarea
            rows={2}
            required
            value={customBack}
            onChange={(e) => setCustomBack(e.target.value)}
            placeholder={locale === 'en' ? 'Back answer / explanation...' : '背面答案 / 要点解析…'}
            className="w-full rounded-md border border-border bg-surface-subtle/50 px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" size="xs" variant="ghost" onClick={() => setCustomFormOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" size="xs" variant="default" data-testid="fsrs-custom-card-save">
              <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
              {locale === 'en' ? 'Save Card' : '保存闪卡'}
            </Button>
          </div>
        </form>
      )}

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
          <span>
            {locale === 'en'
              ? `Reviewed ${sessionDoneCount} this session`
              : `本轮已完成 ${sessionDoneCount} 张`}
          </span>
          <span>
            {locale === 'en'
              ? `${queue.length} remaining in queue`
              : `当前范围队列剩余 ${queue.length} 张`}
          </span>
        </div>
        <Progress value={pct} />
      </div>

      {/* Active Flashcard */}
      {!currentCard ? (
        <div className="rounded-2xl border border-border bg-surface p-10 text-center space-y-3">
          <CheckCircle2 className="mx-auto h-10 w-10 text-sem-ok" strokeWidth={1.75} />
          <h2 className="text-lg font-semibold">
            {sessionDoneCount > 0 ? t('flashcards.sessionComplete') : t('flashcards.emptyQueue')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {sessionDoneCount > 0
              ? locale === 'en'
                ? `You completed ${sessionDoneCount} card(s) this session. All due cards in the selected scope are now scheduled on your FSRS curve — switch to "All in Scope" to practice ahead, or choose other units.`
                : `本轮已完成 ${sessionDoneCount} 张卡片复习！当前选定单元中的到期卡片均已按 FSRS 遗忘曲线排入后续计划。你可以切换「当前范围全部」提前加练，或勾选其他单元。`
              : locale === 'en'
                ? 'All due cards in the selected units are scheduled on the FSRS curve. Switch to "All in Scope" to practice ahead, or select other units.'
                : '当前选定单元中的到期卡片均已按 FSRS 遗忘曲线排入后续计划。你可以切换「当前范围全部」提前加练，或勾选其他单元。'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {scope === 'due' && unitScopedCards.length > 0 && (
              <Button variant="soft" onClick={() => setScope('all')}>
                {locale === 'en'
                  ? `Preview all ${unitScopedCards.length} cards in scope`
                  : `提前浏览本范围全部 ${unitScopedCards.length} 张卡`}
              </Button>
            )}
            {scopedConceptSet ? (
              <Button
                variant="outline"
                onClick={() => {
                  setFlipped(false);
                  navigate({ view: 'flashcards' });
                }}
              >
                {isCourseKb
                  ? locale === 'en'
                    ? 'Restore Full Course'
                    : '恢复全课复习'
                  : locale === 'en'
                    ? 'Restore All Sections'
                    : '恢复全部单元'}
              </Button>
            ) : (
              selectedModuleIds.length > 0 && (
                <Button variant="outline" onClick={() => setSelectedModuleIds([])}>
                  {locale === 'en' ? 'Switch to All Units' : '切换到全部单元'}
                </Button>
              )
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-surface overflow-hidden">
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
              {(currentCard.priorityBoost ?? 0) > 0 && (
                <span
                  data-testid="fsrs-priority-boost-pill"
                  title={[
                    currentCard.boostReason ||
                      (locale === 'en'
                        ? 'Weak concept priority boost'
                        : '薄弱知识点优先强化'),
                    locale === 'en'
                      ? `Auto-clears after ${currentCard.consecutivePassCount ?? 0}/2 consecutive passes`
                      : `连对 ${currentCard.consecutivePassCount ?? 0}/2 次自动解除`,
                  ].join(' · ')}
                  className="inline-flex items-center gap-1 rounded-full border border-sem-warn/45 bg-sem-warn-soft/55 px-2 py-0.5 text-[11px] font-medium text-sem-warn tabular-nums whitespace-nowrap"
                >
                  <Zap className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                  <span>
                    {locale === 'en'
                      ? `Priority Boost +${currentCard.priorityBoost}`
                      : `优先强化 +${currentCard.priorityBoost}`}
                  </span>
                </span>
              )}
              <span className="text-xs font-medium text-muted-foreground">
                {currentCardTitle}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {currentCard.id.includes(':custom:') && (
                <>
                  <button
                    type="button"
                    title={locale === 'en' ? 'Edit custom card' : '编辑此自定义闪卡'}
                    onClick={() => {
                      setEditingCustomId(currentCard.id);
                      setCustomTitle(currentCard.title);
                      setCustomFront(currentCard.frontHtml.replace(/<[^>]+>/g, ' ').trim());
                      setCustomBack(currentCard.backHtml.replace(/<[^>]+>/g, ' ').trim());
                      setCustomFormOpen(true);
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    title={locale === 'en' ? 'Pause card' : '暂停此闪卡'}
                    onClick={() => {
                      void updateCustomFsrsCard(currentCard.id, { paused: true });
                      setFlipped(false);
                      showToast(locale === 'en' ? 'Paused custom card' : '已暂停该个人闪卡');
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <PauseCircle className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    title={locale === 'en' ? 'Delete custom card' : '删除此自定义闪卡'}
                    onClick={() => {
                      void deleteCustomFsrsCard(currentCard.id);
                      setFlipped(false);
                      showToast(locale === 'en' ? 'Deleted custom card' : '已删除该个人闪卡');
                    }}
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:text-sem-core cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </>
              )}
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {locale === 'en'
                  ? `Reviewed ${currentCard.reps}×`
                  : `已复习 ${currentCard.reps} 次`}
              </span>
              {currentCard.conceptId && activeCourse.concepts[currentCard.conceptId] && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => openConceptDrawer(currentCard.conceptId)}
                >
                  <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {locale === 'en' ? 'Concept Card' : '原知识卡'}
                </Button>
              )}
            </div>
          </div>

          {/* Front Prompt */}
          <div className="p-6 sm:p-8 min-h-[180px]">
            <p className="mb-3 text-[11px] font-semibold text-muted-foreground">
              {locale === 'en' ? 'Front · Prompt' : '正面提问 · Prompt'}
            </p>
            <RichHtml html={currentCard.frontHtml} />
          </div>

          {/* Back Answer */}
          {flipped ? (
            <div className="border-t border-border bg-surface-subtle/35 p-6 sm:p-8 space-y-6">
              <div>
                <p className="mb-3 text-[11px] font-semibold text-primary">
                  {locale === 'en' ? 'Back · Reference Recall' : '背面核对 · Reference Recall'}
                </p>
                <RichHtml html={currentCard.backHtml} />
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
                  return (
                    <button
                      key={g.key}
                      type="button"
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
                        {formatLocalizedRelativeDue(g.dueAt, previewNowMs, locale)}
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
                  ? locale === 'en'
                    ? `Recall mentally, then flip to check (${flipKeyLabel})`
                    : `先在脑中完整复述，然后翻面核对 (${flipKeyLabel})`
                  : locale === 'en'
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
