import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  FileCheck2,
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
import {
  DEFAULT_COLLECTION_NAME,
  useColorLegends,
  useConceptFilter,
  useStudy,
} from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import { PageInfoButton } from '@/components/ui/page-info-button';
import { PageSheet } from '@/components/ui/page-sheet';
import { useListView } from '@/hooks/useListView';
import { CollectionsInlineFilterPanel } from '@/components/retention/CollectionsInlineFilterPanel';
import { KnowledgeCard } from '@/components/study/KnowledgeCard';
import type { DateSortOption } from '@/components/retention/DateFilterSortBar';
import { evaluateConceptFilter } from '@/lib/concept-filter';
import {
  DEFAULT_DATE_RANGE_FILTER,
  compareOptionalTimestamps,
  formatShortRelativeDate,
  getDateGroupBucket,
  matchesDateRange,
  type DateRangeFilterState,
} from '@/lib/date-filter';
import {
  formatStudyColorTooltip,
  type StudyColorLegends,
} from '@/lib/annotation-colors';
import { FLAG_META } from '@/lib/flags';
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
    clozeVisibilityMode,
    toggleClozeEnabled,
    clozeRevealSignal,
    clozeHideSignal,
    triggerRevealAllCloze,
    triggerHideAllCloze,
  } = useStudy();
  const {
    conceptFilter,
    resetConceptFilter,
    filterEnabled,
    courseFilterEnv,
  } = useConceptFilter();
  const { colorLegends } = useColorLegends();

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
    <PageSheet className="mb-12">
      {/* Cohesive Top Intake Control Flow: Header + Group Bar + Actions + Borderless Filter -> Stream (16-20px gap) */}
      <div data-testid="collections-intake-flow" className="space-y-4">
      <div className="space-y-3">
      {/* Page Header */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-primary">
            <Bookmark className="h-4 w-4" strokeWidth={1.75} />
            {locale === 'en'
              ? 'Custom Collections & Flagged Concepts Studio'
              : '多分组自定义收藏夹与标旗定位工作台'}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {locale === 'en' ? 'My Collections' : '我的收藏夹'}
            </h1>
            <PageInfoButton
              data-testid="collections-info-btn"
              title={locale === 'en' ? 'My Collections' : '我的收藏夹'}
              summary={
                locale === 'en'
                  ? 'Organize high-yield concepts into custom folders or browse all flagged concepts, then launch scoped flashcards or mock exams.'
                  : '集中管理「全部已收藏」「全部已标旗」与自定义主题分组，并可按本组筛选结果一键启动专项记忆卡抽背或按考点组卷刷题。'
              }
              steps={
                locale === 'en'
                  ? [
                      'Switch collection tabs at the top or create a new color-coded folder for exam cramming.',
                      'Use the inline filter bar to narrow by keyword, date, flag color, mastery, or importance tier.',
                      'Launch "Study Group Flashcards" or "Practice Group Exam" targeting only the currently visible concepts.',
                    ]
                  : [
                      '在顶部分组条切换收藏夹，或点击「新建收藏夹」按专题/考前清单归类。',
                      '使用页内多维筛选栏按关键词、时间、五色旗标、掌握度与重要度组合聚焦。',
                      '点击右上角按钮直接对当前筛选结果发起记忆卡抽背或考点组卷刷题。',
                    ]
              }
              tips={
                locale === 'en'
                  ? ['Press \\ to expand or collapse the multi-dimensional filter panel.']
                  : ['按快捷键 \\ 可快速展开或收起页内多维筛选栏。']
              }
            />
          </div>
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

      {/* Inline Create Collection Form (flat hairline accent strip, zero stacked card box) */}
      {createOpen && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          data-testid="collections-create-form"
          className="border-y border-primary/30 border-l-2 border-l-primary bg-primary-soft/20 px-4 py-3.5 space-y-3"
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

      {/* Group Navigation Strip */}
      <section
        data-testid="collections-group-strip"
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
                ? 'border-primary bg-primary-soft text-primary font-semibold'
                : 'border-border bg-surface text-foreground/85 hover:border-primary/40',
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
                ? 'border-sem-warn/60 bg-sem-warn-soft text-sem-warn font-semibold'
                : 'border-border bg-surface text-foreground/85 hover:border-sem-warn/50',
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
                    ? 'border-primary bg-primary-soft text-primary font-semibold'
                    : 'border-border bg-surface text-foreground/85 hover:border-primary/40 hover:bg-surface-subtle/60',
                )}
              >
                <span aria-hidden="true" className={cn('h-2 w-2 shrink-0 rounded-full', dotClass)} />
                <span>{getCollectionDisplayName(col, locale)}</span>
                {col.isDefault && (
                  <span className="rounded bg-surface-subtle px-1 text-[10px] font-normal text-muted-foreground">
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
      </section>

      {/* Slim Inline Group Action Bar (Canvas-Native, Zero Duplicate Heading / Flag Strip / Cloze Button) */}
      <section
        data-testid="collection-action-bar"
        className="flex flex-wrap items-center justify-between gap-3 py-0.5"
      >
        {/* Left: Custom Collection Inline Rename/Delete OR Quiet Context Summary for Virtual Views */}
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
          ) : activeCollection ? (
            <div className="flex flex-wrap items-center gap-2">
              <span
                aria-hidden="true"
                className={cn(
                  'h-2.5 w-2.5 shrink-0 rounded-full',
                  ACCENT_DOT_MAP[activeCollection.accent ?? 'primary'],
                )}
              />
              <span className="text-sm font-semibold text-foreground">{activeGroupName}</span>
              <Badge variant="neutral" className="font-mono tabular-nums">
                {locale === 'en'
                  ? `${activeIds.length} concepts`
                  : `${activeIds.length} 个知识点`}
              </Badge>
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
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
              {isVirtualFlagged ? (
                <span>
                  {locale === 'en'
                    ? `${activeIds.length} flagged concepts ready for targeted review`
                    : `共 ${activeIds.length} 个已标旗知识点，可直接抽背或按考点组卷`}
                </span>
              ) : (
                <span>
                  {locale === 'en'
                    ? `${activeIds.length} bookmarked concepts across ${collections.length} ${collections.length === 1 ? 'folder' : 'folders'}`
                    : `共 ${activeIds.length} 个已收藏知识点 · 分布在 ${collections.length} 个分组中`}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right: Launch Scoped Flashcards & Scoped Exam */}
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
      </section>

      {/* Active Cloze Status Strip (controlled via global Topbar cloze switch) */}
      {clozeEnabled && clozeVisibilityMode !== 'none' && activeIds.length > 0 && (
        <div
          data-testid="collections-cloze-banner"
          className="no-print flex flex-wrap items-center justify-between gap-2 border-l-2 border-l-primary bg-primary-soft/20 px-3.5 py-2 text-xs"
        >
          <span className="font-medium text-primary">
            {locale === 'en'
              ? 'Full-page cloze mode active — click any blank to toggle answer/mask.'
              : '全部挖空进行中 — 点击正文任意挖空可切换显示答案或重新遮挡。'}
          </span>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="xs" variant="outline" onClick={triggerRevealAllCloze}>
              {locale === 'en' ? 'Reveal All' : '全部揭晓'}
            </Button>
            <Button type="button" size="xs" variant="outline" onClick={triggerHideAllCloze}>
              {locale === 'en' ? 'Hide All' : '全部重遮'}
            </Button>
            <Button type="button" size="xs" variant="ghost" onClick={toggleClozeEnabled}>
              {locale === 'en' ? 'Exit Cloze' : '关闭挖空'}
            </Button>
          </div>
        </div>
      )}

      {/* C10 Carrier B + C12 Flat Surface: In-Flow Collapsible Filter Bar */}
      {activeIds.length > 0 && (
        <div className="pt-0.5">
          <CollectionsInlineFilterPanel
            activeIds={activeIds}
            matchedCount={visibleIds.length}
            dateFilter={dateFilter}
            onDateFilterChange={setDateFilter}
            sortValue={sortMode}
            sortOptions={
              isVirtualFlagged
                ? COLLECTION_SORT_OPTIONS_FLAGGED
                : COLLECTION_SORT_OPTIONS_COLLECTED
            }
            onSortChange={setSortMode}
            onLaunchAiReview={() => launchScopedAiReview(visibleIds)}
          />
        </div>
      )}
      </div>

      {/* Concept Cards Stream or Empty States */}
      {activeIds.length === 0 ? (
        <div className="rounded-xl border border-border/75 bg-surface-subtle/25 py-12 px-4 text-center space-y-3">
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
        <div className="rounded-xl border border-border/75 bg-surface-subtle/25 py-10 px-4 text-center space-y-3">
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
          getConceptStatus={getConceptStatus}
          getConceptCollectionIds={getConceptCollectionIds}
          getConceptFlag={getConceptFlag}
          colorLegends={colorLegends}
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
    </PageSheet>
  );
}

function PaginatedConceptCardsList({
  visibleIds,
  sortMode,
  activeCourse,
  moduleMetaMap,
  getConceptStatus,
  getConceptCollectionIds,
  getConceptFlag,
  colorLegends,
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
  getConceptStatus: ReturnType<typeof useStudy>['getConceptStatus'];
  getConceptCollectionIds: (cid: string) => string[];
  getConceptFlag: (cid: string) => ReturnType<ReturnType<typeof useStudy>['getConceptFlag']>;
  colorLegends: StudyColorLegends;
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
        const itemMasteryLevel = masteryToScore(getConceptStatus(cid));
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

        const masteryBadge =
          itemMasteryLevel === 1
            ? {
                label: locale === 'en' ? 'Weak 1/5' : '薄弱 1/5',
                className:
                  'border-sem-core/45 bg-sem-core/15 text-sem-core font-semibold',
                icon: 'alert' as const,
              }
            : itemMasteryLevel === 2
              ? {
                  label: locale === 'en' ? 'Weak 2/5' : '薄弱 2/5',
                  className:
                    'border-sem-warn/45 bg-sem-warn-soft/80 text-amber-800 dark:text-amber-300 font-semibold',
                  icon: 'alert' as const,
                }
              : itemMasteryLevel >= 4
                ? {
                    label:
                      locale === 'en'
                        ? `Mastered ${itemMasteryLevel}/5`
                        : `已掌握 ${itemMasteryLevel}/5`,
                    className:
                      'border-sem-ok/35 bg-sem-ok-soft/65 text-emerald-700 dark:text-emerald-300 font-medium',
                    icon: 'ok' as const,
                  }
                : itemMasteryLevel === 3
                  ? {
                      label: locale === 'en' ? 'Fair 3/5' : '巩固中 3/5',
                      className:
                        'border-sky-500/30 bg-sky-500/8 text-sky-700 dark:border-sky-400/30 dark:bg-sky-400/12 dark:text-sky-300 font-medium',
                      icon: null,
                    }
                  : {
                      label: locale === 'en' ? 'Unrated' : '待自评',
                      className:
                        'border-border/80 bg-surface-subtle/60 text-muted-foreground font-medium',
                      icon: null,
                    };

        return (
          <div key={cid} className="space-y-1.5">
            {emitHeader && group && (
              <div className="flex items-center gap-2 pt-1 text-[11px] font-medium text-muted-foreground">
                <span>{group.label}</span>
                <span className="h-px flex-1 bg-border/60" />
              </div>
            )}
            <div className="no-print flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
              {/* 5-Tier Order: [Index 0: L1/L2 Mastery] -> [Index 1: L2 Personal Flag] -> [Index 2: L3 Low-Sat Module] -> [L4 Borderless Metadata] */}
              <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                <span
                  data-testid={`collection-item-mastery-${cid}`}
                  className={cn(
                    'inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[10.5px] tabular-nums',
                    masteryBadge.className,
                  )}
                >
                  {masteryBadge.icon === 'alert' && (
                    <AlertTriangle className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                  )}
                  {masteryBadge.icon === 'ok' && (
                    <CheckCircle2 className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                  )}
                  <span>{masteryBadge.label}</span>
                </span>
                {itemFlagColor && itemFlagMeta && (() => {
                  const itemFlagLabel = formatStudyColorTooltip(
                    'flag',
                    itemFlagColor,
                    colorLegends,
                    locale,
                  );
                  return (
                    <span
                      title={itemFlagLabel}
                      aria-label={itemFlagLabel}
                      className={cn(
                        'inline-flex h-5 items-center gap-0.5 rounded-full border px-1.5 text-[10.5px] font-medium',
                        itemFlagMeta.badgeClass,
                      )}
                    >
                      <Flag className="h-2.5 w-2.5" strokeWidth={1.75} />
                      {itemFlagLabel}
                    </span>
                  );
                })()}
                <span className="inline-flex h-5 items-center rounded border border-indigo-500/25 bg-indigo-500/8 px-1.5 font-mono text-[10.5px] font-medium text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-400/12 dark:text-indigo-300">
                  {modMeta?.week ? `Week ${modMeta.week}` : `Ch.${modMeta?.order ?? 1}`}
                </span>
                <span className="text-muted-foreground">{pickText(rec.moduleTitle)}</span>
                {relDate && (
                  <span
                    title={relDate.full}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums"
                  >
                    <span aria-hidden="true" className="text-border-strong">·</span>
                    <Clock className="h-3 w-3 shrink-0 opacity-70" strokeWidth={1.75} />
                    {relDate.short}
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
