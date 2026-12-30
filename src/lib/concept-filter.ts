import type { ImportanceTier, MasteryLevel, MasteryStatus, Priority } from '@schema/index';
import {
  FLAG_COLORS,
  createEmptyFlagCounts,
  isFlagColor,
  type FlagColor,
} from '@/lib/flags';
import {
  masteryToScore,
  normalizeMasteryFilter,
  normalizeMasteryStatus,
  type MasteryFilter,
} from '@/lib/mastery';

export type RatingComparator = 'gte' | 'lte' | 'eq';
export type FlagFilterMode = 'any' | 'any_flagged' | 'unflagged' | 'colors';
export type StudySignalFilter = 'has_note' | 'has_wrong' | 'fsrs_due';
export type MasteryFilterMode = 'any' | 'unassessed_only' | 'comparator' | 'levels';

export interface ConceptMasteryFilter {
  mode: MasteryFilterMode;
  comparator: RatingComparator;
  level: MasteryLevel;
  selectedLevels?: MasteryLevel[];
  includeUnassessed: boolean;
}

export interface ConceptFilterState {
  flagMode: FlagFilterMode;
  flagColors: FlagColor[];
  mastery: ConceptMasteryFilter;
  priorities: Priority[];
  importanceTiers: ImportanceTier[];
  collectionIds: string[];
  collectionMatchMode: 'any' | 'all';
  signals: StudySignalFilter[];
  query: string;
}

export interface FilterPresetRecord {
  id: string;
  name: string;
  filter: ConceptFilterState;
  isBuiltIn?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ConceptFilterEnv {
  getStatus: (conceptId: string) => MasteryStatus;
  getFlag: (conceptId: string) => FlagColor | null;
  getPriority: (conceptId: string) => Priority | undefined;
  getImportanceTier?: (conceptId: string) => ImportanceTier | undefined;
  getImportanceScore?: (conceptId: string) => number | undefined;
  getNote: (conceptId: string) => string;
  getCollectionIds: (conceptId: string) => string[];
  hasUnresolvedWrong: (conceptId: string) => boolean;
  isFsrsDue: (conceptId: string) => boolean;
  matchesQuery?: (conceptId: string, normalizedQuery: string) => boolean;
  getSearchText?: (conceptId: string) => string;
}

export interface FacetCounts {
  total: number;
  matched: number;
  flagColors: Record<FlagColor, number>;
  anyFlagged: number;
  unflagged: number;
  masteryLevels: Record<MasteryLevel, number>;
  unassessed: number;
  hiddenUnassessedCount: number;
  priorities: Record<Priority, number>;
  importanceTiers: Record<ImportanceTier, number>;
  signals: Record<StudySignalFilter, number>;
  collectionIds: Record<string, number>;
}

export const DEFAULT_CONCEPT_FILTER: ConceptFilterState = {
  flagMode: 'any',
  flagColors: [],
  mastery: {
    mode: 'any',
    comparator: 'lte',
    level: 3,
    selectedLevels: [],
    includeUnassessed: false,
  },
  priorities: [],
  importanceTiers: [],
  collectionIds: [],
  collectionMatchMode: 'any',
  signals: [],
  query: '',
};

export function cloneConceptFilter(filter: ConceptFilterState): ConceptFilterState {
  return {
    flagMode: filter.flagMode,
    flagColors: [...filter.flagColors],
    mastery: {
      ...filter.mastery,
      selectedLevels: [...(filter.mastery.selectedLevels ?? [])],
    },
    priorities: [...filter.priorities],
    importanceTiers: [...(filter.importanceTiers ?? [])],
    collectionIds: [...filter.collectionIds],
    collectionMatchMode: filter.collectionMatchMode,
    signals: [...filter.signals],
    query: filter.query,
  };
}

export const BUILT_IN_FILTER_PRESETS: readonly FilterPresetRecord[] = [
  {
    id: 'builtin-hide-low-importance',
    name: '隐藏低重要度 (S/A/B)',
    isBuiltIn: true,
    filter: {
      ...DEFAULT_CONCEPT_FILTER,
      importanceTiers: ['S', 'A', 'B'],
    },
  },
  {
    id: 'builtin-core-focus-sa',
    name: '必考冲刺 (仅 S/A)',
    isBuiltIn: true,
    filter: {
      ...DEFAULT_CONCEPT_FILTER,
      importanceTiers: ['S', 'A'],
    },
  },
  {
    id: 'builtin-weak-lte-3',
    name: '薄弱项 <=3分',
    isBuiltIn: true,
    filter: {
      ...DEFAULT_CONCEPT_FILTER,
      mastery: {
        mode: 'comparator',
        comparator: 'lte',
        level: 3,
        includeUnassessed: false,
      },
    },
  },
  {
    id: 'builtin-all-flagged',
    name: '全部已标旗',
    isBuiltIn: true,
    filter: {
      ...DEFAULT_CONCEPT_FILTER,
      flagMode: 'any_flagged',
    },
  },
  {
    id: 'builtin-unresolved-wrong',
    name: '未攻克错题考点',
    isBuiltIn: true,
    filter: {
      ...DEFAULT_CONCEPT_FILTER,
      signals: ['has_wrong'],
    },
  },
  {
    id: 'builtin-has-note',
    name: '带个人批注',
    isBuiltIn: true,
    filter: {
      ...DEFAULT_CONCEPT_FILTER,
      signals: ['has_note'],
    },
  },
] as const;

const VALID_PRIORITIES = new Set<Priority>(['core', 'important', 'background']);
const VALID_IMPORTANCE_TIERS = new Set<ImportanceTier>(['S', 'A', 'B', 'C', 'D']);
const IMPORTANCE_TIER_ORDER: Record<ImportanceTier, number> = {
  S: 0,
  A: 1,
  B: 2,
  C: 3,
  D: 4,
};
const VALID_SIGNALS = new Set<StudySignalFilter>(['has_note', 'has_wrong', 'fsrs_due']);
const VALID_FLAG_MODES = new Set<FlagFilterMode>(['any', 'any_flagged', 'unflagged', 'colors']);
const VALID_COMPARATORS = new Set<RatingComparator>(['gte', 'lte', 'eq']);
const VALID_MASTERY_MODES = new Set<MasteryFilterMode>([
  'any',
  'unassessed_only',
  'comparator',
  'levels',
]);

function normalizeMasteryLevel(raw: unknown, fallback: MasteryLevel = 3): MasteryLevel {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (Number.isInteger(num) && num >= 1 && num <= 5) {
    return num as MasteryLevel;
  }
  return fallback;
}

function normalizeSelectedLevels(raw: unknown): MasteryLevel[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<MasteryLevel>();
  for (const item of raw) {
    const num = typeof item === 'number' ? item : Number(item);
    if (Number.isInteger(num) && num >= 1 && num <= 5) {
      seen.add(num as MasteryLevel);
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}

export function normalizeConceptFilter(raw: unknown): ConceptFilterState {
  if (!raw || typeof raw !== 'object') {
    return cloneConceptFilter(DEFAULT_CONCEPT_FILTER);
  }
  const obj = raw as Record<string, unknown>;

  const flagColors = Array.isArray(obj.flagColors)
    ? Array.from(
        new Set(
          obj.flagColors
            .map((c) => (typeof c === 'string' ? c.trim().toLowerCase() : c))
            .filter(isFlagColor),
        ),
      )
    : [];

  let flagMode: FlagFilterMode =
    typeof obj.flagMode === 'string' && VALID_FLAG_MODES.has(obj.flagMode as FlagFilterMode)
      ? (obj.flagMode as FlagFilterMode)
      : 'any';
  if (flagMode === 'colors' && flagColors.length === 0) {
    flagMode = 'any';
  }

  const rawMastery =
    obj.mastery && typeof obj.mastery === 'object'
      ? (obj.mastery as Record<string, unknown>)
      : {};
  let masteryMode: MasteryFilterMode =
    typeof rawMastery.mode === 'string' &&
    VALID_MASTERY_MODES.has(rawMastery.mode as MasteryFilterMode)
      ? (rawMastery.mode as MasteryFilterMode)
      : 'any';
  const comparator: RatingComparator =
    typeof rawMastery.comparator === 'string' &&
    VALID_COMPARATORS.has(rawMastery.comparator as RatingComparator)
      ? (rawMastery.comparator as RatingComparator)
      : 'lte';
  const level = normalizeMasteryLevel(rawMastery.level, 3);
  const selectedLevels = normalizeSelectedLevels(rawMastery.selectedLevels);
  const includeUnassessed = Boolean(rawMastery.includeUnassessed);
  if (masteryMode === 'levels' && selectedLevels.length === 0 && !includeUnassessed) {
    masteryMode = 'any';
  }

  const priorities = Array.isArray(obj.priorities)
    ? Array.from(
        new Set(
          obj.priorities.filter(
            (p): p is Priority => typeof p === 'string' && VALID_PRIORITIES.has(p as Priority),
          ),
        ),
      )
    : [];

  const importanceTiers = Array.isArray(obj.importanceTiers)
    ? Array.from(
        new Set(
          obj.importanceTiers
            .map((t) => (typeof t === 'string' ? t.trim().toUpperCase() : t))
            .filter(
              (t): t is ImportanceTier =>
                typeof t === 'string' && VALID_IMPORTANCE_TIERS.has(t as ImportanceTier),
            ),
        ),
      ).sort((a, b) => IMPORTANCE_TIER_ORDER[a] - IMPORTANCE_TIER_ORDER[b])
    : [];

  const collectionIds = Array.isArray(obj.collectionIds)
    ? Array.from(
        new Set(
          obj.collectionIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0,
          ),
        ),
      )
    : [];

  const collectionMatchMode: 'any' | 'all' =
    obj.collectionMatchMode === 'all' ? 'all' : 'any';

  const signals = Array.isArray(obj.signals)
    ? Array.from(
        new Set(
          obj.signals.filter(
            (s): s is StudySignalFilter =>
              typeof s === 'string' && VALID_SIGNALS.has(s as StudySignalFilter),
          ),
        ),
      )
    : [];

  const query = typeof obj.query === 'string' ? obj.query : '';

  return {
    flagMode,
    flagColors: flagMode === 'colors' ? flagColors : [],
    mastery: {
      mode: masteryMode,
      comparator,
      level,
      selectedLevels,
      includeUnassessed,
    },
    priorities,
    importanceTiers,
    collectionIds,
    collectionMatchMode,
    signals,
    query,
  };
}

export function normalizeFilterPreset(raw: unknown): FilterPresetRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (!id || !name) return null;
  return {
    id,
    name: name.slice(0, 48),
    filter: normalizeConceptFilter(obj.filter),
    isBuiltIn: Boolean(obj.isBuiltIn),
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : undefined,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
  };
}

export function countActiveFacets(filter: ConceptFilterState): number {
  let count = 0;
  if (
    filter.flagMode === 'any_flagged' ||
    filter.flagMode === 'unflagged' ||
    (filter.flagMode === 'colors' && filter.flagColors.length > 0)
  ) {
    count++;
  }
  if (
    filter.mastery.mode === 'comparator' ||
    filter.mastery.mode === 'unassessed_only' ||
    (filter.mastery.mode === 'levels' &&
      ((filter.mastery.selectedLevels?.length ?? 0) > 0 || filter.mastery.includeUnassessed))
  ) {
    count++;
  }
  if (filter.priorities.length > 0) {
    count++;
  }
  if ((filter.importanceTiers?.length ?? 0) > 0) {
    count++;
  }
  if (filter.collectionIds.length > 0) {
    count++;
  }
  if (filter.signals.length > 0) {
    count++;
  }
  if (filter.query.trim().length > 0) {
    count++;
  }
  return count;
}

export function isFilterActive(filter: ConceptFilterState): boolean {
  return countActiveFacets(filter) > 0;
}

export function legacyMasteryFilterToState(
  rawLegacy: MasteryFilter,
  allCollectionIds?: string[],
): ConceptFilterState {
  const legacy = normalizeMasteryFilter(rawLegacy);
  const base = cloneConceptFilter(DEFAULT_CONCEPT_FILTER);
  switch (legacy) {
    case 'all':
      return base;
    case 'weak':
      base.mastery = {
        mode: 'comparator',
        comparator: 'lte',
        level: 3,
        includeUnassessed: false,
      };
      return base;
    case 'proficient':
      base.mastery = {
        mode: 'comparator',
        comparator: 'gte',
        level: 4,
        includeUnassessed: false,
      };
      return base;
    case 'flagged':
      base.flagMode = 'any_flagged';
      return base;
    case 'collected':
      if (allCollectionIds && allCollectionIds.length > 0) {
        base.collectionIds = [...allCollectionIds];
        base.collectionMatchMode = 'any';
      }
      return base;
    case 'unassessed':
      base.mastery = {
        mode: 'unassessed_only',
        comparator: 'lte',
        level: 3,
        includeUnassessed: true,
      };
      return base;
    case 'level_1':
    case 'level_2':
    case 'level_3':
    case 'level_4':
    case 'level_5': {
      const level = Number(legacy.slice('level_'.length)) as MasteryLevel;
      base.mastery = {
        mode: 'comparator',
        comparator: 'eq',
        level,
        includeUnassessed: false,
      };
      return base;
    }
  }
}

function matchesFlagFacet(flag: FlagColor | null, filter: ConceptFilterState): boolean {
  switch (filter.flagMode) {
    case 'any':
      return true;
    case 'any_flagged':
      return flag !== null;
    case 'unflagged':
      return flag === null;
    case 'colors':
      if (filter.flagColors.length === 0) return true;
      return flag !== null && filter.flagColors.includes(flag);
  }
}

function matchesMasteryFacet(score: number, mastery: ConceptMasteryFilter): boolean {
  if (mastery.mode === 'any') return true;
  if (mastery.mode === 'unassessed_only') return score === 0;
  if (mastery.mode === 'levels') {
    const selected = mastery.selectedLevels ?? [];
    if (selected.length === 0 && !mastery.includeUnassessed) return true;
    if (score === 0) return mastery.includeUnassessed;
    return selected.includes(score as MasteryLevel);
  }
  // comparator mode
  if (score === 0) return mastery.includeUnassessed;
  switch (mastery.comparator) {
    case 'gte':
      return score >= mastery.level;
    case 'lte':
      return score <= mastery.level;
    case 'eq':
      return score === mastery.level;
  }
}

function matchesPriorityFacet(
  priority: Priority | undefined,
  priorities: readonly Priority[],
): boolean {
  if (priorities.length === 0) return true;
  return priority !== undefined && priorities.includes(priority);
}

function resolveImportanceTierFromEnv(
  conceptId: string,
  env: ConceptFilterEnv,
  priority: Priority | undefined,
): ImportanceTier | undefined {
  const explicit = env.getImportanceTier?.(conceptId);
  if (explicit) return explicit;
  if (priority === 'core') return 'A';
  if (priority === 'important') return 'B';
  if (priority === 'background') return 'D';
  return undefined;
}

function matchesImportanceTierFacet(
  tier: ImportanceTier | undefined,
  tiers: readonly ImportanceTier[] | undefined,
): boolean {
  if (!tiers || tiers.length === 0) return true;
  return tier !== undefined && tiers.includes(tier);
}

function matchesCollectionFacet(
  conceptCols: readonly string[],
  selectedCols: readonly string[],
  matchMode: 'any' | 'all',
): boolean {
  if (selectedCols.length === 0) return true;
  if (conceptCols.length === 0) return false;
  if (matchMode === 'all') {
    for (let i = 0; i < selectedCols.length; i++) {
      if (!conceptCols.includes(selectedCols[i])) return false;
    }
    return true;
  }
  for (let i = 0; i < selectedCols.length; i++) {
    if (conceptCols.includes(selectedCols[i])) return true;
  }
  return false;
}

function matchesQueryFacet(
  conceptId: string,
  normalizedQuery: string,
  env: ConceptFilterEnv,
): boolean {
  if (!normalizedQuery) return true;
  if (env.matchesQuery) {
    return env.matchesQuery(conceptId, normalizedQuery);
  }
  if (env.getSearchText) {
    return env.getSearchText(conceptId).toLowerCase().includes(normalizedQuery);
  }
  return conceptId.toLowerCase().includes(normalizedQuery);
}

export function evaluateConceptFilter(
  conceptId: string,
  filter: ConceptFilterState,
  env: ConceptFilterEnv,
): boolean {
  const flag = env.getFlag(conceptId);
  if (!matchesFlagFacet(flag, filter)) return false;

  const score = masteryToScore(normalizeMasteryStatus(env.getStatus(conceptId)));
  if (!matchesMasteryFacet(score, filter.mastery)) return false;

  if (filter.priorities.length > 0) {
    if (!matchesPriorityFacet(env.getPriority(conceptId), filter.priorities)) {
      return false;
    }
  }

  if ((filter.importanceTiers?.length ?? 0) > 0) {
    const tier = resolveImportanceTierFromEnv(conceptId, env, env.getPriority(conceptId));
    if (!matchesImportanceTierFacet(tier, filter.importanceTiers)) {
      return false;
    }
  }

  if (filter.collectionIds.length > 0) {
    const colIds = env.getCollectionIds(conceptId);
    if (!matchesCollectionFacet(colIds, filter.collectionIds, filter.collectionMatchMode)) {
      return false;
    }
  }

  if (filter.signals.length > 0) {
    for (let i = 0; i < filter.signals.length; i++) {
      const sig = filter.signals[i];
      if (sig === 'has_note' && env.getNote(conceptId).trim().length === 0) return false;
      if (sig === 'has_wrong' && !env.hasUnresolvedWrong(conceptId)) return false;
      if (sig === 'fsrs_due' && !env.isFsrsDue(conceptId)) return false;
    }
  }

  const normalizedQuery = filter.query.trim().toLowerCase();
  if (normalizedQuery && !matchesQueryFacet(conceptId, normalizedQuery, env)) {
    return false;
  }

  return true;
}

// 32-bit bitmask layout for single-pass O(N) disjunctive facet counting
const BIT_FLAG = 1 << 0;
const BIT_MASTERY = 1 << 1;
const BIT_PRIORITY = 1 << 2;
const BIT_COLLECTION = 1 << 3;
const BIT_QUERY = 1 << 4;
const BIT_SIG_NOTE = 1 << 5;
const BIT_SIG_WRONG = 1 << 6;
const BIT_SIG_DUE = 1 << 7;
const BIT_IMPORTANCE = 1 << 8;
const ALL_BITS =
  BIT_FLAG |
  BIT_MASTERY |
  BIT_PRIORITY |
  BIT_COLLECTION |
  BIT_QUERY |
  BIT_SIG_NOTE |
  BIT_SIG_WRONG |
  BIT_SIG_DUE |
  BIT_IMPORTANCE;

const MASK_WITHOUT_FLAG = ALL_BITS & ~BIT_FLAG;
const MASK_WITHOUT_MASTERY = ALL_BITS & ~BIT_MASTERY;
const MASK_WITHOUT_PRIORITY = ALL_BITS & ~BIT_PRIORITY;
const MASK_WITHOUT_IMPORTANCE = ALL_BITS & ~BIT_IMPORTANCE;
const MASK_WITHOUT_COLLECTION = ALL_BITS & ~BIT_COLLECTION;
const MASK_WITHOUT_SIG_NOTE = ALL_BITS & ~BIT_SIG_NOTE;
const MASK_WITHOUT_SIG_WRONG = ALL_BITS & ~BIT_SIG_WRONG;
const MASK_WITHOUT_SIG_DUE = ALL_BITS & ~BIT_SIG_DUE;

/**
 * Single-pass O(N) 32-bit bitmask facet counter.
 * Each facet displays counts under all OTHER active facets (disjunctive facet counting),
 * while collection counts switch to conjunctive counts when `collectionMatchMode === 'all'`.
 */
export function computeFacetCounts(
  conceptIds: readonly string[],
  filter: ConceptFilterState,
  env: ConceptFilterEnv,
): FacetCounts {
  const flagColors = createEmptyFlagCounts();
  let anyFlagged = 0;
  let unflagged = 0;

  const masteryLevels: Record<MasteryLevel, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };
  let unassessed = 0;
  let hiddenUnassessedCount = 0;

  const priorities: Record<Priority, number> = {
    core: 0,
    important: 0,
    background: 0,
  };

  const importanceTiers: Record<ImportanceTier, number> = {
    S: 0,
    A: 0,
    B: 0,
    C: 0,
    D: 0,
  };

  const signals: Record<StudySignalFilter, number> = {
    has_note: 0,
    has_wrong: 0,
    fsrs_due: 0,
  };

  const collectionIds: Record<string, number> = {};
  for (const cid of filter.collectionIds) {
    collectionIds[cid] = 0;
  }

  let matched = 0;

  const normalizedQuery = filter.query.trim().toLowerCase();
  const requireNote = filter.signals.includes('has_note');
  const requireWrong = filter.signals.includes('has_wrong');
  const requireDue = filter.signals.includes('fsrs_due');
  const trackHiddenUnassessed =
    (filter.mastery.mode === 'comparator' ||
      (filter.mastery.mode === 'levels' && (filter.mastery.selectedLevels?.length ?? 0) > 0)) &&
    !filter.mastery.includeUnassessed;

  for (let i = 0; i < conceptIds.length; i++) {
    const cid = conceptIds[i];
    const flag = env.getFlag(cid);
    const score = masteryToScore(normalizeMasteryStatus(env.getStatus(cid)));
    const priority = env.getPriority(cid);
    const importanceTier = resolveImportanceTierFromEnv(cid, env, priority);
    const colList = env.getCollectionIds(cid);
    const hasNote = env.getNote(cid).trim().length > 0;
    const hasWrong = env.hasUnresolvedWrong(cid);
    const isDue = env.isFsrsDue(cid);

    let mask = 0;
    if (matchesFlagFacet(flag, filter)) mask |= BIT_FLAG;
    if (matchesMasteryFacet(score, filter.mastery)) mask |= BIT_MASTERY;
    if (matchesPriorityFacet(priority, filter.priorities)) mask |= BIT_PRIORITY;
    if (matchesImportanceTierFacet(importanceTier, filter.importanceTiers)) {
      mask |= BIT_IMPORTANCE;
    }
    if (matchesCollectionFacet(colList, filter.collectionIds, filter.collectionMatchMode)) {
      mask |= BIT_COLLECTION;
    }
    if (!normalizedQuery || matchesQueryFacet(cid, normalizedQuery, env)) mask |= BIT_QUERY;
    if (!requireNote || hasNote) mask |= BIT_SIG_NOTE;
    if (!requireWrong || hasWrong) mask |= BIT_SIG_WRONG;
    if (!requireDue || isDue) mask |= BIT_SIG_DUE;

    if (mask === ALL_BITS) {
      matched++;
    }

    if ((mask & MASK_WITHOUT_FLAG) === MASK_WITHOUT_FLAG) {
      if (flag !== null) {
        anyFlagged++;
        flagColors[flag]++;
      } else {
        unflagged++;
      }
    }

    if ((mask & MASK_WITHOUT_MASTERY) === MASK_WITHOUT_MASTERY) {
      if (score === 0) {
        unassessed++;
        if (trackHiddenUnassessed) {
          hiddenUnassessedCount++;
        }
      } else {
        masteryLevels[score as MasteryLevel]++;
      }
    }

    if ((mask & MASK_WITHOUT_PRIORITY) === MASK_WITHOUT_PRIORITY && priority) {
      priorities[priority]++;
    }

    if ((mask & MASK_WITHOUT_IMPORTANCE) === MASK_WITHOUT_IMPORTANCE && importanceTier) {
      importanceTiers[importanceTier]++;
    }

    if (hasNote && (mask & MASK_WITHOUT_SIG_NOTE) === MASK_WITHOUT_SIG_NOTE) {
      signals.has_note++;
    }
    if (hasWrong && (mask & MASK_WITHOUT_SIG_WRONG) === MASK_WITHOUT_SIG_WRONG) {
      signals.has_wrong++;
    }
    if (isDue && (mask & MASK_WITHOUT_SIG_DUE) === MASK_WITHOUT_SIG_DUE) {
      signals.fsrs_due++;
    }

    const colEligible =
      filter.collectionMatchMode === 'all'
        ? mask === ALL_BITS
        : (mask & MASK_WITHOUT_COLLECTION) === MASK_WITHOUT_COLLECTION;
    if (colEligible && colList.length > 0) {
      for (let j = 0; j < colList.length; j++) {
        const colId = colList[j];
        collectionIds[colId] = (collectionIds[colId] ?? 0) + 1;
      }
    }
  }

  // Ensure every flag key exists in output
  for (const color of FLAG_COLORS) {
    if (flagColors[color] === undefined) flagColors[color] = 0;
  }

  return {
    total: conceptIds.length,
    matched,
    flagColors,
    anyFlagged,
    unflagged,
    masteryLevels,
    unassessed,
    hiddenUnassessedCount,
    priorities,
    importanceTiers,
    signals,
    collectionIds,
  };
}
