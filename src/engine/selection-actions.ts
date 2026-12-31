/**
 * ScholarKit v4.1 Customizable SelectionAskBar Actions Contract.
 *
 * Persisted in `db.userSettings` (`scope: 'global'`, `kind: 'selection_action'`,
 * `key: 'selection_action:<id>'`) and hosted in root `study-context.tsx` so custom
 * buttons work even when the AI drawer is closed (P0-10).
 */

import { interpolatePromptTemplate } from './ai-prompts';

export const SELECTION_ACTION_SETTING_KIND = 'selection_action';
export const SELECTION_ACTION_KEY_PREFIX = 'selection_action:';
export const SELECTION_ACTIONS_CHANGE_EVENT = 'scholarkit:selection-actions-changed';

export type SelectionActionIconId =
  | 'book-open'
  | 'scale'
  | 'help-circle'
  | 'sparkles'
  | 'brain'
  | 'wand-2'
  | 'search'
  | 'image'
  | 'code-2'
  | 'file-text'
  | 'list-checks'
  | 'lightbulb';

export const SELECTION_ACTION_ICON_IDS: readonly SelectionActionIconId[] = [
  'book-open',
  'scale',
  'help-circle',
  'sparkles',
  'brain',
  'wand-2',
  'search',
  'image',
  'code-2',
  'file-text',
  'list-checks',
  'lightbulb',
] as const;

const VALID_ICON_SET = new Set<string>(SELECTION_ACTION_ICON_IDS);

export interface SelectionActionRecord {
  id: string;
  label: string;
  labelEn?: string;
  icon: SelectionActionIconId;
  promptTemplate: string;
  linkedModeId?: string;
  enableSearch?: boolean;
  enableDraw?: boolean;
  /** Defaults to `'prefill'`. `'auto_send'` executes immediately on click. */
  behavior: 'prefill' | 'auto_send';
  enabled: boolean;
  order: number;
  isDefault?: boolean;
}

export const DEFAULT_SELECTION_ACTIONS: readonly SelectionActionRecord[] = [
  {
    id: 'default_explain',
    label: '解释',
    labelEn: 'Explain',
    icon: 'book-open',
    promptTemplate:
      '请结合本课程语境，通俗拆解下面这段划词内容的核心定义、直觉动机与关键细节：\n\n「{{selection}}」',
    linkedModeId: 'tutor_balanced',
    behavior: 'prefill',
    enabled: true,
    order: 0,
    isDefault: true,
  },
  {
    id: 'default_compare',
    label: '辨析',
    labelEn: 'Compare',
    icon: 'scale',
    promptTemplate:
      '请把下面这段划词内容与本课程最容易混淆的相关概念做对比辨析，指出本质区别与常见考试陷阱：\n\n「{{selection}}」',
    linkedModeId: 'exam_trap',
    behavior: 'prefill',
    enabled: true,
    order: 1,
    isDefault: true,
  },
  {
    id: 'default_quiz',
    label: '出题',
    labelEn: 'Quiz',
    icon: 'help-circle',
    promptTemplate:
      '请围绕下面这段划词内容出 1–2 道检验理解（而非死记）的自测题，先给题与提示，最后再统一给解析：\n\n「{{selection}}」',
    linkedModeId: 'cram_quiz',
    behavior: 'prefill',
    enabled: true,
    order: 2,
    isDefault: true,
  },
  {
    id: 'default_mnemonic',
    label: '口诀',
    labelEn: 'Mnemonic',
    icon: 'lightbulb',
    promptTemplate:
      '请把下面这段划词内容提炼为忠于原意、绝不篡改要点的速记口诀与逐字解码校验表：\n\n「{{selection}}」',
    linkedModeId: 'mnemonic_master',
    behavior: 'prefill',
    enabled: true,
    order: 3,
    isDefault: true,
  },
] as const;

const DEFAULT_ID_SET = new Set(DEFAULT_SELECTION_ACTIONS.map((a) => a.id));

export function normalizeSelectionAction(raw: unknown): SelectionActionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 64) : '';
  const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 20) : '';
  const promptTemplate =
    typeof obj.promptTemplate === 'string' ? obj.promptTemplate.trim().slice(0, 800) : '';
  if (!id || !label || !promptTemplate) return null;

  const icon: SelectionActionIconId =
    typeof obj.icon === 'string' && VALID_ICON_SET.has(obj.icon)
      ? (obj.icon as SelectionActionIconId)
      : 'sparkles';

  return {
    id,
    label,
    ...(typeof obj.labelEn === 'string' && obj.labelEn.trim()
      ? { labelEn: obj.labelEn.trim().slice(0, 24) }
      : {}),
    icon,
    promptTemplate,
    ...(typeof obj.linkedModeId === 'string' && obj.linkedModeId.trim()
      ? { linkedModeId: obj.linkedModeId.trim().slice(0, 64) }
      : {}),
    ...(obj.enableSearch ? { enableSearch: true } : {}),
    ...(obj.enableDraw ? { enableDraw: true } : {}),
    behavior: obj.behavior === 'auto_send' ? 'auto_send' : 'prefill',
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
    order: typeof obj.order === 'number' && Number.isFinite(obj.order) ? Math.floor(obj.order) : 0,
    ...(DEFAULT_ID_SET.has(id) || obj.isDefault ? { isDefault: true } : {}),
  };
}

/**
 * Merges persisted selection actions with built-in defaults so defaults can be edited,
 * disabled, or reordered, while newly added defaults appear cleanly if not yet persisted.
 */
export function mergeSelectionActionsWithDefaults(
  stored: readonly SelectionActionRecord[],
): SelectionActionRecord[] {
  const byId = new Map<string, SelectionActionRecord>();
  for (const def of DEFAULT_SELECTION_ACTIONS) {
    byId.set(def.id, { ...def });
  }
  for (const item of stored) {
    byId.set(item.id, { ...item, isDefault: DEFAULT_ID_SET.has(item.id) ? true : undefined });
  }
  return Array.from(byId.values()).sort((a, b) => a.order - b.order);
}

export function renderSelectionActionPrompt(
  action: SelectionActionRecord,
  vars: {
    selection: string;
    concept?: string;
    module?: string;
  },
): string {
  return interpolatePromptTemplate(action.promptTemplate, {
    selection: vars.selection.trim(),
    concept: (vars.concept ?? '').trim(),
    module: (vars.module ?? '').trim(),
  }).trim();
}
