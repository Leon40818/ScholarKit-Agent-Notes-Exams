export interface ShortcutItem {
  id: string;
  keys: string[];
  label: string;
  description: string;
  scope?: string;
}

export interface ShortcutGroup {
  id: 'navigation' | 'cards' | 'study_ai';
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
 * Shared guard that blocks keyboard shortcuts whenever the user is typing, composing IME text,
 * or interacting inside a dialog, alertdialog, or ScholarKit popover (`[data-sk-popover="true"]`).
 */
export function isShortcutBlockedTarget(
  e: ShortcutEventLike,
  options?: ShortcutBlockGuardOptions,
): boolean {
  if (!e) return true;
  if (e.defaultPrevented || e.isComposing) return true;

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
    const doc =
      options?.documentRef !== undefined
        ? options.documentRef
        : typeof document !== 'undefined'
          ? document
          : null;
    if (doc && typeof doc.querySelector === 'function') {
      if (doc.querySelector('[role="dialog"], [role="alertdialog"]')) {
        return true;
      }
    }
  }

  return false;
}
