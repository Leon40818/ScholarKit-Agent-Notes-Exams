import Dexie, { type Table } from 'dexie';
import type { MasteryStatus } from '@schema/index';
import { FLAG_COLORS, normalizeFlagColor, type FlagColor } from '@/lib/flags';
import { sanitizeStudyHtml } from '@/lib/html-sanitize';
import { normalizeMasteryStatus } from '@/lib/mastery';
import {
  clearTextHighlightsLocalStorage,
  hasStoredTextHighlightsMirror,
  loadAllTextHighlights,
  normalizeTextHighlightRecord,
  replaceAllTextHighlights,
  type TextHighlightRecord,
} from '@/lib/text-highlights';
import {
  clearExamDatesLocalStorage,
  clearPersonalCardsLocalStorage,
  hasStoredPersonalCardsMirror,
  loadAllPersonalCards,
  normalizePersonalSupplementCard,
  replaceAllPersonalCards,
  type PersonalSupplementCard,
} from '@/lib/exam-sprint';
import {
  normalizeQuestionTelemetry,
  type QuestionTelemetry,
} from '@/lib/exam-telemetry';

export { FLAG_COLORS, normalizeFlagColor, type FlagColor };
export type { TextHighlightRecord, PersonalSupplementCard, QuestionTelemetry };

export type ConfidenceLevel = 'sure' | 'unsure' | 'guess';

export interface ConceptAnnotationRecord {
  id: string;
  quote?: string;
  question?: string;
  answerExcerpt: string;
  sourceThreadId?: string;
  createdAt: string;
}

export type ConceptWeaknessSource = 'ai_misconception' | 'ai_repeat_ask' | 'wrong_item' | 'manual';

export interface ConceptWeaknessSignal {
  id: string;
  source: ConceptWeaknessSource;
  reason: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface ConceptProgressRecord {
  key: string; // `${courseId}:${conceptId}`
  courseId: string;
  conceptId: string;
  status: MasteryStatus;
  note: string;
  flagColor?: FlagColor | null;
  flagged?: boolean;
  flaggedAt?: string;
  annotations?: ConceptAnnotationRecord[];
  deletedAnnotationIds?: string[];
  aiAskCount?: number;
  lastAiAskedAt?: string;
  weaknessSignals?: ConceptWeaknessSignal[];
  deletedWeaknessSignalIds?: string[];
  updatedAt: string;
}

export type CollectionAccent = 'primary' | 'core' | 'warn' | 'ok' | 'l4';

export interface ConceptCollectionRecord {
  id: string; // `${courseId}:${slugOrId}` (default collection id: `${courseId}:default`)
  courseId: string;
  name: string; // default: '重点收藏'
  accent?: CollectionAccent;
  conceptIds: string[];
  addedAtByConcept?: Record<string, string>;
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
  priorityBoost?: 0 | 1 | 2 | 3;
  /** Up to 5 deduplicated plain-language boost reasons (e.g. recent mock miss, AI misconception). */
  boostReasons?: string[];
  boostUpdatedAt?: string;
  consecutivePassCount?: number;
  /** True when user explicitly suspended/paused this card from active FSRS queues (legacy alias). */
  paused?: boolean;
  /** Canonical Anki-style permanent suspend flag (synced with legacy `paused`). */
  suspended?: boolean;
  /** Optional 5-color flag on individual flashcards. */
  flagColor?: FlagColor | null;
  /** Optional star/favorite toggle on individual flashcards. */
  starred?: boolean;
  /** Custom user deck tags for filtered cram sessions. */
  deckTags?: string[];
  /** Local YYYY-MM-DD until which this card is buried (skipped for today). */
  buriedUntilDate?: string;
  /** Card-level personal mnemonic cue. */
  userMnemonic?: string;
  /** True when card crossed the leech threshold (e.g., lapses >= 4). */
  leechFlagged?: boolean;
  /** Optional intra-day short-term learning step due timestamp (epoch ms). */
  learningDueAt?: number;
  updatedAt: string;
}

export function sanitizeStoredFsrsCard(card: StoredFsrsCard): StoredFsrsCard {
  const suspended = Boolean(card.suspended ?? card.paused);
  const deckTags = Array.isArray(card.deckTags)
    ? Array.from(
        new Set(
          card.deckTags
            .filter((t): t is string => typeof t === 'string')
            .map((t) => t.trim())
            .filter(Boolean),
        ),
      ).slice(0, 12)
    : undefined;
  const boostReasons = Array.isArray(card.boostReasons)
    ? Array.from(
        new Set(
          card.boostReasons
            .filter((r): r is string => typeof r === 'string')
            .map((r) => r.trim().slice(0, 120))
            .filter(Boolean),
        ),
      ).slice(0, 5)
    : undefined;
  return {
    ...card,
    frontHtml: sanitizeStudyHtml(card.frontHtml ?? ''),
    backHtml: sanitizeStudyHtml(card.backHtml ?? ''),
    ...(boostReasons && boostReasons.length > 0
      ? { boostReasons }
      : { boostReasons: undefined }),
    paused: suspended || undefined,
    suspended: suspended || undefined,
    flagColor:
      card.flagColor !== undefined
        ? normalizeFlagColor(card.flagColor)
        : undefined,
    starred: card.starred ? true : undefined,
    ...(deckTags && deckTags.length > 0 ? { deckTags } : { deckTags: undefined }),
    buriedUntilDate:
      typeof card.buriedUntilDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(card.buriedUntilDate)
        ? card.buriedUntilDate
        : undefined,
    userMnemonic:
      typeof card.userMnemonic === 'string' && card.userMnemonic.trim()
        ? card.userMnemonic.trim().slice(0, 400)
        : undefined,
    leechFlagged: card.leechFlagged ? true : undefined,
    learningDueAt:
      typeof card.learningDueAt === 'number' && Number.isFinite(card.learningDueAt)
        ? card.learningDueAt
        : undefined,
  };
}

export type FsrsRatingKey = 'again' | 'hard' | 'good' | 'easy';

export interface FsrsReviewLogRecord {
  id: string; // `${courseId}:${cardId}:${reviewedAt}`
  courseId: string;
  cardId: string;
  conceptId: string;
  moduleId?: string;
  rating: FsrsRatingKey;
  stateBefore: number; // 0..3 (ts-fsrs State)
  stabilityAfter: number; // days
  difficultyAfter: number; // 1..10
  elapsedDays: number;
  scheduledDays: number;
  durationMs: number; // clamped [0, 120_000]
  reviewedAt: number; // epoch ms
}

export interface DailyStudyStatRecord {
  key: string; // `${courseId}:${YYYY-MM-DD}`
  courseId: string;
  date: string; // local YYYY-MM-DD
  fsrsReviewed: number;
  fsrsPassed: number; // hard + good + easy
  fsrsAgain: number;
  examQuestions: number;
  examCorrect: number;
  aiTurns: number;
  annotationsAdded: number;
  conceptsAssessed: number;
  activeDurationSec: number;
  updatedAt: string;
}

export type StudyReportPresetId = 'exam_sprint' | 'weekly_review' | 'fsrs_tuning';

export interface StudyReportRecord {
  id: string;
  courseId: string;
  presetId: StudyReportPresetId;
  title: string;
  diagnosticsSnapshotJson: string;
  markdownContent: string;
  modelName?: string;
  createdAt: number;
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
  /** Lightweight local answer-change audit trail. */
  answerChanges?: Array<{ atMs: number; from: string[]; to: string[] }>;
  /** High-SNR local behavioral process telemetry (<= 220B/question, zero pointermove). */
  telemetry?: QuestionTelemetry;
}

export interface ExamAttemptQuestionRef {
  examId: string;
  questionId: string;
}

export interface ExamAttemptRecord {
  id: string;
  examId: string;
  courseId: string;
  /** Human-readable attempt title (essential for custom drills & historical archive). */
  title?: string;
  /** True when launched as a cross-exam drill / weakness practice rather than a full official exam. */
  isCustomDrill?: boolean;
  /** Passing threshold percent snapshot at attempt time. */
  passingPercent?: number;
  /** Exact ordered question references for deterministic historical re-opening. */
  questionRefs?: ExamAttemptQuestionRef[];
  mode: 'practice' | 'exam';
  startedAt: string;
  finishedAt?: string;
  elapsedSec: number;
  responses: Record<string, QuestionResponse>;
  earnedMarks: number;
  totalMarks: number;
}

export function normalizeExamAttemptRecord(attempt: ExamAttemptRecord): ExamAttemptRecord {
  const normalizedResponses: Record<string, QuestionResponse> = {};
  for (const [qid, resp] of Object.entries(attempt.responses ?? {})) {
    if (!resp || typeof resp !== 'object') continue;
    const cleanTelemetry = normalizeQuestionTelemetry(resp.telemetry);
    normalizedResponses[qid] = cleanTelemetry
      ? { ...resp, telemetry: cleanTelemetry }
      : (() => {
          const copy = { ...resp };
          delete copy.telemetry;
          return copy;
        })();
  }
  const cleanRefs = Array.isArray(attempt.questionRefs)
    ? attempt.questionRefs
        .filter(
          (r): r is ExamAttemptQuestionRef =>
            Boolean(
              r &&
                typeof r === 'object' &&
                typeof r.examId === 'string' &&
                r.examId.trim() &&
                typeof r.questionId === 'string' &&
                r.questionId.trim(),
            ),
        )
        .map((r) => ({ examId: r.examId.trim(), questionId: r.questionId.trim() }))
    : undefined;
  return {
    ...attempt,
    ...(typeof attempt.title === 'string' && attempt.title.trim()
      ? { title: attempt.title.trim().slice(0, 160) }
      : {}),
    ...(attempt.isCustomDrill ? { isCustomDrill: true } : {}),
    ...(typeof attempt.passingPercent === 'number' && Number.isFinite(attempt.passingPercent)
      ? { passingPercent: Math.max(0, Math.min(100, attempt.passingPercent)) }
      : {}),
    ...(cleanRefs && cleanRefs.length > 0 ? { questionRefs: cleanRefs } : {}),
    responses: normalizedResponses,
  };
}

export interface WrongItemRecord {
  id: string; // `${courseId}:${examId}:${questionId}`
  courseId: string;
  examId: string;
  questionId: string;
  conceptIds: string[];
  wrongCount: number;
  lowConfidenceCount: number;
  firstTriggeredAt?: string;
  lastTriggeredAt: string;
  resolved: boolean;
  resolvedAt?: string;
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

export type AiMessageKind = 'message' | 'context_divider' | 'compaction_anchor';

export interface AiCompactionPhaseAnchor {
  cpId: string;
  summary: string;
  conceptIds: string[];
}

export interface AiCompactionConceptPointer {
  conceptId: string;
  titleZh: string;
  masteryLabel: string;
  oneLineAnchor: string;
}

export interface AiCompactionPayload {
  checkpointId: string;
  mode: 'llm_summary' | 'local_degraded';
  compactedTurnCount: number;
  savedCharsEstimate: number;
  initialGoal: string;
  phaseAnchors: AiCompactionPhaseAnchor[]; // max 4, compact <= 300B each
  resolvedTakeaways: string[];
  unresolvedBlockers: string[];
  conceptPointers: AiCompactionConceptPointer[];
  rehydratedPromptText: string;
  createdAt: number;
}

export interface AiMessageTelemetry {
  ttftMs?: number | null;
  totalMs?: number;
  thinkingMs?: number | null;
  outputChars?: number;
  estimatedOutputTokens?: number;
  tokensPerSec?: number | null;
  promptTokens?: number;
  completionTokens?: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  usageSource?: 'actual' | 'estimated';
  streamingTps?: number | null;
  e2eTps?: number | null;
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

export interface AiSourceCitationRef {
  num: number;
  label: string;
  kind: string;
  moduleId: string;
  blockId?: string;
  conceptId?: string;
  excerpt: string;
}

export type AiAttachmentKind = 'image' | 'text' | 'pdf';

export interface AiMessageAttachmentRef {
  id: string;
  kind: AiAttachmentKind;
  name: string;
  mimeType: string;
  byteSize: number;
  /** References `ScholarKitMediaCacheDB.attachments` key (NEVER Base64 in JSON). */
  mediaCacheId?: string;
  width?: number;
  height?: number;
  /** References native PDF binary in `ScholarKitMediaCacheDB.attachments` for pass-through protocols. */
  nativePdfCacheId?: string;
  /** Bounded text extract (cap 30_000 chars/file, 60_000/message). */
  extractedText?: string;
  pageCount?: number;
  truncated?: boolean;
}

export type AiWebCitationProvider =
  | 'native_gemini'
  | 'native_openai'
  | 'native_anthropic'
  | 'tavily'
  | 'serper'
  | 'brave'
  | 'exa'
  | 'searxng';

export interface AiWebCitationRef {
  num: number;
  title: string;
  url: string;
  domain: string;
  snippet: string;
  publishedAt?: string;
  provider: AiWebCitationProvider;
}

export type AiVideoSourceType = 'youtube' | 'bilibili' | 'mp4';

export interface AiWebMediaItem {
  id: string;
  kind: 'image' | 'video';
  title: string;
  sourceUrl: string;
  mediaUrl: string;
  thumbnailUrl?: string;
  videoSourceType?: AiVideoSourceType;
  /** Validated pure YouTube 11-char ID or Bilibili BV ID (embed URL always built locally). */
  videoId?: string;
  domain?: string;
  width?: number;
  height?: number;
  durationSec?: number;
}

export interface AiSearchTurnMeta {
  provider: string;
  query: string;
  degraded?: boolean;
  errorReason?: string;
}

export interface AiMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  kind?: AiMessageKind;
  compaction?: AiCompactionPayload;
  modelName?: string;
  providerLabel?: string;
  telemetry?: AiMessageTelemetry;
  errorInfo?: AiMessageErrorInfo;
  reasoning?: string;
  citedConcepts?: AiMessageCitedConcept[];
  /** Ordered `[S1]..[Sn]` source citations for inline pills & left-pane back-jump. */
  sourceCitations?: AiSourceCitationRef[];
  injectedMemoryIds?: string[];
  contextLabel?: string;
  promptModeId?: string;
  diagnosticsSummary?: string;
  selectedQuote?: string;
  quotedExcerpts?: AiQuotedExcerpt[];
  anchorConceptId?: string;
  attachments?: AiMessageAttachmentRef[];
  webCitations?: AiWebCitationRef[];
  webMediaCatalog?: AiWebMediaItem[];
  searchMeta?: AiSearchTurnMeta;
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
  /** Per-thread mute toggle disabling automatic AI image generation (default false). */
  disableImageGen?: boolean;
  messages: AiMessageRecord[];
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}

export type AiMemoryKind = 'preference' | 'misconception' | 'mnemonic' | 'exam_focus';

export const GLOBAL_MEMORY_COURSE_ID = '__global__';

export type AiMemoryOrigin = 'manual' | 'auto_distilled';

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
  /** Provenance tag distinguishing user-authored memories from Track B auto-distilled entries. */
  origin?: AiMemoryOrigin;
  /** Verified verbatim excerpt from user messages backing an auto-distilled memory. */
  sourceQuote?: string;
  /** Canonical preference slot key (e.g. `language_ratio`, `explanation_style`) for conflict resolution. */
  preferenceSlot?: string;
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
  | 'ai_memories'
  | 'prompt_presets'
  | 'ai_memories_presets'
  | 'analytics_logs'
  | 'ai_threads';

export const ALL_PROGRESS_SECTIONS: readonly ProgressSectionKey[] = [
  'mastery_notes',
  'flags_collections',
  'wrong_exams',
  'fsrs',
  'ai_memories',
  'prompt_presets',
  'analytics_logs',
  'ai_threads',
] as const;

export const TIER1_PROGRESS_SECTIONS: readonly ProgressSectionKey[] = [
  'mastery_notes',
  'flags_collections',
  'wrong_exams',
  'fsrs',
  'ai_memories',
  'prompt_presets',
  'analytics_logs',
] as const;

const VALID_SECTION_SET = new Set<string>([
  ...ALL_PROGRESS_SECTIONS,
  'ai_memories_presets',
]);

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
  textHighlights?: TextHighlightRecord[];
  personalCards?: PersonalSupplementCard[];
  collections?: ConceptCollectionRecord[];
  aiMemories?: AiMemoryRecord[];
  userSettings?: UserSettingRecord[];
  fsrsReviewLogs?: FsrsReviewLogRecord[];
  dailyStudyStats?: DailyStudyStatRecord[];
  studyReports?: StudyReportRecord[];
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
  fsrsReviewLogs!: Table<FsrsReviewLogRecord, string>;
  dailyStudyStats!: Table<DailyStudyStatRecord, string>;
  studyReports!: Table<StudyReportRecord, string>;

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
    // Version 5: additive analytics tables (fsrsReviewLogs, dailyStudyStats, studyReports)
    this.version(5).stores({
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
      fsrsReviewLogs: 'id, [courseId+reviewedAt], [courseId+conceptId], cardId',
      dailyStudyStats: 'key, courseId, date',
      studyReports: 'id, [courseId+createdAt]',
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

const VALID_WEAKNESS_SOURCES = new Set<ConceptWeaknessSource>([
  'ai_misconception',
  'ai_repeat_ask',
  'wrong_item',
  'manual',
]);

const VALID_FSRS_RATINGS = new Set<FsrsRatingKey>(['again', 'hard', 'good', 'easy']);
const VALID_REPORT_PRESETS = new Set<StudyReportPresetId>([
  'exam_sprint',
  'weekly_review',
  'fsrs_tuning',
]);

export function normalizeConceptWeaknessSignal(
  raw: unknown,
): ConceptWeaknessSignal | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const source =
    typeof obj.source === 'string' && VALID_WEAKNESS_SOURCES.has(obj.source as ConceptWeaknessSource)
      ? (obj.source as ConceptWeaknessSource)
      : null;
  const reason = typeof obj.reason === 'string' ? obj.reason.trim() : '';
  if (!id || !source || !reason) return null;

  const createdAt =
    typeof obj.createdAt === 'string' && obj.createdAt.trim()
      ? obj.createdAt.trim()
      : new Date().toISOString();
  const resolvedAt =
    typeof obj.resolvedAt === 'string' && obj.resolvedAt.trim()
      ? obj.resolvedAt.trim()
      : undefined;

  return {
    id: id.slice(0, 120),
    source,
    reason: reason.slice(0, 300),
    createdAt,
    ...(resolvedAt !== undefined ? { resolvedAt } : {}),
  };
}

export function normalizeConceptWeaknessSignals(
  raw: unknown,
): ConceptWeaknessSignal[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const byId = new Map<string, ConceptWeaknessSignal>();
  for (const item of raw) {
    const normalized = normalizeConceptWeaknessSignal(item);
    if (normalized) byId.set(normalized.id, normalized);
  }
  if (byId.size === 0) return undefined;
  return Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function weaknessSignalsEqual(
  a: ConceptWeaknessSignal[] | undefined,
  b: ConceptWeaknessSignal[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.source !== y.source ||
      x.reason !== y.reason ||
      x.createdAt !== y.createdAt ||
      x.resolvedAt !== y.resolvedAt
    ) {
      return false;
    }
  }
  return true;
}

const MAX_TOMBSTONE_IDS = 128;

function normalizeTombstoneIds(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = Array.from(
    new Set(
      raw
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 120)),
    ),
  );
  if (cleaned.length === 0) return undefined;
  return cleaned.slice(-MAX_TOMBSTONE_IDS);
}

function stringArraysEqual(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function mergeTombstoneIds(
  localIds?: readonly string[],
  incomingIds?: readonly string[],
): string[] | undefined {
  const merged = Array.from(
    new Set([...(localIds ?? []), ...(incomingIds ?? [])].filter(Boolean)),
  );
  if (merged.length === 0) return undefined;
  return merged.slice(-MAX_TOMBSTONE_IDS);
}

export function mergeConceptWeaknessSignals(
  localSignals?: readonly ConceptWeaknessSignal[],
  incomingSignals?: readonly ConceptWeaknessSignal[],
  deletedIds?: readonly string[],
): ConceptWeaknessSignal[] | undefined {
  const tombstones = new Set(deletedIds ?? []);
  const byId = new Map<string, ConceptWeaknessSignal>();
  for (const item of localSignals ?? []) {
    const norm = normalizeConceptWeaknessSignal(item);
    if (norm && !tombstones.has(norm.id)) byId.set(norm.id, norm);
  }
  for (const item of incomingSignals ?? []) {
    const norm = normalizeConceptWeaknessSignal(item);
    if (norm && !tombstones.has(norm.id)) byId.set(norm.id, norm);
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
  const flaggedAt =
    flagged && typeof rec.flaggedAt === 'string' && rec.flaggedAt.trim().length > 0
      ? rec.flaggedAt.trim()
      : undefined;
  const note = typeof rec.note === 'string' ? rec.note : '';
  const deletedAnnotationIds = normalizeTombstoneIds(rec.deletedAnnotationIds);
  const deletedAnnSet = deletedAnnotationIds ? new Set(deletedAnnotationIds) : null;
  const rawAnnotations =
    rec.annotations !== undefined ? normalizeConceptAnnotations(rec.annotations) : undefined;
  const annotations =
    rawAnnotations && deletedAnnSet
      ? rawAnnotations.filter((item) => !deletedAnnSet.has(item.id))
      : rawAnnotations;
  const cleanedAnnotations =
    annotations && annotations.length > 0 ? annotations : undefined;
  const aiAskCount =
    typeof rec.aiAskCount === 'number' && Number.isFinite(rec.aiAskCount) && rec.aiAskCount > 0
      ? Math.floor(rec.aiAskCount)
      : undefined;
  const lastAiAskedAt =
    typeof rec.lastAiAskedAt === 'string' && rec.lastAiAskedAt.trim().length > 0
      ? rec.lastAiAskedAt.trim()
      : undefined;
  const deletedWeaknessSignalIds = normalizeTombstoneIds(rec.deletedWeaknessSignalIds);
  const deletedSigSet = deletedWeaknessSignalIds ? new Set(deletedWeaknessSignalIds) : null;
  const rawWeaknessSignals =
    rec.weaknessSignals !== undefined
      ? normalizeConceptWeaknessSignals(rec.weaknessSignals)
      : undefined;
  const weaknessSignals =
    rawWeaknessSignals && deletedSigSet
      ? rawWeaknessSignals.filter((item) => !deletedSigSet.has(item.id))
      : rawWeaknessSignals;
  const cleanedWeaknessSignals =
    weaknessSignals && weaknessSignals.length > 0 ? weaknessSignals : undefined;

  if (
    status === rec.status &&
    flagColor === rec.flagColor &&
    flagged === rec.flagged &&
    flaggedAt === rec.flaggedAt &&
    note === rec.note &&
    annotationsEqual(cleanedAnnotations, rec.annotations) &&
    stringArraysEqual(deletedAnnotationIds, rec.deletedAnnotationIds) &&
    aiAskCount === rec.aiAskCount &&
    lastAiAskedAt === rec.lastAiAskedAt &&
    weaknessSignalsEqual(cleanedWeaknessSignals, rec.weaknessSignals) &&
    stringArraysEqual(deletedWeaknessSignalIds, rec.deletedWeaknessSignalIds)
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
  if (flaggedAt !== undefined) {
    next.flaggedAt = flaggedAt;
  } else {
    delete next.flaggedAt;
  }
  if (cleanedAnnotations && cleanedAnnotations.length > 0) {
    next.annotations = cleanedAnnotations;
  } else {
    delete next.annotations;
  }
  if (deletedAnnotationIds && deletedAnnotationIds.length > 0) {
    next.deletedAnnotationIds = deletedAnnotationIds;
  } else {
    delete next.deletedAnnotationIds;
  }
  if (aiAskCount !== undefined) {
    next.aiAskCount = aiAskCount;
  } else {
    delete next.aiAskCount;
  }
  if (lastAiAskedAt !== undefined) {
    next.lastAiAskedAt = lastAiAskedAt;
  } else {
    delete next.lastAiAskedAt;
  }
  if (cleanedWeaknessSignals && cleanedWeaknessSignals.length > 0) {
    next.weaknessSignals = cleanedWeaknessSignals;
  } else {
    delete next.weaknessSignals;
  }
  if (deletedWeaknessSignalIds && deletedWeaknessSignalIds.length > 0) {
    next.deletedWeaknessSignalIds = deletedWeaknessSignalIds;
  } else {
    delete next.deletedWeaknessSignalIds;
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
  const conceptSet = new Set(uniqueConceptIds);
  let addedAtByConcept: Record<string, string> | undefined;
  if (rec.addedAtByConcept && typeof rec.addedAtByConcept === 'object' && !Array.isArray(rec.addedAtByConcept)) {
    const cleaned: Record<string, string> = {};
    for (const [cid, ts] of Object.entries(rec.addedAtByConcept)) {
      if (conceptSet.has(cid) && typeof ts === 'string' && ts.trim().length > 0) {
        cleaned[cid] = ts.trim();
      }
    }
    if (Object.keys(cleaned).length > 0) {
      addedAtByConcept = cleaned;
    }
  }
  const accent: CollectionAccent =
    rec.accent && VALID_COLLECTION_ACCENTS.has(rec.accent) ? rec.accent : 'primary';
  const nowIso = new Date().toISOString();
  return {
    id: rec.id,
    courseId: rec.courseId,
    name: typeof rec.name === 'string' && rec.name.trim() ? rec.name.trim() : '重点收藏',
    accent,
    conceptIds: uniqueConceptIds,
    ...(addedAtByConcept ? { addedAtByConcept } : {}),
    isDefault: Boolean(rec.isDefault || rec.id === `${rec.courseId}:default`),
    createdAt: rec.createdAt || nowIso,
    updatedAt: rec.updatedAt || nowIso,
  };
}

const MAX_QUOTED_EXCERPTS_PER_MESSAGE = 6;
const MAX_QUOTED_EXCERPT_CHARS = 1800;

export function normalizeAiCompactionPayload(raw: unknown): AiCompactionPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const checkpointId = typeof obj.checkpointId === 'string' ? obj.checkpointId.trim() : '';
  const rehydratedPromptText =
    typeof obj.rehydratedPromptText === 'string' ? obj.rehydratedPromptText.trim() : '';
  if (!checkpointId || !rehydratedPromptText) return null;

  const mode: AiCompactionPayload['mode'] =
    obj.mode === 'llm_summary' ? 'llm_summary' : 'local_degraded';
  const compactedTurnCount =
    typeof obj.compactedTurnCount === 'number' &&
    Number.isFinite(obj.compactedTurnCount) &&
    obj.compactedTurnCount >= 0
      ? Math.floor(obj.compactedTurnCount)
      : 0;
  const savedCharsEstimate =
    typeof obj.savedCharsEstimate === 'number' &&
    Number.isFinite(obj.savedCharsEstimate) &&
    obj.savedCharsEstimate >= 0
      ? Math.floor(obj.savedCharsEstimate)
      : 0;
  const initialGoal =
    typeof obj.initialGoal === 'string' ? obj.initialGoal.trim().slice(0, 400) : '';

  const phaseAnchors: AiCompactionPhaseAnchor[] = [];
  if (Array.isArray(obj.phaseAnchors)) {
    for (const item of obj.phaseAnchors) {
      if (!item || typeof item !== 'object') continue;
      const a = item as Record<string, unknown>;
      const cpId = typeof a.cpId === 'string' ? a.cpId.trim().slice(0, 40) : '';
      const summary = typeof a.summary === 'string' ? a.summary.trim().slice(0, 260) : '';
      if (!cpId || !summary) continue;
      const conceptIds = Array.isArray(a.conceptIds)
        ? Array.from(
            new Set(
              a.conceptIds
                .filter((cid): cid is string => typeof cid === 'string' && cid.trim().length > 0)
                .map((cid) => cid.trim()),
            ),
          )
        : [];
      phaseAnchors.push({ cpId, summary, conceptIds });
    }
  }

  const resolvedTakeaways = Array.isArray(obj.resolvedTakeaways)
    ? obj.resolvedTakeaways
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 300))
        .slice(0, 10)
    : [];

  const unresolvedBlockers = Array.isArray(obj.unresolvedBlockers)
    ? obj.unresolvedBlockers
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 300))
        .slice(0, 10)
    : [];

  const conceptPointers: AiCompactionConceptPointer[] = [];
  if (Array.isArray(obj.conceptPointers)) {
    const seen = new Set<string>();
    for (const item of obj.conceptPointers) {
      if (!item || typeof item !== 'object') continue;
      const p = item as Record<string, unknown>;
      const conceptId = typeof p.conceptId === 'string' ? p.conceptId.trim() : '';
      const titleZh = typeof p.titleZh === 'string' ? p.titleZh.trim() : '';
      const masteryLabel = typeof p.masteryLabel === 'string' ? p.masteryLabel.trim() : '';
      const oneLineAnchor = typeof p.oneLineAnchor === 'string' ? p.oneLineAnchor.trim() : '';
      if (!conceptId || seen.has(conceptId)) continue;
      seen.add(conceptId);
      conceptPointers.push({
        conceptId: conceptId.slice(0, 120),
        titleZh: (titleZh || conceptId).slice(0, 120),
        masteryLabel: (masteryLabel || '未评估').slice(0, 40),
        oneLineAnchor: oneLineAnchor.slice(0, 200),
      });
    }
  }

  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
      ? obj.createdAt
      : Date.now();

  return {
    checkpointId: checkpointId.slice(0, 80),
    mode,
    compactedTurnCount,
    savedCharsEstimate,
    initialGoal,
    phaseAnchors: phaseAnchors.slice(-4),
    resolvedTakeaways,
    unresolvedBlockers,
    conceptPointers,
    rehydratedPromptText: rehydratedPromptText.slice(0, 6000),
    createdAt,
  };
}

export function normalizeFsrsReviewLogRecord(raw: unknown): FsrsReviewLogRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const courseId = typeof obj.courseId === 'string' ? obj.courseId.trim() : '';
  const cardId = typeof obj.cardId === 'string' ? obj.cardId.trim() : '';
  const conceptId = typeof obj.conceptId === 'string' ? obj.conceptId.trim() : '';
  const rating =
    typeof obj.rating === 'string' && VALID_FSRS_RATINGS.has(obj.rating as FsrsRatingKey)
      ? (obj.rating as FsrsRatingKey)
      : null;
  if (!id || !courseId || !cardId || !rating) return null;

  const reviewedAt =
    typeof obj.reviewedAt === 'number' && Number.isFinite(obj.reviewedAt)
      ? Math.round(obj.reviewedAt)
      : Date.now();
  const stateBefore =
    typeof obj.stateBefore === 'number' && Number.isFinite(obj.stateBefore)
      ? Math.min(3, Math.max(0, Math.round(obj.stateBefore)))
      : 0;
  const stabilityAfter =
    typeof obj.stabilityAfter === 'number' && Number.isFinite(obj.stabilityAfter)
      ? Math.max(0, obj.stabilityAfter)
      : 0;
  const difficultyAfter =
    typeof obj.difficultyAfter === 'number' && Number.isFinite(obj.difficultyAfter)
      ? Math.min(10, Math.max(0, obj.difficultyAfter))
      : 0;
  const elapsedDays =
    typeof obj.elapsedDays === 'number' && Number.isFinite(obj.elapsedDays)
      ? Math.max(0, obj.elapsedDays)
      : 0;
  const scheduledDays =
    typeof obj.scheduledDays === 'number' && Number.isFinite(obj.scheduledDays)
      ? Math.max(0, obj.scheduledDays)
      : 0;
  const durationMs =
    typeof obj.durationMs === 'number' && Number.isFinite(obj.durationMs)
      ? Math.min(120_000, Math.max(0, Math.round(obj.durationMs)))
      : 0;
  const moduleId =
    typeof obj.moduleId === 'string' && obj.moduleId.trim().length > 0
      ? obj.moduleId.trim()
      : undefined;

  return {
    id,
    courseId,
    cardId,
    conceptId,
    ...(moduleId !== undefined ? { moduleId } : {}),
    rating,
    stateBefore,
    stabilityAfter,
    difficultyAfter,
    elapsedDays,
    scheduledDays,
    durationMs,
    reviewedAt,
  };
}

export function normalizeDailyStudyStatRecord(raw: unknown): DailyStudyStatRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const courseId = typeof obj.courseId === 'string' ? obj.courseId.trim() : '';
  const date = typeof obj.date === 'string' ? obj.date.trim() : '';
  const key =
    typeof obj.key === 'string' && obj.key.trim()
      ? obj.key.trim()
      : courseId && date
        ? `${courseId}:${date}`
        : '';
  if (!key || !courseId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  const nonNegInt = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;

  return {
    key,
    courseId,
    date,
    fsrsReviewed: nonNegInt(obj.fsrsReviewed),
    fsrsPassed: nonNegInt(obj.fsrsPassed),
    fsrsAgain: nonNegInt(obj.fsrsAgain),
    examQuestions: nonNegInt(obj.examQuestions),
    examCorrect: nonNegInt(obj.examCorrect),
    aiTurns: nonNegInt(obj.aiTurns),
    annotationsAdded: nonNegInt(obj.annotationsAdded),
    conceptsAssessed: nonNegInt(obj.conceptsAssessed),
    activeDurationSec: nonNegInt(obj.activeDurationSec),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim()
        : new Date().toISOString(),
  };
}

export function normalizeStudyReportRecord(raw: unknown): StudyReportRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const courseId = typeof obj.courseId === 'string' ? obj.courseId.trim() : '';
  const presetId: StudyReportPresetId =
    typeof obj.presetId === 'string' && VALID_REPORT_PRESETS.has(obj.presetId as StudyReportPresetId)
      ? (obj.presetId as StudyReportPresetId)
      : 'weekly_review';
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const markdownContent = typeof obj.markdownContent === 'string' ? obj.markdownContent : '';
  if (!id || !courseId || !title || !markdownContent.trim()) return null;

  const diagnosticsSnapshotJson =
    typeof obj.diagnosticsSnapshotJson === 'string' ? obj.diagnosticsSnapshotJson : '{}';
  const modelName =
    typeof obj.modelName === 'string' && obj.modelName.trim()
      ? obj.modelName.trim().slice(0, 120)
      : undefined;
  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
      ? Math.round(obj.createdAt)
      : Date.now();

  return {
    id: id.slice(0, 120),
    courseId,
    presetId,
    title: title.slice(0, 160),
    diagnosticsSnapshotJson,
    markdownContent,
    ...(modelName !== undefined ? { modelName } : {}),
    createdAt,
  };
}

export function sanitizePublicHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001F\u007F\\]/.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host || host.startsWith('[') || host.includes(':')) return null;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa') ||
    host === 'metadata.goog' ||
    host === 'instance-data' ||
    !host.includes('.')
  ) {
    return null;
  }
  const parts = host.split('.');
  if (parts.every((p) => /^(?:0x[0-9a-f]+|\d+)$/i.test(p))) {
    if (parts.length !== 4 || !parts.every((p) => /^(?:0|[1-9]\d{0,2})$/.test(p))) return null;
    const octets = parts.map(Number);
    if (octets.some((n) => n < 0 || n > 255)) return null;
    const [a, b] = octets;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    ) {
      return null;
    }
  }
  return parsed.toString();
}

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
  if (Array.isArray(obj.sourceCitations)) {
    const normalizedSources: AiSourceCitationRef[] = [];
    const seenNums = new Set<number>();
    for (const rawSrc of obj.sourceCitations) {
      if (!rawSrc || typeof rawSrc !== 'object') continue;
      const item = rawSrc as Record<string, unknown>;
      const num = typeof item.num === 'number' && Number.isInteger(item.num) && item.num > 0
        ? item.num
        : 0;
      const label = typeof item.label === 'string' ? item.label.trim().slice(0, 120) : '';
      const moduleId = typeof item.moduleId === 'string' ? item.moduleId.trim() : '';
      if (!num || !label || !moduleId || seenNums.has(num)) continue;
      seenNums.add(num);
      normalizedSources.push({
        num,
        label,
        kind: typeof item.kind === 'string' ? item.kind.trim().slice(0, 24) : 'concept',
        moduleId,
        ...(typeof item.blockId === 'string' && item.blockId.trim()
          ? { blockId: item.blockId.trim() }
          : {}),
        ...(typeof item.conceptId === 'string' && item.conceptId.trim()
          ? { conceptId: item.conceptId.trim() }
          : {}),
        excerpt: typeof item.excerpt === 'string' ? item.excerpt.trim().slice(0, 260) : '',
      });
      if (normalizedSources.length >= 16) break;
    }
    if (normalizedSources.length > 0) {
      msg.sourceCitations = normalizedSources;
    }
  }
  if (typeof obj.anchorConceptId === 'string' && obj.anchorConceptId.trim()) {
    msg.anchorConceptId = obj.anchorConceptId.trim();
  }
  if (Array.isArray(obj.attachments)) {
    const normalizedAttachments: AiMessageAttachmentRef[] = [];
    let totalExtractedChars = 0;
    for (const rawAtt of obj.attachments) {
      if (normalizedAttachments.length >= 8) break;
      if (!rawAtt || typeof rawAtt !== 'object') continue;
      const a = rawAtt as Record<string, unknown>;
      const kind: AiAttachmentKind | null =
        a.kind === 'image' || a.kind === 'text' || a.kind === 'pdf' ? a.kind : null;
      const attId = typeof a.id === 'string' ? a.id.trim().slice(0, 80) : '';
      const name = typeof a.name === 'string' ? a.name.replace(/[\r\n\u0000]/g, '').trim().slice(0, 120) : '';
      const mimeType = typeof a.mimeType === 'string' ? a.mimeType.trim().slice(0, 80) : '';
      const byteSize =
        typeof a.byteSize === 'number' && Number.isFinite(a.byteSize) && a.byteSize >= 0
          ? Math.floor(a.byteSize)
          : 0;
      if (!kind || !attId || !name || !mimeType) continue;
      // Reject Base64 data URIs sneaking into attachment metadata
      const mediaCacheId =
        typeof a.mediaCacheId === 'string' &&
        a.mediaCacheId.trim() &&
        !/^data:/i.test(a.mediaCacheId.trim())
          ? a.mediaCacheId.trim().slice(0, 80)
          : undefined;
      const nativePdfCacheId =
        typeof a.nativePdfCacheId === 'string' &&
        a.nativePdfCacheId.trim() &&
        !/^data:/i.test(a.nativePdfCacheId.trim())
          ? a.nativePdfCacheId.trim().slice(0, 80)
          : undefined;
      let extractedText: string | undefined;
      let truncated = Boolean(a.truncated);
      if (typeof a.extractedText === 'string' && a.extractedText.length > 0) {
        const remaining = Math.max(0, 60_000 - totalExtractedChars);
        const cap = Math.min(30_000, remaining);
        if (cap > 0) {
          if (a.extractedText.length > cap) {
            extractedText = a.extractedText.slice(0, cap);
            truncated = true;
          } else {
            extractedText = a.extractedText;
          }
          totalExtractedChars += extractedText.length;
        }
      }
      normalizedAttachments.push({
        id: attId,
        kind,
        name,
        mimeType,
        byteSize,
        ...(mediaCacheId ? { mediaCacheId } : {}),
        ...(typeof a.width === 'number' && Number.isFinite(a.width) && a.width > 0
          ? { width: Math.round(a.width) }
          : {}),
        ...(typeof a.height === 'number' && Number.isFinite(a.height) && a.height > 0
          ? { height: Math.round(a.height) }
          : {}),
        ...(nativePdfCacheId ? { nativePdfCacheId } : {}),
        ...(extractedText ? { extractedText } : {}),
        ...(typeof a.pageCount === 'number' && Number.isFinite(a.pageCount) && a.pageCount > 0
          ? { pageCount: Math.floor(a.pageCount) }
          : {}),
        ...(truncated ? { truncated: true } : {}),
      });
    }
    if (normalizedAttachments.length > 0) {
      msg.attachments = normalizedAttachments;
    }
  }
  if (Array.isArray(obj.webCitations)) {
    const validProviders = new Set<AiWebCitationProvider>([
      'native_gemini',
      'native_openai',
      'native_anthropic',
      'tavily',
      'serper',
      'brave',
      'exa',
      'searxng',
    ]);
    const normalizedWebCits: AiWebCitationRef[] = [];
    const seenNums = new Set<number>();
    for (const rawCit of obj.webCitations) {
      if (normalizedWebCits.length >= 16) break;
      if (!rawCit || typeof rawCit !== 'object') continue;
      const c = rawCit as Record<string, unknown>;
      const num =
        typeof c.num === 'number' && Number.isInteger(c.num) && c.num >= 1 && c.num <= 16
          ? c.num
          : 0;
      const safeUrl = sanitizePublicHttpUrl(c.url);
      if (!num || !safeUrl || seenNums.has(num)) continue;
      seenNums.add(num);
      const title =
        typeof c.title === 'string' && c.title.trim() ? c.title.trim().slice(0, 160) : safeUrl;
      const domain =
        typeof c.domain === 'string' && c.domain.trim()
          ? c.domain.trim().slice(0, 80)
          : new URL(safeUrl).hostname.slice(0, 80);
      const snippet = typeof c.snippet === 'string' ? c.snippet.trim().slice(0, 320) : '';
      const provider: AiWebCitationProvider =
        typeof c.provider === 'string' && validProviders.has(c.provider as AiWebCitationProvider)
          ? (c.provider as AiWebCitationProvider)
          : 'tavily';
      normalizedWebCits.push({
        num,
        title,
        url: safeUrl,
        domain,
        snippet,
        ...(typeof c.publishedAt === 'string' && c.publishedAt.trim()
          ? { publishedAt: c.publishedAt.trim().slice(0, 40) }
          : {}),
        provider,
      });
    }
    if (normalizedWebCits.length > 0) {
      msg.webCitations = normalizedWebCits;
    }
  }
  if (Array.isArray(obj.webMediaCatalog)) {
    const normalizedMedia: AiWebMediaItem[] = [];
    const seenIds = new Set<string>();
    for (const rawMed of obj.webMediaCatalog) {
      if (normalizedMedia.length >= 18) break;
      if (!rawMed || typeof rawMed !== 'object') continue;
      const m = rawMed as Record<string, unknown>;
      const medId = typeof m.id === 'string' ? m.id.trim().toUpperCase() : '';
      const kind = m.kind === 'image' || m.kind === 'video' ? m.kind : null;
      if (!kind || !/^(?:M(?:[1-9]|1[0-2])|V[1-6])$/.test(medId) || seenIds.has(medId)) continue;
      const sourceUrl = sanitizePublicHttpUrl(m.sourceUrl);
      const mediaUrl = sanitizePublicHttpUrl(m.mediaUrl);
      if (!sourceUrl || !mediaUrl) continue;
      const thumbnailUrl = sanitizePublicHttpUrl(m.thumbnailUrl) ?? undefined;
      const videoSourceType: AiVideoSourceType | undefined =
        m.videoSourceType === 'youtube' ||
        m.videoSourceType === 'bilibili' ||
        m.videoSourceType === 'mp4'
          ? m.videoSourceType
          : undefined;
      let videoId: string | undefined;
      if (typeof m.videoId === 'string') {
        const trimmedVid = m.videoId.trim();
        if (videoSourceType === 'youtube' && /^[A-Za-z0-9_-]{11}$/.test(trimmedVid)) {
          videoId = trimmedVid;
        } else if (videoSourceType === 'bilibili' && /^BV[0-9A-Za-z]{10}$/.test(trimmedVid)) {
          videoId = trimmedVid;
        }
      }
      seenIds.add(medId);
      normalizedMedia.push({
        id: medId,
        kind,
        title:
          typeof m.title === 'string' && m.title.trim() ? m.title.trim().slice(0, 160) : medId,
        sourceUrl,
        mediaUrl,
        ...(thumbnailUrl ? { thumbnailUrl } : {}),
        ...(videoSourceType ? { videoSourceType } : {}),
        ...(videoId ? { videoId } : {}),
        ...(typeof m.domain === 'string' && m.domain.trim()
          ? { domain: m.domain.trim().slice(0, 80) }
          : {}),
        ...(typeof m.width === 'number' && Number.isFinite(m.width) && m.width > 0
          ? { width: Math.round(m.width) }
          : {}),
        ...(typeof m.height === 'number' && Number.isFinite(m.height) && m.height > 0
          ? { height: Math.round(m.height) }
          : {}),
        ...(typeof m.durationSec === 'number' && Number.isFinite(m.durationSec) && m.durationSec > 0
          ? { durationSec: Math.round(m.durationSec) }
          : {}),
      });
    }
    if (normalizedMedia.length > 0) {
      msg.webMediaCatalog = normalizedMedia;
    }
  }
  if (obj.searchMeta && typeof obj.searchMeta === 'object' && !Array.isArray(obj.searchMeta)) {
    const sm = obj.searchMeta as Record<string, unknown>;
    const provider = typeof sm.provider === 'string' ? sm.provider.trim().slice(0, 40) : '';
    const query = typeof sm.query === 'string' ? sm.query.trim().slice(0, 240) : '';
    if (provider || query) {
      msg.searchMeta = {
        provider: provider || 'unknown',
        query,
        ...(sm.degraded ? { degraded: true } : {}),
        ...(typeof sm.errorReason === 'string' && sm.errorReason.trim()
          ? { errorReason: sm.errorReason.trim().slice(0, 240) }
          : {}),
      };
    }
  }
  if (typeof obj.error === 'string' && obj.error.trim()) {
    msg.error = obj.error.trim();
  }
  if (
    obj.kind === 'context_divider' ||
    obj.kind === 'compaction_anchor' ||
    obj.kind === 'message'
  ) {
    msg.kind = obj.kind;
  }
  if (obj.compaction !== undefined) {
    const normalizedCompaction = normalizeAiCompactionPayload(obj.compaction);
    if (normalizedCompaction) {
      msg.compaction = normalizedCompaction;
    }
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
    if (
      typeof rawTel.cachedInputTokens === 'number' &&
      Number.isFinite(rawTel.cachedInputTokens) &&
      rawTel.cachedInputTokens >= 0
    ) {
      tel.cachedInputTokens = rawTel.cachedInputTokens;
    }
    if (
      typeof rawTel.cacheWriteTokens === 'number' &&
      Number.isFinite(rawTel.cacheWriteTokens) &&
      rawTel.cacheWriteTokens >= 0
    ) {
      tel.cacheWriteTokens = rawTel.cacheWriteTokens;
    }
    if (rawTel.usageSource === 'actual' || rawTel.usageSource === 'estimated') {
      tel.usageSource = rawTel.usageSource;
    }
    if (
      rawTel.streamingTps === null ||
      (typeof rawTel.streamingTps === 'number' && Number.isFinite(rawTel.streamingTps))
    ) {
      tel.streamingTps = rawTel.streamingTps;
    }
    if (
      rawTel.e2eTps === null ||
      (typeof rawTel.e2eTps === 'number' && Number.isFinite(rawTel.e2eTps))
    ) {
      tel.e2eTps = rawTel.e2eTps;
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
    if (
      messages[i].role === 'assistant' &&
      messages[i].kind !== 'context_divider' &&
      messages[i].kind !== 'compaction_anchor'
    ) {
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
    ...(obj.disableImageGen ? { disableImageGen: true } : {}),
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

  const origin: AiMemoryOrigin | undefined =
    obj.origin === 'auto_distilled' || obj.origin === 'manual'
      ? obj.origin
      : undefined;
  const sourceQuote =
    typeof obj.sourceQuote === 'string' && obj.sourceQuote.trim()
      ? obj.sourceQuote.trim().slice(0, 240)
      : undefined;
  const preferenceSlot =
    typeof obj.preferenceSlot === 'string' && obj.preferenceSlot.trim()
      ? obj.preferenceSlot.trim().slice(0, 48)
      : undefined;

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
    ...(origin ? { origin } : {}),
    ...(sourceQuote ? { sourceQuote } : {}),
    ...(preferenceSlot ? { preferenceSlot } : {}),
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

export function applyLoadFilters(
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
  let textHighlights = filterByCourse(snapshot.textHighlights ?? []);
  const personalCards = filterByCourse(snapshot.personalCards ?? []);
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
  let fsrsReviewLogs = filterByCourse(snapshot.fsrsReviewLogs ?? []);
  const dailyStudyStats = filterByCourse(snapshot.dailyStudyStats ?? []);
  const studyReports = filterByCourse(snapshot.studyReports ?? []);

  let aiThreads = includeThreads ? filterByCourse(snapshot.aiThreads ?? []) : undefined;

  if (conceptSet) {
    conceptProgress = conceptProgress.filter((rec) => conceptSet.has(rec.conceptId));
    textHighlights = textHighlights.filter((hl) => Boolean(hl.conceptId && conceptSet.has(hl.conceptId)));
    fsrsCards = fsrsCards.filter((card) => conceptSet.has(card.conceptId));
    fsrsReviewLogs = fsrsReviewLogs.filter((log) => conceptSet.has(log.conceptId));
    wrongItems = wrongItems.filter((item) =>
      item.conceptIds.some((cid) => conceptSet.has(cid)),
    );
    collections = collections
      .map((col) => {
        const nextIds = col.conceptIds.filter((cid) => conceptSet.has(cid));
        let nextAddedAt: Record<string, string> | undefined;
        if (col.addedAtByConcept) {
          const filtered: Record<string, string> = {};
          for (const cid of nextIds) {
            if (col.addedAtByConcept[cid]) filtered[cid] = col.addedAtByConcept[cid];
          }
          if (Object.keys(filtered).length > 0) nextAddedAt = filtered;
        }
        return {
          ...col,
          conceptIds: nextIds,
          ...(nextAddedAt ? { addedAtByConcept: nextAddedAt } : {}),
        };
      })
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
    textHighlights,
    personalCards,
    collections,
    aiMemories,
    userSettings,
    fsrsReviewLogs,
    dailyStudyStats,
    studyReports,
    ...(aiThreads !== undefined ? { aiThreads } : {}),
  };

  return out;
}

export async function loadAllProgress(options?: ProgressLoadOptions): Promise<ProgressSnapshot> {
  const draftMirror = loadExamDraftsSync();
  const posMirror = loadReadingPositionsSync();
  const collectionsMirror = loadCollectionsSync();
  const highlightsMirror = loadAllTextHighlights();
  const personalCardsMirror = loadAllPersonalCards();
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
      rawReviewLogs,
      rawDailyStats,
      rawStudyReports,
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
      db.fsrsReviewLogs.toArray().catch(() => [] as FsrsReviewLogRecord[]),
      db.dailyStudyStats.toArray().catch(() => [] as DailyStudyStatRecord[]),
      db.studyReports.toArray().catch(() => [] as StudyReportRecord[]),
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
      await db.conceptProgress.bulkPut(migratedRecords).catch(() => {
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
    const fsrsReviewLogs = rawReviewLogs
      .map((r) => normalizeFsrsReviewLogRecord(r))
      .filter((r): r is FsrsReviewLogRecord => r !== null);
    const dailyStudyStats = rawDailyStats
      .map((d) => normalizeDailyStudyStatRecord(d))
      .filter((d): d is DailyStudyStatRecord => d !== null);
    const studyReports = rawStudyReports
      .map((r) => normalizeStudyReportRecord(r))
      .filter((r): r is StudyReportRecord => r !== null);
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
      textHighlights: highlightsMirror,
      personalCards: personalCardsMirror,
      collections,
      aiMemories,
      userSettings,
      fsrsReviewLogs,
      dailyStudyStats,
      studyReports,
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
        textHighlights: hasStoredTextHighlightsMirror()
          ? highlightsMirror
          : (parsed.textHighlights ?? [])
              .map((h) => normalizeTextHighlightRecord(h))
              .filter((h): h is TextHighlightRecord => h !== null),
        personalCards: hasStoredPersonalCardsMirror()
          ? personalCardsMirror
          : (parsed.personalCards ?? [])
              .map((c) => normalizePersonalSupplementCard(c))
              .filter((c): c is PersonalSupplementCard => c !== null),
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
        fsrsReviewLogs: (parsed.fsrsReviewLogs ?? [])
          .map((r) => normalizeFsrsReviewLogRecord(r))
          .filter((r): r is FsrsReviewLogRecord => r !== null),
        dailyStudyStats: (parsed.dailyStudyStats ?? [])
          .map((d) => normalizeDailyStudyStatRecord(d))
          .filter((d): d is DailyStudyStatRecord => d !== null),
        studyReports: (parsed.studyReports ?? [])
          .map((r) => normalizeStudyReportRecord(r))
          .filter((r): r is StudyReportRecord => r !== null),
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
      textHighlights: highlightsMirror,
      personalCards: personalCardsMirror,
      collections: Object.values(collectionsMirror),
      aiMemories: [],
      userSettings: [],
      fsrsReviewLogs: [],
      dailyStudyStats: [],
      studyReports: [],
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

export async function deleteFsrsCard(cardId: string): Promise<void> {
  try {
    await db.fsrsCards.delete(cardId);
  } catch {
    const snap = await loadAllProgress();
    snap.fsrsCards = snap.fsrsCards.filter((c) => c.id !== cardId);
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
  const normalized = normalizeExamAttemptRecord(record);
  try {
    await db.examAttempts.put(normalized);
  } catch {
    const snap = await loadAllProgress();
    const idx = snap.examAttempts.findIndex((r) => r.id === normalized.id);
    if (idx >= 0) snap.examAttempts[idx] = normalized;
    else snap.examAttempts.push(normalized);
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
// Tier-1 Analytics Logs, Daily Study Stats & Saved Study Reports CRUD
// ─────────────────────────────────────────────────────────────────────────────

export async function appendFsrsReviewLog(
  record: FsrsReviewLogRecord,
): Promise<FsrsReviewLogRecord> {
  const normalized = normalizeFsrsReviewLogRecord(record);
  if (!normalized) {
    throw new Error('Invalid FsrsReviewLogRecord');
  }
  try {
    await db.fsrsReviewLogs.put(normalized);
  } catch {
    const snap = await loadAllProgress();
    const list = snap.fsrsReviewLogs ?? [];
    const idx = list.findIndex((item) => item.id === normalized.id);
    if (idx >= 0) list[idx] = normalized;
    else list.push(normalized);
    snap.fsrsReviewLogs = list;
    await persistFallbackSnapshot(snap);
  }
  return normalized;
}

export async function deleteFsrsReviewLogById(logId: string): Promise<void> {
  if (!logId) return;
  try {
    await db.fsrsReviewLogs.delete(logId);
  } catch {
    const snap = await loadAllProgress();
    snap.fsrsReviewLogs = (snap.fsrsReviewLogs ?? []).filter((item) => item.id !== logId);
    await persistFallbackSnapshot(snap);
  }
}

export async function listFsrsReviewLogs(
  courseId?: string,
  options?: { sinceMs?: number },
): Promise<FsrsReviewLogRecord[]> {
  const sinceMs =
    typeof options?.sinceMs === 'number' && Number.isFinite(options.sinceMs)
      ? options.sinceMs
      : undefined;
  const filterAndSort = (items: FsrsReviewLogRecord[]): FsrsReviewLogRecord[] =>
    items
      .map((r) => normalizeFsrsReviewLogRecord(r))
      .filter((r): r is FsrsReviewLogRecord => {
        if (!r) return false;
        if (courseId && r.courseId !== courseId) return false;
        if (sinceMs !== undefined && r.reviewedAt < sinceMs) return false;
        return true;
      })
      .sort((a, b) => b.reviewedAt - a.reviewedAt || a.id.localeCompare(b.id));

  try {
    const raw = courseId
      ? await db.fsrsReviewLogs
          .where('[courseId+reviewedAt]')
          .between(
            [courseId, sinceMs ?? Dexie.minKey],
            [courseId, Dexie.maxKey],
            true,
            true,
          )
          .toArray()
      : await db.fsrsReviewLogs.toArray();
    return filterAndSort(raw);
  } catch {
    const snap = await loadAllProgress();
    return filterAndSort(snap.fsrsReviewLogs ?? []);
  }
}

export async function pruneOldFsrsReviewLogs(
  courseId: string,
  keepDays: number = 180,
): Promise<number> {
  const safeDays = Math.max(1, Math.floor(Number.isFinite(keepDays) ? keepDays : 180));
  const cutoffMs = Date.now() - safeDays * 86_400_000;
  try {
    const toDelete = await db.fsrsReviewLogs
      .where('[courseId+reviewedAt]')
      .between([courseId, Dexie.minKey], [courseId, cutoffMs], true, false)
      .primaryKeys();
    if (toDelete.length > 0) {
      await db.fsrsReviewLogs.bulkDelete(toDelete);
    }
    return toDelete.length;
  } catch {
    const snap = await loadAllProgress();
    const prev = snap.fsrsReviewLogs ?? [];
    const kept = prev.filter((r) => !(r.courseId === courseId && r.reviewedAt < cutoffMs));
    const removed = prev.length - kept.length;
    if (removed > 0) {
      snap.fsrsReviewLogs = kept;
      await persistFallbackSnapshot(snap);
    }
    return removed;
  }
}

export async function upsertDailyStudyStat(
  record: DailyStudyStatRecord,
): Promise<DailyStudyStatRecord> {
  const normalized = normalizeDailyStudyStatRecord(record);
  if (!normalized) {
    throw new Error('Invalid DailyStudyStatRecord');
  }
  try {
    await db.dailyStudyStats.put(normalized);
  } catch {
    const snap = await loadAllProgress();
    const list = snap.dailyStudyStats ?? [];
    const idx = list.findIndex((item) => item.key === normalized.key);
    if (idx >= 0) list[idx] = normalized;
    else list.push(normalized);
    snap.dailyStudyStats = list;
    await persistFallbackSnapshot(snap);
  }
  return normalized;
}

export async function listDailyStudyStats(courseId?: string): Promise<DailyStudyStatRecord[]> {
  const filterAndSort = (items: DailyStudyStatRecord[]): DailyStudyStatRecord[] =>
    items
      .map((d) => normalizeDailyStudyStatRecord(d))
      .filter((d): d is DailyStudyStatRecord => {
        if (!d) return false;
        if (courseId && d.courseId !== courseId) return false;
        return true;
      })
      .sort((a, b) => a.date.localeCompare(b.date));

  try {
    const raw = courseId
      ? await db.dailyStudyStats.where('courseId').equals(courseId).toArray()
      : await db.dailyStudyStats.toArray();
    return filterAndSort(raw);
  } catch {
    const snap = await loadAllProgress();
    return filterAndSort(snap.dailyStudyStats ?? []);
  }
}

export async function upsertStudyReport(
  record: StudyReportRecord,
): Promise<StudyReportRecord> {
  const normalized = normalizeStudyReportRecord(record);
  if (!normalized) {
    throw new Error('Invalid StudyReportRecord');
  }
  try {
    await db.studyReports.put(normalized);
  } catch {
    const snap = await loadAllProgress();
    const list = snap.studyReports ?? [];
    const idx = list.findIndex((item) => item.id === normalized.id);
    if (idx >= 0) list[idx] = normalized;
    else list.push(normalized);
    snap.studyReports = list;
    await persistFallbackSnapshot(snap);
  }
  return normalized;
}

export async function listStudyReports(courseId?: string): Promise<StudyReportRecord[]> {
  const filterAndSort = (items: StudyReportRecord[]): StudyReportRecord[] =>
    items
      .map((r) => normalizeStudyReportRecord(r))
      .filter((r): r is StudyReportRecord => {
        if (!r) return false;
        if (courseId && r.courseId !== courseId) return false;
        return true;
      })
      .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));

  try {
    const raw = courseId
      ? await db.studyReports
          .where('[courseId+createdAt]')
          .between([courseId, Dexie.minKey], [courseId, Dexie.maxKey], true, true)
          .toArray()
      : await db.studyReports.toArray();
    return filterAndSort(raw);
  } catch {
    const snap = await loadAllProgress();
    return filterAndSort(snap.studyReports ?? []);
  }
}

export async function deleteStudyReport(id: string): Promise<void> {
  try {
    await db.studyReports.delete(id);
  } catch {
    const snap = await loadAllProgress();
    if (snap.studyReports) {
      snap.studyReports = snap.studyReports.filter((r) => r.id !== id);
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
  if (
    Array.isArray(snapshot.readingPositions) ||
    Array.isArray(snapshot.textHighlights) ||
    Array.isArray(snapshot.personalCards)
  ) {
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
  if (Array.isArray(snapshot.aiMemories)) {
    inferred.add('ai_memories');
  }
  if (Array.isArray(snapshot.userSettings)) {
    inferred.add('prompt_presets');
  }
  if (
    Array.isArray(snapshot.fsrsReviewLogs) ||
    Array.isArray(snapshot.dailyStudyStats) ||
    Array.isArray(snapshot.studyReports)
  ) {
    inferred.add('analytics_logs');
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
  let nextTextHighlights = (current.textHighlights ?? [])
    .map((h) => normalizeTextHighlightRecord(h))
    .filter((h): h is TextHighlightRecord => h !== null);
  let nextPersonalCards = (current.personalCards ?? [])
    .map((c) => normalizePersonalSupplementCard(c))
    .filter((c): c is PersonalSupplementCard => c !== null);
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
  let nextFsrsReviewLogs = (current.fsrsReviewLogs ?? [])
    .map((r) => normalizeFsrsReviewLogRecord(r))
    .filter((r): r is FsrsReviewLogRecord => r !== null);
  let nextDailyStudyStats = (current.dailyStudyStats ?? [])
    .map((d) => normalizeDailyStudyStatRecord(d))
    .filter((d): d is DailyStudyStatRecord => d !== null);
  let nextStudyReports = (current.studyReports ?? [])
    .map((r) => normalizeStudyReportRecord(r))
    .filter((r): r is StudyReportRecord => r !== null);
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
      const deletedAnnIds = mergeTombstoneIds(
        local?.deletedAnnotationIds,
        normalized.deletedAnnotationIds,
      );
      const deletedSigIds = mergeTombstoneIds(
        local?.deletedWeaknessSignalIds,
        normalized.deletedWeaknessSignalIds,
      );
      const annTombstones = new Set(deletedAnnIds ?? []);
      const mergedAnns = mergeConceptAnnotations(local?.annotations, normalized.annotations)?.filter(
        (item) => !annTombstones.has(item.id),
      );
      const mergedSignals = mergeConceptWeaknessSignals(
        local?.weaknessSignals,
        normalized.weaknessSignals,
        deletedSigIds,
      );
      const mergedAskCount = Math.max(local?.aiAskCount ?? 0, normalized.aiAskCount ?? 0);
      const mergedLastAsked =
        normalized.lastAiAskedAt && local?.lastAiAskedAt
          ? normalized.lastAiAskedAt >= local.lastAiAskedAt
            ? normalized.lastAiAskedAt
            : local.lastAiAskedAt
          : normalized.lastAiAskedAt ?? local?.lastAiAskedAt;
      const outRec: ConceptProgressRecord = { ...normalized };
      if (mergedAnns && mergedAnns.length > 0) outRec.annotations = mergedAnns;
      else delete outRec.annotations;
      if (deletedAnnIds && deletedAnnIds.length > 0) outRec.deletedAnnotationIds = deletedAnnIds;
      else delete outRec.deletedAnnotationIds;
      if (mergedSignals && mergedSignals.length > 0) outRec.weaknessSignals = mergedSignals;
      else delete outRec.weaknessSignals;
      if (deletedSigIds && deletedSigIds.length > 0) outRec.deletedWeaknessSignalIds = deletedSigIds;
      else delete outRec.deletedWeaknessSignalIds;
      if (mergedAskCount > 0) outRec.aiAskCount = mergedAskCount;
      if (mergedLastAsked) outRec.lastAiAskedAt = mergedLastAsked;
      if (outRec.flagColor && !outRec.flaggedAt) {
        outRec.flaggedAt = local?.flaggedAt ?? outRec.updatedAt;
      }
      return outRec;
    });
    nextConceptProgress = replaceScoped(
      nextConceptProgress,
      incomingList,
      scopedCourseId,
      (r) => r.courseId,
    );
  } else if (hasFlagsCollections && !hasMasteryNotes) {
    // Merge ONLY flagColor/flagged onto existing conceptProgress, preserving local status, note, annotations & telemetry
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
    // Merge status/note/annotations/weakness onto existing conceptProgress, preserving local flagColor/flagged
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
      const deletedAnnIds = mergeTombstoneIds(
        local?.deletedAnnotationIds,
        normalized.deletedAnnotationIds,
      );
      const deletedSigIds = mergeTombstoneIds(
        local?.deletedWeaknessSignalIds,
        normalized.deletedWeaknessSignalIds,
      );
      const annTombstones = new Set(deletedAnnIds ?? []);
      const mergedAnns = mergeConceptAnnotations(local?.annotations, normalized.annotations)?.filter(
        (item) => !annTombstones.has(item.id),
      );
      const mergedSignals = mergeConceptWeaknessSignals(
        local?.weaknessSignals,
        normalized.weaknessSignals,
        deletedSigIds,
      );
      const mergedAskCount = Math.max(local?.aiAskCount ?? 0, normalized.aiAskCount ?? 0);
      const mergedLastAsked =
        normalized.lastAiAskedAt && local?.lastAiAskedAt
          ? normalized.lastAiAskedAt >= local.lastAiAskedAt
            ? normalized.lastAiAskedAt
            : local.lastAiAskedAt
          : normalized.lastAiAskedAt ?? local?.lastAiAskedAt;
      const nextRec: ConceptProgressRecord = {
        ...normalized,
        flagColor: preservedFlag,
        flagged: Boolean(preservedFlag),
        ...(preservedFlag && local?.flaggedAt ? { flaggedAt: local.flaggedAt } : {}),
      };
      if (mergedAnns && mergedAnns.length > 0) {
        nextRec.annotations = mergedAnns;
      } else {
        delete nextRec.annotations;
      }
      if (deletedAnnIds && deletedAnnIds.length > 0) {
        nextRec.deletedAnnotationIds = deletedAnnIds;
      } else {
        delete nextRec.deletedAnnotationIds;
      }
      if (mergedSignals && mergedSignals.length > 0) {
        nextRec.weaknessSignals = mergedSignals;
      } else {
        delete nextRec.weaknessSignals;
      }
      if (deletedSigIds && deletedSigIds.length > 0) {
        nextRec.deletedWeaknessSignalIds = deletedSigIds;
      } else {
        delete nextRec.deletedWeaknessSignalIds;
      }
      if (mergedAskCount > 0) {
        nextRec.aiAskCount = mergedAskCount;
      } else {
        delete nextRec.aiAskCount;
      }
      if (mergedLastAsked) {
        nextRec.lastAiAskedAt = mergedLastAsked;
      } else {
        delete nextRec.lastAiAskedAt;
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

  if (hasMasteryNotes && Array.isArray(incoming.textHighlights)) {
    const incomingHighlights = incoming.textHighlights
      .map((h) => normalizeTextHighlightRecord(h))
      .filter((h): h is TextHighlightRecord => h !== null);
    const replaced = replaceScoped(
      nextTextHighlights,
      incomingHighlights,
      scopedCourseId,
      (h) => h.courseId,
    );
    const deduped = new Map<string, TextHighlightRecord>();
    for (const item of replaced) deduped.set(item.id, item);
    nextTextHighlights = Array.from(deduped.values());
  }

  if (hasMasteryNotes && Array.isArray(incoming.personalCards)) {
    const incomingCards = incoming.personalCards
      .map((c) => normalizePersonalSupplementCard(c))
      .filter((c): c is PersonalSupplementCard => c !== null);
    const replaced = replaceScoped(
      nextPersonalCards,
      incomingCards,
      scopedCourseId,
      (c) => c.courseId,
    );
    const deduped = new Map<string, PersonalSupplementCard>();
    for (const item of replaced) deduped.set(item.id, item);
    nextPersonalCards = Array.from(deduped.values());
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
      const sanitizedAttempts = incoming.examAttempts.map((a) => normalizeExamAttemptRecord(a));
      nextExamAttempts = replaceScoped(
        nextExamAttempts,
        sanitizedAttempts,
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
    const sanitizedIncomingCards = incoming.fsrsCards.map((c) => sanitizeStoredFsrsCard(c));
    nextFsrsCards = replaceScoped(
      nextFsrsCards,
      sanitizedIncomingCards,
      scopedCourseId,
      (c) => c.courseId,
    );
  }

  const hasAiMemories =
    sectionSet.has('ai_memories') || sectionSet.has('ai_memories_presets');
  const hasPromptPresets =
    sectionSet.has('prompt_presets') || sectionSet.has('ai_memories_presets');

  if (hasAiMemories && Array.isArray(incoming.aiMemories)) {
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

  if (hasPromptPresets && Array.isArray(incoming.userSettings)) {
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

  if (sectionSet.has('analytics_logs')) {
    if (Array.isArray(incoming.fsrsReviewLogs)) {
      const incomingLogs = incoming.fsrsReviewLogs
        .map((r) => normalizeFsrsReviewLogRecord(r))
        .filter((r): r is FsrsReviewLogRecord => r !== null);
      nextFsrsReviewLogs = replaceScoped(
        nextFsrsReviewLogs,
        incomingLogs,
        scopedCourseId,
        (r) => r.courseId,
      );
    }
    if (Array.isArray(incoming.dailyStudyStats)) {
      const incomingStats = incoming.dailyStudyStats
        .map((d) => normalizeDailyStudyStatRecord(d))
        .filter((d): d is DailyStudyStatRecord => d !== null);
      nextDailyStudyStats = replaceScoped(
        nextDailyStudyStats,
        incomingStats,
        scopedCourseId,
        (d) => d.courseId,
      );
    }
    if (Array.isArray(incoming.studyReports)) {
      const incomingReports = incoming.studyReports
        .map((r) => normalizeStudyReportRecord(r))
        .filter((r): r is StudyReportRecord => r !== null);
      nextStudyReports = replaceScoped(
        nextStudyReports,
        incomingReports,
        scopedCourseId,
        (r) => r.courseId,
      );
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
      textHighlights: nextTextHighlights,
      personalCards: nextPersonalCards,
      collections: nextCollections,
      aiMemories: nextAiMemories,
      userSettings: nextUserSettings,
      fsrsReviewLogs: nextFsrsReviewLogs,
      dailyStudyStats: nextDailyStudyStats,
      studyReports: nextStudyReports,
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
  if (sectionSet.has('mastery_notes') && Array.isArray(snapshot.textHighlights)) {
    replaceAllTextHighlights(merged.textHighlights ?? [], {
      persistToStorage: true,
      source: 'hydrate',
    });
  }
  if (sectionSet.has('mastery_notes') && Array.isArray(snapshot.personalCards)) {
    replaceAllPersonalCards(merged.personalCards ?? [], {
      persistToStorage: true,
      source: 'hydrate',
    });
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
    if (sectionSet.has('ai_memories') || sectionSet.has('ai_memories_presets')) {
      tablesToTouch.push(db.aiMemories);
    }
    if (sectionSet.has('prompt_presets') || sectionSet.has('ai_memories_presets')) {
      tablesToTouch.push(db.userSettings);
    }
    if (sectionSet.has('analytics_logs')) {
      if (Array.isArray(snapshot.fsrsReviewLogs)) tablesToTouch.push(db.fsrsReviewLogs);
      if (Array.isArray(snapshot.dailyStudyStats)) tablesToTouch.push(db.dailyStudyStats);
      if (Array.isArray(snapshot.studyReports)) tablesToTouch.push(db.studyReports);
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
        if (sectionSet.has('ai_memories') || sectionSet.has('ai_memories_presets')) {
          if (Array.isArray(snapshot.aiMemories)) {
            await db.aiMemories.clear();
            if ((merged.aiMemories ?? []).length) {
              await db.aiMemories.bulkPut(merged.aiMemories!);
            }
          }
        }
        if (sectionSet.has('prompt_presets') || sectionSet.has('ai_memories_presets')) {
          if (Array.isArray(snapshot.userSettings)) {
            await db.userSettings.clear();
            if ((merged.userSettings ?? []).length) {
              await db.userSettings.bulkPut(merged.userSettings!);
            }
          }
        }
        if (sectionSet.has('analytics_logs')) {
          if (Array.isArray(snapshot.fsrsReviewLogs)) {
            await db.fsrsReviewLogs.clear();
            if ((merged.fsrsReviewLogs ?? []).length) {
              await db.fsrsReviewLogs.bulkPut(merged.fsrsReviewLogs!);
            }
          }
          if (Array.isArray(snapshot.dailyStudyStats)) {
            await db.dailyStudyStats.clear();
            if ((merged.dailyStudyStats ?? []).length) {
              await db.dailyStudyStats.bulkPut(merged.dailyStudyStats!);
            }
          }
          if (Array.isArray(snapshot.studyReports)) {
            await db.studyReports.clear();
            if ((merged.studyReports ?? []).length) {
              await db.studyReports.bulkPut(merged.studyReports!);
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
  clearTextHighlightsLocalStorage();
  clearPersonalCardsLocalStorage();
  clearExamDatesLocalStorage();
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
        db.fsrsReviewLogs,
        db.dailyStudyStats,
        db.studyReports,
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
          db.fsrsReviewLogs.clear(),
          db.dailyStudyStats.clear(),
          db.studyReports.clear(),
        ]);
      },
    );
  } catch {
    // IndexedDB unavailable in restricted environments / Node tests
  }
}
