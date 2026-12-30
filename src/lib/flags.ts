export type FlagColor = 'red' | 'yellow' | 'green' | 'blue' | 'purple';

export const FLAG_COLORS: readonly FlagColor[] = [
  'red',
  'yellow',
  'green',
  'blue',
  'purple',
] as const;

export interface FlagColorMeta {
  color: FlagColor;
  label: string;
  enLabel: string;
  shortLabel: string;
  keyDigit: '1' | '2' | '3' | '4' | '5';
  dotClass: string;
  textClass: string;
  badgeClass: string;
  activePillClass: string;
  borderClass: string;
  cssVar: string;
  softCssVar: string;
}

/**
 * Pure 5-color flag metadata (color identity only — no preset semantic rules).
 */
export const FLAG_META: Record<FlagColor, FlagColorMeta> = {
  red: {
    color: 'red',
    label: '红旗',
    enLabel: 'Red flag',
    shortLabel: '红',
    keyDigit: '1',
    dotClass: 'bg-flag-red',
    textClass: 'text-flag-red',
    badgeClass: 'border-flag-red/35 bg-flag-red-soft text-flag-red',
    activePillClass:
      'border-flag-red bg-flag-red text-white dark:text-background font-semibold shadow-xs',
    borderClass: 'border-flag-red/45',
    cssVar: 'var(--flag-red)',
    softCssVar: 'var(--flag-red-soft)',
  },
  yellow: {
    color: 'yellow',
    label: '黄旗',
    enLabel: 'Yellow flag',
    shortLabel: '黄',
    keyDigit: '2',
    dotClass: 'bg-flag-yellow',
    textClass: 'text-flag-yellow',
    badgeClass: 'border-flag-yellow/35 bg-flag-yellow-soft text-flag-yellow',
    activePillClass:
      'border-flag-yellow bg-flag-yellow text-white dark:text-background font-semibold shadow-xs',
    borderClass: 'border-flag-yellow/45',
    cssVar: 'var(--flag-yellow)',
    softCssVar: 'var(--flag-yellow-soft)',
  },
  green: {
    color: 'green',
    label: '绿旗',
    enLabel: 'Green flag',
    shortLabel: '绿',
    keyDigit: '3',
    dotClass: 'bg-flag-green',
    textClass: 'text-flag-green',
    badgeClass: 'border-flag-green/35 bg-flag-green-soft text-flag-green',
    activePillClass:
      'border-flag-green bg-flag-green text-white dark:text-background font-semibold shadow-xs',
    borderClass: 'border-flag-green/45',
    cssVar: 'var(--flag-green)',
    softCssVar: 'var(--flag-green-soft)',
  },
  blue: {
    color: 'blue',
    label: '蓝旗',
    enLabel: 'Blue flag',
    shortLabel: '蓝',
    keyDigit: '4',
    dotClass: 'bg-flag-blue',
    textClass: 'text-flag-blue',
    badgeClass: 'border-flag-blue/35 bg-flag-blue-soft text-flag-blue',
    activePillClass:
      'border-flag-blue bg-flag-blue text-white dark:text-background font-semibold shadow-xs',
    borderClass: 'border-flag-blue/45',
    cssVar: 'var(--flag-blue)',
    softCssVar: 'var(--flag-blue-soft)',
  },
  purple: {
    color: 'purple',
    label: '紫旗',
    enLabel: 'Purple flag',
    shortLabel: '紫',
    keyDigit: '5',
    dotClass: 'bg-flag-purple',
    textClass: 'text-flag-purple',
    badgeClass: 'border-flag-purple/35 bg-flag-purple-soft text-flag-purple',
    activePillClass:
      'border-flag-purple bg-flag-purple text-white dark:text-background font-semibold shadow-xs',
    borderClass: 'border-flag-purple/45',
    cssVar: 'var(--flag-purple)',
    softCssVar: 'var(--flag-purple-soft)',
  },
};

const FLAG_COLOR_SET = new Set<string>(FLAG_COLORS);

export function isFlagColor(raw: unknown): raw is FlagColor {
  return typeof raw === 'string' && FLAG_COLOR_SET.has(raw);
}

/**
 * Normalizes flag color with lossless legacy migration:
 * - Authoritative `null` (or empty string) ALWAYS clears the flag even if legacy `flagged` is true.
 * - Valid `FlagColor` string is preserved.
 * - Only when `rawFlagColor === undefined` and `legacyFlagged === true` does it migrate to `'yellow'`.
 */
export function normalizeFlagColor(
  rawFlagColor: unknown,
  legacyFlagged?: unknown,
): FlagColor | null {
  if (rawFlagColor === null || rawFlagColor === '') {
    return null;
  }
  if (typeof rawFlagColor === 'string') {
    const normalized = rawFlagColor.trim().toLowerCase();
    if (FLAG_COLOR_SET.has(normalized)) {
      return normalized as FlagColor;
    }
    return null;
  }
  if (rawFlagColor === undefined) {
    return legacyFlagged === true ? 'yellow' : null;
  }
  return null;
}

export function createEmptyFlagCounts(): Record<FlagColor, number> {
  return {
    red: 0,
    yellow: 0,
    green: 0,
    blue: 0,
    purple: 0,
  };
}
