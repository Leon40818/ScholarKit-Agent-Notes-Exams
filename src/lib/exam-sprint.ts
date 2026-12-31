import type { StoredFsrsCard } from '@/engine/db';
import type { MasteryStatus } from '@schema/index';
import { masteryToScore } from './mastery';

export const EXAM_DATE_STORAGE_KEY = 'scholarkit:course-exam-dates:v1';
export const EXAM_DATE_CHANGE_EVENT = 'scholarkit:exam-date-changed';
export const PERSONAL_CARDS_STORAGE_KEY = 'scholarkit:personal-cards:v1';
export const PERSONAL_CARDS_CHANGE_EVENT = 'scholarkit:personal-cards-changed';

let memoryPersonalCards: PersonalSupplementCard[] = [];
let personalCardsMemoryOnly = false;
let memoryExamDates: Record<string, string> = {};
let examDatesMemoryOnly = false;

export interface PersonalSupplementCard {
  id: string;
  courseId: string;
  moduleId: string;
  title: string;
  bodyMarkdown: string;
  sourceRef?: string;
  createdAt: string;
  updatedAt: string;
}

function parseValidIsoDateParts(dateIso: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const probe = new Date(year, month - 1, day);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day
  ) {
    return null;
  }
  return [year, month, day];
}

function parseValidExamDateTimeParts(
  raw: string,
): { year: number; month: number; day: number; hour: number; minute: number; isLegacyDateOnly: boolean } | null {
  const trimmed = raw.trim();
  const dateOnly = parseValidIsoDateParts(trimmed);
  if (dateOnly) {
    return {
      year: dateOnly[0],
      month: dateOnly[1],
      day: dateOnly[2],
      hour: 9,
      minute: 0,
      isLegacyDateOnly: true,
    };
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(trimmed);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  const probe = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    probe.getFullYear() !== year ||
    probe.getMonth() !== month - 1 ||
    probe.getDate() !== day ||
    probe.getHours() !== hour ||
    probe.getMinutes() !== minute
  ) {
    return null;
  }
  return { year, month, day, hour, minute, isLegacyDateOnly: false };
}

export function isValidExamDateTime(raw: string): boolean {
  return parseValidExamDateTimeParts(raw) !== null;
}

export function isLegacyDateOnlyExam(raw: string): boolean {
  const parts = parseValidExamDateTimeParts(raw);
  return Boolean(parts && parts.isLegacyDateOnly);
}

/**
 * Parses `YYYY-MM-DDTHH:mm` (or legacy `YYYY-MM-DD` defaulting to local 09:00) into epoch ms,
 * explicitly validating Y/M/D/H/m components to reject invalid calendar dates and DST anomalies.
 */
export function parseExamDateTimeMs(raw: string): number | null {
  const parts = parseValidExamDateTimeParts(raw);
  if (!parts) return null;
  const d = new Date(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0, 0);
  const ms = d.getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Exact remaining hours until exam timestamp (negative when exam has passed, null when unset/invalid).
 */
export function getRemainingHoursUntilExam(raw: string, nowMs = Date.now()): number | null {
  const targetMs = parseExamDateTimeMs(raw);
  if (targetMs === null || !Number.isFinite(nowMs)) return null;
  return (targetMs - nowMs) / 3_600_000;
}

export function formatRemainingExamTime(raw: string, nowMs = Date.now(), isEn = false): string {
  const hrs = getRemainingHoursUntilExam(raw, nowMs);
  if (hrs === null) return '';
  if (hrs <= 0) {
    return isEn ? 'Exam time passed' : '考试时间已过';
  }
  if (hrs < 1) {
    const mins = Math.max(1, Math.round(hrs * 60));
    return isEn ? `${mins}m left` : `距开考 ${mins} 分钟`;
  }
  if (hrs < 24) {
    const rounded = Math.round(hrs * 10) / 10;
    return isEn ? `${rounded}h left` : `距开考 ${rounded} 小时`;
  }
  const days = Math.floor(hrs / 24);
  const remH = Math.round(hrs - days * 24);
  if (remH === 0 || days >= 10) {
    return isEn ? `${days}d left` : `距开考 ${days} 天`;
  }
  return isEn ? `${days}d ${remH}h left` : `距开考 ${days} 天 ${remH} 小时`;
}

export function toLocalDateTimeInputValue(raw: string): string {
  const parts = parseValidExamDateTimeParts(raw);
  if (!parts) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

export function buildExamDateTimePreset(
  kind: '3h' | '6h' | 'tomorrow_9am' | '3d' | '7d',
  nowMs = Date.now(),
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (kind === '3h') return fmt(new Date(nowMs + 3 * 3_600_000));
  if (kind === '6h') return fmt(new Date(nowMs + 6 * 3_600_000));
  if (kind === 'tomorrow_9am') {
    const d = new Date(nowMs);
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return fmt(d);
  }
  if (kind === '3d') {
    const d = new Date(nowMs);
    d.setDate(d.getDate() + 3);
    d.setHours(9, 0, 0, 0);
    return fmt(d);
  }
  const d = new Date(nowMs);
  d.setDate(d.getDate() + 7);
  d.setHours(9, 0, 0, 0);
  return fmt(d);
}

function isValidIsoCalendarDate(dateIso: string): boolean {
  return parseValidExamDateTimeParts(dateIso) !== null;
}

function readAllExamDates(): Record<string, string> {
  if (examDatesMemoryOnly || typeof window === 'undefined') {
    return { ...memoryExamDates };
  }
  try {
    const raw = window.localStorage.getItem(EXAM_DATE_STORAGE_KEY);
    if (!raw) {
      memoryExamDates = {};
      return {};
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
      memoryExamDates = {};
      return {};
    }
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === '' || (typeof v === 'string' && isValidIsoCalendarDate(v))) {
        clean[k] = v;
      }
    }
    memoryExamDates = clean;
    return { ...clean };
  } catch {
    return { ...memoryExamDates };
  }
}

export function setExamDatesMemoryOnly(enabled: boolean): void {
  if (enabled && !examDatesMemoryOnly) {
    memoryExamDates = readAllExamDates();
  }
  examDatesMemoryOnly = enabled;
}

export function clearExamDatesLocalStorage(): void {
  if (!examDatesMemoryOnly) {
    memoryExamDates = {};
  }
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(EXAM_DATE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  if (!examDatesMemoryOnly) {
    try {
      window.dispatchEvent(
        new CustomEvent(EXAM_DATE_CHANGE_EVENT, { detail: { courseId: '*', dateIso: '' } }),
      );
    } catch {
      // ignore non-DOM environments
    }
  }
}

/**
 * Loads user-configured exam date (`YYYY-MM-DD`) for a course, falling back to `metaExamDate`.
 * Respects explicit user clearing (`""` stored in map) so cleared meta dates stay cleared.
 */
export function loadCourseExamDate(courseId: string, metaExamDate?: string): string {
  const storedMap = readAllExamDates();
  if (Object.prototype.hasOwnProperty.call(storedMap, courseId)) {
    const stored = storedMap[courseId];
    return isValidIsoCalendarDate(stored) ? stored : '';
  }
  return metaExamDate && isValidIsoCalendarDate(metaExamDate) ? metaExamDate : '';
}

export function saveCourseExamDate(courseId: string, dateIso: string): void {
  const trimmed = dateIso.trim();
  const nextVal = trimmed === '' ? '' : isValidIsoCalendarDate(trimmed) ? trimmed : '';
  const parsed = readAllExamDates();
  parsed[courseId] = nextVal;
  memoryExamDates = parsed;

  if (typeof window === 'undefined') return;
  if (!examDatesMemoryOnly) {
    try {
      window.localStorage.setItem(EXAM_DATE_STORAGE_KEY, JSON.stringify(parsed));
    } catch {
      // ignore storage errors
    }
  }
  try {
    window.dispatchEvent(
      new CustomEvent(EXAM_DATE_CHANGE_EVENT, { detail: { courseId, dateIso: nextVal } }),
    );
  } catch {
    // ignore storage errors
  }
}

/**
 * Exact local-calendar day delta between `nowMs` and `dateIso` (`0` all day on exam day,
 * `1` all day before exam day, `-1` the day after, `null` for invalid calendar dates).
 * Accepts both `YYYY-MM-DD` and `YYYY-MM-DDTHH:mm` while preserving exact calendar-day semantics.
 */
export function getDaysUntilExam(dateIso: string, nowMs = Date.now()): number | null {
  const parts = parseValidExamDateTimeParts(dateIso);
  if (!parts) return null;
  const now = new Date(nowMs);
  if (!Number.isFinite(now.getTime())) return null;
  const targetUtcDay = Date.UTC(parts.year, parts.month - 1, parts.day);
  const todayUtcDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((targetUtcDay - todayUtcDay) / (24 * 60 * 60 * 1000));
}

/**
 * Pure read-only Pre-Exam Sprint Queue Scheduler:
 * Pulls cards due before exam day (or weak/high-lapse cards) up to `dailyCap` (default 30)
 * WITHOUT mutating any underlying `ts-fsrs` cardJson stability/difficulty!
 */
export function computeSprintCappedQueue(
  cards: readonly StoredFsrsCard[],
  options: {
    examDateIso?: string;
    nowMs?: number;
    dailyCap?: number;
    getConceptStatus?: (conceptId: string) => MasteryStatus;
  },
): StoredFsrsCard[] {
  const nowMs = options.nowMs ?? Date.now();
  const cap = Math.max(5, Math.min(80, options.dailyCap ?? 30));
  const parsedExamMs = options.examDateIso ? parseExamDateTimeMs(options.examDateIso) : null;
  const examMs = parsedExamMs !== null ? parsedExamMs : nowMs + 7 * 24 * 60 * 60 * 1000;

  // Exclude manually paused cards (scheduled > 5 years in future)
  const FIVE_YEARS_MS = 5 * 365 * 24 * 60 * 60 * 1000;
  const active = cards.filter((c) => c.dueAt < nowMs + FIVE_YEARS_MS);

  const scored = active.map((card) => {
    const isDueNow = card.dueAt <= nowMs;
    const isDueBeforeExam = card.dueAt <= examMs;
    const score =
      card.conceptId && options.getConceptStatus
        ? masteryToScore(options.getConceptStatus(card.conceptId))
        : 0;
    const weaknessWeight = score > 0 && score <= 2 ? 35 : score === 3 ? 15 : 0;
    const lapseWeight = Math.min(30, (card.lapses ?? 0) * 10);
    const boostWeight = (card.priorityBoost ?? 0) * 15;
    const urgency =
      (isDueNow ? 100 : isDueBeforeExam ? 45 : 10) +
      weaknessWeight +
      lapseWeight +
      boostWeight;
    return { card, urgency, isDueBeforeExam, isDueNow };
  });

  scored.sort((a, b) => {
    if (b.urgency !== a.urgency) return b.urgency - a.urgency;
    return a.card.dueAt - b.card.dueAt;
  });

  // Return all currently due cards plus top sprint-ahead cards up to dailyCap
  return scored.slice(0, cap).map((s) => s.card);
}

// ─────────────────────────────────────────────────────────────────────────────
// Lightweight Personal Supplement Cards (Snapshot + localStorage + Markdown `.md` export)
// ─────────────────────────────────────────────────────────────────────────────

export function normalizePersonalSupplementCard(raw: unknown): PersonalSupplementCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === 'string' ? item.id.trim() : '';
  const courseId = typeof item.courseId === 'string' ? item.courseId.trim() : '';
  const moduleId = typeof item.moduleId === 'string' ? item.moduleId.trim() : '';
  const title = typeof item.title === 'string' ? item.title.trim().slice(0, 120) : '';
  const bodyMarkdown =
    typeof item.bodyMarkdown === 'string' ? item.bodyMarkdown.trim().slice(0, 4000) : '';
  if (!id || !courseId || !title || !bodyMarkdown) return null;
  const sourceRef =
    typeof item.sourceRef === 'string' && item.sourceRef.trim()
      ? item.sourceRef.trim().slice(0, 180)
      : undefined;
  const nowIso = new Date().toISOString();
  const createdAt =
    typeof item.createdAt === 'string' && item.createdAt.trim() ? item.createdAt.trim() : nowIso;
  const updatedAt =
    typeof item.updatedAt === 'string' && item.updatedAt.trim() ? item.updatedAt.trim() : createdAt;
  return {
    id,
    courseId,
    moduleId,
    title,
    bodyMarkdown,
    ...(sourceRef ? { sourceRef } : {}),
    createdAt,
    updatedAt,
  };
}

function dedupePersonalCards(cards: readonly unknown[]): PersonalSupplementCard[] {
  const seen = new Set<string>();
  const out: PersonalSupplementCard[] = [];
  for (const raw of cards) {
    const rec = normalizePersonalSupplementCard(raw);
    if (!rec || seen.has(rec.id)) continue;
    seen.add(rec.id);
    out.push(rec);
    if (out.length >= 300) break;
  }
  return out;
}

export function setPersonalCardsMemoryOnly(enabled: boolean): void {
  if (enabled && !personalCardsMemoryOnly) {
    // Latch current storage records into memory before browser storage is cleared
    memoryPersonalCards = loadAllPersonalCards();
  }
  personalCardsMemoryOnly = enabled;
}

export function hasStoredPersonalCardsMirror(): boolean {
  if (personalCardsMemoryOnly) return true;
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(PERSONAL_CARDS_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function clearPersonalCardsLocalStorage(): void {
  if (!personalCardsMemoryOnly) {
    memoryPersonalCards = [];
  }
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PERSONAL_CARDS_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  if (!personalCardsMemoryOnly) {
    try {
      window.dispatchEvent(
        new CustomEvent(PERSONAL_CARDS_CHANGE_EVENT, {
          detail: { source: 'hydrate' },
        }),
      );
    } catch {
      // ignore non-DOM environments
    }
  }
}

export function loadAllPersonalCards(): PersonalSupplementCard[] {
  if (personalCardsMemoryOnly || typeof window === 'undefined') {
    return memoryPersonalCards.slice();
  }
  try {
    const raw = window.localStorage.getItem(PERSONAL_CARDS_STORAGE_KEY);
    if (!raw) {
      memoryPersonalCards = [];
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      memoryPersonalCards = [];
      return [];
    }
    const normalized = dedupePersonalCards(parsed);
    memoryPersonalCards = normalized;
    return normalized.slice();
  } catch {
    return memoryPersonalCards.slice();
  }
}

export function loadCoursePersonalCards(
  courseId: string,
  moduleId?: string,
): PersonalSupplementCard[] {
  return loadAllPersonalCards().filter(
    (c) => c.courseId === courseId && (!moduleId || c.moduleId === moduleId),
  );
}

function saveAllPersonalCards(
  cards: readonly PersonalSupplementCard[],
  options?: { persistToStorage?: boolean; source?: 'user' | 'hydrate' },
): void {
  const bounded = dedupePersonalCards(cards);
  memoryPersonalCards = bounded;
  const shouldPersist = options?.persistToStorage ?? !personalCardsMemoryOnly;
  if (typeof window !== 'undefined') {
    if (shouldPersist) {
      try {
        window.localStorage.setItem(PERSONAL_CARDS_STORAGE_KEY, JSON.stringify(bounded));
      } catch {
        // ignore storage errors
      }
    }
    try {
      window.dispatchEvent(
        new CustomEvent(PERSONAL_CARDS_CHANGE_EVENT, {
          detail: { source: options?.source ?? 'user' },
        }),
      );
    } catch {
      // ignore non-DOM environments
    }
  }
}

export function replaceAllPersonalCards(
  cards: readonly PersonalSupplementCard[],
  options?: { persistToStorage?: boolean; source?: 'user' | 'hydrate' },
): PersonalSupplementCard[] {
  saveAllPersonalCards(cards, {
    persistToStorage: options?.persistToStorage,
    source: options?.source ?? 'hydrate',
  });
  return memoryPersonalCards.slice();
}

export function upsertPersonalCard(input: {
  id?: string;
  courseId: string;
  moduleId: string;
  title: string;
  bodyMarkdown: string;
  sourceRef?: string;
}): PersonalSupplementCard {
  const nowIso = new Date().toISOString();
  const existing = loadAllPersonalCards();
  const prev = input.id ? existing.find((c) => c.id === input.id) : undefined;
  const record: PersonalSupplementCard = {
    id:
      prev?.id ??
      input.id ??
      `pcard-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    courseId: input.courseId,
    moduleId: input.moduleId,
    title: input.title.trim().slice(0, 120),
    bodyMarkdown: input.bodyMarkdown.trim().slice(0, 4000),
    ...(input.sourceRef?.trim() ? { sourceRef: input.sourceRef.trim().slice(0, 180) } : {}),
    createdAt: prev?.createdAt ?? nowIso,
    updatedAt: nowIso,
  };
  saveAllPersonalCards([record, ...existing.filter((c) => c.id !== record.id)]);
  return record;
}

export function deletePersonalCard(cardId: string): void {
  const existing = loadAllPersonalCards();
  saveAllPersonalCards(existing.filter((c) => c.id !== cardId));
}

/**
 * Exports personal supplement cards into clean ScholarKit `:::concept` Markdown
 * ready to paste back into `courses/<id>/modules/*.md`.
 */
export function exportPersonalCardsToMarkdown(
  cards: readonly PersonalSupplementCard[],
  courseTitle: string,
): string {
  const lines: string[] = [
    `# Personal Supplement Cards — ${courseTitle}`,
    `<!-- Exported from ScholarKit on ${new Date().toISOString().slice(0, 10)} -->`,
    '',
  ];
  for (const card of cards) {
    const slug = card.id.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
    const attrs = [
      `id="${slug}"`,
      `titleEn="${card.title.replace(/"/g, "'")}"`,
      `titleZh="${card.title.replace(/"/g, "'")}"`,
      `priority="important"`,
      `date="${card.createdAt.slice(0, 10)}"`,
      ...(card.sourceRef ? [`src="${card.sourceRef.replace(/"/g, "'")}"`] : []),
    ].join(' ');
    lines.push(`:::concept{${attrs}}`);
    lines.push(card.bodyMarkdown);
    lines.push(':::');
    lines.push('');
  }
  return lines.join('\n');
}
