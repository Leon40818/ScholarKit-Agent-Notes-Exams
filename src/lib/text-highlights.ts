import {
  STUDY_COLORS,
  normalizeStudyColor,
  type StudyColor,
} from './annotation-colors';

export type TextHighlightColor = StudyColor;

export const TEXT_HIGHLIGHT_COLORS: readonly TextHighlightColor[] = STUDY_COLORS;

export interface TextHighlightRecord {
  id: string;
  courseId: string;
  moduleId?: string;
  conceptId?: string;
  lang?: 'en' | 'zh';
  text: string;
  prefixContext?: string;
  suffixContext?: string;
  color: TextHighlightColor;
  createdAt: string;
}

export interface TextHighlightsChangeEventDetail {
  source: 'user' | 'hydrate';
  courseId?: string;
  conceptId?: string;
}

export const TEXT_HIGHLIGHTS_STORAGE_KEY = 'scholarkit:highlights:v1';
export const TEXT_HIGHLIGHTS_CHANGE_EVENT = 'scholarkit:highlights-changed';

let memoryTextHighlights: TextHighlightRecord[] = [];
let textHighlightsMemoryOnly = false;

export function normalizeTextHighlightRecord(raw: unknown): TextHighlightRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === 'string' ? item.id.trim() : '';
  const courseId = typeof item.courseId === 'string' ? item.courseId.trim() : '';
  const text =
    typeof item.text === 'string' ? item.text.replace(/\s+/g, ' ').trim().slice(0, 400) : '';
  const color = normalizeStudyColor(item.color);
  if (!id || !courseId || text.length < 2 || !color) {
    return null;
  }
  const moduleId =
    typeof item.moduleId === 'string' && item.moduleId.trim() ? item.moduleId.trim() : undefined;
  const conceptId =
    typeof item.conceptId === 'string' && item.conceptId.trim() ? item.conceptId.trim() : undefined;
  const lang = item.lang === 'en' || item.lang === 'zh' ? item.lang : undefined;
  const prefixContext =
    typeof item.prefixContext === 'string' && item.prefixContext.length > 0
      ? item.prefixContext.slice(-40)
      : undefined;
  const suffixContext =
    typeof item.suffixContext === 'string' && item.suffixContext.length > 0
      ? item.suffixContext.slice(0, 40)
      : undefined;
  const createdAt =
    typeof item.createdAt === 'string' && item.createdAt.trim()
      ? item.createdAt.trim()
      : new Date().toISOString();
  return {
    id,
    courseId,
    ...(moduleId ? { moduleId } : {}),
    ...(conceptId ? { conceptId } : {}),
    ...(lang ? { lang } : {}),
    text,
    ...(prefixContext !== undefined ? { prefixContext } : {}),
    ...(suffixContext !== undefined ? { suffixContext } : {}),
    color,
    createdAt,
  };
}

function dedupeTextHighlights(records: readonly unknown[]): TextHighlightRecord[] {
  const seen = new Set<string>();
  const out: TextHighlightRecord[] = [];
  for (const raw of records) {
    const rec = normalizeTextHighlightRecord(raw);
    if (!rec || seen.has(rec.id)) continue;
    seen.add(rec.id);
    out.push(rec);
    if (out.length >= 400) break;
  }
  return out;
}

export function setTextHighlightsMemoryOnly(enabled: boolean): void {
  if (enabled && !textHighlightsMemoryOnly) {
    // Latch current storage records into memory before browser storage is cleared
    memoryTextHighlights = loadAllTextHighlights();
  }
  textHighlightsMemoryOnly = enabled;
}

export function hasStoredTextHighlightsMirror(): boolean {
  if (textHighlightsMemoryOnly) return true;
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(TEXT_HIGHLIGHTS_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

function dispatchTextHighlightsChanged(detail: TextHighlightsChangeEventDetail): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<TextHighlightsChangeEventDetail>(TEXT_HIGHLIGHTS_CHANGE_EVENT, {
        detail: {
          source: detail.source,
          ...(detail.courseId !== undefined ? { courseId: detail.courseId } : {}),
          ...(detail.conceptId !== undefined ? { conceptId: detail.conceptId } : {}),
        },
      }),
    );
  } catch {
    // ignore non-DOM environments
  }
}

export function clearTextHighlightsLocalStorage(): void {
  if (!textHighlightsMemoryOnly) {
    memoryTextHighlights = [];
  }
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(TEXT_HIGHLIGHTS_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  if (!textHighlightsMemoryOnly) {
    dispatchTextHighlightsChanged({ source: 'hydrate' });
  }
}

export const HIGHLIGHT_COLOR_STYLES: Record<
  TextHighlightColor,
  {
    labelZh: string;
    labelEn: string;
    dotClass: string;
    markClass: string;
  }
> = {
  red: {
    labelZh: '红色高亮',
    labelEn: 'Red Highlight',
    dotClass: 'bg-rose-400 dark:bg-rose-400',
    markClass:
      'sk-user-highlight sk-hl-red rounded-[3px] px-0.5 text-inherit cursor-pointer transition-colors',
  },
  yellow: {
    labelZh: '黄色高亮',
    labelEn: 'Yellow Highlight',
    dotClass: 'bg-amber-400 dark:bg-amber-300',
    markClass:
      'sk-user-highlight sk-hl-yellow rounded-[3px] px-0.5 text-inherit cursor-pointer transition-colors',
  },
  green: {
    labelZh: '绿色高亮',
    labelEn: 'Green Highlight',
    dotClass: 'bg-emerald-400 dark:bg-emerald-400',
    markClass:
      'sk-user-highlight sk-hl-green rounded-[3px] px-0.5 text-inherit cursor-pointer transition-colors',
  },
  blue: {
    labelZh: '蓝色高亮',
    labelEn: 'Blue Highlight',
    dotClass: 'bg-blue-400 dark:bg-blue-400',
    markClass:
      'sk-user-highlight sk-hl-blue rounded-[3px] px-0.5 text-inherit cursor-pointer transition-colors',
  },
  purple: {
    labelZh: '紫色高亮',
    labelEn: 'Purple Highlight',
    dotClass: 'bg-violet-400 dark:bg-violet-400',
    markClass:
      'sk-user-highlight sk-hl-purple rounded-[3px] px-0.5 text-inherit cursor-pointer transition-colors',
  },
};

export function loadAllTextHighlights(): TextHighlightRecord[] {
  if (textHighlightsMemoryOnly || typeof window === 'undefined') {
    return memoryTextHighlights.slice();
  }
  try {
    const raw = window.localStorage.getItem(TEXT_HIGHLIGHTS_STORAGE_KEY);
    if (!raw) {
      memoryTextHighlights = [];
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      memoryTextHighlights = [];
      return [];
    }
    const normalized = dedupeTextHighlights(parsed);
    memoryTextHighlights = normalized;
    return normalized.slice();
  } catch {
    return memoryTextHighlights.slice();
  }
}

export function loadCourseTextHighlights(
  courseId: string,
  moduleId?: string,
): TextHighlightRecord[] {
  return loadAllTextHighlights().filter(
    (item) =>
      item.courseId === courseId &&
      (!moduleId || !item.moduleId || item.moduleId === moduleId),
  );
}

function writeAllTextHighlights(
  records: readonly TextHighlightRecord[],
  options?: {
    persistToStorage?: boolean;
    source?: 'user' | 'hydrate';
    courseId?: string;
    conceptId?: string;
  },
): void {
  // Keep bounded (up to 400 highlights across courses) so snapshots & localStorage stay lean
  const bounded = dedupeTextHighlights(records);
  memoryTextHighlights = bounded;
  const shouldPersist =
    (options?.persistToStorage ?? !textHighlightsMemoryOnly) && !textHighlightsMemoryOnly;
  if (typeof window !== 'undefined') {
    if (shouldPersist) {
      try {
        window.localStorage.setItem(TEXT_HIGHLIGHTS_STORAGE_KEY, JSON.stringify(bounded));
      } catch {
        // ignore storage quota errors
      }
    }
    dispatchTextHighlightsChanged({
      source: options?.source ?? 'user',
      courseId: options?.courseId,
      conceptId: options?.conceptId,
    });
  }
}

export function replaceAllTextHighlights(
  records: readonly TextHighlightRecord[],
  options?: {
    persistToStorage?: boolean;
    source?: 'user' | 'hydrate';
    courseId?: string;
    conceptId?: string;
  },
): TextHighlightRecord[] {
  writeAllTextHighlights(records, {
    persistToStorage: options?.persistToStorage,
    source: options?.source ?? 'hydrate',
    courseId: options?.courseId,
    conceptId: options?.conceptId,
  });
  return memoryTextHighlights.slice();
}

export function addTextHighlight(input: {
  courseId: string;
  moduleId?: string;
  conceptId?: string;
  lang?: 'en' | 'zh';
  text: string;
  prefixContext?: string;
  suffixContext?: string;
  color: TextHighlightColor;
}): TextHighlightRecord | null {
  const cleanText = input.text.replace(/\s+/g, ' ').trim().slice(0, 400);
  const normalizedColor = normalizeStudyColor(input.color);
  if (cleanText.length < 2 || !normalizedColor) return null;

  const existing = loadAllTextHighlights();
  const duplicateIdx = existing.findIndex(
    (item) =>
      item.courseId === input.courseId &&
      (item.moduleId ?? '') === (input.moduleId ?? '') &&
      (item.conceptId ?? '') === (input.conceptId ?? '') &&
      (item.lang ?? '') === (input.lang ?? '') &&
      item.text === cleanText,
  );

  const nowIso = new Date().toISOString();
  const cleanPrefix =
    typeof input.prefixContext === 'string' && input.prefixContext.length > 0
      ? input.prefixContext.slice(-40)
      : undefined;
  const cleanSuffix =
    typeof input.suffixContext === 'string' && input.suffixContext.length > 0
      ? input.suffixContext.slice(0, 40)
      : undefined;

  if (duplicateIdx >= 0) {
    const prev = existing[duplicateIdx];
    const updated: TextHighlightRecord = {
      ...prev,
      ...(input.lang ? { lang: input.lang } : {}),
      ...(cleanPrefix !== undefined ? { prefixContext: cleanPrefix } : {}),
      ...(cleanSuffix !== undefined ? { suffixContext: cleanSuffix } : {}),
      color: normalizedColor,
      createdAt: nowIso,
    };
    const next = [updated, ...existing.filter((_, i) => i !== duplicateIdx)];
    writeAllTextHighlights(next, {
      source: 'user',
      courseId: updated.courseId,
      conceptId: updated.conceptId,
    });
    return updated;
  }

  const created: TextHighlightRecord = {
    id: `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    courseId: input.courseId,
    ...(input.moduleId ? { moduleId: input.moduleId } : {}),
    ...(input.conceptId ? { conceptId: input.conceptId } : {}),
    ...(input.lang ? { lang: input.lang } : {}),
    text: cleanText,
    ...(cleanPrefix !== undefined ? { prefixContext: cleanPrefix } : {}),
    ...(cleanSuffix !== undefined ? { suffixContext: cleanSuffix } : {}),
    color: normalizedColor,
    createdAt: nowIso,
  };
  writeAllTextHighlights([created, ...existing], {
    source: 'user',
    courseId: created.courseId,
    conceptId: created.conceptId,
  });
  return created;
}

export function updateTextHighlightColor(
  highlightId: string,
  color: TextHighlightColor,
): TextHighlightRecord | null {
  const normalizedColor = normalizeStudyColor(color);
  if (!highlightId || !normalizedColor) return null;
  const existing = loadAllTextHighlights();
  const idx = existing.findIndex((item) => item.id === highlightId);
  if (idx < 0) return null;
  const updated: TextHighlightRecord = {
    ...existing[idx],
    color: normalizedColor,
    createdAt: new Date().toISOString(),
  };
  const next = existing.map((item, i) => (i === idx ? updated : item));
  writeAllTextHighlights(next, {
    source: 'user',
    courseId: updated.courseId,
    conceptId: updated.conceptId,
  });
  return updated;
}

export function removeTextHighlight(highlightId: string): void {
  const existing = loadAllTextHighlights();
  const target = existing.find((item) => item.id === highlightId);
  if (!target) return;
  const next = existing.filter((item) => item.id !== highlightId);
  writeAllTextHighlights(next, {
    source: 'user',
    courseId: target.courseId,
    conceptId: target.conceptId,
  });
}
