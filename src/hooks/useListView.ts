import { useCallback, useMemo, useState } from 'react';

export type ListPageSizeOption = 10 | 12 | 20 | 24 | 25 | 50 | 'all';

export interface UseListViewOptions<T, TSort extends string = string> {
  items: readonly T[];
  initialSearch?: string;
  initialSort?: TSort;
  initialPageSize?: ListPageSizeOption;
  searchPredicate?: (item: T, queryLower: string) => boolean;
  filterPredicate?: (item: T) => boolean;
  sortComparator?: (a: T, b: T, sortBy: TSort) => number;
}

export interface UseListViewResult<T, TSort extends string = string> {
  search: string;
  setSearch: (q: string) => void;
  sortBy: TSort;
  setSortBy: (next: TSort) => void;
  page: number;
  setPage: (p: number) => void;
  pageSize: ListPageSizeOption;
  setPageSize: (size: ListPageSizeOption) => void;
  filteredItems: T[];
  pageItems: T[];
  totalCount: number;
  filteredCount: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  resetPaging: () => void;
}

/**
 * Lightweight headless list-view engine (search + filter + sort + pagination).
 * Eliminates silent `.slice(0, N)` truncations across all medium/small card & item lists.
 */
export function useListView<T, TSort extends string = string>(
  options: UseListViewOptions<T, TSort>,
): UseListViewResult<T, TSort> {
  const {
    items,
    initialSearch = '',
    initialSort = '' as TSort,
    initialPageSize = 10,
    searchPredicate,
    filterPredicate,
    sortComparator,
  } = options;

  const [search, setSearchState] = useState(initialSearch);
  const [sortBy, setSortByState] = useState<TSort>(initialSort);
  const [page, setPageState] = useState(1);
  const [pageSize, setPageSizeState] = useState<ListPageSizeOption>(initialPageSize);

  const setSearch = useCallback((q: string) => {
    setSearchState(q);
    setPageState(1);
  }, []);

  const setSortBy = useCallback((next: TSort) => {
    setSortByState(next);
    setPageState(1);
  }, []);

  const setPageSize = useCallback((size: ListPageSizeOption) => {
    setPageSizeState(size);
    setPageState(1);
  }, []);

  const resetPaging = useCallback(() => {
    setPageState(1);
  }, []);

  const filteredItems = useMemo(() => {
    const queryLower = search.trim().toLowerCase();
    let result = items.filter((item) => {
      if (filterPredicate && !filterPredicate(item)) return false;
      if (queryLower && searchPredicate && !searchPredicate(item, queryLower)) return false;
      return true;
    });
    if (sortComparator) {
      result = [...result].sort((a, b) => sortComparator(a, b, sortBy));
    }
    return result;
  }, [items, search, sortBy, searchPredicate, filterPredicate, sortComparator]);

  const filteredCount = filteredItems.length;
  const totalPages =
    pageSize === 'all' || filteredCount === 0
      ? 1
      : Math.max(1, Math.ceil(filteredCount / pageSize));

  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIndex =
    filteredCount === 0 ? 0 : pageSize === 'all' ? 0 : (safePage - 1) * pageSize;
  const endIndex =
    filteredCount === 0
      ? 0
      : pageSize === 'all'
        ? filteredCount
        : Math.min(filteredCount, startIndex + pageSize);

  const pageItems = useMemo(
    () => (pageSize === 'all' ? filteredItems : filteredItems.slice(startIndex, endIndex)),
    [filteredItems, pageSize, startIndex, endIndex],
  );

  const setPage = useCallback(
    (next: number) => {
      setPageState(Math.min(Math.max(1, next), totalPages));
    },
    [totalPages],
  );

  return {
    search,
    setSearch,
    sortBy,
    setSortBy,
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    filteredItems,
    pageItems,
    totalCount: items.length,
    filteredCount,
    totalPages,
    startIndex,
    endIndex,
    resetPaging,
  };
}
