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
  FileQuestion,
  GitBranch,
  History,
  Info,
  Layers,
  Link2,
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
  topologyAncestors: string[];
  topologyDescendants: string[];
  topologySiblings: string[];
  pinnedConceptCount: number;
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

interface InlineAnnotationDraftState {
  messageId: string;
  targetConceptId: string;
  quote: string;
  question: string;
  answerExcerpt: string;
  sourceThreadId?: string;
}

interface AnswerSelectionPopoverState {
  messageId: string;
  selectedText: string;
  left: number;
  top: number;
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
    topologyAncestors: rag.diagnostics.topologyAncestors ?? [],
    topologyDescendants: rag.diagnostics.topologyDescendants ?? [],
    topologySiblings: rag.diagnostics.topologySiblings ?? [],
    pinnedConceptCount: rag.diagnostics.pinnedConceptCount ?? 0,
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
  if (detail.pinnedConceptCount > 0) {
    parts.push(`跨章串联:${detail.pinnedConceptCount}项`);
  }
  if (
    detail.topologyAncestors.length > 0 ||
    detail.topologyDescendants.length > 0 ||
    detail.topologySiblings.length > 0
  ) {
    parts.push(
      `拓扑:演进上游${detail.topologyAncestors.length}/演进下游${detail.topologyDescendants.length}/同列易混${detail.topologySiblings.length}`,
    );
  }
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
    getConceptAnnotations,
    addConceptAnnotation,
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
    rightPanelTab,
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

  const [pinPopoverOpen, setPinPopoverOpen] = useState(false);
  const [pinSearch, setPinSearch] = useState('');

  const [activePromptModeId, setActivePromptModeId] = useState<string>(DEFAULT_PROMPT_MODE_ID);
  const [input, setInput] = useState('');
  const [streamingView, setStreamingView] = useState<StreamingViewState | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [annotatedMessageId, setAnnotatedMessageId] = useState<string | null>(null);
  const [inlineAnnotationDraft, setInlineAnnotationDraft] =
    useState<InlineAnnotationDraftState | null>(null);
  const [savingAnnotation, setSavingAnnotation] = useState(false);
  const [answerSelection, setAnswerSelection] =
    useState<AnswerSelectionPopoverState | null>(null);
  const [inlineMemoryDraft, setInlineMemoryDraft] = useState<InlineMemoryDraftState | null>(null);
  const [savingInlineMemory, setSavingInlineMemory] = useState(false);

  const [isDistilling, setIsDistilling] = useState(false);
  const [pendingDistillDrafts, setPendingDistillDrafts] = useState<AiMemoryDraft[]>([]);

  const workspace = useAiWorkspace(courseId, config.storageMode);

  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const threadPopoverRef = useRef<HTMLDivElement>(null);
  const pinPopoverRef = useRef<HTMLDivElement>(null);
  const answerSelBtnRef = useRef<HTMLButtonElement>(null);
  const pendingOpenThreadIdRef = useRef<string | null>(null);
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

  const moduleOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const mod of activeCourse.modules) {
      map.set(mod.meta.id, mod.meta.order);
    }
    return map;
  }, [activeCourse.modules]);

  const orderedCourseConcepts = useMemo(() => {
    const list: Array<{
      id: string;
      titleZh: string;
      titleEn: string;
      moduleId: string;
      moduleOrder: number;
      moduleTitleZh: string;
    }> = [];
    const seen = new Set<string>();
    for (const mod of activeCourse.modules) {
      for (const cid of mod.conceptIds) {
        if (seen.has(cid)) continue;
        const rec = activeCourse.concepts[cid];
        if (!rec) continue;
        seen.add(cid);
        list.push({
          id: cid,
          titleZh: rec.concept.titleZh,
          titleEn: rec.concept.titleEn,
          moduleId: mod.meta.id,
          moduleOrder: mod.meta.order,
          moduleTitleZh: mod.meta.title.zh,
        });
      }
    }
    for (const [cid, rec] of Object.entries(activeCourse.concepts)) {
      if (seen.has(cid)) continue;
      seen.add(cid);
      list.push({
        id: cid,
        titleZh: rec.concept.titleZh,
        titleEn: rec.concept.titleEn,
        moduleId: rec.concept.moduleId,
        moduleOrder: moduleOrderMap.get(rec.concept.moduleId) ?? 999,
        moduleTitleZh: rec.moduleTitle.zh,
      });
    }
    return list;
  }, [activeCourse.modules, activeCourse.concepts, moduleOrderMap]);

  const activeThreadPinnedIds = useMemo(
    () =>
      (workspace.activeThread?.pinnedConceptIds ?? []).filter((cid) =>
        Boolean(activeCourse.concepts[cid]),
      ),
    [workspace.activeThread?.pinnedConceptIds, activeCourse.concepts],
  );

  const activeThreadKnownConceptIds = useMemo(() => {
    const set = new Set<string>();
    if (workspace.activeThread?.anchorConceptId) {
      set.add(workspace.activeThread.anchorConceptId);
    }
    for (const cid of activeThreadPinnedIds) {
      set.add(cid);
    }
    return set;
  }, [workspace.activeThread?.anchorConceptId, activeThreadPinnedIds]);

  const hasCrossConceptConflict = Boolean(
    aiContextSeed?.conceptId &&
      activeCourse.concepts[aiContextSeed.conceptId] &&
      !aiContextSeed.startNewThread &&
      !aiContextSeed.appendToCurrentThread &&
      workspace.activeThread &&
      workspace.activeThread.messages.length > 0 &&
      !activeThreadKnownConceptIds.has(aiContextSeed.conceptId),
  );

  const filteredPinConcepts = useMemo(() => {
    const q = pinSearch.trim().toLowerCase();
    if (!q) return orderedCourseConcepts;
    return orderedCourseConcepts.filter(
      (item) =>
        item.titleZh.toLowerCase().includes(q) ||
        item.titleEn.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.moduleTitleZh.toLowerCase().includes(q) ||
        `m${item.moduleOrder}`.includes(q),
    );
  }, [orderedCourseConcepts, pinSearch]);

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
    setPinPopoverOpen(false);
    setPinSearch('');
    setRenamingThreadId(null);
    setInlineMemoryDraft(null);
    setInlineAnnotationDraft(null);
    setAnswerSelection(null);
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
    if (!drawerOpen) {
      setAnswerSelection(null);
      setPinPopoverOpen(false);
    }
  }, [drawerOpen, abortAndPersistActiveStream]);

  // Sync active prompt mode when switching threads
  useEffect(() => {
    if (workspace.activeThread?.promptModeId) {
      setActivePromptModeId(workspace.activeThread.promptModeId);
    }
    setAnswerSelection(null);
    setInlineAnnotationDraft(null);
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

  // Close cross-chapter pin concept popover on outside click or Escape
  useEffect(() => {
    if (!pinPopoverOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (pinPopoverRef.current?.contains(e.target as Node)) return;
      setPinPopoverOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPinPopoverOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [pinPopoverOpen]);

  // Dismiss floating AI-answer selection annotate button on outside click or Escape
  useEffect(() => {
    if (!answerSelection) return;
    const onPointerDown = (e: PointerEvent) => {
      if (answerSelBtnRef.current?.contains(e.target as Node)) return;
      setAnswerSelection(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setAnswerSelection(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [answerSelection]);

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
        setInlineAnnotationDraft(null);
        setAnswerSelection(null);
        userScrolledUpRef.current = false;
        workspace.selectThread(threadId);
      }
      setThreadPopoverOpen(false);
      setRenamingThreadId(null);
    },
    [workspace, abortAndPersistActiveStream],
  );

  // Listen for jump-to-source-thread events dispatched by KnowledgeCard PDF annotations
  useEffect(() => {
    const tryJump = (threadId: string) => {
      if (!threadId) return;
      if (workspace.loading) {
        pendingOpenThreadIdRef.current = threadId;
        return;
      }
      const found = workspace.threads.some((t) => t.id === threadId);
      const win = window as unknown as { __skPendingAiThreadId?: string };
      if (win.__skPendingAiThreadId === threadId) {
        delete win.__skPendingAiThreadId;
      }
      pendingOpenThreadIdRef.current = null;
      if (found) {
        handleSwitchThread(threadId);
      } else {
        showToast('未找到对应的原对话（可能已被删除或属于其他课程）');
      }
    };

    const onOpenThread = (evt: Event) => {
      const detail = (evt as CustomEvent<{ threadId?: string }>).detail;
      if (detail?.threadId) {
        tryJump(detail.threadId);
      }
    };

    window.addEventListener('scholarkit:open-ai-thread', onOpenThread);

    const win = window as unknown as { __skPendingAiThreadId?: string };
    const queued = pendingOpenThreadIdRef.current ?? win.__skPendingAiThreadId;
    if (queued && !workspace.loading) {
      tryJump(queued);
    }

    return () => {
      window.removeEventListener('scholarkit:open-ai-thread', onOpenThread);
    };
  }, [workspace.loading, workspace.threads, handleSwitchThread, showToast]);

  const handleNewThread = useCallback(
    async (options?: { anchorConceptId?: string; pinnedConceptIds?: string[]; title?: string }) => {
      abortAndPersistActiveStream();
      setInlineMemoryDraft(null);
      setInlineAnnotationDraft(null);
      setAnswerSelection(null);
      userScrolledUpRef.current = false;
      await workspace.createThread({
        title: options?.title ?? '新对话',
        promptModeId: activePromptModeId,
        anchorConceptId: options?.anchorConceptId,
        anchorExamId: options?.anchorConceptId ? aiContextSeed?.examId : undefined,
        anchorQuestionId: options?.anchorConceptId ? aiContextSeed?.questionId : undefined,
        pinnedConceptIds: options?.pinnedConceptIds,
      });
      setThreadPopoverOpen(false);
      setRenamingThreadId(null);
      composerRef.current?.focus();
    },
    [workspace, activePromptModeId, aiContextSeed, abortAndPersistActiveStream],
  );

  const handlePinConceptToActiveThread = useCallback(
    async (conceptId: string) => {
      const rec = activeCourse.concepts[conceptId];
      if (!rec) return;
      if (!workspace.activeThread) {
        await workspace.createThread({
          title: rec.concept.titleZh,
          promptModeId: activePromptModeId,
          anchorConceptId: conceptId,
          pinnedConceptIds: [conceptId],
        });
        showToast(`已创建对话并串联「${rec.concept.titleZh}」`);
        return;
      }
      const existingPinned = workspace.activeThread.pinnedConceptIds ?? [];
      if (existingPinned.includes(conceptId)) {
        await workspace.removePinnedConceptFromThread(workspace.activeThread.id, conceptId);
        return;
      }
      const nextIds = Array.from(
        new Set([
          ...(workspace.activeThread.anchorConceptId &&
          activeCourse.concepts[workspace.activeThread.anchorConceptId]
            ? [workspace.activeThread.anchorConceptId]
            : []),
          ...existingPinned,
          conceptId,
        ]),
      );
      if (existingPinned.length === 0 && nextIds.length > 1) {
        await workspace.setThreadPinnedConcepts(workspace.activeThread.id, nextIds);
      } else {
        await workspace.addPinnedConceptToThread(workspace.activeThread.id, conceptId);
      }
      showToast(`已串联跨章知识点「${rec.concept.titleZh}」`);
    },
    [activeCourse.concepts, workspace, activePromptModeId, showToast],
  );

  const handleUnpinConceptFromActiveThread = useCallback(
    async (conceptId: string) => {
      if (!workspace.activeThread) return;
      await workspace.removePinnedConceptFromThread(workspace.activeThread.id, conceptId);
    },
    [workspace],
  );

  const handleClearCourseThreads = useCallback(async () => {
    abortAndPersistActiveStream();
    setInlineMemoryDraft(null);
    setInlineAnnotationDraft(null);
    setAnswerSelection(null);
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

  const findPrevUserMessage = useCallback(
    (assistantMessageId: string): AiMessageRecord | undefined => {
      const idx = displayedMessages.findIndex((m) => m.id === assistantMessageId);
      if (idx <= 0) return undefined;
      for (let i = idx - 1; i >= 0; i--) {
        if (displayedMessages[i]?.role === 'user') {
          return displayedMessages[i];
        }
      }
      return undefined;
    },
    [displayedMessages],
  );

  const resolveDefaultAnnotationConceptId = useCallback(
    (msg: AiMessageRecord, prevUserMsg?: AiMessageRecord): string => {
      const candidates = [
        prevUserMsg?.anchorConceptId,
        aiContextSeed?.conceptId,
        msg.citedConcepts?.[0]?.conceptId,
        workspace.activeThread?.pinnedConceptIds?.[0],
        workspace.activeThread?.anchorConceptId,
        orderedCourseConcepts[0]?.id,
      ];
      for (const cid of candidates) {
        if (cid && activeCourse.concepts[cid]) return cid;
      }
      return '';
    },
    [
      aiContextSeed?.conceptId,
      workspace.activeThread?.pinnedConceptIds,
      workspace.activeThread?.anchorConceptId,
      orderedCourseConcepts,
      activeCourse.concepts,
    ],
  );

  const openInlineAnnotationForm = useCallback(
    (msg: AiMessageRecord, selectedAnswerExcerpt?: string) => {
      const prevUserMsg = findPrevUserMessage(msg.id);
      const targetConceptId = resolveDefaultAnnotationConceptId(msg, prevUserMsg);
      if (!targetConceptId) {
        showToast('当前课程暂无可关联的知识点');
        return;
      }
      setInlineMemoryDraft(null);
      setAnswerSelection(null);
      setInlineAnnotationDraft({
        messageId: msg.id,
        targetConceptId,
        quote: (prevUserMsg?.selectedQuote ?? aiContextSeed?.selectedText ?? '').trim(),
        question: (prevUserMsg?.content ?? '').trim(),
        answerExcerpt: (selectedAnswerExcerpt ?? formatReplyForConceptNote(msg.content)).trim(),
        sourceThreadId: workspace.activeThreadId ?? undefined,
      });
    },
    [
      findPrevUserMessage,
      resolveDefaultAnnotationConceptId,
      aiContextSeed?.selectedText,
      workspace.activeThreadId,
      showToast,
    ],
  );

  const handleSubmitInlineAnnotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineAnnotationDraft) return;
    const excerpt = inlineAnnotationDraft.answerExcerpt.trim();
    const targetConceptId = inlineAnnotationDraft.targetConceptId;
    if (!excerpt || !targetConceptId || !activeCourse.concepts[targetConceptId]) return;

    setSavingAnnotation(true);
    try {
      await addConceptAnnotation(targetConceptId, {
        quote: inlineAnnotationDraft.quote.trim() || undefined,
        question: inlineAnnotationDraft.question.trim() || undefined,
        answerExcerpt: excerpt,
        sourceThreadId: inlineAnnotationDraft.sourceThreadId,
      });
      const msgId = inlineAnnotationDraft.messageId;
      setInlineAnnotationDraft(null);
      setAnnotatedMessageId(msgId);
      window.setTimeout(
        () => setAnnotatedMessageId((prev) => (prev === msgId ? null : prev)),
        1800,
      );
      showToast('已添加为知识点 PDF 式批注');
    } finally {
      setSavingAnnotation(false);
    }
  };

  const evaluateAnswerBubbleSelection = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      setAnswerSelection(null);
      return;
    }
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    if (text.length < 2) {
      setAnswerSelection(null);
      return;
    }

    const toEl = (n: Node | null): HTMLElement | null =>
      !n ? null : n.nodeType === Node.ELEMENT_NODE ? (n as HTMLElement) : n.parentElement;

    const anchorEl = toEl(sel.anchorNode);
    const focusEl = toEl(sel.focusNode);
    if (
      !anchorEl ||
      !focusEl ||
      anchorEl.closest('input, textarea, select, button, form') ||
      focusEl.closest('input, textarea, select, button, form')
    ) {
      setAnswerSelection(null);
      return;
    }

    const anchorBubble = anchorEl.closest<HTMLElement>('[data-ai-answer-bubble]');
    const focusBubble = focusEl.closest<HTMLElement>('[data-ai-answer-bubble]');
    if (!anchorBubble || !focusBubble || anchorBubble !== focusBubble) {
      setAnswerSelection(null);
      return;
    }

    const messageId = anchorBubble.getAttribute('data-ai-answer-bubble');
    if (!messageId) {
      setAnswerSelection(null);
      return;
    }

    const msg = displayedMessages.find((m) => m.id === messageId && m.role === 'assistant');
    if (!msg || msg.streaming) {
      setAnswerSelection(null);
      return;
    }

    const range = sel.getRangeAt(0);
    let rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      const rects = range.getClientRects();
      if (rects.length > 0) rect = rects[0];
    }
    if (rect.width === 0 && rect.height === 0) {
      setAnswerSelection(null);
      return;
    }

    const btnWidth = 148;
    const btnHeight = 32;
    const margin = 8;
    const left = Math.min(
      Math.max(margin, window.innerWidth - btnWidth - margin),
      Math.max(margin, Math.round(rect.left + rect.width / 2 - btnWidth / 2)),
    );
    const preferTop = rect.top - btnHeight - 8;
    const top = Math.min(
      Math.max(margin, window.innerHeight - btnHeight - margin),
      Math.max(margin, Math.round(preferTop < 56 ? rect.bottom + 8 : preferTop)),
    );

    setAnswerSelection({
      messageId,
      selectedText: text.slice(0, 1800),
      left,
      top,
    });
  }, [displayedMessages]);

  // Also react to document selectionchange (programmatic selection, keyboard selection,
  // mouse release outside scroll pane, and touch selection handle adjustments)
  useEffect(() => {
    if (!drawerOpen || rightPanelTab !== 'ai') return;
    let timer: number | null = null;
    const onSelectionChange = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        evaluateAnswerBubbleSelection();
      }, 60);
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, [drawerOpen, rightPanelTab, evaluateAnswerBubbleSelection]);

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

    setInlineAnnotationDraft(null);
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
          pinnedConceptIds: effectiveSeed?.conceptId ? [effectiveSeed.conceptId] : undefined,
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
        getConceptAnnotations,
        pinnedConceptIds: targetThread.pinnedConceptIds,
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

      const selectedQuote = effectiveSeed?.selectedText?.trim()
        ? redactSecrets(effectiveSeed.selectedText.trim(), currentProfile.apiKey).slice(0, 1200)
        : undefined;
      const anchorConceptId = effectiveSeed?.conceptId ?? targetThread.anchorConceptId;

      const userRecord: AiMessageRecord = {
        id: userMsgId,
        role: 'user',
        content: safeVisibleUserContent,
        contextLabel,
        promptModeId: effectiveModeId,
        ...(selectedQuote ? { selectedQuote } : {}),
        ...(anchorConceptId ? { anchorConceptId } : {}),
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
          anchorConceptId: prev.anchorConceptId ?? effectiveSeed?.conceptId,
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
      setInlineAnnotationDraft(null);
      setAnswerSelection(null);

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
      getConceptAnnotations,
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
      if (aiContextSeed.startNewThread) {
        abortAndPersistActiveStream();
        const title =
          aiContextSeed.sourceLabel ||
          (aiContextSeed.conceptId
            ? activeCourse.concepts[aiContextSeed.conceptId]?.concept.titleZh
            : undefined) ||
          '新对话';
        dedicatedThread = await workspace.createThread({
          title: title.slice(0, 40),
          promptModeId: seedModeId ?? activePromptModeId,
          anchorConceptId: aiContextSeed.conceptId,
          anchorExamId: aiContextSeed.examId,
          anchorQuestionId: aiContextSeed.questionId,
          pinnedConceptIds: aiContextSeed.conceptId ? [aiContextSeed.conceptId] : undefined,
        });
      } else if (
        aiContextSeed.appendToCurrentThread &&
        aiContextSeed.conceptId &&
        activeCourse.concepts[aiContextSeed.conceptId] &&
        workspace.activeThread
      ) {
        const prevPinned = workspace.activeThread.pinnedConceptIds ?? [];
        const mergedPinned = Array.from(
          new Set([
            ...(workspace.activeThread.anchorConceptId &&
            activeCourse.concepts[workspace.activeThread.anchorConceptId]
              ? [workspace.activeThread.anchorConceptId]
              : []),
            ...prevPinned,
            aiContextSeed.conceptId,
          ]),
        );
        if (prevPinned.length === 0 && mergedPinned.length > 1) {
          await workspace.setThreadPinnedConcepts(workspace.activeThread.id, mergedPinned);
        } else {
          await workspace.addPinnedConceptToThread(
            workspace.activeThread.id,
            aiContextSeed.conceptId,
          );
        }
        dedicatedThread = {
          ...workspace.activeThread,
          pinnedConceptIds: mergedPinned,
        };
      } else if (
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
    workspace.setThreadPinnedConcepts,
    workspace.addPinnedConceptToThread,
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
              onClick={() => {
                setPinPopoverOpen(false);
                setThreadPopoverOpen((v) => !v);
              }}
              title={
                workspace.activeThread
                  ? `当前对话：${workspace.activeThread.title}（共 ${workspace.threads.length} 条历史对话）`
                  : '切换或管理历史对话'
              }
              className={cn(
                'inline-flex h-6 max-w-[11rem] items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                threadPopoverOpen
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border bg-surface text-foreground hover:border-primary/40 hover:text-primary',
              )}
            >
              <History className="h-3 w-3 shrink-0" />
              <span className="truncate">
                {workspace.activeThread?.title && workspace.activeThread.title !== '新对话'
                  ? workspace.activeThread.title
                  : '历史对话'}
              </span>
              <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                ({workspace.threads.length})
              </span>
              <ChevronDown className="h-2.5 w-2.5 shrink-0 opacity-70" />
            </button>

            {/* Always-Visible Dedicated 1-Click New Isolated Thread Button */}
            <button
              type="button"
              data-testid="ai-new-thread-btn"
              onClick={() => {
                clearAiContextSeed();
                void handleNewThread().then(() => showToast('已开启全新独立对话'));
              }}
              title="一键开启全新独立对话（隔离历史上下文）"
              className="inline-flex h-6 items-center gap-0.5 rounded-md border border-primary/35 bg-primary-soft/75 px-1.5 text-[11px] font-semibold text-primary hover:bg-primary hover:text-primary-foreground transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3 w-3 shrink-0" />
              <span>新对话</span>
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
            data-sk-popover="true"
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
                data-testid="ai-popover-new-thread-btn"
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

      {/* Cross-Chapter Pinned Concepts Strip (pinnedConceptIds carryover + search popover) */}
      <div
        ref={pinPopoverRef}
        data-testid="ai-pinned-concepts-strip"
        className="relative shrink-0 border-b border-border/80 bg-surface px-3 py-1.5"
      >
        <div className="flex flex-wrap items-center gap-1">
          <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-muted-foreground whitespace-nowrap">
            <Link2 className="h-3 w-3 shrink-0 text-primary/80" />
            <span>跨章串联</span>
            {activeThreadPinnedIds.length > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-primary">
                ({activeThreadPinnedIds.length})
              </span>
            )}
          </span>

          {activeThreadPinnedIds.map((cid) => {
            const rec = activeCourse.concepts[cid];
            if (!rec) return null;
            const modOrder = moduleOrderMap.get(rec.concept.moduleId);
            return (
              <span
                key={cid}
                data-testid="ai-pinned-concept-pill"
                data-concept-id={cid}
                className="inline-flex max-w-[11rem] items-center gap-0.5 rounded-full border border-primary/30 bg-primary-soft/55 pl-1.5 pr-1 py-0.5 text-[10.5px] text-primary"
              >
                <button
                  type="button"
                  onClick={() => openConceptDrawer(cid)}
                  title={`点击在「原知识溯源」预览：${rec.concept.titleEn}`}
                  className="inline-flex min-w-0 items-center gap-1 truncate font-medium hover:underline cursor-pointer"
                >
                  {modOrder !== undefined && (
                    <span className="shrink-0 rounded bg-surface/85 px-1 font-mono text-[9px] text-muted-foreground">
                      M{modOrder}
                    </span>
                  )}
                  <span className="truncate">{rec.concept.titleZh}</span>
                </button>
                <button
                  type="button"
                  data-testid={`ai-unpin-concept-${cid}`}
                  onClick={() => void handleUnpinConceptFromActiveThread(cid)}
                  aria-label={`移出跨章串联：${rec.concept.titleZh}`}
                  title="移出当前会话串联"
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-primary/80 hover:bg-surface hover:text-sem-core cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            );
          })}

          <button
            type="button"
            data-testid="ai-pin-concept-btn"
            aria-expanded={pinPopoverOpen}
            onClick={() => {
              setThreadPopoverOpen(false);
              setPinPopoverOpen((v) => !v);
            }}
            className={cn(
              'inline-flex h-5 items-center gap-0.5 rounded-full border border-dashed px-2 text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              pinPopoverOpen
                ? 'border-primary bg-primary-soft text-primary'
                : 'border-border-strong bg-surface-subtle/60 text-muted-foreground hover:border-primary/50 hover:text-primary',
            )}
          >
            <Plus className="h-2.5 w-2.5 shrink-0" />
            <span>串联跨章知识点</span>
          </button>
        </div>

        {pinPopoverOpen && (
          <div
            data-testid="ai-pin-concept-popover"
            data-sk-popover="true"
            className="absolute left-2.5 right-2.5 top-full z-30 mt-1.5 rounded-xl border border-border-strong bg-surface p-2.5 shadow-xl space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-foreground">
                选择跨章节知识点加入本会话上下文
              </span>
              <button
                type="button"
                onClick={() => setPinPopoverOpen(false)}
                aria-label="关闭跨章知识点选择"
                className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                autoFocus
                data-testid="ai-pin-concept-search"
                value={pinSearch}
                onChange={(e) => setPinSearch(e.target.value)}
                placeholder="按中英文标题或章节搜索全部知识点..."
                className="h-7 w-full rounded-md border border-border bg-surface-subtle/50 pl-7 pr-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div className="max-h-56 overflow-y-auto sk-scroll-pane space-y-1">
              {filteredPinConcepts.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-muted-foreground">
                  未匹配到课程知识点
                </div>
              ) : (
                filteredPinConcepts.map((item) => {
                  const isPinned = activeThreadPinnedIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`ai-pin-option-${item.id}`}
                      onClick={() => void handlePinConceptToActiveThread(item.id)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                        isPinned
                          ? 'border-primary/40 bg-primary-soft/50 text-primary'
                          : 'border-transparent hover:border-border hover:bg-surface-subtle/60 text-foreground',
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="shrink-0 rounded border border-border bg-surface px-1 py-0.2 font-mono text-[9.5px] text-muted-foreground">
                            M{item.moduleOrder}
                          </span>
                          <span className="truncate font-medium">{item.titleZh}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                          {item.titleEn} · {item.moduleTitleZh}
                        </span>
                      </span>
                      <span className="shrink-0 text-[10.5px] font-medium">
                        {isPinned ? (
                          <span className="inline-flex items-center gap-0.5 text-primary">
                            <Check className="h-3 w-3" />
                            已串联
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                            <Plus className="h-3 w-3" />
                            加入
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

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

          {hasCrossConceptConflict && aiContextSeed.conceptId && (
            <div
              data-testid="ai-cross-concept-conflict-bar"
              className="rounded-lg border border-sem-warn/35 bg-sem-warn-soft/35 px-2 py-1.5 space-y-1.5"
            >
              <div className="text-[10.5px] leading-snug text-foreground/90">
                当前会话已有对话记录，可选择将「
                <span className="font-semibold">
                  {seedConceptRec?.concept.titleZh ?? aiContextSeed.conceptId}
                </span>
                」跨章串联进本对话，或新开独立会话避免串台：
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid="ai-seed-pin-current-btn"
                  disabled={isStreaming}
                  onClick={() => void handlePinConceptToActiveThread(aiContextSeed.conceptId!)}
                  className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-surface px-2.5 py-0.5 text-[10.5px] font-semibold text-primary hover:bg-primary-soft transition-colors disabled:opacity-50 cursor-pointer"
                >
                  🔗 加入当前对话跨章串联
                </button>
                <button
                  type="button"
                  data-testid="ai-seed-new-thread-btn"
                  disabled={isStreaming}
                  onClick={() => {
                    const cid = aiContextSeed.conceptId!;
                    const title = seedConceptRec?.concept.titleZh ?? cid;
                    void handleNewThread({
                      title,
                      anchorConceptId: cid,
                      pinnedConceptIds: [cid],
                    }).then(() => showToast(`已为「${title}」开启独立会话`));
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-border-strong bg-surface px-2.5 py-0.5 text-[10.5px] font-semibold text-foreground hover:border-primary/45 hover:text-primary transition-colors disabled:opacity-50 cursor-pointer"
                >
                  ✨ 新开独立会话
                </button>
              </div>
            </div>
          )}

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
        onMouseUp={() => window.requestAnimationFrame(evaluateAnswerBubbleSelection)}
        onPointerUp={() => window.requestAnimationFrame(evaluateAnswerBubbleSelection)}
        onTouchEnd={() => window.setTimeout(evaluateAnswerBubbleSelection, 120)}
        onKeyUp={() => window.requestAnimationFrame(evaluateAnswerBubbleSelection)}
        onScroll={() => {
          const el = scrollRef.current;
          if (!el) return;
          const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          userScrolledUpRef.current = distFromBottom > 48;
          if (answerSelection) setAnswerSelection(null);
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

          const isInlineMemoryOpen = inlineMemoryDraft?.messageId === turn.id;
          const isInlineAnnotationOpen = inlineAnnotationDraft?.messageId === turn.id;
          const prevUserMsgForTurn = findPrevUserMessage(turn.id);

          const recommendedAnnotationConceptIds = Array.from(
            new Set(
              [
                prevUserMsgForTurn?.anchorConceptId,
                aiContextSeed?.conceptId,
                ...(turn.citedConcepts ?? []).map((c) => c.conceptId),
                ...activeThreadPinnedIds,
                workspace.activeThread?.anchorConceptId,
              ].filter((cid): cid is string => Boolean(cid && activeCourse.concepts[cid])),
            ),
          );
          const recommendedSet = new Set(recommendedAnnotationConceptIds);

          const hasTopologyInfo = Boolean(
            inspectorDetail &&
              (inspectorDetail.topologyAncestors.length > 0 ||
                inspectorDetail.topologyDescendants.length > 0 ||
                inspectorDetail.topologySiblings.length > 0 ||
                inspectorDetail.pinnedConceptCount > 0),
          );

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

              {/* Compact Collapsible Context Inspector (检索详情 + 拓扑 RAG 可视化) */}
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
                        {inspectorDetail && inspectorDetail.pinnedConceptCount > 0
                          ? ` · 跨章串联 ${inspectorDetail.pinnedConceptCount}`
                          : ''}
                        {inspectorDetail &&
                        (inspectorDetail.topologyAncestors.length > 0 ||
                          inspectorDetail.topologyDescendants.length > 0 ||
                          inspectorDetail.topologySiblings.length > 0)
                          ? ` · 拓扑 ${inspectorDetail.topologyAncestors.length}/${inspectorDetail.topologyDescendants.length}/${inspectorDetail.topologySiblings.length}`
                          : ''}
                        {inspectorDetail && inspectorDetail.skippedDeliveredCount > 0
                          ? ` · 缓存省略 ${inspectorDetail.skippedDeliveredCount}`
                          : ''}
                      </span>
                    </span>
                  </summary>
                  <div className="mt-1.5 space-y-1.5 border-t border-border/60 pt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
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

                        {/* Topology RAG & Cross-Chapter Pinned Diagnostics */}
                        <div
                          data-testid="ai-topology-diagnostics"
                          className={cn(
                            'rounded-md border border-border/60 bg-surface-subtle/50 px-2 py-1.5 space-y-1',
                            !hasTopologyInfo && 'opacity-80',
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-medium text-foreground">
                            <span className="inline-flex items-center gap-1">
                              <GitBranch className="h-3 w-3 shrink-0 text-primary" />
                              <span>拓扑 RAG 脉络</span>
                            </span>
                            <span
                              data-testid="ai-diag-pinned-count"
                              className="rounded border border-primary/25 bg-primary-soft/55 px-1.5 py-0.2 font-mono text-[10px] text-primary tabular-nums"
                            >
                              跨章串联：{inspectorDetail.pinnedConceptCount} 项
                            </span>
                          </div>

                          <div className="space-y-1 text-[10.5px]">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="shrink-0 font-medium text-foreground/85">
                                演进上游 ({inspectorDetail.topologyAncestors.length})：
                              </span>
                              {inspectorDetail.topologyAncestors.length > 0 ? (
                                inspectorDetail.topologyAncestors.map((cid) => (
                                  <button
                                    key={`anc-${cid}`}
                                    type="button"
                                    onClick={() => openConceptDrawer(cid)}
                                    className="rounded border border-border bg-surface px-1.5 py-0.2 text-[10px] text-foreground/90 hover:border-primary/45 hover:text-primary cursor-pointer"
                                  >
                                    {activeCourse.concepts[cid]?.concept.titleZh ?? cid}
                                  </button>
                                ))
                              ) : (
                                <span className="text-muted-foreground">无</span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              <span className="shrink-0 font-medium text-foreground/85">
                                演进下游 ({inspectorDetail.topologyDescendants.length})：
                              </span>
                              {inspectorDetail.topologyDescendants.length > 0 ? (
                                inspectorDetail.topologyDescendants.map((cid) => (
                                  <button
                                    key={`desc-${cid}`}
                                    type="button"
                                    onClick={() => openConceptDrawer(cid)}
                                    className="rounded border border-border bg-surface px-1.5 py-0.2 text-[10px] text-foreground/90 hover:border-primary/45 hover:text-primary cursor-pointer"
                                  >
                                    {activeCourse.concepts[cid]?.concept.titleZh ?? cid}
                                  </button>
                                ))
                              ) : (
                                <span className="text-muted-foreground">无</span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              <span className="shrink-0 font-medium text-foreground/85">
                                同列/同父易混 ({inspectorDetail.topologySiblings.length})：
                              </span>
                              {inspectorDetail.topologySiblings.length > 0 ? (
                                inspectorDetail.topologySiblings.map((cid) => (
                                  <button
                                    key={`sib-${cid}`}
                                    type="button"
                                    onClick={() => openConceptDrawer(cid)}
                                    className="rounded border border-sem-warn/35 bg-sem-warn-soft/35 px-1.5 py-0.2 text-[10px] text-foreground hover:border-sem-warn cursor-pointer"
                                  >
                                    {activeCourse.concepts[cid]?.concept.titleZh ?? cid}
                                  </button>
                                ))
                              ) : (
                                <span className="text-muted-foreground">无</span>
                              )}
                            </div>
                          </div>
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

              {/* Streamed Answer Markdown + KaTeX (Selectable for PDF-Style Annotation Write-Back) */}
              {turn.content ? (
                <div data-ai-answer-bubble={turn.id} className="select-text">
                  <AiMarkdown content={turn.content} />
                </div>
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

                  {orderedCourseConcepts.length > 0 && (
                    <button
                      type="button"
                      data-testid="ai-annotate-concept-btn"
                      onClick={() =>
                        isInlineAnnotationOpen
                          ? setInlineAnnotationDraft(null)
                          : openInlineAnnotationForm(turn)
                      }
                      title="将本条 AI 解答以 PDF 式结构化问答批注写回知识点卡片（也支持直接划选上方回复片段）"
                      className={cn(
                        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer',
                        isInlineAnnotationOpen
                          ? 'bg-primary-soft text-primary font-medium'
                          : annotatedMessageId === turn.id
                            ? 'text-sem-ok font-medium'
                            : 'text-muted-foreground hover:bg-surface hover:text-primary',
                      )}
                    >
                      {annotatedMessageId === turn.id ? (
                        <>
                          <Check className="h-3 w-3" />
                          已批注回笔记
                        </>
                      ) : (
                        <span>📌 批注回笔记</span>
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

              {/* Compact Inline PDF-Style Concept Annotation Confirmation Form */}
              {isInlineAnnotationOpen && inlineAnnotationDraft && (
                <form
                  data-testid="ai-annotation-form"
                  onSubmit={(e) => void handleSubmitInlineAnnotation(e)}
                  className="mt-1.5 rounded-lg border border-primary/35 bg-surface p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-semibold text-primary">
                      📌 存为知识点 PDF 式问答批注
                    </span>
                    <button
                      type="button"
                      onClick={() => setInlineAnnotationDraft(null)}
                      aria-label="取消批注"
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground">
                      挂载目标知识点
                    </label>
                    <select
                      aria-label="选择目标知识点"
                      data-testid="ai-annotation-concept-select"
                      value={inlineAnnotationDraft.targetConceptId}
                      onChange={(e) =>
                        setInlineAnnotationDraft((prev) =>
                          prev ? { ...prev, targetConceptId: e.target.value } : prev,
                        )
                      }
                      className="h-7 w-full min-w-0 max-w-full rounded border border-border bg-surface-subtle/50 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                    >
                      {recommendedAnnotationConceptIds.length > 0 && (
                        <optgroup label="推荐关联知识点">
                          {recommendedAnnotationConceptIds.map((cid) => {
                            const rec = activeCourse.concepts[cid];
                            if (!rec) return null;
                            const modOrd = moduleOrderMap.get(rec.concept.moduleId);
                            return (
                              <option key={`rec-${cid}`} value={cid}>
                                {modOrd !== undefined ? `[M${modOrd}] ` : ''}
                                {rec.concept.titleZh} ({rec.concept.titleEn})
                              </option>
                            );
                          })}
                        </optgroup>
                      )}
                      <optgroup label="课程全部知识点">
                        {orderedCourseConcepts
                          .filter((item) => !recommendedSet.has(item.id))
                          .map((item) => (
                            <option key={`all-${item.id}`} value={item.id}>
                              [M{item.moduleOrder}] {item.titleZh} ({item.titleEn})
                            </option>
                          ))}
                      </optgroup>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground">
                      摘录原文（可选）
                    </label>
                    <input
                      type="text"
                      data-testid="ai-annotation-quote-input"
                      value={inlineAnnotationDraft.quote}
                      onChange={(e) =>
                        setInlineAnnotationDraft((prev) =>
                          prev ? { ...prev, quote: e.target.value } : prev,
                        )
                      }
                      placeholder="划选的笔记原文句子（留空则不显示摘录框）"
                      className="h-7 w-full rounded border border-border bg-surface-subtle/40 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground">
                      原提问 Q（可选）
                    </label>
                    <input
                      type="text"
                      data-testid="ai-annotation-question-input"
                      value={inlineAnnotationDraft.question}
                      onChange={(e) =>
                        setInlineAnnotationDraft((prev) =>
                          prev ? { ...prev, question: e.target.value } : prev,
                        )
                      }
                      placeholder="本次向 AI 助教提出的问题"
                      className="h-7 w-full rounded border border-border bg-surface-subtle/40 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground">
                      AI 解答摘录 A（保留 Markdown 与 $LaTeX$）
                    </label>
                    <textarea
                      rows={3}
                      required
                      data-testid="ai-annotation-answer-input"
                      value={inlineAnnotationDraft.answerExcerpt}
                      onChange={(e) =>
                        setInlineAnnotationDraft((prev) =>
                          prev ? { ...prev, answerExcerpt: e.target.value } : prev,
                        )
                      }
                      placeholder="可精简保留最关键的推导、对比或结论..."
                      className="w-full resize-y rounded border border-border bg-surface-subtle/40 px-2 py-1 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => setInlineAnnotationDraft(null)}
                      className="h-6 px-2 text-[11px]"
                    >
                      取消
                    </Button>
                    <Button
                      type="submit"
                      size="xs"
                      data-testid="ai-annotation-submit-btn"
                      disabled={savingAnnotation || !inlineAnnotationDraft.answerExcerpt.trim()}
                      className="h-6 px-2.5 text-[11px]"
                    >
                      <Check className="h-3 w-3" />
                      确认写入知识卡
                    </Button>
                  </div>
                </form>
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

      {/* Floating Mini Button for Highlighted Text Inside AI Answer Bubbles */}
      {answerSelection && (
        <button
          ref={answerSelBtnRef}
          type="button"
          data-testid="ai-selection-annotate-btn"
          style={{ left: answerSelection.left, top: answerSelection.top }}
          onMouseDown={(e) => {
            e.preventDefault();
          }}
          onClick={() => {
            const targetMsg = displayedMessages.find(
              (m) => m.id === answerSelection.messageId && m.role === 'assistant',
            );
            const excerpt = answerSelection.selectedText;
            window.getSelection()?.removeAllRanges();
            setAnswerSelection(null);
            if (targetMsg) {
              openInlineAnnotationForm(targetMsg, excerpt);
            }
          }}
          className="no-print fixed z-50 inline-flex items-center gap-1 rounded-full border border-primary/50 bg-primary px-3 py-1.5 text-[11.5px] font-semibold text-primary-foreground shadow-xl hover:opacity-95 transition-opacity cursor-pointer whitespace-nowrap"
        >
          <span>📌 划选存为批注</span>
        </button>
      )}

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
