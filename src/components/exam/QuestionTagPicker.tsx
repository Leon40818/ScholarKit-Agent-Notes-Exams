import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import { createPortal } from 'react-dom';
import { Check, Plus, Tag, X } from 'lucide-react';
import { useCourseQuestionTags } from '@/hooks/use-question-tags';
import {
  STUDY_COLORS,
  getStudyColorShortLabel,
  type StudyColor,
} from '@/lib/annotation-colors';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { useStackedAnchoredPopover } from '@/lib/popover-stack';
import {
  MAX_TAGS_PER_QUESTION,
  MAX_TAG_WEIGHTED_LEN,
  TOP_QUESTION_TAGS_LIMIT,
  getTopUsedQuestionTags,
  measureTagWeightedLength,
  normalizeTagLabel,
  sanitizeTagLabel,
  validateTagLabel,
} from '@/lib/question-tags';
import { cn } from '@/lib/utils';

export interface QuestionTagPickerProps {
  courseId: string;
  examId: string;
  questionId: string;
  locale?: UiLocale;
  readOnly?: boolean;
  compact?: boolean;
  dataTestIdPrefix?: string;
  className?: string;
}

/**
 * ACV adaptive CSS-variable styling for any of the 5 `StudyColor` tokens.
 * Tracks Light/Dark and all 22 presets via `var(--flag-{c})` & `var(--flag-{c}-soft)`.
 */
export function getQuestionTagBadgeStyle(color: StudyColor): React.CSSProperties {
  return {
    color: `var(--flag-${color})`,
    backgroundColor: `color-mix(in srgb, var(--flag-${color}-soft) 84%, transparent)`,
    borderColor: `color-mix(in srgb, var(--flag-${color}) 36%, transparent)`,
  };
}

export function getQuestionTagSwatchStyle(
  color: StudyColor,
  selected: boolean,
): React.CSSProperties {
  return {
    backgroundColor: `var(--flag-${color})`,
    boxShadow: selected
      ? `0 0 0 2px var(--surface), 0 0 0 3.5px var(--flag-${color})`
      : undefined,
  };
}

function formatWeightedLength(len: number): string {
  return Number.isInteger(len) ? String(len) : len.toFixed(1);
}

/**
 * Shared inline 5-color custom Question Tag badges + anchored `+` Popover picker
 * for `QuestionCard`, `DrawerQuestionPreview`, and `ErrorNotebook`.
 *
 * Enforces:
 * - ACV adaptive 5-color CSS variables (`--flag-{c}` / `--flag-{c}-soft` / `color-mix`)
 * - Top-10 most-used course tags in popover (`getTopUsedQuestionTags(tags, 10)`)
 * - Live Unicode weighted length gauge (`weightedLength / 25`, blocking `> 25`)
 * - Hard cap of `MAX_TAGS_PER_QUESTION = 5` tags per question
 */
export function QuestionTagPicker({
  courseId,
  examId,
  questionId,
  locale: localeProp,
  readOnly = false,
  compact = false,
  dataTestIdPrefix,
  className,
}: QuestionTagPickerProps) {
  const { locale: contextLocale } = useI18n();
  const locale = localeProp ?? contextLocale;
  const isEn = locale === 'en';

  const {
    tags: courseTags,
    getTagsForQuestion,
    toggleTagOnQuestion,
    createAndAttachTag,
    removeTagFromQuestion,
  } = useCourseQuestionTags(courseId);

  const attachedTags = getTagsForQuestion(examId, questionId);
  const attachedIdSet = useMemo(() => new Set(attachedTags.map((t) => t.id)), [attachedTags]);
  const atCap = attachedTags.length >= MAX_TAGS_PER_QUESTION;

  const topUsedTags = useMemo(
    () => getTopUsedQuestionTags(courseTags, TOP_QUESTION_TAGS_LIMIT),
    [courseTags],
  );

  const [open, setOpen] = useState(false);
  const [draftLabel, setDraftLabel] = useState('');
  const [selectedColor, setSelectedColor] = useState<StudyColor>('blue');
  const [busy, setBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reactId = useId();
  const prefix = dataTestIdPrefix || 'question-tag-picker';
  const layerId = `question-tag-picker:${courseId}:${examId}:${questionId}:${reactId}`;

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setFeedbackError(null);
    }
  }, []);

  const { popoverRef, position } = useStackedAnchoredPopover({
    open: !readOnly && open,
    onOpenChange: handleOpenChange,
    layerId,
    anchorRef: triggerRef,
    preferredWidth: 300,
    minWidth: 260,
    maxHeightCap: 390,
    estimatedHeight: 330,
    align: 'start',
    offset: 6,
    margin: 12,
  });

  useEffect(() => {
    if (!open || readOnly) return;
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, readOnly]);

  const cleanedDraft = useMemo(() => sanitizeTagLabel(draftLabel), [draftLabel]);
  const draftValidation = useMemo(() => validateTagLabel(draftLabel), [draftLabel]);
  const liveWeightedLength = useMemo(
    () => (cleanedDraft ? measureTagWeightedLength(cleanedDraft) : 0),
    [cleanedDraft],
  );
  const isOverLength = liveWeightedLength > MAX_TAG_WEIGHTED_LEN;
  const gaugePct = Math.min(100, (liveWeightedLength / MAX_TAG_WEIGHTED_LEN) * 100);

  const matchingExistingTag = useMemo(() => {
    if (!draftValidation.normalized) return undefined;
    return courseTags.find(
      (t) => normalizeTagLabel(t.normalizedLabel || t.label) === draftValidation.normalized,
    );
  }, [courseTags, draftValidation.normalized]);

  const isUpdatingAttachedTag = Boolean(
    matchingExistingTag && attachedIdSet.has(matchingExistingTag.id),
  );
  const canCreateOrAttach =
    draftValidation.valid && !busy && (!atCap || isUpdatingAttachedTag);

  const capTooltip = isEn
    ? `Maximum ${MAX_TAGS_PER_QUESTION} tags per question reached — remove one first`
    : `单题最多添加 ${MAX_TAGS_PER_QUESTION} 个标签，请先移除已有标签`;

  const handleSubmitCreate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || readOnly) return;
    if (!draftValidation.valid) {
      if (draftValidation.reason === 'too_long') {
        setFeedbackError(
          isEn
            ? 'Tag exceeds max length (<=10 CJK or <=25 ASCII chars)'
            : '标签超出长度上限（中文 ≤10 字 / 英文 ≤25 字符）',
        );
      }
      return;
    }
    if (atCap && !isUpdatingAttachedTag) {
      setFeedbackError(capTooltip);
      return;
    }

    setBusy(true);
    setFeedbackError(null);
    try {
      const res = await createAndAttachTag(examId, questionId, draftLabel, selectedColor);
      if (res.ok) {
        setDraftLabel('');
      } else if (res.reason === 'max_tags_reached') {
        setFeedbackError(capTooltip);
      } else if (res.reason === 'too_long') {
        setFeedbackError(
          isEn
            ? 'Tag exceeds max length (<=10 CJK or <=25 ASCII chars)'
            : '标签超出长度上限（中文 ≤10 字 / 英文 ≤25 字符）',
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleToggleTopTag = async (tagId: string) => {
    if (busy || readOnly) return;
    const isAttached = attachedIdSet.has(tagId);
    if (!isAttached && atCap) {
      setFeedbackError(capTooltip);
      return;
    }
    setBusy(true);
    setFeedbackError(null);
    try {
      const res = await toggleTagOnQuestion(examId, questionId, tagId);
      if (!res.ok && res.reason === 'max_tags_reached') {
        setFeedbackError(capTooltip);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveBadge = async (
    e: React.MouseEvent<HTMLButtonElement>,
    tagId: string,
  ) => {
    e.stopPropagation();
    if (busy || readOnly) return;
    setBusy(true);
    setFeedbackError(null);
    try {
      await removeTagFromQuestion(examId, questionId, tagId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-testid={prefix}
      className={cn('inline-flex flex-wrap items-center gap-1', className)}
    >
      {attachedTags.map((tag) => (
        <span
          key={tag.id}
          data-testid={`${prefix}-badge-${tag.id}`}
          data-tag-color={tag.color}
          style={getQuestionTagBadgeStyle(tag.color)}
          className={cn(
            'inline-flex max-w-[14rem] items-center gap-1 rounded-full border font-medium transition-colors',
            compact
              ? 'h-[19px] px-1.5 text-[10px] leading-none'
              : 'h-5 px-2 text-[11px] leading-none',
          )}
        >
          <span
            aria-hidden="true"
            style={{ backgroundColor: `var(--flag-${tag.color})` }}
            className={cn('shrink-0 rounded-full', compact ? 'h-1.5 w-1.5' : 'h-1.5 w-1.5')}
          />
          <span className="truncate">{tag.label}</span>
          {!readOnly && (
            <button
              type="button"
              disabled={busy}
              data-testid={`${prefix}-remove-${tag.id}`}
              aria-label={
                isEn ? `Remove tag ${tag.label}` : `移除标签 ${tag.label}`
              }
              title={isEn ? `Remove "${tag.label}"` : `移除「${tag.label}」`}
              onClick={(e) => void handleRemoveBadge(e, tag.id)}
              className="ml-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full opacity-75 transition-opacity hover:opacity-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-ring cursor-pointer"
            >
              <X className="h-2.5 w-2.5" strokeWidth={2} aria-hidden="true" />
            </button>
          )}
        </span>
      ))}

      {!readOnly && (
        <button
          ref={triggerRef}
          type="button"
          data-testid={`${prefix}-trigger`}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={
            atCap
              ? capTooltip
              : isEn
                ? 'Add or manage question tags'
                : '添加或管理题目标签'
          }
          title={
            atCap
              ? capTooltip
              : isEn
                ? `Add question tag (${attachedTags.length}/${MAX_TAGS_PER_QUESTION})`
                : `添加题目标签（${attachedTags.length}/${MAX_TAGS_PER_QUESTION}）`
          }
          onClick={(e) => {
            e.stopPropagation();
            handleOpenChange(!open);
          }}
          className={cn(
            'inline-flex items-center justify-center gap-0.5 rounded-full border border-dashed transition-colors cursor-pointer',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            compact ? 'h-[19px] px-1.5 text-[10px]' : 'h-5 px-1.5 text-[11px]',
            open
              ? 'border-primary/60 bg-primary-soft/50 text-primary'
              : atCap
                ? 'border-border/80 bg-surface-subtle/50 text-muted-foreground hover:border-border-strong hover:text-foreground'
                : 'border-border-strong/75 bg-surface text-muted-foreground hover:border-primary/50 hover:bg-primary-soft/25 hover:text-foreground',
          )}
        >
          <Plus className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {!compact && attachedTags.length === 0 && (
            <span className="pr-0.5 font-medium">
              {isEn ? 'Tag' : '标签'}
            </span>
          )}
        </button>
      )}

      {!readOnly &&
        open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={isEn ? 'Question tags picker' : '题目标签选择器'}
            data-testid={`${prefix}-popover`}
            data-sk-popover="true"
            data-sk-modal-keys="true"
            style={{
              left: position.left,
              top: position.top,
              bottom: position.bottom,
              width: position.width,
              maxHeight: position.maxHeight,
            }}
            onClick={(e) => e.stopPropagation()}
            className="no-print fixed z-[var(--z-popover)] flex flex-col overflow-hidden rounded-xl border border-border-strong/80 bg-surface text-foreground shadow-xl"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/75 px-3 py-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Tag className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                <span>{isEn ? 'Question Tags' : '题目标签'}</span>
              </div>
              <span
                title={atCap ? capTooltip : undefined}
                data-testid={`${prefix}-quota`}
                className={cn(
                  'rounded-full border px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums',
                  atCap
                    ? 'border-sem-warn/45 bg-sem-warn-soft/75 text-sem-warn font-semibold'
                    : 'border-border bg-surface-subtle text-muted-foreground',
                )}
              >
                {attachedTags.length} / {MAX_TAGS_PER_QUESTION}
              </span>
            </div>

            {/* Create New Tag Form */}
            <form
              onSubmit={(e) => void handleSubmitCreate(e)}
              className="shrink-0 space-y-2 border-b border-border/70 px-3 py-2.5"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <input
                    ref={inputRef}
                    type="text"
                    value={draftLabel}
                    data-testid={`${prefix}-input`}
                    onChange={(e) => {
                      setDraftLabel(e.target.value);
                      if (feedbackError) setFeedbackError(null);
                    }}
                    placeholder={
                      isEn
                        ? 'New tag (<=10 CJK / <=25 ASCII)...'
                        : '新建标签（中文≤10字 / 英文≤25字符）…'
                    }
                    aria-label={isEn ? 'New question tag label' : '新建题目标签名称'}
                    aria-invalid={isOverLength}
                    className={cn(
                      'h-7 min-w-0 flex-1 rounded-lg border bg-surface px-2 text-xs text-foreground placeholder:text-muted-foreground/80',
                      'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      isOverLength
                        ? 'border-sem-core text-sem-core'
                        : 'border-border focus:border-primary/60',
                    )}
                  />
                  <button
                    type="submit"
                    disabled={!canCreateOrAttach}
                    data-testid={`${prefix}-submit`}
                    title={
                      atCap && !isUpdatingAttachedTag
                        ? capTooltip
                        : isOverLength
                          ? isEn
                            ? 'Exceeds max weighted length (25)'
                            : '超出加权长度上限（25）'
                          : undefined
                    }
                    className={cn(
                      'inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition-colors',
                      canCreateOrAttach
                        ? 'border-primary bg-primary text-primary-foreground hover:opacity-90 cursor-pointer'
                        : 'border-border bg-surface-subtle text-muted-foreground opacity-55 cursor-not-allowed',
                    )}
                  >
                    <Plus className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                    <span>
                      {isUpdatingAttachedTag
                        ? isEn
                          ? 'Update'
                          : '改色'
                        : matchingExistingTag
                          ? isEn
                            ? 'Attach'
                            : '复用'
                          : isEn
                            ? 'Add'
                            : '添加'}
                    </span>
                  </button>
                </div>

                {/* Live Unicode Weighted Length Gauge */}
                <div className="flex items-center gap-2">
                  <div
                    aria-hidden="true"
                    className="h-1 flex-1 overflow-hidden rounded-full bg-surface-subtle"
                  >
                    <div
                      style={{ width: `${gaugePct}%` }}
                      className={cn(
                        'h-full rounded-full transition-[width,background-color] duration-150',
                        isOverLength
                          ? 'bg-sem-core'
                          : gaugePct >= 80
                            ? 'bg-sem-warn'
                            : 'bg-primary/70',
                      )}
                    />
                  </div>
                  <span
                    data-testid={`${prefix}-length-gauge`}
                    className={cn(
                      'font-mono text-[10px] tabular-nums',
                      isOverLength ? 'font-semibold text-sem-core' : 'text-muted-foreground',
                    )}
                  >
                    {formatWeightedLength(liveWeightedLength)} / {MAX_TAG_WEIGHTED_LEN}
                  </span>
                </div>
              </div>

              {/* 5 ACV Study Color Swatches */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted-foreground">
                  {isEn ? 'Color' : '标签颜色'}
                </span>
                <div
                  role="radiogroup"
                  aria-label={isEn ? 'Tag color' : '标签颜色'}
                  className="flex items-center gap-2"
                >
                  {STUDY_COLORS.map((color) => {
                    const isSelected = selectedColor === color;
                    const shortLabel = getStudyColorShortLabel(color, locale);
                    return (
                      <button
                        key={color}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        aria-label={shortLabel}
                        title={shortLabel}
                        data-testid={`${prefix}-color-${color}`}
                        onClick={() => setSelectedColor(color)}
                        style={getQuestionTagSwatchStyle(color, isSelected)}
                        className="inline-flex h-4 w-4 items-center justify-center rounded-full transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                      >
                        {isSelected && (
                          <Check
                            className="h-2.5 w-2.5 text-white dark:text-background"
                            strokeWidth={2.5}
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {(isOverLength || feedbackError) && (
                <p
                  role="alert"
                  data-testid={`${prefix}-error`}
                  className="text-[11px] leading-snug text-sem-core"
                >
                  {feedbackError ??
                    (isEn
                      ? 'Exceeds weighted length limit (<=10 CJK or <=25 ASCII chars).'
                      : '超出长度上限（中文最多 10 字 / 英文最多 25 字符）。')}
                </p>
              )}
              {!isOverLength && !feedbackError && atCap && (
                <p className="text-[11px] leading-snug text-sem-warn">
                  {capTooltip}
                </p>
              )}
            </form>

            {/* Top-10 Most-Used Course Tags */}
            <div className="min-h-0 flex-1 overflow-y-auto sk-scroll-pane px-3 py-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="font-medium">
                  {isEn ? 'Popular Course Tags (Top 10)' : '课程高频标签（Top 10）'}
                </span>
                {topUsedTags.length > 0 && (
                  <span className="font-mono text-[10px] tabular-nums">
                    {topUsedTags.length}
                  </span>
                )}
              </div>

              {topUsedTags.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border/80 bg-surface-subtle/35 px-2.5 py-3 text-center text-[11px] text-muted-foreground">
                  {isEn
                    ? 'No course tags yet. Create your first tag above.'
                    : '本课尚无常用标签，可在上方输入创建第一个标签。'}
                </div>
              ) : (
                <div
                  data-testid={`${prefix}-top-list`}
                  className="flex flex-wrap gap-1.5"
                >
                  {topUsedTags.map((tag) => {
                    const isAttached = attachedIdSet.has(tag.id);
                    const disabledByCap = !isAttached && atCap;
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        disabled={busy || disabledByCap}
                        aria-pressed={isAttached}
                        data-testid={`${prefix}-top-tag-${tag.id}`}
                        title={
                          disabledByCap
                            ? capTooltip
                            : isEn
                              ? `${tag.label} (used ${tag.usageCount}×)`
                              : `${tag.label}（已用 ${tag.usageCount} 次）`
                        }
                        onClick={() => void handleToggleTopTag(tag.id)}
                        style={
                          isAttached
                            ? getQuestionTagBadgeStyle(tag.color)
                            : undefined
                        }
                        className={cn(
                          'inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors',
                          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          isAttached
                            ? 'font-semibold cursor-pointer'
                            : disabledByCap
                              ? 'border-border/70 bg-surface-subtle/40 text-muted-foreground opacity-50 cursor-not-allowed'
                              : 'border-border bg-surface text-foreground hover:bg-surface-subtle cursor-pointer',
                        )}
                      >
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: `var(--flag-${tag.color})` }}
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                        />
                        <span className="truncate max-w-[11rem]">{tag.label}</span>
                        <span className="font-mono text-[10px] opacity-70 tabular-nums">
                          ×{tag.usageCount}
                        </span>
                        {isAttached && (
                          <Check className="h-2.5 w-2.5 shrink-0" strokeWidth={2.25} aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
