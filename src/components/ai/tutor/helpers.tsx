import React from 'react';
import {
  Brain,
  Eye,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type {
  AiContextDepth,
  AiModelCapability,
  AiProfile,
} from '@/engine/ai-config';
import type { AiStreamTelemetry } from '@/engine/ai-client';
import type { AiPromptMode } from '@/engine/ai-prompts';
import type {
  AiMemoryKind,
  AiMemoryRecord,
  AiMessageRecord,
  AiMessageTelemetry,
  AiSearchTurnMeta,
  AiSourceCitationRef,
  AiThreadRecord,
  AiWebCitationRef,
  AiWebMediaItem,
} from '@/engine/db';
import {
  stripTaskProtocols,
  type IncrementalProtocolIsolator,
} from '@/engine/ai-task-protocol';
import type { VisualIntentDecision } from '@/engine/ai-capabilities';
import type { AiRagResult, CitedConcept } from '@/engine/ai-rag';
import {
  splitHighlightSegments,
  type AiThreadSearchMatchField,
} from '@/lib/ai-thread-nav';
import {
  computeTurnCacheHitRate,
  formatContextUsedPercent,
} from '@/lib/context-metrics';
import type { UiLocale } from '@/lib/i18n';

export const COMPOSER_HEIGHT_STORAGE_KEY = 'scholarkit:ai-composer-height:v1';
export const COMPOSER_MIN_HEIGHT = 84;
export const COMPOSER_MAX_HEIGHT = 360;
export const COMPOSER_DEFAULT_HEIGHT = 104;

export function clampComposerHeight(height: number): number {
  if (!Number.isFinite(height)) return COMPOSER_DEFAULT_HEIGHT;
  return Math.min(COMPOSER_MAX_HEIGHT, Math.max(COMPOSER_MIN_HEIGHT, Math.round(height)));
}

export function loadComposerHeight(): number {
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

export function saveComposerHeight(height: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(COMPOSER_HEIGHT_STORAGE_KEY, String(clampComposerHeight(height)));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export const BUILT_IN_MODE_EN: Record<string, { label: string; description: string }> = {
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
  code_architect: {
    label: 'Code Architect',
    description: 'Breaks down module boundaries, data flow, design tradeoffs, and regression risks.',
  },
  project_retro: {
    label: 'Project Retro',
    description: 'Organizes root-cause chains, ADR tradeoffs, and concrete recurrence guardrails.',
  },
};

export const MEMORY_KIND_LABELS_EN: Record<AiMemoryKind, string> = {
  preference: 'Learning Preference',
  misconception: 'Common Misconception',
  mnemonic: 'Memory Mnemonic',
  exam_focus: 'Exam Focus',
};

export interface QuickChip {
  key: string;
  labelKey?: string;
  labelZh: string;
  labelEn: string;
  promptZh: string;
  promptEn: string;
  promptModeId: string;
}

export const DEFAULT_QUICK_CHIPS: QuickChip[] = [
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

export const ERROR_DRILL_QUICK_CHIPS: QuickChip[] = [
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

export interface TurnInspectorDetail {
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

export interface ActiveStreamSession {
  threadId: string;
  courseId: string;
  threadSnapshot: AiThreadRecord;
  assistantMessageId: string;
  controller: AbortController;
  apiKeysToRedact: string[];
  phase: 'searching' | 'streaming';
  content: string;
  reasoning: string;
  isolator: IncrementalProtocolIsolator;
  visualDecision: VisualIntentDecision;
  threadDisableImageGen: boolean;
  streamSlotSigCounts: Map<string, number>;
  modelName: string;
  providerLabel: string;
  telemetry?: AiMessageTelemetry;
  citedConcepts: CitedConcept[];
  sourceCitations: AiSourceCitationRef[];
  webCitations: AiWebCitationRef[];
  webMediaCatalog: AiWebMediaItem[];
  searchMeta?: AiSearchTurnMeta;
  injectedMemoryIds: string[];
  promptModeId: string;
  diagnosticsSummary: string;
  inspectorDetail: TurnInspectorDetail;
  createdAt: number;
  finalized: boolean;
}

export interface StreamingViewState {
  threadId: string;
  phase?: 'searching' | 'streaming';
  searchQuery?: string;
  searchProvider?: string;
  message: AiMessageRecord;
}

export interface InlineMemoryDraftState {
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

export interface InlineAnnotationDraftState {
  messageId: string;
  targetConceptId: string;
  quote: string;
  question: string;
  answerExcerpt: string;
  sourceThreadId?: string;
}

export interface AnswerSelectionPopoverState {
  messageId: string;
  selectedText: string;
  left: number;
  top: number;
}

export interface SavedAnnotationFeedback {
  conceptId: string;
  conceptTitle: string;
  moduleId: string;
  annotationId: string;
}

export function renderHighlightedText(text: string, query: string): React.ReactNode {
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

export function formatSearchMatchFieldLabel(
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

export function formatRelativeTime(ts: number, locale: UiLocale = 'zh-CN'): string {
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

export function formatSec(ms: number): string {
  if (ms < 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export const DEPTH_TOKEN_BUDGETS: Record<AiContextDepth, number> = {
  compact: 5000,
  standard: 9500,
  deep: 15500,
};

export const CONTEXT_BUCKET_TONE_CLASS: Record<string, string> = {
  system: 'bg-foreground/65',
  rag: 'bg-primary',
  compaction: 'bg-sem-l4',
  history: 'bg-sem-ok',
  memories_draft: 'bg-sem-warn',
};

export function formatWarmthCountdown(remainingSec: number, locale: UiLocale = 'zh-CN'): string {
  const safe = Math.max(0, Math.floor(remainingSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (locale === 'en') {
    return `${mins}m ${secs}s`;
  }
  return `${mins}分${secs}秒`;
}

export function formatCompactTelemetry(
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

export function mapStreamTelemetryToRecord(t?: AiStreamTelemetry): AiMessageTelemetry | undefined {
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

export function collectSecretsForRedaction(profile: AiProfile): string[] {
  const list: string[] = [];
  if (profile.apiKey?.trim()) list.push(profile.apiKey.trim());
  for (const entry of profile.apiKeys ?? []) {
    if (entry.key?.trim()) list.push(entry.key.trim());
  }
  return list;
}

export function deriveThreadTitleFromPrompt(prompt: string, fallbackLabel?: string): string {
  const clean = prompt.replace(/\s+/g, ' ').trim();
  if (fallbackLabel && fallbackLabel.trim() && clean.length > 26) {
    return `${fallbackLabel.trim().slice(0, 18)} · ${clean.slice(0, 12)}`;
  }
  return (clean || fallbackLabel || '新对话').slice(0, 28);
}

export function buildInspectorDetail(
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

export function buildPersistedDiagnosticsSummary(detail: TurnInspectorDetail): string {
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

export function extractTakeawayForMemory(
  assistantContent: string,
  prevUserContent?: string,
  fallbackConceptTitle?: string,
): { title: string; content: string } {
  const plainLines = stripTaskProtocols(assistantContent, 'preview')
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

export function defaultMemoryKindForPromptMode(promptModeId?: string): AiMemoryKind {
  if (promptModeId === 'exam_trap' || promptModeId === 'drill_from_errors') {
    return 'misconception';
  }
  if (promptModeId === 'feynman_intuition') {
    return 'mnemonic';
  }
  return 'exam_focus';
}

export function formatReplyForConceptNote(content: string): string {
  const trimmed = stripTaskProtocols(content, 'copy').trim();
  if (trimmed.length <= 1200) return trimmed;
  return `${trimmed.slice(0, 1180).trimEnd()}\n…（完整内容见 AI 历史对话）`;
}

export function renderCapabilityIcon(cap: AiModelCapability) {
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
