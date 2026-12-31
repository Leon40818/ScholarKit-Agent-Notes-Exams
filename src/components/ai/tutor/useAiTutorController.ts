import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AI_CONFIG_CHANGE_EVENT,
  AI_VAULT_RESET_EVENT,
  DEFAULT_CORS_PROXY_URL,
  PROVIDER_LABEL,
  collectSecretsForRedaction as collectConfigSecrets,
  createModelEntry,
  diagnoseProfileReadiness,
  getActiveAiProfile,
  isAiVaultLocked,
  isHttpOrigin,
  isProfileReady,
  loadAiConfig,
  saveAiConfigAsync,
  type AiConfigState,
  type AiModelCapability,
  type AiProfile,
} from '@/engine/ai-config';
import {
  AiClientError,
  classifyAiError,
  hydrateMultimodalMessages,
  probeModelContextMetadata,
  redactSecrets,
  streamAiChat,
  type AiChatMessage,
  type AiTransportEvent,
} from '@/engine/ai-client';
import {
  buildDegradedCompactionPayload,
  detectRepeatAskStall,
  runAiCompaction,
} from '@/engine/ai-compaction';
import {
  AI_MEMORY_KIND_LABELS,
  buildMemoryDistillPrompt,
  containsSecretOrPii,
  parseDistilledMemoryDrafts,
  runTrackBMemoryPipeline,
  sanitizeMemoryText,
  type AiMemoryDraft,
} from '@/engine/ai-memory';
import {
  DEFAULT_PROMPT_MODE_ID,
  getPromptModeById,
  interpolatePromptTemplate,
  loadAiStyleSliders,
  saveAiStyleSliders,
  type AiPromptMode,
  type AiStyleSliders,
} from '@/engine/ai-prompts';
import {
  detectVisualIntent,
  resolveModelCapabilityMatrix,
  supportsOpenAiFunctionTools,
  supportsProviderNativeSearch,
} from '@/engine/ai-capabilities';
import {
  buildVisualStandardsTurnContext,
  loadVisualStyleHint,
  sanitizeUntrustedContextBlock,
} from '@/engine/ai-visual-standards';
import {
  IncrementalProtocolIsolator,
  formatCanonicalImageDirectiveMarker,
  formatMalformedImageDirectiveMarker,
  stripTaskProtocols,
} from '@/engine/ai-task-protocol';
import { resolveEffectiveImageGenConfig } from '@/engine/ai-image';
import { aiImageTaskManager } from '@/engine/ai-image-task-manager';
import {
  MAX_SEARCH_ROUNDS,
  WEB_SEARCH_TOOL_DEF,
  formatWebSearchContextBlock,
  isTierBSearchReady,
  resolveSearchExecutionPlan,
  resolveSearchQueryWithOptionalRewrite,
  runTierBWebSearch,
  validateWebSearchToolCall,
} from '@/engine/ai-search';
import {
  appendMentionChip,
  expandCustomMacroTemplate,
  parseLeadingSlashMacros,
  type ComposerMentionChip,
} from '@/engine/ai-macros';
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  processUserAttachmentFile,
  type PendingAttachmentItem,
} from '@/engine/file-attachments';
import {
  applyDialLevelToProfile,
  loadSavedModelThinkingLevel,
  resolveThinkingCapability,
  saveModelThinkingLevel,
  type ThinkingCapabilityInfo,
  type ThinkingDialLevel,
} from '@/engine/ai-thinking';
import {
  MAX_KB_READ_CHARS,
  MAX_KB_TOOL_ROUNDS,
  MAX_PARALLEL_KB_READS_PER_ROUND,
  MAX_TOOL_RESULT_CHARS_PER_TURN,
  MAX_TOTAL_TOOL_ROUNDS,
  SourceCitationRegistry,
  buildAiRagContext,
  buildFrozenOpenAiTools,
  buildStableSystemPrompt,
  buildTurnStyleInstructionBlock,
  computeFrozenSystemPromptMeta,
  evaluateCrossToolExfiltrationFirewall,
  executeKbReadTool,
  executeKbSearchTool,
  runPrecisionRetrievalPipeline,
  validateKbToolCall,
  type PrecisionRetrievalResult,
} from '@/engine/ai-rag';
import { buildUserNotePassageChunks } from '@/engine/rag-chunks';
import {
  getStudyColorShortLabel,
  normalizeStudyColor,
} from '@/lib/annotation-colors';
import {
  buildHistoryWindow,
  prunePreBoundaryCachePayloads,
  useAiWorkspace,
} from '@/engine/ai-store';
import { isLocalFileOnlyActive } from '@/engine/local-file-mount';
import {
  GLOBAL_MEMORY_COURSE_ID,
  compactAiThreadReasoning,
  upsertAiThread,
  type AiFrozenToolRound,
  type AiMemoryKind,
  type AiMessageAttachmentRef,
  type AiMessageErrorInfo,
  type AiMessageRecord,
  type AiQuotedExcerpt,
  type AiThreadRecord,
  type AiToolCall,
} from '@/engine/db';
import {
  ensureCardShowsLang,
  revealConceptAnnotation,
  useStudy,
  type AiContextSeed,
} from '@/engine/study-context';
import {
  MAX_PENDING_QUOTES,
  appendPendingQuote,
  buildAiQaOutline,
  formatUserMessageForModel,
  resolveDefaultAnnotationTarget,
  searchAiThreadMessages,
  type AiThreadSearchMatch,
} from '@/lib/ai-thread-nav';
import {
  computeBudgetBuckets,
  computeDualCacheMetrics,
  estimateTextTokens,
  inferModelContextLimit,
} from '@/lib/context-metrics';
import { masteryToScore } from '@/lib/mastery';
import { useAnchoredPopover } from '@/hooks/useAnchoredPopover';
import { useI18n } from '@/lib/i18n';
import {
  BUILT_IN_MODE_EN,
  COMPOSER_DEFAULT_HEIGHT,
  DEFAULT_QUICK_CHIPS,
  ERROR_DRILL_QUICK_CHIPS,
  MEMORY_KIND_LABELS_EN,
  buildInspectorDetail,
  buildPersistedDiagnosticsSummary,
  clampComposerHeight,
  collectSecretsForRedaction,
  computePrefixFingerprint,
  computeTurnCacheDiagnosis,
  defaultMemoryKindForPromptMode,
  deriveThreadTitleFromPrompt,
  extractTakeawayForMemory,
  formatReplyForConceptNote,
  loadComposerHeight,
  mapStreamTelemetryToRecord,
  prepareFrozenTurnWirePayloads,
  resolveTurnSelectionAnchors,
  saveComposerHeight,
  shouldRebuildFrozenSystemPrompt,
  waitAndPulseAnnotationInDom,
  type ActiveStreamSession,
  type AnswerSelectionPopoverState,
  type InlineAnnotationDraftState,
  type InlineMemoryDraftState,
  type SavedAnnotationFeedback,
  type StreamingViewState,
  type TurnInspectorDetail,
  type TurnSearchMode,
} from './helpers';

export function useAiTutorController() {
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';
  const {
    activeCourse,
    searchEngine,
    languageMode,
    activeConceptId,
    route,
    navigate,
    getConceptNote,
    getConceptAnnotations,
    addConceptAnnotation,
    saveConceptMnemonic,
    addCustomFsrsCard,
    conceptProgress,
    getConceptStatus,
    getConceptFlag,
    getExamDraft,
    examAttempts,
    wrongItems,
    fsrsCards,
    recordAiConceptAsk,
    markConceptWeakness,
    resolveConceptWeakness,
    aiContextSeed,
    consumeAiSeedExcerpt,
    clearAiContextSeed,
    openAiTutor,
    openConceptDrawer,
    openConceptAnnotationsDrawer,
    closeRightPanel,
    jumpToCitationSource,
    drawerConceptId,
    drawerOpen,
    rightPanelTab,
    customMacros,
    promptManagerOpen,
    openPromptManager,
    closePromptManager,
    aiSettingsOpen,
    aiSettingsInitialTab,
    openAiSettings,
    setAiSettingsOpen,
    showToast,
  } = useStudy();

  const courseId = activeCourse.meta.id;
  const [config, setConfig] = useState<AiConfigState>(() => loadAiConfig());
  const settingsOpen = aiSettingsOpen;
  const settingsInitialTab = aiSettingsInitialTab;
  const setSettingsOpen = setAiSettingsOpen;
  const openSettingsAtTab = useCallback(
    (tab: 'connection' | 'models' | 'thinking' | 'media_rag' | 'transport') => {
      openAiSettings(tab);
    },
    [openAiSettings],
  );
  const [memoryDrawerOpen, setMemoryDrawerOpen] = useState(false);
  const setPromptManagerOpen = useCallback(
    (open: boolean) => {
      if (open) openPromptManager('agents');
      else closePromptManager();
    },
    [openPromptManager, closePromptManager],
  );

  // Draggable resizable composer height + collapsible seed quote preview
  const [composerHeight, setComposerHeight] = useState<number>(() => loadComposerHeight());
  const [isResizingComposer, setIsResizingComposer] = useState(false);
  const [seedQuoteExpanded, setSeedQuoteExpanded] = useState(false);
  const composerResizeRef = useRef<{
    startY: number;
    startHeight: number;
    latestHeight: number;
  } | null>(null);

  useEffect(() => {
    setSeedQuoteExpanded(false);
  }, [aiContextSeed?.nonce, aiContextSeed?.selectedText]);

  useEffect(() => {
    if (!isResizingComposer) return;
    const onPointerMove = (ev: PointerEvent) => {
      const drag = composerResizeRef.current;
      if (!drag) return;
      const deltaY = drag.startY - ev.clientY;
      const next = clampComposerHeight(drag.startHeight + deltaY);
      drag.latestHeight = next;
      setComposerHeight(next);
    };
    const finishResize = () => {
      const drag = composerResizeRef.current;
      if (drag) {
        saveComposerHeight(drag.latestHeight);
      }
      composerResizeRef.current = null;
      setIsResizingComposer(false);
    };
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finishResize);
    window.addEventListener('pointercancel', finishResize);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishResize);
      window.removeEventListener('pointercancel', finishResize);
    };
  }, [isResizingComposer]);

  const handleComposerResizePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore pointer capture issues in synthetic tests
      }
      composerResizeRef.current = {
        startY: e.clientY,
        startHeight: composerHeight,
        latestHeight: composerHeight,
      };
      setIsResizingComposer(true);
    },
    [composerHeight],
  );

  const handleComposerResizeReset = useCallback(() => {
    setComposerHeight(COMPOSER_DEFAULT_HEIGHT);
    saveComposerHeight(COMPOSER_DEFAULT_HEIGHT);
  }, []);

  const handleComposerResizeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setComposerHeight((prev) => {
          const next = clampComposerHeight(prev + 16);
          saveComposerHeight(next);
          return next;
        });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setComposerHeight((prev) => {
          const next = clampComposerHeight(prev - 16);
          saveComposerHeight(next);
          return next;
        });
      } else if (e.key === 'Home' || e.key === '0') {
        e.preventDefault();
        handleComposerResizeReset();
      }
    },
    [handleComposerResizeReset],
  );

  const getModeLabel = useCallback(
    (mode: AiPromptMode) => (isEn && BUILT_IN_MODE_EN[mode.id] ? BUILT_IN_MODE_EN[mode.id].label : mode.label),
    [isEn],
  );

  const getModeDescription = useCallback(
    (mode: AiPromptMode) =>
      isEn && BUILT_IN_MODE_EN[mode.id] ? BUILT_IN_MODE_EN[mode.id].description : mode.description,
    [isEn],
  );

  const getMemoryKindLabel = useCallback(
    (kind: AiMemoryKind) => (isEn ? MEMORY_KIND_LABELS_EN[kind] : AI_MEMORY_KIND_LABELS[kind]),
    [isEn],
  );

  const getConceptDisplayTitle = useCallback(
    (cid: string) => {
      const rec = activeCourse.concepts[cid];
      if (!rec) return cid;
      return pickText({ en: rec.concept.titleEn, zh: rec.concept.titleZh }, cid);
    },
    [activeCourse.concepts, pickText],
  );

  // Adaptive Cherry-Studio-style dual-layer sidebar collapse state machine
  // (< 680px: 248px slide-over overlay; >= 680px: 216px docked left pane)
  const panelContainerRef = useRef<HTMLDivElement>(null);
  const [panelWidth, setPanelWidth] = useState<number>(480);
  const isWideSidebarLayout = panelWidth >= 680;
  const [sidebarPersistedOpen, setSidebarPersistedOpen] = useState<boolean>(() => {
    try {
      if (typeof window === 'undefined') return true;
      const raw = window.localStorage.getItem('scholarkit:ai-sidebar-open:v1');
      return raw === null ? true : raw === '1';
    } catch {
      return true;
    }
  });
  const [threadPopoverOpen, setThreadPopoverOpen] = useState(false);

  useEffect(() => {
    const el = panelContainerRef.current;
    if (!el || rightPanelTab !== 'ai') return;
    let rafId: number | null = null;
    const commitWidth = (rawW: number) => {
      const w = Math.round(rawW);
      if (w <= 0) return;
      setPanelWidth((prev) => (Math.abs(prev - w) >= 8 ? w : prev));
    };
    commitWidth(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const last = entries[entries.length - 1];
      if (!last) return;
      const w = last.contentRect.width;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        commitWidth(w);
      });
    });
    ro.observe(el);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [rightPanelTab]);

  const toggleSidebar = useCallback(() => {
    if (isWideSidebarLayout) {
      setSidebarPersistedOpen((prev) => {
        const next = !prev;
        try {
          window.localStorage.setItem('scholarkit:ai-sidebar-open:v1', next ? '1' : '0');
        } catch {
          // ignore
        }
        return next;
      });
    } else {
      setThreadPopoverOpen((prev) => !prev);
    }
  }, [isWideSidebarLayout]);

  const isSidebarVisible = isWideSidebarLayout ? sidebarPersistedOpen : threadPopoverOpen;

  // Orthogonal Agent style sliders
  const [styleSliders, setStyleSliders] = useState<AiStyleSliders>(() => loadAiStyleSliders());

  const updateStyleSlider = useCallback((key: keyof AiStyleSliders, value: 1 | 2 | 3) => {
    setStyleSliders((prev) => saveAiStyleSliders({ ...prev, [key]: value }));
  }, []);

  // v4.1 Composer attachments, @mention chips, one-shot web search toggle, vision guard & /memory undo
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachmentItem[]>([]);
  const [processingAttachment, setProcessingAttachment] = useState(false);
  const [pendingMentions, setPendingMentions] = useState<ComposerMentionChip[]>([]);
  // v4.7: 3-state per-turn / per-session web search mode (`auto | force_once | off`)
  const [turnSearchMode, setTurnSearchMode] = useState<TurnSearchMode>(() =>
    loadAiConfig().webSearch?.enabled === false ? 'off' : 'auto',
  );
  const turnSearchEnabled = turnSearchMode === 'force_once';
  const setTurnSearchEnabled = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setTurnSearchMode((prev) => {
      const resolved = typeof next === 'function' ? next(prev === 'force_once') : next;
      return resolved ? 'force_once' : 'auto';
    });
  }, []);
  // Tracks thread IDs whose system prompt / prefix was explicitly rebuilt (role change / compact / refresh)
  const prefixRebuiltThreadsRef = useRef<Set<string>>(new Set());
  const [visionGuardPrompt, setVisionGuardPrompt] = useState<{
    rawText: string;
    modelName: string;
    imageCount: number;
  } | null>(null);
  const [lastSlashMemoryUndo, setLastSlashMemoryUndo] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const slashMemoryUndoTimerRef = useRef<number | null>(null);
  // Tracks which aiContextSeed.nonce already consumed its one-shot enableDraw/enableSearch flags
  const consumedSeedActionNonceRef = useRef<number | null>(null);

  // Deleted-thread 5s undo state
  const [deletedThreadUndo, setDeletedThreadUndo] = useState<AiThreadRecord | null>(null);
  const deletedThreadUndoTimerRef = useRef<number | null>(null);

  // Track B session-boundary background distillation debounce map (threadId -> lastDistillMs)
  const lastAutoDistillAtRef = useRef<Map<string, number>>(new Map());
  const autoDistillRunningRef = useRef<boolean>(false);

  // Top bar popovers & thread navigation / search
  const [threadSearch, setThreadSearch] = useState('');
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [modelSwitcherOpen, setModelSwitcherOpen] = useState(false);
  const [modelSwitcherSearch, setModelSwitcherSearch] = useState('');
  const [qaOutlineOpen, setQaOutlineOpen] = useState(false);
  const [qaOutlineFilter, setQaOutlineFilter] = useState('');
  const [inThreadSearchOpen, setInThreadSearchOpen] = useState(false);
  const [inThreadSearchQuery, setInThreadSearchQuery] = useState('');
  const [activeSearchMatchIdx, setActiveSearchMatchIdx] = useState(0);
  const [locatedMessageId, setLocatedMessageId] = useState<string | null>(null);
  const [forcedReasoningOpenIds, setForcedReasoningOpenIds] = useState<
    Record<string, boolean>
  >({});
  const [showScrollJumpPill, setShowScrollJumpPill] = useState(false);

  // Cross-chapter pin popover
  const [pinPopoverOpen, setPinPopoverOpen] = useState(false);
  const [pinSearch, setPinSearch] = useState('');

  // Turn ergonomics states
  const [activePromptModeId, setActivePromptModeId] = useState<string>(DEFAULT_PROMPT_MODE_ID);
  const [input, setInput] = useState('');
  const [streamingView, setStreamingView] = useState<StreamingViewState | null>(null);
  const [transportEvent, setTransportEvent] = useState<AiTransportEvent | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [annotatedMessageId, setAnnotatedMessageId] = useState<string | null>(null);
  const [savedAnnotationsByMsg, setSavedAnnotationsByMsg] = useState<
    Record<string, SavedAnnotationFeedback>
  >({});
  const [inlineAnnotationDraft, setInlineAnnotationDraft] =
    useState<InlineAnnotationDraftState | null>(null);
  const [savingAnnotation, setSavingAnnotation] = useState(false);
  const [answerSelection, setAnswerSelection] =
    useState<AnswerSelectionPopoverState | null>(null);
  const [pendingQuotes, setPendingQuotes] = useState<AiQuotedExcerpt[]>([]);
  const [inlineMemoryDraft, setInlineMemoryDraft] = useState<InlineMemoryDraftState | null>(null);
  const [savingInlineMemory, setSavingInlineMemory] = useState(false);

  // Per-turn edit / switch-model / telemetry states
  const [editingUserTurnId, setEditingUserTurnId] = useState<string | null>(null);
  const [editingUserTurnText, setEditingUserTurnText] = useState('');
  const [switchModelTurnId, setSwitchModelTurnId] = useState<string | null>(null);
  const [openTelemetryId, setOpenTelemetryId] = useState<string | null>(null);

  const [isDistilling, setIsDistilling] = useState(false);
  const [pendingDistillDrafts, setPendingDistillDrafts] = useState<AiMemoryDraft[]>([]);

  // Context window monitor, structured compaction & L1 repeat-ask stall states
  const [contextPopoverOpen, setContextPopoverOpen] = useState(false);
  const [isCompacting, setIsCompacting] = useState<'llm' | 'local' | null>(null);
  const [dismissedCompactAtCount, setDismissedCompactAtCount] = useState<number | null>(null);
  const [expandedAnchorIds, setExpandedAnchorIds] = useState<Record<string, boolean>>({});
  const [warmthNowMs, setWarmthNowMs] = useState<number>(() => Date.now());
  const [stallAddToWeakness, setStallAddToWeakness] = useState(true);
  const [stallBoostFsrs, setStallBoostFsrs] = useState(true);
  const [stallLowerMasteryTo2, setStallLowerMasteryTo2] = useState(false);
  const [dismissedStallKey, setDismissedStallKey] = useState<string | null>(null);
  const [confirmedStallKey, setConfirmedStallKey] = useState<string | null>(null);
  const probedContextKeysRef = useRef<Set<string>>(new Set());
  const [autoWeaknessApplied, setAutoWeaknessApplied] = useState<{
    key: string;
    conceptId: string;
    titleZh: string;
  } | null>(null);
  const autoWeaknessTriggeredRef = useRef<Set<string>>(new Set());

  const contextPopover = useAnchoredPopover({
    open: contextPopoverOpen,
    onOpenChange: setContextPopoverOpen,
    preferredWidth: 360,
    minWidth: 296,
    estimatedHeight: 420,
    listChromeHeight: 160,
    align: 'start',
  });

  const workspace = useAiWorkspace(courseId, config.storageMode);

  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const topBarRef = useRef<HTMLDivElement>(null);
  const pinPopoverRef = useRef<HTMLDivElement>(null);
  const answerSelPopoverRef = useRef<HTMLDivElement>(null);
  const annotationFormRef = useRef<HTMLFormElement | null>(null);
  const inThreadSearchInputRef = useRef<HTMLInputElement | null>(null);
  const locateTimerRef = useRef<number | null>(null);
  const pendingOpenThreadIdRef = useRef<string | null>(null);
  const userScrolledUpRef = useRef(false);
  const lastHandledNonceRef = useRef<number | null>(null);
  const activeStreamRef = useRef<ActiveStreamSession | null>(null);
  // BUG-15 FIX: Track active compaction AbortController so switching threads / unmounting cancels in-flight compaction cleanly
  const compactionAbortRef = useRef<AbortController | null>(null);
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

  const currentModuleConceptIds = useMemo(() => {
    if (route.view !== 'module') return [];
    return activeCourse.modules.find((m) => m.meta.id === route.moduleId)?.conceptIds ?? [];
  }, [route, activeCourse.modules]);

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
    const pills: Array<{ key: string; label: string }> = [];
    if (activeProfile.maxTokens === -1) {
      pills.push({ key: 'max-tokens', label: isEn ? 'Unlimited tokens' : '不限 Token' });
    }
    if (activeProfile.thinkingMode === 'disabled') {
      pills.push({ key: 'thinking', label: isEn ? 'Thinking off' : '思考关' });
    } else if (activeProfile.thinkingMode === 'enabled') {
      pills.push({
        key: 'thinking',
        label:
          activeProfile.thinkingBudget != null
            ? isEn
              ? `Think ${activeProfile.thinkingBudget}`
              : `思考 ${activeProfile.thinkingBudget}`
            : isEn
              ? 'Thinking on'
              : '思考开',
      });
    } else if (activeProfile.thinkingBudget != null) {
      pills.push({
        key: 'thinking',
        label: isEn
          ? `Think ${activeProfile.thinkingBudget}`
          : `思考 ${activeProfile.thinkingBudget}`,
      });
    }
    if (
      (activeProfile.provider === 'openai-compatible' ||
        activeProfile.provider === 'openai-responses') &&
      activeProfile.reasoningEffort
    ) {
      pills.push({
        key: 'effort',
        label: `effort: ${activeProfile.reasoningEffort}`,
      });
    }
    return pills;
  }, [activeProfile, isEn]);

  // Quick model switcher catalog across all saved profiles
  const quickModelGroups = useMemo(() => {
    const q = modelSwitcherSearch.trim().toLowerCase();
    return config.profiles
      .map((profile) => {
        const seen = new Set<string>();
        const entries: Array<{ id: string; capabilities?: AiModelCapability[] }> = [];
        if (profile.model.trim()) {
          seen.add(profile.model.trim());
          const found = (profile.models ?? []).find((m) => m.id === profile.model.trim());
          entries.push({
            id: profile.model.trim(),
            capabilities: found?.capabilities,
          });
        }
        for (const m of profile.models ?? []) {
          if (!m.id || seen.has(m.id)) continue;
          seen.add(m.id);
          entries.push({ id: m.id, capabilities: m.capabilities });
        }
        const filtered = q
          ? entries.filter(
              (m) =>
                m.id.toLowerCase().includes(q) ||
                profile.name.toLowerCase().includes(q) ||
                PROVIDER_LABEL[profile.provider].toLowerCase().includes(q) ||
                (m.capabilities ?? []).some((cap) => cap.toLowerCase().includes(q)) ||
                (q.includes('推理') && (m.capabilities ?? []).includes('reasoning')) ||
                (q.includes('视觉') && (m.capabilities ?? []).includes('vision')) ||
                (q.includes('免费') && (m.capabilities ?? []).includes('free')),
            )
          : entries;
        return { profile, models: filtered };
      })
      .filter((group) => group.models.length > 0);
  }, [config.profiles, modelSwitcherSearch]);

  const handleQuickSelectModel = useCallback(
    (profileId: string, modelId: string) => {
      const target = config.profiles.find((p) => p.id === profileId);
      if (!target) return;
      const modelEntry = (target.models ?? []).find((m) => m.id === modelId) ?? null;
      const savedLevel = loadSavedModelThinkingLevel(profileId, modelId);
      const nextConfig: AiConfigState = {
        ...config,
        activeProfileId: profileId,
        profiles: config.profiles.map((p) => {
          if (p.id !== profileId) return p;
          let updated: AiProfile = { ...p, model: modelId };
          if (savedLevel) {
            const cap = resolveThinkingCapability(updated, modelEntry);
            if (!cap.disabled) {
              updated = applyDialLevelToProfile(updated, savedLevel, cap);
            }
          }
          return updated;
        }),
      };
      setConfig(nextConfig);
      void saveAiConfigAsync(nextConfig).then((saved) => setConfig(saved));
      setModelSwitcherSearch('');
      showToast(
        isEn
          ? `Switched to ${target.name} · ${modelId}`
          : `已切换至 ${target.name} · ${modelId}`,
      );
    },
    [config, isEn, showToast],
  );

  const handleSelectThinkingDialLevel = useCallback(
    (level: ThinkingDialLevel, cap: ThinkingCapabilityInfo) => {
      if (cap.disabled) return;
      const updatedActive = applyDialLevelToProfile(activeProfile, level, cap);
      saveModelThinkingLevel(activeProfile.id, activeProfile.model, level);
      const nextConfig: AiConfigState = {
        ...config,
        profiles: config.profiles.map((p) =>
          p.id === activeProfile.id ? updatedActive : p,
        ),
      };
      setConfig(nextConfig);
      void saveAiConfigAsync(nextConfig).then((saved) => setConfig(saved));
    },
    [activeProfile, config],
  );

  // Idempotent single-write finalizer for active streaming session (P0-3: persist BEFORE clearing streamingView!)
  const finalizeStreamSession = useCallback(
    async (
      session: ActiveStreamSession,
      options?: { error?: string; errorInfo?: AiMessageErrorInfo; aborted?: boolean },
    ) => {
      if (session.finalized) return;
      session.finalized = true;

      const flushed = session.isolator.finalize();
      if (flushed.proseDelta) {
        session.content += flushed.proseDelta;
      }
      for (const completed of flushed.completedTasks) {
        if (completed.directive) {
          const sig = `${completed.directive.aspectRatio}::${completed.directive.prompt.replace(/\s+/g, ' ').trim().toLowerCase()}`;
          const occ = session.streamSlotSigCounts.get(sig) ?? 0;
          session.streamSlotSigCounts.set(sig, occ + 1);
          const slotSuffix = occ > 0 ? `occ-${occ}` : undefined;
          aiImageTaskManager.enqueueFromStream({
            directive: completed.directive,
            slotSuffix,
            threadId: session.threadId,
            messageId: session.assistantMessageId,
            slotIndex: completed.slotIndex,
            allowAutoImageGenThisTurn: session.visualDecision.allowAutoImageGenThisTurn,
            graceMs: session.visualDecision.autoImageGraceMs,
            threadDisableImageGen: session.threadDisableImageGen,
          });
          const marker = formatCanonicalImageDirectiveMarker(completed.directive);
          session.content = session.content.trimEnd()
            ? `${session.content.trimEnd()}\n\n${marker}\n\n`
            : `${marker}\n\n`;
        }
      }
      for (const malformed of flushed.malformedTasks) {
        aiImageTaskManager.registerMalformedTask({
          threadId: session.threadId,
          messageId: session.assistantMessageId,
          slotIndex: malformed.slotIndex,
          rawPayload: malformed.rawPayload,
          errorReason: malformed.errorReason || 'Unclosed image_gen task',
        });
        const malMarker = formatMalformedImageDirectiveMarker(
          malformed.rawPayload,
          malformed.errorReason || 'Unclosed image_gen task',
          malformed.slotIndex,
        );
        session.content = session.content.trimEnd()
          ? `${session.content.trimEnd()}\n\n${malMarker}\n\n`
          : `${malMarker}\n\n`;
      }

      const rawContent = session.content;
      const rawReasoning = session.reasoning;
      const safeError = options?.error
        ? redactSecrets(options.error, session.apiKeysToRedact)
        : undefined;
      const safeErrorInfo: AiMessageErrorInfo | undefined = options?.errorInfo
        ? {
            ...options.errorInfo,
            detail: redactSecrets(options.errorInfo.detail, session.apiKeysToRedact),
          }
        : undefined;

      let finalContent = redactSecrets(rawContent, session.apiKeysToRedact);
      if (!finalContent.trim() && !safeError && !safeErrorInfo) {
        finalContent = options?.aborted
          ? '（已停止生成）'
          : rawReasoning.trim()
            ? '（仅返回思考过程，未生成最终回答）'
            : '（未收到模型文本回复）';
      }

      const finalReasoning = rawReasoning.trim()
        ? redactSecrets(rawReasoning, session.apiKeysToRedact)
        : undefined;

      const assistantRecord: AiMessageRecord = {
        id: session.assistantMessageId,
        role: 'assistant',
        kind: 'message',
        content: finalContent,
        modelName: session.modelName,
        providerLabel: session.providerLabel,
        ...(session.telemetry ? { telemetry: session.telemetry } : {}),
        ...(finalReasoning ? { reasoning: finalReasoning } : {}),
        citedConcepts: session.citedConcepts,
        ...(session.sourceCitations.length > 0
          ? { sourceCitations: session.sourceCitations }
          : {}),
        ...(session.webCitations.length > 0 ? { webCitations: session.webCitations } : {}),
        ...(session.webMediaCatalog.length > 0
          ? { webMediaCatalog: session.webMediaCatalog }
          : {}),
        ...(session.searchMeta ? { searchMeta: session.searchMeta } : {}),
        ...(session.retrievalMeta
          ? {
              retrievalMeta: session.retrievalMeta,
              retrievalTelemetry: session.retrievalMeta,
            }
          : {}),
        ...(session.kbToolTrace.length > 0 ? { kbToolTrace: session.kbToolTrace } : {}),
        ...(session.frozenToolExchange && session.frozenToolExchange.length > 0
          ? { frozenToolExchange: session.frozenToolExchange }
          : {}),
        ...(session.cacheDiagnosis ? { cacheDiagnosis: session.cacheDiagnosis } : {}),
        injectedMemoryIds: session.injectedMemoryIds,
        promptModeId: session.promptModeId,
        diagnosticsSummary: session.diagnosticsSummary,
        ...(safeError ? { error: safeError } : {}),
        ...(safeErrorInfo ? { errorInfo: safeErrorInfo } : {}),
        createdAt: session.createdAt,
      };

      inspectorDetailMapRef.current.set(session.assistantMessageId, session.inspectorDetail);
      if (inspectorDetailMapRef.current.size > 80) {
        const oldestKey = inspectorDetailMapRef.current.keys().next().value;
        if (oldestKey) inspectorDetailMapRef.current.delete(oldestKey);
      }

      // P0-3 FIX: Persist assistantRecord into thread state FIRST before clearing `streamingView`
      const updated = await updateThreadRef.current(session.threadId, (prev) => {
        if (prev.messages.some((m) => m.id === assistantRecord.id)) return prev;
        return {
          ...prev,
          messages: [...prev.messages, assistantRecord],
          updatedAt: Date.now(),
        };
      });

      if (!updated && isPersistenceEnabledRef.current && !isLocalFileOnlyActive()) {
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

      if (activeStreamRef.current === session) {
        activeStreamRef.current = null;
        setStreamingView(null);
        setTransportEvent(null);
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

  // Reload AI config when updated externally; abort in-flight streams on vault lock/reset
  useEffect(() => {
    const syncConfig = () => setConfig(loadAiConfig());
    const onVaultReset = () => {
      abortAndPersistActiveStream();
      setConfig(loadAiConfig());
    };
    window.addEventListener(AI_CONFIG_CHANGE_EVENT, syncConfig);
    window.addEventListener(AI_VAULT_RESET_EVENT, onVaultReset);
    window.addEventListener('storage', syncConfig);
    return () => {
      window.removeEventListener(AI_CONFIG_CHANGE_EVENT, syncConfig);
      window.removeEventListener(AI_VAULT_RESET_EVENT, onVaultReset);
      window.removeEventListener('storage', syncConfig);
    };
  }, [abortAndPersistActiveStream]);

  // Abort & persist partial content cleanly when switching course
  useEffect(() => {
    setInput('');
    setThreadPopoverOpen(false);
    setModelSwitcherOpen(false);
    setQaOutlineOpen(false);
    setQaOutlineFilter('');
    setInThreadSearchOpen(false);
    setInThreadSearchQuery('');
    setActiveSearchMatchIdx(0);
    setLocatedMessageId(null);
    setForcedReasoningOpenIds({});
    setShowScrollJumpPill(false);
    setPinPopoverOpen(false);
    setPinSearch('');
    setRenamingThreadId(null);
    setInlineMemoryDraft(null);
    setInlineAnnotationDraft(null);
    setSavedAnnotationsByMsg({});
    setAnswerSelection(null);
    setPendingQuotes([]);
    setPendingMentions([]);
    setVisionGuardPrompt(null);
    setEditingUserTurnId(null);
    setSwitchModelTurnId(null);
    setOpenTelemetryId(null);
    setPendingDistillDrafts([]);
    userScrolledUpRef.current = false;
    lastHandledNonceRef.current = null;
    consumedSeedActionNonceRef.current = null;

    return () => {
      abortAndPersistActiveStream();
      compactionAbortRef.current?.abort();
      compactionAbortRef.current = null;
      inspectorDetailMapRef.current.clear();
    };
  }, [courseId, abortAndPersistActiveStream]);

  useEffect(() => {
    return () => {
      if (locateTimerRef.current !== null) {
        window.clearTimeout(locateTimerRef.current);
      }
      if (deletedThreadUndoTimerRef.current !== null) {
        window.clearTimeout(deletedThreadUndoTimerRef.current);
      }
      compactionAbortRef.current?.abort();
      compactionAbortRef.current = null;
    };
  }, []);

  // Abort & persist partial content if user closes the right drawer mid-stream
  useEffect(() => {
    if (!drawerOpen && activeStreamRef.current) {
      abortAndPersistActiveStream();
    }
    if (!drawerOpen) {
      setAnswerSelection(null);
      setPinPopoverOpen(false);
      setModelSwitcherOpen(false);
      setQaOutlineOpen(false);
      setSwitchModelTurnId(null);
    }
  }, [drawerOpen, abortAndPersistActiveStream]);

  // Sync active prompt mode when switching threads
  useEffect(() => {
    if (compactionAbortRef.current) {
      compactionAbortRef.current.abort();
      compactionAbortRef.current = null;
    }
    if (workspace.activeThread?.promptModeId) {
      setActivePromptModeId(workspace.activeThread.promptModeId);
    }
    setAnswerSelection(null);
    setPendingQuotes([]);
    setInlineAnnotationDraft(null);
    setSavedAnnotationsByMsg({});
    setQaOutlineOpen(false);
    setQaOutlineFilter('');
    setActiveSearchMatchIdx(0);
    setLocatedMessageId(null);
    setForcedReasoningOpenIds({});
    setShowScrollJumpPill(false);
    setEditingUserTurnId(null);
    setSwitchModelTurnId(null);
    setOpenTelemetryId(null);
  }, [workspace.activeThreadId]);

  // Close top bar popovers (Q&A outline & narrow thread overlay) on outside click or Escape.
  // Note: ComposerModelSwitcher manages its own outside-click & Escape lifecycle via containerRef.
  useEffect(() => {
    if (!threadPopoverOpen && !qaOutlineOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (topBarRef.current?.contains(target)) return;
      if (target?.closest('[data-testid="ai-topic-sidebar"]')) {
        setQaOutlineOpen(false);
        return;
      }
      setThreadPopoverOpen(false);
      setQaOutlineOpen(false);
      setRenamingThreadId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setThreadPopoverOpen(false);
        setQaOutlineOpen(false);
        setRenamingThreadId(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [threadPopoverOpen, qaOutlineOpen]);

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

  // Dismiss floating AI-answer selection dual-action popover on outside click or Escape
  useEffect(() => {
    if (!answerSelection) return;
    const onPointerDown = (e: PointerEvent) => {
      if (answerSelPopoverRef.current?.contains(e.target as Node)) return;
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

  // Combine persisted messages + current streaming assistant reply
  const displayedMessages = useMemo<Array<AiMessageRecord & { streaming?: boolean }>>(() => {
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

  const persistedThreadMessages = workspace.activeThread?.messages ?? [];

  // Live active history window (strictly Append-Only after latest boundary; provider-aware tool replay)
  const activeHistoryWindow = useMemo(
    () =>
      buildHistoryWindow(persistedThreadMessages, config.contextDepth, {
        supportsToolReplay: supportsOpenAiFunctionTools(activeProfile),
      }),
    [persistedThreadMessages, config.contextDepth, activeProfile],
  );

  const activeCompactionAnchorMsg = useMemo(() => {
    if (!activeHistoryWindow.activeCompactionAnchorId) return null;
    return (
      persistedThreadMessages.find(
        (m) => m.id === activeHistoryWindow.activeCompactionAnchorId,
      ) ?? null
    );
  }, [persistedThreadMessages, activeHistoryWindow.activeCompactionAnchorId]);

  const dualCacheMetrics = useMemo(
    () => computeDualCacheMetrics(persistedThreadMessages, warmthNowMs),
    [persistedThreadMessages, warmthNowMs],
  );

  // Refresh 5-min prefix cache warmth countdown only when popover is open & warm
  useEffect(() => {
    if (!contextPopoverOpen) return;
    setWarmthNowMs(Date.now());
    if (!dualCacheMetrics.warmth.isWarm) return;
    const timer = window.setInterval(() => {
      setWarmthNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [contextPopoverOpen, dualCacheMetrics.warmth.isWarm, persistedThreadMessages.length]);

  const latestAssistantTelemetry = useMemo(() => {
    for (let i = persistedThreadMessages.length - 1; i >= 0; i--) {
      const m = persistedThreadMessages[i];
      if (
        m.role === 'assistant' &&
        m.kind !== 'context_divider' &&
        m.kind !== 'compaction_anchor' &&
        !m.error &&
        !m.errorInfo &&
        m.telemetry
      ) {
        return m.telemetry;
      }
    }
    return null;
  }, [persistedThreadMessages]);

  const contextMonitorMetrics = useMemo(() => {
    const measuredCtx = (activeProfile.models ?? []).find(
      (m) => m.id.trim() === activeProfile.model.trim(),
    )?.contextWindow;
    const modelLimitInfo = inferModelContextLimit(
      activeProfile.model,
      activeProfile.contextWindowOverride,
      measuredCtx,
    );
    // B7: Unify conversation budget strictly to the model's real context window (72% warn / 85% auto-compact)
    const effectiveBudgetTokens = modelLimitInfo.limitTokens;

    // Find latest boundary index to inspect post-boundary telemetry cleanly
    let lastBoundaryIdx = -1;
    for (let i = persistedThreadMessages.length - 1; i >= 0; i--) {
      const k = persistedThreadMessages[i]?.kind;
      if (k === 'context_divider' || k === 'compaction_anchor') {
        lastBoundaryIdx = i;
        break;
      }
    }
    const postBoundaryMsgs =
      lastBoundaryIdx >= 0
        ? persistedThreadMessages.slice(lastBoundaryIdx + 1)
        : persistedThreadMessages;

    let latestPostBoundaryAssistant: AiMessageRecord | null = null;
    for (let i = postBoundaryMsgs.length - 1; i >= 0; i--) {
      const m = postBoundaryMsgs[i];
      if (m.role === 'assistant' && !m.error && !m.errorInfo) {
        latestPostBoundaryAssistant = m;
        break;
      }
    }

    const systemTokens =
      estimateTextTokens(
        `${activePromptMode.systemInstruction}\n${activeProfile.systemAddon ?? ''}`,
      ) + 320;

    // RAG / pinned concepts bucket estimate
    const latestInspector = latestPostBoundaryAssistant
      ? inspectorDetailMapRef.current.get(latestPostBoundaryAssistant.id)
      : undefined;
    let ragTokens = 0;
    if (latestInspector && latestInspector.usedChars > 0) {
      ragTokens = Math.max(80, Math.round(latestInspector.usedChars / 2.2));
    } else {
      const pinnedIds = Array.from(
        new Set([
          ...(workspace.activeThread?.pinnedConceptIds ?? []),
          ...(aiContextSeed?.conceptId ? [aiContextSeed.conceptId] : []),
          ...(aiContextSeed?.conceptIds ?? []),
        ]),
      ).slice(0, 6);
      for (const cid of pinnedIds) {
        const rec = activeCourse.concepts[cid];
        if (!rec) continue;
        ragTokens += estimateTextTokens(
          `${rec.concept.titleZh} ${rec.concept.titleEn} ${rec.concept.plainTextZh.slice(0, 400)}`,
        );
      }
      if (aiContextSeed?.selectedText) {
        ragTokens += estimateTextTokens(aiContextSeed.selectedText);
      }
    }

    const compactionTokens = activeCompactionAnchorMsg?.compaction
      ? estimateTextTokens(activeCompactionAnchorMsg.compaction.rehydratedPromptText)
      : 0;

    // Avoid double-counting compaction prefix messages inside active history
    const verbatimHistoryMsgs = activeHistoryWindow.activeCompactionAnchorId
      ? activeHistoryWindow.historyMessages.slice(2)
      : activeHistoryWindow.historyMessages;
    const historyTokens =
      verbatimHistoryMsgs.reduce((sum, m) => sum + estimateTextTokens(m.content), 0) +
      activeHistoryWindow.estimatedAttachmentTokens;

    const pinnedMemoryTokens = config.enablePersonalMemory
      ? workspace.memories
          .filter((m) => m.enabled && m.pinned)
          .slice(0, 4)
          .reduce((sum, m) => sum + estimateTextTokens(`${m.title} ${m.content}`), 0)
      : 0;
    const pendingImageTokens =
      pendingAttachments.filter((a) => a.ref.kind === 'image').length * 1000;
    const draftTokens =
      estimateTextTokens(input) +
      pendingQuotes.reduce((sum, q) => sum + estimateTextTokens(q.excerpt), 0) +
      pendingImageTokens;
    const memoriesDraftTokens = pinnedMemoryTokens + draftTokens;

    const estimatedTotalTokens =
      systemTokens + ragTokens + compactionTokens + historyTokens + memoriesDraftTokens;

    const hasActualPromptTokens =
      typeof latestPostBoundaryAssistant?.telemetry?.promptTokens === 'number' &&
      Number.isFinite(latestPostBoundaryAssistant.telemetry.promptTokens) &&
      latestPostBoundaryAssistant.telemetry.promptTokens > 0 &&
      latestPostBoundaryAssistant.telemetry.usageSource !== 'estimated';

    const hasActiveContextData =
      persistedThreadMessages.length > 0 ||
      input.trim().length > 0 ||
      pendingQuotes.length > 0 ||
      pendingAttachments.length > 0;

    const usageSource: 'actual' | 'estimated' = hasActualPromptTokens
      ? 'actual'
      : 'estimated';

    const usedTokens = !hasActiveContextData
      ? 0
      : hasActualPromptTokens
        ? Math.round(latestPostBoundaryAssistant!.telemetry!.promptTokens!) + draftTokens
        : estimatedTotalTokens;

    // When actual promptTokens exceeds depthBudget, scale bucket budget cleanly to model limit if needed
    const displayBudgetTokens =
      hasActualPromptTokens && usedTokens > effectiveBudgetTokens
        ? Math.min(modelLimitInfo.limitTokens, Math.max(effectiveBudgetTokens, usedTokens))
        : effectiveBudgetTokens;

    const budget = computeBudgetBuckets({
      used: usedTokens,
      budget: hasActiveContextData ? displayBudgetTokens : 0,
      compactThresholdRatio: 0.72,
      categories: [
        {
          key: 'system',
          label: isEn ? 'System & Prompt' : '系统与指令',
          tokens: hasActiveContextData ? systemTokens : 0,
          tone: 'system',
        },
        {
          key: 'rag',
          label: isEn ? 'RAG / Pinned' : 'RAG / 串联知识',
          tokens: hasActiveContextData ? ragTokens : 0,
          tone: 'rag',
        },
        {
          key: 'compaction',
          label: isEn ? 'Compaction' : '压缩锚点',
          tokens: hasActiveContextData ? compactionTokens : 0,
          tone: 'compaction',
        },
        {
          key: 'history',
          label: isEn ? 'Active History' : '活跃对话历史',
          tokens: hasActiveContextData ? historyTokens : 0,
          tone: 'history',
        },
        {
          key: 'memories_draft',
          label: isEn ? 'Memory & Draft' : '个人记忆与草稿',
          tokens: hasActiveContextData ? memoriesDraftTokens : 0,
          tone: 'memories_draft',
        },
      ],
    });

    const modelWindowRemaining = Math.max(0, modelLimitInfo.limitTokens - usedTokens);

    return {
      hasActiveContextData,
      usageSource,
      usedTokens,
      effectiveBudgetTokens: displayBudgetTokens,
      modelLimitInfo,
      modelWindowRemaining,
      budget,
    };
  }, [
    activeProfile.model,
    activeProfile.contextWindowOverride,
    activeProfile.systemAddon,
    config.contextDepth,
    config.enablePersonalMemory,
    persistedThreadMessages,
    activePromptMode.systemInstruction,
    workspace.activeThread?.pinnedConceptIds,
    workspace.memories,
    aiContextSeed,
    activeCourse.concepts,
    activeCompactionAnchorMsg,
    activeHistoryWindow,
    input,
    pendingQuotes,
    pendingAttachments,
    isEn,
  ]);

  // L1 Repeat-Ask Stall Detection across recent turns (including across compaction anchors)
  const activeStallConceptId = useMemo(() => {
    if (aiContextSeed?.conceptId && activeCourse.concepts[aiContextSeed.conceptId]) {
      return aiContextSeed.conceptId;
    }
    if (
      workspace.activeThread?.anchorConceptId &&
      activeCourse.concepts[workspace.activeThread.anchorConceptId]
    ) {
      return workspace.activeThread.anchorConceptId;
    }
    for (let i = persistedThreadMessages.length - 1; i >= 0; i--) {
      const cid = persistedThreadMessages[i]?.anchorConceptId;
      if (cid && activeCourse.concepts[cid]) return cid;
    }
    if (activeConceptId && activeCourse.concepts[activeConceptId]) {
      return activeConceptId;
    }
    return undefined;
  }, [
    aiContextSeed?.conceptId,
    workspace.activeThread?.anchorConceptId,
    persistedThreadMessages,
    activeConceptId,
    activeCourse.concepts,
  ]);

  const repeatAskStall = useMemo(
    () => detectRepeatAskStall(persistedThreadMessages, activeStallConceptId),
    [persistedThreadMessages, activeStallConceptId],
  );

  const stallConceptTitle = repeatAskStall.conceptId
    ? getConceptDisplayTitle(repeatAskStall.conceptId)
    : '';
  const stallMasteryScore = repeatAskStall.conceptId
    ? masteryToScore(getConceptStatus(repeatAskStall.conceptId))
    : 5;
  const stallKey = repeatAskStall.stalled
    ? `${workspace.activeThreadId ?? 'none'}:${repeatAskStall.conceptId}:${repeatAskStall.count}`
    : null;
  const isStallActiveForStrip = Boolean(
    repeatAskStall.stalled &&
      stallKey &&
      stallMasteryScore <= 3 &&
      dismissedStallKey !== stallKey &&
      confirmedStallKey !== stallKey,
  );

  // Optional auto-add weakness when config.autoAddWeaknessFromAi is enabled
  useEffect(() => {
    if (!config.autoAddWeaknessFromAi || !isStallActiveForStrip || !stallKey) return;
    if (autoWeaknessTriggeredRef.current.has(stallKey)) return;
    autoWeaknessTriggeredRef.current.add(stallKey);
    const cid = repeatAskStall.conceptId;
    const titleZh = stallConceptTitle;
    void markConceptWeakness(cid, {
      source: 'ai_repeat_ask',
      reason: `AI 对话连续追问 ${repeatAskStall.count} 次`,
      boostFsrs: true,
      boostLevel: 1,
      lowerMasteryTo2: false,
    });
    setAutoWeaknessApplied({ key: stallKey, conceptId: cid, titleZh });
  }, [
    config.autoAddWeaknessFromAi,
    isStallActiveForStrip,
    stallKey,
    repeatAskStall.conceptId,
    repeatAskStall.count,
    stallConceptTitle,
    markConceptWeakness,
  ]);

  // Auto-scroll conversation list when messages update unless user scrolled up
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || userScrolledUpRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [displayedMessages, transportEvent]);

  // Auto-scroll the inline annotation form into view immediately when opened
  useEffect(() => {
    if (!inlineAnnotationDraft?.messageId) return;
    const raf = window.requestAnimationFrame(() => {
      annotationFormRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [inlineAnnotationDraft?.messageId]);

  // Q&A outline & in-thread search derived indexes
  const qaOutline = useMemo(
    () => buildAiQaOutline(displayedMessages),
    [displayedMessages],
  );

  const filteredQaOutline = useMemo(() => {
    const q = qaOutlineFilter.trim().toLowerCase();
    if (!q) return qaOutline;
    return qaOutline.filter(
      (item) =>
        `q${item.turnIndex}`.includes(q) ||
        item.questionPreview.toLowerCase().includes(q) ||
        item.answerPreview.toLowerCase().includes(q) ||
        (item.modelName?.toLowerCase().includes(q) ?? false) ||
        (item.contextLabel?.toLowerCase().includes(q) ?? false),
    );
  }, [qaOutline, qaOutlineFilter]);

  const searchMatches = useMemo<AiThreadSearchMatch[]>(
    () =>
      inThreadSearchOpen
        ? searchAiThreadMessages(displayedMessages, inThreadSearchQuery)
        : [],
    [inThreadSearchOpen, displayedMessages, inThreadSearchQuery],
  );

  const searchMatchByMsgId = useMemo(() => {
    const map = new Map<string, AiThreadSearchMatch>();
    for (const m of searchMatches) {
      map.set(m.messageId, m);
    }
    return map;
  }, [searchMatches]);

  const safeActiveMatchIdx =
    searchMatches.length > 0
      ? Math.min(activeSearchMatchIdx, searchMatches.length - 1)
      : -1;

  const activeSearchMatch =
    safeActiveMatchIdx >= 0 ? searchMatches[safeActiveMatchIdx] : null;

  useEffect(() => {
    setActiveSearchMatchIdx(0);
  }, [inThreadSearchQuery]);

  const scrollToMessageElement = useCallback(
    (
      messageId: string,
      options?: { flashLocate?: boolean; openReasoning?: boolean },
    ) => {
      if (!messageId) return;
      userScrolledUpRef.current = true;
      if (options?.openReasoning) {
        setForcedReasoningOpenIds((prev) =>
          prev[messageId] ? prev : { ...prev, [messageId]: true },
        );
      }
      if (options?.flashLocate) {
        if (locateTimerRef.current !== null) {
          window.clearTimeout(locateTimerRef.current);
        }
        setLocatedMessageId(messageId);
        locateTimerRef.current = window.setTimeout(() => {
          setLocatedMessageId((prev) => (prev === messageId ? null : prev));
          locateTimerRef.current = null;
        }, 2200);
      }
      window.requestAnimationFrame(() => {
        const container = scrollRef.current;
        if (!container) return;
        const safeId = messageId.replace(/"/g, '\\"');
        const target = container.querySelector<HTMLElement>(
          `[data-ai-message-id="${safeId}"]`,
        );
        if (!target) return;
        const containerRect = container.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const nextTop = Math.max(
          0,
          container.scrollTop + (targetRect.top - containerRect.top) - 12,
        );
        container.scrollTo({ top: nextTop, behavior: 'smooth' });
      });
    },
    [],
  );

  const locateMessageById = useCallback(
    (messageId: string) => {
      if (!messageId) return;
      const exists = displayedMessages.some((m) => m.id === messageId);
      if (!exists) {
        showToast(
          isEn
            ? 'Original reply is no longer in this chat (it may have been deleted)'
            : '原回复已不在当前对话中（可能已被删除）',
        );
        return;
      }
      scrollToMessageElement(messageId, { flashLocate: true });
    },
    [displayedMessages, isEn, scrollToMessageElement, showToast],
  );

  // Jump & highlight whenever the active in-thread search match changes
  useEffect(() => {
    if (!inThreadSearchOpen || !inThreadSearchQuery.trim() || !activeSearchMatch) return;
    scrollToMessageElement(activeSearchMatch.messageId, {
      openReasoning: activeSearchMatch.matchedIn.includes('reasoning'),
    });
  }, [
    inThreadSearchOpen,
    inThreadSearchQuery,
    activeSearchMatch,
    scrollToMessageElement,
  ]);

  const openInThreadSearch = useCallback(() => {
    setQaOutlineOpen(false);
    setThreadPopoverOpen(false);
    setModelSwitcherOpen(false);
    setPinPopoverOpen(false);
    setInThreadSearchOpen(true);
    window.requestAnimationFrame(() => {
      inThreadSearchInputRef.current?.focus();
      inThreadSearchInputRef.current?.select();
    });
  }, []);

  const closeInThreadSearch = useCallback(() => {
    setInThreadSearchOpen(false);
    setInThreadSearchQuery('');
    setActiveSearchMatchIdx(0);
  }, []);

  const goNextSearchMatch = useCallback(() => {
    if (searchMatches.length === 0) return;
    if (searchMatches.length === 1) {
      const only = searchMatches[0];
      scrollToMessageElement(only.messageId, {
        openReasoning: only.matchedIn.includes('reasoning'),
      });
      return;
    }
    setActiveSearchMatchIdx((prev) => (prev + 1) % searchMatches.length);
  }, [searchMatches, scrollToMessageElement]);

  const goPrevSearchMatch = useCallback(() => {
    if (searchMatches.length === 0) return;
    if (searchMatches.length === 1) {
      const only = searchMatches[0];
      scrollToMessageElement(only.messageId, {
        openReasoning: only.matchedIn.includes('reasoning'),
      });
      return;
    }
    setActiveSearchMatchIdx(
      (prev) => (prev - 1 + searchMatches.length) % searchMatches.length,
    );
  }, [searchMatches, scrollToMessageElement]);

  const scrollToThreadBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    userScrolledUpRef.current = false;
    setShowScrollJumpPill(false);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, []);

  const handleJumpToSavedAnnotation = useCallback(
    (saved: SavedAnnotationFeedback) => {
      const onTargetModule =
        route.view === 'module' && route.moduleId === saved.moduleId;
      revealConceptAnnotation(saved.conceptId, saved.annotationId);
      if (!onTargetModule) {
        navigate({
          view: 'module',
          moduleId: saved.moduleId,
          anchor: `concept-${saved.conceptId}`,
        });
      }
    },
    [route, navigate],
  );

  /**
   * Non-disruptive excerpt locator (B12 + EGM E10):
   * Stays on the AI Tutor tab (never switches to Annotations tab!), ensures target language is
   * visible if hidden, collapses mobile/tablet overlay drawer with a floating "Return to AI Tutor"
   * pill on narrow viewports, and pulses the wavy underline via double-rAF retry.
   */
  const handleLocateSavedAnnotationExcerpt = useCallback(
    (saved: SavedAnnotationFeedback) => {
      const onTargetModule =
        route.view === 'module' && route.moduleId === saved.moduleId;
      if (!onTargetModule) {
        navigate({
          view: 'module',
          moduleId: saved.moduleId,
          anchor: `concept-${saved.conceptId}`,
        });
      }
      if (
        saved.anchorLang &&
        ((languageMode === 'zh' && saved.anchorLang === 'en') ||
          (languageMode === 'en' && saved.anchorLang === 'zh'))
      ) {
        ensureCardShowsLang(saved.conceptId, saved.anchorLang);
      }
      // On narrow overlay viewports (<1024px), temporarily collapse the drawer and show a lightweight return pill
      if (typeof window !== 'undefined' && typeof document !== 'undefined' && window.innerWidth < 1024) {
        closeRightPanel();
        const existingPill = document.getElementById('sk-return-to-ai-locate-pill');
        existingPill?.remove();
        const pillWrap = document.createElement('div');
        pillWrap.id = 'sk-return-to-ai-locate-pill';
        pillWrap.className = 'no-print fixed bottom-4 left-1/2 z-[46] -translate-x-1/2';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-testid', 'ai-locate-return-pill');
        btn.className =
          'inline-flex items-center gap-2 rounded-full border border-primary/45 bg-surface/96 px-4 py-2 text-xs font-semibold text-foreground shadow-xl backdrop-blur-md hover:border-primary hover:text-primary cursor-pointer';
        btn.textContent = `← ${t('ai.reanchor.returnToAi')}`;
        const cleanup = () => {
          pillWrap.remove();
        };
        const autoTimer = window.setTimeout(cleanup, 12_000);
        btn.addEventListener('click', () => {
          window.clearTimeout(autoTimer);
          cleanup();
          openAiTutor();
        });
        pillWrap.appendChild(btn);
        document.body.appendChild(pillWrap);
      }
      void waitAndPulseAnnotationInDom(saved.annotationId, {
        conceptId: saved.conceptId,
        durationMs: 2600,
        scrollIntoView: true,
      });
    },
    [route, navigate, languageMode, closeRightPanel, openAiTutor, t],
  );

  /** Explicit user click on `[Open Annotations]` switches to the Annotations tab. */
  const handleOpenSavedAnnotationInDrawer = useCallback(
    (saved: SavedAnnotationFeedback) => {
      const onTargetModule =
        route.view === 'module' && route.moduleId === saved.moduleId;
      if (!onTargetModule) {
        navigate({
          view: 'module',
          moduleId: saved.moduleId,
          anchor: `concept-${saved.conceptId}`,
        });
      }
      openConceptAnnotationsDrawer(saved.conceptId, { annotationId: saved.annotationId });
    },
    [route, navigate, openConceptAnnotationsDrawer],
  );

  const handleSaveConfig = useCallback(
    (next: AiConfigState) => {
      // AiSettingsDialog has already persisted via awaited sk_enc_v2 async APIs;
      // syncing React state here avoids redundant second PBKDF2 re-encryption on save/unlock.
      setConfig(next);
      showToast(
        next.storageMode === 'session'
          ? isEn
            ? 'AI settings saved for this tab only (cleared when closed)'
            : 'AI 配置已保存（仅当前会话有效，关闭标签页自动清除）'
          : isEn
            ? 'AI settings saved locally in this browser (excluded from backups)'
            : 'AI 配置已保存在本机浏览器（导出进度时自动剔除）',
      );
    },
    [isEn, showToast],
  );

  const toggleNoteRag = () => {
    const nextConfig: AiConfigState = { ...config, enableNoteRag: !config.enableNoteRag };
    setConfig(nextConfig);
    void saveAiConfigAsync(nextConfig).then((saved) => setConfig(saved));
  };

  const handleSelectPromptMode = useCallback(
    (nextModeId: string) => {
      const changed = nextModeId !== activePromptModeId;
      setActivePromptModeId(nextModeId);
      if (workspace.activeThreadId) {
        if (changed) {
          prefixRebuiltThreadsRef.current.add(workspace.activeThreadId);
        }
        void workspace.updateThread(workspace.activeThreadId, (prev) => {
          const next: AiThreadRecord = {
            ...prev,
            promptModeId: nextModeId,
            updatedAt: Date.now(),
          };
          if (changed) {
            delete next.frozenSystemPrompt;
            delete next.frozenSystemPromptMeta;
          }
          return next;
        });
      }
    },
    [workspace, activePromptModeId],
  );

  const handleRefreshSystemPrompt = useCallback(async () => {
    const thread = workspace.activeThread;
    if (!thread || isStreaming) return;
    prefixRebuiltThreadsRef.current.add(thread.id);
    await workspace.updateThread(thread.id, (prev) => {
      const next: AiThreadRecord = { ...prev, updatedAt: Date.now() };
      delete next.frozenSystemPrompt;
      delete next.frozenSystemPromptMeta;
      return next;
    });
    showToast(
      isEn
        ? 'System prompt will rebuild with latest memories & settings on next turn'
        : '已标记刷新系统提示词，下一轮将纳入最新置顶记忆与角色设置',
    );
  }, [workspace, isStreaming, isEn, showToast]);

  // Track B: Session-boundary background distillation through the unified hard pipeline
  const triggerSessionBoundaryDistill = useCallback(
    (leavingThread: AiThreadRecord | null | undefined) => {
      if (!leavingThread || autoDistillRunningRef.current) return;
      const currentConfig = loadAiConfig();
      if (!currentConfig.enablePersonalMemory || !currentConfig.autoDistillEnabled) return;
      const currentProfile = getActiveAiProfile(currentConfig);
      if (!isProfileReady(currentProfile)) return;

      const validMsgs = leavingThread.messages.filter(
        (m) =>
          m.kind !== 'context_divider' &&
          m.kind !== 'compaction_anchor' &&
          !m.error &&
          m.content.trim().length > 0,
      );
      if (validMsgs.length < 4) return;

      const nowMs = Date.now();
      const lastRun = lastAutoDistillAtRef.current.get(leavingThread.id) ?? 0;
      // Debounce >= 10 minutes per thread
      if (nowMs - lastRun < 10 * 60 * 1000) return;

      lastAutoDistillAtRef.current.set(leavingThread.id, nowMs);
      autoDistillRunningRef.current = true;

      const userUtterances = validMsgs
        .filter((m) => m.role === 'user')
        .map((m) => m.content);
      const validConceptIds = new Set(Object.keys(activeCourse.concepts));
      const secrets = collectSecretsForRedaction(currentProfile);
      const snapshotMemories = workspace.memories;
      const targetCourseId = courseId;

      void (async () => {
        try {
          const { systemPrompt, userPrompt } = buildMemoryDistillPrompt(
            leavingThread,
            activeCourse,
          );
          const res = await streamAiChat({
            profile: {
              ...currentProfile,
              temperatureEnabled: true,
              temperature: 0.2,
              thinkingMode: 'disabled',
              thinkingBudget: null,
            },
            useCorsProxy: currentConfig.useCorsProxy,
            corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
            systemPrompt,
            messages: [{ role: 'user', content: userPrompt }],
            timeoutMs: 35000,
            onToken: () => {},
          });

          const rawDrafts = parseDistilledMemoryDrafts(res.content, targetCourseId, {
            sourceThreadId: leavingThread.id,
            validConceptIds,
          });
          if (rawDrafts.length === 0) return;

          const pipeline = runTrackBMemoryPipeline(rawDrafts, {
            userMessages: userUtterances,
            existingMemories: snapshotMemories,
            extraSecrets: secrets,
            jaccardThreshold: 0.72,
            requireQuoteVerification: true,
          });
          if (pipeline.accepted.length === 0) return;

          if (currentConfig.autoDistillMemoryMode === 'auto_safe') {
            for (const draft of pipeline.accepted) {
              await workspace.saveMemory({
                id: draft.replacesMemoryId,
                courseId: draft.courseId,
                kind: draft.kind,
                title: draft.title,
                content: draft.content,
                conceptIds: draft.conceptIds,
                tags: draft.tags,
                sourceThreadId: draft.sourceThreadId,
                origin: 'auto_distilled',
                sourceQuote: draft.sourceQuote,
                preferenceSlot: draft.preferenceSlot,
                pinned: false,
                enabled: true,
              });
            }
            showToast(
              isEn
                ? `Auto-saved ${pipeline.accepted.length} verified ${
                    pipeline.accepted.length === 1 ? 'memory' : 'memories'
                  } (unpinned · auditable in Memory Bank)`
                : `已安全自动提炼 ${pipeline.accepted.length} 条学习记忆（非置顶，可在记忆库审查或撤回）`,
            );
          } else {
            setPendingDistillDrafts((prev) => {
              const seenTitles = new Set(prev.map((d) => d.title.toLowerCase()));
              const fresh = pipeline.accepted.filter(
                (d) => !seenTitles.has(d.title.toLowerCase()),
              );
              return [...fresh, ...prev].slice(0, 8);
            });
          }
        } catch {
          // Silent background failure — never disturb the user's current chat
        } finally {
          autoDistillRunningRef.current = false;
        }
      })();
    },
    [activeCourse, courseId, workspace, isEn, showToast],
  );

  const handleDeleteThreadWithUndo = useCallback(
    async (threadId: string) => {
      if (activeStreamRef.current?.threadId === threadId) {
        abortAndPersistActiveStream();
      }
      aiImageTaskManager.abortByThreadId(threadId);
      const removed = await workspace.deleteThread(threadId);
      if (!removed) return;
      if (deletedThreadUndoTimerRef.current !== null) {
        window.clearTimeout(deletedThreadUndoTimerRef.current);
      }
      setDeletedThreadUndo(removed);
      deletedThreadUndoTimerRef.current = window.setTimeout(() => {
        deletedThreadUndoTimerRef.current = null;
        setDeletedThreadUndo(null);
      }, 5000);
    },
    [abortAndPersistActiveStream, workspace],
  );

  const handleUndoDeleteThread = useCallback(async () => {
    const target = deletedThreadUndo;
    if (!target) return;
    if (deletedThreadUndoTimerRef.current !== null) {
      window.clearTimeout(deletedThreadUndoTimerRef.current);
      deletedThreadUndoTimerRef.current = null;
    }
    setDeletedThreadUndo(null);
    await workspace.restoreThread(target);
    showToast(
      isEn ? `Restored chat "${target.title}"` : `已撤回删除并恢复「${target.title}」`,
    );
  }, [deletedThreadUndo, workspace, isEn, showToast]);

  const handleSwitchThread = useCallback(
    (threadId: string) => {
      if (threadId !== workspace.activeThreadId) {
        const leaving = workspace.activeThread;
        abortAndPersistActiveStream();
        triggerSessionBoundaryDistill(leaving);
        setInlineMemoryDraft(null);
        setInlineAnnotationDraft(null);
        setAnswerSelection(null);
        setPendingQuotes([]);
        setVisionGuardPrompt(null);
        setEditingUserTurnId(null);
        setSwitchModelTurnId(null);
        setOpenTelemetryId(null);
        userScrolledUpRef.current = false;
        workspace.selectThread(threadId);
      }
      setThreadPopoverOpen(false);
      setRenamingThreadId(null);
    },
    [workspace, abortAndPersistActiveStream, triggerSessionBoundaryDistill],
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
        showToast(
          isEn
            ? 'Original chat not found (it may have been deleted or belong to another course)'
            : '未找到对应的原对话（可能已被删除或属于其他课程）',
        );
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
      const leaving = workspace.activeThread;
      abortAndPersistActiveStream();
      triggerSessionBoundaryDistill(leaving);
      setInlineMemoryDraft(null);
      setInlineAnnotationDraft(null);
      setAnswerSelection(null);
      setPendingQuotes([]);
      setVisionGuardPrompt(null);
      setEditingUserTurnId(null);
      setSwitchModelTurnId(null);
      setOpenTelemetryId(null);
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

  const handleInsertContextDivider = useCallback(async () => {
    const thread = workspace.activeThread;
    if (!thread || thread.messages.length === 0 || isStreaming) return;
    const last = thread.messages[thread.messages.length - 1];
    if (last?.kind === 'context_divider') {
      showToast(isEn ? 'Already at a fresh context boundary' : '当前已处于全新上下文起点');
      return;
    }
    const divider: AiMessageRecord = {
      id: `div-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'assistant',
      kind: 'context_divider',
      content: '',
      createdAt: Date.now(),
    };
    await workspace.replaceThreadMessages(thread.id, [...thread.messages, divider]);
    setContextPopoverOpen(false);
    showToast(isEn ? 'Inserted context divider' : '已插入清除上下文分割线');
  }, [workspace, isStreaming, isEn, showToast]);

  const handleRunCompaction = useCallback(
    async (mode: 'llm' | 'local', focus?: string) => {
      const thread = workspace.activeThread;
      if (!thread || isStreaming || isCompacting !== null) return;
      if (activeHistoryWindow.historyTurnsTotalSinceBoundary < 1) {
        showToast(
          isEn ? 'No conversation history to compact yet' : '当前上下文窗口暂无可压缩的历史对话',
        );
        return;
      }
      const targetThreadId = thread.id;
      const baseMessageCount = thread.messages.length;
      const controller = new AbortController();
      compactionAbortRef.current?.abort();
      compactionAbortRef.current = controller;
      setIsCompacting(mode);
      try {
        const currentConfig = loadAiConfig();
        const currentProfile = getActiveAiProfile(currentConfig);
        const payload =
          mode === 'llm' && isProfileReady(currentProfile)
            ? await runAiCompaction({
                messages: thread.messages,
                course: activeCourse,
                getConceptStatus,
                memories: workspace.memories,
                wrongItems,
                focus,
                profile: currentProfile,
                useCorsProxy: currentConfig.useCorsProxy,
                corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
                signal: controller.signal,
              })
            : buildDegradedCompactionPayload({
                messages: thread.messages,
                course: activeCourse,
                getConceptStatus,
                memories: workspace.memories,
                wrongItems,
                focus,
              });

        // BUG-15 FIX: Abort cleanly if user switched threads/unmounted while LLM compaction was in flight
        if (controller.signal.aborted) return;

        const anchorMsg: AiMessageRecord = {
          id: `cmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          kind: 'compaction_anchor',
          content: '',
          compaction: payload,
          createdAt: Date.now(),
        };
        // BUG-15 FIX: Append atomically via updateThread on latest messages instead of overwriting with stale closure snapshot
        // EGM E2 + Gate 3 (Bug 3A): Defer BOTH pre-anchor `frozenModelPayload` GC and `frozenSystemPrompt`
        // rebuild until a post-anchor user turn is actually committed, so immediate `handleUndoCompaction`
        // preserves `frozenSystemPrompt`, `frozenSystemPromptMeta`, and `frozenModelPayload` 100% losslessly.
        prefixRebuiltThreadsRef.current.add(targetThreadId);
        const saved = await updateThreadRef.current(targetThreadId, (prev) => {
          if (prev.messages.length !== baseMessageCount) {
            return prev;
          }
          return {
            ...prev,
            messages: [...prev.messages, anchorMsg],
            updatedAt: Date.now(),
          };
        });
        if (!saved || saved.messages.length === baseMessageCount) return;

        setDismissedCompactAtCount(null);
        setContextPopoverOpen(false);
        showToast(
          payload.mode === 'llm_summary'
            ? isEn
              ? `AI compaction complete (${payload.compactedTurnCount} turns archived, ~${payload.savedCharsEstimate} chars saved)`
              : `已完成 AI 语义压缩（归档 ${payload.compactedTurnCount} 轮，回收约 ${payload.savedCharsEstimate} 字）`
            : isEn
              ? `Local compaction anchor created (0 tokens, ${payload.compactedTurnCount} turns archived, ~${payload.savedCharsEstimate} chars saved)`
              : `已生成本地压缩锚点（0 Token，归档 ${payload.compactedTurnCount} 轮，回收约 ${payload.savedCharsEstimate} 字）`,
        );
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError')
        ) {
          return;
        }
        throw err;
      } finally {
        if (compactionAbortRef.current === controller) {
          compactionAbortRef.current = null;
        }
        setIsCompacting(null);
      }
    },
    [
      workspace,
      isStreaming,
      isCompacting,
      activeHistoryWindow.historyTurnsTotalSinceBoundary,
      activeCourse,
      getConceptStatus,
      wrongItems,
      isEn,
      showToast,
    ],
  );

  const handleUndoCompaction = useCallback(
    async (anchorMessageId: string) => {
      const thread = workspace.activeThread;
      if (!thread || isStreaming) return;
      const nextMessages = thread.messages.filter((m) => m.id !== anchorMessageId);
      if (nextMessages.length === thread.messages.length) return;
      // Gate 3 (Bug 3A): Clear any pending compaction rebuild marker so the preserved
      // `frozenSystemPrompt` + `frozenSystemPromptMeta` + pre-anchor `frozenModelPayload` stay intact!
      prefixRebuiltThreadsRef.current.delete(thread.id);
      await workspace.replaceThreadMessages(thread.id, nextMessages);
      showToast(
        isEn
          ? 'Compaction undone; original conversation restored to active context'
          : '已撤销压缩锚点，原历史对话已恢复为活跃上下文',
      );
    },
    [workspace, isStreaming, isEn, showToast],
  );

  const handleDeleteTurn = useCallback(
    async (messageId: string) => {
      const thread = workspace.activeThread;
      if (!thread || isStreaming) return;
      const nextMessages = thread.messages.filter((m) => m.id !== messageId);
      if (nextMessages.length === thread.messages.length) return;
      aiImageTaskManager.abortByMessageId(messageId);
      if (editingUserTurnId === messageId) setEditingUserTurnId(null);
      if (switchModelTurnId === messageId) setSwitchModelTurnId(null);
      if (openTelemetryId === messageId) setOpenTelemetryId(null);
      await workspace.replaceThreadMessages(thread.id, nextMessages);
    },
    [workspace, isStreaming, editingUserTurnId, switchModelTurnId, openTelemetryId],
  );

  const handlePinConceptToActiveThread = useCallback(
    async (conceptId: string) => {
      const rec = activeCourse.concepts[conceptId];
      if (!rec) return;
      if (!workspace.activeThread) {
        const displayTitle = getConceptDisplayTitle(conceptId);
        await workspace.createThread({
          title: displayTitle,
          promptModeId: activePromptModeId,
          anchorConceptId: conceptId,
          pinnedConceptIds: [conceptId],
        });
        showToast(
          isEn
            ? `Created chat and pinned "${displayTitle}"`
            : `已创建对话并串联「${displayTitle}」`,
        );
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
      const displayTitle = getConceptDisplayTitle(conceptId);
      showToast(
        isEn
          ? `Pinned cross-chapter concept "${displayTitle}"`
          : `已串联跨章知识点「${displayTitle}」`,
      );
    },
    [activeCourse.concepts, workspace, activePromptModeId, getConceptDisplayTitle, isEn, showToast],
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
    for (const t of workspace.threads) {
      aiImageTaskManager.abortByThreadId(t.id);
    }
    setInlineMemoryDraft(null);
    setInlineAnnotationDraft(null);
    setAnswerSelection(null);
    setPendingQuotes([]);
    setVisionGuardPrompt(null);
    setEditingUserTurnId(null);
    setSwitchModelTurnId(null);
    setOpenTelemetryId(null);
    await workspace.clearCourseThreads();
    setThreadPopoverOpen(false);
    showToast(isEn ? 'Cleared all chats for this course' : '已清空当前课程所有对话');
  }, [workspace, abortAndPersistActiveStream, isEn, showToast]);

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      const cleanCopy = stripTaskProtocols(text, 'copy');
      await navigator.clipboard.writeText(cleanCopy);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      showToast(isEn ? 'Copy failed — please copy manually' : '复制失败，请手动选中复制');
    }
  };

  const addAttachmentFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      const remainingSlots = MAX_ATTACHMENTS_PER_MESSAGE - pendingAttachments.length;
      if (remainingSlots <= 0) {
        showToast(
          isEn
            ? `Up to ${MAX_ATTACHMENTS_PER_MESSAGE} attachments per message`
            : `单条消息最多附加 ${MAX_ATTACHMENTS_PER_MESSAGE} 个文件`,
        );
        return;
      }
      const caps = resolveModelCapabilityMatrix(activeProfile);
      setProcessingAttachment(true);
      const added: PendingAttachmentItem[] = [];
      try {
        for (const file of list.slice(0, remainingSlots)) {
          try {
            const processed = await processUserAttachmentFile(file, {
              supportsNativePdf: caps.nativePdf,
            });
            added.push(processed);
            if (processed.warning) {
              showToast(processed.warning);
            }
          } catch (err) {
            showToast(err instanceof Error ? err.message : String(err));
          }
        }
        if (added.length > 0) {
          setPendingAttachments((prev) =>
            [...prev, ...added].slice(0, MAX_ATTACHMENTS_PER_MESSAGE),
          );
        }
      } finally {
        setProcessingAttachment(false);
      }
    },
    [pendingAttachments.length, activeProfile, isEn, showToast],
  );

  const removePendingAttachment = useCallback((id: string) => {
    setPendingAttachments((prev) => {
      const target = prev.find((a) => a.ref.id === id);
      if (target?.previewUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((a) => a.ref.id !== id);
    });
  }, []);

  const clearPendingAttachments = useCallback(() => {
    setPendingAttachments((prev) => {
      for (const a of prev) {
        if (a.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(a.previewUrl);
      }
      return [];
    });
  }, []);

  const addMentionChip = useCallback((chip: ComposerMentionChip) => {
    setPendingMentions((prev) => appendMentionChip(prev, chip));
  }, []);

  const removeMentionChip = useCallback((id: string) => {
    setPendingMentions((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const popLastMentionChip = useCallback(() => {
    setPendingMentions((prev) => (prev.length > 0 ? prev.slice(0, -1) : prev));
  }, []);

  const handleUndoSlashMemory = useCallback(async () => {
    const target = lastSlashMemoryUndo;
    if (!target) return;
    if (slashMemoryUndoTimerRef.current !== null) {
      window.clearTimeout(slashMemoryUndoTimerRef.current);
      slashMemoryUndoTimerRef.current = null;
    }
    setLastSlashMemoryUndo(null);
    await workspace.deleteMemory(target.id);
    showToast(isEn ? `Undid memory "${target.title}"` : `已撤回记忆「${target.title}」`);
  }, [lastSlashMemoryUndo, workspace, isEn, showToast]);

  const handleToggleThreadDisableImageGen = useCallback(async () => {
    const thread = workspace.activeThread;
    if (!thread) return;
    const nextDisabled = !thread.disableImageGen;
    await workspace.setThreadDisableImageGen(thread.id, nextDisabled);
    showToast(
      nextDisabled
        ? isEn
          ? 'Automatic image generation muted for this thread'
          : '已在本会话静音自动生图'
        : isEn
          ? 'Automatic image generation re-enabled for this thread'
          : '已恢复本会话自动生图',
    );
  }, [workspace, isEn, showToast]);

  const handleMuteActiveThreadImageGen = useCallback(async () => {
    const thread = workspace.activeThread;
    if (!thread || thread.disableImageGen) return;
    await workspace.setThreadDisableImageGen(thread.id, true);
    showToast(
      isEn
        ? 'Automatic image generation muted for this thread'
        : '已在本会话静音自动生图（可随时在顶栏恢复）',
    );
  }, [workspace, isEn, showToast]);

  const findPrevUserMessage = useCallback(
    (assistantMessageId: string): AiMessageRecord | undefined => {
      const idx = displayedMessages.findIndex((m) => m.id === assistantMessageId);
      if (idx <= 0) return undefined;
      for (let i = idx - 1; i >= 0; i--) {
        if (
          displayedMessages[i]?.kind === 'context_divider' ||
          displayedMessages[i]?.kind === 'compaction_anchor'
        ) {
          break;
        }
        if (displayedMessages[i]?.role === 'user') {
          return displayedMessages[i];
        }
      }
      return undefined;
    },
    [displayedMessages],
  );

  const resolveDefaultAnnotationConceptId = useCallback(
    (msg: AiMessageRecord, prevUserMsg?: AiMessageRecord): string =>
      resolveDefaultAnnotationTarget({
        validConceptIds: activeCourse.concepts,
        prevUserAnchorConceptId: prevUserMsg?.anchorConceptId,
        seedConceptId: aiContextSeed?.conceptId,
        activeConceptId,
        currentModuleConceptIds,
        citedConceptIds: (msg.citedConcepts ?? []).map((c) => c.conceptId),
        threadPinnedConceptIds: workspace.activeThread?.pinnedConceptIds,
        threadAnchorConceptId: workspace.activeThread?.anchorConceptId,
        orderedCourseConceptIds: orderedCourseConcepts.map((c) => c.id),
      }),
    [
      activeCourse.concepts,
      aiContextSeed?.conceptId,
      activeConceptId,
      currentModuleConceptIds,
      workspace.activeThread?.pinnedConceptIds,
      workspace.activeThread?.anchorConceptId,
      orderedCourseConcepts,
    ],
  );

  const openInlineAnnotationForm = useCallback(
    (msg: AiMessageRecord, selectedAnswerExcerpt?: string) => {
      const prevUserMsg = findPrevUserMessage(msg.id);
      const targetConceptId = resolveDefaultAnnotationConceptId(msg, prevUserMsg);
      if (!targetConceptId) {
        showToast(isEn ? 'No concepts available in this course' : '当前课程暂无可关联的知识点');
        return;
      }
      setInlineMemoryDraft(null);
      setAnswerSelection(null);
      // B12 + EGM E10: Pure-function anchor derivation from thread messages after latest boundary.
      // CRITICAL: `selectedAnswerExcerpt` fills ONLY `answerExcerpt` and NEVER clears `availableAnchors` or `quote`!
      const resolved = resolveTurnSelectionAnchors(
        persistedThreadMessages,
        msg.id,
        targetConceptId,
        aiContextSeed,
      );
      setInlineAnnotationDraft({
        messageId: msg.id,
        targetConceptId,
        attachMode: resolved ? 'excerpt' : 'concept',
        originConceptId: resolved?.originConceptId,
        anchorProvenance: resolved?.provenance,
        availableAnchors: resolved?.anchors ?? [],
        anchorLang: resolved?.anchorLang,
        quote: resolved?.quote ?? '',
        underlineColor: 'purple',
        question: (prevUserMsg?.content ?? '').trim(),
        answerExcerpt: (selectedAnswerExcerpt ?? formatReplyForConceptNote(msg.content)).trim(),
      });
    },
    [
      findPrevUserMessage,
      resolveDefaultAnnotationConceptId,
      persistedThreadMessages,
      aiContextSeed,
      isEn,
      showToast,
    ],
  );

  const handleSaveMnemonicFromTurn = useCallback(
    async (msg: AiMessageRecord, mnemonicText: string) => {
      const prevUserMsg = findPrevUserMessage(msg.id);
      const targetConceptId = resolveDefaultAnnotationConceptId(msg, prevUserMsg);
      if (!targetConceptId || !activeCourse.concepts[targetConceptId]) {
        showToast(isEn ? 'No concepts available in this course' : '当前课程暂无可关联的知识点');
        return;
      }
      await saveConceptMnemonic(targetConceptId, mnemonicText, {
        origin: 'ai',
        question: (prevUserMsg?.content ?? '').trim().slice(0, 400) || undefined,
      });
      const conceptLabel = getConceptDisplayTitle(targetConceptId);
      showToast(
        isEn
          ? `Saved mnemonic to "${conceptLabel}"`
          : `已存为「${conceptLabel}」的速记口诀`,
      );
    },
    [
      findPrevUserMessage,
      resolveDefaultAnnotationConceptId,
      activeCourse.concepts,
      saveConceptMnemonic,
      getConceptDisplayTitle,
      isEn,
      showToast,
    ],
  );

  const handleSubmitInlineAnnotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineAnnotationDraft) return;
    const excerpt = inlineAnnotationDraft.answerExcerpt.trim();
    const targetConceptId = inlineAnnotationDraft.targetConceptId;
    const rec = targetConceptId ? activeCourse.concepts[targetConceptId] : undefined;
    if (!excerpt || !targetConceptId || !rec) return;

    setSavingAnnotation(true);
    try {
      const isExcerptAttach =
        inlineAnnotationDraft.attachMode === 'excerpt' &&
        (inlineAnnotationDraft.availableAnchors.length > 0 ||
          inlineAnnotationDraft.quote.trim().length > 0);
      const primaryAnchor = inlineAnnotationDraft.availableAnchors[0];
      const resolvedAnchorLang = inlineAnnotationDraft.anchorLang ?? primaryAnchor?.lang;
      const cleanQuote = isExcerptAttach
        ? (inlineAnnotationDraft.quote.trim() || primaryAnchor?.quote || undefined)
        : undefined;

      const created = await addConceptAnnotation(targetConceptId, {
        scope: isExcerptAttach && cleanQuote ? 'excerpt' : 'concept',
        kind: 'ai_qa',
        origin: 'ai',
        ...(isExcerptAttach && cleanQuote
          ? {
              quote: cleanQuote,
              anchors:
                inlineAnnotationDraft.availableAnchors.length > 0
                  ? inlineAnnotationDraft.availableAnchors
                  : undefined,
              anchorLang: resolvedAnchorLang,
              prefixContext: primaryAnchor?.prefixContext,
              suffixContext: primaryAnchor?.suffixContext,
              underlineColor: inlineAnnotationDraft.underlineColor,
            }
          : {}),
        question: inlineAnnotationDraft.question.trim() || undefined,
        answerExcerpt: excerpt,
      });
      const msgId = inlineAnnotationDraft.messageId;
      const savedScope: 'excerpt' | 'concept' = isExcerptAttach && cleanQuote ? 'excerpt' : 'concept';
      const savedColor = savedScope === 'excerpt' ? inlineAnnotationDraft.underlineColor : undefined;

      setInlineAnnotationDraft(null);
      setAnnotatedMessageId(msgId);
      setSavedAnnotationsByMsg((prev) => ({
        ...prev,
        [msgId]: {
          conceptId: targetConceptId,
          conceptTitle: rec.concept.titleZh,
          moduleId: rec.concept.moduleId,
          annotationId: created.id,
          scope: savedScope,
          underlineColor: savedColor,
          anchorLang: resolvedAnchorLang,
        },
      }));
      window.setTimeout(
        () => setAnnotatedMessageId((prev) => (prev === msgId ? null : prev)),
        1800,
      );

      // EGM E10: NEVER call `revealConceptAnnotation()` (which rips the user away from the AI Tutor tab!).
      // Instead, stay on the AI Tutor tab, ensure the target card reveals hidden anchor language,
      // and asynchronously wait (double-rAF + up to 5x50ms retries) to pulse the wavy underline!
      const isVisibleOnPage = route.view === 'module' && rec.concept.moduleId === route.moduleId;
      if (savedScope === 'excerpt' && isVisibleOnPage) {
        if (
          resolvedAnchorLang &&
          ((languageMode === 'zh' && resolvedAnchorLang === 'en') ||
            (languageMode === 'en' && resolvedAnchorLang === 'zh'))
        ) {
          ensureCardShowsLang(targetConceptId, resolvedAnchorLang);
        }
        void waitAndPulseAnnotationInDom(created.id, {
          conceptId: targetConceptId,
          durationMs: 2600,
          scrollIntoView: true,
        });
      }

      if (savedScope === 'excerpt') {
        const normalizedColor = normalizeStudyColor(savedColor) ?? 'purple';
        const colorName = isEn
          ? normalizedColor
          : getStudyColorShortLabel(normalizedColor, 'zh-CN');
        showToast(t('ai.reanchor.savedToast', { color: colorName }));
      } else {
        const conceptLabel = getConceptDisplayTitle(targetConceptId);
        showToast(
          isEn ? `Annotated to "${conceptLabel}"` : `已批注至「${conceptLabel}」`,
        );
      }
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

    const range = sel.getRangeAt(0);
    const anchorEl = toEl(sel.anchorNode);
    const focusEl = toEl(sel.focusNode);
    const commonEl = toEl(range.commonAncestorContainer);
    if (
      (!anchorEl && !focusEl && !commonEl) ||
      anchorEl?.closest('input, textarea, select, button, form') ||
      focusEl?.closest('input, textarea, select, button, form')
    ) {
      setAnswerSelection(null);
      return;
    }

    const anchorBubble = anchorEl?.closest<HTMLElement>('[data-ai-answer-bubble]') ?? null;
    const focusBubble = focusEl?.closest<HTMLElement>('[data-ai-answer-bubble]') ?? null;
    const commonBubble = commonEl?.closest<HTMLElement>('[data-ai-answer-bubble]') ?? null;

    let targetBubble: HTMLElement | null = null;
    if (anchorBubble && focusBubble) {
      if (anchorBubble !== focusBubble) {
        setAnswerSelection(null);
        return;
      }
      targetBubble = anchorBubble;
    } else if (commonBubble) {
      targetBubble = commonBubble;
    } else if (anchorBubble && !focusBubble && range.intersectsNode(anchorBubble)) {
      targetBubble = anchorBubble;
    } else if (focusBubble && !anchorBubble && range.intersectsNode(focusBubble)) {
      targetBubble = focusBubble;
    }

    if (!targetBubble) {
      setAnswerSelection(null);
      return;
    }

    const messageId = targetBubble.getAttribute('data-ai-answer-bubble');
    if (!messageId) {
      setAnswerSelection(null);
      return;
    }

    const msg = displayedMessages.find((m) => m.id === messageId && m.role === 'assistant');
    if (!msg || msg.streaming) {
      setAnswerSelection(null);
      return;
    }

    let rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      const rects = range.getClientRects();
      if (rects.length > 0) rect = rects[0];
    }
    if (rect.width === 0 && rect.height === 0) {
      setAnswerSelection(null);
      return;
    }

    const btnWidth = 216;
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

  const handleQuoteFromSelection = useCallback(() => {
    if (!answerSelection) return;
    const { messageId, selectedText } = answerSelection;
    const matchedOutline = qaOutline.find(
      (item) => item.assistantMessageId === messageId,
    );
    const result = appendPendingQuote(pendingQuotes, {
      sourceMessageId: messageId,
      sourceRole: 'assistant',
      ...(matchedOutline ? { turnIndex: matchedOutline.turnIndex } : {}),
      excerpt: selectedText,
    });
    window.getSelection()?.removeAllRanges();
    setAnswerSelection(null);
    if (result.status === 'added') {
      setPendingQuotes(result.next);
    } else if (result.status === 'duplicate') {
      showToast(isEn ? 'This excerpt is already queued' : '该片段已在待发引用列表中');
    } else if (result.status === 'limit') {
      showToast(
        isEn
          ? `Up to ${MAX_PENDING_QUOTES} quoted excerpts per turn`
          : `最多同时引用 ${MAX_PENDING_QUOTES} 段回复片段`,
      );
    }
    composerRef.current?.focus();
  }, [answerSelection, qaOutline, pendingQuotes, isEn, showToast]);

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
      if (
        displayedMessages[i]?.kind === 'context_divider' ||
        displayedMessages[i]?.kind === 'compaction_anchor'
      ) {
        break;
      }
      if (displayedMessages[i]?.role === 'user') {
        prevUserText = displayedMessages[i].content;
        break;
      }
    }
    const linkedIds = new Set<string>();
    if (aiContextSeed?.conceptId && activeCourse.concepts[aiContextSeed.conceptId]) {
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
      syncWeakness: true,
      boostFsrs: true,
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
      const targetConceptIds = inlineMemoryDraft.isGlobal ? [] : inlineMemoryDraft.conceptIds;
      await workspace.saveMemory({
        courseId:
          inlineMemoryDraft.kind === 'preference' && inlineMemoryDraft.isGlobal
            ? GLOBAL_MEMORY_COURSE_ID
            : courseId,
        kind: inlineMemoryDraft.kind,
        title,
        content,
        conceptIds: targetConceptIds,
        sourceThreadId: workspace.activeThreadId ?? undefined,
        pinned: inlineMemoryDraft.pinned,
        enabled: true,
      });
      if (
        inlineMemoryDraft.kind === 'misconception' &&
        targetConceptIds.length > 0 &&
        inlineMemoryDraft.syncWeakness
      ) {
        await Promise.all(
          targetConceptIds.map((cid) =>
            markConceptWeakness(cid, {
              source: 'ai_misconception',
              reason: title,
              boostFsrs: inlineMemoryDraft.boostFsrs,
              boostLevel: 2,
              lowerMasteryTo2: false,
            }),
          ),
        );
      }
      setInlineMemoryDraft(null);
      showToast(
        inlineMemoryDraft.kind === 'misconception' &&
          targetConceptIds.length > 0 &&
          inlineMemoryDraft.syncWeakness
          ? isEn
            ? 'Saved to Memory Bank and synced to Weaknesses'
            : '已存入个人记忆并同步加入薄弱知识点本'
          : isEn
            ? 'Saved to Memory Bank'
            : '已存入个人记忆库',
      );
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
        /** Per-turn style mode from Quick Chips: appended to User message without mutating frozenSystemPrompt! */
        turnStyleModeId?: string;
        targetThread?: AiThreadRecord;
        overrideProfile?: AiProfile;
        /** When regenerating or editing an earlier turn, supply truncated base messages before this user turn */
        replaceFromMessages?: AiMessageRecord[];
        /** Reuse existing user turn message (already inside replaceFromMessages) instead of appending a new user turn */
        reuseLastUserTurn?: boolean;
        /** Force rebuilding frozenSystemPrompt (e.g., when editing Turn 1) */
        forceRebuildSystemPrompt?: boolean;
        /** Explicit one-shot overrides from custom buttons / re-search pills */
        overrideEnableSearch?: boolean;
        overrideEnableDraw?: boolean;
        overrideSearchQuery?: string;
        forceSendWithoutVision?: boolean;
      },
    ) => {
      const currentConfig = loadAiConfig();
      const parsedMacros = parseLeadingSlashMacros(rawText, customMacros);

      // P0-12: Standalone local/offline slash commands execute BEFORE `isProfileReady` checks!
      if (!options?.reuseLastUserTurn && parsedMacros.standaloneCommand) {
        const cmd = parsedMacros.standaloneCommand;
        const arg = parsedMacros.commandArg;
        setInput('');

        if (cmd === 'clear') {
          await handleInsertContextDivider();
          return;
        }

        if (cmd === 'memory') {
          if (!arg) {
            setMemoryDrawerOpen(true);
            return;
          }
          const configSecrets = collectConfigSecrets(currentConfig);
          if (containsSecretOrPii(arg, configSecrets)) {
            showToast(
              isEn
                ? 'Blocked: memory contains sensitive credentials or PII'
                : '已拦截：记忆内容包含敏感密钥或隐私信息，未保存',
            );
            return;
          }
          const { sanitized } = sanitizeMemoryText(arg, configSecrets);
          const cleanContent = sanitized.trim().slice(0, 320);
          if (!cleanContent) return;
          const title = cleanContent.slice(0, 36);
          const saved = await workspace.saveMemory({
            courseId: activeCourse.meta.id,
            kind: 'preference',
            title,
            content: cleanContent,
            pinned: false,
            enabled: true,
            origin: 'manual',
            sourceThreadId: workspace.activeThread?.id,
          });
          if (slashMemoryUndoTimerRef.current !== null) {
            window.clearTimeout(slashMemoryUndoTimerRef.current);
          }
          setLastSlashMemoryUndo({ id: saved.id, title: saved.title });
          slashMemoryUndoTimerRef.current = window.setTimeout(() => {
            slashMemoryUndoTimerRef.current = null;
            setLastSlashMemoryUndo(null);
          }, 6000);
          showToast(
            isEn
              ? `Saved to memory: "${saved.title}" (6s undo available)`
              : `已记入长期记忆「${saved.title}」（6 秒内可撤回）`,
          );
          return;
        }

        if (cmd === 'compact') {
          const prof = options?.overrideProfile ?? getActiveAiProfile(currentConfig);
          const compactMode: 'llm' | 'local' = isProfileReady(prof) ? 'llm' : 'local';
          await handleRunCompaction(compactMode, arg || undefined);
          return;
        }
      }

      // Expand user custom `/` macro (strictly single-pass, after leading macro parsing)
      let effectiveRawQuery = rawText;
      let macroModeOverride: string | undefined;
      let macroEnableSearch = parsedMacros.enableSearch;
      let macroEnableDraw = parsedMacros.enableDraw;

      if (!options?.reuseLastUserTurn && parsedMacros.customMacro) {
        const macro = parsedMacros.customMacro;
        const activeConceptTitle =
          (aiContextSeed?.conceptId && activeCourse.concepts[aiContextSeed.conceptId]?.concept.titleZh) ||
          (activeConceptId && activeCourse.concepts[activeConceptId]?.concept.titleZh) ||
          '';
        const activeModuleTitle =
          route.view === 'module'
            ? activeCourse.modules.find((m) => m.meta.id === route.moduleId)?.meta.title.zh ?? ''
            : '';
        const expanded = expandCustomMacroTemplate(macro, {
          input: parsedMacros.cleanedQuery,
          selection: aiContextSeed?.selectedText ?? '',
          concept: activeConceptTitle,
          module: activeModuleTitle,
        });
        if (macro.linkedModeId) {
          macroModeOverride = macro.linkedModeId;
          setActivePromptModeId(macro.linkedModeId);
        }
        if (expanded.effectiveExecutionMode === 'prefill') {
          const prefillBody =
            macroEnableDraw && !/^\/draw\b/i.test(expanded.expandedText)
              ? `/draw ${expanded.expandedText}`
              : expanded.expandedText;
          setInput(prefillBody);
          if (macroEnableSearch) setTurnSearchEnabled(true);
          composerRef.current?.focus();
          return;
        }
        effectiveRawQuery = expanded.expandedText;
      } else if (parsedMacros.builtInModifiers.length > 0 && parsedMacros.cleanedQuery) {
        effectiveRawQuery = parsedMacros.cleanedQuery;
      }

      const effectiveSeed =
        options?.overrideSeed !== undefined ? options.overrideSeed : aiContextSeed;
      const reusedUserMsgForCheck = options?.reuseLastUserTurn
        ? (options.replaceFromMessages ?? workspace.activeThread?.messages ?? []).slice(-1)[0]
        : undefined;
      const turnAttachmentRefs: AiMessageAttachmentRef[] = options?.reuseLastUserTurn
        ? (reusedUserMsgForCheck?.attachments ?? [])
        : pendingAttachments.map((a) => a.ref);

      const trimmed = effectiveRawQuery.trim();
      if (!trimmed && turnAttachmentRefs.length === 0) return;

      const requestProfile = options?.overrideProfile ?? getActiveAiProfile(currentConfig);
      if (isAiVaultLocked()) {
        if (!options?.reuseLastUserTurn) {
          setInput(trimmed);
        }
        openSettingsAtTab('transport');
        showToast(
          isEn
            ? 'AI keys are locked by your local password. Unlock to continue (notes and progress are unaffected).'
            : 'AI 密钥已由本地保护密码锁定，请先解锁后继续对话（学习笔记与进度不受影响）',
        );
        return;
      }
      if (!isProfileReady(requestProfile)) {
        const readiness = diagnoseProfileReadiness(requestProfile, false);
        const targetTab = readiness.ready ? 'connection' : readiness.targetTab;
        if (!options?.reuseLastUserTurn) {
          setInput(trimmed);
        }
        openSettingsAtTab(targetTab);
        showToast(
          !readiness.ready && readiness.reason === 'missing_model'
            ? isEn
              ? 'Please select or enter a chat model in Step 2 first'
              : '请先在第 2 步选择或填写要使用的聊天模型'
            : isEn
              ? 'Please finish Step 1 connection and API key setup first'
              : '请先在第 1 步完成接口连接与密钥配置',
        );
        return;
      }

      // Three-state Vision Guard for image attachments
      const modelCaps = resolveModelCapabilityMatrix(requestProfile);
      const imageAttachmentCount = turnAttachmentRefs.filter((a) => a.kind === 'image').length;
      if (
        imageAttachmentCount > 0 &&
        modelCaps.vision === 'unsupported' &&
        !options?.forceSendWithoutVision
      ) {
        setVisionGuardPrompt({
          rawText,
          modelName: requestProfile.model,
          imageCount: imageAttachmentCount,
        });
        return;
      }
      setVisionGuardPrompt(null);

      if (activeStreamRef.current) {
        activeStreamRef.current.controller.abort();
        await finalizeStreamSession(activeStreamRef.current, { aborted: true });
      }

      const effectiveModeId =
        options?.overrideModeId ??
        macroModeOverride ??
        effectiveSeed?.promptModeId ??
        activePromptModeId;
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

      let targetThread: AiThreadRecord | null =
        options?.targetThread ?? workspace.activeThread;
      if (!targetThread) {
        targetThread = await workspace.createThread({
          title: deriveThreadTitleFromPrompt(
            trimmed || turnAttachmentRefs[0]?.name || '新对话',
            contextLabel,
          ),
          promptModeId: effectiveModeId,
          anchorConceptId: effectiveSeed?.conceptId,
          anchorExamId: effectiveSeed?.examId,
          anchorQuestionId: effectiveSeed?.questionId,
          pinnedConceptIds: effectiveSeed?.conceptId ? [effectiveSeed.conceptId] : undefined,
        });
      }

      // Determine messages prior to the current user prompt for history window calculation
      const supportsToolReplayForProfile = supportsOpenAiFunctionTools(requestProfile);
      let baseThreadMessages = options?.replaceFromMessages ?? targetThread.messages;
      let historySourceMessages = options?.reuseLastUserTurn
        ? baseThreadMessages.slice(0, -1)
        : baseThreadMessages;

      let historyWindow = buildHistoryWindow(
        historySourceMessages,
        currentConfig.contextDepth,
        { supportsToolReplay: supportsToolReplayForProfile },
      );

      // Optional 85% auto-compaction based strictly on model's real context window (B7)
      if (
        currentConfig.autoCompactEnabled &&
        !options?.reuseLastUserTurn &&
        historyWindow.historyTurnsTotalSinceBoundary >= 1 &&
        baseThreadMessages[baseThreadMessages.length - 1]?.kind !== 'compaction_anchor'
      ) {
        const measuredAutoCtx = (requestProfile.models ?? []).find(
          (m) => m.id.trim() === requestProfile.model.trim(),
        )?.contextWindow;
        const autoLimitInfo = inferModelContextLimit(
          requestProfile.model,
          requestProfile.contextWindowOverride,
          measuredAutoCtx,
        );
        const autoEffectiveBudget = autoLimitInfo.limitTokens;

        let lastBoundaryPos = -1;
        for (let i = historySourceMessages.length - 1; i >= 0; i--) {
          const k = historySourceMessages[i]?.kind;
          if (k === 'context_divider' || k === 'compaction_anchor') {
            lastBoundaryPos = i;
            break;
          }
        }
        const postBoundaryMessages =
          lastBoundaryPos >= 0
            ? historySourceMessages.slice(lastBoundaryPos + 1)
            : historySourceMessages;
        const lastAssist = [...postBoundaryMessages]
          .reverse()
          .find(
            (m) =>
              m.role === 'assistant' &&
              m.kind !== 'context_divider' &&
              m.kind !== 'compaction_anchor' &&
              !m.error &&
              !m.errorInfo,
          );
        const estimatedPreTokens =
          typeof lastAssist?.telemetry?.promptTokens === 'number' &&
          lastAssist.telemetry.promptTokens > 0 &&
          lastAssist.telemetry.usageSource !== 'estimated'
            ? lastAssist.telemetry.promptTokens + estimateTextTokens(trimmed)
            : historyWindow.historyMessages.reduce(
                (sum, m) => sum + estimateTextTokens(m.content),
                0,
              ) +
              historyWindow.estimatedAttachmentTokens +
              estimateTextTokens(promptMode.systemInstruction) +
              estimateTextTokens(trimmed) +
              600;

        if (autoEffectiveBudget > 0 && estimatedPreTokens / autoEffectiveBudget >= 0.85) {
          const usedPercent = Math.min(99, Math.round((estimatedPreTokens / autoEffectiveBudget) * 100));
          const payload = await runAiCompaction({
            messages: baseThreadMessages,
            course: activeCourse,
            getConceptStatus,
            memories: workspace.memories,
            wrongItems,
            profile: requestProfile,
            useCorsProxy: currentConfig.useCorsProxy,
            corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
          });
          const autoAnchor: AiMessageRecord = {
            id: `cmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'assistant',
            kind: 'compaction_anchor',
            content: '',
            compaction: payload,
            createdAt: Date.now(),
          };
          baseThreadMessages = [...baseThreadMessages, autoAnchor];
          historySourceMessages = baseThreadMessages;
          prefixRebuiltThreadsRef.current.add(targetThread.id);
          historyWindow = buildHistoryWindow(
            historySourceMessages,
            currentConfig.contextDepth,
            { supportsToolReplay: supportsToolReplayForProfile },
          );
          showToast(t('ai.context.bannerAutoCompact', { percent: usedPercent }));
        }
      }

      // Build explicit @mention context & pinned concept boost
      const activeMentions = options?.reuseLastUserTurn ? [] : [...pendingMentions];
      const mentionConceptIds: string[] = [];
      const mentionSummaryLines: string[] = [];
      for (const chip of activeMentions) {
        if (chip.kind === 'concept' && activeCourse.concepts[chip.refId]) {
          mentionConceptIds.push(chip.refId);
          mentionSummaryLines.push(`- @Concept: ${chip.label} [ID: ${chip.refId}]`);
        } else if (chip.kind === 'module') {
          const mod = activeCourse.modules.find((m) => m.meta.id === chip.refId);
          if (mod) {
            const topCids = mod.conceptIds.slice(0, 4);
            mentionConceptIds.push(...topCids);
            mentionSummaryLines.push(
              `- @Module: ${mod.meta.title.zh} (${mod.meta.title.en}) — ${mod.conceptIds.length} concepts`,
            );
          }
        } else if (chip.kind === 'wrong_book') {
          const unresolved = wrongItems.filter((w) => !w.resolved).slice(0, 6);
          for (const w of unresolved) mentionConceptIds.push(...w.conceptIds);
          mentionSummaryLines.push(
            `- @WrongBook: ${unresolved.length} unresolved wrong questions referenced`,
          );
        } else if (chip.kind === 'weakness_book') {
          const weakIds = Object.keys(activeCourse.concepts)
            .filter((cid) => {
              const st = getConceptStatus(cid);
              return st === 'level_1' || st === 'level_2';
            })
            .slice(0, 6);
          mentionConceptIds.push(...weakIds);
          mentionSummaryLines.push(`- @WeaknessBook: ${weakIds.length} weak concepts referenced`);
        } else if (chip.kind === 'attachment') {
          mentionSummaryLines.push(`- @Attachment: ${sanitizeUntrustedContextBlock(chip.label)}`);
        }
      }
      const mentionContextBlock =
        mentionSummaryLines.length > 0
          ? `【用户显式 @提及目标】\n${mentionSummaryLines.join('\n')}`
          : undefined;

      // Visual intent detection & trusted per-turn capability token (P0-1, P0-2)
      const recentAssistantContents = historySourceMessages
        .filter((m) => m.role === 'assistant' && m.content.trim().length > 0)
        .slice(-2)
        .map((m) => m.content);
      const seedActionFlagsActive = Boolean(
        effectiveSeed &&
          (options?.overrideSeed !== undefined ||
            effectiveSeed.nonce == null ||
            consumedSeedActionNonceRef.current !== effectiveSeed.nonce),
      );
      const imageGenReady = Boolean(resolveEffectiveImageGenConfig(currentConfig));
      const visualDecision = detectVisualIntent({
        userQuery: trimmed,
        slashDraw: macroEnableDraw || Boolean(options?.overrideEnableDraw),
        enableDrawSeed: seedActionFlagsActive && Boolean(effectiveSeed?.enableDraw),
        imageGenReady,
        threadDisableImageGen: Boolean(targetThread.disableImageGen),
        recentAssistantContents,
      });

      const visualStandardsBlock = visualDecision.shouldInjectVisualStandards
        ? buildVisualStandardsTurnContext({
            includeImageGenProtocol: visualDecision.exposeImageGenProtocol,
            preferredEngine: visualDecision.preferredEngine,
            customStyleHint: loadVisualStyleHint(),
          })
        : undefined;

      // B6: Three-state web search resolution (`auto` = model decides via OpenAI Tool Calling; `force_once` = pre-search this turn then revert to `auto`; `off` = disabled)
      const forceSearchThisTurn = Boolean(
        options?.overrideEnableSearch === true ||
          macroEnableSearch ||
          (seedActionFlagsActive && Boolean(effectiveSeed?.enableSearch)) ||
          turnSearchMode === 'force_once',
      );
      const searchDisabledThisTurn =
        options?.overrideEnableSearch === false ||
        (!forceSearchThisTurn && (turnSearchMode === 'off' || currentConfig.webSearch?.enabled === false));

      if (effectiveSeed && effectiveSeed === aiContextSeed && effectiveSeed.nonce != null) {
        consumedSeedActionNonceRef.current = effectiveSeed.nonce;
      }

      const rawSearchPlan = !searchDisabledThisTurn
        ? resolveSearchExecutionPlan(currentConfig, requestProfile)
        : null;
      // In `auto` mode, silently stay off if no backend is configured; only surface degraded notice on explicit `force_once`.
      const searchPlan =
        rawSearchPlan && (forceSearchThisTurn || rawSearchPlan.tier !== 'degraded')
          ? rawSearchPlan
          : null;

      // V48-8 Byte-0 KV-Cache Invariant (`specs/07` §4 & Gate G10):
      // Freeze deterministic `[...webTools, ...kbTools]` ordering across all turns of the thread.
      // Per-turn toggles (`turnSearchMode === 'off'` or `force_once`) enforce policy via `toolChoice`
      // or JSON tool refusal rather than mutating the Byte-0 `tools` array!
      const tierBConfiguredForThread = Boolean(
        currentConfig.webSearch?.enabled !== false &&
          isTierBSearchReady(currentConfig.webSearch),
      );
      const kbToolsEnabledForTurn = Boolean(
        currentConfig.enableNoteRag && currentConfig.enableKbAgentTools !== false,
      );
      const effectiveOpenAiTools = buildFrozenOpenAiTools({
        supportsOpenAiTools: supportsToolReplayForProfile,
        webSearchTool: tierBConfiguredForThread ? WEB_SEARCH_TOOL_DEF : null,
        enableKbTools: kbToolsEnabledForTurn,
      });
      const canCallWebToolInitially = Boolean(
        !searchDisabledThisTurn && !forceSearchThisTurn && searchPlan?.tier === 'tier_b',
      );
      const isAutoToolCallingTurn = Boolean(
        effectiveOpenAiTools && (canCallWebToolInitially || kbToolsEnabledForTurn),
      );
      const shouldRunPhase1TierBPreSearch = Boolean(
        forceSearchThisTurn && searchPlan?.tier === 'tier_b',
      );

      const secrets = Array.from(
        new Set([
          ...collectSecretsForRedaction(requestProfile),
          ...collectConfigSecrets(currentConfig),
        ]),
      );
      const safeVisibleUserContent = redactSecrets(trimmed, secrets);
      const now = Date.now();
      const userMsgId = `u-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const assistantMsgId = `a-${now}-${Math.random().toString(36).slice(2, 6)}`;

      const selectedQuote = effectiveSeed?.selectedText?.trim()
        ? redactSecrets(effectiveSeed.selectedText.trim(), secrets).slice(0, 1200)
        : undefined;
      const anchorConceptId = effectiveSeed?.conceptId ?? targetThread.anchorConceptId;
      const persistedSelectionAnchors =
        effectiveSeed?.selectionAnchors && effectiveSeed.selectionAnchors.length > 0
          ? effectiveSeed.selectionAnchors.slice(0, 4).map((a) => ({
              ...a,
              quote: redactSecrets(a.quote, secrets).slice(0, 600),
            }))
          : undefined;
      const persistedAnchorLang =
        effectiveSeed?.anchorLang ?? persistedSelectionAnchors?.[0]?.lang;

      const reusedUserMsg = options?.reuseLastUserTurn
        ? baseThreadMessages[baseThreadMessages.length - 1]
        : undefined;
      const activeUserMsgId = options?.reuseLastUserTurn
        ? (reusedUserMsg?.id ?? userMsgId)
        : userMsgId;
      const rawTurnQuotes: AiQuotedExcerpt[] = options?.reuseLastUserTurn
        ? (reusedUserMsg?.quotedExcerpts ?? [])
        : [...pendingQuotes];
      const safeTurnQuotes: AiQuotedExcerpt[] = rawTurnQuotes
        .map((q) => ({
          ...q,
          excerpt: redactSecrets(q.excerpt, secrets).trim().slice(0, 1800),
        }))
        .filter((q) => q.excerpt.length > 0)
        .slice(0, MAX_PENDING_QUOTES);

      const nextMessagesBeforeAssistant: AiMessageRecord[] = options?.reuseLastUserTurn
        ? [...baseThreadMessages]
        : [
            ...baseThreadMessages,
            {
              id: userMsgId,
              role: 'user',
              kind: 'message',
              content: safeVisibleUserContent,
              contextLabel,
              promptModeId: effectiveModeId,
              ...(selectedQuote ? { selectedQuote } : {}),
              ...(persistedSelectionAnchors
                ? { selectionAnchors: persistedSelectionAnchors }
                : {}),
              ...(persistedAnchorLang ? { anchorLang: persistedAnchorLang } : {}),
              ...(safeTurnQuotes.length > 0 ? { quotedExcerpts: safeTurnQuotes } : {}),
              ...(turnAttachmentRefs.length > 0 ? { attachments: turnAttachmentRefs } : {}),
              ...(anchorConceptId ? { anchorConceptId } : {}),
              createdAt: now,
            },
          ];

      const shouldAutoRename =
        baseThreadMessages.length === 0 &&
        (!targetThread.title || targetThread.title === '新对话');

      const threadAfterUser =
        (await workspace.updateThread(targetThread.id, (prev) => ({
          ...prev,
          title: shouldAutoRename
            ? deriveThreadTitleFromPrompt(
                safeVisibleUserContent || turnAttachmentRefs[0]?.name || '新对话',
                contextLabel,
              )
            : prev.title,
          anchorConceptId: prev.anchorConceptId ?? effectiveSeed?.conceptId,
          promptModeId: prev.promptModeId ?? effectiveModeId,
          messages: nextMessagesBeforeAssistant,
          messageCount: nextMessagesBeforeAssistant.length,
          updatedAt: Date.now(),
        }))) ?? {
          ...targetThread,
          messages: nextMessagesBeforeAssistant,
          messageCount: nextMessagesBeforeAssistant.length,
          updatedAt: Date.now(),
        };

      userScrolledUpRef.current = false;
      if (!options?.reuseLastUserTurn && !options?.replaceFromMessages) {
        setInput('');
        setPendingQuotes([]);
        setPendingMentions([]);
        clearPendingAttachments();
        // B5: Atomically consume ephemeral selection excerpt fields once Turn 1 user message is persisted
        consumeAiSeedExcerpt();
        // B6: Revert one-shot `force_once` immediately back to `auto` after sending
        if (turnSearchMode === 'force_once') {
          setTurnSearchMode('auto');
        }
      }
      setInlineMemoryDraft(null);
      setInlineAnnotationDraft(null);
      setAnswerSelection(null);
      setEditingUserTurnId(null);
      setSwitchModelTurnId(null);
      setTransportEvent(null);

      // Mount streaming bubble IMMEDIATELY (lights up Stop button during searching phase!)
      const controller = new AbortController();
      const isolator = new IncrementalProtocolIsolator();
      const initialPhase: 'searching' | 'streaming' = shouldRunPhase1TierBPreSearch
        ? 'searching'
        : 'streaming';

      const streamSlotSigCounts = new Map<string, number>();

      const session: ActiveStreamSession = {
        threadId: targetThread.id,
        courseId: activeCourse.meta.id,
        threadSnapshot: threadAfterUser,
        assistantMessageId: assistantMsgId,
        controller,
        apiKeysToRedact: secrets,
        phase: initialPhase,
        content: '',
        reasoning: '',
        isolator,
        visualDecision,
        threadDisableImageGen: Boolean(targetThread.disableImageGen),
        streamSlotSigCounts,
        modelName: requestProfile.model.trim(),
        providerLabel: PROVIDER_LABEL[requestProfile.provider],
        citedConcepts: [],
        sourceCitations: [],
        webCitations: [],
        webMediaCatalog: [],
        kbToolTrace: [],
        injectedMemoryIds: [],
        promptModeId: effectiveModeId,
        diagnosticsSummary: '',
        inspectorDetail: {
          promptModeLabel: promptMode.label,
          contextDepth: currentConfig.contextDepth,
          usedChars: 0,
          totalBudget: 0,
          citedCount: 0,
          pinnedMemoryCount: 0,
          dynamicMemoryCount: 0,
          memoryTitles: [],
          comparisonsCount: 0,
          examplesCount: 0,
          skippedDeliveredCount: 0,
          channelAHits: 0,
          channelBHits: 0,
          topologyAncestors: [],
          topologyDescendants: [],
          topologySiblings: [],
          pinnedConceptCount: 0,
          telemetrySnippets: [],
        },
        createdAt: Date.now(),
        finalized: false,
      };
      activeStreamRef.current = session;

      setStreamingView({
        threadId: targetThread.id,
        phase: initialPhase,
        searchQuery: options?.overrideSearchQuery || trimmed,
        searchProvider: shouldRunPhase1TierBPreSearch && searchPlan?.tier === 'tier_b'
          ? searchPlan.provider
          : undefined,
        message: {
          id: assistantMsgId,
          role: 'assistant',
          kind: 'message',
          content: '',
          reasoning: '',
          modelName: session.modelName,
          providerLabel: session.providerLabel,
          promptModeId: effectiveModeId,
          createdAt: session.createdAt,
        },
      });

      // Phase 1: Optional Tier B pre-search ONLY for explicit `force_once` / `/search` / rerun turns.
      // In `auto` mode with OpenAI Function Tools, skip Phase 1 completely (0ms latency for in-course questions!).
      let webSearchContextBlock: string | undefined;
      let useTierANativeSearch = false;

      if (searchPlan) {
        if (searchPlan.tier === 'degraded') {
          session.searchMeta = {
            provider: 'degraded',
            query: trimmed,
            degraded: true,
            errorReason: searchPlan.reason,
          };
          showToast(isEn ? searchPlan.messageEn : searchPlan.messageZh);
        } else if (searchPlan.tier === 'tier_a') {
          // Tier A native search (Gemini/Anthropic/OpenAI Responses) is inherently model-triggered in `auto` and `force_once`
          useTierANativeSearch = true;
          session.searchMeta = {
            provider: searchPlan.provider,
            query: options?.overrideSearchQuery || trimmed,
          };
        } else if (shouldRunPhase1TierBPreSearch && searchPlan.tier === 'tier_b') {
          try {
            const activeConceptTitle = anchorConceptId
              ? activeCourse.concepts[anchorConceptId]?.concept.titleZh
              : undefined;
            const searchQueryResolved = options?.overrideSearchQuery?.trim()
              ? { query: options.overrideSearchQuery.trim(), usedLlmRewrite: false }
              : await resolveSearchQueryWithOptionalRewrite({
                  rawQuery: trimmed,
                  selectedQuote,
                  activeConceptTitle,
                  mentionLabels: activeMentions.map((m) => m.label),
                  historyMessages: historyWindow.historyMessages,
                  profile: requestProfile,
                  useCorsProxy: currentConfig.useCorsProxy,
                  corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
                  signal: controller.signal,
                });

            if (controller.signal.aborted || session.finalized) {
              await finalizeStreamSession(session, { aborted: true });
              return;
            }

            setStreamingView((prev) =>
              prev && prev.message.id === assistantMsgId
                ? {
                    ...prev,
                    phase: 'searching',
                    searchQuery: searchQueryResolved.query,
                    searchProvider: searchPlan.provider,
                  }
                : prev,
            );

            const searchRes = await runTierBWebSearch({
              query: searchQueryResolved.query,
              rawUserPrompt: trimmed,
              aiConfig: currentConfig,
              signal: controller.signal,
            });
            if (controller.signal.aborted || session.finalized) {
              await finalizeStreamSession(session, { aborted: true });
              return;
            }
            session.webCitations = searchRes.citations;
            session.webMediaCatalog = searchRes.mediaCatalog;
            session.searchMeta = searchRes.meta;
            webSearchContextBlock = formatWebSearchContextBlock(searchRes);
          } catch (searchErr) {
            if (controller.signal.aborted || session.finalized) {
              await finalizeStreamSession(session, { aborted: true });
              return;
            }
            const errMsg = redactSecrets(
              searchErr instanceof Error ? searchErr.message : String(searchErr),
              secrets,
            );
            session.searchMeta = {
              provider: searchPlan.provider,
              query: options?.overrideSearchQuery || trimmed,
              degraded: true,
              errorReason: errMsg,
            };
            showToast(
              isEn
                ? `Web search degraded (${errMsg.slice(0, 80)}); answering from course notes.`
                : `联网检索暂时降级（${errMsg.slice(0, 80)}），已继续使用课程笔记作答。`,
            );
          }
        }
      }

      if (controller.signal.aborted) {
        await finalizeStreamSession(session, { aborted: true });
        return;
      }

      session.phase = 'streaming';

      // Build RAG context via V48-8 5-Stage Precision Retrieval Pipeline + monotonic SourceCitationRegistry
      const activeMemoriesForRag = currentConfig.enablePersonalMemory
        ? workspace.memories
        : [];
      const citationRegistry = new SourceCitationRegistry();
      const noteChunks = currentConfig.enableNoteRag
        ? buildUserNotePassageChunks(activeCourse, conceptProgress)
        : [];
      const effectiveRagUserQuery =
        trimmed || turnAttachmentRefs.map((a) => a.name).join(' ');

      let precisionRetrieval: PrecisionRetrievalResult | undefined;
      if (currentConfig.enableNoteRag && (effectiveRagUserQuery.trim() || effectiveSeed)) {
        try {
          precisionRetrieval = await runPrecisionRetrievalPipeline({
            course: activeCourse,
            userQuery: effectiveRagUserQuery,
            aiConfig: currentConfig,
            seed: effectiveSeed,
            noteChunks,
            promptModeId: effectiveModeId,
            signal: controller.signal,
            secrets,
          });
        } catch (ragErr) {
          if (
            controller.signal.aborted ||
            session.finalized ||
            (ragErr instanceof Error && ragErr.name === 'AbortError')
          ) {
            await finalizeStreamSession(session, { aborted: true });
            return;
          }
          // Non-abort unexpected error degrades gracefully to synchronous lexical buildAiRagContext
        }
      }

      if (controller.signal.aborted || session.finalized) {
        await finalizeStreamSession(session, { aborted: true });
        return;
      }

      const mergedPinnedForRag = Array.from(
        new Set([...(targetThread.pinnedConceptIds ?? []), ...mentionConceptIds]),
      );

      // B7 + Gate 3 (Bug 3A): Reuse immutable thread-level `frozenSystemPrompt` unless first turn,
      // explicit role/refresh rebuild, or first committed user turn after a `compaction_anchor`.
      const hasPendingPrefixRebuild = prefixRebuiltThreadsRef.current.has(targetThread.id);
      const isFirstCommittedTurnAfterCompaction =
        Boolean(historyWindow.activeCompactionAnchorId) && historyWindow.historyTurnsKept === 0;
      const shouldFreezeNewSystemPrompt = shouldRebuildFrozenSystemPrompt({
        forceRebuild: options?.forceRebuildSystemPrompt,
        hasPendingRebuildFlag: hasPendingPrefixRebuild,
        activeCompactionAnchorId: historyWindow.activeCompactionAnchorId,
        historyTurnsKept: historyWindow.historyTurnsKept,
        existingFrozenSystemPrompt: threadAfterUser.frozenSystemPrompt,
      });
      const pinnedMemoriesForFreeze = currentConfig.enablePersonalMemory
        ? workspace.memories
            .filter(
              (m) =>
                m.enabled &&
                m.pinned &&
                (m.courseId === activeCourse.meta.id ||
                  (m.courseId === GLOBAL_MEMORY_COURSE_ID && m.kind === 'preference')),
            )
            .slice(0, 4)
        : [];
      const threadSystemMode = getPromptModeById(
        threadAfterUser.promptModeId ?? activePromptModeId,
        workspace.promptPresets,
      );
      const rawEffectiveSystemPrompt = shouldFreezeNewSystemPrompt
        ? buildStableSystemPrompt(
            activeCourse,
            threadSystemMode,
            pinnedMemoriesForFreeze,
            requestProfile.systemAddon,
            styleSliders,
          )
        : threadAfterUser.frozenSystemPrompt!;
      const nextFrozenSystemPromptMeta = shouldFreezeNewSystemPrompt
        ? computeFrozenSystemPromptMeta({
            promptModeId: threadSystemMode.id,
            systemAddon: requestProfile.systemAddon,
            styleSliders,
            pinnedMemories: pinnedMemoriesForFreeze,
          })
        : threadAfterUser.frozenSystemPromptMeta;

      const rag = buildAiRagContext({
        course: activeCourse,
        searchEngine,
        userQuery: effectiveRagUserQuery,
        seed: effectiveSeed,
        enableNoteRag: currentConfig.enableNoteRag,
        getConceptNote,
        getConceptAnnotations,
        pinnedConceptIds: mergedPinnedForRag,
        getExamDraft,
        examAttempts,
        systemAddon: requestProfile.systemAddon,
        promptModeId: effectiveModeId,
        customPromptPresets: workspace.promptPresets,
        styleSliders,
        precisionRetrieval,
        ragTopologyMode: currentConfig.ragTopologyMode,
        ragTopN: currentConfig.rerank?.topN ?? currentConfig.ragTopN,
        extraNoteChunks: noteChunks,
        citationRegistry,
        contextDepth: currentConfig.contextDepth,
        languageMode,
        enablePersonalMemory: currentConfig.enablePersonalMemory,
        memories: activeMemoriesForRag,
        deliveredConceptIds: historyWindow.deliveredConceptIds,
        getConceptStatus,
        getConceptFlag,
        wrongItems,
        fsrsCards,
        visualStandardsBlock,
        webSearchContextBlock,
        mentionContextBlock,
        frozenSystemPrompt: rawEffectiveSystemPrompt,
      });

      session.retrievalMeta = precisionRetrieval?.meta;
      const inspectorDetail = buildInspectorDetail(
        rag,
        promptMode,
        workspace.memories,
        session.retrievalMeta,
        0,
      );
      const diagnosticsSummary = buildPersistedDiagnosticsSummary(inspectorDetail);

      session.citedConcepts = [...rag.citedConcepts];
      session.sourceCitations = citationRegistry.snapshot();
      session.injectedMemoryIds = rag.injectedMemoryIds;
      session.diagnosticsSummary = diagnosticsSummary;
      session.inspectorDetail = inspectorDetail;
      inspectorDetailMapRef.current.set(assistantMsgId, inspectorDetail);

      // B10: Strictly isolate explicit user asks from passive RAG citations & thread pinnedConceptIds!
      const explicitAskConceptIds = Array.from(
        new Set(
          [
            effectiveSeed?.conceptId ?? targetThread.anchorConceptId,
            ...(effectiveSeed?.conceptIds ?? []),
            ...mentionConceptIds,
          ].filter((cid): cid is string => Boolean(cid && activeCourse.concepts[cid])),
        ),
      );
      if (explicitAskConceptIds.length > 0 && !options?.reuseLastUserTurn) {
        void recordAiConceptAsk(explicitAskConceptIds);
      }

      setStreamingView((prev) =>
        prev && prev.message.id === assistantMsgId
          ? {
              ...prev,
              phase: 'streaming',
              activePhase: 'streaming',
              message: {
                ...prev.message,
                citedConcepts: session.citedConcepts,
                ...(session.sourceCitations.length > 0
                  ? { sourceCitations: session.sourceCitations }
                  : {}),
                ...(session.webCitations.length > 0
                  ? { webCitations: session.webCitations }
                  : {}),
                ...(session.webMediaCatalog.length > 0
                  ? { webMediaCatalog: session.webMediaCatalog }
                  : {}),
                ...(session.searchMeta ? { searchMeta: session.searchMeta } : {}),
                ...(session.retrievalMeta
                  ? {
                      retrievalMeta: session.retrievalMeta,
                      retrievalTelemetry: session.retrievalMeta,
                    }
                  : {}),
                injectedMemoryIds: rag.injectedMemoryIds,
                diagnosticsSummary,
              },
            }
          : prev,
      );

      // B7 + EGM E7: Reuse frozenModelPayload verbatim on Regenerate when search/context is unchanged;
      // otherwise assemble pure-text llmUserMessage (without `<attached_file>` / base64), append any
      // Quick-Chip `<turn_style_instruction>` at the end of the User turn, redact, and write back
      // atomically BEFORE calling `streamAiChat`!
      const canReuseFrozenPayload = Boolean(
        options?.reuseLastUserTurn &&
          reusedUserMsg?.frozenModelPayload &&
          reusedUserMsg.frozenModelPayload.trim().length > 0 &&
          !forceSearchThisTurn &&
          !options?.overrideSearchQuery &&
          !options?.turnStyleModeId,
      );

      const turnStyleMode = options?.turnStyleModeId
        ? getPromptModeById(options.turnStyleModeId, workspace.promptPresets)
        : null;
      const turnStyleBlock = turnStyleMode ? buildTurnStyleInstructionBlock(turnStyleMode) : '';

      const baseModelUserPrompt = formatUserMessageForModel(
        trimmed || (isEn ? 'Please analyze the attached file(s).' : '请结合所附文件进行分析与讲解。'),
        safeTurnQuotes,
      );
      const modelUserPrompt = turnStyleBlock
        ? `${baseModelUserPrompt}\n\n${turnStyleBlock}`
        : baseModelUserPrompt;
      const llmUserMessage = canReuseFrozenPayload
        ? reusedUserMsg!.frozenModelPayload!
        : rag.turnContextBlock
          ? `${rag.turnContextBlock}\n\n${modelUserPrompt}`
          : modelUserPrompt;

      const {
        frozenUserPayload: redactedFrozenPayload,
        frozenSystemPrompt: frozenSystemPromptToSend,
      } = prepareFrozenTurnWirePayloads({
        rawUserPayload: llmUserMessage,
        rawSystemPrompt: rawEffectiveSystemPrompt,
        secrets,
      });
      const deliveredConceptIdsInPayload = canReuseFrozenPayload
        ? Array.from(new Set(reusedUserMsg?.deliveredConceptIdsInPayload ?? []))
        : Array.from(new Set(rag.citedConcepts.map((c) => c.conceptId)));

      // Write back `frozenModelPayload`, `deliveredConceptIdsInPayload`, and `frozenSystemPrompt`
      // BEFORE calling `streamAiChat` (triggers deferred GC on any prior committed compaction_anchor).
      const threadWithFrozenPayload =
        (await workspace.updateThread(targetThread.id, (prev) => {
          const nextMsgs = prev.messages.map((m) =>
            m.id === activeUserMsgId
              ? {
                  ...m,
                  frozenModelPayload: redactedFrozenPayload,
                  ...(deliveredConceptIdsInPayload.length > 0
                    ? { deliveredConceptIdsInPayload }
                    : {}),
                }
              : m,
          );
          const updated: AiThreadRecord = {
            ...prev,
            frozenSystemPrompt: frozenSystemPromptToSend,
            ...(nextFrozenSystemPromptMeta
              ? { frozenSystemPromptMeta: nextFrozenSystemPromptMeta }
              : {}),
            messages: nextMsgs,
            messageCount: nextMsgs.length,
            updatedAt: Date.now(),
          };
          return prunePreBoundaryCachePayloads(updated);
        })) ?? session.threadSnapshot;
      session.threadSnapshot = threadWithFrozenPayload;

      // Gate 1 (Bug 1A): Send the EXACT persisted `redactedFrozenPayload` on Turn 1 so wire bytes
      // === persisted `frozenModelPayload` === Turn 2+ replayed prefix by construction (zero secret leak & zero >24K drift).
      const currentTurnChatMessage: AiChatMessage = {
        role: 'user',
        content: redactedFrozenPayload,
        ...(turnAttachmentRefs.length > 0
          ? { attachmentRefs: turnAttachmentRefs, includeBinaryAttachments: true }
          : {}),
      };

      const hydrated = await hydrateMultimodalMessages(
        [...historyWindow.historyMessages, currentTurnChatMessage],
        { supportsNativePdf: modelCaps.nativePdf },
      );

      const fallbackProfile = requestProfile.fallbackProfileId
        ? currentConfig.profiles.find((p) => p.id === requestProfile.fallbackProfileId) ?? null
        : null;

      const promptCacheKey = `sk-t-${targetThread.id}`;
      const prefixHash = computePrefixFingerprint({
        tools: effectiveOpenAiTools,
        systemPrompt: frozenSystemPromptToSend,
        historyMessages: hydrated.messages.slice(0, -1),
      });
      const prefixRebuiltThisTurn =
        hasPendingPrefixRebuild ||
        isFirstCommittedTurnAfterCompaction ||
        Boolean(options?.forceRebuildSystemPrompt);
      prefixRebuiltThreadsRef.current.delete(targetThread.id);

      const makeStreamCallbacks = () => ({
        onTransportEvent: (evt: AiTransportEvent) => {
          if (session.finalized) return;
          setTransportEvent(evt);
        },
        onPayloadTrimmedWarning: () => {
          showToast(t('ai.cache.payloadTooLargeWarn'));
        },
        onToken: (delta: string) => {
          if (session.finalized) return;
          const iso = session.isolator.push(delta);
          let changed = false;
          if (iso.proseDelta) {
            session.content += iso.proseDelta;
            changed = true;
          }
          for (const completed of iso.completedTasks) {
            if (completed.directive) {
              const sig = `${completed.directive.aspectRatio}::${completed.directive.prompt.replace(/\s+/g, ' ').trim().toLowerCase()}`;
              const occ = session.streamSlotSigCounts.get(sig) ?? 0;
              session.streamSlotSigCounts.set(sig, occ + 1);
              const slotSuffix = occ > 0 ? `occ-${occ}` : undefined;
              aiImageTaskManager.enqueueFromStream({
                directive: completed.directive,
                slotSuffix,
                threadId: targetThread!.id,
                messageId: assistantMsgId,
                slotIndex: completed.slotIndex,
                allowAutoImageGenThisTurn: visualDecision.allowAutoImageGenThisTurn,
                graceMs: visualDecision.autoImageGraceMs,
                threadDisableImageGen: Boolean(targetThread!.disableImageGen),
              });
              const marker = formatCanonicalImageDirectiveMarker(completed.directive);
              session.content = session.content.trimEnd()
                ? `${session.content.trimEnd()}\n\n${marker}\n\n`
                : `${marker}\n\n`;
              changed = true;
            }
          }
          for (const malformed of iso.malformedTasks) {
            aiImageTaskManager.registerMalformedTask({
              threadId: targetThread!.id,
              messageId: assistantMsgId,
              slotIndex: malformed.slotIndex,
              rawPayload: malformed.rawPayload,
              errorReason: malformed.errorReason || 'Malformed image_gen task',
            });
            const malMarker = formatMalformedImageDirectiveMarker(
              malformed.rawPayload,
              malformed.errorReason || 'Malformed image_gen task',
              malformed.slotIndex,
            );
            session.content = session.content.trimEnd()
              ? `${session.content.trimEnd()}\n\n${malMarker}\n\n`
              : `${malMarker}\n\n`;
            changed = true;
          }
          if (changed) {
            setStreamingView((prev) =>
              prev && prev.message.id === assistantMsgId
                ? {
                    ...prev,
                    message: { ...prev.message, content: session.content },
                  }
                : prev,
            );
          }
        },
        onReasoningToken: (delta: string) => {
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

      try {
        let finalResult = await streamAiChat({
          profile: requestProfile,
          fallbackProfile,
          useCorsProxy: currentConfig.useCorsProxy,
          corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
          systemPrompt: frozenSystemPromptToSend,
          messages: hydrated.messages,
          signal: controller.signal,
          enableNativeSearch: useTierANativeSearch,
          tools: effectiveOpenAiTools,
          toolChoice: effectiveOpenAiTools
            ? isAutoToolCallingTurn
              ? 'auto'
              : 'none'
            : undefined,
          // Allow up to 2 parallel read-only `kb_read` calls per round when KB tools are active
          parallelToolCalls: effectiveOpenAiTools
            ? kbToolsEnabledForTurn
              ? undefined
              : false
            : undefined,
          promptCacheKey,
          extraSecrets: secrets,
          ...makeStreamCallbacks(),
        });

        // Abort Checkpoint #1: Immediately halt if aborted during initial completion
        if (controller.signal.aborted || session.finalized) {
          await finalizeStreamSession(session, { aborted: true });
          return;
        }

        // V48-8 Unified Bounded Multi-Round Tool Loop (`specs/07` §4 & Gate G10):
        // - `MAX_KB_TOOL_ROUNDS = 2`, `MAX_SEARCH_ROUNDS = 1`, `MAX_TOTAL_TOOL_ROUNDS = 3`, `MAX_TOOL_RESULT_CHARS_PER_TURN = 4200`
        // - Up to 2 parallel read-only `kb_read` calls per round
        // - Cross-Tool Anti-Exfiltration Firewall: once `kb_search` or `kb_read` runs, ANY subsequent
        //   `web_search` in the same turn is hard-blocked (`web_search_blocked_after_private_kb_read`)!
        // - Byte-0 `effectiveOpenAiTools` stays 100% frozen across all rounds (`toolChoice: 'none'` when budget exhausted).
        let totalToolRounds = 0;
        let kbToolRoundsUsed = 0;
        let webSearchRoundsUsed = shouldRunPhase1TierBPreSearch ? 1 : 0;
        let totalToolResultChars = 0;
        let privateKbAccessedThisTurn = false;
        const seenToolCallSignatures = new Set<string>();
        const dynamicDeliveredConceptIds = new Set<string>(deliveredConceptIdsInPayload);
        const frozenRounds: AiFrozenToolRound[] = [];
        let loopMessages: AiChatMessage[] = [...hydrated.messages];

        const syncLiveCitationsAndTraceToStreamingView = () => {
          session.sourceCitations = citationRegistry.snapshot();
          setStreamingView((prev) =>
            prev && prev.message.id === assistantMsgId
              ? {
                  ...prev,
                  message: {
                    ...prev.message,
                    citedConcepts: [...session.citedConcepts],
                    ...(session.sourceCitations.length > 0
                      ? { sourceCitations: session.sourceCitations }
                      : {}),
                    ...(session.kbToolTrace.length > 0
                      ? { kbToolTrace: [...session.kbToolTrace] }
                      : {}),
                  },
                }
              : prev,
          );
        };

        while (
          isAutoToolCallingTurn &&
          effectiveOpenAiTools &&
          !finalResult.toolsStripped &&
          (finalResult.toolCalls?.length ?? 0) > 0 &&
          totalToolRounds < MAX_TOTAL_TOOL_ROUNDS
        ) {
          // Abort Checkpoint #1 (per round)
          if (controller.signal.aborted || session.finalized) {
            await finalizeStreamSession(session, { aborted: true });
            return;
          }

          const roundToolCalls: AiToolCall[] = finalResult.toolCalls!;
          const roundFillerContent = finalResult.content;
          const roundReasoning = finalResult.reasoning;
          session.content = '';
          session.isolator = new IncrementalProtocolIsolator();
          session.streamSlotSigCounts.clear();

          const toolResults: Array<{ toolCallId: string; name: string; content: string }> = [];
          let roundKbSearchCount = 0;
          let roundKbReadCount = 0;
          let roundWebSearchCount = 0;
          let roundUsedKb = false;
          let roundUsedWeb = false;
          const currentRoundNum = totalToolRounds + 1;

          for (const call of roundToolCalls) {
            const fnName = (call?.function?.name ?? '').trim();

            if (fnName === 'kb_search' || fnName === 'kb_read') {
              // Arm Cross-Tool Anti-Exfiltration Firewall immediately upon any `kb_*` invocation!
              privateKbAccessedThisTurn = true;

              if (!kbToolsEnabledForTurn || kbToolRoundsUsed >= MAX_KB_TOOL_ROUNDS) {
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content:
                    '<kb_tool_result untrusted="true">\n{"ok":false,"error":"kb_tool_round_budget_exhausted"}\n</kb_tool_result>',
                });
                continue;
              }

              if (fnName === 'kb_search' && roundKbSearchCount >= 1) {
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content:
                    '<kb_tool_result untrusted="true" tool="kb_search">\n{"ok":false,"error":"parallel_kb_search_limit_exceeded_max_1"}\n</kb_tool_result>',
                });
                continue;
              }
              if (fnName === 'kb_read' && roundKbReadCount >= MAX_PARALLEL_KB_READS_PER_ROUND) {
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content:
                    '<kb_tool_result untrusted="true" tool="kb_read">\n{"ok":false,"error":"parallel_kb_read_limit_exceeded_max_2"}\n</kb_tool_result>',
                });
                continue;
              }

              const kbVerdict = validateKbToolCall(call);
              if (!kbVerdict.ok) {
                session.kbToolTrace.push({
                  round: currentRoundNum,
                  toolName: fnName,
                  toolCallId: call.id,
                  ok: false,
                  error: kbVerdict.error,
                });
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: kbVerdict.blockedContent,
                });
                continue;
              }

              if (seenToolCallSignatures.has(kbVerdict.canonicalSignature)) {
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: `<kb_tool_result untrusted="true" tool="${fnName}">\n{"ok":true,"duplicate":true,"info":"Already executed in this turn; refer to the earlier tool result above."}\n</kb_tool_result>`,
                });
                continue;
              }

              const remainingChars = MAX_TOOL_RESULT_CHARS_PER_TURN - totalToolResultChars;
              if (remainingChars < 180) {
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: `<kb_tool_result untrusted="true" tool="${fnName}">\n{"ok":false,"error":"turn_tool_char_budget_exhausted"}\n</kb_tool_result>`,
                });
                continue;
              }

              // Abort Checkpoint #2: Before executing local KB tool
              if (controller.signal.aborted || session.finalized) {
                await finalizeStreamSession(session, { aborted: true });
                return;
              }

              if (kbVerdict.toolName === 'kb_search') {
                roundKbSearchCount++;
                session.phase = 'kb_searching';
                setStreamingView((prev) =>
                  prev && prev.message.id === assistantMsgId
                    ? {
                        ...prev,
                        phase: 'kb_searching',
                        activePhase: 'kb_searching',
                        searchQuery: kbVerdict.query,
                        kbQuery: kbVerdict.query,
                        message: { ...prev.message, content: '' },
                      }
                    : prev,
                );

                try {
                  const kbSearchOut = await executeKbSearchTool({
                    course: activeCourse,
                    aiConfig: currentConfig,
                    query: kbVerdict.query,
                    moduleHint: kbVerdict.moduleHint,
                    maxResults: kbVerdict.maxResults,
                    noteChunks,
                    languageMode,
                    citationRegistry,
                    getExamDraft,
                    examAttempts,
                    maxChars: Math.min(MAX_KB_READ_CHARS, remainingChars),
                    signal: controller.signal,
                    secrets,
                  });

                  // Abort Checkpoint #3: Immediately after async `kb_search` resolves
                  if (controller.signal.aborted || session.finalized) {
                    await finalizeStreamSession(session, { aborted: true });
                    return;
                  }

                  seenToolCallSignatures.add(kbVerdict.canonicalSignature);
                  roundUsedKb = true;
                  totalToolResultChars += kbSearchOut.content.length;

                  for (const cc of kbSearchOut.citedConcepts) {
                    if (!session.citedConcepts.some((c) => c.conceptId === cc.conceptId)) {
                      session.citedConcepts.push(cc);
                    }
                  }
                  session.kbToolTrace.push({
                    round: currentRoundNum,
                    toolCallId: call.id,
                    ...kbSearchOut.traceEntry,
                  });
                  syncLiveCitationsAndTraceToStreamingView();

                  toolResults.push({
                    toolCallId: call.id,
                    name: fnName,
                    content: kbSearchOut.content,
                  });
                } catch (kbSearchErr) {
                  if (
                    controller.signal.aborted ||
                    session.finalized ||
                    (kbSearchErr instanceof Error && kbSearchErr.name === 'AbortError')
                  ) {
                    await finalizeStreamSession(session, { aborted: true });
                    return;
                  }
                  const errMsg = redactSecrets(
                    kbSearchErr instanceof Error ? kbSearchErr.message : String(kbSearchErr),
                    secrets,
                  ).slice(0, 140);
                  session.kbToolTrace.push({
                    round: currentRoundNum,
                    toolName: 'kb_search',
                    toolCallId: call.id,
                    query: kbVerdict.query,
                    ok: false,
                    error: errMsg,
                  });
                  toolResults.push({
                    toolCallId: call.id,
                    name: fnName,
                    content: `<kb_tool_result untrusted="true" tool="kb_search">\n${JSON.stringify({ ok: false, error: 'kb_search_failed', detail: errMsg })}\n</kb_tool_result>`,
                  });
                }
              } else {
                // `kb_read`
                roundKbReadCount++;
                const previewRec = activeCourse.concepts[kbVerdict.conceptId];
                const previewTitle =
                  previewRec?.concept.titleZh ||
                  previewRec?.concept.titleEn ||
                  kbVerdict.conceptId;
                session.phase = 'kb_reading';
                setStreamingView((prev) =>
                  prev && prev.message.id === assistantMsgId
                    ? {
                        ...prev,
                        phase: 'kb_reading',
                        activePhase: 'kb_reading',
                        searchQuery: previewTitle,
                        kbConceptTitle: previewTitle,
                        message: { ...prev.message, content: '' },
                      }
                    : prev,
                );

                const kbReadOut = executeKbReadTool({
                  course: activeCourse,
                  conceptId: kbVerdict.conceptId,
                  includeExamples: kbVerdict.includeExamples,
                  includeComparisons: kbVerdict.includeComparisons,
                  languageMode,
                  getConceptNote,
                  getConceptAnnotations,
                  getExamDraft,
                  examAttempts,
                  citationRegistry,
                  maxChars: Math.min(MAX_KB_READ_CHARS, remainingChars),
                });

                // Abort Checkpoint #3
                if (controller.signal.aborted || session.finalized) {
                  await finalizeStreamSession(session, { aborted: true });
                  return;
                }

                seenToolCallSignatures.add(kbVerdict.canonicalSignature);
                roundUsedKb = true;
                totalToolResultChars += kbReadOut.content.length;

                if (kbReadOut.ok) {
                  dynamicDeliveredConceptIds.add(kbReadOut.conceptId);
                  if (
                    !session.citedConcepts.some(
                      (c) => c.conceptId === kbReadOut.citedConcept.conceptId,
                    )
                  ) {
                    session.citedConcepts.push(kbReadOut.citedConcept);
                  }
                }
                session.kbToolTrace.push({
                  round: currentRoundNum,
                  toolCallId: call.id,
                  ...kbReadOut.traceEntry,
                });
                syncLiveCitationsAndTraceToStreamingView();

                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: kbReadOut.content,
                });
              }
              continue;
            }

            if (fnName === 'web_search') {
              // Cross-Tool Anti-Exfiltration Firewall (`specs/07` §4.3 & Gate G10):
              // Block ANY `web_search` once `kb_search` or `kb_read` has run in this turn!
              const crossToolGuard = evaluateCrossToolExfiltrationFirewall({
                toolName: fnName,
                privateKbAccessedThisTurn,
              });
              if (!crossToolGuard.allowed) {
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: crossToolGuard.blockedJson,
                });
                continue;
              }

              if (roundWebSearchCount >= 1) {
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: JSON.stringify({ error: 'parallel_tool_calls_disallowed_max_1' }),
                });
                continue;
              }

              if (
                !canCallWebToolInitially ||
                webSearchRoundsUsed >= MAX_SEARCH_ROUNDS ||
                searchPlan?.tier !== 'tier_b'
              ) {
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: JSON.stringify({
                    ok: false,
                    error: 'web_search_budget_exhausted_or_disabled',
                  }),
                });
                continue;
              }

              const firewallCheck = validateWebSearchToolCall(call, secrets);
              if (!firewallCheck.ok) {
                if (firewallCheck.reason === 'blocked_by_privacy_firewall') {
                  showToast(t('ai.search.privacyBlocked'));
                }
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: firewallCheck.blockedJson,
                });
                continue;
              }

              const webSig = `web_search::${firewallCheck.query.toLowerCase()}`;
              if (seenToolCallSignatures.has(webSig)) {
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: JSON.stringify({
                    ok: true,
                    duplicate: true,
                    info: 'Already searched in this turn; refer to earlier results.',
                  }),
                });
                continue;
              }

              const remainingChars = MAX_TOOL_RESULT_CHARS_PER_TURN - totalToolResultChars;
              if (remainingChars < 200) {
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: JSON.stringify({
                    ok: false,
                    error: 'turn_tool_char_budget_exhausted',
                  }),
                });
                continue;
              }

              // Abort Checkpoint #2: Before executing `runTierBWebSearch`
              if (controller.signal.aborted || session.finalized) {
                await finalizeStreamSession(session, { aborted: true });
                return;
              }

              roundWebSearchCount++;
              session.phase = 'searching';
              setStreamingView((prev) =>
                prev && prev.message.id === assistantMsgId
                  ? {
                      ...prev,
                      phase: 'searching',
                      activePhase: 'web_searching',
                      searchQuery: firewallCheck.query,
                      searchProvider: searchPlan.provider,
                      message: { ...prev.message, content: '' },
                    }
                  : prev,
              );

              const ws = currentConfig.webSearch;
              const allowMedia =
                firewallCheck.needMedia &&
                !visualDecision.negated &&
                Boolean(ws && (ws.includeImages !== 'off' || ws.includeVideos !== 'off'));

              try {
                const searchRes = await runTierBWebSearch({
                  query: firewallCheck.query,
                  forceTextOnly: !allowMedia,
                  rawUserPrompt: allowMedia ? firewallCheck.query : undefined,
                  aiConfig: currentConfig,
                  signal: controller.signal,
                  timeoutMs: 12_000,
                });

                // Abort Checkpoint #3: Immediately after `runTierBWebSearch` resolves
                if (controller.signal.aborted || session.finalized) {
                  await finalizeStreamSession(session, { aborted: true });
                  return;
                }

                seenToolCallSignatures.add(webSig);
                roundUsedWeb = true;
                session.webCitations = searchRes.citations;
                session.webMediaCatalog = searchRes.mediaCatalog;
                session.searchMeta = searchRes.meta;
                const formattedBlock = formatWebSearchContextBlock(searchRes);
                const toolContent = (
                  formattedBlock ||
                  JSON.stringify({ info: 'No web search results found for query.' })
                ).slice(0, remainingChars);
                totalToolResultChars += toolContent.length;
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: toolContent,
                });
              } catch (toolSearchErr) {
                if (controller.signal.aborted || session.finalized) {
                  await finalizeStreamSession(session, { aborted: true });
                  return;
                }
                const errMsg = redactSecrets(
                  toolSearchErr instanceof Error ? toolSearchErr.message : String(toolSearchErr),
                  secrets,
                );
                session.searchMeta = {
                  provider: searchPlan.provider,
                  query: firewallCheck.query,
                  degraded: true,
                  errorReason: errMsg,
                };
                toolResults.push({
                  toolCallId: call.id,
                  name: fnName,
                  content: JSON.stringify({ error: 'search_failed', detail: errMsg.slice(0, 160) }),
                });
              }
              continue;
            }

            // Unknown / disallowed tool name
            toolResults.push({
              toolCallId: call.id,
              name: fnName || 'unknown',
              content: JSON.stringify({ ok: false, error: 'disallowed_tool_name' }),
            });
          }

          totalToolRounds++;
          if (roundUsedKb) kbToolRoundsUsed++;
          if (roundUsedWeb) webSearchRoundsUsed++;

          // Abort Checkpoint #4: Before launching next LLM completion round
          if (controller.signal.aborted || session.finalized) {
            await finalizeStreamSession(session, { aborted: true });
            return;
          }

          session.sourceCitations = citationRegistry.snapshot();
          session.phase = 'streaming';
          setStreamingView((prev) =>
            prev && prev.message.id === assistantMsgId
              ? {
                  ...prev,
                  phase: 'streaming',
                  activePhase: 'streaming',
                  message: {
                    ...prev.message,
                    content: '',
                    citedConcepts: [...session.citedConcepts],
                    ...(session.sourceCitations.length > 0
                      ? { sourceCitations: session.sourceCitations }
                      : {}),
                    ...(session.kbToolTrace.length > 0
                      ? { kbToolTrace: [...session.kbToolTrace] }
                      : {}),
                    ...(session.webCitations.length > 0
                      ? { webCitations: session.webCitations }
                      : {}),
                    ...(session.webMediaCatalog.length > 0
                      ? { webMediaCatalog: session.webMediaCatalog }
                      : {}),
                    ...(session.searchMeta ? { searchMeta: session.searchMeta } : {}),
                  },
                }
              : prev,
          );

          // EGM E3: Intra-turn rounds MUST preserve `reasoning_content` on the intermediate
          // assistant tool_calls message, while stripping it when persisting `frozenToolExchange`!
          loopMessages = [
            ...loopMessages,
            {
              role: 'assistant',
              content: roundFillerContent,
              tool_calls: roundToolCalls,
              ...(roundReasoning.trim().length > 0 ? { reasoning_content: roundReasoning } : {}),
            },
            ...toolResults.map((tr) => ({
              role: 'tool' as const,
              tool_call_id: tr.toolCallId,
              name: tr.name,
              content: tr.content,
            })),
          ];

          frozenRounds.push({
            assistantContent: redactSecrets(roundFillerContent, secrets),
            toolCalls: roundToolCalls,
            toolResults: toolResults.map((tr) => ({
              toolCallId: tr.toolCallId,
              name: tr.name,
              content: redactSecrets(tr.content, secrets),
            })),
          });

          const kbBudgetRemaining =
            kbToolsEnabledForTurn && kbToolRoundsUsed < MAX_KB_TOOL_ROUNDS;
          const webBudgetRemaining =
            !privateKbAccessedThisTurn &&
            canCallWebToolInitially &&
            webSearchRoundsUsed < MAX_SEARCH_ROUNDS;
          const charBudgetRemaining =
            totalToolResultChars < MAX_TOOL_RESULT_CHARS_PER_TURN - 180;
          const canContinueTools =
            totalToolRounds < MAX_TOTAL_TOOL_ROUNDS &&
            charBudgetRemaining &&
            (kbBudgetRemaining || webBudgetRemaining);

          finalResult = await streamAiChat({
            profile: requestProfile,
            fallbackProfile,
            useCorsProxy: currentConfig.useCorsProxy,
            corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
            systemPrompt: frozenSystemPromptToSend,
            messages: loopMessages,
            signal: controller.signal,
            tools: effectiveOpenAiTools, // Byte-0 frozen tools array NEVER mutates!
            toolChoice: canContinueTools ? 'auto' : 'none',
            parallelToolCalls: canContinueTools && kbBudgetRemaining ? undefined : false,
            promptCacheKey,
            extraSecrets: secrets,
            ...makeStreamCallbacks(),
          });
        }

        if (frozenRounds.length > 0) {
          session.frozenToolExchange = frozenRounds;
        }
        if (session.kbToolTrace.length > 0) {
          const updatedDetail = buildInspectorDetail(
            rag,
            promptMode,
            workspace.memories,
            session.retrievalMeta,
            session.kbToolTrace.length,
          );
          session.inspectorDetail = updatedDetail;
          session.diagnosticsSummary = buildPersistedDiagnosticsSummary(updatedDetail);
          inspectorDetailMapRef.current.set(assistantMsgId, updatedDetail);
        }

        // Persist newly read `kb_read` concept IDs into `deliveredConceptIdsInPayload` so subsequent
        // turns treat them as already delivered and never re-inject duplicate bodies!
        if (dynamicDeliveredConceptIds.size > deliveredConceptIdsInPayload.length) {
          const mergedDelivered = Array.from(dynamicDeliveredConceptIds);
          const updatedWithKbDelivered =
            (await workspace.updateThread(targetThread.id, (prev) => ({
              ...prev,
              messages: prev.messages.map((m) =>
                m.id === activeUserMsgId
                  ? { ...m, deliveredConceptIdsInPayload: mergedDelivered }
                  : m,
              ),
            }))) ?? session.threadSnapshot;
          session.threadSnapshot = updatedWithKbDelivered;
        }

        const result = finalResult;

        if (result.webCitations && result.webCitations.length > 0 && session.webCitations.length === 0) {
          session.webCitations = result.webCitations;
        }
        if (result.reasoning) session.reasoning = result.reasoning;
        if (result.telemetry) {
          session.telemetry = mapStreamTelemetryToRecord(result.telemetry);
          if (result.telemetry.resolvedModel) {
            session.modelName = result.telemetry.resolvedModel;
          }
          if (result.telemetry.resolvedProfileName) {
            session.providerLabel = result.telemetry.resolvedProfileName;
          }
        }
        session.cacheDiagnosis = computeTurnCacheDiagnosis({
          telemetry: session.telemetry,
          prefixHash,
          isFirstTurnAfterBoundary: historyWindow.historyTurnsKept === 0,
          prefixRebuiltThisTurn,
        });

        await finalizeStreamSession(session, { aborted: controller.signal.aborted });

        if (!controller.signal.aborted && rag.injectedMemoryIds.length > 0) {
          void workspace.markMemoriesUsed(rag.injectedMemoryIds);
        }

        // After first successful live chat completion, silently probe & persist measured contextWindow ONCE
        // for the actual resolved (profileId, configuredModelId) so fallback routes & dated response aliases
        // upgrade the context monitor cleanly without overwriting manual contextWindowOverride.
        if (!controller.signal.aborted && !isAiVaultLocked()) {
          const resolvedProfileId = result.telemetry?.resolvedProfileId;
          const resolvedProfile =
            (resolvedProfileId
              ? currentConfig.profiles.find((p) => p.id === resolvedProfileId)
              : undefined) ?? requestProfile;
          const configuredModelId = (resolvedProfile.model || session.modelName || '').trim();
          const responseModelId = (session.modelName || '').trim();
          const normModel = (s: string) => s.trim().toLowerCase().replace(/^models\//, '');
          const configuredNorm = normModel(configuredModelId);
          const probeKey = `${resolvedProfile.id}::${configuredNorm}`;
          const existingMeasured = (resolvedProfile.models ?? []).find(
            (m) => m.id.trim() === configuredModelId || normModel(m.id) === configuredNorm,
          )?.contextWindow;
          if (
            configuredModelId &&
            !(existingMeasured && existingMeasured > 0) &&
            !probedContextKeysRef.current.has(probeKey)
          ) {
            probedContextKeysRef.current.add(probeKey);
            void (async () => {
              const probeOpts = {
                profile: resolvedProfile,
                useCorsProxy: Boolean(currentConfig.useCorsProxy && isHttpOrigin()),
                corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
              };
              let meta = await probeModelContextMetadata({
                ...probeOpts,
                modelId: configuredModelId,
              });
              if (
                !meta?.contextWindow &&
                responseModelId &&
                normModel(responseModelId) !== configuredNorm
              ) {
                meta = await probeModelContextMetadata({
                  ...probeOpts,
                  modelId: responseModelId,
                });
              }
              if (!meta?.contextWindow || isAiVaultLocked()) return;
              const latest = loadAiConfig();
              let changed = false;
              const nextConfig: AiConfigState = {
                ...latest,
                profiles: latest.profiles.map((p) => {
                  if (p.id !== resolvedProfile.id) return p;
                  const list = p.models ?? [];
                  const hasTarget = list.some(
                    (m) => m.id.trim() === configuredModelId || normModel(m.id) === configuredNorm,
                  );
                  const nextModels = hasTarget
                    ? list.map((m) => {
                        if (m.id.trim() !== configuredModelId && normModel(m.id) !== configuredNorm) {
                          return m;
                        }
                        if (m.contextWindow === meta!.contextWindow) return m;
                        changed = true;
                        return {
                          ...m,
                          contextWindow: meta!.contextWindow,
                          ...(meta!.maxOutputTokens && !m.maxOutputTokens
                            ? { maxOutputTokens: meta!.maxOutputTokens }
                            : {}),
                        };
                      })
                    : (() => {
                        changed = true;
                        return [
                          {
                            ...createModelEntry(configuredModelId),
                            contextWindow: meta!.contextWindow,
                            ...(meta!.maxOutputTokens
                              ? { maxOutputTokens: meta!.maxOutputTokens }
                              : {}),
                          },
                          ...list,
                        ];
                      })();
                  return { ...p, models: nextModels };
                }),
              };
              if (!changed) return;
              const saved = await saveAiConfigAsync(nextConfig);
              setConfig(saved);
            })().catch(() => undefined);
          }
        }
      } catch (err) {
        const isUserAbort =
          controller.signal.aborted || (err instanceof AiClientError && err.isAbort);
        const proxyActive = Boolean(currentConfig.useCorsProxy && isHttpOrigin());
        if (isUserAbort) {
          await finalizeStreamSession(session, { aborted: true });
        } else {
          const classified = classifyAiError(err, { proxyActive });
          const errMsg = err instanceof Error ? err.message : String(err);
          await finalizeStreamSession(session, {
            error: errMsg,
            errorInfo: {
              category: classified.category,
              title: classified.title,
              detail: classified.detail,
              status: classified.status,
              suggestOpenSettings: classified.suggestOpenSettings,
            },
          });
        }
      }
    },
    [
      activeCourse,
      activeConceptId,
      route,
      searchEngine,
      languageMode,
      aiContextSeed,
      activePromptModeId,
      styleSliders,
      customMacros,
      pendingAttachments,
      pendingMentions,
      turnSearchMode,
      workspace,
      consumeAiSeedExcerpt,
      getConceptNote,
      getConceptAnnotations,
      getExamDraft,
      examAttempts,
      getConceptStatus,
      getConceptFlag,
      wrongItems,
      fsrsCards,
      conceptProgress,
      recordAiConceptAsk,
      pendingQuotes,
      clearPendingAttachments,
      handleInsertContextDivider,
      handleRunCompaction,
      isEn,
      t,
      showToast,
      finalizeStreamSession,
    ],
  );

  // Preserves exact bilingual selection anchors across Regenerate / Rerun / Edit (B12 + EGM E7)
  const buildOriginalSeedForTurn = (
    userMsg: AiMessageRecord,
    thread: AiThreadRecord,
  ): AiContextSeed | null => {
    const baseConceptId = userMsg.anchorConceptId ?? thread.anchorConceptId;
    const hasAnyAnchor = Boolean(
      baseConceptId ||
        thread.anchorExamId ||
        thread.anchorQuestionId ||
        userMsg.selectedQuote ||
        (userMsg.selectionAnchors && userMsg.selectionAnchors.length > 0),
    );
    if (!hasAnyAnchor) return null;
    return {
      ...(baseConceptId ? { conceptId: baseConceptId } : {}),
      ...(!userMsg.anchorConceptId && thread.anchorExamId ? { examId: thread.anchorExamId } : {}),
      ...(!userMsg.anchorConceptId && thread.anchorQuestionId
        ? { questionId: thread.anchorQuestionId }
        : {}),
      ...(userMsg.selectedQuote ? { selectedText: userMsg.selectedQuote } : {}),
      ...(userMsg.selectionAnchors && userMsg.selectionAnchors.length > 0
        ? { selectionAnchors: userMsg.selectionAnchors.map((a) => ({ ...a })) }
        : {}),
      ...(userMsg.anchorLang ? { anchorLang: userMsg.anchorLang } : {}),
    };
  };

  // Per-turn Regenerate (optionally with another profile + model; reuses frozenModelPayload when unchanged)
  const handleRegenerateAssistantTurn = useCallback(
    async (assistantIdx: number, overrideProfile?: AiProfile) => {
      const thread = workspace.activeThread;
      if (!thread || isStreaming) return;
      const persisted = thread.messages;
      let userIdx = -1;
      for (let i = Math.min(assistantIdx - 1, persisted.length - 1); i >= 0; i--) {
        if (
          persisted[i]?.kind === 'context_divider' ||
          persisted[i]?.kind === 'compaction_anchor'
        ) {
          break;
        }
        if (persisted[i]?.role === 'user') {
          userIdx = i;
          break;
        }
      }
      if (userIdx < 0) {
        showToast(
          isEn
            ? 'Original user question not found; cannot regenerate'
            : '未找到对应的用户提问，无法重新生成',
        );
        return;
      }
      const userMsg = persisted[userIdx];
      const keptUpToUser = persisted.slice(0, userIdx + 1);
      for (const dropped of persisted.slice(userIdx + 1)) {
        aiImageTaskManager.abortByMessageId(dropped.id);
      }
      const originalSeed = buildOriginalSeedForTurn(userMsg, thread);
      await sendQuestion(userMsg.content, {
        targetThread: thread,
        overrideSeed: originalSeed,
        overrideModeId: userMsg.promptModeId ?? activePromptModeId,
        overrideProfile,
        replaceFromMessages: keptUpToUser,
        reuseLastUserTurn: true,
      });
    },
    [workspace.activeThread, isStreaming, activePromptModeId, sendQuestion, isEn, showToast],
  );

  const handleRerunSearchTurn = useCallback(
    async (assistantIdx: number, customQuery: string) => {
      const thread = workspace.activeThread;
      const trimmedQ = customQuery.trim();
      if (!thread || isStreaming || !trimmedQ) return;
      const persisted = thread.messages;
      let userIdx = -1;
      for (let i = Math.min(assistantIdx - 1, persisted.length - 1); i >= 0; i--) {
        if (
          persisted[i]?.kind === 'context_divider' ||
          persisted[i]?.kind === 'compaction_anchor'
        ) {
          break;
        }
        if (persisted[i]?.role === 'user') {
          userIdx = i;
          break;
        }
      }
      if (userIdx < 0) return;
      const userMsg = persisted[userIdx];
      for (const dropped of persisted.slice(userIdx + 1)) {
        aiImageTaskManager.abortByMessageId(dropped.id);
      }
      // EGM E7: Clear stale frozenModelPayload & deliveredConceptIdsInPayload on search rerun
      const {
        frozenModelPayload: _dropPayload,
        deliveredConceptIdsInPayload: _dropDelivered,
        ...cleanUserMsg
      } = userMsg;
      const truncated = [...persisted.slice(0, userIdx), cleanUserMsg];
      const originalSeed = buildOriginalSeedForTurn(cleanUserMsg, thread);
      await sendQuestion(cleanUserMsg.content, {
        targetThread: thread,
        overrideSeed: originalSeed,
        overrideModeId: cleanUserMsg.promptModeId ?? activePromptModeId,
        replaceFromMessages: truncated,
        reuseLastUserTurn: true,
        overrideEnableSearch: true,
        overrideSearchQuery: trimmedQ,
      });
    },
    [workspace.activeThread, isStreaming, activePromptModeId, sendQuestion],
  );

  // Per-turn Edit User Prompt & Resend (EGM E7: clear frozenModelPayload + refresh systemPrompt if Turn 1)
  const handleSubmitEditUserTurn = useCallback(
    async (userIdx: number) => {
      const thread = workspace.activeThread;
      const nextText = editingUserTurnText.trim();
      if (!thread || isStreaming || !nextText) return;
      const original = thread.messages[userIdx];
      if (!original || original.role !== 'user') return;

      const {
        frozenModelPayload: _dropPayload,
        deliveredConceptIdsInPayload: _dropDelivered,
        ...cleanOriginal
      } = original;
      const updatedUserTurn: AiMessageRecord = {
        ...cleanOriginal,
        content: nextText,
      };
      for (const dropped of thread.messages.slice(userIdx + 1)) {
        aiImageTaskManager.abortByMessageId(dropped.id);
      }
      const truncatedWithEdited = [...thread.messages.slice(0, userIdx), updatedUserTurn];
      setEditingUserTurnId(null);
      setEditingUserTurnText('');
      const originalSeed = buildOriginalSeedForTurn(updatedUserTurn, thread);
      const isTurnOne = userIdx === 0;
      if (isTurnOne) {
        prefixRebuiltThreadsRef.current.add(thread.id);
      }
      await sendQuestion(nextText, {
        targetThread: thread,
        overrideSeed: originalSeed,
        overrideModeId: original.promptModeId ?? activePromptModeId,
        replaceFromMessages: truncatedWithEdited,
        reuseLastUserTurn: true,
        forceRebuildSystemPrompt: isTurnOne,
      });
    },
    [workspace.activeThread, editingUserTurnText, isStreaming, activePromptModeId, sendQuestion],
  );

  // Explicit user-triggered memory distillation
  const handleDistillMemory = async () => {
    const thread = workspace.activeThread;
    if (!thread || thread.messages.length < 2 || isStreaming || isDistilling) return;

    const currentConfig = loadAiConfig();
    const currentProfile = getActiveAiProfile(currentConfig);
    const distillReadiness = diagnoseProfileReadiness(currentProfile, isAiVaultLocked());
    if (!distillReadiness.ready) {
      openSettingsAtTab(distillReadiness.targetTab);
      showToast(
        distillReadiness.reason === 'vault_locked'
          ? isEn
            ? 'AI keys are locked by your local password. Unlock to continue.'
            : 'AI 密钥已锁定，请先输入保护密码解锁后再提炼记忆'
          : distillReadiness.reason === 'missing_model'
            ? isEn
              ? 'Please select a model in Step 2 first'
              : '请先在第 2 步选择可用模型'
            : isEn
              ? 'Please finish Step 1 connection and API key setup first'
              : '请先在第 1 步配置可用的 AI API Key 或本地模型',
      );
      return;
    }

    setIsDistilling(true);
    try {
      const { systemPrompt, userPrompt } = buildMemoryDistillPrompt(thread, activeCourse);
      const res = await streamAiChat({
        profile: {
          ...currentProfile,
          temperatureEnabled: true,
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
      const rawDrafts = parseDistilledMemoryDrafts(res.content, courseId, {
        sourceThreadId: thread.id,
        validConceptIds,
      });

      const userUtterances = thread.messages
        .filter((m) => m.role === 'user' && m.content.trim().length > 0)
        .map((m) => m.content);
      const pipeline = runTrackBMemoryPipeline(rawDrafts, {
        userMessages: userUtterances,
        existingMemories: workspace.memories,
        extraSecrets: collectSecretsForRedaction(currentProfile),
        jaccardThreshold: 0.72,
        // Manual distillation allows explicit user review in staging drawer even without verbatim quote
        requireQuoteVerification: false,
      });
      const drafts = pipeline.accepted;

      if (drafts.length === 0) {
        showToast(
          pipeline.rejectedSecretOrPii > 0
            ? isEn
              ? 'Distilled items were blocked by the secret/PII privacy firewall'
              : '候选内容包含敏感密钥或隐私信息，已被安全防火墙拦截'
            : isEn
              ? 'No new long-term memories distilled from this chat. You can also click "Save as memory" under any reply.'
              : '本段对话暂无新增可提炼记忆，也可点击单条回复下的「存为记忆」手动保存',
        );
        return;
      }

      setPendingDistillDrafts(drafts);
      setMemoryDrawerOpen(true);
    } catch (err) {
      const msg = redactSecrets(
        err instanceof Error ? err.message : String(err),
        collectSecretsForRedaction(currentProfile),
      );
      showToast(
        isEn
          ? `Memory distillation failed: ${msg.slice(0, 90)}`
          : `记忆提炼失败：${msg.slice(0, 90)}`,
      );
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
      if (aiContextSeed.enableSearch) {
        setTurnSearchEnabled(true);
      }
      if (aiContextSeed.autoSubmit && initialPrompt) {
        const currentProfile = getActiveAiProfile(loadAiConfig());
        if (isProfileReady(currentProfile)) {
          await sendQuestion(initialPrompt, {
            overrideSeed: aiContextSeed,
            overrideModeId: seedModeId,
            targetThread: dedicatedThread,
            ...(aiContextSeed.enableSearch ? { overrideEnableSearch: true } : {}),
            ...(aiContextSeed.enableDraw ? { overrideEnableDraw: true } : {}),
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
        t.messages.some(
          (m) =>
            m.content.toLowerCase().includes(q) ||
            (m.quotedExcerpts ?? []).some((qe) => qe.excerpt.toLowerCase().includes(q)),
        ),
    );
  }, [workspace.threads, threadSearch]);

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming && (input.trim() || pendingAttachments.length > 0)) {
        void sendQuestion(input);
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

  const canInsertDivider =
    Boolean(workspace.activeThread) &&
    (workspace.activeThread?.messages.length ?? 0) > 0 &&
    !isStreaming;

  const showOnboardingPrimary = !profileReady && displayedMessages.length === 0;

  const handlePanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      e.stopPropagation();
      openInThreadSearch();
    }
  };


  const getInspectorDetail = useCallback(
    (msgId: string): TurnInspectorDetail | undefined => inspectorDetailMapRef.current.get(msgId),
    [],
  );

  const handleAskAiFixDiagram = useCallback(
    (code: string, errorMsg: string) => {
      const prompt = isEn
        ? `Please fix the syntax error in this Mermaid diagram and return ONLY a valid \`\`\`mermaid code block:\nError: ${errorMsg}\n\`\`\`mermaid\n${code}\n\`\`\``
        : `请修复下面 Mermaid 图表的语法错误，只返回修正后可直接渲染的 \`\`\`mermaid 代码块：\n报错：${errorMsg}\n\`\`\`mermaid\n${code}\n\`\`\``;
      setInput(prompt);
      composerRef.current?.focus();
    },
    [isEn],
  );

  const handleAskAiConvertPlantUml = useCallback(
    (code: string) => {
      const prompt = isEn
        ? `Please convert this PlantUML diagram into an equivalent local \`\`\`mermaid diagram with clean labels:\n\`\`\`plantuml\n${code}\n\`\`\``
        : `请将下面的 PlantUML 代码等价转换为可在本地离线渲染的标准 \`\`\`mermaid 图表：\n\`\`\`plantuml\n${code}\n\`\`\``;
      setInput(prompt);
      composerRef.current?.focus();
    },
    [isEn],
  );

  const handleAskImageToMermaid = useCallback(
    (imagePrompt: string) => {
      const prompt = isEn
        ? `Instead of generating an AI raster image, please draw a clean local \`\`\`mermaid diagram representing:\n${imagePrompt}`
        : `不要调用 AI 生图，请改用可在本地秒渲染的标准 \`\`\`mermaid 代码块清晰绘制以下内容：\n${imagePrompt}`;
      void sendQuestion(prompt);
    },
    [isEn, sendQuestion],
  );

  const handleSaveTurnAsFlashcard = useCallback(
    async (turn: AiMessageRecord, turnIdx: number) => {
      const answerText = stripTaskProtocols(turn.content, 'copy').trim();
      if (!answerText) return;
      let frontQuestion = '';
      for (let i = turnIdx - 1; i >= 0; i--) {
        const prev = displayedMessages[i];
        if (prev && prev.role === 'user' && prev.content.trim()) {
          frontQuestion = prev.content.trim();
          break;
        }
      }
      const primaryCid =
        turn.citedConcepts?.[0]?.conceptId ??
        turn.anchorConceptId ??
        activeThreadPinnedIds[0] ??
        workspace.activeThread?.anchorConceptId;
      const conceptRec = primaryCid ? activeCourse.concepts[primaryCid] : undefined;
      const conceptLabel = conceptRec
        ? pickText(
            { en: conceptRec.concept.titleEn, zh: conceptRec.concept.titleZh },
            conceptRec.concept.titleZh,
          )
        : pickText(activeCourse.meta.title);

      const escapeInline = (raw: string) =>
        raw
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');

      const frontBody = frontQuestion
        ? escapeInline(frontQuestion.slice(0, 420)).replace(/\n/g, '<br/>')
        : escapeInline(
            isEn
              ? `Recall the key takeaway / variant drill for ${conceptLabel}`
              : `回顾「${conceptLabel}」的核心要点 / AI 变式自测`,
          );
      const backBody = escapeInline(answerText.slice(0, 1400)).replace(/\n/g, '<br/>');

      await addCustomFsrsCard({
        conceptId: conceptRec?.concept.id,
        moduleId: conceptRec?.concept.moduleId,
        title: `${isEn ? 'AI Drill Card' : 'AI 变式闪卡'} · ${conceptLabel}`.slice(0, 96),
        frontHtml: `<p class="text-xs text-muted-foreground mb-1">${escapeInline(conceptLabel)}</p><p>${frontBody}</p>`,
        backHtml: `<p>${backBody}</p>`,
      });
      showToast(
        isEn
          ? `Saved AI reply as personal flashcard ("${conceptLabel}")`
          : `已一键转存为个人记忆卡（「${conceptLabel}」）`,
      );
    },
    [
      displayedMessages,
      activeThreadPinnedIds,
      workspace.activeThread?.anchorConceptId,
      activeCourse,
      pickText,
      isEn,
      addCustomFsrsCard,
      showToast,
    ],
  );

  // Stable action dispatch bag for React.memo(AiMessageCard) so typing or streaming
  // NEVER invalidates props on prior completed message cards.
  const cardActionsRef = useRef({
    setExpandedAnchorIds,
    handleUndoCompaction,
    handleDeleteTurn,
    handleRunCompaction,
    handleSubmitEditUserTurn,
    setEditingUserTurnId,
    setEditingUserTurnText,
    openConceptDrawer,
    jumpToCitationSource,
    handleAskAiFixDiagram,
    handleAskAiConvertPlantUml,
    handleAskImageToMermaid,
    handleMuteActiveThreadImageGen,
    handleRerunSearchTurn,
    handleSaveTurnAsFlashcard,
    handleSaveMnemonicFromTurn,
    locateMessageById,
    setForcedReasoningOpenIds,
    handleCopyMessage,
    handleRegenerateAssistantTurn,
    setSwitchModelTurnId,
    setOpenTelemetryId,
    openInlineAnnotationForm,
    setInlineAnnotationDraft,
    handleSubmitInlineAnnotation,
    handleJumpToSavedAnnotation,
    handleLocateSavedAnnotationExcerpt,
    handleOpenSavedAnnotationInDrawer,
    setInlineMemoryDraft,
    openInlineSaveMemory,
    handleSubmitInlineMemory,
    evaluateAnswerBubbleSelection,
    getConceptDisplayTitle,
    getMemoryKindLabel,
    setSettingsOpen,
    setActivePromptModeId,
    sendQuestion,
    markConceptWeakness,
    workspace,
    showToast,
    setPendingQuotes,
    composerRef,
    annotationFormRef,
    languageMode,
  });

  cardActionsRef.current = {
    setExpandedAnchorIds,
    handleUndoCompaction,
    handleDeleteTurn,
    handleRunCompaction,
    handleSubmitEditUserTurn,
    setEditingUserTurnId,
    setEditingUserTurnText,
    openConceptDrawer,
    jumpToCitationSource,
    handleAskAiFixDiagram,
    handleAskAiConvertPlantUml,
    handleAskImageToMermaid,
    handleMuteActiveThreadImageGen,
    handleRerunSearchTurn,
    handleSaveTurnAsFlashcard,
    handleSaveMnemonicFromTurn,
    locateMessageById,
    setForcedReasoningOpenIds,
    handleCopyMessage,
    handleRegenerateAssistantTurn,
    setSwitchModelTurnId,
    setOpenTelemetryId,
    openInlineAnnotationForm,
    setInlineAnnotationDraft,
    handleSubmitInlineAnnotation,
    handleJumpToSavedAnnotation,
    handleLocateSavedAnnotationExcerpt,
    handleOpenSavedAnnotationInDrawer,
    setInlineMemoryDraft,
    openInlineSaveMemory,
    handleSubmitInlineMemory,
    evaluateAnswerBubbleSelection,
    getConceptDisplayTitle,
    getMemoryKindLabel,
    setSettingsOpen,
    setActivePromptModeId,
    sendQuestion,
    markConceptWeakness,
    workspace,
    showToast,
    setPendingQuotes,
    composerRef,
    annotationFormRef,
    languageMode,
  };

  const hasAnySearchBackendReady = useMemo(
    () => isTierBSearchReady(config.webSearch) || supportsProviderNativeSearch(activeProfile),
    [config.webSearch, activeProfile],
  );

  const cycleTurnSearchMode = useCallback(() => {
    if (!hasAnySearchBackendReady) {
      showToast(t('ai.search.unconfiguredGuide'));
      openSettingsAtTab('media_rag');
      return;
    }
    setTurnSearchMode((prev) =>
      prev === 'auto' ? 'force_once' : prev === 'force_once' ? 'off' : 'auto',
    );
  }, [hasAnySearchBackendReady, showToast, t, openSettingsAtTab]);

  return {
    locale,
    t,
    pickText,
    isEn,
    activeCourse,
    courseId,
    languageMode,
    activeConceptId,
    route,
    navigate,
    getConceptStatus,
    getConceptFlag,
    wrongItems,
    markConceptWeakness,
    resolveConceptWeakness,
    aiContextSeed,
    clearAiContextSeed,
    openConceptDrawer,
    drawerConceptId,
    showToast,
    config,
    setConfig,
    settingsOpen,
    setSettingsOpen,
    settingsInitialTab,
    openSettingsAtTab,
    memoryDrawerOpen,
    setMemoryDrawerOpen,
    promptManagerOpen,
    setPromptManagerOpen,
    openPromptManager,
    closePromptManager,
    customMacros,
    pendingAttachments,
    processingAttachment,
    addAttachmentFiles,
    removePendingAttachment,
    clearPendingAttachments,
    pendingMentions,
    addMentionChip,
    removeMentionChip,
    popLastMentionChip,
    turnSearchEnabled,
    setTurnSearchEnabled,
    turnSearchMode,
    setTurnSearchMode,
    cycleTurnSearchMode,
    hasAnySearchBackendReady,
    handleRefreshSystemPrompt,
    handleLocateSavedAnnotationExcerpt,
    handleOpenSavedAnnotationInDrawer,
    visionGuardPrompt,
    setVisionGuardPrompt,
    lastSlashMemoryUndo,
    handleUndoSlashMemory,
    handleToggleThreadDisableImageGen,
    handleMuteActiveThreadImageGen,
    handleRerunSearchTurn,
    composerHeight,
    isResizingComposer,
    seedQuoteExpanded,
    setSeedQuoteExpanded,
    handleComposerResizePointerDown,
    handleComposerResizeReset,
    handleComposerResizeKeyDown,
    getModeLabel,
    getModeDescription,
    getMemoryKindLabel,
    getConceptDisplayTitle,
    threadPopoverOpen,
    setThreadPopoverOpen,
    threadSearch,
    setThreadSearch,
    renamingThreadId,
    setRenamingThreadId,
    renameDraft,
    setRenameDraft,
    modelSwitcherOpen,
    setModelSwitcherOpen,
    modelSwitcherSearch,
    setModelSwitcherSearch,
    qaOutlineOpen,
    setQaOutlineOpen,
    qaOutlineFilter,
    setQaOutlineFilter,
    inThreadSearchOpen,
    setInThreadSearchOpen,
    inThreadSearchQuery,
    setInThreadSearchQuery,
    activeSearchMatchIdx,
    setActiveSearchMatchIdx,
    locatedMessageId,
    forcedReasoningOpenIds,
    setForcedReasoningOpenIds,
    showScrollJumpPill,
    pinPopoverOpen,
    setPinPopoverOpen,
    pinSearch,
    setPinSearch,
    activePromptModeId,
    setActivePromptModeId,
    input,
    setInput,
    streamingView,
    isStreaming,
    transportEvent,
    copiedId,
    annotatedMessageId,
    savedAnnotationsByMsg,
    inlineAnnotationDraft,
    setInlineAnnotationDraft,
    savingAnnotation,
    answerSelection,
    setAnswerSelection,
    pendingQuotes,
    setPendingQuotes,
    inlineMemoryDraft,
    setInlineMemoryDraft,
    savingInlineMemory,
    editingUserTurnId,
    setEditingUserTurnId,
    editingUserTurnText,
    setEditingUserTurnText,
    switchModelTurnId,
    setSwitchModelTurnId,
    openTelemetryId,
    setOpenTelemetryId,
    isDistilling,
    pendingDistillDrafts,
    setPendingDistillDrafts,
    contextPopoverOpen,
    setContextPopoverOpen,
    isCompacting,
    dismissedCompactAtCount,
    setDismissedCompactAtCount,
    expandedAnchorIds,
    setExpandedAnchorIds,
    stallAddToWeakness,
    setStallAddToWeakness,
    stallBoostFsrs,
    setStallBoostFsrs,
    stallLowerMasteryTo2,
    setStallLowerMasteryTo2,
    dismissedStallKey,
    setDismissedStallKey,
    confirmedStallKey,
    setConfirmedStallKey,
    autoWeaknessApplied,
    setAutoWeaknessApplied,
    contextPopover,
    workspace,
    scrollRef,
    composerRef,
    topBarRef,
    pinPopoverRef,
    answerSelPopoverRef,
    annotationFormRef,
    inThreadSearchInputRef,
    activeProfile,
    profileReady,
    activePromptMode,
    unresolvedWrongConceptIds,
    activeMemoriesCount,
    moduleOrderMap,
    currentModuleConceptIds,
    orderedCourseConcepts,
    activeThreadPinnedIds,
    filteredPinConcepts,
    activeParamPills,
    quickModelGroups,
    handleQuickSelectModel,
    activeStreamRef,
    abortAndPersistActiveStream,
    displayedMessages,
    persistedThreadMessages,
    activeHistoryWindow,
    activeCompactionAnchorMsg,
    dualCacheMetrics,
    latestAssistantTelemetry,
    contextMonitorMetrics,
    repeatAskStall,
    stallKey,
    stallConceptTitle,
    isStallActiveForStrip,
    qaOutline,
    filteredQaOutline,
    searchMatches,
    searchMatchByMsgId,
    activeSearchMatch,
    safeActiveMatchIdx,
    scrollToMessageElement,
    locateMessageById,
    openInThreadSearch,
    closeInThreadSearch,
    goNextSearchMatch,
    goPrevSearchMatch,
    scrollToThreadBottom,
    handleJumpToSavedAnnotation,
    handleSaveConfig,
    toggleNoteRag,
    handleSelectPromptMode,
    handleSwitchThread,
    handleNewThread,
    handleInsertContextDivider,
    handleRunCompaction,
    handleUndoCompaction,
    handleDeleteTurn,
    handlePinConceptToActiveThread,
    handleUnpinConceptFromActiveThread,
    handleClearCourseThreads,
    handleCopyMessage,
    findPrevUserMessage,
    openInlineAnnotationForm,
    handleSubmitInlineAnnotation,
    evaluateAnswerBubbleSelection,
    handleQuoteFromSelection,
    openInlineSaveMemory,
    handleSubmitInlineMemory,
    sendQuestion,
    handleRegenerateAssistantTurn,
    handleSubmitEditUserTurn,
    handleDistillMemory,
    filteredThreads,
    seedConceptRec,
    isWrongDrillSeed,
    isMultiConceptSeed,
    hasCrossConceptConflict,
    activeQuickChips,
    handleComposerKeyDown,
    handleFillPresetTemplate,
    canDistill,
    canInsertDivider,
    showOnboardingPrimary,
    handlePanelKeyDown,
    getInspectorDetail,
    userScrolledUpRef,
    setShowScrollJumpPill,
    cardActionsRef,
    panelContainerRef,
    panelWidth,
    isWideSidebarLayout,
    isSidebarVisible,
    toggleSidebar,
    styleSliders,
    updateStyleSlider,
    handleSelectThinkingDialLevel,
    deletedThreadUndo,
    handleDeleteThreadWithUndo,
    handleUndoDeleteThread,
  };
}

export type AiTutorController = ReturnType<typeof useAiTutorController>;
export type AiMessageCardActions = AiTutorController['cardActionsRef']['current'];
