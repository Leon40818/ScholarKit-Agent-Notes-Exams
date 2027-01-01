import * as React from 'react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import { buildExamDateTimePreset } from '@/lib/exam-sprint';
import { useI18n } from '@/lib/i18n';
import {
  MODAL_DIALOG_SELECTOR,
  useStackedAnchoredPopover,
} from '@/lib/popover-stack';
import { cn } from '@/lib/utils';

export interface DateTimePickerPreset {
  id: string;
  label: string;
  getValue: () => string;
}

export interface UnifiedDateTimePickerProps {
  mode?: 'datetime' | 'date';
  value: string;
  onChange: (next: string) => void;
  presets?: readonly DateTimePickerPreset[];
  placeholder?: string;
  size?: 'sm' | 'md';
  clearable?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
  triggerClassName?: string;
  'data-testid'?: string;
  /** Optional minimum selectable date in `YYYY-MM-DD` format. */
  minDate?: string;
  /** Optional maximum selectable date in `YYYY-MM-DD` format. */
  maxDate?: string;
  /** Popover horizontal alignment relative to trigger. */
  align?: 'start' | 'end';
  /** Optional explicit test id for the inline clear button. */
  clearButtonTestId?: string;
}

interface ParsedDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
}

const QUICK_EXAM_TIMES: readonly { label: string; hour: number; minute: number }[] = [
  { label: '08:30', hour: 8, minute: 30 },
  { label: '09:00', hour: 9, minute: 0 },
  { label: '14:00', hour: 14, minute: 0 },
  { label: '19:00', hour: 19, minute: 0 },
];

const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'] as const;
const WEEKDAYS_EN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function parseDateValue(raw: string): ParsedDateParts | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const probe = new Date(year, month - 1, day);
    if (
      probe.getFullYear() !== year ||
      probe.getMonth() !== month - 1 ||
      probe.getDate() !== day
    ) {
      return null;
    }
    return { year, month, day, hour: 9, minute: 0 };
  }

  const dtMatch = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(trimmed);
  if (!dtMatch) return null;
  const year = Number(dtMatch[1]);
  const month = Number(dtMatch[2]);
  const day = Number(dtMatch[3]);
  const hour = Number(dtMatch[4]);
  const minute = Number(dtMatch[5]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  const probe = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day ||
    probe.getHours() !== hour ||
    probe.getMinutes() !== minute
  ) {
    return null;
  }
  return { year, month, day, hour, minute };
}

function formatDateIso(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function formatOutputValue(parts: ParsedDateParts, mode: 'datetime' | 'date'): string {
  const datePart = formatDateIso(parts.year, parts.month, parts.day);
  if (mode === 'date') return datePart;
  return `${datePart}T${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

function formatDisplayValue(parts: ParsedDateParts, mode: 'datetime' | 'date'): string {
  const datePart = `${parts.year}/${pad2(parts.month)}/${pad2(parts.day)}`;
  if (mode === 'date') return datePart;
  return `${datePart} ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

function getTodayParts(): ParsedDateParts {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: 9,
    minute: 0,
  };
}

interface CalendarCell {
  year: number;
  month: number;
  day: number;
  iso: string;
  inCurrentMonth: boolean;
}

function buildMonthCells(viewYear: number, viewMonth: number): CalendarCell[] {
  const firstDayOfWeek = new Date(viewYear, viewMonth - 1, 1).getDay(); // 0=Sun..6=Sat
  const daysInCurrent = new Date(viewYear, viewMonth, 0).getDate();
  const prevMonthDate = new Date(viewYear, viewMonth - 1, 0);
  const prevYear = prevMonthDate.getFullYear();
  const prevMonth = prevMonthDate.getMonth() + 1;
  const daysInPrev = prevMonthDate.getDate();

  const nextMonthDate = new Date(viewYear, viewMonth, 1);
  const nextYear = nextMonthDate.getFullYear();
  const nextMonth = nextMonthDate.getMonth() + 1;

  const cells: CalendarCell[] = [];

  for (let i = firstDayOfWeek - 1; i >= 0; i--) {
    const day = daysInPrev - i;
    cells.push({
      year: prevYear,
      month: prevMonth,
      day,
      iso: formatDateIso(prevYear, prevMonth, day),
      inCurrentMonth: false,
    });
  }

  for (let day = 1; day <= daysInCurrent; day++) {
    cells.push({
      year: viewYear,
      month: viewMonth,
      day,
      iso: formatDateIso(viewYear, viewMonth, day),
      inCurrentMonth: true,
    });
  }

  const remaining = 42 - cells.length;
  for (let day = 1; day <= remaining; day++) {
    cells.push({
      year: nextYear,
      month: nextMonth,
      day,
      iso: formatDateIso(nextYear, nextMonth, day),
      inCurrentMonth: false,
    });
  }

  return cells;
}

/**
 * Standard 5 exam countdown quick presets embedded inside the datetime picker popover.
 */
export function buildDefaultExamDateTimePresets(
  isEn: boolean,
): readonly DateTimePickerPreset[] {
  return [
    {
      id: '3h',
      label: isEn ? '+3h' : '3h后',
      getValue: () => buildExamDateTimePreset('3h'),
    },
    {
      id: '6h',
      label: isEn ? '+6h' : '6h后',
      getValue: () => buildExamDateTimePreset('6h'),
    },
    {
      id: 'tomorrow_9am',
      label: isEn ? 'Tmr 9am' : '明早9点',
      getValue: () => buildExamDateTimePreset('tomorrow_9am'),
    },
    {
      id: '3d',
      label: isEn ? '+3d' : '3天后',
      getValue: () => buildExamDateTimePreset('3d'),
    },
    {
      id: '7d',
      label: isEn ? '+7d' : '7天后',
      getValue: () => buildExamDateTimePreset('7d'),
    },
  ];
}

const TRIGGER_SIZE_CLASSES: Record<'sm' | 'md', string> = {
  sm: 'h-8 px-2.5 text-xs rounded-lg gap-1.5',
  md: 'h-9 px-3 text-xs sm:text-[13px] rounded-lg gap-2',
};

/**
 * 100% custom themed date & datetime picker primitive.
 * Zero native `<input type="date">` / `<input type="datetime-local">` controls,
 * single linear `<Calendar>` icon on the left, viewport-clamped Portal popover
 * integrated with `useStackedAnchoredPopover` (LIFO Escape + nested dialog safety).
 */
export function UnifiedDateTimePicker({
  mode = 'datetime',
  value,
  onChange,
  presets,
  placeholder,
  size = 'md',
  clearable = true,
  disabled = false,
  ariaLabel,
  className,
  triggerClassName,
  'data-testid': testId,
  minDate,
  maxDate,
  align = 'start',
  clearButtonTestId,
}: UnifiedDateTimePickerProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const reactId = useId();
  const dialogId = `${reactId}-calendar-popover`;
  const layerId = testId ? `datetime-picker:${testId}:${reactId}` : `datetime-picker:${reactId}`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [isInsideModal, setIsInsideModal] = useState(false);

  const parsedValue = useMemo(() => parseDateValue(value), [value]);
  const todayParts = useMemo(() => getTodayParts(), []);
  const todayIso = useMemo(
    () => formatDateIso(todayParts.year, todayParts.month, todayParts.day),
    [todayParts],
  );

  // Local calendar view month & draft selection while popover is open
  const [viewYear, setViewYear] = useState<number>(
    () => parsedValue?.year ?? todayParts.year,
  );
  const [viewMonth, setViewMonth] = useState<number>(
    () => parsedValue?.month ?? todayParts.month,
  );
  const [draft, setDraft] = useState<ParsedDateParts>(
    () => parsedValue ?? todayParts,
  );
  const [hourInput, setHourInput] = useState<string>(() =>
    pad2((parsedValue ?? todayParts).hour),
  );
  const [minuteInput, setMinuteInput] = useState<string>(() =>
    pad2((parsedValue ?? todayParts).minute),
  );

  // Sync draft, input text & view month whenever popover opens or external value changes
  useEffect(() => {
    const base = parsedValue ?? getTodayParts();
    setDraft(base);
    setHourInput(pad2(base.hour));
    setMinuteInput(pad2(base.minute));
    setViewYear(base.year);
    setViewMonth(base.month);
    if (open) {
      setIsInsideModal(
        Boolean(triggerRef.current?.closest(MODAL_DIALOG_SELECTOR)),
      );
    }
  }, [parsedValue, open]);

  const closePopover = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
  }, []);

  const hasPresets = Boolean(presets && presets.length > 0);
  const preferredWidth = mode === 'datetime' ? 324 : 284;
  const estimatedHeight =
    (mode === 'datetime' ? 396 : 308) + (hasPresets ? 52 : 0);

  const { popoverRef, position } = useStackedAnchoredPopover({
    open,
    onOpenChange: (next) => {
      if (!next) closePopover(false);
    },
    layerId,
    anchorRef: triggerRef,
    preferredWidth,
    minWidth: 268,
    maxHeightCap: 540,
    estimatedHeight,
    align,
    offset: 6,
    margin: 10,
  });

  const normalizedMinDate = useMemo(() => {
    const p = minDate ? parseDateValue(minDate) : null;
    return p ? formatDateIso(p.year, p.month, p.day) : null;
  }, [minDate]);

  const normalizedMaxDate = useMemo(() => {
    const p = maxDate ? parseDateValue(maxDate) : null;
    return p ? formatDateIso(p.year, p.month, p.day) : null;
  }, [maxDate]);

  const isIsoDisabled = useCallback(
    (iso: string) => {
      if (normalizedMinDate && iso < normalizedMinDate) return true;
      if (normalizedMaxDate && iso > normalizedMaxDate) return true;
      return false;
    },
    [normalizedMinDate, normalizedMaxDate],
  );

  const cells = useMemo(() => buildMonthCells(viewYear, viewMonth), [viewYear, viewMonth]);

  const selectedIso = parsedValue
    ? formatDateIso(parsedValue.year, parsedValue.month, parsedValue.day)
    : null;
  const draftIso = formatDateIso(draft.year, draft.month, draft.day);
  const activeHighlightIso = selectedIso ?? (open && mode === 'datetime' ? draftIso : null);

  const shiftMonth = (delta: -1 | 1) => {
    const d = new Date(viewYear, viewMonth - 1 + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth() + 1);
  };

  const handleSelectToday = () => {
    const now = new Date();
    const nextParts: ParsedDateParts = {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
      hour: parsedValue ? draft.hour : 9,
      minute: parsedValue ? draft.minute : 0,
    };
    const iso = formatDateIso(nextParts.year, nextParts.month, nextParts.day);
    setViewYear(nextParts.year);
    setViewMonth(nextParts.month);
    if (isIsoDisabled(iso)) return;
    setDraft(nextParts);
    onChange(formatOutputValue(nextParts, mode));
    if (mode === 'date') {
      closePopover(true);
    }
  };

  const handleSelectCell = (cell: CalendarCell) => {
    if (isIsoDisabled(cell.iso)) return;
    const nextParts: ParsedDateParts = {
      year: cell.year,
      month: cell.month,
      day: cell.day,
      hour: draft.hour,
      minute: draft.minute,
    };
    setDraft(nextParts);
    if (!cell.inCurrentMonth) {
      setViewYear(cell.year);
      setViewMonth(cell.month);
    }
    onChange(formatOutputValue(nextParts, mode));
    if (mode === 'date') {
      closePopover(true);
    }
  };

  const updateTime = (nextHour: number, nextMinute: number) => {
    const h = ((nextHour % 24) + 24) % 24;
    const m = ((nextMinute % 60) + 60) % 60;
    const nextParts: ParsedDateParts = {
      ...draft,
      hour: h,
      minute: m,
    };
    setDraft(nextParts);
    setHourInput(pad2(h));
    setMinuteInput(pad2(m));
    if (!isIsoDisabled(formatDateIso(nextParts.year, nextParts.month, nextParts.day))) {
      onChange(formatOutputValue(nextParts, 'datetime'));
    }
  };

  const commitHourInput = (rawText: string): number => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setHourInput(pad2(draft.hour));
      return draft.hour;
    }
    const parsed = Number(trimmed);
    const nextHour = Number.isFinite(parsed)
      ? Math.max(0, Math.min(23, Math.floor(parsed)))
      : draft.hour;
    updateTime(nextHour, draft.minute);
    return nextHour;
  };

  const commitMinuteInput = (rawText: string): number => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setMinuteInput(pad2(draft.minute));
      return draft.minute;
    }
    const parsed = Number(trimmed);
    const nextMinute = Number.isFinite(parsed)
      ? Math.max(0, Math.min(59, Math.floor(parsed)))
      : draft.minute;
    updateTime(draft.hour, nextMinute);
    return nextMinute;
  };

  const handlePresetClick = (preset: DateTimePickerPreset) => {
    const nextValue = preset.getValue();
    onChange(nextValue);
    closePopover(true);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    onChange('');
    if (open) closePopover(true);
  };

  const handleConfirm = () => {
    const finalHour =
      mode === 'datetime' && hourInput.trim() !== ''
        ? Math.max(0, Math.min(23, Math.floor(Number(hourInput) || 0)))
        : draft.hour;
    const finalMinute =
      mode === 'datetime' && minuteInput.trim() !== ''
        ? Math.max(0, Math.min(59, Math.floor(Number(minuteInput) || 0)))
        : draft.minute;
    const committed: ParsedDateParts = {
      ...draft,
      hour: finalHour,
      minute: finalMinute,
    };
    setDraft(committed);
    setHourInput(pad2(finalHour));
    setMinuteInput(pad2(finalMinute));
    const iso = formatDateIso(committed.year, committed.month, committed.day);
    if (!isIsoDisabled(iso)) {
      onChange(formatOutputValue(committed, mode));
    }
    closePopover(true);
  };

  const displayText = parsedValue ? formatDisplayValue(parsedValue, mode) : '';
  const resolvedPlaceholder =
    placeholder ??
    (mode === 'datetime'
      ? isEn
        ? 'Select date & time'
        : '选择日期与时间'
      : isEn
        ? 'Select date'
        : '选择日期');

  const showClear = clearable && !disabled && Boolean(parsedValue);
  const weekdays = isEn ? WEEKDAYS_EN : WEEKDAYS_ZH;
  const monthHeading = isEn
    ? `${MONTHS_EN[viewMonth - 1]} ${viewYear}`
    : `${viewYear}年 ${viewMonth}月`;

  return (
    <div className={cn('relative inline-flex max-w-full min-w-0 items-center', className)}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel ?? resolvedPlaceholder}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        data-testid={testId}
        data-value={value}
        data-state={open ? 'open' : 'closed'}
        onClick={() => {
          if (disabled) return;
          setOpen((prev) => {
            const next = !prev;
            if (next) {
              setIsInsideModal(
                Boolean(triggerRef.current?.closest(MODAL_DIALOG_SELECTOR)),
              );
            }
            return next;
          });
        }}
        className={cn(
          'inline-flex w-full min-w-0 items-center justify-between border border-border bg-surface text-left font-normal text-foreground transition-colors',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          disabled
            ? 'cursor-not-allowed bg-surface-subtle text-muted-foreground opacity-55'
            : open
              ? 'cursor-pointer border-primary/75 bg-surface ring-2 ring-primary/15'
              : 'cursor-pointer hover:border-border-strong hover:bg-surface-subtle/55',
          TRIGGER_SIZE_CLASSES[size],
          triggerClassName,
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <Calendar
            className={cn(
              'shrink-0 transition-colors',
              size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4',
              open ? 'text-primary' : 'text-muted-foreground',
            )}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span
            className={cn(
              'truncate tabular-nums',
              displayText ? 'font-medium text-foreground' : 'text-muted-foreground',
            )}
          >
            {displayText || resolvedPlaceholder}
          </span>
        </span>

        <span className="inline-flex shrink-0 items-center gap-1">
          {showClear ? <span aria-hidden="true" className="inline-block h-5 w-5" /> : null}
          <ChevronDown
            className={cn(
              'shrink-0 text-muted-foreground transition-transform duration-150',
              size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4',
              open && 'rotate-180 text-primary',
            )}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </span>
      </button>

      {showClear && (
        <button
          type="button"
          data-testid={clearButtonTestId ?? (testId ? `${testId}-clear` : undefined)}
          aria-label={isEn ? 'Clear selection' : '清除已选时间'}
          title={isEn ? 'Clear' : '清除'}
          onClick={handleClear}
          className={cn(
            'absolute top-1/2 -translate-y-1/2 z-10 inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer',
            size === 'sm' ? 'right-7' : 'right-8',
          )}
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            id={dialogId}
            role="dialog"
            aria-label={ariaLabel ?? resolvedPlaceholder}
            data-testid={testId ? `${testId}-popover` : undefined}
            data-sk-popover="true"
            data-sk-nested-popover="true"
            data-modal-nested={isInsideModal ? 'true' : undefined}
            style={{
              left: position.left,
              top: position.top,
              bottom: position.bottom,
              width: position.width,
              maxHeight: position.maxHeight,
            }}
            className={cn(
              'no-print fixed flex flex-col overflow-y-auto sk-scroll-pane rounded-xl border border-border-strong/85 bg-surface/98 p-3 text-foreground shadow-xl backdrop-blur-xs space-y-3',
              isInsideModal ? 'z-[var(--z-popover,70)]' : 'z-[var(--z-nested-popover)]',
            )}
          >
            {/* Optional Quick-Preset Pill Strip */}
            {hasPresets && presets && (
              <div className="space-y-1.5 border-b border-border/75 pb-2.5">
                <div className="text-[10.5px] font-medium text-muted-foreground">
                  {isEn ? 'Quick presets' : '快捷预设'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {presets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`exam-preset-${preset.id}`}
                      onClick={() => handlePresetClick(preset)}
                      className="inline-flex h-7 items-center justify-center rounded-md border border-border bg-surface-subtle/55 px-2.5 text-[11.5px] font-medium text-foreground/90 transition-colors hover:border-primary/50 hover:bg-primary-soft/50 hover:text-primary cursor-pointer whitespace-nowrap"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Calendar Month Navigation */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  aria-label={isEn ? 'Previous month' : '上个月'}
                  onClick={() => shiftMonth(-1)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-muted-foreground hover:border-border hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" strokeWidth={1.75} />
                </button>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground tabular-nums">
                    {monthHeading}
                  </span>
                  <button
                    type="button"
                    onClick={handleSelectToday}
                    className="rounded-md border border-border bg-surface-subtle/60 px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:border-primary/45 hover:text-primary transition-colors cursor-pointer"
                  >
                    {isEn ? 'Today' : '今天'}
                  </button>
                </div>

                <button
                  type="button"
                  aria-label={isEn ? 'Next month' : '下个月'}
                  onClick={() => shiftMonth(1)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-muted-foreground hover:border-border hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>

              {/* Weekday Headers */}
              <div className="grid grid-cols-7 gap-0.5 text-center">
                {weekdays.map((wd) => (
                  <div
                    key={wd}
                    className="py-1 text-[10.5px] font-medium text-muted-foreground select-none"
                  >
                    {wd}
                  </div>
                ))}
              </div>

              {/* 6x7 Day Grid */}
              <div className="grid grid-cols-7 gap-0.5">
                {cells.map((cell) => {
                  const disabledDay = isIsoDisabled(cell.iso);
                  const isToday = cell.iso === todayIso;
                  const isSelected = activeHighlightIso === cell.iso;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      disabled={disabledDay}
                      aria-label={cell.iso}
                      aria-pressed={isSelected}
                      onClick={() => handleSelectCell(cell)}
                      className={cn(
                        'inline-flex h-7 w-full items-center justify-center rounded-md text-xs tabular-nums transition-colors',
                        disabledDay
                          ? 'cursor-not-allowed text-muted-foreground/30'
                          : isSelected
                            ? 'cursor-pointer bg-primary font-semibold text-primary-foreground shadow-xs'
                            : isToday
                              ? 'cursor-pointer ring-1 ring-primary/55 bg-primary-soft/35 font-semibold text-primary hover:bg-primary-soft/65'
                              : cell.inCurrentMonth
                                ? 'cursor-pointer text-foreground hover:bg-surface-subtle'
                                : 'cursor-pointer text-muted-foreground/45 hover:bg-surface-subtle/60 hover:text-muted-foreground',
                      )}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 24h Hour/Minute Selector + Quick Exam Times (datetime mode only) */}
            {mode === 'datetime' && (
              <div className="space-y-2.5 border-t border-border/75 pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>{isEn ? 'Time (24h)' : '开考时刻 (24h)'}</span>
                  </span>

                  <div className="inline-flex items-center gap-1.5">
                    {/* Hour stepper */}
                    <div className="inline-flex items-center rounded-md border border-border bg-surface-subtle/45">
                      <button
                        type="button"
                        aria-label={isEn ? 'Decrease hour' : '减少小时'}
                        onClick={() => updateTime(draft.hour - 1, draft.minute)}
                        className="inline-flex h-7 w-6 items-center justify-center text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer rounded-l-md"
                      >
                        <Minus className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={2}
                        aria-label={isEn ? 'Hour' : '小时'}
                        value={hourInput}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
                          setHourInput(digits);
                          if (digits.length === 2) {
                            const num = Number(digits);
                            if (num >= 0 && num <= 23) updateTime(num, draft.minute);
                          }
                        }}
                        onBlur={() => {
                          commitHourInput(hourInput);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitHourInput(hourInput);
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            updateTime(draft.hour + 1, draft.minute);
                          } else if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            updateTime(draft.hour - 1, draft.minute);
                          }
                        }}
                        className="h-7 w-8 bg-transparent text-center font-mono text-xs font-semibold text-foreground tabular-nums focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label={isEn ? 'Increase hour' : '增加小时'}
                        onClick={() => updateTime(draft.hour + 1, draft.minute)}
                        className="inline-flex h-7 w-6 items-center justify-center text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer rounded-r-md"
                      >
                        <Plus className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </div>

                    <span className="font-mono text-xs font-semibold text-muted-foreground">:</span>

                    {/* Minute stepper (5-min increments via +/- or direct type) */}
                    <div className="inline-flex items-center rounded-md border border-border bg-surface-subtle/45">
                      <button
                        type="button"
                        aria-label={isEn ? 'Decrease minute' : '减少分钟'}
                        onClick={() => updateTime(draft.hour, draft.minute - 5)}
                        className="inline-flex h-7 w-6 items-center justify-center text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer rounded-l-md"
                      >
                        <Minus className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={2}
                        aria-label={isEn ? 'Minute' : '分钟'}
                        value={minuteInput}
                        onFocus={(e) => e.currentTarget.select()}
                        onChange={(e) => {
                          const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
                          setMinuteInput(digits);
                          if (digits.length === 2) {
                            const num = Number(digits);
                            if (num >= 0 && num <= 59) updateTime(draft.hour, num);
                          }
                        }}
                        onBlur={() => {
                          commitMinuteInput(minuteInput);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commitMinuteInput(minuteInput);
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            updateTime(draft.hour, draft.minute + (e.shiftKey ? 1 : 5));
                          } else if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            updateTime(draft.hour, draft.minute - (e.shiftKey ? 1 : 5));
                          }
                        }}
                        className="h-7 w-8 bg-transparent text-center font-mono text-xs font-semibold text-foreground tabular-nums focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label={isEn ? 'Increase minute' : '增加分钟'}
                        onClick={() => updateTime(draft.hour, draft.minute + 5)}
                        className="inline-flex h-7 w-6 items-center justify-center text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer rounded-r-md"
                      >
                        <Plus className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Quick Exam Time Chips */}
                <div className="grid grid-cols-4 gap-1.5">
                  {QUICK_EXAM_TIMES.map((chip) => {
                    const isActiveTime =
                      draft.hour === chip.hour && draft.minute === chip.minute;
                    return (
                      <button
                        key={chip.label}
                        type="button"
                        onClick={() => updateTime(chip.hour, chip.minute)}
                        className={cn(
                          'inline-flex h-7 items-center justify-center rounded-md border font-mono text-[11px] tabular-nums transition-colors cursor-pointer',
                          isActiveTime
                            ? 'border-primary/55 bg-primary-soft/65 font-semibold text-primary'
                            : 'border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground',
                        )}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>

                {/* Clear / Confirm Footer */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  {clearable ? (
                    <button
                      type="button"
                      disabled={!parsedValue}
                      onClick={(e) => handleClear(e)}
                      className={cn(
                        'inline-flex h-7 items-center rounded-md px-2 text-xs font-medium transition-colors',
                        parsedValue
                          ? 'cursor-pointer text-muted-foreground hover:bg-surface-subtle hover:text-sem-core'
                          : 'cursor-not-allowed text-muted-foreground/40',
                      )}
                    >
                      {isEn ? 'Clear' : '清除'}
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={handleConfirm}
                    className="inline-flex h-7 items-center justify-center rounded-md bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    {isEn ? 'Confirm' : '确定'}
                  </button>
                </div>
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
