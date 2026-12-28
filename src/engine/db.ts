import Dexie, { type Table } from 'dexie';
import type { MasteryStatus } from '@schema/index';
import { normalizeMasteryStatus } from '@/lib/mastery';

export type ConfidenceLevel = 'sure' | 'unsure' | 'guess';

export interface ConceptProgressRecord {
  key: string; // `${courseId}:${conceptId}`
  courseId: string;
  conceptId: string;
  status: MasteryStatus;
  note: string;
  flagged?: boolean;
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

class ScholarKitDB extends Dexie {
  conceptProgress!: Table<ConceptProgressRecord, string>;
  fsrsCards!: Table<StoredFsrsCard, string>;
  examAttempts!: Table<ExamAttemptRecord, string>;
  wrongItems!: Table<WrongItemRecord, string>;
  examDrafts!: Table<ExamDraftRecord, string>;
  readingPositions!: Table<ReadingPositionRecord, string>;
  collections!: Table<ConceptCollectionRecord, string>;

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
  }
}

export const db = new ScholarKitDB();

const LS_FALLBACK_KEY = 'scholarkit:fallback-state:v1';
const LS_EXAM_DRAFTS_KEY = 'scholarkit:exam-drafts:v1';
const LS_READING_POS_KEY = 'scholarkit:reading-positions:v1';
const LS_COLLECTIONS_KEY = 'scholarkit:collections:v1';

export interface ProgressSnapshot {
  schemaVersion: 1;
  exportedAt: string;
  conceptProgress: ConceptProgressRecord[];
  fsrsCards: StoredFsrsCard[];
  examAttempts: ExamAttemptRecord[];
  wrongItems: WrongItemRecord[];
  examDrafts?: ExamDraftRecord[];
  readingPositions?: ReadingPositionRecord[];
  collections?: ConceptCollectionRecord[];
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

export function loadExamDraftsSync(): Record<string, ExamDraftRecord> {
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

const VALID_COLLECTION_ACCENTS = new Set<CollectionAccent>([
  'primary',
  'core',
  'warn',
  'ok',
  'l4',
]);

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

export function loadCollectionsSync(): Record<string, ConceptCollectionRecord> {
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

function normalizeConceptProgressRecord(
  rec: ConceptProgressRecord,
): ConceptProgressRecord {
  const status = normalizeMasteryStatus(rec.status);
  return status === rec.status ? rec : { ...rec, status };
}

export async function loadAllProgress(): Promise<ProgressSnapshot> {
  const draftMirror = loadExamDraftsSync();
  const posMirror = loadReadingPositionsSync();
  const collectionsMirror = loadCollectionsSync();
  try {
    const [
      rawConceptProgress,
      fsrsCards,
      examAttempts,
      wrongItems,
      idbDrafts,
      idbPositions,
      idbCollections,
    ] = await Promise.all([
      db.conceptProgress.toArray(),
      db.fsrsCards.toArray(),
      db.examAttempts.toArray(),
      db.wrongItems.toArray(),
      db.examDrafts.toArray().catch(() => [] as ExamDraftRecord[]),
      db.readingPositions.toArray().catch(() => [] as ReadingPositionRecord[]),
      db.collections.toArray().catch(() => [] as ConceptCollectionRecord[]),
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
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      conceptProgress,
      fsrsCards,
      examAttempts,
      wrongItems,
      examDrafts,
      readingPositions,
      collections,
    };
  } catch {
    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ProgressSnapshot;
        return {
          ...parsed,
          conceptProgress: (parsed.conceptProgress ?? []).map(normalizeConceptProgressRecord),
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
        };
      }
    } catch {
      // ignore storage errors in restricted environments
    }
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      conceptProgress: [],
      fsrsCards: [],
      examAttempts: [],
      wrongItems: [],
      examDrafts: Object.values(draftMirror),
      readingPositions: Object.values(posMirror),
      collections: Object.values(collectionsMirror),
    };
  }
}

export async function persistFallbackSnapshot(snapshot: ProgressSnapshot): Promise<void> {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(snapshot));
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
    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as ProgressSnapshot;
        if (Array.isArray(parsed.collections)) {
          parsed.collections = parsed.collections.filter((c) => c.id !== collectionId);
          await persistFallbackSnapshot(parsed);
        }
      }
    } catch {
      // ignore
    }
  }
}

export async function replaceAllProgress(snapshot: ProgressSnapshot): Promise<void> {
  const normalizedConceptProgress = (snapshot.conceptProgress ?? []).map(
    normalizeConceptProgressRecord,
  );
  const nextDrafts = snapshot.examDrafts ?? [];
  const nextPositions = snapshot.readingPositions ?? [];
  const nextCollections = (snapshot.collections ?? [])
    .filter(
      (c): c is ConceptCollectionRecord =>
        Boolean(c && typeof c === 'object' && typeof c.id === 'string' && typeof c.courseId === 'string'),
    )
    .map(normalizeCollectionRecord);
  const normalizedSnapshot: ProgressSnapshot = {
    ...snapshot,
    conceptProgress: normalizedConceptProgress,
    examDrafts: nextDrafts,
    readingPositions: nextPositions,
    collections: nextCollections,
  };
  const draftMap: Record<string, ExamDraftRecord> = {};
  for (const d of nextDrafts) draftMap[d.id] = d;
  writeExamDraftsMirror(draftMap);
  const posMap: Record<string, ReadingPositionRecord> = {};
  for (const p of nextPositions) posMap[p.key] = p;
  writeReadingPositionsMirror(posMap);
  const colMap: Record<string, ConceptCollectionRecord> = {};
  for (const c of nextCollections) colMap[c.id] = c;
  writeCollectionsMirror(colMap);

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
      ],
      async () => {
        await db.conceptProgress.clear();
        await db.fsrsCards.clear();
        await db.examAttempts.clear();
        await db.wrongItems.clear();
        await db.examDrafts.clear();
        await db.readingPositions.clear();
        await db.collections.clear();
        if (normalizedConceptProgress.length) {
          await db.conceptProgress.bulkPut(normalizedConceptProgress);
        }
        if (snapshot.fsrsCards.length) {
          await db.fsrsCards.bulkPut(snapshot.fsrsCards);
        }
        if (snapshot.examAttempts.length) {
          await db.examAttempts.bulkPut(snapshot.examAttempts);
        }
        if (snapshot.wrongItems.length) {
          await db.wrongItems.bulkPut(snapshot.wrongItems);
        }
        if (nextDrafts.length) {
          await db.examDrafts.bulkPut(nextDrafts);
        }
        if (nextPositions.length) {
          await db.readingPositions.bulkPut(nextPositions);
        }
        if (nextCollections.length) {
          await db.collections.bulkPut(nextCollections);
        }
      },
    );
  } catch {
    await persistFallbackSnapshot(normalizedSnapshot);
  }
}
