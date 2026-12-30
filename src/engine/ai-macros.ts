/**
 * ScholarKit v4.1 Unified Slash Macros (5 Built-In + User Custom) & Composer Trigger Lexer.
 *
 * Strictly locks built-in slash macros to 5:
 *   `/draw`, `/search`, `/compact`, `/clear`, `/memory`
 * Plus unlimited user-defined custom `/` macros persisted in `db.userSettings` (`kind: 'custom_macro'`).
 *
 * Security & UX invariants:
 * - Leading macro parsing ALWAYS runs BEFORE single-pass `interpolatePromptTemplate`, so substituted
 *   user text can never recursively trigger another slash macro.
 * - `/` only activates at start of input or chained immediately after a leading macro token (never inside URLs).
 * - `@` only activates at start of input or after whitespace (never inside emails like `a@b.com`).
 */

import { interpolatePromptTemplate } from './ai-prompts';

export const BUILT_IN_SLASH_MACROS = ['draw', 'search', 'compact', 'clear', 'memory'] as const;
export type BuiltInSlashMacroId = (typeof BUILT_IN_SLASH_MACROS)[number];

export const CUSTOM_MACRO_SETTING_KIND = 'custom_macro';
export const CUSTOM_MACRO_KEY_PREFIX = 'custom_macro:';

const BUILT_IN_MACRO_SET = new Set<string>(BUILT_IN_SLASH_MACROS);

export interface BuiltInSlashMacroDef {
  id: BuiltInSlashMacroId;
  slash: `/${BuiltInSlashMacroId}`;
  labelZh: string;
  labelEn: string;
  descriptionZh: string;
  descriptionEn: string;
  argHintZh?: string;
  argHintEn?: string;
  /** True for local/offline commands that execute BEFORE `isProfileReady` checks (P0-12). */
  offlineExecutable: boolean;
  /** True for chainable turn modifiers (`/draw`, `/search`); false for standalone commands. */
  isTurnModifier: boolean;
}

export const BUILT_IN_SLASH_MACRO_DEFS: readonly BuiltInSlashMacroDef[] = [
  {
    id: 'draw',
    slash: '/draw',
    labelZh: '绘图与插画',
    labelEn: 'Draw Diagram / Visual',
    descriptionZh: '按出版级标准调度 Mermaid / PlantUML 或 AI 插画（可与 /search 链式组合）',
    descriptionEn: 'Dispatch publication-grade Mermaid, PlantUML, or AI illustration (chainable with /search)',
    argHintZh: '描述要画的图...',
    argHintEn: 'Describe what to draw...',
    offlineExecutable: false,
    isTurnModifier: true,
  },
  {
    id: 'search',
    slash: '/search',
    labelZh: '联网搜索',
    labelEn: 'Web Search',
    descriptionZh: '单轮开启联网检索并附加 [W#] 溯源与媒体画廊（可与 /draw 链式组合）',
    descriptionEn: 'Enable one-shot web search with [W#] citations & media gallery (chainable with /draw)',
    argHintZh: '输入要搜索的问题...',
    argHintEn: 'Enter search question...',
    offlineExecutable: false,
    isTurnModifier: true,
  },
  {
    id: 'compact',
    slash: '/compact',
    labelZh: '压缩上下文',
    labelEn: 'Compact Context',
    descriptionZh: '生成结构化阶段锚点释放上下文窗口（可选聚焦主题；无 Key 自动本地压缩）',
    descriptionEn: 'Create a structured compaction anchor with optional focus (falls back to local offline compaction)',
    argHintZh: '[可选聚焦主题]',
    argHintEn: '[optional focus topic]',
    offlineExecutable: true,
    isTurnModifier: false,
  },
  {
    id: 'clear',
    slash: '/clear',
    labelZh: '清空上下文',
    labelEn: 'Clear Context',
    descriptionZh: '插入上下文分隔线，开启干净多轮对话（无需 API Key）',
    descriptionEn: 'Insert a context divider to start a fresh context window (works offline)',
    offlineExecutable: true,
    isTurnModifier: false,
  },
  {
    id: 'memory',
    slash: '/memory',
    labelZh: '记入长期记忆',
    labelEn: 'Save to Memory',
    descriptionZh: '附内容则立即经脱敏保存为个人记忆，无参数则打开记忆抽屉（无需 API Key）',
    descriptionEn: 'Save sanitized note directly to memory, or open the Memory drawer when empty (works offline)',
    argHintZh: '[可选记忆内容]',
    argHintEn: '[optional memory note]',
    offlineExecutable: true,
    isTurnModifier: false,
  },
] as const;

export interface AiCustomMacroRecord {
  id: string;
  trigger: string;
  label: string;
  description: string;
  template: string;
  linkedModeId?: string;
  enableSearch?: boolean;
  enableDraw?: boolean;
  executionMode: 'prefill' | 'auto_send';
  order: number;
  createdAt: number;
  updatedAt: number;
}

export const CUSTOM_MACRO_TRIGGER_RE =
  /^[a-z0-9\u4e00-\u9fa5][a-z0-9_\-\u4e00-\u9fa5]{0,23}$/i;

export function isBuiltInSlashMacro(trigger: string): trigger is BuiltInSlashMacroId {
  return BUILT_IN_MACRO_SET.has(trigger.trim().toLowerCase());
}

export function validateMacroTrigger(
  rawTrigger: string,
  existingMacros?: readonly AiCustomMacroRecord[],
  editingId?: string,
): { ok: true; normalized: string } | { ok: false; error: string } {
  const cleaned = rawTrigger.trim().replace(/^\/+/, '');
  if (!cleaned) {
    return { ok: false, error: '触发词不能为空' };
  }
  if (!CUSTOM_MACRO_TRIGGER_RE.test(cleaned)) {
    return {
      ok: false,
      error: '触发词仅支持字母、数字、中文、下划线与连字符（1–24 字符）',
    };
  }
  const lower = cleaned.toLowerCase();
  if (BUILT_IN_MACRO_SET.has(lower)) {
    return {
      ok: false,
      error: `/${lower} 为内置保留指令，不可覆盖`,
    };
  }
  if (existingMacros) {
    const dup = existingMacros.find(
      (m) => m.id !== editingId && m.trigger.toLowerCase() === lower,
    );
    if (dup) {
      return {
        ok: false,
        error: `/${cleaned} 已存在，请换一个触发词`,
      };
    }
  }
  return { ok: true, normalized: cleaned };
}

export function normalizeCustomMacro(raw: unknown): AiCustomMacroRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 64) : '';
  const rawTrigger = typeof obj.trigger === 'string' ? obj.trigger.trim().replace(/^\/+/, '') : '';
  const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 32) : '';
  const template = typeof obj.template === 'string' ? obj.template.trim().slice(0, 1200) : '';
  if (!id || !rawTrigger || !label || !template) return null;
  if (!CUSTOM_MACRO_TRIGGER_RE.test(rawTrigger)) return null;
  if (BUILT_IN_MACRO_SET.has(rawTrigger.toLowerCase())) return null;

  const now = Date.now();
  return {
    id,
    trigger: rawTrigger,
    label,
    description:
      typeof obj.description === 'string' ? obj.description.trim().slice(0, 120) : '',
    template,
    ...(typeof obj.linkedModeId === 'string' && obj.linkedModeId.trim()
      ? { linkedModeId: obj.linkedModeId.trim().slice(0, 64) }
      : {}),
    ...(obj.enableSearch ? { enableSearch: true } : {}),
    ...(obj.enableDraw ? { enableDraw: true } : {}),
    executionMode: obj.executionMode === 'auto_send' ? 'auto_send' : 'prefill',
    order: typeof obj.order === 'number' && Number.isFinite(obj.order) ? Math.floor(obj.order) : 0,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt) ? obj.createdAt : now,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : now,
  };
}

export interface ParsedLeadingSlashMacros {
  /** Standalone local/offline command when invoked directly (`/clear`, `/compact`, `/memory`). */
  standaloneCommand: 'compact' | 'clear' | 'memory' | null;
  /** Trailing argument for standalone commands (e.g. `/compact focus` or `/memory note`). */
  commandArg: string;
  /** Chainable built-in turn modifiers parsed from the start (`draw`, `search`). */
  builtInModifiers: Array<'draw' | 'search'>;
  /** First matching user custom macro if invoked at the start / after modifiers. */
  customMacro: AiCustomMacroRecord | null;
  /** Remaining user text after stripping matched leading macros. */
  cleanedQuery: string;
  /** Effective flags combining built-in modifiers and matched custom macro toggles. */
  enableSearch: boolean;
  enableDraw: boolean;
}

/**
 * Parses leading slash macros strictly from the start of user input.
 * Never touches `/` inside URLs (`https://...`) or mid-sentence prose.
 */
export function parseLeadingSlashMacros(
  rawInput: string,
  customMacros?: readonly AiCustomMacroRecord[],
): ParsedLeadingSlashMacros {
  const trimmed = (rawInput ?? '').trimStart();
  const customByLower = new Map<string, AiCustomMacroRecord>();
  for (const m of customMacros ?? []) {
    customByLower.set(m.trigger.toLowerCase(), m);
  }

  let rest = trimmed;
  const modifiers: Array<'draw' | 'search'> = [];
  const seenMod = new Set<string>();
  let matchedCustom: AiCustomMacroRecord | null = null;

  // Check standalone commands ONLY when they are the very first token
  const firstTokenMatch = rest.match(/^\/([a-z0-9_\-\u4e00-\u9fa5]+)(?:\s+([\s\S]*)|$)/i);
  if (firstTokenMatch) {
    const firstLower = firstTokenMatch[1].toLowerCase();
    if (firstLower === 'clear' || firstLower === 'compact' || firstLower === 'memory') {
      return {
        standaloneCommand: firstLower,
        commandArg: (firstTokenMatch[2] ?? '').trim(),
        builtInModifiers: [],
        customMacro: null,
        cleanedQuery: '',
        enableSearch: false,
        enableDraw: false,
      };
    }
  }

  // Parse chainable leading tokens (`/draw`, `/search`, or up to 1 custom macro)
  while (rest.startsWith('/')) {
    const m = rest.match(/^\/([a-z0-9_\-\u4e00-\u9fa5]+)(?:\s+|$)/i);
    if (!m) break;
    const tokenLower = m[1].toLowerCase();
    if (tokenLower === 'draw' || tokenLower === 'search') {
      if (!seenMod.has(tokenLower)) {
        seenMod.add(tokenLower);
        modifiers.push(tokenLower);
      }
      rest = rest.slice(m[0].length).trimStart();
      continue;
    }
    const custom = customByLower.get(tokenLower);
    if (custom && !matchedCustom) {
      matchedCustom = custom;
      rest = rest.slice(m[0].length).trimStart();
      continue;
    }
    // Unknown token -> stop consuming so user input stays intact
    break;
  }

  const cleanedQuery = rest.trim();
  return {
    standaloneCommand: null,
    commandArg: '',
    builtInModifiers: modifiers,
    customMacro: matchedCustom,
    cleanedQuery,
    enableSearch: seenMod.has('search') || Boolean(matchedCustom?.enableSearch),
    enableDraw: seenMod.has('draw') || Boolean(matchedCustom?.enableDraw),
  };
}

export interface ExpandCustomMacroResult {
  expandedText: string;
  effectiveExecutionMode: 'prefill' | 'auto_send';
}

/**
 * Expands a custom macro template in a single pass.
 * If the template references `{{input}}` and `vars.input` is empty, automatically degrades
 * `auto_send` to `prefill` so the user can finish typing before sending.
 */
export function expandCustomMacroTemplate(
  macro: AiCustomMacroRecord,
  vars: {
    input?: string;
    selection?: string;
    concept?: string;
    module?: string;
  },
): ExpandCustomMacroResult {
  const needsInput = /\{\{\s*input\s*\}\}/i.test(macro.template);
  const cleanInput = (vars.input ?? '').trim();
  const expandedText = interpolatePromptTemplate(macro.template, {
    input: cleanInput,
    selection: (vars.selection ?? '').trim(),
    concept: (vars.concept ?? '').trim(),
    module: (vars.module ?? '').trim(),
  }).trim();

  const effectiveExecutionMode: 'prefill' | 'auto_send' =
    macro.executionMode === 'auto_send' && (!needsInput || cleanInput.length > 0)
      ? 'auto_send'
      : 'prefill';

  return {
    expandedText: expandedText || cleanInput,
    effectiveExecutionMode,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Cursor-Aware Trigger Lexer (`/` and `@`)
// ─────────────────────────────────────────────────────────────────────────────

export interface ComposerTriggerMatch {
  kind: 'slash' | 'mention';
  query: string;
  replaceStart: number;
  replaceEnd: number;
}

/**
 * Detects an active `/` or `@` popup trigger immediately before `cursorOffset`:
 * - `/` matches ONLY at start of input or chained immediately after leading `/token ` sequences
 *   (e.g. `"/search /d|"` -> slash query `"d"`; `"https://a/b|"` -> null).
 * - `@` matches ONLY at start of input or after whitespace (`/(?:^|\s)@([^\s@]{0,40})$/`),
 *   so emails like `"user@example.com"` never misfire.
 */
export function detectComposerTriggerAtCursor(
  text: string,
  cursorOffset: number,
): ComposerTriggerMatch | null {
  const safeCursor = Math.max(0, Math.min(text.length, cursorOffset));
  const prefix = text.slice(0, safeCursor);

  // 1. Check leading / chained slash trigger
  const slashChainMatch = prefix.match(
    /^(\s*(?:\/[a-z0-9_\-\u4e00-\u9fa5]+\s+)*)\/([a-z0-9_\-\u4e00-\u9fa5]{0,24})$/i,
  );
  if (slashChainMatch) {
    const replaceStart = slashChainMatch[1].length;
    return {
      kind: 'slash',
      query: slashChainMatch[2],
      replaceStart,
      replaceEnd: safeCursor,
    };
  }

  // 2. Check `@mention` trigger preceded by start-of-string or whitespace
  const mentionMatch = prefix.match(/(^|\s)@([^\s@]{0,40})$/);
  if (mentionMatch) {
    const leadingWsLen = mentionMatch[1].length;
    const replaceStart = safeCursor - mentionMatch[0].length + leadingWsLen;
    return {
      kind: 'mention',
      query: mentionMatch[2],
      replaceStart,
      replaceEnd: safeCursor,
    };
  }

  return null;
}

export type ComposerMentionKind =
  | 'concept'
  | 'module'
  | 'wrong_book'
  | 'weakness_book'
  | 'attachment';

export interface ComposerMentionChip {
  id: string;
  kind: ComposerMentionKind;
  refId: string;
  label: string;
  subtitle?: string;
}

export const MAX_PENDING_MENTIONS = 6;

export function appendMentionChip(
  list: readonly ComposerMentionChip[],
  chip: ComposerMentionChip,
): ComposerMentionChip[] {
  if (list.some((item) => item.kind === chip.kind && item.refId === chip.refId)) {
    return [...list];
  }
  if (list.length >= MAX_PENDING_MENTIONS) {
    return [...list];
  }
  return [...list, chip];
}
