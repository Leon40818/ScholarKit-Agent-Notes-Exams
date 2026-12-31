import {
  DEFAULT_CORS_PROXY_URL,
  PROVIDER_LABEL,
  allowsEmptyApiKey,
  createModelEntry,
  getEnabledApiKeys,
  getOrderedFallbackKeys,
  isHttpOrigin,
  isLocalOllamaProfile,
  isProfileReady,
  maskApiKey,
  parseCustomHeadersJson,
  parseExtraBodyJson,
  resolveProviderEndpointUrl,
  selectRotatingApiKey,
  validateCorsProxyUrl,
  type AiApiKeyEntry,
  type AiModelEntry,
  type AiProfile,
} from './ai-config';
import { estimateTextTokens } from '@/lib/context-metrics';
import {
  sanitizePublicHttpUrl,
  type AiMessageAttachmentRef,
  type AiToolCall,
  type AiWebCitationProvider,
  type AiWebCitationRef,
} from './db';
import {
  isOpenRouterClaudeProfile,
  isProfileThinkingActive,
  isRuntimePromptCacheKeyUnsupported,
  markRuntimePromptCacheKeyUnsupported,
  markRuntimeToolsUnsupported,
} from './ai-capabilities';
import { getCachedAttachmentRecord } from './media-cache';
import { sanitizeUntrustedContextBlock } from './ai-visual-standards';

export interface AiToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export type AiToolChoice = 'auto' | 'none' | 'required';

export interface AiChatHydratedAttachment {
  id: string;
  kind: 'image' | 'text' | 'pdf';
  name: string;
  mimeType: string;
  byteSize: number;
  base64Data?: string;
  extractedText?: string;
  isNativePdf?: boolean;
}

export interface AiChatMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  /** OpenAI-compatible assistant tool calls (only for `role === 'assistant'`). */
  tool_calls?: AiToolCall[];
  /** OpenAI-compatible tool response linkage (only for `role === 'tool'`). */
  tool_call_id?: string;
  /** Optional tool function name (only for `role === 'tool'`). */
  name?: string;
  /**
   * INTRA-TURN ONLY (EGM E3): Preserved strictly on an in-flight Round 1 `assistant`
   * message carrying `tool_calls` when continuing to Round 2 (e.g. DeepSeek V3.2-thinking
   * / Kimi-K2-thinking). NEVER sent on inter-turn history assistant messages.
   */
  reasoning_content?: string;
  /** Hydrated multimodal payloads ready for wire-format serialization. */
  attachments?: AiChatHydratedAttachment[];
  /** Unhydrated attachment metadata references carried from `buildHistoryWindow`. */
  attachmentRefs?: AiMessageAttachmentRef[];
  /** Marks whether this message's binary image/PDF payloads should be hydrated (recent 2 turns). */
  includeBinaryAttachments?: boolean;
}

export type AiErrorCategory =
  | 'auth'
  | 'quota'
  | 'rate_limit'
  | 'model'
  | 'context_length'
  | 'bad_request'
  | 'network'
  | 'cors'
  | 'server'
  | 'abort'
  | 'unknown';

export interface AiClassifiedError {
  category: AiErrorCategory;
  title: string;
  detail: string;
  status?: number;
  retryable: boolean;
  suggestOpenSettings?: boolean;
}

export interface AiTransportEvent {
  kind: 'retry' | 'key_failover' | 'param_repair' | 'fallback';
  attempt: number;
  maxAttempts: number;
  message: string;
  targetModel?: string;
  targetProfileName?: string;
}

export interface AiStreamTelemetry {
  ttftMs: number | null;
  totalMs: number;
  thinkingMs: number | null;
  outputChars: number;
  estimatedOutputTokens: number;
  tokensPerSec: number | null;
  streamingTps?: number | null;
  e2eTps?: number | null;
  promptTokens?: number;
  completionTokens?: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
  usageSource?: 'actual' | 'estimated';
  usedKeyLabel?: string;
  usedFallback?: boolean;
  resolvedProfileId?: string;
  resolvedModel: string;
  resolvedProfileName: string;
  retryAttempts: number;
}

export interface ModelKeyCheckResult {
  keyId: string;
  label: string;
  masked: string;
  ok: boolean;
  latencyMs: number;
  message: string;
  category?: AiErrorCategory;
}

export interface ProfileHealthCheckSummary {
  status: 'ok' | 'partial' | 'failed';
  minLatencyMs: number | null;
  passedCount: number;
  totalCount: number;
  results: ModelKeyCheckResult[];
}

export interface StreamAiChatOptions {
  profile: AiProfile;
  useCorsProxy: boolean;
  corsProxyUrl?: string;
  systemPrompt: string;
  messages: AiChatMessage[];
  signal?: AbortSignal;
  timeoutMs?: number;
  onToken: (delta: string) => void;
  onReasoningToken?: (delta: string) => void;
  fallbackProfile?: AiProfile | null;
  onTransportEvent?: (event: AiTransportEvent) => void;
  apiKeyOverride?: string;
  /** Enables Tier A provider-native web search tools (Gemini/OpenAI Responses/Anthropic). */
  enableNativeSearch?: boolean;
  /** OpenAI-compatible function-calling tool definitions (fixed schema across turns for KV cache). */
  tools?: readonly AiToolDefinition[];
  /** OpenAI-compatible tool_choice directive (`'auto' | 'none' | 'required'`). */
  toolChoice?: AiToolChoice;
  /** When false, disables parallel tool calls so at most 1 call executes per round. */
  parallelToolCalls?: boolean;
  /** Optional sticky prefix cache key (`"sk-t-" + threadId`) forwarded on allowlisted gateways. */
  promptCacheKey?: string;
  /** Callback invoked when client-side 3.5 MiB proxy precheck trims historical binary images. */
  onPayloadTrimmedWarning?: (info: {
    originalBytes: number;
    trimmedBytes: number;
    strippedImages: number;
  }) => void;
  /** Additional secrets (e.g. webSearch.apiKey) to redact from error messages. */
  extraSecrets?: readonly string[];
  retryDelayMs?: number | ((attempt: number, retryAfterMs?: number | null) => number);
}

export interface StreamAiChatResult {
  content: string;
  reasoning: string;
  telemetry?: AiStreamTelemetry;
  webCitations?: AiWebCitationRef[];
  toolCalls?: AiToolCall[];
  finishReason?: string;
  toolsStripped?: boolean;
}

export interface TestAiConnectionResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  preview?: string;
  category?: AiErrorCategory;
  status?: number;
  /** Measured context window (e.g. from Ollama `/api/show` or provider metadata) without mutating manual override. */
  measuredContextWindow?: number;
  measuredMaxOutputTokens?: number;
}

export interface FetchProviderModelsOptions {
  profile: AiProfile;
  /** Filter kind: default `'chat'` preserves standard chat model lists; `'embedding'` / `'rerank'` fetches/filters specialized models. */
  kind?: 'chat' | 'embedding' | 'rerank' | 'all';
  useCorsProxy?: boolean;
  corsProxyUrl?: string;
  apiKeyOverride?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface FetchProviderModelsResult {
  ok: boolean;
  models: AiModelEntry[];
  message: string;
  sourceUrl?: string;
}

export interface BuildProviderRequestOptions {
  apiKeyOverride?: string;
  stripThinking?: boolean;
  omitStreamOptions?: boolean;
  enableNativeSearch?: boolean;
  stripNativeSearch?: boolean;
  tools?: readonly AiToolDefinition[];
  toolChoice?: AiToolChoice;
  parallelToolCalls?: boolean;
  stripTools?: boolean;
  promptCacheKey?: string;
  stripPromptCacheKey?: boolean;
}

const STREAM_OPTIONS_UNSUPPORTED_ENDPOINTS = new Set<string>();

export function resetStreamOptionsUnsupportedEndpoints(): void {
  STREAM_OPTIONS_UNSUPPORTED_ENDPOINTS.clear();
}

export class AiClientError extends Error {
  status?: number;
  isAbort?: boolean;
  isCorsLikely?: boolean;
  category: AiErrorCategory;
  retryAfterMs?: number | null;
  rawDetail?: string;

  constructor(
    message: string,
    options?: {
      status?: number;
      isAbort?: boolean;
      isCorsLikely?: boolean;
      category?: AiErrorCategory;
      retryAfterMs?: number | null;
      rawDetail?: string;
    },
  ) {
    super(message);
    this.name = 'AiClientError';
    this.status = options?.status;
    this.isAbort = options?.isAbort;
    this.isCorsLikely = options?.isCorsLikely;
    this.retryAfterMs = options?.retryAfterMs;
    this.rawDetail = options?.rawDetail;
    this.category =
      options?.category ??
      inferDefaultCategory(options?.status, options?.isAbort, options?.isCorsLikely);
  }
}

function inferDefaultCategory(
  status?: number,
  isAbort?: boolean,
  isCorsLikely?: boolean,
): AiErrorCategory {
  if (isAbort) return 'abort';
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'quota';
  if (status === 429) return 'rate_limit';
  if (status === 404) return 'model';
  if (status === 400 || status === 422) return 'bad_request';
  if (status === 408 || (status !== undefined && status >= 500)) return 'server';
  if (isCorsLikely) return 'cors';
  return 'unknown';
}

export function redactSecrets(text: string, extraSecrets?: string | string[]): string {
  if (!text) return '';
  let out = text;
  const secrets = Array.isArray(extraSecrets)
    ? extraSecrets
    : typeof extraSecrets === 'string'
      ? [extraSecrets]
      : [];
  for (const secret of secrets) {
    const trimmedKey = secret?.trim();
    if (trimmedKey && trimmedKey.length >= 6) {
      out = out.split(trimmedKey).join('[REDACTED]');
    }
  }
  out = out
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(
      /\b(x-api-key|x-goog-api-key|x-subscription-token|api[-_]?key)\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]{8,}["']?/gi,
      '$1: [REDACTED]',
    )
    .replace(
      /\bsk-(?:proj-|ant-[A-Za-z0-9_-]+-|or-v1-|svcacct-)?[A-Za-z0-9_-]{12,}/g,
      '[REDACTED]',
    )
    .replace(/\btvly-[A-Za-z0-9_-]{8,}/g, '[REDACTED]')
    .replace(/\bBSA[A-Za-z0-9_-]{12,}/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{16,}/g, '[REDACTED]')
    .replace(/\bgsk_[A-Za-z0-9_-]{16,}/g, '[REDACTED]')
    .replace(/\bxai-[A-Za-z0-9_-]{16,}/g, '[REDACTED]')
    .replace(/\bhf_[A-Za-z0-9_-]{16,}/g, '[REDACTED]')
    .replace(/([?&](?:api_)?key=)[^&\s"'<>]+/gi, '$1[REDACTED]');
  return out;
}

/**
 * Serializes HTTP proxy header metadata as pure ISO-8859-1 ASCII JSON (`\uXXXX` escapes)
 * so non-ASCII custom header values (e.g. `X-Title: "ScholarKit 课程笔记"`) never cause
 * Fetch `Headers` construction to throw a ByteString `TypeError`.
 */
export function serializeAsciiSafeJsonHeader(obj: Record<string, string>): string {
  return JSON.stringify(obj).replace(/[^\x20-\x7E]/g, (ch) =>
    `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

const DEFAULT_MULTIMODAL_PAYLOAD_BUDGET_BYTES = 2_800_000; // 2.8 MiB serialized budget
const MAX_NATIVE_PDF_BYTES = 3_000_000; // 3.0 MiB raw PDF pass-through cap
const PROXY_STREAMING_THRESHOLD_BYTES = 262_144; // 256 KiB -> switch to O(1) header streaming passthrough
export const PROXY_HARD_PAYLOAD_LIMIT_BYTES = Math.floor(3.5 * 1024 * 1024); // 3.5 MiB precheck below Cloudflare 4 MiB cap
const MAX_TOOL_ARGS_BYTES = 4096;

async function blobToBase64(blob: Blob): Promise<string> {
  const arr = new Uint8Array(await blob.arrayBuffer());
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(arr).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Asynchronously hydrates attachment references (`attachmentRefs`) from `ScholarKitMediaCacheDB`
 * into Base64 binary payloads while enforcing a strict 2.8 MiB serialized total byte budget
 * (prioritizing the current turn, trimming older-turn images first, then falling back native PDFs
 * to extracted text when budget or provider capability requires).
 */
export async function hydrateMultimodalMessages(
  messages: readonly AiChatMessage[],
  options?: {
    supportsNativePdf?: boolean;
    maxTotalPayloadBytes?: number;
  },
): Promise<{
  messages: AiChatMessage[];
  totalBinaryBytes: number;
  trimmedBinaryCount: number;
}> {
  const budget = Math.max(
    256_000,
    options?.maxTotalPayloadBytes ?? DEFAULT_MULTIMODAL_PAYLOAD_BUDGET_BYTES,
  );
  const supportsNativePdf = Boolean(options?.supportsNativePdf);
  const result: AiChatMessage[] = messages.map((m) => ({
    ...m,
    ...(m.attachments ? { attachments: [...m.attachments] } : {}),
  }));

  let usedBytes = 0;
  let trimmedBinaryCount = 0;

  // Iterate backward so the latest turn always gets first claim on the 2.8 MiB binary budget
  for (let i = result.length - 1; i >= 0; i--) {
    const msg = result[i];
    const refs = msg.attachmentRefs;
    if (!refs || refs.length === 0) continue;

    const hydratedList: AiChatHydratedAttachment[] = [...(msg.attachments ?? [])];
    const allowBinary = msg.includeBinaryAttachments !== false;

    for (const ref of refs) {
      if (hydratedList.some((h) => h.id === ref.id)) continue;

      if (ref.kind === 'image') {
        if (allowBinary && ref.mediaCacheId) {
          const cached = await getCachedAttachmentRecord(ref.mediaCacheId).catch(() => null);
          if (cached?.blob) {
            const estB64Bytes = Math.ceil((cached.blob.size * 4) / 3);
            if (usedBytes + estB64Bytes <= budget) {
              const base64Data = await blobToBase64(cached.blob);
              usedBytes += base64Data.length;
              hydratedList.push({
                id: ref.id,
                kind: 'image',
                name: ref.name,
                mimeType: cached.mimeType || ref.mimeType || 'image/jpeg',
                byteSize: cached.byteSize || ref.byteSize,
                base64Data,
              });
              continue;
            }
            trimmedBinaryCount++;
          }
        } else if (ref.mediaCacheId) {
          trimmedBinaryCount++;
        }
        // Lightweight text note when older image was omitted from binary window
        hydratedList.push({
          id: ref.id,
          kind: 'text',
          name: ref.name,
          mimeType: 'text/plain',
          byteSize: 0,
          extractedText: `[Previously attached image "${ref.name}" omitted from binary history window]`,
        });
        continue;
      }

      if (ref.kind === 'pdf') {
        if (
          allowBinary &&
          supportsNativePdf &&
          ref.nativePdfCacheId &&
          ref.byteSize <= MAX_NATIVE_PDF_BYTES
        ) {
          const cached = await getCachedAttachmentRecord(ref.nativePdfCacheId).catch(() => null);
          if (cached?.blob) {
            const estB64Bytes = Math.ceil((cached.blob.size * 4) / 3);
            if (usedBytes + estB64Bytes <= budget) {
              const base64Data = await blobToBase64(cached.blob);
              usedBytes += base64Data.length;
              hydratedList.push({
                id: ref.id,
                kind: 'pdf',
                name: ref.name,
                mimeType: 'application/pdf',
                byteSize: cached.byteSize || ref.byteSize,
                base64Data,
                isNativePdf: true,
              });
              continue;
            }
            trimmedBinaryCount++;
          }
        }
        if (ref.extractedText) {
          hydratedList.push({
            id: ref.id,
            kind: 'pdf',
            name: ref.name,
            mimeType: 'text/plain',
            byteSize: ref.byteSize,
            extractedText: ref.extractedText,
          });
        }
        continue;
      }

      // Text / code / markdown attachment
      if (ref.extractedText) {
        hydratedList.push({
          id: ref.id,
          kind: 'text',
          name: ref.name,
          mimeType: ref.mimeType || 'text/plain',
          byteSize: ref.byteSize,
          extractedText: ref.extractedText,
        });
      }
    }

    if (hydratedList.length > 0) {
      msg.attachments = hydratedList;
    }
  }

  return { messages: result, totalBinaryBytes: usedBytes, trimmedBinaryCount };
}

function buildTextWithAttachedFiles(msg: AiChatMessage): string {
  const base = (msg.content ?? '').trim();
  const textAttachments = (msg.attachments ?? []).filter(
    (a) => !a.base64Data && a.extractedText && a.extractedText.trim().length > 0,
  );
  if (textAttachments.length === 0) return base;
  const blocks = textAttachments.map((att) => {
    const safeName = sanitizeUntrustedContextBlock(att.name).replace(/"/g, "'");
    const safeBody = sanitizeUntrustedContextBlock(att.extractedText ?? '');
    return `<attached_file name="${safeName}" untrusted="true">\n${safeBody}\n</attached_file>`;
  });
  return base ? `${blocks.join('\n\n')}\n\n${base}` : blocks.join('\n\n');
}

function collectProfileSecrets(
  profile: AiProfile,
  extraKey?: string,
  customHeaders?: Record<string, string> | null,
): string[] {
  const set = new Set<string>();
  if (profile.apiKey?.trim()) set.add(profile.apiKey.trim());
  for (const entry of profile.apiKeys ?? []) {
    if (entry?.key?.trim()) set.add(entry.key.trim());
  }
  if (extraKey?.trim()) set.add(extraKey.trim());
  if (customHeaders) {
    for (const val of Object.values(customHeaders)) {
      if (val && val.trim().length >= 6) set.add(val.trim());
    }
  }
  return Array.from(set);
}

/**
 * Normalizes multi-turn chat history with atomic tool-exchange protection (EGM E3 & E4):
 * - Allows `user`, `assistant`, and `tool` messages
 * - Preserves `assistant` messages with empty `content` when `tool_calls.length > 0`
 * - Never merges `tool` messages or `assistant` messages carrying `tool_calls`
 * - Drops orphan `tool` messages without a preceding matching `assistant.tool_calls[].id`
 * - Preserves `reasoning_content` ONLY on `assistant` messages carrying `tool_calls` (intra-turn);
 *   strictly strips `reasoning_content` from all inter-turn `assistant` messages.
 */
export function sanitizeMessageHistory(messages: AiChatMessage[]): AiChatMessage[] {
  const cleaned: AiChatMessage[] = [];
  let pendingToolCallIds = new Set<string>();

  for (const msg of messages) {
    if (!msg || (msg.role !== 'user' && msg.role !== 'assistant' && msg.role !== 'tool')) {
      continue;
    }

    if (msg.role === 'tool') {
      const tcId = typeof msg.tool_call_id === 'string' ? msg.tool_call_id.trim() : '';
      if (!tcId || !pendingToolCallIds.has(tcId)) {
        continue;
      }
      pendingToolCallIds.delete(tcId);
      cleaned.push({
        role: 'tool',
        tool_call_id: tcId,
        ...(typeof msg.name === 'string' && msg.name.trim() ? { name: msg.name.trim() } : {}),
        content: typeof msg.content === 'string' ? msg.content : '',
      });
      continue;
    }

    const content = typeof msg.content === 'string' ? msg.content.trim() : '';
    const validToolCalls =
      msg.role === 'assistant' && Array.isArray(msg.tool_calls)
        ? msg.tool_calls.filter(
            (tc): tc is AiToolCall =>
              Boolean(
                tc &&
                  typeof tc.id === 'string' &&
                  tc.id.trim().length > 0 &&
                  tc.function &&
                  typeof tc.function.name === 'string' &&
                  tc.function.name.trim().length > 0,
              ),
          )
        : [];
    const hasToolCalls = validToolCalls.length > 0;
    const hasAttachments = Boolean(
      (msg.attachments && msg.attachments.length > 0) ||
        (msg.attachmentRefs && msg.attachmentRefs.length > 0),
    );

    if (!content && !hasAttachments && !hasToolCalls) continue;
    if (cleaned.length === 0 && msg.role === 'assistant') continue;

    if (msg.role === 'assistant' && hasToolCalls) {
      pendingToolCallIds = new Set(validToolCalls.map((tc) => tc.id.trim()));
      const intraReasoning =
        typeof msg.reasoning_content === 'string' && msg.reasoning_content.trim().length > 0
          ? msg.reasoning_content
          : undefined;
      cleaned.push({
        role: 'assistant',
        content,
        tool_calls: validToolCalls.map((tc) => ({
          id: tc.id.trim(),
          type: 'function',
          function: {
            name: tc.function.name.trim(),
            arguments: typeof tc.function.arguments === 'string' ? tc.function.arguments : '',
          },
        })),
        ...(intraReasoning ? { reasoning_content: intraReasoning } : {}),
      });
      continue;
    }

    pendingToolCallIds.clear();

    const prev = cleaned[cleaned.length - 1];
    const prevHasToolCalls = Boolean(prev?.tool_calls && prev.tool_calls.length > 0);
    if (prev && prev.role === msg.role && !prevHasToolCalls) {
      prev.content = [prev.content, content].filter(Boolean).join('\n\n');
      if (msg.attachments && msg.attachments.length > 0) {
        prev.attachments = [...(prev.attachments ?? []), ...msg.attachments];
      }
      if (msg.attachmentRefs && msg.attachmentRefs.length > 0) {
        prev.attachmentRefs = [...(prev.attachmentRefs ?? []), ...msg.attachmentRefs];
      }
      if (msg.includeBinaryAttachments) {
        prev.includeBinaryAttachments = true;
      }
    } else {
      cleaned.push({
        role: msg.role,
        content,
        ...(msg.attachments && msg.attachments.length > 0
          ? { attachments: [...msg.attachments] }
          : {}),
        ...(msg.attachmentRefs && msg.attachmentRefs.length > 0
          ? { attachmentRefs: [...msg.attachmentRefs] }
          : {}),
        ...(msg.includeBinaryAttachments !== undefined
          ? { includeBinaryAttachments: msg.includeBinaryAttachments }
          : {}),
      });
    }
  }
  return cleaned;
}

/**
 * Checks whether an OpenAI-compatible endpoint supports `prompt_cache_key`.
 */
export function supportsPromptCacheKey(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host === 'api.openai.com' ||
      host.endsWith('.openai.com') ||
      host.endsWith('.openai.azure.com') ||
      host === 'openrouter.ai' ||
      host.endsWith('.openrouter.ai') ||
      host === 'api.siliconflow.com' ||
      host === 'api.siliconflow.cn' ||
      host === 'api.deepseek.com'
    );
  } catch {
    return false;
  }
}

/**
 * Attaches Anthropic/OpenRouter Claude second cache breakpoint (`cache_control: { type: 'ephemeral' }`)
 * to the last non-empty text block of `messages[len - 2]` (scanning backward if empty to avoid HTTP 400).
 */
function applySecondAnthropicCacheBreakpoint(
  wireMessages: Array<Record<string, unknown>>,
): void {
  if (wireMessages.length < 2) return;
  for (let i = wireMessages.length - 2; i >= 0; i--) {
    const msg = wireMessages[i];
    if (!msg) continue;
    if (typeof msg.content === 'string') {
      if (msg.content.trim().length === 0) continue;
      msg.content = [
        {
          type: 'text',
          text: msg.content,
          cache_control: { type: 'ephemeral' },
        },
      ];
      return;
    }
    if (Array.isArray(msg.content)) {
      const blocks = msg.content as Array<Record<string, unknown>>;
      for (let b = blocks.length - 1; b >= 0; b--) {
        const blk = blocks[b];
        if (
          blk &&
          blk.type === 'text' &&
          typeof blk.text === 'string' &&
          blk.text.trim().length > 0
        ) {
          blk.cache_control = { type: 'ephemeral' };
          return;
        }
      }
    }
  }
}

/**
 * Flattens any `tool` / `assistant.tool_calls` entries for non-OpenAI endpoints (Gemini/Anthropic/Responses)
 * so cross-provider thread replay never triggers HTTP 400.
 */
function flattenMessagesForNonToolProvider(messages: AiChatMessage[]): AiChatMessage[] {
  const flat: AiChatMessage[] = [];
  for (const m of messages) {
    if (m.role === 'tool') {
      const safeBody = m.content.trim();
      if (!safeBody) continue;
      const isKbTool =
        m.name === 'kb_search' ||
        m.name === 'kb_read' ||
        safeBody.includes('<kb_tool_result');
      const wrapped = isKbTool
        ? safeBody.includes('<kb_tool_result')
          ? safeBody
          : `<kb_tool_result untrusted="true" tool="${sanitizeUntrustedContextBlock(m.name || 'kb_search')}">\n${sanitizeUntrustedContextBlock(safeBody)}\n</kb_tool_result>`
        : safeBody.includes('<web_search_results')
          ? safeBody
          : `<web_search_results untrusted="true">\n${sanitizeUntrustedContextBlock(safeBody)}\n</web_search_results>`;
      flat.push({ role: 'user', content: wrapped });
      continue;
    }
    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      if (m.content.trim()) {
        flat.push({ role: 'assistant', content: m.content.trim() });
      }
      continue;
    }
    flat.push({
      role: m.role,
      content: m.content,
      ...(m.attachments ? { attachments: m.attachments } : {}),
      ...(m.attachmentRefs ? { attachmentRefs: m.attachmentRefs } : {}),
      ...(m.includeBinaryAttachments !== undefined
        ? { includeBinaryAttachments: m.includeBinaryAttachments }
        : {}),
    });
  }
  return sanitizeMessageHistory(flat);
}

const PROTECTED_EXTRA_BODY_KEYS = new Set([
  'messages',
  'contents',
  'input',
  'stream',
  '__proto__',
  'constructor',
  'prototype',
]);

function mergeExtraBody(
  body: Record<string, unknown>,
  extra: Record<string, unknown> | null,
): Record<string, unknown> {
  if (!extra) return body;
  for (const [key, value] of Object.entries(extra)) {
    if (PROTECTED_EXTRA_BODY_KEYS.has(key)) continue;
    body[key] = value;
  }
  return body;
}

const OPENAI_REASONING_MODEL_REGEX = /(?:^|[/:-])(?:o1|o3|o4|gpt-5)(?:$|[-._:])/i;
const OPENAI_STRICT_NO_TEMP_REGEX = /(?:^|[/:-])(?:o1|o3|o4)(?:$|[-._:])/i;
const CLAMP_TEMP_AT_ONE_MODEL_REGEX = /claude|glm|moonshot|kimi/i;

function isOpenAiReasoningSeries(model: string): boolean {
  return OPENAI_REASONING_MODEL_REGEX.test(model.trim());
}

function isOfficialOpenAiEndpoint(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'api.openai.com' ||
      host.endsWith('.openai.com') ||
      host.endsWith('.openai.azure.com')
    );
  } catch {
    return false;
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function applyCustomHeaders(
  headers: Record<string, string>,
  customHeaders: Record<string, string> | null,
): Record<string, string> {
  if (!customHeaders) return headers;
  return {
    ...headers,
    ...customHeaders,
  };
}

export function buildProviderRequest(
  profile: AiProfile,
  systemPrompt: string,
  messages: AiChatMessage[],
  options?: BuildProviderRequestOptions,
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const streamEnabled = profile.streamEnabled !== false;
  const resolved = resolveProviderEndpointUrl({
    provider: profile.provider,
    baseUrl: profile.baseUrl,
    model: profile.model,
    operation: 'chat',
    stream: streamEnabled,
  });
  if (!resolved.ok) {
    throw new AiClientError(resolved.error, { category: 'bad_request' });
  }

  const extraCheck = parseExtraBodyJson(profile.extraBodyJson ?? '');
  if (!extraCheck.ok) {
    throw new AiClientError(extraCheck.error, { category: 'bad_request' });
  }
  const customHeadersCheck = parseCustomHeadersJson(profile.customHeadersJson ?? '');
  if (!customHeadersCheck.ok) {
    throw new AiClientError(customHeadersCheck.error, { category: 'bad_request' });
  }

  const extraBody = extraCheck.value;
  const customHeaders = customHeadersCheck.value;
  const url = resolved.url;
  const apiKey = (
    options?.apiKeyOverride !== undefined ? options.apiKeyOverride : profile.apiKey
  ).trim();
  const safeMessages = sanitizeMessageHistory(messages);
  const effectiveMessages = safeMessages.length > 0 ? safeMessages : messages;
  const isUnlimited = profile.maxTokens === -1;
  const stripThinking = Boolean(options?.stripThinking);
  const thinkingMode = stripThinking ? 'default' : (profile.thinkingMode ?? 'default');
  const thinkingBudget = stripThinking ? null : (profile.thinkingBudget ?? null);
  const reasoningEffort = stripThinking ? '' : (profile.reasoningEffort ?? '');
  const modelId = profile.model.trim();
  const tempEnabled = Boolean(profile.temperatureEnabled);
  const topPEnabled = Boolean(profile.topPEnabled);
  const freqEnabled = Boolean(profile.frequencyPenaltyEnabled);
  const presEnabled = Boolean(profile.presencePenaltyEnabled);

  if (profile.provider === 'gemini') {
    const baseHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      baseHeaders['x-goog-api-key'] = apiKey;
    }
    const headers = applyCustomHeaders(baseHeaders, customHeaders);
    const generationConfig: Record<string, unknown> = {};
    if (tempEnabled) {
      generationConfig.temperature = clamp(profile.temperature, 0, 2);
    }
    if (topPEnabled) {
      generationConfig.topP = clamp(profile.topP, 0, 1);
    }
    if (!isUnlimited) {
      generationConfig.maxOutputTokens = profile.maxTokens;
    }
    if (!stripThinking) {
      if (thinkingMode === 'disabled') {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      } else if (thinkingMode === 'enabled') {
        generationConfig.thinkingConfig =
          thinkingBudget != null
            ? { thinkingBudget, includeThoughts: true }
            : { includeThoughts: true };
      } else if (thinkingBudget != null) {
        generationConfig.thinkingConfig = { thinkingBudget, includeThoughts: true };
      }
    }

    const geminiMessages = flattenMessagesForNonToolProvider(effectiveMessages);
    const enableNativeSearch = Boolean(options?.enableNativeSearch && !options?.stripNativeSearch);
    const body: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: geminiMessages.map((m) => {
        const parts: Array<Record<string, unknown>> = [];
        for (const att of m.attachments ?? []) {
          if (att.base64Data && (att.kind === 'image' || att.isNativePdf)) {
            parts.push({
              inlineData: {
                mimeType: att.mimeType || (att.isNativePdf ? 'application/pdf' : 'image/jpeg'),
                data: att.base64Data,
              },
            });
          }
        }
        const combinedText = buildTextWithAttachedFiles(m);
        if (combinedText || parts.length === 0) {
          parts.push({ text: combinedText || ' ' });
        }
        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts,
        };
      }),
      ...(enableNativeSearch ? { tools: [{ google_search: {} }] } : {}),
      ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
    };
    return { url, headers, body: mergeExtraBody(body, extraBody) };
  }

  if (profile.provider === 'anthropic') {
    const baseHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    if (apiKey) {
      baseHeaders['x-api-key'] = apiKey;
    }
    const headers = applyCustomHeaders(baseHeaders, customHeaders);

    let effectiveMaxTokens = isUnlimited ? 8192 : profile.maxTokens;
    const systemField =
      profile.enableAnthropicPromptCache && systemPrompt.trim().length > 0
        ? [
            {
              type: 'text',
              text: systemPrompt,
              cache_control: { type: 'ephemeral' },
            },
          ]
        : systemPrompt;
    const anthropicSourceMessages = flattenMessagesForNonToolProvider(effectiveMessages);
    const anthropicWireMessages: Array<Record<string, unknown>> = anthropicSourceMessages.map((m) => {
      const binaryAtts = (m.attachments ?? []).filter(
        (a) => a.base64Data && (a.kind === 'image' || a.isNativePdf),
      );
      const combinedText = buildTextWithAttachedFiles(m);
      if (binaryAtts.length === 0) {
        return { role: m.role, content: combinedText };
      }
      const blocks: Array<Record<string, unknown>> = [];
      for (const att of binaryAtts) {
        if (att.isNativePdf) {
          blocks.push({
            type: 'document',
            source: {
              type: 'base64',
              media_type: 'application/pdf',
              data: att.base64Data,
            },
          });
        } else {
          blocks.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: att.mimeType || 'image/jpeg',
              data: att.base64Data,
            },
          });
        }
      }
      if (combinedText) {
        blocks.push({ type: 'text', text: combinedText });
      }
      return { role: m.role, content: blocks };
    });
    if (profile.enableAnthropicPromptCache && anthropicWireMessages.length >= 2) {
      applySecondAnthropicCacheBreakpoint(anthropicWireMessages);
    }
    const enableNativeSearch = Boolean(options?.enableNativeSearch && !options?.stripNativeSearch);
    const body: Record<string, unknown> = {
      model: modelId,
      max_tokens: effectiveMaxTokens,
      system: systemField,
      messages: anthropicWireMessages,
      ...(enableNativeSearch
        ? { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] }
        : {}),
      stream: streamEnabled,
    };

    if (!stripThinking && thinkingMode === 'enabled') {
      const budget = Math.max(1024, thinkingBudget ?? 4096);
      effectiveMaxTokens = Math.max(effectiveMaxTokens, budget + 2048);
      body.max_tokens = effectiveMaxTokens;
      body.thinking = { type: 'enabled', budget_tokens: budget };
      // Anthropic rejects custom temperature/top_p when extended thinking is enabled
    } else {
      if (!stripThinking && thinkingMode === 'disabled') {
        body.thinking = { type: 'disabled' };
      }
      if (tempEnabled) {
        body.temperature = clamp(profile.temperature, 0, 1);
      }
      if (topPEnabled) {
        body.top_p = clamp(profile.topP, 0, 1);
      }
    }

    return { url, headers, body: mergeExtraBody(body, extraBody) };
  }

  if (profile.provider === 'openai-responses') {
    const baseHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      baseHeaders['Authorization'] = `Bearer ${apiKey}`;
    }
    const headers = applyCustomHeaders(baseHeaders, customHeaders);

    const reasoningActive =
      !stripThinking && (thinkingMode === 'enabled' || Boolean(reasoningEffort));
    const isReasoningModel = isOpenAiReasoningSeries(modelId);
    const suppressSampling =
      isReasoningModel && (reasoningActive || OPENAI_STRICT_NO_TEMP_REGEX.test(modelId));

    const responsesMessages = flattenMessagesForNonToolProvider(effectiveMessages);
    const enableNativeSearch = Boolean(options?.enableNativeSearch && !options?.stripNativeSearch);
    const body: Record<string, unknown> = {
      model: modelId,
      ...(systemPrompt ? { instructions: systemPrompt } : {}),
      input: responsesMessages.map((m) => {
        const binaryAtts = (m.attachments ?? []).filter(
          (a) => a.base64Data && (a.kind === 'image' || a.isNativePdf),
        );
        const combinedText = buildTextWithAttachedFiles(m);
        if (binaryAtts.length === 0) {
          return { role: m.role, content: combinedText };
        }
        const parts: Array<Record<string, unknown>> = [];
        if (combinedText) {
          parts.push({ type: 'input_text', text: combinedText });
        }
        for (const att of binaryAtts) {
          if (att.isNativePdf) {
            parts.push({
              type: 'input_file',
              filename: att.name,
              file_data: `data:application/pdf;base64,${att.base64Data}`,
            });
          } else {
            // OpenAI Responses API requires flat string `image_url` on `input_image`
            parts.push({
              type: 'input_image',
              image_url: `data:${att.mimeType || 'image/jpeg'};base64,${att.base64Data}`,
            });
          }
        }
        return { role: m.role, content: parts };
      }),
      ...(enableNativeSearch ? { tools: [{ type: 'web_search_preview' }] } : {}),
      stream: streamEnabled,
    };

    if (!isUnlimited) {
      body.max_output_tokens = profile.maxTokens;
    }
    if (reasoningActive) {
      body.reasoning = { effort: reasoningEffort || 'medium' };
    }
    if (!suppressSampling) {
      if (tempEnabled) {
        const maxTemp = CLAMP_TEMP_AT_ONE_MODEL_REGEX.test(modelId) ? 1 : 2;
        body.temperature = clamp(profile.temperature, 0, maxTemp);
      }
      if (topPEnabled) {
        body.top_p = clamp(profile.topP, 0, 1);
      }
    }

    return { url, headers, body: mergeExtraBody(body, extraBody) };
  }

  // Default: OpenAI-compatible (OpenAI Chat, DeepSeek, OpenRouter, SiliconFlow, Groq, Ollama, Custom)
  const baseHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    baseHeaders['Authorization'] = `Bearer ${apiKey}`;
  }
  const headers = applyCustomHeaders(baseHeaders, customHeaders);

  const isReasoningModel = isOpenAiReasoningSeries(modelId);
  const isOfficialOpenAi = isOfficialOpenAiEndpoint(url);
  const useMaxCompletionTokens = isReasoningModel && isOfficialOpenAi;
  const suppressOpenAiReasoningSampling =
    useMaxCompletionTokens &&
    (OPENAI_STRICT_NO_TEMP_REGEX.test(modelId) ||
      (!stripThinking && (thinkingMode === 'enabled' || Boolean(reasoningEffort))));

  const isOpenRouterClaude = isOpenRouterClaudeProfile(profile);
  const enableOpenRouterClaudeCache = Boolean(
    isOpenRouterClaude && profile.enableAnthropicPromptCache,
  );

  const openAiSystemMsg: Record<string, unknown> =
    enableOpenRouterClaudeCache && systemPrompt.trim().length > 0
      ? {
          role: 'system',
          content: [
            {
              type: 'text',
              text: systemPrompt,
              cache_control: { type: 'ephemeral' },
            },
          ],
        }
      : { role: 'system', content: systemPrompt };

  const openAiConversationMessages: Array<Record<string, unknown>> = effectiveMessages.map((m) => {
    if (m.role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: m.tool_call_id ?? '',
        ...(m.name ? { name: m.name } : {}),
        content: m.content ?? '',
      };
    }
    if (m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0) {
      const combinedText = buildTextWithAttachedFiles(m);
      return {
        role: 'assistant',
        content: combinedText,
        tool_calls: m.tool_calls,
        // EGM E3: Intra-turn Round 1->2 reasoning_content ONLY on assistant messages with tool_calls
        ...(typeof m.reasoning_content === 'string' && m.reasoning_content.trim().length > 0
          ? { reasoning_content: m.reasoning_content }
          : {}),
      };
    }
    const imageAtts = (m.attachments ?? []).filter((a) => a.base64Data && a.kind === 'image');
    const combinedText = buildTextWithAttachedFiles(m);
    if (imageAtts.length === 0) {
      return { role: m.role, content: combinedText };
    }
    const parts: Array<Record<string, unknown>> = [];
    if (combinedText) {
      parts.push({ type: 'text', text: combinedText });
    }
    for (const att of imageAtts) {
      parts.push({
        type: 'image_url',
        image_url: {
          url: `data:${att.mimeType || 'image/jpeg'};base64,${att.base64Data}`,
        },
      });
    }
    return { role: m.role, content: parts };
  });

  if (enableOpenRouterClaudeCache && openAiConversationMessages.length >= 2) {
    applySecondAnthropicCacheBreakpoint(openAiConversationMessages);
  }

  const body: Record<string, unknown> = {
    model: modelId,
    messages: [openAiSystemMsg, ...openAiConversationMessages],
    stream: streamEnabled,
    ...(streamEnabled && !options?.omitStreamOptions
      ? { stream_options: { include_usage: true } }
      : {}),
  };

  if (options?.tools && options.tools.length > 0 && !options?.stripTools) {
    body.tools = options.tools;
    if (options.toolChoice) {
      body.tool_choice = options.toolChoice;
    }
    if (options.parallelToolCalls === false) {
      body.parallel_tool_calls = false;
    }
  }

  if (
    options?.promptCacheKey &&
    options.promptCacheKey.trim().length > 0 &&
    !options?.stripPromptCacheKey &&
    supportsPromptCacheKey(url) &&
    !isRuntimePromptCacheKeyUnsupported(url)
  ) {
    body.prompt_cache_key = options.promptCacheKey.trim();
  }

  if (!isUnlimited) {
    if (useMaxCompletionTokens) {
      body.max_completion_tokens = profile.maxTokens;
    } else {
      body.max_tokens = profile.maxTokens;
    }
  }

  if (!suppressOpenAiReasoningSampling) {
    if (tempEnabled) {
      const maxTemp = CLAMP_TEMP_AT_ONE_MODEL_REGEX.test(modelId) ? 1 : 2;
      body.temperature = clamp(profile.temperature, 0, maxTemp);
    }
    if (topPEnabled) {
      body.top_p = clamp(profile.topP, 0, 1);
    }
    if (freqEnabled) {
      body.frequency_penalty = clamp(profile.frequencyPenalty, -2, 2);
    }
    if (presEnabled) {
      body.presence_penalty = clamp(profile.presencePenalty, -2, 2);
    }
  }

  if (!stripThinking) {
    if (isOfficialOpenAi && isReasoningModel) {
      if (reasoningEffort) {
        body.reasoning_effort = reasoningEffort;
      } else if (thinkingMode === 'enabled') {
        body.reasoning_effort = 'medium';
      }
    } else {
      if (thinkingMode === 'enabled') {
        body.enable_thinking = true;
      } else if (thinkingMode === 'disabled') {
        body.enable_thinking = false;
      }
      if (thinkingMode !== 'disabled' && thinkingBudget != null) {
        body.thinking_budget = thinkingBudget;
      }
      if (reasoningEffort) {
        body.reasoning_effort = reasoningEffort;
      }
    }
  }

  return { url, headers, body: mergeExtraBody(body, extraBody) };
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  if (!trimmed) return null;
  const secs = Number(trimmed);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.round(secs * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

function extractUpstreamErrorDetail(rawText: string, secrets?: string[]): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: string; code?: string | number; type?: string } | string;
      message?: string;
      detail?: string;
    };
    const msg =
      (typeof parsed.error === 'string' ? parsed.error : parsed.error?.message) ??
      parsed.message ??
      parsed.detail ??
      '';
    return redactSecrets(msg.trim(), secrets).slice(0, 320);
  } catch {
    return redactSecrets(trimmed, secrets).slice(0, 240);
  }
}

const OPENROUTER_AFFORD_REGEX = /requested up to\s+(\d+)\s*tokens?[^0-9]*can only afford\s+(\d+)/i;
const QUOTA_ERROR_REGEX =
  /insufficient[_ ]?(?:quota|balance|credits|funds)|credit balance is too low|exceeded your current quota|more credits|can only afford|billing|payment required/i;
const CONTEXT_LENGTH_REGEX =
  /context[_ ]?length|maximum context|too many tokens|prompt is too long|input is too long|token limit exceeded|reduce the length/i;
const MODEL_NOT_FOUND_REGEX =
  /model[_ ]?not[_ ]?found|model.*does not exist|invalid model|unknown model|no such model|is not found for api version/i;
const TIMEOUT_OR_NET_REGEX =
  /超时|timeout|timed out|etimedout|econnreset|econnrefused|enotfound|socket|network\s*error|aborted due to timeout/i;
const STREAM_OPTIONS_400_REGEX = /stream_options|include_usage/i;
const PROMPT_CACHE_KEY_400_REGEX = /prompt_cache_key/i;
const TOOLS_THINKING_CONFLICT_400_REGEX =
  /(?:tool|function).*(?:thinking|reasoner)|(?:thinking|reasoner).*(?:tool|function)/i;
const TOOLS_UNSUPPORTED_400_REGEX =
  /tool_choice|parallel_tool_calls|function_call|tools?\s+(?:not\s+supported|is\s+not\s+supported|unsupported|invalid|not\s+allowed)|does\s+not\s+support\s+tools/i;
const THINKING_PARAM_400_REGEX =
  /reasoning_effort|thinking_budget|enable_thinking|thinking/i;
const NATIVE_SEARCH_400_REGEX =
  /google_search|web_search|grounding|tools?\s+(?:not\s+supported|is\s+not\s+supported|unsupported|invalid)/i;

export function classifyAiError(
  err: unknown,
  context?: { proxyActive?: boolean },
): AiClassifiedError {
  const clientErr = err instanceof AiClientError ? err : null;
  const status = clientErr?.status;
  const isAbort =
    Boolean(clientErr?.isAbort) ||
    (err instanceof Error && err.name === 'AbortError');
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const rawDetail = clientErr?.rawDetail || '';
  const combined = `${rawDetail} ${rawMessage}`.trim();

  if (isAbort || clientErr?.category === 'abort') {
    return {
      category: 'abort',
      title: '已停止生成',
      detail: '本次请求已由用户取消。',
      status,
      retryable: false,
    };
  }

  const affordMatch = combined.match(OPENROUTER_AFFORD_REGEX);
  if (affordMatch) {
    const requested = affordMatch[1];
    const affordable = affordMatch[2];
    return {
      category: 'quota',
      title: '余额或可用 Token 额度不足',
      detail: `当前请求上限 ${requested} tokens，但账户余额仅够 ${affordable} tokens。请在配置中调低 Max Tokens 或充值后再试。`,
      status: status ?? 402,
      retryable: false,
      suggestOpenSettings: true,
    };
  }

  if (status === 402 || QUOTA_ERROR_REGEX.test(combined)) {
    return {
      category: 'quota',
      title: '账户余额或额度不足',
      detail: rawDetail || rawMessage || '上游返回余额或配额不足，请检查账户余额或调低 Max Tokens。',
      status,
      retryable: false,
      suggestOpenSettings: true,
    };
  }

  if (status === 401 || status === 403) {
    return {
      category: 'auth',
      title: `API Key 鉴权失败 (HTTP ${status})`,
      detail:
        rawDetail ||
        rawMessage ||
        'API Key 无效、已过期或缺少该模型的访问权限，请打开 API 配置核对密钥。',
      status,
      retryable: false,
      suggestOpenSettings: true,
    };
  }

  if (status === 429) {
    return {
      category: 'rate_limit',
      title: '触发上游速率限制 (HTTP 429)',
      detail: rawDetail || rawMessage || '当前请求过于频繁，请稍后重试或配置多 Key 轮询池。',
      status,
      retryable: true,
    };
  }

  if (CONTEXT_LENGTH_REGEX.test(combined)) {
    return {
      category: 'context_length',
      title: '上下文长度超过模型限制',
      detail:
        rawDetail ||
        rawMessage ||
        '当前对话上下文过长，建议点击「清除上下文」插入分割线或降低上下文深度。',
      status,
      retryable: false,
    };
  }

  if (status === 404 || MODEL_NOT_FOUND_REGEX.test(combined)) {
    return {
      category: 'model',
      title: status === 404 ? '模型或接口路径不存在 (HTTP 404)' : '模型名称不可用',
      detail:
        rawDetail ||
        rawMessage ||
        '请检查模型 ID 是否拼写正确，以及 Base URL 与所选协议是否匹配。',
      status,
      retryable: false,
      suggestOpenSettings: true,
    };
  }

  if (status === 400 || status === 422) {
    return {
      category: 'bad_request',
      title: `请求参数被上游拒绝 (HTTP ${status})`,
      detail:
        rawDetail ||
        rawMessage ||
        '请检查采样参数、思考参数、自定义请求头或 extra_body JSON 配置。',
      status,
      retryable: false,
      suggestOpenSettings: true,
    };
  }

  if (status === 408 || (status !== undefined && status >= 500)) {
    return {
      category: 'server',
      title: `上游服务暂时异常 (HTTP ${status})`,
      detail: rawDetail || rawMessage || 'AI 服务端暂时不可用，请稍后重试或配置备用模型自动切换。',
      status,
      retryable: true,
    };
  }

  if (clientErr?.category === 'network' || TIMEOUT_OR_NET_REGEX.test(combined)) {
    return {
      category: 'network',
      title: '网络连接失败或请求超时',
      detail: rawMessage || '无法连接到目标 AI 接口或等待首字超时，请检查网络或代理状态。',
      status,
      retryable: true,
    };
  }

  if (clientErr?.category === 'cors' || (clientErr?.isCorsLikely && !context?.proxyActive)) {
    return {
      category: 'cors',
      title: '浏览器跨域拦截 (CORS) 或地址不可达',
      detail:
        rawMessage ||
        '目标接口可能未开启浏览器 CORS 跨域头。请在 API 配置中核对 Base URL，或启用同源代理。',
      status,
      retryable: false,
      suggestOpenSettings: true,
    };
  }

  if (clientErr?.isCorsLikely && context?.proxyActive) {
    return {
      category: 'network',
      title: '同源代理连接失败',
      detail: rawMessage || '同源代理不可达或返回异常，请检查代理服务状态。',
      status,
      retryable: true,
    };
  }

  return {
    category: clientErr?.category ?? 'unknown',
    title: 'AI 请求失败',
    detail: rawDetail || rawMessage || '发生未知错误，请重试或检查配置。',
    status,
    retryable: false,
  };
}

function buildHttpError(
  status: number,
  rawBody: string,
  options?: { proxyActive?: boolean; secrets?: string[]; retryAfterMs?: number | null },
): AiClientError {
  const detail = extractUpstreamErrorDetail(rawBody, options?.secrets);
  const proxyTag = options?.proxyActive ? '代理/上游' : '服务端';
  const suffix = detail ? `（${proxyTag}返回：${detail}）` : '';

  let message: string;
  if (status === 400) {
    message = options?.proxyActive
      ? `代理或上游请求参数被拒绝 (HTTP 400)，请检查 Base URL、模型名与代理配置${suffix}`
      : `请求参数有误 (HTTP 400)，请核对模型名与配置参数${suffix}`;
  } else if (status === 401 || status === 403) {
    message = options?.proxyActive
      ? `鉴权失败或代理拒绝访问目标地址 (HTTP ${status})，请检查 API Key、模型权限或代理域名白名单${suffix}`
      : `API Key 无效或权限不足 (HTTP ${status})，请检查 API Key 是否填写正确及模型权限${suffix}`;
  } else if (status === 402) {
    message = `账户余额或 Token 额度不足 (HTTP 402)${suffix}`;
  } else if (status === 404) {
    message = options?.proxyActive
      ? `代理端点或上游接口不存在 (HTTP 404)，请核对代理路径与 Base URL / 模型名${suffix}`
      : `接口路径或模型名称有误 (HTTP 404)，请核对 Base URL 与模型名${suffix}`;
  } else if (status === 429) {
    message = `请求额度或频率受限 (HTTP 429)，请检查账户余额或稍后重试${suffix}`;
  } else if (status >= 500 || status === 408) {
    message = options?.proxyActive
      ? `代理或 AI 服务端暂时异常 (HTTP ${status})，请稍后重试或切换直连/其他模型${suffix}`
      : `AI 服务端暂时异常 (HTTP ${status})，请稍后重试或切换其他模型${suffix}`;
  } else {
    message = `请求失败 (HTTP ${status})${suffix}`;
  }

  const probe = new AiClientError(message, {
    status,
    rawDetail: detail,
    retryAfterMs: options?.retryAfterMs,
  });
  const classified = classifyAiError(probe, { proxyActive: options?.proxyActive });
  probe.category = classified.category;
  return probe;
}

const ANCHORED_THINK_TAGS = ['think', 'thought', 'reasoning'] as const;

export interface AnchoredThinkingExtractor {
  push: (chunk: string) => { text: string; reasoning: string };
  flush: () => { text: string; reasoning: string };
  disable: () => { text: string; reasoning: string };
}

/**
 * Clean-room anchored inline reasoning tag extractor.
 * Detects ONLY a leading `<think>...</think>`, `<thought>...</thought>`, or `<reasoning>...</reasoning>`
 * block at the very start of assistant output (handling arbitrary chunk splits across tag boundaries),
 * while leaving any literal `<think>` tags inside the answer body completely untouched.
 */
export function createAnchoredThinkingExtractor(): AnchoredThinkingExtractor {
  let state: 'detect_open' | 'in_think' | 'passthrough' = 'detect_open';
  let openBuffer = '';
  let thinkBuffer = '';
  let closeTag = '';
  let trimPostCloseNewline = false;

  const stripPostCloseNewline = (input: string): string => {
    if (!trimPostCloseNewline || !input) return input;
    let idx = 0;
    while (idx < input.length && (input[idx] === '\r' || input[idx] === '\n')) {
      idx++;
    }
    if (idx < input.length) {
      trimPostCloseNewline = false;
    }
    return input.slice(idx);
  };

  const processThinkBuffer = (): { text: string; reasoning: string } => {
    if (!thinkBuffer) return { text: '', reasoning: '' };
    const lowerBuf = thinkBuffer.toLowerCase();
    const closeIdx = lowerBuf.indexOf(closeTag);
    if (closeIdx !== -1) {
      const reasoningPart = thinkBuffer.slice(0, closeIdx);
      const afterClose = thinkBuffer.slice(closeIdx + closeTag.length);
      thinkBuffer = '';
      state = 'passthrough';
      trimPostCloseNewline = true;
      return {
        reasoning: reasoningPart,
        text: stripPostCloseNewline(afterClose),
      };
    }

    // Hold back the longest suffix that could be a partial prefix of `closeTag`
    const maxHold = Math.min(thinkBuffer.length, closeTag.length - 1);
    let holdLen = 0;
    for (let len = maxHold; len >= 1; len--) {
      if (lowerBuf.endsWith(closeTag.slice(0, len))) {
        holdLen = len;
        break;
      }
    }
    const emit = thinkBuffer.slice(0, thinkBuffer.length - holdLen);
    thinkBuffer = thinkBuffer.slice(thinkBuffer.length - holdLen);
    return { text: '', reasoning: emit };
  };

  return {
    push(chunk: string): { text: string; reasoning: string } {
      if (!chunk) return { text: '', reasoning: '' };

      if (state === 'passthrough') {
        return { text: stripPostCloseNewline(chunk), reasoning: '' };
      }

      if (state === 'in_think') {
        thinkBuffer += chunk;
        return processThinkBuffer();
      }

      // state === 'detect_open'
      openBuffer += chunk;
      const trimmedStart = openBuffer.replace(/^[\s\uFEFF]+/, '');
      if (!trimmedStart) {
        return { text: '', reasoning: '' };
      }

      if (!trimmedStart.startsWith('<')) {
        const out = openBuffer;
        openBuffer = '';
        state = 'passthrough';
        return { text: out, reasoning: '' };
      }

      const lower = trimmedStart.toLowerCase();
      for (const tag of ANCHORED_THINK_TAGS) {
        const fullOpen = `<${tag}>`;
        if (lower.startsWith(fullOpen)) {
          closeTag = `</${tag}>`;
          const rest = trimmedStart.slice(fullOpen.length);
          openBuffer = '';
          state = 'in_think';
          thinkBuffer = rest;
          return processThinkBuffer();
        }
      }

      // Check if `lower` is still a valid prefix of any supported opening tag
      const isPrefix = ANCHORED_THINK_TAGS.some((tag) => `<${tag}>`.startsWith(lower));
      if (isPrefix) {
        return { text: '', reasoning: '' };
      }

      const out = openBuffer;
      openBuffer = '';
      state = 'passthrough';
      return { text: out, reasoning: '' };
    },

    flush(): { text: string; reasoning: string } {
      if (state === 'detect_open') {
        const out = openBuffer;
        openBuffer = '';
        state = 'passthrough';
        return { text: out, reasoning: '' };
      }
      if (state === 'in_think') {
        const out = thinkBuffer;
        thinkBuffer = '';
        state = 'passthrough';
        return { text: '', reasoning: out };
      }
      return { text: '', reasoning: '' };
    },

    disable(): { text: string; reasoning: string } {
      if (state === 'detect_open') {
        const out = openBuffer;
        openBuffer = '';
        state = 'passthrough';
        return { text: out, reasoning: '' };
      }
      // BUG-09 FIX: Never drop buffered inline reasoning when native reasoning arrives mid-block
      if (state === 'in_think') {
        const out = thinkBuffer;
        thinkBuffer = '';
        state = 'passthrough';
        return { text: '', reasoning: out };
      }
      state = 'passthrough';
      return { text: '', reasoning: '' };
    },
  };
}

export interface ToolCallDeltaChunk {
  index: number;
  id?: string;
  type?: 'function';
  name?: string;
  argumentsDelta?: string;
}

export interface ExtractedPayloadChunk {
  text: string;
  reasoning: string;
  streamError?: string;
  webCitations?: AiWebCitationRef[];
  toolCallDeltas?: ToolCallDeltaChunk[];
  finishReason?: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    cachedInputTokens?: number;
    cacheWriteTokens?: number;
  };
}

/**
 * Robust cross-provider `delta.tool_calls` accumulator (EGM E6):
 * - Aggregates by `index ?? 0`
 * - Latches first non-empty `id` so subsequent empty chunks never overwrite it
 * - Deduplicates repeated `function.name` chunks (Ollama/proxy quirks)
 * - Enforces 4096-byte cap per tool call arguments buffer
 */
export class ToolCallDeltaAggregator {
  private readonly slots = new Map<
    number,
    { id: string; name: string; arguments: string; argsTruncated: boolean }
  >();

  push(deltas?: readonly ToolCallDeltaChunk[]): void {
    if (!deltas || deltas.length === 0) return;
    for (const d of deltas) {
      const idx =
        typeof d.index === 'number' && Number.isFinite(d.index) && d.index >= 0
          ? Math.floor(d.index)
          : 0;
      let slot = this.slots.get(idx);
      if (!slot) {
        slot = { id: '', name: '', arguments: '', argsTruncated: false };
        this.slots.set(idx, slot);
      }
      if (!slot.id && typeof d.id === 'string' && d.id.trim().length > 0) {
        slot.id = d.id.trim();
      }
      if (typeof d.name === 'string' && d.name.length > 0) {
        const trimmedName = d.name.trim();
        if (!slot.name) {
          slot.name = trimmedName;
        } else if (trimmedName === slot.name || slot.name.endsWith(trimmedName)) {
          // Proxy/Ollama repeated full function name on subsequent chunks; ignore duplicate
        } else if (trimmedName.startsWith(slot.name)) {
          slot.name = trimmedName;
        } else {
          const combined = `${slot.name}${d.name}`;
          const half = combined.length / 2;
          if (
            combined.length % 2 === 0 &&
            combined.slice(0, half) === combined.slice(half)
          ) {
            slot.name = combined.slice(0, half);
          } else {
            slot.name = combined.slice(0, 64);
          }
        }
      }
      if (typeof d.argumentsDelta === 'string' && d.argumentsDelta.length > 0 && !slot.argsTruncated) {
        const remaining = MAX_TOOL_ARGS_BYTES - slot.arguments.length;
        if (remaining <= 0) {
          slot.argsTruncated = true;
        } else if (d.argumentsDelta.length > remaining) {
          slot.arguments += d.argumentsDelta.slice(0, remaining);
          slot.argsTruncated = true;
        } else {
          slot.arguments += d.argumentsDelta;
        }
      }
    }
  }

  hasCalls(): boolean {
    for (const slot of this.slots.values()) {
      if (slot.name.trim().length > 0) return true;
    }
    return false;
  }

  finalize(): AiToolCall[] {
    const ordered = Array.from(this.slots.entries()).sort((a, b) => a[0] - b[0]);
    const out: AiToolCall[] = [];
    for (const [idx, slot] of ordered) {
      const cleanName = slot.name.trim();
      if (!cleanName) continue;
      out.push({
        id: slot.id || `call_${idx}`,
        type: 'function',
        function: {
          name: cleanName,
          arguments: slot.arguments,
        },
      });
    }
    return out;
  }
}

/**
 * Safely parses `tool_call.function.arguments`, tolerating double-encoded JSON strings
 * and gracefully returning `null` on malformed JSON.
 */
export function parseToolCallArgumentsSafe(rawArgs: string): Record<string, unknown> | null {
  if (typeof rawArgs !== 'string') return null;
  const trimmed = rawArgs.trim();
  if (!trimmed) return {};
  try {
    let parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === 'string') {
      const inner = parsed.trim();
      if (inner.startsWith('{') && inner.endsWith('}')) {
        parsed = JSON.parse(inner);
      }
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function normalizeNativeCitationEntry(
  rawUrl: unknown,
  rawTitle: unknown,
  rawSnippet: unknown,
  provider: AiWebCitationProvider,
): AiWebCitationRef | null {
  const safeUrl = sanitizePublicHttpUrl(rawUrl);
  if (!safeUrl) return null;
  let domain = '';
  try {
    domain = new URL(safeUrl).hostname.replace(/^www\./i, '').slice(0, 80);
  } catch {
    domain = '';
  }
  const title =
    typeof rawTitle === 'string' && rawTitle.trim() ? rawTitle.trim().slice(0, 160) : domain || safeUrl;
  const snippet =
    typeof rawSnippet === 'string' ? rawSnippet.replace(/\s+/g, ' ').trim().slice(0, 320) : '';
  return {
    num: 1,
    title,
    url: safeUrl,
    domain,
    snippet,
    provider,
  };
}

function mergeWebCitations(
  target: AiWebCitationRef[],
  seenUrls: Set<string>,
  incoming?: readonly AiWebCitationRef[],
): void {
  if (!incoming || incoming.length === 0) return;
  for (const c of incoming) {
    if (target.length >= 16) break;
    if (seenUrls.has(c.url)) continue;
    seenUrls.add(c.url);
    target.push({ ...c, num: target.length + 1 });
  }
}

function asNonNegTokenNumber(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : undefined;
}

export function extractFromJsonPayload(
  provider: AiProfile['provider'],
  payload: unknown,
): ExtractedPayloadChunk {
  if (!payload || typeof payload !== 'object') {
    return { text: '', reasoning: '' };
  }

  // Gemini non-streaming responses may be an array of chunks
  if (Array.isArray(payload)) {
    let text = '';
    let reasoning = '';
    let usage: ExtractedPayloadChunk['usage'];
    const webCitations: AiWebCitationRef[] = [];
    const seenUrls = new Set<string>();
    for (const item of payload) {
      const part = extractFromJsonPayload(provider, item);
      text += part.text;
      reasoning += part.reasoning;
      mergeWebCitations(webCitations, seenUrls, part.webCitations);
      if (part.usage) {
        usage = { ...usage, ...part.usage };
      }
      if (part.streamError) {
        return {
          text,
          reasoning,
          streamError: part.streamError,
          usage,
          ...(webCitations.length > 0 ? { webCitations } : {}),
        };
      }
    }
    return {
      text,
      reasoning,
      ...(usage ? { usage } : {}),
      ...(webCitations.length > 0 ? { webCitations } : {}),
    };
  }

  const obj = payload as Record<string, unknown>;

  if (obj.type === 'error' && obj.error && typeof obj.error === 'object') {
    const errObj = obj.error as { message?: string };
    return { text: '', reasoning: '', streamError: errObj.message || '上游流式返回错误' };
  }

  if (provider === 'openai-responses') {
    if (obj.type === 'response.failed') {
      const resp = obj.response as { error?: { message?: string } } | undefined;
      return {
        text: '',
        reasoning: '',
        streamError: resp?.error?.message || 'OpenAI Responses 流式响应失败',
      };
    }
    if (obj.type === 'response.output_text.delta') {
      return {
        text: typeof obj.delta === 'string' ? obj.delta : '',
        reasoning: '',
      };
    }
    if (
      obj.type === 'response.reasoning_summary_text.delta' ||
      obj.type === 'response.reasoning_text.delta'
    ) {
      return {
        text: '',
        reasoning: typeof obj.delta === 'string' ? obj.delta : '',
      };
    }
    if (obj.type === 'response.output_text.annotation.added') {
      const ann = obj.annotation as
        | { type?: string; url?: string; title?: string }
        | undefined;
      if (ann?.type === 'url_citation') {
        const cit = normalizeNativeCitationEntry(ann.url, ann.title, '', 'native_openai');
        if (cit) return { text: '', reasoning: '', webCitations: [cit] };
      }
      return { text: '', reasoning: '' };
    }
    if (obj.type === 'response.completed') {
      const resp = obj.response as
        | {
            output?: Array<Record<string, unknown>>;
            usage?: {
              input_tokens?: number;
              output_tokens?: number;
              input_tokens_details?: { cached_tokens?: number };
            };
          }
        | undefined;
      const webCitations: AiWebCitationRef[] = [];
      const seenUrls = new Set<string>();
      for (const item of resp?.output ?? []) {
        if (item?.type === 'message' && Array.isArray(item.content)) {
          for (const part of item.content as Array<{
            annotations?: Array<{ type?: string; url?: string; title?: string }>;
          }>) {
            for (const ann of part.annotations ?? []) {
              if (ann?.type === 'url_citation') {
                const cit = normalizeNativeCitationEntry(ann.url, ann.title, '', 'native_openai');
                if (cit) mergeWebCitations(webCitations, seenUrls, [cit]);
              }
            }
          }
        }
      }
      const u = resp?.usage;
      const inputTokens = asNonNegTokenNumber(u?.input_tokens);
      const outputTokens = asNonNegTokenNumber(u?.output_tokens);
      const cachedInputTokens = asNonNegTokenNumber(u?.input_tokens_details?.cached_tokens);
      const usage =
        inputTokens !== undefined || outputTokens !== undefined || cachedInputTokens !== undefined
          ? {
              ...(inputTokens !== undefined ? { promptTokens: inputTokens } : {}),
              ...(outputTokens !== undefined ? { completionTokens: outputTokens } : {}),
              ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
            }
          : undefined;
      return {
        text: '',
        reasoning: '',
        ...(usage ? { usage } : {}),
        ...(webCitations.length > 0 ? { webCitations } : {}),
      };
    }

    // Non-streaming Responses API JSON payload
    let text = typeof obj.output_text === 'string' ? obj.output_text : '';
    let reasoning = '';
    const webCitations: AiWebCitationRef[] = [];
    const seenUrls = new Set<string>();
    if (Array.isArray(obj.output)) {
      let collectedText = '';
      for (const item of obj.output as Array<Record<string, unknown>>) {
        if (!item || typeof item !== 'object') continue;
        if (item.type === 'message' && Array.isArray(item.content)) {
          for (const part of item.content as Array<{
            type?: string;
            text?: string;
            annotations?: Array<{ type?: string; url?: string; title?: string }>;
          }>) {
            if (
              (part.type === 'output_text' || part.type === 'text') &&
              typeof part.text === 'string'
            ) {
              collectedText += part.text;
            }
            for (const ann of part.annotations ?? []) {
              if (ann?.type === 'url_citation') {
                const cit = normalizeNativeCitationEntry(ann.url, ann.title, '', 'native_openai');
                if (cit) mergeWebCitations(webCitations, seenUrls, [cit]);
              }
            }
          }
        } else if (item.type === 'reasoning') {
          const summaryArr = Array.isArray(item.summary)
            ? (item.summary as Array<{ text?: string }>)
            : [];
          for (const part of summaryArr) {
            if (typeof part?.text === 'string') reasoning += part.text;
          }
          const contentArr = Array.isArray(item.content)
            ? (item.content as Array<{ text?: string }>)
            : [];
          for (const part of contentArr) {
            if (typeof part?.text === 'string') reasoning += part.text;
          }
        }
      }
      if (!text && collectedText) {
        text = collectedText;
      }
    }
    const rawUsage = obj.usage as
      | {
          input_tokens?: number;
          output_tokens?: number;
          input_tokens_details?: { cached_tokens?: number };
        }
      | undefined;
    const inputTokens = asNonNegTokenNumber(rawUsage?.input_tokens);
    const outputTokens = asNonNegTokenNumber(rawUsage?.output_tokens);
    const cachedInputTokens = asNonNegTokenNumber(rawUsage?.input_tokens_details?.cached_tokens);
    const usage =
      inputTokens !== undefined || outputTokens !== undefined || cachedInputTokens !== undefined
        ? {
            ...(inputTokens !== undefined ? { promptTokens: inputTokens } : {}),
            ...(outputTokens !== undefined ? { completionTokens: outputTokens } : {}),
            ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
          }
        : undefined;
    return {
      text,
      reasoning,
      ...(usage ? { usage } : {}),
      ...(webCitations.length > 0 ? { webCitations } : {}),
    };
  }

  if (provider === 'gemini') {
    const candidates = obj.candidates as
      | Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          groundingMetadata?: {
            groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
          };
        }>
      | undefined;
    const firstCand = candidates?.[0];
    const parts = firstCand?.content?.parts ?? [];
    let text = '';
    let reasoning = '';
    for (const part of parts) {
      if (typeof part.text !== 'string') continue;
      if (part.thought) reasoning += part.text;
      else text += part.text;
    }
    const webCitations: AiWebCitationRef[] = [];
    const seenUrls = new Set<string>();
    for (const gChunk of firstCand?.groundingMetadata?.groundingChunks ?? []) {
      if (gChunk?.web?.uri) {
        const cit = normalizeNativeCitationEntry(
          gChunk.web.uri,
          gChunk.web.title,
          '',
          'native_gemini',
        );
        if (cit) mergeWebCitations(webCitations, seenUrls, [cit]);
      }
    }
    const meta = obj.usageMetadata as
      | {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          cachedContentTokenCount?: number;
        }
      | undefined;
    const promptTokens = asNonNegTokenNumber(meta?.promptTokenCount);
    const completionTokens = asNonNegTokenNumber(meta?.candidatesTokenCount);
    const cachedInputTokens = asNonNegTokenNumber(meta?.cachedContentTokenCount);
    const usage =
      promptTokens !== undefined ||
      completionTokens !== undefined ||
      cachedInputTokens !== undefined
        ? {
            ...(promptTokens !== undefined ? { promptTokens } : {}),
            ...(completionTokens !== undefined ? { completionTokens } : {}),
            ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
          }
        : undefined;
    return {
      text,
      reasoning,
      ...(usage ? { usage } : {}),
      ...(webCitations.length > 0 ? { webCitations } : {}),
    };
  }

  if (provider === 'anthropic') {
    const parseAnthropicUsage = (
      u:
        | {
            input_tokens?: number;
            output_tokens?: number;
            cache_read_input_tokens?: number;
            cache_creation_input_tokens?: number;
          }
        | undefined,
    ): ExtractedPayloadChunk['usage'] => {
      if (!u) return undefined;
      const rawInput = asNonNegTokenNumber(u.input_tokens);
      const outputTokens = asNonNegTokenNumber(u.output_tokens);
      const cacheRead = asNonNegTokenNumber(u.cache_read_input_tokens);
      const cacheWrite = asNonNegTokenNumber(u.cache_creation_input_tokens);
      const hasInputPart =
        rawInput !== undefined || cacheRead !== undefined || cacheWrite !== undefined;
      const totalPromptTokens = hasInputPart
        ? (rawInput ?? 0) + (cacheRead ?? 0) + (cacheWrite ?? 0)
        : undefined;
      if (
        totalPromptTokens === undefined &&
        outputTokens === undefined &&
        cacheRead === undefined &&
        cacheWrite === undefined
      ) {
        return undefined;
      }
      return {
        ...(totalPromptTokens !== undefined ? { promptTokens: totalPromptTokens } : {}),
        ...(outputTokens !== undefined ? { completionTokens: outputTokens } : {}),
        ...(cacheRead !== undefined ? { cachedInputTokens: cacheRead } : {}),
        ...(cacheWrite !== undefined ? { cacheWriteTokens: cacheWrite } : {}),
      };
    };

    if (obj.type === 'message_start') {
      const msg = obj.message as
        | {
            usage?: {
              input_tokens?: number;
              output_tokens?: number;
              cache_read_input_tokens?: number;
              cache_creation_input_tokens?: number;
            };
          }
        | undefined;
      const usage = parseAnthropicUsage(msg?.usage);
      return { text: '', reasoning: '', ...(usage ? { usage } : {}) };
    }
    if (obj.type === 'message_delta') {
      const u = obj.usage as
        | {
            input_tokens?: number;
            output_tokens?: number;
            cache_read_input_tokens?: number;
            cache_creation_input_tokens?: number;
          }
        | undefined;
      const usage = parseAnthropicUsage(u);
      return { text: '', reasoning: '', ...(usage ? { usage } : {}) };
    }
    // Streaming delta event
    if (obj.type === 'content_block_delta' && obj.delta && typeof obj.delta === 'object') {
      const delta = obj.delta as {
        type?: string;
        text?: string;
        thinking?: string;
        citation?: { type?: string; url?: string; title?: string; cited_text?: string };
      };
      if (delta.type === 'text_delta' && typeof delta.text === 'string') {
        return { text: delta.text, reasoning: '' };
      }
      if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
        return { text: '', reasoning: delta.thinking };
      }
      if (
        delta.type === 'citations_delta' &&
        delta.citation?.type === 'web_search_result_location'
      ) {
        const cit = normalizeNativeCitationEntry(
          delta.citation.url,
          delta.citation.title,
          delta.citation.cited_text,
          'native_anthropic',
        );
        if (cit) return { text: '', reasoning: '', webCitations: [cit] };
      }
      return { text: '', reasoning: '' };
    }
    if (obj.type === 'content_block_start' && obj.content_block && typeof obj.content_block === 'object') {
      const blk = obj.content_block as {
        type?: string;
        content?: Array<{ type?: string; url?: string; title?: string }>;
      };
      if (blk.type === 'web_search_tool_result' && Array.isArray(blk.content)) {
        const webCitations: AiWebCitationRef[] = [];
        const seenUrls = new Set<string>();
        for (const item of blk.content) {
          if (item?.type === 'web_search_result' && item.url) {
            const cit = normalizeNativeCitationEntry(
              item.url,
              item.title,
              '',
              'native_anthropic',
            );
            if (cit) mergeWebCitations(webCitations, seenUrls, [cit]);
          }
        }
        if (webCitations.length > 0) return { text: '', reasoning: '', webCitations };
      }
      return { text: '', reasoning: '' };
    }
    // Non-streaming JSON response
    if (Array.isArray(obj.content)) {
      let text = '';
      let reasoning = '';
      const webCitations: AiWebCitationRef[] = [];
      const seenUrls = new Set<string>();
      for (const blk of obj.content as Array<{
        type?: string;
        text?: string;
        thinking?: string;
        citations?: Array<{ type?: string; url?: string; title?: string; cited_text?: string }>;
        content?: Array<{ type?: string; url?: string; title?: string }>;
      }>) {
        if (blk.type === 'text' && typeof blk.text === 'string') text += blk.text;
        if (blk.type === 'thinking' && typeof blk.thinking === 'string') reasoning += blk.thinking;
        for (const c of blk.citations ?? []) {
          if (c?.type === 'web_search_result_location' && c.url) {
            const cit = normalizeNativeCitationEntry(
              c.url,
              c.title,
              c.cited_text,
              'native_anthropic',
            );
            if (cit) mergeWebCitations(webCitations, seenUrls, [cit]);
          }
        }
        if (blk.type === 'web_search_tool_result' && Array.isArray(blk.content)) {
          for (const item of blk.content) {
            if (item?.type === 'web_search_result' && item.url) {
              const cit = normalizeNativeCitationEntry(
                item.url,
                item.title,
                '',
                'native_anthropic',
              );
              if (cit) mergeWebCitations(webCitations, seenUrls, [cit]);
            }
          }
        }
      }
      const u = obj.usage as
        | {
            input_tokens?: number;
            output_tokens?: number;
            cache_read_input_tokens?: number;
            cache_creation_input_tokens?: number;
          }
        | undefined;
      const usage = parseAnthropicUsage(u);
      return {
        text,
        reasoning,
        ...(usage ? { usage } : {}),
        ...(webCitations.length > 0 ? { webCitations } : {}),
      };
    }
    return { text: '', reasoning: '' };
  }

  // OpenAI-compatible (streaming delta or non-streaming message)
  const rawUsage = obj.usage as
    | {
        prompt_tokens?: number;
        completion_tokens?: number;
        input_tokens?: number;
        output_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number };
        prompt_cache_hit_tokens?: number;
        cache_creation_input_tokens?: number;
      }
    | undefined;
  const promptTokens =
    asNonNegTokenNumber(rawUsage?.prompt_tokens) ?? asNonNegTokenNumber(rawUsage?.input_tokens);
  const completionTokens =
    asNonNegTokenNumber(rawUsage?.completion_tokens) ??
    asNonNegTokenNumber(rawUsage?.output_tokens);
  const cachedInputTokens =
    asNonNegTokenNumber(rawUsage?.prompt_tokens_details?.cached_tokens) ??
    asNonNegTokenNumber(rawUsage?.prompt_cache_hit_tokens);
  const cacheWriteTokens = asNonNegTokenNumber(rawUsage?.cache_creation_input_tokens);
  const usage =
    promptTokens !== undefined ||
    completionTokens !== undefined ||
    cachedInputTokens !== undefined ||
    cacheWriteTokens !== undefined
      ? {
          ...(promptTokens !== undefined ? { promptTokens } : {}),
          ...(completionTokens !== undefined ? { completionTokens } : {}),
          ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
          ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
        }
      : undefined;

  const choices = obj.choices as
    | Array<{
        finish_reason?: string | null;
        delta?: {
          content?: string;
          reasoning_content?: string;
          reasoning?: string;
          tool_calls?: Array<{
            index?: number;
            id?: string;
            type?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
        message?: {
          content?: string;
          reasoning_content?: string;
          reasoning?: string;
          tool_calls?: Array<{
            index?: number;
            id?: string;
            type?: string;
            function?: { name?: string; arguments?: string };
          }>;
        };
      }>
    | undefined;
  const first = choices?.[0];
  if (!first) return { text: '', reasoning: '', ...(usage ? { usage } : {}) };

  const finishReason =
    typeof first.finish_reason === 'string' && first.finish_reason.trim().length > 0
      ? first.finish_reason.trim()
      : undefined;

  const parseRawToolCalls = (
    rawCalls?: Array<{
      index?: number;
      id?: string;
      type?: string;
      function?: { name?: string; arguments?: string };
    }>,
  ): ToolCallDeltaChunk[] | undefined => {
    if (!Array.isArray(rawCalls) || rawCalls.length === 0) return undefined;
    const out: ToolCallDeltaChunk[] = [];
    for (let i = 0; i < rawCalls.length; i++) {
      const tc = rawCalls[i];
      if (!tc || typeof tc !== 'object') continue;
      out.push({
        index: typeof tc.index === 'number' && Number.isFinite(tc.index) ? tc.index : i,
        ...(typeof tc.id === 'string' && tc.id ? { id: tc.id } : {}),
        type: 'function',
        ...(typeof tc.function?.name === 'string' && tc.function.name
          ? { name: tc.function.name }
          : {}),
        ...(typeof tc.function?.arguments === 'string' && tc.function.arguments
          ? { argumentsDelta: tc.function.arguments }
          : {}),
      });
    }
    return out.length > 0 ? out : undefined;
  };

  if (first.delta) {
    const toolCallDeltas = parseRawToolCalls(first.delta.tool_calls);
    return {
      text: typeof first.delta.content === 'string' ? first.delta.content : '',
      reasoning:
        typeof first.delta.reasoning_content === 'string'
          ? first.delta.reasoning_content
          : typeof first.delta.reasoning === 'string'
            ? first.delta.reasoning
            : '',
      ...(toolCallDeltas ? { toolCallDeltas } : {}),
      ...(finishReason ? { finishReason } : {}),
      ...(usage ? { usage } : {}),
    };
  }

  if (first.message) {
    const toolCallDeltas = parseRawToolCalls(first.message.tool_calls);
    return {
      text: typeof first.message.content === 'string' ? first.message.content : '',
      reasoning:
        typeof first.message.reasoning_content === 'string'
          ? first.message.reasoning_content
          : typeof first.message.reasoning === 'string'
            ? first.message.reasoning
            : '',
      ...(toolCallDeltas ? { toolCallDeltas } : {}),
      ...(finishReason ? { finishReason } : {}),
      ...(usage ? { usage } : {}),
    };
  }

  return {
    text: '',
    reasoning: '',
    ...(finishReason ? { finishReason } : {}),
    ...(usage ? { usage } : {}),
  };
}

function isKeepalivePayload(payload: string): boolean {
  if (!payload) return true;
  if (payload === '[DONE]') return true;
  const lower = payload.toLowerCase();
  if (lower === 'keepalive' || lower === 'ping' || lower === ': keepalive') return true;
  if (payload.startsWith(':')) return true;
  return false;
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    if (signal?.aborted) {
      return Promise.reject(new AiClientError('已停止生成', { isAbort: true, category: 'abort' }));
    }
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiClientError('已停止生成', { isAbort: true, category: 'abort' }));
      return;
    }
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      reject(new AiClientError('已停止生成', { isAbort: true, category: 'abort' }));
    };
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// BUG-18 FIX: Single authoritative bilingual token estimator shared with context-metrics.ts
function estimateTokensFromText(text: string): number {
  return estimateTextTokens(text);
}

function computeBackoffDelayMs(
  attempt: number,
  retryAfterMs: number | null | undefined,
  override?: StreamAiChatOptions['retryDelayMs'],
): number {
  if (typeof override === 'function') {
    return Math.max(0, override(attempt, retryAfterMs));
  }
  if (typeof override === 'number' && Number.isFinite(override)) {
    return Math.max(0, override);
  }
  if (retryAfterMs != null && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.min(8000, Math.max(300, Math.round(retryAfterMs)));
  }
  const exp = 500 * Math.pow(2, Math.max(0, attempt - 1));
  return Math.min(8000, Math.max(300, Math.round(exp)));
}

function isRetryableNetworkException(err: unknown, proxyActive: boolean): {
  isNetworkRetryable: boolean;
  isCorsLikely: boolean;
} {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (TIMEOUT_OR_NET_REGEX.test(msg)) {
    return { isNetworkRetryable: true, isCorsLikely: false };
  }
  if (proxyActive) {
    return { isNetworkRetryable: true, isCorsLikely: true };
  }
  const browserCorsLike =
    typeof window !== 'undefined' &&
    /failed to fetch|load failed|networkerror when attempting to fetch/i.test(msg);
  if (browserCorsLike) {
    return { isNetworkRetryable: false, isCorsLikely: true };
  }
  return { isNetworkRetryable: true, isCorsLikely: false };
}

export async function streamAiChat(options: StreamAiChatOptions): Promise<StreamAiChatResult> {
  const {
    profile,
    useCorsProxy,
    corsProxyUrl,
    systemPrompt,
    messages,
    signal: externalSignal,
    onToken,
    onReasoningToken,
    fallbackProfile,
    onTransportEvent,
    apiKeyOverride,
    enableNativeSearch,
    tools,
    toolChoice,
    parallelToolCalls,
    promptCacheKey,
    onPayloadTrimmedWarning,
    extraSecrets,
    retryDelayMs,
  } = options;

  const overallStartedAt = performance.now();
  const proxyActive = Boolean(useCorsProxy && isHttpOrigin());
  let validatedProxyUrl = '';
  if (proxyActive) {
    const checkedProxy = validateCorsProxyUrl(corsProxyUrl?.trim() || DEFAULT_CORS_PROXY_URL);
    if (!checkedProxy.ok) {
      throw new AiClientError(checkedProxy.error, { category: 'bad_request' });
    }
    validatedProxyUrl = checkedProxy.url;
  }

  let emittedAnyOutput = false;
  let retryAttempts = 0;

  const executeSingleAttempt = async (params: {
    targetProfile: AiProfile;
    apiKey: string;
    keyLabel?: string;
    stripThinking: boolean;
    omitStreamOptions: boolean;
    stripNativeSearch: boolean;
    stripTools: boolean;
    stripPromptCacheKey: boolean;
    timeoutMs: number;
    usedFallback: boolean;
  }): Promise<StreamAiChatResult> => {
    const {
      targetProfile,
      apiKey,
      keyLabel,
      stripThinking,
      omitStreamOptions,
      stripNativeSearch,
      stripTools,
      stripPromptCacheKey,
      timeoutMs,
      usedFallback,
    } = params;
    const customHeadersCheck = parseCustomHeadersJson(targetProfile.customHeadersJson ?? '');
    const secrets = [
      ...collectProfileSecrets(
        targetProfile,
        apiKey,
        customHeadersCheck.ok ? customHeadersCheck.value : null,
      ),
      ...(extraSecrets ?? []),
    ];

    const previewEndpoint = resolveProviderEndpointUrl({
      provider: targetProfile.provider,
      baseUrl: targetProfile.baseUrl,
      model: targetProfile.model,
      operation: 'chat',
      stream: targetProfile.streamEnabled !== false,
    });
    const endpointKey = previewEndpoint.ok ? previewEndpoint.url : '';
    const effectiveOmitStreamOptions =
      omitStreamOptions ||
      (endpointKey !== '' && STREAM_OPTIONS_UNSUPPORTED_ENDPOINTS.has(endpointKey));

    const buildReqForMessages = (msgs: AiChatMessage[]) =>
      buildProviderRequest(targetProfile, systemPrompt, msgs, {
        apiKeyOverride: apiKey,
        stripThinking,
        omitStreamOptions: effectiveOmitStreamOptions,
        enableNativeSearch: Boolean(enableNativeSearch),
        stripNativeSearch,
        tools,
        toolChoice,
        parallelToolCalls,
        stripTools,
        promptCacheKey,
        stripPromptCacheKey,
      });

    let workingMessages = messages;
    let built = buildReqForMessages(workingMessages);
    let serializedBody = JSON.stringify(built.body);

    // EGM E6: Client-side 3.5 MiB precheck before hitting Cloudflare 4 MiB proxy limit
    if (proxyActive && serializedBody.length > PROXY_HARD_PAYLOAD_LIMIT_BYTES) {
      const originalBytes = serializedBody.length;
      let strippedImages = 0;
      const clonedMessages = workingMessages.map((m) => ({
        ...m,
        ...(m.attachments ? { attachments: m.attachments.map((a) => ({ ...a })) } : {}),
      }));
      for (let i = 0; i < clonedMessages.length && serializedBody.length > PROXY_HARD_PAYLOAD_LIMIT_BYTES; i++) {
        const atts = clonedMessages[i].attachments;
        if (!atts || atts.length === 0) continue;
        let removedAny = false;
        for (let a = 0; a < atts.length; a++) {
          if (atts[a].base64Data) {
            delete atts[a].base64Data;
            strippedImages++;
            removedAny = true;
          }
        }
        if (removedAny) {
          built = buildReqForMessages(clonedMessages);
          serializedBody = JSON.stringify(built.body);
        }
      }
      if (strippedImages > 0) {
        workingMessages = clonedMessages;
        onPayloadTrimmedWarning?.({
          originalBytes,
          trimmedBytes: serializedBody.length,
          strippedImages,
        });
      }
      if (serializedBody.length > PROXY_HARD_PAYLOAD_LIMIT_BYTES) {
        throw new AiClientError(
          '当前请求体积超过同源代理 3.5 MiB 上限，请先执行 /compact 压缩历史上下文或移除大附件后重试。',
          { category: 'context_length' },
        );
      }
    }
    const useStreamingProxyEnvelope =
      proxyActive && serializedBody.length > PROXY_STREAMING_THRESHOLD_BYTES;

    const fetchUrl = proxyActive ? validatedProxyUrl : built.url;
    const fetchHeaders: Record<string, string> = proxyActive
      ? useStreamingProxyEnvelope
        ? {
            'Content-Type': 'application/json',
            'X-SK-Proxy-Target': built.url,
            'X-SK-Proxy-Method': 'POST',
            'X-SK-Proxy-Headers': serializeAsciiSafeJsonHeader(built.headers),
          }
        : { 'Content-Type': 'application/json' }
      : built.headers;
    const fetchBody = proxyActive
      ? useStreamingProxyEnvelope
        ? serializedBody
        : JSON.stringify({
            url: built.url,
            headers: built.headers,
            body: serializedBody,
          })
      : serializedBody;

    const controller = new AbortController();
    let timedOut = false;
    let userAborted = false;

    const onExternalAbort = () => {
      userAborted = true;
      controller.abort();
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        throw new AiClientError('已停止生成', { isAbort: true, category: 'abort' });
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const timer = globalThis.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    let response: Response;
    try {
      response = await fetch(fetchUrl, {
        method: 'POST',
        headers: fetchHeaders,
        body: fetchBody,
        signal: controller.signal,
      });
    } catch (err) {
      globalThis.clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);

      if (userAborted) {
        throw new AiClientError('已停止生成', { isAbort: true, category: 'abort' });
      }
      if (timedOut) {
        throw new AiClientError('请求超时，请检查网络连接、Base URL 或模型服务响应速度', {
          category: 'network',
        });
      }

      const msg = redactSecrets(err instanceof Error ? err.message : String(err), secrets);
      const { isNetworkRetryable, isCorsLikely } = isRetryableNetworkException(err, proxyActive);
      const hint = proxyActive
        ? '同源代理请求失败，请确认当前部署站点已启用代理服务，且目标 Base URL 可访问。'
        : isCorsLikely
          ? isHttpOrigin()
            ? '网络请求失败（常见原因为浏览器 CORS 跨域限制或 Base URL 不可达）。可检查 Base URL，或在「API 配置」中尝试开启同源代理。'
            : '网络请求失败（常见原因为目标接口未开启 CORS 跨域或 Base URL 不可达，请核对地址或改用支持浏览器直连的服务商/本地 Ollama）。'
          : '网络连接异常，请检查网络或上游服务状态。';
      throw new AiClientError(`${hint}（${msg}）`, {
        isCorsLikely,
        category: isNetworkRetryable ? 'network' : 'cors',
        rawDetail: msg,
      });
    }

    globalThis.clearTimeout(timer);

    if (!response.ok) {
      externalSignal?.removeEventListener('abort', onExternalAbort);
      const errText = await response.text().catch(() => '');
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
      throw buildHttpError(response.status, errText, {
        proxyActive,
        secrets,
        retryAfterMs,
      });
    }

    let fullText = '';
    let fullReasoning = '';
    let lastFinishReason: string | undefined;
    const toolCallAggregator = new ToolCallDeltaAggregator();
    const collectedWebCitations: AiWebCitationRef[] = [];
    const seenWebCitationUrls = new Set<string>();
    let firstTokenAt: number | null = null;
    let thinkingStartAt: number | null = null;
    let thinkingEndAt: number | null = null;
    let promptTokens: number | undefined;
    let completionTokens: number | undefined;
    let cachedInputTokens: number | undefined;
    let cacheWriteTokens: number | undefined;
    let sawNativeReasoning = false;
    const inlineThinkingExtractor = createAnchoredThinkingExtractor();

    const emitReasoning = (delta: string) => {
      if (!delta) return;
      const now = performance.now();
      if (firstTokenAt === null) firstTokenAt = now;
      if (thinkingStartAt === null) thinkingStartAt = now;
      thinkingEndAt = now;
      emittedAnyOutput = true;
      fullReasoning += delta;
      onReasoningToken?.(delta);
    };

    const emitContent = (delta: string) => {
      if (!delta) return;
      const now = performance.now();
      if (firstTokenAt === null) firstTokenAt = now;
      if (thinkingStartAt !== null && thinkingEndAt === null) {
        thinkingEndAt = now;
      }
      emittedAnyOutput = true;
      fullText += delta;
      onToken(delta);
    };

    const emitChunk = (chunk: ExtractedPayloadChunk) => {
      if (chunk.finishReason) {
        lastFinishReason = chunk.finishReason;
      }
      if (chunk.toolCallDeltas && chunk.toolCallDeltas.length > 0) {
        toolCallAggregator.push(chunk.toolCallDeltas);
      }
      if (chunk.webCitations && chunk.webCitations.length > 0) {
        mergeWebCitations(collectedWebCitations, seenWebCitationUrls, chunk.webCitations);
      }
      if (chunk.usage) {
        if (chunk.usage.promptTokens !== undefined) promptTokens = chunk.usage.promptTokens;
        if (chunk.usage.completionTokens !== undefined) {
          completionTokens = chunk.usage.completionTokens;
        }
        if (chunk.usage.cachedInputTokens !== undefined) {
          cachedInputTokens = chunk.usage.cachedInputTokens;
        }
        if (chunk.usage.cacheWriteTokens !== undefined) {
          cacheWriteTokens = chunk.usage.cacheWriteTokens;
        }
      }
      if (chunk.streamError) {
        throw new AiClientError(
          `上游服务返回错误：${redactSecrets(chunk.streamError, secrets)}`,
          { rawDetail: redactSecrets(chunk.streamError, secrets) },
        );
      }
      if (chunk.reasoning) {
        if (!sawNativeReasoning) {
          sawNativeReasoning = true;
          const flushed = inlineThinkingExtractor.disable();
          if (flushed.reasoning) emitReasoning(flushed.reasoning);
          if (flushed.text) emitContent(flushed.text);
        }
        emitReasoning(chunk.reasoning);
      }
      if (chunk.text) {
        if (sawNativeReasoning) {
          emitContent(chunk.text);
        } else {
          const split = inlineThinkingExtractor.push(chunk.text);
          if (split.reasoning) emitReasoning(split.reasoning);
          if (split.text) emitContent(split.text);
        }
      }
    };

    const buildTelemetry = (): AiStreamTelemetry => {
      const finishedAt = performance.now();
      const totalMs = Math.max(1, Math.round(finishedAt - overallStartedAt));
      const ttftMs =
        firstTokenAt !== null ? Math.max(1, Math.round(firstTokenAt - overallStartedAt)) : null;
      const thinkingMs =
        thinkingStartAt !== null && thinkingEndAt !== null
          ? Math.max(1, Math.round(thinkingEndAt - thinkingStartAt))
          : null;
      const outputChars = fullText.length;
      const estimatedOutputTokens = estimateTokensFromText(fullText);
      const effectiveOutputTokens = completionTokens ?? estimatedOutputTokens;
      const rawStreamingSec = firstTokenAt !== null ? (finishedAt - firstTokenAt) / 1000 : 0;
      const streamingTps =
        firstTokenAt !== null && rawStreamingSec >= 0.25 && effectiveOutputTokens > 0
          ? Math.round((effectiveOutputTokens / rawStreamingSec) * 10) / 10
          : null;
      const e2eSec = Math.max(0.05, totalMs / 1000);
      const e2eTps =
        effectiveOutputTokens > 0
          ? Math.round((effectiveOutputTokens / e2eSec) * 10) / 10
          : null;
      const generationSec =
        firstTokenAt !== null
          ? Math.max(0.05, rawStreamingSec)
          : e2eSec;
      const tokensPerSec =
        effectiveOutputTokens > 0
          ? Math.round((effectiveOutputTokens / generationSec) * 10) / 10
          : null;

      return {
        ttftMs,
        totalMs,
        thinkingMs,
        outputChars,
        estimatedOutputTokens,
        tokensPerSec,
        streamingTps,
        e2eTps,
        usageSource: promptTokens !== undefined ? 'actual' : 'estimated',
        ...(promptTokens !== undefined ? { promptTokens } : {}),
        ...(completionTokens !== undefined ? { completionTokens } : {}),
        ...(cachedInputTokens !== undefined ? { cachedInputTokens } : {}),
        ...(cacheWriteTokens !== undefined ? { cacheWriteTokens } : {}),
        ...(keyLabel ? { usedKeyLabel: keyLabel } : {}),
        usedFallback,
        resolvedProfileId: targetProfile.id,
        resolvedModel: targetProfile.model.trim(),
        resolvedProfileName: targetProfile.name,
        retryAttempts,
      };
    };

    try {
      const contentType = (response.headers.get('content-type') || '').toLowerCase();

      // Non-streaming JSON response
      if (contentType.includes('application/json') || !response.body) {
        const rawText = await response.text();
        if (rawText.trim()) {
          const parsed = JSON.parse(rawText);
          emitChunk(extractFromJsonPayload(targetProfile.provider, parsed));
        }
        if (!sawNativeReasoning) {
          const tail = inlineThinkingExtractor.flush();
          if (tail.reasoning) emitReasoning(tail.reasoning);
          if (tail.text) emitContent(tail.text);
        }
        const finalizedToolCalls = toolCallAggregator.finalize();
        return {
          content: fullText,
          reasoning: fullReasoning,
          telemetry: buildTelemetry(),
          ...(collectedWebCitations.length > 0 ? { webCitations: collectedWebCitations } : {}),
          ...(finalizedToolCalls.length > 0 ? { toolCalls: finalizedToolCalls } : {}),
          ...(lastFinishReason ? { finishReason: lastFinishReason } : {}),
          ...(stripTools ? { toolsStripped: true } : {}),
        };
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let trailingCR = false;
      let rawFallbackBuffer = '';
      let sawSseEvent = false;
      // BUG-09 FIX: Idle chunk timeout so stalled SSE streams never hang forever,
      // plus guaranteed reader cancel/releaseLock and cross-chunk `\r\n` normalization.
      const idleTimeoutMs = Math.max(25_000, timeoutMs);

      const processFrame = (frame: string) => {
        const lines = frame.split('\n');
        const dataLines: string[] = [];
        for (const line of lines) {
          if (line.startsWith(':')) {
            // Standard SSE comment / keepalive ping
            sawSseEvent = true;
            continue;
          }
          if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
        if (dataLines.length === 0) return;
        sawSseEvent = true;
        const dataPayload = dataLines.join('\n').trim();
        if (isKeepalivePayload(dataPayload)) return;
        try {
          const parsed = JSON.parse(dataPayload);
          emitChunk(extractFromJsonPayload(targetProfile.provider, parsed));
        } catch (err) {
          if (err instanceof AiClientError) throw err;
          // Ignore partial/keepalive non-JSON SSE frames
        }
      };

      const appendNormalizedChunk = (chunkText: string) => {
        if (!chunkText) return;
        let combined = trailingCR ? `\r${chunkText}` : chunkText;
        trailingCR = combined.endsWith('\r');
        if (trailingCR) {
          combined = combined.slice(0, -1);
        }
        buffer += combined.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
      };

      const readWithIdleTimeout = async (): Promise<ReadableStreamReadResult<Uint8Array>> => {
        let idleTimer: ReturnType<typeof setTimeout> | null = null;
        try {
          return await new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
            idleTimer = globalThis.setTimeout(() => {
              controller.abort();
              reject(
                new AiClientError('流式响应空闲超时，请检查模型服务状态或重试', {
                  category: 'network',
                }),
              );
            }, idleTimeoutMs);
            reader.read().then(resolve, reject);
          });
        } finally {
          if (idleTimer !== null) globalThis.clearTimeout(idleTimer);
        }
      };

      try {
        while (true) {
          const { value, done } = await readWithIdleTimeout();
          if (done) break;
          const decoded = decoder.decode(value, { stream: true });
          if (!sawSseEvent && rawFallbackBuffer.length < 256_000) {
            rawFallbackBuffer += decoded;
          }
          appendNormalizedChunk(decoded);

          let sepIdx = buffer.indexOf('\n\n');
          while (sepIdx !== -1) {
            const frame = buffer.slice(0, sepIdx);
            buffer = buffer.slice(sepIdx + 2);
            processFrame(frame);
            sepIdx = buffer.indexOf('\n\n');
          }
        }

        const tail = decoder.decode();
        if (tail) {
          if (!sawSseEvent && rawFallbackBuffer.length < 256_000) {
            rawFallbackBuffer += tail;
          }
          appendNormalizedChunk(tail);
        }
        if (trailingCR) {
          buffer += '\n';
          trailingCR = false;
        }
        if (buffer.trim()) {
          processFrame(buffer);
        }
      } finally {
        try {
          await reader.cancel();
        } catch {
          // ignore cancel errors on already-closed streams
        }
        try {
          reader.releaseLock();
        } catch {
          // ignore releaseLock errors
        }
      }

      if (!sawSseEvent && rawFallbackBuffer.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(rawFallbackBuffer.trim());
          emitChunk(extractFromJsonPayload(targetProfile.provider, parsed));
        } catch {
          // ignore
        }
      }

      if (!sawNativeReasoning) {
        const flushed = inlineThinkingExtractor.flush();
        if (flushed.reasoning) emitReasoning(flushed.reasoning);
        if (flushed.text) emitContent(flushed.text);
      }

      const finalizedToolCalls = toolCallAggregator.finalize();
      return {
        content: fullText,
        reasoning: fullReasoning,
        telemetry: buildTelemetry(),
        ...(collectedWebCitations.length > 0 ? { webCitations: collectedWebCitations } : {}),
        ...(finalizedToolCalls.length > 0 ? { toolCalls: finalizedToolCalls } : {}),
        ...(lastFinishReason ? { finishReason: lastFinishReason } : {}),
        ...(stripTools ? { toolsStripped: true } : {}),
      };
    } catch (err) {
      if (userAborted) {
        if (!sawNativeReasoning) {
          const flushed = inlineThinkingExtractor.flush();
          if (flushed.reasoning) emitReasoning(flushed.reasoning);
          if (flushed.text) emitContent(flushed.text);
        }
        const finalizedToolCalls = toolCallAggregator.finalize();
        return {
          content: fullText,
          reasoning: fullReasoning,
          telemetry: buildTelemetry(),
          ...(collectedWebCitations.length > 0 ? { webCitations: collectedWebCitations } : {}),
          ...(finalizedToolCalls.length > 0 ? { toolCalls: finalizedToolCalls } : {}),
          ...(lastFinishReason ? { finishReason: lastFinishReason } : {}),
          ...(stripTools ? { toolsStripped: true } : {}),
        };
      }
      if (err instanceof AiClientError) throw err;
      throw new AiClientError(
        `读取流式响应时发生异常：${redactSecrets(err instanceof Error ? err.message : String(err), secrets)}`,
        { category: 'network' },
      );
    } finally {
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  };

  const runProfileWithResilience = async (
    targetProfile: AiProfile,
    usedFallback: boolean,
  ): Promise<StreamAiChatResult> => {
    const allowKeyPoolFailover = usedFallback || apiKeyOverride === undefined;
    const initialSelection = allowKeyPoolFailover
      ? selectRotatingApiKey(targetProfile)
      : {
          key: apiKeyOverride ?? '',
          entry: null as AiApiKeyEntry | null,
          poolSize: apiKeyOverride ? 1 : 0,
        };

    let currentKey = initialSelection.key;
    let currentKeyEntry = initialSelection.entry;
    const triedKeyIds = new Set<string>();
    if (currentKeyEntry) {
      triedKeyIds.add(currentKeyEntry.id);
    }
    let pendingFallbackKeys: AiApiKeyEntry[] | null = null;

    const maxRetries = Math.min(3, Math.max(0, Math.round(targetProfile.retryCount ?? 2)));
    const effectiveTimeoutMs =
      options.timeoutMs ?? Math.min(180_000, Math.max(10_000, (targetProfile.timeoutSec ?? 45) * 1000));

    let didParamRepair = false;
    let stripThinking = false;
    let didStreamOptionsRepair = false;
    let omitStreamOptions = false;
    let didPromptCacheKeyRepair = false;
    let stripPromptCacheKey = false;
    let didToolsRepair = false;
    let stripTools = false;
    let didNativeSearchRepair = false;
    let stripNativeSearch = false;
    let retryAttempt = 0;

    while (true) {
      try {
        return await executeSingleAttempt({
          targetProfile,
          apiKey: currentKey,
          keyLabel: currentKeyEntry?.label,
          stripThinking,
          omitStreamOptions,
          stripNativeSearch,
          stripTools,
          stripPromptCacheKey,
          timeoutMs: effectiveTimeoutMs,
          usedFallback,
        });
      } catch (err) {
        const classified = classifyAiError(err, { proxyActive });

        // Never retry or failover once any token has already been emitted, or on user abort
        if (emittedAnyOutput || classified.category === 'abort') {
          throw err;
        }

        const clientErr = err instanceof AiClientError ? err : null;
        const status = clientErr?.status;
        const detailText = `${clientErr?.rawDetail ?? ''} ${clientErr?.message ?? ''}`;

        // Layer 1a: HTTP 400/422 one-shot auto-repair when stream_options / include_usage is rejected
        if (
          !didStreamOptionsRepair &&
          (status === 400 || status === 422) &&
          STREAM_OPTIONS_400_REGEX.test(detailText)
        ) {
          didStreamOptionsRepair = true;
          omitStreamOptions = true;
          const resolvedEndpoint = resolveProviderEndpointUrl({
            provider: targetProfile.provider,
            baseUrl: targetProfile.baseUrl,
            model: targetProfile.model,
            operation: 'chat',
            stream: targetProfile.streamEnabled !== false,
          });
          if (resolvedEndpoint.ok) {
            STREAM_OPTIONS_UNSUPPORTED_ENDPOINTS.add(resolvedEndpoint.url);
          }
          retryAttempts++;
          onTransportEvent?.({
            kind: 'param_repair',
            attempt: 1,
            maxAttempts: 1,
            message: '上游接口不支持 stream_options，已自动关闭流式用量选项并重试一次',
            targetModel: targetProfile.model,
            targetProfileName: targetProfile.name,
          });
          continue;
        }

        // Layer 1a-2: HTTP 400/422 one-shot auto-repair when prompt_cache_key is rejected
        if (
          promptCacheKey &&
          !didPromptCacheKeyRepair &&
          (status === 400 || status === 422) &&
          PROMPT_CACHE_KEY_400_REGEX.test(detailText)
        ) {
          didPromptCacheKeyRepair = true;
          stripPromptCacheKey = true;
          const resolvedEndpoint = resolveProviderEndpointUrl({
            provider: targetProfile.provider,
            baseUrl: targetProfile.baseUrl,
            model: targetProfile.model,
            operation: 'chat',
            stream: targetProfile.streamEnabled !== false,
          });
          if (resolvedEndpoint.ok) {
            markRuntimePromptCacheKeyUnsupported(resolvedEndpoint.url);
          }
          retryAttempts++;
          onTransportEvent?.({
            kind: 'param_repair',
            attempt: 1,
            maxAttempts: 1,
            message: '上游接口不支持 prompt_cache_key，已自动移除并重试一次',
            targetModel: targetProfile.model,
            targetProfileName: targetProfile.name,
          });
          continue;
        }

        // Layer 1b-tools (EGM E3): MUST run BEFORE thinking repair!
        // When `thinking + tools` conflict (e.g. DeepSeek-R1 / SiliconFlow enable_thinking + tools),
        // strip `tools` FIRST while preserving the user's thinking mode, and cache under `thinking=0|1`.
        if (
          tools &&
          tools.length > 0 &&
          !didToolsRepair &&
          (status === 400 || status === 422) &&
          (TOOLS_THINKING_CONFLICT_400_REGEX.test(detailText) ||
            TOOLS_UNSUPPORTED_400_REGEX.test(detailText))
        ) {
          didToolsRepair = true;
          stripTools = true;
          const thinkingCurrentlyActive =
            !stripThinking && isProfileThinkingActive(targetProfile);
          markRuntimeToolsUnsupported(
            targetProfile.id,
            targetProfile.model,
            thinkingCurrentlyActive,
          );
          retryAttempts++;
          onTransportEvent?.({
            kind: 'param_repair',
            attempt: 1,
            maxAttempts: 1,
            message: '当前思考模式或模型不支持工具调用，已保留思考模式并关闭按需联网工具后重试',
            targetModel: targetProfile.model,
            targetProfileName: targetProfile.name,
          });
          continue;
        }

        // Layer 1b: HTTP 400/422 one-shot auto-repair when thinking/reasoning params are rejected
        if (
          !didParamRepair &&
          (status === 400 || status === 422) &&
          THINKING_PARAM_400_REGEX.test(detailText)
        ) {
          didParamRepair = true;
          stripThinking = true;
          retryAttempts++;
          onTransportEvent?.({
            kind: 'param_repair',
            attempt: 1,
            maxAttempts: 1,
            message: '上游接口不支持思考参数，已自动移除思考参数并重试一次',
            targetModel: targetProfile.model,
            targetProfileName: targetProfile.name,
          });
          continue;
        }

        // Layer 1c: HTTP 400/422 one-shot auto-repair when provider-native web search tool is rejected
        if (
          enableNativeSearch &&
          !didNativeSearchRepair &&
          (status === 400 || status === 422) &&
          NATIVE_SEARCH_400_REGEX.test(detailText)
        ) {
          didNativeSearchRepair = true;
          stripNativeSearch = true;
          retryAttempts++;
          onTransportEvent?.({
            kind: 'param_repair',
            attempt: 1,
            maxAttempts: 1,
            message: '上游模型不支持原生联网搜索工具，已自动降级为常规对话并重试一次',
            targetModel: targetProfile.model,
            targetProfileName: targetProfile.name,
          });
          continue;
        }

        // Layer 2: Same-provider multi-key pool failover on HTTP 401 or 429
        if (allowKeyPoolFailover && (status === 401 || status === 429)) {
          if (pendingFallbackKeys === null) {
            pendingFallbackKeys = getOrderedFallbackKeys(
              targetProfile,
              currentKeyEntry?.id ?? null,
            );
          }
          const nextEntry = pendingFallbackKeys.find((entry) => !triedKeyIds.has(entry.id));
          if (nextEntry) {
            triedKeyIds.add(nextEntry.id);
            currentKey = nextEntry.key;
            currentKeyEntry = nextEntry;
            retryAttempts++;
            onTransportEvent?.({
              kind: 'key_failover',
              attempt: Math.max(1, triedKeyIds.size - 1),
              maxAttempts: Math.max(1, initialSelection.poolSize - 1),
              message: `当前 Key 返回 HTTP ${status}，已自动切换至「${nextEntry.label}」`,
              targetModel: targetProfile.model,
              targetProfileName: targetProfile.name,
            });
            continue;
          }
        }

        // Layer 3: Transient backoff retry for 408 / 429 / 5xx / retryable network failure
        const isTransientStatus =
          status === 408 ||
          status === 429 ||
          (status !== undefined && status >= 500 && status <= 504);
        const canRetryTransient =
          (isTransientStatus || (classified.category === 'network' && classified.retryable)) &&
          classified.category !== 'quota';

        if (canRetryTransient && retryAttempt < maxRetries) {
          retryAttempt++;
          retryAttempts++;
          const waitMs = computeBackoffDelayMs(
            retryAttempt,
            clientErr?.retryAfterMs,
            retryDelayMs,
          );
          onTransportEvent?.({
            kind: 'retry',
            attempt: retryAttempt,
            maxAttempts: maxRetries,
            message: `请求暂时失败${status ? ` (HTTP ${status})` : ''}，${waitMs}ms 后进行第 ${retryAttempt}/${maxRetries} 次重试`,
            targetModel: targetProfile.model,
            targetProfileName: targetProfile.name,
          });
          await abortableSleep(waitMs, externalSignal);
          continue;
        }

        throw err;
      }
    }
  };

  try {
    return await runProfileWithResilience(profile, false);
  } catch (primaryErr) {
    const classified = classifyAiError(primaryErr, { proxyActive });
    if (emittedAnyOutput || classified.category === 'abort') {
      throw primaryErr;
    }

    // Layer 4: Cross-profile or cross-model failover
    let targetFallback: AiProfile | null = null;
    if (
      fallbackProfile &&
      isProfileReady(fallbackProfile) &&
      (fallbackProfile.id !== profile.id ||
        fallbackProfile.model.trim() !== profile.model.trim())
    ) {
      targetFallback = fallbackProfile;
    } else if (
      profile.fallbackModel &&
      profile.fallbackModel.trim() &&
      profile.fallbackModel.trim() !== profile.model.trim()
    ) {
      targetFallback = {
        ...profile,
        model: profile.fallbackModel.trim(),
        fallbackProfileId: null,
        fallbackModel: null,
      };
    }

    if (!targetFallback) {
      throw primaryErr;
    }

    onTransportEvent?.({
      kind: 'fallback',
      attempt: 1,
      maxAttempts: 1,
      message: `主通道请求失败，正在自动切换至备用渠道「${targetFallback.name} · ${targetFallback.model}」`,
      targetModel: targetFallback.model,
      targetProfileName: targetFallback.name,
    });

    return runProfileWithResilience(targetFallback, true);
  }
}

export async function testAiConnection(options: {
  profile: AiProfile;
  useCorsProxy: boolean;
  corsProxyUrl?: string;
  apiKeyOverride?: string;
  signal?: AbortSignal;
}): Promise<TestAiConnectionResult> {
  const started = performance.now();
  const probeController = new AbortController();
  let cancelledByUser = false;
  let earlySuccess = false;
  let preview = '';
  let reasoningPreview = '';

  const onExternalAbort = () => {
    cancelledByUser = true;
    probeController.abort();
  };
  if (options.signal) {
    if (options.signal.aborted) {
      return { ok: false, latencyMs: 1, message: '已取消连接测试', category: 'abort' };
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await streamAiChat({
      profile: {
        ...options.profile,
        maxTokens: 64,
        thinkingMode: 'default',
        thinkingBudget: null,
        reasoningEffort: '',
        temperatureEnabled: false,
        topPEnabled: false,
        frequencyPenaltyEnabled: false,
        presencePenaltyEnabled: false,
        retryCount: 0,
        fallbackProfileId: null,
        fallbackModel: null,
      },
      useCorsProxy: options.useCorsProxy,
      corsProxyUrl: options.corsProxyUrl,
      apiKeyOverride: options.apiKeyOverride,
      systemPrompt: 'You are a connectivity probe. Reply briefly with OK.',
      messages: [{ role: 'user', content: 'Ping. Reply with OK.' }],
      signal: probeController.signal,
      timeoutMs: 15000,
      onToken: (tok) => {
        preview += tok;
        if (!earlySuccess && preview.trim().length > 0) {
          earlySuccess = true;
          probeController.abort();
        }
      },
      onReasoningToken: (tok) => {
        reasoningPreview += tok;
        if (!earlySuccess && reasoningPreview.trim().length > 0) {
          earlySuccess = true;
          probeController.abort();
        }
      },
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    if (cancelledByUser && !earlySuccess) {
      return { ok: false, latencyMs, message: '已取消连接测试', category: 'abort' };
    }
    const textReply = (res.content || preview).trim();
    const reasoningReply = (res.reasoning || reasoningPreview).trim();
    const reply = textReply || reasoningReply;
    const suffix = textReply
      ? ` · 回复：${textReply.slice(0, 40)}`
      : reasoningReply
        ? ` · 思考流首包：${reasoningReply.slice(0, 36)}`
        : '';
    let measuredContextWindow = options.profile.models?.find(
      (m) => m.id.trim() === options.profile.model.trim(),
    )?.contextWindow;
    if (!measuredContextWindow && isLocalOllamaProfile(options.profile)) {
      measuredContextWindow =
        (await probeOllamaModelContextWindow(options.profile, options.profile.model, {
          signal: options.signal,
        })) ?? undefined;
    }
    return {
      ok: true,
      latencyMs,
      preview: reply.slice(0, 60),
      ...(measuredContextWindow ? { measuredContextWindow } : {}),
      message: `连接成功（${latencyMs} ms）${suffix}`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    if (earlySuccess) {
      const textReply = preview.trim();
      const reasoningReply = reasoningPreview.trim();
      const reply = textReply || reasoningReply;
      const suffix = textReply
        ? ` · 回复：${textReply.slice(0, 40)}`
        : reasoningReply
          ? ` · 思考流首包：${reasoningReply.slice(0, 36)}`
          : '';
      let measuredContextWindow = options.profile.models?.find(
        (m) => m.id.trim() === options.profile.model.trim(),
      )?.contextWindow;
      if (!measuredContextWindow && isLocalOllamaProfile(options.profile)) {
        measuredContextWindow =
          (await probeOllamaModelContextWindow(options.profile, options.profile.model, {
            signal: options.signal,
          })) ?? undefined;
      }
      return {
        ok: true,
        latencyMs,
        preview: reply.slice(0, 60),
        ...(measuredContextWindow ? { measuredContextWindow } : {}),
        message: `连接成功（${latencyMs} ms）${suffix}`,
      };
    }
    if (cancelledByUser) {
      return { ok: false, latencyMs, message: '已取消连接测试', category: 'abort' };
    }
    const classified = classifyAiError(err, {
      proxyActive: Boolean(options.useCorsProxy && isHttpOrigin()),
    });
    const status = err instanceof AiClientError ? err.status : undefined;
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      latencyMs,
      message: msg,
      category: classified.category,
      ...(status ? { status } : {}),
    };
  } finally {
    options.signal?.removeEventListener('abort', onExternalAbort);
  }
}

// CRITICAL PRECEDENCE (EGM R1-P0-4 & Gate G8):
// `RERANK_MODEL_ID_RE` MUST be evaluated BEFORE `EMBEDDING_MODEL_ID_RE` so models like
// `BAAI/bge-reranker-v2-m3` and `gte-rerank` classify as `'rerank'` rather than `'embedding'`!
export const RERANK_MODEL_ID_RE =
  /rerank|bge-reranker|bce-reranker|qwen3-reranker|jina-reranker|gte-rerank|cohere-rerank/i;

export const EMBEDDING_MODEL_ID_RE =
  /embed|bge|(^|[/._-])e5([/._-]|$)|(^|[/._-])gte([/._-]|$)|m3e|bce-embedding|jina-embeddings|nomic-embed|mxbai-embed|snowflake-arctic-embed/i;

export function classifyFetchedModelKind(
  modelId: string,
  typeHint = '',
): 'chat' | 'embedding' | 'rerank' {
  const cleanId = (modelId ?? '').trim();
  const cleanHint = (typeHint ?? '').toLowerCase();
  const isRerank =
    RERANK_MODEL_ID_RE.test(cleanId) || cleanHint.includes('rerank');
  if (isRerank) return 'rerank';
  const isEmb =
    !isRerank &&
    (EMBEDDING_MODEL_ID_RE.test(cleanId) || cleanHint.includes('embed'));
  if (isEmb) return 'embedding';
  return 'chat';
}

function extractPositiveTokenLimit(val: unknown): number | undefined {
  const num = typeof val === 'number' ? val : typeof val === 'string' ? Number(val) : NaN;
  if (!Number.isFinite(num) || num < 1024 || num > 10_000_000) return undefined;
  return Math.round(num);
}

function extractModelMetadata(item: Record<string, unknown>): {
  contextWindow?: number;
  maxOutputTokens?: number;
} {
  const topProvider =
    item.top_provider && typeof item.top_provider === 'object'
      ? (item.top_provider as Record<string, unknown>)
      : null;
  const contextWindow =
    extractPositiveTokenLimit(item.context_length) ??
    extractPositiveTokenLimit(item.context_window) ??
    extractPositiveTokenLimit(item.max_model_len) ??
    extractPositiveTokenLimit(item.inputTokenLimit) ??
    extractPositiveTokenLimit(item.input_token_limit) ??
    extractPositiveTokenLimit(topProvider?.context_length);

  const rawMaxOut =
    item.max_completion_tokens ??
    item.max_output_tokens ??
    item.outputTokenLimit ??
    topProvider?.max_completion_tokens;
  const maxOutNum = typeof rawMaxOut === 'number' ? rawMaxOut : Number(rawMaxOut);
  const maxOutputTokens =
    Number.isFinite(maxOutNum) && maxOutNum >= 64 && maxOutNum <= 10_000_000
      ? Math.round(maxOutNum)
      : undefined;

  return {
    ...(contextWindow ? { contextWindow } : {}),
    ...(maxOutputTokens ? { maxOutputTokens } : {}),
  };
}

/**
 * Probes a single local Ollama model's exact context window via ONE `POST /api/show` call.
 * Strictly invoked ONLY on single-model selection or connection test (NEVER N+1 during list fetch).
 */
export async function probeOllamaModelContextWindow(
  profile: Pick<AiProfile, 'provider' | 'baseUrl' | 'name' | 'id'>,
  modelId: string,
  options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<number | null> {
  if (!isLocalOllamaProfile(profile) || !modelId.trim()) return null;
  const resolved = resolveProviderEndpointUrl({
    provider: profile.provider,
    baseUrl: profile.baseUrl,
    operation: 'models',
  });
  if (!resolved.ok) return null;

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  options?.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = globalThis.setTimeout(() => controller.abort(), options?.timeoutMs ?? 4000);
  try {
    const origin = new URL(resolved.url).origin;
    const res = await fetch(`${origin}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: modelId.trim() }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    if (typeof data.parameters === 'string') {
      const m = data.parameters.match(/num_ctx\s+(\d+)/i);
      if (m) {
        const parsed = extractPositiveTokenLimit(Number(m[1]));
        if (parsed) return parsed;
      }
    }
    if (data.model_info && typeof data.model_info === 'object') {
      for (const [k, v] of Object.entries(data.model_info as Record<string, unknown>)) {
        if (/context_length$/i.test(k)) {
          const parsed = extractPositiveTokenLimit(v);
          if (parsed) return parsed;
        }
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
    options?.signal?.removeEventListener('abort', onAbort);
  }
}

function isSiliconFlowHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return /(?:^|\.)siliconflow\.(?:cn|com)$/i.test(host);
  } catch {
    return false;
  }
}

function normalizeFetchedModelEntries(
  provider: AiProfile['provider'],
  payload: unknown,
  isOllamaTags = false,
  kind: 'chat' | 'embedding' | 'rerank' | 'all' = 'chat',
  serverAlreadyFilteredKind = false,
): AiModelEntry[] {
  const byId = new Map<string, AiModelEntry>();
  const addItem = (
    rawId: unknown,
    rawName?: unknown,
    meta?: {
      contextWindow?: number;
      maxOutputTokens?: number;
      modelKind?: 'chat' | 'embedding' | 'rerank' | 'image';
    },
  ) => {
    if (typeof rawId !== 'string') return;
    const cleanedId =
      provider === 'gemini' ? rawId.trim().replace(/^models\//, '') : rawId.trim();
    if (!cleanedId || byId.has(cleanedId)) return;
    const nameStr = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : undefined;
    const entry = createModelEntry(cleanedId, nameStr);
    if (meta?.contextWindow) entry.contextWindow = meta.contextWindow;
    if (meta?.maxOutputTokens) entry.maxOutputTokens = meta.maxOutputTokens;
    if (meta?.modelKind) entry.modelKind = meta.modelKind;
    byId.set(cleanedId, entry);
  };

  const acceptByKind = (
    detected: 'chat' | 'embedding' | 'rerank',
  ): { keep: boolean; effectiveKind: 'chat' | 'embedding' | 'rerank' } => {
    if (kind === 'rerank') {
      if (serverAlreadyFilteredKind) {
        return { keep: true, effectiveKind: 'rerank' };
      }
      return { keep: detected === 'rerank', effectiveKind: 'rerank' };
    }
    if (kind === 'embedding') {
      if (serverAlreadyFilteredKind) {
        return { keep: detected !== 'rerank', effectiveKind: 'embedding' };
      }
      return { keep: detected === 'embedding', effectiveKind: 'embedding' };
    }
    return { keep: true, effectiveKind: detected };
  };

  if (Array.isArray(payload)) {
    for (const item of payload) {
      if (typeof item === 'string') {
        const detected = classifyFetchedModelKind(item);
        const verdict = acceptByKind(detected);
        if (!verdict.keep) continue;
        addItem(item, undefined, { modelKind: verdict.effectiveKind });
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const rawId = obj.id ?? obj.name ?? obj.model;
        const idStr = typeof rawId === 'string' ? rawId : '';
        const typeStr = `${String(obj.type ?? '')} ${String(obj.sub_type ?? '')}`;
        const detected = classifyFetchedModelKind(idStr, typeStr);
        const verdict = acceptByKind(detected);
        if (!verdict.keep) continue;
        addItem(rawId, obj.display_name ?? obj.displayName ?? obj.name, {
          ...extractModelMetadata(obj),
          modelKind: verdict.effectiveKind,
        });
      }
    }
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (isOllamaTags && Array.isArray(obj.models)) {
      for (const item of obj.models as Array<Record<string, unknown>>) {
        const rawId = item?.name ?? item?.model;
        const idStr = typeof rawId === 'string' ? rawId : '';
        const detected = classifyFetchedModelKind(idStr);
        const verdict = acceptByKind(detected);
        if (!verdict.keep) continue;
        addItem(rawId, item?.name, {
          ...extractModelMetadata(item),
          modelKind: verdict.effectiveKind,
        });
      }
    } else if (provider === 'gemini' && Array.isArray(obj.models)) {
      const list = obj.models as Array<Record<string, unknown>>;
      if (kind === 'rerank') {
        // Gemini official API has no standalone rerank models
      } else if (kind === 'embedding') {
        for (const item of list) {
          const methods = Array.isArray(item?.supportedGenerationMethods)
            ? (item.supportedGenerationMethods as unknown[])
            : [];
          const rawName = typeof item?.name === 'string' ? item.name : '';
          const detected = classifyFetchedModelKind(rawName);
          const supportsEmbed =
            methods.includes('embedContent') ||
            methods.includes('batchEmbedContents') ||
            detected === 'embedding';
          if (!supportsEmbed || detected === 'rerank') continue;
          addItem(item?.name, item?.displayName, {
            ...extractModelMetadata(item),
            modelKind: 'embedding',
          });
        }
      } else {
        const hasGenerateFiltered = list.some(
          (m) =>
            Array.isArray(m?.supportedGenerationMethods) &&
            (m.supportedGenerationMethods as unknown[]).includes('generateContent'),
        );
        for (const item of list) {
          const methods = Array.isArray(item?.supportedGenerationMethods)
            ? (item.supportedGenerationMethods as unknown[])
            : [];
          const isEmbed =
            methods.includes('embedContent') && !methods.includes('generateContent');
          if (
            kind === 'chat' &&
            hasGenerateFiltered &&
            Array.isArray(item?.supportedGenerationMethods) &&
            !methods.includes('generateContent')
          ) {
            continue;
          }
          addItem(item?.name, item?.displayName, {
            ...extractModelMetadata(item),
            modelKind: isEmbed ? 'embedding' : 'chat',
          });
        }
      }
    } else if (Array.isArray(obj.data)) {
      for (const item of obj.data as Array<Record<string, unknown>>) {
        const rawId = item?.id ?? item?.name;
        const idStr = typeof rawId === 'string' ? rawId : '';
        const typeStr = `${String(item?.type ?? '')} ${String(item?.sub_type ?? '')}`;
        const detected = classifyFetchedModelKind(idStr, typeStr);
        const verdict = acceptByKind(detected);
        if (!verdict.keep) continue;
        addItem(rawId, item?.display_name ?? item?.name, {
          ...extractModelMetadata(item),
          modelKind: verdict.effectiveKind,
        });
      }
    } else if (Array.isArray(obj.models)) {
      for (const item of obj.models as Array<Record<string, unknown>>) {
        const rawId = item?.id ?? item?.name ?? item?.model;
        const idStr = typeof rawId === 'string' ? rawId : '';
        const typeStr = `${String(item?.type ?? '')} ${String(item?.sub_type ?? '')}`;
        const detected = classifyFetchedModelKind(idStr, typeStr);
        const verdict = acceptByKind(detected);
        if (!verdict.keep) continue;
        addItem(rawId, item?.displayName ?? item?.display_name, {
          ...extractModelMetadata(item),
          modelKind: verdict.effectiveKind,
        });
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const groupCmp = (a.group ?? '').localeCompare(b.group ?? '');
    if (groupCmp !== 0) return groupCmp;
    return a.id.localeCompare(b.id);
  });
}

export async function fetchProviderModels(
  options: FetchProviderModelsOptions,
): Promise<FetchProviderModelsResult> {
  const {
    profile,
    kind = 'chat',
    useCorsProxy = false,
    corsProxyUrl,
    apiKeyOverride,
    signal,
    timeoutMs = 15000,
  } = options;

  const resolved = resolveProviderEndpointUrl({
    provider: profile.provider,
    baseUrl: profile.baseUrl,
    operation: 'models',
  });
  if (!resolved.ok) {
    return { ok: false, models: [], message: resolved.error };
  }

  const customHeadersCheck = parseCustomHeadersJson(profile.customHeadersJson ?? '');
  if (!customHeadersCheck.ok) {
    return { ok: false, models: [], message: customHeadersCheck.error };
  }

  const keySelection =
    apiKeyOverride !== undefined ? { key: apiKeyOverride } : selectRotatingApiKey(profile);
  const apiKey = keySelection.key.trim();
  const secrets = collectProfileSecrets(profile, apiKey, customHeadersCheck.value);

  const baseHeaders: Record<string, string> = {};
  if (profile.provider === 'gemini') {
    if (apiKey) baseHeaders['x-goog-api-key'] = apiKey;
  } else if (profile.provider === 'anthropic') {
    baseHeaders['anthropic-version'] = '2023-06-01';
    baseHeaders['anthropic-dangerous-direct-browser-access'] = 'true';
    if (apiKey) baseHeaders['x-api-key'] = apiKey;
  } else {
    if (apiKey) baseHeaders['Authorization'] = `Bearer ${apiKey}`;
  }
  const headers = applyCustomHeaders(baseHeaders, customHeadersCheck.value);
  const proxyActive = Boolean(useCorsProxy && isHttpOrigin());

  let proxyEndpoint = '';
  if (proxyActive) {
    const checkedProxy = validateCorsProxyUrl(corsProxyUrl?.trim() || DEFAULT_CORS_PROXY_URL);
    if (!checkedProxy.ok) {
      return { ok: false, models: [], message: checkedProxy.error };
    }
    proxyEndpoint = checkedProxy.url;
  }

  const requestModelsUrl = async (targetUrl: string): Promise<Response> => {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) {
        throw new AiClientError('已取消获取模型列表', { isAbort: true, category: 'abort' });
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
    try {
      if (proxyActive) {
        return await fetch(proxyEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            method: 'GET',
            url: targetUrl,
            headers,
          }),
          signal: controller.signal,
        });
      }
      return await fetch(targetUrl, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
    } finally {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  };

  const tryOllamaTagsFallback = async (): Promise<FetchProviderModelsResult | null> => {
    if (!isLocalOllamaProfile(profile)) return null;
    try {
      const origin = new URL(resolved.url).origin;
      const tagsUrl = `${origin}/api/tags`;
      const res = await requestModelsUrl(tagsUrl);
      if (!res.ok) return null;
      const payload = await res.json();
      const models = normalizeFetchedModelEntries(profile.provider, payload, true, kind, false);
      return {
        ok: true,
        models,
        sourceUrl: tagsUrl,
        message: `已从本地 Ollama 拉取 ${models.length} 个${kind === 'embedding' ? '向量' : kind === 'rerank' ? '重排' : ''}模型`,
      };
    } catch {
      return null;
    }
  };

  // SiliconFlow domain-specific `?sub_type=embedding` / `?sub_type=reranker` with automatic fallback to plain `/models` on non-2xx
  const siliconFlowSubType =
    profile.provider === 'openai-compatible' &&
    isSiliconFlowHost(resolved.url) &&
    !resolved.url.includes('sub_type=')
      ? kind === 'embedding'
        ? 'embedding'
        : kind === 'rerank'
          ? 'reranker'
          : null
      : null;

  try {
    let targetUrl = resolved.url;
    let usedServerSubTypeFilter = false;
    let res: Response;

    if (siliconFlowSubType) {
      const sfUrl = `${resolved.url}${resolved.url.includes('?') ? '&' : '?'}sub_type=${siliconFlowSubType}`;
      const sfRes = await requestModelsUrl(sfUrl);
      if (sfRes.ok) {
        res = sfRes;
        targetUrl = sfUrl;
        usedServerSubTypeFilter = true;
      } else {
        // Automatic fallback to plain `/models` + client-side regex filtering
        res = await requestModelsUrl(resolved.url);
      }
    } else {
      res = await requestModelsUrl(resolved.url);
    }

    if (!res.ok) {
      if (proxyActive && (res.status === 400 || res.status === 405)) {
        return {
          ok: false,
          models: [],
          sourceUrl: targetUrl,
          message: `当前同源代理不支持 GET 模型列表拉取 (HTTP ${res.status})，可尝试关闭代理直连或手动填写模型 ID`,
        };
      }
      const ollamaFallback = await tryOllamaTagsFallback();
      if (ollamaFallback) return ollamaFallback;

      const errText = await res.text().catch(() => '');
      const httpErr = buildHttpError(res.status, errText, { proxyActive, secrets });
      return {
        ok: false,
        models: [],
        sourceUrl: targetUrl,
        message: httpErr.message,
      };
    }

    const payload = await res.json();
    const models = normalizeFetchedModelEntries(
      profile.provider,
      payload,
      false,
      kind,
      usedServerSubTypeFilter,
    );
    if (models.length === 0) {
      const ollamaFallback = await tryOllamaTagsFallback();
      if (ollamaFallback && ollamaFallback.models.length > 0) return ollamaFallback;
    }
    return {
      ok: true,
      models,
      sourceUrl: targetUrl,
      message:
        kind === 'embedding'
          ? `已拉取 ${models.length} 个向量模型`
          : kind === 'rerank'
            ? `已拉取 ${models.length} 个重排模型`
            : `已拉取 ${models.length} 个 ${PROVIDER_LABEL[profile.provider]} 模型`,
    };
  } catch (err) {
    if (err instanceof AiClientError && err.isAbort) {
      return { ok: false, models: [], sourceUrl: resolved.url, message: '已取消获取模型列表' };
    }
    const ollamaFallback = await tryOllamaTagsFallback();
    if (ollamaFallback) return ollamaFallback;

    const msg = redactSecrets(err instanceof Error ? err.message : String(err), secrets);
    return {
      ok: false,
      models: [],
      sourceUrl: resolved.url,
      message: `获取模型列表失败：${msg}`,
    };
  }
}

export async function checkProfileKeysHealth(options: {
  profile: AiProfile;
  useCorsProxy?: boolean;
  corsProxyUrl?: string;
  signal?: AbortSignal;
}): Promise<ProfileHealthCheckSummary> {
  const { profile, useCorsProxy = false, corsProxyUrl, signal } = options;
  const enabledKeys = getEnabledApiKeys(profile);

  if (enabledKeys.length === 0) {
    if (allowsEmptyApiKey(profile)) {
      const res = await testAiConnection({
        profile,
        useCorsProxy,
        corsProxyUrl,
        apiKeyOverride: '',
        signal,
      });
      const item: ModelKeyCheckResult = {
        keyId: 'local-no-key',
        label: '本地免 Key',
        masked: '无需 Key',
        ok: res.ok,
        latencyMs: res.latencyMs,
        message: res.message,
        ...(res.category ? { category: res.category } : {}),
      };
      return {
        status: res.ok ? 'ok' : 'failed',
        minLatencyMs: res.ok ? res.latencyMs : null,
        passedCount: res.ok ? 1 : 0,
        totalCount: 1,
        results: [item],
      };
    }
    return {
      status: 'failed',
      minLatencyMs: null,
      passedCount: 0,
      totalCount: 0,
      results: [],
    };
  }

  // Concurrency-capped parallel key health probes (max 4 in-flight)
  const concurrency = Math.min(4, enabledKeys.length);
  const results: ModelKeyCheckResult[] = new Array(enabledKeys.length);
  let cursor = 0;

  const worker = async () => {
    while (cursor < enabledKeys.length) {
      const idx = cursor++;
      const entry = enabledKeys[idx];
      const probe = await testAiConnection({
        profile,
        useCorsProxy,
        corsProxyUrl,
        apiKeyOverride: entry.key,
        signal,
      });
      results[idx] = {
        keyId: entry.id,
        label: entry.label,
        masked: maskApiKey(entry.key),
        ok: probe.ok,
        latencyMs: probe.latencyMs,
        message: probe.message,
        ...(probe.category ? { category: probe.category } : {}),
      };
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const passed = results.filter((r) => r.ok);
  const passedCount = passed.length;
  const totalCount = results.length;
  const status: ProfileHealthCheckSummary['status'] =
    passedCount === totalCount && totalCount > 0
      ? 'ok'
      : passedCount > 0
        ? 'partial'
        : 'failed';
  const minLatencyMs =
    passedCount > 0 ? Math.min(...passed.map((r) => r.latencyMs)) : null;

  return {
    status,
    minLatencyMs,
    passedCount,
    totalCount,
    results,
  };
}

export interface ProbedModelContextMetadata {
  contextWindow?: number;
  maxOutputTokens?: number;
}

/**
 * Probes real `contextWindow` (and optional `maxOutputTokens`) for a single model:
 * - Local Ollama: uses ONE `POST /api/show` call via `probeOllamaModelContextWindow`.
 * - Any Cloud / OpenAI-compatible / Gemini / Anthropic / OpenRouter / SiliconFlow endpoint:
 *   uses ONE non-blocking `fetchProviderModels` call and matches the target model ID.
 * Never throws; returns null when unavailable so callers stay completely non-blocking.
 */
export async function probeModelContextMetadata(options: {
  profile: AiProfile;
  modelId?: string;
  useCorsProxy?: boolean;
  corsProxyUrl?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<ProbedModelContextMetadata | null> {
  const {
    profile,
    modelId: explicitModelId,
    useCorsProxy = false,
    corsProxyUrl,
    signal,
    timeoutMs = 8_000,
  } = options;
  const targetModelId = (explicitModelId ?? profile.model ?? '').trim();
  if (!targetModelId) return null;

  try {
    // 1. Local Ollama exact context window probe
    const ollamaCtx = await probeOllamaModelContextWindow(profile, targetModelId, {
      signal,
      timeoutMs: Math.min(timeoutMs, 5_000),
    });
    if (ollamaCtx && ollamaCtx > 0) {
      return { contextWindow: ollamaCtx };
    }

    // 2. Cloud / generic provider single `/models` metadata lookup
    const fetched = await fetchProviderModels({
      profile,
      kind: 'chat',
      useCorsProxy,
      corsProxyUrl,
      signal,
      timeoutMs,
    });
    if (!fetched.ok || fetched.models.length === 0) return null;

    const norm = (s: string) => s.trim().toLowerCase().replace(/^models\//, '');
    const targetNorm = norm(targetModelId);
    const matched =
      fetched.models.find((m) => m.id.trim().toLowerCase() === targetModelId.toLowerCase()) ??
      fetched.models.find((m) => norm(m.id) === targetNorm);

    if (!matched) return null;
    const contextWindow =
      typeof matched.contextWindow === 'number' &&
      Number.isFinite(matched.contextWindow) &&
      matched.contextWindow > 0
        ? Math.round(matched.contextWindow)
        : undefined;
    const maxOutputTokens =
      typeof matched.maxOutputTokens === 'number' &&
      Number.isFinite(matched.maxOutputTokens) &&
      matched.maxOutputTokens > 0
        ? Math.round(matched.maxOutputTokens)
        : undefined;

    if (!contextWindow && !maxOutputTokens) return null;
    return {
      ...(contextWindow ? { contextWindow } : {}),
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
    };
  } catch {
    return null;
  }
}
