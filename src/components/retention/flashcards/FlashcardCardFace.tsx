import React, { useMemo } from 'react';
import { Eye, Lightbulb, MessageSquare, Sparkles } from 'lucide-react';
import type { CompiledConceptBlock } from '@schema/index';
import type { ConceptAnnotationRecord, StoredFsrsCard } from '@/engine/db';
import { sanitizeStudyHtml } from '@/lib/html-sanitize';
import { sortAnnotationsPinnedFirst } from '@/lib/text-decorations';
import { RichHtml } from '@/components/study/RichHtml';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface FlashcardCardFaceProps {
  card: StoredFsrsCard;
  linkedConcept: CompiledConceptBlock | null;
  frontHtml: string;
  backHtml: string;
  flipped: boolean;
  isEn: boolean;
  /** Single-source mnemonic resolution: card.userMnemonic || concept.userMnemonic || linkedConcept.memoryAnchor */
  resolvedMnemonic?: string;
  annotations: readonly ConceptAnnotationRecord[];
  /** When true, tapping blank non-interactive space on EITHER front or back toggles flip cleanly. */
  enableTapToFlip?: boolean;
  /** Legacy front-only tap-to-flip flag (kept for ClozeStudioModal preview compatibility). */
  enableTapFrontToFlip?: boolean;
  /** Optional explicit override for front `.sk-cloze` masking (e.g. Cloze Studio Both-Sides preview). */
  frontMasked?: boolean;
  /** Optional batch reveal signal forwarded to the front `<RichHtml>` instance. */
  frontRevealSignal?: number;
  /** Optional batch hide signal forwarded to the front `<RichHtml>` instance. */
  frontHideSignal?: number;
  onToggleFlip?: () => void;
  onFlipToBack?: () => void;
  onOpenAnnotations?: () => void;
  /**
   * Controls scrolling behavior:
   * - `'internal'` (default): card face itself is a bounded scroll container (`overflow-y-auto overscroll-contain`), used in fixed-height immersive focus stage.
   * - `'flow'`: card face flows naturally inside an outer scroll pane (`FlashcardDetailEditModal`, `ClozeStudioModal`) so mouse wheel works across the entire pane.
   */
  scrollMode?: 'internal' | 'flow';
  className?: string;
  bodyScrollRef?: React.RefObject<HTMLDivElement | null>;
}

const TAP_FLIP_INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, details, summary, .sk-cloze, .sk-term, .sk-inline-diagram, img, [data-no-tap-flip="true"]';

/**
 * Shared Flashcard Front/Back Content Face.
 * - Deduplicates mnemonic annotations against the single-source mnemonic banner on back face
 * - Supports safe bidirectional Tap-to-Flip (front <-> back) guarded by `window.getSelection()?.isCollapsed`
 *   and interactive inner elements
 */
export function FlashcardCardFace({
  card,
  frontHtml,
  backHtml,
  flipped,
  isEn,
  resolvedMnemonic,
  annotations,
  enableTapToFlip = false,
  enableTapFrontToFlip = false,
  frontMasked,
  frontRevealSignal = 0,
  frontHideSignal = 0,
  onToggleFlip,
  onFlipToBack,
  onOpenAnnotations,
  scrollMode = 'internal',
  className,
  bodyScrollRef,
}: FlashcardCardFaceProps) {
  const isUserCustomCard =
    card.sourceOrigin === 'custom_cloze' ||
    card.sourceOrigin === 'custom_note' ||
    card.id.includes(':custom:') ||
    Boolean(card.frontMarkdown) ||
    Boolean(card.backMarkdown);

  // Enforce strict `user_flashcard` anti-UI-redressing sanitization once per render on custom cards
  const sanitizedFrontHtml = useMemo(
    () =>
      sanitizeStudyHtml(frontHtml, {
        mode: isUserCustomCard ? 'user_flashcard' : 'default',
      }),
    [frontHtml, isUserCustomCard],
  );

  const sanitizedBackHtml = useMemo(
    () =>
      flipped
        ? sanitizeStudyHtml(backHtml, {
            mode: isUserCustomCard ? 'user_flashcard' : 'default',
          })
        : '',
    [backHtml, flipped, isUserCustomCard],
  );

  const effectiveFrontMasked = useMemo(() => {
    if (typeof frontMasked === 'boolean') return frontMasked;
    const hasCloze =
      card.cardType === 'cloze' ||
      card.sourceOrigin === 'custom_cloze' ||
      sanitizedFrontHtml.includes('sk-cloze');
    return hasCloze && !flipped;
  }, [card.cardType, card.sourceOrigin, flipped, frontMasked, sanitizedFrontHtml]);

  // Top 2 non-duplicate annotations shown on back face (pinned always first, filters out mnemonic identical to banner!)
  const backPreviewAnnotations = useMemo(() => {
    if (!flipped || annotations.length === 0) return [];
    const normMnemonic = (resolvedMnemonic ?? '').trim();
    return sortAnnotationsPinnedFirst(
      annotations.filter((ann) => {
        if (ann.kind === 'mnemonic' && normMnemonic && ann.answerExcerpt.trim() === normMnemonic) {
          return false;
        }
        return true;
      }),
    ).slice(0, 2);
  }, [flipped, annotations, resolvedMnemonic]);

  const handleCardSurfaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;

    // Interactive session-local checklist toggle without flipping card
    const checkItem = target?.closest<HTMLElement>('.sk-checklist > li');
    if (checkItem && !target?.closest('a, button, .sk-cloze')) {
      const nextChecked = checkItem.getAttribute('data-checked') === 'true' ? 'false' : 'true';
      checkItem.setAttribute('data-checked', nextChecked);
      e.stopPropagation();
      return;
    }

    // Keep `.sk-cloze` click-to-reveal isolated so outer containers never mis-flip
    if (target?.closest('.sk-cloze')) {
      e.stopPropagation();
      return;
    }

    if (target?.closest(TAP_FLIP_INTERACTIVE_SELECTOR)) {
      return;
    }

    const sel = typeof window !== 'undefined' ? window.getSelection() : null;
    if (sel && !sel.isCollapsed) return;

    if (enableTapToFlip && onToggleFlip) {
      onToggleFlip();
      return;
    }
    if (enableTapFrontToFlip && !flipped && onFlipToBack) {
      onFlipToBack();
    }
  };

  const canTapSurface =
    (enableTapToFlip && Boolean(onToggleFlip)) ||
    (enableTapFrontToFlip && !flipped && Boolean(onFlipToBack));

  return (
    <div
      ref={bodyScrollRef}
      data-testid="flashcard-card-face-surface"
      data-scroll-mode={scrollMode}
      onClick={handleCardSurfaceClick}
      className={cn(
        scrollMode === 'internal'
          ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain sk-scroll-pane px-5 sm:px-7 py-5 space-y-5'
          : 'px-5 sm:px-7 py-5 space-y-5',
        canTapSurface && 'cursor-pointer',
        className,
      )}
    >
      {/* Front Prompt */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          <span>{isEn ? 'Recall Prompt' : '正面 · 主动回忆'}</span>
          {card.reps > 0 && (
            <span className="font-mono text-[10.5px] normal-case tabular-nums">
              {isEn ? `${card.reps} reviews` : `已复习 ${card.reps} 次`}
              {card.lapses > 0
                ? isEn
                  ? ` · ${card.lapses} lapses`
                  : ` · 遗忘 ${card.lapses} 次`
                : ''}
            </span>
          )}
        </div>
        <div className="text-base leading-relaxed">
          <RichHtml
            key={card.id}
            html={sanitizedFrontHtml}
            masked={effectiveFrontMasked}
            revealSignal={frontRevealSignal}
            hideSignal={frontHideSignal}
            sanitize={false}
            disableDecorations
          />
        </div>
      </div>

      {/* Back Answer + Single-Source Mnemonic + Latest 2 Deduplicated Annotations */}
      {flipped && (
        <div
          data-testid="flashcard-back-face"
          className="space-y-4 border-t border-border pt-4 animate-in fade-in duration-150"
        >
          <div className="text-[11px] font-medium uppercase tracking-wider text-primary">
            {isEn ? 'Reference Answer & Explanation' : '背面 · 参考解析'}
          </div>

          <div className="text-sm leading-relaxed">
            <RichHtml
              key={`${card.id}:back`}
              html={sanitizedBackHtml}
              sanitize={false}
              disableDecorations
            />
          </div>

          {/* Single-Source Mnemonic Cue */}
          {resolvedMnemonic && (
            <div
              data-testid="flashcard-mnemonic-banner"
              className="flex items-start gap-2 rounded-xl border border-sem-warn/35 bg-sem-warn-soft/35 px-3.5 py-2.5 text-xs"
            >
              <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-sem-warn" strokeWidth={1.75} />
              <div className="min-w-0">
                <div className="text-[10.5px] font-semibold text-sem-warn">
                  {isEn ? 'Memory Mnemonic' : '速记口诀'}
                </div>
                <p className="mt-0.5 font-medium text-foreground break-words">
                  {resolvedMnemonic}
                </p>
              </div>
            </div>
          )}

          {/* Embedded Latest 2 Linked Annotations Preview */}
          {backPreviewAnnotations.length > 0 && (
            <div
              data-testid="flashcard-back-annotations-preview"
              data-no-tap-flip="true"
              className="rounded-xl border border-border bg-surface-subtle/40 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                  <MessageSquare className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                  {isEn
                    ? `Linked Notes (${annotations.length})`
                    : `关联批注精华（共 ${annotations.length} 条）`}
                </span>
                {onOpenAnnotations && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={onOpenAnnotations}
                    className="h-6 px-2 text-[11px] text-primary"
                  >
                    <Eye className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'View all' : '查看全部'}
                  </Button>
                )}
              </div>
              <div className="space-y-1.5">
                {backPreviewAnnotations.map((ann) => (
                  <div
                    key={ann.id}
                    className="rounded-lg border border-border/75 bg-surface px-2.5 py-1.5 text-xs space-y-0.5"
                  >
                    {ann.quote && (
                      <div className="line-clamp-1 text-[10.5px] text-muted-foreground">
                        “{ann.quote}”
                      </div>
                    )}
                    <div className="flex items-start gap-1.5">
                      {(ann.origin === 'ai' || ann.origin === 'ai_edited') && (
                        <Sparkles
                          className="mt-0.5 h-3 w-3 shrink-0 text-primary"
                          strokeWidth={1.75}
                        />
                      )}
                      <p className="line-clamp-2 text-foreground/90 break-words">
                        {ann.answerExcerpt}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
