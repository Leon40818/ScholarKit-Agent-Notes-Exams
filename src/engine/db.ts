import Dexie, { type Table } from 'dexie';
import type { MasteryStatus } from '@schema/index';
import { FLAG_COLORS, normalizeFlagColor, type FlagColor } from '@/lib/flags';
import { normalizeMasteryStatus } from '@/lib/mastery';

export { FLAG_COLORS, normalizeFlagColor, type FlagColor };

export type ConfidenceLevel = 'sure' | 'unsure' | 'guess';

export interface ConceptAnnotationRecord {
  id: string;
  quote?: string;
  question?: string;
  answerExcerpt: string;
  sourceThreadId?: string;
  createdAt: string;
}

export interface ConceptProgressRecord {
  key: string; // `${courseId}:${conceptId}`
  courseId: string;
  conceptId: string;
  status: MasteryStatus;
  note: string;
  flagColor?: FlagColor | null;
  flagged?: boolean;
  annotations?: ConceptAnnotationRecord[];
  updatedAt: string;
}

export type CollectionAccent = 'primary' | 'core' | 'warn' | 'ok' | 'l4';

export interface ConceptCollectionRecord {
  id: string; // `${courseId}:${slugOrId}` (default collection id: `${courseId}:default`)
  courseId: string;
  name: string; // default: '重点收藏'
  accent?: CollectionAccent;
  conceptIds: string[];
  isDefault?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoredFsrsCard {
  id: string; // `${courseId}:${cardType}:${refId}`
  courseId: string;
  cardType: 'concept' | 'cloze' | 'question';
  refId: string;
  conceptId: string;
  moduleId?: string;
  moduleIds?: string[];
  title: string;
  frontHtml: string;
  backHtml: string;
  dueAt: number;
  reps: number;
  lapses: number;
  cardJson: string; // serialized ts-fsrs Card
  updatedAt: string;
}

export interface QuestionResponse {
  questionId: string;
  selectedKeys?: string[];
  eliminatedKeys?: string[];
  fillText?: string;
  blankValues?: Record<string, string>;
  blankResults?: Record<string, boolean>;
  draftText?: string;
  checkedRubricIds?: string[];
  partDrafts?: Record<string, string>;
  partBlankValues?: Record<string, Record<string, string>>;
  partBlankResults?: Record<string, Record<string, boolean>>;
  partFillValues?: Record<string, string>;
  partCheckedRubricIds?: Record<string, string[]>;
  partEarnedMarks?: Record<string, number>;
  flagged?: boolean;
  confidence?: ConfidenceLevel;
  submitted?: boolean;
  isCorrect?: boolean;
  earnedMarks?: number;
  timeSpentSec?: number;
}

export interface ExamAttemptRecord {
  id: string;
  examId: string;
  courseId: string;
  mode: 'practice' | 'exam';
  startedAt: string;
  finishedAt?: string;
  elapsedSec: number;
  responses: Record<string, QuestionResponse>;
  earnedMarks: number;
  totalMarks: number;
}

export interface WrongItemRecord {
  id: string; // `${courseId}:${examId}:${questionId}`
  courseId: string;
  examId: string;
  questionId: string;
  conceptIds: string[];
  wrongCount: number;
  lowConfidenceCount: number;
  lastTriggeredAt: string;
  resolved: boolean;
}

export interface ExamDraftRecord {
  id: string; // `${courseId}:${examId}`
  courseId: string;
  examId: string;
  mode: 'practice' | 'exam';
  currentIndex: number;
  elapsedSec: number;
  hideTimer?: boolean;
  scratchpadText: string;
  responses: Record<string, QuestionResponse>;
  attemptId: string;
  startedAt: string;
  updatedAt: string;
}

export interface ReadingPositionRecord {
  key: string; // `${courseId}:${moduleId}`
  courseId: string;
  moduleId: string;
  scrollY: number;
  scrollPct: number;
  anchorId?: string;
  anchorTitle?: string;
  updatedAt: string;
}

export interface AiMessageCitedConcept {
  conceptId: string;
  titleZh: string;
  titleEn: string;
  moduleId: string;
}

export type AiMessageKind = 'message' | 'context_divider';

export interface AiMessageTelemetry {
  ttftMs?: number | null;
  totalMs?: number;
  thinkingMs?: number | null;
  outputChars?: number;
  estimatedOutputTokens?: number;
  tokensPerSec?: number | null;
  promptTokens?: number;
  completionTokens?: number;
  usedFallback?: boolean;
  usedKeyLabel?: string;
}

export interface AiMessageErrorInfo {
  category: string;
  title: string;
  detail: string;
  status?: number;
  suggestOpenSettings?: boolean;
}

export interface AiQuotedExcerpt {
  id: string;
  sourceMessageId: string;
  sourceRole: 'assistant' | 'user';
  turnIndex?: number;
  excerpt: string;
}

export interface AiMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  kind?: AiMessageKind;
  modelName?: string;
  providerLabel?: string;
  telemetry?: AiMessageTelemetry;
  errorInfo?: AiMessageErrorInfo;
  reasoning?: string;
  citedConcepts?: AiMessageCitedConcept[];
  injectedMemoryIds?: string[];
  contextLabel?: string;
  promptModeId?: string;
  diagnosticsSummary?: string;
  selectedQuote?: string;
  quotedExcerpts?: AiQuotedExcerpt[];
  anchorConceptId?: string;
  error?: string;
  createdAt: number;
}

export type AiTurnMessage = AiMessageRecord;

export interface AiThreadRecord {
  id: string;
  courseId: string;
  title: string;
  anchorConceptId?: string;
  anchorExamId?: string;
  anchorQuestionId?: string;
  pinnedConceptIds?: string[];
  promptModeId?: string;
  pinned?: boolean;
  messages: AiMessageRecord[];
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}

export type AiMemoryKind = 'preference' | 'misconception' | 'mnemonic' | 'exam_focus';

export const GLOBAL_MEMORY_COURSE_ID = '__global__';

export interface AiMemoryRecord {
  id: string;
  /** `'__global__'` is strictly restricted to `kind === 'preference'`. */
  courseId: string;
  kind: AiMemoryKind;
  title: string;
  content: string;
  conceptIds: string[];
  tags: string[];
  sourceThreadId?: string;
  pinned: boolean;
  enabled: boolean;
  useCount: number;
  lastUsedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface UserSettingRecord {
  key: string;
  scope: string;
  kind: string;
  updatedAt: string;
  valueJson: string;
}

export type ProgressSectionKey =
  | 'mastery_notes'
  | 'flags_collections'
  | 'wrong_exams'
  | 'fsrs'
  | 'ai_memories_presets'
  | 'ai_threads';

export const ALL_PROGRESS_SECTIONS: readonly ProgressSectionKey[] = [
  'mastery_notes',
  'flags_collections',
  'wrong_exams',
  'fsrs',
  'ai_memories_presets',
  'ai_threads',
] as const;

export const TIER1_PROGRESS_SECTIONS: readonly ProgressSectionKey[] = [
  'mastery_notes',
  'flags_collections',
  'wrong_exams',
  'fsrs',
  'ai_memories_presets',
] as const;

const VALID_SECTION_SET = new Set<string>(ALL_PROGRESS_SECTIONS);

export function isProgressSectionKey(raw: unknown): raw is ProgressSectionKey {
  return typeof raw === 'string' && VALID_SECTION_SET.has(raw);
}

export interface ProgressLoadOptions {
  /** Default false so Tier-1 snapshots stay lightweight and never touch LS_FALLBACK_KEY with threads. */
  includeAiThreads?: boolean;
  sections?: ProgressSectionKey[];
  courseId?: string;
  stripReasoning?: boolean;
  conceptIdsFilter?: string[];
  filterDescription?: string;
}

export interface ProgressSnapshot {
  schemaVersion: 1;
  exportedAt: string;
  includedSections?: ProgressSectionKey[];
  exportedCourseId?: string;
  conceptIdsFilter?: string[];
  filterDescription?: string;
  conceptProgress: ConceptProgressRecord[];
  fsrsCards: StoredFsrsCard[];
  examAttempts: ExamAttemptRecord[];
  wrongItems: WrongItemRecord[];
  examDrafts?: ExamDraftRecord[];
  readingPositions?: ReadingPositionRecord[];
  collections?: ConceptCollectionRecord[];
  aiMemories?: AiMemoryRecord[];
  userSettings?: UserSettingRecord[];
  aiThreads?: AiThreadRecord[];
}

export type ProgressImportSnapshot = Partial<
  Omit<ProgressSnapshot, 'schemaVersion' | 'exportedAt'>
> & {
  schemaVersion: 1;
  exportedAt?: string;
};

class ScholarKitDB extends Dexie {
  conceptProgress!: Table<ConceptProgressRecord, string>;
  fsrsCards!: Table<StoredFsrsCard, string>;
  examAttempts!: Table<ExamAttemptRecord, string>;
  wrongItems!: Table<WrongItemRecord, string>;
  examDrafts!: Table<ExamDraftRecord, string>;
  readingPositions!: Table<ReadingPositionRecord, string>;
  collections!: Table<ConceptCollectionRecord, string>;
  aiThreads!: Table<AiThreadRecord, string>;
  aiMemories!: Table<AiMemoryRecord, string>;
  userSettings!: Table<UserSettingRecord, string>;

  constructor() {
    super('ScholarKitLocalDB');
    this.version(1).stores({
      conceptProgress: 'key, courseId, conceptId, status',
      fsrsCards: 'id, courseId, cardType, conceptId, dueAt',
      examAttempts: 'id, examId, courseId, startedAt',
      wrongItems: 'id, courseId, examId, resolved',
    });
    this.version(2).stores({
      conceptProgress: 'key, courseId, conceptId, status',
      fsrsCards: 'id, courseId, cardType, conceptId, dueAt',
      examAttempts: 'id, examId, courseId, startedAt',
      wrongItems: 'id, courseId, examId, resolved',
      examDrafts: 'id, courseId, examId, updatedAt',
      readingPositions: 'key, courseId, moduleId, updatedAt',
    });
    this.version(3).stores({
      conceptProgress: 'key, courseId, conceptId, status',
      fsrsCards: 'id, courseId, cardType, conceptId, dueAt',
      examAttempts: 'id, examId, courseId, startedAt',
      wrongItems: 'id, courseId, examId, resolved',
      examDrafts: 'id, courseId, examId, updatedAt',
      readingPositions: 'key, courseId, moduleId, updatedAt',
      collections: 'id, courseId, updatedAt',
    });
    // Version 4: ZERO boolean indexes; adds Tier-2 aiThreads + Tier-1 aiMemories & userSettings
    this.version(4)
      .stores({
        conceptProgress: 'key, courseId, conceptId, status',
        fsrsCards: 'id, courseId, cardType, conceptId, dueAt',
        examAttempts: 'id, examId, courseId, startedAt',
        wrongItems: 'id, courseId, examId',
        examDrafts: 'id, courseId, examId, updatedAt',
        readingPositions: 'key, courseId, moduleId, updatedAt',
        collections: 'id, courseId, updatedAt',
        aiThreads: 'id, courseId, [courseId+updatedAt], updatedAt, anchorConceptId',
        aiMemories: 'id, courseId, kind, updatedAt',
        userSettings: 'key, scope, kind, updatedAt',
      })
      .upgrade((tx) => {
        return tx
          .table('conceptProgress')
          .toCollection()
          .modify((rec: ConceptProgressRecord) => {
            const flagColor = normalizeFlagColor(rec.flagColor, rec.flagged);
            rec.flagColor = flagColor;
            rec.flagged = Boolean(flagColor);
            rec.status = normalizeMasteryStatus(rec.status);
          });
      });
  }
}

export const db = new ScholarKitDB();
db.on('versionchange', () => {
  db.close();
});

export const LS_FALLBACK_KEY = 'scholarkit:fallback-state:v1';
const LS_EXAM_DRAFTS_KEY = 'scholarkit:exam-drafts:v1';
const LS_READING_POS_KEY = 'scholarkit:reading-positions:v1';
const LS_COLLECTIONS_KEY = 'scholarkit:collections:v1';

// In-memory Tier-2 fallback when IndexedDB is unavailable (e.g. restricted browsers / Node tests).
// Tier-2 aiThreads NEVER write to LS_FALLBACK_KEY or any Web Storage key.
const memoryAiThreadsStore = new Map<string, AiThreadRecord>();

const MAX_FULL_REASONING_TURNS = 10;

const VALID_COLLECTION_ACCENTS = new Set<CollectionAccent>([
  'primary',
  'core',
  'warn',
  'ok',
  'l4',
]);

const VALID_MEMORY_KINDS = new Set<AiMemoryKind>([
  'preference',
  'misconception',
  'mnemonic',
  'exam_focus',
]);

function hasLocalStorage(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null;
  } catch {
    return false;
  }
}

export async function requestDurableBrowserStorage(): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
    const already = await navigator.storage.persisted?.();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export function normalizeConceptAnnotationRecord(
  raw: unknown,
): ConceptAnnotationRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const answerExcerpt = typeof obj.answerExcerpt === 'string' ? obj.answerExcerpt.trim() : '';
  if (!id || !answerExcerpt) return null;

  const quote =
    typeof obj.quote === 'string' && obj.quote.trim().length > 0
      ? obj.quote.trim().slice(0, 600)
      : undefined;
  const question =
    typeof obj.question === 'string' && obj.question.trim().length > 0
      ? obj.question.trim().slice(0, 400)
      : undefined;
  const sourceThreadId =
    typeof obj.sourceThreadId === 'string' && obj.sourceThreadId.trim().length > 0
      ? obj.sourceThreadId.trim()
      : undefined;
  const createdAt =
    typeof obj.createdAt === 'string' && obj.createdAt.trim().length > 0
      ? obj.createdAt.trim()
      : new Date().toISOString();

  const normalized: ConceptAnnotationRecord = {
    id: id.slice(0, 120),
    answerExcerpt: answerExcerpt.slice(0, 2000),
    createdAt,
  };
  if (quote !== undefined) normalized.quote = quote;
  if (question !== undefined) normalized.question = question;
  if (sourceThreadId !== undefined) normalized.sourceThreadId = sourceThreadId;
  return normalized;
}

export function normalizeConceptAnnotations(
  raw: unknown,
): ConceptAnnotationRecord[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const byId = new Map<string, ConceptAnnotationRecord>();
  for (const item of raw) {
    const normalized = normalizeConceptAnnotationRecord(item);
    if (!normalized) continue;
    byId.set(normalized.id, normalized);
  }
  if (byId.size === 0) return undefined;
  return Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function annotationsEqual(
  a: ConceptAnnotationRecord[] | undefined,
  b: ConceptAnnotationRecord[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.quote !== y.quote ||
      x.question !== y.question ||
      x.answerExcerpt !== y.answerExcerpt ||
      x.sourceThreadId !== y.sourceThreadId ||
      x.createdAt !== y.createdAt
    ) {
      return false;
    }
  }
  return true;
}

export function mergeConceptAnnotations(
  localAnns?: readonly ConceptAnnotationRecord[],
  incomingAnns?: readonly ConceptAnnotationRecord[],
): ConceptAnnotationRecord[] | undefined {
  const byId = new Map<string, ConceptAnnotationRecord>();
  for (const item of localAnns ?? []) {
    const norm = normalizeConceptAnnotationRecord(item);
    if (norm) byId.set(norm.id, norm);
  }
  for (const item of incomingAnns ?? []) {
    const norm = normalizeConceptAnnotationRecord(item);
    if (norm) byId.set(norm.id, norm);
  }
  if (byId.size === 0) return undefined;
  return Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function normalizeConceptProgressRecord(
  rec: ConceptProgressRecord,
): ConceptProgressRecord {
  const status = normalizeMasteryStatus(rec.status);
  const flagColor = normalizeFlagColor(rec.flagColor, rec.flagged);
  const flagged = Boolean(flagColor);
  const note = typeof rec.note === 'string' ? rec.note : '';
  const annotations =
    rec.annotations !== undefined ? normalizeConceptAnnotations(rec.annotations) : undefined;

  if (
    status === rec.status &&
    flagColor === rec.flagColor &&
    flagged === rec.flagged &&
    note === rec.note &&
    annotationsEqual(annotations, rec.annotations)
  ) {
    return rec;
  }
  const next: ConceptProgressRecord = {
    ...rec,
    status,
    note,
    flagColor,
    flagged,
  };
  if (annotations && annotations.length > 0) {
    next.annotations = annotations;
  } else {
    delete next.annotations;
  }
  return next;
}

function normalizeCollectionRecord(rec: ConceptCollectionRecord): ConceptCollectionRecord {
  const uniqueConceptIds = Array.from(
    new Set(
      (Array.isArray(rec.conceptIds) ? rec.conceptIds : []).filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      ),
    ),
  );
  const accent: CollectionAccent =
    rec.accent && VALID_COLLECTION_ACCENTS.has(rec.accent) ? rec.accent : 'primary';
  const nowIso = new Date().toISOString();
  return {
    id: rec.id,
    courseId: rec.courseId,
    name: typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : '重点收藏',
    accent,
    conceptIds: uniqueConceptIds,
    isDefault: Boolean(rec.isDefault || rec.id === `${rec.courseId}:default`),
    createdAt: rec.createdAt || nowIso,
    updatedAt: rec.updatedAt || nowIso,
  };
}

const MAX_QUOTED_EXCERPTS_PER_MESSAGE = 6;
const MAX_QUOTED_EXCERPT_CHARS = 1800;

export function normalizeAiMessageRecord(raw: unknown): AiMessageRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  const role = obj.role === 'user' || obj.role === 'assistant' ? obj.role : null;
  if (!id || !role) return null;

  const citedConcepts = Array.isArray(obj.citedConcepts)
    ? obj.citedConcepts
        .filter((c): c is AiMessageCitedConcept => {
          if (!c || typeof c !== 'object') return false;
          const item = c as Record<string, unknown>;
          return (
            typeof item.conceptId === 'string' &&
            typeof item.titleZh === 'string' &&
            typeof item.titleEn === 'string' &&
            typeof item.moduleId === 'string'
          );
        })
        .map((c) => ({
          conceptId: c.conceptId,
          titleZh: c.titleZh,
          titleEn: c.titleEn,
          moduleId: c.moduleId,
        }))
    : undefined;

  const injectedMemoryIds = Array.isArray(obj.injectedMemoryIds)
    ? Array.from(
        new Set(
          obj.injectedMemoryIds.filter(
            (m): m is string => typeof m === 'string' && m.trim().length > 0,
          ),
        ),
      )
    : undefined;

  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
      ? obj.createdAt
      : Date.now();

  const msg: AiMessageRecord = {
    id,
    role,
    content: typeof obj.content === 'string' ? obj.content : '',
    createdAt,
  };
  if (typeof obj.reasoning === 'string' && obj.reasoning.length > 0) {
    msg.reasoning = obj.reasoning;
  }
  if (citedConcepts && citedConcepts.length > 0) {
    msg.citedConcepts = citedConcepts;
  }
  if (injectedMemoryIds && injectedMemoryIds.length > 0) {
    msg.injectedMemoryIds = injectedMemoryIds;
  }
  if (typeof obj.contextLabel === 'string' && obj.contextLabel.trim()) {
    msg.contextLabel = obj.contextLabel.trim();
  }
  if (typeof obj.promptModeId === 'string' && obj.promptModeId.trim()) {
    msg.promptModeId = obj.promptModeId.trim();
  }
  if (typeof obj.diagnosticsSummary === 'string' && obj.diagnosticsSummary.trim()) {
    msg.diagnosticsSummary = obj.diagnosticsSummary.trim();
  }
  if (typeof obj.selectedQuote === 'string' && obj.selectedQuote.trim()) {
    msg.selectedQuote = obj.selectedQuote.trim().slice(0, 1200);
  }
  if (Array.isArray(obj.quotedExcerpts)) {
    const seenQuoteKeys = new Set<string>();
    const normalizedQuotes: AiQuotedExcerpt[] = [];
    for (const rawItem of obj.quotedExcerpts) {
      if (normalizedQuotes.length >= MAX_QUOTED_EXCERPTS_PER_MESSAGE) break;
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      const sourceMessageId =
        typeof item.sourceMessageId === 'string' ? item.sourceMessageId.trim().slice(0, 120) : '';
      const excerpt =
        typeof item.excerpt === 'string'
          ? item.excerpt.trim().slice(0, MAX_QUOTED_EXCERPT_CHARS)
          : '';
      if (!sourceMessageId || !excerpt) continue;
      const dedupKey = `${sourceMessageId}\u0000${excerpt}`;
      if (seenQuoteKeys.has(dedupKey)) continue;
      seenQuoteKeys.add(dedupKey);
      const quoteId =
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 120)
          : `qte-${normalizedQuotes.length + 1}`;
      const sourceRole: 'assistant' | 'user' =
        item.sourceRole === 'user' ? 'user' : 'assistant';
      const normalizedQuote: AiQuotedExcerpt = {
        id: quoteId,
        sourceMessageId,
        sourceRole,
        excerpt,
      };
      if (
        typeof item.turnIndex === 'number' &&
        Number.isFinite(item.turnIndex) &&
        item.turnIndex > 0
      ) {
        normalizedQuote.turnIndex = Math.floor(item.turnIndex);
      }
      normalizedQuotes.push(normalizedQuote);
    }
    if (normalizedQuotes.length > 0) {
      msg.quotedExcerpts = normalizedQuotes;
    }
  }
  if (typeof obj.anchorConceptId === 'string' && obj.anchorConceptId.trim()) {
    msg.anchorConceptId = obj.anchorConceptId.trim();
  }
  if (typeof obj.error === 'string' && obj.error.trim()) {
    msg.error = obj.error.trim();
  }
  if (obj.kind === 'context_divider' || obj.kind === 'message') {
    msg.kind = obj.kind;
  }
  if (typeof obj.modelName === 'string' && obj.modelName.trim()) {
    msg.modelName = obj.modelName.trim().slice(0, 120);
  }
  if (typeof obj.providerLabel === 'string' && obj.providerLabel.trim()) {
    msg.providerLabel = obj.providerLabel.trim().slice(0, 80);
  }
  if (obj.telemetry && typeof obj.telemetry === 'object' && !Array.isArray(obj.telemetry)) {
    const rawTel = obj.telemetry as Record<string, unknown>;
    const tel: AiMessageTelemetry = {};
    if (rawTel.ttftMs === null || (typeof rawTel.ttftMs === 'number' && Number.isFinite(rawTel.ttftMs))) {
      tel.ttftMs = rawTel.ttftMs;
    }
    if (typeof rawTel.totalMs === 'number' && Number.isFinite(rawTel.totalMs)) {
      tel.totalMs = rawTel.totalMs;
    }
    if (
      rawTel.thinkingMs === null ||
      (typeof rawTel.thinkingMs === 'number' && Number.isFinite(rawTel.thinkingMs))
    ) {
      tel.thinkingMs = rawTel.thinkingMs;
    }
    if (typeof rawTel.outputChars === 'number' && Number.isFinite(rawTel.outputChars)) {
      tel.outputChars = rawTel.outputChars;
    }
    if (
      typeof rawTel.estimatedOutputTokens === 'number' &&
      Number.isFinite(rawTel.estimatedOutputTokens)
    ) {
      tel.estimatedOutputTokens = rawTel.estimatedOutputTokens;
    }
    if (
      rawTel.tokensPerSec === null ||
      (typeof rawTel.tokensPerSec === 'number' && Number.isFinite(rawTel.tokensPerSec))
    ) {
      tel.tokensPerSec = rawTel.tokensPerSec;
    }
    if (typeof rawTel.promptTokens === 'number' && Number.isFinite(rawTel.promptTokens)) {
      tel.promptTokens = rawTel.promptTokens;
    }
    if (typeof rawTel.completionTokens === 'number' && Number.isFinite(rawTel.completionTokens)) {
      tel.completionTokens = rawTel.completionTokens;
    }
    if (typeof rawTel.usedFallback === 'boolean') {
      tel.usedFallback = rawTel.usedFallback;
    }
    if (typeof rawTel.usedKeyLabel === 'string' && rawTel.usedKeyLabel.trim()) {
      tel.usedKeyLabel = rawTel.usedKeyLabel.trim().slice(0, 64);
    }
    if (Object.keys(tel).length > 0) {
      msg.telemetry = tel;
    }
  }
  if (obj.errorInfo && typeof obj.errorInfo === 'object' && !Array.isArray(obj.errorInfo)) {
    const rawErr = obj.errorInfo as Record<string, unknown>;
    const category = typeof rawErr.category === 'string' ? rawErr.category.trim() : '';
    const title = typeof rawErr.title === 'string' ? rawErr.title.trim() : '';
    const detail = typeof rawErr.detail === 'string' ? rawErr.detail.trim() : '';
    if (category && title) {
      const errInfo: AiMessageErrorInfo = {
        category: category.slice(0, 40),
        title: title.slice(0, 120),
        detail: detail.slice(0, 600),
      };
      if (typeof rawErr.status === 'number' && Number.isFinite(rawErr.status)) {
        errInfo.status = rawErr.status;
      }
      if (typeof rawErr.suggestOpenSettings === 'boolean') {
        errInfo.suggestOpenSettings = rawErr.suggestOpenSettings;
      }
      msg.errorInfo = errInfo;
    }
  }
  return msg;
}

/**
 * Compacts reasoning on unpinned threads so only the latest N assistant turns retain
 * full reasoning text, preventing unbounded IndexedDB growth. Pinned threads keep all reasoning.
 */
export function compactAiThreadReasoning(
  thread: AiThreadRecord,
  maxFullTurns: number = MAX_FULL_REASONING_TURNS,
): AiThreadRecord {
  const messages = Array.isArray(thread.messages) ? thread.messages : [];
  if (thread.pinned) {
    return {
      ...thread,
      messages: messages.map((m) => ({ ...m })),
      messageCount: messages.length,
    };
  }

  let keptAssistantTurns = 0;
  const keepReasoningIdx = new Set<number>();
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'assistant' && messages[i].kind !== 'context_divider') {
      if (keptAssistantTurns < maxFullTurns) {
        keepReasoningIdx.add(i);
      }
      keptAssistantTurns++;
    }
  }

  const compactedMessages = messages.map((m, idx) => {
    if (!m.reasoning || keepReasoningIdx.has(idx)) {
      return { ...m };
    }
    const { reasoning: _dropped, ...rest } = m;
    return rest;
  });

  return {
    ...thread,
    messages: compactedMessages,
    messageCount: compactedMessages.length,
  };
}

export function normalizeAiThreadRecord(raw: unknown): AiThreadRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const courseId = typeof obj.courseId === 'string' ? obj.courseId.trim() : '';
  if (!id || !courseId) return null;

  const messages = Array.isArray(obj.messages)
    ? obj.messages
        .map(normalizeAiMessageRecord)
        .filter((m): m is AiMessageRecord => m !== null)
    : [];

  const now = Date.now();
  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : now;
  const updatedAt =
    typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : now;

  const pinnedConceptIds = Array.isArray(obj.pinnedConceptIds)
    ? Array.from(
        new Set(
          obj.pinnedConceptIds
            .filter((cid): cid is string => typeof cid === 'string' && cid.trim().length > 0)
            .map((cid) => cid.trim()),
        ),
      )
    : undefined;

  const base: AiThreadRecord = {
    id,
    courseId,
    title:
      typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 80) : '新对话',
    anchorConceptId:
      typeof obj.anchorConceptId === 'string' && obj.anchorConceptId.trim()
        ? obj.anchorConceptId.trim()
        : undefined,
    anchorExamId:
      typeof obj.anchorExamId === 'string' && obj.anchorExamId.trim()
        ? obj.anchorExamId.trim()
        : undefined,
    anchorQuestionId:
      typeof obj.anchorQuestionId === 'string' && obj.anchorQuestionId.trim()
        ? obj.anchorQuestionId.trim()
        : undefined,
    ...(pinnedConceptIds && pinnedConceptIds.length > 0 ? { pinnedConceptIds } : {}),
    promptModeId:
      typeof obj.promptModeId === 'string' && obj.promptModeId.trim()
        ? obj.promptModeId.trim()
        : undefined,
    pinned: Boolean(obj.pinned),
    messages,
    messageCount: messages.length,
    createdAt,
    updatedAt,
  };

  return compactAiThreadReasoning(base);
}

export function normalizeAiMemoryRecord(
  raw: unknown,
  fallbackCourseId?: string,
): AiMemoryRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const content = typeof obj.content === 'string' ? obj.content.trim() : '';
  if (!id || !title || !content) return null;

  const kind: AiMemoryKind =
    typeof obj.kind === 'string' && VALID_MEMORY_KINDS.has(obj.kind as AiMemoryKind)
      ? (obj.kind as AiMemoryKind)
      : 'exam_focus';

  let courseId =
    typeof obj.courseId === 'string' && obj.courseId.trim()
      ? obj.courseId.trim()
      : fallbackCourseId?.trim() ?? '';

  // STRICT INVARIANT: `__global__` is restricted ONLY to `kind === 'preference'`
  if (courseId === GLOBAL_MEMORY_COURSE_ID && kind !== 'preference') {
    if (fallbackCourseId && fallbackCourseId !== GLOBAL_MEMORY_COURSE_ID) {
      courseId = fallbackCourseId;
    } else {
      return null;
    }
  }
  if (!courseId) return null;

  const conceptIds = Array.from(
    new Set(
      (Array.isArray(obj.conceptIds) ? obj.conceptIds : []).filter(
        (cid): cid is string => typeof cid === 'string' && cid.trim().length > 0,
      ),
    ),
  );
  const tags = Array.from(
    new Set(
      (Array.isArray(obj.tags) ? obj.tags : [])
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 32)),
    ),
  );

  const now = Date.now();
  const useCount =
    typeof obj.useCount === 'number' && Number.isFinite(obj.useCount) && obj.useCount >= 0
      ? Math.floor(obj.useCount)
      : 0;

  return {
    id,
    courseId,
    kind,
    title: title.slice(0, 80),
    content: content.slice(0, 800),
    conceptIds,
    tags,
    sourceThreadId:
      typeof obj.sourceThreadId === 'string' && obj.sourceThreadId.trim()
        ? obj.sourceThreadId.trim()
        : undefined,
    pinned: Boolean(obj.pinned),
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
    useCount,
    lastUsedAt:
      typeof obj.lastUsedAt === 'number' && Number.isFinite(obj.lastUsedAt)
        ? obj.lastUsedAt
        : undefined,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : now,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : now,
  };
}

export function normalizeUserSettingRecord(raw: unknown): UserSettingRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const key = typeof obj.key === 'string' ? obj.key.trim() : '';
  const scope = typeof obj.scope === 'string' ? obj.scope.trim() : 'global';
  const kind = typeof obj.kind === 'string' ? obj.kind.trim() : 'general';
  const valueJson = typeof obj.valueJson === 'string' ? obj.valueJson : '';
  if (!key || !valueJson) return null;
  // Security fence: never persist AI API config keys inside Dexie userSettings
  if (/ai[-_]?config|api[-_]?key/i.test(key) || /ai[-_]?config/i.test(kind)) {
    return null;
  }
  return {
    key,
    scope: scope || 'global',
    kind: kind || 'general',
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt
        ? obj.updatedAt
        : new Date().toISOString(),
    valueJson,
  };
}

export function loadExamDraftsSync(): Record<string, ExamDraftRecord> {
  if (!hasLocalStorage()) return {};
  try {
    const raw = localStorage.getItem(LS_EXAM_DRAFTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ExamDraftRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeExamDraftsMirror(map: Record<string, ExamDraftRecord>): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(LS_EXAM_DRAFTS_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function saveExamDraftSyncAndAsync(record: ExamDraftRecord): void {
  const mirror = loadExamDraftsSync();
  mirror[record.id] = record;
  writeExamDraftsMirror(mirror);
  void db.examDrafts.put(record).catch(() => {
    // IndexedDB may be unavailable in restricted environments; localStorage mirror holds state
  });
}

export async function deleteExamDraft(draftId: string): Promise<void> {
  const mirror = loadExamDraftsSync();
  if (draftId in mirror) {
    delete mirror[draftId];
    writeExamDraftsMirror(mirror);
  }
  try {
    await db.examDrafts.delete(draftId);
  } catch {
    // ignore
  }
}

export function loadReadingPositionsSync(): Record<string, ReadingPositionRecord> {
  if (!hasLocalStorage()) return {};
  try {
    const raw = localStorage.getItem(LS_READING_POS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ReadingPositionRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeReadingPositionsMirror(map: Record<string, ReadingPositionRecord>): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(LS_READING_POS_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export function saveReadingPositionSyncAndAsync(record: ReadingPositionRecord): void {
  const mirror = loadReadingPositionsSync();
  mirror[record.key] = record;
  writeReadingPositionsMirror(mirror);
  void db.readingPositions.put(record).catch(() => {
    // localStorage mirror holds latest position
  });
}

export function loadCollectionsSync(): Record<string, ConceptCollectionRecord> {
  if (!hasLocalStorage()) return {};
  try {
    const raw = localStorage.getItem(LS_COLLECTIONS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ConceptCollectionRecord>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, ConceptCollectionRecord> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v === 'object' && typeof v.id === 'string' && typeof v.courseId === 'string') {
        out[k] = normalizeCollectionRecord(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeCollectionsMirror(map: Record<string, ConceptCollectionRecord>): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(LS_COLLECTIONS_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

function mergeByUpdatedAt<T extends { updatedAt: string }>(
  idbItems: T[],
  mirrorMap: Record<string, T>,
  getKey: (item: T) => string,
): T[] {
  const merged = new Map<string, T>();
  for (const item of idbItems) {
    merged.set(getKey(item), item);
  }
  for (const [k, item] of Object.entries(mirrorMap)) {
    const prev = merged.get(k);
    if (!prev || item.updatedAt >= prev.updatedAt) {
      merged.set(k, item);
    }
  }
  return Array.from(merged.values());
}

function stripReasoningFromThread(thread: AiThreadRecord): AiThreadRecord {
  return {
    ...thread,
    messages: thread.messages.map((m) => {
      if (!m.reasoning) return { ...m };
      const { reasoning: _removed, ...rest } = m;
      return rest;
    }),
  };
}

function readFallbackSnapshotSync(): ProgressSnapshot | null {
  if (!hasLocalStorage()) return null;
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProgressSnapshot;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function applyLoadFilters(
  snapshot: ProgressSnapshot,
  options?: ProgressLoadOptions,
): ProgressSnapshot {
  const courseId = options?.courseId?.trim();
  const sections = options?.sections?.length ? new Set(options.sections) : null;
  const includeThreads =
    Boolean(options?.includeAiThreads) || Boolean(sections && sections.has('ai_threads'));
  const hasConceptFilter = Array.isArray(options?.conceptIdsFilter);
  const conceptIdsFilter = hasConceptFilter
    ? Array.from(
        new Set(
          (options?.conceptIdsFilter ?? [])
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim()),
        ),
      )
    : undefined;
  const conceptSet = conceptIdsFilter ? new Set(conceptIdsFilter) : null;
  const filterDescription =
    typeof options?.filterDescription === 'string' && options.filterDescription.trim()
      ? options.filterDescription.trim()
      : undefined;

  const filterByCourse = <T extends { courseId: string }>(items: T[]): T[] =>
    courseId ? items.filter((item) => item.courseId === courseId) : items;

  let conceptProgress = filterByCourse(snapshot.conceptProgress);
  let fsrsCards = filterByCourse(snapshot.fsrsCards);
  let examAttempts = filterByCourse(snapshot.examAttempts);
  let wrongItems = filterByCourse(snapshot.wrongItems);
  const examDrafts = filterByCourse(snapshot.examDrafts ?? []);
  const readingPositions = filterByCourse(snapshot.readingPositions ?? []);
  let collections = filterByCourse(snapshot.collections ?? []);
  let aiMemories = (snapshot.aiMemories ?? []).filter((m) =>
    courseId
      ? m.courseId === courseId ||
        (m.courseId === GLOBAL_MEMORY_COURSE_ID && m.kind === 'preference')
      : true,
  );
  const userSettings = (snapshot.userSettings ?? []).filter((s) =>
    courseId ? s.scope === courseId || s.scope === 'global' : true,
  );

  let aiThreads = includeThreads ? filterByCourse(snapshot.aiThreads ?? []) : undefined;

  if (conceptSet) {
    conceptProgress = conceptProgress.filter((rec) => conceptSet.has(rec.conceptId));
    fsrsCards = fsrsCards.filter((card) => conceptSet.has(card.conceptId));
    wrongItems = wrongItems.filter((item) =>
      item.conceptIds.some((cid) => conceptSet.has(cid)),
    );
    collections = collections
      .map((col) => ({
        ...col,
        conceptIds: col.conceptIds.filter((cid) => conceptSet.has(cid)),
      }))
      .filter((col) => col.conceptIds.length > 0);
    aiMemories = aiMemories.filter(
      (m) =>
        (m.courseId === GLOBAL_MEMORY_COURSE_ID && m.kind === 'preference') ||
        m.conceptIds.some((cid) => conceptSet.has(cid)),
    );
    // Keep examAttempts ONLY if linked to at least one retained wrongItem
    const linkedByExam = new Map<string, Set<string>>();
    for (const w of wrongItems) {
      let qSet = linkedByExam.get(w.examId);
      if (!qSet) {
        qSet = new Set<string>();
        linkedByExam.set(w.examId, qSet);
      }
      qSet.add(w.questionId);
    }
    examAttempts = examAttempts.filter((attempt) => {
      const qSet = linkedByExam.get(attempt.examId);
      if (!qSet || qSet.size === 0) return false;
      const respKeys = Object.keys(attempt.responses ?? {});
      return respKeys.some((qid) => qSet.has(qid));
    });
    if (aiThreads) {
      aiThreads = aiThreads.filter((thread) => {
        if (thread.anchorConceptId && conceptSet.has(thread.anchorConceptId)) return true;
        if (thread.pinnedConceptIds?.some((cid) => conceptSet.has(cid))) return true;
        return thread.messages.some(
          (m) =>
            (m.anchorConceptId && conceptSet.has(m.anchorConceptId)) ||
            Boolean(m.citedConcepts?.some((c) => conceptSet.has(c.conceptId))),
        );
      });
    }
  }

  if (aiThreads && options?.stripReasoning) {
    aiThreads = aiThreads.map(stripReasoningFromThread);
  }

  const out: ProgressSnapshot = {
    schemaVersion: 1,
    exportedAt: snapshot.exportedAt,
    ...(courseId ? { exportedCourseId: courseId } : {}),
    ...(sections ? { includedSections: Array.from(sections) } : {}),
    ...(conceptIdsFilter !== undefined ? { conceptIdsFilter } : {}),
    ...(filterDescription ? { filterDescription } : {}),
    conceptProgress,
    fsrsCards,
    examAttempts,
    wrongItems,
    examDrafts,
    readingPositions,
    collections,
    aiMemories,
    userSettings,
    ...(aiThreads !== undefined ? { aiThreads } : {}),
  };

  return out;
}

export async function loadAllProgress(options?: ProgressLoadOptions): Promise<ProgressSnapshot> {
  const draftMirror = loadExamDraftsSync();
  const posMirror = loadReadingPositionsSync();
  const collectionsMirror = loadCollectionsSync();
  const wantThreads =
    Boolean(options?.includeAiThreads) ||
    Boolean(options?.sections && options.sections.includes('ai_threads'));

  try {
    const [
      rawConceptProgress,
      fsrsCards,
      examAttempts,
      wrongItems,
      idbDrafts,
      idbPositions,
      idbCollections,
      rawMemories,
      rawSettings,
      rawThreads,
    ] = await Promise.all([
      db.conceptProgress.toArray(),
      db.fsrsCards.toArray(),
      db.examAttempts.toArray(),
      db.wrongItems.toArray(),
      db.examDrafts.toArray().catch(() => [] as ExamDraftRecord[]),
      db.readingPositions.toArray().catch(() => [] as ReadingPositionRecord[]),
      db.collections.toArray().catch(() => [] as ConceptCollectionRecord[]),
      db.aiMemories.toArray().catch(() => [] as AiMemoryRecord[]),
      db.userSettings.toArray().catch(() => [] as UserSettingRecord[]),
      wantThreads
        ? db.aiThreads.toArray().catch(() => [] as AiThreadRecord[])
        : Promise.resolve(undefined),
    ]);

    const migratedRecords: ConceptProgressRecord[] = [];
    const conceptProgress = rawConceptProgress.map((rec) => {
      const normalized = normalizeConceptProgressRecord(rec);
      if (normalized !== rec) migratedRecords.push(normalized);
      return normalized;
    });
    if (migratedRecords.length > 0) {
      void db.conceptProgress.bulkPut(migratedRecords).catch(() => {
        // Ignore background write-back errors
      });
    }

    const examDrafts = mergeByUpdatedAt(idbDrafts, draftMirror, (d) => d.id);
    const readingPositions = mergeByUpdatedAt(idbPositions, posMirror, (p) => p.key);
    const collections = mergeByUpdatedAt(
      idbCollections.map(normalizeCollectionRecord),
      collectionsMirror,
      (c) => c.id,
    );
    const aiMemories = rawMemories
      .map((m) => normalizeAiMemoryRecord(m))
      .filter((m): m is AiMemoryRecord => m !== null);
    const userSettings = rawSettings
      .map((s) => normalizeUserSettingRecord(s))
      .filter((s): s is UserSettingRecord => s !== null);
    const aiThreads =
      rawThreads !== undefined
        ? rawThreads
            .map((t) => normalizeAiThreadRecord(t))
            .filter((t): t is AiThreadRecord => t !== null)
        : undefined;

    const full: ProgressSnapshot = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      conceptProgress,
      fsrsCards,
      examAttempts,
      wrongItems,
      examDrafts,
      readingPositions,
      collections,
      aiMemories,
      userSettings,
      ...(aiThreads !== undefined ? { aiThreads } : {}),
    };

    return applyLoadFilters(full, options);
  } catch {
    const parsed = readFallbackSnapshotSync();
    const memoryThreads = wantThreads
      ? Array.from(memoryAiThreadsStore.values())
          .map((t) => normalizeAiThreadRecord(t))
          .filter((t): t is AiThreadRecord => t !== null)
      : undefined;

    if (parsed) {
      const fallbackSnap: ProgressSnapshot = {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        conceptProgress: (parsed.conceptProgress ?? []).map(normalizeConceptProgressRecord),
        fsrsCards: parsed.fsrsCards ?? [],
        examAttempts: parsed.examAttempts ?? [],
        wrongItems: parsed.wrongItems ?? [],
        examDrafts: mergeByUpdatedAt(parsed.examDrafts ?? [], draftMirror, (d) => d.id),
        readingPositions: mergeByUpdatedAt(
          parsed.readingPositions ?? [],
          posMirror,
          (p) => p.key,
        ),
        collections: mergeByUpdatedAt(
          (parsed.collections ?? []).map(normalizeCollectionRecord),
          collectionsMirror,
          (c) => c.id,
        ),
        aiMemories: (parsed.aiMemories ?? [])
          .map((m) => normalizeAiMemoryRecord(m))
          .filter((m): m is AiMemoryRecord => m !== null),
        userSettings: (parsed.userSettings ?? [])
          .map((s) => normalizeUserSettingRecord(s))
          .filter((s): s is UserSettingRecord => s !== null),
        ...(memoryThreads !== undefined ? { aiThreads: memoryThreads } : {}),
      };
      return applyLoadFilters(fallbackSnap, options);
    }

    const emptySnap: ProgressSnapshot = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      conceptProgress: [],
      fsrsCards: [],
      examAttempts: [],
      wrongItems: [],
      examDrafts: Object.values(draftMirror),
      readingPositions: Object.values(posMirror),
      collections: Object.values(collectionsMirror),
      aiMemories: [],
      userSettings: [],
      ...(memoryThreads !== undefined ? { aiThreads: memoryThreads } : {}),
    };
    return applyLoadFilters(emptySnap, options);
  }
}

/**
 * Tier-1 fallback persistence in localStorage.
 * STRICT INVARIANT: `aiThreads` is ALWAYS stripped and NEVER written to `LS_FALLBACK_KEY`.
 */
export async function persistFallbackSnapshot(snapshot: ProgressSnapshot): Promise<void> {
  if (!hasLocalStorage()) return;
  try {
    const { aiThreads: _strippedThreads, ...tier1Only } = snapshot;
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(tier1Only));
  } catch {
    // ignore quota errors
  }
}

export async function upsertConceptProgress(record: ConceptProgressRecord): Promise<void> {
  const normalized = normalizeConceptProgressRecord(record);
  try {
    await db.conceptProgress.put(normalized);
  } catch {
    const snap = await loadAllProgress();
    const idx = snap.conceptProgress.findIndex((r) => r.key === normalized.key);
    if (idx >= 0) snap.conceptProgress[idx] = normalized;
    else snap.conceptProgress.push(normalized);
    await persistFallbackSnapshot(snap);
  }
}

export async function upsertFsrsCard(record: StoredFsrsCard): Promise<void> {
  try {
    await db.fsrsCards.put(record);
  } catch {
    const snap = await loadAllProgress();
    const idx = snap.fsrsCards.findIndex((r) => r.id === record.id);
    if (idx >= 0) snap.fsrsCards[idx] = record;
    else snap.fsrsCards.push(record);
    await persistFallbackSnapshot(snap);
  }
}

export async function upsertExamAttempt(record: ExamAttemptRecord): Promise<void> {
  try {
    await db.examAttempts.put(record);
  } catch {
    const snap = await loadAllProgress();
    const idx = snap.examAttempts.findIndex((r) => r.id === record.id);
    if (idx >= 0) snap.examAttempts[idx] = record;
    else snap.examAttempts.push(record);
    await persistFallbackSnapshot(snap);
  }
}

export async function upsertWrongItem(record: WrongItemRecord): Promise<void> {
  try {
    await db.wrongItems.put(record);
  } catch {
    const snap = await loadAllProgress();
    const idx = snap.wrongItems.findIndex((r) => r.id === record.id);
    if (idx >= 0) snap.wrongItems[idx] = record;
    else snap.wrongItems.push(record);
    await persistFallbackSnapshot(snap);
  }
}

export async function upsertCollection(record: ConceptCollectionRecord): Promise<void> {
  const normalized = normalizeCollectionRecord(record);
  const mirror = loadCollectionsSync();
  mirror[normalized.id] = normalized;
  writeCollectionsMirror(mirror);
  try {
    await db.collections.put(normalized);
  } catch {
    const snap = await loadAllProgress();
    const list = snap.collections ?? [];
    const idx = list.findIndex((c) => c.id === normalized.id);
    if (idx >= 0) list[idx] = normalized;
    else list.push(normalized);
    snap.collections = list;
    await persistFallbackSnapshot(snap);
  }
}

export async function deleteCollectionRecord(collectionId: string): Promise<void> {
  const mirror = loadCollectionsSync();
  if (collectionId in mirror) {
    delete mirror[collectionId];
    writeCollectionsMirror(mirror);
  }
  try {
    await db.collections.delete(collectionId);
  } catch {
    const parsed = readFallbackSnapshotSync();
    if (parsed && Array.isArray(parsed.collections)) {
      parsed.collections = parsed.collections.filter((c) => c.id !== collectionId);
      await persistFallbackSnapshot(parsed);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tier-2 AI Threads CRUD (IndexedDB only, NEVER persisted to LS_FALLBACK_KEY)
// ─────────────────────────────────────────────────────────────────────────────

export async function listAiThreads(courseId?: string): Promise<AiThreadRecord[]> {
  try {
    const raw = courseId
      ? await db.aiThreads.where('courseId').equals(courseId).toArray()
      : await db.aiThreads.toArray();
    return raw
      .map((t) => normalizeAiThreadRecord(t))
      .filter((t): t is AiThreadRecord => t !== null)
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
  } catch {
    return Array.from(memoryAiThreadsStore.values())
      .filter((t) => (!courseId ? true : t.courseId === courseId))
      .map((t) => normalizeAiThreadRecord(t))
      .filter((t): t is AiThreadRecord => t !== null)
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
  }
}

export async function upsertAiThread(thread: AiThreadRecord): Promise<AiThreadRecord> {
  const normalized = normalizeAiThreadRecord(thread);
  if (!normalized) {
    throw new Error('Invalid AiThreadRecord: missing id or courseId');
  }
  try {
    await db.aiThreads.put(normalized);
  } catch {
    // Store only in process memory when IndexedDB is unavailable — NEVER in localStorage
    memoryAiThreadsStore.set(normalized.id, normalized);
  }
  return normalized;
}

export async function deleteAiThread(threadId: string): Promise<void> {
  memoryAiThreadsStore.delete(threadId);
  try {
    await db.aiThreads.delete(threadId);
  } catch {
    // ignore
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tier-1 AI Memories CRUD
// ─────────────────────────────────────────────────────────────────────────────

export async function listAiMemories(courseId?: string): Promise<AiMemoryRecord[]> {
  const filterAndSort = (items: AiMemoryRecord[]): AiMemoryRecord[] =>
    items
      .map((m) => normalizeAiMemoryRecord(m))
      .filter((m): m is AiMemoryRecord => {
        if (!m) return false;
        if (!courseId) return true;
        return (
          m.courseId === courseId ||
          (m.courseId === GLOBAL_MEMORY_COURSE_ID && m.kind === 'preference')
        );
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });

  try {
    const raw = await db.aiMemories.toArray();
    return filterAndSort(raw);
  } catch {
    const snap = await loadAllProgress();
    return filterAndSort(snap.aiMemories ?? []);
  }
}

export async function upsertAiMemory(memory: AiMemoryRecord): Promise<AiMemoryRecord> {
  if (memory.courseId === GLOBAL_MEMORY_COURSE_ID && memory.kind !== 'preference') {
    throw new Error(
      `AiMemoryRecord with kind="${memory.kind}" cannot use "${GLOBAL_MEMORY_COURSE_ID}" scope`,
    );
  }
  const normalized = normalizeAiMemoryRecord(memory);
  if (!normalized) {
    throw new Error('Invalid AiMemoryRecord');
  }
  try {
    await db.aiMemories.put(normalized);
  } catch {
    const snap = await loadAllProgress();
    const list = snap.aiMemories ?? [];
    const idx = list.findIndex((m) => m.id === normalized.id);
    if (idx >= 0) list[idx] = normalized;
    else list.push(normalized);
    snap.aiMemories = list;
    await persistFallbackSnapshot(snap);
  }
  return normalized;
}

export async function deleteAiMemory(memoryId: string): Promise<void> {
  try {
    await db.aiMemories.delete(memoryId);
  } catch {
    const snap = await loadAllProgress();
    if (snap.aiMemories) {
      snap.aiMemories = snap.aiMemories.filter((m) => m.id !== memoryId);
      await persistFallbackSnapshot(snap);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Tier-1 User Settings CRUD (filter presets, custom prompt presets, etc.)
// ─────────────────────────────────────────────────────────────────────────────

export async function listUserSettings(filter?: {
  scope?: string;
  kind?: string;
}): Promise<UserSettingRecord[]> {
  const applyFilter = (items: UserSettingRecord[]): UserSettingRecord[] =>
    items
      .map((s) => normalizeUserSettingRecord(s))
      .filter((s): s is UserSettingRecord => {
        if (!s) return false;
        if (filter?.scope && s.scope !== filter.scope) return false;
        if (filter?.kind && s.kind !== filter.kind) return false;
        return true;
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  try {
    const raw = await db.userSettings.toArray();
    return applyFilter(raw);
  } catch {
    const snap = await loadAllProgress();
    return applyFilter(snap.userSettings ?? []);
  }
}

export async function upsertUserSetting(setting: UserSettingRecord): Promise<UserSettingRecord> {
  const normalized = normalizeUserSettingRecord(setting);
  if (!normalized) {
    throw new Error('Invalid or forbidden UserSettingRecord');
  }
  try {
    await db.userSettings.put(normalized);
  } catch {
    const snap = await loadAllProgress();
    const list = snap.userSettings ?? [];
    const idx = list.findIndex((s) => s.key === normalized.key);
    if (idx >= 0) list[idx] = normalized;
    else list.push(normalized);
    snap.userSettings = list;
    await persistFallbackSnapshot(snap);
  }
  return normalized;
}

export async function deleteUserSetting(key: string): Promise<void> {
  try {
    await db.userSettings.delete(key);
  } catch {
    const snap = await loadAllProgress();
    if (snap.userSettings) {
      snap.userSettings = snap.userSettings.filter((s) => s.key !== key);
      await persistFallbackSnapshot(snap);
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Modular Slice Merge & Replace
// ─────────────────────────────────────────────────────────────────────────────

export function resolveImportSections(
  snapshot: ProgressImportSnapshot,
): ProgressSectionKey[] {
  if (Array.isArray(snapshot.includedSections) && snapshot.includedSections.length > 0) {
    return Array.from(new Set(snapshot.includedSections.filter(isProgressSectionKey)));
  }

  const inferred = new Set<ProgressSectionKey>();
  if (Array.isArray(snapshot.conceptProgress)) {
    inferred.add('mastery_notes');
    inferred.add('flags_collections');
  }
  if (Array.isArray(snapshot.readingPositions)) {
    inferred.add('mastery_notes');
  }
  if (Array.isArray(snapshot.collections)) {
    inferred.add('flags_collections');
  }
  if (
    Array.isArray(snapshot.examAttempts) ||
    Array.isArray(snapshot.wrongItems) ||
    Array.isArray(snapshot.examDrafts)
  ) {
    inferred.add('wrong_exams');
  }
  if (Array.isArray(snapshot.fsrsCards)) {
    inferred.add('fsrs');
  }
  if (Array.isArray(snapshot.aiMemories) || Array.isArray(snapshot.userSettings)) {
    inferred.add('ai_memories_presets');
  }
  if (Array.isArray(snapshot.aiThreads)) {
    inferred.add('ai_threads');
  }
  return Array.from(inferred);
}

function replaceScoped<T>(
  existing: T[],
  incoming: T[],
  scopedCourseId: string | undefined,
  getCourseId: (item: T) => string,
): T[] {
  if (!scopedCourseId) return incoming;
  const kept = existing.filter((item) => getCourseId(item) !== scopedCourseId);
  return [...kept, ...incoming];
}

/**
 * Pure deterministic snapshot merge engine used by `replaceAllProgress` and unit tests.
 * Guarantees omitted sections NEVER wipe existing local tables, and cleanly merges
 * `flags_collections` vs `mastery_notes` on shared `conceptProgress` rows.
 */
export function mergeProgressSnapshots(
  current: ProgressSnapshot,
  incoming: ProgressImportSnapshot,
): { merged: ProgressSnapshot; appliedSections: ProgressSectionKey[] } {
  const appliedSections = resolveImportSections(incoming);
  const sectionSet = new Set(appliedSections);
  const scopedCourseId =
    typeof incoming.exportedCourseId === 'string' && incoming.exportedCourseId.trim()
      ? incoming.exportedCourseId.trim()
      : undefined;

  const hasMasteryNotes = sectionSet.has('mastery_notes');
  const hasFlagsCollections = sectionSet.has('flags_collections');

  let nextConceptProgress = current.conceptProgress.map(normalizeConceptProgressRecord);
  let nextReadingPositions = current.readingPositions ?? [];
  let nextCollections = (current.collections ?? []).map(normalizeCollectionRecord);
  let nextFsrsCards = current.fsrsCards;
  let nextExamAttempts = current.examAttempts;
  let nextWrongItems = current.wrongItems;
  let nextExamDrafts = current.examDrafts ?? [];
  let nextAiMemories = (current.aiMemories ?? [])
    .map((m) => normalizeAiMemoryRecord(m))
    .filter((m): m is AiMemoryRecord => m !== null);
  let nextUserSettings = (current.userSettings ?? [])
    .map((s) => normalizeUserSettingRecord(s))
    .filter((s): s is UserSettingRecord => s !== null);
  let nextAiThreads = (current.aiThreads ?? [])
    .map((t) => normalizeAiThreadRecord(t))
    .filter((t): t is AiThreadRecord => t !== null);

  // 1. conceptProgress: full replace vs partial field merge
  if (hasMasteryNotes && hasFlagsCollections) {
    const existingByKey = new Map<string, ConceptProgressRecord>();
    for (const rec of nextConceptProgress) {
      existingByKey.set(rec.key, rec);
    }
    const incomingList = (incoming.conceptProgress ?? []).map((rawRec) => {
      const normalized = normalizeConceptProgressRecord(rawRec);
      const local = existingByKey.get(normalized.key);
      const mergedAnns = mergeConceptAnnotations(local?.annotations, normalized.annotations);
      if (mergedAnns && mergedAnns.length > 0) {
        return { ...normalized, annotations: mergedAnns };
      }
      return normalized;
    });
    nextConceptProgress = replaceScoped(
      nextConceptProgress,
      incomingList,
      scopedCourseId,
      (r) => r.courseId,
    );
  } else if (hasFlagsCollections && !hasMasteryNotes) {
    // Merge ONLY flagColor/flagged onto existing conceptProgress, preserving local status, note & annotations
    const byKey = new Map<string, ConceptProgressRecord>();
    for (const rec of nextConceptProgress) {
      byKey.set(rec.key, { ...rec });
    }
    for (const rawRec of incoming.conceptProgress ?? []) {
      if (!rawRec || typeof rawRec.key !== 'string') continue;
      const incomingFlag = normalizeFlagColor(rawRec.flagColor, rawRec.flagged);
      const existing = byKey.get(rawRec.key);
      if (existing) {
        byKey.set(rawRec.key, {
          ...existing,
          flagColor: incomingFlag,
          flagged: Boolean(incomingFlag),
          updatedAt: rawRec.updatedAt || existing.updatedAt,
        });
      } else {
        byKey.set(rawRec.key, {
          key: rawRec.key,
          courseId: rawRec.courseId,
          conceptId: rawRec.conceptId,
          status: 'unassessed',
          note: '',
          flagColor: incomingFlag,
          flagged: Boolean(incomingFlag),
          updatedAt: rawRec.updatedAt || new Date().toISOString(),
        });
      }
    }
    nextConceptProgress = Array.from(byKey.values());
  } else if (hasMasteryNotes && !hasFlagsCollections) {
    // Merge status/note/annotations onto existing conceptProgress, preserving local flagColor/flagged
    const existingByKey = new Map<string, ConceptProgressRecord>();
    for (const rec of nextConceptProgress) {
      existingByKey.set(rec.key, rec);
    }
    const resultByKey = new Map<string, ConceptProgressRecord>();
    // Keep out-of-scope courses and any locally flagged rows untouched in their flag fields
    for (const rec of nextConceptProgress) {
      if (scopedCourseId && rec.courseId !== scopedCourseId) {
        resultByKey.set(rec.key, rec);
      } else if (rec.flagColor) {
        const { annotations: _clearedAnns, ...rest } = rec;
        resultByKey.set(rec.key, {
          ...rest,
          status: 'unassessed',
          note: '',
        });
      }
    }
    for (const rawRec of incoming.conceptProgress ?? []) {
      if (!rawRec || typeof rawRec.key !== 'string') continue;
      const normalized = normalizeConceptProgressRecord(rawRec);
      const local = existingByKey.get(rawRec.key);
      const preservedFlag = local ? normalizeFlagColor(local.flagColor, local.flagged) : null;
      const mergedAnns = mergeConceptAnnotations(local?.annotations, normalized.annotations);
      const nextRec: ConceptProgressRecord = {
        ...normalized,
        flagColor: preservedFlag,
        flagged: Boolean(preservedFlag),
      };
      if (mergedAnns && mergedAnns.length > 0) {
        nextRec.annotations = mergedAnns;
      } else {
        delete nextRec.annotations;
      }
      resultByKey.set(rawRec.key, nextRec);
    }
    nextConceptProgress = Array.from(resultByKey.values());
  }

  if (hasMasteryNotes && Array.isArray(incoming.readingPositions)) {
    nextReadingPositions = replaceScoped(
      nextReadingPositions,
      incoming.readingPositions,
      scopedCourseId,
      (p) => p.courseId,
    );
  }

  if (hasFlagsCollections && Array.isArray(incoming.collections)) {
    const incomingCols = incoming.collections
      .filter(
        (c): c is ConceptCollectionRecord =>
          Boolean(
            c && typeof c === 'object' && typeof c.id === 'string' && typeof c.courseId === 'string',
          ),
      )
      .map(normalizeCollectionRecord);
    nextCollections = replaceScoped(
      nextCollections,
      incomingCols,
      scopedCourseId,
      (c) => c.courseId,
    );
  }

  if (sectionSet.has('wrong_exams')) {
    if (Array.isArray(incoming.examAttempts)) {
      nextExamAttempts = replaceScoped(
        nextExamAttempts,
        incoming.examAttempts,
        scopedCourseId,
        (a) => a.courseId,
      );
    }
    if (Array.isArray(incoming.wrongItems)) {
      nextWrongItems = replaceScoped(
        nextWrongItems,
        incoming.wrongItems,
        scopedCourseId,
        (w) => w.courseId,
      );
    }
    if (Array.isArray(incoming.examDrafts)) {
      nextExamDrafts = replaceScoped(
        nextExamDrafts,
        incoming.examDrafts,
        scopedCourseId,
        (d) => d.courseId,
      );
    }
  }

  if (sectionSet.has('fsrs') && Array.isArray(incoming.fsrsCards)) {
    nextFsrsCards = replaceScoped(
      nextFsrsCards,
      incoming.fsrsCards,
      scopedCourseId,
      (c) => c.courseId,
    );
  }

  if (sectionSet.has('ai_memories_presets')) {
    if (Array.isArray(incoming.aiMemories)) {
      const incomingMemories = incoming.aiMemories
        .map((m) => normalizeAiMemoryRecord(m))
        .filter((m): m is AiMemoryRecord => m !== null);
      if (scopedCourseId) {
        const incomingById = new Map(incomingMemories.map((m) => [m.id, m]));
        const kept = nextAiMemories.filter((m) => {
          if (m.courseId === scopedCourseId) return false;
          if (m.courseId === GLOBAL_MEMORY_COURSE_ID && incomingById.has(m.id)) return false;
          return true;
        });
        nextAiMemories = [...kept, ...incomingMemories];
      } else {
        nextAiMemories = incomingMemories;
      }
    }
    if (Array.isArray(incoming.userSettings)) {
      const incomingSettings = incoming.userSettings
        .map((s) => normalizeUserSettingRecord(s))
        .filter((s): s is UserSettingRecord => s !== null);
      if (scopedCourseId) {
        const incomingKeys = new Set(incomingSettings.map((s) => s.key));
        const kept = nextUserSettings.filter(
          (s) => s.scope !== scopedCourseId && !incomingKeys.has(s.key),
        );
        nextUserSettings = [...kept, ...incomingSettings];
      } else {
        nextUserSettings = incomingSettings;
      }
    }
  }

  if (sectionSet.has('ai_threads') && Array.isArray(incoming.aiThreads)) {
    const incomingThreads = incoming.aiThreads
      .map((t) => normalizeAiThreadRecord(t))
      .filter((t): t is AiThreadRecord => t !== null);
    nextAiThreads = replaceScoped(
      nextAiThreads,
      incomingThreads,
      scopedCourseId,
      (t) => t.courseId,
    );
  }

  return {
    appliedSections,
    merged: {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      conceptProgress: nextConceptProgress,
      fsrsCards: nextFsrsCards,
      examAttempts: nextExamAttempts,
      wrongItems: nextWrongItems,
      examDrafts: nextExamDrafts,
      readingPositions: nextReadingPositions,
      collections: nextCollections,
      aiMemories: nextAiMemories,
      userSettings: nextUserSettings,
      aiThreads: nextAiThreads,
    },
  };
}

export async function replaceAllProgress(
  snapshot: ProgressImportSnapshot,
): Promise<{ appliedSections: ProgressSectionKey[] }> {
  const current = await loadAllProgress({ includeAiThreads: true });
  const { merged, appliedSections } = mergeProgressSnapshots(current, snapshot);
  const sectionSet = new Set(appliedSections);

  // Sync localStorage mirrors ONLY for touched sections
  if (sectionSet.has('wrong_exams') && Array.isArray(snapshot.examDrafts)) {
    const draftMap: Record<string, ExamDraftRecord> = {};
    for (const d of merged.examDrafts ?? []) draftMap[d.id] = d;
    writeExamDraftsMirror(draftMap);
  }
  if (sectionSet.has('mastery_notes') && Array.isArray(snapshot.readingPositions)) {
    const posMap: Record<string, ReadingPositionRecord> = {};
    for (const p of merged.readingPositions ?? []) posMap[p.key] = p;
    writeReadingPositionsMirror(posMap);
  }
  if (sectionSet.has('flags_collections') && Array.isArray(snapshot.collections)) {
    const colMap: Record<string, ConceptCollectionRecord> = {};
    for (const c of merged.collections ?? []) colMap[c.id] = c;
    writeCollectionsMirror(colMap);
  }

  try {
    const tablesToTouch: Table<unknown, string>[] = [];
    if (sectionSet.has('mastery_notes') || sectionSet.has('flags_collections')) {
      tablesToTouch.push(db.conceptProgress);
    }
    if (sectionSet.has('mastery_notes') && Array.isArray(snapshot.readingPositions)) {
      tablesToTouch.push(db.readingPositions);
    }
    if (sectionSet.has('flags_collections') && Array.isArray(snapshot.collections)) {
      tablesToTouch.push(db.collections);
    }
    if (sectionSet.has('wrong_exams')) {
      tablesToTouch.push(db.examAttempts, db.wrongItems, db.examDrafts);
    }
    if (sectionSet.has('fsrs')) {
      tablesToTouch.push(db.fsrsCards);
    }
    if (sectionSet.has('ai_memories_presets')) {
      tablesToTouch.push(db.aiMemories, db.userSettings);
    }
    if (sectionSet.has('ai_threads')) {
      tablesToTouch.push(db.aiThreads);
    }

    if (tablesToTouch.length > 0) {
      await db.transaction('rw', tablesToTouch, async () => {
        if (sectionSet.has('mastery_notes') || sectionSet.has('flags_collections')) {
          await db.conceptProgress.clear();
          if (merged.conceptProgress.length) {
            await db.conceptProgress.bulkPut(merged.conceptProgress);
          }
        }
        if (sectionSet.has('mastery_notes') && Array.isArray(snapshot.readingPositions)) {
          await db.readingPositions.clear();
          if ((merged.readingPositions ?? []).length) {
            await db.readingPositions.bulkPut(merged.readingPositions!);
          }
        }
        if (sectionSet.has('flags_collections') && Array.isArray(snapshot.collections)) {
          await db.collections.clear();
          if ((merged.collections ?? []).length) {
            await db.collections.bulkPut(merged.collections!);
          }
        }
        if (sectionSet.has('wrong_exams')) {
          if (Array.isArray(snapshot.examAttempts)) {
            await db.examAttempts.clear();
            if (merged.examAttempts.length) {
              await db.examAttempts.bulkPut(merged.examAttempts);
            }
          }
          if (Array.isArray(snapshot.wrongItems)) {
            await db.wrongItems.clear();
            if (merged.wrongItems.length) {
              await db.wrongItems.bulkPut(merged.wrongItems);
            }
          }
          if (Array.isArray(snapshot.examDrafts)) {
            await db.examDrafts.clear();
            if ((merged.examDrafts ?? []).length) {
              await db.examDrafts.bulkPut(merged.examDrafts!);
            }
          }
        }
        if (sectionSet.has('fsrs') && Array.isArray(snapshot.fsrsCards)) {
          await db.fsrsCards.clear();
          if (merged.fsrsCards.length) {
            await db.fsrsCards.bulkPut(merged.fsrsCards);
          }
        }
        if (sectionSet.has('ai_memories_presets')) {
          if (Array.isArray(snapshot.aiMemories)) {
            await db.aiMemories.clear();
            if ((merged.aiMemories ?? []).length) {
              await db.aiMemories.bulkPut(merged.aiMemories!);
            }
          }
          if (Array.isArray(snapshot.userSettings)) {
            await db.userSettings.clear();
            if ((merged.userSettings ?? []).length) {
              await db.userSettings.bulkPut(merged.userSettings!);
            }
          }
        }
        if (sectionSet.has('ai_threads') && Array.isArray(snapshot.aiThreads)) {
          await db.aiThreads.clear();
          if ((merged.aiThreads ?? []).length) {
            await db.aiThreads.bulkPut(merged.aiThreads!);
          }
        }
      });
    }
  } catch {
    // Tier-2 threads stay strictly in process memory, NEVER written to LS_FALLBACK_KEY
    if (sectionSet.has('ai_threads') && Array.isArray(snapshot.aiThreads)) {
      memoryAiThreadsStore.clear();
      for (const thread of merged.aiThreads ?? []) {
        memoryAiThreadsStore.set(thread.id, thread);
      }
    }
    await persistFallbackSnapshot(merged);
  }

  return { appliedSections };
}

/**
 * Cleanly clears all browser study/AI tables in `ScholarKitLocalDB` and Web Storage mirrors.
 * Intended for "Local-File-Only Privacy Mode" ONLY after confirming successful write
 * to the mounted local file. Does NOT touch `ScholarKitMountHandlesDB`.
 */
export async function clearBrowserStudyTables(): Promise<void> {
  memoryAiThreadsStore.clear();
  if (hasLocalStorage()) {
    try {
      localStorage.removeItem(LS_FALLBACK_KEY);
      localStorage.removeItem(LS_EXAM_DRAFTS_KEY);
      localStorage.removeItem(LS_READING_POS_KEY);
      localStorage.removeItem(LS_COLLECTIONS_KEY);
    } catch {
      // ignore storage errors
    }
  }
  try {
    await db.transaction(
      'rw',
      [
        db.conceptProgress,
        db.fsrsCards,
        db.examAttempts,
        db.wrongItems,
        db.examDrafts,
        db.readingPositions,
        db.collections,
        db.aiThreads,
        db.aiMemories,
        db.userSettings,
      ],
      async () => {
        await Promise.all([
          db.conceptProgress.clear(),
          db.fsrsCards.clear(),
          db.examAttempts.clear(),
          db.wrongItems.clear(),
          db.examDrafts.clear(),
          db.readingPositions.clear(),
          db.collections.clear(),
          db.aiThreads.clear(),
          db.aiMemories.clear(),
          db.userSettings.clear(),
        ]);
      },
    );
  } catch {
    // IndexedDB unavailable in restricted environments / Node tests
  }
}
