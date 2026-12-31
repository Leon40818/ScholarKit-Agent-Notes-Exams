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
import {
  redactSecrets,
  type AiChatMessage,
  type AiStreamTelemetry,
  type AiToolDefinition,
} from '@/engine/ai-client';
import type { AiPromptMode } from '@/engine/ai-prompts';
import type {
  AiCacheDiagnosis,
  AiFrozenToolRound,
  AiKbToolTraceEntry,
  AiMemoryKind,
  AiMemoryRecord,
  AiMessageRecord,
  AiMessageTelemetry,
  AiRetrievalTurnMeta,
  AiSearchTurnMeta,
  AiSourceCitationRef,
  AiThreadRecord,
  AiWebCitationRef,
  AiWebMediaItem,
  AnnotationTextAnchor,
  AnnotationUnderlineColor,
} from '@/engine/db';
import type { AiContextSeed } from '@/engine/study-context';
import {
  stripTaskProtocols,
  type IncrementalProtocolIsolator,
} from '@/engine/ai-task-protocol';
import type { VisualIntentDecision } from '@/engine/ai-capabilities';
import { fnv1aHash8, type AiRagResult, type CitedConcept } from '@/engine/ai-rag';
import { pulseAnnotationInDom } from '@/lib/text-decorations';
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
  retrievalMeta?: AiRetrievalTurnMeta;
  kbToolCount?: number;
}

export type TurnSearchMode = 'auto' | 'force_once' | 'off';

export type AiStreamingPhase =
  | 'searching'
  | 'web_searching'
  | 'kb_searching'
  | 'kb_reading'
  | 'streaming';

export interface ActiveStreamSession {
  threadId: string;
  courseId: string;
  threadSnapshot: AiThreadRecord;
  assistantMessageId: string;
  controller: AbortController;
  apiKeysToRedact: string[];
  phase: AiStreamingPhase;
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
  retrievalMeta?: AiRetrievalTurnMeta;
  kbToolTrace: AiKbToolTraceEntry[];
  frozenToolExchange?: AiFrozenToolRound[];
  cacheDiagnosis?: AiCacheDiagnosis;
  injectedMemoryIds: string[];
  promptModeId: string;
  diagnosticsSummary: string;
  inspectorDetail: TurnInspectorDetail;
  createdAt: number;
  finalized: boolean;
}

export interface StreamingViewState {
  threadId: string;
  /**
   * Carries live `AiStreamingPhase` (`'searching' | 'web_searching' | 'kb_searching' | 'kb_reading' | 'streaming'`).
   * Typed via `AiStreamingPhase & any` so Wave 1 `AiMessageStream -> AiMessageCard` compiles cleanly
   * before Wave 2 widens `AiMessageCardProps.streamingPhase`, while delivering exact runtime phases.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  phase?: AiStreamingPhase & any;
  activePhase?: AiStreamingPhase;
  searchQuery?: string;
  searchProvider?: string;
  kbQuery?: string;
  kbConceptTitle?: string;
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
  attachMode: 'excerpt' | 'concept';
  originConceptId?: string;
  anchorProvenance?: 'same_turn' | 'earlier_in_thread' | 'seed';
  availableAnchors: AnnotationTextAnchor[];
  anchorLang?: 'en' | 'zh';
  quote: string;
  underlineColor: AnnotationUnderlineColor;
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
  scope: 'excerpt' | 'concept';
  underlineColor?: AnnotationUnderlineColor;
  anchorLang?: 'en' | 'zh';
}

export interface ResolvedTurnSelectionAnchor {
  anchors: AnnotationTextAnchor[];
  anchorLang?: 'en' | 'zh';
  quote: string;
  provenance: 'same_turn' | 'earlier_in_thread' | 'seed';
  originConceptId: string;
}

function inferAnchorLangFromQuote(quote: string): 'en' | 'zh' {
  return /[\u3400-\u9fff]/.test(quote) ? 'zh' : 'en';
}

function extractAnchorsFromMessageOrSeed(
  anchors?: readonly AnnotationTextAnchor[],
  selectedQuote?: string,
  anchorLang?: 'en' | 'zh',
): { anchors: AnnotationTextAnchor[]; anchorLang?: 'en' | 'zh'; quote: string } | null {
  const validAnchors: AnnotationTextAnchor[] = (anchors ?? [])
    .filter((a): a is AnnotationTextAnchor => Boolean(a && typeof a.quote === 'string' && a.quote.trim().length > 0))
    .slice(0, 4)
    .map((a) => ({
      lang: a.lang === 'zh' ? 'zh' : 'en',
      quote: a.quote.trim().slice(0, 600),
      ...(a.prefixContext ? { prefixContext: a.prefixContext } : {}),
      ...(a.suffixContext ? { suffixContext: a.suffixContext } : {}),
    }));
  const cleanQuote = (selectedQuote ?? validAnchors[0]?.quote ?? '').trim().slice(0, 600);
  if (validAnchors.length > 0) {
    return {
      anchors: validAnchors,
      anchorLang: anchorLang ?? validAnchors[0].lang,
      quote: cleanQuote || validAnchors[0].quote,
    };
  }
  if (cleanQuote) {
    const inferredLang = anchorLang ?? inferAnchorLangFromQuote(cleanQuote);
    return {
      anchors: [{ lang: inferredLang, quote: cleanQuote }],
      anchorLang: inferredLang,
      quote: cleanQuote,
    };
  }
  return null;
}

/**
 * Pure single-source-of-truth anchor resolver (B12 + EGM E10):
 * Derives exact bilingual selection anchors strictly from messages after the latest
 * `compaction_anchor` / `context_divider` boundary (or transient `activeSeed`), eliminating
 * stale `thread.originSelection` ghost state and cross-boundary leakage.
 */
export function resolveTurnSelectionAnchors(
  messages: readonly AiMessageRecord[],
  assistantMsgId: string,
  targetConceptId: string,
  activeSeed?: AiContextSeed | null,
): ResolvedTurnSelectionAnchor | null {
  const cleanTarget = (targetConceptId ?? '').trim();
  if (!cleanTarget) return null;

  const assistantIdx = messages.findIndex((m) => m.id === assistantMsgId);
  const scanEnd = assistantIdx >= 0 ? assistantIdx - 1 : messages.length - 1;

  // Locate the latest context boundary strictly before the assistant message
  let boundaryIdx = -1;
  for (let i = scanEnd; i >= 0; i--) {
    const k = messages[i]?.kind;
    if (k === 'compaction_anchor' || k === 'context_divider') {
      boundaryIdx = i;
      break;
    }
  }

  // Step 1: Locate immediate preceding user message after the boundary
  let prevUserIdx = -1;
  for (let i = scanEnd; i > boundaryIdx; i--) {
    const m = messages[i];
    if (m && m.role === 'user' && m.kind !== 'compaction_anchor' && m.kind !== 'context_divider') {
      prevUserIdx = i;
      break;
    }
  }
  const prevUserMsg = prevUserIdx >= 0 ? messages[prevUserIdx] : null;

  // Step 2: Same-turn selection anchors matching targetConceptId
  if (prevUserMsg && prevUserMsg.anchorConceptId === cleanTarget) {
    const sameTurn = extractAnchorsFromMessageOrSeed(
      prevUserMsg.selectionAnchors,
      prevUserMsg.selectedQuote,
      prevUserMsg.anchorLang,
    );
    if (sameTurn) {
      return {
        ...sameTurn,
        provenance: 'same_turn',
        originConceptId: cleanTarget,
      };
    }
  }

  // Step 3: Follow-up turn without its own selection anchors -> scan backward after latest boundary
  // Guard: skip if there is a conflicting exam/question focus or conflicting explicit concept anchor
  const hasExamConflict = Boolean(activeSeed?.examId || activeSeed?.questionId);
  const prevHasDifferentConcept = Boolean(
    prevUserMsg?.anchorConceptId && prevUserMsg.anchorConceptId !== cleanTarget,
  );
  if (!hasExamConflict && !prevHasDifferentConcept && prevUserIdx > boundaryIdx) {
    for (let i = prevUserIdx - 1; i > boundaryIdx; i--) {
      const m = messages[i];
      if (!m || m.role !== 'user' || m.kind === 'compaction_anchor' || m.kind === 'context_divider') {
        continue;
      }
      if (m.anchorConceptId !== cleanTarget) continue;
      const earlier = extractAnchorsFromMessageOrSeed(
        m.selectionAnchors,
        m.selectedQuote,
        m.anchorLang,
      );
      if (earlier) {
        return {
          ...earlier,
          provenance: 'earlier_in_thread',
          originConceptId: cleanTarget,
        };
      }
    }
  }

  // Step 4: Fallback to active transient selection seed when matching targetConceptId
  if (!hasExamConflict && activeSeed?.conceptId === cleanTarget) {
    const fromSeed = extractAnchorsFromMessageOrSeed(
      activeSeed.selectionAnchors,
      activeSeed.selectedText,
      activeSeed.anchorLang,
    );
    if (fromSeed) {
      return {
        ...fromSeed,
        provenance: 'seed',
        originConceptId: cleanTarget,
      };
    }
  }

  return null;
}

/**
 * Waits across two animation frames (plus up to 5 x 50ms retries, 250ms cap) for the
 * newly-saved excerpt underline span to mount after `ensureCardShowsLang()`, then triggers
 * a 2.6s DOM pulse without switching away from the AI Tutor tab (EGM E10).
 */
export function waitAndPulseAnnotationInDom(
  annotationId: string,
  options?: { conceptId?: string; durationMs?: number; scrollIntoView?: boolean },
): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !annotationId) {
    return Promise.resolve(false);
  }
  const pulseOpts = {
    conceptId: options?.conceptId,
    durationMs: options?.durationMs ?? 2600,
    scrollIntoView: options?.scrollIntoView ?? true,
  };
  return new Promise<boolean>((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (pulseAnnotationInDom(annotationId, pulseOpts)) {
          resolve(true);
          return;
        }
        let attempt = 0;
        const maxRetries = 5;
        const tryPulse = () => {
          attempt++;
          if (pulseAnnotationInDom(annotationId, pulseOpts)) {
            resolve(true);
            return;
          }
          if (attempt >= maxRetries) {
            resolve(false);
            return;
          }
          window.setTimeout(tryPulse, 50);
        };
        window.setTimeout(tryPulse, 50);
      });
    });
  });
}

/**
 * Produces byte-identical Turn-1 wire & persisted frozen payloads by construction (Gate 1 Bug 1A):
 * redacts secrets and clamps `userPayload` to 24,000 chars and `systemPrompt` to 16,000 chars
 * BEFORE sending Turn 1 so Turn 1 wire bytes === persisted `frozenModelPayload`/`frozenSystemPrompt`
 * === Turn 2+ replayed prefix.
 */
export function prepareFrozenTurnWirePayloads(params: {
  rawUserPayload: string;
  rawSystemPrompt: string;
  secrets: readonly string[];
}): {
  frozenUserPayload: string;
  frozenSystemPrompt: string;
} {
  const secretList = [...params.secrets];
  return {
    frozenUserPayload: redactSecrets(params.rawUserPayload, secretList).slice(0, 24_000),
    frozenSystemPrompt: redactSecrets(params.rawSystemPrompt, secretList).slice(0, 16_000),
  };
}

/**
 * Decides whether a turn should freeze/rebuild `frozenSystemPrompt` (Gate 3 Bug 3A):
 * defers compaction-triggered systemPrompt rebuild until a post-anchor user turn is actually
 * committed (`activeCompactionAnchorId !== null && historyTurnsKept === 0`), so immediate
 * Undo Compaction retains the original `frozenSystemPrompt` + `frozenSystemPromptMeta` 100% losslessly.
 */
export function shouldRebuildFrozenSystemPrompt(params: {
  forceRebuild?: boolean;
  hasPendingRebuildFlag?: boolean;
  activeCompactionAnchorId?: string | null;
  historyTurnsKept: number;
  existingFrozenSystemPrompt?: string | null;
}): boolean {
  const isFirstCommittedTurnAfterCompaction =
    Boolean(params.activeCompactionAnchorId) && params.historyTurnsKept === 0;
  return (
    Boolean(params.forceRebuild) ||
    Boolean(params.hasPendingRebuildFlag) ||
    isFirstCommittedTurnAfterCompaction ||
    !params.existingFrozenSystemPrompt ||
    params.existingFrozenSystemPrompt.trim().length === 0
  );
}

/**
 * Computes an 8-char FNV-1a hex fingerprint over `[toolsSchema, systemPrompt, serializedHistoryPrefix]`.
 */
export function computePrefixFingerprint(params: {
  tools?: readonly AiToolDefinition[];
  systemPrompt: string;
  historyMessages: readonly AiChatMessage[];
}): string {
  const normalizedHistory = params.historyMessages.map((m) => ({
    role: m.role,
    content: m.content,
    ...(m.tool_calls && m.tool_calls.length > 0 ? { tool_calls: m.tool_calls } : {}),
    ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
    ...(m.name ? { name: m.name } : {}),
  }));
  const payload = JSON.stringify({
    tools: params.tools ?? [],
    system: params.systemPrompt,
    history: normalizedHistory,
  });
  return fnv1aHash8(payload);
}

/**
 * Attributes a turn's prompt-cache outcome into a plain-language diagnosis category (B7).
 */
export function computeTurnCacheDiagnosis(params: {
  telemetry?: AiMessageTelemetry;
  prefixHash: string;
  isFirstTurnAfterBoundary: boolean;
  prefixRebuiltThisTurn: boolean;
}): AiCacheDiagnosis {
  const { telemetry, prefixHash, isFirstTurnAfterBoundary, prefixRebuiltThisTurn } = params;
  if (
    !telemetry ||
    telemetry.usageSource === 'estimated' ||
    typeof telemetry.cachedInputTokens !== 'number' ||
    !Number.isFinite(telemetry.cachedInputTokens)
  ) {
    return { reason: 'usage_unavailable', prefixHash };
  }
  if (telemetry.cachedInputTokens > 0) {
    return { reason: 'hit', prefixHash };
  }
  if (prefixRebuiltThisTurn) {
    return { reason: 'prefix_rebuilt_role_or_compact', prefixHash };
  }
  if (isFirstTurnAfterBoundary) {
    return { reason: 'cold_start', prefixHash };
  }
  return { reason: 'provider_routing_miss', prefixHash };
}

export function formatPlainLanguageCacheStatus(
  diagnosis: AiCacheDiagnosis | undefined,
  telemetry: AiMessageTelemetry | undefined,
  t: (key: string, params?: Record<string, string | number>) => string,
): { label: string; tone: 'ok' | 'neutral' | 'warn'; hitPct: number | null } | null {
  const turnCache = computeTurnCacheHitRate(telemetry);
  const reason = diagnosis?.reason;
  if (!reason && turnCache.hitPct === null) return null;

  if (reason === 'hit' || (turnCache.hitPct !== null && turnCache.cachedTokens > 0)) {
    const pct = turnCache.hitPct !== null ? Math.round(turnCache.hitPct) : 0;
    return {
      label: t('ai.cache.hitSaved', { percent: pct }),
      tone: 'ok',
      hitPct: turnCache.hitPct,
    };
  }
  if (reason === 'cold_start') {
    return { label: t('ai.cache.coldStart'), tone: 'neutral', hitPct: turnCache.hitPct };
  }
  if (reason === 'prefix_rebuilt_role_or_compact') {
    return { label: t('ai.cache.prefixRebuilt'), tone: 'warn', hitPct: turnCache.hitPct };
  }
  if (reason === 'provider_routing_miss') {
    return { label: t('ai.cache.providerRoutingMiss'), tone: 'warn', hitPct: turnCache.hitPct };
  }
  if (reason === 'usage_unavailable') {
    return { label: t('ai.cache.usageUnavailable'), tone: 'neutral', hitPct: null };
  }
  return null;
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
  retrievalMeta?: AiRetrievalTurnMeta,
  kbToolCount?: number,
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
    ...(retrievalMeta ? { retrievalMeta } : {}),
    ...(kbToolCount && kbToolCount > 0 ? { kbToolCount } : {}),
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
  if (detail.retrievalMeta) {
    parts.push(
      `筛选:留${detail.retrievalMeta.keptCount}/滤${detail.retrievalMeta.filteredCount}(${detail.retrievalMeta.scoreKind === 'relevance' ? '精排' : '初排'})`,
    );
  }
  if (detail.kbToolCount && detail.kbToolCount > 0) {
    parts.push(`翻查:${detail.kbToolCount}次`);
  }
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
