import { STUDY_COLORS, type StudyColor } from './annotation-colors';

export type FlagColor = StudyColor;

export const FLAG_COLORS: readonly FlagColor[] = STUDY_COLORS;

export type FlagKeyDigit = '6' | '7' | '8' | '9' | '0';

export interface FlagColorMeta {
  color: FlagColor;
  label: string;
  enLabel: string;
  shortLabel: string;
  enShortLabel: string;
  keyDigit: FlagKeyDigit;
  keyCode: 'Digit6' | 'Digit7' | 'Digit8' | 'Digit9' | 'Digit0';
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
 * Top-row ergonomics (v4.7 B4): 1–5 mastery, 6–0 five-color flags (6 red, 7 yellow, 8 green, 9 blue, 0 purple).
 */
export const FLAG_META: Record<FlagColor, FlagColorMeta> = {
  red: {
    color: 'red',
    label: '红旗',
    enLabel: 'Red flag',
    shortLabel: '红',
    enShortLabel: 'Red',
    keyDigit: '6',
    keyCode: 'Digit6',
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
    enShortLabel: 'Yellow',
    keyDigit: '7',
    keyCode: 'Digit7',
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
    enShortLabel: 'Green',
    keyDigit: '8',
    keyCode: 'Digit8',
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
    enShortLabel: 'Blue',
    keyDigit: '9',
    keyCode: 'Digit9',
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
    enShortLabel: 'Purple',
    keyDigit: '0',
    keyCode: 'Digit0',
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

export const FLAG_DIGIT_TO_COLOR: Readonly<Record<FlagKeyDigit, FlagColor>> = {
  '6': 'red',
  '7': 'yellow',
  '8': 'green',
  '9': 'blue',
  '0': 'purple',
};

export const FLAG_COLOR_TO_KEY_CODE: Readonly<Record<FlagColor, FlagColorMeta['keyCode']>> = {
  red: 'Digit6',
  yellow: 'Digit7',
  green: 'Digit8',
  blue: 'Digit9',
  purple: 'Digit0',
};

/**
 * Formats bilingual micro-toast feedback copy for 6–0 / F / picker flag transitions,
 * aligned with `flags.toastApplied`, `flags.toastSwitched`, and `flags.toastCleared`.
 */
export function formatFlagFeedbackText(
  prevColor: FlagColor | null,
  nextColor: FlagColor | null,
  locale: 'zh-CN' | 'en' = 'zh-CN',
): string {
  const isEn = locale === 'en';
  if (!nextColor) {
    return isEn ? 'Flag cleared' : '已清除标旗';
  }
  const meta = FLAG_META[nextColor];
  if (prevColor && prevColor !== nextColor) {
    return isEn
      ? `Switched to ${meta.enShortLabel} flag (press ⌫ or ${meta.keyDigit} to clear)`
      : `已切换${meta.shortLabel}旗（按 ⌫ 或再按 ${meta.keyDigit} 取消）`;
  }
  return isEn
    ? `Flagged ${meta.enShortLabel} (press ${meta.keyDigit} again to clear)`
    : `已标${meta.shortLabel}旗（再按 ${meta.keyDigit} 取消）`;
}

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
