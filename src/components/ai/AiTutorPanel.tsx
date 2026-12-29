import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowRightLeft,
  ArrowUpRight,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  Copy,
  Edit3,
  Eraser,
  Eye,
  FileQuestion,
  Flame,
  GitBranch,
  Highlighter,
  History,
  Info,
  KeyRound,
  Layers,
  Link2,
  ListOrdered,
  Loader2,
  Minimize2,
  Pin,
  PinOff,
  Plus,
  Quote,
  RefreshCw,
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
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  AI_CONFIG_CHANGE_EVENT,
  DEFAULT_CORS_PROXY_URL,
  PROVIDER_LABEL,
  getActiveAiProfile,
  isHttpOrigin,
  isProfileReady,
  loadAiConfig,
  saveAiConfig,
  type AiConfigState,
  type AiContextDepth,
  type AiModelCapability,
  type AiProfile,
} from '@/engine/ai-config';
import {
  AiClientError,
  classifyAiError,
  redactSecrets,
  streamAiChat,
  type AiStreamTelemetry,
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
import {
  HISTORY_CHAR_BUDGETS,
  buildHistoryWindow,
  useAiWorkspace,
} from '@/engine/ai-store';
import {
  GLOBAL_MEMORY_COURSE_ID,
  compactAiThreadReasoning,
  upsertAiThread,
  type AiMemoryKind,
  type AiMemoryRecord,
  type AiMessageErrorInfo,
  type AiMessageRecord,
  type AiMessageTelemetry,
  type AiQuotedExcerpt,
  type AiThreadRecord,
} from '@/engine/db';
import {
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
  splitHighlightSegments,
  type AiThreadSearchMatch,
  type AiThreadSearchMatchField,
} from '@/lib/ai-thread-nav';
import {
  computeBudgetBuckets,
  computeDualCacheMetrics,
  computeTurnCacheHitRate,
  estimateTextTokens,
  formatCompactTokens,
  formatContextUsedPercent,
  inferModelContextLimit,
} from '@/lib/context-metrics';
import { masteryToScore } from '@/lib/mastery';
import { useAnchoredPopover } from '@/hooks/useAnchoredPopover';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { AiMarkdown } from './AiMarkdown';
import { AiMemoryDrawer } from './AiMemoryDrawer';
import { AiPromptManagerDialog } from './AiPromptManagerDialog';
import { AiSettingsDialog } from './AiSettingsDialog';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const COMPOSER_HEIGHT_STORAGE_KEY = 'scholarkit:ai-composer-height:v1';
const COMPOSER_MIN_HEIGHT = 84;
const COMPOSER_MAX_HEIGHT = 360;
const COMPOSER_DEFAULT_HEIGHT = 104;

function clampComposerHeight(height: number): number {
  if (!Number.isFinite(height)) return COMPOSER_DEFAULT_HEIGHT;
  return Math.min(COMPOSER_MAX_HEIGHT, Math.max(COMPOSER_MIN_HEIGHT, Math.round(height)));
}

function loadComposerHeight(): number {
  try {
    if (typeof localStorage === 'undefined') return COMPOSER_DEFAULT_HEIGHT;
    const raw = localStorage.getItem(COMPOSER_HEIGHT_STORAGE_KEY);
    if (!raw) return COMPOSER_DEFAULT_HEIGHT;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampComposerHeight(parsed) : COMPOSER_DEFAULT_HEIGHT;
  } catch {
    return COMPOSER_DEFAULT_HEIGHT;
  }
}

function saveComposerHeight(height: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(COMPOSER_HEIGHT_STORAGE_KEY, String(clampComposerHeight(height)));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

const BUILT_IN_MODE_EN: Record<string, { label: string; description: string }> = {
  tutor_balanced: {
    label: 'Standard Tutor',
    description:
      'Balanced course explanations combining rigorous definitions, intuition, and examples.',
  },
  feynman_intuition: {
    label: 'Feynman Intuition',
    description:
      'Builds intuition through prerequisites and analogies before mapping back to strict definitions.',
  },
  socratic_guide: {
    label: 'Socratic Guide',
    description: 'Guides you with progressive questions instead of revealing the full answer upfront.',
  },
  exam_trap: {
    label: 'Exam Pitfalls',
    description: 'Focuses on easily confused concept comparisons, boundary cases, and exam traps.',
  },
  step_derivation: {
    label: 'Step Derivation',
    description: 'Emphasizes worked examples, formal notation, and step-by-step execution traces.',
  },
  cram_quiz: {
    label: 'Cram & Quiz',
    description: 'High-yield exam checklist paired with quick self-check questions.',
  },
  drill_from_errors: {
    label: 'Wrong-Item Drill',
    description: 'Generates targeted variant practice problems and reviews from missed items.',
  },
};

const MEMORY_KIND_LABELS_EN: Record<AiMemoryKind, string> = {
  preference: 'Learning Preference',
  misconception: 'Common Misconception',
  mnemonic: 'Memory Mnemonic',
  exam_focus: 'Exam Focus',
};

interface QuickChip {
  key: string;
  labelKey?: string;
  labelZh: string;
  labelEn: string;
  promptZh: string;
  promptEn: string;
  promptModeId: string;
}

const DEFAULT_QUICK_CHIPS: QuickChip[] = [
  {
    key: 'explain',
    labelKey: 'ai.quickExplain',
    labelZh: '通俗讲透',
    labelEn: 'Explain clearly',
    promptZh: '请结合课程笔记，用通俗直观的语言解释这部分内容的核心原理，并保留关键英文术语。',
    promptEn:
      'Using the course notes, explain the core intuition and principle clearly while preserving key terminology.',
    promptModeId: 'feynman_intuition',
  },
  {
    key: 'derive',
    labelKey: 'ai.quickDerive',
    labelZh: '逐步推导',
    labelEn: 'Derive step by step',
    promptZh: '请围绕这部分知识点举一个清晰具体的例子，逐步演示推导过程与前提条件。',
    promptEn:
      'Walk through a concrete example step by step, explicitly stating the preconditions at each step.',
    promptModeId: 'step_derivation',
  },
  {
    key: 'pitfall',
    labelKey: 'ai.quickPitfall',
    labelZh: '高频易错点',
    labelEn: 'Common pitfalls',
    promptZh: '请总结这部分内容最容易混淆的概念对比、边界条件与考试常见失分陷阱。',
    promptEn:
      'Summarize the most easily confused distinctions, boundary conditions, and common exam pitfalls here.',
    promptModeId: 'exam_trap',
  },
  {
    key: 'quiz',
    labelKey: 'ai.quickQuiz',
    labelZh: '出题自测',
    labelEn: 'Quick self-quiz',
    promptZh: '请帮我压缩成考前速记清单，并出 1–2 道有区分度的自测题（解析放最后）。',
    promptEn:
      'Distill this into a concise exam checklist and give 1-2 discriminating self-quiz questions (place answers at the end).',
    promptModeId: 'cram_quiz',
  },
];

const ERROR_DRILL_QUICK_CHIPS: QuickChip[] = [
  {
    key: 'variant_drill',
    labelZh: '生成变式补题',
    labelEn: 'Generate variant drills',
    promptZh: '请基于这些错题暴露的薄弱考点，帮我生成 2 道高质量变式补强题，先把解析放在最后。',
    promptEn:
      'Based on the weak concepts exposed by these missed items, generate 2 targeted variant practice questions with explanations at the end.',
    promptModeId: 'drill_from_errors',
  },
  {
    key: 'root_pitfall',
    labelZh: '剖析易错根因',
    labelEn: 'Analyze root pitfalls',
    promptZh: '请对比分析这些错题背后的共同易混概念与设错陷阱，总结一条判别口诀。',
    promptEn:
      'Analyze the shared misconceptions and distractor traps behind these missed items, and summarize a quick rule of thumb.',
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
  apiKeysToRedact: string[];
  content: string;
  reasoning: string;
  modelName: string;
  providerLabel: string;
  telemetry?: AiMessageTelemetry;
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
  syncWeakness: boolean;
  boostFsrs: boolean;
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

interface SavedAnnotationFeedback {
  conceptId: string;
  conceptTitle: string;
  moduleId: string;
  annotationId: string;
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const segments = splitHighlightSegments(text, query);
  return segments.map((seg, idx) =>
    seg.hit ? (
      <mark
        key={idx}
        className="rounded-xs bg-sem-warn-soft px-0.5 text-foreground"
      >
        {seg.text}
      </mark>
    ) : (
      <React.Fragment key={idx}>{seg.text}</React.Fragment>
    ),
  );
}

function formatSearchMatchFieldLabel(
  field: AiThreadSearchMatchField,
  locale: UiLocale = 'zh-CN',
): string {
  const isEn = locale === 'en';
  switch (field) {
    case 'question':
      return isEn ? 'Question' : '提问';
    case 'content':
      return isEn ? 'Answer' : '回答';
    case 'reasoning':
      return isEn ? 'Reasoning' : '思考链';
    case 'context':
      return isEn ? 'Context' : '语境';
    case 'quote':
      return isEn ? 'Quote' : '引用';
  }
}

function formatRelativeTime(ts: number, locale: UiLocale = 'zh-CN'): string {
  const isEn = locale === 'en';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return isEn ? 'Just now' : '刚刚';
  if (diffSec < 3600) {
    const mins = Math.floor(diffSec / 60);
    return isEn ? `${mins}m ago` : `${mins}分钟前`;
  }
  if (diffSec < 86400) {
    const hrs = Math.floor(diffSec / 3600);
    return isEn ? `${hrs}h ago` : `${hrs}小时前`;
  }
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function formatSec(ms: number): string {
  if (ms < 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${(ms / 1000).toFixed(1)}s`;
}

const DEPTH_TOKEN_BUDGETS: Record<AiContextDepth, number> = {
  compact: 5000,
  standard: 9500,
  deep: 15500,
};

const CONTEXT_BUCKET_TONE_CLASS: Record<string, string> = {
  system: 'bg-foreground/65',
  rag: 'bg-primary',
  compaction: 'bg-sem-l4',
  history: 'bg-sem-ok',
  memories_draft: 'bg-sem-warn',
};

function formatWarmthCountdown(remainingSec: number, locale: UiLocale = 'zh-CN'): string {
  const safe = Math.max(0, Math.floor(remainingSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (locale === 'en') {
    return `${mins}m ${secs}s`;
  }
  return `${mins}分${secs}秒`;
}

function formatCompactTelemetry(
  telemetry?: AiMessageTelemetry,
  locale: UiLocale = 'zh-CN',
): string | null {
  if (!telemetry) return null;
  const isEn = locale === 'en';
  const parts: string[] = [];
  if (typeof telemetry.ttftMs === 'number' && Number.isFinite(telemetry.ttftMs)) {
    parts.push(isEn ? `${formatSec(telemetry.ttftMs)} TTFT` : `${formatSec(telemetry.ttftMs)} 首字`);
  }
  const speed =
    typeof telemetry.streamingTps === 'number' && Number.isFinite(telemetry.streamingTps)
      ? telemetry.streamingTps
      : telemetry.tokensPerSec;
  if (typeof speed === 'number' && Number.isFinite(speed)) {
    parts.push(`${speed} tok/s`);
  }
  const turnCache = computeTurnCacheHitRate(telemetry);
  if (turnCache.hitPct !== null) {
    parts.push(
      isEn
        ? `Cache ${formatContextUsedPercent(turnCache.hitPct)}`
        : `缓存 ${formatContextUsedPercent(turnCache.hitPct)}`,
    );
  }
  if (typeof telemetry.thinkingMs === 'number' && telemetry.thinkingMs > 0) {
    parts.push(
      isEn ? `Think ${formatSec(telemetry.thinkingMs)}` : `思考 ${formatSec(telemetry.thinkingMs)}`,
    );
  }
  if (parts.length === 0 && typeof telemetry.totalMs === 'number' && telemetry.totalMs > 0) {
    parts.push(
      isEn ? `Total ${formatSec(telemetry.totalMs)}` : `耗时 ${formatSec(telemetry.totalMs)}`,
    );
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

function mapStreamTelemetryToRecord(t?: AiStreamTelemetry): AiMessageTelemetry | undefined {
  if (!t) return undefined;
  return {
    ttftMs: t.ttftMs,
    totalMs: t.totalMs,
    thinkingMs: t.thinkingMs,
    outputChars: t.outputChars,
    estimatedOutputTokens: t.estimatedOutputTokens,
    tokensPerSec: t.tokensPerSec,
    ...(t.streamingTps !== undefined ? { streamingTps: t.streamingTps } : {}),
    ...(t.e2eTps !== undefined ? { e2eTps: t.e2eTps } : {}),
    ...(t.promptTokens !== undefined ? { promptTokens: t.promptTokens } : {}),
    ...(t.completionTokens !== undefined ? { completionTokens: t.completionTokens } : {}),
    ...(t.cachedInputTokens !== undefined ? { cachedInputTokens: t.cachedInputTokens } : {}),
    ...(t.cacheWriteTokens !== undefined ? { cacheWriteTokens: t.cacheWriteTokens } : {}),
    ...(t.usageSource !== undefined ? { usageSource: t.usageSource } : {}),
    ...(t.usedFallback !== undefined ? { usedFallback: t.usedFallback } : {}),
    ...(t.usedKeyLabel ? { usedKeyLabel: t.usedKeyLabel } : {}),
  };
}

function collectSecretsForRedaction(profile: AiProfile): string[] {
  const list: string[] = [];
  if (profile.apiKey?.trim()) list.push(profile.apiKey.trim());
  for (const entry of profile.apiKeys ?? []) {
    if (entry.key?.trim()) list.push(entry.key.trim());
  }
  return list;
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

function renderCapabilityIcon(cap: AiModelCapability) {
  switch (cap) {
    case 'reasoning':
      return <Brain className="h-2.5 w-2.5 text-muted-foreground" strokeWidth={1.75} />;
    case 'vision':
      return <Eye className="h-2.5 w-2.5 text-muted-foreground" strokeWidth={1.75} />;
    case 'function-call':
      return <Wrench className="h-2.5 w-2.5 text-muted-foreground" strokeWidth={1.75} />;
    case 'free':
      return <Sparkles className="h-2.5 w-2.5 text-muted-foreground" strokeWidth={1.75} />;
  }
}

export function AiTutorPanel() {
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
    clearAiContextSeed,
    openConceptDrawer,
    drawerConceptId,
    drawerOpen,
    rightPanelTab,
    showToast,
  } = useStudy();

  const courseId = activeCourse.meta.id;
  const [config, setConfig] = useState<AiConfigState>(() => loadAiConfig());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryDrawerOpen, setMemoryDrawerOpen] = useState(false);
  const [promptManagerOpen, setPromptManagerOpen] = useState(false);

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

  // Top bar popovers & thread navigation / search
  const [threadPopoverOpen, setThreadPopoverOpen] = useState(false);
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
                PROVIDER_LABEL[profile.provider].toLowerCase().includes(q),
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
      const nextConfig: AiConfigState = {
        ...config,
        activeProfileId: profileId,
        profiles: config.profiles.map((p) =>
          p.id === profileId ? { ...p, model: modelId } : p,
        ),
      };
      const saved = saveAiConfig(nextConfig);
      setConfig(saved);
      setModelSwitcherOpen(false);
      setModelSwitcherSearch('');
      showToast(
        isEn
          ? `Switched to ${target.name} · ${modelId}`
          : `已切换至 ${target.name} · ${modelId}`,
      );
    },
    [config, isEn, showToast],
  );

  // Idempotent single-write finalizer for active streaming session
  const finalizeStreamSession = useCallback(
    async (
      session: ActiveStreamSession,
      options?: { error?: string; errorInfo?: AiMessageErrorInfo; aborted?: boolean },
    ) => {
      if (session.finalized) return;
      session.finalized = true;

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
        injectedMemoryIds: session.injectedMemoryIds,
        promptModeId: session.promptModeId,
        diagnosticsSummary: session.diagnosticsSummary,
        ...(safeError ? { error: safeError } : {}),
        ...(safeErrorInfo ? { errorInfo: safeErrorInfo } : {}),
        createdAt: session.createdAt,
      };

      inspectorDetailMapRef.current.set(session.assistantMessageId, session.inspectorDetail);

      if (activeStreamRef.current === session) {
        activeStreamRef.current = null;
        setStreamingView(null);
        setTransportEvent(null);
      }

      const updated = await updateThreadRef.current(session.threadId, (prev) => {
        if (prev.messages.some((m) => m.id === assistantRecord.id)) return prev;
        return {
          ...prev,
          messages: [...prev.messages, assistantRecord],
          updatedAt: Date.now(),
        };
      });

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
    setEditingUserTurnId(null);
    setSwitchModelTurnId(null);
    setOpenTelemetryId(null);
    setPendingDistillDrafts([]);
    userScrolledUpRef.current = false;
    lastHandledNonceRef.current = null;

    return () => {
      abortAndPersistActiveStream();
    };
  }, [courseId, abortAndPersistActiveStream]);

  useEffect(() => {
    return () => {
      if (locateTimerRef.current !== null) {
        window.clearTimeout(locateTimerRef.current);
      }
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

  // Close top bar popovers (thread / model switcher / Q&A outline) on outside click or Escape
  useEffect(() => {
    if (!threadPopoverOpen && !modelSwitcherOpen && !qaOutlineOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (topBarRef.current?.contains(e.target as Node)) return;
      setThreadPopoverOpen(false);
      setModelSwitcherOpen(false);
      setQaOutlineOpen(false);
      setRenamingThreadId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setThreadPopoverOpen(false);
        setModelSwitcherOpen(false);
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
  }, [threadPopoverOpen, modelSwitcherOpen, qaOutlineOpen]);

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

  // Live active history window (compaction-aware & sliding-window-aware)
  const activeHistoryWindow = useMemo(
    () => buildHistoryWindow(persistedThreadMessages, config.contextDepth),
    [persistedThreadMessages, config.contextDepth],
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
    const modelLimitInfo = inferModelContextLimit(
      activeProfile.model,
      activeProfile.contextWindowOverride,
    );
    const depthBudgetTokens = DEPTH_TOKEN_BUDGETS[config.contextDepth] ?? 9500;
    const effectiveBudgetTokens =
      typeof activeProfile.contextWindowOverride === 'number' &&
      Number.isFinite(activeProfile.contextWindowOverride) &&
      activeProfile.contextWindowOverride > 0
        ? modelLimitInfo.limitTokens
        : Math.min(modelLimitInfo.limitTokens, depthBudgetTokens);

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
    const historyTokens = verbatimHistoryMsgs.reduce(
      (sum, m) => sum + estimateTextTokens(m.content),
      0,
    );

    const pinnedMemoryTokens = config.enablePersonalMemory
      ? workspace.memories
          .filter((m) => m.enabled && m.pinned)
          .slice(0, 4)
          .reduce((sum, m) => sum + estimateTextTokens(`${m.title} ${m.content}`), 0)
      : 0;
    const draftTokens =
      estimateTextTokens(input) +
      pendingQuotes.reduce((sum, q) => sum + estimateTextTokens(q.excerpt), 0);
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
      pendingQuotes.length > 0;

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
      compactThresholdRatio: 0.75,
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

  const handleSaveConfig = useCallback(
    (next: AiConfigState) => {
      const saved = saveAiConfig(next);
      setConfig(saved);
      showToast(
        saved.storageMode === 'session'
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
        setPendingQuotes([]);
        setEditingUserTurnId(null);
        setSwitchModelTurnId(null);
        setOpenTelemetryId(null);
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
      abortAndPersistActiveStream();
      setInlineMemoryDraft(null);
      setInlineAnnotationDraft(null);
      setAnswerSelection(null);
      setPendingQuotes([]);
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
    async (mode: 'llm' | 'local') => {
      const thread = workspace.activeThread;
      if (!thread || isStreaming || isCompacting !== null) return;
      if (activeHistoryWindow.historyTurnsTotalSinceBoundary < 1) {
        showToast(
          isEn ? 'No conversation history to compact yet' : '当前上下文窗口暂无可压缩的历史对话',
        );
        return;
      }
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
                profile: currentProfile,
                useCorsProxy: currentConfig.useCorsProxy,
                corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
              })
            : buildDegradedCompactionPayload({
                messages: thread.messages,
                course: activeCourse,
                getConceptStatus,
                memories: workspace.memories,
                wrongItems,
              });

        const anchorMsg: AiMessageRecord = {
          id: `cmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          kind: 'compaction_anchor',
          content: '',
          compaction: payload,
          createdAt: Date.now(),
        };
        await workspace.replaceThreadMessages(thread.id, [...thread.messages, anchorMsg]);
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
      } finally {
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
    setInlineMemoryDraft(null);
    setInlineAnnotationDraft(null);
    setAnswerSelection(null);
    setPendingQuotes([]);
    setEditingUserTurnId(null);
    setSwitchModelTurnId(null);
    setOpenTelemetryId(null);
    await workspace.clearCourseThreads();
    setThreadPopoverOpen(false);
    showToast(isEn ? 'Cleared all chats for this course' : '已清空当前课程所有对话');
  }, [workspace, abortAndPersistActiveStream, isEn, showToast]);

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      showToast(isEn ? 'Copy failed — please copy manually' : '复制失败，请手动选中复制');
    }
  };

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
    const rec = targetConceptId ? activeCourse.concepts[targetConceptId] : undefined;
    if (!excerpt || !targetConceptId || !rec) return;

    setSavingAnnotation(true);
    try {
      const created = await addConceptAnnotation(targetConceptId, {
        quote: inlineAnnotationDraft.quote.trim() || undefined,
        question: inlineAnnotationDraft.question.trim() || undefined,
        answerExcerpt: excerpt,
        sourceThreadId: inlineAnnotationDraft.sourceThreadId,
      });
      const msgId = inlineAnnotationDraft.messageId;
      setInlineAnnotationDraft(null);
      setAnnotatedMessageId(msgId);
      setSavedAnnotationsByMsg((prev) => ({
        ...prev,
        [msgId]: {
          conceptId: targetConceptId,
          conceptTitle: rec.concept.titleZh,
          moduleId: rec.concept.moduleId,
          annotationId: created.id,
        },
      }));
      window.setTimeout(
        () => setAnnotatedMessageId((prev) => (prev === msgId ? null : prev)),
        1800,
      );

      const isVisibleOnPage =
        (route.view === 'module' && rec.concept.moduleId === route.moduleId) ||
        (drawerOpen && drawerConceptId === targetConceptId);
      if (isVisibleOnPage) {
        revealConceptAnnotation(targetConceptId, created.id);
      }
      const conceptLabel = getConceptDisplayTitle(targetConceptId);
      showToast(
        isEn ? `Annotated to "${conceptLabel}"` : `已批注至「${conceptLabel}」`,
      );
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
        targetThread?: AiThreadRecord;
        overrideProfile?: AiProfile;
        /** When regenerating or editing an earlier turn, supply truncated base messages before this user turn */
        replaceFromMessages?: AiMessageRecord[];
        /** Reuse existing user turn message (already inside replaceFromMessages) instead of appending a new user turn */
        reuseLastUserTurn?: boolean;
      },
    ) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;

      const currentConfig = loadAiConfig();
      const requestProfile = options?.overrideProfile ?? getActiveAiProfile(currentConfig);
      if (!isProfileReady(requestProfile)) {
        if (!options?.reuseLastUserTurn) {
          setInput(trimmed);
        }
        setSettingsOpen(true);
        showToast(
          isEn
            ? 'Please configure an AI API key or local Ollama first'
            : '请先配置可用的 AI API Key 或本地 Ollama',
        );
        return;
      }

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

      // Determine messages prior to the current user prompt for history window calculation
      let baseThreadMessages = options?.replaceFromMessages ?? targetThread.messages;
      let historySourceMessages = options?.reuseLastUserTurn
        ? baseThreadMessages.slice(0, -1)
        : baseThreadMessages;

      let historyWindow = buildHistoryWindow(
        historySourceMessages,
        currentConfig.contextDepth,
      );

      // Optional 85% auto-compaction before sending a new user turn
      if (
        currentConfig.autoCompactEnabled &&
        !options?.reuseLastUserTurn &&
        historyWindow.historyTurnsTotalSinceBoundary >= 1 &&
        baseThreadMessages[baseThreadMessages.length - 1]?.kind !== 'compaction_anchor'
      ) {
        const autoLimitInfo = inferModelContextLimit(
          requestProfile.model,
          requestProfile.contextWindowOverride,
        );
        const autoDepthBudget = DEPTH_TOKEN_BUDGETS[currentConfig.contextDepth] ?? 9500;
        const autoEffectiveBudget =
          typeof requestProfile.contextWindowOverride === 'number' &&
          Number.isFinite(requestProfile.contextWindowOverride) &&
          requestProfile.contextWindowOverride > 0
            ? autoLimitInfo.limitTokens
            : Math.min(autoLimitInfo.limitTokens, autoDepthBudget);

        const lastAssist = [...historySourceMessages]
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
              estimateTextTokens(promptMode.systemInstruction) +
              estimateTextTokens(trimmed) +
              600;

        if (autoEffectiveBudget > 0 && estimatedPreTokens / autoEffectiveBudget >= 0.85) {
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
          historyWindow = buildHistoryWindow(
            historySourceMessages,
            currentConfig.contextDepth,
          );
          showToast(
            isEn
              ? 'Context reached 85%; auto-compacted conversation'
              : '上下文已达 85%，已自动执行结构化压缩',
          );
        }
      }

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
        systemAddon: requestProfile.systemAddon,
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

      const secrets = collectSecretsForRedaction(requestProfile);
      const safeVisibleUserContent = redactSecrets(trimmed, secrets);
      const now = Date.now();
      const userMsgId = `u-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const assistantMsgId = `a-${now}-${Math.random().toString(36).slice(2, 6)}`;

      const selectedQuote = effectiveSeed?.selectedText?.trim()
        ? redactSecrets(effectiveSeed.selectedText.trim(), secrets).slice(0, 1200)
        : undefined;
      const anchorConceptId = effectiveSeed?.conceptId ?? targetThread.anchorConceptId;

      // L0 silent AI concept ask counter (non-destructive telemetry)
      const relatedAskConceptIds = Array.from(
        new Set(
          [
            anchorConceptId,
            ...(effectiveSeed?.conceptIds ?? []),
            ...(targetThread.pinnedConceptIds ?? []),
            ...rag.citedConcepts.map((c) => c.conceptId),
          ].filter((cid): cid is string => Boolean(cid && activeCourse.concepts[cid])),
        ),
      );
      if (relatedAskConceptIds.length > 0 && !options?.reuseLastUserTurn) {
        void recordAiConceptAsk(relatedAskConceptIds);
      }

      const reusedUserMsg = options?.reuseLastUserTurn
        ? baseThreadMessages[baseThreadMessages.length - 1]
        : undefined;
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
              ...(safeTurnQuotes.length > 0 ? { quotedExcerpts: safeTurnQuotes } : {}),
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
            ? deriveThreadTitleFromPrompt(safeVisibleUserContent, contextLabel)
            : prev.title,
          anchorConceptId: prev.anchorConceptId ?? effectiveSeed?.conceptId,
          promptModeId: effectiveModeId,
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
      }
      setInlineMemoryDraft(null);
      setInlineAnnotationDraft(null);
      setAnswerSelection(null);
      setEditingUserTurnId(null);
      setSwitchModelTurnId(null);
      setTransportEvent(null);

      const controller = new AbortController();
      const session: ActiveStreamSession = {
        threadId: targetThread.id,
        courseId: activeCourse.meta.id,
        threadSnapshot: threadAfterUser,
        assistantMessageId: assistantMsgId,
        controller,
        apiKeysToRedact: secrets,
        content: '',
        reasoning: '',
        modelName: requestProfile.model.trim(),
        providerLabel: PROVIDER_LABEL[requestProfile.provider],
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
          kind: 'message',
          content: '',
          reasoning: '',
          modelName: session.modelName,
          providerLabel: session.providerLabel,
          citedConcepts: rag.citedConcepts,
          injectedMemoryIds: rag.injectedMemoryIds,
          promptModeId: effectiveModeId,
          diagnosticsSummary,
          createdAt: session.createdAt,
        },
      });

      const modelUserPrompt = formatUserMessageForModel(trimmed, safeTurnQuotes);
      const llmUserMessage = rag.turnContextBlock
        ? `${rag.turnContextBlock}\n\n${modelUserPrompt}`
        : modelUserPrompt;

      const fallbackProfile = requestProfile.fallbackProfileId
        ? currentConfig.profiles.find((p) => p.id === requestProfile.fallbackProfileId) ?? null
        : null;

      try {
        const result = await streamAiChat({
          profile: requestProfile,
          fallbackProfile,
          useCorsProxy: currentConfig.useCorsProxy,
          corsProxyUrl: currentConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL,
          systemPrompt: rag.systemPrompt,
          messages: [
            ...historyWindow.historyMessages,
            { role: 'user', content: llmUserMessage },
          ],
          signal: controller.signal,
          onTransportEvent: (evt) => {
            if (session.finalized) return;
            setTransportEvent(evt);
          },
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
        if (result.telemetry) {
          session.telemetry = mapStreamTelemetryToRecord(result.telemetry);
          if (result.telemetry.resolvedModel) {
            session.modelName = result.telemetry.resolvedModel;
          }
          if (result.telemetry.resolvedProfileName) {
            session.providerLabel = result.telemetry.resolvedProfileName;
          }
        }

        await finalizeStreamSession(session, { aborted: controller.signal.aborted });

        if (!controller.signal.aborted && rag.injectedMemoryIds.length > 0) {
          void workspace.markMemoriesUsed(rag.injectedMemoryIds);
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
      recordAiConceptAsk,
      pendingQuotes,
      showToast,
      finalizeStreamSession,
    ],
  );

  // Per-turn Regenerate (optionally with another profile + model)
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
      await sendQuestion(userMsg.content, {
        targetThread: thread,
        overrideModeId: userMsg.promptModeId ?? activePromptModeId,
        overrideProfile,
        replaceFromMessages: keptUpToUser,
        reuseLastUserTurn: true,
      });
    },
    [workspace.activeThread, isStreaming, activePromptModeId, sendQuestion, showToast],
  );

  // Per-turn Edit User Prompt & Resend
  const handleSubmitEditUserTurn = useCallback(
    async (userIdx: number) => {
      const thread = workspace.activeThread;
      const nextText = editingUserTurnText.trim();
      if (!thread || isStreaming || !nextText) return;
      const original = thread.messages[userIdx];
      if (!original || original.role !== 'user') return;

      const updatedUserTurn: AiMessageRecord = {
        ...original,
        content: nextText,
      };
      const truncatedWithEdited = [...thread.messages.slice(0, userIdx), updatedUserTurn];
      setEditingUserTurnId(null);
      setEditingUserTurnText('');
      await sendQuestion(nextText, {
        targetThread: thread,
        overrideModeId: original.promptModeId ?? activePromptModeId,
        replaceFromMessages: truncatedWithEdited,
        reuseLastUserTurn: true,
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
    if (!isProfileReady(currentProfile)) {
      setSettingsOpen(true);
      showToast(
        isEn
          ? 'Please configure an AI API key or local Ollama first'
          : '请先配置可用的 AI API Key 或本地 Ollama',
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
      const drafts = parseDistilledMemoryDrafts(res.content, courseId, {
        sourceThreadId: thread.id,
        validConceptIds,
      });

      if (drafts.length === 0) {
        showToast(
          isEn
            ? 'No long-term memories distilled from this chat. You can also click "Save as memory" under any reply.'
            : '本段对话暂无可提炼的长期记忆，也可点击单条回复下的「存为记忆」手动保存',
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
      if (!isStreaming && input.trim()) {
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

  return (
    <div
      data-testid="ai-tutor-panel"
      onKeyDown={handlePanelKeyDown}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-x-hidden bg-surface text-foreground"
    >
      {/* Calm Neutral Top Status Bar + Quick Model Switcher + Uniform Utility Chrome */}
      <div
        ref={topBarRef}
        className="relative shrink-0 border-b border-border bg-surface-subtle/45 px-3 py-2 space-y-1.5"
      >
        {/* Row 1: Status Dot + Quick Model/Profile Switcher + Monochrome Parameter Chips */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span
              aria-hidden="true"
              className={cn(
                'h-2 w-2 shrink-0 rounded-full',
                profileReady ? 'bg-sem-ok' : 'bg-sem-warn',
              )}
            />
            <button
              type="button"
              data-testid="ai-quick-model-switcher"
              aria-expanded={modelSwitcherOpen}
              onClick={() => {
                setThreadPopoverOpen(false);
                setQaOutlineOpen(false);
                setPinPopoverOpen(false);
                setModelSwitcherOpen((v) => !v);
              }}
              title={
                isEn
                  ? `Switch profile & model: ${activeProfile.name} (${PROVIDER_LABEL[activeProfile.provider]} · ${activeProfile.model})`
                  : `快速切换配置与模型：${activeProfile.name} (${PROVIDER_LABEL[activeProfile.provider]} · ${activeProfile.model})`
              }
              className={cn(
                'inline-flex h-6 max-w-[14.5rem] items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors cursor-pointer',
                modelSwitcherOpen
                  ? 'border-border-strong bg-surface text-foreground shadow-xs'
                  : 'border-transparent text-foreground hover:border-border hover:bg-surface',
              )}
            >
              <span
                data-testid="ai-active-profile-badge"
                className="truncate"
              >
                {PROVIDER_LABEL[activeProfile.provider]} ·{' '}
                <span className="font-mono text-[10.5px] text-muted-foreground">
                  {activeProfile.model}
                </span>
              </span>
              <ChevronDown
                className="h-3 w-3 shrink-0 text-muted-foreground"
                strokeWidth={1.75}
              />
            </button>

            {activeParamPills.length > 0 && (
              <div
                data-testid="ai-status-param-pills"
                className="flex flex-wrap items-center gap-1"
              >
                {activeParamPills.map((pill) => (
                  <span
                    key={pill.key}
                    data-testid={`ai-status-pill-${pill.key}`}
                    className="inline-flex items-center rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[9.5px] leading-none text-muted-foreground whitespace-nowrap"
                  >
                    {pill.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Calm Uniform Neutral Utility Toolbar */}
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1">
          {/* History Thread Switcher */}
          <button
            type="button"
            data-testid="ai-thread-switcher-btn"
            aria-expanded={threadPopoverOpen}
            onClick={() => {
              setPinPopoverOpen(false);
              setModelSwitcherOpen(false);
              setQaOutlineOpen(false);
              setThreadPopoverOpen((v) => !v);
            }}
            title={
              workspace.activeThread
                ? isEn
                  ? `Active chat: ${workspace.activeThread.title} (${workspace.threads.length} total)`
                  : `当前对话：${workspace.activeThread.title}（共 ${workspace.threads.length} 条历史对话）`
                : isEn
                  ? 'Switch or manage chat history'
                  : '切换或管理历史对话'
            }
            className={cn(
              'inline-flex h-6 max-w-[10.5rem] items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              threadPopoverOpen
                ? 'border-border-strong bg-surface-subtle text-foreground'
                : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
            )}
          >
            <History className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span className="truncate">
              {workspace.activeThread?.title &&
              workspace.activeThread.title !== '新对话' &&
              workspace.activeThread.title !== 'New Chat'
                ? workspace.activeThread.title
                : t('ai.history')}
            </span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
              ({workspace.threads.length})
            </span>
            <ChevronDown className="h-2.5 w-2.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          </button>

          {/* 1-Click New Thread (Calm Neutral Outline — Never Blue Primary Fill) */}
          <button
            type="button"
            data-testid="ai-new-thread-btn"
            onClick={() => {
              clearAiContextSeed();
              void handleNewThread().then(() =>
                showToast(isEn ? 'Started a fresh independent chat' : '已开启全新独立对话'),
              );
            }}
            title={
              isEn
                ? 'Start a fresh independent chat (isolated history)'
                : '一键开启全新独立对话（隔离历史上下文）'
            }
            className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.newChat')}</span>
          </button>

          {/* Personal Memory Bank */}
          <button
            type="button"
            data-testid="ai-open-memory-drawer"
            onClick={() => setMemoryDrawerOpen(true)}
            title={
              config.enablePersonalMemory
                ? isEn
                  ? `Open Memory Bank (${activeMemoriesCount} enabled)`
                  : `打开个人记忆库（当前 ${activeMemoriesCount} 条启用）`
                : isEn
                  ? 'Auto memory injection is off (you can still manage memories)'
                  : '个人记忆自动注入已关闭（仍可管理记忆库）'
            }
            className="relative inline-flex h-6 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
          >
            <Bookmark className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>
              {t('ai.memoryBank')} ({workspace.memories.length})
            </span>
            {pendingDistillDrafts.length > 0 && (
              <span className="h-1.5 w-1.5 rounded-full bg-sem-core" aria-hidden="true" />
            )}
          </button>

          {/* Note RAG Toggle (Calm Neutral + 6px Semantic Status Dot) */}
          <button
            type="button"
            data-testid="ai-rag-toggle"
            aria-pressed={config.enableNoteRag}
            onClick={toggleNoteRag}
            title={
              config.enableNoteRag
                ? isEn
                  ? 'Course Note RAG enabled: retrieves relevant concepts and glossary automatically'
                  : '已开启课程笔记 RAG：自动检索最相关知识点与术语表喂给 AI'
                : isEn
                  ? 'Course Note RAG disabled: sends only focused context and chat history'
                  : '已关闭课程笔记 RAG：仅发送当前语境与对话历史'
            }
            className="inline-flex h-6 items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-1.5 w-1.5 shrink-0 rounded-full',
                config.enableNoteRag ? 'bg-sem-ok' : 'bg-muted-foreground/40',
              )}
            />
            <BookOpen className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.noteRag')}</span>
          </button>

          {/* In-Thread Search Toggle */}
          <button
            type="button"
            data-testid="ai-inthread-search-toggle"
            aria-expanded={inThreadSearchOpen}
            onClick={() => {
              if (inThreadSearchOpen) {
                closeInThreadSearch();
              } else {
                openInThreadSearch();
              }
            }}
            title={
              isEn
                ? 'Search questions, answers, or reasoning in this chat (Ctrl+F)'
                : '搜索当前对话中的提问、回答或思考链（面板内 Ctrl+F）'
            }
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              inThreadSearchOpen
                ? 'border-border-strong bg-surface-subtle text-foreground'
                : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
            )}
          >
            <Search className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.searchChat')}</span>
          </button>

          {/* Q&A Outline Quick-Jump Popover Toggle */}
          <button
            type="button"
            data-testid="ai-qa-outline-toggle"
            aria-expanded={qaOutlineOpen}
            onClick={() => {
              setThreadPopoverOpen(false);
              setModelSwitcherOpen(false);
              setPinPopoverOpen(false);
              setQaOutlineOpen((v) => !v);
            }}
            title={
              isEn
                ? `Open Q&A outline to jump quickly (${qaOutline.length} turns)`
                : `展开问答目录快速跳转（共 ${qaOutline.length} 轮问答）`
            }
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              qaOutlineOpen
                ? 'border-border-strong bg-surface-subtle text-foreground'
                : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
            )}
          >
            <ListOrdered className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.qaOutline')}</span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
              ({qaOutline.length})
            </span>
          </button>

          {/* API Settings */}
          <button
            type="button"
            data-testid="ai-open-settings"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
          >
            <Settings className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.apiSettings')}</span>
          </button>
        </div>

        {/* Q&A Outline Popover */}
        {qaOutlineOpen && (
          <div
            data-testid="ai-qa-outline-popover"
            data-sk-popover="true"
            className="absolute left-2.5 right-2.5 top-full z-30 mt-1.5 rounded-xl border border-border-strong bg-surface p-2.5 shadow-xl space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground">
                <ListOrdered className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                <span>
                  {isEn
                    ? `Q&A Outline (${qaOutline.length} turns)`
                    : `问答目录（共 ${qaOutline.length} 轮）`}
                </span>
              </span>
              <div className="flex items-center gap-1">
                {qaOutline.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setQaOutlineOpen(false);
                        scrollToMessageElement(qaOutline[0].userMessageId, {
                          flashLocate: true,
                        });
                      }}
                      title={isEn ? 'Jump to first turn' : '跳转到首轮提问'}
                      className="inline-flex h-6 items-center gap-0.5 rounded border border-border bg-surface px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <ChevronsUp className="h-3 w-3" strokeWidth={1.75} />
                      <span>{isEn ? 'First' : '首轮'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQaOutlineOpen(false);
                        const last = qaOutline[qaOutline.length - 1];
                        scrollToMessageElement(
                          last.assistantMessageId ?? last.userMessageId,
                          { flashLocate: true },
                        );
                      }}
                      title={isEn ? 'Jump to latest turn' : '跳转到最新一轮'}
                      className="inline-flex h-6 items-center gap-0.5 rounded border border-border bg-surface px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <ChevronsDown className="h-3 w-3" strokeWidth={1.75} />
                      <span>{isEn ? 'Latest' : '最新'}</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setQaOutlineOpen(false)}
                  aria-label={isEn ? 'Close Q&A outline' : '关闭问答目录'}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.75}
              />
              <input
                type="text"
                autoFocus
                data-testid="ai-qa-outline-filter"
                value={qaOutlineFilter}
                onChange={(e) => setQaOutlineFilter(e.target.value)}
                placeholder={
                  isEn
                    ? 'Filter by question, answer, or model...'
                    : '按提问、回答或模型快速筛选…'
                }
                className="h-7 w-full rounded-md border border-border bg-surface-subtle/50 pl-7 pr-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div className="max-h-[min(27rem,calc(100vh-14rem))] overflow-y-auto sk-scroll-pane space-y-1">
              {filteredQaOutline.length === 0 ? (
                <div className="py-5 text-center text-[11px] text-muted-foreground">
                  {qaOutline.length === 0
                    ? isEn
                      ? 'No Q&A turns in this chat yet'
                      : '当前会话暂无问答记录'
                    : isEn
                      ? 'No matching Q&A turns'
                      : '未匹配到符合条件的问答轮次'}
                </div>
              ) : (
                filteredQaOutline.map((item) => {
                  const isAnnotatedInSession = Boolean(
                    item.assistantMessageId &&
                      savedAnnotationsByMsg[item.assistantMessageId],
                  );
                  return (
                    <React.Fragment key={item.userMessageId}>
                      {item.precededByDivider && (
                        <div className="flex items-center gap-1.5 py-0.5 text-[10px] text-muted-foreground">
                          <span className="h-px flex-1 border-t border-dashed border-border" />
                          <span>{isEn ? '— Context Divider —' : '— 上下文分割线 —'}</span>
                          <span className="h-px flex-1 border-t border-dashed border-border" />
                        </div>
                      )}
                      <button
                        type="button"
                        data-testid={`ai-qa-outline-item-${item.turnIndex}`}
                        onClick={() => {
                          setQaOutlineOpen(false);
                          scrollToMessageElement(item.userMessageId, {
                            flashLocate: true,
                          });
                        }}
                        className="w-full rounded-lg border border-border/75 bg-surface px-2.5 py-1.5 text-left transition-colors hover:border-border-strong hover:bg-surface-subtle/70 cursor-pointer space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="shrink-0 rounded border border-border bg-surface-subtle px-1 py-0.2 font-mono text-[10px] font-semibold text-foreground tabular-nums">
                              Q{item.turnIndex}
                            </span>
                            {item.contextLabel && (
                              <span className="truncate rounded border border-border/70 bg-surface-subtle/60 px-1 py-0.2 text-[9.5px] text-muted-foreground max-w-[7rem]">
                                {item.contextLabel}
                              </span>
                            )}
                            {item.modelName && (
                              <span className="truncate font-mono text-[9.5px] text-muted-foreground max-w-[6.5rem]">
                                {item.modelName}
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {item.hasReasoning && (
                              <span title={isEn ? 'Includes reasoning trace' : '含深度思考过程'}>
                                <Brain
                                  className="h-3 w-3 text-muted-foreground"
                                  strokeWidth={1.75}
                                />
                              </span>
                            )}
                            {isAnnotatedInSession && (
                              <span title={isEn ? 'Annotated to concept card' : '本会话已批注至知识卡'}>
                                <BookmarkCheck
                                  className="h-3 w-3 text-sem-ok"
                                  strokeWidth={1.75}
                                />
                              </span>
                            )}
                            {item.hasError && (
                              <span title={isEn ? 'Error on this turn' : '本轮响应出错'}>
                                <AlertCircle
                                  className="h-3 w-3 text-sem-core"
                                  strokeWidth={1.75}
                                />
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="truncate text-xs font-medium text-foreground">
                          {item.questionPreview || (isEn ? '(Empty question)' : '（空提问）')}
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {item.answerPreview || (isEn ? '(No answer yet)' : '（尚无回答）')}
                        </div>
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Quick Model/Profile Switcher Popover */}
        {modelSwitcherOpen && (
          <div
            data-testid="ai-quick-model-popover"
            data-sk-popover="true"
            className="absolute left-2.5 right-2.5 top-full z-30 mt-1.5 max-w-[22rem] rounded-xl border border-border-strong bg-surface p-2.5 shadow-xl space-y-2"
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.75}
              />
              <input
                type="text"
                autoFocus
                value={modelSwitcherSearch}
                onChange={(e) => setModelSwitcherSearch(e.target.value)}
                placeholder={
                  isEn ? 'Search profiles or models...' : '搜索配置档或已发现的模型…'
                }
                className="h-7 w-full rounded-md border border-border bg-surface-subtle/50 pl-7 pr-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div className="max-h-60 overflow-y-auto sk-scroll-pane space-y-2">
              {quickModelGroups.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-muted-foreground">
                  {isEn ? 'No matching models found' : '未找到匹配的模型'}
                </div>
              ) : (
                quickModelGroups.map(({ profile, models }) => {
                  const ready = isProfileReady(profile);
                  return (
                    <div key={profile.id} className="space-y-0.5">
                      <div className="flex items-center justify-between gap-1.5 px-1.5 py-0.5 text-[10.5px] font-semibold text-muted-foreground">
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <span
                            className={cn(
                              'h-1.5 w-1.5 shrink-0 rounded-full',
                              ready ? 'bg-sem-ok' : 'bg-border-strong',
                            )}
                          />
                          <span className="truncate text-foreground">{profile.name}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px]">
                          {PROVIDER_LABEL[profile.provider]}
                        </span>
                      </div>
                      {models.map((entry) => {
                        const isCurrent =
                          profile.id === activeProfile.id &&
                          entry.id === activeProfile.model.trim();
                        return (
                          <button
                            key={`${profile.id}:${entry.id}`}
                            type="button"
                            onClick={() => handleQuickSelectModel(profile.id, entry.id)}
                            className={cn(
                              'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors cursor-pointer',
                              isCurrent
                                ? 'bg-surface-subtle font-semibold text-foreground'
                                : 'text-foreground/85 hover:bg-surface-subtle/70',
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              {isCurrent ? (
                                <Check className="h-3 w-3 shrink-0 text-primary" strokeWidth={2} />
                              ) : (
                                <span className="h-3 w-3 shrink-0" />
                              )}
                              <span className="truncate font-mono text-[11px]">{entry.id}</span>
                            </span>
                            {entry.capabilities && entry.capabilities.length > 0 && (
                              <span className="flex shrink-0 items-center gap-1">
                                {entry.capabilities.map((cap) => (
                                  <span key={cap} title={cap}>
                                    {renderCapabilityIcon(cap)}
                                  </span>
                                ))}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between border-t border-border/70 pt-1.5">
              <span className="text-[10.5px] text-muted-foreground">
                {isEn
                  ? 'Fetch more models in API settings'
                  : '可在 API 配置中拉取更多在线模型'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setModelSwitcherOpen(false);
                  setSettingsOpen(true);
                }}
                className="text-[11px] font-medium text-foreground hover:underline cursor-pointer"
              >
                {isEn ? 'Manage Models & Keys' : '管理模型与密钥'}
              </button>
            </div>
          </div>
        )}

        {/* Thread Switcher Popover */}
        {threadPopoverOpen && (
          <div
            data-testid="ai-thread-switcher-popover"
            data-sk-popover="true"
            className="absolute left-2.5 right-2.5 top-full z-30 mt-1.5 ml-auto max-w-[22rem] rounded-xl border border-border-strong bg-surface p-2.5 shadow-xl space-y-2"
          >
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search
                  className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  data-testid="ai-thread-search-input"
                  value={threadSearch}
                  onChange={(e) => setThreadSearch(e.target.value)}
                  placeholder={isEn ? 'Search chats in this course...' : '搜索本课对话…'}
                  className="h-7 w-full rounded-md border border-border bg-surface-subtle/50 pl-7 pr-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="ai-popover-new-thread-btn"
                onClick={() => void handleNewThread()}
                className="h-7 shrink-0 px-2 text-[11px]"
              >
                <Plus className="h-3 w-3" strokeWidth={1.75} />
                {t('ai.newChat')}
              </Button>
            </div>

            <div className="max-h-60 overflow-y-auto sk-scroll-pane space-y-1">
              {filteredThreads.length === 0 ? (
                <div className="py-5 text-center text-[11px] text-muted-foreground">
                  {workspace.threads.length === 0
                    ? isEn
                      ? 'No saved chats in this course'
                      : '本课程暂无历史对话'
                    : isEn
                      ? 'No matching chats'
                      : '未找到匹配的对话'}
                </div>
              ) : (
                filteredThreads.map((thread) => {
                  const isActive = thread.id === workspace.activeThreadId;
                  const isRenaming = renamingThreadId === thread.id;
                  return (
                    <div
                      key={thread.id}
                      data-testid={`ai-thread-item-${thread.id}`}
                      className={cn(
                        'group flex items-center gap-1 rounded-lg border px-2 py-1.5 transition-colors',
                        isActive
                          ? 'border-border-strong bg-surface-subtle'
                          : 'border-transparent hover:border-border hover:bg-surface-subtle/60',
                      )}
                    >
                      {isRenaming ? (
                        <form
                          className="flex flex-1 min-w-0 items-center gap-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (renameDraft.trim()) {
                              void workspace.renameThread(thread.id, renameDraft.trim());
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
                            className="h-6 flex-1 min-w-0 rounded border border-border-strong bg-surface px-1.5 text-[11.5px] text-foreground focus:border-primary focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label={isEn ? 'Save chat title' : '保存对话名称'}
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border bg-surface text-foreground hover:bg-surface-subtle cursor-pointer"
                          >
                            <Check className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSwitchThread(thread.id)}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-1">
                              {thread.pinned && (
                                <Pin
                                  className="h-2.5 w-2.5 shrink-0 text-muted-foreground"
                                  strokeWidth={1.75}
                                />
                              )}
                              <span
                                className={cn(
                                  'truncate text-xs',
                                  isActive
                                    ? 'font-semibold text-foreground'
                                    : 'font-medium text-foreground/85',
                                )}
                              >
                                {thread.title}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground tabular-nums">
                              <span>
                                {isEn
                                  ? `${thread.messages.length} msgs`
                                  : `${thread.messages.length} 条消息`}
                              </span>
                              <span>·</span>
                              <span>{formatRelativeTime(thread.updatedAt, locale)}</span>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => void workspace.togglePinThread(thread.id)}
                              title={
                                thread.pinned
                                  ? isEn
                                    ? 'Unpin chat'
                                    : '取消置顶'
                                  : isEn
                                    ? 'Pin chat'
                                    : '置顶对话'
                              }
                              aria-label={
                                thread.pinned
                                  ? isEn
                                    ? 'Unpin chat'
                                    : '取消置顶'
                                  : isEn
                                    ? 'Pin chat'
                                    : '置顶对话'
                              }
                              className={cn(
                                'inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer',
                                thread.pinned && 'text-foreground',
                              )}
                            >
                              {thread.pinned ? (
                                <PinOff className="h-3 w-3" strokeWidth={1.75} />
                              ) : (
                                <Pin className="h-3 w-3" strokeWidth={1.75} />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingThreadId(thread.id);
                                setRenameDraft(thread.title);
                              }}
                              title={isEn ? 'Rename chat' : '重命名对话'}
                              aria-label={isEn ? 'Rename chat' : '重命名对话'}
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (activeStreamRef.current?.threadId === thread.id) {
                                  abortAndPersistActiveStream();
                                }
                                void workspace.deleteThread(thread.id);
                              }}
                              title={isEn ? 'Delete chat' : '删除对话'}
                              aria-label={isEn ? 'Delete chat' : '删除对话'}
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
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
                    ? isEn
                      ? 'Auto-saved locally'
                      : '已自动保存到本机'
                    : isEn
                      ? 'Session memory only'
                      : '仅当前会话内存'}
                </span>
                <button
                  type="button"
                  data-testid="ai-clear-chat"
                  onClick={() => void handleClearCourseThreads()}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-sem-core-soft/50 hover:text-sem-core cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Clear Course' : '清空本课'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact In-Thread Search Bar */}
      {inThreadSearchOpen && (
        <div
          data-testid="ai-inthread-search-bar"
          className="flex shrink-0 items-center gap-1.5 border-b border-border bg-surface px-3 py-1.5"
        >
          <Search
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            strokeWidth={1.75}
          />
          <input
            ref={inThreadSearchInputRef}
            type="text"
            data-testid="ai-inthread-search-input"
            value={inThreadSearchQuery}
            onChange={(e) => setInThreadSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeInThreadSearch();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) {
                  goPrevSearchMatch();
                } else {
                  goNextSearchMatch();
                }
              }
            }}
            placeholder={
              isEn
                ? 'Search questions, answers, or reasoning...'
                : '搜索本会话提问、回答或思考链...'
            }
            className="h-7 min-w-0 flex-1 rounded-md border border-border bg-surface-subtle/50 px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <span
            data-testid="ai-inthread-search-count"
            className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap"
          >
            {inThreadSearchQuery.trim()
              ? searchMatches.length > 0
                ? `${safeActiveMatchIdx + 1} / ${searchMatches.length}`
                : isEn
                  ? 'No matches'
                  : '无匹配'
              : ''}
          </span>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              data-testid="ai-inthread-search-prev"
              disabled={searchMatches.length === 0}
              onClick={goPrevSearchMatch}
              title={isEn ? 'Previous match (Shift+Enter)' : '上一处匹配（Shift+Enter）'}
              aria-label={isEn ? 'Previous match' : '上一处匹配'}
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
            >
              <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              data-testid="ai-inthread-search-next"
              disabled={searchMatches.length === 0}
              onClick={goNextSearchMatch}
              title={isEn ? 'Next match (Enter)' : '下一处匹配（Enter）'}
              aria-label={isEn ? 'Next match' : '下一处匹配'}
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={closeInThreadSearch}
              title={isEn ? 'Close search (Esc)' : '关闭搜索（Esc）'}
              aria-label={isEn ? 'Close in-thread search' : '关闭会话内搜索'}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      {/* Slim 1-Line Session-Mode Privacy Banner */}
      {config.storageMode === 'session' && (
        <div
          data-testid="ai-session-privacy-banner"
          className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-sem-warn/30 bg-sem-warn-soft/35 px-3 py-1 text-[11px] text-foreground/90"
        >
          <span className="inline-flex min-w-0 items-center gap-1 text-muted-foreground">
            <ShieldCheck className="h-3 w-3 shrink-0 text-sem-warn" strokeWidth={1.75} />
            <span className="truncate">
              {isEn
                ? 'Session-only privacy mode: chats are not persisted locally by default'
                : '当前为公用机「仅本会话」模式，对话默认不写入本机存储'}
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
            <span>{isEn ? 'Allow local chat save' : '允许保存对话到本机'}</span>
          </label>
        </div>
      )}

      {/* Cross-Chapter Pinned Concepts Strip */}
      <div
        ref={pinPopoverRef}
        data-testid="ai-pinned-concepts-strip"
        className="relative shrink-0 border-b border-border/80 bg-surface px-3 py-1.5"
      >
        <div className="flex flex-wrap items-center gap-1">
          <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-muted-foreground whitespace-nowrap">
            <Link2 className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.crossChapterPin')}</span>
            {activeThreadPinnedIds.length > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-foreground">
                ({activeThreadPinnedIds.length})
              </span>
            )}
          </span>

          {activeThreadPinnedIds.map((cid) => {
            const rec = activeCourse.concepts[cid];
            if (!rec) return null;
            const modOrder = moduleOrderMap.get(rec.concept.moduleId);
            const displayName = getConceptDisplayTitle(cid);
            return (
              <span
                key={cid}
                data-testid="ai-pinned-concept-pill"
                data-concept-id={cid}
                className="inline-flex max-w-[11rem] items-center gap-0.5 rounded-full border border-border bg-surface-subtle pl-1.5 pr-1 py-0.5 text-[10.5px] text-foreground"
              >
                <button
                  type="button"
                  onClick={() => openConceptDrawer(cid)}
                  title={
                    isEn
                      ? `Preview in Source Context: ${rec.concept.titleEn}`
                      : `点击在「原知识溯源」预览：${rec.concept.titleEn}`
                  }
                  className="inline-flex min-w-0 items-center gap-1 truncate font-medium hover:underline cursor-pointer"
                >
                  {modOrder !== undefined && (
                    <span className="shrink-0 rounded bg-surface px-1 font-mono text-[9px] text-muted-foreground">
                      M{modOrder}
                    </span>
                  )}
                  <span className="truncate">{displayName}</span>
                </button>
                <button
                  type="button"
                  data-testid={`ai-unpin-concept-${cid}`}
                  onClick={() => void handleUnpinConceptFromActiveThread(cid)}
                  aria-label={isEn ? `Unpin concept: ${displayName}` : `移出跨章串联：${displayName}`}
                  title={isEn ? 'Remove from pinned context' : '移出当前会话串联'}
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-sem-core cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" strokeWidth={1.75} />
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
              setModelSwitcherOpen(false);
              setQaOutlineOpen(false);
              setPinPopoverOpen((v) => !v);
            }}
            className={cn(
              'inline-flex h-5 items-center gap-0.5 rounded-full border border-dashed px-2 text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              pinPopoverOpen
                ? 'border-border-strong bg-surface-subtle text-foreground'
                : 'border-border-strong bg-surface text-muted-foreground hover:text-foreground',
            )}
          >
            <Plus className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
            <span>{isEn ? 'Pin Concept' : '串联跨章知识点'}</span>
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
                {isEn
                  ? 'Pin cross-chapter concepts into this chat'
                  : '选择跨章节知识点加入本会话上下文'}
              </span>
              <button
                type="button"
                onClick={() => setPinPopoverOpen(false)}
                aria-label={isEn ? 'Close concept picker' : '关闭跨章知识点选择'}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </div>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.75}
              />
              <input
                type="text"
                autoFocus
                data-testid="ai-pin-concept-search"
                value={pinSearch}
                onChange={(e) => setPinSearch(e.target.value)}
                placeholder={
                  isEn
                    ? 'Search concepts by title or module...'
                    : '按中英文标题或章节搜索全部知识点…'
                }
                className="h-7 w-full rounded-md border border-border bg-surface-subtle/50 pl-7 pr-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div className="max-h-56 overflow-y-auto sk-scroll-pane space-y-1">
              {filteredPinConcepts.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-muted-foreground">
                  {isEn ? 'No matching concepts' : '未匹配到课程知识点'}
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
                          ? 'border-border-strong bg-surface-subtle text-foreground'
                          : 'border-transparent hover:border-border hover:bg-surface-subtle/60 text-foreground',
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="shrink-0 rounded border border-border bg-surface px-1 py-0.2 font-mono text-[9.5px] text-muted-foreground">
                            M{item.moduleOrder}
                          </span>
                          <span className="truncate font-medium">
                            {isEn ? item.titleEn || item.titleZh : item.titleZh}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                          {isEn
                            ? `${item.titleZh} · ${item.moduleTitleZh}`
                            : `${item.titleEn} · ${item.moduleTitleZh}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-[10.5px] font-medium">
                        {isPinned ? (
                          <span className="inline-flex items-center gap-0.5 text-foreground">
                            <Check className="h-3 w-3 text-sem-ok" strokeWidth={1.75} />
                            {isEn ? 'Pinned' : '已串联'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                            <Plus className="h-3 w-3" strokeWidth={1.75} />
                            {isEn ? 'Pin' : '加入'}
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

      {/* Scrollable Message Stream + Floating Long-Thread Quick-Jump Pill */}
      <div className="relative flex flex-1 min-h-0 flex-col">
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
            const shouldShowJump = distFromBottom > 160;
            setShowScrollJumpPill((prev) =>
              prev === shouldShowJump ? prev : shouldShowJump,
            );
            if (answerSelection) setAnswerSelection(null);
          }}
          className="flex-1 min-h-0 overflow-y-auto sk-scroll-pane px-3 py-3 space-y-3"
        >
        {showOnboardingPrimary && (
          <div
            data-testid="ai-onboarding-card"
            className="rounded-xl border border-dashed border-border-strong bg-surface-subtle/35 p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-foreground">
                <Sparkles className="h-4 w-4" strokeWidth={1.75} />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-foreground">
                  {isEn ? 'Enable Zero-Backend AI Course Tutor' : '启用零后端课程 AI 助教'}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {isEn
                    ? `Add your own API key or connect a local Ollama server for multi-thread tutoring grounded in "${pickText(activeCourse.meta.title)}" notes, glossary, and personal memories.`
                    : `填入你自己的 API Key 或连接本地 Ollama，即可基于《${activeCourse.meta.title.zh}》全部讲义、术语表与个人学习记忆进行多会话答疑。`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(isEn
                ? [
                    'OpenAI',
                    'DeepSeek',
                    'OpenRouter',
                    'SiliconFlow',
                    'Local Ollama',
                    'Gemini',
                    'Anthropic',
                  ]
                : [
                    'OpenAI',
                    'DeepSeek',
                    'OpenRouter',
                    '硅基流动',
                    '本地 Ollama',
                    'Gemini',
                    'Anthropic',
                  ]
              ).map((name) => (
                <span
                  key={name}
                  className="rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground"
                >
                  {name}
                </span>
              ))}
            </div>

            <div className="flex items-start gap-1.5 rounded-lg border border-sem-ok/25 bg-sem-ok-soft/45 px-2.5 py-2 text-[11px] text-foreground/90">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-ok" strokeWidth={1.75} />
              <span>
                {isEn
                  ? 'Privacy guarantee: API keys stay strictly in browser storage, never enter IndexedDB, and are stripped from exported JSON backups.'
                  : '隐私隔离保证：API Key 仅保存在本机浏览器存储中，绝不写入 IndexedDB，也不会随学习进度 JSON 导出。'}
              </span>
            </div>

            {/* Single Primary CTA when onboarding */}
            <Button
              type="button"
              size="sm"
              variant="default"
              data-testid="ai-onboarding-config-btn"
              onClick={() => setSettingsOpen(true)}
              className="w-full"
            >
              <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
              {isEn ? 'Configure AI API' : '配置 AI API'}
            </Button>
          </div>
        )}

        {profileReady && displayedMessages.length === 0 && (
          <div className="rounded-xl border border-border bg-surface-subtle/40 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Sparkles className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                <span>{isEn ? 'Multi-Thread Course AI Tutor' : '多会话课程 AI 助教'}</span>
              </div>
              <Badge variant="default" className="text-[10px]">
                {isEn
                  ? `Mode: ${getModeLabel(activePromptMode)}`
                  : `当前：${getModeLabel(activePromptMode)}`}
              </Badge>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {isEn ? (
                <>
                  Chats save automatically per course. Highlight any{' '}
                  <strong>paragraph or formula</strong> on the left to ask directly, or switch
                  teaching modes and personal memories below.
                </>
              ) : (
                <>
                  对话自动按课程归档保存；可在左侧<strong>划选段落或公式</strong>一键提问，或在下方切换 7 种教学模式与个人记忆库。
                </>
              )}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => {
                    setActivePromptModeId(chip.promptModeId);
                    void sendQuestion(isEn ? chip.promptEn : chip.promptZh, {
                      overrideModeId: chip.promptModeId,
                    });
                  }}
                  className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-foreground/85 hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  {chip.labelKey ? t(chip.labelKey) : isEn ? chip.labelEn : chip.labelZh}
                </button>
              ))}
            </div>
          </div>
        )}

        {displayedMessages.map((turn, idx) => {
          // Clear Context Divider rendering
          if (turn.kind === 'context_divider') {
            return (
              <div
                key={turn.id}
                data-testid="ai-context-divider"
                className="my-1 flex items-center gap-2 py-1 text-[11px] text-muted-foreground"
              >
                <span className="h-px flex-1 border-t border-dashed border-border-strong/80" />
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 text-[10.5px]">
                  <span>
                    {isEn
                      ? 'Context cleared — messages above remain visible but are excluded below'
                      : '上下文已清除 — 以上记录仅保留查阅，下方将以全新上下文对话'}
                  </span>
                  <button
                    type="button"
                    data-testid="ai-remove-context-divider-btn"
                    disabled={isStreaming}
                    onClick={() => void handleDeleteTurn(turn.id)}
                    title={
                      isEn ? 'Remove divider and restore prior context' : '移除分割线并恢复历史上下文'
                    }
                    aria-label={isEn ? 'Remove context divider' : '移除上下文分割线'}
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
                  >
                    <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                  </button>
                </span>
                <span className="h-px flex-1 border-t border-dashed border-border-strong/80" />
              </div>
            );
          }

          // Compaction Anchor Card rendering
          if (turn.kind === 'compaction_anchor' && turn.compaction) {
            const cmp = turn.compaction;
            const isExpanded = Boolean(expandedAnchorIds[turn.id]);
            const isLlmMode = cmp.mode === 'llm_summary';
            return (
              <div
                key={turn.id}
                data-testid="ai-compaction-anchor-card"
                className="my-1.5 rounded-xl border border-border-strong/80 bg-surface-subtle/50 px-3 py-2 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setExpandedAnchorIds((prev) => ({
                        ...prev,
                        [turn.id]: !prev[turn.id],
                      }))
                    }
                    className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                  >
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    )}
                    <Minimize2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    <span className="inline-flex shrink-0 items-center rounded border border-border bg-surface px-1.5 py-0.2 text-[10px] font-medium text-foreground">
                      {isLlmMode
                        ? isEn
                          ? 'AI Semantic Compaction'
                          : 'AI 语义压缩'
                        : isEn
                          ? 'Local Anchor · 0 Tokens'
                          : '本地降级锚点 · 0 Token'}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground tabular-nums">
                      {isEn
                        ? `${cmp.compactedTurnCount} turns compacted · ~${cmp.savedCharsEstimate} chars saved`
                        : `已压缩 ${cmp.compactedTurnCount} 轮 · 回收 ~${cmp.savedCharsEstimate} 字`}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="ai-undo-compaction-btn"
                    disabled={isStreaming}
                    onClick={() => void handleUndoCompaction(turn.id)}
                    title={
                      isEn
                        ? 'Remove this compaction anchor and restore original turns to active context'
                        : '移除该压缩锚点，重新将上方原文对话纳入活跃上下文'
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-45 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Undo' : '撤销压缩'}
                  </button>
                </div>

                {isExpanded && (
                  <div className="space-y-2 border-t border-border/70 pt-2 text-[11.5px] leading-relaxed">
                    <div>
                      <div className="text-[10.5px] font-semibold text-muted-foreground">
                        {isEn ? '[Initial Goal]' : '[初始目标]'}
                      </div>
                      <p className="mt-0.5 text-foreground/90 break-words">
                        {cmp.initialGoal}
                      </p>
                    </div>

                    {cmp.phaseAnchors.length > 0 && (
                      <div>
                        <div className="text-[10.5px] font-semibold text-muted-foreground">
                          {isEn
                            ? `Phase Anchors (${cmp.phaseAnchors.length})`
                            : `阶段锚点链 (${cmp.phaseAnchors.length})`}
                        </div>
                        <ul className="mt-0.5 space-y-1 text-foreground/90">
                          {cmp.phaseAnchors.map((pa) => (
                            <li key={pa.cpId} className="flex items-baseline gap-1.5">
                              <span className="shrink-0 rounded border border-border bg-surface px-1 font-mono text-[10px] text-muted-foreground">
                                {pa.cpId}
                              </span>
                              <span className="min-w-0 break-words">{pa.summary}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {cmp.resolvedTakeaways.length > 0 && (
                      <div>
                        <div className="text-[10.5px] font-semibold text-muted-foreground">
                          {isEn ? 'Resolved Takeaways' : '已解决要点'}
                        </div>
                        <ul className="mt-0.5 list-disc pl-4 space-y-0.5 text-foreground/90">
                          {cmp.resolvedTakeaways.map((item, i) => (
                            <li key={i} className="break-words">{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {cmp.unresolvedBlockers.length > 0 && (
                      <div>
                        <div className="text-[10.5px] font-semibold text-sem-warn">
                          {isEn ? 'Unresolved Blockers' : '未攻克卡点'}
                        </div>
                        <ul className="mt-0.5 list-disc pl-4 space-y-0.5 text-foreground/90">
                          {cmp.unresolvedBlockers.map((item, i) => (
                            <li key={i} className="break-words">{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {cmp.conceptPointers.length > 0 && (
                      <div>
                        <div className="text-[10.5px] font-semibold text-muted-foreground">
                          {isEn ? 'Concept Pointers' : '知识点指针'}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {cmp.conceptPointers.map((ptr) => (
                            <button
                              key={ptr.conceptId}
                              type="button"
                              onClick={() => openConceptDrawer(ptr.conceptId)}
                              title={ptr.oneLineAnchor}
                              className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[10.5px] text-foreground hover:border-primary/45 hover:bg-surface-subtle transition-colors cursor-pointer"
                            >
                              <BookOpen className="h-2.5 w-2.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                              <span className="max-w-[10rem] truncate">
                                {getConceptDisplayTitle(ptr.conceptId)}
                              </span>
                              <span className="font-mono text-[9.5px] text-muted-foreground">
                                {ptr.masteryLabel}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          }

          const showSlidingWindowDivider =
            activeHistoryWindow.droppedTurnCount > 0 &&
            activeHistoryWindow.firstKeptMessageId === turn.id;

          const slidingWindowDividerNode = showSlidingWindowDivider ? (
            <div
              data-testid="ai-sliding-window-divider"
              className="my-1.5 flex items-center gap-2 py-1 text-[10.5px] text-muted-foreground"
            >
              <span className="h-px flex-1 border-t border-dashed border-border-strong/85" />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 tabular-nums">
                <span>
                  {isEn
                    ? `Active context window below · ${activeHistoryWindow.droppedTurnCount} earlier turns slid out`
                    : `以下为当前发送给模型的上下文窗口 · 已滑出 ${activeHistoryWindow.droppedTurnCount} 轮早期对话`}
                </span>
                <button
                  type="button"
                  disabled={isStreaming || isCompacting !== null}
                  onClick={() => void handleRunCompaction(profileReady ? 'llm' : 'local')}
                  className="rounded px-1.5 py-0.2 font-medium text-foreground hover:bg-surface-subtle disabled:opacity-45 cursor-pointer"
                >
                  {isEn ? 'Compact' : '压缩归档'}
                </button>
              </span>
              <span className="h-px flex-1 border-t border-dashed border-border-strong/85" />
            </div>
          ) : null;

          // User Turn
          if (turn.role === 'user') {
            const isEditing = editingUserTurnId === turn.id;
            const userMatch = searchMatchByMsgId.get(turn.id);
            const isActiveHit = activeSearchMatch?.messageId === turn.id;
            const isLocated = locatedMessageId === turn.id;
            return (
              <React.Fragment key={turn.id}>
                {slidingWindowDividerNode}
                <div
                  data-ai-message-id={turn.id}
                  data-ai-located={isLocated ? 'true' : undefined}
                  className="group flex flex-col items-end space-y-1"
                >
                {isEditing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSubmitEditUserTurn(idx);
                    }}
                    className="w-full max-w-[94%] rounded-xl border border-border-strong bg-surface p-2.5 space-y-2"
                  >
                    {turn.quotedExcerpts && turn.quotedExcerpts.length > 0 && (
                      <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                        <Quote className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                        <span>
                          {isEn
                            ? `Keeps ${turn.quotedExcerpts.length} original quoted excerpts`
                            : `将保留原有的 ${turn.quotedExcerpts.length} 段引用片段`}
                        </span>
                      </div>
                    )}
                    <textarea
                      rows={3}
                      autoFocus
                      value={editingUserTurnText}
                      onChange={(e) => setEditingUserTurnText(e.target.value)}
                      className="sk-ai-input w-full resize-y rounded-md border border-border bg-surface-subtle/40 px-2.5 py-1.5 leading-relaxed text-foreground focus:border-primary focus:outline-none"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => setEditingUserTurnId(null)}
                        className="h-6 px-2 text-[11px]"
                      >
                        {t('common.cancel')}
                      </Button>
                      <Button
                        type="submit"
                        size="xs"
                        variant="outline"
                        disabled={!editingUserTurnText.trim() || isStreaming}
                        className="h-6 px-2.5 text-[11px] border-border-strong"
                      >
                        <Send className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Save & Resend' : '保存并重发'}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div
                      className={cn(
                        'sk-ai-prose max-w-[90%] rounded-2xl rounded-tr-sm border border-border bg-surface-subtle px-3 py-2 leading-relaxed text-foreground transition-shadow',
                        (isActiveHit || isLocated) &&
                          'ring-2 ring-primary/55 border-primary/50',
                        !isActiveHit &&
                          !isLocated &&
                          userMatch &&
                          'border-primary/35',
                      )}
                    >
                      {turn.contextLabel && (
                        <div className="mb-1 inline-flex items-center gap-1 rounded border border-border/80 bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          <BookOpen className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                          <span className="truncate max-w-[180px]">
                            {userMatch && inThreadSearchQuery.trim()
                              ? renderHighlightedText(
                                  turn.contextLabel,
                                  inThreadSearchQuery,
                                )
                              : turn.contextLabel}
                          </span>
                        </div>
                      )}
                      {turn.quotedExcerpts && turn.quotedExcerpts.length > 0 && (
                        <div
                          data-testid="ai-user-quoted-excerpts"
                          className="mb-1.5 space-y-1"
                        >
                          {turn.quotedExcerpts.map((q) => (
                            <button
                              key={q.id}
                              type="button"
                              data-testid="ai-user-quote-jump-btn"
                              onClick={() => locateMessageById(q.sourceMessageId)}
                              title={
                                q.turnIndex
                                  ? isEn
                                    ? `Jump to original AI reply at Q${q.turnIndex}`
                                    : `点击回溯定位到 Q${q.turnIndex} 的原 AI 回复`
                                  : isEn
                                    ? 'Jump to original AI reply'
                                    : '点击回溯定位到原 AI 回复'
                              }
                              className="block w-full rounded-r-md border-l-2 border-border-strong bg-surface/85 px-2 py-1 text-left text-[11px] hover:bg-surface transition-colors cursor-pointer"
                            >
                              <span className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                                <Quote
                                  className="h-2.5 w-2.5 shrink-0 text-muted-foreground"
                                  strokeWidth={1.75}
                                />
                                <span>
                                  {q.turnIndex
                                    ? isEn
                                      ? `Quoted from Q${q.turnIndex}`
                                      : `引自 Q${q.turnIndex}`
                                    : isEn
                                      ? 'Quoted excerpt'
                                      : '引用片段'}
                                </span>
                              </span>
                              <span className="mt-0.5 line-clamp-2 block break-words leading-snug text-foreground/90">
                                {userMatch && inThreadSearchQuery.trim()
                                  ? renderHighlightedText(q.excerpt, inThreadSearchQuery)
                                  : q.excerpt}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      <p className="whitespace-pre-wrap break-words">
                        {userMatch && inThreadSearchQuery.trim()
                          ? renderHighlightedText(turn.content, inThreadSearchQuery)
                          : turn.content}
                      </p>
                    </div>
                    {!isStreaming && (
                      <div className="flex items-center gap-1 pr-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                        <button
                          type="button"
                          data-testid="ai-edit-user-turn-btn"
                          onClick={() => {
                            setEditingUserTurnId(turn.id);
                            setEditingUserTurnText(turn.content);
                          }}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                        >
                          <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                          {isEn ? 'Edit & Resend' : '编辑重发'}
                        </button>
                        <button
                          type="button"
                          data-testid="ai-delete-turn-btn"
                          onClick={() => void handleDeleteTurn(turn.id)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-sem-core-soft/50 hover:text-sem-core cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                          {t('common.delete')}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
              </React.Fragment>
            );
          }

          // Assistant Turn
          const inspectorDetail = inspectorDetailMapRef.current.get(turn.id);
          const injectedMemCount = turn.injectedMemoryIds?.length ?? 0;
          const isInlineMemoryOpen = inlineMemoryDraft?.messageId === turn.id;
          const isInlineAnnotationOpen = inlineAnnotationDraft?.messageId === turn.id;
          const isSwitchModelOpen = switchModelTurnId === turn.id;
          const isTelemetryOpen = openTelemetryId === turn.id;
          const compactTelemetryText = formatCompactTelemetry(turn.telemetry, locale);
          const prevUserMsgForTurn = findPrevUserMessage(turn.id);
          const assistantMatch = searchMatchByMsgId.get(turn.id);
          const isActiveHit = activeSearchMatch?.messageId === turn.id;
          const isLocated = locatedMessageId === turn.id;
          const savedAnnFeedback = savedAnnotationsByMsg[turn.id];
          const isReasoningExpanded =
            forcedReasoningOpenIds[turn.id] ?? Boolean(turn.streaming && !turn.content);

          const citedIdsForTurn = (turn.citedConcepts ?? []).map((c) => c.conceptId);
          const citedSetForTurn = new Set(citedIdsForTurn);
          const currentModuleRecommendedId =
            currentModuleConceptIds.find((cid) => citedSetForTurn.has(cid)) ??
            currentModuleConceptIds[0];

          const recommendedAnnotationConceptIds = Array.from(
            new Set(
              [
                prevUserMsgForTurn?.anchorConceptId,
                aiContextSeed?.conceptId,
                activeConceptId ?? undefined,
                currentModuleRecommendedId,
                ...citedIdsForTurn,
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
              data-ai-message-id={turn.id}
              data-ai-located={isLocated ? 'true' : undefined}
              className={cn(
                'rounded-xl border border-border bg-surface-subtle/30 p-3 space-y-2 transition-shadow',
                (isActiveHit || isLocated) && 'ring-2 ring-primary/55 border-primary/50',
                !isActiveHit && !isLocated && assistantMatch && 'border-primary/35',
              )}
            >
              {/* Non-Intrusive Search Match Excerpt Strip */}
              {assistantMatch && inThreadSearchQuery.trim() && (
                <div
                  data-testid="ai-search-match-excerpt"
                  className="rounded-lg border border-border-strong/80 bg-surface px-2.5 py-1.5 text-[11px] space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1 font-medium text-foreground">
                      <Search className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                      <span>{isEn ? 'Match Excerpt' : '命中摘录'}</span>
                      <span className="font-normal text-muted-foreground">
                        {isEn
                          ? `(${assistantMatch.matchedIn.map((f) => formatSearchMatchFieldLabel(f, locale)).join(' / ')})`
                          : `（${assistantMatch.matchedIn.map((f) => formatSearchMatchFieldLabel(f, locale)).join(' / ')}）`}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] tabular-nums">
                      {isEn
                        ? `${assistantMatch.matchCount} ${assistantMatch.matchCount === 1 ? 'hit' : 'hits'}`
                        : `${assistantMatch.matchCount} 处`}
                    </span>
                  </div>
                  <p className="text-[11.5px] leading-snug text-foreground/90 break-words">
                    {renderHighlightedText(assistantMatch.snippet, inThreadSearchQuery)}
                  </p>
                </div>
              )}
              {/* Live Transport Event Banner (during streaming) */}
              {turn.streaming && transportEvent && (
                <div
                  data-testid="ai-transport-event-banner"
                  className="flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-[11px] text-muted-foreground"
                >
                  {transportEvent.kind === 'key_failover' ? (
                    <KeyRound className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
                  ) : transportEvent.kind === 'fallback' ? (
                    <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
                  ) : transportEvent.kind === 'param_repair' ? (
                    <Wrench className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" strokeWidth={1.75} />
                  )}
                  <span className="min-w-0 flex-1 leading-snug">{transportEvent.message}</span>
                </div>
              )}

              {/* Clickable Cited Course Notes Pills */}
              {turn.citedConcepts && turn.citedConcepts.length > 0 && (
                <div
                  data-testid="ai-citations-bar"
                  className="flex flex-wrap items-center gap-1 border-b border-border/60 pb-2"
                >
                  <span className="text-[10.5px] font-medium text-muted-foreground whitespace-nowrap">
                    {isEn ? 'Sources:' : '参考笔记:'}
                  </span>
                  {turn.citedConcepts.map((c) => (
                    <button
                      key={c.conceptId}
                      type="button"
                      data-testid="ai-citation-pill"
                      data-concept-id={c.conceptId}
                      onClick={() => openConceptDrawer(c.conceptId)}
                      title={
                        isEn
                          ? `Preview in Source Context: ${c.titleEn}`
                          : `点击在「原知识溯源」页签预览：${c.titleEn}`
                      }
                      className="inline-flex max-w-[13rem] items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer"
                    >
                      <BookOpen className="h-2.5 w-2.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                      <span className="truncate">
                        {isEn ? c.titleEn || c.titleZh : c.titleZh}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Compact Collapsible Context Inspector */}
              {(turn.diagnosticsSummary || inspectorDetail) && (
                <details
                  data-testid="ai-context-inspector"
                  className="rounded-lg border border-border/70 bg-surface/80 px-2.5 py-1 text-[11px]"
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-1.5 font-medium text-muted-foreground hover:text-foreground select-none">
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <Info className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                      <span className="shrink-0">{isEn ? 'Retrieval Details' : '检索详情'}</span>
                      <span className="truncate font-normal text-[10.5px] text-muted-foreground/90">
                        {isEn
                          ? `· Memories ${injectedMemCount} · Notes ${turn.citedConcepts?.length ?? 0}`
                          : `· 记忆 ${injectedMemCount} · 笔记 ${turn.citedConcepts?.length ?? 0}`}
                        {inspectorDetail && inspectorDetail.pinnedConceptCount > 0
                          ? isEn
                            ? ` · Pinned ${inspectorDetail.pinnedConceptCount}`
                            : ` · 跨章串联 ${inspectorDetail.pinnedConceptCount}`
                          : ''}
                        {inspectorDetail &&
                        (inspectorDetail.topologyAncestors.length > 0 ||
                          inspectorDetail.topologyDescendants.length > 0 ||
                          inspectorDetail.topologySiblings.length > 0)
                          ? isEn
                            ? ` · Graph ${inspectorDetail.topologyAncestors.length}/${inspectorDetail.topologyDescendants.length}/${inspectorDetail.topologySiblings.length}`
                            : ` · 拓扑 ${inspectorDetail.topologyAncestors.length}/${inspectorDetail.topologyDescendants.length}/${inspectorDetail.topologySiblings.length}`
                          : ''}
                        {inspectorDetail && inspectorDetail.skippedDeliveredCount > 0
                          ? isEn
                            ? ` · Deduped ${inspectorDetail.skippedDeliveredCount}`
                            : ` · 缓存省略 ${inspectorDetail.skippedDeliveredCount}`
                          : ''}
                      </span>
                    </span>
                  </summary>
                  <div className="mt-1.5 space-y-1.5 border-t border-border/60 pt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                    {inspectorDetail ? (
                      <>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>
                            {isEn ? 'Mode: ' : '模式：'}
                            <strong className="text-foreground">{inspectorDetail.promptModeLabel}</strong>
                          </span>
                          <span className="tabular-nums">
                            {isEn
                              ? `Budget: ${inspectorDetail.usedChars}/${inspectorDetail.totalBudget} chars (${inspectorDetail.contextDepth})`
                              : `预算：${inspectorDetail.usedChars}/${inspectorDetail.totalBudget} 字（${inspectorDetail.contextDepth}）`}
                          </span>
                          <span className="tabular-nums">
                            {isEn
                              ? `Channels: Lex ${inspectorDetail.channelAHits} / Search ${inspectorDetail.channelBHits}`
                              : `双通道命中：词典 ${inspectorDetail.channelAHits} / 检索 ${inspectorDetail.channelBHits}`}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>
                            {isEn
                              ? `Memories: ${inspectorDetail.pinnedMemoryCount} pinned + ${inspectorDetail.dynamicMemoryCount} dynamic`
                              : `注入记忆：置顶 ${inspectorDetail.pinnedMemoryCount} + 动态 ${inspectorDetail.dynamicMemoryCount} 条`}
                          </span>
                          <span>
                            {isEn
                              ? `Blocks: ${inspectorDetail.comparisonsCount} comparisons · ${inspectorDetail.examplesCount} examples`
                              : `拉取材料：对比矩阵 ${inspectorDetail.comparisonsCount} · 例题 ${inspectorDetail.examplesCount}`}
                          </span>
                          <span>
                            {isEn
                              ? `Skipped cached concepts: ${inspectorDetail.skippedDeliveredCount}`
                              : `窗口已缓存跳过：${inspectorDetail.skippedDeliveredCount} 个知识点`}
                          </span>
                        </div>

                        <div
                          data-testid="ai-topology-diagnostics"
                          className={cn(
                            'rounded-md border border-border/60 bg-surface-subtle/50 px-2 py-1.5 space-y-1',
                            !hasTopologyInfo && 'opacity-80',
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-medium text-foreground">
                            <span className="inline-flex items-center gap-1">
                              <GitBranch className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                              <span>{isEn ? 'Topology RAG Graph' : '拓扑 RAG 脉络'}</span>
                            </span>
                            <span
                              data-testid="ai-diag-pinned-count"
                              className="rounded border border-border bg-surface px-1.5 py-0.2 font-mono text-[10px] text-muted-foreground tabular-nums"
                            >
                              {isEn
                                ? `Pinned: ${inspectorDetail.pinnedConceptCount}`
                                : `跨章串联：${inspectorDetail.pinnedConceptCount} 项`}
                            </span>
                          </div>

                          <div className="space-y-1 text-[10.5px]">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="shrink-0 font-medium text-foreground/85">
                                {isEn
                                  ? `Upstream (${inspectorDetail.topologyAncestors.length}):`
                                  : `演进上游 (${inspectorDetail.topologyAncestors.length})：`}
                              </span>
                              {inspectorDetail.topologyAncestors.length > 0 ? (
                                inspectorDetail.topologyAncestors.map((cid) => (
                                  <button
                                    key={`anc-${cid}`}
                                    type="button"
                                    onClick={() => openConceptDrawer(cid)}
                                    className="rounded border border-border bg-surface px-1.5 py-0.2 text-[10px] text-foreground/90 hover:border-border-strong cursor-pointer"
                                  >
                                    {getConceptDisplayTitle(cid)}
                                  </button>
                                ))
                              ) : (
                                <span className="text-muted-foreground">{isEn ? 'None' : '无'}</span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              <span className="shrink-0 font-medium text-foreground/85">
                                {isEn
                                  ? `Downstream (${inspectorDetail.topologyDescendants.length}):`
                                  : `演进下游 (${inspectorDetail.topologyDescendants.length})：`}
                              </span>
                              {inspectorDetail.topologyDescendants.length > 0 ? (
                                inspectorDetail.topologyDescendants.map((cid) => (
                                  <button
                                    key={`desc-${cid}`}
                                    type="button"
                                    onClick={() => openConceptDrawer(cid)}
                                    className="rounded border border-border bg-surface px-1.5 py-0.2 text-[10px] text-foreground/90 hover:border-border-strong cursor-pointer"
                                  >
                                    {getConceptDisplayTitle(cid)}
                                  </button>
                                ))
                              ) : (
                                <span className="text-muted-foreground">{isEn ? 'None' : '无'}</span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              <span className="shrink-0 font-medium text-foreground/85">
                                {isEn
                                  ? `Siblings / Confusable (${inspectorDetail.topologySiblings.length}):`
                                  : `同列/同父易混 (${inspectorDetail.topologySiblings.length})：`}
                              </span>
                              {inspectorDetail.topologySiblings.length > 0 ? (
                                inspectorDetail.topologySiblings.map((cid) => (
                                  <button
                                    key={`sib-${cid}`}
                                    type="button"
                                    onClick={() => openConceptDrawer(cid)}
                                    className="rounded border border-sem-warn/35 bg-sem-warn-soft/35 px-1.5 py-0.2 text-[10px] text-foreground hover:border-sem-warn cursor-pointer"
                                  >
                                    {getConceptDisplayTitle(cid)}
                                  </button>
                                ))
                              ) : (
                                <span className="text-muted-foreground">{isEn ? 'None' : '无'}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {inspectorDetail.memoryTitles.length > 0 && (
                          <div className="truncate">
                            {isEn ? 'Injected memories: ' : '记忆明细：'}
                            {inspectorDetail.memoryTitles.join(isEn ? ', ' : '、')}
                          </div>
                        )}
                        {inspectorDetail.telemetrySnippets.length > 0 && (
                          <div>
                            {isEn ? 'Study telemetry: ' : '学情遥测：'}
                            {inspectorDetail.telemetrySnippets.join(isEn ? '; ' : '；')}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="break-words">{turn.diagnosticsSummary}</div>
                    )}
                  </div>
                </details>
              )}

              {/* Collapsible Reasoning Block */}
              {turn.reasoning && turn.reasoning.trim().length > 0 && (
                <details
                  open={isReasoningExpanded}
                  onToggle={(e) => {
                    const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
                    setForcedReasoningOpenIds((prev) =>
                      prev[turn.id] === nextOpen
                        ? prev
                        : { ...prev, [turn.id]: nextOpen },
                    );
                  }}
                  className="rounded-lg border border-border/80 bg-surface px-2.5 py-1.5 text-xs"
                >
                  <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground select-none">
                    <Brain className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                    <span>{isEn ? 'Reasoning Process' : '深度思考过程'}</span>
                  </summary>
                  <div className="mt-1.5 border-t border-border/60 pt-1.5 whitespace-pre-wrap text-[11.5px] leading-relaxed text-muted-foreground">
                    {assistantMatch &&
                    assistantMatch.matchedIn.includes('reasoning') &&
                    inThreadSearchQuery.trim()
                      ? renderHighlightedText(turn.reasoning, inThreadSearchQuery)
                      : turn.reasoning}
                  </div>
                </details>
              )}

              {/* Streamed Answer Markdown + KaTeX (Dedicated AI Typography Domain) */}
              {turn.content ? (
                <div data-ai-answer-bubble={turn.id} className="sk-ai-prose select-text">
                  <AiMarkdown
                    content={turn.content}
                    className="sk-ai-prose text-[length:var(--sk-ai-font-size,14px)]"
                  />
                </div>
              ) : turn.streaming ? (
                <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse text-muted-foreground" strokeWidth={1.75} />
                  <span>
                    {isEn
                      ? 'Searching course notes and drafting answer...'
                      : 'AI 助教正在检索课程笔记并组织回答…'}
                  </span>
                </div>
              ) : null}

              {/* Actionable Semantic Error Card */}
              {(turn.errorInfo || turn.error) && (
                <div
                  data-testid="ai-error-card"
                  className="rounded-r-lg border border-border border-l-[3px] border-l-sem-core bg-surface-subtle/60 p-3 text-xs space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-sem-core"
                      strokeWidth={1.75}
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-semibold text-foreground">
                        {turn.errorInfo?.title ?? (isEn ? 'AI Request Failed' : 'AI 请求失败')}
                      </div>
                      <p className="text-[11.5px] leading-relaxed text-muted-foreground break-words">
                        {turn.errorInfo?.detail ?? turn.error}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-testid="ai-error-retry-btn"
                      onClick={() => void handleRegenerateAssistantTurn(idx)}
                      className="h-6 bg-surface text-[11px]"
                    >
                      <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                      {isEn ? 'Retry' : '重试'}
                    </Button>
                    {(turn.errorInfo?.suggestOpenSettings || !turn.errorInfo) && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid="ai-error-open-settings-btn"
                        onClick={() => setSettingsOpen(true)}
                        className="h-6 bg-surface text-[11px]"
                      >
                        <Settings className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Open API Settings' : '前往 API 配置'}
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Completed Reply Footer: Telemetry Pill + Per-Turn Actions */}
              {!turn.streaming && (turn.content || turn.error || turn.errorInfo) && (
                <div className="space-y-1.5 border-t border-border/60 pt-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    {/* Left: Telemetry Pill */}
                    <div className="flex min-w-0 items-center gap-1">
                      {(compactTelemetryText || turn.modelName) && (
                        <button
                          type="button"
                          data-testid="ai-turn-telemetry"
                          onClick={() =>
                            setOpenTelemetryId((prev) => (prev === turn.id ? null : turn.id))
                          }
                          title={
                            isEn
                              ? 'Inspect full latency and token telemetry for this turn'
                              : '点击查看本轮完整耗时与 Token 遥测'
                          }
                          className={cn(
                            'inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] tabular-nums transition-colors cursor-pointer',
                            isTelemetryOpen
                              ? 'border-border-strong bg-surface text-foreground'
                              : 'border-border/75 bg-surface/75 text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <Activity className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                          <span className="truncate">
                            {compactTelemetryText ?? turn.modelName}
                          </span>
                        </button>
                      )}
                    </div>

                    {/* Right: Quiet Linear Action Buttons */}
                    <div className="flex flex-wrap items-center justify-end gap-0.5">
                      <button
                        type="button"
                        data-testid="ai-regenerate-btn"
                        disabled={isStreaming}
                        onClick={() => void handleRegenerateAssistantTurn(idx)}
                        title={isEn ? 'Regenerate this reply' : '重新生成本轮回复'}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-surface hover:text-foreground disabled:opacity-40 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Regenerate' : '重新生成'}
                      </button>

                      <button
                        type="button"
                        data-testid="ai-switch-model-retry-btn"
                        disabled={isStreaming}
                        onClick={() =>
                          setSwitchModelTurnId((prev) => (prev === turn.id ? null : turn.id))
                        }
                        title={
                          isEn
                            ? 'Regenerate this reply with another model'
                            : '切换其他模型重新生成本轮回复'
                        }
                        className={cn(
                          'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors disabled:opacity-40 cursor-pointer',
                          isSwitchModelOpen
                            ? 'bg-surface text-foreground font-medium'
                            : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                        )}
                      >
                        <ArrowRightLeft className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Model' : '换模型'}
                      </button>

                      {turn.content && (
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
                              <Check className="h-3 w-3" strokeWidth={1.75} />
                              {t('common.copied')}
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" strokeWidth={1.75} />
                              {t('common.copy')}
                            </>
                          )}
                        </button>
                      )}

                      {turn.content && orderedCourseConcepts.length > 0 && (
                        <button
                          type="button"
                          data-testid="ai-annotate-concept-btn"
                          onClick={() =>
                            isInlineAnnotationOpen
                              ? setInlineAnnotationDraft(null)
                              : openInlineAnnotationForm(turn)
                          }
                          title={
                            isEn
                              ? 'Save this AI answer as a structured Q&A annotation on a concept card'
                              : '将本条 AI 解答以 PDF 式结构化问答批注写回知识点卡片（也支持直接划选上方回复片段）'
                          }
                          className={cn(
                            'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer',
                            isInlineAnnotationOpen
                              ? 'bg-surface text-foreground font-medium'
                              : annotatedMessageId === turn.id
                                ? 'text-sem-ok font-medium'
                                : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                          )}
                        >
                          {annotatedMessageId === turn.id ? (
                            <>
                              <Check className="h-3 w-3" strokeWidth={1.75} />
                              {isEn ? 'Annotated' : '已批注回笔记'}
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                              <span>{isEn ? 'Annotate' : '批注回笔记'}</span>
                            </>
                          )}
                        </button>
                      )}

                      {turn.content && (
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
                              ? 'bg-surface text-foreground font-medium'
                              : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                          )}
                        >
                          <Bookmark className="h-3 w-3" strokeWidth={1.75} />
                          {isEn ? 'Save Memory' : '存为记忆'}
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid="ai-delete-turn-btn"
                        disabled={isStreaming}
                        onClick={() => void handleDeleteTurn(turn.id)}
                        title={isEn ? 'Delete this reply' : '删除此条回复'}
                        aria-label={isEn ? 'Delete this reply' : '删除此条回复'}
                        className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/50 hover:text-sem-core disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>

                  {/* Inline Confirmation Pill & Jump-to-Card Link After Saving Annotation */}
                  {savedAnnFeedback && (
                    <div className="flex flex-wrap items-center pt-0.5">
                      <button
                        type="button"
                        data-testid="ai-annotation-saved-link"
                        onClick={() => handleJumpToSavedAnnotation(savedAnnFeedback)}
                        className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border-strong bg-surface px-2.5 py-0.5 text-[11px] font-medium text-foreground hover:border-primary/50 hover:bg-surface-subtle transition-colors cursor-pointer"
                      >
                        <BookmarkCheck
                          className="h-3 w-3 shrink-0 text-sem-ok"
                          strokeWidth={1.75}
                        />
                        <span className="truncate">
                          {isEn
                            ? `Annotated to "${savedAnnFeedback.conceptTitle}" · View`
                            : `已批注至「${savedAnnFeedback.conceptTitle}」 · 查看批注`}
                        </span>
                        <ArrowUpRight
                          className="h-3 w-3 shrink-0 text-muted-foreground"
                          strokeWidth={1.75}
                        />
                      </button>
                    </div>
                  )}

                  {/* Pinned Telemetry Detail Popover */}
                  {isTelemetryOpen && (
                    <div
                      data-testid="ai-turn-telemetry-popover"
                      className="rounded-lg border border-border bg-surface p-2.5 text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-1">
                        <span className="font-semibold text-foreground">
                          {isEn ? 'Turn Generation Telemetry' : '本轮生成遥测'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOpenTelemetryId(null)}
                          aria-label={isEn ? 'Close telemetry details' : '关闭遥测详情'}
                          className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px] text-muted-foreground tabular-nums">
                        <span className="col-span-2 truncate">
                          {isEn ? 'Model: ' : '模型：'}
                          <code className="font-mono text-foreground">
                            {turn.modelName || activeProfile.model}
                          </code>
                          {turn.providerLabel ? ` (${turn.providerLabel})` : ''}
                        </span>
                        {turn.telemetry?.ttftMs != null && (
                          <span>
                            {isEn
                              ? `TTFT: ${formatSec(turn.telemetry.ttftMs)}`
                              : `首字延迟：${formatSec(turn.telemetry.ttftMs)}`}
                          </span>
                        )}
                        {turn.telemetry?.totalMs != null && (
                          <span>
                            {isEn
                              ? `Total: ${formatSec(turn.telemetry.totalMs)}`
                              : `总耗时：${formatSec(turn.telemetry.totalMs)}`}
                          </span>
                        )}
                        {turn.telemetry?.thinkingMs != null && turn.telemetry.thinkingMs > 0 && (
                          <span>
                            {isEn
                              ? `Thinking: ${formatSec(turn.telemetry.thinkingMs)}`
                              : `思考耗时：${formatSec(turn.telemetry.thinkingMs)}`}
                          </span>
                        )}
                        {turn.telemetry?.tokensPerSec != null && (
                          <span>
                            {isEn
                              ? `Speed: ${turn.telemetry.tokensPerSec} tok/s`
                              : `吞吐：${turn.telemetry.tokensPerSec} tok/s`}
                          </span>
                        )}
                        {turn.telemetry?.streamingTps != null && (
                          <span>
                            {isEn
                              ? `Steady stream: ${turn.telemetry.streamingTps} tok/s`
                              : `稳态流式：${turn.telemetry.streamingTps} tok/s`}
                          </span>
                        )}
                        {turn.telemetry?.e2eTps != null && (
                          <span>
                            {isEn
                              ? `End-to-end: ${turn.telemetry.e2eTps} tok/s`
                              : `端到端：${turn.telemetry.e2eTps} tok/s`}
                          </span>
                        )}
                        {(() => {
                          const turnCache = computeTurnCacheHitRate(turn.telemetry);
                          return turnCache.hitPct !== null ? (
                            <span className="col-span-2 text-sem-ok">
                              {isEn
                                ? `Turn cache hit: ${formatContextUsedPercent(turnCache.hitPct)} (${formatCompactTokens(turnCache.cachedTokens)} / ${formatCompactTokens(turnCache.totalInputTokens)})`
                                : `本轮缓存命中：${formatContextUsedPercent(turnCache.hitPct)}（${formatCompactTokens(turnCache.cachedTokens)} / ${formatCompactTokens(turnCache.totalInputTokens)}）`}
                            </span>
                          ) : null;
                        })()}
                        {(turn.telemetry?.promptTokens !== undefined ||
                          turn.telemetry?.completionTokens !== undefined) ? (
                          <span className="col-span-2">
                            {isEn
                              ? `Token usage (${turn.telemetry?.usageSource === 'estimated' ? 'est.' : 'actual'}): in ${turn.telemetry?.promptTokens ?? '-'} / out ${turn.telemetry?.completionTokens ?? '-'}`
                              : `Token 用量（${turn.telemetry?.usageSource === 'estimated' ? '估算' : '实报'}）：输入 ${turn.telemetry?.promptTokens ?? '-'} / 输出 ${turn.telemetry?.completionTokens ?? '-'}`}
                          </span>
                        ) : turn.telemetry?.estimatedOutputTokens !== undefined ? (
                          <span className="col-span-2">
                            {isEn
                              ? `Est. output: ${turn.telemetry.estimatedOutputTokens} tokens (${turn.telemetry.outputChars ?? 0} chars)`
                              : `估算输出：${turn.telemetry.estimatedOutputTokens} tokens（${turn.telemetry.outputChars ?? 0} 字符）`}
                          </span>
                        ) : null}
                        {turn.telemetry?.usedKeyLabel && (
                          <span>
                            {isEn
                              ? `Key used: ${turn.telemetry.usedKeyLabel}`
                              : `使用密钥：${turn.telemetry.usedKeyLabel}`}
                          </span>
                        )}
                        {turn.telemetry?.usedFallback && (
                          <span className="text-sem-warn">
                            {isEn ? 'Fallback route triggered' : '已触发故障降级渠道'}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Switch-Model Regenerate Inline Picker */}
                  {isSwitchModelOpen && (
                    <div
                      data-testid="ai-switch-model-popover"
                      className="rounded-lg border border-border-strong bg-surface p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-foreground">
                          {isEn ? 'Choose a model to regenerate' : '选择模型重新生成本轮回复'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSwitchModelTurnId(null)}
                          aria-label={isEn ? 'Close model picker' : '关闭换模型列表'}
                          className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </div>
                      <div className="max-h-40 overflow-y-auto sk-scroll-pane space-y-1">
                        {config.profiles.map((p) => {
                          const modelIds = Array.from(
                            new Set([p.model, ...(p.models ?? []).map((m) => m.id)].filter(Boolean)),
                          );
                          return (
                            <div key={p.id} className="space-y-0.5">
                              <div className="px-1 text-[10px] font-medium text-muted-foreground">
                                {p.name} · {PROVIDER_LABEL[p.provider]}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {modelIds.map((mid) => (
                                  <button
                                    key={`${p.id}:${mid}`}
                                    type="button"
                                    onClick={() => {
                                      setSwitchModelTurnId(null);
                                      void handleRegenerateAssistantTurn(idx, {
                                        ...p,
                                        model: mid,
                                      });
                                    }}
                                    className="rounded border border-border bg-surface-subtle/50 px-2 py-0.5 font-mono text-[10.5px] text-foreground hover:border-border-strong hover:bg-surface-subtle cursor-pointer"
                                  >
                                    {mid}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Compact Inline PDF-Style Concept Annotation Form */}
              {isInlineAnnotationOpen && inlineAnnotationDraft && (
                <form
                  ref={annotationFormRef}
                  data-testid="ai-annotation-form"
                  onSubmit={(e) => void handleSubmitInlineAnnotation(e)}
                  className="mt-1.5 rounded-lg border border-border-strong bg-surface p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground">
                      <BookmarkPlus className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                      <span>
                        {isEn ? 'Save as Concept Q&A Annotation' : '存为知识点 PDF 式问答批注'}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setInlineAnnotationDraft(null)}
                      aria-label={isEn ? 'Cancel annotation' : '取消批注'}
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground">
                      {isEn ? 'Target Concept' : '挂载目标知识点'}
                    </label>
                    <select
                      aria-label={isEn ? 'Select target concept' : '选择目标知识点'}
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
                        <optgroup label={isEn ? 'Recommended Concepts' : '推荐关联知识点'}>
                          {recommendedAnnotationConceptIds.map((cid) => {
                            const rec = activeCourse.concepts[cid];
                            if (!rec) return null;
                            const modOrd = moduleOrderMap.get(rec.concept.moduleId);
                            return (
                              <option key={`rec-${cid}`} value={cid}>
                                {modOrd !== undefined ? `[M${modOrd}] ` : ''}
                                {isEn
                                  ? `${rec.concept.titleEn} (${rec.concept.titleZh})`
                                  : `${rec.concept.titleZh} (${rec.concept.titleEn})`}
                              </option>
                            );
                          })}
                        </optgroup>
                      )}
                      <optgroup label={isEn ? 'All Course Concepts' : '课程全部知识点'}>
                        {orderedCourseConcepts
                          .filter((item) => !recommendedSet.has(item.id))
                          .map((item) => (
                            <option key={`all-${item.id}`} value={item.id}>
                              {isEn
                                ? `[M${item.moduleOrder}] ${item.titleEn} (${item.titleZh})`
                                : `[M${item.moduleOrder}] ${item.titleZh} (${item.titleEn})`}
                            </option>
                          ))}
                      </optgroup>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground">
                      {isEn ? 'Quoted Note Excerpt (optional)' : '摘录原文（可选）'}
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
                      placeholder={
                        isEn
                          ? 'Highlighted sentence from notes (leave blank to omit)'
                          : '划选的笔记原文句子（留空则不显示摘录框）'
                      }
                      className="h-7 w-full rounded border border-border bg-surface-subtle/40 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground">
                      {isEn ? 'Original Question Q (optional)' : '原提问 Q（可选）'}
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
                      placeholder={
                        isEn ? 'Question asked to the AI tutor' : '本次向 AI 助教提出的问题'
                      }
                      className="h-7 w-full rounded border border-border bg-surface-subtle/40 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground">
                      {isEn
                        ? 'AI Answer Excerpt A (supports Markdown & $LaTeX$)'
                        : 'AI 解答摘录 A（保留 Markdown 与 $LaTeX$）'}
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
                      placeholder={
                        isEn
                          ? 'Keep the most important derivation, distinction, or takeaway...'
                          : '可精简保留最关键的推导、对比或结论…'
                      }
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
                      {t('common.cancel')}
                    </Button>
                    <Button
                      type="submit"
                      size="xs"
                      variant="outline"
                      data-testid="ai-annotation-submit-btn"
                      disabled={savingAnnotation || !inlineAnnotationDraft.answerExcerpt.trim()}
                      className="h-6 border-border-strong px-2.5 text-[11px]"
                    >
                      <Check className="h-3 w-3" strokeWidth={1.75} />
                      {isEn ? 'Save to Concept Card' : '确认写入知识卡'}
                    </Button>
                  </div>
                </form>
              )}

              {/* Compact Inline Save-to-Memory Mini-Form */}
              {isInlineMemoryOpen && inlineMemoryDraft && (
                <form
                  data-testid="ai-inline-save-memory-form"
                  onSubmit={(e) => void handleSubmitInlineMemory(e)}
                  className="mt-1.5 rounded-lg border border-border-strong bg-surface p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-semibold text-foreground">
                      {isEn ? 'Save as Personal Learning Memory' : '保存为个人学习记忆'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label={isEn ? 'Memory type' : '记忆类型'}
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
                            {getMemoryKindLabel(k)}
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
                          {isEn ? 'Global' : '跨课全局'}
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
                    placeholder={isEn ? 'Memory title (<= 48 chars)' : '记忆标题（≤ 48 字）'}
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
                    placeholder={
                      isEn ? 'Distill 1-2 key takeaways (<= 280 chars)' : '提炼 1–2 句要点（≤ 280 字）'
                    }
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
                            {getConceptDisplayTitle(cid)}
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
                            aria-label={isEn ? `Unlink ${cid}` : `移除关联 ${cid}`}
                            className="hover:text-sem-core cursor-pointer"
                          >
                            <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {!inlineMemoryDraft.isGlobal &&
                    inlineMemoryDraft.kind === 'misconception' &&
                    inlineMemoryDraft.conceptIds.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface-subtle/50 px-2 py-1.5">
                        <FilterCheckbox
                          size="xs"
                          tone="primary"
                          checked={inlineMemoryDraft.syncWeakness}
                          onChange={(checked) =>
                            setInlineMemoryDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    syncWeakness: checked,
                                    boostFsrs: checked ? prev.boostFsrs : false,
                                  }
                                : prev,
                            )
                          }
                          label={isEn ? 'Sync to Weaknesses' : '同步加入薄弱知识点本'}
                        />
                        <FilterCheckbox
                          size="xs"
                          tone="primary"
                          checked={inlineMemoryDraft.boostFsrs}
                          disabled={!inlineMemoryDraft.syncWeakness}
                          onChange={(checked) =>
                            setInlineMemoryDraft((prev) =>
                              prev ? { ...prev, boostFsrs: checked } : prev,
                            )
                          }
                          label={isEn ? 'Boost FSRS priority' : '提升关联 FSRS 复习权重'}
                        />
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
                      {isEn ? 'Pin permanently' : '置顶常驻'}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => setInlineMemoryDraft(null)}
                        className="h-6 px-2 text-[11px]"
                      >
                        {t('common.cancel')}
                      </Button>
                      <Button
                        type="submit"
                        size="xs"
                        variant="outline"
                        disabled={savingInlineMemory}
                        className="h-6 border-border-strong px-2.5 text-[11px]"
                      >
                        <Check className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Save Memory' : '保存记忆'}
                      </Button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          );
        })}
        </div>

        {/* Floating Long-Thread Quick-Jump Pill */}
        {showScrollJumpPill && qaOutline.length >= 2 && (
          <div
            data-testid="ai-scroll-jump-bar"
            className="pointer-events-none absolute inset-x-3 bottom-2.5 z-10 flex justify-center"
          >
            <div className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-border-strong bg-surface/95 px-2 py-1 text-[11px] shadow-md backdrop-blur-xs">
              <button
                type="button"
                onClick={() => {
                  setThreadPopoverOpen(false);
                  setModelSwitcherOpen(false);
                  setPinPopoverOpen(false);
                  setQaOutlineOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
              >
                <ListOrdered
                  className="h-3 w-3 shrink-0 text-muted-foreground"
                  strokeWidth={1.75}
                />
                <span>
                  {t('ai.qaOutline')} ({qaOutline.length})
                </span>
              </button>
              <span aria-hidden="true" className="h-3 w-px bg-border" />
              <button
                type="button"
                onClick={scrollToThreadBottom}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{isEn ? 'Latest' : '回到底部'}</span>
                <ArrowDown
                  className="h-3 w-3 shrink-0 text-muted-foreground"
                  strokeWidth={1.75}
                />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Integrated Resizable Multiline Composer with Unified Context/Quote Tray */}
      <div className="shrink-0 border-t border-border bg-surface p-2.5 space-y-2">
        {/* 75% Compaction Warning Banner */}
        {contextMonitorMetrics.budget.needsCompactionWarning &&
          persistedThreadMessages.length >= 2 &&
          dismissedCompactAtCount !== persistedThreadMessages.length &&
          !isStreaming && (
            <div
              data-testid="ai-compaction-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sem-warn/40 bg-sem-warn-soft/45 px-2.5 py-1.5 text-[11px]"
            >
              <div className="flex min-w-0 flex-1 items-center gap-1.5 text-foreground">
                <Minimize2 className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
                <span className="min-w-0 break-words">
                  {isEn ? (
                    <>
                      Context usage reached{' '}
                      <strong className="font-mono tabular-nums">
                        {formatContextUsedPercent(contextMonitorMetrics.budget.usedPct)}
                      </strong>
                      . Compact now to preserve goals and keep prefix caching stable.
                    </>
                  ) : (
                    <>
                      当前上下文已达{' '}
                      <strong className="font-mono tabular-nums">
                        {formatContextUsedPercent(contextMonitorMetrics.budget.usedPct)}
                      </strong>
                      ，建议结构化压缩以保留学习目标并稳定前缀缓存。
                    </>
                  )}
                </span>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="ai-banner-compact-llm-btn"
                  disabled={!profileReady || isCompacting !== null}
                  onClick={() => void handleRunCompaction('llm')}
                  className="h-6 bg-surface px-2 text-[10.5px]"
                >
                  {isCompacting === 'llm'
                    ? isEn
                      ? 'Compacting...'
                      : '压缩中…'
                    : isEn
                      ? 'AI Compact'
                      : 'AI 语义压缩'}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-testid="ai-banner-compact-local-btn"
                  disabled={isCompacting !== null}
                  onClick={() => void handleRunCompaction('local')}
                  className="h-6 px-2 text-[10.5px]"
                >
                  {isCompacting === 'local'
                    ? isEn
                      ? 'Building...'
                      : '生成中…'
                    : isEn
                      ? 'Local Compact (0 Tok)'
                      : '本地极速压缩 (0 Token)'}
                </Button>
                <button
                  type="button"
                  aria-label={isEn ? 'Dismiss compaction reminder' : '暂时忽略压缩提醒'}
                  onClick={() => setDismissedCompactAtCount(persistedThreadMessages.length)}
                  className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          )}

        {/* L1 Repeat-Ask Stall & Weakness Confirmation Strip */}
        {(isStallActiveForStrip ||
          (autoWeaknessApplied !== null && autoWeaknessApplied.key === stallKey)) && (
          <div
            data-testid="ai-stall-weakness-strip"
            className="rounded-lg border border-border-strong bg-surface-subtle/60 px-2.5 py-2 text-[11px] space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-start gap-1.5">
                <AlertTriangle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-warn"
                  strokeWidth={1.75}
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="leading-snug text-foreground">
                    {autoWeaknessApplied && autoWeaknessApplied.key === stallKey
                      ? isEn
                        ? `Auto-added "${autoWeaknessApplied.titleZh}" to Weaknesses and boosted FSRS review priority (${repeatAskStall.count} consecutive follow-ups).`
                        : `已自动将「${autoWeaknessApplied.titleZh}」加入薄弱知识点本并提升 FSRS 复习优先级（近期连续追问 ${repeatAskStall.count} 次）。`
                      : isEn
                        ? `Detected ${repeatAskStall.count} repeated follow-ups on "${stallConceptTitle}". Try switching teaching mode or logging it as a weakness.`
                        : repeatAskStall.message}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label={isEn ? 'Dismiss stall banner' : '关闭卡点提示条'}
                onClick={() => {
                  if (stallKey) setDismissedStallKey(stallKey);
                  setAutoWeaknessApplied(null);
                }}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="ai-stall-switch-mode-btn"
                onClick={() => {
                  handleSelectPromptMode(repeatAskStall.suggestedModeId);
                  showToast(
                    isEn
                      ? `Switched to "${
                          repeatAskStall.suggestedModeId === 'step_derivation'
                            ? 'Step Derivation'
                            : 'Feynman Intuition'
                        }" mode`
                      : `已切换为「${
                          repeatAskStall.suggestedModeId === 'step_derivation'
                            ? '严谨分步推导'
                            : '费曼直觉类比'
                        }」模式`,
                  );
                }}
                className="h-6 bg-surface px-2 text-[10.5px]"
              >
                <Sparkles className="h-3 w-3" strokeWidth={1.75} />
                {isEn
                  ? `Switch to "${
                      repeatAskStall.suggestedModeId === 'step_derivation'
                        ? 'Step Derivation'
                        : 'Feynman Intuition'
                    }"`
                  : `切换至「${
                      repeatAskStall.suggestedModeId === 'step_derivation'
                        ? '严谨分步推导'
                        : '费曼直觉类比'
                    }」`}
              </Button>

              {autoWeaknessApplied && autoWeaknessApplied.key === stallKey ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-testid="ai-stall-undo-auto-weakness-btn"
                  onClick={() => {
                    void resolveConceptWeakness(autoWeaknessApplied.conceptId);
                    if (stallKey) setDismissedStallKey(stallKey);
                    setAutoWeaknessApplied(null);
                    showToast(
                      isEn
                        ? `Removed weakness flag for "${autoWeaknessApplied.titleZh}"`
                        : `已撤销「${autoWeaknessApplied.titleZh}」的薄弱标记`,
                    );
                  }}
                  className="h-6 px-2 text-[10.5px]"
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Undo Flag' : '撤销标记'}
                </Button>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <FilterCheckbox
                    size="xs"
                    tone="primary"
                    data-testid="ai-stall-chk-weakness"
                    checked={stallAddToWeakness}
                    onChange={(checked) => {
                      setStallAddToWeakness(checked);
                      if (!checked) setStallBoostFsrs(false);
                    }}
                    label={isEn ? 'Add to Weaknesses' : '加入薄弱知识点本'}
                  />
                  <FilterCheckbox
                    size="xs"
                    tone="primary"
                    data-testid="ai-stall-chk-fsrs"
                    checked={stallBoostFsrs}
                    disabled={!stallAddToWeakness}
                    onChange={setStallBoostFsrs}
                    label={isEn ? 'Boost FSRS weight' : '提升 FSRS 复习权重'}
                  />
                  <FilterCheckbox
                    size="xs"
                    tone="neutral"
                    data-testid="ai-stall-chk-lower-mastery"
                    checked={stallLowerMasteryTo2}
                    disabled={!stallAddToWeakness}
                    onChange={setStallLowerMasteryTo2}
                    label={isEn ? 'Set mastery to Lv2 (Weak)' : '熟练度调至 2分 (较弱)'}
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="ai-stall-confirm-weakness-btn"
                    disabled={!stallAddToWeakness}
                    onClick={() => {
                      void markConceptWeakness(repeatAskStall.conceptId, {
                        source: 'ai_repeat_ask',
                        reason: isEn
                          ? `${repeatAskStall.count} consecutive AI follow-ups`
                          : `AI 对话连续追问 ${repeatAskStall.count} 次`,
                        boostFsrs: stallBoostFsrs,
                        boostLevel: 1,
                        lowerMasteryTo2: stallLowerMasteryTo2,
                      });
                      if (stallKey) setConfirmedStallKey(stallKey);
                      showToast(
                        isEn
                          ? `Added "${stallConceptTitle}" to Weaknesses`
                          : `已将「${stallConceptTitle}」加入薄弱知识点本`,
                      );
                    }}
                    className="h-6 bg-surface px-2 text-[10.5px]"
                  >
                    <Check className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Confirm' : '确认标记'}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="rounded-xl border border-border bg-background px-2 pb-2 pt-0 focus-within:border-primary transition-colors">
          {/* Draggable Horizontal Composer Height Handle */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label={
              isEn
                ? 'Drag to resize composer height (double-click to reset)'
                : '拖拽调整输入框高度（双击恢复默认）'
            }
            aria-valuenow={composerHeight}
            aria-valuemin={COMPOSER_MIN_HEIGHT}
            aria-valuemax={COMPOSER_MAX_HEIGHT}
            tabIndex={0}
            title={
              isEn
                ? 'Drag up/down to resize input · Double-click to reset'
                : '上下拖拽调整输入框高度 · 双击恢复默认'
            }
            data-testid="ai-composer-resize-handle"
            data-dragging={isResizingComposer ? 'true' : 'false'}
            onPointerDown={handleComposerResizePointerDown}
            onDoubleClick={handleComposerResizeReset}
            onKeyDown={handleComposerResizeKeyDown}
            className="group/resize -mx-2 mb-1.5 flex h-3.5 items-center justify-center rounded-t-xl cursor-ns-resize touch-none select-none hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-1 w-9 rounded-full transition-colors',
                isResizingComposer
                  ? 'bg-primary'
                  : 'bg-border-strong/75 group-hover/resize:bg-primary group-focus-visible/resize:bg-primary',
              )}
            />
          </div>

          {/* Unified Composer Quote & Focused Context Tray */}
          {(aiContextSeed || pendingQuotes.length > 0) && (
            <div
              data-testid="ai-composer-context-tray"
              className="mb-2 max-h-[11.5rem] overflow-y-auto sk-scroll-pane rounded-lg border border-border/80 bg-surface-subtle/45 p-2 space-y-2"
            >
              {/* Focused Note / Exam / Selection Seed Sub-Card */}
              {aiContextSeed && (
                <div
                  data-testid="ai-focused-context"
                  className="rounded-md border border-border/80 bg-surface p-2 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {aiContextSeed.selectedText ? (
                          <Badge variant="default" className="text-[10.5px]">
                            <Quote className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {t('ai.quoteSelection')}
                          </Badge>
                        ) : isWrongDrillSeed ? (
                          <Badge variant="core" className="text-[10.5px]">
                            <FileQuestion className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {t('ai.wrongDrill')} ({aiContextSeed.wrongItemIds?.length})
                          </Badge>
                        ) : isMultiConceptSeed ? (
                          <Badge variant="default" className="text-[10.5px]">
                            <Layers className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {t('ai.filteredTopic')} (
                            {isEn
                              ? `${aiContextSeed.conceptIds?.length}`
                              : `${aiContextSeed.conceptIds?.length} 项`}
                            )
                          </Badge>
                        ) : aiContextSeed.questionId ? (
                          <Badge variant="default" className="text-[10.5px]">
                            <FileQuestion className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {t('ai.focusedQuestion')}
                          </Badge>
                        ) : (
                          <Badge variant="default" className="text-[10.5px]">
                            <BookOpen className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {t('ai.focusedConcept')}
                          </Badge>
                        )}
                        <span className="truncate text-xs font-semibold text-foreground">
                          {aiContextSeed.sourceLabel ||
                            (seedConceptRec
                              ? pickText(
                                  {
                                    en: seedConceptRec.concept.titleEn,
                                    zh: seedConceptRec.concept.titleZh,
                                  },
                                  seedConceptRec.concept.titleZh,
                                )
                              : undefined) ||
                            aiContextSeed.questionId?.toUpperCase() ||
                            pickText(activeCourse.meta.title)}
                        </span>
                      </div>

                      {aiContextSeed.selectedText && (() => {
                        const isLongQuote =
                          aiContextSeed.selectedText.length > 96 ||
                          aiContextSeed.selectedText.includes('\n');
                        return (
                          <div className="space-y-1">
                            <p
                              onClick={
                                isLongQuote
                                  ? () => setSeedQuoteExpanded((prev) => !prev)
                                  : undefined
                              }
                              title={
                                isLongQuote
                                  ? seedQuoteExpanded
                                    ? isEn
                                      ? 'Click to collapse quote'
                                      : '点击收起引用全文'
                                    : isEn
                                      ? 'Click to expand full quote'
                                      : '点击展开引用全文'
                                  : undefined
                              }
                              className={cn(
                                'rounded border-l-2 border-border-strong bg-surface-subtle/55 px-2 py-1 text-[11.5px] leading-snug text-muted-foreground break-words',
                                !seedQuoteExpanded && 'line-clamp-2',
                                isLongQuote && 'cursor-pointer hover:bg-surface-subtle transition-colors',
                              )}
                            >
                              {isEn
                                ? `"${aiContextSeed.selectedText}"`
                                : `“${aiContextSeed.selectedText}”`}
                            </p>
                            {isLongQuote && (
                              <button
                                type="button"
                                data-testid="ai-seed-quote-toggle"
                                onClick={() => setSeedQuoteExpanded((prev) => !prev)}
                                className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                              >
                                {seedQuoteExpanded ? (
                                  <>
                                    <ChevronUp className="h-3 w-3" strokeWidth={1.75} />
                                    <span>{isEn ? 'Collapse excerpt' : '收起摘录'}</span>
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
                                    <span>{isEn ? 'Expand excerpt' : '展开全文'}</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })()}

                      {isMultiConceptSeed && aiContextSeed.conceptIds && (
                        <div className="flex flex-wrap items-center gap-1">
                          {aiContextSeed.conceptIds.slice(0, 4).map((cid) => (
                            <span
                              key={cid}
                              className="rounded border border-border bg-surface-subtle/60 px-1.5 py-0.5 text-[10px] text-foreground/85 truncate max-w-[9rem]"
                            >
                              {getConceptDisplayTitle(cid)}
                            </span>
                          ))}
                          {aiContextSeed.conceptIds.length > 4 && (
                            <span className="text-[10px] text-muted-foreground">
                              {isEn
                                ? `+${aiContextSeed.conceptIds.length - 4}`
                                : `+${aiContextSeed.conceptIds.length - 4} 项`}
                            </span>
                          )}
                        </div>
                      )}

                      {isWrongDrillSeed && aiContextSeed.wrongItemIds && (
                        <div className="flex flex-wrap items-center gap-1">
                          {aiContextSeed.wrongItemIds.slice(0, 5).map((wid) => {
                            const shortLabel =
                              wid.split(':').slice(-1)[0]?.toUpperCase() || wid;
                            return (
                              <span
                                key={wid}
                                className="rounded border border-sem-core/25 bg-surface-subtle/50 px-1.5 py-0.5 font-mono text-[10px] text-sem-core"
                              >
                                {shortLabel}
                              </span>
                            );
                          })}
                          {aiContextSeed.wrongItemIds.length > 5 && (
                            <span className="text-[10px] text-muted-foreground">
                              {isEn
                                ? `+${aiContextSeed.wrongItemIds.length - 5}`
                                : `+${aiContextSeed.wrongItemIds.length - 5} 道`}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={clearAiContextSeed}
                      title={isEn ? 'Clear focused context' : '清除当前锁定语境'}
                      aria-label={isEn ? 'Clear focused context' : '清除当前锁定语境'}
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>

                  {hasCrossConceptConflict && aiContextSeed.conceptId && (
                    <div
                      data-testid="ai-cross-concept-conflict-bar"
                      className="rounded-md border border-sem-warn/35 bg-sem-warn-soft/35 px-2 py-1.5 space-y-1.5"
                    >
                      <div className="text-[10.5px] leading-snug text-foreground/90">
                        {isEn ? (
                          <>
                            This chat already has history. Pin{' '}
                            <span className="font-semibold">
                              &quot;{getConceptDisplayTitle(aiContextSeed.conceptId)}&quot;
                            </span>{' '}
                            into this thread, or start a clean chat:
                          </>
                        ) : (
                          <>
                            当前会话已有对话记录，可选择将「
                            <span className="font-semibold">
                              {getConceptDisplayTitle(aiContextSeed.conceptId)}
                            </span>
                            」跨章串联进本对话，或新开独立会话避免串台：
                          </>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="ai-seed-pin-current-btn"
                          disabled={isStreaming}
                          onClick={() =>
                            void handlePinConceptToActiveThread(aiContextSeed.conceptId!)
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:bg-surface-subtle transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <Link2
                            className="h-3 w-3 shrink-0 text-muted-foreground"
                            strokeWidth={1.75}
                          />
                          <span>
                            {isEn ? 'Pin to Current Chat' : '加入当前对话跨章串联'}
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid="ai-seed-new-thread-btn"
                          disabled={isStreaming}
                          onClick={() => {
                            const cid = aiContextSeed.conceptId!;
                            const title = getConceptDisplayTitle(cid);
                            void handleNewThread({
                              title,
                              anchorConceptId: cid,
                              pinnedConceptIds: [cid],
                            }).then(() =>
                              showToast(
                                isEn
                                  ? `Started a fresh chat for "${title}"`
                                  : `已为「${title}」开启独立会话`,
                              ),
                            );
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:bg-surface-subtle transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <Plus
                            className="h-3 w-3 shrink-0 text-muted-foreground"
                            strokeWidth={1.75}
                          />
                          <span>{isEn ? 'Start New Chat' : '新开独立会话'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1">
                    {activeQuickChips.map((chip) => (
                      <button
                        key={chip.key}
                        type="button"
                        disabled={isStreaming}
                        onClick={() => {
                          setActivePromptModeId(chip.promptModeId);
                          void sendQuestion(isEn ? chip.promptEn : chip.promptZh, {
                            overrideModeId: chip.promptModeId,
                          });
                        }}
                        className="rounded-full border border-border bg-surface-subtle/55 px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:bg-surface-subtle transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {chip.labelKey ? t(chip.labelKey) : isEn ? chip.labelEn : chip.labelZh}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Pending Multi-Quote Sub-Section Inside Unified Tray */}
              {pendingQuotes.length > 0 && (
                <div
                  data-testid="ai-pending-quotes"
                  className={cn(
                    'space-y-1.5',
                    aiContextSeed && 'border-t border-border/60 pt-1.5',
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
                      <Quote
                        className="h-3 w-3 shrink-0 text-muted-foreground"
                        strokeWidth={1.75}
                      />
                      <span>
                        {isEn
                          ? `${pendingQuotes.length} quoted AI ${pendingQuotes.length === 1 ? 'excerpt' : 'excerpts'} queued`
                          : `已引用 ${pendingQuotes.length} 段 AI 答复（随下一次提问发送）`}
                      </span>
                    </span>
                    <button
                      type="button"
                      data-testid="ai-clear-pending-quotes-btn"
                      onClick={() => setPendingQuotes([])}
                      className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
                    >
                      {t('ai.clearAllQuotes')}
                    </button>
                  </div>
                  <div className="space-y-1">
                    {pendingQuotes.map((q) => (
                      <div
                        key={q.id}
                        data-testid="ai-pending-quote-item"
                        className="flex items-start gap-1.5 rounded-md border border-border/80 bg-surface px-2 py-1 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => locateMessageById(q.sourceMessageId)}
                          title={
                            q.turnIndex
                              ? isEn
                                ? `Jump to original AI reply Q${q.turnIndex}`
                                : `点击定位到 Q${q.turnIndex} 的原 AI 答复`
                              : isEn
                                ? 'Jump to original AI reply'
                                : '点击定位到原 AI 答复'
                          }
                          className="min-w-0 flex-1 flex items-start gap-1.5 text-left hover:text-foreground transition-colors cursor-pointer"
                        >
                          {q.turnIndex && (
                            <span className="mt-0.5 shrink-0 rounded border border-border bg-surface-subtle px-1 font-mono text-[9.5px] font-medium text-muted-foreground">
                              Q{q.turnIndex}
                            </span>
                          )}
                          <span className="line-clamp-2 break-words leading-snug text-foreground/90">
                            {q.excerpt}
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid="ai-remove-pending-quote-btn"
                          onClick={() =>
                            setPendingQuotes((prev) =>
                              prev.filter((item) => item.id !== q.id),
                            )
                          }
                          aria-label={t('ai.removeQuote')}
                          title={t('ai.removeQuote')}
                          className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                        >
                          <X className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <textarea
            ref={composerRef}
            data-testid="ai-composer-input"
            style={{ height: `${composerHeight}px` }}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleComposerKeyDown}
            placeholder={
              !profileReady
                ? isEn
                  ? 'Click "API settings" above to add an API key or connect Ollama...'
                  : '请先点击上方「API 配置」填入密钥或本地 Ollama…'
                : pendingQuotes.length > 0
                  ? isEn
                    ? `Ask a follow-up on the ${pendingQuotes.length} quoted excerpts above (Enter to send, Shift+Enter for newline)...`
                    : `基于上方引用的 ${pendingQuotes.length} 段内容继续追问（Enter 发送，Shift+Enter 换行）...`
                  : isEn
                    ? `Ask in "${getModeLabel(activePromptMode)}" mode (Enter to send, Shift+Enter for newline)...`
                    : `以「${getModeLabel(activePromptMode)}」模式提问（Enter 发送，Shift+Enter 换行）…`
            }
            className="sk-ai-input w-full resize-none overflow-y-auto sk-scroll-pane bg-transparent px-1 py-0.5 leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
          />

          {/* Compact Integrated Composer Footer */}
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              {/* Prompt Mode Selector */}
              <select
                aria-label={isEn ? 'Select teaching mode' : '选择教学模式'}
                data-testid="ai-prompt-mode-select"
                value={activePromptMode.id}
                onChange={(e) => handleSelectPromptMode(e.target.value)}
                title={getModeDescription(activePromptMode)}
                className="h-7 max-w-[8.5rem] rounded-md border border-border bg-surface px-1.5 text-[11px] font-medium text-foreground focus:border-primary focus:outline-none cursor-pointer"
              >
                <optgroup label={isEn ? 'Built-in Teaching Modes' : '内置教学模式'}>
                  {BUILT_IN_PROMPT_MODES.map((m) => (
                    <option key={m.id} value={m.id}>
                      {getModeLabel(m)}
                    </option>
                  ))}
                </optgroup>
                {workspace.promptPresets.length > 0 && (
                  <optgroup label={isEn ? 'My Custom Presets' : '我的自定义预设'}>
                    {workspace.promptPresets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {isEn ? `[Custom] ${p.label}` : `[自定义] ${p.label}`}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>

              <button
                type="button"
                data-testid="ai-open-prompt-manager"
                onClick={() => setPromptManagerOpen(true)}
                title={
                  isEn
                    ? 'Manage teaching modes & custom prompt presets'
                    : '管理教学模式与自定义预设'
                }
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-1.5 text-[11px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                <span>{t('ai.presets')}</span>
              </button>

              {activePromptMode.starterPrompt && !input.trim() && (
                <button
                  type="button"
                  data-testid="ai-fill-template-btn"
                  onClick={handleFillPresetTemplate}
                  title={
                    isEn ? 'Fill default starter prompt for this mode' : '填入当前模式默认提问模板'
                  }
                  className="inline-flex h-7 items-center gap-0.5 rounded-md border border-border bg-surface px-1.5 text-[10.5px] text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
                >
                  {t('ai.template')}
                </button>
              )}

              {/* Clear Context Divider Action */}
              <button
                type="button"
                data-testid="ai-clear-context-btn"
                disabled={!canInsertDivider}
                onClick={() => void handleInsertContextDivider()}
                title={
                  isEn
                    ? 'Insert a context divider (messages above remain readable but are omitted from future turns)'
                    : '插入清除上下文分割线（保留历史查阅，后续提问不携带上方上下文）'
                }
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-1.5 text-[11px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap"
              >
                <Eraser className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>{t('ai.clearContext')}</span>
              </button>

              {/* Explicit User-Triggered Memory Distillation */}
              <button
                type="button"
                data-testid="ai-distill-memory-btn"
                disabled={!canDistill}
                onClick={() => void handleDistillMemory()}
                title={
                  canDistill
                    ? isEn
                      ? 'Distill candidate learning memories from this conversation (review before saving)'
                      : '从当前对话提炼候选学习记忆（需你审核勾选后保存）'
                    : isEn
                      ? 'Requires at least 1 completed turn (>=2 messages) to distill memories'
                      : '至少进行 1 轮完整对话（≥2 条消息）后可提炼记忆'
                }
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface px-1.5 text-[11px] font-medium text-foreground hover:bg-surface-subtle transition-colors disabled:opacity-45 disabled:pointer-events-none cursor-pointer whitespace-nowrap"
              >
                {isDistilling ? (
                  <>
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin text-muted-foreground" strokeWidth={1.75} />
                    <span>{isEn ? 'Distilling...' : '提炼中…'}</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    <span>{t('ai.distillMemory')}</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {/* Context Window Ring Meter Pill & Monitor Trigger */}
              <div ref={contextPopover.anchorRef} className="relative inline-flex items-center">
                {(() => {
                  const pct = contextMonitorMetrics.budget.usedPct;
                  const level = contextMonitorMetrics.budget.level;
                  const r = 7.5;
                  const circumference = 2 * Math.PI * r;
                  const dashOffset =
                    pct !== null
                      ? circumference * (1 - Math.min(100, Math.max(0, pct)) / 100)
                      : circumference;
                  const strokeClass =
                    level === 'critical' || level === 'overflow'
                      ? 'text-sem-core'
                      : level === 'warn'
                        ? 'text-sem-warn'
                        : pct !== null
                          ? 'text-primary'
                          : 'text-muted-foreground/40';
                  return (
                    <button
                      type="button"
                      data-testid="ai-context-meter-btn"
                      aria-expanded={contextPopoverOpen}
                      aria-label={t('ai.contextMonitor')}
                      title={
                        pct !== null
                          ? isEn
                            ? `Context used ${formatContextUsedPercent(pct)} (${
                                contextMonitorMetrics.usageSource === 'actual' ? 'actual' : 'est.'
                              } · ${formatCompactTokens(contextMonitorMetrics.usedTokens)} / ${formatCompactTokens(
                                contextMonitorMetrics.effectiveBudgetTokens,
                              )})`
                            : `上下文已用 ${formatContextUsedPercent(pct)}（${
                                contextMonitorMetrics.usageSource === 'actual' ? '实报' : '估算'
                              } · ${formatCompactTokens(contextMonitorMetrics.usedTokens)} / ${formatCompactTokens(
                                contextMonitorMetrics.effectiveBudgetTokens,
                              )}）`
                          : isEn
                            ? 'Inspect context window breakdown and compaction tools'
                            : '点击查看上下文窗口构成与压缩工具'
                      }
                      onClick={() => {
                        contextPopover.reposition();
                        setContextPopoverOpen((v) => !v);
                      }}
                      className={cn(
                        'inline-flex h-7 items-center gap-1 rounded-full border px-2 text-[11px] font-medium tabular-nums transition-colors cursor-pointer whitespace-nowrap',
                        contextPopoverOpen
                          ? 'border-border-strong bg-surface-subtle text-foreground'
                          : 'border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                      )}
                    >
                      <svg
                        width="20"
                        height="20"
                        viewBox="0 0 20 20"
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 -rotate-90"
                      >
                        <circle
                          cx="10"
                          cy="10"
                          r={r}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          className="text-border"
                        />
                        <circle
                          cx="10"
                          cy="10"
                          r={r}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeDasharray={circumference}
                          strokeDashoffset={dashOffset}
                          className={strokeClass}
                        />
                      </svg>
                      <span className="font-mono text-[10.5px]">
                        {formatContextUsedPercent(pct)}
                      </span>
                    </button>
                  );
                })()}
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
                  <Square className="h-3 w-3 fill-current" strokeWidth={1.75} />
                  {t('ai.stop')}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="xs"
                  variant={showOnboardingPrimary ? 'outline' : 'default'}
                  data-testid="ai-send-btn"
                  disabled={!input.trim()}
                  onClick={() => void sendQuestion(input)}
                  className="h-7 shrink-0 px-3 text-xs"
                >
                  <Send className="h-3 w-3" strokeWidth={1.75} />
                  {t('ai.send')}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ACV-Inspired Context Window Monitor Popover */}
      {contextPopoverOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={contextPopover.popoverRef}
            {...contextPopover.popoverProps}
            data-testid="ai-context-monitor-popover"
            className="no-print fixed z-[55] rounded-xl border border-border-strong bg-surface p-3 text-left text-foreground shadow-xl dark:shadow-[0_14px_34px_rgba(18,22,30,0.48)] dark:ring-1 dark:ring-[#ECEFF4]/8 space-y-3"
          >
            {/* 1. Top Summary */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="text-xs font-semibold text-foreground">
                    {isEn ? 'Context Window Monitor' : '上下文窗口监控'}
                  </span>
                  <span className="rounded border border-border bg-surface-subtle px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground">
                    {contextMonitorMetrics.hasActiveContextData
                      ? contextMonitorMetrics.usageSource === 'actual'
                        ? isEn
                          ? 'Actual'
                          : '实报'
                        : isEn
                          ? 'Est.'
                          : '估算'
                      : isEn
                        ? 'Pending'
                        : '待统计'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="rounded border border-border bg-surface-subtle px-1.5 py-0.2 font-mono text-[10px] text-muted-foreground">
                    {isEn && contextMonitorMetrics.modelLimitInfo.label === '默认 128K'
                      ? 'Default 128K'
                      : contextMonitorMetrics.modelLimitInfo.label}
                  </span>
                  <button
                    type="button"
                    aria-label={isEn ? 'Close context monitor' : '关闭上下文监控'}
                    onClick={() => setContextPopoverOpen(false)}
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-2 tabular-nums">
                <div className="font-mono text-sm font-semibold text-foreground">
                  {contextMonitorMetrics.hasActiveContextData
                    ? `${formatCompactTokens(contextMonitorMetrics.usedTokens)} / ${formatCompactTokens(
                        contextMonitorMetrics.effectiveBudgetTokens,
                      )}`
                    : `— / ${formatCompactTokens(contextMonitorMetrics.effectiveBudgetTokens)}`}
                  <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                    ({formatContextUsedPercent(contextMonitorMetrics.budget.usedPct)} ·{' '}
                    {isEn ? 'Active budget' : '当前预算'})
                  </span>
                </div>
                <span className="font-mono text-[10.5px] text-muted-foreground">
                  {isEn ? 'Model cap ' : '模型上限 '}
                  {formatCompactTokens(contextMonitorMetrics.modelLimitInfo.limitTokens)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[10.5px] tabular-nums">
                <div className="rounded-md border border-border bg-surface-subtle/45 px-2 py-1">
                  <div className="text-muted-foreground">
                    {isEn ? 'To 75% compact line' : '距 75% 压缩线'}
                  </div>
                  <div className="font-mono font-semibold text-foreground">
                    {contextMonitorMetrics.hasActiveContextData
                      ? isEn
                        ? `${formatCompactTokens(contextMonitorMetrics.budget.distToCompactTokens)} left`
                        : `距压缩线余 ${formatCompactTokens(
                            contextMonitorMetrics.budget.distToCompactTokens,
                          )}`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-surface-subtle/45 px-2 py-1">
                  <div className="text-muted-foreground">
                    {isEn ? 'Model window remaining' : '模型总窗口余量'}
                  </div>
                  <div className="font-mono font-semibold text-foreground">
                    {isEn
                      ? `${formatCompactTokens(contextMonitorMetrics.modelWindowRemaining)} left`
                      : `模型总窗口余 ${formatCompactTokens(contextMonitorMetrics.modelWindowRemaining)}`}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Stacked Horizontal Bucket Bar */}
            <div className="space-y-1.5">
              <div className="relative h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                <div className="flex h-full w-full">
                  {contextMonitorMetrics.budget.buckets.map((bucket) => {
                    const widthPct =
                      bucket.sharePct !== null ? Math.min(100, Math.max(0, bucket.sharePct)) : 0;
                    if (widthPct <= 0) return null;
                    return (
                      <div
                        key={bucket.key}
                        style={{ width: `${widthPct}%` }}
                        title={`${bucket.label}: ${formatCompactTokens(bucket.tokens)} (${formatContextUsedPercent(bucket.sharePct)})`}
                        className={cn(
                          'h-full transition-all',
                          CONTEXT_BUCKET_TONE_CLASS[bucket.key] ?? 'bg-primary',
                        )}
                      />
                    );
                  })}
                </div>
                <span
                  aria-hidden="true"
                  title={isEn ? '75% compaction threshold' : '75% 压缩建议线'}
                  style={{ left: '75%' }}
                  className="pointer-events-none absolute inset-y-0 w-px bg-foreground/60"
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] text-muted-foreground tabular-nums">
                {contextMonitorMetrics.budget.buckets.map((bucket) => (
                  <span key={bucket.key} className="inline-flex items-center gap-1">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-1.5 w-1.5 rounded-full',
                        CONTEXT_BUCKET_TONE_CLASS[bucket.key] ?? 'bg-primary',
                      )}
                    />
                    <span>{bucket.label}</span>
                    <span className="font-mono">
                      {contextMonitorMetrics.hasActiveContextData
                        ? formatCompactTokens(bucket.tokens)
                        : '—'}
                    </span>
                  </span>
                ))}
              </div>
            </div>

            {/* 3. Cache & Speed Telemetry Row */}
            <div className="rounded-lg border border-border bg-surface-subtle/40 px-2.5 py-2 space-y-1 text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  <Zap className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                  {(() => {
                    if (!isEn) {
                      return dualCacheMetrics.summaryText || '缓存命中 —';
                    }
                    const turnHit = dualCacheMetrics.turn.hitPct;
                    const sessionHit = dualCacheMetrics.session.hitPct;
                    if (turnHit !== null && sessionHit !== null) {
                      const tStr = formatContextUsedPercent(turnHit);
                      const sStr = formatContextUsedPercent(sessionHit);
                      return tStr !== sStr || dualCacheMetrics.session.evaluatedTurns > 1
                        ? `Turn cache ${tStr} · Session ${sStr}`
                        : `Cache hit ${tStr}`;
                    }
                    if (sessionHit !== null) {
                      return `Session cache ${formatContextUsedPercent(sessionHit)}`;
                    }
                    if (turnHit !== null) {
                      return `Turn cache ${formatContextUsedPercent(turnHit)}`;
                    }
                    return 'Cache hit —';
                  })()}
                </span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-1.5 py-0.2 text-[10px]',
                    dualCacheMetrics.warmth.isWarm
                      ? 'bg-sem-ok-soft/60 text-sem-ok font-medium'
                      : 'bg-surface text-muted-foreground',
                  )}
                >
                  <Flame className="h-2.5 w-2.5" strokeWidth={1.75} />
                  {dualCacheMetrics.warmth.isWarm
                    ? isEn
                      ? `Warm cache · ${formatWarmthCountdown(dualCacheMetrics.warmth.remainingSec, locale)} left`
                      : `前缀缓存热态 剩余 ${formatWarmthCountdown(dualCacheMetrics.warmth.remainingSec, locale)}`
                    : isEn
                      ? 'Cold'
                      : '冷态'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground font-mono text-[10px]">
                <span>
                  TTFT:{' '}
                  {latestAssistantTelemetry?.ttftMs != null
                    ? formatSec(latestAssistantTelemetry.ttftMs)
                    : '—'}
                </span>
                <span>
                  {isEn ? 'Stream: ' : '稳态: '}
                  {latestAssistantTelemetry?.streamingTps != null
                    ? `${latestAssistantTelemetry.streamingTps} tok/s`
                    : latestAssistantTelemetry?.tokensPerSec != null
                      ? `${latestAssistantTelemetry.tokensPerSec} tok/s`
                      : '—'}
                </span>
                <span>
                  {isEn ? 'E2E: ' : '端到端: '}
                  {latestAssistantTelemetry?.e2eTps != null
                    ? `${latestAssistantTelemetry.e2eTps} tok/s`
                    : '—'}
                </span>
              </div>
            </div>

            {/* 4. Collapsible Audit Details */}
            <details className="rounded-lg border border-border bg-surface-subtle/25 px-2.5 py-1.5 text-[10.5px]">
              <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground select-none">
                {isEn ? 'Context Breakdown & Audit Details' : '上下文构成与审计明细'}
              </summary>
              <div className="mt-2 space-y-1.5 border-t border-border/60 pt-2 tabular-nums">
                <div className="space-y-1">
                  {contextMonitorMetrics.budget.buckets.map((bucket) => (
                    <div
                      key={bucket.key}
                      className="flex items-center justify-between gap-2 text-muted-foreground"
                    >
                      <span>{bucket.label}</span>
                      <span className="font-mono text-foreground">
                        {formatCompactTokens(bucket.tokens)} ({formatContextUsedPercent(bucket.sharePct)})
                      </span>
                    </div>
                  ))}
                </div>
                <div className="border-t border-border/60 pt-1.5 space-y-0.5 text-muted-foreground">
                  <div className="flex items-center justify-between">
                    <span>
                      {isEn ? 'Kept turns / turns since boundary' : '窗口保留轮次 / 边界后总轮次'}
                    </span>
                    <span className="font-mono text-foreground">
                      {activeHistoryWindow.historyTurnsKept} /{' '}
                      {activeHistoryWindow.historyTurnsTotalSinceBoundary}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>{isEn ? 'Earlier turns slid out' : '已滑出窗口早期轮次'}</span>
                    <span className="font-mono text-foreground">
                      {isEn
                        ? `${activeHistoryWindow.droppedTurnCount} turns`
                        : `${activeHistoryWindow.droppedTurnCount} 轮`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>{isEn ? 'History char budget' : '当前深度历史字符预算'}</span>
                    <span className="font-mono text-foreground">
                      {activeHistoryWindow.usedChars} / {HISTORY_CHAR_BUDGETS[config.contextDepth]}
                      {isEn ? ' chars' : ' 字'}
                    </span>
                  </div>
                  {activeCompactionAnchorMsg?.compaction && (
                    <div className="flex items-center justify-between">
                      <span>{isEn ? 'Active compaction anchor' : '活跃压缩锚点'}</span>
                      <span className="font-mono text-foreground">
                        {activeCompactionAnchorMsg.compaction.mode === 'llm_summary'
                          ? isEn
                            ? 'AI'
                            : 'AI 语义'
                          : isEn
                            ? 'Local'
                            : '本地降级'}{' '}
                        ·{' '}
                        {isEn
                          ? `${activeCompactionAnchorMsg.compaction.compactedTurnCount} turns · ${activeCompactionAnchorMsg.compaction.conceptPointers.length} ptrs`
                          : `${activeCompactionAnchorMsg.compaction.compactedTurnCount} 轮 · ${activeCompactionAnchorMsg.compaction.conceptPointers.length} 指针`}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </details>

            {/* 5. Popover Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-border/70 pt-2">
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="ai-popover-compact-llm-btn"
                  disabled={
                    !profileReady ||
                    isStreaming ||
                    isCompacting !== null ||
                    activeHistoryWindow.historyTurnsTotalSinceBoundary < 1
                  }
                  onClick={() => void handleRunCompaction('llm')}
                  className="h-7 px-2 text-[11px]"
                >
                  {isCompacting === 'llm'
                    ? isEn
                      ? 'Compacting...'
                      : '压缩中…'
                    : isEn
                      ? 'AI Compact'
                      : 'AI 语义压缩'}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-testid="ai-popover-compact-local-btn"
                  disabled={
                    isStreaming ||
                    isCompacting !== null ||
                    activeHistoryWindow.historyTurnsTotalSinceBoundary < 1
                  }
                  onClick={() => void handleRunCompaction('local')}
                  className="h-7 px-2 text-[11px]"
                >
                  {isCompacting === 'local'
                    ? isEn
                      ? 'Building...'
                      : '生成中…'
                    : isEn
                      ? 'Local Compact (0 Tok)'
                      : '本地极速压缩 (0 Token)'}
                </Button>
              </div>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                data-testid="ai-popover-clear-context-btn"
                disabled={!canInsertDivider}
                onClick={() => void handleInsertContextDivider()}
                className="h-7 px-2 text-[11px] text-muted-foreground"
              >
                {t('ai.clearContext')}
              </Button>
            </div>
          </div>,
          document.body,
        )}

      {/* Portal-Rendered Dual-Action Selection Floating Bar for Highlighted Text Inside AI Answer Bubbles */}
      {answerSelection &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={answerSelPopoverRef}
            data-testid="ai-selection-popover"
            style={{ left: answerSelection.left, top: answerSelection.top }}
            onMouseDown={(e) => {
              e.preventDefault();
            }}
            className="no-print fixed z-[60] inline-flex items-center rounded-full border border-border-strong bg-foreground p-0.5 text-background shadow-xl"
          >
            <button
              type="button"
              data-testid="ai-selection-quote-btn"
              onClick={handleQuoteFromSelection}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-background hover:bg-background/15 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Quote className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>{isEn ? 'Quote Follow-up' : '引用追问'}</span>
            </button>
            <span aria-hidden="true" className="h-3.5 w-px bg-background/25" />
            <button
              type="button"
              data-testid="ai-selection-annotate-btn"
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
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-background hover:bg-background/15 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Highlighter className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>{isEn ? 'Save Annotation' : '存为批注'}</span>
            </button>
          </div>,
          document.body,
        )}

      {/* BYOK Settings Modal */}
      <AiSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        config={config}
        onSave={handleSaveConfig}
      />

      {/* Personal Memory Bank Drawer */}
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
        onMarkConceptWeakness={markConceptWeakness}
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
