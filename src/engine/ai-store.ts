import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { redactSecrets, sanitizeMessageHistory, type AiChatMessage } from './ai-client';
import { loadAiConfig, type AiContextDepth, type AiStorageMode } from './ai-config';
import {
  DEFAULT_PROMPT_MODE_ID,
  normalizeCustomPromptPreset,
  type AiPromptMode,
} from './ai-prompts';
import {
  GLOBAL_MEMORY_COURSE_ID,
  compactAiThreadReasoning,
  deleteAiMemory,
  deleteAiThread,
  deleteUserSetting,
  listAiMemories,
  listAiThreads,
  listUserSettings,
  upsertAiMemory,
  upsertAiThread,
  upsertUserSetting,
  type AiMemoryKind,
  type AiMemoryRecord,
  type AiMessageRecord,
  type AiThreadRecord,
} from './db';

export const AI_MEMORY_CHANGE_EVENT = 'scholarkit:ai-memory-changed';
export const AI_WORKSPACE_RELOAD_EVENT = 'scholarkit:ai-workspace-reload';
export const AI_PROMPT_SETTING_KIND = 'prompt_preset';
const PROMPT_PRESET_KEY_PREFIX = 'prompt_preset:';
const SESSION_PERSIST_PREF_KEY = 'scholarkit:ai-session-persist-threads:v1';

export const HISTORY_CHAR_BUDGETS: Record<AiContextDepth, number> = {
  compact: 2800,
  standard: 5600,
  deep: 11000,
};

export interface HistoryWindowResult {
  historyMessages: AiChatMessage[];
  deliveredConceptIds: string[];
  usedChars: number;
}

/**
 * Slices recent valid conversation turns within the depth-specific history budget,
 * runs `sanitizeMessageHistory` (for Anthropic/Gemini 400 prevention), and returns
 * the Window-Scoped Concept Delivery Ledger (`deliveredConceptIds`) for all concepts
 * already delivered inside the active history window.
 */
export function buildHistoryWindow(
  messages: readonly AiMessageRecord[],
  contextDepth: AiContextDepth = 'standard',
): HistoryWindowResult {
  const budget = HISTORY_CHAR_BUDGETS[contextDepth] ?? HISTORY_CHAR_BUDGETS.standard;
  const valid = messages.filter((m) => !m.error && m.content.trim().length > 0);
  if (valid.length === 0) {
    return { historyMessages: [], deliveredConceptIds: [], usedChars: 0 };
  }

  const pickedReverse: AiMessageRecord[] = [];
  let charSum = 0;

  for (let i = valid.length - 1; i >= 0; i--) {
    const msg = valid[i];
    const len = msg.content.trim().length;
    if (pickedReverse.length >= 2 && charSum + len > budget) {
      break;
    }
    pickedReverse.push(msg);
    charSum += len;
    if (charSum >= budget && pickedReverse.length >= 2) {
      break;
    }
  }

  const windowRecords = pickedReverse.reverse();
  // Drop orphan leading assistant records BEFORE collecting deliveredConceptIds
  // so the Concept Delivery Ledger matches the exact messages kept in historyMessages!
  let firstUserIdx = 0;
  while (firstUserIdx < windowRecords.length && windowRecords[firstUserIdx].role === 'assistant') {
    firstUserIdx++;
  }
  const activeWindowRecords = windowRecords.slice(firstUserIdx);

  const rawChat: AiChatMessage[] = activeWindowRecords.map((m) => ({
    role: m.role,
    content: m.content.trim(),
  }));
  const historyMessages = sanitizeMessageHistory(rawChat);

  const deliveredSet = new Set<string>();
  for (const rec of activeWindowRecords) {
    for (const c of rec.citedConcepts ?? []) {
      if (c.conceptId) deliveredSet.add(c.conceptId);
    }
  }

  const usedChars = historyMessages.reduce((sum, m) => sum + m.content.length, 0);
  return {
    historyMessages,
    deliveredConceptIds: Array.from(deliveredSet),
    usedChars,
  };
}

// Session-mode in-memory thread cache per course (default when storageMode === 'session')
const SESSION_MEMORY_THREADS = new Map<string, AiThreadRecord[]>();

function loadSessionPersistFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(SESSION_PERSIST_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveSessionPersistFlag(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SESSION_PERSIST_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore
  }
}

function dispatchMemoryChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(AI_MEMORY_CHANGE_EVENT));
  } catch {
    // ignore
  }
}

function sortThreads(list: AiThreadRecord[]): AiThreadRecord[] {
  return [...list].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

export interface CreateThreadOptions {
  title?: string;
  anchorConceptId?: string;
  anchorExamId?: string;
  anchorQuestionId?: string;
  promptModeId?: string;
  pinned?: boolean;
}

export interface CreateMemoryInput {
  id?: string;
  courseId?: string;
  kind: AiMemoryKind;
  title: string;
  content: string;
  conceptIds?: string[];
  tags?: string[];
  sourceThreadId?: string;
  pinned?: boolean;
  enabled?: boolean;
}

export interface AiWorkspaceState {
  threads: AiThreadRecord[];
  activeThreadId: string | null;
  activeThread: AiThreadRecord | null;
  memories: AiMemoryRecord[];
  promptPresets: AiPromptMode[];
  loading: boolean;
  /** True when threads are persisted to IndexedDB (`local` mode, or `session` mode with opt-in) */
  isThreadPersistenceEnabled: boolean;
  persistSessionThreads: boolean;
  setPersistSessionThreads: (enabled: boolean) => void;

  selectThread: (threadId: string | null) => void;
  createThread: (options?: CreateThreadOptions) => Promise<AiThreadRecord>;
  updateThread: (
    threadId: string,
    updater: (prev: AiThreadRecord) => AiThreadRecord,
  ) => Promise<AiThreadRecord | null>;
  renameThread: (threadId: string, title: string) => Promise<void>;
  togglePinThread: (threadId: string) => Promise<void>;
  deleteThread: (threadId: string) => Promise<void>;
  clearCourseThreads: () => Promise<void>;

  saveMemory: (input: CreateMemoryInput) => Promise<AiMemoryRecord>;
  toggleMemoryEnabled: (memoryId: string) => Promise<void>;
  toggleMemoryPinned: (memoryId: string) => Promise<void>;
  markMemoriesUsed: (memoryIds: readonly string[]) => Promise<void>;
  deleteMemory: (memoryId: string) => Promise<void>;

  savePromptPreset: (preset: AiPromptMode) => Promise<AiPromptMode>;
  deletePromptPreset: (presetId: string) => Promise<void>;

  reloadWorkspace: () => Promise<void>;
}

export function useAiWorkspace(
  courseId: string,
  storageMode: AiStorageMode,
): AiWorkspaceState {
  const [persistSessionThreads, setPersistSessionThreadsState] = useState<boolean>(() =>
    loadSessionPersistFlag(),
  );
  const isThreadPersistenceEnabled = storageMode === 'local' || persistSessionThreads;

  const [threads, setThreads] = useState<AiThreadRecord[]>(() =>
    storageMode === 'session' && !persistSessionThreads
      ? SESSION_MEMORY_THREADS.get(courseId) ?? []
      : [],
  );
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [memories, setMemories] = useState<AiMemoryRecord[]>([]);
  const [promptPresets, setPromptPresets] = useState<AiPromptMode[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  const threadsRef = useRef<AiThreadRecord[]>(threads);
  threadsRef.current = threads;
  const memoriesRef = useRef<AiMemoryRecord[]>(memories);
  memoriesRef.current = memories;
  const courseIdRef = useRef<string>(courseId);
  courseIdRef.current = courseId;

  const setPersistSessionThreads = useCallback((enabled: boolean) => {
    saveSessionPersistFlag(enabled);
    if (enabled) {
      const targetCourseId = courseIdRef.current;
      const inMemoryThreads = SESSION_MEMORY_THREADS.get(targetCourseId) ?? [];
      if (inMemoryThreads.length > 0) {
        void Promise.all(
          inMemoryThreads.map((t) => upsertAiThread(compactAiThreadReasoning(t)).catch(() => undefined)),
        ).then(() => {
          setPersistSessionThreadsState(true);
        });
        return;
      }
    }
    setPersistSessionThreadsState(enabled);
  }, []);

  const reloadWorkspace = useCallback(async () => {
    const targetCourseId = courseId;
    setLoading(true);
    try {
      const [loadedMemories, loadedSettings, loadedThreads] = await Promise.all([
        listAiMemories(targetCourseId),
        listUserSettings({ kind: AI_PROMPT_SETTING_KIND }),
        isThreadPersistenceEnabled
          ? listAiThreads(targetCourseId)
          : Promise.resolve(SESSION_MEMORY_THREADS.get(targetCourseId) ?? []),
      ]);

      if (courseIdRef.current !== targetCourseId) return;

      const parsedPresets: AiPromptMode[] = [];
      for (const setting of loadedSettings) {
        if (setting.scope !== 'global' && setting.scope !== targetCourseId) continue;
        try {
          const parsed = normalizeCustomPromptPreset(JSON.parse(setting.valueJson));
          if (parsed) parsedPresets.push(parsed);
        } catch {
          // ignore malformed setting
        }
      }

      const sorted = sortThreads(loadedThreads);
      threadsRef.current = sorted;
      setThreads(sorted);
      setActiveThreadId((prev) =>
        prev && sorted.some((t) => t.id === prev) ? prev : sorted[0]?.id ?? null,
      );
      memoriesRef.current = loadedMemories;
      setMemories(loadedMemories);
      setPromptPresets(parsedPresets);
    } finally {
      if (courseIdRef.current === targetCourseId) {
        setLoading(false);
      }
    }
  }, [courseId, isThreadPersistenceEnabled]);

  useEffect(() => {
    void reloadWorkspace();
  }, [reloadWorkspace]);

  // Keep memories & workspace synced when modified externally or after JSON backup import
  useEffect(() => {
    const onMemoryChanged = () => {
      void listAiMemories(courseIdRef.current).then((loaded) => {
        memoriesRef.current = loaded;
        setMemories(loaded);
      });
    };
    const onWorkspaceReload = () => {
      void reloadWorkspace();
    };
    window.addEventListener(AI_MEMORY_CHANGE_EVENT, onMemoryChanged);
    window.addEventListener(AI_WORKSPACE_RELOAD_EVENT, onWorkspaceReload);
    return () => {
      window.removeEventListener(AI_MEMORY_CHANGE_EVENT, onMemoryChanged);
      window.removeEventListener(AI_WORKSPACE_RELOAD_EVENT, onWorkspaceReload);
    };
  }, [reloadWorkspace]);

  const persistThreadIfEnabled = useCallback(
    async (thread: AiThreadRecord): Promise<AiThreadRecord> => {
      const compacted = compactAiThreadReasoning(thread);
      if (isThreadPersistenceEnabled) {
        return upsertAiThread(compacted);
      }
      const current = SESSION_MEMORY_THREADS.get(compacted.courseId) ?? [];
      const exists = current.some((t) => t.id === compacted.id);
      const next = sortThreads(
        exists
          ? current.map((t) => (t.id === compacted.id ? compacted : t))
          : [compacted, ...current],
      );
      SESSION_MEMORY_THREADS.set(compacted.courseId, next);
      return compacted;
    },
    [isThreadPersistenceEnabled],
  );

  const selectThread = useCallback((threadId: string | null) => {
    setActiveThreadId(threadId);
  }, []);

  const createThread = useCallback(
    async (options?: CreateThreadOptions): Promise<AiThreadRecord> => {
      const now = Date.now();
      const id = `thr-${courseId}-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const record: AiThreadRecord = {
        id,
        courseId,
        title: options?.title?.trim() || '新对话',
        anchorConceptId: options?.anchorConceptId,
        anchorExamId: options?.anchorExamId,
        anchorQuestionId: options?.anchorQuestionId,
        promptModeId: options?.promptModeId ?? DEFAULT_PROMPT_MODE_ID,
        pinned: Boolean(options?.pinned),
        messages: [],
        messageCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      const saved = await persistThreadIfEnabled(record);
      const next = sortThreads([saved, ...threadsRef.current.filter((t) => t.id !== saved.id)]);
      threadsRef.current = next;
      setThreads(next);
      setActiveThreadId(saved.id);
      return saved;
    },
    [courseId, persistThreadIfEnabled],
  );

  const updateThread = useCallback(
    async (
      threadId: string,
      updater: (prev: AiThreadRecord) => AiThreadRecord,
    ): Promise<AiThreadRecord | null> => {
      const existing = threadsRef.current.find((t) => t.id === threadId);
      if (!existing) return null;
      const updatedRaw = updater(existing);
      const updated: AiThreadRecord = {
        ...updatedRaw,
        messageCount: updatedRaw.messages.length,
        updatedAt: updatedRaw.updatedAt || Date.now(),
      };
      const saved = await persistThreadIfEnabled(updated);
      const next = sortThreads(
        threadsRef.current.map((t) => (t.id === saved.id ? saved : t)),
      );
      threadsRef.current = next;
      setThreads(next);
      return saved;
    },
    [persistThreadIfEnabled],
  );

  const renameThread = useCallback(
    async (threadId: string, title: string) => {
      const trimmed = title.trim();
      if (!trimmed) return;
      await updateThread(threadId, (prev) => ({
        ...prev,
        title: trimmed.slice(0, 80),
        updatedAt: Date.now(),
      }));
    },
    [updateThread],
  );

  const togglePinThread = useCallback(
    async (threadId: string) => {
      await updateThread(threadId, (prev) => ({
        ...prev,
        pinned: !prev.pinned,
        updatedAt: Date.now(),
      }));
    },
    [updateThread],
  );

  const deleteThreadAction = useCallback(
    async (threadId: string) => {
      const next = threadsRef.current.filter((t) => t.id !== threadId);
      threadsRef.current = next;
      setThreads(next);
      setActiveThreadId((prev) => (prev === threadId ? next[0]?.id ?? null : prev));

      if (isThreadPersistenceEnabled) {
        await deleteAiThread(threadId);
      } else {
        SESSION_MEMORY_THREADS.set(courseId, next);
      }
    },
    [courseId, isThreadPersistenceEnabled],
  );

  const clearCourseThreads = useCallback(async () => {
    const toDelete = threadsRef.current.filter((t) => t.courseId === courseId);
    threadsRef.current = [];
    setThreads([]);
    setActiveThreadId(null);
    if (isThreadPersistenceEnabled) {
      await Promise.all(toDelete.map((t) => deleteAiThread(t.id)));
    } else {
      SESSION_MEMORY_THREADS.set(courseId, []);
    }
  }, [courseId, isThreadPersistenceEnabled]);

  const saveMemory = useCallback(
    async (input: CreateMemoryInput): Promise<AiMemoryRecord> => {
      const now = Date.now();
      const existing = input.id ? memoriesRef.current.find((m) => m.id === input.id) : undefined;
      const targetCourseId =
        input.courseId === GLOBAL_MEMORY_COURSE_ID && input.kind === 'preference'
          ? GLOBAL_MEMORY_COURSE_ID
          : input.courseId && input.courseId !== GLOBAL_MEMORY_COURSE_ID
            ? input.courseId
            : courseId;

      const extraKeys = loadAiConfig()
        .profiles.map((p) => p.apiKey.trim())
        .filter((k) => k.length > 0);
      const safeTitle = redactSecrets(input.title.trim(), extraKeys);
      const safeContent = redactSecrets(input.content.trim(), extraKeys);

      const record: AiMemoryRecord = {
        id:
          existing?.id ??
          input.id ??
          `mem-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        courseId: targetCourseId,
        kind: input.kind,
        title: safeTitle,
        content: safeContent,
        conceptIds: input.conceptIds ?? existing?.conceptIds ?? [],
        tags: input.tags ?? existing?.tags ?? [],
        sourceThreadId: input.sourceThreadId ?? existing?.sourceThreadId,
        pinned: input.pinned ?? existing?.pinned ?? false,
        enabled: input.enabled ?? existing?.enabled ?? true,
        useCount: existing?.useCount ?? 0,
        lastUsedAt: existing?.lastUsedAt,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      const saved = await upsertAiMemory(record);
      const next = [
        saved,
        ...memoriesRef.current.filter((m) => m.id !== saved.id),
      ].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
      memoriesRef.current = next;
      setMemories(next);
      dispatchMemoryChanged();
      return saved;
    },
    [courseId],
  );

  const toggleMemoryEnabled = useCallback(async (memoryId: string) => {
    const existing = memoriesRef.current.find((m) => m.id === memoryId);
    if (!existing) return;
    const saved = await upsertAiMemory({
      ...existing,
      enabled: !existing.enabled,
      updatedAt: Date.now(),
    });
    const next = memoriesRef.current.map((m) => (m.id === saved.id ? saved : m));
    memoriesRef.current = next;
    setMemories(next);
    dispatchMemoryChanged();
  }, []);

  const toggleMemoryPinned = useCallback(async (memoryId: string) => {
    const existing = memoriesRef.current.find((m) => m.id === memoryId);
    if (!existing) return;
    const saved = await upsertAiMemory({
      ...existing,
      pinned: !existing.pinned,
      updatedAt: Date.now(),
    });
    const next = memoriesRef.current
      .map((m) => (m.id === saved.id ? saved : m))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
    memoriesRef.current = next;
    setMemories(next);
    dispatchMemoryChanged();
  }, []);

  const markMemoriesUsed = useCallback(async (memoryIds: readonly string[]) => {
    if (memoryIds.length === 0) return;
    const idSet = new Set(memoryIds);
    const now = Date.now();
    const updatedList: AiMemoryRecord[] = [];
    const next = memoriesRef.current.map((m) => {
      if (!idSet.has(m.id)) return m;
      const bumped: AiMemoryRecord = {
        ...m,
        useCount: m.useCount + 1,
        lastUsedAt: now,
      };
      updatedList.push(bumped);
      return bumped;
    });
    if (updatedList.length === 0) return;
    memoriesRef.current = next;
    setMemories(next);
    await Promise.all(updatedList.map((m) => upsertAiMemory(m).catch(() => undefined)));
  }, []);

  const deleteMemoryAction = useCallback(async (memoryId: string) => {
    const next = memoriesRef.current.filter((m) => m.id !== memoryId);
    memoriesRef.current = next;
    setMemories(next);
    await deleteAiMemory(memoryId);
    dispatchMemoryChanged();
  }, []);

  const savePromptPreset = useCallback(async (rawPreset: AiPromptMode): Promise<AiPromptMode> => {
    const normalized = normalizeCustomPromptPreset({ ...rawPreset, isBuiltIn: false });
    if (!normalized) {
      throw new Error('Invalid custom prompt preset');
    }
    await upsertUserSetting({
      key: `${PROMPT_PRESET_KEY_PREFIX}${normalized.id}`,
      scope: 'global',
      kind: AI_PROMPT_SETTING_KIND,
      updatedAt: new Date().toISOString(),
      valueJson: JSON.stringify(normalized),
    });
    setPromptPresets((prev) => [
      normalized,
      ...prev.filter((p) => p.id !== normalized.id),
    ]);
    return normalized;
  }, []);

  const deletePromptPreset = useCallback(async (presetId: string) => {
    setPromptPresets((prev) => prev.filter((p) => p.id !== presetId));
    await deleteUserSetting(`${PROMPT_PRESET_KEY_PREFIX}${presetId}`);
  }, []);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId],
  );

  return {
    threads,
    activeThreadId,
    activeThread,
    memories,
    promptPresets,
    loading,
    isThreadPersistenceEnabled,
    persistSessionThreads,
    setPersistSessionThreads,
    selectThread,
    createThread,
    updateThread,
    renameThread,
    togglePinThread,
    deleteThread: deleteThreadAction,
    clearCourseThreads,
    saveMemory,
    toggleMemoryEnabled,
    toggleMemoryPinned,
    markMemoriesUsed,
    deleteMemory: deleteMemoryAction,
    savePromptPreset,
    deletePromptPreset,
    reloadWorkspace,
  };
}
