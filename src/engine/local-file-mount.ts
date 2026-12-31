import Dexie, { type Table } from 'dexie';
import {
  STUDY_COLOR_LEGENDS_SETTING_KIND,
  hydrateColorLegendsMirror,
  setColorLegendsMemoryOnly,
} from '@/lib/annotation-colors';
import {
  CUSTOM_INLINE_CLOZES_SETTING_KIND,
  SUPPRESSED_SYSTEM_CLOZES_SETTING_KIND,
  extractCustomInlineClozesFromUserSettings,
  extractSuppressedSystemClozesFromUserSettings,
  hydrateInlineClozesMirror,
  setInlineClozesMemoryOnly,
} from '@/lib/inline-clozes';
import {
  loadAllTextHighlights,
  replaceAllTextHighlights,
  setTextHighlightsMemoryOnly,
} from '@/lib/text-highlights';
import {
  loadAllPersonalCards,
  replaceAllPersonalCards,
  setExamDatesMemoryOnly,
  setPersonalCardsMemoryOnly,
} from '@/lib/exam-sprint';
import {
  clearBrowserStudyTables,
  isProgressSectionKey,
  loadAllProgress,
  mergeProgressSnapshots,
  replaceAllProgress,
  resolveImportSections,
  stripEphemeralCachePayloadsFromThread,
  type ProgressImportSnapshot,
  type ProgressSectionKey,
  type ProgressSnapshot,
} from './db';

export type LocalMountPermissionState = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface LocalMountStatus {
  supported: boolean;
  mounted: boolean;
  hasStoredHandle: boolean;
  fileName: string | null;
  permissionState: LocalMountPermissionState;
  localFileOnlyMode: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export const LOCAL_MOUNT_CHANGE_EVENT = 'scholarkit:local-mount-changed';
export const LOCAL_SNAPSHOT_HYDRATE_EVENT = 'scholarkit:local-snapshot-hydrate';

const ACTIVE_HANDLE_KEY = 'active-progress-file';
const WRITE_DEBOUNCE_MS = 15_000;

interface MountWritableLike {
  write(data: Blob | string): Promise<void>;
  close(): Promise<void>;
}

export interface MountFileHandleLike {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<MountWritableLike>;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

interface StoredMountHandleRecord {
  key: string;
  handle: MountFileHandleLike;
  fileName: string;
  localFileOnlyMode: boolean;
  lastSyncedAt: string | null;
}

class ScholarKitMountHandlesDB extends Dexie {
  handles!: Table<StoredMountHandleRecord, string>;

  constructor() {
    super('ScholarKitMountHandlesDB');
    this.version(1).stores({
      handles: 'key',
    });
  }
}

const handlesDb = new ScholarKitMountHandlesDB();
handlesDb.on('versionchange', () => {
  handlesDb.close();
});

// Fallback in-memory handle store when IndexedDB is unavailable (e.g. Node unit tests)
let memoryStoredRecord: StoredMountHandleRecord | null = null;
let activeHandle: MountFileHandleLike | null = null;
let lastHydratedSnapshot: ProgressSnapshot | null = null;
let demoSandboxMemoryOnly = false;

/**
 * Enables strict in-memory sandbox isolation for standalone analytics/report demos.
 * Guarantees zero browser IndexedDB writes and zero mounted-file disk writes.
 */
export function setDemoSandboxMemoryOnly(active: boolean): void {
  demoSandboxMemoryOnly = active;
  if (active) {
    setTextHighlightsMemoryOnly(true);
    setColorLegendsMemoryOnly(true);
    setInlineClozesMemoryOnly(true);
    setExamDatesMemoryOnly(true);
    setPersonalCardsMemoryOnly(true);
  }
}

export function isDemoSandboxMemoryOnly(): boolean {
  return demoSandboxMemoryOnly;
}

type StudySnapshotProvider = () => Partial<ProgressSnapshot>;
type AiSnapshotProvider = () => Pick<ProgressSnapshot, 'aiThreads' | 'aiMemories' | 'userSettings'>;

let studySnapshotProvider: StudySnapshotProvider | null = null;
let aiSnapshotProvider: AiSnapshotProvider | null = null;

let currentStatus: LocalMountStatus = {
  supported: supportsLocalFileMount(),
  mounted: false,
  hasStoredHandle: false,
  fileName: null,
  permissionState: supportsLocalFileMount() ? 'prompt' : 'unsupported',
  localFileOnlyMode: false,
  lastSyncedAt: null,
  lastError: null,
};

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSnapshot: ProgressSnapshot | null = null;
let pendingResolvers: Array<(ok: boolean) => void> = [];
let writeQueueTail: Promise<void> = Promise.resolve();
let privacyTransitionLock = false;

export function supportsLocalFileMount(): boolean {
  return (
    typeof window !== 'undefined' &&
    'showOpenFilePicker' in window &&
    'showSaveFilePicker' in window
  );
}

export function getLocalMountStatus(): LocalMountStatus {
  return { ...currentStatus, supported: supportsLocalFileMount() };
}

export function isLocalFileOnlyActive(): boolean {
  return Boolean(
    demoSandboxMemoryOnly ||
      privacyTransitionLock ||
      (currentStatus.mounted &&
        currentStatus.localFileOnlyMode &&
        currentStatus.permissionState === 'granted'),
  );
}

export function getLastHydratedLocalSnapshot(): ProgressSnapshot | null {
  return lastHydratedSnapshot;
}

export function registerStudySnapshotProvider(provider: StudySnapshotProvider | null): void {
  studySnapshotProvider = provider;
}

export function registerAiSnapshotProvider(provider: AiSnapshotProvider | null): void {
  aiSnapshotProvider = provider;
}

function emitMountChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(LOCAL_MOUNT_CHANGE_EVENT, {
        detail: getLocalMountStatus(),
      }),
    );
  } catch {
    // ignore
  }
}

function emitSnapshotHydrate(snapshot: ProgressSnapshot): void {
  lastHydratedSnapshot = snapshot;
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(
      new CustomEvent(LOCAL_SNAPSHOT_HYDRATE_EVENT, {
        detail: snapshot,
      }),
    );
  } catch {
    // ignore
  }
}

function updateStatus(patch: Partial<LocalMountStatus>): LocalMountStatus {
  currentStatus = {
    ...currentStatus,
    ...patch,
    supported: supportsLocalFileMount(),
  };
  emitMountChanged();
  return getLocalMountStatus();
}

async function readStoredHandleRecord(): Promise<StoredMountHandleRecord | null> {
  try {
    const rec = await handlesDb.handles.get(ACTIVE_HANDLE_KEY);
    if (rec) {
      memoryStoredRecord = rec;
      return rec;
    }
    return memoryStoredRecord;
  } catch {
    return memoryStoredRecord;
  }
}

async function writeStoredHandleRecord(rec: StoredMountHandleRecord): Promise<void> {
  memoryStoredRecord = rec;
  try {
    await handlesDb.handles.put(rec);
  } catch {
    // fallback in memory
  }
}

async function deleteStoredHandleRecord(): Promise<void> {
  memoryStoredRecord = null;
  try {
    await handlesDb.handles.delete(ACTIVE_HANDLE_KEY);
  } catch {
    // ignore
  }
}

async function queryHandlePermission(
  handle: MountFileHandleLike,
): Promise<LocalMountPermissionState> {
  if (!supportsLocalFileMount()) return 'unsupported';
  try {
    if (typeof handle.queryPermission === 'function') {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state === 'granted' || state === 'prompt' || state === 'denied') {
        return state;
      }
    }
    return 'granted';
  } catch {
    return 'prompt';
  }
}

async function requestHandlePermission(
  handle: MountFileHandleLike,
): Promise<LocalMountPermissionState> {
  if (!supportsLocalFileMount()) return 'unsupported';
  try {
    if (typeof handle.requestPermission === 'function') {
      const state = await handle.requestPermission({ mode: 'readwrite' });
      if (state === 'granted' || state === 'prompt' || state === 'denied') {
        return state;
      }
    }
    return 'granted';
  } catch {
    return 'denied';
  }
}

function createEmptyProgressSnapshot(): ProgressSnapshot {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    conceptProgress: [],
    fsrsCards: [],
    examAttempts: [],
    wrongItems: [],
    examDrafts: [],
    readingPositions: [],
    textHighlights: [],
    personalCards: [],
    collections: [],
    aiMemories: [],
    userSettings: [],
    fsrsReviewLogs: [],
    dailyStudyStats: [],
    studyReports: [],
    aiThreads: [],
  };
}

/**
 * Builds the latest complete snapshot for syncing to the mounted local file.
 * In `localFileOnlyMode`, reads strictly from live in-memory React state providers
 * so empty browser IndexedDB tables never overwrite disk data.
 */
export const ROOT_OWNED_SETTING_KINDS = new Set([
  'filter_preset',
  'selection_action',
  'custom_macro',
  'prompt_preset',
  'fsrs_deck_settings',
  'srs_automation_rules',
  'course_exam_datetime',
  'flashcard_ui_prefs',
  STUDY_COLOR_LEGENDS_SETTING_KIND,
  CUSTOM_INLINE_CLOZES_SETTING_KIND,
  SUPPRESSED_SYSTEM_CLOZES_SETTING_KIND,
]);

/**
 * Pure merge helper for Local-File-Only Privacy Mode `userSettings`.
 * Root-hosted StudyProvider is the single authoritative owner of `filter_preset`,
 * `selection_action`, `custom_macro`, and `prompt_preset` (P0-10).
 * When `studySettings` is provided (StudyProvider mounted), deleted items NEVER resurrect
 * from stale `baseSettings` or unmounted `aiSettings` caches.
 */
export function mergeLocalFileOnlyUserSettings(
  baseSettings: NonNullable<ProgressSnapshot['userSettings']> | undefined,
  aiSettings: NonNullable<ProgressSnapshot['userSettings']> | undefined,
  studySettings: NonNullable<ProgressSnapshot['userSettings']> | null | undefined,
): NonNullable<ProgressSnapshot['userSettings']> {
  const combinedByKey = new Map<string, NonNullable<ProgressSnapshot['userSettings']>[number]>();
  if (studySettings !== null && studySettings !== undefined) {
    for (const s of baseSettings ?? []) {
      if (!ROOT_OWNED_SETTING_KINDS.has(s.kind)) combinedByKey.set(s.key, s);
    }
    for (const s of aiSettings ?? []) {
      if (!ROOT_OWNED_SETTING_KINDS.has(s.kind)) combinedByKey.set(s.key, s);
    }
    for (const s of studySettings) {
      combinedByKey.set(s.key, s);
    }
  } else {
    for (const s of baseSettings ?? []) {
      combinedByKey.set(s.key, s);
    }
    for (const s of aiSettings ?? []) {
      combinedByKey.set(s.key, s);
    }
  }
  return Array.from(combinedByKey.values());
}

/**
 * Collects a live combined snapshot from all mounted in-memory providers.
 * In Local-File-Only Privacy Mode, returns in-memory state (zero IDB reads).
 * In Normal Mode, reads from Dexie + any in-memory session threads.
 */
export async function getLiveCombinedSnapshot(): Promise<ProgressSnapshot> {
  if (isLocalFileOnlyActive()) {
    const base = lastHydratedSnapshot
      ? { ...lastHydratedSnapshot }
      : createEmptyProgressSnapshot();
    const studyPart = studySnapshotProvider?.() ?? null;
    const aiPart = aiSnapshotProvider?.() ?? null;
    const combinedUserSettings = mergeLocalFileOnlyUserSettings(
      base.userSettings,
      aiPart?.userSettings,
      studyPart !== null ? (studyPart.userSettings ?? []) : null,
    );
    const combined: ProgressSnapshot = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      conceptProgress: studyPart?.conceptProgress ?? base.conceptProgress ?? [],
      fsrsCards: studyPart?.fsrsCards ?? base.fsrsCards ?? [],
      examAttempts: studyPart?.examAttempts ?? base.examAttempts ?? [],
      wrongItems: studyPart?.wrongItems ?? base.wrongItems ?? [],
      examDrafts: studyPart?.examDrafts ?? base.examDrafts ?? [],
      readingPositions: studyPart?.readingPositions ?? base.readingPositions ?? [],
      textHighlights: studyPart?.textHighlights ?? loadAllTextHighlights(),
      personalCards: studyPart?.personalCards ?? loadAllPersonalCards(),
      collections: studyPart?.collections ?? base.collections ?? [],
      userSettings: combinedUserSettings,
      aiMemories: aiPart?.aiMemories ?? base.aiMemories ?? [],
      fsrsReviewLogs: studyPart?.fsrsReviewLogs ?? base.fsrsReviewLogs ?? [],
      dailyStudyStats: studyPart?.dailyStudyStats ?? base.dailyStudyStats ?? [],
      studyReports: studyPart?.studyReports ?? base.studyReports ?? [],
      aiThreads: (aiPart?.aiThreads ?? base.aiThreads ?? []).map(
        stripEphemeralCachePayloadsFromThread,
      ),
    };
    lastHydratedSnapshot = combined;
    return combined;
  }

  const dbSnap = await loadAllProgress({
    includeAiThreads: true,
    stripEphemeralCachePayloads: true,
  });
  // Merge in-memory threads if AI workspace has live session threads not yet in IDB
  const aiPart = aiSnapshotProvider?.();
  if (aiPart?.aiThreads && aiPart.aiThreads.length > 0 && (!dbSnap.aiThreads || dbSnap.aiThreads.length === 0)) {
    dbSnap.aiThreads = aiPart.aiThreads.map(stripEphemeralCachePayloadsFromThread);
  } else if (dbSnap.aiThreads && dbSnap.aiThreads.length > 0) {
    dbSnap.aiThreads = dbSnap.aiThreads.map(stripEphemeralCachePayloadsFromThread);
  }
  return dbSnap;
}

/**
 * BUG-04 FIX: Applies an imported JSON snapshot strictly in-memory when `localFileOnlyMode`
 * is active, then flushes to the mounted local file without ever writing to browser Dexie.
 */
export async function importSnapshotInLocalFileOnlyMode(
  incoming: ProgressImportSnapshot,
): Promise<{ appliedSections: ProgressSectionKey[]; written: boolean }> {
  const current = await getLiveCombinedSnapshot();
  const { merged, appliedSections } = mergeProgressSnapshots(current, incoming);
  setTextHighlightsMemoryOnly(true);
  setColorLegendsMemoryOnly(true);
  setInlineClozesMemoryOnly(true);
  setPersonalCardsMemoryOnly(true);
  setExamDatesMemoryOnly(true);
  if (appliedSections.includes('mastery_notes')) {
    replaceAllTextHighlights(merged.textHighlights ?? [], {
      persistToStorage: false,
      source: 'hydrate',
    });
    replaceAllPersonalCards(merged.personalCards ?? [], {
      persistToStorage: false,
      source: 'hydrate',
    });
  }
  if (
    appliedSections.includes('mastery_notes') ||
    appliedSections.includes('flags_collections') ||
    appliedSections.includes('fsrs')
  ) {
    hydrateColorLegendsMirror(merged.userSettings ?? [], {
      persistToStorage: false,
      source: 'hydrate',
    });
    hydrateInlineClozesMirror(
      extractCustomInlineClozesFromUserSettings(merged.userSettings ?? []),
      extractSuppressedSystemClozesFromUserSettings(merged.userSettings ?? []),
      {
        persistToStorage: false,
        source: 'hydrate',
      },
    );
  }
  emitSnapshotHydrate(merged);
  const written = await writeSnapshotToMountedFile(merged, { immediate: true });
  return { appliedSections, written };
}

function parseSnapshotText(
  text: string,
): { ok: true; incoming: ProgressImportSnapshot; sections: ProgressSectionKey[] } | {
  ok: false;
  message: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, message: 'JSON 解析失败，请检查本地进度文件是否损坏' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, message: '文件格式不匹配 ScholarKit v1 进度快照' };
  }
  const obj = parsed as ProgressImportSnapshot;
  if (obj.schemaVersion !== 1) {
    return { ok: false, message: '文件版本不匹配 ScholarKit v1 进度快照' };
  }
  const hasValidIncludedSections =
    Array.isArray(obj.includedSections) && obj.includedSections.some(isProgressSectionKey);
  const hasLegacyCoreArrays =
    Array.isArray(obj.conceptProgress) && Array.isArray(obj.fsrsCards);
  const sections = resolveImportSections(obj);
  if ((!hasValidIncludedSections && !hasLegacyCoreArrays) || sections.length === 0) {
    return { ok: false, message: '文件缺少有效的 ScholarKit v1 数据模块' };
  }
  return { ok: true, incoming: obj, sections };
}

function summarizeImportedSnapshot(
  incoming: ProgressImportSnapshot,
  appliedSections: readonly ProgressSectionKey[],
): string {
  const parts: string[] = [];
  if (appliedSections.includes('mastery_notes')) {
    const hlCount = incoming.textHighlights?.length ?? 0;
    const pcCount = incoming.personalCards?.length ?? 0;
    const extras: string[] = [];
    if (hlCount > 0) extras.push(`${hlCount} 条高亮`);
    if (pcCount > 0) extras.push(`${pcCount} 张补充卡`);
    parts.push(
      `${incoming.conceptProgress?.length ?? 0} 条熟练度/批注${extras.length > 0 ? `（含 ${extras.join('、')}）` : ''}`,
    );
  }
  if (appliedSections.includes('flags_collections')) {
    parts.push(`${incoming.collections?.length ?? 0} 个收藏夹`);
  }
  if (appliedSections.includes('wrong_exams')) {
    parts.push(`${incoming.wrongItems?.length ?? 0} 条错题`);
  }
  if (appliedSections.includes('fsrs')) {
    parts.push(`${incoming.fsrsCards?.length ?? 0} 张记忆卡`);
  }
  if (
    appliedSections.includes('ai_memories') ||
    appliedSections.includes('ai_memories_presets')
  ) {
    parts.push(`${incoming.aiMemories?.length ?? 0} 条 AI 记忆`);
  }
  if (appliedSections.includes('prompt_presets')) {
    parts.push(`${incoming.userSettings?.length ?? 0} 项预设`);
  }
  if (appliedSections.includes('analytics_logs')) {
    parts.push(
      `${incoming.fsrsReviewLogs?.length ?? 0} 条复习日志 / ${incoming.dailyStudyStats?.length ?? 0} 天统计`,
    );
  }
  if (appliedSections.includes('ai_threads')) {
    parts.push(`${incoming.aiThreads?.length ?? 0} 条 AI 对话`);
  }
  return parts.join('、') || '进度数据';
}

async function readAndApplyFromHandle(
  handle: MountFileHandleLike,
  localFileOnlyMode: boolean,
): Promise<{
  ok: boolean;
  snapshot?: ProgressSnapshot;
  importedSummary?: string;
  message: string;
}> {
  try {
    const file = await handle.getFile();
    const text = await file.text();
    const parsed = parseSnapshotText(text);
    if (!parsed.ok) {
      return { ok: false, message: parsed.message };
    }

    if (localFileOnlyMode) {
      // Strictly hydrate in-memory without writing study content back into browser Dexie/localStorage
      const { merged, appliedSections } = mergeProgressSnapshots(
        createEmptyProgressSnapshot(),
        parsed.incoming,
      );
      setTextHighlightsMemoryOnly(true);
      setColorLegendsMemoryOnly(true);
      setInlineClozesMemoryOnly(true);
      setPersonalCardsMemoryOnly(true);
      setExamDatesMemoryOnly(true);
      replaceAllTextHighlights(merged.textHighlights ?? [], {
        persistToStorage: false,
        source: 'hydrate',
      });
      replaceAllPersonalCards(merged.personalCards ?? [], {
        persistToStorage: false,
        source: 'hydrate',
      });
      hydrateColorLegendsMirror(merged.userSettings ?? [], {
        persistToStorage: false,
        source: 'hydrate',
      });
      hydrateInlineClozesMirror(
        extractCustomInlineClozesFromUserSettings(merged.userSettings ?? []),
        extractSuppressedSystemClozesFromUserSettings(merged.userSettings ?? []),
        {
          persistToStorage: false,
          source: 'hydrate',
        },
      );
      emitSnapshotHydrate(merged);
      const summary = summarizeImportedSnapshot(parsed.incoming, appliedSections);
      return {
        ok: true,
        snapshot: merged,
        importedSummary: summary,
        message: `已从本地文件加载 ${summary}（纯本地隐私模式）`,
      };
    }

    const { appliedSections } = await replaceAllProgress(parsed.incoming);
    const full = await loadAllProgress({ includeAiThreads: true });
    emitSnapshotHydrate(full);
    const summary = summarizeImportedSnapshot(parsed.incoming, appliedSections);
    return {
      ok: true,
      snapshot: full,
      importedSummary: summary,
      message: `已挂载并同步 ${summary}`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : '读取本地文件失败';
    return { ok: false, message: `读取本地文件失败：${detail}` };
  }
}

/**
 * Silently checks stored handle & permission state on startup without triggering any popup.
 */
export async function inspectStoredMountHandle(): Promise<LocalMountStatus> {
  const supported = supportsLocalFileMount();
  if (!supported) {
    activeHandle = null;
    return updateStatus({
      supported: false,
      mounted: false,
      hasStoredHandle: false,
      fileName: null,
      permissionState: 'unsupported',
      localFileOnlyMode: false,
      lastError: null,
    });
  }

  const stored = await readStoredHandleRecord();
  if (!stored || !stored.handle) {
    activeHandle = null;
    return updateStatus({
      supported: true,
      mounted: false,
      hasStoredHandle: false,
      fileName: null,
      permissionState: 'prompt',
      localFileOnlyMode: false,
      lastSyncedAt: null,
      lastError: null,
    });
  }

  const perm = await queryHandlePermission(stored.handle);
  if (perm === 'granted') {
    activeHandle = stored.handle;
    const isPrivacy = Boolean(stored.localFileOnlyMode);
    if (isPrivacy) {
      // Lock memory-only storage immediately before disk hydration so errors never leak into localStorage
      setTextHighlightsMemoryOnly(true);
      setColorLegendsMemoryOnly(true);
      setInlineClozesMemoryOnly(true);
      setPersonalCardsMemoryOnly(true);
      setExamDatesMemoryOnly(true);
    }
    // Silently hydrate from disk when already granted (critical for page refresh in localFileOnlyMode)
    if (isPrivacy || lastHydratedSnapshot === null) {
      const loaded = await readAndApplyFromHandle(stored.handle, isPrivacy);
      if (!loaded.ok) {
        return updateStatus({
          supported: true,
          mounted: true,
          hasStoredHandle: true,
          fileName: stored.fileName || stored.handle.name,
          permissionState: 'granted',
          localFileOnlyMode: isPrivacy,
          lastSyncedAt: stored.lastSyncedAt ?? null,
          lastError: loaded.message,
        });
      }
    }
    return updateStatus({
      supported: true,
      mounted: true,
      hasStoredHandle: true,
      fileName: stored.fileName || stored.handle.name,
      permissionState: 'granted',
      localFileOnlyMode: isPrivacy,
      lastSyncedAt: stored.lastSyncedAt ?? null,
      lastError: null,
    });
  }

  activeHandle = null;
  return updateStatus({
    supported: true,
    mounted: false,
    hasStoredHandle: true,
    fileName: stored.fileName || stored.handle.name,
    permissionState: perm,
    localFileOnlyMode: Boolean(stored.localFileOnlyMode),
    lastSyncedAt: stored.lastSyncedAt ?? null,
    lastError: null,
  });
}

/**
 * Picks an existing `.json` / `.scholarkit.json` file, requests readwrite permission,
 * imports its snapshot, persists the handle, and enables auto-sync.
 */
export async function mountExistingLocalFile(): Promise<{
  ok: boolean;
  fileName?: string;
  importedSummary?: string;
  snapshot?: ProgressSnapshot;
  message: string;
}> {
  if (!supportsLocalFileMount()) {
    return {
      ok: false,
      message: '当前浏览器不支持本地文件直连，请使用 Chrome / Edge 桌面端',
    };
  }

  try {
    const picker = (
      window as unknown as {
        showOpenFilePicker: (opts: unknown) => Promise<MountFileHandleLike[]>;
      }
    ).showOpenFilePicker;

    const handles = await picker({
      multiple: false,
      types: [
        {
          description: 'ScholarKit Progress JSON',
          accept: { 'application/json': ['.json', '.scholarkit.json'] },
        },
      ],
    });
    const handle = handles?.[0];
    if (!handle) {
      return { ok: false, message: '未选择本地文件' };
    }

    let perm = await queryHandlePermission(handle);
    if (perm !== 'granted') {
      perm = await requestHandlePermission(handle);
    }
    if (perm !== 'granted') {
      updateStatus({
        permissionState: perm,
        lastError: '未获得本地文件读写权限',
      });
      return { ok: false, message: '未获得该文件的读写权限，无法挂载' };
    }

    const preservePrivacyMode = currentStatus.localFileOnlyMode;
    const loaded = await readAndApplyFromHandle(handle, preservePrivacyMode);
    if (!loaded.ok) {
      updateStatus({ lastError: loaded.message });
      return { ok: false, message: loaded.message };
    }

    const nowIso = new Date().toISOString();
    activeHandle = handle;
    await writeStoredHandleRecord({
      key: ACTIVE_HANDLE_KEY,
      handle,
      fileName: handle.name,
      localFileOnlyMode: preservePrivacyMode,
      lastSyncedAt: nowIso,
    });

    updateStatus({
      mounted: true,
      hasStoredHandle: true,
      fileName: handle.name,
      permissionState: 'granted',
      localFileOnlyMode: preservePrivacyMode,
      lastSyncedAt: nowIso,
      lastError: null,
    });

    return {
      ok: true,
      fileName: handle.name,
      importedSummary: loaded.importedSummary,
      snapshot: loaded.snapshot,
      message: `已挂载 ${handle.name}（${loaded.importedSummary ?? '已同步'}）`,
    };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      return { ok: false, message: '已取消选择文件' };
    }
    const detail = err instanceof Error ? err.message : '未知错误';
    updateStatus({ lastError: detail });
    return { ok: false, message: `挂载本地文件失败：${detail}` };
  }
}

/**
 * Creates a new `.scholarkit.json` file, writes full Tier-1 + optional threads snapshot,
 * persists handle, and enables auto-sync.
 */
export async function mountNewLocalFile(initialSnapshot?: ProgressSnapshot): Promise<{
  ok: boolean;
  fileName?: string;
  message: string;
}> {
  if (!supportsLocalFileMount()) {
    return {
      ok: false,
      message: '当前浏览器不支持本地文件直连，请使用 Chrome / Edge 桌面端',
    };
  }

  try {
    const picker = (
      window as unknown as {
        showSaveFilePicker: (opts: unknown) => Promise<MountFileHandleLike>;
      }
    ).showSaveFilePicker;

    const dateTag = new Date().toISOString().slice(0, 10);
    const handle = await picker({
      suggestedName: `scholarkit-progress-${dateTag}.scholarkit.json`,
      types: [
        {
          description: 'ScholarKit Progress File',
          accept: { 'application/json': ['.scholarkit.json', '.json'] },
        },
      ],
    });

    let perm = await queryHandlePermission(handle);
    if (perm !== 'granted') {
      perm = await requestHandlePermission(handle);
    }
    if (perm !== 'granted') {
      updateStatus({ permissionState: perm, lastError: '未获得新文件写入权限' });
      return { ok: false, message: '未获得写入权限，挂载已取消' };
    }

    const rawSnapshot = initialSnapshot ?? (await getLiveCombinedSnapshot());
    const snapshot: ProgressSnapshot =
      rawSnapshot.aiThreads && rawSnapshot.aiThreads.length > 0
        ? {
            ...rawSnapshot,
            aiThreads: rawSnapshot.aiThreads.map(stripEphemeralCachePayloadsFromThread),
          }
        : rawSnapshot;
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify(snapshot));
    await writable.close();

    const nowIso = new Date().toISOString();
    activeHandle = handle;
    lastHydratedSnapshot = snapshot;
    const preservePrivacyMode = currentStatus.localFileOnlyMode;

    await writeStoredHandleRecord({
      key: ACTIVE_HANDLE_KEY,
      handle,
      fileName: handle.name,
      localFileOnlyMode: preservePrivacyMode,
      lastSyncedAt: nowIso,
    });

    updateStatus({
      mounted: true,
      hasStoredHandle: true,
      fileName: handle.name,
      permissionState: 'granted',
      localFileOnlyMode: preservePrivacyMode,
      lastSyncedAt: nowIso,
      lastError: null,
    });

    return {
      ok: true,
      fileName: handle.name,
      message: `已新建并挂载 ${handle.name}`,
    };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      return { ok: false, message: '已取消新建挂载文件' };
    }
    const detail = err instanceof Error ? err.message : '未知错误';
    updateStatus({ lastError: detail });
    return { ok: false, message: `新建本地挂载文件失败：${detail}` };
  }
}

/**
 * Called from a 1-click user gesture banner after page reload:
 * requests readwrite permission on the stored handle, reads latest disk JSON, and hydrates app state.
 */
export async function reconnectStoredLocalFile(): Promise<{
  ok: boolean;
  fileName?: string;
  snapshot?: ProgressSnapshot;
  message: string;
}> {
  if (!supportsLocalFileMount()) {
    return { ok: false, message: '当前浏览器不支持本地文件挂载' };
  }

  const stored = await readStoredHandleRecord();
  if (!stored || !stored.handle) {
    updateStatus({
      mounted: false,
      hasStoredHandle: false,
      fileName: null,
      permissionState: 'prompt',
      localFileOnlyMode: false,
    });
    return { ok: false, message: '未找到已保存的本地文件句柄，请重新选择文件' };
  }

  const perm = await requestHandlePermission(stored.handle);
  if (perm !== 'granted') {
    activeHandle = null;
    updateStatus({
      mounted: false,
      hasStoredHandle: true,
      fileName: stored.fileName || stored.handle.name,
      permissionState: perm,
      lastError: '需要授予读写权限以恢复本地文件同步',
    });
    return { ok: false, message: '未授予本地文件读写权限' };
  }

  const loaded = await readAndApplyFromHandle(stored.handle, Boolean(stored.localFileOnlyMode));
  if (!loaded.ok) {
    updateStatus({
      mounted: false,
      hasStoredHandle: true,
      permissionState: 'granted',
      lastError: loaded.message,
    });
    return { ok: false, message: loaded.message };
  }

  const nowIso = new Date().toISOString();
  activeHandle = stored.handle;
  await writeStoredHandleRecord({
    ...stored,
    fileName: stored.handle.name || stored.fileName,
    lastSyncedAt: nowIso,
  });

  updateStatus({
    mounted: true,
    hasStoredHandle: true,
    fileName: stored.handle.name || stored.fileName,
    permissionState: 'granted',
    localFileOnlyMode: Boolean(stored.localFileOnlyMode),
    lastSyncedAt: nowIso,
    lastError: null,
  });

  return {
    ok: true,
    fileName: stored.handle.name || stored.fileName,
    snapshot: loaded.snapshot,
    message: `已重新连接 ${stored.handle.name || stored.fileName}（${loaded.importedSummary ?? '已恢复最新进度'}）`,
  };
}

async function performAtomicDiskWrite(snapshot: ProgressSnapshot): Promise<boolean> {
  if (!activeHandle || !currentStatus.mounted || currentStatus.permissionState !== 'granted') {
    return false;
  }

  // BUG-05 FIX: Strict FIFO promise serialization prevents concurrent `createWritable()`
  // locks when multiple immediate/debounced writes overlap.
  const previousTail = writeQueueTail;
  let releaseTail!: () => void;
  writeQueueTail = new Promise<void>((resolve) => {
    releaseTail = resolve;
  });

  await previousTail.catch(() => undefined);

  try {
    const handle = activeHandle;
    if (!handle || !currentStatus.mounted || currentStatus.permissionState !== 'granted') {
      return false;
    }
    const cleanSnapshot: ProgressSnapshot =
      snapshot.aiThreads && snapshot.aiThreads.length > 0
        ? {
            ...snapshot,
            aiThreads: snapshot.aiThreads.map(stripEphemeralCachePayloadsFromThread),
          }
        : snapshot;
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify(cleanSnapshot));
    await writable.close();

    const nowIso = new Date().toISOString();
    lastHydratedSnapshot = cleanSnapshot;
    const stored = await readStoredHandleRecord();
    if (stored) {
      await writeStoredHandleRecord({
        ...stored,
        lastSyncedAt: nowIso,
      });
    }
    updateStatus({
      lastSyncedAt: nowIso,
      lastError: null,
    });
    return true;
  } catch (err) {
    const detail = err instanceof Error ? err.message : '写入本地文件失败';
    updateStatus({ lastError: detail });
    return false;
  } finally {
    releaseTail();
  }
}

/**
 * Debounced (400ms) atomic write to the mounted local file handle.
 * Gracefully no-ops (`false`) if unmounted or permission is not granted.
 * Pass `{ immediate: true }` to flush immediately (e.g., before enabling privacy mode).
 */
export async function writeSnapshotToMountedFile(
  snapshot: ProgressSnapshot,
  options?: { immediate?: boolean },
): Promise<boolean> {
  if (
    demoSandboxMemoryOnly ||
    !activeHandle ||
    !currentStatus.mounted ||
    currentStatus.permissionState !== 'granted'
  ) {
    return false;
  }

  if (options?.immediate) {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    pendingSnapshot = null;
    const queuedResolvers = pendingResolvers;
    pendingResolvers = [];
    const ok = await performAtomicDiskWrite(snapshot);
    for (const resolve of queuedResolvers) resolve(ok);
    return ok;
  }

  pendingSnapshot = snapshot;
  return new Promise<boolean>((resolve) => {
    pendingResolvers.push(resolve);
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      const toWrite = pendingSnapshot;
      const resolvers = pendingResolvers;
      pendingSnapshot = null;
      pendingResolvers = [];
      if (!toWrite) {
        for (const r of resolvers) r(false);
        return;
      }
      void performAtomicDiskWrite(toWrite).then((ok) => {
        for (const r of resolvers) r(ok);
      });
    }, WRITE_DEBOUNCE_MS);
  });
}

/**
 * Toggles "Local-File-Only Privacy Mode".
 * When turning ON while mounted: flushes full snapshot to disk FIRST, verifies write succeeded,
 * then clears all browser study/AI tables while keeping ONLY the file handle record.
 */
export async function setLocalFileOnlyMode(
  enabled: boolean,
): Promise<{ ok: boolean; message: string }> {
  const stored = await readStoredHandleRecord();

  if (enabled) {
    if (
      !activeHandle ||
      !stored ||
      !currentStatus.mounted ||
      currentStatus.permissionState !== 'granted'
    ) {
      return {
        ok: false,
        message: '请先挂载并授权本地进度文件，再开启纯本地文件隐私模式',
      };
    }

    const fullSnapshot = await getLiveCombinedSnapshot();
    const written = await writeSnapshotToMountedFile(fullSnapshot, { immediate: true });
    if (!written) {
      return {
        ok: false,
        message: '写入本地文件失败，已保留浏览器数据并取消开启纯本地隐私模式',
      };
    }

    // BUG-03 FIX: Latch privacy mode & hydrated snapshot BEFORE clearing browser tables
    // so any concurrent sync triggered during clearBrowserStudyTables() NEVER reads empty IDB
    // and overwrites the mounted file on disk.
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    pendingSnapshot = null;
    lastHydratedSnapshot = fullSnapshot;
    privacyTransitionLock = true;
    try {
      setTextHighlightsMemoryOnly(true);
      setColorLegendsMemoryOnly(true);
      setInlineClozesMemoryOnly(true);
      setPersonalCardsMemoryOnly(true);
      setExamDatesMemoryOnly(true);
      replaceAllTextHighlights(fullSnapshot.textHighlights ?? [], {
        persistToStorage: false,
        source: 'hydrate',
      });
      replaceAllPersonalCards(fullSnapshot.personalCards ?? [], {
        persistToStorage: false,
        source: 'hydrate',
      });
      hydrateColorLegendsMirror(fullSnapshot.userSettings ?? [], {
        persistToStorage: false,
        source: 'hydrate',
      });
      hydrateInlineClozesMirror(
        extractCustomInlineClozesFromUserSettings(fullSnapshot.userSettings ?? []),
        extractSuppressedSystemClozesFromUserSettings(fullSnapshot.userSettings ?? []),
        {
          persistToStorage: false,
          source: 'hydrate',
        },
      );
      await writeStoredHandleRecord({
        ...stored,
        localFileOnlyMode: true,
        lastSyncedAt: currentStatus.lastSyncedAt ?? new Date().toISOString(),
      });
      updateStatus({
        localFileOnlyMode: true,
        lastError: null,
      });
      await clearBrowserStudyTables();
    } finally {
      privacyTransitionLock = false;
    }

    return {
      ok: true,
      message: `已开启纯本地隐私模式：全部进度已写入 ${currentStatus.fileName ?? stored.fileName}，浏览器缓存已清空`,
    };
  }

  // Turning OFF privacy mode: persist current in-memory snapshot back to browser storage safely
  const liveSnapshot = await getLiveCombinedSnapshot();
  setTextHighlightsMemoryOnly(false);
  setColorLegendsMemoryOnly(false);
  setInlineClozesMemoryOnly(false);
  setPersonalCardsMemoryOnly(false);
  setExamDatesMemoryOnly(false);
  if (stored) {
    await writeStoredHandleRecord({
      ...stored,
      localFileOnlyMode: false,
    });
  }
  updateStatus({
    localFileOnlyMode: false,
    lastError: null,
  });

  try {
    await replaceAllProgress(liveSnapshot);
  } catch {
    // ignore fallback write error
  }

  return {
    ok: true,
    message: '已关闭纯本地隐私模式，已恢复浏览器本地存储同步',
  };
}

/**
 * Unmounts the local file handle and disables privacy mode.
 * NEVER deletes the user's file on disk.
 */
export async function unmountLocalFile(): Promise<void> {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  const resolvers = pendingResolvers;
  pendingResolvers = [];
  pendingSnapshot = null;
  for (const r of resolvers) r(false);

  const wasPrivacyMode = isLocalFileOnlyActive();
  const liveSnapshot = wasPrivacyMode ? await getLiveCombinedSnapshot() : null;
  setTextHighlightsMemoryOnly(false);
  setColorLegendsMemoryOnly(false);
  setInlineClozesMemoryOnly(false);
  setPersonalCardsMemoryOnly(false);
  setExamDatesMemoryOnly(false);

  activeHandle = null;
  await deleteStoredHandleRecord();

  updateStatus({
    mounted: false,
    hasStoredHandle: false,
    fileName: null,
    permissionState: supportsLocalFileMount() ? 'prompt' : 'unsupported',
    localFileOnlyMode: false,
    lastSyncedAt: null,
    lastError: null,
  });

  // If user unmounts while in local-file-only mode, preserve active session state in browser DB so work isn't lost
  if (liveSnapshot) {
    try {
      await replaceAllProgress(liveSnapshot);
    } catch {
      // ignore
    }
  }
}
