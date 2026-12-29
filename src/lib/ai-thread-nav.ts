import type { AiMessageRecord } from '@/engine/db';

export interface AiQaOutlineItem {
  turnIndex: number; // 1-based Q&A index (Q1, Q2, ...)
  userMessageId: string;
  assistantMessageId?: string;
  questionPreview: string;
  answerPreview: string;
  hasReasoning: boolean;
  hasError: boolean;
  modelName?: string;
  contextLabel?: string;
  sectionIndex: number; // increments after each `context_divider`
  precededByDivider: boolean;
  createdAt: string;
}

export interface AiThreadSearchMatch {
  messageId: string;
  role: 'user' | 'assistant';
  turnIndex: number; // matching Q# index (0 if orphan)
  matchedIn: Array<'question' | 'content' | 'reasoning' | 'context'>;
  snippet: string; // concise ~90-char excerpt centered around first match
  matchCount: number;
}

export interface HighlightSegment {
  text: string;
  hit: boolean;
}

export interface ResolveDefaultAnnotationTargetInput {
  validConceptIds: ReadonlySet<string> | Readonly<Record<string, unknown>>;
  prevUserAnchorConceptId?: string | null;
  seedConceptId?: string | null;
  activeConceptId?: string | null;
  currentModuleConceptIds?: readonly string[] | null;
  citedConceptIds?: readonly string[] | null;
  threadPinnedConceptIds?: readonly string[] | null;
  threadAnchorConceptId?: string | null;
  orderedCourseConceptIds?: readonly string[] | null;
}

function formatCreatedAtIso(createdAt: number): string {
  if (!Number.isFinite(createdAt)) return '';
  try {
    return new Date(createdAt).toISOString();
  } catch {
    return '';
  }
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenizeQuery(query: string): string[] {
  const rawTokens = query.trim().split(/\s+/).filter(Boolean);
  if (rawTokens.length === 0) return [];
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const token of rawTokens) {
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(token);
  }
  return unique;
}

/**
 * Strip common Markdown noise to produce crisp 1-line previews for the Q&A outline.
 */
export function stripMarkdownForPreview(text: string, maxLen = 84): string {
  if (!text) return '';
  let cleaned = text
    // Replace fenced code blocks with compact inline text
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, (_m, inner: string) => {
      const compact = inner.replace(/\s+/g, ' ').trim();
      return compact ? ` ${compact} ` : ' [代码] ';
    })
    // Images & links -> keep readable label
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    // Inline code -> strip backticks
    .replace(/`([^`]+)`/g, '$1')
    // Headings, blockquotes, unordered/ordered list prefixes
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}(?:[-*+]|\d+\.)\s+/gm, '')
    // Emphasis & strikethrough markers
    .replace(/(\*\*|__|~~)(.*?)\1/g, '$2')
    .replace(/(\*|_)(?!\s)(.*?)(?<!\s)\1/g, '$2')
    // Table divider noise
    .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*$/gm, ' ')
    .replace(/\|/g, ' ')
    // Collapse whitespace
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

/**
 * Pair each user question with its following assistant reply while respecting `context_divider` boundaries.
 */
export function buildAiQaOutline(
  messages: readonly AiMessageRecord[],
): AiQaOutlineItem[] {
  const items: AiQaOutlineItem[] = [];
  let sectionIndex = 0;
  let pendingDivider = false;
  let turnCounter = 0;
  let openItem: AiQaOutlineItem | null = null;

  for (const msg of messages) {
    if (msg.kind === 'context_divider') {
      sectionIndex += 1;
      pendingDivider = true;
      openItem = null;
      continue;
    }

    if (msg.role === 'user') {
      turnCounter += 1;
      const item: AiQaOutlineItem = {
        turnIndex: turnCounter,
        userMessageId: msg.id,
        questionPreview: stripMarkdownForPreview(msg.content, 72),
        answerPreview: '',
        hasReasoning: false,
        hasError: false,
        ...(msg.contextLabel?.trim() ? { contextLabel: msg.contextLabel.trim() } : {}),
        sectionIndex,
        precededByDivider: pendingDivider,
        createdAt: formatCreatedAtIso(msg.createdAt),
      };
      pendingDivider = false;
      items.push(item);
      openItem = item;
      continue;
    }

    if (msg.role === 'assistant' && openItem && !openItem.assistantMessageId) {
      openItem.assistantMessageId = msg.id;
      openItem.hasReasoning = Boolean(msg.reasoning && msg.reasoning.trim().length > 0);
      openItem.hasError = Boolean(msg.error || msg.errorInfo);
      if (msg.modelName?.trim()) {
        openItem.modelName = msg.modelName.trim();
      }
      const previewSource =
        msg.content?.trim() ||
        msg.errorInfo?.title ||
        msg.error ||
        msg.reasoning?.trim() ||
        '';
      openItem.answerPreview = stripMarkdownForPreview(previewSource, 84);
      openItem = null;
    }
  }

  return items;
}

function countTokenOccurrences(text: string, lowerTokens: readonly string[]): number {
  if (!text) return 0;
  const lower = text.toLowerCase();
  let total = 0;
  for (const token of lowerTokens) {
    if (!token) continue;
    let pos = 0;
    while (pos <= lower.length - token.length) {
      const idx = lower.indexOf(token, pos);
      if (idx === -1) break;
      total += 1;
      pos = idx + token.length;
    }
  }
  return total;
}

function buildCenteredSnippet(
  rawText: string,
  lowerTokens: readonly string[],
  maxLen = 90,
): string {
  const normalized = rawText.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (normalized.length <= maxLen) return normalized;

  const lower = normalized.toLowerCase();
  let earliestIdx = -1;
  let earliestLen = 0;
  for (const token of lowerTokens) {
    const idx = lower.indexOf(token);
    if (idx !== -1 && (earliestIdx === -1 || idx < earliestIdx)) {
      earliestIdx = idx;
      earliestLen = token.length;
    }
  }

  if (earliestIdx === -1) {
    return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
  }

  const center = earliestIdx + Math.floor(earliestLen / 2);
  const halfBefore = Math.floor(maxLen * 0.4);
  let start = Math.max(0, center - halfBefore);
  let end = start + maxLen;
  if (end > normalized.length) {
    end = normalized.length;
    start = Math.max(0, end - maxLen);
  }
  // Ensure the matched token itself stays fully inside [start, end]
  if (earliestIdx < start) {
    start = earliestIdx;
    end = Math.min(normalized.length, start + maxLen);
  } else if (earliestIdx + earliestLen > end) {
    end = Math.min(normalized.length, earliestIdx + earliestLen + 8);
    start = Math.max(0, end - maxLen);
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < normalized.length ? '…' : '';
  return `${prefix}${normalized.slice(start, end).trim()}${suffix}`;
}

/**
 * Case-insensitive multi-token search across user questions, assistant replies,
 * assistant reasoning traces, and context labels.
 */
export function searchAiThreadMessages(
  messages: readonly AiMessageRecord[],
  query: string,
): AiThreadSearchMatch[] {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return [];
  const lowerTokens = tokens.map((t) => t.toLowerCase());

  const matches: AiThreadSearchMatch[] = [];
  let turnCounter = 0;
  let activeTurnIndex = 0;

  for (const msg of messages) {
    if (msg.kind === 'context_divider') {
      activeTurnIndex = 0;
      continue;
    }

    if (msg.role === 'user') {
      turnCounter += 1;
      activeTurnIndex = turnCounter;
    }

    const contextText = msg.contextLabel ?? '';
    const contentText = msg.content ?? '';
    const reasoningText = msg.role === 'assistant' ? (msg.reasoning ?? '') : '';

    const combinedLower =
      msg.role === 'user'
        ? `${contentText}\n${contextText}`.toLowerCase()
        : `${contentText}\n${reasoningText}\n${contextText}`.toLowerCase();

    // Every query token must appear somewhere in this message's searchable fields
    const allTokensPresent = lowerTokens.every((tok) => combinedLower.includes(tok));
    if (!allTokensPresent) continue;

    const matchedIn: Array<'question' | 'content' | 'reasoning' | 'context'> = [];
    let matchCount = 0;

    if (msg.role === 'user') {
      const qHits = countTokenOccurrences(contentText, lowerTokens);
      if (qHits > 0) {
        matchedIn.push('question');
        matchCount += qHits;
      }
      const ctxHits = countTokenOccurrences(contextText, lowerTokens);
      if (ctxHits > 0) {
        matchedIn.push('context');
        matchCount += ctxHits;
      }
      const snippetSource = qHits > 0 ? contentText : contextText;
      matches.push({
        messageId: msg.id,
        role: 'user',
        turnIndex: activeTurnIndex,
        matchedIn,
        snippet: buildCenteredSnippet(snippetSource, lowerTokens, 90),
        matchCount,
      });
    } else {
      const cHits = countTokenOccurrences(contentText, lowerTokens);
      if (cHits > 0) {
        matchedIn.push('content');
        matchCount += cHits;
      }
      const rHits = countTokenOccurrences(reasoningText, lowerTokens);
      if (rHits > 0) {
        matchedIn.push('reasoning');
        matchCount += rHits;
      }
      const ctxHits = countTokenOccurrences(contextText, lowerTokens);
      if (ctxHits > 0) {
        matchedIn.push('context');
        matchCount += ctxHits;
      }
      const snippetSource =
        cHits > 0 ? contentText : rHits > 0 ? reasoningText : contextText;
      matches.push({
        messageId: msg.id,
        role: 'assistant',
        turnIndex: activeTurnIndex,
        matchedIn,
        snippet: buildCenteredSnippet(snippetSource, lowerTokens, 90),
        matchCount,
      });
    }
  }

  return matches;
}

/**
 * Pure XSS-safe tokenizer for rendering `<mark>` highlights in React without `dangerouslySetInnerHTML`.
 * Preserves every character and safely escapes regex metacharacters (e.g. `C++`, `$O(n)$`).
 */
export function splitHighlightSegments(
  text: string,
  query: string,
): HighlightSegment[] {
  if (!text) return [];
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) {
    return [{ text, hit: false }];
  }

  // Sort longer tokens first so overlapping prefixes (and exact multi-word phrases) prefer the longer match
  const trimmed = query.trim();
  const candidates =
    tokens.length > 1 && trimmed
      ? [trimmed, ...tokens]
      : [...tokens];
  const sorted = candidates.sort((a, b) => b.length - a.length);
  const pattern = new RegExp(sorted.map(escapeRegExp).join('|'), 'gi');

  const segments: HighlightSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    const matchedText = match[0];
    if (!matchedText) {
      pattern.lastIndex += 1;
      continue;
    }
    const start = match.index;
    if (start > lastIndex) {
      segments.push({ text: text.slice(lastIndex, start), hit: false });
    }
    segments.push({ text: matchedText, hit: true });
    lastIndex = start + matchedText.length;
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), hit: false });
  }

  return segments.length > 0 ? segments : [{ text, hit: false }];
}

function hasValidConceptId(
  validConceptIds: ReadonlySet<string> | Readonly<Record<string, unknown>>,
  id: string | null | undefined,
): id is string {
  if (!id) return false;
  if (validConceptIds instanceof Set) {
    return validConceptIds.has(id);
  }
  return Boolean((validConceptIds as Readonly<Record<string, unknown>>)[id]);
}

/**
 * Deterministic priority resolver for which concept card should receive an AI Q&A annotation:
 * 1. Explicit anchor concept on the preceding user question
 * 2. Active AI context seed concept
 * 3. Currently focused/active concept card on the reading page (`activeConceptId`)
 * 4. First concept in the currently open module that is also cited in the reply,
 *    or otherwise the first concept of the currently open module
 * 5. First cited concept in the assistant reply
 * 6. First cross-chapter pinned concept on the active thread
 * 7. Active thread's anchor concept
 * 8. First concept of the course
 */
export function resolveDefaultAnnotationTarget(
  input: ResolveDefaultAnnotationTargetInput,
): string {
  const { validConceptIds } = input;
  const isValid = (id: string | null | undefined): id is string =>
    hasValidConceptId(validConceptIds, id);

  if (isValid(input.prevUserAnchorConceptId)) return input.prevUserAnchorConceptId;
  if (isValid(input.seedConceptId)) return input.seedConceptId;
  if (isValid(input.activeConceptId)) return input.activeConceptId;

  const validModuleIds = (input.currentModuleConceptIds ?? []).filter(isValid);
  const validCitedIds = (input.citedConceptIds ?? []).filter(isValid);

  if (validModuleIds.length > 0) {
    if (validCitedIds.length > 0) {
      const citedSet = new Set(validCitedIds);
      const moduleCitedMatch = validModuleIds.find((cid) => citedSet.has(cid));
      if (moduleCitedMatch) return moduleCitedMatch;
    }
    return validModuleIds[0];
  }

  if (validCitedIds.length > 0) return validCitedIds[0];

  for (const cid of input.threadPinnedConceptIds ?? []) {
    if (isValid(cid)) return cid;
  }

  if (isValid(input.threadAnchorConceptId)) return input.threadAnchorConceptId;

  for (const cid of input.orderedCourseConceptIds ?? []) {
    if (isValid(cid)) return cid;
  }

  return '';
}
