import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Bookmark,
  BookmarkPlus,
  Brain,
  Check,
  ChevronDown,
  Copy,
  Edit3,
  FilePlus2,
  FileQuestion,
  History,
  Info,
  Layers,
  Loader2,
  Pin,
  PinOff,
  Plus,
  Quote,
  RotateCcw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  AI_CONFIG_CHANGE_EVENT,
  DEFAULT_CORS_PROXY_URL,
  PROVIDER_LABEL,
  getActiveAiProfile,
  isProfileReady,
  loadAiConfig,
  saveAiConfig,
  type AiConfigState,
} from '@/engine/ai-config';
import {
  AiClientError,
  redactSecrets,
  streamAiChat,
} from '@/engine/ai-client';
import {
  AI_MEMORY_KIND_LABELS,
  buildMemoryDistillPrompt,
  parseDistilledMemoryDrafts,
  type AiMemoryDraft,
} from '@/engine/ai-memory';
import {
  BUILT_IN_PROMPT_MODES,
  DEFAULT_PROMPT_MODE_ID,
  getPromptModeById,
  interpolatePromptTemplate,
  type AiPromptMode,
} from '@/engine/ai-prompts';
import {
  buildAiRagContext,
  type AiRagResult,
  type CitedConcept,
} from '@/engine/ai-rag';
import { buildHistoryWindow, useAiWorkspace } from '@/engine/ai-store';
import {
  GLOBAL_MEMORY_COURSE_ID,
  compactAiThreadReasoning,
  upsertAiThread,
  type AiMemoryKind,
  type AiMemoryRecord,
  type AiMessageRecord,
  type AiThreadRecord,
} from '@/engine/db';
import { useStudy, type AiContextSeed } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AiMarkdown } from './AiMarkdown';
import { AiMemoryDrawer } from './AiMemoryDrawer';
import { AiPromptManagerDialog } from './AiPromptManagerDialog';
import { AiSettingsDialog } from './AiSettingsDialog';
import { cn } from '@/lib/utils';

interface QuickChip {
  label: string;
  prompt: string;
  promptModeId: string;
}

const DEFAULT_QUICK_CHIPS: QuickChip[] = [
  {
    label: '通俗解释',
    prompt: '请结合课程笔记，用通俗直观的语言解释这部分内容的核心原理，并保留关键英文术语。',
    promptModeId: 'feynman_intuition',
  },
  {
    label: '分步推导',
    prompt: '请围绕这部分知识点举一个清晰具体的例子，逐步演示推导过程与前提条件。',
    promptModeId: 'step_derivation',
  },
  {
    label: '易错辨析',
    prompt: '请总结这部分内容最容易混淆的概念对比、边界条件与考试常见失分陷阱。',
    promptModeId: 'exam_trap',
  },
  {
    label: '速记自测',
    prompt: '请帮我压缩成考前速记清单，并出 1–2 道有区分度的自测题（解析放最后）。',
    promptModeId: 'cram_quiz',
  },
];

const ERROR_DRILL_QUICK_CHIPS: QuickChip[] = [
  {
    label: '生成变式补题',
    prompt: '请基于这些错题暴露的薄弱考点，帮我生成 2 道高质量变式补强题，先把解析放在最后。',
    promptModeId: 'drill_from_errors',
  },
  {
    label: '剖析易错根因',
    prompt: '请对比分析这些错题背后的共同易混概念与设错陷阱，总结一条判别口诀。',
    promptModeId: 'exam_trap',
  },
];

interface TurnInspectorDetail {
  promptModeLabel: string;
  contextDepth: string;
  usedChars: number;
  totalBudget: number;
  citedCount: number;
  pinnedMemoryCount: number;
  dynamicMemoryCount: number;
  memoryTitles: string[];
  comparisonsCount: number;
  examplesCount: number;
  skippedDeliveredCount: number;
  channelAHits: number;
  channelBHits: number;
  telemetrySnippets: string[];
}

interface ActiveStreamSession {
  threadId: string;
  courseId: string;
  threadSnapshot: AiThreadRecord;
  assistantMessageId: string;
  controller: AbortController;
  apiKey: string;
  content: string;
  reasoning: string;
  citedConcepts: CitedConcept[];
  injectedMemoryIds: string[];
  promptModeId: string;
  diagnosticsSummary: string;
  inspectorDetail: TurnInspectorDetail;
  createdAt: number;
  finalized: boolean;
}

interface StreamingViewState {
  threadId: string;
  message: AiMessageRecord;
}

interface InlineMemoryDraftState {
  messageId: string;
  kind: AiMemoryKind;
  isGlobal: boolean;
  title: string;
  content: string;
  conceptIds: string[];
  pinned: boolean;
}

function formatRelativeTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}小时前`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function deriveThreadTitleFromPrompt(prompt: string, fallbackLabel?: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (fallbackLabel && fallbackLabel.trim() && clean.length > 26) {
    return `${fallbackLabel.trim().slice(0, 18)} · ${clean.slice(0, 12)}`;
  }
  return (clean || fallbackLabel || '新对话').slice(0, 28);
}

function buildInspectorDetail(
  rag: AiRagResult,
  promptMode: AiPromptMode,
  memories: readonly AiMemoryRecord[],
): TurnInspectorDetail {
  const comparisonsCount = (rag.turnContextBlock.match(/#### 易混对比矩阵：/g) ?? []).length;
  const examplesCount = (rag.turnContextBlock.match(/#### 例题\/演算：/g) ?? []).length;
  const telemetryMatches = Array.from(
    rag.turnContextBlock.matchAll(/- 学习状态：([^\n]+)/g),
  ).map((m) => m[1].trim());
  const telemetrySnippets = Array.from(new Set(telemetryMatches)).slice(0, 4);

  const memById = new Map(memories.map((m) => [m.id, m]));
  const memoryTitles = rag.injectedMemoryIds
    .map((id) => memById.get(id)?.title)
    .filter((t): t is string => Boolean(t));

  return {
    promptModeLabel: promptMode.label,
    contextDepth: rag.diagnostics.contextDepth,
    usedChars: rag.diagnostics.usedChars,
    totalBudget: rag.diagnostics.totalBudget,
    citedCount: rag.citedConcepts.length,
    pinnedMemoryCount: rag.diagnostics.pinnedMemoryCount,
    dynamicMemoryCount: rag.diagnostics.dynamicMemoryCount,
    memoryTitles,
    comparisonsCount,
    examplesCount,
    skippedDeliveredCount: rag.diagnostics.skippedDeliveredCount,
    channelAHits: rag.diagnostics.channelAHits,
    channelBHits: rag.diagnostics.channelBHits,
    telemetrySnippets,
  };
}

function buildPersistedDiagnosticsSummary(detail: TurnInspectorDetail): string {
  const totalMem = detail.pinnedMemoryCount + detail.dynamicMemoryCount;
  const parts: string[] = [
    `模式:${detail.promptModeLabel}`,
    `预算:${detail.usedChars}/${detail.totalBudget}字(${detail.contextDepth})`,
    `笔记:${detail.citedCount}条`,
    `记忆:${totalMem}条(置顶${detail.pinnedMemoryCount}/动态${detail.dynamicMemoryCount})`,
  ];
  if (detail.comparisonsCount > 0 || detail.examplesCount > 0) {
    parts.push(`对比:${detail.comparisonsCount} · 例题:${detail.examplesCount}`);
  }
  if (detail.skippedDeliveredCount > 0) {
    parts.push(`增量省略已缓存:${detail.skippedDeliveredCount}条`);
  }
  if (detail.telemetrySnippets.length > 0) {
    parts.push(`学情:${detail.telemetrySnippets[0]}`);
  }
  return parts.join(' | ');
}

function extractTakeawayForMemory(
  assistantContent: string,
  prevUserContent?: string,
  fallbackConceptTitle?: string,
): { title: string; content: string } {
  const plainLines = assistantContent
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^[-|]+$/.test(l));

  const titleCandidate =
    fallbackConceptTitle ||
    prevUserContent?.replace(/\s+/g, ' ').trim() ||
    plainLines[0] ||
    '学习要点记忆';

  const bodyCandidate = plainLines.join('\n').replace(/\n{2,}/g, '\n').trim();
  return {
    title: titleCandidate.slice(0, 48),
    content: bodyCandidate.slice(0, 280),
  };
}

function defaultMemoryKindForPromptMode(promptModeId?: string): AiMemoryKind {
  if (promptModeId === 'exam_trap' || promptModeId === 'drill_from_errors') {
    return 'misconception';
  }
  if (promptModeId === 'feynman_intuition') {
    return 'mnemonic';
  }
  return 'exam_focus';
}

function formatReplyForConceptNote(content: string): string {
  const trimmed = content.trim();
  if (trimmed.length <= 1200) return trimmed;
  return `${trimmed.slice(0, 1180).trimEnd()}\n…（完整内容见 AI 历史对话）`;
}

export function AiTutorPanel() {
  const {
    activeCourse,
    searchEngine,
    languageMode,
    getConceptNote,
    setConceptNote,
    getConceptStatus,
    getConceptFlag,
    getExamDraft,
    examAttempts,
    wrongItems,
    fsrsCards,
    aiContextSeed,
    clearAiContextSeed,
    openConceptDrawer,
    drawerOpen,
    showToast,
  } = useStudy();

  const courseId = activeCourse.meta.id;
  const [config, setConfig] = useState<AiConfigState>(() => loadAiConfig());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryDrawerOpen, setMemoryDrawerOpen] = useState(false);
  const [promptManagerOpen, setPromptManagerOpen] = useState(false);
  const [threadPopoverOpen, setThreadPopoverOpen] = useState(false);
  const [threadSearch, setThreadSearch] = useState('');
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [activePromptModeId, setActivePromptModeId] = useState<string>(DEFAULT_PROMPT_MODE_ID);
  const [input, setInput] = useState('');
  const [streamingView, setStreamingView] = useState<StreamingViewState | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [appendedNoteId, setAppendedNoteId] = useState<string | null>(null);
  const [inlineMemoryDraft, setInlineMemoryDraft] = useState<InlineMemoryDraftState | null>(null);
  const [savingInlineMemory, setSavingInlineMemory] = useState(false);

  const [isDistilling, setIsDistilling] = useState(false);
  const [pendingDistillDrafts, setPendingDistillDrafts] = useState<AiMemoryDraft[]>([]);

  const workspace = useAiWorkspace(courseId, config.storageMode);

  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const threadPopoverRef = useRef<HTMLDivElement>(null);
  const userScrolledUpRef = useRef(false);
  const lastHandledNonceRef = useRef<number | null>(null);
  const activeStreamRef = useRef<ActiveStreamSession | null>(null);
  const inspectorDetailMapRef = useRef<Map<string, TurnInspectorDetail>>(new Map());
  const courseIdRef = useRef<string>(courseId);
  courseIdRef.current = courseId;
  const isPersistenceEnabledRef = useRef<boolean>(workspace.isThreadPersistenceEnabled);
  isPersistenceEnabledRef.current = workspace.isThreadPersistenceEnabled;
  const updateThreadRef = useRef(workspace.updateThread);
  updateThreadRef.current = workspace.updateThread;

  const isStreaming = streamingView !== null;

  const activeProfile = useMemo(() => getActiveAiProfile(config), [config]);
  const profileReady = useMemo(() => isProfileReady(activeProfile), [activeProfile]);

  const activePromptMode = useMemo(
    () => getPromptModeById(activePromptModeId, workspace.promptPresets),
    [activePromptModeId, workspace.promptPresets],
  );

  const unresolvedWrongConceptIds = useMemo(() => {
    const set = new Set<string>();
    for (const w of wrongItems) {
      if (w.resolved) continue;
      for (const cid of w.conceptIds) set.add(cid);
    }
    return set;
  }, [wrongItems]);

  const activeMemoriesCount = useMemo(
    () => workspace.memories.filter((m) => m.enabled).length,
    [workspace.memories],
  );

  const activeParamPills = useMemo(() => {
    const pills: Array<{ key: string; label: string; tone?: 'primary' | 'muted' }> = [];
    if (activeProfile.maxTokens === -1) {
      pills.push({ key: 'max-tokens', label: '不限 Token', tone: 'primary' });
    }
    if (activeProfile.thinkingMode === 'disabled') {
      pills.push({ key: 'thinking', label: '思考关', tone: 'muted' });
    } else if (activeProfile.thinkingMode === 'enabled') {
      pills.push({
        key: 'thinking',
        label:
          activeProfile.thinkingBudget != null
            ? `思考 ${activeProfile.thinkingBudget}`
            : '思考开',
        tone: 'primary',
      });
    } else if (activeProfile.thinkingBudget != null) {
      pills.push({
        key: 'thinking',
        label: `思考 ${activeProfile.thinkingBudget}`,
        tone: 'primary',
      });
    }
    if (activeProfile.provider === 'openai-compatible' && activeProfile.reasoningEffort) {
      pills.push({
        key: 'effort',
        label: `effort: ${activeProfile.reasoningEffort}`,
        tone: 'primary',
      });
    }
    return pills;
  }, [activeProfile]);

  // Idempotent single-write finalizer for active streaming session (completion / abort / error / switch / close)
  const finalizeStreamSession = useCallback(
    async (
      session: ActiveStreamSession,
      options?: { error?: string; aborted?: boolean },
    ) => {
      if (session.finalized) return;
      session.finalized = true;

      const rawContent = session.content;
      const rawReasoning = session.reasoning;
      const safeError = options?.error
        ? redactSecrets(options.error, session.apiKey)
        : undefined;

      let finalContent = redactSecrets(rawContent, session.apiKey);
      if (!finalContent.trim() && !safeError) {
        finalContent = options?.aborted
          ? '（已停止生成）'
          : rawReasoning.trim()
            ? '（仅返回思考过程，未生成最终回答）'
            : '（未收到模型文本回复）';
      }

      const finalReasoning = rawReasoning.trim()
        ? redactSecrets(rawReasoning, session.apiKey)
        : undefined;

      const assistantRecord: AiMessageRecord = {
        id: session.assistantMessageId,
        role: 'assistant',
        content: finalContent,
        reasoning: finalReasoning,
        citedConcepts: session.citedConcepts,
        injectedMemoryIds: session.injectedMemoryIds,
        promptModeId: session.promptModeId,
        diagnosticsSummary: session.diagnosticsSummary,
        error: safeError,
        createdAt: session.createdAt,
      };

      inspectorDetailMapRef.current.set(session.assistantMessageId, session.inspectorDetail);

      if (activeStreamRef.current === session) {
        activeStreamRef.current = null;
        setStreamingView(null);
      }

      const updated = await updateThreadRef.current(session.threadId, (prev) => {
        if (prev.messages.some((m) => m.id === assistantRecord.id)) return prev;
        return {
          ...prev,
          messages: [...prev.messages, assistantRecord],
          updatedAt: Date.now(),
        };
      });

      // Fallback direct persistence if user already switched course before stream finalized
      if (!updated && isPersistenceEnabledRef.current) {
        const alreadyHas = session.threadSnapshot.messages.some(
          (m) => m.id === assistantRecord.id,
        );
        if (!alreadyHas) {
          const fallbackThread: AiThreadRecord = {
            ...session.threadSnapshot,
            messages: [...session.threadSnapshot.messages, assistantRecord],
            messageCount: session.threadSnapshot.messages.length + 1,
            updatedAt: Date.now(),
          };
          await upsertAiThread(compactAiThreadReasoning(fallbackThread)).catch(() => undefined);
        }
      }
    },
    [],
  );

  const abortAndPersistActiveStream = useCallback(() => {
    const session = activeStreamRef.current;
    if (!session) return;
    session.controller.abort();
    void finalizeStreamSession(session, { aborted: true });
  }, [finalizeStreamSession]);

  // Reload AI config when updated externally
  useEffect(() => {
    const syncConfig = () => setConfig(loadAiConfig());
    window.addEventListener(AI_CONFIG_CHANGE_EVENT, syncConfig);
    window.addEventListener('storage', syncConfig);
    return () => {
      window.removeEventListener(AI_CONFIG_CHANGE_EVENT, syncConfig);
      window.removeEventListener('storage', syncConfig);
    };
  }, []);

  // Abort & persist partial content cleanly when switching course
  useEffect(() => {
    setInput('');
    setThreadPopoverOpen(false);
    setRenamingThreadId(null);
    setInlineMemoryDraft(null);
    setPendingDistillDrafts([]);
    userScrolledUpRef.current = false;
    lastHandledNonceRef.current = null;

    return () => {
      abortAndPersistActiveStream();
    };
  }, [courseId, abortAndPersistActiveStream]);

  // Abort & persist partial content if user closes the right drawer mid-stream
  useEffect(() => {
    if (!drawerOpen && activeStreamRef.current) {
      abortAndPersistActiveStream();
    }
  }, [drawerOpen, abortAndPersistActiveStream]);

  // Sync active prompt mode when switching threads
  useEffect(() => {
    if (workspace.activeThread?.promptModeId) {
      setActivePromptModeId(workspace.activeThread.promptModeId);
    }
  }, [workspace.activeThreadId]);

  // Close thread popover on outside click or Escape
  useEffect(() => {
    if (!threadPopoverOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (threadPopoverRef.current?.contains(e.target as Node)) return;
      setThreadPopoverOpen(false);
      setRenamingThreadId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setThreadPopoverOpen(false);
        setRenamingThreadId(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [threadPopoverOpen]);

  // Combine persisted messages + current streaming assistant reply (if belonging to active thread)
  const displayedMessages = useMemo<
    Array<AiMessageRecord & { streaming?: boolean }>
  >(() => {
    const persisted = workspace.activeThread?.messages ?? [];
    if (
      streamingView &&
      workspace.activeThreadId &&
      streamingView.threadId === workspace.activeThreadId &&
      !persisted.some((m) => m.id === streamingView.message.id)
    ) {
      return [...persisted, { ...streamingView.message, streaming: true }];
    }
    return persisted;
  }, [workspace.activeThread, workspace.activeThreadId, streamingView]);

  // Auto-scroll conversation list when messages update unless user scrolled up
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || userScrolledUpRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [displayedMessages]);

  const handleSaveConfig = useCallback(
    (next: AiConfigState) => {
      const saved = saveAiConfig(next);
      setConfig(saved);
      showToast(
        saved.storageMode === 'session'
          ? 'AI 配置已保存（仅当前会话有效，关闭标签页自动清除）'
          : 'AI 配置已保存在本机浏览器（导出进度时自动剔除）',
      );
    },
    [showToast],
  );

  const toggleNoteRag = () => {
    const saved = saveAiConfig({ ...config, enableNoteRag: !config.enableNoteRag });
    setConfig(saved);
  };

  const handleSelectPromptMode = useCallback(
    (nextModeId: string) => {
      setActivePromptModeId(nextModeId);
      if (workspace.activeThreadId) {
        void workspace.updateThread(workspace.activeThreadId, (prev) => ({
          ...prev,
          promptModeId: nextModeId,
          updatedAt: Date.now(),
        }));
      }
    },
    [workspace],
  );

  const handleSwitchThread = useCallback(
    (threadId: string) => {
      if (threadId !== workspace.activeThreadId) {
        abortAndPersistActiveStream();
        setInlineMemoryDraft(null);
        userScrolledUpRef.current = false;
        workspace.selectThread(threadId);
      }
      setThreadPopoverOpen(false);
      setRenamingThreadId(null);
    },
    [workspace, abortAndPersistActiveStream],
  );

  const handleNewThread = useCallback(async () => {
    abortAndPersistActiveStream();
    setInlineMemoryDraft(null);
    userScrolledUpRef.current = false;
    await workspace.createThread({
      title: '新对话',
      promptModeId: activePromptModeId,
      anchorConceptId: aiContextSeed?.conceptId,
      anchorExamId: aiContextSeed?.examId,
      anchorQuestionId: aiContextSeed?.questionId,
    });
    setThreadPopoverOpen(false);
    setRenamingThreadId(null);
    composerRef.current?.focus();
  }, [workspace, activePromptModeId, aiContextSeed, abortAndPersistActiveStream]);

  const handleClearCourseThreads = useCallback(async () => {
    abortAndPersistActiveStream();
    setInlineMemoryDraft(null);
    await workspace.clearCourseThreads();
    setThreadPopoverOpen(false);
    showToast('已清空当前课程所有对话');
  }, [workspace, abortAndPersistActiveStream, showToast]);

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      showToast('复制失败，请手动选中复制');
    }
  };

  const handleAppendToConceptNote = async (
    messageId: string,
    conceptId: string,
    replyContent: string,
  ) => {
    const rec = activeCourse.concepts[conceptId];
    if (!rec) return;
    const existing = getConceptNote(conceptId).trim();
    const snippet = formatReplyForConceptNote(replyContent);
    const header = '[AI 助教摘录]';
    const nextNote = existing ? `${existing}\n\n---\n${header}\n${snippet}` : `${header}\n${snippet}`;
    await setConceptNote(conceptId, nextNote);
    setAppendedNoteId(messageId);
    window.setTimeout(() => setAppendedNoteId((prev) => (prev === messageId ? null : prev)), 1800);
    showToast(`已追加至「${rec.concept.titleZh}」个人批注`);
  };

  const openInlineSaveMemory = (msg: AiMessageRecord, msgIdx: number) => {
    let prevUserText: string | undefined;
    for (let i = msgIdx - 1; i >= 0; i--) {
      if (displayedMessages[i]?.role === 'user') {
        prevUserText = displayedMessages[i].content;
        break;
      }
    }
    const linkedIds = new Set<string>();
    if (aiContextSeed?.conceptId && activeCourse.concepts[aiContextSeed.conceptId]) {
      // Prioritize the explicitly focused concept so tangential RAG citations do not block auto-cooling
      linkedIds.add(aiContextSeed.conceptId);
    } else if (aiContextSeed?.conceptIds && aiContextSeed.conceptIds.length > 0) {
      for (const cid of aiContextSeed.conceptIds) {
        if (activeCourse.concepts[cid]) linkedIds.add(cid);
      }
    } else {
      for (const c of (msg.citedConcepts ?? []).slice(0, 2)) {
        if (activeCourse.concepts[c.conceptId]) linkedIds.add(c.conceptId);
      }
    }
    const conceptIds = Array.from(linkedIds).slice(0, 6);
    const primaryTitle = conceptIds[0]
      ? activeCourse.concepts[conceptIds[0]]?.concept.titleZh
      : undefined;
    const extracted = extractTakeawayForMemory(msg.content, prevUserText, primaryTitle);
    const defaultKind = defaultMemoryKindForPromptMode(msg.promptModeId ?? activePromptModeId);

    setInlineMemoryDraft({
      messageId: msg.id,
      kind: defaultKind,
      isGlobal: false,
      title: extracted.title,
      content: extracted.content,
      conceptIds,
      pinned: false,
    });
  };

  const handleSubmitInlineMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineMemoryDraft) return;
    const title = inlineMemoryDraft.title.trim().slice(0, 48);
    const content = inlineMemoryDraft.content.trim().slice(0, 280);
    if (!title || !content) return;

    setSavingInlineMemory(true);
    try {
      await workspace.saveMemory({
        courseId:
          inlineMemoryDraft.kind === 'preference' && inlineMemoryDraft.isGlobal
            ? GLOBAL_MEMORY_COURSE_ID
            : courseId,
        kind: inlineMemoryDraft.kind,
        title,
        content,
        conceptIds: inlineMemoryDraft.isGlobal ? [] : inlineMemoryDraft.conceptIds,
        sourceThreadId: workspace.activeThreadId ?? undefined,
        pinned: inlineMemoryDraft.pinned,
        enabled: true,
      });
      setInlineMemoryDraft(null);
      showToast('已存入个人记忆库');
    } finally {
      setSavingInlineMemory(false);
    }
  };

  const sendQuestion = useCallback(
    async (
      rawText: string,
      options?: {
        overrideSeed?: AiContextSeed | null;
        overrideModeId?: string;
        targetThread?: AiThreadRecord;
      },
    ) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;

      const currentConfig = loadAiConfig();
      const currentProfile = getActiveAiProfile(currentConfig);
      if (!isProfileReady(currentProfile)) {
        setInput(trimmed);
        setSettingsOpen(true);
        showToast('请先配置可用的 AI API Key 或本地 Ollama');
        return;
      }

      // Cleanly abort & persist any previous in-flight stream before launching a new one
      if (activeStreamRef.current) {
        activeStreamRef.current.controller.abort();
        await finalizeStreamSession(activeStreamRef.current, { aborted: true });
      }

      const effectiveSeed =
        options?.overrideSeed !== undefined ? options.overrideSeed : aiContextSeed;
      const effectiveModeId =
        options?.overrideModeId ?? effectiveSeed?.promptModeId ?? activePromptModeId;
      const promptMode = getPromptModeById(effectiveModeId, workspace.promptPresets);

      const contextLabel =
        effectiveSeed?.sourceLabel ||
        (effectiveSeed?.wrongItemIds && effectiveSeed.wrongItemIds.length > 0
          ? `错题补题 (${effectiveSeed.wrongItemIds.length} 道)`
          : undefined) ||
        (effectiveSeed?.conceptIds && effectiveSeed.conceptIds.length > 1
          ? `专题知识点 (${effectiveSeed.conceptIds.length} 项)`
          : undefined) ||
        (effectiveSeed?.conceptId
          ? activeCourse.concepts[effectiveSeed.conceptId]?.concept.titleZh
          : undefined) ||
        (effectiveSeed?.selectedText ? '划词片段' : undefined);

      // Ensure target thread exists
      let targetThread: AiThreadRecord | null =
        options?.targetThread ?? workspace.activeThread;
      if (!targetThread) {
        targetThread = await workspace.createThread({
          title: deriveThreadTitleFromPrompt(trimmed, contextLabel),
          promptModeId: effectiveModeId,
          anchorConceptId: effectiveSeed?.conceptId,
          anchorExamId: effectiveSeed?.examId,
          anchorQuestionId: effectiveSeed?.questionId,
        });
      }

      // Build history window & delivered concept ledger BEFORE appending the new user turn
      const historyWindow = buildHistoryWindow(
        targetThread.messages,
        currentConfig.contextDepth,
      );

      const activeMemoriesForRag = currentConfig.enablePersonalMemory
        ? workspace.memories
        : [];

      const rag = buildAiRagContext({
        course: activeCourse,
        searchEngine,
        userQuery: trimmed,
        seed: effectiveSeed,
        enableNoteRag: currentConfig.enableNoteRag,
        getConceptNote,
        getExamDraft,
        examAttempts,
        systemAddon: currentProfile.systemAddon,
        promptModeId: effectiveModeId,
        customPromptPresets: workspace.promptPresets,
        contextDepth: currentConfig.contextDepth,
        languageMode,
        enablePersonalMemory: currentConfig.enablePersonalMemory,
        memories: activeMemoriesForRag,
        deliveredConceptIds: historyWindow.deliveredConceptIds,
        getConceptStatus,
        getConceptFlag,
        wrongItems,
        fsrsCards,
      });

      const inspectorDetail = buildInspectorDetail(rag, promptMode, workspace.memories);
      const diagnosticsSummary = buildPersistedDiagnosticsSummary(inspectorDetail);

      // Store clean visible question (redacted) in thread history; NEVER store raw <turn_context> XML
      const safeVisibleUserContent = redactSecrets(trimmed, currentProfile.apiKey);
      const now = Date.now();
      const userMsgId = `u-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const assistantMsgId = `a-${now}-${Math.random().toString(36).slice(2, 6)}`;

      const userRecord: AiMessageRecord = {
        id: userMsgId,
        role: 'user',
        content: safeVisibleUserContent,
        contextLabel,
        promptModeId: effectiveModeId,
        createdAt: now,
      };

      const shouldAutoRename =
        targetThread.messages.length === 0 &&
        (!targetThread.title || targetThread.title === '新对话');

      const threadAfterUser =
        (await workspace.updateThread(targetThread.id, (prev) => ({
          ...prev,
          title: shouldAutoRename
            ? deriveThreadTitleFromPrompt(safeVisibleUserContent, contextLabel)
            : prev.title,
          promptModeId: effectiveModeId,
          messages: [...prev.messages, userRecord],
          updatedAt: Date.now(),
        }))) ?? {
          ...targetThread,
          messages: [...targetThread.messages, userRecord],
          messageCount: targetThread.messages.length + 1,
          updatedAt: Date.now(),
        };

      userScrolledUpRef.current = false;
      setInput('');
      setInlineMemoryDraft(null);

      const controller = new AbortController();
      const session: ActiveStreamSession = {
        threadId: targetThread.id,
        courseId: activeCourse.meta.id,
        threadSnapshot: threadAfterUser,
        assistantMessageId: assistantMsgId,
        controller,
        apiKey: currentProfile.apiKey,
        content: '',
        reasoning: '',
        citedConcepts: rag.citedConcepts,
        injectedMemoryIds: rag.injectedMemoryIds,
        promptModeId: effectiveModeId,
        diagnosticsSummary,
        inspectorDetail,
        createdAt: Date.now(),
        finalized: false,
      };
      activeStreamRef.current = session;
      inspectorDetailMapRef.current.set(assistantMsgId, inspectorDetail);

      setStreamingView({
        threadId: targetThread.id,
        message: {
          id: assistantMsgId,
          role: 'assistant',
          content: '',
          reasoning: '',
          citedConcepts: rag.citedConcepts,
          injectedMemoryIds: rag.injectedMemoryIds,
          promptModeId: effectiveModeId,
          diagnosticsSummary,
          createdAt: session.createdAt,
        },
      });

      // KV Prefix Cache Safe: systemPrompt stays thread-stable; dynamic turnContextBlock goes on current user message
      const llmUserMessage = rag.turnContextBlock
        ? `${rag.turnContextBlock}\n\n${trimmed}`
        : trimmed;

      try {
        const result = await streamAiChat({
          profile: currentProfile,
          useCorsProxy: currentConfig.useCorsProxy,
          corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
          systemPrompt: rag.systemPrompt,
          messages: [
            ...historyWindow.historyMessages,
            { role: 'user', content: llmUserMessage },
          ],
          signal: controller.signal,
          onToken: (delta) => {
            if (session.finalized) return;
            session.content += delta;
            setStreamingView((prev) =>
              prev && prev.message.id === assistantMsgId
                ? {
                    ...prev,
                    message: { ...prev.message, content: session.content },
                  }
                : prev,
            );
          },
          onReasoningToken: (delta) => {
            if (session.finalized) return;
            session.reasoning += delta;
            setStreamingView((prev) =>
              prev && prev.message.id === assistantMsgId
                ? {
                    ...prev,
                    message: { ...prev.message, reasoning: session.reasoning },
                  }
                : prev,
            );
          },
        });

        if (result.content) session.content = result.content;
        if (result.reasoning) session.reasoning = result.reasoning;

        await finalizeStreamSession(session, { aborted: controller.signal.aborted });

        if (!controller.signal.aborted && rag.injectedMemoryIds.length > 0) {
          void workspace.markMemoriesUsed(rag.injectedMemoryIds);
        }
      } catch (err) {
        const isUserAbort =
          controller.signal.aborted || (err instanceof AiClientError && err.isAbort);
        const errMsg = err instanceof Error ? err.message : String(err);
        await finalizeStreamSession(
          session,
          isUserAbort ? { aborted: true } : { error: errMsg },
        );
      }
    },
    [
      activeCourse,
      searchEngine,
      languageMode,
      aiContextSeed,
      activePromptModeId,
      workspace,
      getConceptNote,
      getExamDraft,
      examAttempts,
      getConceptStatus,
      getConceptFlag,
      wrongItems,
      fsrsCards,
      showToast,
      finalizeStreamSession,
    ],
  );

  // Explicit user-triggered memory distillation from current thread -> opens Memory Drawer review mode
  const handleDistillMemory = async () => {
    const thread = workspace.activeThread;
    if (!thread || thread.messages.length < 2 || isStreaming || isDistilling) return;

    const currentConfig = loadAiConfig();
    const currentProfile = getActiveAiProfile(currentConfig);
    if (!isProfileReady(currentProfile)) {
      setSettingsOpen(true);
      showToast('请先配置可用的 AI API Key 或本地 Ollama');
      return;
    }

    setIsDistilling(true);
    try {
      const { systemPrompt, userPrompt } = buildMemoryDistillPrompt(thread, activeCourse);
      const res = await streamAiChat({
        profile: {
          ...currentProfile,
          temperature: 0.2,
          thinkingMode: 'disabled',
          thinkingBudget: null,
        },
        useCorsProxy: currentConfig.useCorsProxy,
        corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
        systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        timeoutMs: 45000,
        onToken: () => {},
      });

      const validConceptIds = new Set(Object.keys(activeCourse.concepts));
      const drafts = parseDistilledMemoryDrafts(res.content, courseId, {
        sourceThreadId: thread.id,
        validConceptIds,
      });

      if (drafts.length === 0) {
        showToast('本段对话暂无可提炼的长期记忆，也可点击单条回复下的「存为记忆」手动保存');
        return;
      }

      setPendingDistillDrafts(drafts);
      setMemoryDrawerOpen(true);
    } catch (err) {
      const msg = redactSecrets(
        err instanceof Error ? err.message : String(err),
        currentProfile.apiKey,
      );
      showToast(`记忆提炼失败：${msg.slice(0, 90)}`);
    } finally {
      setIsDistilling(false);
    }
  };

  // React to SelectionAskBar / QuestionCard / KnowledgeCard / Lightroom / ErrorNotebook seeds
  useEffect(() => {
    if (!aiContextSeed || workspace.loading) return;
    const nonce = aiContextSeed.nonce ?? -1;
    if (nonce !== -1 && lastHandledNonceRef.current === nonce) return;
    if (nonce !== -1) lastHandledNonceRef.current = nonce;

    const seedModeId = aiContextSeed.promptModeId;
    if (seedModeId) {
      setActivePromptModeId(seedModeId);
    }

    const isMultiItemDrill = Boolean(
      (aiContextSeed.wrongItemIds && aiContextSeed.wrongItemIds.length > 0) ||
        (aiContextSeed.conceptIds && aiContextSeed.conceptIds.length > 1),
    );

    const resolveInitialPromptText = (): string => {
      if (aiContextSeed.promptPreset && aiContextSeed.promptPreset.trim()) {
        return aiContextSeed.promptPreset.trim();
      }
      if (seedModeId) {
        const mode = getPromptModeById(seedModeId, workspace.promptPresets);
        if (mode.starterPrompt) {
          const conceptTitle = aiContextSeed.conceptId
            ? activeCourse.concepts[aiContextSeed.conceptId]?.concept.titleZh ?? ''
            : '';
          return interpolatePromptTemplate(mode.starterPrompt, {
            selection: aiContextSeed.selectedText ?? '',
            concept: conceptTitle,
          }).trim();
        }
      }
      return '';
    };

    const runSeed = async () => {
      let dedicatedThread: AiThreadRecord | undefined;
      if (
        isMultiItemDrill &&
        workspace.activeThread &&
        workspace.activeThread.messages.length > 0
      ) {
        abortAndPersistActiveStream();
        const title =
          aiContextSeed.sourceLabel ||
          (aiContextSeed.wrongItemIds?.length
            ? `错题变式补题 (${aiContextSeed.wrongItemIds.length}道)`
            : `专题复习 (${aiContextSeed.conceptIds?.length ?? 0}项)`);
        dedicatedThread = await workspace.createThread({
          title: title.slice(0, 40),
          promptModeId: seedModeId ?? activePromptModeId,
          anchorConceptId: aiContextSeed.conceptId,
          anchorExamId: aiContextSeed.examId,
          anchorQuestionId: aiContextSeed.questionId,
        });
      }

      const initialPrompt = resolveInitialPromptText();
      if (aiContextSeed.autoSubmit && initialPrompt) {
        const currentProfile = getActiveAiProfile(loadAiConfig());
        if (isProfileReady(currentProfile)) {
          await sendQuestion(initialPrompt, {
            overrideSeed: aiContextSeed,
            overrideModeId: seedModeId,
            targetThread: dedicatedThread,
          });
        } else {
          setInput(initialPrompt);
        }
      } else if (initialPrompt) {
        setInput(initialPrompt);
        composerRef.current?.focus();
      }
    };

    void runSeed();
  }, [
    aiContextSeed,
    workspace.loading,
    workspace.activeThread,
    workspace.promptPresets,
    workspace.createThread,
    activeCourse.concepts,
    activePromptModeId,
    abortAndPersistActiveStream,
    sendQuestion,
  ]);

  const seedConceptRec = aiContextSeed?.conceptId
    ? activeCourse.concepts[aiContextSeed.conceptId]
    : undefined;

  const isWrongDrillSeed = Boolean(
    aiContextSeed?.wrongItemIds && aiContextSeed.wrongItemIds.length > 0,
  );
  const isMultiConceptSeed = Boolean(
    aiContextSeed?.conceptIds && aiContextSeed.conceptIds.length > 1,
  );
  const activeQuickChips = isWrongDrillSeed ? ERROR_DRILL_QUICK_CHIPS : DEFAULT_QUICK_CHIPS;

  const filteredThreads = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    if (!q) return workspace.threads;
    return workspace.threads.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.messages.some((m) => m.content.toLowerCase().includes(q)),
    );
  }, [workspace.threads, threadSearch]);

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming && input.trim()) {
        void sendQuestion(input);
      }
    }
  };

  const handleRetryLast = (failedIdx: number) => {
    for (let i = failedIdx - 1; i >= 0; i--) {
      if (displayedMessages[i]?.role === 'user') {
        void sendQuestion(displayedMessages[i].content);
        return;
      }
    }
  };

  const handleFillPresetTemplate = () => {
    if (!activePromptMode.starterPrompt) return;
    const conceptTitle =
      seedConceptRec?.concept.titleZh ||
      (aiContextSeed?.conceptIds?.[0]
        ? activeCourse.concepts[aiContextSeed.conceptIds[0]]?.concept.titleZh ?? ''
        : '');
    const filled = interpolatePromptTemplate(activePromptMode.starterPrompt, {
      selection: aiContextSeed?.selectedText ?? '',
      concept: conceptTitle,
    }).trim();
    if (filled) {
      setInput(filled);
      composerRef.current?.focus();
    }
  };

  const canDistill =
    Boolean(workspace.activeThread) &&
    (workspace.activeThread?.messages.length ?? 0) >= 2 &&
    !isStreaming &&
    !isDistilling &&
    profileReady;

  return (
    <div
      data-testid="ai-tutor-panel"
      className="flex h-full min-h-0 min-w-0 flex-col overflow-x-hidden bg-surface text-foreground"
    >
      {/* Single Compact Wrapping Top Status Bar (360-480px layout safe) */}
      <div
        ref={threadPopoverRef}
        className="relative shrink-0 border-b border-border bg-surface-subtle/55 px-3 py-1.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          {/* Provider / Model + Param Pills */}
          <div className="flex min-w-0 flex-wrap items-center gap-1">
            <span
              aria-hidden="true"
              className={cn(
                'h-2 w-2 shrink-0 rounded-full',
                profileReady ? 'bg-sem-ok' : 'bg-sem-warn',
              )}
            />
            <span
              data-testid="ai-active-profile-badge"
              className="truncate max-w-[11.5rem] text-[11px] font-medium text-foreground"
              title={`${activeProfile.name} (${PROVIDER_LABEL[activeProfile.provider]} · ${activeProfile.model})`}
            >
              {PROVIDER_LABEL[activeProfile.provider]} ·{' '}
              <span className="font-mono text-[10.5px] text-muted-foreground">
                {activeProfile.model}
              </span>
            </span>
            {activeParamPills.length > 0 && (
              <div
                data-testid="ai-status-param-pills"
                className="flex flex-wrap items-center gap-1"
              >
                {activeParamPills.map((pill) => (
                  <span
                    key={pill.key}
                    data-testid={`ai-status-pill-${pill.key}`}
                    className={cn(
                      'inline-flex items-center rounded border px-1 py-0.5 font-mono text-[9.5px] leading-none whitespace-nowrap',
                      pill.tone === 'primary'
                        ? 'border-primary/30 bg-primary-soft/65 text-primary'
                        : 'border-border bg-surface text-muted-foreground',
                    )}
                  >
                    {pill.label}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Compact Utility Controls */}
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1">
            {/* Thread Switcher Popover Trigger */}
            <button
              type="button"
              data-testid="ai-thread-switcher-btn"
              aria-expanded={threadPopoverOpen}
              onClick={() => setThreadPopoverOpen((v) => !v)}
              title={
                workspace.activeThread
                  ? `当前对话：${workspace.activeThread.title}`
                  : '切换或新建历史对话'
              }
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                threadPopoverOpen
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border bg-surface text-foreground hover:border-primary/40 hover:text-primary',
              )}
            >
              <History className="h-3 w-3 shrink-0" />
              <span>历史对话 ({workspace.threads.length})</span>
              <ChevronDown className="h-2.5 w-2.5 shrink-0 opacity-70" />
            </button>

            {/* Personal Memory Bank Button */}
            <button
              type="button"
              data-testid="ai-open-memory-drawer"
              onClick={() => setMemoryDrawerOpen(true)}
              title={
                config.enablePersonalMemory
                  ? `打开个人记忆库（当前 ${activeMemoriesCount} 条启用）`
                  : '个人记忆自动注入已关闭（仍可管理记忆库）'
              }
              className={cn(
                'relative inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                pendingDistillDrafts.length > 0
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border bg-surface text-foreground hover:border-primary/40 hover:text-primary',
              )}
            >
              <Bookmark className="h-3 w-3 shrink-0" />
              <span>记忆库 ({workspace.memories.length})</span>
              {pendingDistillDrafts.length > 0 && (
                <span className="h-1.5 w-1.5 rounded-full bg-sem-core" aria-hidden="true" />
              )}
            </button>

            {/* Note RAG Toggle */}
            <button
              type="button"
              data-testid="ai-rag-toggle"
              aria-pressed={config.enableNoteRag}
              onClick={toggleNoteRag}
              title={
                config.enableNoteRag
                  ? '已开启课程笔记 RAG：自动检索最相关知识点与术语表喂给 AI'
                  : '已关闭课程笔记 RAG：仅发送当前语境与对话历史'
              }
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                config.enableNoteRag
                  ? 'border-primary/35 bg-primary-soft text-primary'
                  : 'border-border bg-surface text-muted-foreground hover:text-foreground',
              )}
            >
              <BookOpen className="h-3 w-3 shrink-0" />
              笔记 RAG
            </button>

            {/* API Settings */}
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="ai-open-settings"
              onClick={() => setSettingsOpen(true)}
              className="h-6 px-1.5 text-[11px]"
            >
              <Settings className="h-3 w-3 shrink-0" />
              API 配置
            </Button>
          </div>
        </div>

        {/* Full-Panel-Bound Thread Switcher Popover (never clips in 360px width) */}
        {threadPopoverOpen && (
          <div
            data-testid="ai-thread-switcher-popover"
            className="absolute left-2.5 right-2.5 top-full z-30 mt-1.5 ml-auto max-w-[22rem] rounded-xl border border-border-strong bg-surface p-2.5 shadow-xl space-y-2"
          >
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  data-testid="ai-thread-search-input"
                  value={threadSearch}
                  onChange={(e) => setThreadSearch(e.target.value)}
                  placeholder="搜索本课对话..."
                  className="h-7 w-full rounded-md border border-border bg-surface-subtle/50 pl-7 pr-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <Button
                type="button"
                size="xs"
                data-testid="ai-new-thread-btn"
                onClick={() => void handleNewThread()}
                className="h-7 shrink-0 px-2 text-[11px]"
              >
                <Plus className="h-3 w-3" />
                新对话
              </Button>
            </div>

            <div className="max-h-60 overflow-y-auto sk-scroll-pane space-y-1">
              {filteredThreads.length === 0 ? (
                <div className="py-5 text-center text-[11px] text-muted-foreground">
                  {workspace.threads.length === 0
                    ? '本课程暂无历史对话'
                    : '未找到匹配的对话'}
                </div>
              ) : (
                filteredThreads.map((t) => {
                  const isActive = t.id === workspace.activeThreadId;
                  const isRenaming = renamingThreadId === t.id;
                  return (
                    <div
                      key={t.id}
                      data-testid={`ai-thread-item-${t.id}`}
                      className={cn(
                        'group flex items-center gap-1 rounded-lg border px-2 py-1.5 transition-colors',
                        isActive
                          ? 'border-primary/40 bg-primary-soft/45'
                          : 'border-transparent hover:border-border hover:bg-surface-subtle/60',
                      )}
                    >
                      {isRenaming ? (
                        <form
                          className="flex flex-1 min-w-0 items-center gap-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (renameDraft.trim()) {
                              void workspace.renameThread(t.id, renameDraft.trim());
                            }
                            setRenamingThreadId(null);
                          }}
                        >
                          <input
                            type="text"
                            autoFocus
                            maxLength={80}
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.stopPropagation();
                                setRenamingThreadId(null);
                              }
                            }}
                            className="h-6 flex-1 min-w-0 rounded border border-primary bg-surface px-1.5 text-[11.5px] text-foreground focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label="保存对话名称"
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-primary text-primary-foreground cursor-pointer"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSwitchThread(t.id)}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-1">
                              {t.pinned && (
                                <Pin className="h-2.5 w-2.5 shrink-0 text-primary" />
                              )}
                              <span
                                className={cn(
                                  'truncate text-xs',
                                  isActive
                                    ? 'font-semibold text-primary'
                                    : 'font-medium text-foreground',
                                )}
                              >
                                {t.title}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground tabular-nums">
                              <span>{t.messages.length} 条消息</span>
                              <span>·</span>
                              <span>{formatRelativeTime(t.updatedAt)}</span>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => void workspace.togglePinThread(t.id)}
                              title={t.pinned ? '取消置顶' : '置顶对话'}
                              aria-label={t.pinned ? '取消置顶' : '置顶对话'}
                              className={cn(
                                'inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-primary cursor-pointer',
                                t.pinned && 'text-primary',
                              )}
                            >
                              {t.pinned ? (
                                <PinOff className="h-3 w-3" />
                              ) : (
                                <Pin className="h-3 w-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingThreadId(t.id);
                                setRenameDraft(t.title);
                              }}
                              title="重命名对话"
                              aria-label="重命名对话"
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (activeStreamRef.current?.threadId === t.id) {
                                  abortAndPersistActiveStream();
                                }
                                void workspace.deleteThread(t.id);
                              }}
                              title="删除对话"
                              aria-label="删除对话"
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {workspace.threads.length > 0 && (
              <div className="flex items-center justify-between border-t border-border/70 pt-1.5 text-[10.5px] text-muted-foreground">
                <span>
                  {workspace.isThreadPersistenceEnabled
                    ? '已自动保存到本机'
                    : '仅当前会话内存'}
                </span>
                <button
                  type="button"
                  data-testid="ai-clear-chat"
                  onClick={() => void handleClearCourseThreads()}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-sem-core-soft/50 hover:text-sem-core cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  清空本课
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Slim 1-Line Session-Mode Privacy Banner */}
      {config.storageMode === 'session' && (
        <div
          data-testid="ai-session-privacy-banner"
          className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-sem-warn/30 bg-sem-warn-soft/35 px-3 py-1 text-[11px] text-foreground/90"
        >
          <span className="inline-flex min-w-0 items-center gap-1 text-muted-foreground">
            <ShieldCheck className="h-3 w-3 shrink-0 text-sem-warn" />
            <span className="truncate">
              当前为公用机「仅本会话」模式，对话默认不写入本机存储
            </span>
          </span>
          <label className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              data-testid="ai-session-persist-checkbox"
              checked={workspace.persistSessionThreads}
              onChange={(e) => workspace.setPersistSessionThreads(e.target.checked)}
              className="h-3 w-3 accent-primary cursor-pointer"
            />
            <span>允许保存对话到本机</span>
          </label>
        </div>
      )}

      {/* Focused Context Card (selectedText / conceptId / questionId / conceptIds[] / wrongItemIds[]) */}
      {aiContextSeed && (
        <div
          data-testid="ai-focused-context"
          className="shrink-0 border-b border-border bg-primary-soft/25 px-3 py-2 space-y-1.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {aiContextSeed.selectedText ? (
                  <Badge variant="primary" className="text-[10.5px]">
                    <Quote className="h-2.5 w-2.5" />
                    划词语境
                  </Badge>
                ) : isWrongDrillSeed ? (
                  <Badge variant="core" className="text-[10.5px]">
                    <FileQuestion className="h-2.5 w-2.5" />
                    错题变式补题 ({aiContextSeed.wrongItemIds?.length})
                  </Badge>
                ) : isMultiConceptSeed ? (
                  <Badge variant="primary" className="text-[10.5px]">
                    <Layers className="h-2.5 w-2.5" />
                    筛选专题 ({aiContextSeed.conceptIds?.length} 项)
                  </Badge>
                ) : aiContextSeed.questionId ? (
                  <Badge variant="primary" className="text-[10.5px]">
                    <FileQuestion className="h-2.5 w-2.5" />
                    当前题目
                  </Badge>
                ) : (
                  <Badge variant="primary" className="text-[10.5px]">
                    <BookOpen className="h-2.5 w-2.5" />
                    锁定知识点
                  </Badge>
                )}
                <span className="truncate text-xs font-semibold text-foreground">
                  {aiContextSeed.sourceLabel ||
                    seedConceptRec?.concept.titleZh ||
                    aiContextSeed.questionId?.toUpperCase() ||
                    activeCourse.meta.title.zh}
                </span>
              </div>

              {aiContextSeed.selectedText && (
                <p className="line-clamp-2 rounded border-l-2 border-primary/50 bg-surface/80 px-2 py-1 text-[11.5px] leading-snug text-muted-foreground">
                  “{aiContextSeed.selectedText}”
                </p>
              )}

              {isMultiConceptSeed && aiContextSeed.conceptIds && (
                <div className="flex flex-wrap items-center gap-1">
                  {aiContextSeed.conceptIds.slice(0, 4).map((cid) => (
                    <span
                      key={cid}
                      className="rounded border border-primary/25 bg-surface/85 px-1.5 py-0.5 text-[10px] text-foreground/85 truncate max-w-[9rem]"
                    >
                      {activeCourse.concepts[cid]?.concept.titleZh ?? cid}
                    </span>
                  ))}
                  {aiContextSeed.conceptIds.length > 4 && (
                    <span className="text-[10px] text-muted-foreground">
                      +{aiContextSeed.conceptIds.length - 4} 项
                    </span>
                  )}
                </div>
              )}

              {isWrongDrillSeed && aiContextSeed.wrongItemIds && (
                <div className="flex flex-wrap items-center gap-1">
                  {aiContextSeed.wrongItemIds.slice(0, 5).map((wid) => {
                    const shortLabel = wid.split(':').slice(-1)[0]?.toUpperCase() || wid;
                    return (
                      <span
                        key={wid}
                        className="rounded border border-sem-core/25 bg-surface/85 px-1.5 py-0.5 font-mono text-[10px] text-sem-core"
                      >
                        {shortLabel}
                      </span>
                    );
                  })}
                  {aiContextSeed.wrongItemIds.length > 5 && (
                    <span className="text-[10px] text-muted-foreground">
                      +{aiContextSeed.wrongItemIds.length - 5} 道
                    </span>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={clearAiContextSeed}
              title="清除当前锁定语境"
              aria-label="清除当前锁定语境"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {activeQuickChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={isStreaming}
                onClick={() => {
                  setActivePromptModeId(chip.promptModeId);
                  void sendQuestion(chip.prompt, { overrideModeId: chip.promptModeId });
                }}
                className="rounded-full border border-primary/30 bg-surface px-2 py-0.5 text-[10.5px] font-medium text-primary hover:bg-primary-soft transition-colors disabled:opacity-50 cursor-pointer"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Scrollable Message Stream */}
      <div
        ref={scrollRef}
        data-testid="ai-message-list"
        onScroll={() => {
          const el = scrollRef.current;
          if (!el) return;
          const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          userScrolledUpRef.current = distFromBottom > 48;
        }}
        className="flex-1 min-h-0 overflow-y-auto sk-scroll-pane px-3 py-3 space-y-3"
      >
        {!profileReady && displayedMessages.length === 0 && (
          <div
            data-testid="ai-onboarding-card"
            className="rounded-xl border border-dashed border-primary/40 bg-primary-soft/20 p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Sparkles className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-foreground">
                  启用零后端课程 AI 助教
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  填入你自己的 API Key 或连接本地 Ollama，即可基于《{activeCourse.meta.title.zh}》全部讲义、术语表与个人学习记忆进行多会话答疑。
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {[
                'OpenAI',
                'DeepSeek',
                'OpenRouter',
                '硅基流动',
                '本地 Ollama',
                'Gemini',
                'Anthropic',
              ].map((name) => (
                <span
                  key={name}
                  className="rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground"
                >
                  {name}
                </span>
              ))}
            </div>

            <div className="flex items-start gap-1.5 rounded-lg border border-sem-ok/25 bg-sem-ok-soft/45 px-2.5 py-2 text-[11px] text-foreground/90">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-ok" />
              <span>
                隐私隔离保证：API Key 仅保存在本机浏览器存储中，绝不写入 IndexedDB，也不会随学习进度 JSON 导出。
              </span>
            </div>

            <Button
              type="button"
              size="sm"
              data-testid="ai-onboarding-config-btn"
              onClick={() => setSettingsOpen(true)}
              className="w-full"
            >
              <Settings className="h-3.5 w-3.5" />
              配置 AI API
            </Button>
          </div>
        )}

        {profileReady && displayedMessages.length === 0 && (
          <div className="rounded-xl border border-border bg-surface-subtle/45 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                <span>多会话课程 AI 助教</span>
              </div>
              <Badge variant="primary" className="text-[10px]">
                当前：{activePromptMode.label}
              </Badge>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              对话自动按课程归档保存；可在左侧<strong>划选段落或公式</strong>一键提问，或在下方切换 7 种教学模式与个人记忆库。
            </p>
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    setActivePromptModeId(chip.promptModeId);
                    void sendQuestion(chip.prompt, { overrideModeId: chip.promptModeId });
                  }}
                  className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-foreground/85 hover:border-primary/45 hover:text-primary transition-colors cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {displayedMessages.map((turn, idx) => {
          if (turn.role === 'user') {
            return (
              <div key={turn.id} className="flex justify-end">
                <div className="max-w-[90%] rounded-2xl rounded-tr-sm border border-primary/25 bg-primary-soft/65 px-3 py-2 text-[13px] leading-relaxed text-foreground">
                  {turn.contextLabel && (
                    <div className="mb-1 inline-flex items-center gap-1 rounded bg-surface/80 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                      <BookOpen className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate max-w-[180px]">{turn.contextLabel}</span>
                    </div>
                  )}
                  <p className="whitespace-pre-wrap break-words">{turn.content}</p>
                </div>
              </div>
            );
          }

          const inspectorDetail = inspectorDetailMapRef.current.get(turn.id);
          const injectedMemCount = turn.injectedMemoryIds?.length ?? 0;

          // Single-concept note append target: shown when a single concept is focused or single concept is cited
          const singleFocusedConceptId =
            aiContextSeed?.conceptId &&
            (!aiContextSeed.conceptIds || aiContextSeed.conceptIds.length <= 1) &&
            activeCourse.concepts[aiContextSeed.conceptId]
              ? aiContextSeed.conceptId
              : null;
          const singleCitedConceptId =
            turn.citedConcepts &&
            turn.citedConcepts.length === 1 &&
            activeCourse.concepts[turn.citedConcepts[0].conceptId]
              ? turn.citedConcepts[0].conceptId
              : null;
          const appendTargetConceptId = singleFocusedConceptId ?? singleCitedConceptId;
          const appendTargetTitle = appendTargetConceptId
            ? activeCourse.concepts[appendTargetConceptId]?.concept.titleZh
            : null;

          const isInlineMemoryOpen = inlineMemoryDraft?.messageId === turn.id;

          return (
            <div
              key={turn.id}
              data-testid="ai-assistant-message"
              className="rounded-xl border border-border bg-surface-subtle/35 p-3 space-y-2"
            >
              {/* Clickable Cited Course Notes Pills */}
              {turn.citedConcepts && turn.citedConcepts.length > 0 && (
                <div
                  data-testid="ai-citations-bar"
                  className="flex flex-wrap items-center gap-1 border-b border-border/60 pb-2"
                >
                  <span className="text-[10.5px] font-medium text-muted-foreground whitespace-nowrap">
                    参考笔记:
                  </span>
                  {turn.citedConcepts.map((c) => (
                    <button
                      key={c.conceptId}
                      type="button"
                      data-testid="ai-citation-pill"
                      data-concept-id={c.conceptId}
                      onClick={() => openConceptDrawer(c.conceptId)}
                      title={`点击在「原知识溯源」页签预览：${c.titleEn}`}
                      className="inline-flex max-w-[13rem] items-center gap-1 rounded-full border border-primary/30 bg-primary-soft/60 px-2 py-0.5 text-[10.5px] font-medium text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                    >
                      <BookOpen className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">{c.titleZh}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Compact Collapsible Context Inspector (检索详情) */}
              {(turn.diagnosticsSummary || inspectorDetail) && (
                <details
                  data-testid="ai-context-inspector"
                  className="rounded-lg border border-border/70 bg-surface/75 px-2.5 py-1 text-[11px]"
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-1.5 font-medium text-muted-foreground hover:text-foreground select-none">
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <Info className="h-3 w-3 shrink-0 text-primary/80" />
                      <span className="shrink-0">检索详情</span>
                      <span className="truncate font-normal text-[10.5px] text-muted-foreground/90">
                        · 记忆 {injectedMemCount} · 笔记 {turn.citedConcepts?.length ?? 0}
                        {inspectorDetail && inspectorDetail.skippedDeliveredCount > 0
                          ? ` · 缓存省略 ${inspectorDetail.skippedDeliveredCount}`
                          : ''}
                      </span>
                    </span>
                  </summary>
                  <div className="mt-1.5 space-y-1 border-t border-border/60 pt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                    {inspectorDetail ? (
                      <>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>
                            模式：<strong className="text-foreground">{inspectorDetail.promptModeLabel}</strong>
                          </span>
                          <span className="tabular-nums">
                            预算：{inspectorDetail.usedChars}/{inspectorDetail.totalBudget} 字（{inspectorDetail.contextDepth}）
                          </span>
                          <span className="tabular-nums">
                            双通道命中：词典 {inspectorDetail.channelAHits} / 检索 {inspectorDetail.channelBHits}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>
                            注入记忆：置顶 {inspectorDetail.pinnedMemoryCount} + 动态 {inspectorDetail.dynamicMemoryCount} 条
                          </span>
                          <span>
                            拉取材料：对比矩阵 {inspectorDetail.comparisonsCount} · 例题 {inspectorDetail.examplesCount}
                          </span>
                          <span>
                            窗口已缓存跳过：{inspectorDetail.skippedDeliveredCount} 个知识点
                          </span>
                        </div>
                        {inspectorDetail.memoryTitles.length > 0 && (
                          <div className="truncate">
                            记忆明细：{inspectorDetail.memoryTitles.join('、')}
                          </div>
                        )}
                        {inspectorDetail.telemetrySnippets.length > 0 && (
                          <div>
                            学情遥测：{inspectorDetail.telemetrySnippets.join('；')}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="break-words">{turn.diagnosticsSummary}</div>
                    )}
                  </div>
                </details>
              )}

              {/* Collapsible DeepSeek-style Reasoning Block */}
              {turn.reasoning && turn.reasoning.trim().length > 0 && (
                <details
                  open={turn.streaming && !turn.content}
                  className="rounded-lg border border-border/80 bg-surface px-2.5 py-1.5 text-xs"
                >
                  <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground select-none">
                    <Brain className="h-3.5 w-3.5 text-primary" />
                    <span>深度思考过程</span>
                  </summary>
                  <div className="mt-1.5 border-t border-border/60 pt-1.5 whitespace-pre-wrap text-[11.5px] leading-relaxed text-muted-foreground">
                    {turn.reasoning}
                  </div>
                </details>
              )}

              {/* Streamed Answer Markdown + KaTeX */}
              {turn.content ? (
                <AiMarkdown content={turn.content} />
              ) : turn.streaming ? (
                <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse text-primary" />
                  <span>AI 助教正在检索课程笔记并组织回答…</span>
                </div>
              ) : null}

              {/* Error Banner */}
              {turn.error && (
                <div className="rounded-lg border border-sem-core/35 bg-sem-core-soft/65 p-2.5 text-xs text-sem-core space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="leading-relaxed break-words">{turn.error}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => handleRetryLast(idx)}
                      className="h-6 bg-surface text-[11px]"
                    >
                      <RotateCcw className="h-3 w-3" />
                      重试
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => setSettingsOpen(true)}
                      className="h-6 bg-surface text-[11px]"
                    >
                      <Settings className="h-3 w-3" />
                      检查 API 配置
                    </Button>
                  </div>
                </div>
              )}

              {/* Completed Reply Action Bar */}
              {!turn.streaming && turn.content && (
                <div className="flex flex-wrap items-center justify-end gap-1 border-t border-border/50 pt-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyMessage(turn.id, turn.content)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer',
                      copiedId === turn.id
                        ? 'text-sem-ok font-medium'
                        : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                    )}
                  >
                    {copiedId === turn.id ? (
                      <>
                        <Check className="h-3 w-3" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        复制
                      </>
                    )}
                  </button>

                  {appendTargetConceptId && (
                    <button
                      type="button"
                      data-testid="ai-append-concept-note-btn"
                      onClick={() =>
                        void handleAppendToConceptNote(
                          turn.id,
                          appendTargetConceptId,
                          turn.content,
                        )
                      }
                      title={`将本条解答追加到「${appendTargetTitle}」的个人批注`}
                      className={cn(
                        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer',
                        appendedNoteId === turn.id
                          ? 'text-sem-ok font-medium'
                          : 'text-muted-foreground hover:bg-surface hover:text-primary',
                      )}
                    >
                      {appendedNoteId === turn.id ? (
                        <>
                          <Check className="h-3 w-3" />
                          已追加批注
                        </>
                      ) : (
                        <>
                          <FilePlus2 className="h-3 w-3" />
                          追加到知识点批注
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="ai-save-as-memory-btn"
                    onClick={() =>
                      isInlineMemoryOpen
                        ? setInlineMemoryDraft(null)
                        : openInlineSaveMemory(turn, idx)
                    }
                    className={cn(
                      'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer',
                      isInlineMemoryOpen
                        ? 'bg-primary-soft text-primary font-medium'
                        : 'text-muted-foreground hover:bg-surface hover:text-primary',
                    )}
                  >
                    <BookmarkPlus className="h-3 w-3" />
                    存为记忆
                  </button>
                </div>
              )}

              {/* Compact Inline Save-to-Memory Mini-Form */}
              {isInlineMemoryOpen && inlineMemoryDraft && (
                <form
                  data-testid="ai-inline-save-memory-form"
                  onSubmit={(e) => void handleSubmitInlineMemory(e)}
                  className="mt-1.5 rounded-lg border border-primary/35 bg-surface p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-semibold text-primary">
                      保存为个人学习记忆
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label="记忆类型"
                        value={inlineMemoryDraft.kind}
                        onChange={(e) => {
                          const nextKind = e.target.value as AiMemoryKind;
                          setInlineMemoryDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  kind: nextKind,
                                  isGlobal:
                                    nextKind === 'preference' ? prev.isGlobal : false,
                                }
                              : prev,
                          );
                        }}
                        className="h-6 rounded border border-border bg-surface-subtle px-1.5 text-[11px] text-foreground focus:border-primary focus:outline-none"
                      >
                        {(
                          ['preference', 'misconception', 'mnemonic', 'exam_focus'] as AiMemoryKind[]
                        ).map((k) => (
                          <option key={k} value={k}>
                            {AI_MEMORY_KIND_LABELS[k]}
                          </option>
                        ))}
                      </select>
                      {inlineMemoryDraft.kind === 'preference' && (
                        <label className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={inlineMemoryDraft.isGlobal}
                            onChange={(e) =>
                              setInlineMemoryDraft((prev) =>
                                prev ? { ...prev, isGlobal: e.target.checked } : prev,
                              )
                            }
                            className="h-3 w-3 accent-primary cursor-pointer"
                          />
                          跨课全局
                        </label>
                      )}
                    </div>
                  </div>

                  <input
                    type="text"
                    required
                    maxLength={48}
                    value={inlineMemoryDraft.title}
                    onChange={(e) =>
                      setInlineMemoryDraft((prev) =>
                        prev ? { ...prev, title: e.target.value.slice(0, 48) } : prev,
                      )
                    }
                    placeholder="记忆标题（≤ 48 字）"
                    className="h-7 w-full rounded border border-border bg-surface-subtle/40 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                  />

                  <textarea
                    rows={2}
                    required
                    maxLength={280}
                    value={inlineMemoryDraft.content}
                    onChange={(e) =>
                      setInlineMemoryDraft((prev) =>
                        prev ? { ...prev, content: e.target.value.slice(0, 280) } : prev,
                      )
                    }
                    placeholder="提炼 1–2 句要点（≤ 280 字）"
                    className="w-full resize-y rounded border border-border bg-surface-subtle/40 px-2 py-1 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
                  />

                  {!inlineMemoryDraft.isGlobal && inlineMemoryDraft.conceptIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      {inlineMemoryDraft.conceptIds.map((cid) => (
                        <span
                          key={cid}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-1.5 py-0.5 text-[10px] text-muted-foreground"
                        >
                          <span className="truncate max-w-[9rem]">
                            {activeCourse.concepts[cid]?.concept.titleZh ?? cid}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setInlineMemoryDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      conceptIds: prev.conceptIds.filter((id) => id !== cid),
                                    }
                                  : prev,
                              )
                            }
                            aria-label={`移除关联 ${cid}`}
                            className="hover:text-sem-core cursor-pointer"
                          >
                            <X className="h-2.5 w-2.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1 text-[11px] text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={inlineMemoryDraft.pinned}
                        onChange={(e) =>
                          setInlineMemoryDraft((prev) =>
                            prev ? { ...prev, pinned: e.target.checked } : prev,
                          )
                        }
                        className="h-3 w-3 accent-primary cursor-pointer"
                      />
                      置顶常驻
                    </label>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => setInlineMemoryDraft(null)}
                        className="h-6 px-2 text-[11px]"
                      >
                        取消
                      </Button>
                      <Button
                        type="submit"
                        size="xs"
                        disabled={savingInlineMemory}
                        className="h-6 px-2.5 text-[11px]"
                      >
                        <Check className="h-3 w-3" />
                        保存记忆
                      </Button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          );
        })}
      </div>

      {/* Integrated Compact Multiline Composer */}
      <div className="shrink-0 border-t border-border bg-surface p-2.5">
        <div className="rounded-xl border border-border bg-background p-2 focus-within:border-primary transition-colors">
          <textarea
            ref={composerRef}
            data-testid="ai-composer-input"
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleComposerKeyDown}
            placeholder={
              profileReady
                ? `以「${activePromptMode.label}」模式提问（Enter 发送，Shift+Enter 换行）...`
                : '请先点击上方「API 配置」填入密钥或本地 Ollama...'
            }
            className="w-full resize-none bg-transparent px-1 py-0.5 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
          />

          {/* Compact Integrated Composer Footer */}
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              {/* Prompt Mode Selector */}
              <select
                aria-label="选择教学模式"
                data-testid="ai-prompt-mode-select"
                value={activePromptMode.id}
                onChange={(e) => handleSelectPromptMode(e.target.value)}
                title={activePromptMode.description}
                className="h-7 max-w-[8.75rem] rounded-md border border-border bg-surface px-1.5 text-[11px] font-medium text-foreground focus:border-primary focus:outline-none cursor-pointer"
              >
                <optgroup label="内置教学模式">
                  {BUILT_IN_PROMPT_MODES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </optgroup>
                {workspace.promptPresets.length > 0 && (
                  <optgroup label="我的自定义预设">
                    {workspace.promptPresets.map((p) => (
                      <option key={p.id} value={p.id}>
                        ★ {p.label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>

              <button
                type="button"
                data-testid="ai-open-prompt-manager"
                onClick={() => setPromptManagerOpen(true)}
                title="管理教学模式与自定义预设"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-1.5 text-[11px] text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3 w-3 shrink-0" />
                <span>管理预设</span>
              </button>

              {activePromptMode.starterPrompt && !input.trim() && (
                <button
                  type="button"
                  data-testid="ai-fill-template-btn"
                  onClick={handleFillPresetTemplate}
                  title="填入当前模式默认提问模板"
                  className="inline-flex h-7 items-center gap-0.5 rounded-md border border-border bg-surface px-1.5 text-[10.5px] text-primary hover:bg-primary-soft/50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  模板
                </button>
              )}

              {/* Explicit User-Triggered Memory Distillation */}
              <button
                type="button"
                data-testid="ai-distill-memory-btn"
                disabled={!canDistill}
                onClick={() => void handleDistillMemory()}
                title={
                  canDistill
                    ? '从当前对话提炼候选学习记忆（需你审核勾选后保存）'
                    : '至少进行 1 轮完整对话（≥2 条消息）后可提炼记忆'
                }
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-1.5 text-[11px] font-medium text-foreground hover:border-primary/40 hover:text-primary transition-colors disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap"
              >
                {isDistilling ? (
                  <>
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin text-primary" />
                    <span>提炼中…</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="h-3 w-3 shrink-0 text-primary" />
                    <span>提炼记忆</span>
                  </>
                )}
              </button>
            </div>

            {isStreaming ? (
              <Button
                type="button"
                size="xs"
                variant="destructive"
                data-testid="ai-stop-btn"
                onClick={abortAndPersistActiveStream}
                className="h-7 shrink-0 px-2.5 text-xs"
              >
                <Square className="h-3 w-3 fill-current" />
                停止
              </Button>
            ) : (
              <Button
                type="button"
                size="xs"
                data-testid="ai-send-btn"
                disabled={!input.trim()}
                onClick={() => void sendQuestion(input)}
                className="h-7 shrink-0 px-3 text-xs"
              >
                <Send className="h-3 w-3" />
                发送
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* BYOK Settings Modal */}
      <AiSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        config={config}
        onSave={handleSaveConfig}
      />

      {/* Personal Memory Bank Drawer (with Distill Review Mode) */}
      <AiMemoryDrawer
        open={memoryDrawerOpen}
        onOpenChange={setMemoryDrawerOpen}
        course={activeCourse}
        memories={workspace.memories}
        getConceptStatus={getConceptStatus}
        unresolvedWrongConceptIds={unresolvedWrongConceptIds}
        onSaveMemory={workspace.saveMemory}
        onToggleEnabled={workspace.toggleMemoryEnabled}
        onTogglePinned={workspace.toggleMemoryPinned}
        onDeleteMemory={workspace.deleteMemory}
        pendingDrafts={pendingDistillDrafts}
        onClearPendingDrafts={() => setPendingDistillDrafts([])}
        onShowToast={showToast}
      />

      {/* Pedagogical Prompt Modes & Custom Presets Manager */}
      <AiPromptManagerDialog
        open={promptManagerOpen}
        onOpenChange={setPromptManagerOpen}
        customPresets={workspace.promptPresets}
        activeModeId={activePromptMode.id}
        onSelectMode={handleSelectPromptMode}
        onSavePreset={workspace.savePromptPreset}
        onDeletePreset={workspace.deletePromptPreset}
        onShowToast={showToast}
      />
    </div>
  );
}
