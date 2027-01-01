import React, { useCallback, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Flag,
  Palette,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
  Zap,
} from 'lucide-react';
import type { ImportanceTier } from '@schema/index';
import { useColorLegends } from '@/engine/study-context';
import { STUDY_COLORS, formatStudyColorTooltip } from '@/lib/annotation-colors';
import {
  CORE_FOCUS_IMPORTANCE_TIERS,
  HIDE_LOW_IMPORTANCE_TIERS,
  IMPORTANCE_TIERS,
  IMPORTANCE_TIER_META,
} from '@/lib/concept-importance';
import {
  buildExamDateTimePreset,
  toLocalDateTimeInputValue,
} from '@/lib/exam-sprint';
import { FLAG_META, type FlagColor } from '@/lib/flags';
import type { FilteredCramCriteria } from '@/lib/fsrs-session';
import type { UiLocale } from '@/lib/i18n';
import { useStackedAnchoredPopover } from '@/lib/popover-stack';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { InlineCollapsibleFilterBar } from '@/components/ui/inline-collapsible-filter-bar';
import {
  SearchableMultiSelect,
  type MultiSelectOption,
} from '@/components/ui/searchable-multi-select';
import { FilterSection } from '@/components/ui/unified-filter-popover';
import { UnifiedFilterTrigger } from '@/components/ui/unified-filter-trigger';
import { cn } from '@/lib/utils';

export type DeckScopeMode = 'due' | 'all' | 'sprint' | 'cram';

export type FlashcardTypeFilter =
  | 'all'
  | 'concept'
  | 'system_cloze'
  | 'personal_cloze'
  | 'question';

export interface FlashcardFilterChipItem {
  id: string;
  label: string;
  toneClass?: string;
  onRemove: () => void;
}

export interface FlashcardDeckTagCount {
  tag: string;
  count: number;
}

export interface FlashcardInlineFilterPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Visual shell mode: `'flat'` (default, canvas hairline C12) or `'card'`. */
  surface?: 'card' | 'flat';
  isEn: boolean;
  locale: UiLocale;
  showAcademicExamChrome: boolean;
  isScopedConceptMode: boolean;

  // Queue scope & live counts
  scope: DeckScopeMode;
  onScopeChange: (nextScope: DeckScopeMode) => void;
  dueCount: number;
  allCount: number;
  cramCount: number;
  queueCount: number;
  matchedCount: number;

  // Sprint inline exam-date pill & quick popover
  examDateTime: string;
  daysUntilExam: number | null;
  remainingExamLabel: string;
  onSaveExamDateTime: (nextIso: string) => void | Promise<unknown>;
  onOpenExamScheduleSettings: () => void;

  // Cram schedule protection toggle & pass reset
  rescheduleLongTerm: boolean;
  onToggleRescheduleLongTerm: () => void;
  hasLocalCramPass: boolean;
  onResetLocalCramPass: () => void;

  // Unit quick-slot multi-select
  unitOptions: readonly MultiSelectOption[];
  totalUnitCount: number;
  weakUnitIds?: readonly string[];
  selectedModuleIds: readonly string[];
  onSelectedModuleIdsChange: (nextIds: string[]) => void;

  // Card type & quantified importance
  cardTypeFilter: FlashcardTypeFilter;
  onCardTypeFilterChange: (nextType: FlashcardTypeFilter) => void;
  selectedImportanceTiers: readonly ImportanceTier[];
  importanceFacetCounts: Readonly<Record<ImportanceTier, number>>;
  onToggleImportanceTier: (tier: ImportanceTier) => void;
  onApplyQuickImportanceTiers: (tiers: readonly ImportanceTier[]) => void;

  // 5-color flags, memory signals & deck tags
  cramCriteria: FilteredCramCriteria;
  onToggleFlagColor: (color: FlagColor, checked: boolean) => void;
  onUpdateSignalCriteria: (patch: Partial<FilteredCramCriteria>) => void;
  availableDeckTags: readonly FlashcardDeckTagCount[];

  // Counts, active chips, shortcut & reset
  hiddenActiveCount: number;
  totalActiveCount: number;
  activeFilterChips: readonly FlashcardFilterChipItem[];
  shortcutHint?: string;
  onResetAll: () => void;
}

function sameTiers(a: readonly ImportanceTier[], b: readonly ImportanceTier[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function getFlashcardTypeFilterLabel(
  type: FlashcardTypeFilter,
  locale: UiLocale,
): string {
  const isEn = locale === 'en';
  switch (type) {
    case 'all':
      return isEn ? 'All' : '全部';
    case 'concept':
      return isEn ? 'Core Concepts' : '核心概念';
    case 'system_cloze':
      return isEn ? 'System Cloze' : '系统挖空';
    case 'personal_cloze':
      return isEn ? 'Personal Cloze' : '个人挖空';
    case 'question':
      return isEn ? 'Wrong Items' : '错题回炉';
  }
}

export function getDeckScopeModeLabel(mode: DeckScopeMode, isEn: boolean): string {
  if (mode === 'due') return isEn ? 'Due Today' : '今日到期';
  if (mode === 'all') return isEn ? 'All Cards' : '全部';
  if (mode === 'sprint') return isEn ? 'Exam Sprint' : '考前冲刺';
  return isEn ? 'Weak Focus' : '薄弱加练';
}

function FlashcardInlineFilterPanelInner({
  open,
  onOpenChange,
  surface = 'flat',
  isEn,
  locale,
  showAcademicExamChrome,
  isScopedConceptMode,
  scope,
  onScopeChange,
  dueCount,
  allCount,
  cramCount,
  queueCount,
  matchedCount,
  examDateTime,
  daysUntilExam,
  remainingExamLabel,
  onSaveExamDateTime,
  onOpenExamScheduleSettings,
  rescheduleLongTerm,
  onToggleRescheduleLongTerm,
  hasLocalCramPass,
  onResetLocalCramPass,
  unitOptions,
  totalUnitCount,
  weakUnitIds,
  selectedModuleIds,
  onSelectedModuleIdsChange,
  cardTypeFilter,
  onCardTypeFilterChange,
  selectedImportanceTiers,
  importanceFacetCounts,
  onToggleImportanceTier,
  onApplyQuickImportanceTiers,
  cramCriteria,
  onToggleFlagColor,
  onUpdateSignalCriteria,
  availableDeckTags,
  hiddenActiveCount,
  totalActiveCount,
  activeFilterChips,
  shortcutHint,
  onResetAll,
}: FlashcardInlineFilterPanelProps) {
  const { colorLegends, openColorLegendEditor } = useColorLegends();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const examPillRef = useRef<HTMLButtonElement | null>(null);
  const [examPopoverOpen, setExamPopoverOpen] = useState(false);
  const reactId = useId();
  const expandedBodyControlId = `flashcard-inline-filter-expanded-${reactId}`;

  const { popoverRef: examPopoverRef, position: examPopoverPos } =
    useStackedAnchoredPopover({
      open: examPopoverOpen,
      onOpenChange: setExamPopoverOpen,
      layerId: `flashcard-exam-date-popover:${reactId}`,
      anchorRef: examPillRef,
      preferredWidth: 276,
      minWidth: 240,
      maxHeightCap: 280,
      estimatedHeight: 210,
      align: 'start',
      offset: 6,
      margin: 12,
    });

  const isHideLowImportanceActive = useMemo(
    () => sameTiers(selectedImportanceTiers, HIDE_LOW_IMPORTANCE_TIERS),
    [selectedImportanceTiers],
  );
  const isCoreFocusImportanceActive = useMemo(
    () => sameTiers(selectedImportanceTiers, CORE_FOCUS_IMPORTANCE_TIERS),
    [selectedImportanceTiers],
  );

  const cardTypeOptions = useMemo<readonly FlashcardTypeFilter[]>(
    () =>
      showAcademicExamChrome
        ? ['all', 'concept', 'system_cloze', 'personal_cloze', 'question']
        : ['all', 'concept', 'system_cloze', 'personal_cloze'],
    [showAcademicExamChrome],
  );

  const handleToggleOpen = useCallback(() => {
    onOpenChange(!open);
  }, [onOpenChange, open]);

  const showInlineSprintDatePill =
    showAcademicExamChrome &&
    (scope === 'sprint' || (scope === 'cram' && Boolean(examDateTime)));

  const sprintPillText = useMemo(() => {
    if (!examDateTime) {
      return isEn ? 'Set exam date' : '未设考期 · 改日期';
    }
    if (daysUntilExam !== null && daysUntilExam < 0) {
      return isEn ? 'Exam passed · Edit date' : '考期已过 · 改日期';
    }
    if (daysUntilExam !== null) {
      return isEn
        ? `${daysUntilExam}d to exam · Edit`
        : `距考试 ${daysUntilExam} 天 · 改日期`;
    }
    return isEn
      ? `${remainingExamLabel || 'Exam set'} · Edit`
      : `距考试 ${remainingExamLabel || '已设定'} · 改日期`;
  }, [daysUntilExam, examDateTime, isEn, remainingExamLabel]);

  const examInputValue = toLocalDateTimeInputValue(examDateTime);

  const scopeRadios = useMemo(() => {
    const list: Array<{
      id: DeckScopeMode;
      label: string;
      count?: number;
      testId: string;
      title: string;
    }> = [
      {
        id: 'due',
        label: isEn ? 'Due' : '今日到期',
        count: dueCount,
        testId: 'fsrs-scope-due',
        title: isEn ? `Due Today (${dueCount})` : `今日到期 (${dueCount})`,
      },
      {
        id: 'all',
        label: isEn ? 'All' : '全部',
        count: allCount,
        testId: 'fsrs-scope-all',
        title: isEn ? `All Cards (${allCount})` : `全部 (${allCount})`,
      },
    ];
    if (showAcademicExamChrome) {
      list.push({
        id: 'sprint',
        label: isEn ? 'Sprint' : '考前冲刺',
        testId: 'fsrs-scope-sprint',
        title: isEn ? 'Exam Sprint (≤30)' : '考前冲刺 (≤30)',
      });
    }
    list.push({
      id: 'cram',
      label: isEn ? 'Weak Drill' : '薄弱加练',
      count: scope === 'cram' ? cramCount : undefined,
      testId: 'fsrs-scope-cram',
      title: isEn ? 'Weakness Extra Drill' : '薄弱加练',
    });
    return list;
  }, [allCount, cramCount, dueCount, isEn, scope, showAcademicExamChrome]);

  const summaryNode = (
    <span
      data-testid="flashcard-active-summary"
      className="text-[11px] text-muted-foreground tabular-nums whitespace-nowrap"
    >
      <span className="hidden @[480px]:inline">
        {isEn
          ? `${queueCount} queued / ${matchedCount} matched`
          : `${queueCount} 待练 / ${matchedCount} 命中`}
      </span>
      <span className="@[480px]:hidden">
        {isEn ? `${queueCount}/${matchedCount}` : `${queueCount}/${matchedCount} 张`}
      </span>
    </span>
  );

  const footerSummaryNode = (
    <span>
      {isEn
        ? `Scope: ${getDeckScopeModeLabel(scope, isEn)} · ${queueCount} queued / ${matchedCount} matched`
        : `当前范围：${getDeckScopeModeLabel(scope, isEn)} · ${queueCount} 张待练 / ${matchedCount} 张命中`}
    </span>
  );

  const collapsedBarNode = (
    <div className="flex w-full min-w-0 flex-col gap-2 @[920px]:flex-row @[920px]:items-center @[920px]:justify-between @[920px]:gap-2">
      {/* Row 1 (on <920px) / Left Cluster (on >=920px): Queue Scope Radiogroup + Inline Sprint/Cram Badges */}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <div
          role="radiogroup"
          aria-label={isEn ? 'Review queue scope' : '复习范围'}
          data-testid="flashcard-scope-radiogroup"
          className="inline-flex max-w-full flex-wrap items-center gap-1"
        >
          {scopeRadios.map((item) => {
            const active = scope === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={item.testId}
                title={item.title}
                onClick={() => onScopeChange(item.id)}
                className={cn(
                  'inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] whitespace-nowrap transition-colors select-none cursor-pointer',
                  'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'border-primary/55 bg-primary-soft/55 font-semibold text-primary'
                    : 'border-border bg-surface-subtle/45 font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                )}
              >
                <span>{item.label}</span>
                {item.count !== undefined ? (
                  <span
                    className={cn(
                      'font-mono text-[10px] tabular-nums',
                      active ? 'text-primary' : 'opacity-75',
                    )}
                  >
                    {item.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Inline Sprint Exam-Date Pill (directly accessible in collapsed state) */}
        {showInlineSprintDatePill && (
          <button
            ref={examPillRef}
            type="button"
            data-testid="flashcard-sprint-exam-date-pill"
            aria-haspopup="dialog"
            aria-expanded={examPopoverOpen}
            onClick={() => setExamPopoverOpen((v) => !v)}
            title={
              isEn
                ? 'Set or adjust exam date right here'
                : '无需展开筛选面板，直接设置或调整考试日期'
            }
            className={cn(
              'inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer',
              'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              examDateTime
                ? 'border-sem-warn/45 bg-sem-warn-soft/45 text-sem-warn hover:bg-sem-warn-soft/75'
                : 'border-primary/40 bg-primary-soft/35 text-primary hover:bg-primary-soft/65',
            )}
          >
            <Calendar className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="tabular-nums">{sprintPillText}</span>
          </button>
        )}

        {/* Plain-Language Schedule Protection Badge next to 薄弱加练 */}
        {scope === 'cram' && (
          <div className="inline-flex flex-wrap items-center gap-1">
            <button
              type="button"
              data-testid="fsrs-cram-reschedule-toggle"
              data-curve-protected={rescheduleLongTerm ? 'false' : 'true'}
              aria-pressed={rescheduleLongTerm}
              onClick={onToggleRescheduleLongTerm}
              title={
                rescheduleLongTerm
                  ? isEn
                    ? 'Extra drill ratings will update your regular review schedule — click to keep schedule untouched'
                    : '本次加练会同步更新原复习计划（点击切回「不改计划」）'
                  : isEn
                    ? 'Extra drill only — does not affect your regular review schedule'
                    : '仅加练，不影响原复习计划'
              }
              className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer',
                'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                rescheduleLongTerm
                  ? 'border-sem-warn/45 bg-sem-warn-soft/50 text-sem-warn hover:bg-sem-warn-soft/75'
                  : 'border-sem-ok/40 bg-sem-ok-soft/45 text-sem-ok hover:bg-sem-ok-soft/70',
              )}
            >
              {rescheduleLongTerm ? (
                <Zap className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>
                {rescheduleLongTerm
                  ? isEn
                    ? 'Updates schedule'
                    : '更新计划'
                  : isEn
                    ? 'Schedule kept'
                    : '不改计划'}
              </span>
            </button>

            {hasLocalCramPass && (
              <button
                type="button"
                onClick={onResetLocalCramPass}
                className="inline-flex h-7 shrink-0 items-center rounded-lg px-1.5 text-[11px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {isEn ? 'Reload' : '重装'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Row 2 (on <920px) / Right Quick-Slots + Controls (on >=920px) */}
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-1.5 @[920px]:justify-end">
        {/* Quick Slots: Direct Unit MultiSelect + 1-Click Core Focus (S/A) */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span
            aria-hidden="true"
            className="hidden @[920px]:inline-block h-4 w-px shrink-0 bg-border"
          />

          {isScopedConceptMode ? (
            <span className="inline-flex h-7 items-center rounded-lg border border-border bg-surface-subtle/60 px-2 text-[11px] text-muted-foreground whitespace-nowrap">
              {isEn ? 'Focused set' : '专项范围已锁定'}
            </span>
          ) : (
            <SearchableMultiSelect
              compact
              testId="flashcard-unit-multiselect"
              ariaLabel={isEn ? 'Select course units' : '直接筛选课程单元'}
              options={unitOptions}
              selectedIds={selectedModuleIds}
              onChange={onSelectedModuleIdsChange}
              allLabel={
                isEn ? `All Units (${totalUnitCount})` : `全部单元 (${totalUnitCount})`
              }
              quickPresetLabel={isEn ? 'Weak units' : '薄弱单元'}
              quickPresetIds={weakUnitIds}
              triggerClassName="max-w-[9.5rem] @[480px]:max-w-[11.5rem]"
            />
          )}

          <button
            type="button"
            data-testid="flashcard-quick-core-focus-btn"
            aria-pressed={isCoreFocusImportanceActive}
            onClick={() => onApplyQuickImportanceTiers(CORE_FOCUS_IMPORTANCE_TIERS)}
            title={
              isEn
                ? 'One-click filter for high-priority S & A concepts'
                : '一键只看重点（同步勾选 S 必考 + A 重点）'
            }
            className={cn(
              'inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] whitespace-nowrap transition-colors select-none cursor-pointer',
              'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              isCoreFocusImportanceActive
                ? 'border-sem-core/50 bg-sem-core-soft/45 font-semibold text-sem-core'
                : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
            )}
          >
            <Sparkles className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{isEn ? 'Key (S/A)' : '只看重点 (S/A)'}</span>
          </button>
        </div>

        {/* Trailing Controls: Live Hit Summary + UnifiedFilterTrigger (inline-expand) + Reset */}
        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-1.5 @[920px]:ml-1">
          {summaryNode}

          <UnifiedFilterTrigger
            variant="inline-expand"
            open={open}
            onToggle={handleToggleOpen}
            activeCount={hiddenActiveCount}
            shortcutHint={shortcutHint}
            title={
              shortcutHint
                ? `${open ? (isEn ? 'Hide filters' : '收起筛选') : isEn ? 'More filters' : '更多筛选'} (${shortcutHint})`
                : undefined
            }
            ariaLabel={isEn ? 'More flashcard filters' : '展开或收起更多闪卡筛选'}
            ariaControls={expandedBodyControlId}
            size="xs"
            filterGroupId="flashcard-filter"
            triggerRef={triggerRef}
            data-testid="flashcard-unified-filter-toggle"
          />

          {totalActiveCount > 0 ? (
            <button
              type="button"
              data-testid="flashcard-filter-reset-all"
              onClick={onResetAll}
              className={cn(
                'inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-muted-foreground whitespace-nowrap transition-colors cursor-pointer',
                'hover:bg-surface-subtle hover:text-sem-core',
                'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              )}
            >
              <RotateCcw className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden @[440px]:inline">
                {isEn ? 'Reset all' : '全部重置'}
              </span>
              <span className="@[440px]:hidden">{isEn ? 'Reset' : '重置'}</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );

  const activeChipsBarNode =
    activeFilterChips.length > 0 ? (
      <div
        data-testid="flashcard-active-filter-chips"
        className="flex flex-wrap items-center gap-1.5"
      >
        {activeFilterChips.map((chip) => (
          <span
            key={chip.id}
            className={cn(
              'inline-flex max-w-full items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium',
              chip.toneClass ?? 'border-border bg-surface-subtle text-foreground',
            )}
          >
            <span className="truncate">{chip.label}</span>
            <button
              type="button"
              onClick={chip.onRemove}
              aria-label={isEn ? `Remove ${chip.label}` : `移除 ${chip.label}`}
              className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/15 cursor-pointer"
            >
              <X className="h-2.5 w-2.5" strokeWidth={1.75} />
            </button>
          </span>
        ))}
      </div>
    ) : undefined;

  return (
    <>
      <InlineCollapsibleFilterBar
        open={open}
        onOpenChange={onOpenChange}
        surface={surface}
        ariaLabel={isEn ? 'Flashcard inline filters' : '闪卡页内筛选栏'}
        data-testid="flashcard-inline-filter"
        collapsedRowTestId="flashcard-unified-filter-row"
        panelTestId="flashcard-unified-filter-body"
        filterGroupId="flashcard-filter"
        triggerRef={triggerRef}
        hiddenActiveCount={hiddenActiveCount}
        totalActiveCount={totalActiveCount}
        onReset={onResetAll}
        collapsedBar={collapsedBarNode}
        collapsedActions={null}
        activeChipsBar={activeChipsBarNode}
        footerSummary={footerSummaryNode}
        bodyClassName="py-2.5 space-y-0"
      >
        {/* Compact 2-Column Expanded Grid on Desktop (@container >= 840px, ~195-220px tall) */}
        <div
          id={expandedBodyControlId}
          className="grid grid-cols-1 gap-y-2.5 @[840px]:grid-cols-2 @[840px]:gap-x-5"
        >
          {/* Left Column: 1. Card Type + 2. Quantified Importance (S–D) */}
          <div className="min-w-0 space-y-2">
            <FilterSection first title={isEn ? 'Card Type' : '卡片类型'}>
              <div
                role="radiogroup"
                aria-label={isEn ? 'Card Type' : '卡片类型'}
                className="flex flex-wrap items-center gap-1"
              >
                {cardTypeOptions.map((typeKey) => {
                  const selected = cardTypeFilter === typeKey;
                  return (
                    <button
                      key={typeKey}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      data-testid={`flashcard-type-${typeKey}`}
                      onClick={() => onCardTypeFilterChange(typeKey)}
                      className={cn(
                        'rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        selected
                          ? 'border-primary/60 bg-primary-soft/55 font-semibold text-primary'
                          : 'border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                      )}
                    >
                      {getFlashcardTypeFilterLabel(typeKey, locale)}
                    </button>
                  );
                })}
              </div>
            </FilterSection>

            <FilterSection
              className="pt-2"
              title={isEn ? 'Quantified Importance (S–D)' : '量化重要度 (S–D)'}
              action={
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    data-testid="flashcard-hide-low-importance-btn"
                    onClick={() => onApplyQuickImportanceTiers(HIDE_LOW_IMPORTANCE_TIERS)}
                    className={cn(
                      'cursor-pointer transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded',
                      isHideLowImportanceActive
                        ? 'font-semibold text-primary underline underline-offset-2'
                        : 'text-muted-foreground',
                    )}
                  >
                    {isEn ? 'S·A·B Only' : '仅看 S·A·B'}
                  </button>
                  <span aria-hidden="true" className="text-border-strong">
                    ·
                  </span>
                  <button
                    type="button"
                    data-testid="flashcard-core-focus-btn"
                    onClick={() => onApplyQuickImportanceTiers(CORE_FOCUS_IMPORTANCE_TIERS)}
                    className={cn(
                      'cursor-pointer transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded',
                      isCoreFocusImportanceActive
                        ? 'font-semibold text-sem-core underline underline-offset-2'
                        : 'text-muted-foreground',
                    )}
                  >
                    {isEn ? 'Key (S/A)' : '只看重点 (S/A)'}
                  </button>
                </div>
              }
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {IMPORTANCE_TIERS.map((tier) => {
                  const meta = IMPORTANCE_TIER_META[tier];
                  const tierLabel = isEn ? meta.labelEn : meta.labelZh;
                  return (
                    <FilterCheckbox
                      key={tier}
                      size="xs"
                      data-testid={`flashcard-importance-${tier}`}
                      checked={selectedImportanceTiers.includes(tier)}
                      onChange={() => onToggleImportanceTier(tier)}
                      title={`${tierLabel} (${meta.rangeLabel})`}
                      icon={
                        <span
                          aria-hidden="true"
                          className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)}
                        />
                      }
                      label={tierLabel}
                      count={importanceFacetCounts[tier]}
                    />
                  );
                })}
              </div>
            </FilterSection>
          </div>

          {/* Right Column: 3. 5-Color Flags (inline + hover custom notes) + 4. Memory Signals */}
          <div className="min-w-0 space-y-2 border-t border-border/65 pt-2.5 @[840px]:border-t-0 @[840px]:border-l @[840px]:border-border/65 @[840px]:pt-0 @[840px]:pl-5">
            <FilterSection
              first
              title={isEn ? '5-Color Flags' : '五色旗标'}
              action={
                <button
                  type="button"
                  data-testid="flashcard-flag-legend-btn"
                  onClick={() => openColorLegendEditor('flag')}
                  title={isEn ? 'Customize 5-color flag notes' : '自定义五色旗标备注（≤10 字）'}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-primary transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Palette className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{isEn ? 'Color notes' : '配色说明'}</span>
                </button>
              }
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {STUDY_COLORS.map((color) => {
                  const active = Boolean(cramCriteria.flagColors?.includes(color));
                  const flagLabelWithNote = formatStudyColorTooltip(
                    'flag',
                    color,
                    colorLegends,
                    locale,
                  );
                  return (
                    <FilterCheckbox
                      key={color}
                      size="xs"
                      data-testid={`flashcard-signal-flag-${color}`}
                      checked={active}
                      onChange={(checked) => onToggleFlagColor(color, checked)}
                      title={flagLabelWithNote}
                      icon={
                        <Flag
                          className={cn(
                            'h-3 w-3 shrink-0 fill-current',
                            FLAG_META[color].textClass,
                          )}
                          strokeWidth={1.75}
                        />
                      }
                      label={flagLabelWithNote}
                    />
                  );
                })}
              </div>
            </FilterSection>

            <FilterSection
              className="pt-2"
              title={isEn ? 'Memory & Learning Signals' : '记忆与学习信号'}
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-lapses"
                  checked={Boolean(cramCriteria.minLapses && cramCriteria.minLapses > 0)}
                  onChange={(checked) =>
                    onUpdateSignalCriteria({ minLapses: checked ? 2 : undefined })
                  }
                  label={isEn ? 'High Lapses (≥2)' : '高遗忘 (≥2)'}
                />
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-retention"
                  checked={cramCriteria.maxRetrievability !== undefined}
                  onChange={(checked) =>
                    onUpdateSignalCriteria({
                      maxRetrievability: checked ? 0.8 : undefined,
                    })
                  }
                  label={isEn ? 'Retention < 80%' : '保留率 < 80%'}
                />
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-weak"
                  checked={Boolean(cramCriteria.weakMasteryOnly)}
                  onChange={(checked) =>
                    onUpdateSignalCriteria({ weakMasteryOnly: checked })
                  }
                  label={isEn ? 'Concept Lv.1–2' : '关联知识点 1–2 分'}
                />
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-wrong"
                  checked={Boolean(cramCriteria.wrongItemsOnly)}
                  onChange={(checked) =>
                    onUpdateSignalCriteria({ wrongItemsOnly: checked })
                  }
                  label={isEn ? 'Wrong Items' : '错题关联'}
                />
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-starred"
                  checked={Boolean(cramCriteria.starredOnly)}
                  onChange={(checked) =>
                    onUpdateSignalCriteria({ starredOnly: checked })
                  }
                  label={isEn ? 'Starred' : '收藏星标'}
                />
                <FilterCheckbox
                  size="xs"
                  data-testid="flashcard-signal-due3d"
                  checked={Boolean(cramCriteria.dueWithinDays)}
                  onChange={(checked) =>
                    onUpdateSignalCriteria({ dueWithinDays: checked ? 3 : undefined })
                  }
                  label={isEn ? 'Due ≤ 3 Days' : '未来 3 天到期'}
                />
              </div>
            </FilterSection>
          </div>

          {/* Full-Span Optional Custom Deck Tags */}
          {availableDeckTags.length > 0 && (
            <div className="@[840px]:col-span-2">
              <FilterSection
                className="pt-2"
                title={isEn ? 'Custom Deck Tags' : '自定义卡组标签'}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {availableDeckTags.map(({ tag, count }) => (
                    <FilterCheckbox
                      key={tag}
                      size="xs"
                      data-testid={`fsrs-cram-tag-${tag}`}
                      checked={cramCriteria.deckTag === tag}
                      onChange={(checked) =>
                        onUpdateSignalCriteria({ deckTag: checked ? tag : undefined })
                      }
                      icon={
                        <Tag
                          className="h-3 w-3 shrink-0 text-muted-foreground"
                          strokeWidth={1.75}
                        />
                      }
                      label={tag}
                      count={count}
                    />
                  ))}
                </div>
              </FilterSection>
            </div>
          )}
        </div>
      </InlineCollapsibleFilterBar>

      {/* Lightweight Anchored Popover for Inline Sprint Exam Date Editing */}
      {examPopoverOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={examPopoverRef}
            role="dialog"
            aria-label={isEn ? 'Set exam date & time' : '设置考试日期与时间'}
            data-testid="flashcard-inline-exam-date-popover"
            data-sk-popover="true"
            data-sk-nested-popover="true"
            style={{
              left: examPopoverPos.left,
              top: examPopoverPos.top,
              bottom: examPopoverPos.bottom,
              width: examPopoverPos.width,
              maxHeight: examPopoverPos.maxHeight,
            }}
            className="no-print fixed z-[var(--z-nested-popover)] rounded-xl border border-border-strong/80 bg-surface p-3 text-xs text-foreground shadow-xl space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                {isEn ? 'Exam Date & Time' : '考试日期与开考时间'}
              </span>
              <button
                type="button"
                onClick={() => setExamPopoverOpen(false)}
                aria-label={isEn ? 'Close' : '关闭'}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="datetime-local"
                data-testid="flashcard-inline-exam-datetime-input"
                value={examInputValue}
                onChange={(e) => void onSaveExamDateTime(e.target.value)}
                className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2 text-xs text-foreground focus:border-primary focus:outline-none"
              />
              {examDateTime ? (
                <button
                  type="button"
                  onClick={() => void onSaveExamDateTime('')}
                  className="shrink-0 rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:bg-surface-subtle hover:text-sem-core cursor-pointer"
                >
                  {isEn ? 'Clear' : '清除'}
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'tomorrow_9am' as const, zh: '明早 9:00', en: 'Tomorrow 9:00' },
                  { id: '3d' as const, zh: '3 天后', en: 'In 3d' },
                  { id: '7d' as const, zh: '7 天后', en: 'In 7d' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    void onSaveExamDateTime(buildExamDateTimePreset(preset.id));
                    setExamPopoverOpen(false);
                  }}
                  className="inline-flex h-7 items-center rounded-md border border-border bg-surface-subtle/60 px-2 text-[11px] text-foreground hover:border-primary/45 hover:text-primary transition-colors cursor-pointer"
                >
                  {isEn ? preset.en : preset.zh}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-border/65 pt-2">
              <button
                type="button"
                onClick={() => {
                  setExamPopoverOpen(false);
                  onOpenExamScheduleSettings();
                }}
                className="text-[11px] font-medium text-primary hover:underline cursor-pointer"
              >
                {isEn ? 'More schedule options…' : '更多复习节奏设置…'}
              </button>
              <button
                type="button"
                onClick={() => setExamPopoverOpen(false)}
                className="rounded-md bg-primary-soft/65 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary-soft cursor-pointer"
              >
                {isEn ? 'Done' : '完成'}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

export const FlashcardInlineFilterPanel = React.memo(FlashcardInlineFilterPanelInner);
