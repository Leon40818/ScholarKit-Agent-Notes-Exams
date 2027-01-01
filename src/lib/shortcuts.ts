import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FlagColor } from '@/lib/flags';

export type ShortcutGroupId = 'navigation' | 'cards' | 'study_ai';

export type ShortcutTier = 'frequent' | 'common' | 'system';

export type ShortcutScope = 'global' | 'module' | 'filterable' | 'exam' | 'flashcards';

export type ShortcutActionId =
  // Global Navigation & System
  | 'quick-search'
  | 'open-command-palette'
  | 'toggle-filter-bar'
  | 'toggle-left-sidebar'
  | 'toggle-right-toc'
  | 'toggle-ai-tutor'
  | 'toggle-cloze'
  | 'open-export-center'
  | 'open-appearance'
  | 'toggle-shortcut-help'
  | 'close-layer'
  // Concept Card Flow (Module)
  | 'card-next'
  | 'card-prev'
  | 'card-mastery-1'
  | 'card-mastery-2'
  | 'card-mastery-3'
  | 'card-mastery-4'
  | 'card-mastery-5'
  | 'card-flag-red'
  | 'card-flag-yellow'
  | 'card-flag-green'
  | 'card-flag-blue'
  | 'card-flag-purple'
  | 'card-flag'
  | 'card-flag-picker'
  | 'card-bookmark'
  | 'card-note'
  | 'card-ask-ai'
  // Flashcards
  | 'flashcard-flip'
  | 'flashcard-next'
  | 'flashcard-prev'
  | 'flashcard-undo'
  | 'flashcard-rate-1'
  | 'flashcard-rate-2'
  | 'flashcard-rate-3'
  | 'flashcard-rate-4'
  | 'flashcard-flag-red'
  | 'flashcard-flag-yellow'
  | 'flashcard-flag-green'
  | 'flashcard-flag-blue'
  | 'flashcard-flag-purple'
  | 'flashcard-flag'
  | 'flashcard-flag-picker'
  | 'flashcard-bookmark'
  // Mock Exam
  | 'exam-next'
  | 'exam-prev'
  | 'exam-option-1'
  | 'exam-option-2'
  | 'exam-option-3'
  | 'exam-option-4'
  | 'exam-option-5'
  | 'exam-flag';

export interface ShortcutDefinition {
  id: ShortcutActionId;
  group: ShortcutGroupId;
  tier: ShortcutTier;
  defaultCombo: string;
  secondaryCombos?: readonly string[];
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

export const SHORTCUTS_STORAGE_KEY_V1 = 'scholarkit:shortcuts:v1';
export const SHORTCUTS_STORAGE_KEY = 'scholarkit:shortcuts:v2';
export const SHORTCUTS_CHANGE_EVENT = 'scholarkit:shortcuts-changed';

export const SHORTCUT_SCOPE_LABELS: Readonly<Record<ShortcutScope, string>> = {
  global: '全局导航',
  module: '章节精读',
  filterable: '筛选视图',
  exam: '模拟考试',
  flashcards: '记忆闪卡',
};

export const SHORTCUT_GROUP_META: ReadonlyArray<{
  id: ShortcutGroupId;
  title: string;
}> = [
  { id: 'navigation', title: '导航与视口' },
  { id: 'cards', title: '知识卡键盘流' },
  { id: 'study_ai', title: '学习、复习与 AI' },
];

export const SHORTCUT_TIER_META: ReadonlyArray<{
  id: ShortcutTier;
  badge: string;
  titleZh: string;
  titleEn: string;
  i18nKey: string;
}> = [
  {
    id: 'frequent',
    badge: 'T1',
    titleZh: '高频单键',
    titleEn: 'Frequent Single-Key',
    i18nKey: 'shortcuts.tierFrequent',
  },
  {
    id: 'common',
    badge: 'T2',
    titleZh: '通用短距',
    titleEn: 'Common Short-Reach',
    i18nKey: 'shortcuts.tierCommon',
  },
  {
    id: 'system',
    badge: 'T3',
    titleZh: '系统低频',
    titleEn: 'System Low-Frequency',
    i18nKey: 'shortcuts.tierSystem',
  },
];

export const FLAG_ACTION_BY_COLOR_MODULE: Readonly<Record<FlagColor, ShortcutActionId>> = {
  red: 'card-flag-red',
  yellow: 'card-flag-yellow',
  green: 'card-flag-green',
  blue: 'card-flag-blue',
  purple: 'card-flag-purple',
};

export const FLAG_ACTION_BY_COLOR_FLASHCARDS: Readonly<Record<FlagColor, ShortcutActionId>> = {
  red: 'flashcard-flag-red',
  yellow: 'flashcard-flag-yellow',
  green: 'flashcard-flag-green',
  blue: 'flashcard-flag-blue',
  purple: 'flashcard-flag-purple',
};

export const SHORTCUT_DEFINITIONS: readonly ShortcutDefinition[] = [
  // ── Global Navigation & Viewport ─────────────────────────────────────────
  {
    id: 'quick-search',
    group: 'navigation',
    tier: 'frequent',
    defaultCombo: 'Slash',
    scope: 'global',
    label: '快速聚焦搜索',
    description: '在非输入状态下直接呼出全局双语检索',
    customizable: true,
  },
  {
    id: 'open-command-palette',
    group: 'navigation',
    tier: 'common',
    defaultCombo: 'Mod+KeyK',
    scope: 'global',
    label: '打开命令面板',
    description: '快速跳转章节、知识点、术语与模拟考试',
    customizable: true,
  },
  {
    id: 'toggle-filter-bar',
    group: 'navigation',
    tier: 'frequent',
    defaultCombo: 'Backslash',
    scope: 'filterable',
    label: '切换多维筛选浮窗',
    description: '在章节精读、收藏夹、图谱与闪卡中统一展开/收起多维筛选',
    customizable: true,
  },
  {
    id: 'toggle-left-sidebar',
    group: 'navigation',
    tier: 'frequent',
    defaultCombo: 'BracketLeft',
    secondaryCombos: ['Mod+KeyB'],
    scope: 'global',
    label: '折叠 / 展开左侧目录栏',
    description: '扩大主阅读区宽度，支持单键 [ 与左手短距组合键双触发',
    customizable: true,
  },
  {
    id: 'toggle-right-toc',
    group: 'navigation',
    tier: 'frequent',
    defaultCombo: 'BracketRight',
    scope: 'global',
    label: '折叠 / 展开右侧大纲或抽屉',
    description: '与 [ 成对：在模块页切换右侧章节大纲，在其他页切换右侧工作抽屉',
    customizable: true,
  },
  {
    id: 'toggle-ai-tutor',
    group: 'study_ai',
    tier: 'common',
    defaultCombo: 'Alt+KeyA',
    scope: 'global',
    label: '打开 / 切换 AI 助教',
    description: '左手短距组合键，快速打开或收起右侧 AI 助教抽屉',
    customizable: true,
  },
  {
    id: 'toggle-cloze',
    group: 'study_ai',
    tier: 'common',
    defaultCombo: 'Alt+KeyC',
    scope: 'global',
    label: '切换全页挖空模式',
    description: '在标准阅读与全页主动回忆挖空之间切换',
    customizable: true,
  },
  {
    id: 'open-export-center',
    group: 'navigation',
    tier: 'system',
    defaultCombo: 'Mod+Shift+KeyE',
    scope: 'global',
    label: '打开数据备份与导出',
    description: '导出学习进度 JSON 备份或打包 AI 复习资料',
    customizable: true,
  },
  {
    id: 'open-appearance',
    group: 'navigation',
    tier: 'system',
    defaultCombo: 'Mod+Shift+KeyP',
    scope: 'global',
    label: '打开外观与排版设置',
    description: '调整主题配色、三域字体栈与界面语言',
    customizable: true,
  },
  {
    id: 'toggle-shortcut-help',
    group: 'study_ai',
    tier: 'system',
    defaultCombo: 'Shift+Slash',
    scope: 'global',
    label: '打开 / 关闭快捷键设置',
    description: '打开或关闭三层快捷键速查与自定义面板',
    customizable: true,
  },
  {
    id: 'close-layer',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Escape',
    scope: 'global',
    label: '逐层关闭浮层',
    description: '按后进先出顺序依次关闭弹窗、悬浮筛选、右侧抽屉与分屏视图',
    customizable: false,
  },

  // ── Concept Card Flow (Module) ───────────────────────────────────────────
  {
    id: 'card-next',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'KeyJ',
    scope: 'module',
    label: '下一张知识卡',
    description: '向下移动当前聚焦知识卡并平滑滚动到视口中央',
    customizable: true,
  },
  {
    id: 'card-prev',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'KeyK',
    scope: 'module',
    label: '上一张知识卡',
    description: '向上移动当前聚焦知识卡并平滑滚动到视口中央',
    customizable: true,
  },
  {
    id: 'card-mastery-1',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'Digit1',
    scope: 'module',
    label: '熟练度评 1 分',
    description: '将当前聚焦知识卡标为 1 分（陌生 / 需重学，再按同键清零）',
    customizable: true,
  },
  {
    id: 'card-mastery-2',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'Digit2',
    scope: 'module',
    label: '熟练度评 2 分',
    description: '将当前聚焦知识卡标为 2 分（较弱 / 易混淆，再按同键清零）',
    customizable: true,
  },
  {
    id: 'card-mastery-3',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'Digit3',
    scope: 'module',
    label: '熟练度评 3 分',
    description: '将当前聚焦知识卡标为 3 分（理解 / 待巩固，再按同键清零）',
    customizable: true,
  },
  {
    id: 'card-mastery-4',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'Digit4',
    scope: 'module',
    label: '熟练度评 4 分',
    description: '将当前聚焦知识卡标为 4 分（较熟 / 可复述，再按同键清零）',
    customizable: true,
  },
  {
    id: 'card-mastery-5',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'Digit5',
    scope: 'module',
    label: '熟练度评 5 分',
    description: '将当前聚焦知识卡标为 5 分（精通 / 可迁移，再按同键清零）',
    customizable: true,
  },
  {
    id: 'card-flag-red',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'Digit6',
    scope: 'module',
    label: '知识卡标红旗',
    description: '为当前知识卡直标或取消红旗（顶排 6–0 五色直达）',
    customizable: true,
  },
  {
    id: 'card-flag-yellow',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'Digit7',
    scope: 'module',
    label: '知识卡标黄旗',
    description: '为当前知识卡直标或取消黄旗（顶排 6–0 五色直达）',
    customizable: true,
  },
  {
    id: 'card-flag-green',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'Digit8',
    scope: 'module',
    label: '知识卡标绿旗',
    description: '为当前知识卡直标或取消绿旗（顶排 6–0 五色直达）',
    customizable: true,
  },
  {
    id: 'card-flag-blue',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'Digit9',
    scope: 'module',
    label: '知识卡标蓝旗',
    description: '为当前知识卡直标或取消蓝旗（顶排 6–0 五色直达）',
    customizable: true,
  },
  {
    id: 'card-flag-purple',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'Digit0',
    scope: 'module',
    label: '知识卡标紫旗',
    description: '为当前知识卡直标或取消紫旗（顶排 6–0 五色直达）',
    customizable: true,
  },
  {
    id: 'card-flag',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'KeyF',
    scope: 'module',
    label: '快速标旗 / 清除标旗',
    description: '已标任何旗一键清除；未标时应用最近使用的旗标颜色',
    customizable: true,
  },
  {
    id: 'card-flag-picker',
    group: 'cards',
    tier: 'common',
    defaultCombo: 'Shift+KeyF',
    scope: 'module',
    label: '展开 5 色标旗选色浮层',
    description: '打开五色旗标浮层，浮层内支持 6–0 选色与 Backspace 清除',
    customizable: true,
  },
  {
    id: 'card-bookmark',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'KeyS',
    scope: 'module',
    label: '收藏 / 移出收藏夹',
    description: '一键星标加入或移出默认收藏夹（严格忽略 Ctrl/Cmd+S）',
    customizable: true,
  },
  {
    id: 'card-note',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'KeyN',
    scope: 'module',
    label: '打开个人批注抽屉',
    description: '打开并定位到当前知识卡的右侧批注抽屉',
    customizable: true,
  },
  {
    id: 'card-ask-ai',
    group: 'cards',
    tier: 'frequent',
    defaultCombo: 'KeyA',
    scope: 'module',
    label: '向 AI 助教提问当前卡',
    description: '携带当前知识卡上下文与知识关联脉络唤醒 AI 助教',
    customizable: true,
  },

  // ── Flashcards ───────────────────────────────────────────────────────────
  {
    id: 'flashcard-flip',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Space',
    secondaryCombos: ['Enter'],
    scope: 'flashcards',
    label: '闪卡翻面 / 翻回正面',
    description: '在正面与背面解析之间自由翻转（正反面均可再次按快捷键翻回）',
    customizable: true,
  },
  {
    id: 'flashcard-next',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'KeyJ',
    secondaryCombos: ['ArrowRight'],
    scope: 'flashcards',
    label: '闪卡下一题（默认自动良好）',
    description: '未翻面或已翻面均可切换下一题，按复习设置中绑定的默认动作记录（默认良好）',
    customizable: true,
  },
  {
    id: 'flashcard-prev',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'KeyK',
    secondaryCombos: ['ArrowLeft'],
    scope: 'flashcards',
    label: '闪卡上一题（清空评分，最多 5 步）',
    description: '返回上一张闪卡并自动撤销上一题的熟练度评分标记（最多连续记忆 5 步）',
    customizable: true,
  },
  {
    id: 'flashcard-undo',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'KeyZ',
    scope: 'flashcards',
    label: '撤销上次闪卡评分',
    description: '撤销最近一次间隔复习评分并回到上一张闪卡',
    customizable: true,
  },
  {
    id: 'flashcard-rate-1',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit1',
    scope: 'flashcards',
    label: '闪卡评分：1 重来',
    description: '翻面后将当前闪卡评为「重来」（短期内再次回忆）',
    customizable: true,
  },
  {
    id: 'flashcard-rate-2',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit2',
    scope: 'flashcards',
    label: '闪卡评分：2 困难',
    description: '翻面后将当前闪卡评为「困难」（缩短复习间隔）',
    customizable: true,
  },
  {
    id: 'flashcard-rate-3',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit3',
    scope: 'flashcards',
    label: '闪卡评分：3 良好',
    description: '翻面后将当前闪卡评为「良好」（按记忆曲线正常推进）',
    customizable: true,
  },
  {
    id: 'flashcard-rate-4',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit4',
    scope: 'flashcards',
    label: '闪卡评分：4 简单',
    description: '翻面后将当前闪卡评为「简单」（延长下次复习间隔）',
    customizable: true,
  },
  {
    id: 'flashcard-flag-red',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit6',
    scope: 'flashcards',
    label: '闪卡标红旗',
    description: '翻面前后均可直接为当前闪卡标记或取消红旗',
    customizable: true,
  },
  {
    id: 'flashcard-flag-yellow',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit7',
    scope: 'flashcards',
    label: '闪卡标黄旗',
    description: '翻面前后均可直接为当前闪卡标记或取消黄旗',
    customizable: true,
  },
  {
    id: 'flashcard-flag-green',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit8',
    scope: 'flashcards',
    label: '闪卡标绿旗',
    description: '翻面前后均可直接为当前闪卡标记或取消绿旗',
    customizable: true,
  },
  {
    id: 'flashcard-flag-blue',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit9',
    scope: 'flashcards',
    label: '闪卡标蓝旗',
    description: '翻面前后均可直接为当前闪卡标记或取消蓝旗',
    customizable: true,
  },
  {
    id: 'flashcard-flag-purple',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit0',
    scope: 'flashcards',
    label: '闪卡标紫旗',
    description: '翻面前后均可直接为当前闪卡标记或取消紫旗',
    customizable: true,
  },
  {
    id: 'flashcard-flag',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'KeyF',
    scope: 'flashcards',
    label: '闪卡快速标旗 / 清除',
    description: '翻面前后均可快速开关当前闪卡的旗标',
    customizable: true,
  },
  {
    id: 'flashcard-flag-picker',
    group: 'study_ai',
    tier: 'common',
    defaultCombo: 'Shift+KeyF',
    scope: 'flashcards',
    label: '闪卡展开 5 色标旗浮层',
    description: '打开当前闪卡的五色旗标选色浮层',
    customizable: true,
  },
  {
    id: 'flashcard-bookmark',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'KeyS',
    scope: 'flashcards',
    label: '闪卡收藏 / 取消收藏',
    description: '翻面前后均可一键星标关联知识点',
    customizable: true,
  },

  // ── Mock Exam ────────────────────────────────────────────────────────────
  {
    id: 'exam-next',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'KeyJ',
    secondaryCombos: ['ArrowRight'],
    scope: 'exam',
    label: '模拟考试下一题',
    description: '在模拟考试与刷题工作台中跳转到下一道题目',
    customizable: true,
  },
  {
    id: 'exam-prev',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'KeyK',
    secondaryCombos: ['ArrowLeft'],
    scope: 'exam',
    label: '模拟考试上一题',
    description: '在模拟考试与刷题工作台中返回上一道题目',
    customizable: true,
  },
  {
    id: 'exam-option-1',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit1',
    secondaryCombos: ['KeyA'],
    scope: 'exam',
    label: '选择选项 1 / A',
    description: '客观题非输入态下选中或切换第 1 个选项（兼容 A 键）',
    customizable: true,
  },
  {
    id: 'exam-option-2',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit2',
    secondaryCombos: ['KeyB'],
    scope: 'exam',
    label: '选择选项 2 / B',
    description: '客观题非输入态下选中或切换第 2 个选项（兼容 B 键）',
    customizable: true,
  },
  {
    id: 'exam-option-3',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit3',
    secondaryCombos: ['KeyC'],
    scope: 'exam',
    label: '选择选项 3 / C',
    description: '客观题非输入态下选中或切换第 3 个选项（兼容 C 键）',
    customizable: true,
  },
  {
    id: 'exam-option-4',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit4',
    secondaryCombos: ['KeyD'],
    scope: 'exam',
    label: '选择选项 4 / D',
    description: '客观题非输入态下选中或切换第 4 个选项（兼容 D 键）',
    customizable: true,
  },
  {
    id: 'exam-option-5',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'Digit5',
    secondaryCombos: ['KeyE'],
    scope: 'exam',
    label: '选择选项 5 / E',
    description: '客观题非输入态下选中或切换第 5 个选项（兼容 E 键）',
    customizable: true,
  },
  {
    id: 'exam-flag',
    group: 'study_ai',
    tier: 'frequent',
    defaultCombo: 'KeyF',
    scope: 'exam',
    label: '标记 / 取消标记当前试题',
    description: '在模拟考试中为当前题目添加或移除存疑标旗',
    customizable: true,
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
 * Handles cross-platform `Mod` (`ctrlKey || metaKey`), exact modifier equality
 * (so `Ctrl/Cmd+S` NEVER matches bare `KeyS`), international `?` for `Shift+Slash`,
 * macOS Option physical key codes, and returns `false` for unbound (`''`).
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

/**
 * Matches an action's primary binding AND any non-conflicting `secondaryCombos` aliases
 * (e.g. `Mod+KeyB` for `toggle-left-sidebar`, `ArrowRight`/`ArrowLeft` for exam nav, `KeyA..E` for exam options).
 * If the user explicitly unbound the action (`''`), secondary aliases are also silenced.
 */
export function matchesShortcutAction(
  e: KeyboardEventLike,
  actionId: ShortcutActionId,
  bindings: ShortcutBindingsMap,
): boolean {
  const primary = bindings[actionId] ?? '';
  if (!primary) return false;
  if (matchesShortcutEvent(e, primary)) return true;

  const def = SHORTCUT_DEFINITION_MAP[actionId];
  if (!def?.secondaryCombos || def.secondaryCombos.length === 0) return false;

  for (const alias of def.secondaryCombos) {
    const normalizedAlias = normalizeShortcutCombo(alias);
    if (!normalizedAlias || normalizedAlias === primary) continue;
    // Yield alias if the user explicitly bound another overlapping action to this exact combo
    const conflicts = findShortcutConflicts(actionId, normalizedAlias, bindings);
    if (conflicts.length > 0) continue;
    if (matchesShortcutEvent(e, normalizedAlias)) return true;
  }
  return false;
}

/**
 * Shared helper for ModuleView & FlashcardSession: matches top-row 6–0 five-color flag bindings
 * via the central shortcut registry.
 */
export function matchFlagShortcutAction(
  e: KeyboardEventLike,
  scope: 'module' | 'flashcards',
  bindings: ShortcutBindingsMap,
): FlagColor | null {
  const map = scope === 'module' ? FLAG_ACTION_BY_COLOR_MODULE : FLAG_ACTION_BY_COLOR_FLASHCARDS;
  for (const color of ['red', 'yellow', 'green', 'blue', 'purple'] as const) {
    if (matchesShortcutAction(e, map[color], bindings)) {
      return color;
    }
  }
  return null;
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
// Single-Source Derived Help Groups (derived dynamically from SHORTCUT_DEFINITIONS)
// ─────────────────────────────────────────────────────────────────────────────

export interface ShortcutItem {
  id: ShortcutActionId;
  keys: string[];
  label: string;
  description: string;
  scope?: string;
  tier: ShortcutTier;
}

export interface ShortcutGroup {
  id: ShortcutGroupId;
  title: string;
  items: readonly ShortcutItem[];
}

function formatStaticKeysForDefinition(def: ShortcutDefinition): string[] {
  const keys: string[] = [];
  const pushUnique = (k: string) => {
    if (k && !keys.includes(k)) keys.push(k);
  };

  const combos = [def.defaultCombo, ...(def.secondaryCombos ?? [])];
  for (const combo of combos) {
    const normalized = normalizeShortcutCombo(combo);
    if (!normalized) continue;
    if (normalized.startsWith('Mod+') || normalized.includes('+Mod+')) {
      pushUnique(formatShortcutCombo(normalized, true));
      pushUnique(formatShortcutCombo(normalized, false));
    } else {
      pushUnique(formatShortcutCombo(normalized, false));
    }
  }
  return keys;
}

export function deriveShortcutGroups(
  definitions: readonly ShortcutDefinition[] = SHORTCUT_DEFINITIONS,
): readonly ShortcutGroup[] {
  return SHORTCUT_GROUP_META.map((meta) => ({
    id: meta.id,
    title: meta.title,
    items: definitions
      .filter((def) => def.group === meta.id)
      .map((def) => ({
        id: def.id,
        keys: formatStaticKeysForDefinition(def),
        label: def.label,
        description: def.description,
        scope:
          def.scope === 'filterable'
            ? '模块 / 收藏 / 图谱 / 闪卡'
            : SHORTCUT_SCOPE_LABELS[def.scope],
        tier: def.tier,
      })),
  }));
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = deriveShortcutGroups(SHORTCUT_DEFINITIONS);

// ─────────────────────────────────────────────────────────────────────────────
// Scope-Aware Conflict Detection
// ─────────────────────────────────────────────────────────────────────────────

export function scopesOverlap(a: ShortcutScope, b: ShortcutScope): boolean {
  if (a === 'global' || b === 'global') return true;
  if (a === b) return true;
  if (
    (a === 'filterable' && (b === 'module' || b === 'flashcards')) ||
    (b === 'filterable' && (a === 'module' || a === 'flashcards'))
  ) {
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
// Persistence, Deterministic v1 -> v2 Migration, Mutation & React Hook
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

/**
 * Deterministic `scholarkit:shortcuts:v1 -> v2` migration:
 * 1. Starts from full v2 defaults (1–5 mastery, 6–0 flags, KeyS bookmark, Shift+F picker, Mod+Shift+E/P).
 * 2. Skips non-customizable or unknown entries.
 * 3. Smoothly skips legacy default `card-bookmark === 'KeyB'` so it adopts new default `KeyS`.
 * 4. Preserves genuinely customized v1 overrides ONLY when they have zero conflicts against the full v2 registry;
 *    conflicting legacy entries are pruned safely back to v2 defaults.
 */
export function migrateShortcutBindingsV1ToV2(
  v1Raw: Record<string, unknown>,
): ShortcutBindingsMap {
  const migrated = getDefaultShortcutBindings();
  if (!v1Raw || typeof v1Raw !== 'object') return migrated;

  for (const def of SHORTCUT_DEFINITIONS) {
    if (!def.customizable) continue;
    if (!Object.prototype.hasOwnProperty.call(v1Raw, def.id)) continue;
    const rawVal = v1Raw[def.id];
    if (typeof rawVal !== 'string') continue;

    if (rawVal === '') {
      migrated[def.id] = '';
      continue;
    }

    const normalized = normalizeShortcutCombo(rawVal);
    if (!normalized) continue;

    // Legacy v1 default for card-bookmark was KeyB; adopt new v2 default KeyS seamlessly
    if (def.id === 'card-bookmark' && normalized === 'KeyB') {
      continue;
    }

    if (normalized === migrated[def.id]) {
      continue;
    }

    const conflicts = findShortcutConflicts(def.id, normalized, migrated);
    if (conflicts.length === 0) {
      migrated[def.id] = normalized;
    }
  }

  return migrated;
}

function extractPersistedOverrides(bindings: ShortcutBindingsMap): Record<string, string> {
  const defaults = getDefaultShortcutBindings();
  const persistedOverrides: Record<string, string> = {};
  for (const def of SHORTCUT_DEFINITIONS) {
    if (!def.customizable) continue;
    if (bindings[def.id] !== defaults[def.id]) {
      persistedOverrides[def.id] = bindings[def.id];
    }
  }
  return persistedOverrides;
}

export function loadShortcutBindings(): ShortcutBindingsMap {
  const bindings = getDefaultShortcutBindings();
  const storage = getBrowserStorage();
  if (!storage) return bindings;

  try {
    const rawV2 = storage.getItem(SHORTCUTS_STORAGE_KEY);
    if (rawV2 !== null) {
      const parsed = JSON.parse(rawV2) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') return bindings;

      for (const def of SHORTCUT_DEFINITIONS) {
        if (!def.customizable) continue;
        if (!Object.prototype.hasOwnProperty.call(parsed, def.id)) continue;
        const val = parsed[def.id];
        if (typeof val !== 'string') continue;
        bindings[def.id] = val === '' ? '' : normalizeShortcutCombo(val);
      }
      return bindings;
    }

    // Lazy one-shot migration from scholarkit:shortcuts:v1 -> scholarkit:shortcuts:v2
    const rawV1 = storage.getItem(SHORTCUTS_STORAGE_KEY_V1);
    if (rawV1 !== null) {
      const parsedV1 = JSON.parse(rawV1) as Record<string, unknown>;
      const migrated = migrateShortcutBindingsV1ToV2(parsedV1);
      const overrides = extractPersistedOverrides(migrated);
      try {
        storage.setItem(SHORTCUTS_STORAGE_KEY, JSON.stringify(overrides));
      } catch {
        // ignore quota / privacy mode errors
      }
      return migrated;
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
  }

  const persistedOverrides = extractPersistedOverrides(next);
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
      storage.removeItem(SHORTCUTS_STORAGE_KEY_V1);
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
  return (
    normalizeShortcutCombo(bindings[actionId] ?? '') !== normalizeShortcutCombo(def.defaultCombo)
  );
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
      if (
        e.key === null ||
        e.key === SHORTCUTS_STORAGE_KEY ||
        e.key === SHORTCUTS_STORAGE_KEY_V1
      ) {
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
// Shared Target Block Guard (Hardened in v4.7 E11)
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
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  target?: unknown;
}

export interface ShortcutBlockGuardOptions {
  /** Allow shortcuts when focus is inside the right context/AI drawer (default false). */
  allowInDrawer?: boolean;
  /** Allow shortcuts when a dialog / alertdialog is currently open in the document (default false). */
  allowWhenDialogOpen?: boolean;
  /** Allow shortcuts when any ScholarKit floating popover is open (default false). */
  allowWhenPopoverOpen?: boolean;
  /** Block browser Ctrl/Meta modifier hotkeys (e.g. Ctrl/Cmd+S) for bare-key-only views. */
  blockModifierKeys?: boolean;
  /** Optional explicit document reference (useful for testing or custom containers). */
  documentRef?: { querySelector?: (selector: string) => unknown } | null;
}

const TYPING_TAG_NAMES = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const TYPING_ARIA_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);
const TYPING_ARIA_SELECTOR =
  '[role="textbox"], [role="searchbox"], [role="combobox"], [role="spinbutton"]';

/**
 * Shared Layer-2 / Layer-3 guard that blocks keyboard shortcuts whenever the user is:
 * - recording a custom binding (`[data-sk-shortcut-recording="true"]`),
 * - typing or composing IME text inside native inputs, contenteditable, or ARIA input roles
 *   (`textbox`, `searchbox`, `combobox`, `spinbutton`),
 * - interacting while any dialog/alertdialog or ANY `[data-sk-popover="true"]` floating popover is open
 *   (unless explicitly opted in via options).
 */
export function isShortcutBlockedTarget(
  e: ShortcutEventLike,
  options?: ShortcutBlockGuardOptions,
): boolean {
  if (!e) return true;
  if (e.defaultPrevented || e.isComposing) return true;
  if (options?.blockModifierKeys && (e.ctrlKey || e.metaKey)) return true;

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

    const ariaRole = target.getAttribute?.('role')?.trim().toLowerCase();
    if (ariaRole && TYPING_ARIA_ROLES.has(ariaRole)) {
      return true;
    }

    if (typeof target.closest === 'function') {
      if (target.closest('[data-sk-shortcut-recording="true"]')) {
        return true;
      }
      if (
        target.closest(
          '[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]',
        )
      ) {
        return true;
      }
      if (target.closest(TYPING_ARIA_SELECTOR)) {
        return true;
      }
      if (!options?.allowWhenPopoverOpen && target.closest('[data-sk-popover="true"]')) {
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

  if (!options?.allowWhenPopoverOpen) {
    if (doc && typeof doc.querySelector === 'function') {
      if (doc.querySelector('[data-sk-popover="true"]')) {
        return true;
      }
    }
  }

  return false;
}
