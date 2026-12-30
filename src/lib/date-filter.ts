import type { UiLocale } from './i18n';

export type DateRangePreset = 'all' | 'today' | '7d' | '30d' | 'custom';

export interface DateRangeFilterState {
  preset: DateRangePreset;
  /** Local YYYY-MM-DD inclusive lower bound when `preset === 'custom'` */
  fromDate: string;
  /** Local YYYY-MM-DD inclusive upper bound when `preset === 'custom'` */
  toDate: string;
}

export const DEFAULT_DATE_RANGE_FILTER: DateRangeFilterState = {
  preset: 'all',
  fromDate: '',
  toDate: '',
};

const MS_PER_DAY = 86_400_000;

export function parseTimestampMs(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value.trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function toLocalDateKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function startOfLocalDayMs(nowMs: number): number {
  const d = new Date(nowMs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function parseLocalDateInputBounds(dateStr: string): { startMs: number; endMs: number } | null {
  const m = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const start = new Date(year, month, day, 0, 0, 0, 0).getTime();
  const end = new Date(year, month, day, 23, 59, 59, 999).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return { startMs: start, endMs: end };
}

export function isDateRangeActive(filter: DateRangeFilterState): boolean {
  if (filter.preset === 'all') return false;
  if (filter.preset === 'custom') {
    return Boolean(filter.fromDate.trim() || filter.toDate.trim());
  }
  return true;
}

/**
 * Evaluates whether a timestamp falls within the active DateRangeFilterState.
 * Handles reversed custom dates defensively by normalizing min/max bounds.
 */
export function matchesDateRange(
  timestamp: string | number | null | undefined,
  filter: DateRangeFilterState,
  nowMs: number = Date.now(),
): boolean {
  if (!isDateRangeActive(filter)) return true;
  const ts = parseTimestampMs(timestamp);
  if (ts === null) return false;

  const todayStart = startOfLocalDayMs(nowMs);

  if (filter.preset === 'today') {
    return ts >= todayStart && ts <= todayStart + MS_PER_DAY - 1;
  }
  if (filter.preset === '7d') {
    return ts >= todayStart - 6 * MS_PER_DAY;
  }
  if (filter.preset === '30d') {
    return ts >= todayStart - 29 * MS_PER_DAY;
  }
  if (filter.preset === 'custom') {
    const fromBounds = filter.fromDate ? parseLocalDateInputBounds(filter.fromDate) : null;
    const toBounds = filter.toDate ? parseLocalDateInputBounds(filter.toDate) : null;
    let minMs = fromBounds?.startMs ?? null;
    let maxMs = toBounds?.endMs ?? null;
    if (minMs !== null && maxMs !== null && minMs > maxMs) {
      // Auto-swap reversed user bounds so valid dates still match
      const swappedFrom = parseLocalDateInputBounds(filter.toDate)!;
      const swappedTo = parseLocalDateInputBounds(filter.fromDate)!;
      minMs = swappedFrom.startMs;
      maxMs = swappedTo.endMs;
    }
    if (minMs !== null && ts < minMs) return false;
    if (maxMs !== null && ts > maxMs) return false;
    return true;
  }
  return true;
}

/**
 * Formats a compact relative/short date badge (e.g., "今天 09:20", "3 天前", "12-28")
 * plus a full tooltip timestamp.
 */
export function formatShortRelativeDate(
  timestamp: string | number | null | undefined,
  locale: UiLocale = 'zh-CN',
  nowMs: number = Date.now(),
): { short: string; full: string } | null {
  const ts = parseTimestampMs(timestamp);
  if (ts === null) return null;

  const d = new Date(ts);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const full = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hhmm}`;

  const todayStart = startOfLocalDayMs(nowMs);
  const dayDiff = Math.floor((todayStart - startOfLocalDayMs(ts)) / MS_PER_DAY);

  if (dayDiff === 0) {
    return {
      short: locale === 'en' ? `Today ${hhmm}` : `今天 ${hhmm}`,
      full,
    };
  }
  if (dayDiff === 1) {
    return {
      short: locale === 'en' ? `Yesterday ${hhmm}` : `昨天 ${hhmm}`,
      full,
    };
  }
  if (dayDiff > 1 && dayDiff < 7) {
    return {
      short: locale === 'en' ? `${dayDiff}d ago` : `${dayDiff} 天前`,
      full,
    };
  }
  const nowYear = new Date(nowMs).getFullYear();
  if (d.getFullYear() === nowYear) {
    return {
      short: `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
      full,
    };
  }
  return {
    short: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    full,
  };
}

/**
 * Classifies a timestamp into a clean chronological section bucket when sorting by date:
 * "今天" / "近 7 天" / "YYYY-MM" / "更早未记录".
 */
export function getDateGroupBucket(
  timestamp: string | number | null | undefined,
  locale: UiLocale = 'zh-CN',
  nowMs: number = Date.now(),
): { key: string; label: string } {
  const ts = parseTimestampMs(timestamp);
  if (ts === null) {
    return {
      key: 'unknown',
      label: locale === 'en' ? 'Undated' : '更早 / 未记录日期',
    };
  }
  const todayStart = startOfLocalDayMs(nowMs);
  const dayDiff = Math.floor((todayStart - startOfLocalDayMs(ts)) / MS_PER_DAY);
  if (dayDiff <= 0) {
    return { key: 'today', label: locale === 'en' ? 'Today' : '今天' };
  }
  if (dayDiff < 7) {
    return { key: '7d', label: locale === 'en' ? 'Past 7 days' : '近 7 天' };
  }
  const d = new Date(ts);
  const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return { key: ym, label: ym };
}

export function compareOptionalTimestamps(
  a: string | number | null | undefined,
  b: string | number | null | undefined,
  direction: 'desc' | 'asc',
): number {
  const ta = parseTimestampMs(a);
  const tb = parseTimestampMs(b);
  if (ta === null && tb === null) return 0;
  // Always keep undated items at the bottom for predictable browsing
  if (ta === null) return 1;
  if (tb === null) return -1;
  return direction === 'desc' ? tb - ta : ta - tb;
}
