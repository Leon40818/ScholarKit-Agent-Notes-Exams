import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Filter,
  Search,
  X,
} from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { cn } from '@/lib/utils';

export interface DataLedgerColumn<T> {
  id: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  sortBy?: (row: T) => number | string;
  hideBelow?: 'sm' | 'md' | 'lg';
  headerClassName?: string;
  cellClassName?: string;
  cell: (row: T, index: number) => React.ReactNode;
}

export interface DataLedgerFilterChip {
  id: string;
  label: string;
  onRemove: () => void;
}

export interface DataLedgerTableProps<T> {
  id: string;
  title: string;
  subtitle?: string;
  rows: readonly T[];
  getRowId: (row: T) => string;
  columns: readonly DataLedgerColumn<T>[];
  defaultSort?: { columnId: string; dir: 'asc' | 'desc' };
  defaultPageSize?: 10 | 25 | 50 | 'all';
  searchable?: boolean;
  searchPlaceholder?: string;
  searchQuery?: string;
  onSearchQueryChange?: (q: string) => void;
  searchPredicate?: (row: T, queryLower: string) => boolean;
  leftControls?: React.ReactNode;
  rightControls?: React.ReactNode;
  filterPanel?: React.ReactNode;
  activeFilterChips?: readonly DataLedgerFilterChip[];
  onClearAllFilters?: () => void;
  renderExpandedRow?: (row: T) => React.ReactNode;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string;
  selectable?: boolean;
  maxSelection?: number;
  selectedRowIds?: readonly string[];
  onToggleSelectRow?: (rowId: string) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  className?: string;
}

const HIDE_BELOW_CLS: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'hidden sm:table-cell',
  md: 'hidden md:table-cell',
  lg: 'hidden lg:table-cell',
};

export function DataLedgerTable<T>({
  id,
  title,
  subtitle,
  rows,
  getRowId,
  columns,
  defaultSort,
  defaultPageSize = 10,
  searchable = true,
  searchPlaceholder,
  searchQuery: controlledSearch,
  onSearchQueryChange,
  searchPredicate,
  leftControls,
  rightControls,
  filterPanel,
  activeFilterChips = [],
  onClearAllFilters,
  renderExpandedRow,
  onRowClick,
  rowClassName,
  selectable = false,
  maxSelection,
  selectedRowIds = [],
  onToggleSelectRow,
  emptyTitle,
  emptyDescription,
  collapsible = true,
  defaultCollapsed = false,
  className,
}: DataLedgerTableProps<T>) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [internalSearch, setInternalSearch] = useState('');
  const searchValue = controlledSearch !== undefined ? controlledSearch : internalSearch;
  const setSearchValue = (next: string) => {
    if (onSearchQueryChange) onSearchQueryChange(next);
    else setInternalSearch(next);
  };

  const [sortState, setSortState] = useState<{ columnId: string; dir: 'asc' | 'desc' } | null>(
    defaultSort ?? null,
  );
  const [pageSize, setPageSize] = useState<10 | 25 | 50 | 'all'>(defaultPageSize);
  const [page, setPage] = useState(1);
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tableCollapsed, setTableCollapsed] = useState(defaultCollapsed);

  // `/` keyboard shortcut focuses ledger search when no input is focused
  useEffect(() => {
    if (!searchable || tableCollapsed) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      if (searchInputRef.current && searchInputRef.current.offsetParent !== null) {
        e.preventDefault();
        searchInputRef.current.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchable, tableCollapsed]);

  const filteredRows = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    if (!q || !searchPredicate) return [...rows];
    return rows.filter((r) => searchPredicate(r, q));
  }, [rows, searchValue, searchPredicate]);

  const sortedRows = useMemo(() => {
    if (!sortState) return filteredRows;
    const col = columns.find((c) => c.id === sortState.columnId);
    if (!col?.sortBy) return filteredRows;
    const copy = [...filteredRows];
    copy.sort((a, b) => {
      const va = col.sortBy!(a);
      const vb = col.sortBy!(b);
      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') {
        cmp = va - vb;
      } else {
        cmp = String(va).localeCompare(String(vb), undefined, { numeric: true });
      }
      return sortState.dir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [filteredRows, sortState, columns]);

  const totalCount = sortedRows.length;
  const numericPageSize = pageSize === 'all' ? Math.max(1, totalCount) : pageSize;
  const totalPages = Math.max(1, Math.ceil(totalCount / numericPageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const visibleRows = useMemo(() => {
    if (pageSize === 'all') return sortedRows;
    const start = (safePage - 1) * numericPageSize;
    return sortedRows.slice(start, start + numericPageSize);
  }, [sortedRows, pageSize, safePage, numericPageSize]);

  const toggleSort = (col: DataLedgerColumn<T>) => {
    if (!col.sortBy) return;
    setSortState((prev) => {
      if (!prev || prev.columnId !== col.id) return { columnId: col.id, dir: 'desc' };
      if (prev.dir === 'desc') return { columnId: col.id, dir: 'asc' };
      return null;
    });
  };

  const selectedSet = useMemo(() => new Set(selectedRowIds), [selectedRowIds]);
  const extraColCount = (renderExpandedRow ? 1 : 0) + (selectable ? 1 : 0);

  return (
    <section
      data-testid={`data-ledger-${id}`}
      className={cn(
        'rounded-xl border border-border bg-surface overflow-hidden',
        className,
      )}
    >
      {/* Row 1: Compact Industrial Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-surface-subtle/35 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold tracking-tight text-foreground">{title}</h3>
              <span className="rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground tabular-nums">
                {totalCount}
              </span>
            </div>
            {subtitle && (
              <p className="mt-0.5 text-[11.5px] text-muted-foreground">{subtitle}</p>
            )}
          </div>
          {leftControls}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {searchable && !tableCollapsed && (
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.75}
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchValue}
                onChange={(e) => {
                  setSearchValue(e.target.value);
                  setPage(1);
                }}
                placeholder={
                  searchPlaceholder ??
                  (isEn ? 'Search (press /)...' : '按题号或关键词筛选 (按 / 聚焦)…')
                }
                aria-label={isEn ? 'Filter table rows' : '筛选表格记录'}
                className="h-7 w-44 sm:w-56 rounded-md border border-border bg-background pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
              {searchValue && (
                <button
                  type="button"
                  onClick={() => setSearchValue('')}
                  aria-label={isEn ? 'Clear search' : '清空搜索'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              )}
            </div>
          )}

          {filterPanel && !tableCollapsed && (
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              className={cn(
                'inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer',
                filtersOpen || activeFilterChips.length > 0
                  ? 'border-primary/45 bg-primary-soft text-primary'
                  : 'border-border bg-surface text-muted-foreground hover:text-foreground',
              )}
            >
              <Filter className="h-3 w-3" strokeWidth={1.75} />
              <span>{isEn ? 'Filters' : '筛选'}</span>
              {activeFilterChips.length > 0 && (
                <span className="font-mono text-[10.5px] tabular-nums">
                  ({activeFilterChips.length})
                </span>
              )}
            </button>
          )}

          {rightControls}

          {collapsible && (
            <button
              type="button"
              onClick={() => setTableCollapsed((v) => !v)}
              aria-expanded={!tableCollapsed}
              title={
                tableCollapsed
                  ? isEn
                    ? 'Expand table'
                    : '展开明细表'
                  : isEn
                    ? 'Collapse table'
                    : '收起明细表'
              }
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground hover:text-foreground cursor-pointer"
            >
              {tableCollapsed ? (
                <ChevronsUpDown className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <ChevronsDownUp className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Optional Collapsible Filter Controls & Active Condition Pills */}
      {!tableCollapsed && (filtersOpen || activeFilterChips.length > 0) && (
        <div className="border-b border-border/80 bg-surface-subtle/20 px-4 py-2.5 space-y-2">
          {filtersOpen && filterPanel}
          {activeFilterChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-muted-foreground">
                {isEn ? 'Active:' : '当前条件：'}
              </span>
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={chip.onRemove}
                  className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary-soft/65 px-2 py-0.5 text-primary hover:bg-primary-soft cursor-pointer"
                >
                  <span>{chip.label}</span>
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              ))}
              {onClearAllFilters && (
                <button
                  type="button"
                  onClick={onClearAllFilters}
                  className="ml-1 text-[11px] font-medium text-muted-foreground hover:text-foreground underline underline-offset-2 cursor-pointer"
                >
                  {isEn ? 'Clear all' : '恢复全览'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Table Body */}
      {!tableCollapsed && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs tabular-nums">
              <thead className="border-b border-border bg-surface-subtle/50 text-[11px] font-medium text-muted-foreground">
                <tr>
                  {selectable && (
                    <th scope="col" className="w-9 px-3 py-2.5 text-center">
                      <span className="sr-only">{isEn ? 'Select' : '选择'}</span>
                    </th>
                  )}
                  {renderExpandedRow && (
                    <th scope="col" className="w-8 px-2 py-2.5">
                      <span className="sr-only">{isEn ? 'Details' : '展开详情'}</span>
                    </th>
                  )}
                  {columns.map((col) => {
                    const isSorted = sortState?.columnId === col.id;
                    const alignCls =
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left';
                    return (
                      <th
                        key={col.id}
                        scope="col"
                        aria-sort={
                          isSorted
                            ? sortState.dir === 'asc'
                              ? 'ascending'
                              : 'descending'
                            : 'none'
                        }
                        className={cn(
                          'px-3 py-2.5 font-medium whitespace-nowrap',
                          alignCls,
                          col.hideBelow ? HIDE_BELOW_CLS[col.hideBelow] : '',
                          col.headerClassName,
                        )}
                      >
                        {col.sortBy ? (
                          <button
                            type="button"
                            onClick={() => toggleSort(col)}
                            className={cn(
                              'inline-flex items-center gap-1 hover:text-foreground cursor-pointer',
                              col.align === 'right' && 'flex-row-reverse',
                            )}
                          >
                            <span>{col.header}</span>
                            {isSorted ? (
                              sortState.dir === 'asc' ? (
                                <ArrowUp className="h-3 w-3 text-primary" strokeWidth={2} />
                              ) : (
                                <ArrowDown className="h-3 w-3 text-primary" strokeWidth={2} />
                              )
                            ) : (
                              <ArrowUpDown className="h-3 w-3 opacity-40" strokeWidth={1.75} />
                            )}
                          </button>
                        ) : (
                          col.header
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-border/75">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={columns.length + extraColCount}
                      className="px-4 py-10 text-center"
                    >
                      <p className="text-xs font-medium text-foreground">
                        {emptyTitle ?? (isEn ? 'No matching records' : '当前条件下暂无记录')}
                      </p>
                      <p className="mt-1 text-[11.5px] text-muted-foreground">
                        {emptyDescription ??
                          (isEn
                            ? 'Try adjusting or clearing active filters.'
                            : '可放宽筛选条件或点击「恢复全览」查看全部明细。')}
                      </p>
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row, idx) => {
                    const rowId = getRowId(row);
                    const isExpanded = expandedRowId === rowId;
                    const isSelected = selectedSet.has(rowId);
                    const disableNewSelect =
                      Boolean(maxSelection) &&
                      !isSelected &&
                      selectedRowIds.length >= (maxSelection ?? Infinity);
                    const globalIdx =
                      pageSize === 'all' ? idx : (safePage - 1) * numericPageSize + idx;

                    return (
                      <React.Fragment key={rowId}>
                        <tr
                          onClick={() => {
                            if (renderExpandedRow) {
                              setExpandedRowId((prev) => (prev === rowId ? null : rowId));
                            } else if (onRowClick) {
                              onRowClick(row);
                            }
                          }}
                          className={cn(
                            'transition-colors hover:bg-surface-subtle/45',
                            (renderExpandedRow || onRowClick) && 'cursor-pointer',
                            isExpanded && 'bg-primary-soft/20',
                            isSelected && 'bg-primary-soft/30',
                            rowClassName?.(row),
                          )}
                        >
                          {selectable && (
                            <td
                              className="px-3 py-2.5 text-center"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                disabled={disableNewSelect}
                                onChange={() => onToggleSelectRow?.(rowId)}
                                aria-label={isEn ? `Select row ${rowId}` : `选择记录 ${rowId}`}
                                className="h-3.5 w-3.5 accent-primary cursor-pointer disabled:opacity-40"
                              />
                            </td>
                          )}
                          {renderExpandedRow && (
                            <td className="px-2 py-2.5 text-muted-foreground">
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5 text-primary" strokeWidth={2} />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                              )}
                            </td>
                          )}
                          {columns.map((col) => {
                            const alignCls =
                              col.align === 'right'
                                ? 'text-right'
                                : col.align === 'center'
                                  ? 'text-center'
                                  : 'text-left';
                            return (
                              <td
                                key={col.id}
                                className={cn(
                                  'px-3 py-2.5 align-middle text-foreground/90',
                                  alignCls,
                                  col.hideBelow ? HIDE_BELOW_CLS[col.hideBelow] : '',
                                  col.cellClassName,
                                )}
                              >
                                {col.cell(row, globalIdx)}
                              </td>
                            );
                          })}
                        </tr>

                        {renderExpandedRow && isExpanded && (
                          <tr className="bg-surface-subtle/30">
                            <td
                              colSpan={columns.length + extraColCount}
                              className="border-t border-border/60 px-4 py-3.5"
                            >
                              {renderExpandedRow(row)}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Footer: Page Size + Pagination (only show pagination controls when needed, never silently truncate) */}
          {totalCount > 10 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-subtle/25 px-4 py-2 text-[11.5px] text-muted-foreground tabular-nums">
              <div className="flex items-center gap-2">
                <span>
                  {isEn
                    ? `Showing ${visibleRows.length} of ${totalCount}`
                    : `显示 ${visibleRows.length} / 共 ${totalCount} 条`}
                </span>
                <div className="inline-flex items-center gap-1">
                  <span>{isEn ? 'Rows:' : '每页：'}</span>
                  <UnifiedSelect<string>
                    size="2xs"
                    ariaLabel={isEn ? 'Rows per page' : '每页条数'}
                    value={String(pageSize)}
                    onChange={(val) => {
                      setPageSize(val === 'all' ? 'all' : (Number(val) as 10 | 25 | 50));
                      setPage(1);
                    }}
                    minPopoverWidth={88}
                    triggerClassName="bg-background tabular-nums"
                    options={[
                      { value: '10', label: '10' },
                      { value: '25', label: '25' },
                      { value: '50', label: '50' },
                      { value: 'all', label: isEn ? 'All' : '全部' },
                    ]}
                  />
                </div>
              </div>

              {pageSize !== 'all' && totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-surface-subtle disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isEn ? 'Prev' : '上一页'}
                  </button>
                  <span className="font-mono text-[11px]">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded border border-border bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-surface-subtle disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    {isEn ? 'Next' : '下一页'}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
