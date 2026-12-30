export type TextHighlightColor = 'yellow' | 'red' | 'green';

export interface TextHighlightRecord {
  id: string;
  courseId: string;
  moduleId?: string;
  conceptId?: string;
  text: string;
  color: TextHighlightColor;
  createdAt: string;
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
  const color = item.color;
  if (
    !id ||
    !courseId ||
    text.length < 2 ||
    (color !== 'yellow' && color !== 'red' && color !== 'green')
  ) {
    return null;
  }
  const moduleId =
    typeof item.moduleId === 'string' && item.moduleId.trim() ? item.moduleId.trim() : undefined;
  const conceptId =
    typeof item.conceptId === 'string' && item.conceptId.trim() ? item.conceptId.trim() : undefined;
  const createdAt =
    typeof item.createdAt === 'string' && item.createdAt.trim()
      ? item.createdAt.trim()
      : new Date().toISOString();
  return {
    id,
    courseId,
    ...(moduleId ? { moduleId } : {}),
    ...(conceptId ? { conceptId } : {}),
    text,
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
    try {
      window.dispatchEvent(
        new CustomEvent(TEXT_HIGHLIGHTS_CHANGE_EVENT, {
          detail: { source: 'hydrate' },
        }),
      );
    } catch {
      // ignore non-DOM environments
    }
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
  yellow: {
    labelZh: '黄色高亮',
    labelEn: 'Yellow highlight',
    dotClass: 'bg-amber-400 dark:bg-amber-300',
    markClass:
      'sk-user-highlight rounded-[3px] px-0.5 bg-amber-200/75 text-inherit dark:bg-amber-400/28 cursor-pointer transition-colors hover:bg-amber-300/80 dark:hover:bg-amber-400/40',
  },
  red: {
    labelZh: '红色重点高亮',
    labelEn: 'Red highlight',
    dotClass: 'bg-rose-400 dark:bg-rose-400',
    markClass:
      'sk-user-highlight rounded-[3px] px-0.5 bg-rose-200/75 text-inherit dark:bg-rose-400/28 cursor-pointer transition-colors hover:bg-rose-300/80 dark:hover:bg-rose-400/40',
  },
  green: {
    labelZh: '绿色掌握高亮',
    labelEn: 'Green highlight',
    dotClass: 'bg-emerald-400 dark:bg-emerald-400',
    markClass:
      'sk-user-highlight rounded-[3px] px-0.5 bg-emerald-200/75 text-inherit dark:bg-emerald-400/28 cursor-pointer transition-colors hover:bg-emerald-300/80 dark:hover:bg-emerald-400/40',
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
  options?: { persistToStorage?: boolean; source?: 'user' | 'hydrate' },
): void {
  // Keep bounded (up to 400 highlights across courses) so snapshots & localStorage stay lean
  const bounded = dedupeTextHighlights(records);
  memoryTextHighlights = bounded;
  const shouldPersist = options?.persistToStorage ?? !textHighlightsMemoryOnly;
  if (typeof window !== 'undefined') {
    if (shouldPersist) {
      try {
        window.localStorage.setItem(TEXT_HIGHLIGHTS_STORAGE_KEY, JSON.stringify(bounded));
      } catch {
        // ignore storage quota errors
      }
    }
    try {
      window.dispatchEvent(
        new CustomEvent(TEXT_HIGHLIGHTS_CHANGE_EVENT, {
          detail: { source: options?.source ?? 'user' },
        }),
      );
    } catch {
      // ignore non-DOM environments
    }
  }
}

export function replaceAllTextHighlights(
  records: readonly TextHighlightRecord[],
  options?: { persistToStorage?: boolean; source?: 'user' | 'hydrate' },
): TextHighlightRecord[] {
  writeAllTextHighlights(records, {
    persistToStorage: options?.persistToStorage,
    source: options?.source ?? 'hydrate',
  });
  return memoryTextHighlights.slice();
}

export function addTextHighlight(input: {
  courseId: string;
  moduleId?: string;
  conceptId?: string;
  text: string;
  color: TextHighlightColor;
}): TextHighlightRecord | null {
  const cleanText = input.text.replace(/\s+/g, ' ').trim().slice(0, 400);
  if (cleanText.length < 2) return null;

  const existing = loadAllTextHighlights();
  const duplicateIdx = existing.findIndex(
    (item) =>
      item.courseId === input.courseId &&
      (item.moduleId ?? '') === (input.moduleId ?? '') &&
      (item.conceptId ?? '') === (input.conceptId ?? '') &&
      item.text === cleanText,
  );

  const nowIso = new Date().toISOString();
  if (duplicateIdx >= 0) {
    const updated: TextHighlightRecord = {
      ...existing[duplicateIdx],
      color: input.color,
      createdAt: nowIso,
    };
    const next = [updated, ...existing.filter((_, i) => i !== duplicateIdx)];
    writeAllTextHighlights(next);
    return updated;
  }

  const created: TextHighlightRecord = {
    id: `hl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    courseId: input.courseId,
    ...(input.moduleId ? { moduleId: input.moduleId } : {}),
    ...(input.conceptId ? { conceptId: input.conceptId } : {}),
    text: cleanText,
    color: input.color,
    createdAt: nowIso,
  };
  writeAllTextHighlights([created, ...existing]);
  return created;
}

export function removeTextHighlight(highlightId: string): void {
  const existing = loadAllTextHighlights();
  const next = existing.filter((item) => item.id !== highlightId);
  if (next.length !== existing.length) {
    writeAllTextHighlights(next);
  }
}

function unwrapMarkElement(mark: HTMLElement): void {
  const parent = mark.parentNode;
  if (!parent) return;
  while (mark.firstChild) {
    parent.insertBefore(mark.firstChild, mark);
  }
  parent.removeChild(mark);
  parent.normalize();
}

export function clearRenderedHighlights(container: HTMLElement): void {
  const marks = container.querySelectorAll<HTMLElement>('mark[data-sk-highlight-id]');
  for (const mark of Array.from(marks)) {
    unwrapMarkElement(mark);
  }
}

/**
 * Safely applies persisted highlights onto matching text nodes inside `container`
 * without breaking KaTeX, code blocks, interactive controls, or existing marks.
 */
export function applyTextHighlightsToContainer(
  container: HTMLElement,
  highlights: readonly TextHighlightRecord[],
  isEn = false,
): number {
  clearRenderedHighlights(container);
  if (highlights.length === 0) return 0;

  let appliedCount = 0;

  for (const item of highlights) {
    const scopeEl = item.conceptId
      ? container.querySelector<HTMLElement>(
          `[data-concept-id="${CSS.escape(item.conceptId)}"]`,
        ) ?? container
      : container;

    const target = item.text.trim();
    if (target.length < 2) continue;

    const walker = document.createTreeWalker(scopeEl, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (
          parent.closest(
            'script, style, code, pre, .katex, button, input, textarea, select, mark[data-sk-highlight-id], .no-print',
          )
        ) {
          return NodeFilter.FILTER_REJECT;
        }
        return node.nodeValue && node.nodeValue.trim().length > 0
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      },
    });

    let matched = false;
    let current = walker.nextNode() as Text | null;
    while (current) {
      const value = current.nodeValue ?? '';
      const idx = value.indexOf(target);
      if (idx !== -1) {
        try {
          const range = document.createRange();
          range.setStart(current, idx);
          range.setEnd(current, idx + target.length);
          const mark = document.createElement('mark');
          mark.setAttribute('data-sk-highlight-id', item.id);
          mark.setAttribute('data-sk-highlight-color', item.color);
          mark.className = HIGHLIGHT_COLOR_STYLES[item.color].markClass;
          mark.title = isEn
            ? 'Alt+Click (or double-click) to remove highlight'
            : '按住 Alt 点击（或双击）移除高亮';
          range.surroundContents(mark);
          matched = true;
          appliedCount++;
        } catch {
          // Skip ranges that cross element boundaries
        }
        break;
      }
      current = walker.nextNode() as Text | null;
    }

    // Fallback: attempt prefix match on first 48 chars when selection spanned inline tags
    if (!matched && target.length > 24) {
      const shortProbe = target.slice(0, 48).trim();
      const walker2 = document.createTreeWalker(scopeEl, NodeFilter.SHOW_TEXT);
      let node2 = walker2.nextNode() as Text | null;
      while (node2) {
        const parent = node2.parentElement;
        if (
          parent &&
          !parent.closest(
            'script, style, code, pre, .katex, button, input, textarea, select, mark[data-sk-highlight-id], .no-print',
          )
        ) {
          const val = node2.nodeValue ?? '';
          const idx = val.indexOf(shortProbe);
          if (idx !== -1) {
            try {
              const range = document.createRange();
              range.setStart(node2, idx);
              range.setEnd(node2, idx + shortProbe.length);
              const mark = document.createElement('mark');
              mark.setAttribute('data-sk-highlight-id', item.id);
              mark.setAttribute('data-sk-highlight-color', item.color);
              mark.className = HIGHLIGHT_COLOR_STYLES[item.color].markClass;
              mark.title = isEn
                ? 'Alt+Click (or double-click) to remove highlight'
                : '按住 Alt 点击（或双击）移除高亮';
              range.surroundContents(mark);
              appliedCount++;
            } catch {
              // ignore
            }
            break;
          }
        }
        node2 = walker2.nextNode() as Text | null;
      }
    }
  }

  return appliedCount;
}
