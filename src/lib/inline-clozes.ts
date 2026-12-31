import {
  normalizeStudyColor,
  type StudyColor,
  type UserSettingLike,
} from './annotation-colors';

export const CUSTOM_INLINE_CLOZES_SETTING_KIND = 'custom_inline_clozes';
export const CUSTOM_INLINE_CLOZES_SETTING_KEY = 'custom_inline_clozes_v1';
export const CUSTOM_INLINE_CLOZES_STORAGE_KEY = 'scholarkit:inline-clozes:v1';

export const SUPPRESSED_SYSTEM_CLOZES_SETTING_KIND = 'suppressed_system_clozes';
export const SUPPRESSED_SYSTEM_CLOZES_SETTING_KEY = 'suppressed_system_clozes_v1';
export const SUPPRESSED_SYSTEM_CLOZES_STORAGE_KEY = 'scholarkit:suppressed-clozes:v1';

export const INLINE_CLOZES_CHANGE_EVENT = 'scholarkit:inline-clozes-changed';

export const USER_CLOZE_ID_RE = /^ucloze-[a-z0-9_-]{4,48}$/i;

export interface CustomInlineClozeRecord {
  id: string; // `ucloze-${Date.now().toString(36)}-${rand}`
  courseId: string;
  moduleId?: string;
  conceptId: string;
  /** 所在语言栏（遵循不猜译铁律：仅在对应语言栏渲染） */
  lang: 'en' | 'zh';
  /** 正文中被挖空的精确片段 */
  text: string;
  prefixContext?: string;
  suffixContext?: string;
  /** 遮蔽态胶囊提示文字，如 "核心机制" -> [核心机制] */
  hint?: string;
  /** 若由用户高亮转化而来，作为不可变值快照保留原高亮颜色（即使后续删除底层高亮，仍保留颜色视觉指纹！） */
  preservedHighlightColor?: StudyColor;
  preservedHighlightId?: string;
  /** 单向外键：关联的个人 FSRS 闪卡 ID（可选） */
  linkedCardId?: string;
  createdAt: string;
}

export interface SuppressedSystemClozeRecord {
  /** 唯一键 `${courseId}::${clozeId}`（编译产物 data-cloze-id 含 -en/-zh 后缀，双语零碰撞） */
  key: string;
  courseId: string;
  conceptId: string;
  /** 对应编译 HTML 中的 `data-cloze-id` */
  clozeId: string;
  /** 若对应系统 FSRS 闪卡（`${courseId}:cloze:${clozeId}`）存在且被联动暂停，记录卡 ID 以便恢复时一并解除暂停 */
  suspendedCardId?: string;
  suppressedAt: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Frozen Cross-Wave Shared Types for SelectionAskBar, ClozeStudioModal & StudyContext
// ─────────────────────────────────────────────────────────────────────────────

export interface DetectedSelectionHighlight {
  highlightId: string;
  color: StudyColor;
  text: string;
  /** 相对于 selectedText 的精确起止字符偏移 */
  start: number;
  end: number;
}

export interface DetectedSystemCloze {
  clozeId: string;
  text: string;
  hint?: string;
  start: number;
  end: number;
}

export interface ClozeStudioSeed {
  mode: 'create' | 'edit';
  courseId: string;
  moduleId?: string;
  conceptId?: string;
  lang?: 'en' | 'zh';
  sourceLabel?: string;
  /** 新建时的原文选区及上下文 */
  selectedText?: string;
  prefixContext?: string;
  suffixContext?: string;
  /** 自动扫描出的选区内全部用户高亮（按偏移排序，已去重） */
  detectedHighlights?: DetectedSelectionHighlight[];
  /** 自动扫描出的选区内已有系统挖空 */
  detectedSystemClozes?: DetectedSystemCloze[];
  /** 编辑已有个人卡时传入的 cardId */
  editingCardId?: string;
}

export interface InlineClozesChangeEventDetail {
  courseId?: string;
  conceptId?: string;
  source?: 'user' | 'hydrate' | 'storage';
}

export function isValidUserClozeId(raw: unknown): raw is string {
  return typeof raw === 'string' && USER_CLOZE_ID_RE.test(raw);
}

export function createCustomInlineClozeId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `ucloze-${ts}-${rand}`;
}

export function buildSuppressedSystemClozeKey(courseId: string, clozeId: string): string {
  return `${courseId.trim()}::${clozeId.trim()}`;
}

function normalizeInlineClozeText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 600);
}

export function normalizeCustomInlineClozeRecord(raw: unknown): CustomInlineClozeRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawId = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!USER_CLOZE_ID_RE.test(rawId)) return null;
  const courseId = typeof obj.courseId === 'string' ? obj.courseId.trim() : '';
  const conceptId = typeof obj.conceptId === 'string' ? obj.conceptId.trim() : '';
  const lang = obj.lang === 'en' || obj.lang === 'zh' ? obj.lang : null;
  const text = normalizeInlineClozeText(obj.text);
  if (!courseId || !conceptId || !lang || text.length === 0) return null;

  const moduleId =
    typeof obj.moduleId === 'string' && obj.moduleId.trim()
      ? obj.moduleId.trim()
      : undefined;
  const prefixContext =
    typeof obj.prefixContext === 'string' && obj.prefixContext.length > 0
      ? obj.prefixContext.slice(-40)
      : undefined;
  const suffixContext =
    typeof obj.suffixContext === 'string' && obj.suffixContext.length > 0
      ? obj.suffixContext.slice(0, 40)
      : undefined;
  const hint =
    typeof obj.hint === 'string' && obj.hint.trim()
      ? obj.hint.replace(/\s+/g, ' ').trim().slice(0, 80)
      : undefined;
  const preservedHighlightColor =
    normalizeStudyColor(obj.preservedHighlightColor) ?? undefined;
  const preservedHighlightId =
    typeof obj.preservedHighlightId === 'string' && obj.preservedHighlightId.trim()
      ? obj.preservedHighlightId.trim().slice(0, 120)
      : undefined;
  const linkedCardId =
    typeof obj.linkedCardId === 'string' && obj.linkedCardId.trim()
      ? obj.linkedCardId.trim().slice(0, 160)
      : undefined;
  const createdAt =
    typeof obj.createdAt === 'string' && obj.createdAt.trim()
      ? obj.createdAt.trim()
      : new Date().toISOString();

  return {
    id: rawId,
    courseId,
    ...(moduleId ? { moduleId } : {}),
    conceptId,
    lang,
    text,
    ...(prefixContext !== undefined ? { prefixContext } : {}),
    ...(suffixContext !== undefined ? { suffixContext } : {}),
    ...(hint ? { hint } : {}),
    ...(preservedHighlightColor ? { preservedHighlightColor } : {}),
    ...(preservedHighlightId ? { preservedHighlightId } : {}),
    ...(linkedCardId ? { linkedCardId } : {}),
    createdAt,
  };
}

export function normalizeSuppressedSystemClozeRecord(
  raw: unknown,
): SuppressedSystemClozeRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const courseId = typeof obj.courseId === 'string' ? obj.courseId.trim() : '';
  const conceptId = typeof obj.conceptId === 'string' ? obj.conceptId.trim() : '';
  const clozeId = typeof obj.clozeId === 'string' ? obj.clozeId.trim() : '';
  if (!courseId || !conceptId || !clozeId || !/^[a-z0-9_:.-]{1,120}$/i.test(clozeId)) {
    return null;
  }
  const key = buildSuppressedSystemClozeKey(courseId, clozeId);
  const suspendedCardId =
    typeof obj.suspendedCardId === 'string' && obj.suspendedCardId.trim()
      ? obj.suspendedCardId.trim().slice(0, 160)
      : undefined;
  const suppressedAt =
    typeof obj.suppressedAt === 'string' && obj.suppressedAt.trim()
      ? obj.suppressedAt.trim()
      : new Date().toISOString();
  return {
    key,
    courseId,
    conceptId,
    clozeId,
    ...(suspendedCardId ? { suspendedCardId } : {}),
    suppressedAt,
  };
}

const MAX_CUSTOM_INLINE_CLOZES = 2_000;
const MAX_SUPPRESSED_SYSTEM_CLOZES = 4_000;

export function dedupeCustomInlineClozes(
  records: readonly unknown[],
): CustomInlineClozeRecord[] {
  const byId = new Map<string, CustomInlineClozeRecord>();
  for (const raw of records) {
    const rec = normalizeCustomInlineClozeRecord(raw);
    if (!rec) continue;
    byId.set(rec.id, rec);
    if (byId.size >= MAX_CUSTOM_INLINE_CLOZES) break;
  }
  return Array.from(byId.values());
}

export function dedupeSuppressedSystemClozes(
  records: readonly unknown[],
): SuppressedSystemClozeRecord[] {
  const byKey = new Map<string, SuppressedSystemClozeRecord>();
  for (const raw of records) {
    const rec = normalizeSuppressedSystemClozeRecord(raw);
    if (!rec) continue;
    byKey.set(rec.key, rec);
    if (byKey.size >= MAX_SUPPRESSED_SYSTEM_CLOZES) break;
  }
  return Array.from(byKey.values());
}

// ─────────────────────────────────────────────────────────────────────────────
// Single-FK (`linkedCardId`) Lookup, Cascade Delete & Edit-Mode 1-to-1 Alignment
// ─────────────────────────────────────────────────────────────────────────────

export function getInlineClozesLinkedToCard(
  records: readonly CustomInlineClozeRecord[],
  cardId: string,
): CustomInlineClozeRecord[] {
  if (!cardId) return [];
  return records.filter((rec) => rec.linkedCardId === cardId);
}

export function removeInlineClozesLinkedToCard(
  records: readonly CustomInlineClozeRecord[],
  deletedCardId: string,
): {
  nextRecords: CustomInlineClozeRecord[];
  removedRecords: CustomInlineClozeRecord[];
} {
  if (!deletedCardId) {
    return { nextRecords: records.slice(), removedRecords: [] };
  }
  const nextRecords: CustomInlineClozeRecord[] = [];
  const removedRecords: CustomInlineClozeRecord[] = [];
  for (const rec of records) {
    if (rec.linkedCardId === deletedCardId) {
      removedRecords.push(rec);
    } else {
      nextRecords.push(rec);
    }
  }
  return { nextRecords, removedRecords };
}

export interface DesiredInlineClozeDescriptor {
  text: string;
  hint?: string;
  /** `StudyColor` sets/updates color; `null` explicitly clears color; `undefined` preserves existing color on match. */
  preservedHighlightColor?: StudyColor | null;
  preservedHighlightId?: string;
  prefixContext?: string;
  suffixContext?: string;
}

/**
 * Linear O(n) non-backtracking parser extracting `{{...}}` cloze descriptors from flashcard Markdown:
 * - `{{@red|text::hint}}` / `{{@red|text}}` (unambiguous colored cloze syntax)
 * - `{{text::hint}}` / `{{text}}` (standard cloze syntax)
 * Skips fenced code blocks, inline backtick spans, and unclosed `{{` markers safely.
 */
export function extractClozeDescriptorsFromMarkdown(
  markdown: string,
): DesiredInlineClozeDescriptor[] {
  if (typeof markdown !== 'string' || !markdown) return [];
  const out: DesiredInlineClozeDescriptor[] = [];
  const n = markdown.length;
  let i = 0;

  while (i < n) {
    // Skip fenced code blocks ```...```
    if (
      markdown.charCodeAt(i) === 96 /* ` */ &&
      markdown.charCodeAt(i + 1) === 96 &&
      markdown.charCodeAt(i + 2) === 96
    ) {
      const closeFence = markdown.indexOf('```', i + 3);
      if (closeFence === -1) break;
      i = closeFence + 3;
      continue;
    }
    // Skip inline code `...`
    if (markdown.charCodeAt(i) === 96 /* ` */) {
      const closeTick = markdown.indexOf('`', i + 1);
      if (closeTick === -1) break;
      i = closeTick + 1;
      continue;
    }
    if (markdown.charCodeAt(i) === 123 /* { */ && markdown.charCodeAt(i + 1) === 123) {
      // Find matching `}}` on the same paragraph without crossing another unescaped `{{` or newline block break
      const closeIdx = markdown.indexOf('}}', i + 2);
      if (closeIdx === -1) break;
      const body = markdown.slice(i + 2, closeIdx);
      if (body.includes('\n\n')) {
        i += 2;
        continue;
      }
      let rest = body.trim();
      let color: StudyColor | null = null;
      if (rest.startsWith('@')) {
        const pipeIdx = rest.indexOf('|');
        if (pipeIdx > 1) {
          const candidateColor = normalizeStudyColor(rest.slice(1, pipeIdx));
          if (candidateColor) {
            color = candidateColor;
            rest = rest.slice(pipeIdx + 1).trim();
          }
        }
      }
      const sepIdx = rest.indexOf('::');
      const rawText = sepIdx >= 0 ? rest.slice(0, sepIdx) : rest;
      const rawHint = sepIdx >= 0 ? rest.slice(sepIdx + 2) : '';
      const cleanText = normalizeInlineClozeText(rawText);
      const cleanHint = rawHint.replace(/\s+/g, ' ').trim().slice(0, 80);
      if (cleanText.length > 0) {
        out.push({
          text: cleanText,
          ...(cleanHint ? { hint: cleanHint } : {}),
          preservedHighlightColor: color,
        });
      }
      i = closeIdx + 2;
      continue;
    }
    i++;
  }
  return out;
}

export interface ReconcileLinkedInlineClozesParams {
  existingRecords: readonly CustomInlineClozeRecord[];
  linkedCardId: string;
  courseId: string;
  moduleId?: string;
  conceptId: string;
  lang: 'en' | 'zh';
  syncToBody: boolean;
  /** Either pass pre-parsed `desiredClozes` or pass `nextFrontMarkdown` to parse automatically. */
  desiredClozes?: readonly DesiredInlineClozeDescriptor[];
  nextFrontMarkdown?: string;
  nowIso?: string;
}

export interface ReconcileLinkedInlineClozesResult {
  nextRecords: CustomInlineClozeRecord[];
  added: CustomInlineClozeRecord[];
  updated: CustomInlineClozeRecord[];
  removed: CustomInlineClozeRecord[];
}

/**
 * Atomic 1-to-1 greedy alignment for re-editing a custom flashcard (`specs/04` §2.1):
 * - When `syncToBody === false`, removes all `CustomInlineClozeRecord` rows for `linkedCardId`.
 * - When `syncToBody === true`, greedily aligns desired `{{...}}` items 1-to-1 against existing
 *   linked records by normalized `text` (updating `hint` / `preservedHighlightColor` in place),
 *   deletes excess orphan records, and creates new records for newly added clozes.
 */
export function reconcileCardLinkedInlineClozes(
  params: ReconcileLinkedInlineClozesParams,
): ReconcileLinkedInlineClozesResult {
  const {
    existingRecords,
    linkedCardId,
    courseId,
    moduleId,
    conceptId,
    lang,
    syncToBody,
  } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();

  const unrelated: CustomInlineClozeRecord[] = [];
  const owned: CustomInlineClozeRecord[] = [];
  for (const rec of existingRecords) {
    if (rec.linkedCardId === linkedCardId) {
      owned.push(rec);
    } else {
      unrelated.push(rec);
    }
  }

  if (!syncToBody || !conceptId.trim() || !courseId.trim()) {
    return {
      nextRecords: unrelated,
      added: [],
      updated: [],
      removed: owned,
    };
  }

  const desiredList: readonly DesiredInlineClozeDescriptor[] =
    params.desiredClozes ??
    extractClozeDescriptorsFromMarkdown(params.nextFrontMarkdown ?? '');

  const usedOwnedIndices = new Set<number>();
  const aligned: CustomInlineClozeRecord[] = [];
  const added: CustomInlineClozeRecord[] = [];
  const updated: CustomInlineClozeRecord[] = [];

  for (const desired of desiredList) {
    const cleanText = normalizeInlineClozeText(desired.text);
    if (!cleanText) continue;

    let matchedIdx = -1;
    for (let idx = 0; idx < owned.length; idx++) {
      if (usedOwnedIndices.has(idx)) continue;
      if (normalizeInlineClozeText(owned[idx].text) === cleanText) {
        matchedIdx = idx;
        break;
      }
    }

    const nextHint =
      typeof desired.hint === 'string' && desired.hint.trim()
        ? desired.hint.replace(/\s+/g, ' ').trim().slice(0, 80)
        : undefined;

    if (matchedIdx >= 0) {
      usedOwnedIndices.add(matchedIdx);
      const prev = owned[matchedIdx];
      const nextColor: StudyColor | undefined =
        desired.preservedHighlightColor === null
          ? undefined
          : desired.preservedHighlightColor !== undefined
            ? desired.preservedHighlightColor
            : prev.preservedHighlightColor;

      const nextRec: CustomInlineClozeRecord = {
        id: prev.id,
        courseId: courseId.trim(),
        ...(moduleId ?? prev.moduleId ? { moduleId: moduleId ?? prev.moduleId } : {}),
        conceptId: conceptId.trim(),
        lang,
        text: cleanText,
        ...(desired.prefixContext ?? prev.prefixContext
          ? { prefixContext: (desired.prefixContext ?? prev.prefixContext)!.slice(-40) }
          : {}),
        ...(desired.suffixContext ?? prev.suffixContext
          ? { suffixContext: (desired.suffixContext ?? prev.suffixContext)!.slice(0, 40) }
          : {}),
        ...(nextHint ? { hint: nextHint } : {}),
        ...(nextColor ? { preservedHighlightColor: nextColor } : {}),
        ...(desired.preservedHighlightId ?? prev.preservedHighlightId
          ? { preservedHighlightId: desired.preservedHighlightId ?? prev.preservedHighlightId }
          : {}),
        linkedCardId,
        createdAt: prev.createdAt,
      };
      aligned.push(nextRec);
      updated.push(nextRec);
    } else {
      const created: CustomInlineClozeRecord = {
        id: createCustomInlineClozeId(),
        courseId: courseId.trim(),
        ...(moduleId ? { moduleId: moduleId.trim() } : {}),
        conceptId: conceptId.trim(),
        lang,
        text: cleanText,
        ...(desired.prefixContext ? { prefixContext: desired.prefixContext.slice(-40) } : {}),
        ...(desired.suffixContext ? { suffixContext: desired.suffixContext.slice(0, 40) } : {}),
        ...(nextHint ? { hint: nextHint } : {}),
        ...(desired.preservedHighlightColor
          ? { preservedHighlightColor: desired.preservedHighlightColor }
          : {}),
        ...(desired.preservedHighlightId
          ? { preservedHighlightId: desired.preservedHighlightId }
          : {}),
        linkedCardId,
        createdAt: nowIso,
      };
      aligned.push(created);
      added.push(created);
    }
  }

  const removed: CustomInlineClozeRecord[] = [];
  for (let idx = 0; idx < owned.length; idx++) {
    if (!usedOwnedIndices.has(idx)) {
      removed.push(owned[idx]);
    }
  }

  return {
    nextRecords: dedupeCustomInlineClozes([...unrelated, ...aligned]),
    added,
    updated,
    removed,
  };
}

/**
 * Deterministic overlap resolver for inline custom cloze spans (`specs/04` §3.1):
 * Longest span wins; ties break by newest `createdAt` (then lexicographical `id`).
 */
export function selectNonOverlappingInlineClozeSpans<
  T extends { id: string; start: number; end: number; createdAt: string },
>(spans: readonly T[]): T[] {
  const valid = spans.filter((s) => s.end > s.start && s.start >= 0);
  if (valid.length <= 1) return valid.slice();
  const sorted = [...valid].sort((a, b) => {
    const lenDiff = b.end - b.start - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    const tsDiff = b.createdAt.localeCompare(a.createdAt);
    if (tsDiff !== 0) return tsDiff;
    return a.id.localeCompare(b.id);
  });
  const chosen: T[] = [];
  for (const cand of sorted) {
    const overlaps = chosen.some((c) => cand.start < c.end && cand.end > c.start);
    if (!overlaps) {
      chosen.push(cand);
    }
  }
  return chosen.sort((a, b) => a.start - b.start);
}

// ─────────────────────────────────────────────────────────────────────────────
// UserSettingRecord Serialization, Scoped Filtering & Scoped Merge Helpers
// ─────────────────────────────────────────────────────────────────────────────

export function extractCustomInlineClozesFromUserSettings(
  settings: readonly UserSettingLike[] | null | undefined,
): CustomInlineClozeRecord[] {
  if (!Array.isArray(settings)) return [];
  const rawItems: unknown[] = [];
  for (const s of settings) {
    if (!s || typeof s !== 'object') continue;
    if (
      s.kind !== CUSTOM_INLINE_CLOZES_SETTING_KIND &&
      s.key !== CUSTOM_INLINE_CLOZES_SETTING_KEY
    ) {
      continue;
    }
    if (typeof s.valueJson !== 'string' || !s.valueJson.trim()) continue;
    try {
      const parsed = JSON.parse(s.valueJson) as unknown;
      if (Array.isArray(parsed)) {
        rawItems.push(...parsed);
      } else if (parsed && typeof parsed === 'object') {
        const maybeList = (parsed as { records?: unknown }).records;
        if (Array.isArray(maybeList)) rawItems.push(...maybeList);
        else rawItems.push(parsed);
      }
    } catch {
      // ignore malformed setting
    }
  }
  return dedupeCustomInlineClozes(rawItems);
}

export function extractSuppressedSystemClozesFromUserSettings(
  settings: readonly UserSettingLike[] | null | undefined,
): SuppressedSystemClozeRecord[] {
  if (!Array.isArray(settings)) return [];
  const rawItems: unknown[] = [];
  for (const s of settings) {
    if (!s || typeof s !== 'object') continue;
    if (
      s.kind !== SUPPRESSED_SYSTEM_CLOZES_SETTING_KIND &&
      s.key !== SUPPRESSED_SYSTEM_CLOZES_SETTING_KEY
    ) {
      continue;
    }
    if (typeof s.valueJson !== 'string' || !s.valueJson.trim()) continue;
    try {
      const parsed = JSON.parse(s.valueJson) as unknown;
      if (Array.isArray(parsed)) {
        rawItems.push(...parsed);
      } else if (parsed && typeof parsed === 'object') {
        const maybeList = (parsed as { records?: unknown }).records;
        if (Array.isArray(maybeList)) rawItems.push(...maybeList);
        else rawItems.push(parsed);
      }
    } catch {
      // ignore malformed setting
    }
  }
  return dedupeSuppressedSystemClozes(rawItems);
}

export function filterInlineClozeSettingValueByScope(
  kind: string,
  valueJson: string,
  courseId?: string,
  conceptSet?: ReadonlySet<string> | null,
): string {
  if (!courseId && !conceptSet) return valueJson;
  if (kind === CUSTOM_INLINE_CLOZES_SETTING_KIND) {
    const list = extractCustomInlineClozesFromUserSettings([{ kind, valueJson }]);
    const filtered = list.filter(
      (r) =>
        (!courseId || r.courseId === courseId) &&
        (!conceptSet || conceptSet.has(r.conceptId)),
    );
    return JSON.stringify(filtered);
  }
  if (kind === SUPPRESSED_SYSTEM_CLOZES_SETTING_KIND) {
    const list = extractSuppressedSystemClozesFromUserSettings([{ kind, valueJson }]);
    const filtered = list.filter(
      (r) =>
        (!courseId || r.courseId === courseId) &&
        (!conceptSet || conceptSet.has(r.conceptId)),
    );
    return JSON.stringify(filtered);
  }
  return valueJson;
}

export function mergeScopedInlineClozeSettings<
  TSetting extends {
    key: string;
    scope: string;
    kind: string;
    updatedAt: string;
    valueJson: string;
  },
>(
  localSettings: readonly TSetting[],
  incomingSettings: readonly TSetting[],
  options?: {
    scopedCourseId?: string;
    conceptIdsFilter?: readonly string[];
    nowIso?: string;
  },
): {
  customClozeSetting: TSetting | null;
  suppressedClozeSetting: TSetting | null;
} {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const scopedCourseId = options?.scopedCourseId?.trim() || undefined;
  const conceptSet =
    Array.isArray(options?.conceptIdsFilter)
      ? new Set(
          options!.conceptIdsFilter
            .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
            .map((c) => c.trim()),
        )
      : null;

  const isInImportScope = (rec: { courseId: string; conceptId: string }): boolean => {
    if (scopedCourseId && rec.courseId !== scopedCourseId) return false;
    if (conceptSet && !conceptSet.has(rec.conceptId)) return false;
    return true;
  };

  const localCustom = extractCustomInlineClozesFromUserSettings(localSettings);
  const incomingCustom = extractCustomInlineClozesFromUserSettings(incomingSettings).filter(
    isInImportScope,
  );
  const keptLocalCustom =
    scopedCourseId || conceptSet
      ? localCustom.filter((r) => !isInImportScope(r))
      : [];
  const mergedCustom = dedupeCustomInlineClozes([...keptLocalCustom, ...incomingCustom]);

  const localSuppressed = extractSuppressedSystemClozesFromUserSettings(localSettings);
  const incomingSuppressed = extractSuppressedSystemClozesFromUserSettings(
    incomingSettings,
  ).filter(isInImportScope);
  const keptLocalSuppressed =
    scopedCourseId || conceptSet
      ? localSuppressed.filter((r) => !isInImportScope(r))
      : [];
  const mergedSuppressed = dedupeSuppressedSystemClozes([
    ...keptLocalSuppressed,
    ...incomingSuppressed,
  ]);

  const incomingCustomRow = incomingSettings.find(
    (s) => s.kind === CUSTOM_INLINE_CLOZES_SETTING_KIND || s.key === CUSTOM_INLINE_CLOZES_SETTING_KEY,
  );
  const localCustomRow = localSettings.find(
    (s) => s.kind === CUSTOM_INLINE_CLOZES_SETTING_KIND || s.key === CUSTOM_INLINE_CLOZES_SETTING_KEY,
  );
  const incomingSuppRow = incomingSettings.find(
    (s) =>
      s.kind === SUPPRESSED_SYSTEM_CLOZES_SETTING_KIND ||
      s.key === SUPPRESSED_SYSTEM_CLOZES_SETTING_KEY,
  );
  const localSuppRow = localSettings.find(
    (s) =>
      s.kind === SUPPRESSED_SYSTEM_CLOZES_SETTING_KIND ||
      s.key === SUPPRESSED_SYSTEM_CLOZES_SETTING_KEY,
  );

  const customClozeSetting: TSetting | null =
    mergedCustom.length > 0 || incomingCustomRow || localCustomRow
      ? ({
          key: CUSTOM_INLINE_CLOZES_SETTING_KEY,
          scope: 'global',
          kind: CUSTOM_INLINE_CLOZES_SETTING_KIND,
          updatedAt: incomingCustomRow?.updatedAt ?? localCustomRow?.updatedAt ?? nowIso,
          valueJson: JSON.stringify(mergedCustom),
        } as TSetting)
      : null;

  const suppressedClozeSetting: TSetting | null =
    mergedSuppressed.length > 0 || incomingSuppRow || localSuppRow
      ? ({
          key: SUPPRESSED_SYSTEM_CLOZES_SETTING_KEY,
          scope: 'global',
          kind: SUPPRESSED_SYSTEM_CLOZES_SETTING_KIND,
          updatedAt: incomingSuppRow?.updatedAt ?? localSuppRow?.updatedAt ?? nowIso,
          valueJson: JSON.stringify(mergedSuppressed),
        } as TSetting)
      : null;

  return { customClozeSetting, suppressedClozeSetting };
}

// ─────────────────────────────────────────────────────────────────────────────
// Hot Mirror + Privacy Memory-Only Guard + Targeted Concept Event Dispatch
// ─────────────────────────────────────────────────────────────────────────────

let memoryCustomInlineClozes: CustomInlineClozeRecord[] = [];
let memorySuppressedSystemClozes: SuppressedSystemClozeRecord[] = [];
let inlineClozesMemoryOnly = false;

export function dispatchInlineClozesChanged(detail: InlineClozesChangeEventDetail = {}): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent<InlineClozesChangeEventDetail>(INLINE_CLOZES_CHANGE_EVENT, {
        detail: {
          source: detail.source ?? 'user',
          ...(detail.courseId ? { courseId: detail.courseId } : {}),
          ...(detail.conceptId ? { conceptId: detail.conceptId } : {}),
        },
      }),
    );
  } catch {
    // ignore non-DOM environments
  }
}

export function isInlineClozesMemoryOnly(): boolean {
  return inlineClozesMemoryOnly;
}

export function setInlineClozesMemoryOnly(enabled: boolean): void {
  if (enabled && !inlineClozesMemoryOnly) {
    memoryCustomInlineClozes = loadAllCustomInlineClozes();
    memorySuppressedSystemClozes = loadAllSuppressedSystemClozes();
  }
  inlineClozesMemoryOnly = enabled;
}

export function loadAllCustomInlineClozes(): CustomInlineClozeRecord[] {
  if (inlineClozesMemoryOnly || typeof window === 'undefined') {
    return memoryCustomInlineClozes.slice();
  }
  try {
    const raw = window.localStorage.getItem(CUSTOM_INLINE_CLOZES_STORAGE_KEY);
    if (!raw) {
      memoryCustomInlineClozes = [];
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      memoryCustomInlineClozes = [];
      return [];
    }
    const normalized = dedupeCustomInlineClozes(parsed);
    memoryCustomInlineClozes = normalized;
    return normalized.slice();
  } catch {
    return memoryCustomInlineClozes.slice();
  }
}

export function loadAllSuppressedSystemClozes(): SuppressedSystemClozeRecord[] {
  if (inlineClozesMemoryOnly || typeof window === 'undefined') {
    return memorySuppressedSystemClozes.slice();
  }
  try {
    const raw = window.localStorage.getItem(SUPPRESSED_SYSTEM_CLOZES_STORAGE_KEY);
    if (!raw) {
      memorySuppressedSystemClozes = [];
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      memorySuppressedSystemClozes = [];
      return [];
    }
    const normalized = dedupeSuppressedSystemClozes(parsed);
    memorySuppressedSystemClozes = normalized;
    return normalized.slice();
  } catch {
    return memorySuppressedSystemClozes.slice();
  }
}

export function hydrateInlineClozesMirror(
  customRecords: readonly CustomInlineClozeRecord[],
  suppressedRecords: readonly SuppressedSystemClozeRecord[],
  options?: {
    persistToStorage?: boolean;
    source?: 'user' | 'hydrate' | 'storage';
    courseId?: string;
    conceptId?: string;
  },
): {
  customClozes: CustomInlineClozeRecord[];
  suppressedClozes: SuppressedSystemClozeRecord[];
} {
  const cleanCustom = dedupeCustomInlineClozes(customRecords);
  const cleanSuppressed = dedupeSuppressedSystemClozes(suppressedRecords);
  memoryCustomInlineClozes = cleanCustom;
  memorySuppressedSystemClozes = cleanSuppressed;

  const shouldPersist =
    (options?.persistToStorage ?? !inlineClozesMemoryOnly) && !inlineClozesMemoryOnly;

  if (shouldPersist && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        CUSTOM_INLINE_CLOZES_STORAGE_KEY,
        JSON.stringify(cleanCustom),
      );
      window.localStorage.setItem(
        SUPPRESSED_SYSTEM_CLOZES_STORAGE_KEY,
        JSON.stringify(cleanSuppressed),
      );
    } catch {
      // ignore storage quota errors
    }
  }

  dispatchInlineClozesChanged({
    source: options?.source ?? 'hydrate',
    courseId: options?.courseId,
    conceptId: options?.conceptId,
  });

  return {
    customClozes: cleanCustom.slice(),
    suppressedClozes: cleanSuppressed.slice(),
  };
}

export function clearInlineClozesLocalStorage(): void {
  if (!inlineClozesMemoryOnly) {
    memoryCustomInlineClozes = [];
    memorySuppressedSystemClozes = [];
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(CUSTOM_INLINE_CLOZES_STORAGE_KEY);
      window.localStorage.removeItem(SUPPRESSED_SYSTEM_CLOZES_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }
  if (!inlineClozesMemoryOnly) {
    dispatchInlineClozesChanged({ source: 'hydrate' });
  }
}
