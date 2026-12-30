import type { CompiledCourse, MasteryStatus } from '@schema/index';
import {
  GLOBAL_MEMORY_COURSE_ID,
  type AiMemoryKind,
  type AiMemoryRecord,
  type AiThreadRecord,
} from './db';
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
    '每条 JSON 对象字段：{ "kind": "...", "title": "不超过24字标题", "content": "精炼1-3句可执行内容", "conceptIds": ["..."], "tags": ["..."], "global": false }。',
    '只提炼真实出现在对话中的信息；若对话没有值得长期记住的内容，返回空数组 []。',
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

    drafts.push({
      kind,
      courseId: resolvedCourseId,
      title,
      content,
      conceptIds,
      tags,
      sourceThreadId: options?.sourceThreadId,
      pinned: kind === 'preference' && wantsGlobal,
    });

    if (drafts.length >= 6) break;
  }

  return drafts;
}
