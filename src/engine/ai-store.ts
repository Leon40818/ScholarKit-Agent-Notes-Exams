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
  stripEphemeralCachePayloadsFromThread,
  upsertAiMemory,
  upsertAiThread,
  upsertUserSetting,
  type AiMemoryKind,
  type AiMemoryRecord,
  type AiMessageRecord,
  type AiThreadRecord,
  type ProgressSnapshot,
  type UserSettingRecord,
} from './db';
import { sanitizeUntrustedContextBlock } from './ai-visual-standards';
import {
  LOCAL_SNAPSHOT_HYDRATE_EVENT,
  getLastHydratedLocalSnapshot,
  isLocalFileOnlyActive,
  registerAiSnapshotProvider,
} from './local-file-mount';
import { syncToBoundFile } from './sync';
import { formatUserMessageForModel } from '@/lib/ai-thread-nav';
import { stripTaskProtocols } from './ai-task-protocol';
import {
  CUSTOM_MACRO_KEY_PREFIX,
  CUSTOM_MACRO_SETTING_KIND,
  normalizeCustomMacro,
  type AiCustomMacroRecord,
} from './ai-macros';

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

/** Course-level LRU cache retention limits (EGM E2). */
export const MAX_CACHED_THREADS_PER_COURSE = 5;
export const CACHE_PAYLOAD_MAX_AGE_MS = 72 * 3600 * 1000;

export interface BuildHistoryWindowOptions {
  /**
   * When true (default, OpenAI-compatible tool-capable endpoints), replays
   * `assistant.frozenToolExchange` natively as `assistant(tool_calls) -> tool -> assistant`.
   * When false (Anthropic/Gemini/Responses or non-tool models), deterministically folds tool
   * exchanges into `<web_search_results untrusted="true">` text to prevent HTTP 400 (EGM E4).
   */
  supportsToolReplay?: boolean;
}

export interface HistoryWindowResult {
  historyMessages: AiChatMessage[];
  deliveredConceptIds: string[];
  usedChars: number;
  firstKeptMessageId: string | null;
  droppedTurnCount: number;
  activeCompactionAnchorId: string | null;
  compactionChars: number;
  historyTurnsKept: number;
  historyTurnsTotalSinceBoundary: number;
  /** Estimated tokens contributed by active binary image attachments in history window (~1000 tok/img). */
  estimatedAttachmentTokens: number;
}

const COMPACTION_REHYDRATION_ACK =
  '已承接上方压缩水合上下文，我将基于你的学习目标与未解要点继续讲解。';

/**
 * Deferred GC for `/compact` (EGM E2):
 * Strips ephemeral cache replay payloads from messages strictly BEFORE the latest context
 * boundary ONLY after the user has committed at least one new `user` turn AFTER that boundary
 * (or when the boundary is an irreversible `context_divider`).
 * When a `compaction_anchor` has NO subsequent user turn yet, pre-anchor payloads are preserved
 * 100% intact so `handleUndoCompaction` restores the exact frozen KV prefix.
 */
export function prunePreBoundaryCachePayloads(thread: AiThreadRecord): AiThreadRecord {
  const msgs = thread.messages ?? [];
  let lastBoundaryIdx = -1;
  for (let i = msgs.length - 1; i >= 0; i--) {
    const k = msgs[i]?.kind;
    if (k === 'context_divider' || k === 'compaction_anchor') {
      lastBoundaryIdx = i;
      break;
    }
  }
  if (lastBoundaryIdx <= 0) return thread;

  const boundaryKind = msgs[lastBoundaryIdx]?.kind;
  const hasCommittedPostBoundaryUserTurn = msgs
    .slice(lastBoundaryIdx + 1)
    .some((m) => m.role === 'user' && m.kind !== 'context_divider' && m.kind !== 'compaction_anchor');

  if (boundaryKind === 'compaction_anchor' && !hasCommittedPostBoundaryUserTurn) {
    // Protect handleUndoCompaction: do NOT GC pre-anchor frozenModelPayload yet!
    return thread;
  }

  let changed = false;
  const nextMessages = msgs.map((m, idx) => {
    if (idx >= lastBoundaryIdx) return m;
    if (
      m.frozenModelPayload === undefined &&
      m.deliveredConceptIdsInPayload === undefined &&
      m.frozenToolExchange === undefined
    ) {
      return m;
    }
    changed = true;
    const {
      frozenModelPayload: _droppedPayload,
      deliveredConceptIdsInPayload: _droppedDelivered,
      frozenToolExchange: _droppedToolExchange,
      ...rest
    } = m;
    return rest;
  });

  if (!changed) return thread;
  return {
    ...thread,
    messages: nextMessages,
    messageCount: nextMessages.length,
  };
}

/**
 * Course-level 5-thread / 72-hour LRU compaction for ephemeral KV-cache replay payloads (EGM E2).
 * Keeps frozen payloads ONLY on the 5 most recently updated threads per course within 72h
 * (while preserving un-committed `/compact` anchors for Undo), and strips stale threads cleanly.
 */
export function compactAiThreadCachePayloads(
  threads: readonly AiThreadRecord[],
  nowMs: number = Date.now(),
): AiThreadRecord[] {
  const byCourse = new Map<string, AiThreadRecord[]>();
  for (const t of threads) {
    const list = byCourse.get(t.courseId) ?? [];
    list.push(t);
    byCourse.set(t.courseId, list);
  }

  const keepCacheIds = new Set<string>();
  for (const list of byCourse.values()) {
    const ranked = [...list].sort((a, b) => b.updatedAt - a.updatedAt);
    let kept = 0;
    for (const t of ranked) {
      if (kept >= MAX_CACHED_THREADS_PER_COURSE) break;
      const ageMs = nowMs - (t.updatedAt || 0);
      if (ageMs <= CACHE_PAYLOAD_MAX_AGE_MS) {
        keepCacheIds.add(t.id);
        kept++;
      }
    }
  }

  return threads.map((t) =>
    keepCacheIds.has(t.id)
      ? prunePreBoundaryCachePayloads(t)
      : stripEphemeralCachePayloadsFromThread(t),
  );
}

function foldToolExchangeForNonToolProvider(
  rounds: NonNullable<AiMessageRecord['frozenToolExchange']>,
): string {
  const blocks: string[] = [];
  for (const round of rounds) {
    for (const res of round.toolResults ?? []) {
      const body = (res.content ?? '').trim();
      if (!body) continue;
      const toolName = (res.name || '').trim();
      const isKbTool =
        toolName === 'kb_search' ||
        toolName === 'kb_read' ||
        body.includes('<kb_tool_result');
      if (isKbTool) {
        if (body.includes('<kb_tool_result')) {
          blocks.push(body);
        } else {
          blocks.push(
            `<kb_tool_result untrusted="true" tool="${sanitizeUntrustedContextBlock(toolName || 'kb_search')}">\n${sanitizeUntrustedContextBlock(body)}\n</kb_tool_result>`,
          );
        }
      } else if (body.includes('<web_search_results')) {
        blocks.push(body);
      } else {
        blocks.push(
          `<web_search_results untrusted="true" tool="${sanitizeUntrustedContextBlock(toolName || 'web_search')}">\n${sanitizeUntrustedContextBlock(body)}\n</web_search_results>`,
        );
      }
    }
  }
  return blocks.join('\n\n');
}

/**
 * Append-Only Frozen Prefix History Window Builder (B7 + EGM E4 & E7):
 * - NEVER truncates earlier turns from the head before a `context_divider` or `compaction_anchor`
 *   so KV Prefix Cache stays 100% byte-identical across turns (`droppedTurnCount === 0`).
 * - Replays `user.frozenModelPayload` verbatim when present (zero `<turn_context>` drop!).
 * - Aggregates `deliveredConceptIds` strictly from `compaction_anchor.conceptPointers` +
 *   `user.deliveredConceptIdsInPayload` (single source of truth; never guesses from `assistant.citedConcepts`).
 * - Replays `assistant.frozenToolExchange` natively on tool-capable OpenAI channels, or folds it
 *   into `<web_search_results>` text on heterogeneous / non-tool providers.
 */
export function buildHistoryWindow(
  messages: readonly AiMessageRecord[],
  _contextDepth: AiContextDepth = 'standard',
  options?: BuildHistoryWindowOptions,
): HistoryWindowResult {
  const supportsToolReplay = options?.supportsToolReplay !== false;

  // Scan backward to find the latest context boundary (`context_divider` or `compaction_anchor`)
  let lastBoundaryIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const kind = messages[i]?.kind;
    if (kind === 'context_divider' || kind === 'compaction_anchor') {
      lastBoundaryIdx = i;
      break;
    }
  }

  const boundaryMsg = lastBoundaryIdx >= 0 ? messages[lastBoundaryIdx] : null;
  const activeAnchor =
    boundaryMsg?.kind === 'compaction_anchor' &&
    boundaryMsg.compaction?.rehydratedPromptText?.trim()
      ? boundaryMsg
      : null;

  const afterBoundary = lastBoundaryIdx >= 0 ? messages.slice(lastBoundaryIdx + 1) : messages;
  const valid = afterBoundary.filter(
    (m) =>
      m.kind !== 'context_divider' &&
      m.kind !== 'compaction_anchor' &&
      !m.error &&
      !m.errorInfo &&
      (m.content.trim().length > 0 ||
        Boolean(m.frozenModelPayload && m.frozenModelPayload.trim().length > 0) ||
        Boolean(m.frozenToolExchange && m.frozenToolExchange.length > 0) ||
        (m.attachments && m.attachments.length > 0)),
  );

  const historyTurnsTotalSinceBoundary = valid.filter((m) => m.role === 'user').length;
  const deliveredSet = new Set<string>();
  const compactionPrefix: AiChatMessage[] = [];
  let compactionChars = 0;

  if (activeAnchor?.compaction) {
    const rehydrated = activeAnchor.compaction.rehydratedPromptText.trim();
    compactionPrefix.push(
      { role: 'user', content: rehydrated },
      { role: 'assistant', content: COMPACTION_REHYDRATION_ACK },
    );
    compactionChars = rehydrated.length + COMPACTION_REHYDRATION_ACK.length;
    for (const ptr of activeAnchor.compaction.conceptPointers ?? []) {
      if (ptr.conceptId) deliveredSet.add(ptr.conceptId);
    }
  }

  if (valid.length === 0) {
    const historyMessages =
      compactionPrefix.length > 0 ? sanitizeMessageHistory(compactionPrefix) : [];
    const usedChars = historyMessages.reduce((sum, m) => sum + m.content.length, 0);
    return {
      historyMessages,
      deliveredConceptIds: Array.from(deliveredSet),
      usedChars,
      firstKeptMessageId: null,
      droppedTurnCount: 0,
      activeCompactionAnchorId: activeAnchor?.id ?? null,
      compactionChars,
      historyTurnsKept: 0,
      historyTurnsTotalSinceBoundary: 0,
      estimatedAttachmentTokens: 0,
    };
  }

  // Strictly Append-Only: keep ALL valid records after the latest boundary without head-slicing!
  // Drop orphan leading assistant records BEFORE collecting deliveredConceptIds.
  let firstUserIdx = 0;
  while (firstUserIdx < valid.length && valid[firstUserIdx].role === 'assistant') {
    firstUserIdx++;
  }
  const activeWindowRecords = valid.slice(firstUserIdx);

  // Sliding binary window: only the most recent 2 user turns with images/native PDFs keep binary payloads
  const binaryEligibleIndices = new Set<number>();
  let binaryTurnsFound = 0;
  for (let i = activeWindowRecords.length - 1; i >= 0; i--) {
    const rec = activeWindowRecords[i];
    if (
      rec.role === 'user' &&
      rec.attachments?.some((a) => a.kind === 'image' || Boolean(a.nativePdfCacheId))
    ) {
      binaryEligibleIndices.add(i);
      binaryTurnsFound++;
      if (binaryTurnsFound >= 2) break;
    }
  }

  let estimatedAttachmentTokens = 0;
  const rawChat: AiChatMessage[] = [...compactionPrefix];

  for (let idx = 0; idx < activeWindowRecords.length; idx++) {
    const m = activeWindowRecords[idx];
    if (m.role === 'user') {
      const includeBinary = binaryEligibleIndices.has(idx);
      if (includeBinary && m.attachments) {
        const imgCount = m.attachments.filter((a) => a.kind === 'image').length;
        estimatedAttachmentTokens += imgCount * 1000;
      }
      const userContent =
        typeof m.frozenModelPayload === 'string' && m.frozenModelPayload.trim().length > 0
          ? m.frozenModelPayload
          : formatUserMessageForModel(m.content.trim(), m.quotedExcerpts);
      rawChat.push({
        role: 'user',
        content: userContent,
        ...(m.attachments && m.attachments.length > 0
          ? {
              attachmentRefs: m.attachments,
              includeBinaryAttachments: includeBinary,
            }
          : {}),
      });
      // Single source of truth for deliveredConceptIds (EGM E7)
      for (const cid of m.deliveredConceptIdsInPayload ?? []) {
        if (cid) deliveredSet.add(cid);
      }
    } else {
      const finalAssistantText = stripTaskProtocols(m.content.trim(), 'history');
      if (m.frozenToolExchange && m.frozenToolExchange.length > 0) {
        if (supportsToolReplay) {
          for (const round of m.frozenToolExchange) {
            if (round.toolCalls && round.toolCalls.length > 0) {
              rawChat.push({
                role: 'assistant',
                content: round.assistantContent ?? '',
                tool_calls: round.toolCalls.map((tc) => ({
                  id: tc.id,
                  type: 'function',
                  function: {
                    name: tc.function.name,
                    arguments: tc.function.arguments,
                  },
                })),
              });
              for (const tr of round.toolResults ?? []) {
                rawChat.push({
                  role: 'tool',
                  tool_call_id: tr.toolCallId,
                  ...(tr.name ? { name: tr.name } : {}),
                  content: tr.content,
                });
              }
            }
          }
          if (finalAssistantText) {
            rawChat.push({ role: 'assistant', content: finalAssistantText });
          }
        } else {
          // Heterogeneous provider fallback (EGM E4): fold tool results into deterministic text context
          const folded = foldToolExchangeForNonToolProvider(m.frozenToolExchange);
          const combined = [folded, finalAssistantText].filter(Boolean).join('\n\n');
          if (combined) {
            rawChat.push({ role: 'assistant', content: combined });
          }
        }
      } else {
        rawChat.push({
          role: 'assistant',
          content: finalAssistantText,
        });
      }
    }
  }

  const historyMessages = sanitizeMessageHistory(rawChat);
  const usedChars = historyMessages.reduce((sum, m) => sum + m.content.length, 0);
  const historyTurnsKept = activeWindowRecords.filter((m) => m.role === 'user').length;
  const droppedTurnCount = Math.max(0, historyTurnsTotalSinceBoundary - historyTurnsKept);

  return {
    historyMessages,
    deliveredConceptIds: Array.from(deliveredSet),
    usedChars,
    firstKeptMessageId: activeWindowRecords[0]?.id ?? null,
    droppedTurnCount,
    activeCompactionAnchorId: activeAnchor?.id ?? null,
    compactionChars,
    historyTurnsKept,
    historyTurnsTotalSinceBoundary,
    estimatedAttachmentTokens,
  };
}

// Session-mode in-memory thread cache per course (default when storageMode === 'session')
const SESSION_MEMORY_THREADS = new Map<string, AiThreadRecord[]>();
// Cross-course in-memory stores for Local-File-Only Privacy Mode (keeps browser IDB empty)
const PRIVACY_THREADS_BY_COURSE = new Map<string, AiThreadRecord[]>();
let privacyMemoriesCache: AiMemoryRecord[] = [];
let privacyPromptPresetsCache: AiPromptMode[] = [];
let privacyCustomMacrosCache: AiCustomMacroRecord[] = [];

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
  pinnedConceptIds?: string[];
  promptModeId?: string;
  pinned?: boolean;
}

export interface ForkOrCreateThreadOptions extends CreateThreadOptions {
  fromThreadId?: string;
  copyMessages?: boolean;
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
  origin?: AiMemoryRecord['origin'];
  sourceQuote?: string;
  preferenceSlot?: string;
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
  forkOrCreateThread: (options?: ForkOrCreateThreadOptions) => Promise<AiThreadRecord>;
  updateThread: (
    threadId: string,
    updater: (prev: AiThreadRecord) => AiThreadRecord,
  ) => Promise<AiThreadRecord | null>;
  replaceThreadMessages: (
    threadId: string,
    messages: AiMessageRecord[],
  ) => Promise<AiThreadRecord | null>;
  setThreadPinnedConcepts: (threadId: string, conceptIds: string[]) => Promise<void>;
  addPinnedConceptToThread: (threadId: string, conceptId: string) => Promise<void>;
  removePinnedConceptFromThread: (threadId: string, conceptId: string) => Promise<void>;
  renameThread: (threadId: string, title: string) => Promise<void>;
  togglePinThread: (threadId: string) => Promise<void>;
  setThreadDisableImageGen: (threadId: string, disabled: boolean) => Promise<void>;
  deleteThread: (threadId: string) => Promise<AiThreadRecord | null>;
  restoreThread: (thread: AiThreadRecord) => Promise<void>;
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
  const promptPresetsRef = useRef<AiPromptMode[]>(promptPresets);
  promptPresetsRef.current = promptPresets;
  const courseIdRef = useRef<string>(courseId);
  courseIdRef.current = courseId;

  const applyHydratedSnapshotToWorkspace = useCallback((snapshot: ProgressSnapshot) => {
    const targetCourseId = courseIdRef.current;

    // Group threads across courses so switching courses in privacy mode never loses threads
    PRIVACY_THREADS_BY_COURSE.clear();
    for (const t of snapshot.aiThreads ?? []) {
      const list = PRIVACY_THREADS_BY_COURSE.get(t.courseId) ?? [];
      list.push(t);
      PRIVACY_THREADS_BY_COURSE.set(t.courseId, list);
    }
    const courseThreads = sortThreads(PRIVACY_THREADS_BY_COURSE.get(targetCourseId) ?? []);
    threadsRef.current = courseThreads;
    setThreads(courseThreads);
    setActiveThreadId((prev) =>
      prev && courseThreads.some((t) => t.id === prev) ? prev : courseThreads[0]?.id ?? null,
    );

    privacyMemoriesCache = [...(snapshot.aiMemories ?? [])];
    const courseMemories = privacyMemoriesCache
      .filter(
        (m) =>
          m.courseId === targetCourseId ||
          (m.courseId === GLOBAL_MEMORY_COURSE_ID && m.kind === 'preference'),
      )
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
    memoriesRef.current = courseMemories;
    setMemories(courseMemories);

    const parsedPresets: AiPromptMode[] = [];
    const parsedMacros: AiCustomMacroRecord[] = [];
    for (const setting of snapshot.userSettings ?? []) {
      if (setting.scope !== 'global' && setting.scope !== targetCourseId) continue;
      if (setting.kind === AI_PROMPT_SETTING_KIND) {
        try {
          const parsed = normalizeCustomPromptPreset(JSON.parse(setting.valueJson));
          if (parsed) parsedPresets.push(parsed);
        } catch {
          // ignore malformed setting
        }
      } else if (setting.kind === CUSTOM_MACRO_SETTING_KIND) {
        try {
          const parsed = normalizeCustomMacro(JSON.parse(setting.valueJson));
          if (parsed) parsedMacros.push(parsed);
        } catch {
          // ignore malformed macro
        }
      }
    }
    privacyPromptPresetsCache = parsedPresets;
    privacyCustomMacrosCache = parsedMacros;
    promptPresetsRef.current = parsedPresets;
    setPromptPresets(parsedPresets);
  }, []);

  // Register live AI snapshot provider for local-file-mount (especially Local-File-Only Privacy Mode)
  useEffect(() => {
    registerAiSnapshotProvider(() => {
      const targetCourseId = courseIdRef.current;
      const mergedThreadsById = new Map<string, AiThreadRecord>();
      for (const list of PRIVACY_THREADS_BY_COURSE.values()) {
        for (const t of list) mergedThreadsById.set(t.id, t);
      }
      for (const list of SESSION_MEMORY_THREADS.values()) {
        for (const t of list) mergedThreadsById.set(t.id, t);
      }
      // Current active course React state is authoritative
      for (const [id, t] of Array.from(mergedThreadsById.entries())) {
        if (t.courseId === targetCourseId) mergedThreadsById.delete(id);
      }
      for (const t of threadsRef.current) {
        mergedThreadsById.set(t.id, t);
      }

      const mergedMemoriesById = new Map<string, AiMemoryRecord>();
      for (const m of privacyMemoriesCache) {
        if (
          m.courseId !== targetCourseId &&
          !(m.courseId === GLOBAL_MEMORY_COURSE_ID && m.kind === 'preference')
        ) {
          mergedMemoriesById.set(m.id, m);
        }
      }
      for (const m of memoriesRef.current) {
        mergedMemoriesById.set(m.id, m);
      }

      const nowIso = new Date().toISOString();
      const presetSettings: UserSettingRecord[] = promptPresetsRef.current.map((preset) => ({
        key: `${PROMPT_PRESET_KEY_PREFIX}${preset.id}`,
        scope: 'global',
        kind: AI_PROMPT_SETTING_KIND,
        updatedAt: nowIso,
        valueJson: JSON.stringify(preset),
      }));
      const macroSettings: UserSettingRecord[] = privacyCustomMacrosCache.map((macro) => ({
        key: `${CUSTOM_MACRO_KEY_PREFIX}${macro.id}`,
        scope: 'global',
        kind: CUSTOM_MACRO_SETTING_KIND,
        updatedAt: nowIso,
        valueJson: JSON.stringify(macro),
      }));

      return {
        // EGM E2: Strip ephemeral KV-cache replay payloads at export/sync provider boundary
        aiThreads: Array.from(mergedThreadsById.values()).map(stripEphemeralCachePayloadsFromThread),
        aiMemories: Array.from(mergedMemoriesById.values()),
        userSettings: [...presetSettings, ...macroSettings],
      };
    });
    return () => {
      registerAiSnapshotProvider(null);
    };
  }, []);

  const setPersistSessionThreads = useCallback((enabled: boolean) => {
    saveSessionPersistFlag(enabled);
    if (enabled && !isLocalFileOnlyActive()) {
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
      if (isLocalFileOnlyActive()) {
        const hydrated = getLastHydratedLocalSnapshot();
        if (hydrated && PRIVACY_THREADS_BY_COURSE.size === 0 && privacyMemoriesCache.length === 0) {
          applyHydratedSnapshotToWorkspace(hydrated);
        } else {
          const courseThreads = sortThreads(PRIVACY_THREADS_BY_COURSE.get(targetCourseId) ?? []);
          threadsRef.current = courseThreads;
          setThreads(courseThreads);
          setActiveThreadId((prev) =>
            prev && courseThreads.some((t) => t.id === prev) ? prev : courseThreads[0]?.id ?? null,
          );
          const courseMemories = privacyMemoriesCache
            .filter(
              (m) =>
                m.courseId === targetCourseId ||
                (m.courseId === GLOBAL_MEMORY_COURSE_ID && m.kind === 'preference'),
            )
            .sort((a, b) => {
              if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
              return b.updatedAt - a.updatedAt;
            });
          memoriesRef.current = courseMemories;
          setMemories(courseMemories);
          promptPresetsRef.current = privacyPromptPresetsCache;
          setPromptPresets(privacyPromptPresetsCache);
        }
        return;
      }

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
      promptPresetsRef.current = parsedPresets;
      setPromptPresets(parsedPresets);
    } finally {
      if (courseIdRef.current === targetCourseId) {
        setLoading(false);
      }
    }
  }, [courseId, isThreadPersistenceEnabled, applyHydratedSnapshotToWorkspace]);

  useEffect(() => {
    void reloadWorkspace();
  }, [reloadWorkspace]);

  // Keep memories & workspace synced when modified externally or after JSON backup / local mount hydration
  useEffect(() => {
    const onMemoryChanged = () => {
      if (isLocalFileOnlyActive()) return;
      void listAiMemories(courseIdRef.current).then((loaded) => {
        memoriesRef.current = loaded;
        setMemories(loaded);
      });
    };
    const onWorkspaceReload = () => {
      void reloadWorkspace();
    };
    const onLocalHydrate = (evt: Event) => {
      const detail = (evt as CustomEvent<ProgressSnapshot | undefined>).detail;
      if (detail) {
        applyHydratedSnapshotToWorkspace(detail);
      } else {
        void reloadWorkspace();
      }
    };
    window.addEventListener(AI_MEMORY_CHANGE_EVENT, onMemoryChanged);
    window.addEventListener(AI_WORKSPACE_RELOAD_EVENT, onWorkspaceReload);
    window.addEventListener(LOCAL_SNAPSHOT_HYDRATE_EVENT, onLocalHydrate);
    return () => {
      window.removeEventListener(AI_MEMORY_CHANGE_EVENT, onMemoryChanged);
      window.removeEventListener(AI_WORKSPACE_RELOAD_EVENT, onWorkspaceReload);
      window.removeEventListener(LOCAL_SNAPSHOT_HYDRATE_EVENT, onLocalHydrate);
    };
  }, [reloadWorkspace, applyHydratedSnapshotToWorkspace]);

  const persistThreadIfEnabled = useCallback(
    async (thread: AiThreadRecord): Promise<AiThreadRecord> => {
      const compacted = prunePreBoundaryCachePayloads(compactAiThreadReasoning(thread));
      if (isLocalFileOnlyActive()) {
        const current = PRIVACY_THREADS_BY_COURSE.get(compacted.courseId) ?? [];
        const exists = current.some((t) => t.id === compacted.id);
        const merged = exists
          ? current.map((t) => (t.id === compacted.id ? compacted : t))
          : [compacted, ...current];
        const next = sortThreads(compactAiThreadCachePayloads(merged));
        PRIVACY_THREADS_BY_COURSE.set(compacted.courseId, next);
        return next.find((t) => t.id === compacted.id) ?? compacted;
      }
      if (isThreadPersistenceEnabled) {
        const saved = await upsertAiThread(compacted);
        // Course-level 5-thread / 72h LRU cleanup for older persisted threads (EGM E2)
        const peers = threadsRef.current.filter((t) => t.courseId === saved.courseId);
        const mergedPeers = peers.some((t) => t.id === saved.id)
          ? peers.map((t) => (t.id === saved.id ? saved : t))
          : [saved, ...peers];
        const lruCompacted = compactAiThreadCachePayloads(mergedPeers);
        for (const candidate of lruCompacted) {
          if (candidate.id === saved.id) continue;
          const prev = peers.find((p) => p.id === candidate.id);
          if (
            prev &&
            (prev.frozenSystemPrompt !== candidate.frozenSystemPrompt ||
              prev.messages.some(
                (pm, idx) =>
                  pm.frozenModelPayload !== candidate.messages[idx]?.frozenModelPayload ||
                  pm.frozenToolExchange !== candidate.messages[idx]?.frozenToolExchange,
              ))
          ) {
            void upsertAiThread(candidate).catch(() => undefined);
          }
        }
        return saved;
      }
      const current = SESSION_MEMORY_THREADS.get(compacted.courseId) ?? [];
      const exists = current.some((t) => t.id === compacted.id);
      const merged = exists
        ? current.map((t) => (t.id === compacted.id ? compacted : t))
        : [compacted, ...current];
      const next = sortThreads(compactAiThreadCachePayloads(merged));
      SESSION_MEMORY_THREADS.set(compacted.courseId, next);
      return next.find((t) => t.id === compacted.id) ?? compacted;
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
      const pinnedConceptIds = Array.from(
        new Set(
          (options?.pinnedConceptIds ?? [])
            .filter((cid): cid is string => typeof cid === 'string' && cid.trim().length > 0)
            .map((cid) => cid.trim()),
        ),
      );
      const record: AiThreadRecord = {
        id,
        courseId,
        title: options?.title?.trim() || '新对话',
        anchorConceptId: options?.anchorConceptId,
        anchorExamId: options?.anchorExamId,
        anchorQuestionId: options?.anchorQuestionId,
        ...(pinnedConceptIds.length > 0 ? { pinnedConceptIds } : {}),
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
      void syncToBoundFile();
      return saved;
    },
    [courseId, persistThreadIfEnabled],
  );

  const forkOrCreateThread = useCallback(
    async (options?: ForkOrCreateThreadOptions): Promise<AiThreadRecord> => {
      const source = options?.fromThreadId
        ? threadsRef.current.find((t) => t.id === options.fromThreadId)
        : undefined;
      if (!source) {
        return createThread(options);
      }

      const now = Date.now();
      const id = `thr-${courseId}-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const mergedPinned = Array.from(
        new Set([
          ...(source.pinnedConceptIds ?? []),
          ...(options?.pinnedConceptIds ?? []),
        ].filter((cid) => cid.trim().length > 0)),
      );
      const copiedMessages =
        options?.copyMessages === false
          ? []
          : source.messages.map((m, idx) => ({
              ...m,
              ...(m.quotedExcerpts
                ? { quotedExcerpts: m.quotedExcerpts.map((q) => ({ ...q })) }
                : {}),
              ...(m.selectionAnchors
                ? { selectionAnchors: m.selectionAnchors.map((a) => ({ ...a })) }
                : {}),
              ...(m.deliveredConceptIdsInPayload
                ? { deliveredConceptIdsInPayload: [...m.deliveredConceptIdsInPayload] }
                : {}),
              ...(m.frozenToolExchange
                ? {
                    frozenToolExchange: m.frozenToolExchange.map((r) => ({
                      assistantContent: r.assistantContent,
                      toolCalls: r.toolCalls.map((tc) => ({
                        id: tc.id,
                        type: 'function' as const,
                        function: { ...tc.function },
                      })),
                      toolResults: r.toolResults.map((tr) => ({ ...tr })),
                    })),
                  }
                : {}),
              ...(m.cacheDiagnosis ? { cacheDiagnosis: { ...m.cacheDiagnosis } } : {}),
              id: `${m.id}-fork-${idx}`,
            }));
      const record: AiThreadRecord = {
        id,
        courseId,
        title: options?.title?.trim() || `${source.title} (分支)`.slice(0, 80),
        anchorConceptId: options?.anchorConceptId ?? source.anchorConceptId,
        anchorExamId: options?.anchorExamId ?? source.anchorExamId,
        anchorQuestionId: options?.anchorQuestionId ?? source.anchorQuestionId,
        ...(mergedPinned.length > 0 ? { pinnedConceptIds: mergedPinned } : {}),
        promptModeId: options?.promptModeId ?? source.promptModeId ?? DEFAULT_PROMPT_MODE_ID,
        pinned: Boolean(options?.pinned),
        ...(source.disableImageGen ? { disableImageGen: true } : {}),
        ...(options?.copyMessages !== false && source.frozenSystemPrompt
          ? { frozenSystemPrompt: source.frozenSystemPrompt }
          : {}),
        ...(options?.copyMessages !== false && source.frozenSystemPromptMeta
          ? { frozenSystemPromptMeta: { ...source.frozenSystemPromptMeta } }
          : {}),
        messages: copiedMessages,
        messageCount: copiedMessages.length,
        createdAt: now,
        updatedAt: now,
      };
      const saved = await persistThreadIfEnabled(record);
      const next = sortThreads([saved, ...threadsRef.current.filter((t) => t.id !== saved.id)]);
      threadsRef.current = next;
      setThreads(next);
      setActiveThreadId(saved.id);
      void syncToBoundFile();
      return saved;
    },
    [courseId, createThread, persistThreadIfEnabled],
  );

  // BUG-15 FIX: Per-thread serial mutation queue prevents concurrent updateThread calls
  // from overwriting each other while awaiting IndexedDB persistence.
  const threadMutationQueueRef = useRef<Map<string, Promise<unknown>>>(new Map());

  const updateThread = useCallback(
    async (
      threadId: string,
      updater: (prev: AiThreadRecord) => AiThreadRecord,
    ): Promise<AiThreadRecord | null> => {
      const prevTask = threadMutationQueueRef.current.get(threadId) ?? Promise.resolve();
      const run = prevTask
        .catch(() => undefined)
        .then(async (): Promise<AiThreadRecord | null> => {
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
          void syncToBoundFile();
          return saved;
        });

      threadMutationQueueRef.current.set(threadId, run);
      try {
        return await run;
      } finally {
        if (threadMutationQueueRef.current.get(threadId) === run) {
          threadMutationQueueRef.current.delete(threadId);
        }
      }
    },
    [persistThreadIfEnabled],
  );

  const replaceThreadMessages = useCallback(
    async (
      threadId: string,
      messages: AiMessageRecord[],
    ): Promise<AiThreadRecord | null> => {
      const cloned = messages.map((m) => ({
        ...m,
        ...(m.quotedExcerpts
          ? { quotedExcerpts: m.quotedExcerpts.map((q) => ({ ...q })) }
          : {}),
      }));
      return updateThread(threadId, (prev) => ({
        ...prev,
        messages: cloned,
        messageCount: cloned.length,
        updatedAt: Date.now(),
      }));
    },
    [updateThread],
  );

  const setThreadPinnedConcepts = useCallback(
    async (threadId: string, conceptIds: string[]) => {
      const cleaned = Array.from(
        new Set(
          conceptIds
            .filter((cid): cid is string => typeof cid === 'string' && cid.trim().length > 0)
            .map((cid) => cid.trim()),
        ),
      );
      await updateThread(threadId, (prev) => {
        const next: AiThreadRecord = {
          ...prev,
          updatedAt: Date.now(),
        };
        if (cleaned.length > 0) {
          next.pinnedConceptIds = cleaned;
        } else {
          delete next.pinnedConceptIds;
        }
        return next;
      });
    },
    [updateThread],
  );

  const addPinnedConceptToThread = useCallback(
    async (threadId: string, conceptId: string) => {
      const trimmed = conceptId.trim();
      if (!trimmed) return;
      const existing = threadsRef.current.find((t) => t.id === threadId);
      if (!existing) return;
      const nextIds = Array.from(new Set([...(existing.pinnedConceptIds ?? []), trimmed]));
      await setThreadPinnedConcepts(threadId, nextIds);
    },
    [setThreadPinnedConcepts],
  );

  const removePinnedConceptFromThread = useCallback(
    async (threadId: string, conceptId: string) => {
      const trimmed = conceptId.trim();
      if (!trimmed) return;
      const existing = threadsRef.current.find((t) => t.id === threadId);
      if (!existing) return;
      const nextIds = (existing.pinnedConceptIds ?? []).filter((cid) => cid !== trimmed);
      await setThreadPinnedConcepts(threadId, nextIds);
    },
    [setThreadPinnedConcepts],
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

  const setThreadDisableImageGen = useCallback(
    async (threadId: string, disabled: boolean) => {
      await updateThread(threadId, (prev) => ({
        ...prev,
        disableImageGen: disabled ? true : undefined,
        updatedAt: Date.now(),
      }));
    },
    [updateThread],
  );

  const deleteThreadAction = useCallback(
    async (threadId: string): Promise<AiThreadRecord | null> => {
      const currentList = threadsRef.current;
      const idx = currentList.findIndex((t) => t.id === threadId);
      const removed = idx >= 0 ? currentList[idx] : null;
      const next = currentList.filter((t) => t.id !== threadId);
      threadsRef.current = next;
      setThreads(next);
      // Select immediate neighbor (prefer next item at same index, fallback to previous)
      const neighbor =
        idx >= 0 ? (next[idx] ?? next[idx - 1] ?? null) : (next[0] ?? null);
      setActiveThreadId((prev) => (prev === threadId ? neighbor?.id ?? null : prev));

      if (isLocalFileOnlyActive()) {
        PRIVACY_THREADS_BY_COURSE.set(courseId, next);
      } else if (isThreadPersistenceEnabled) {
        await deleteAiThread(threadId);
      } else {
        SESSION_MEMORY_THREADS.set(courseId, next);
      }
      void syncToBoundFile();
      return removed;
    },
    [courseId, isThreadPersistenceEnabled],
  );

  const restoreThreadAction = useCallback(
    async (thread: AiThreadRecord) => {
      const next = [
        thread,
        ...threadsRef.current.filter((t) => t.id !== thread.id),
      ].sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
      threadsRef.current = next;
      setThreads(next);
      setActiveThreadId(thread.id);

      if (isLocalFileOnlyActive()) {
        PRIVACY_THREADS_BY_COURSE.set(courseId, next);
      } else if (isThreadPersistenceEnabled) {
        await upsertAiThread(compactAiThreadReasoning(thread));
      } else {
        SESSION_MEMORY_THREADS.set(courseId, next);
      }
      void syncToBoundFile();
    },
    [courseId, isThreadPersistenceEnabled],
  );

  const clearCourseThreads = useCallback(async () => {
    const toDelete = threadsRef.current.filter((t) => t.courseId === courseId);
    threadsRef.current = [];
    setThreads([]);
    setActiveThreadId(null);
    if (isLocalFileOnlyActive()) {
      PRIVACY_THREADS_BY_COURSE.set(courseId, []);
    } else if (isThreadPersistenceEnabled) {
      await Promise.all(toDelete.map((t) => deleteAiThread(t.id)));
    } else {
      SESSION_MEMORY_THREADS.set(courseId, []);
    }
    void syncToBoundFile();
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

      const resolvedOrigin = input.origin ?? existing?.origin;
      const resolvedSourceQuote = input.sourceQuote ?? existing?.sourceQuote;
      const resolvedPreferenceSlot = input.preferenceSlot ?? existing?.preferenceSlot;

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
        ...(resolvedOrigin ? { origin: resolvedOrigin } : {}),
        ...(resolvedSourceQuote ? { sourceQuote: resolvedSourceQuote } : {}),
        ...(resolvedPreferenceSlot ? { preferenceSlot: resolvedPreferenceSlot } : {}),
        pinned: input.pinned ?? existing?.pinned ?? false,
        enabled: input.enabled ?? existing?.enabled ?? true,
        useCount: existing?.useCount ?? 0,
        lastUsedAt: existing?.lastUsedAt,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      const saved = isLocalFileOnlyActive() ? record : await upsertAiMemory(record);
      const next = [
        saved,
        ...memoriesRef.current.filter((m) => m.id !== saved.id),
      ].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
      memoriesRef.current = next;
      if (isLocalFileOnlyActive()) {
        privacyMemoriesCache = [
          saved,
          ...privacyMemoriesCache.filter((m) => m.id !== saved.id),
        ];
      }
      setMemories(next);
      dispatchMemoryChanged();
      void syncToBoundFile();
      return saved;
    },
    [courseId],
  );

  const toggleMemoryEnabled = useCallback(async (memoryId: string) => {
    const existing = memoriesRef.current.find((m) => m.id === memoryId);
    if (!existing) return;
    const updated: AiMemoryRecord = {
      ...existing,
      enabled: !existing.enabled,
      updatedAt: Date.now(),
    };
    const saved = isLocalFileOnlyActive() ? updated : await upsertAiMemory(updated);
    const next = memoriesRef.current.map((m) => (m.id === saved.id ? saved : m));
    memoriesRef.current = next;
    if (isLocalFileOnlyActive()) {
      privacyMemoriesCache = privacyMemoriesCache.map((m) => (m.id === saved.id ? saved : m));
    }
    setMemories(next);
    dispatchMemoryChanged();
    void syncToBoundFile();
  }, []);

  const toggleMemoryPinned = useCallback(async (memoryId: string) => {
    const existing = memoriesRef.current.find((m) => m.id === memoryId);
    if (!existing) return;
    const updated: AiMemoryRecord = {
      ...existing,
      pinned: !existing.pinned,
      updatedAt: Date.now(),
    };
    const saved = isLocalFileOnlyActive() ? updated : await upsertAiMemory(updated);
    const next = memoriesRef.current
      .map((m) => (m.id === saved.id ? saved : m))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
    memoriesRef.current = next;
    if (isLocalFileOnlyActive()) {
      privacyMemoriesCache = privacyMemoriesCache.map((m) => (m.id === saved.id ? saved : m));
    }
    setMemories(next);
    dispatchMemoryChanged();
    void syncToBoundFile();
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
    if (isLocalFileOnlyActive()) {
      const byId = new Map(updatedList.map((m) => [m.id, m]));
      privacyMemoriesCache = privacyMemoriesCache.map((m) => byId.get(m.id) ?? m);
    } else {
      await Promise.all(updatedList.map((m) => upsertAiMemory(m).catch(() => undefined)));
    }
    void syncToBoundFile();
  }, []);

  const deleteMemoryAction = useCallback(async (memoryId: string) => {
    const next = memoriesRef.current.filter((m) => m.id !== memoryId);
    memoriesRef.current = next;
    setMemories(next);
    if (isLocalFileOnlyActive()) {
      privacyMemoriesCache = privacyMemoriesCache.filter((m) => m.id !== memoryId);
    } else {
      await deleteAiMemory(memoryId);
    }
    dispatchMemoryChanged();
    void syncToBoundFile();
  }, []);

  const savePromptPreset = useCallback(async (rawPreset: AiPromptMode): Promise<AiPromptMode> => {
    const normalized = normalizeCustomPromptPreset({ ...rawPreset, isBuiltIn: false });
    if (!normalized) {
      throw new Error('Invalid custom prompt preset');
    }
    if (!isLocalFileOnlyActive()) {
      await upsertUserSetting({
        key: `${PROMPT_PRESET_KEY_PREFIX}${normalized.id}`,
        scope: 'global',
        kind: AI_PROMPT_SETTING_KIND,
        updatedAt: new Date().toISOString(),
        valueJson: JSON.stringify(normalized),
      });
    }
    setPromptPresets((prev) => {
      const next = [normalized, ...prev.filter((p) => p.id !== normalized.id)];
      promptPresetsRef.current = next;
      privacyPromptPresetsCache = next;
      return next;
    });
    void syncToBoundFile();
    return normalized;
  }, []);

  const deletePromptPreset = useCallback(async (presetId: string) => {
    setPromptPresets((prev) => {
      const next = prev.filter((p) => p.id !== presetId);
      promptPresetsRef.current = next;
      privacyPromptPresetsCache = next;
      return next;
    });
    if (!isLocalFileOnlyActive()) {
      await deleteUserSetting(`${PROMPT_PRESET_KEY_PREFIX}${presetId}`);
    }
    void syncToBoundFile();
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
    forkOrCreateThread,
    updateThread,
    replaceThreadMessages,
    setThreadPinnedConcepts,
    addPinnedConceptToThread,
    removePinnedConceptFromThread,
    renameThread,
    togglePinThread,
    setThreadDisableImageGen,
    deleteThread: deleteThreadAction,
    restoreThread: restoreThreadAction,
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
