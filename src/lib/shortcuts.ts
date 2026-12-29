import { useCallback, useEffect, useMemo, useState } from 'react';

export type ShortcutGroupId = 'navigation' | 'cards' | 'study_ai';

export type ShortcutScope = 'global' | 'module' | 'filterable' | 'exam' | 'flashcards';

export type ShortcutActionId =
  // Navigation & Viewport
  | 'toggle-left-sidebar'
  | 'toggle-right-toc'
  | 'toggle-filter-bar'
  | 'open-command-palette'
  | 'quick-search'
  // Concept Card Flow
  | 'card-next'
  | 'card-prev'
  | 'card-flag'
  | 'card-bookmark'
  | 'card-note'
  | 'card-ask-ai'
  | 'card-mastery-1'
  | 'card-mastery-2'
  | 'card-mastery-3'
  | 'card-mastery-4'
  | 'card-mastery-5'
  // Study, Review & AI
  | 'toggle-ai-tutor'
  | 'toggle-cloze'
  | 'flashcard-flip'
  | 'exam-next'
  | 'exam-prev'
  | 'exam-flag'
  | 'toggle-shortcut-help'
  | 'close-layer';

export interface ShortcutDefinition {
  id: ShortcutActionId;
  group: ShortcutGroupId;
  defaultCombo: string;
  scope: ShortcutScope;
  label: string;
  description: string;
  customizable: boolean;
}

export type ShortcutBindingsMap = Record<ShortcutActionId, string>;

export interface ShortcutUpdateResult {
  bindings: ShortcutBindingsMap;
  conflicts: ShortcutDefinition[];
  applied: boolean;
  unboundIds: ShortcutActionId[];
}

export const SHORTCUTS_STORAGE_KEY = 'scholarkit:shortcuts:v1';
export const SHORTCUTS_CHANGE_EVENT = 'scholarkit:shortcuts-changed';

export const SHORTCUT_SCOPE_LABELS: Readonly<Record<ShortcutScope, string>> = {
  global: '全局',
  module: '模块视图',
  filterable: '筛选视图',
  exam: '模拟考试',
  flashcards: '闪卡复习',
};

export const SHORTCUT_GROUP_META: ReadonlyArray<{
  id: ShortcutGroupId;
  title: string;
}> = [
  { id: 'navigation', title: '导航与视口' },
  { id: 'cards', title: '知识卡键盘流' },
  { id: 'study_ai', title: '学习、复习与 AI' },
];

export const SHORTCUT_DEFINITIONS: readonly ShortcutDefinition[] = [
  // Navigation & Viewport
  {
    id: 'toggle-left-sidebar',
    group: 'navigation',
    defaultCombo: 'BracketLeft',
    scope: 'global',
    label: '折叠 / 展开左侧目录栏',
    description: '扩大主阅读区宽度，支持沉浸阅读与多栏切换',
    customizable: true,
  },
  {
    id: 'toggle-right-toc',
    group: 'navigation',
    defaultCombo: 'BracketRight',
    scope: 'module',
    label: '折叠 / 展开右侧章节大纲',
    description: '快速隐藏或恢复当前模块的知识大纲目录',
    customizable: true,
  },
  {
    id: 'toggle-filter-bar',
    group: 'navigation',
    defaultCombo: 'Backslash',
    scope: 'filterable',
    label: '切换多维筛选栏',
    description: '按标旗、掌握度、收藏夹与错题信号实时筛选',
    customizable: true,
  },
  {
    id: 'open-command-palette',
    group: 'navigation',
    defaultCombo: 'Mod+KeyK',
    scope: 'global',
    label: '打开命令面板',
    description: '快速跳转章节、知识点、术语与模拟考试',
    customizable: true,
  },
  {
    id: 'quick-search',
    group: 'navigation',
    defaultCombo: 'Slash',
    scope: 'global',
    label: '快速聚焦搜索',
    description: '在非输入状态下直接呼出全局双语检索',
    customizable: true,
  },

  // Concept Card Flow
  {
    id: 'card-next',
    group: 'cards',
    defaultCombo: 'KeyJ',
    scope: 'module',
    label: '下一张知识卡',
    description: '向下移动当前聚焦知识卡并平滑滚动到视口',
    customizable: true,
  },
  {
    id: 'card-prev',
    group: 'cards',
    defaultCombo: 'KeyK',
    scope: 'module',
    label: '上一张知识卡',
    description: '向上移动当前聚焦知识卡并平滑滚动到视口',
    customizable: true,
  },
  {
    id: 'card-flag',
    group: 'cards',
    defaultCombo: 'KeyF',
    scope: 'module',
    label: '标旗 / 取消标旗',
    description: '使用最近旗标颜色快速标记或取消当前知识卡',
    customizable: true,
  },
  {
    id: 'card-bookmark',
    group: 'cards',
    defaultCombo: 'KeyB',
    scope: 'module',
    label: '收藏 / 移出收藏夹',
    description: '一键加入或移出当前课程的「重点收藏」',
    customizable: true,
  },
  {
    id: 'card-note',
    group: 'cards',
    defaultCombo: 'KeyN',
    scope: 'module',
    label: '编辑个人批注',
    description: '展开并聚焦当前知识卡的个人批注输入框',
    customizable: true,
  },
  {
    id: 'card-ask-ai',
    group: 'cards',
    defaultCombo: 'KeyA',
    scope: 'module',
    label: '向 AI 助教提问当前卡',
    description: '携带当前知识卡上下文与拓扑脉络唤醒 AI 助教',
    customizable: true,
  },
  {
    id: 'card-mastery-1',
    group: 'cards',
    defaultCombo: 'Digit1',
    scope: 'module',
    label: '熟练度评 1 分',
    description: '将当前聚焦知识卡标为 1 分（陌生 / 需重学）',
    customizable: true,
  },
  {
    id: 'card-mastery-2',
    group: 'cards',
    defaultCombo: 'Digit2',
    scope: 'module',
    label: '熟练度评 2 分',
    description: '将当前聚焦知识卡标为 2 分（模糊 / 易混淆）',
    customizable: true,
  },
  {
    id: 'card-mastery-3',
    group: 'cards',
    defaultCombo: 'Digit3',
    scope: 'module',
    label: '熟练度评 3 分',
    description: '将当前聚焦知识卡标为 3 分（理解 / 待巩固）',
    customizable: true,
  },
  {
    id: 'card-mastery-4',
    group: 'cards',
    defaultCombo: 'Digit4',
    scope: 'module',
    label: '熟练度评 4 分',
    description: '将当前聚焦知识卡标为 4 分（熟练 / 可复述）',
    customizable: true,
  },
  {
    id: 'card-mastery-5',
    group: 'cards',
    defaultCombo: 'Digit5',
    scope: 'module',
    label: '熟练度评 5 分',
    description: '将当前聚焦知识卡标为 5 分（精通 / 可迁移）',
    customizable: true,
  },

  // Study, Review & AI
  {
    id: 'toggle-ai-tutor',
    group: 'study_ai',
    defaultCombo: 'Alt+KeyA',
    scope: 'global',
    label: '打开 / 切换 AI 助教',
    description: '快速打开右侧 AI 助教抽屉或关闭右侧面板',
    customizable: true,
  },
  {
    id: 'toggle-cloze',
    group: 'study_ai',
    defaultCombo: 'Alt+KeyC',
    scope: 'global',
    label: '切换全页挖空模式',
    description: '在阅读模式与全页主动回忆挖空之间切换',
    customizable: true,
  },
  {
    id: 'flashcard-flip',
    group: 'study_ai',
    defaultCombo: 'Space',
    scope: 'flashcards',
    label: '闪卡翻面查看答案',
    description: '在 FSRS 主动回忆闪卡中翻转查看背面参考答案',
    customizable: true,
  },
  {
    id: 'exam-next',
    group: 'study_ai',
    defaultCombo: 'KeyJ',
    scope: 'exam',
    label: '模拟考试下一题',
    description: '在模拟考试与刷题工作台中跳转到下一道题目',
    customizable: true,
  },
  {
    id: 'exam-prev',
    group: 'study_ai',
    defaultCombo: 'KeyK',
    scope: 'exam',
    label: '模拟考试上一题',
    description: '在模拟考试与刷题工作台中返回上一道题目',
    customizable: true,
  },
  {
    id: 'exam-flag',
    group: 'study_ai',
    defaultCombo: 'KeyF',
    scope: 'exam',
    label: '标记 / 取消标记当前试题',
    description: '在模拟考试中为当前题目添加或移除存疑标旗',
    customizable: true,
  },
  {
    id: 'toggle-shortcut-help',
    group: 'study_ai',
    defaultCombo: 'Shift+Slash',
    scope: 'global',
    label: '打开 / 关闭快捷键设置',
    description: '打开或关闭键盘快捷键自定义与速查面板',
    customizable: true,
  },
  {
    id: 'close-layer',
    group: 'study_ai',
    defaultCombo: 'Escape',
    scope: 'global',
    label: '逐层关闭浮层',
    description: '按优先级依次关闭弹窗、快捷键面板、右侧抽屉与分屏查看器',
    customizable: false,
  },
];

export const SHORTCUT_DEFINITION_MAP: Readonly<Record<ShortcutActionId, ShortcutDefinition>> =
  SHORTCUT_DEFINITIONS.reduce(
    (acc, def) => {
      acc[def.id] = def;
      return acc;
    },
    {} as Record<ShortcutActionId, ShortcutDefinition>,
  );

// ─────────────────────────────────────────────────────────────────────────────
// Backward-compatible static help groups (used by legacy consumers & v3 tests)
// ─────────────────────────────────────────────────────────────────────────────

export interface ShortcutItem {
  id: string;
  keys: string[];
  label: string;
  description: string;
  scope?: string;
}

export interface ShortcutGroup {
  id: ShortcutGroupId;
  title: string;
  items: readonly ShortcutItem[];
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    id: 'navigation',
    title: '导航与视口',
    items: [
      {
        id: 'toggle-left-sidebar',
        keys: ['['],
        label: '折叠 / 展开左侧目录栏',
        description: '扩大主阅读区宽度，支持沉浸阅读与多栏切换',
        scope: '全局',
      },
      {
        id: 'toggle-right-toc',
        keys: [']'],
        label: '折叠 / 展开右侧章节大纲',
        description: '快速隐藏或恢复当前模块的知识大纲目录',
        scope: '模块视图',
      },
      {
        id: 'toggle-filter-bar',
        keys: ['\\'],
        label: '切换多维筛选栏',
        description: '按标旗、掌握度、收藏夹与错题信号实时筛选',
        scope: '模块 / 收藏 / 图谱',
      },
      {
        id: 'open-command-palette',
        keys: ['⌘K', 'Ctrl+K'],
        label: '打开命令面板',
        description: '快速跳转章节、知识点、术语与模拟考试',
        scope: '全局',
      },
      {
        id: 'quick-search',
        keys: ['/'],
        label: '快速聚焦搜索',
        description: '在非输入状态下直接呼出全局双语检索',
        scope: '全局',
      },
    ],
  },
  {
    id: 'cards',
    title: '知识卡键盘流',
    items: [
      {
        id: 'card-next',
        keys: ['j'],
        label: '下一张知识卡',
        description: '向下移动当前聚焦知识卡并平滑滚动到视口',
        scope: '模块视图',
      },
      {
        id: 'card-prev',
        keys: ['k'],
        label: '上一张知识卡',
        description: '向上移动当前聚焦知识卡并平滑滚动到视口',
        scope: '模块视图',
      },
      {
        id: 'card-mastery',
        keys: ['1', '2', '3', '4', '5'],
        label: '掌握度 1–5 快速评分',
        description: '直接为当前聚焦知识卡打分（1 陌生 → 5 精通）',
        scope: '模块视图',
      },
      {
        id: 'card-flag',
        keys: ['f'],
        label: '标旗 / 取消标旗',
        description: '使用最近旗标颜色快速标记或取消当前知识卡',
        scope: '模块视图',
      },
      {
        id: 'card-bookmark',
        keys: ['b'],
        label: '收藏 / 移出收藏夹',
        description: '一键加入或移出当前课程的「重点收藏」',
        scope: '模块视图',
      },
      {
        id: 'card-note',
        keys: ['n'],
        label: '编辑个人批注',
        description: '展开并聚焦当前知识卡的个人批注输入框',
        scope: '模块视图',
      },
      {
        id: 'card-ask-ai',
        keys: ['a'],
        label: '向 AI 助教提问当前卡',
        description: '携带当前知识卡上下文与拓扑脉络唤醒 AI 助教',
        scope: '模块视图',
      },
    ],
  },
  {
    id: 'study_ai',
    title: '学习与 AI',
    items: [
      {
        id: 'toggle-ai-tutor',
        keys: ['Alt+A'],
        label: '打开 / 切换 AI 助教',
        description: '快速打开右侧 AI 助教抽屉或关闭右侧面板',
        scope: '全局',
      },
      {
        id: 'toggle-cloze',
        keys: ['Alt+C'],
        label: '切换全页挖空模式',
        description: '在阅读模式与全页主动回忆挖空之间切换',
        scope: '全局',
      },
      {
        id: 'close-layer',
        keys: ['Esc'],
        label: '逐层关闭浮层',
        description: '按优先级依次关闭弹窗、快捷键面板、右侧抽屉与分屏查看器',
        scope: '全局',
      },
      {
        id: 'toggle-shortcut-help',
        keys: ['?'],
        label: '快捷键速查表',
        description: '打开或关闭当前快捷键说明面板',
        scope: '全局',
      },
    ],
  },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Canonical Combo Normalization, Recording & Matching
// ─────────────────────────────────────────────────────────────────────────────

export interface KeyboardEventLike {
  key?: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  target?: unknown;
}

type CanonicalModifier = 'Mod' | 'Ctrl' | 'Alt' | 'Shift';

const MODIFIER_ORDER: readonly CanonicalModifier[] = ['Mod', 'Ctrl', 'Alt', 'Shift'];

const MODIFIER_ALIASES: Record<string, CanonicalModifier> = {
  mod: 'Mod',
  cmd: 'Mod',
  command: 'Mod',
  meta: 'Mod',
  cmdorctrl: 'Mod',
  ctrl: 'Ctrl',
  control: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  opt: 'Alt',
  shift: 'Shift',
};

const LONE_MODIFIER_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'OS',
  'AltGraph',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Fn',
  'Dead',
  'Process',
  'Unidentified',
]);

const LONE_MODIFIER_CODES = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
  'CapsLock',
  'NumLock',
  'ScrollLock',
]);

const UNSAFE_BARE_KEYS = new Set(['Escape', 'Tab', 'Enter', 'Backspace', 'Delete']);

const SPECIAL_KEY_MAP: Record<string, string> = {
  '[': 'BracketLeft',
  '{': 'BracketLeft',
  bracketleft: 'BracketLeft',
  ']': 'BracketRight',
  '}': 'BracketRight',
  bracketright: 'BracketRight',
  '\\': 'Backslash',
  '|': 'Backslash',
  backslash: 'Backslash',
  '/': 'Slash',
  '?': 'Slash',
  slash: 'Slash',
  '-': 'Minus',
  _: 'Minus',
  minus: 'Minus',
  '=': 'Equal',
  '+': 'Equal',
  equal: 'Equal',
  plus: 'Equal',
  ';': 'Semicolon',
  ':': 'Semicolon',
  semicolon: 'Semicolon',
  "'": 'Quote',
  '"': 'Quote',
  quote: 'Quote',
  ',': 'Comma',
  '<': 'Comma',
  comma: 'Comma',
  '.': 'Period',
  '>': 'Period',
  period: 'Period',
  '`': 'Backquote',
  '~': 'Backquote',
  backquote: 'Backquote',
  ' ': 'Space',
  space: 'Space',
  spacebar: 'Space',
  esc: 'Escape',
  escape: 'Escape',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  arrowleft: 'ArrowLeft',
  left: 'ArrowLeft',
  arrowright: 'ArrowRight',
  right: 'ArrowRight',
  arrowup: 'ArrowUp',
  up: 'ArrowUp',
  arrowdown: 'ArrowDown',
  down: 'ArrowDown',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
};

const PUNCTUATION_CHAR_FOR_CODE: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Slash: '/',
  Minus: '-',
  Equal: '=',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Backquote: '`',
};

const DISPLAY_KEY_LABELS: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Slash: '/',
  Minus: '-',
  Equal: '=',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Backquote: '`',
  Space: 'Space',
  Escape: 'Esc',
  Enter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Del',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
};

function canonicalizeKeyToken(raw: string | undefined): string | null {
  if (!raw) return null;
  if (raw === ' ') return 'Space';
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^Key[A-Za-z]$/.test(trimmed)) {
    return `Key${trimmed.slice(3).toUpperCase()}`;
  }
  if (/^[A-Za-z]$/.test(trimmed)) {
    return `Key${trimmed.toUpperCase()}`;
  }
  if (/^Digit[0-9]$/.test(trimmed)) {
    return trimmed;
  }
  if (/^Numpad[0-9]$/.test(trimmed)) {
    return `Digit${trimmed.slice(6)}`;
  }
  if (/^[0-9]$/.test(trimmed)) {
    return `Digit${trimmed}`;
  }
  if (/^[Ff]([1-9]|1[0-2])$/.test(trimmed)) {
    return `F${trimmed.slice(1)}`;
  }

  const lower = trimmed.toLowerCase();
  if (SPECIAL_KEY_MAP[lower]) {
    return SPECIAL_KEY_MAP[lower];
  }

  return null;
}

function splitComboTokens(raw: string): string[] {
  if (raw === ' ') return ['Space'];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed === '+') return ['Equal'];

  const tokens: string[] = [];
  let buf = '';
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '+') {
      if (buf.length > 0) {
        tokens.push(buf);
        buf = '';
      } else if (i === trimmed.length - 1) {
        // Trailing '+' (e.g. 'Mod++') represents the '+' / Equal key
        tokens.push('+');
      }
    } else {
      buf += ch;
    }
  }
  if (buf.length > 0) {
    tokens.push(buf);
  }
  return tokens;
}

/**
 * Normalizes any shortcut string into canonical modifier order (`Mod`, `Ctrl`, `Alt`, `Shift`)
 * followed by canonical key code (`KeyA`, `Digit1`, `BracketLeft`, `Slash`, `Space`, `F1`..`F12`, etc.).
 * Empty string `''` represents an unbound shortcut.
 */
export function normalizeShortcutCombo(combo: string): string {
  if (typeof combo !== 'string') return '';
  if (combo === ' ') return 'Space';
  const trimmed = combo.trim();
  if (!trimmed) return '';

  const tokens = splitComboTokens(trimmed);
  if (tokens.length === 0) return '';

  const mods = new Set<CanonicalModifier>();
  let keyCode: string | null = null;

  for (const token of tokens) {
    const t = token.trim();
    if (!t) continue;
    const mod = MODIFIER_ALIASES[t.toLowerCase()];
    if (mod) {
      mods.add(mod);
      continue;
    }
    if (t === '?') {
      mods.add('Shift');
      keyCode = 'Slash';
      continue;
    }
    const canonicalKey = canonicalizeKeyToken(t);
    if (canonicalKey) {
      keyCode = canonicalKey;
    }
  }

  if (!keyCode) return '';

  const orderedMods = MODIFIER_ORDER.filter((m) => mods.has(m));
  return orderedMods.length > 0 ? `${orderedMods.join('+')}+${keyCode}` : keyCode;
}

/**
 * Converts a live keyboard event into a portable canonical shortcut combo during recording.
 * Returns `null` for lone modifier keys or unsafe bare system keys (`Escape`, `Tab`, `Enter`,
 * `Backspace`, `Delete` without modifiers). Maps `ctrlKey || metaKey` to `Mod`.
 */
export function eventToShortcutCombo(e: KeyboardEventLike): string | null {
  if (!e) return null;
  if (e.code && LONE_MODIFIER_CODES.has(e.code)) return null;
  if (e.key && LONE_MODIFIER_KEYS.has(e.key)) return null;

  let keyCode: string | null = null;
  let impliedShift = false;

  if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    keyCode = 'Slash';
    impliedShift = true;
  } else {
    keyCode = canonicalizeKeyToken(e.code) ?? canonicalizeKeyToken(e.key);
  }

  if (!keyCode) return null;

  const hasMod = Boolean(e.ctrlKey || e.metaKey);
  const hasAlt = Boolean(e.altKey);
  const hasShift = Boolean(e.shiftKey || impliedShift);

  if (!hasMod && !hasAlt && !hasShift && UNSAFE_BARE_KEYS.has(keyCode)) {
    return null;
  }

  const parts: string[] = [];
  if (hasMod) parts.push('Mod');
  if (hasAlt) parts.push('Alt');
  if (hasShift) parts.push('Shift');
  parts.push(keyCode);

  const normalized = normalizeShortcutCombo(parts.join('+'));
  return normalized || null;
}

interface ParsedCombo {
  mod: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

function parseCanonicalCombo(combo: string): ParsedCombo | null {
  const normalized = normalizeShortcutCombo(combo);
  if (!normalized) return null;

  const parts = normalized.split('+');
  const key = parts[parts.length - 1];
  const modSet = new Set(parts.slice(0, -1));
  return {
    mod: modSet.has('Mod'),
    ctrl: modSet.has('Ctrl'),
    alt: modSet.has('Alt'),
    shift: modSet.has('Shift'),
    key,
  };
}

/**
 * Accurately matches a keyboard event against a canonical shortcut combo.
 * Handles cross-platform `Mod` (`ctrlKey || metaKey`), exact modifier equality,
 * international `?` for `Shift+Slash`, and returns `false` for unbound (`''`).
 */
export function matchesShortcutEvent(e: KeyboardEventLike, combo: string): boolean {
  if (!e || !combo) return false;
  const parsed = parseCanonicalCombo(combo);
  if (!parsed) return false;

  const hasCtrl = Boolean(e.ctrlKey);
  const hasMeta = Boolean(e.metaKey);
  const hasMod = hasCtrl || hasMeta;
  const hasAlt = Boolean(e.altKey);
  const hasShift = Boolean(e.shiftKey);

  // International keyboard friendly match for Shift+Slash ('?')
  if (!parsed.mod && !parsed.ctrl && !parsed.alt && parsed.shift && parsed.key === 'Slash') {
    if (e.key === '?' && !hasCtrl && !hasMeta && !hasAlt) {
      return true;
    }
  }

  if (parsed.mod) {
    if (!hasMod) return false;
  } else if (parsed.ctrl) {
    if (!hasCtrl || hasMeta) return false;
  } else {
    if (hasCtrl || hasMeta) return false;
  }

  if (hasAlt !== parsed.alt) return false;
  if (hasShift !== parsed.shift) return false;

  const codeCanonical = canonicalizeKeyToken(e.code);
  if (codeCanonical) {
    if (codeCanonical === parsed.key) return true;
    // Allow layout-shifted punctuation match when no Alt/Mod/Ctrl is held (e.g. non-US '[' or '/')
    const punctChar = PUNCTUATION_CHAR_FOR_CODE[parsed.key];
    if (punctChar && !parsed.mod && !parsed.ctrl && !parsed.alt && e.key === punctChar) {
      return true;
    }
    return false;
  }

  const keyCanonical = canonicalizeKeyToken(e.key);
  return keyCanonical === parsed.key;
}

export function detectIsMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const source = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`;
  return /Mac|iPhone|iPad|iPod/i.test(source);
}

/**
 * Formats a canonical shortcut combo for display (e.g. `Mod+KeyK` -> `⌘K` on mac / `Ctrl+K` on win).
 */
export function formatShortcutCombo(combo: string, isMac?: boolean): string {
  const normalized = normalizeShortcutCombo(combo);
  if (!normalized) return '未绑定';
  if (normalized === 'Shift+Slash') return '?';

  const parsed = parseCanonicalCombo(normalized);
  if (!parsed) return '未绑定';

  const mac = isMac ?? detectIsMac();

  let keyLabel = DISPLAY_KEY_LABELS[parsed.key];
  if (!keyLabel) {
    if (parsed.key.startsWith('Key') && parsed.key.length === 4) {
      keyLabel = parsed.key.slice(3);
    } else if (parsed.key.startsWith('Digit') && parsed.key.length === 6) {
      keyLabel = parsed.key.slice(5);
    } else {
      keyLabel = parsed.key;
    }
  }

  if (mac) {
    const prefix = [
      parsed.ctrl ? '⌃' : '',
      parsed.alt ? '⌥' : '',
      parsed.shift ? '⇧' : '',
      parsed.mod ? '⌘' : '',
    ].join('');
    return `${prefix}${keyLabel}`;
  }

  const parts: string[] = [];
  if (parsed.mod || parsed.ctrl) parts.push('Ctrl');
  if (parsed.alt) parts.push('Alt');
  if (parsed.shift) parts.push('Shift');
  parts.push(keyLabel);
  return parts.join('+');
}

// ─────────────────────────────────────────────────────────────────────────────
// Scope-Aware Conflict Detection
// ─────────────────────────────────────────────────────────────────────────────

export function scopesOverlap(a: ShortcutScope, b: ShortcutScope): boolean {
  if (a === 'global' || b === 'global') return true;
  if (a === b) return true;
  if ((a === 'module' && b === 'filterable') || (a === 'filterable' && b === 'module')) {
    return true;
  }
  return false;
}

export function findShortcutConflicts(
  actionId: ShortcutActionId,
  candidateCombo: string,
  bindings: ShortcutBindingsMap,
): ShortcutDefinition[] {
  const normalized = normalizeShortcutCombo(candidateCombo);
  if (!normalized) return [];

  const targetDef = SHORTCUT_DEFINITION_MAP[actionId];
  if (!targetDef) return [];

  const conflicts: ShortcutDefinition[] = [];
  for (const other of SHORTCUT_DEFINITIONS) {
    if (other.id === actionId) continue;
    const otherCombo = normalizeShortcutCombo(bindings[other.id] ?? '');
    if (!otherCombo || otherCombo !== normalized) continue;
    if (scopesOverlap(targetDef.scope, other.scope)) {
      conflicts.push(other);
    }
  }
  return conflicts;
}

// ─────────────────────────────────────────────────────────────────────────────
// Persistence, Mutation & React Subscription Hook
// ─────────────────────────────────────────────────────────────────────────────

function getBrowserStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // ignore inaccessible storage
  }
  return null;
}

function dispatchShortcutsChanged(bindings: ShortcutBindingsMap): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    if (typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent(SHORTCUTS_CHANGE_EVENT, { detail: bindings }));
    } else if (typeof Event === 'function') {
      window.dispatchEvent(new Event(SHORTCUTS_CHANGE_EVENT));
    }
  } catch {
    // ignore dispatch errors in non-DOM test environments
  }
}

export function getDefaultShortcutBindings(): ShortcutBindingsMap {
  const map = {} as ShortcutBindingsMap;
  for (const def of SHORTCUT_DEFINITIONS) {
    map[def.id] = normalizeShortcutCombo(def.defaultCombo);
  }
  return map;
}

export function loadShortcutBindings(): ShortcutBindingsMap {
  const bindings = getDefaultShortcutBindings();
  const storage = getBrowserStorage();
  if (!storage) return bindings;

  try {
    const raw = storage.getItem(SHORTCUTS_STORAGE_KEY);
    if (!raw) return bindings;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return bindings;

    for (const def of SHORTCUT_DEFINITIONS) {
      if (!def.customizable) continue;
      if (!(def.id in parsed)) continue;
      const val = parsed[def.id];
      if (typeof val !== 'string') continue;
      bindings[def.id] = val === '' ? '' : normalizeShortcutCombo(val);
    }
  } catch {
    // fallback safely to defaults on malformed storage
  }
  return bindings;
}

export function saveShortcutBindings(
  overrides: Partial<Record<ShortcutActionId, string>>,
): ShortcutBindingsMap {
  const defaults = getDefaultShortcutBindings();
  const next: ShortcutBindingsMap = { ...defaults };
  const persistedOverrides: Record<string, string> = {};

  for (const def of SHORTCUT_DEFINITIONS) {
    if (!def.customizable) {
      next[def.id] = defaults[def.id];
      continue;
    }
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, def.id)) {
      const rawVal = overrides[def.id];
      const normalized = rawVal === '' ? '' : normalizeShortcutCombo(rawVal ?? '');
      next[def.id] = normalized;
    }
    if (next[def.id] !== defaults[def.id]) {
      persistedOverrides[def.id] = next[def.id];
    }
  }

  const storage = getBrowserStorage();
  if (storage) {
    try {
      if (Object.keys(persistedOverrides).length === 0) {
        storage.removeItem(SHORTCUTS_STORAGE_KEY);
      } else {
        storage.setItem(SHORTCUTS_STORAGE_KEY, JSON.stringify(persistedOverrides));
      }
    } catch {
      // ignore quota / privacy mode errors
    }
  }

  dispatchShortcutsChanged(next);
  return next;
}

export function updateShortcutBinding(
  actionId: ShortcutActionId,
  combo: string,
  options?: { resolveConflictsByUnbinding?: boolean },
): ShortcutUpdateResult {
  const current = loadShortcutBindings();
  const def = SHORTCUT_DEFINITION_MAP[actionId];
  if (!def || !def.customizable) {
    return { bindings: current, conflicts: [], applied: false, unboundIds: [] };
  }

  const normalized = combo === '' ? '' : normalizeShortcutCombo(combo);
  if (combo !== '' && !normalized) {
    return { bindings: current, conflicts: [], applied: false, unboundIds: [] };
  }

  const conflicts = findShortcutConflicts(actionId, normalized, current);
  if (conflicts.length > 0) {
    const hasLockedConflict = conflicts.some((c) => !c.customizable);
    if (!options?.resolveConflictsByUnbinding || hasLockedConflict) {
      return { bindings: current, conflicts, applied: false, unboundIds: [] };
    }
  }

  const next: ShortcutBindingsMap = { ...current };
  const unboundIds: ShortcutActionId[] = [];
  if (conflicts.length > 0 && options?.resolveConflictsByUnbinding) {
    for (const conflict of conflicts) {
      next[conflict.id] = '';
      unboundIds.push(conflict.id);
    }
  }
  next[actionId] = normalized;

  const saved = saveShortcutBindings(next);
  return { bindings: saved, conflicts, applied: true, unboundIds };
}

export function resetShortcutBinding(actionId: ShortcutActionId): ShortcutBindingsMap {
  const def = SHORTCUT_DEFINITION_MAP[actionId];
  const current = loadShortcutBindings();
  if (!def || !def.customizable) return current;

  const defaultCombo = normalizeShortcutCombo(def.defaultCombo);
  const next: ShortcutBindingsMap = { ...current };
  const conflicts = findShortcutConflicts(actionId, defaultCombo, next);
  for (const conflict of conflicts) {
    if (conflict.customizable) {
      next[conflict.id] = '';
    }
  }
  next[actionId] = defaultCombo;
  return saveShortcutBindings(next);
}

export function resetAllShortcutBindings(): ShortcutBindingsMap {
  const storage = getBrowserStorage();
  if (storage) {
    try {
      storage.removeItem(SHORTCUTS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  const defaults = getDefaultShortcutBindings();
  dispatchShortcutsChanged(defaults);
  return defaults;
}

export function isShortcutCustomized(
  actionId: ShortcutActionId,
  bindings: ShortcutBindingsMap,
): boolean {
  const def = SHORTCUT_DEFINITION_MAP[actionId];
  if (!def || !def.customizable) return false;
  return normalizeShortcutCombo(bindings[actionId] ?? '') !== normalizeShortcutCombo(def.defaultCombo);
}

export function countCustomizedShortcuts(bindings: ShortcutBindingsMap): number {
  let count = 0;
  for (const def of SHORTCUT_DEFINITIONS) {
    if (isShortcutCustomized(def.id, bindings)) count++;
  }
  return count;
}

export function useShortcutBindings() {
  const [bindings, setBindings] = useState<ShortcutBindingsMap>(() => loadShortcutBindings());

  useEffect(() => {
    const sync = () => setBindings(loadShortcutBindings());
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === SHORTCUTS_STORAGE_KEY) {
        sync();
      }
    };
    window.addEventListener(SHORTCUTS_CHANGE_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SHORTCUTS_CHANGE_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const setBinding = useCallback(
    (
      actionId: ShortcutActionId,
      combo: string,
      options?: { resolveConflictsByUnbinding?: boolean },
    ) => {
      const res = updateShortcutBinding(actionId, combo, options);
      setBindings(res.bindings);
      return res;
    },
    [],
  );

  const resetBinding = useCallback((actionId: ShortcutActionId) => {
    const next = resetShortcutBinding(actionId);
    setBindings(next);
    return next;
  }, []);

  const resetAll = useCallback(() => {
    const next = resetAllShortcutBindings();
    setBindings(next);
    return next;
  }, []);

  const customizedCount = useMemo(() => countCustomizedShortcuts(bindings), [bindings]);

  return {
    bindings,
    setBinding,
    resetBinding,
    resetAll,
    customizedCount,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Shared Target Block Guard
// ─────────────────────────────────────────────────────────────────────────────

export interface ShortcutTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => unknown;
}

export interface ShortcutEventLike {
  defaultPrevented?: boolean;
  isComposing?: boolean;
  target?: unknown;
}

export interface ShortcutBlockGuardOptions {
  /** Allow shortcuts when focus is inside the right context/AI drawer (default false). */
  allowInDrawer?: boolean;
  /** Allow shortcuts when a dialog / alertdialog is currently open in the document (default false). */
  allowWhenDialogOpen?: boolean;
  /** Optional explicit document reference (useful for testing or custom containers). */
  documentRef?: { querySelector?: (selector: string) => unknown } | null;
}

const TYPING_TAG_NAMES = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/**
 * Shared guard that blocks keyboard shortcuts whenever the user is recording a custom binding,
 * typing, composing IME text, or interacting inside a dialog, alertdialog, or ScholarKit popover
 * (`[data-sk-popover="true"]`).
 */
export function isShortcutBlockedTarget(
  e: ShortcutEventLike,
  options?: ShortcutBlockGuardOptions,
): boolean {
  if (!e) return true;
  if (e.defaultPrevented || e.isComposing) return true;

  const doc =
    options?.documentRef !== undefined
      ? options.documentRef
      : typeof document !== 'undefined'
        ? document
        : null;

  // Always block all underlying shortcuts while a user is recording a new key binding
  if (doc && typeof doc.querySelector === 'function') {
    if (doc.querySelector('[data-sk-shortcut-recording="true"]')) {
      return true;
    }
  }

  const target = (e.target ?? null) as ShortcutTargetLike | null;
  if (target) {
    const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
    if (TYPING_TAG_NAMES.has(tag)) return true;

    if (target.isContentEditable === true) return true;
    const ceAttr = target.getAttribute?.('contenteditable');
    if (ceAttr === '' || ceAttr === 'true' || ceAttr === 'plaintext-only') {
      return true;
    }

    if (typeof target.closest === 'function') {
      if (target.closest('[data-sk-shortcut-recording="true"]')) {
        return true;
      }
      if (target.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]')) {
        return true;
      }
      if (target.closest('[data-sk-popover="true"]')) {
        return true;
      }
      if (!options?.allowWhenDialogOpen && target.closest('[role="dialog"], [role="alertdialog"]')) {
        return true;
      }
      if (!options?.allowInDrawer && target.closest('[data-testid="context-drawer"]')) {
        return true;
      }
    }
  }

  if (!options?.allowWhenDialogOpen) {
    if (doc && typeof doc.querySelector === 'function') {
      if (doc.querySelector('[role="dialog"], [role="alertdialog"]')) {
        return true;
      }
    }
  }

  return false;
}
