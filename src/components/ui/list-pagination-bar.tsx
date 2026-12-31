import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ListPageSizeOption } from '@/hooks/useListView';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface ListPaginationBarProps {
  totalItems: number;
  page: number;
  totalPages: number;
  pageSize: ListPageSizeOption;
  startIndex: number;
  endIndex: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: ListPageSizeOption) => void;
  /** Threshold below or equal to which the bar auto-hides to keep small lists clutter-free (default 10). */
  hideThreshold?: number;
  pageSizeOptions?: readonly ListPageSizeOption[];
  className?: string;
  testId?: string;
}

const DEFAULT_PAGE_SIZES: readonly ListPageSizeOption[] = [10, 25, 50, 'all'];

/**
 * Compact zero-noise pagination & page-size bar paired with `useListView<T>`.
 * Automatically hides when `totalItems <= hideThreshold` (default 10) unless `pageSize` is smaller.
 */
export function ListPaginationBar({
  totalItems,
  page,
  totalPages,
  pageSize,
  startIndex,
  endIndex,
  onPageChange,
  onPageSizeChange,
  hideThreshold = 10,
  pageSizeOptions = DEFAULT_PAGE_SIZES,
  className,
  testId,
}: ListPaginationBarProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';

  if (totalItems <= hideThreshold && totalPages <= 1) {
    return null;
  }

  return (
    <div
      data-testid={testId}
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5 text-xs text-muted-foreground',
        className,
      )}
    >
      <span className="tabular-nums">
        {isEn
          ? `Showing ${totalItems === 0 ? 0 : startIndex + 1}–${endIndex} of ${totalItems}`
          : `显示第 ${totalItems === 0 ? 0 : startIndex + 1}–${endIndex} 条，共 ${totalItems} 条`}
      </span>

      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5 text-[11px]">
          <span>{isEn ? 'Per page' : '每页'}</span>
          <select
            aria-label={isEn ? 'Items per page' : '每页条数'}
            value={String(pageSize)}
            onChange={(e) => {
              const raw = e.target.value;
              onPageSizeChange(raw === 'all' ? 'all' : (Number(raw) as ListPageSizeOption));
            }}
            className="h-7 rounded-md border border-border bg-surface px-2 text-xs text-foreground tabular-nums"
          >
            {pageSizeOptions.map((opt) => (
              <option key={String(opt)} value={String(opt)}>
                {opt === 'all' ? (isEn ? 'All' : '全部') : String(opt)}
              </option>
            ))}
          </select>
        </label>

        {totalPages > 1 && (
          <div className="inline-flex items-center gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={page <= 1}
              onClick={() => onPageChange(page - 1)}
              aria-label={isEn ? 'Previous page' : '上一页'}
            >
              <ChevronLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
            </Button>
            <span className="min-w-[3.5rem] text-center text-[11px] font-medium text-foreground tabular-nums">
              {page} / {totalPages}
            </span>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              aria-label={isEn ? 'Next page' : '下一页'}
            >
              <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
