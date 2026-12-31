import type { MasteryLevel, MasteryStatus } from '@schema/index';

export type AssessedMasteryStatus = Exclude<MasteryStatus, 'unassessed'>;
export type MasteryFilter =
  | 'all'
  | 'weak'
  | 'proficient'
  | 'flagged'
  | 'collected'
  | MasteryStatus;
export type MasteryBadgeVariant = 'core' | 'l2' | 'warn' | 'l4' | 'ok' | 'neutral';

export interface MasteryLevelMeta {
  level: MasteryLevel;
  status: AssessedMasteryStatus;
  shortLabel: string;
  label: string;
  scoreLabel: string;
  compactBadgeLabel: string;
  desc: string;
  badgeVariant: Exclude<MasteryBadgeVariant, 'neutral'>;
  dotClass: string;
  textClass: string;
  ringCssVar: string;
  activeButtonClass: string;
  chipClass: string;
}

export const MASTERY_LEVELS: readonly MasteryLevelMeta[] = [
  {
    level: 1,
    status: 'level_1',
    shortLabel: '1级',
    label: '生疏',
    scoreLabel: '1分 · 生疏',
    compactBadgeLabel: '1/5 生疏',
    desc: '1分 · 生疏（未掌握）',
    badgeVariant: 'core',
    dotClass: 'bg-sem-core',
    textClass: 'text-sem-core',
    ringCssVar: 'var(--sem-core)',
    activeButtonClass:
      'bg-sem-core text-white dark:text-background border-sem-core font-semibold shadow-xs',
    chipClass: 'border-sem-core/30 bg-sem-core-soft text-sem-core',
  },
  {
    level: 2,
    status: 'level_2',
    shortLabel: '2级',
    label: '较弱',
    scoreLabel: '2分 · 较弱',
    compactBadgeLabel: '2/5 较弱',
    desc: '2分 · 较弱（有印象但易错）',
    badgeVariant: 'l2',
    dotClass: 'bg-sem-l2',
    textClass: 'text-sem-l2',
    ringCssVar: 'var(--sem-l2)',
    activeButtonClass:
      'bg-sem-l2 text-white dark:text-background border-sem-l2 font-semibold shadow-xs',
    chipClass: 'border-sem-l2/30 bg-sem-l2-soft text-sem-l2',
  },
  {
    level: 3,
    status: 'level_3',
    shortLabel: '3级',
    label: '一般',
    scoreLabel: '3分 · 一般',
    compactBadgeLabel: '3/5 一般',
    desc: '3分 · 一般（理解但尚模糊）',
    badgeVariant: 'warn',
    dotClass: 'bg-sem-warn',
    textClass: 'text-sem-warn',
    ringCssVar: 'var(--sem-warn)',
    activeButtonClass:
      'bg-sem-warn text-white dark:text-background border-sem-warn font-semibold shadow-xs',
    chipClass: 'border-sem-warn/30 bg-sem-warn-soft text-sem-warn',
  },
  {
    level: 4,
    status: 'level_4',
    shortLabel: '4级',
    label: '较熟',
    scoreLabel: '4分 · 较熟',
    compactBadgeLabel: '4/5 较熟',
    desc: '4分 · 较熟（基本掌握）',
    badgeVariant: 'l4',
    dotClass: 'bg-sem-l4',
    textClass: 'text-sem-l4',
    ringCssVar: 'var(--sem-l4)',
    activeButtonClass:
      'bg-sem-l4 text-white dark:text-background border-sem-l4 font-semibold shadow-xs',
    chipClass: 'border-sem-l4/30 bg-sem-l4-soft text-sem-l4',
  },
  {
    level: 5,
    status: 'level_5',
    shortLabel: '5级',
    label: '精通',
    scoreLabel: '5分 · 精通',
    compactBadgeLabel: '5/5 精通',
    desc: '5分 · 精通（完全掌握可迁移）',
    badgeVariant: 'ok',
    dotClass: 'bg-sem-ok',
    textClass: 'text-sem-ok',
    ringCssVar: 'var(--sem-ok)',
    activeButtonClass:
      'bg-sem-ok text-white dark:text-background border-sem-ok font-semibold shadow-xs',
    chipClass: 'border-sem-ok/30 bg-sem-ok-soft text-sem-ok',
  },
] as const;

export interface MasteryStatusMeta {
  level: MasteryLevel | 0;
  status: MasteryStatus;
  shortLabel: string;
  label: string;
  scoreLabel: string;
  compactBadgeLabel: string;
  desc: string;
  badgeVariant: MasteryBadgeVariant;
  dotClass: string;
  textClass: string;
  ringCssVar: string;
}

export const MASTERY_STATUS_META: Record<MasteryStatus, MasteryStatusMeta> = {
  unassessed: {
    level: 0,
    status: 'unassessed',
    shortLabel: '未评估',
    label: '未评估',
    scoreLabel: '未评估',
    compactBadgeLabel: '未评估',
    desc: '尚未评估熟练度',
    badgeVariant: 'neutral',
    dotClass: 'bg-border-strong',
    textClass: 'text-muted-foreground',
    ringCssVar: 'var(--border-strong)',
  },
  level_1: MASTERY_LEVELS[0],
  level_2: MASTERY_LEVELS[1],
  level_3: MASTERY_LEVELS[2],
  level_4: MASTERY_LEVELS[3],
  level_5: MASTERY_LEVELS[4],
};

export const MASTERY_FILTER_LABELS: Record<MasteryFilter, string> = {
  all: '全部状态',
  weak: '薄弱项（1–3分）',
  proficient: '已熟练（4–5分）',
  flagged: '已标旗',
  collected: '已收藏',
  level_1: '1分 · 生疏',
  level_2: '2分 · 较弱',
  level_3: '3分 · 一般',
  level_4: '4分 · 较熟',
  level_5: '5分 · 精通',
  unassessed: '未评估',
};

/**
 * Losslessly normalizes legacy 3-tier values, numeric 1..5 scores, or current 5-tier keys
 * into a canonical MasteryStatus.
 */
export function normalizeMasteryStatus(raw: unknown): MasteryStatus {
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    if (raw >= 1 && raw <= 5) {
      return `level_${raw}` as AssessedMasteryStatus;
    }
    return 'unassessed';
  }
  if (typeof raw !== 'string') return 'unassessed';
  switch (raw.trim()) {
    case 'not_mastered':
    case 'level_1':
    case '1':
      return 'level_1';
    case 'level_2':
    case '2':
      return 'level_2';
    case 'uncertain':
    case 'level_3':
    case '3':
      return 'level_3';
    case 'level_4':
    case '4':
      return 'level_4';
    case 'mastered':
    case 'level_5':
    case '5':
      return 'level_5';
    case 'unassessed':
    default:
      return 'unassessed';
  }
}

export function normalizeMasteryFilter(raw: unknown): MasteryFilter {
  if (typeof raw !== 'string') return 'all';
  const trimmed = raw.trim();
  if (
    trimmed === 'all' ||
    trimmed === 'weak' ||
    trimmed === 'proficient' ||
    trimmed === 'flagged' ||
    trimmed === 'collected'
  ) {
    return trimmed;
  }
  if (
    trimmed === 'unassessed' ||
    trimmed === 'level_1' ||
    trimmed === 'level_2' ||
    trimmed === 'level_3' ||
    trimmed === 'level_4' ||
    trimmed === 'level_5' ||
    trimmed === 'not_mastered' ||
    trimmed === 'uncertain' ||
    trimmed === 'mastered'
  ) {
    return normalizeMasteryStatus(trimmed);
  }
  return 'all';
}

export function masteryToScore(status: MasteryStatus): number {
  switch (status) {
    case 'level_1':
      return 1;
    case 'level_2':
      return 2;
    case 'level_3':
      return 3;
    case 'level_4':
      return 4;
    case 'level_5':
      return 5;
    case 'unassessed':
    default:
      return 0;
  }
}

export function scoreToMasteryStatus(score: number): MasteryStatus {
  const s = Math.round(score);
  if (s === 1) return 'level_1';
  if (s === 2) return 'level_2';
  if (s === 3) return 'level_3';
  if (s === 4) return 'level_4';
  if (s === 5) return 'level_5';
  return 'unassessed';
}

export function isWeakMastery(status: MasteryStatus): boolean {
  return status === 'level_1' || status === 'level_2' || status === 'level_3';
}

export function isProficientMastery(status: MasteryStatus): boolean {
  return status === 'level_4' || status === 'level_5';
}

export function matchesMasteryFilterStatus(
  status: MasteryStatus,
  filter: MasteryFilter,
  meta?: { flagged?: boolean; collected?: boolean },
): boolean {
  if (filter === 'all') return true;
  if (filter === 'weak') return isWeakMastery(status);
  if (filter === 'proficient') return isProficientMastery(status);
  if (filter === 'flagged') return Boolean(meta?.flagged);
  if (filter === 'collected') return Boolean(meta?.collected);
  return status === filter;
}

export interface MasterySummary {
  total: number;
  counts: Record<MasteryStatus, number>;
  weak: number;
  proficient: number;
  assessed: number;
  avgScore: number | null;
  weightedPct: number;
}

export function computeMasterySummary(statuses: readonly MasteryStatus[]): MasterySummary {
  const counts: Record<MasteryStatus, number> = {
    unassessed: 0,
    level_1: 0,
    level_2: 0,
    level_3: 0,
    level_4: 0,
    level_5: 0,
  };
  let sumScore = 0;

  for (const raw of statuses) {
    const st = normalizeMasteryStatus(raw);
    counts[st]++;
    sumScore += masteryToScore(st);
  }

  const total = statuses.length;
  const weak = counts.level_1 + counts.level_2 + counts.level_3;
  const proficient = counts.level_4 + counts.level_5;
  const assessed = total - counts.unassessed;
  const avgScore = assessed > 0 ? Number((sumScore / assessed).toFixed(1)) : null;
  const weightedPct = total > 0 ? Math.round((sumScore / (total * 5)) * 100) : 0;

  return {
    total,
    counts,
    weak,
    proficient,
    assessed,
    avgScore,
    weightedPct,
  };
}
