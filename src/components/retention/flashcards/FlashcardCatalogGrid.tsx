import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  ArrowUpRight,
  BookOpen,
  Brackets,
  Flag,
  Flame,
  Layers,
  PenLine,
  Play,
  SlidersHorizontal,
  Star,
} from 'lucide-react';
import type { CompiledCourse, ImportanceTier, MasteryStatus } from '@schema/index';
import type { StoredFsrsCard } from '@/engine/db';
import { getCardQueueState } from '@/engine/fsrs';
import { useColorLegends } from '@/engine/study-context';
import { formatStudyColorTooltip } from '@/lib/annotation-colors';
import {
  IMPORTANCE_TIER_META,
  type ConceptImportanceRecord,
} from '@/lib/concept-importance';
import { FLAG_META } from '@/lib/flags';
import {
  extractFlashcardFrontExcerpt,
  formatCardDueSummary,
  isPersonalFlashcard,
  sortCatalogFlashcards,
  type FlashcardCatalogSortMode,
} from '@/lib/flashcard-preview';
import type { UiLocale } from '@/lib/i18n';
import { MASTERY_STATUS_META, masteryToScore } from '@/lib/mastery';
import { useListView } from '@/hooks/useListView';
import { Button } from '@/components/ui/button';
import { HoverMarqueeText } from '@/components/ui/hover-marquee-text';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { cn } from '@/lib/utils';

export interface FlashcardCatalogGridProps {
  cards: readonly StoredFsrsCard[];
  course: CompiledCourse;
  importanceMap: ReadonlyMap<string, ConceptImportanceRecord>;
  getConceptStatus: (conceptId: string) => MasteryStatus | null;
  leechThreshold: number;
  nowMs: number;
  isEn: boolean;
  locale: UiLocale;
  pickText: (bilingual: { en: string; zh: string }, fallback?: string) => string;
  queueCounts: { newReady: number; learningActive: number; reviewReady: number };
  sessionDoneCount: number;
  onStartImmersive: () => void;
  onStartFromCard: (card: StoredFsrsCard) => void;
  onInspectCard: (card: StoredFsrsCard) => void;
  onOpenSettings: () => void;
}

const FLAG_TOP_BAR_COLOR: Record<string, string> = {
  red: 'bg-flag-red',
  yellow: 'bg-flag-yellow',
  green: 'bg-flag-green',
  blue: 'bg-flag-blue',
  purple: 'bg-flag-purple',
};

const MASTERY_DOT_CLASS: Record<number, string> = {
  1: 'bg-sem-core',
  2: 'bg-sem-l2',
  3: 'bg-sem-warn',
  4: 'bg-sem-l4',
  5: 'bg-sem-ok',
};

/**
 * E-commerce-inspired visual catalog grid for the Flashcard Setup Phase.
 * - Live-reflects every active filter (scope, unit, type, S–D importance, flags, weakness, tags).
 * - Displays ONLY spoiler-free front excerpts truncated cleanly to 3 lines with ellipsis.
 * - Uses strictly 1.75px linear Lucide icons (zero pictographic emoji).
 * - Clicking a card opens `FlashcardDetailEditModal`; clicking the inline Play button jumps directly into study.
 */
export function FlashcardCatalogGrid({
  cards,
  course,
  importanceMap,
  getConceptStatus,
  leechThreshold,
  nowMs,
  isEn,
  locale,
  pickText,
  queueCounts,
  sessionDoneCount,
  onStartImmersive,
  onStartFromCard,
  onInspectCard,
  onOpenSettings,
}: FlashcardCatalogGridProps) {
  const { colorLegends } = useColorLegends();
  const [sortMode, setSortMode] = useState<FlashcardCatalogSortMode>('recommended');
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);

  const moduleTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of course.modules) {
      const prefix = m.meta.week ? (isEn ? `W${m.meta.week}` : `第${m.meta.week}周`) : `U${m.meta.order}`;
      map.set(m.meta.id, `${prefix} · ${pickText(m.meta.title)}`);
    }
    return map;
  }, [course.modules, isEn, pickText]);

  const sortedCards = useMemo(
    () =>
      sortCatalogFlashcards(cards, sortMode, {
        getImportanceScore: (cid) => (cid ? importanceMap.get(cid)?.score ?? 0 : 0),
        getImportanceTier: (cid) => (cid ? importanceMap.get(cid)?.tier : undefined),
        getConceptStatus,
      }),
    [cards, sortMode, importanceMap, getConceptStatus],
  );

  const pagination = useListView({
    items: sortedCards,
    initialPageSize: 12,
  });

  if (cards.length === 0) {
    return null;
  }

  return (
    <section
      data-testid="flashcard-catalog-section"
      aria-label={isEn ? 'Filtered flashcard catalog' : '筛选结果闪卡货架'}
      className="space-y-3.5"
    >
      {/* Compact Single-Row Launch & Sort Toolbar (1 Primary CTA per C2) */}
      <div
        data-testid="flashcard-setup-launch-card"
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-surface px-4 py-2.5"
      >
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground tabular-nums">
            <Layers className="h-3.5 w-3.5 text-primary shrink-0" strokeWidth={1.75} />
            <span>
              {isEn
                ? `${cards.length} matching flashcard${cards.length === 1 ? '' : 's'}`
                : `共筛选出 ${cards.length} 张闪卡`}
            </span>
          </div>
          <span className="hidden sm:inline text-border" aria-hidden="true">
            |
          </span>
          <div className="hidden sm:inline-flex items-center gap-2 text-[11px] font-mono text-muted-foreground tabular-nums">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              {isEn ? `New ${queueCounts.newReady}` : `新卡 ${queueCounts.newReady}`}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-sem-core" />
              {isEn ? `Learn ${queueCounts.learningActive}` : `巩固 ${queueCounts.learningActive}`}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-sem-ok" />
              {isEn ? `Review ${queueCounts.reviewReady}` : `复习 ${queueCounts.reviewReady}`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <ArrowUpDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <UnifiedSelect<FlashcardCatalogSortMode>
              data-testid="flashcard-catalog-sort"
              size="xs"
              align="end"
              ariaLabel={isEn ? 'Sort flashcards' : '闪卡排序'}
              value={sortMode}
              onChange={setSortMode}
              minPopoverWidth={168}
              options={[
                { value: 'recommended', label: isEn ? 'Queue Priority' : '推荐复习顺序' },
                { value: 'importance_desc', label: isEn ? 'Importance (S → D)' : '重要度从高到低' },
                { value: 'weakest_first', label: isEn ? 'Weakest Mastery First' : '最薄弱优先' },
                { value: 'lapses_desc', label: isEn ? 'Most Lapses First' : '遗忘次数最多' },
                { value: 'personal_first', label: isEn ? 'Personal Cards First' : '个人新建优先' },
              ]}
            />
          </div>

          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={onOpenSettings}
            className="hidden md:inline-flex"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isEn ? 'Review Settings' : '复习设置'}
          </Button>

          <Button
            type="button"
            size="sm"
            variant="default"
            data-testid="flashcard-start-immersive-btn"
            onClick={onStartImmersive}
          >
            <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
            {sessionDoneCount > 0
              ? isEn
                ? `Continue (${cards.length})`
                : `继续沉浸复习 (${cards.length})`
              : isEn
                ? `Start Review (${cards.length})`
                : `开始沉浸复习 (${cards.length})`}
          </Button>
        </div>
      </div>

      {/* Responsive 3-Column E-Commerce Style Flashcard Grid */}
      <div
        data-testid="flashcard-catalog-grid"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5"
      >
        {pagination.pageItems.map((card) => {
          const concept = card.conceptId ? course.concepts[card.conceptId]?.concept : undefined;
          const displayTitle =
            card.cardType === 'concept' && concept
              ? pickText({ en: concept.titleEn, zh: concept.titleZh }, card.title)
              : card.title;
          const modId = card.moduleId ?? card.moduleIds?.[0] ?? concept?.moduleId;
          const modLabel = modId ? moduleTitleById.get(modId) : undefined;
          const importance = card.conceptId ? importanceMap.get(card.conceptId) : undefined;
          const tier: ImportanceTier | undefined = importance?.tier;
          const tierMeta = tier ? IMPORTANCE_TIER_META[tier] : null;
          const masteryStatus = card.conceptId ? getConceptStatus(card.conceptId) : null;
          const masteryLevel = masteryStatus ? masteryToScore(masteryStatus) : 0;
          const queueState = getCardQueueState(card.cardJson);
          const isPersonal = isPersonalFlashcard(card);
          const isLeech = Boolean(card.leechFlagged || card.lapses >= leechThreshold);
          const dueSummary = formatCardDueSummary(card, nowMs, isEn);
          const frontExcerpt = extractFlashcardFrontExcerpt(card);
          const flagColor = card.flagColor ?? null;
          const flagMeta = flagColor ? FLAG_META[flagColor] : null;
          const flagTooltip = flagColor
            ? formatStudyColorTooltip('flag', flagColor, colorLegends, locale)
            : undefined;
          const isHovered = hoveredCardId === card.id;

          const TypeIcon = isPersonal
            ? PenLine
            : card.cardType === 'question'
              ? AlertCircle
              : card.cardType === 'cloze'
                ? Brackets
                : BookOpen;
          const typeLabel = isPersonal
            ? isEn
              ? 'Personal'
              : '个人'
            : card.cardType === 'question'
              ? isEn
                ? 'Mistake'
                : '错题'
              : card.cardType === 'cloze'
                ? isEn
                  ? 'Cloze'
                  : '挖空'
                : isEn
                  ? 'Concept'
                  : '概念';

          const stateDotClass =
            queueState === 'new'
              ? 'bg-primary'
              : queueState === 'learning' || queueState === 'relearning'
                ? 'bg-sem-core'
                : 'bg-sem-ok';

          return (
            <article
              key={card.id}
              data-testid={`flashcard-catalog-card-${card.id}`}
              onMouseEnter={() => setHoveredCardId(card.id)}
              onMouseLeave={() => setHoveredCardId((cur) => (cur === card.id ? null : cur))}
              onClick={() => onInspectCard(card)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onInspectCard(card);
                }
              }}
              className={cn(
                'group relative flex flex-col overflow-hidden rounded-xl border border-border bg-surface text-left transition-all cursor-pointer',
                'hover:border-primary/45 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              )}
            >
              {/* Subtle 2.5px Top Signal Accent Strip for Flagged Cards */}
              {flagColor && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'block h-[2.5px] w-full shrink-0',
                    FLAG_TOP_BAR_COLOR[flagColor] ?? 'bg-primary',
                  )}
                />
              )}

              <div className="flex flex-1 flex-col p-3.5 space-y-2.5">
                {/* Row 1: Compact Metadata Badges (Importance + Type + State | Flag + Star + Leech) */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    {tier && tierMeta && (
                      <span
                        title={
                          isEn
                            ? `Importance ${tier} (${importance?.score ?? 0}/100)`
                            : `重要度 ${tier} 级（${importance?.score ?? 0}/100）`
                        }
                        className={cn(
                          'inline-flex h-5 items-center rounded-md border px-1.5 font-mono text-[10px] font-semibold leading-none tabular-nums',
                          tierMeta.pillClass,
                        )}
                      >
                        {tier}
                      </span>
                    )}
                    <span className="inline-flex h-5 items-center gap-1 rounded-md border border-border bg-surface-subtle/65 px-1.5 text-[10.5px] font-medium text-muted-foreground">
                      <TypeIcon className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{typeLabel}</span>
                    </span>
                    <span
                      className={cn('h-1.5 w-1.5 shrink-0 rounded-full', stateDotClass)}
                      title={dueSummary.label}
                      aria-hidden="true"
                    />
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {isLeech && (
                      <span
                        title={
                          isEn
                            ? `Hard card · ${card.lapses} lapses`
                            : `硬骨头卡片 · 累计遗忘 ${card.lapses} 次`
                        }
                        className="inline-flex items-center gap-0.5 rounded bg-sem-core-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sem-core tabular-nums"
                      >
                        <Flame className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>{card.lapses}</span>
                      </span>
                    )}
                    {card.starred && (
                      <span
                        title={isEn ? 'Starred card' : '已加星标'}
                        className="inline-flex items-center text-sem-warn"
                      >
                        <Star className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                    )}
                    {flagColor && flagMeta && (
                      <span
                        title={flagTooltip}
                        className={cn('inline-flex items-center', flagMeta.textClass)}
                      >
                        <Flag className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                    )}
                  </div>
                </div>

                {/* Row 2: Title (Hover Marquee when overflowing) + Module Breadcrumb */}
                <div className="min-w-0 space-y-0.5">
                  <HoverMarqueeText
                    text={displayTitle}
                    active={isHovered}
                    textClassName="text-[13.5px] font-semibold leading-snug text-foreground group-hover:text-primary transition-colors"
                  />
                  {modLabel && (
                    <div className="truncate text-[10.5px] text-muted-foreground">{modLabel}</div>
                  )}
                </div>

                {/* Row 3: Spoiler-Free Front Prompt Excerpt (Fixed 3-Line Clamp with Ellipsis) */}
                <p
                  data-testid={`flashcard-catalog-excerpt-${card.id}`}
                  className="line-clamp-3 min-h-[3.6rem] flex-1 text-xs leading-relaxed text-foreground/80 break-words"
                >
                  {frontExcerpt}
                </p>

                {/* Row 4: Hairline Footer (Mastery + Due Status | Quick Play & Inspect) */}
                <div className="flex items-center justify-between gap-2 border-t border-border/75 pt-2 text-[10.5px]">
                  <div className="flex min-w-0 items-center gap-2 text-muted-foreground tabular-nums">
                    {masteryLevel > 0 && masteryStatus ? (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground/85"
                        title={
                          isEn
                            ? `Concept mastery ${masteryLevel}/5`
                            : `关联知识点熟练度 ${MASTERY_STATUS_META[masteryStatus].compactBadgeLabel}`
                        }
                      >
                        <span
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            MASTERY_DOT_CLASS[masteryLevel] ?? 'bg-muted-foreground',
                          )}
                        />
                        <span>{masteryLevel}/5</span>
                      </span>
                    ) : (
                      <span className="shrink-0 text-muted-foreground/75">
                        {isEn ? 'Unrated' : '未评'}
                      </span>
                    )}
                    <span className="truncate font-mono text-[10px]">{dueSummary.label}</span>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <span className="hidden sm:inline-flex items-center gap-0.5 text-[10.5px] font-medium text-primary opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                      <span>{isEn ? 'Inspect' : '详情'}</span>
                      <ArrowUpRight className="h-3 w-3" strokeWidth={1.75} />
                    </span>
                    <button
                      type="button"
                      data-testid={`flashcard-catalog-play-${card.id}`}
                      title={isEn ? 'Start immersive review from this card' : '从此卡开始沉浸复习'}
                      aria-label={isEn ? `Start review from ${displayTitle}` : `从「${displayTitle}」开始复习`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onStartFromCard(card);
                      }}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border bg-surface-subtle/60 text-muted-foreground hover:border-primary/50 hover:bg-primary-soft/60 hover:text-primary transition-colors cursor-pointer"
                    >
                      <Play className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Zero-Truncation Pagination Bar (auto-hides when <= 12 cards) */}
      <ListPaginationBar
        totalItems={pagination.filteredCount}
        page={pagination.page}
        totalPages={pagination.totalPages}
        pageSize={pagination.pageSize}
        startIndex={pagination.startIndex}
        endIndex={pagination.endIndex}
        onPageChange={pagination.setPage}
        onPageSizeChange={pagination.setPageSize}
        hideThreshold={12}
        pageSizeOptions={[12, 24, 50, 'all']}
        testId="flashcard-catalog-pagination"
      />
    </section>
  );
}
