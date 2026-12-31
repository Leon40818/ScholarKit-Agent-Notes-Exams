import type { UiLocale } from './i18n';

export type StudyColor = 'red' | 'yellow' | 'green' | 'blue' | 'purple';

/** 全站旗帜、高亮、画线、筛选器、闪卡工坊严格共用的唯一顺序 */
export const STUDY_COLORS: readonly StudyColor[] = [
  'red',
  'yellow',
  'green',
  'blue',
  'purple',
] as const;

export type ColorLegendChannel = 'flag' | 'highlight' | 'underline';

export const COLOR_LEGEND_CHANNELS: readonly ColorLegendChannel[] = [
  'flag',
  'highlight',
  'underline',
] as const;

const STUDY_COLOR_SET = new Set<string>(STUDY_COLORS);

export function isStudyColor(raw: unknown): raw is StudyColor {
  return typeof raw === 'string' && STUDY_COLOR_SET.has(raw);
}

/**
 * Lossless color normalizer across flags, highlights, wavy underlines, and rich-text flashcards.
 * Maps legacy underline/highlight color tokens cleanly:
 * - `'rose'` -> `'red'`
 * - `'violet'` -> `'purple'`
 * - `'amber'` -> `'yellow'`
 */
export function normalizeStudyColor(raw: unknown): StudyColor | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (STUDY_COLOR_SET.has(trimmed)) {
    return trimmed as StudyColor;
  }
  if (trimmed === 'rose') return 'red';
  if (trimmed === 'violet') return 'purple';
  if (trimmed === 'amber') return 'yellow';
  return null;
}

export interface StudyColorChannelPrefixPair {
  zh: string;
  en: string;
}

/**
 * Pure color immutable prefixes (zero official preset semantics).
 */
export const STUDY_COLOR_IMMUTABLE_PREFIXES: Readonly<
  Record<ColorLegendChannel, Readonly<Record<StudyColor, StudyColorChannelPrefixPair>>>
> = {
  flag: {
    red: { zh: '红旗', en: 'Red Flag' },
    yellow: { zh: '黄旗', en: 'Yellow Flag' },
    green: { zh: '绿旗', en: 'Green Flag' },
    blue: { zh: '蓝旗', en: 'Blue Flag' },
    purple: { zh: '紫旗', en: 'Purple Flag' },
  },
  highlight: {
    red: { zh: '红色高亮', en: 'Red Highlight' },
    yellow: { zh: '黄色高亮', en: 'Yellow Highlight' },
    green: { zh: '绿色高亮', en: 'Green Highlight' },
    blue: { zh: '蓝色高亮', en: 'Blue Highlight' },
    purple: { zh: '紫色高亮', en: 'Purple Highlight' },
  },
  underline: {
    red: { zh: '红色画线', en: 'Red Underline' },
    yellow: { zh: '黄色画线', en: 'Yellow Underline' },
    green: { zh: '绿色画线', en: 'Green Underline' },
    blue: { zh: '蓝色画线', en: 'Blue Underline' },
    purple: { zh: '紫色画线', en: 'Purple Underline' },
  },
};

export const STUDY_COLOR_SHORT_LABELS: Readonly<
  Record<StudyColor, StudyColorChannelPrefixPair>
> = {
  red: { zh: '红', en: 'Red' },
  yellow: { zh: '黄', en: 'Yellow' },
  green: { zh: '绿', en: 'Green' },
  blue: { zh: '蓝', en: 'Blue' },
  purple: { zh: '紫', en: 'Purple' },
};

/**
 * Non-prescriptive differentiated example placeholders for ColorLegendEditorDialog
 * (never pre-filled as saved values).
 */
export const STUDY_COLOR_EXAMPLE_PLACEHOLDERS: Readonly<
  Record<StudyColor, StudyColorChannelPrefixPair>
> = {
  red: { zh: '例：高频考点 / 关键处', en: 'e.g. Key formula' },
  yellow: { zh: '例：核心定义', en: 'e.g. Core definition' },
  green: { zh: '例：已掌握 / 案例', en: 'e.g. Mastered / Case' },
  blue: { zh: '例：待查疑问', en: 'e.g. Question to review' },
  purple: { zh: '例：公式定理', en: 'e.g. Theorem / Proof' },
};

export function getStudyColorImmutablePrefix(
  channel: ColorLegendChannel,
  color: StudyColor,
  locale: UiLocale = 'zh-CN',
): string {
  const pair = STUDY_COLOR_IMMUTABLE_PREFIXES[channel]?.[color];
  if (!pair) return color;
  return locale === 'en' ? pair.en : pair.zh;
}

export function getStudyColorShortLabel(
  color: StudyColor,
  locale: UiLocale = 'zh-CN',
): string {
  const pair = STUDY_COLOR_SHORT_LABELS[color];
  if (!pair) return color;
  return locale === 'en' ? pair.en : pair.zh;
}

export const STUDY_COLOR_LEGENDS_SETTING_KIND = 'color_legends';
export const STUDY_COLOR_LEGENDS_SETTING_KEY = 'study_color_legends_v1';
export const STUDY_COLOR_LEGENDS_STORAGE_KEY = 'scholarkit:color-legends:v1';
export const STUDY_COLOR_LEGENDS_CHANGE_EVENT = 'scholarkit:color-legends-changed';
export const MAX_COLOR_LEGEND_CHARS = 10;

export interface StudyColorLegends {
  version: 1;
  flag: Partial<Record<StudyColor, string>>;
  highlight: Partial<Record<StudyColor, string>>;
  underline: Partial<Record<StudyColor, string>>;
  updatedAt: string;
}

export function createEmptyStudyColorLegends(
  updatedAt: string = new Date().toISOString(),
): StudyColorLegends {
  return {
    version: 1,
    flag: {},
    highlight: {},
    underline: {},
    updatedAt,
  };
}

interface GraphemeSegmenterLike {
  segment(input: string): Iterable<{ segment: string }>;
}

const graphemeSegmenter: GraphemeSegmenterLike | null = (() => {
  try {
    if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
      const SegmenterCtor = (
        Intl as unknown as {
          Segmenter: new (
            locales?: string | string[],
            options?: { granularity?: 'grapheme' | 'word' | 'sentence' },
          ) => GraphemeSegmenterLike;
        }
      ).Segmenter;
      return new SegmenterCtor(undefined, { granularity: 'grapheme' });
    }
  } catch {
    // Fallback to Array.from code-point iteration
  }
  return null;
})();

function splitGraphemes(input: string): string[] {
  if (!input) return [];
  if (graphemeSegmenter) {
    const out: string[] = [];
    for (const part of graphemeSegmenter.segment(input)) {
      out.push(part.segment);
    }
    return out;
  }
  return Array.from(input);
}

function cleanRawLegendInput(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Counts grapheme clusters after stripping control chars and collapsing whitespace.
 * CJK characters, ASCII characters, and composite ZWJ emojis each count as 1 char.
 */
export function countColorLegendChars(raw: string): number {
  if (typeof raw !== 'string' || !raw) return 0;
  const cleaned = cleanRawLegendInput(raw);
  if (!cleaned) return 0;
  return splitGraphemes(cleaned).length;
}

/**
 * Sanitizes a user color legend note:
 * - Strips ASCII control chars (`[\u0000-\u001F\u007F]`)
 * - Collapses consecutive whitespace and trims
 * - Truncates strictly to `<= 10` grapheme clusters via `Intl.Segmenter`
 * - Returns `""` when empty (callers MUST delete the key rather than storing `""`).
 */
export function sanitizeColorLegendNote(raw: unknown): string {
  if (typeof raw !== 'string' || !raw) return '';
  const cleaned = cleanRawLegendInput(raw);
  if (!cleaned) return '';
  const graphemes = splitGraphemes(cleaned);
  if (graphemes.length <= MAX_COLOR_LEGEND_CHARS) {
    return cleaned;
  }
  return graphemes.slice(0, MAX_COLOR_LEGEND_CHARS).join('').trim();
}

function normalizeChannelMap(
  raw: unknown,
): Partial<Record<StudyColor, string>> {
  const out: Partial<Record<StudyColor, string>> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [rawKey, rawVal] of Object.entries(raw as Record<string, unknown>)) {
    const color = normalizeStudyColor(rawKey);
    if (!color) continue;
    const note = sanitizeColorLegendNote(rawVal);
    if (note.length > 0) {
      out[color] = note;
    } else {
      delete out[color];
    }
  }
  return out;
}

export function normalizeStudyColorLegends(
  raw: unknown,
  fallbackUpdatedAt: string = new Date().toISOString(),
): StudyColorLegends {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyStudyColorLegends(fallbackUpdatedAt);
  }
  const obj = raw as Record<string, unknown>;
  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
      ? obj.updatedAt.trim()
      : fallbackUpdatedAt;
  return {
    version: 1,
    flag: normalizeChannelMap(obj.flag),
    highlight: normalizeChannelMap(obj.highlight),
    underline: normalizeChannelMap(obj.underline),
    updatedAt,
  };
}

export function cloneStudyColorLegends(legends: StudyColorLegends): StudyColorLegends {
  return {
    version: 1,
    flag: { ...legends.flag },
    highlight: { ...legends.highlight },
    underline: { ...legends.underline },
    updatedAt: legends.updatedAt,
  };
}

export function hasAnyStudyColorLegend(
  legends: StudyColorLegends | null | undefined,
): boolean {
  if (!legends) return false;
  for (const ch of COLOR_LEGEND_CHANNELS) {
    const map = legends[ch];
    for (const color of STUDY_COLORS) {
      if (typeof map?.[color] === 'string' && map[color]!.trim().length > 0) {
        return true;
      }
    }
  }
  return false;
}

export function getStudyColorLegendNote(
  legends: StudyColorLegends | null | undefined,
  channel: ColorLegendChannel,
  color: StudyColor,
): string | undefined {
  if (!legends) return undefined;
  const clean = sanitizeColorLegendNote(legends[channel]?.[color]);
  return clean.length > 0 ? clean : undefined;
}

/**
 * Pure immutable updater for a single `(channel, color)` legend slot.
 * Enforces empty-value key deletion (`delete next[channel][color]`) so `""` is NEVER stored.
 */
export function applyStudyColorLegendNote(
  prev: StudyColorLegends,
  channel: ColorLegendChannel,
  color: StudyColor,
  rawNote: string,
  updatedAt: string = new Date().toISOString(),
): StudyColorLegends {
  const next = cloneStudyColorLegends(prev);
  const sanitized = sanitizeColorLegendNote(rawNote);
  const channelMap = { ...next[channel] };
  if (sanitized.length === 0) {
    delete channelMap[color];
  } else {
    channelMap[color] = sanitized;
  }
  next[channel] = channelMap;
  next.updatedAt = updatedAt;
  return next;
}

/**
 * Formats unified color tooltip / inline badge label with immutable pure-color prefix:
 * - No user note: `红旗` / `红色高亮` / `红色画线` (+ ` · 快捷键 6` if `extraSuffix` provided)
 * - With user note (`必考公式`): `红旗 · 必考公式` / `红色高亮 · 必考公式` / `红色画线 · 必考公式`
 */
export function formatStudyColorTooltip(
  channel: ColorLegendChannel,
  color: StudyColor,
  legends?: StudyColorLegends | null,
  locale: UiLocale = 'zh-CN',
  extraSuffix?: string,
): string {
  const prefix = getStudyColorImmutablePrefix(channel, color, locale);
  const note = getStudyColorLegendNote(legends, channel, color);
  const suffix = typeof extraSuffix === 'string' ? extraSuffix.trim() : '';
  const parts: string[] = [prefix];
  if (note) parts.push(note);
  if (suffix) parts.push(suffix);
  return parts.join(' · ');
}

// ─────────────────────────────────────────────────────────────────────────────
// Lightweight Hot Mirror + Privacy Memory-Only Guard + Cross-Tab LWW Sync
// ─────────────────────────────────────────────────────────────────────────────

const EPOCH_ZERO_ISO = '1970-01-01T00:00:00.000Z';

let memoryColorLegends: StudyColorLegends = createEmptyStudyColorLegends(EPOCH_ZERO_ISO);
let colorLegendsMemoryOnly = false;

export interface StudyColorLegendsChangeDetail {
  legends: StudyColorLegends;
  source: 'user' | 'hydrate' | 'storage';
}

function dispatchColorLegendsChange(
  legends: StudyColorLegends,
  source: 'user' | 'hydrate' | 'storage',
): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<StudyColorLegendsChangeDetail>(STUDY_COLOR_LEGENDS_CHANGE_EVENT, {
        detail: { legends: cloneStudyColorLegends(legends), source },
      }),
    );
  } catch {
    // ignore non-DOM environments
  }
}

export function isColorLegendsMemoryOnly(): boolean {
  return colorLegendsMemoryOnly;
}

export function setColorLegendsMemoryOnly(enabled: boolean): void {
  if (enabled && !colorLegendsMemoryOnly) {
    memoryColorLegends = loadColorLegendsMirror();
  }
  colorLegendsMemoryOnly = enabled;
}

export function loadColorLegendsMirror(): StudyColorLegends {
  if (colorLegendsMemoryOnly || typeof window === 'undefined') {
    return cloneStudyColorLegends(memoryColorLegends);
  }
  try {
    const raw = window.localStorage.getItem(STUDY_COLOR_LEGENDS_STORAGE_KEY);
    if (!raw) {
      memoryColorLegends = createEmptyStudyColorLegends(EPOCH_ZERO_ISO);
      return cloneStudyColorLegends(memoryColorLegends);
    }
    const parsed = JSON.parse(raw) as unknown;
    const normalized = normalizeStudyColorLegends(parsed, EPOCH_ZERO_ISO);
    memoryColorLegends = normalized;
    return cloneStudyColorLegends(normalized);
  } catch {
    return cloneStudyColorLegends(memoryColorLegends);
  }
}

export interface UserSettingLike {
  key?: string;
  kind?: string;
  updatedAt?: string;
  valueJson?: string;
}

export function extractColorLegendsFromUserSettings(
  settings: readonly UserSettingLike[] | null | undefined,
): StudyColorLegends | null {
  if (!Array.isArray(settings)) return null;
  let best: StudyColorLegends | null = null;
  for (const s of settings) {
    if (!s || typeof s !== 'object') continue;
    if (
      s.kind !== STUDY_COLOR_LEGENDS_SETTING_KIND &&
      s.key !== STUDY_COLOR_LEGENDS_SETTING_KEY
    ) {
      continue;
    }
    if (typeof s.valueJson !== 'string' || !s.valueJson.trim()) continue;
    try {
      const parsed = JSON.parse(s.valueJson) as unknown;
      const candidate = normalizeStudyColorLegends(
        parsed,
        typeof s.updatedAt === 'string' && s.updatedAt ? s.updatedAt : EPOCH_ZERO_ISO,
      );
      if (!best || candidate.updatedAt >= best.updatedAt) {
        best = candidate;
      }
    } catch {
      // ignore malformed setting row
    }
  }
  return best;
}

export function hydrateColorLegendsMirror(
  input: StudyColorLegends | readonly UserSettingLike[] | null | undefined,
  options?: {
    persistToStorage?: boolean;
    source?: 'user' | 'hydrate' | 'storage';
  },
): StudyColorLegends {
  const next: StudyColorLegends = Array.isArray(input)
    ? extractColorLegendsFromUserSettings(input) ??
      createEmptyStudyColorLegends(EPOCH_ZERO_ISO)
    : input
      ? normalizeStudyColorLegends(input as StudyColorLegends)
      : createEmptyStudyColorLegends(EPOCH_ZERO_ISO);

  memoryColorLegends = cloneStudyColorLegends(next);
  const shouldPersist =
    (options?.persistToStorage ?? !colorLegendsMemoryOnly) && !colorLegendsMemoryOnly;

  if (shouldPersist && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STUDY_COLOR_LEGENDS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota / storage errors
    }
  }

  dispatchColorLegendsChange(next, options?.source ?? 'hydrate');
  return cloneStudyColorLegends(next);
}

export function saveColorLegendsMirror(
  legends: StudyColorLegends,
  options?: { persistToStorage?: boolean; source?: 'user' | 'hydrate' },
): StudyColorLegends {
  return hydrateColorLegendsMirror(legends, {
    persistToStorage: options?.persistToStorage,
    source: options?.source ?? 'user',
  });
}

export function clearColorLegendsLocalStorage(): void {
  if (!colorLegendsMemoryOnly) {
    memoryColorLegends = createEmptyStudyColorLegends(EPOCH_ZERO_ISO);
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STUDY_COLOR_LEGENDS_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
  if (!colorLegendsMemoryOnly) {
    dispatchColorLegendsChange(memoryColorLegends, 'hydrate');
  }
}

/**
 * Cross-tab `storage` event Last-Write-Wins (`updatedAt`) synchronizer.
 * Strictly disabled whenever `colorLegendsMemoryOnly === true` (Local-File-Only privacy mode).
 */
export function syncColorLegendsFromStorageEvent(
  event: Pick<StorageEvent, 'key' | 'newValue'>,
): StudyColorLegends | null {
  if (colorLegendsMemoryOnly) return null;
  if (event.key !== null && event.key !== STUDY_COLOR_LEGENDS_STORAGE_KEY) {
    return null;
  }
  if (!event.newValue) {
    memoryColorLegends = createEmptyStudyColorLegends(EPOCH_ZERO_ISO);
    dispatchColorLegendsChange(memoryColorLegends, 'storage');
    return cloneStudyColorLegends(memoryColorLegends);
  }
  try {
    const parsed = JSON.parse(event.newValue) as unknown;
    const incoming = normalizeStudyColorLegends(parsed, EPOCH_ZERO_ISO);
    if (incoming.updatedAt < memoryColorLegends.updatedAt) {
      return null;
    }
    if (JSON.stringify(incoming) === JSON.stringify(memoryColorLegends)) {
      return null;
    }
    memoryColorLegends = incoming;
    dispatchColorLegendsChange(incoming, 'storage');
    return cloneStudyColorLegends(incoming);
  } catch {
    return null;
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event: StorageEvent) => {
    syncColorLegendsFromStorageEvent(event);
  });
}
