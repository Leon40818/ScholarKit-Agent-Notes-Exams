import { createEmptyCard, fsrs, Rating, State, type Card, type Grade, type FSRS } from 'ts-fsrs';
import { formatRelativeDue } from '@/lib/utils';

const DEFAULT_REQUEST_RETENTION = 0.9;
const schedulerCache = new Map<number, FSRS>();

export function clampRequestRetention(raw?: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_REQUEST_RETENTION;
  const clamped = Math.min(0.95, Math.max(0.8, raw));
  return Math.round(clamped * 100) / 100;
}

export function getFsrsScheduler(requestRetention?: number): FSRS {
  const key = clampRequestRetention(requestRetention);
  let inst = schedulerCache.get(key);
  if (!inst) {
    inst = fsrs({
      request_retention: key,
      enable_fuzz: true,
      enable_short_term: true,
    });
    schedulerCache.set(key, inst);
  }
  return inst;
}

export type ReviewGradeKey = 'again' | 'hard' | 'good' | 'easy';

export const GRADE_MAP: Record<ReviewGradeKey, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

export type CardQueueState = 'new' | 'learning' | 'review' | 'relearning';

export interface GradePreview {
  key: ReviewGradeKey;
  labelZh: string;
  shortcut: string;
  nextDueLabel: string;
  dueAt: number;
}

export function createInitialFsrsCard(now = new Date()): Card {
  return createEmptyCard(now);
}

export function serializeCard(card: Card): string {
  return JSON.stringify(card);
}

export function deserializeCard(cardJson: string): Card {
  const parsed = JSON.parse(cardJson) as Record<string, unknown>;
  return {
    ...(parsed as unknown as Card),
    due: new Date(parsed.due as string),
    last_review: parsed.last_review ? new Date(parsed.last_review as string) : undefined,
  };
}

export function getCardQueueState(cardJson: string): CardQueueState {
  try {
    const parsed = JSON.parse(cardJson) as { state?: number; reps?: number };
    const state = Number(parsed.state ?? 0);
    if (state === State.New) return 'new';
    if (state === State.Learning) return 'learning';
    if (state === State.Relearning) return 'relearning';
    if (state === State.Review) return 'review';
    return (parsed.reps ?? 0) === 0 ? 'new' : 'review';
  } catch {
    return 'new';
  }
}

export function estimateCardRetrievability(cardJson: string, nowMs = Date.now()): number | null {
  try {
    const card = deserializeCard(cardJson);
    if (!card.stability || card.stability <= 0 || !card.last_review) return null;
    const elapsedDays = Math.max(0, (nowMs - card.last_review.getTime()) / 86_400_000);
    // FSRS power forgetting curve: R(t, S) = (1 + (19/81) * t / S)^(-0.5)
    const r = Math.pow(1 + (19 / 81) * (elapsedDays / card.stability), -0.5);
    return Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : null;
  } catch {
    return null;
  }
}

export function previewCardGrades(
  card: Card,
  now = new Date(),
  requestRetention?: number,
): GradePreview[] {
  const scheduler = getFsrsScheduler(requestRetention);
  const outcomes = scheduler.repeat(card, now);
  const nowMs = now.getTime();
  const defs: Array<{ key: ReviewGradeKey; grade: Grade; labelZh: string; shortcut: string }> = [
    { key: 'again', grade: Rating.Again, labelZh: '重来', shortcut: '1' },
    { key: 'hard', grade: Rating.Hard, labelZh: '困难', shortcut: '2' },
    { key: 'good', grade: Rating.Good, labelZh: '记得', shortcut: '3' },
    { key: 'easy', grade: Rating.Easy, labelZh: '轻松', shortcut: '4' },
  ];
  return defs.map((d) => {
    const dueMs = outcomes[d.grade].card.due.getTime();
    return {
      key: d.key,
      labelZh: d.labelZh,
      shortcut: d.shortcut,
      dueAt: dueMs,
      nextDueLabel: formatRelativeDue(dueMs, nowMs),
    };
  });
}

export function applyFsrsGrade(
  card: Card,
  gradeKey: ReviewGradeKey,
  now = new Date(),
  requestRetention?: number,
): Card {
  const scheduler = getFsrsScheduler(requestRetention);
  const outcomes = scheduler.repeat(card, now);
  return outcomes[GRADE_MAP[gradeKey]].card;
}
