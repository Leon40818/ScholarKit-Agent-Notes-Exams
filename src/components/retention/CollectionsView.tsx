import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  FileCheck2,
  Filter,
  Flag,
  FlagOff,
  FolderPlus,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CompiledQuestion } from '@schema/index';
import type { CollectionAccent } from '@/engine/db';
import { DEFAULT_COLLECTION_NAME, useConceptFilter, useStudy } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import { useListView } from '@/hooks/useListView';
import { ConceptFilterBar } from '@/components/study/ConceptFilterBar';
import { KnowledgeCard } from '@/components/study/KnowledgeCard';
import {
  DateFilterSortBar,
  type DateSortOption,
} from '@/components/retention/DateFilterSortBar';
import {
  DEFAULT_CONCEPT_FILTER,
  cloneConceptFilter,
  evaluateConceptFilter,
} from '@/lib/concept-filter';
import {
  DEFAULT_DATE_RANGE_FILTER,
  compareOptionalTimestamps,
  formatShortRelativeDate,
  getDateGroupBucket,
  matchesDateRange,
  type DateRangeFilterState,
} from '@/lib/date-filter';
import { FLAG_COLORS, FLAG_META, type FlagColor } from '@/lib/flags';
import { masteryToScore } from '@/lib/mastery';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export const ALL_COLLECTED_VIEW_ID = '__all_collected__';
export const ALL_FLAGGED_VIEW_ID = '__all_flagged__';

type CollectionSortMode = 'chapter' | 'recent' | 'oldest' | 'lowest_mastery';

const COLLECTION_SORT_OPTIONS_COLLECTED: readonly DateSortOption<CollectionSortMode>[] = [
  { value: 'chapter', labelZh: '按章节顺序', labelEn: 'Chapter order' },
  { value: 'recent', labelZh: '最近收藏优先', labelEn: 'Recently saved first' },
  { value: 'oldest', labelZh: '最早收藏优先', labelEn: 'Earliest saved first' },
  { value: 'lowest_mastery', labelZh: '掌握度最低优先', labelEn: 'Lowest mastery' },
];

const COLLECTION_SORT_OPTIONS_FLAGGED: readonly DateSortOption<CollectionSortMode>[] = [
  { value: 'chapter', labelZh: '按章节顺序', labelEn: 'Chapter order' },
  { value: 'recent', labelZh: '最近标旗优先', labelEn: 'Recently flagged first' },
  { value: 'oldest', labelZh: '最早标旗优先', labelEn: 'Earliest flagged first' },
  { value: 'lowest_mastery', labelZh: '掌握度最低优先', labelEn: 'Lowest mastery' },
];

const ACCENT_OPTIONS: Array<{
  key: CollectionAccent;
  dotClass: string;
}> = [
  { key: 'primary', dotClass: 'bg-primary' },
  { key: 'core', dotClass: 'bg-sem-core' },
  { key: 'warn', dotClass: 'bg-sem-warn' },
  { key: 'ok', dotClass: 'bg-sem-ok' },
  { key: 'l4', dotClass: 'bg-sem-l4' },
];

const ACCENT_DOT_MAP: Record<CollectionAccent, string> = {
  primary: 'bg-primary',
  core: 'bg-sem-core',
  warn: 'bg-sem-warn',
  ok: 'bg-sem-ok',
  l4: 'bg-sem-l4',
};

function getAccentLabel(key: CollectionAccent, locale: UiLocale): string {
  switch (key) {
    case 'primary':
      return locale === 'en' ? 'Indigo' : '靛蓝';
    case 'core':
      return locale === 'en' ? 'Coral Red' : '珊瑚红';
    case 'warn':
      return locale === 'en' ? 'Amber Gold' : '琥珀金';
    case 'ok':
      return locale === 'en' ? 'Emerald' : '翠绿';
    case 'l4':
      return locale === 'en' ? 'Teal' : '青碧';
  }
}

function getFlagLabel(color: FlagColor, locale: UiLocale): string {
  switch (color) {
    case 'red':
      return locale === 'en' ? 'Red Flag' : '红旗';
    case 'yellow':
      return locale === 'en' ? 'Yellow Flag' : '黄旗';
    case 'green':
      return locale === 'en' ? 'Green Flag' : '绿旗';
    case 'blue':
      return locale === 'en' ? 'Blue Flag' : '蓝旗';
    case 'purple':
      return locale === 'en' ? 'Purple Flag' : '紫旗';
  }
}

function getFlagShortLabel(color: FlagColor, locale: UiLocale): string {
  switch (color) {
    case 'red':
      return locale === 'en' ? 'Red' : '红';
    case 'yellow':
      return locale === 'en' ? 'Yellow' : '黄';
    case 'green':
      return locale === 'en' ? 'Green' : '绿';
    case 'blue':
      return locale === 'en' ? 'Blue' : '蓝';
    case 'purple':
      return locale === 'en' ? 'Purple' : '紫';
  }
}

function getCollectionDisplayName(
  col: { name: string; isDefault?: boolean },
  locale: UiLocale,
): string {
  if (col.isDefault && col.name === DEFAULT_COLLECTION_NAME) {
    return locale === 'en' ? 'Key Bookmarks' : col.name;
  }
  return col.name;
}

export function CollectionsView() {
  const { locale, t, pickText } = useI18n();
  const {
    activeCourse,
    route,
    navigate,
    collections,
    conceptProgress,
    getConceptStatus,
    collectedConceptIds,
    flaggedConceptIds,
    flaggedCountByColor,
    getConceptFlag,
    setConceptFlag,
    getConceptCollectionIds,
    toggleConceptInCollection,
    createCollection,
    renameCollection,
    deleteCollection,
    fsrsCards,
    openAiTutor,
    clozeEnabled,
    toggleClozeEnabled,
    clozeRevealSignal,
    clozeHideSignal,
    triggerRevealAllCloze,
    triggerHideAllCloze,
  } = useStudy();
  const {
    conceptFilter,
    setConceptFilter,
    resetConceptFilter,
    filterEnabled,
    setFilterEnabled,
    toggleFilterEnabled,
    hasConfiguredFilters,
    isConceptFilterActive,
    filterBarOpen,
    toggleFilterBar,
    activeFilterFacetCount,
    courseFilterEnv,
  } = useConceptFilter();

  const resolveSelectedGroup = (requested?: string): string => {
    if (!requested || requested === ALL_COLLECTED_VIEW_ID) return ALL_COLLECTED_VIEW_ID;
    if (requested === 'flagged' || requested === ALL_FLAGGED_VIEW_ID) return ALL_FLAGGED_VIEW_ID;
    if (collections.some((c) => c.id === requested)) return requested;
    return ALL_COLLECTED_VIEW_ID;
  };

  const initialRequestedId = route.view === 'collections' ? route.collectionId : undefined;
  const [selectedId, setSelectedId] = useState<string>(() =>
    resolveSelectedGroup(initialRequestedId),
  );

  // Inline create collection form state
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createAccent, setCreateAccent] = useState<CollectionAccent>('primary');
  const [submittingCreate, setSubmittingCreate] = useState(false);

  // Inline rename & inline delete confirmation state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editAccent, setEditAccent] = useState<CollectionAccent>('primary');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [dateFilter, setDateFilter] = useState<DateRangeFilterState>(() => ({
    ...DEFAULT_DATE_RANGE_FILTER,
  }));
  const [sortMode, setSortMode] = useState<CollectionSortMode>('chapter');

  // Keep selectedId in sync when route.collectionId updates externally (e.g. from Dashboard pills)
  useEffect(() => {
    if (route.view !== 'collections') return;
    if (route.collectionId) {
      setSelectedId(resolveSelectedGroup(route.collectionId));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.view, route.view === 'collections' ? route.collectionId : undefined]);

  // Reset local selection & inline forms cleanly whenever active course changes
  useEffect(() => {
    setSelectedId(ALL_COLLECTED_VIEW_ID);
    setCreateOpen(false);
    setCreateName('');
    setEditingId(null);
    setConfirmDeleteId(null);
    setDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
  }, [activeCourse.meta.id]);

  // Reset if selected custom collection was removed or course switched
  useEffect(() => {
    if (
      selectedId !== ALL_COLLECTED_VIEW_ID &&
      selectedId !== ALL_FLAGGED_VIEW_ID &&
      !collections.some((c) => c.id === selectedId)
    ) {
      setSelectedId(ALL_COLLECTED_VIEW_ID);
    }
  }, [selectedId, collections]);

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === selectedId) ?? null,
    [collections, selectedId],
  );

  const isVirtualCollected = selectedId === ALL_COLLECTED_VIEW_ID;
  const isVirtualFlagged = selectedId === ALL_FLAGGED_VIEW_ID;

  const activeGroupName = isVirtualCollected
    ? locale === 'en'
      ? 'All Collected'
      : '全部已收藏'
    : isVirtualFlagged
      ? locale === 'en'
        ? 'All Flagged'
        : '全部已标旗'
      : activeCollection
        ? getCollectionDisplayName(activeCollection, locale)
        : locale === 'en'
          ? 'Key Bookmarks'
          : '重点收藏';

  // Concept order index from course modules for deterministic editorial ordering
  const conceptOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 0;
    for (const mod of activeCourse.modules) {
      for (const cid of mod.conceptIds) {
        if (!map.has(cid)) map.set(cid, idx++);
      }
    }
    for (const cid of Object.keys(activeCourse.concepts)) {
      if (!map.has(cid)) map.set(cid, idx++);
    }
    return map;
  }, [activeCourse.modules, activeCourse.concepts]);

  const moduleMetaMap = useMemo(() => {
    const map = new Map<
      string,
      { order: number; week?: number; title: { en: string; zh: string } }
    >();
    for (const mod of activeCourse.modules) {
      map.set(mod.meta.id, {
        order: mod.meta.order,
        week: mod.meta.week,
        title: mod.meta.title,
      });
    }
    return map;
  }, [activeCourse.modules]);

  const collectionLookup = useMemo(() => {
    const map = new Map(collections.map((c) => [c.id, c]));
    return map;
  }, [collections]);

  const activeIds = useMemo(() => {
    if (isVirtualCollected) return collectedConceptIds;
    if (isVirtualFlagged) return flaggedConceptIds;
    const raw = activeCollection?.conceptIds ?? [];
    return [...raw]
      .filter((cid) => Boolean(activeCourse.concepts[cid]))
      .sort((a, b) => (conceptOrderMap.get(a) ?? 9999) - (conceptOrderMap.get(b) ?? 9999));
  }, [
    isVirtualCollected,
    isVirtualFlagged,
    collectedConceptIds,
    flaggedConceptIds,
    activeCollection,
    activeCourse.concepts,
    conceptOrderMap,
  ]);

  // Ignore collectionIds facet inside collection scope so switching views never causes ghost zero matches
  const scopedFilter = useMemo(
    () =>
      conceptFilter.collectionIds.length > 0
        ? { ...conceptFilter, collectionIds: [] }
        : conceptFilter,
    [conceptFilter],
  );

  const groupFlagCounts = useMemo(() => {
    const counts: Record<FlagColor, number> = {
      red: 0,
      yellow: 0,
      green: 0,
      blue: 0,
      purple: 0,
    };
    for (const cid of activeIds) {
      const color = getConceptFlag(cid);
      if (color) counts[color]++;
    }
    return counts;
  }, [activeIds, getConceptFlag]);

  // Resolve timestamp for each concept in current scope (custom collection / all collected / all flagged)
  const itemTimestampMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const cid of activeIds) {
      const progress = conceptProgress[cid];
      if (isVirtualFlagged) {
        const ts = progress?.flaggedAt ?? progress?.updatedAt;
        if (ts) map.set(cid, ts);
      } else if (activeCollection) {
        const ts =
          activeCollection.addedAtByConcept?.[cid] ??
          activeCollection.updatedAt ??
          progress?.updatedAt;
        if (ts) map.set(cid, ts);
      } else {
        // Virtual "All Collected": pick latest added timestamp across containing collections
        let latestTs: string | undefined;
        for (const col of collections) {
          if (!col.conceptIds.includes(cid)) continue;
          const candidate = col.addedAtByConcept?.[cid] ?? col.updatedAt;
          if (candidate && (!latestTs || candidate > latestTs)) {
            latestTs = candidate;
          }
        }
        const fallback = latestTs ?? progress?.updatedAt;
        if (fallback) map.set(cid, fallback);
      }
    }
    return map;
  }, [activeIds, conceptProgress, isVirtualFlagged, activeCollection, collections]);

  const visibleIds = useMemo(() => {
    const filtered = activeIds.filter((cid) => {
      if (filterEnabled && !evaluateConceptFilter(cid, scopedFilter, courseFilterEnv)) {
        return false;
      }
      if (!matchesDateRange(itemTimestampMap.get(cid), dateFilter)) {
        return false;
      }
      return true;
    });

    if (sortMode === 'chapter') {
      return filtered;
    }

    return [...filtered].sort((a, b) => {
      if (sortMode === 'recent') {
        const diff = compareOptionalTimestamps(
          itemTimestampMap.get(a),
          itemTimestampMap.get(b),
          'desc',
        );
        return diff !== 0 ? diff : (conceptOrderMap.get(a) ?? 9999) - (conceptOrderMap.get(b) ?? 9999);
      }
      if (sortMode === 'oldest') {
        const diff = compareOptionalTimestamps(
          itemTimestampMap.get(a),
          itemTimestampMap.get(b),
          'asc',
        );
        return diff !== 0 ? diff : (conceptOrderMap.get(a) ?? 9999) - (conceptOrderMap.get(b) ?? 9999);
      }
      const sa = masteryToScore(getConceptStatus(a));
      const sb = masteryToScore(getConceptStatus(b));
      const rankA = sa === 0 ? 6 : sa;
      const rankB = sb === 0 ? 6 : sb;
      if (rankA !== rankB) return rankA - rankB;
      return (conceptOrderMap.get(a) ?? 9999) - (conceptOrderMap.get(b) ?? 9999);
    });
  }, [
    activeIds,
    filterEnabled,
    scopedFilter,
    courseFilterEnv,
    itemTimestampMap,
    dateFilter,
    sortMode,
    conceptOrderMap,
    getConceptStatus,
  ]);

  const visibleIdSet = useMemo(() => new Set(visibleIds), [visibleIds]);

  // Derive FSRS cards & exam questions strictly from filtered visibleIds
  const matchingFsrsCards = useMemo(
    () => fsrsCards.filter((card) => Boolean(card.conceptId && visibleIdSet.has(card.conceptId))),
    [fsrsCards, visibleIdSet],
  );

  const matchingExamQuestions = useMemo(() => {
    const seen = new Set<string>();
    const matched: CompiledQuestion[] = [];
    for (const exam of activeCourse.exams) {
      for (const q of exam.questions) {
        const key = `${exam.id}:${q.id}`;
        if (seen.has(key)) continue;
        if (q.conceptIds.some((cid) => visibleIdSet.has(cid))) {
          seen.add(key);
          matched.push(q);
        }
      }
    }
    return matched;
  }, [activeCourse.exams, visibleIdSet]);

  const handleSelectGroup = (id: string) => {
    setSelectedId(id);
    setEditingId(null);
    setConfirmDeleteId(null);
  };

  const handleQuickColorFlagChip = (color: FlagColor) => {
    setSelectedId(ALL_FLAGGED_VIEW_ID);
    setEditingId(null);
    setConfirmDeleteId(null);
    setFilterEnabled(true);
    setConceptFilter((prev) => {
      const alreadySingle =
        prev.flagMode === 'colors' &&
        prev.flagColors.length === 1 &&
        prev.flagColors[0] === color;
      if (alreadySingle) {
        return { ...prev, flagMode: 'any', flagColors: [] };
      }
      return {
        ...cloneConceptFilter(DEFAULT_CONCEPT_FILTER),
        flagMode: 'colors',
        flagColors: [color],
      };
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = createName.trim();
    if (!trimmed || submittingCreate) return;
    setSubmittingCreate(true);
    try {
      const created = await createCollection(trimmed, createAccent);
      setCreateName('');
      setCreateAccent('primary');
      setCreateOpen(false);
      handleSelectGroup(created.id);
    } finally {
      setSubmittingCreate(false);
    }
  };

  const startRename = () => {
    if (!activeCollection) return;
    setConfirmDeleteId(null);
    setEditingId(activeCollection.id);
    setEditName(activeCollection.name);
    setEditAccent(activeCollection.accent ?? 'primary');
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId || !editName.trim()) return;
    await renameCollection(editingId, editName.trim(), editAccent);
    setEditingId(null);
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteId) return;
    const toDelete = confirmDeleteId;
    setConfirmDeleteId(null);
    setEditingId(null);
    setSelectedId(ALL_COLLECTED_VIEW_ID);
    await deleteCollection(toDelete);
  };

  const launchScopedFsrs = (targetIds: string[] = visibleIds) => {
    if (matchingFsrsCards.length === 0 || targetIds.length === 0) return;
    navigate({
      view: 'flashcards',
      conceptIds: targetIds,
      scopeLabel:
        visibleIds.length < activeIds.length
          ? locale === 'en'
            ? `${activeGroupName} · Filtered (${targetIds.length})`
            : `${activeGroupName} · 已筛选 (${targetIds.length})`
          : activeGroupName,
    });
  };

  const launchScopedExam = (
    _targetIds: string[] = visibleIds,
    questions: CompiledQuestion[] = matchingExamQuestions,
  ) => {
    if (questions.length === 0 || activeCourse.exams.length === 0) return;
    navigate({
      view: 'exam',
      examId: activeCourse.exams[0].id,
      customTitle:
        locale === 'en'
          ? `Focused Review · ${activeGroupName} (${questions.length} Qs)`
          : `重点复习 · ${activeGroupName} (${questions.length} 题)`,
      customQuestions: questions,
    });
  };

  const launchScopedAiReview = (targetIds: string[] = visibleIds) => {
    if (targetIds.length === 0) return;
    openAiTutor({
      conceptIds: targetIds,
      promptModeId: 'exam_trap',
      sourceLabel:
        locale === 'en'
          ? `${activeGroupName} Focused Review`
          : `${activeGroupName} 集中复盘`,
      promptPreset:
        locale === 'en'
          ? `Conduct a focused review of the ${targetIds.length} filtered concepts in "${activeGroupName}", summarizing core distinctions, high-frequency exam pitfalls, and quick-recall takeaways.`
          : `请针对「${activeGroupName}」中筛选出的 ${targetIds.length} 个知识点进行集中复盘，归纳核心差异、高频易错点与速记要点。`,
      autoSubmit: true,
    });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-16">
      {/* Page Header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
            <Bookmark className="h-4 w-4" strokeWidth={1.75} />
            {locale === 'en'
              ? 'Custom Collections & Flagged Concepts Studio'
              : '多分组自定义收藏夹与标旗定位工作台'}
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
            {locale === 'en' ? 'My Collections' : '我的收藏夹'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {locale === 'en'
              ? 'Organize high-yield topics, easily confused concepts, and cram lists into custom groups, then launch scoped flashcards or targeted exams in one click.'
              : '将高频考点、易混概念与考前冲刺清单按主题分组归档，一键发起本组记忆卡抽背或按考点组卷刷题。'}
          </p>
        </div>

        <Button
          size="sm"
          variant="outline"
          data-testid="collections-new-btn"
          onClick={() => setCreateOpen((v) => !v)}
        >
          {createOpen ? (
            <>
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              {locale === 'en' ? 'Cancel' : '取消新建'}
            </>
          ) : (
            <>
              <FolderPlus className="h-4 w-4" strokeWidth={1.75} />
              {locale === 'en' ? 'New Collection' : '新建收藏夹'}
            </>
          )}
        </Button>
      </header>

      {/* Inline Create Collection Form */}
      {createOpen && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          data-testid="collections-create-form"
          className="rounded-xl border border-primary/30 bg-primary-soft/25 p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-primary">
            {locale === 'en' ? 'Create Custom Collection' : '新建自定义收藏夹'}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  e.nativeEvent.stopPropagation();
                  setCreateOpen(false);
                }
              }}
              placeholder={
                locale === 'en'
                  ? 'e.g., Midterm Key Questions, SQL Pitfalls, Normalization...'
                  : '例如：期中必考大题、SQL 易错点、规范化推导...'
              }
              maxLength={36}
              autoFocus
              className="h-8 min-w-[220px] flex-1 rounded-md border border-border bg-surface px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            <div className="flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1">
              <span className="text-[11px] text-muted-foreground">
                {locale === 'en' ? 'Color:' : '色标:'}
              </span>
              {ACCENT_OPTIONS.map((opt) => {
                const optLabel = getAccentLabel(opt.key, locale);
                return (
                  <button
                    key={opt.key}
                    type="button"
                    title={optLabel}
                    aria-label={
                      locale === 'en' ? `Select color ${optLabel}` : `选择色标 ${optLabel}`
                    }
                    aria-pressed={createAccent === opt.key}
                    onClick={() => setCreateAccent(opt.key)}
                    className={cn(
                      'flex h-4 w-4 items-center justify-center rounded-full transition-transform cursor-pointer',
                      opt.dotClass,
                      createAccent === opt.key
                        ? 'ring-2 ring-foreground/60 ring-offset-1 ring-offset-surface scale-110'
                        : 'opacity-70 hover:opacity-100',
                    )}
                  >
                    {createAccent === opt.key && (
                      <Check
                        className="h-2.5 w-2.5 text-white dark:text-background"
                        strokeWidth={1.75}
                      />
                    )}
                  </button>
                );
              })}
            </div>
            <Button
              type="submit"
              size="sm"
              disabled={!createName.trim() || submittingCreate}
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              {locale === 'en' ? 'Create' : '创建'}
            </Button>
          </div>
        </form>
      )}

      {/* Group Strip: Virtual Views + Custom Collections */}
      <section
        data-testid="collections-group-strip"
        className="rounded-xl border border-border bg-surface p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          {/* Virtual: All Collected */}
          <button
            type="button"
            data-testid="collection-tab-all-collected"
            onClick={() => handleSelectGroup(ALL_COLLECTED_VIEW_ID)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors cursor-pointer tabular-nums',
              isVirtualCollected
                ? 'border-primary bg-primary-soft text-primary font-semibold shadow-xs'
                : 'border-border bg-surface-subtle/70 text-foreground/85 hover:border-primary/40',
            )}
          >
            <Bookmark className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{locale === 'en' ? 'All Collected' : '全部已收藏'}</span>
            <span className="font-mono text-[11px] opacity-80">
              ({collectedConceptIds.length})
            </span>
          </button>

          {/* Virtual: All Flagged */}
          <button
            type="button"
            data-testid="collection-tab-all-flagged"
            onClick={() => handleSelectGroup(ALL_FLAGGED_VIEW_ID)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors cursor-pointer tabular-nums',
              isVirtualFlagged
                ? 'border-sem-warn/60 bg-sem-warn-soft text-sem-warn font-semibold shadow-xs'
                : 'border-border bg-surface-subtle/70 text-foreground/85 hover:border-sem-warn/50',
            )}
          >
            <Flag className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{locale === 'en' ? 'All Flagged' : '全部已标旗'}</span>
            <span className="font-mono text-[11px] opacity-80">
              ({flaggedConceptIds.length})
            </span>
          </button>

          <span aria-hidden="true" className="mx-0.5 hidden sm:inline-block h-5 w-px bg-border" />

          {/* Concrete Collections */}
          {collections.map((col) => {
            const active = selectedId === col.id;
            const dotClass = ACCENT_DOT_MAP[col.accent ?? 'primary'];
            return (
              <button
                key={col.id}
                type="button"
                data-collection-id={col.id}
                onClick={() => handleSelectGroup(col.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors cursor-pointer tabular-nums',
                  active
                    ? 'border-primary bg-primary-soft text-primary font-semibold shadow-xs'
                    : 'border-border bg-surface-subtle/50 text-foreground/85 hover:border-primary/40 hover:bg-surface-subtle',
                )}
              >
                <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', dotClass)} />
                <span>{getCollectionDisplayName(col, locale)}</span>
                {col.isDefault && (
                  <span className="rounded bg-surface px-1 text-[10px] font-normal text-muted-foreground">
                    {t('common.default')}
                  </span>
                )}
                <span className="font-mono text-[11px] opacity-80">
                  ({col.conceptIds.length})
                </span>
              </button>
            );
          })}
        </div>

        {/* 5-Color Flag Summary Strip across Course */}
        {flaggedConceptIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2 text-[11px]">
            <span className="text-muted-foreground">
              {locale === 'en' ? 'Filter by flag color:' : '按旗色快速聚焦:'}
            </span>
            {FLAG_COLORS.filter((c) => flaggedCountByColor[c] > 0).map((color) => {
              const meta = FLAG_META[color];
              const isSelected =
                isVirtualFlagged &&
                conceptFilter.flagMode === 'colors' &&
                conceptFilter.flagColors.length === 1 &&
                conceptFilter.flagColors[0] === color;
              return (
                <button
                  key={color}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleQuickColorFlagChip(color)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium transition-colors cursor-pointer tabular-nums',
                    isSelected ? meta.activePillClass : meta.badgeClass,
                  )}
                >
                  <Flag className="h-2.5 w-2.5" strokeWidth={1.75} />
                  <span>{getFlagLabel(color, locale)}</span>
                  <span className="font-mono">{flaggedCountByColor[color]}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Selected Collection Action Bar */}
      <section
        data-testid="collection-action-bar"
        className="rounded-xl border border-border bg-surface p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Title + Inline Rename / Delete */}
          <div className="min-w-0 flex-1">
            {editingId && activeCollection && editingId === activeCollection.id ? (
              <form
                onSubmit={(e) => void handleRenameSubmit(e)}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      e.nativeEvent.stopPropagation();
                      setEditingId(null);
                    }
                  }}
                  maxLength={36}
                  autoFocus
                  className="h-7 w-48 rounded-md border border-primary bg-background px-2.5 text-xs text-foreground focus:outline-none"
                />
                <div className="flex items-center gap-1 rounded-md border border-border bg-surface-subtle px-1.5 py-1">
                  {ACCENT_OPTIONS.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      title={getAccentLabel(opt.key, locale)}
                      aria-label={
                        locale === 'en'
                          ? `Select color ${getAccentLabel(opt.key, locale)}`
                          : `选择色标 ${getAccentLabel(opt.key, locale)}`
                      }
                      onClick={() => setEditAccent(opt.key)}
                      className={cn(
                        'h-3.5 w-3.5 rounded-full cursor-pointer',
                        opt.dotClass,
                        editAccent === opt.key
                          ? 'ring-2 ring-foreground/60 ring-offset-1 ring-offset-surface'
                          : 'opacity-60 hover:opacity-100',
                      )}
                    />
                  ))}
                </div>
                <Button type="submit" size="xs" disabled={!editName.trim()}>
                  {t('common.save')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() => setEditingId(null)}
                >
                  {t('common.cancel')}
                </Button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {activeCollection && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'h-2.5 w-2.5 shrink-0 rounded-full',
                      ACCENT_DOT_MAP[activeCollection.accent ?? 'primary'],
                    )}
                  />
                )}
                {isVirtualFlagged && (
                  <Flag className="h-4 w-4 shrink-0 text-sem-warn" strokeWidth={1.75} />
                )}
                {isVirtualCollected && (
                  <Bookmark className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} />
                )}
                <h2 className="text-base font-semibold text-foreground">{activeGroupName}</h2>
                <Badge variant="neutral" className="font-mono tabular-nums">
                  {locale === 'en'
                    ? `${activeIds.length} concepts`
                    : `${activeIds.length} 个知识点`}
                </Badge>

                {activeCollection && (
                  <div className="flex items-center gap-1">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={startRename}
                      title={
                        locale === 'en'
                          ? 'Rename or change accent color'
                          : '重命名或调整色标'
                      }
                    >
                      <Pencil className="h-3 w-3" strokeWidth={1.75} />
                      {locale === 'en' ? 'Rename' : '重命名'}
                    </Button>

                    {!activeCollection.isDefault &&
                      (confirmDeleteId === activeCollection.id ? (
                        <div className="inline-flex items-center gap-1.5 rounded-md border border-sem-core/40 bg-sem-core-soft/75 px-2 py-0.5 text-[11px]">
                          <span className="font-medium text-sem-core">
                            {locale === 'en' ? 'Delete this collection?' : '确认删除此分组？'}
                          </span>
                          <Button
                            size="xs"
                            variant="destructive"
                            className="h-6 px-2 text-[11px]"
                            onClick={() => void handleConfirmDelete()}
                          >
                            {t('common.confirm')}
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost"
                            className="h-6 px-1.5 text-[11px]"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            {t('common.cancel')}
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="xs"
                          variant="ghost"
                          className="text-muted-foreground hover:text-sem-core"
                          onClick={() => setConfirmDeleteId(activeCollection.id)}
                          title={
                            locale === 'en'
                              ? 'Delete custom collection (concepts themselves are kept)'
                              : '删除自定义收藏夹（不会删除知识点本身）'
                          }
                        >
                          <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                          {t('common.delete')}
                        </Button>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: Launch Scoped FSRS & Scoped Exam */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              data-testid="collection-launch-fsrs"
              disabled={matchingFsrsCards.length === 0}
              onClick={() => launchScopedFsrs()}
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
              {locale === 'en'
                ? `Study Group Flashcards (${matchingFsrsCards.length})`
                : `仅抽本组记忆卡 (${matchingFsrsCards.length} 张)`}
            </Button>
            <Button
              size="sm"
              variant="default"
              data-testid="collection-launch-exam"
              disabled={matchingExamQuestions.length === 0 || activeCourse.exams.length === 0}
              onClick={() => launchScopedExam()}
            >
              <FileCheck2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              {locale === 'en'
                ? `Practice Group Exam (${matchingExamQuestions.length})`
                : `按本组考点组卷刷题 (${matchingExamQuestions.length} 题)`}
            </Button>
          </div>
        </div>

        {/* Sub-bar: Segmented Filter Control + Color Breakdown in Group + Cloze Quick Switch */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex h-7 shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5 text-xs">
              <button
                type="button"
                data-testid="collections-filter-toggle"
                aria-expanded={filterBarOpen}
                onClick={toggleFilterBar}
                title={
                  locale === 'en'
                    ? 'Toggle composable filter panel (shortcut \\)'
                    : '点击展开或收起组合筛选设置面板（快捷键 \\）'
                }
                className={cn(
                  'inline-flex h-full items-center gap-1 rounded-md px-2 text-[11px] whitespace-nowrap transition-colors cursor-pointer',
                  filterBarOpen
                    ? 'bg-surface font-medium text-foreground shadow-xs ring-1 ring-border-strong'
                    : isConceptFilterActive
                      ? 'bg-surface font-medium text-foreground shadow-xs'
                      : 'text-foreground/85 hover:bg-surface hover:text-foreground',
                )}
              >
                <Filter className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>{locale === 'en' ? 'Filter' : '筛选'}</span>
                {activeFilterFacetCount > 0 && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 font-mono text-[10px] font-semibold tabular-nums',
                      filterEnabled
                        ? 'bg-foreground text-background'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {activeFilterFacetCount}
                  </span>
                )}
                {filterBarOpen ? (
                  <ChevronUp className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
                ) : (
                  <ChevronDown className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
                )}
              </button>

              {hasConfiguredFilters && (
                <>
                  <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-border" />
                  <button
                    type="button"
                    data-testid="collections-filter-enable-toggle"
                    aria-pressed={filterEnabled}
                    title={
                      filterEnabled
                        ? locale === 'en'
                          ? 'Filter active — click to pause (keeps selections)'
                          : '当前筛选已启用，点击暂停（保留已选条件）'
                        : locale === 'en'
                          ? 'Filter paused — click to resume'
                          : '当前筛选已暂停，点击重新启用'
                    }
                    onClick={toggleFilterEnabled}
                    className={cn(
                      'inline-flex h-full items-center gap-1 rounded-md px-1.5 text-[11px] whitespace-nowrap transition-colors cursor-pointer',
                      filterEnabled
                        ? 'text-foreground hover:bg-surface font-medium'
                        : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-1.5 w-1.5 shrink-0 rounded-full',
                        filterEnabled ? 'bg-sem-ok' : 'bg-muted-foreground/50',
                      )}
                    />
                    <span>
                      {filterEnabled
                        ? locale === 'en'
                          ? 'Active'
                          : '已启用'
                        : locale === 'en'
                          ? 'Paused'
                          : '已暂停'}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="collections-filter-reset"
                    onClick={() => {
                      resetConceptFilter();
                      setDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
                    }}
                    title={locale === 'en' ? 'Clear all filters' : '清空全部筛选条件'}
                    aria-label={locale === 'en' ? 'Clear all filters' : '清空全部筛选条件'}
                    className="ml-0.5 inline-flex h-full w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-sem-core transition-colors cursor-pointer"
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </>
              )}
            </div>

            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {locale === 'en'
                ? `Showing ${visibleIds.length} / ${activeIds.length}`
                : `显示 ${visibleIds.length} / ${activeIds.length}`}
            </span>

            {FLAG_COLORS.filter((c) => groupFlagCounts[c] > 0).map((color) => {
              const meta = FLAG_META[color];
              return (
                <span
                  key={color}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums',
                    meta.badgeClass,
                  )}
                >
                  <Flag className="h-2.5 w-2.5" strokeWidth={1.75} />
                  {getFlagShortLabel(color, locale)} {groupFlagCounts[color]}
                </span>
              );
            })}
          </div>

          <div className="inline-flex items-center rounded-lg border border-border bg-surface-subtle p-0.5 text-xs">
            <button
              type="button"
              onClick={toggleClozeEnabled}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2 py-0.5 transition-colors cursor-pointer',
                clozeEnabled
                  ? 'bg-surface text-foreground font-medium shadow-xs ring-1 ring-border-strong'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {clozeEnabled ? (
                <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {locale === 'en' ? 'Cloze All' : '全部挖空'}
            </button>
            {clozeEnabled && (
              <>
                <button
                  type="button"
                  onClick={triggerRevealAllCloze}
                  className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  {locale === 'en' ? 'Reveal All' : '全揭晓'}
                </button>
                <button
                  type="button"
                  onClick={triggerHideAllCloze}
                  className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  {locale === 'en' ? 'Hide All' : '全重遮'}
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Dual-State Lightroom Composable Filter Bar (collection scope) */}
      <ConceptFilterBar
        scope="collection"
        conceptIds={activeIds}
        onLaunchFsrs={(ids) => launchScopedFsrs(ids)}
        onLaunchExam={(ids, qs) => launchScopedExam(ids, qs)}
        onLaunchAiReview={(ids) => launchScopedAiReview(ids)}
        className="mt-0"
      />

      {/* Date Range Filter & Multi-Sort Bar */}
      {activeIds.length > 0 && (
        <DateFilterSortBar
          dateFilter={dateFilter}
          onDateFilterChange={setDateFilter}
          sortValue={sortMode}
          sortOptions={
            isVirtualFlagged
              ? COLLECTION_SORT_OPTIONS_FLAGGED
              : COLLECTION_SORT_OPTIONS_COLLECTED
          }
          onSortChange={setSortMode}
          matchedCount={visibleIds.length}
          totalCount={activeIds.length}
          testIdPrefix="collections-date-bar"
        />
      )}

      {/* Concept Cards Stream or Empty States */}
      {activeIds.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-10 text-center space-y-3">
          {isVirtualFlagged ? (
            <Flag className="mx-auto h-9 w-9 text-sem-warn" strokeWidth={1.75} />
          ) : (
            <Bookmark className="mx-auto h-9 w-9 text-primary" strokeWidth={1.75} />
          )}
          <h3 className="text-base font-semibold text-foreground">
            {isVirtualFlagged
              ? locale === 'en'
                ? 'No Flagged Concepts Yet'
                : '当前还没有标旗任何知识点'
              : locale === 'en'
                ? `No concepts in "${activeGroupName}" yet`
                : `「${activeGroupName}」中暂无知识点`}
          </h3>
          <p className="mx-auto max-w-md text-xs leading-relaxed text-muted-foreground">
            {isVirtualFlagged
              ? locale === 'en'
                ? 'While reading lectures, click the flag icon on any concept card to jump quickly from the outline and review flagged concepts here.'
                : '在阅读讲义时，点击知识卡右上角的旗标按钮，即可在长讲义大纲中一键跳转，并在此集中复习。'
              : locale === 'en'
                ? 'Click the bookmark icon on any concept card to add it to Key Bookmarks, or use the dropdown arrow to organize it into custom collections.'
                : '在任意知识卡右上角点击书签按钮，即可一键加入「重点收藏」，或点击右侧小箭头归类到自定义收藏夹。'}
          </p>
          {activeCourse.modules[0] && (
            <Button
              size="sm"
              variant="soft"
              onClick={() =>
                navigate({ view: 'module', moduleId: activeCourse.modules[0].meta.id })
              }
            >
              <BookOpen className="h-4 w-4" strokeWidth={1.75} />
              {locale === 'en' ? 'Browse Modules to Add Concepts' : '前往讲义添加知识点'}
            </Button>
          )}
        </div>
      ) : visibleIds.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-10 text-center space-y-3">
          <h3 className="text-base font-semibold text-foreground">
            {locale === 'en'
              ? 'No Concepts Match Current Filters'
              : '当前组合筛选下无匹配知识点'}
          </h3>
          <p className="text-xs text-muted-foreground">
            {locale === 'en'
              ? `This group has ${activeIds.length} concepts. Clear filters to view the full list.`
              : `本分组共有 ${activeIds.length} 个知识点，清空筛选条件即可恢复查看完整列表。`}
          </p>
          <Button
            size="sm"
            variant="soft"
            onClick={() => {
              resetConceptFilter();
              setDateFilter({ ...DEFAULT_DATE_RANGE_FILTER });
            }}
          >
            {locale === 'en'
              ? `Clear Filters & Show All (${activeIds.length})`
              : `清空筛选并显示本组全部 (${activeIds.length})`}
          </Button>
        </div>
      ) : (
        <PaginatedConceptCardsList
          visibleIds={visibleIds}
          sortMode={sortMode}
          activeCourse={activeCourse}
          moduleMetaMap={moduleMetaMap}
          getConceptCollectionIds={getConceptCollectionIds}
          getConceptFlag={getConceptFlag}
          activeCollection={activeCollection}
          itemTimestampMap={itemTimestampMap}
          locale={locale}
          pickText={pickText}
          navigate={navigate}
          isVirtualCollected={isVirtualCollected}
          isVirtualFlagged={isVirtualFlagged}
          collectionLookup={collectionLookup}
          handleSelectGroup={handleSelectGroup}
          toggleConceptInCollection={toggleConceptInCollection}
          setConceptFlag={setConceptFlag}
          clozeRevealSignal={clozeRevealSignal}
          clozeHideSignal={clozeHideSignal}
        />
      )}
    </div>
  );
}

function PaginatedConceptCardsList({
  visibleIds,
  sortMode,
  activeCourse,
  moduleMetaMap,
  getConceptCollectionIds,
  getConceptFlag,
  activeCollection,
  itemTimestampMap,
  locale,
  pickText,
  navigate,
  isVirtualCollected,
  isVirtualFlagged,
  collectionLookup,
  handleSelectGroup,
  toggleConceptInCollection,
  setConceptFlag,
  clozeRevealSignal,
  clozeHideSignal,
}: {
  visibleIds: string[];
  sortMode: CollectionSortMode;
  activeCourse: ReturnType<typeof useStudy>['activeCourse'];
  moduleMetaMap: Map<string, { order: number; week?: number; title: { en: string; zh: string } }>;
  getConceptCollectionIds: (cid: string) => string[];
  getConceptFlag: (cid: string) => ReturnType<ReturnType<typeof useStudy>['getConceptFlag']>;
  activeCollection: ReturnType<typeof useStudy>['collections'][number] | null;
  itemTimestampMap: Map<string, string | undefined>;
  locale: 'zh-CN' | 'en';
  pickText: (b: { en?: string; zh?: string }) => string;
  navigate: ReturnType<typeof useStudy>['navigate'];
  isVirtualCollected: boolean;
  isVirtualFlagged: boolean;
  collectionLookup: Map<string, ReturnType<typeof useStudy>['collections'][number]>;
  handleSelectGroup: (id: string) => void;
  toggleConceptInCollection: ReturnType<typeof useStudy>['toggleConceptInCollection'];
  setConceptFlag: ReturnType<typeof useStudy>['setConceptFlag'];
  clozeRevealSignal: number;
  clozeHideSignal: number;
}) {
  const listView = useListView({
    items: visibleIds,
    initialPageSize: 10,
  });

  const showDateHeaders = sortMode === 'recent' || sortMode === 'oldest';
  let lastGroupKey = '';

  return (
    <div className="space-y-5">
      {listView.pageItems.map((cid) => {
        const rec = activeCourse.concepts[cid];
        if (!rec) return null;
        const modMeta = moduleMetaMap.get(rec.concept.moduleId);
        const memberColIds = getConceptCollectionIds(cid);
        const itemFlagColor = getConceptFlag(cid);
        const itemFlagMeta = itemFlagColor ? FLAG_META[itemFlagColor] : null;
        const activeColDisplayName = activeCollection
          ? getCollectionDisplayName(activeCollection, locale)
          : '';
        const itemTs = itemTimestampMap.get(cid);
        const relDate = formatShortRelativeDate(itemTs, locale);
        const group = showDateHeaders ? getDateGroupBucket(itemTs, locale) : null;
        const emitHeader = Boolean(group && group.key !== lastGroupKey);
        if (group) lastGroupKey = group.key;

        return (
          <div key={cid} className="space-y-1.5">
            {emitHeader && group && (
              <div className="flex items-center gap-2 pt-1 text-[11px] font-medium text-muted-foreground">
                <span>{group.label}</span>
                <span className="h-px flex-1 bg-border/60" />
              </div>
            )}
            <div className="no-print flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
              <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-foreground/80">
                  {modMeta?.week ? `Week ${modMeta.week}` : `Ch.${modMeta?.order ?? 1}`}
                </span>
                <span>{pickText(rec.moduleTitle)}</span>
                {relDate && (
                  <span
                    title={relDate.full}
                    className="inline-flex items-center gap-1 rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground tabular-nums"
                  >
                    <Clock className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
                    {relDate.short}
                  </span>
                )}
                {itemFlagColor && itemFlagMeta && (
                  <span
                    className={cn(
                      'inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.2 text-[10px] font-medium',
                      itemFlagMeta.badgeClass,
                    )}
                  >
                    <Flag className="h-2.5 w-2.5" strokeWidth={1.75} />
                    {getFlagLabel(itemFlagColor, locale)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    navigate({
                      view: 'module',
                      moduleId: rec.concept.moduleId,
                      anchor: `concept-${cid}`,
                    })
                  }
                  className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline cursor-pointer"
                >
                  {locale === 'en' ? 'Jump to Module' : '前往本章定位'}
                  <ArrowUpRight className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {isVirtualCollected &&
                  memberColIds.map((colId) => {
                    const col = collectionLookup.get(colId);
                    if (!col) return null;
                    return (
                      <button
                        key={colId}
                        type="button"
                        onClick={() => handleSelectGroup(colId)}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[10.5px] text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors cursor-pointer"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            ACCENT_DOT_MAP[col.accent ?? 'primary'],
                          )}
                        />
                        {getCollectionDisplayName(col, locale)}
                      </button>
                    );
                  })}

                {activeCollection && (
                  <button
                    type="button"
                    onClick={() => void toggleConceptInCollection(cid, activeCollection.id)}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground hover:border-sem-core/40 hover:bg-sem-core-soft/50 hover:text-sem-core transition-colors cursor-pointer"
                    title={
                      locale === 'en'
                        ? `Remove from "${activeColDisplayName}"`
                        : `从「${activeColDisplayName}」移出此知识点`
                    }
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                    {locale === 'en' ? 'Remove' : '移出本组'}
                  </button>
                )}

                {isVirtualFlagged && (
                  <button
                    type="button"
                    onClick={() => void setConceptFlag(cid, null)}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground hover:border-sem-core/40 hover:bg-sem-core-soft/50 hover:text-sem-core transition-colors cursor-pointer"
                  >
                    <FlagOff className="h-3 w-3" strokeWidth={1.75} />
                    {locale === 'en' ? 'Clear Flag' : '取消标旗'}
                  </button>
                )}
              </div>
            </div>

            <KnowledgeCard
              concept={rec.concept}
              inDrawer={false}
              revealAllSignal={clozeRevealSignal}
              hideAllSignal={clozeHideSignal}
            />
          </div>
        );
      })}
      <ListPaginationBar
        testId="collections-pagination"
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
