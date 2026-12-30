import type { CompiledCourse, MasteryStatus } from '@schema/index';
import {
  GLOBAL_MEMORY_COURSE_ID,
  type AiMemoryKind,
  type AiMemoryOrigin,
  type AiMemoryRecord,
  type AiThreadRecord,
  type StoredFsrsCard,
  type WrongItemRecord,
} from './db';
import { getConceptTopologyNeighborhood } from '@/lib/concept-topology';
import { masteryToScore, normalizeMasteryStatus } from '@/lib/mastery';

export interface RetrieveMemoryOptions {
  courseId: string;
  query?: string;
  conceptIds?: readonly string[];
  getConceptStatus?: (conceptId: string) => MasteryStatus;
  unresolvedWrongConceptIds?: ReadonlySet<string>;
  maxPinned?: number;
  maxTotal?: number;
  maxChars?: number;
}

export interface RetrievedMemoriesResult {
  pinnedMemories: AiMemoryRecord[];
  dynamicMemories: AiMemoryRecord[];
  allSelected: AiMemoryRecord[];
  totalChars: number;
}

export interface AiMemoryDraft {
  kind: AiMemoryKind;
  courseId: string;
  title: string;
  content: string;
  conceptIds: string[];
  tags: string[];
  sourceThreadId?: string;
  origin?: AiMemoryOrigin;
  sourceQuote?: string;
  preferenceSlot?: string;
  /** When Track B detects a same-slot conflict with an existing unpinned memory, stores its ID to replace cleanly. */
  replacesMemoryId?: string;
  pinned: boolean;
}

export const AI_MEMORY_KIND_LABELS: Record<AiMemoryKind, string> = {
  preference: '学习偏好',
  misconception: '易错盲区',
  mnemonic: '记忆口诀',
  exam_focus: '考向重点',
};

const VALID_MEMORY_KINDS = new Set<AiMemoryKind>([
  'preference',
  'misconception',
  'mnemonic',
  'exam_focus',
]);

/**
 * Auto-mutes unpinned `misconception` memories once every linked concept reaches
 * mastery >= 4 (`level_4` or `level_5`) and has zero unresolved wrong items.
 */
export function isMemoryCooled(
  memory: AiMemoryRecord,
  getConceptStatus?: (conceptId: string) => MasteryStatus,
  unresolvedWrongConceptIds?: ReadonlySet<string>,
): boolean {
  if (memory.pinned) return false;
  if (memory.kind !== 'misconception') return false;
  if (!memory.conceptIds || memory.conceptIds.length === 0) return false;
  if (!getConceptStatus) return false;

  for (const cid of memory.conceptIds) {
    const score = masteryToScore(normalizeMasteryStatus(getConceptStatus(cid)));
    if (score < 4) return false;
    if (unresolvedWrongConceptIds && unresolvedWrongConceptIds.has(cid)) return false;
  }
  return true;
}

function memoryCharSize(m: AiMemoryRecord): number {
  return m.title.length + m.content.length + m.tags.join(',').length + 24;
}

function extractQueryTerms(query: string): string[] {
  const cleaned = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_+-]+/gu, ' ')
    .trim();
  if (!cleaned) return [];
  return Array.from(new Set(cleaned.split(/\s+/).filter((t) => t.length >= 2)));
}

function scoreDynamicMemory(
  memory: AiMemoryRecord,
  conceptSet: ReadonlySet<string>,
  queryLower: string,
  queryTerms: readonly string[],
): number {
  let score = 0;

  // Strong boost for linked concept overlap
  let overlap = 0;
  for (const cid of memory.conceptIds) {
    if (conceptSet.has(cid)) overlap++;
  }
  score += overlap * 12;

  // Keyword hits in title / tags / content
  const safeTags = Array.isArray(memory.tags) ? memory.tags : [];
  const haystack = `${memory.title} ${safeTags.join(' ')} ${memory.content}`.toLowerCase();
  if (queryLower) {
    if (memory.title.toLowerCase().includes(queryLower) || queryLower.includes(memory.title.toLowerCase())) {
      score += 6;
    }
    for (const term of queryTerms) {
      if (haystack.includes(term)) {
        score += 3;
      }
    }
    for (const tag of safeTags) {
      if (tag && queryLower.includes(tag.toLowerCase())) {
        score += 4;
      }
    }
  }

  // Global preference receives baseline relevance even without explicit concept overlap
  if (memory.kind === 'preference') {
    score += 4;
  }

  // Gentle recency & usage tie-breakers
  score += Math.min(2, memory.useCount * 0.2);
  return score;
}

/**
 * Selects active, non-cooled memories for prompt injection:
 * - Strictly enforces `__global__` scope ONLY for `kind === 'preference'`
 * - Caps pinned memories (default 4) for KV-stable systemPrompt injection
 * - Caps total memories (default 6) and total chars (default 1200)
 */
export function retrieveRelevantMemories(
  memories: readonly AiMemoryRecord[],
  options: RetrieveMemoryOptions,
): RetrievedMemoriesResult {
  const maxPinned = options.maxPinned ?? 4;
  const maxTotal = options.maxTotal ?? 6;
  const maxChars = options.maxChars ?? 1200;
  const conceptSet = new Set(options.conceptIds ?? []);
  const queryLower = (options.query ?? '').trim().toLowerCase();
  const queryTerms = extractQueryTerms(queryLower);

  const eligible = memories.filter((m) => {
    if (!m || !m.enabled) return false;
    if (m.courseId === GLOBAL_MEMORY_COURSE_ID) {
      // HARD SECURITY/DOMAIN INVARIANT: only `preference` may be global
      if (m.kind !== 'preference') return false;
    } else if (m.courseId !== options.courseId) {
      return false;
    }
    if (isMemoryCooled(m, options.getConceptStatus, options.unresolvedWrongConceptIds)) {
      return false;
    }
    return true;
  });

  // 1. Pinned memories (ordered deterministically for KV prefix cache stability)
  const pinnedCandidates = eligible
    .filter((m) => m.pinned)
    .sort((a, b) => {
      if (a.kind === 'preference' && b.kind !== 'preference') return -1;
      if (b.kind === 'preference' && a.kind !== 'preference') return 1;
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      return a.id.localeCompare(b.id);
    });

  const pinnedMemories: AiMemoryRecord[] = [];
  let usedChars = 0;

  for (const m of pinnedCandidates) {
    if (pinnedMemories.length >= maxPinned || pinnedMemories.length >= maxTotal) break;
    const size = memoryCharSize(m);
    if (usedChars + size > maxChars && pinnedMemories.length > 0) continue;
    pinnedMemories.push(m);
    usedChars += size;
  }

  // 2. Dynamic non-pinned memories ranked by concept overlap + query match
  const dynamicCandidates = eligible
    .filter((m) => !m.pinned)
    .map((m) => ({
      memory: m,
      score: scoreDynamicMemory(m, conceptSet, queryLower, queryTerms),
    }))
    .filter((item) => item.score > 0 || (conceptSet.size === 0 && !queryLower))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.memory.updatedAt - a.memory.updatedAt;
    });

  const dynamicMemories: AiMemoryRecord[] = [];
  for (const { memory } of dynamicCandidates) {
    if (pinnedMemories.length + dynamicMemories.length >= maxTotal) break;
    const size = memoryCharSize(memory);
    if (usedChars + size > maxChars) continue;
    dynamicMemories.push(memory);
    usedChars += size;
  }

  return {
    pinnedMemories,
    dynamicMemories,
    allSelected: [...pinnedMemories, ...dynamicMemories],
    totalChars: usedChars,
  };
}

/**
 * Builds a structured distillation prompt for extracting reusable personal study memories
 * from an AI tutor conversation thread.
 */
export function buildMemoryDistillPrompt(
  thread: AiThreadRecord,
  course: CompiledCourse,
): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = [
    '你是一个学习记忆提炼助手。你的任务是从学生与课程 AI 助教的对话中，提炼 1–4 条高价值、可复用的长期学习记忆卡片，严格输出纯 JSON 数组，不要输出多余解释。',
    '记忆类型 kind 仅允许以下四种：',
    '- "preference": 学生的稳定讲解偏好（如喜欢先类比再看公式、偏好中文主讲+保留英文术语；仅此类可选 global: true）',
    '- "misconception": 学生暴露出的具体概念混淆或高频易错点（必须绑定本课程 conceptIds）',
    '- "mnemonic": 对话中形成的好记口诀、判别步骤或直觉心智模型',
    '- "exam_focus": 考试常考切入点、重点题型或边界条件提醒',
    '每条 JSON 对象字段：{ "kind": "...", "title": "不超过24字标题", "content": "精炼1-3句可执行内容", "conceptIds": ["..."], "tags": ["..."], "sourceQuote": "引用学生原话中的一句关键依据(10-80字)", "global": false }。',
    '严禁提取任何密钥、Token、手机号、邮箱或隐私证件号；只提炼真实出现在学生对话中的信息；若对话没有值得长期记住的内容，返回空数组 []。',
  ].join('\n');

  const validConceptSummary = Object.values(course.concepts)
    .slice(0, 60)
    .map((rec) => `${rec.concept.id}: ${rec.concept.titleZh} (${rec.concept.titleEn})`)
    .join('\n');

  const transcript = thread.messages
    .filter((m) => !m.error && m.content.trim().length > 0)
    .slice(-16)
    .map((m) => {
      const roleLabel = m.role === 'user' ? '学生' : '助教';
      const body = m.content.trim().slice(0, 700);
      return `[${roleLabel}] ${body}`;
    })
    .join('\n\n');

  const userPrompt = [
    `课程：${course.meta.title.zh} (${course.meta.title.en}) [courseId: ${course.meta.id}]`,
    `对话标题：${thread.title}`,
    validConceptSummary ? `本课可用 conceptIds 参考：\n${validConceptSummary}` : '',
    `对话记录：\n${transcript}`,
    '请仅输出 JSON 数组：',
  ]
    .filter(Boolean)
    .join('\n\n');

  return { systemPrompt, userPrompt };
}

function extractJsonPayload(rawText: string): string {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]) {
    return fencedMatch[1].trim();
  }
  const firstBracket = trimmed.indexOf('[');
  const lastBracket = trimmed.lastIndexOf(']');
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    return trimmed.slice(firstBracket, lastBracket + 1);
  }
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

/**
 * Parses LLM distillation output into validated, editable `AiMemoryDraft` cards.
 * Strips markdown JSON code fences and strictly enforces global preference scoping.
 */
export function parseDistilledMemoryDrafts(
  rawText: string,
  courseId: string,
  options?: {
    sourceThreadId?: string;
    validConceptIds?: ReadonlySet<string>;
  },
): AiMemoryDraft[] {
  if (!rawText || !rawText.trim()) return [];
  const candidateJson = extractJsonPayload(rawText);

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidateJson);
  } catch {
    return [];
  }

  let items: unknown[] = [];
  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.memories)) items = obj.memories;
    else if (Array.isArray(obj.items)) items = obj.items;
    else items = [obj];
  }

  const drafts: AiMemoryDraft[] = [];
  const seenTitles = new Set<string>();

  for (const rawItem of items) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const obj = rawItem as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 80) : '';
    const content = typeof obj.content === 'string' ? obj.content.trim().slice(0, 600) : '';
    if (!title || !content) continue;

    const dedupeKey = title.toLowerCase();
    if (seenTitles.has(dedupeKey)) continue;
    seenTitles.add(dedupeKey);

    const kind: AiMemoryKind =
      typeof obj.kind === 'string' && VALID_MEMORY_KINDS.has(obj.kind as AiMemoryKind)
        ? (obj.kind as AiMemoryKind)
        : 'exam_focus';

    const wantsGlobal =
      obj.global === true ||
      obj.scope === 'global' ||
      obj.courseId === GLOBAL_MEMORY_COURSE_ID;

    // STRICT INVARIANT: only `preference` may become `__global__`
    const resolvedCourseId =
      kind === 'preference' && wantsGlobal ? GLOBAL_MEMORY_COURSE_ID : courseId;

    const rawConceptIds = Array.isArray(obj.conceptIds) ? obj.conceptIds : [];
    const conceptIds = Array.from(
      new Set(
        rawConceptIds
          .filter((cid): cid is string => typeof cid === 'string' && cid.trim().length > 0)
          .map((cid) => cid.trim())
          .filter((cid) =>
            options?.validConceptIds ? options.validConceptIds.has(cid) : true,
          ),
      ),
    );

    const rawTags = Array.isArray(obj.tags) ? obj.tags : [];
    const tags = Array.from(
      new Set(
        rawTags
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .map((t) => t.trim().slice(0, 24)),
      ),
    ).slice(0, 6);

    const rawSourceQuote =
      typeof obj.sourceQuote === 'string' && obj.sourceQuote.trim()
        ? obj.sourceQuote.trim().slice(0, 200)
        : undefined;

    drafts.push({
      kind,
      courseId: resolvedCourseId,
      title,
      content,
      conceptIds,
      tags,
      sourceThreadId: options?.sourceThreadId,
      ...(rawSourceQuote ? { sourceQuote: rawSourceQuote } : {}),
      pinned: kind === 'preference' && wantsGlobal,
    });

    if (drafts.length >= 6) break;
  }

  return drafts;
}

// ─────────────────────────────────────────────────────────────────────────────
// Track A: Zero-Token, Zero-Hallucination Live Learner Profile (<= 350 chars)
// ─────────────────────────────────────────────────────────────────────────────

export interface BuildTrackAProfileOptions {
  course: CompiledCourse;
  focusConceptIds?: readonly string[] | ReadonlySet<string>;
  getConceptStatus?: (conceptId: string) => MasteryStatus;
  wrongItems?: readonly WrongItemRecord[];
  fsrsCards?: readonly StoredFsrsCard[];
  maxChars?: number;
}

/**
 * Synthesizes a compact `<= 350`-char `<learner_profile>` from local mastery, FSRS lapses,
 * unresolved mistakes, and 2-hop prerequisite topology around the current focus concepts.
 * Designed strictly for `<turn_context>` injection (NEVER `systemPrompt`) so KV prefix cache stays intact.
 */
export function buildTrackALearnerProfile(options: BuildTrackAProfileOptions): string {
  const { course, getConceptStatus, wrongItems = [], fsrsCards = [] } = options;
  const maxChars = Math.min(350, Math.max(120, options.maxChars ?? 350));

  const rawFocus: string[] =
    options.focusConceptIds instanceof Set
      ? Array.from(options.focusConceptIds)
      : Array.isArray(options.focusConceptIds)
        ? [...options.focusConceptIds]
        : [];
  const focusList: string[] = Array.from(
    new Set(rawFocus.filter((cid) => Boolean(course.concepts[cid]))),
  );

  // Build quick telemetry maps
  const unresolvedWrongCounts = new Map<string, number>();
  for (const w of wrongItems) {
    if (w.resolved) continue;
    for (const cid of w.conceptIds) {
      unresolvedWrongCounts.set(cid, (unresolvedWrongCounts.get(cid) ?? 0) + Math.max(1, w.wrongCount));
    }
  }

  const fsrsLapseCounts = new Map<string, number>();
  for (const card of fsrsCards) {
    const lapses = card.lapses ?? 0;
    if (lapses >= 2) {
      fsrsLapseCounts.set(card.conceptId, Math.max(fsrsLapseCounts.get(card.conceptId) ?? 0, lapses));
    }
  }

  // Gather 2-hop prerequisite neighborhood around focus concepts
  const neighborhoodIds = new Set<string>(focusList);
  for (const cid of focusList.slice(0, 4)) {
    const topo = getConceptTopologyNeighborhood(course, cid, {
      maxAncestorHops: 2,
      maxDescendantHops: 2,
      maxSharedParentSiblings: 3,
      maxSameLayerPeers: 2,
    });
    if (!topo) continue;
    for (const a of topo.ancestorChain) neighborhoodIds.add(a);
    for (const d of topo.descendantChain.slice(0, 3)) neighborhoodIds.add(d);
    for (const s of topo.sharedParentSiblings.slice(0, 3)) neighborhoodIds.add(s);
  }

  const masteredAnchors: string[] = [];
  const weakSpots: string[] = [];
  const seenMastered = new Set<string>();
  const seenWeak = new Set<string>();

  const candidatePool =
    neighborhoodIds.size > 0
      ? Array.from(neighborhoodIds)
      : Object.keys(course.concepts).slice(0, 60);

  for (const cid of candidatePool) {
    const rec = course.concepts[cid];
    if (!rec) continue;
    const score = getConceptStatus
      ? masteryToScore(normalizeMasteryStatus(getConceptStatus(cid)))
      : 0;
    const wrongs = unresolvedWrongCounts.get(cid) ?? 0;
    const lapses = fsrsLapseCounts.get(cid) ?? 0;
    const label = rec.concept.titleZh || rec.concept.titleEn;

    if (score >= 4 && wrongs === 0 && !seenMastered.has(cid)) {
      seenMastered.add(cid);
      masteredAnchors.push(label);
    } else if ((score > 0 && score <= 2) || wrongs > 0 || lapses >= 2) {
      if (!seenWeak.has(cid)) {
        seenWeak.add(cid);
        const reasons: string[] = [];
        if (score > 0 && score <= 2) reasons.push(`${score}分`);
        if (wrongs > 0) reasons.push(`错${wrongs}`);
        if (lapses >= 2) reasons.push(`忘${lapses}`);
        weakSpots.push(reasons.length > 0 ? `${label}(${reasons.join('/')})` : label);
      }
    }
  }

  // Fallback global weak spots from unresolved wrong items if neighborhood was quiet
  if (weakSpots.length === 0 && unresolvedWrongCounts.size > 0) {
    const topWrongs = Array.from(unresolvedWrongCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    for (const [cid, count] of topWrongs) {
      const rec = course.concepts[cid];
      if (!rec) continue;
      weakSpots.push(`${rec.concept.titleZh || rec.concept.titleEn}(错${count})`);
    }
  }

  const lines: string[] = [];
  if (masteredAnchors.length > 0) {
    lines.push(`已掌握可类比锚点：${masteredAnchors.slice(0, 3).join('、')}`);
  }
  if (weakSpots.length > 0) {
    lines.push(`当前薄弱卡点：${weakSpots.slice(0, 3).join('、')}`);
  }
  if (lines.length === 0) return '';

  const openTag = '<learner_profile>';
  const closeTag = '</learner_profile>';
  const overhead = openTag.length + closeTag.length + 2;
  const maxInner = Math.max(24, maxChars - overhead);
  let body = lines.join('\n');
  if (body.length > maxInner) {
    body = `${body.slice(0, Math.max(1, maxInner - 1)).trimEnd()}…`;
  }
  return `${openTag}\n${body}\n${closeTag}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Track B: Unified Hard Memory Pipeline (Sanitize -> Quote Verify -> Dedup -> Slot Conflict)
// ─────────────────────────────────────────────────────────────────────────────

const SECRET_AND_PII_PATTERNS: readonly RegExp[] = [
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g,
  /\bAIza[0-9A-Za-z_-]{28,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  /(?<!\d)1[3-9]\d{9}(?!\d)/g,
  /(?<!\d)\d{17}[\dXx](?!\d)/g,
];

export function containsSecretOrPii(text: string, extraSecrets?: readonly string[]): boolean {
  if (!text) return false;
  for (const secret of extraSecrets ?? []) {
    const clean = secret.trim();
    if (clean.length >= 6 && text.includes(clean)) return true;
  }
  for (const re of SECRET_AND_PII_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(text)) return true;
  }
  return false;
}

export function sanitizeMemoryText(
  text: string,
  extraSecrets?: readonly string[],
): { sanitized: string; redacted: boolean } {
  let out = text;
  let redacted = false;
  for (const secret of extraSecrets ?? []) {
    const clean = secret.trim();
    if (clean.length >= 6 && out.includes(clean)) {
      out = out.split(clean).join('[已脱敏]');
      redacted = true;
    }
  }
  for (const re of SECRET_AND_PII_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(out)) {
      re.lastIndex = 0;
      out = out.replace(re, '[已脱敏]');
      redacted = true;
    }
  }
  return { sanitized: out.trim(), redacted };
}

function normalizeForQuoteMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .trim();
}

function tokenizeForJaccard(text: string): Set<string> {
  const tokens = new Set<string>();
  const lower = text.toLowerCase();
  // Latin / alphanumeric terms
  for (const match of lower.matchAll(/[a-z0-9_+-]{2,}/g)) {
    tokens.add(match[0]);
  }
  // CJK character bigrams (with single char fallback for 1-char segments)
  for (const match of lower.matchAll(/[\u4e00-\u9fff]+/g)) {
    const seg = match[0];
    if (seg.length === 1) {
      tokens.add(seg);
    } else {
      for (let i = 0; i < seg.length - 1; i++) {
        tokens.add(seg.slice(i, i + 2));
      }
    }
  }
  return tokens;
}

export function computeTokenJaccard(a: string, b: string): number {
  const setA = tokenizeForJaccard(a);
  const setB = tokenizeForJaccard(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

/**
 * Verifies that `sourceQuote` genuinely comes from one of the user's own utterances
 * in the thread (prevents LLM hallucinated preferences/misconceptions).
 */
export function verifyQuoteInUserMessages(
  sourceQuote: string | undefined,
  userMessages: readonly string[],
): boolean {
  if (!sourceQuote || !sourceQuote.trim()) return false;
  const normQuote = normalizeForQuoteMatch(sourceQuote);
  if (normQuote.length < 4) return false;

  const normUsers = userMessages.map(normalizeForQuoteMatch).filter((u) => u.length >= 4);
  if (normUsers.length === 0) return false;

  // 1. Direct verbatim substring check (fast exact path)
  for (const u of normUsers) {
    if (u.includes(normQuote) || (u.length >= 8 && normQuote.includes(u))) {
      return true;
    }
  }

  // 2. High-overlap token containment check (>= 70% of quote tokens present in a single user utterance)
  const quoteTokens = tokenizeForJaccard(sourceQuote);
  if (quoteTokens.size < 2) return false;
  for (const rawUser of userMessages) {
    const userTokens = tokenizeForJaccard(rawUser);
    if (userTokens.size === 0) continue;
    let hits = 0;
    for (const tok of quoteTokens) {
      if (userTokens.has(tok)) hits++;
    }
    if (hits / quoteTokens.size >= 0.7) {
      return true;
    }
  }
  return false;
}

const PREFERENCE_SLOT_RULES: ReadonlyArray<{ slot: string; pattern: RegExp }> = [
  { slot: 'language_ratio', pattern: /中英|双语|英文术语|全英文|全中文|english|bilingual|terminology/i },
  { slot: 'explanation_style', pattern: /费曼|类比|直觉|苏格拉底|启发|追问|analogy|intuition|socratic|feynman/i },
  { slot: 'formula_rigor', pattern: /公式|推导|严谨|形式化|数学|latex|formal|proof|derivation/i },
  { slot: 'response_length', pattern: /简短|精简|简洁|详细|展开|要点|清单|concise|brief|detailed|bullet/i },
  { slot: 'example_style', pattern: /例题|反例|代码|图示|表格|对比|example|counterexample|table|diagram/i },
];

export function inferPreferenceSlot(title: string, content: string): string | undefined {
  const combined = `${title} ${content}`;
  for (const rule of PREFERENCE_SLOT_RULES) {
    if (rule.pattern.test(combined)) {
      return rule.slot;
    }
  }
  return undefined;
}

export interface TrackBPipelineOptions {
  userMessages: readonly string[];
  existingMemories: readonly AiMemoryRecord[];
  extraSecrets?: readonly string[];
  /** Jaccard duplicate threshold; defaults to 0.72 per spec. */
  jaccardThreshold?: number;
  /** Require verified user-utterance quote (default true for automated Track B). */
  requireQuoteVerification?: boolean;
}

export interface TrackBPipelineResult {
  accepted: AiMemoryDraft[];
  rejectedSecretOrPii: number;
  rejectedUnverifiedQuote: number;
  skippedDuplicates: number;
  replacedIds: string[];
}

/**
 * Unified Track B hard pipeline enforced before BOTH staging-inbox and auto-safe storage:
 * 1) Secret / PII firewall (rejects raw secrets/PII or redacts cleanly)
 * 2) User-utterance quote verification
 * 3) Token Jaccard >= 0.72 deduplication against existing & batch memories
 * 4) Preference slot conflict detection (replaces older unpinned same-slot memory; never overrides pinned)
 * 5) Hard safety guard: `pinned: false`, `origin: 'auto_distilled'`
 */
export function runTrackBMemoryPipeline(
  rawDrafts: readonly AiMemoryDraft[],
  options: TrackBPipelineOptions,
): TrackBPipelineResult {
  const threshold = options.jaccardThreshold ?? 0.72;
  const requireQuote = options.requireQuoteVerification !== false;

  const accepted: AiMemoryDraft[] = [];
  const replacedIds: string[] = [];
  let rejectedSecretOrPii = 0;
  let rejectedUnverifiedQuote = 0;
  let skippedDuplicates = 0;

  const existingTexts = options.existingMemories.map((m) => `${m.title} ${m.content}`);

  for (const draft of rawDrafts) {
    // 1. Secret / PII firewall: reject if candidate contains raw secrets or sensitive PII
    if (
      containsSecretOrPii(draft.title, options.extraSecrets) ||
      containsSecretOrPii(draft.content, options.extraSecrets) ||
      (draft.sourceQuote && containsSecretOrPii(draft.sourceQuote, options.extraSecrets))
    ) {
      rejectedSecretOrPii++;
      continue;
    }

    const cleanTitle = sanitizeMemoryText(draft.title, options.extraSecrets).sanitized;
    const cleanContent = sanitizeMemoryText(draft.content, options.extraSecrets).sanitized;
    const cleanQuote = draft.sourceQuote
      ? sanitizeMemoryText(draft.sourceQuote, options.extraSecrets).sanitized
      : undefined;

    if (!cleanTitle || !cleanContent) {
      rejectedSecretOrPii++;
      continue;
    }

    // 2. User-utterance quote verification
    if (requireQuote && !verifyQuoteInUserMessages(cleanQuote, options.userMessages)) {
      rejectedUnverifiedQuote++;
      continue;
    }

    // 3. Token Jaccard >= 0.72 deduplication (against existing + already accepted in batch)
    const candidateText = `${cleanTitle} ${cleanContent}`;
    let isDuplicate = false;
    for (const existingText of existingTexts) {
      if (computeTokenJaccard(candidateText, existingText) >= threshold) {
        isDuplicate = true;
        break;
      }
    }
    if (!isDuplicate) {
      for (const prev of accepted) {
        if (computeTokenJaccard(candidateText, `${prev.title} ${prev.content}`) >= threshold) {
          isDuplicate = true;
          break;
        }
      }
    }
    if (isDuplicate) {
      skippedDuplicates++;
      continue;
    }

    // 4. Preference slot conflict resolution (never overwrite a user-pinned preference)
    const preferenceSlot =
      draft.kind === 'preference'
        ? draft.preferenceSlot ?? inferPreferenceSlot(cleanTitle, cleanContent)
        : undefined;

    let replacesMemoryId: string | undefined;
    if (preferenceSlot) {
      const sameSlotExisting = options.existingMemories.find(
        (m) =>
          m.kind === 'preference' &&
          m.enabled &&
          (m.preferenceSlot === preferenceSlot ||
            inferPreferenceSlot(m.title, m.content) === preferenceSlot),
      );
      if (sameSlotExisting) {
        if (sameSlotExisting.pinned) {
          // Respect user's manually pinned hard preference — do not clobber
          skippedDuplicates++;
          continue;
        }
        replacesMemoryId = sameSlotExisting.id;
        replacedIds.push(sameSlotExisting.id);
      }
    }

    // 5. Hard safety guard: auto-distilled entries are NEVER auto-pinned
    accepted.push({
      ...draft,
      title: cleanTitle.slice(0, 80),
      content: cleanContent.slice(0, 600),
      ...(cleanQuote ? { sourceQuote: cleanQuote.slice(0, 200) } : {}),
      ...(preferenceSlot ? { preferenceSlot } : {}),
      ...(replacesMemoryId ? { replacesMemoryId } : {}),
      origin: 'auto_distilled',
      pinned: false,
    });
  }

  return {
    accepted,
    rejectedSecretOrPii,
    rejectedUnverifiedQuote,
    skippedDuplicates,
    replacedIds,
  };
}
