import type { StoredFsrsCard } from '@/engine/db';
import type { MasteryStatus } from '@schema/index';
import { masteryToScore } from './mastery';

export const EXAM_DATE_STORAGE_KEY = 'scholarkit:course-exam-dates:v1';
export const EXAM_DATE_CHANGE_EVENT = 'scholarkit:exam-date-changed';
export const PERSONAL_CARDS_STORAGE_KEY = 'scholarkit:personal-cards:v1';
export const PERSONAL_CARDS_CHANGE_EVENT = 'scholarkit:personal-cards-changed';

let memoryPersonalCards: PersonalSupplementCard[] = [];
let personalCardsMemoryOnly = false;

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

/**
 * Loads user-configured exam date (`YYYY-MM-DD`) for a course, falling back to `metaExamDate`.
 */
export function loadCourseExamDate(courseId: string, metaExamDate?: string): string {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(EXAM_DATE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        const stored = parsed?.[courseId];
        if (typeof stored === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(stored)) {
          return stored;
        }
      }
    } catch {
      // ignore storage restrictions
    }
  }
  return metaExamDate && /^\d{4}-\d{2}-\d{2}$/.test(metaExamDate) ? metaExamDate : '';
}

export function saveCourseExamDate(courseId: string, dateIso: string): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(EXAM_DATE_STORAGE_KEY);
    const parsed: Record<string, string> = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    if (dateIso && /^\d{4}-\d{2}-\d{2}$/.test(dateIso)) {
      parsed[courseId] = dateIso;
    } else {
      delete parsed[courseId];
    }
    window.localStorage.setItem(EXAM_DATE_STORAGE_KEY, JSON.stringify(parsed));
    window.dispatchEvent(
      new CustomEvent(EXAM_DATE_CHANGE_EVENT, { detail: { courseId, dateIso } }),
    );
  } catch {
    // ignore storage errors
  }
}

export function getDaysUntilExam(dateIso: string, nowMs = Date.now()): number | null {
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return null;
  const target = new Date(`${dateIso}T09:00:00`).getTime();
  if (!Number.isFinite(target)) return null;
  return Math.ceil((target - nowMs) / (24 * 60 * 60 * 1000));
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
  const examMs =
    options.examDateIso && /^\d{4}-\d{2}-\d{2}$/.test(options.examDateIso)
      ? new Date(`${options.examDateIso}T23:59:59`).getTime()
      : nowMs + 7 * 24 * 60 * 60 * 1000;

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

export function clearPersonalCardsLocalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PERSONAL_CARDS_STORAGE_KEY);
  } catch {
    // ignore storage errors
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
