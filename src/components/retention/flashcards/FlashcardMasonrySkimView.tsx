import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  CircleDot,
  Eye,
  EyeOff,
  Flag,
  Layers,
  Lightbulb,
  Maximize2,
  PenLine,
  Star,
} from 'lucide-react';
import type { CompiledCourse, ImportanceTier, MasteryStatus } from '@schema/index';
import type { StoredFsrsCard } from '@/engine/db';
import { useColorLegends } from '@/engine/study-context';
import { formatStudyColorTooltip } from '@/lib/annotation-colors';
import {
  IMPORTANCE_TIER_META,
  formatImportanceEvidenceTooltip,
  type ConceptImportanceRecord,
} from '@/lib/concept-importance';
import { FLAG_META } from '@/lib/flags';
import {
  extractFlashcardBackBlocks,
  extractFlashcardFrontExcerpt,
  isPersonalFlashcard,
} from '@/lib/flashcard-preview';
import type { UiLocale } from '@/lib/i18n';
import { masteryToScore } from '@/lib/mastery';
import { cn } from '@/lib/utils';
import { IMPORTANCE_CARD_STYLE } from './FlashcardCatalogGrid';

export interface FlashcardMasonrySkimViewProps {
  cards: readonly StoredFsrsCard[];
  course: CompiledCourse;
  importanceMap: ReadonlyMap<string, ConceptImportanceRecord>;
  getConceptStatus: (conceptId: string) => MasteryStatus | null;
  getConceptUserMnemonic: (conceptId: string) => string | undefined;
  leechThreshold: number;
  isEn: boolean;
  locale: UiLocale;
  pickText: (bilingual: { en: string; zh: string }, fallback: string) => string;
  onInspectCard: (card: StoredFsrsCard) => void;
}

const INITIAL_BATCH_SIZE = 48;
const LOAD_MORE_STEP = 36;

/**
 * Pre-Exam Infinite Masonry Skim Mode (`v4.8.4` Organic-Height Masonry Redesign).
 * - Preserves true vertical masonry rhythm: short cloze/definition cards stay compact (~150px),
 *   multi-bullet concepts breathe naturally (~240–340px), and long derivations expand gracefully
 *   up to `max-h-[24rem]` with a soft bottom fade + trailing ellipsis (`…`).
 * - Front and back are expanded by default (optional `hideAnswers` self-check toggle).
 * - Strictly ZERO mastery/rating buttons on cards so rapid skimming never perturbs FSRS intervals.
 * - Clicking any card opens `FlashcardDetailEditModal` (defaults to Both Sides for reading & edits).
 */
export function FlashcardMasonrySkimView({
  cards,
  course,
  importanceMap,
  getConceptStatus,
  getConceptUserMnemonic,
  leechThreshold,
  isEn,
  locale,
  pickText,
  onInspectCard,
}: FlashcardMasonrySkimViewProps) {
  const { colorLegends } = useColorLegends();
  const [visibleCount, setVisibleCount] = useState(INITIAL_BATCH_SIZE);
  const [hideAnswers, setHideAnswers] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const moduleTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of course.modules) {
      map.set(m.meta.id, pickText(m.meta.title, m.meta.title.zh));
    }
    return map;
  }, [course.modules, pickText]);

  useEffect(() => {
    setVisibleCount(INITIAL_BATCH_SIZE);
  }, [cards.length]);

  const hasMore = visibleCount < cards.length;

  useEffect(() => {
    if (!hasMore) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => Math.min(cards.length, prev + LOAD_MORE_STEP));
        }
      },
      { rootMargin: '320px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, cards.length]);

  const visibleCards = useMemo(() => cards.slice(0, visibleCount), [cards, visibleCount]);

  return (
    <div data-testid="flashcard-masonry-skim-view" className="w-full space-y-3">
      {/* Slim Pre-Exam Skim Context Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-surface-subtle/35 px-3.5 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
          <span className="font-medium text-foreground tabular-nums">
            {isEn
              ? `${cards.length} flashcards · Pre-Exam Masonry Skim`
              : `共 ${cards.length} 张闪卡 · 考前无界瀑布流速览`}
          </span>
          <span aria-hidden="true" className="text-border">
            ·
          </span>
          <span>
            {isEn
              ? 'Natural staggered layout · Read-only scan (click any card for dual-side view & edits)'
              : '按内容密度自然参差排布 · 只读扫盲不改写记忆曲线，点击任意卡片进入双面详情与编辑'}
          </span>
        </div>

        <button
          type="button"
          data-testid="flashcard-skim-toggle-answers-btn"
          aria-pressed={hideAnswers}
          onClick={() => setHideAnswers((v) => !v)}
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
            hideAnswers
              ? 'border-primary/45 bg-primary-soft/55 text-primary'
              : 'border-border bg-surface text-muted-foreground hover:border-primary/35 hover:text-foreground',
          )}
        >
          {hideAnswers ? (
            <Eye className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          ) : (
            <EyeOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          )}
          <span>
            {hideAnswers
              ? isEn
                ? 'Show All Answers'
                : '展开全部背面答案'
              : isEn
                ? 'Hide Answers (Self-Check)'
                : '暂时收起背面自测'}
          </span>
        </button>
      </div>

      {/* Organic Multi-Column Vertical Infinite Masonry Waterfall */}
      <div
        data-testid="flashcard-masonry-skim-grid"
        className="columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-3.5"
      >
        {visibleCards.map((card) => {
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
          const masteryLevel = masteryStatus ? masteryToScore(masteryStatus) : 0;
          const isPersonal = isPersonalFlashcard(card);
          const isLeech = Boolean(card.leechFlagged || card.lapses >= leechThreshold);

          // Adaptive prompt & structured back content to create authentic staggered card heights
          const isCompactCloze = card.cardType === 'cloze' && !isPersonal;
          const frontExcerpt = extractFlashcardFrontExcerpt(card, isCompactCloze ? 130 : 210);
          const frontDiffersFromTitle =
            frontExcerpt.trim().toLowerCase() !== displayTitle.trim().toLowerCase();
          const backPreview = extractFlashcardBackBlocks(card, {
            maxBlocks: isCompactCloze ? 2 : 5,
            maxChars: isCompactCloze ? 220 : 580,
          });
          const mnemonic =
            card.userMnemonic?.trim() ||
            (card.conceptId ? getConceptUserMnemonic(card.conceptId)?.trim() : undefined) ||
            concept?.memoryAnchor?.trim() ||
            '';
          const flagColor = card.flagColor ?? null;
          const flagMeta = flagColor ? FLAG_META[flagColor] : null;
          const flagTooltip = flagColor
            ? formatStudyColorTooltip('flag', flagColor, colorLegends, locale)
            : undefined;

          const TypeIcon = isPersonal
            ? PenLine
            : card.cardType === 'question'
              ? AlertCircle
              : card.cardType === 'cloze'
                ? Layers
                : BookOpen;

          const typeLabel = isPersonal
            ? isEn
              ? 'Personal'
              : '个人'
            : card.cardType === 'question'
              ? isEn
                ? 'Exam Q'
                : '题型'
              : card.cardType === 'cloze'
                ? isEn
                  ? 'Cloze'
                  : '挖空'
                : isEn
                  ? 'Concept'
                  : '概念';

          const healthBadge = isLeech
            ? {
                icon: AlertTriangle,
                label: isEn ? `Fragile ×${card.lapses}` : `易忘 ×${card.lapses}`,
                cls: 'border-sem-core/40 bg-sem-core-soft/45 text-sem-core',
              }
            : masteryLevel >= 4
              ? {
                  icon: CheckCircle2,
                  label: isEn ? 'Mastered' : '已掌握',
                  cls: 'border-sem-ok/35 bg-sem-ok-soft/40 text-sem-ok',
                }
              : masteryLevel > 0 && masteryLevel <= 2
                ? {
                    icon: CircleDot,
                    label: isEn ? `Weak ${masteryLevel}/5` : `薄弱 ${masteryLevel}/5`,
                    cls: 'border-sem-warn/40 bg-sem-warn-soft/45 text-sem-warn',
                  }
                : null;

          return (
            <article
              key={card.id}
              data-testid={`flashcard-skim-card-${card.id}`}
              data-importance-tier={tier ?? 'none'}
              data-masonry-density={backPreview.density}
              role="button"
              tabIndex={0}
              onClick={() => onInspectCard(card)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onInspectCard(card);
                }
              }}
              style={
                tierStyle?.spineStyle
                  ? { borderLeftColor: tierStyle.spineStyle }
                  : undefined
              }
              className={cn(
                'group relative mb-3.5 inline-flex w-full break-inside-avoid flex-col rounded-xl border p-3.5 text-left transition-all cursor-pointer',
                'hover:shadow-md hover:border-primary/45 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                tierStyle ? tierStyle.cardClass : 'border-border bg-surface',
              )}
            >
              {/* SLOT 1 (Top-Left: Objective Identity) + SLOT 2 (Top-Right: Personal Marks ONLY) */}
              <div className="flex items-center justify-between gap-2 pb-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  {tier && tierMeta && tierStyle && (
                    <span
                      title={
                        importance ? formatImportanceEvidenceTooltip(importance, locale) : undefined
                      }
                      className={cn(
                        'inline-flex h-5 min-w-[20px] items-center justify-center rounded-md border px-1.5 font-mono text-[10px] font-bold leading-none tabular-nums',
                        tierStyle.badgeClass,
                      )}
                    >
                      {tier}
                    </span>
                  )}
                  <span className="inline-flex h-5 items-center gap-1 rounded-md border border-border/75 bg-surface-subtle/60 px-1.5 text-[10.5px] font-medium text-muted-foreground">
                    <TypeIcon className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                    <span>{typeLabel}</span>
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {flagMeta && (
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
                  {card.starred && (
                    <span
                      title={isEn ? 'Starred' : '已收藏'}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-sem-warn-soft/65 text-sem-warn"
                    >
                      <Star className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                    </span>
                  )}
                </div>
              </div>

              {/* Front Prompt (Natural Typographic Hierarchy — Zero Boilerplate Uppercase Headers) */}
              <h3 className="text-[13.5px] font-semibold leading-snug text-foreground group-hover:text-primary transition-colors">
                {displayTitle}
              </h3>
              {modLabel && (
                <div className="mt-0.5 truncate text-[10.5px] text-muted-foreground/80">
                  {modLabel}
                </div>
              )}

              {frontDiffersFromTitle && (
                <p
                  data-testid={`flashcard-skim-front-${card.id}`}
                  className="mt-2 text-[12px] leading-relaxed text-foreground/85 line-clamp-3 break-words"
                >
                  {frontExcerpt}
                </p>
              )}

              {/* Back Answer (Organically Sized Structured Blocks: Short Crisp -> Medium Bullets -> Rich Fade) */}
              {!hideAnswers && backPreview.blocks.length > 0 && (
                <div
                  data-testid={`flashcard-skim-back-${card.id}`}
                  className="relative mt-2.5 border-t border-border/65 pt-2.5 max-h-[22rem] overflow-hidden"
                >
                  <div className="space-y-1.5 border-l-2 border-primary/30 pl-2.5 text-[12px] leading-relaxed text-muted-foreground break-words">
                    {backPreview.blocks.map((blk, bIdx) => {
                      if (blk.kind === 'headline') {
                        return (
                          <div
                            key={bIdx}
                            className="font-semibold text-[12.5px] text-sem-ok leading-snug"
                          >
                            {blk.text}
                          </div>
                        );
                      }
                      if (blk.kind === 'bullet') {
                        return (
                          <div key={bIdx} className="flex items-start gap-1.5">
                            <span
                              aria-hidden="true"
                              className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-primary/60"
                            />
                            <span className="line-clamp-4">{blk.text}</span>
                          </div>
                        );
                      }
                      return (
                        <p key={bIdx} className="line-clamp-6">
                          {blk.text}
                        </p>
                      );
                    })}
                  </div>
                  {backPreview.truncated && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-gradient-to-t from-surface via-surface/80 to-transparent"
                    />
                  )}
                </div>
              )}

              {/* Optional Compact 1-Line Mnemonic Cue */}
              {!hideAnswers && mnemonic && (
                <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-surface-subtle/60 px-2 py-1 text-[11px] text-foreground/85">
                  <Lightbulb className="h-3 w-3 shrink-0 text-sem-warn" strokeWidth={1.75} />
                  <span className="truncate">{mnemonic}</span>
                </div>
              )}

              {/* Footer: Read-Only Health State + Dual-View Cue (ZERO mastery rating buttons!) */}
              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/55 pt-2 text-[10.5px]">
                <div className="flex min-w-0 items-center gap-1.5">
                  {healthBadge ? (
                    <span
                      className={cn(
                        'inline-flex h-5 items-center gap-1 rounded-md border px-1.5 text-[10px] font-medium whitespace-nowrap',
                        healthBadge.cls,
                      )}
                    >
                      <healthBadge.icon className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                      <span>{healthBadge.label}</span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground/70">
                      {isEn ? 'Unrated' : '未评估'}
                    </span>
                  )}
                </div>

                <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-muted-foreground group-hover:text-primary transition-colors">
                  <Maximize2 className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                  <span>
                    {backPreview.truncated
                      ? isEn
                        ? 'Read full'
                        : '展开全文'
                      : isEn
                        ? 'Dual View'
                        : '双面详情'}
                  </span>
                </span>
              </div>
            </article>
          );
        })}
      </div>

      {/* Infinite Scroll Sentinel + Fallback Load All */}
      {hasMore && (
        <div ref={sentinelRef} className="flex items-center justify-center py-4">
          <button
            type="button"
            data-testid="flashcard-skim-load-more-btn"
            onClick={() => setVisibleCount(cards.length)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3.5 py-1.5 text-xs font-medium text-muted-foreground hover:border-primary/45 hover:text-foreground transition-colors cursor-pointer"
          >
            <span>
              {isEn
                ? `Loaded ${visibleCards.length} / ${cards.length} · Click to show all`
                : `已加载 ${visibleCards.length} / ${cards.length} 张 · 点击展开剩余全部`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
