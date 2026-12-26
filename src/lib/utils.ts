import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatRelativeDue(dueAtMs: number, nowMs = Date.now()): string {
  const diffSec = Math.round((dueAtMs - nowMs) / 1000);
  if (diffSec <= 45) return '立即复习';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} 分钟后`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时后`;
  const diffDay = Math.round(diffHr / 24);
  return `${diffDay} 天后`;
}

export function normalizeAnswerText(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/\s*->\s*/g, '->')
    .replace(/[,\s]+/g, ' ');
}

export function isObjectiveType(type: string): boolean {
  return (
    type === 'single_choice' ||
    type === 'multi_choice' ||
    type === 'true_false' ||
    type === 'roman_combo'
  );
}
