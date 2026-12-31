import {
  ALL_PROGRESS_SECTIONS,
  FSRS_SETTING_KINDS,
  STUDY_DECORATION_SETTING_KINDS,
  TIER1_PROGRESS_SECTIONS,
  applyLoadFilters,
  isProgressSectionKey,
  loadAllProgress,
  normalizeExamAttemptRecord,
  replaceAllProgress,
  resolveImportSections,
  sanitizeStoredFsrsCard,
  stripEphemeralCachePayloadsFromThread,
  type ConceptProgressRecord,
  type ProgressImportSnapshot,
  type ProgressSectionKey,
  type UserSettingRecord,
} from './db';
import {
  STUDY_COLOR_LEGENDS_SETTING_KEY,
  STUDY_COLOR_LEGENDS_SETTING_KIND,
} from '@/lib/annotation-colors';
import { normalizeQuestionTelemetry } from '@/lib/exam-telemetry';
import {
  getLiveCombinedSnapshot,
  getLocalMountStatus,
  importSnapshotInLocalFileOnlyMode,
  isLocalFileOnlyActive,
  writeSnapshotToMountedFile,
} from './local-file-mount';

interface FileHandleLike {
  name: string;
  createWritable(): Promise<{ write(data: Blob | string): Promise<void>; close(): Promise<void> }>;
  getFile(): Promise<File>;
}

export interface ModularExportOptions {
  sections?: ProgressSectionKey[];
  stripReasoning?: boolean;
  courseId?: string;
  conceptIdsFilter?: string[];
  filterDescription?: string;
  mode?: 'bind' | 'download';
  fileName?: string;
}

export interface ExportProgressResult {
  ok: boolean;
  fileName?: string;
  message: string;
  byteSize?: number;
  sections?: ProgressSectionKey[];
}

export const PROGRESS_SECTION_LABELS: Record<ProgressSectionKey, string> = {
  mastery_notes: '熟练度与批注',
  flags_collections: '多色标旗与收藏夹',
  wrong_exams: '错题本与模考记录',
  fsrs: '间隔复习记忆卡',
  ai_memories: 'AI 个人学习记忆（含隐私）',
  prompt_presets: '提示词与筛选预设',
  ai_memories_presets: 'AI 记忆与预设（旧版合并包）',
  analytics_logs: '学习分析与复盘日志',
  ai_threads: 'AI 对话历史',
};

let boundFileHandle: FileHandleLike | null = null;
let legacyBoundSyncTimer: ReturnType<typeof setTimeout> | null = null;
let legacyBoundSyncResolvers: Array<(ok: boolean) => void> = [];

export function supportsFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && 'showSaveFilePicker' in window;
}

export function getBoundFileName(): string | null {
  const mount = getLocalMountStatus();
  if (mount.mounted && mount.fileName) return mount.fileName;
  return boundFileHandle?.name ?? null;
}

/**
 * Builds a clean, modular JSON payload strictly containing ONLY the requested sections.
 * Never includes API keys or Web Storage credentials.
 */
export async function buildModularSnapshotPayload(
  options?: ModularExportOptions,
): Promise<{
  payloadObj: ProgressImportSnapshot;
  json: string;
  sections: ProgressSectionKey[];
}> {
  const requested =
    options?.sections && options.sections.length > 0
      ? Array.from(new Set(options.sections.filter(isProgressSectionKey)))
      : [...TIER1_PROGRESS_SECTIONS];

  const sectionSet = new Set(requested);
  const loadOpts = {
    includeAiThreads: sectionSet.has('ai_threads'),
    sections: requested,
    courseId: options?.courseId,
    stripReasoning: options?.stripReasoning,
    stripEphemeralCachePayloads: true,
    conceptIdsFilter: options?.conceptIdsFilter,
    filterDescription: options?.filterDescription,
  };
  // BUG-04 FIX: Never bypass local-file-only privacy mode by reading empty browser Dexie.
  const snapshot = isLocalFileOnlyActive()
    ? applyLoadFilters(await getLiveCombinedSnapshot(), loadOpts)
    : await loadAllProgress(loadOpts);

  const payloadObj: ProgressImportSnapshot = {
    schemaVersion: 1,
    exportedAt: snapshot.exportedAt,
    includedSections: requested,
    ...(snapshot.exportedCourseId ? { exportedCourseId: snapshot.exportedCourseId } : {}),
    ...(snapshot.conceptIdsFilter !== undefined
      ? { conceptIdsFilter: snapshot.conceptIdsFilter }
      : {}),
    ...(snapshot.filterDescription ? { filterDescription: snapshot.filterDescription } : {}),
  };

  const hasMastery = sectionSet.has('mastery_notes');
  const hasFlags = sectionSet.has('flags_collections');

  if (hasMastery && hasFlags) {
    payloadObj.conceptProgress = snapshot.conceptProgress;
    payloadObj.readingPositions = snapshot.readingPositions ?? [];
    payloadObj.textHighlights = snapshot.textHighlights ?? [];
    payloadObj.personalCards = snapshot.personalCards ?? [];
    payloadObj.collections = snapshot.collections ?? [];
  } else if (hasMastery) {
    // Strip flagColor/flagged from mastery-only slice while preserving annotations & weakness telemetry
    payloadObj.conceptProgress = snapshot.conceptProgress.map(
      (rec): ConceptProgressRecord => ({
        key: rec.key,
        courseId: rec.courseId,
        conceptId: rec.conceptId,
        status: rec.status,
        note: rec.note,
        ...(rec.annotations && rec.annotations.length > 0
          ? { annotations: rec.annotations }
          : {}),
        ...(rec.deletedAnnotationIds && rec.deletedAnnotationIds.length > 0
          ? { deletedAnnotationIds: rec.deletedAnnotationIds }
          : {}),
        ...(rec.aiAskCount !== undefined ? { aiAskCount: rec.aiAskCount } : {}),
        ...(rec.lastAiAskedAt !== undefined ? { lastAiAskedAt: rec.lastAiAskedAt } : {}),
        ...(rec.weaknessSignals && rec.weaknessSignals.length > 0
          ? { weaknessSignals: rec.weaknessSignals }
          : {}),
        ...(rec.deletedWeaknessSignalIds && rec.deletedWeaknessSignalIds.length > 0
          ? { deletedWeaknessSignalIds: rec.deletedWeaknessSignalIds }
          : {}),
        updatedAt: rec.updatedAt,
      }),
    );
    payloadObj.readingPositions = snapshot.readingPositions ?? [];
    payloadObj.textHighlights = snapshot.textHighlights ?? [];
    payloadObj.personalCards = snapshot.personalCards ?? [];
  } else if (hasFlags) {
    // Include flagged rows (preserving explicit flagColor) + collections without notes/status noise
    payloadObj.conceptProgress = snapshot.conceptProgress
      .filter((rec) => Boolean(rec.flagColor))
      .map(
        (rec): ConceptProgressRecord => ({
          key: rec.key,
          courseId: rec.courseId,
          conceptId: rec.conceptId,
          status: 'unassessed',
          note: '',
          flagColor: rec.flagColor ?? null,
          flagged: Boolean(rec.flagColor),
          ...(rec.flaggedAt ? { flaggedAt: rec.flaggedAt } : {}),
          updatedAt: rec.updatedAt,
        }),
      );
    payloadObj.collections = snapshot.collections ?? [];
  }

  if (sectionSet.has('wrong_exams')) {
    payloadObj.examAttempts = snapshot.examAttempts;
    payloadObj.wrongItems = snapshot.wrongItems;
    payloadObj.examDrafts = snapshot.examDrafts ?? [];
  }

  if (sectionSet.has('fsrs')) {
    payloadObj.fsrsCards = snapshot.fsrsCards;
  }

  if (sectionSet.has('ai_memories') || sectionSet.has('ai_memories_presets')) {
    payloadObj.aiMemories = snapshot.aiMemories ?? [];
  }

  const hasFsrs = sectionSet.has('fsrs');
  const hasPresets =
    sectionSet.has('prompt_presets') || sectionSet.has('ai_memories_presets');

  if (hasMastery || hasFlags || hasFsrs || hasPresets) {
    const routedSettingsByKey = new Map<string, UserSettingRecord>();
    for (const s of snapshot.userSettings ?? []) {
      const isFsrsSetting = FSRS_SETTING_KINDS.has(s.kind);
      const isDecorationSetting = STUDY_DECORATION_SETTING_KINDS.has(s.kind);
      const isColorLegend =
        s.kind === STUDY_COLOR_LEGENDS_SETTING_KIND ||
        s.key === STUDY_COLOR_LEGENDS_SETTING_KEY;

      if (hasMastery && isDecorationSetting) {
        routedSettingsByKey.set(s.key, s);
        continue;
      }
      if (hasFlags && isColorLegend) {
        routedSettingsByKey.set(s.key, s);
        continue;
      }
      if (hasFsrs && (isFsrsSetting || isDecorationSetting)) {
        routedSettingsByKey.set(s.key, s);
        continue;
      }
      if (hasPresets && !isFsrsSetting && !isDecorationSetting) {
        routedSettingsByKey.set(s.key, s);
      }
    }
    if (routedSettingsByKey.size > 0 || hasPresets) {
      payloadObj.userSettings = Array.from(routedSettingsByKey.values());
    }
  }

  if (sectionSet.has('analytics_logs')) {
    payloadObj.fsrsReviewLogs = snapshot.fsrsReviewLogs ?? [];
    payloadObj.dailyStudyStats = snapshot.dailyStudyStats ?? [];
    payloadObj.studyReports = snapshot.studyReports ?? [];
  }

  if (sectionSet.has('ai_threads')) {
    payloadObj.aiThreads = (snapshot.aiThreads ?? []).map(stripEphemeralCachePayloadsFromThread);
  }

  const json = JSON.stringify(payloadObj, null, 2);
  return { payloadObj, json, sections: requested };
}

function triggerJsonDownload(filename: string, payload: string): void {
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function defaultExportFileName(options?: ModularExportOptions): string {
  if (options?.fileName && options.fileName.trim()) {
    return options.fileName.trim().endsWith('.json')
      ? options.fileName.trim()
      : `${options.fileName.trim()}.json`;
  }
  const dateTag = new Date().toISOString().slice(0, 10);
  const courseTag = options?.courseId ? `-${options.courseId}` : '';
  const sliceTag =
    options?.sections && options.sections.length < TIER1_PROGRESS_SECTIONS.length
      ? '-slice'
      : '';
  return `scholarkit-progress${courseTag}${sliceTag}-${dateTag}.json`;
}

/**
 * Backward-compatible with 0 arguments (binds & saves Tier-1 snapshot).
 * Also accepts `ModularExportOptions` for sliced export or direct download.
 */
export async function bindAndSaveProgressFile(
  options?: ModularExportOptions,
): Promise<ExportProgressResult> {
  const { json, sections } = await buildModularSnapshotPayload(options);
  const byteSize = new TextEncoder().encode(json).length;
  const suggestedName = defaultExportFileName(options);
  const shouldBind = options?.mode !== 'download';

  if (shouldBind && supportsFileSystemAccess()) {
    try {
      const picker = (
        window as unknown as {
          showSaveFilePicker: (opts: unknown) => Promise<FileHandleLike>;
        }
      ).showSaveFilePicker;
      const handle = await picker({
        suggestedName,
        types: [
          {
            description: 'ScholarKit Progress JSON',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(json);
      await writable.close();
      boundFileHandle = handle;
      return {
        ok: true,
        fileName: handle.name,
        byteSize,
        sections,
        message: `已绑定并保存至 ${handle.name}`,
      };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return { ok: false, message: '已取消保存' };
      }
    }
  }

  triggerJsonDownload(suggestedName, json);
  return {
    ok: true,
    fileName: suggestedName,
    byteSize,
    sections,
    message:
      sections.length === TIER1_PROGRESS_SECTIONS.length
        ? '已导出 JSON 进度快照'
        : `已导出所选模块（${sections.map((s) => PROGRESS_SECTION_LABELS[s]).join('、')}）`,
  };
}

/**
 * Exports a modular JSON slice (defaults to download mode without altering the bound file).
 */
export async function exportModularProgressJson(
  options: ModularExportOptions,
): Promise<ExportProgressResult> {
  return bindAndSaveProgressFile({
    mode: 'download',
    ...options,
  });
}

/**
 * Auto-syncs to the persistent mounted local file (if granted) as well as the legacy
 * session `boundFileHandle`, using 400ms debouncing to prevent disk thrashing.
 */
export async function syncToBoundFile(): Promise<boolean> {
  const mountStatus = getLocalMountStatus();
  const tasks: Array<Promise<boolean>> = [];

  if (mountStatus.mounted && mountStatus.permissionState === 'granted') {
    tasks.push(
      getLiveCombinedSnapshot()
        .then((snapshot) => writeSnapshotToMountedFile(snapshot))
        .catch(() => false),
    );
  }

  if (boundFileHandle) {
    tasks.push(
      new Promise<boolean>((resolve) => {
        legacyBoundSyncResolvers.push(resolve);
        if (legacyBoundSyncTimer !== null) {
          clearTimeout(legacyBoundSyncTimer);
        }
        legacyBoundSyncTimer = setTimeout(() => {
          legacyBoundSyncTimer = null;
          const resolvers = legacyBoundSyncResolvers;
          legacyBoundSyncResolvers = [];
          const handle = boundFileHandle;
          if (!handle) {
            for (const r of resolvers) r(false);
            return;
          }
          const loadSnapshot = isLocalFileOnlyActive()
            ? getLiveCombinedSnapshot()
            : loadAllProgress({ includeAiThreads: false, stripEphemeralCachePayloads: true });
          void loadSnapshot
            .then(async (snapshot) => {
              const cleanSnapshot =
                snapshot.aiThreads && snapshot.aiThreads.length > 0
                  ? {
                      ...snapshot,
                      aiThreads: snapshot.aiThreads.map(stripEphemeralCachePayloadsFromThread),
                    }
                  : snapshot;
              const writable = await handle.createWritable();
              await writable.write(JSON.stringify(cleanSnapshot));
              await writable.close();
              return true;
            })
            .catch(() => false)
            .then((ok) => {
              for (const r of resolvers) r(ok);
            });
        }, 400);
      }),
    );
  }

  if (tasks.length === 0) return false;
  const results = await Promise.all(tasks);
  return results.some(Boolean);
}

export function parseAndValidateProgressSnapshot(
  text: string,
): { ok: true; snapshot: ProgressImportSnapshot; sections: ProgressSectionKey[] } | {
  ok: false;
  message: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, message: 'JSON 解析失败，请检查文件是否损坏' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, message: '文件格式不匹配 ScholarKit v1 进度快照' };
  }

  const obj = parsed as ProgressImportSnapshot;
  if (obj.schemaVersion !== 1) {
    return { ok: false, message: '文件版本不匹配 ScholarKit v1 进度快照' };
  }

  const hasValidIncludedSections =
    Array.isArray(obj.includedSections) &&
    obj.includedSections.some(isProgressSectionKey);

  const hasLegacyCoreArrays =
    Array.isArray(obj.conceptProgress) && Array.isArray(obj.fsrsCards);

  const sections = resolveImportSections(obj);

  if ((!hasValidIncludedSections && !hasLegacyCoreArrays) || sections.length === 0) {
    return { ok: false, message: '文件缺少有效的 ScholarKit v1 数据模块，无法导入' };
  }

  // Security & hygiene hardening: sanitize imported flashcard HTML & exam telemetry at ingestion boundary
  // so both IndexedDB and Local-File-Only imports enforce strict bounds.
  const sanitizedSnapshot: ProgressImportSnapshot = {
    ...obj,
    ...(Array.isArray(obj.fsrsCards)
      ? { fsrsCards: obj.fsrsCards.map((card) => sanitizeStoredFsrsCard(card)) }
      : {}),
    ...(Array.isArray(obj.examAttempts)
      ? { examAttempts: obj.examAttempts.map((att) => normalizeExamAttemptRecord(att)) }
      : {}),
    ...(Array.isArray(obj.examDrafts)
      ? {
          examDrafts: obj.examDrafts.map((draft) => {
            const cleanResponses: typeof draft.responses = {};
            for (const [qid, resp] of Object.entries(draft.responses ?? {})) {
              if (!resp || typeof resp !== 'object') continue;
              const cleanTel = normalizeQuestionTelemetry(resp.telemetry);
              cleanResponses[qid] = cleanTel
                ? { ...resp, telemetry: cleanTel }
                : (() => {
                    const copy = { ...resp };
                    delete copy.telemetry;
                    return copy;
                  })();
            }
            return { ...draft, responses: cleanResponses };
          }),
        }
      : {}),
  };

  return { ok: true, snapshot: sanitizedSnapshot, sections };
}

export async function importProgressFromFile(
  file: File,
): Promise<{ ok: boolean; message: string; sections?: ProgressSectionKey[] }> {
  try {
    const text = await file.text();
    const validated = parseAndValidateProgressSnapshot(text);
    if (!validated.ok) {
      return { ok: false, message: validated.message };
    }

    const { snapshot, sections } = validated;
    // BUG-04 FIX: In local-file-only mode, import strictly into memory + mounted disk file
    // without leaking study data back into browser IndexedDB/localStorage.
    const { appliedSections } = isLocalFileOnlyActive()
      ? await importSnapshotInLocalFileOnlyMode(snapshot)
      : await replaceAllProgress(snapshot);
    const parts: string[] = [];

    if (appliedSections.includes('mastery_notes')) {
      const hlCount = snapshot.textHighlights?.length ?? 0;
      const pCardCount = snapshot.personalCards?.length ?? 0;
      const extras: string[] = [];
      if (hlCount > 0) extras.push(`${hlCount} 条高亮`);
      if (pCardCount > 0) extras.push(`${pCardCount} 张补充卡`);
      parts.push(
        `${snapshot.conceptProgress?.length ?? 0} 条熟练度/批注${extras.length > 0 ? `（含 ${extras.join('、')}）` : ''}`,
      );
    }
    if (appliedSections.includes('flags_collections')) {
      const flagCount = (snapshot.conceptProgress ?? []).filter(
        (r) => Boolean(r.flagColor) || (r.flagColor === undefined && r.flagged === true),
      ).length;
      const colCount = snapshot.collections?.length ?? 0;
      parts.push(`${flagCount} 条标旗 / ${colCount} 个收藏夹`);
    }
    if (appliedSections.includes('wrong_exams')) {
      parts.push(
        `${snapshot.wrongItems?.length ?? 0} 条错题 / ${snapshot.examAttempts?.length ?? 0} 次模考`,
      );
    }
    if (appliedSections.includes('fsrs')) {
      parts.push(`${snapshot.fsrsCards?.length ?? 0} 张记忆卡`);
    }
    if (appliedSections.includes('ai_memories_presets')) {
      parts.push(
        `${snapshot.aiMemories?.length ?? 0} 条 AI 记忆 / ${snapshot.userSettings?.length ?? 0} 项预设`,
      );
    } else {
      if (appliedSections.includes('ai_memories')) {
        parts.push(`${snapshot.aiMemories?.length ?? 0} 条 AI 记忆`);
      }
      if (appliedSections.includes('prompt_presets')) {
        parts.push(`${snapshot.userSettings?.length ?? 0} 项提示词与筛选预设`);
      }
    }
    if (appliedSections.includes('analytics_logs')) {
      parts.push(
        `${snapshot.fsrsReviewLogs?.length ?? 0} 条复习日志 / ${snapshot.dailyStudyStats?.length ?? 0} 天统计 / ${snapshot.studyReports?.length ?? 0} 份学习报告`,
      );
    }
    if (appliedSections.includes('ai_threads')) {
      parts.push(`${snapshot.aiThreads?.length ?? 0} 条 AI 对话`);
    }

    const isPartial = appliedSections.length < ALL_PROGRESS_SECTIONS.length;
    const tail = isPartial ? '（未包含的本地数据已保留）' : '';
    return {
      ok: true,
      sections: appliedSections,
      message: `已导入 ${parts.join('、') || sections.map((s) => PROGRESS_SECTION_LABELS[s]).join('、')}${tail}`,
    };
  } catch {
    return { ok: false, message: 'JSON 解析或写入失败，请检查文件是否损坏' };
  }
}
