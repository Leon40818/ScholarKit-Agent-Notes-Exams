import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  BookOpen,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  FileQuestion,
  Flag,
  Layers,
  LayoutGrid,
  PenLine,
  Play,
  RefreshCw,
  Star,
} from 'lucide-react';
import type { CompiledCourse, ImportanceTier, MasteryStatus } from '@schema/index';
import type { StoredFsrsCard } from '@/engine/db';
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
  sortCatalogFlashcards,
  type FlashcardCatalogSortMode,
} from '@/lib/flashcard-preview';
import {
  formatFlashcardFooterTelemetry,
  resolveFlashcardHealthBadgeMeta,
  resolveFlashcardTypeBadgeMeta,
  type FlashcardHealthIconKey,
  type FlashcardTypeIconKey,
} from '@/lib/flashcard-tag-semantics';
import type { UiLocale } from '@/lib/i18n';
import { useListView } from '@/hooks/useListView';
import { Button } from '@/components/ui/button';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { cn } from '@/lib/utils';

const HEALTH_BADGE_ICONS: Record<
  FlashcardHealthIconKey,
  typeof AlertTriangle
> = {
  'alert-triangle': AlertTriangle,
  'circle-dot': CircleDot,
  'check-circle-2': CheckCircle2,
  'refresh-cw': RefreshCw,
  'circle-dashed': CircleDashed,
};

const TYPE_BADGE_ICONS: Record<FlashcardTypeIconKey, typeof BookOpen> = {
  'book-open': BookOpen,
  layers: Layers,
  'file-question': FileQuestion,
  'pen-line': PenLine,
};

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
  sessionDoneCount: number;
  onStartImmersive: () => void;
  onStartSkim?: () => void;
  onStartFromCard: (card: StoredFsrsCard) => void;
  onInspectCard: (card: StoredFsrsCard) => void;
}

/**
 * Orthogonal Visual Channel A: Left 3px Spine + Card Surface Hierarchy for Importance S–D.
 * Gives 200ms pre-attentive separation between critical exam pillars (S/A) and peripheral items (C/D)
 * without ever colliding with personal flags (Slot 2) or learning health (Slot 4).
 */
export const IMPORTANCE_CARD_STYLE: Record<
  ImportanceTier,
  {
    spineStyle?: string;
    cardClass: string;
    badgeClass: string;
  }
> = {
  S: {
    spineStyle: 'var(--sk-chart-core, var(--sem-core))',
    cardClass: 'border-l-[3px] border-border border-t-sem-core/25 bg-surface shadow-[inset_0_1px_0_rgba(244,63,94,0.06)]',
    badgeClass: 'border-sem-core bg-sem-core text-white shadow-2xs',
  },
  A: {
    spineStyle: 'var(--sk-chart-warn, var(--sem-warn))',
    cardClass: 'border-l-[3px] border-border bg-surface',
    badgeClass: 'border-sem-warn/45 bg-sem-warn-soft text-sem-warn',
  },
  B: {
    spineStyle: 'var(--sk-chart-primary, var(--primary))',
    cardClass: 'border-l-[3px] border-border bg-surface',
    badgeClass: 'border-primary/35 bg-primary-soft/75 text-primary',
  },
  C: {
    cardClass: 'border-border/85 bg-surface',
    badgeClass: 'border-border bg-surface-subtle/60 text-muted-foreground',
  },
  D: {
    cardClass: 'border-border/75 bg-surface/90',
    badgeClass: 'border-border/75 bg-transparent text-muted-foreground/85',
  },
};

/**
 * E-Commerce Style Flashcard Catalog Grid (v4.8.3 Redesigned):
 * - Single-entry toolbar (NO duplicate Review Settings button or duplicate 3-color counter)
 * - Dual orthogonal visual channels + 4 strict non-colliding spatial slots:
 *   - Left 3px Spine: Objective Importance S / A / B / C / D hierarchy
 *   - Slot 1 (Top-Left): Objective identity (Importance badge + Type badge)
 *   - Slot 2 (Top-Right): Personal marks ONLY (5-color Flag pill + Star — NEVER system lapse warnings)
 *   - Slot 3 (Middle): Hover-marquee title + module breadcrumb + 3-line spoiler-free excerpt
 *   - Slot 4 (Footer): Left = Learning health state (Stubborn AlertTriangle / Mastered / Weak / Unrated + Due)
 *                      Right = Single clean quick-play button (NO redundant hover "Inspect" label)
 * - 100% 1.75px linear Lucide icons; zero pictographic emojis.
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
  sessionDoneCount,
  onStartImmersive,
  onStartSkim,
  onStartFromCard,
  onInspectCard,
}: FlashcardCatalogGridProps) {
  const { colorLegends } = useColorLegends();
  const [sortMode, setSortMode] = useState<FlashcardCatalogSortMode>('recommended');

  const moduleTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of course.modules) {
      const label = m.meta.week
        ? isEn
          ? `W${m.meta.week} · ${pickText(m.meta.title)}`
          : `第${m.meta.week}周 · ${pickText(m.meta.title)}`
        : pickText(m.meta.title);
      map.set(m.meta.id, label);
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
      {/* Compact Single-Row Launch & Sort Toolbar (Zero duplicate settings or duplicate counters; 1 Primary CTA per C2) */}
      <div
        data-testid="flashcard-setup-launch-card"
        className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-border bg-surface px-4 py-2.5"
      >
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground tabular-nums">
          <Layers className="h-3.5 w-3.5 text-primary shrink-0" strokeWidth={1.75} />
          <span>
            {isEn
              ? `${cards.length} matching flashcard${cards.length === 1 ? '' : 's'}`
              : `共筛选出 ${cards.length} 张闪卡`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <UnifiedSelect<FlashcardCatalogSortMode>
            data-testid="flashcard-catalog-sort"
            size="sm"
            align="end"
            ariaLabel={isEn ? 'Sort flashcards' : '闪卡排序'}
            leadingIcon={<ArrowUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />}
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

          {onStartSkim && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="flashcard-start-skim-btn"
              onClick={onStartSkim}
              title={
                isEn
                  ? 'Pre-exam infinite waterfall skim view (both sides expanded, zero rating friction)'
                  : '考前无界瀑布流速览（正反双面展开，零熟练度打分负担）'
              }
            >
              <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>
                {isEn ? `Pre-Exam Skim (${cards.length})` : `考前速览 (${cards.length})`}
              </span>
            </Button>
          )}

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
                ? `Continue Focus (${cards.length})`
                : `继续沉浸精刷 (${cards.length})`
              : isEn
                ? `Start Focus (${cards.length})`
                : `开始沉浸精刷 (${cards.length})`}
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
          const tierStyle = tier ? IMPORTANCE_CARD_STYLE[tier] : null;
          const masteryStatus = card.conceptId ? getConceptStatus(card.conceptId) : null;
          const healthMeta = resolveFlashcardHealthBadgeMeta({
            lapses: card.lapses,
            reps: card.reps,
            leechFlagged: card.leechFlagged,
            leechThreshold,
            masteryStatus,
            isEn,
          });
          const typeMeta = resolveFlashcardTypeBadgeMeta({ card, isEn });
          const HealthIcon = HEALTH_BADGE_ICONS[healthMeta.iconKey];
          const TypeIcon = TYPE_BADGE_ICONS[typeMeta.iconKey];
          const dueSummary = formatCardDueSummary(card, nowMs, isEn);
          const footerTelemetry = formatFlashcardFooterTelemetry({
            reps: card.reps,
            lapses: card.lapses,
            isLeech: healthMeta.tier === 'leech',
            dueLabel: dueSummary.label,
            isEn,
          });
          const frontExcerpt = extractFlashcardFrontExcerpt(card);
          const flagColor = card.flagColor ?? null;
          const flagMeta = flagColor ? FLAG_META[flagColor] : null;
          const flagTooltip = flagColor
            ? formatStudyColorTooltip('flag', flagColor, colorLegends, locale)
            : undefined;

          return (
            <article
              key={card.id}
              data-testid={`flashcard-catalog-card-${card.id}`}
              data-importance-tier={tier ?? 'none'}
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
                'group relative flex flex-col overflow-hidden rounded-xl border text-left transition-all cursor-pointer',
                tierStyle ? tierStyle.cardClass : 'border-border bg-surface',
                'hover:border-primary/50 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              )}
              style={
                tierStyle?.spineStyle
                  ? { borderLeftColor: tierStyle.spineStyle }
                  : undefined
              }
            >
              <div className="flex flex-1 flex-col p-3.5 space-y-2.5">
                {/* Row 1: Slot 1 (Top-Left: [1. Fixed-Width Tier Anchor] [2. Mastery/Health] [3. Color-Coded Type]) | Slot 2 (Top-Right: Personal Marks ONLY) */}
                <div className="flex items-start justify-between gap-2 min-h-[22px]">
                  {/* Slot 1: Fixed-Width Left Visual Anchor (S–D) + Morphological Pill Cluster (Health -> Type) */}
                  <div
                    data-testid={`flashcard-slot-identity-${card.id}`}
                    className="flex min-w-0 flex-wrap items-center gap-1.5"
                  >
                    {tier && tierMeta && tierStyle && (
                      <span
                        data-testid={`flashcard-tier-anchor-${card.id}`}
                        title={
                          isEn
                            ? `Importance ${tier} (${importance?.score ?? 0}/100 · ${tierMeta.labelEn})`
                            : `重要度 ${tier} 级（${importance?.score ?? 0}/100 · ${tierMeta.labelZh}）`
                        }
                        className={cn(
                          'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border font-mono text-[10px] font-bold leading-none tabular-nums',
                          tierStyle.badgeClass,
                        )}
                      >
                        {tier}
                      </span>
                    )}
                    <span
                      data-testid={`flashcard-health-badge-${card.id}`}
                      data-health-tier={healthMeta.tier}
                      data-visual-tier={healthMeta.visualTier}
                      title={healthMeta.title}
                      className={cn(
                        'inline-flex h-5 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10.5px] leading-none whitespace-nowrap tabular-nums',
                        healthMeta.badgeClass,
                      )}
                    >
                      <HealthIcon className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{healthMeta.label}</span>
                    </span>
                    <span
                      data-testid={`flashcard-type-badge-${card.id}`}
                      data-card-type-taxonomy={typeMeta.typeKey}
                      title={typeMeta.title}
                      className={cn(
                        'inline-flex h-5 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10.5px] leading-none whitespace-nowrap',
                        typeMeta.badgeClass,
                      )}
                    >
                      <TypeIcon className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{typeMeta.label}</span>
                    </span>
                  </div>

                  {/* Slot 2: Pure Personal Annotations (5-color Flag + Star — ZERO system lapse warnings here) */}
                  <div
                    data-testid={`flashcard-slot-personal-${card.id}`}
                    className="flex shrink-0 items-center gap-1.5"
                  >
                    {card.starred && (
                      <span
                        title={isEn ? 'Starred card' : '已收藏星标'}
                        className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-sem-warn-soft/65 text-sem-warn"
                      >
                        <Star className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                    )}
                    {flagColor && flagMeta && (
                      <span
                        title={flagTooltip}
                        className={cn(
                          'inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[10px] font-medium',
                          flagMeta.badgeClass,
                        )}
                      >
                        <Flag className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                    )}
                  </div>
                </div>

                {/* Slot 3: Single-line Truncated Title (clean ellipsis + tooltip) + Module Breadcrumb + 3-Line Spoiler-Free Excerpt */}
                <div className="min-w-0 space-y-0.5">
                  <h3
                    title={displayTitle}
                    className="truncate text-[13.5px] font-semibold leading-snug text-foreground group-hover:text-primary transition-colors"
                  >
                    {displayTitle}
                  </h3>
                  {modLabel && (
                    <div className="truncate text-[10.5px] text-muted-foreground">{modLabel}</div>
                  )}
                </div>

                <p
                  data-testid={`flashcard-catalog-excerpt-${card.id}`}
                  className="line-clamp-3 min-h-[3.6rem] flex-1 text-xs leading-relaxed text-foreground/80 break-words"
                >
                  {frontExcerpt}
                </p>

                {/* Slot 4: Clean L4 Borderless Telemetry Footer + Single Play Action (Zero duplicate health pill!) */}
                <div className="flex items-center justify-between gap-2 border-t border-border/75 pt-2 text-[10.5px]">
                  <div
                    data-testid={`flashcard-slot-health-${card.id}`}
                    className="flex min-w-0 items-center gap-1.5 tabular-nums"
                  >
                    <span
                      title={dueSummary.label}
                      className="truncate font-mono text-[10.5px] text-muted-foreground"
                    >
                      {footerTelemetry}
                    </span>
                  </div>

                  <button
                    type="button"
                    data-testid={`flashcard-catalog-play-${card.id}`}
                    title={isEn ? 'Start immersive focus review from this card' : '从此卡开始沉浸精刷'}
                    aria-label={
                      isEn ? `Start review from ${displayTitle}` : `从「${displayTitle}」开始精刷`
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartFromCard(card);
                    }}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border bg-surface-subtle/60 text-muted-foreground hover:border-primary/50 hover:bg-primary-soft/60 hover:text-primary transition-colors cursor-pointer"
                  >
                    <Play className="h-3 w-3" strokeWidth={1.75} />
                  </button>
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
