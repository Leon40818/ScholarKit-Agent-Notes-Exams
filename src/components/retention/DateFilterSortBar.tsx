import { ArrowUpDown, Calendar, X } from 'lucide-react';
import {
  DEFAULT_DATE_RANGE_FILTER,
  isDateRangeActive,
  type DateRangeFilterState,
  type DateRangePreset,
} from '@/lib/date-filter';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface DateSortOption<T extends string = string> {
  value: T;
  labelZh: string;
  labelEn: string;
}

export function DateFilterSortBar<TSort extends string>({
  dateFilter,
  onDateFilterChange,
  sortValue,
  sortOptions,
  onSortChange,
  matchedCount,
  totalCount,
  testIdPrefix = 'date-filter-bar',
  className,
}: {
  dateFilter: DateRangeFilterState;
  onDateFilterChange: (next: DateRangeFilterState) => void;
  sortValue: TSort;
  sortOptions: readonly DateSortOption<TSort>[];
  onSortChange: (next: TSort) => void;
  matchedCount?: number;
  totalCount?: number;
  testIdPrefix?: string;
  className?: string;
}) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const active = isDateRangeActive(dateFilter);

  const presets: Array<{ id: DateRangePreset; zh: string; en: string }> = [
    { id: 'all', zh: '全部时间', en: 'All time' },
    { id: 'today', zh: '今天', en: 'Today' },
    { id: '7d', zh: '近 7 天', en: '7 days' },
    { id: '30d', zh: '近 30 天', en: '30 days' },
    { id: 'custom', zh: '自定义范围', en: 'Custom' },
  ];

  const handlePresetClick = (preset: DateRangePreset) => {
    if (preset === 'all') {
      onDateFilterChange({ ...DEFAULT_DATE_RANGE_FILTER });
      return;
    }
    onDateFilterChange({
      ...dateFilter,
      preset,
    });
  };

  return (
    <div
      data-testid={testIdPrefix}
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-subtle/50 px-3 py-2 text-xs',
        className,
      )}
    >
      {/* Left: Date Range Preset Pills + Optional Custom Bounds */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground mr-0.5">
          <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />
          {isEn ? 'Date' : '日期'}
        </span>
        <div
          role="group"
          aria-label={isEn ? 'Date range filter' : '按日期范围筛选'}
          className="inline-flex flex-wrap items-center gap-1"
        >
          {presets.map((p) => {
            const isSelected = dateFilter.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                data-testid={`${testIdPrefix}-preset-${p.id}`}
                aria-pressed={isSelected}
                onClick={() => handlePresetClick(p.id)}
                className={cn(
                  'rounded-md border px-2 py-0.5 text-[11px] transition-colors cursor-pointer whitespace-nowrap',
                  isSelected
                    ? 'border-primary/45 bg-primary-soft/75 font-medium text-primary'
                    : 'border-transparent bg-transparent text-muted-foreground hover:bg-surface hover:text-foreground',
                )}
              >
                {isEn ? p.en : p.zh}
              </button>
            );
          })}
        </div>

        {dateFilter.preset === 'custom' && (
          <div className="inline-flex flex-wrap items-center gap-1.5 pl-1">
            <input
              type="date"
              aria-label={isEn ? 'Start date' : '开始日期'}
              data-testid={`${testIdPrefix}-from`}
              value={dateFilter.fromDate}
              max={dateFilter.toDate || undefined}
              onChange={(e) =>
                onDateFilterChange({
                  preset: 'custom',
                  fromDate: e.target.value,
                  toDate: dateFilter.toDate,
                })
              }
              className="h-6 rounded-md border border-border bg-surface px-1.5 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
            />
            <span className="text-muted-foreground">—</span>
            <input
              type="date"
              aria-label={isEn ? 'End date' : '结束日期'}
              data-testid={`${testIdPrefix}-to`}
              value={dateFilter.toDate}
              min={dateFilter.fromDate || undefined}
              onChange={(e) =>
                onDateFilterChange({
                  preset: 'custom',
                  fromDate: dateFilter.fromDate,
                  toDate: e.target.value,
                })
              }
              className="h-6 rounded-md border border-border bg-surface px-1.5 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
            />
          </div>
        )}

        {active && (
          <button
            type="button"
            onClick={() => onDateFilterChange({ ...DEFAULT_DATE_RANGE_FILTER })}
            title={isEn ? 'Clear date filter' : '清空日期过滤'}
            aria-label={isEn ? 'Clear date filter' : '清空日期过滤'}
            className="inline-flex h-5 w-5 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
          >
            <X className="h-3 w-3" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Right: Count + Sort Selector */}
      <div className="flex items-center gap-2.5 ml-auto">
        {typeof matchedCount === 'number' && typeof totalCount === 'number' && (
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            {active
              ? isEn
                ? `${matchedCount} / ${totalCount}`
                : `命中 ${matchedCount} / ${totalCount}`
              : isEn
                ? `${totalCount} items`
                : `共 ${totalCount} 项`}
          </span>
        )}
        <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <ArrowUpDown className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span className="sr-only">{isEn ? 'Sort by' : '排序方式'}</span>
          <select
            data-testid={`${testIdPrefix}-sort`}
            value={sortValue}
            onChange={(e) => onSortChange(e.target.value as TSort)}
            className="h-6 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-foreground focus:border-primary focus:outline-none cursor-pointer"
          >
            {sortOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {isEn ? opt.labelEn : opt.labelZh}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
