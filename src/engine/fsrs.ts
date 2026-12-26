import { createEmptyCard, fsrs, Rating, type Card, type Grade } from 'ts-fsrs';
import { formatRelativeDue } from '@/lib/utils';

const scheduler = fsrs({
  request_retention: 0.9,
  enable_fuzz: true,
  enable_short_term: true,
});

export type ReviewGradeKey = 'again' | 'hard' | 'good' | 'easy';

export const GRADE_MAP: Record<ReviewGradeKey, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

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

export function previewCardGrades(card: Card, now = new Date()): GradePreview[] {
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

export function applyFsrsGrade(card: Card, gradeKey: ReviewGradeKey, now = new Date()): Card {
  const outcomes = scheduler.repeat(card, now);
  return outcomes[GRADE_MAP[gradeKey]].card;
}
