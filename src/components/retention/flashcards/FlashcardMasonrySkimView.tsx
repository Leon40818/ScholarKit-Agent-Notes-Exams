import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
  MASONRY_COLUMN_TEMPLATES,
  type MasonryColumnCount,
  computeColumnSeededMasonryProfile,
  distributeMasonryColumns,
  extractFlashcardBackBlocks,
  extractFlashcardFrontBlocks,
  isPersonalFlashcard,
} from '@/lib/flashcard-preview';
import { sanitizeStudyHtml } from '@/lib/html-sanitize';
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

function resolveColumnCountForWidth(widthPx: number): MasonryColumnCount {
  if (widthPx >= 1460) return 5;
  if (widthPx >= 1180) return 4;
  if (widthPx >= 840) return 3;
  if (widthPx >= 540) return 2;
  return 1;
}

function decodeMasonryHeaderEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&amp;/gi, '&');
}

/**
 * Strips the redundant top kicker ("概念主动回忆" / "Concept Active Recall") and
 * primary title paragraph from a system concept card's `frontHtml` when rendered inside
 * the Masonry Skim View (where the card header already displays `<h3>{displayTitle}</h3>`).
 * Preserves the secondary subtitle, exam-focus callout, structure cue pills, recall prompts,
 * and any user-renamed custom `<h2>` heading.
 */
export function stripRedundantConceptFrontHeaderHtml(
  html: string,
  displayTitle?: string,
): string {
  if (!html) return '';
  let out = html.trim();
  let strippedKicker = false;

  // 1) Strip semantic, legacy, or post-edit plain concept active-recall kicker paragraph
  const semanticKickerRe = /^<p\b[^>]*\bdata-sk-kicker="concept"[^>]*>[\s\S]*?<\/p>\s*/i;
  const plainKickerRe =
    /^<p\b[^>]*>\s*(?:概念主动回忆|Concept Active Recall)\s*<\/p>\s*/i;
  if (semanticKickerRe.test(out)) {
    out = out.replace(semanticKickerRe, '');
    strippedKicker = true;
  } else if (plainKickerRe.test(out)) {
    out = out.replace(plainKickerRe, '');
    strippedKicker = true;
  }

  // 2) Strip semantic or legacy primary title paragraph duplicated by card `<h3>`
  const semanticTitleRe = /^<p\b[^>]*\bdata-sk-card-title="primary"[^>]*>[\s\S]*?<\/p>\s*/i;
  const legacyTitleRe =
    /^<p\b[^>]*class="[^"]*\btext-lg\b[^"]*\bfont-semibold\b[^"]*"[^>]*>[\s\S]*?<\/p>\s*/i;
  if (semanticTitleRe.test(out)) {
    out = out.replace(semanticTitleRe, '');
  } else if (
    (strippedKicker || out.includes('data-sk-recall-cues')) &&
    legacyTitleRe.test(out)
  ) {
    out = out.replace(legacyTitleRe, '');
  } else if (displayTitle && displayTitle.trim()) {
    // Also strip leading `<h2>` matching `displayTitle` (decoding HTML entities, while keeping custom user titles!)
    const leadingH2 = /^<h2\b[^>]*>([\s\S]*?)<\/h2>\s*/i.exec(out);
    if (leadingH2) {
      const h2Plain = decodeMasonryHeaderEntities(leadingH2[1].replace(/<[^>]+>/g, ''))
        .replace(/\s+/g, ' ')
        .trim();
      if (h2Plain === displayTitle.trim()) {
        out = out.slice(leadingH2[0].length);
      }
    }
  }

  return out.trim();
}

interface MasonryFrontOverflowBoxProps {
  testId: string;
  hideAnswers: boolean;
  maxFrontHeightRem: number;
  fallbackTruncated: boolean;
  contentSignature: string;
  children: React.ReactNode;
}

/**
 * Bounded front-face container that smoothly fades overflow at the bottom edge whenever
 * content exceeds its height ceiling (preventing harsh mid-line clipping on "考查重心").
 */
function MasonryFrontOverflowBox({
  testId,
  hideAnswers,
  maxFrontHeightRem,
  fallbackTruncated,
  contentSignature,
  children,
}: MasonryFrontOverflowBoxProps) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [measuredOverflow, setMeasuredOverflow] = useState(false);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => {
      setMeasuredOverflow(el.scrollHeight > el.clientHeight + 2);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hideAnswers, maxFrontHeightRem, contentSignature]);

  const showFade = measuredOverflow || fallbackTruncated;

  return (
    <div
      ref={boxRef}
      data-testid={testId}
      data-overflow-fade={showFade ? 'true' : 'false'}
      style={hideAnswers ? { maxHeight: `${maxFrontHeightRem}rem` } : undefined}
      className={cn(
        'relative mt-2 text-[12px] leading-relaxed text-foreground/85 break-words overflow-hidden',
        !hideAnswers && 'max-h-[14rem]',
      )}
    >
      {children}
      {showFade && (
        <div
          aria-hidden="true"
          data-testid={`${testId}-fade`}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-surface via-surface/85 to-transparent"
        />
      )}
    </div>
  );
}

/**
 * Pre-Exam Infinite Masonry Skim Mode (`v4.8.7` Equal-Width Multi-Column Seeded Waterfall):
 * - Uses strictly equal-width columns (`MASONRY_COLUMN_TEMPLATES`, supporting up to 5 columns on
 *   wide/full viewports `>= 1460px`) and greedy shortest-column packing without column-splitting artifacts.
 * - Expands maximum single-card back height 1.5x to `33rem` (528px) and applies an independent
 *   deterministic random seed per column to modulate card height & excerpt cadence smoothly.
 * - Deduplicates system concept card front headers against the card `<h3>` and renders a smooth
 *   bottom fade mask whenever front content overflows `14rem` (eliminating harsh mid-line clipping).
 * - Preserves true staggered heights even when "Hide Answers (Self-Check)" is active by rendering
 *   spoiler-free structured front blocks (no uniform 3-line grid collapse!).
 * - Strictly ZERO mastery/rating buttons on cards so rapid skimming never perturbs FSRS intervals.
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
  const [columnCount, setColumnCount] = useState<MasonryColumnCount>(() =>
    typeof window !== 'undefined' ? resolveColumnCountForWidth(window.innerWidth - 280) : 4,
  );
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    const el = gridContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = (w: number) => {
      if (w > 0) setColumnCount(resolveColumnCountForWidth(w));
    };
    sync(el.getBoundingClientRect().width);
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) sync(rect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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

  // Distribute cards across asymmetric columns using greedy shortest-column packing & per-column seeds
  const distributedColumns = useMemo(() => {
    return distributeMasonryColumns(visibleCards, columnCount, (card, colIdx) => {
      const isPersonal = isPersonalFlashcard(card);
      const isCompactCloze = card.cardType === 'cloze' && !isPersonal;
      const profile = computeColumnSeededMasonryProfile(card.id, colIdx, isCompactCloze);
      const frontLen = (card.frontMarkdown || card.frontHtml || card.title).length;
      const backLen = (card.backHtml || card.frontMarkdown || '').length;
      if (hideAnswers) {
        const clampedFront = Math.min(frontLen, profile.maxFrontChars);
        return Math.min(profile.maxFrontHeightRem * 16, 118 + clampedFront * 0.42) + profile.extraBottomPadPx;
      }
      const clampedBack = Math.min(backLen, profile.maxBackChars);
      return (
        Math.min(profile.maxBackHeightRem * 16, 155 + Math.min(frontLen, 180) * 0.25 + clampedBack * 0.36) +
        profile.extraBottomPadPx
      );
    });
  }, [visibleCards, columnCount, hideAnswers]);

  return (
    <div data-testid="flashcard-masonry-skim-view" className="w-full space-y-3">
      {/* Slim Pre-Exam Skim Context Bar (De-Carded Canvas Hairline Strip, Contract C12) */}
      <div
        data-testid="flashcard-masonry-context-bar"
        className="flex flex-wrap items-center justify-between gap-2 border-b border-border/75 bg-transparent pb-2.5 text-xs"
      >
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
              ? 'Equal-width columns · Organic height cadence · Read-only scan (click any card for dual-side view & edits)'
              : '等宽列排布 · 按内容与高度自然错落 · 只读扫盲不改写记忆曲线，点击任意卡片进入双面详情与编辑'}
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

      {/* Explicit Equal-Width Multi-Column Waterfall Container */}
      <div
        ref={gridContainerRef}
        data-testid="flashcard-masonry-skim-grid"
        data-masonry-columns={columnCount}
        style={{ gridTemplateColumns: MASONRY_COLUMN_TEMPLATES[columnCount] }}
        className="grid items-start gap-3.5"
      >
        {distributedColumns.map((colEntries, colIdx) => (
          <div
            key={colIdx}
            data-masonry-col={colIdx}
            className="flex min-w-0 flex-col gap-3.5"
          >
            {colEntries.map(({ item: card }) => {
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

              // Column-independent deterministic profile controls height ceiling (up to 33rem = 1.5x) & block budgets
              const isCompactCloze = card.cardType === 'cloze' && !isPersonal;
              const profile = computeColumnSeededMasonryProfile(card.id, colIdx, isCompactCloze);

              // Strip duplicated concept kicker + primary title already rendered in `<h3>{displayTitle}</h3>`
              const effectiveFrontHtml =
                card.cardType === 'concept' && !isPersonal && card.frontHtml?.trim()
                  ? stripRedundantConceptFrontHeaderHtml(card.frontHtml, displayTitle)
                  : (card.frontHtml ?? '');

              const frontPreview = extractFlashcardFrontBlocks(
                { ...card, frontHtml: effectiveFrontHtml },
                {
                  maxBlocks: hideAnswers ? profile.maxFrontBlocks : 4,
                  maxChars: hideAnswers ? profile.maxFrontChars : isCompactCloze ? 220 : 340,
                },
              );
              const backPreview = !hideAnswers
                ? extractFlashcardBackBlocks(card, {
                    maxBlocks: profile.maxBackBlocks,
                    maxChars: profile.maxBackChars,
                  })
                : null;

              const sanitizeMode = isPersonal ? 'user_flashcard' : 'default';
              const sanitizedFrontHtml = effectiveFrontHtml.trim()
                ? sanitizeStudyHtml(effectiveFrontHtml, { mode: sanitizeMode })
                : '';
              const sanitizedBackHtml =
                !hideAnswers && card.backHtml?.trim()
                  ? sanitizeStudyHtml(card.backHtml, { mode: sanitizeMode })
                  : '';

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

              const isTruncatedAny = hideAnswers
                ? frontPreview.truncated
                : Boolean(backPreview?.truncated || frontPreview.truncated);

              return (
                <article
                  key={card.id}
                  data-testid={`flashcard-skim-card-${card.id}`}
                  data-importance-tier={tier ?? 'none'}
                  data-masonry-density={hideAnswers ? frontPreview.density : (backPreview?.density ?? frontPreview.density)}
                  data-masonry-max-rem={
                    hideAnswers ? profile.maxFrontHeightRem : profile.maxBackHeightRem
                  }
                  role="button"
                  tabIndex={0}
                  onClick={() => onInspectCard(card)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onInspectCard(card);
                    }
                  }}
                  style={{
                    ...(tierStyle?.spineStyle ? { borderLeftColor: tierStyle.spineStyle } : {}),
                    paddingBottom: `${14 + profile.extraBottomPadPx}px`,
                  }}
                  className={cn(
                    'group relative flex w-full flex-col rounded-xl border p-3.5 text-left transition-all cursor-pointer',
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
                            importance
                              ? formatImportanceEvidenceTooltip(importance, locale)
                              : undefined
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

                  {/* Card Title + Module Context */}
                  <h3 className="text-[13.5px] font-semibold leading-snug text-foreground group-hover:text-primary transition-colors">
                    {displayTitle}
                  </h3>
                  {modLabel && (
                    <div className="mt-0.5 truncate text-[10.5px] text-muted-foreground/80">
                      {modLabel}
                    </div>
                  )}

                  {/* Front Prompt: Pre-rendered KaTeX HTML (with CSS cloze masking) or structured fallback */}
                  {(sanitizedFrontHtml || frontPreview.blocks.length > 0) && (
                    <MasonryFrontOverflowBox
                      testId={`flashcard-skim-front-${card.id}`}
                      hideAnswers={hideAnswers}
                      maxFrontHeightRem={profile.maxFrontHeightRem}
                      fallbackTruncated={frontPreview.truncated}
                      contentSignature={`${sanitizedFrontHtml.length}:${frontPreview.blocks.length}:${columnCount}`}
                    >
                      {sanitizedFrontHtml ? (
                        <div
                          className={cn(
                            'sk-prose sk-cloze-masked pointer-events-none text-[12px] leading-relaxed text-foreground/85',
                            '[&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-1 [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-4 [&_li]:my-0.5',
                            '[&_h1]:my-1 [&_h1]:text-[12.5px] [&_h1]:font-semibold [&_h2]:my-1 [&_h2]:text-[12.5px] [&_h2]:font-semibold [&_h3]:my-1 [&_h3]:text-[12px] [&_h3]:font-semibold',
                            '[&_pre]:my-1.5 [&_pre]:overflow-hidden [&_pre]:rounded-md [&_pre]:p-2 [&_pre]:text-[10.5px] [&_table]:my-1 [&_table]:text-[11px]',
                            '[&_.katex]:text-[0.95em] [&_.katex-display]:my-1.5 [&_.katex-display]:overflow-x-hidden',
                          )}
                          dangerouslySetInnerHTML={{ __html: sanitizedFrontHtml }}
                        />
                      ) : (
                        <div className="space-y-1.5">
                          {frontPreview.blocks.map((blk, fIdx) =>
                            blk.kind === 'bullet' ? (
                              <div key={fIdx} className="flex items-start gap-1.5">
                                <span
                                  aria-hidden="true"
                                  className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-muted-foreground/65"
                                />
                                <span>{blk.text}</span>
                              </div>
                            ) : (
                              <p
                                key={fIdx}
                                className={cn(blk.kind === 'headline' && 'font-medium text-foreground')}
                              >
                                {blk.text}
                              </p>
                            ),
                          )}
                        </div>
                      )}
                    </MasonryFrontOverflowBox>
                  )}

                  {/* Back Answer (Pre-rendered KaTeX HTML organically sized up to 33rem per independent column seed) */}
                  {!hideAnswers && (sanitizedBackHtml || (backPreview && backPreview.blocks.length > 0)) && (
                    <div
                      data-testid={`flashcard-skim-back-${card.id}`}
                      style={{ maxHeight: `${profile.maxBackHeightRem}rem` }}
                      className="relative mt-2.5 border-t border-border/65 pt-2.5 overflow-hidden"
                    >
                      {sanitizedBackHtml ? (
                        <div
                          className={cn(
                            'sk-prose pointer-events-none border-l-2 border-primary/30 pl-2.5 text-[12px] leading-relaxed text-muted-foreground break-words',
                            '[&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:my-1 [&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-4 [&_li]:my-0.5',
                            '[&_h1]:my-1 [&_h1]:text-[12.5px] [&_h1]:font-semibold [&_h1]:text-foreground',
                            '[&_h2]:my-1 [&_h2]:text-[12.5px] [&_h2]:font-semibold [&_h2]:text-foreground',
                            '[&_h3]:my-1 [&_h3]:text-[12px] [&_h3]:font-semibold [&_h3]:text-foreground',
                            '[&_strong]:text-foreground/95 [&_code]:text-[11px] [&_pre]:my-1.5 [&_pre]:overflow-hidden [&_pre]:rounded-md [&_pre]:p-2 [&_pre]:text-[10.5px]',
                            '[&_table]:my-1.5 [&_table]:w-full [&_table]:text-[11px] [&_.katex]:text-[0.95em] [&_.katex-display]:my-1.5 [&_.katex-display]:overflow-x-hidden',
                          )}
                          dangerouslySetInnerHTML={{ __html: sanitizedBackHtml }}
                        />
                      ) : backPreview ? (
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
                                  <span>{blk.text}</span>
                                </div>
                              );
                            }
                            return <p key={bIdx}>{blk.text}</p>;
                          })}
                        </div>
                      ) : null}
                      {backPreview && backPreview.truncated && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-surface via-surface/85 to-transparent"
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
                        {isTruncatedAny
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
        ))}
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
