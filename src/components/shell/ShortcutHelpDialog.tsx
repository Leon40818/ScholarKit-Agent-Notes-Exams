import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Keyboard, Lock, RotateCcw, Search, X } from 'lucide-react';
import { FLAG_COLORS, FLAG_META } from '@/lib/flags';
import {
  SHORTCUT_DEFINITIONS,
  SHORTCUT_DEFINITION_MAP,
  SHORTCUT_SCOPE_LABELS,
  SHORTCUT_TIER_META,
  eventToShortcutCombo,
  findShortcutConflicts,
  formatShortcutCombo,
  isShortcutCustomized,
  normalizeShortcutCombo,
  useShortcutBindings,
  type ShortcutActionId,
  type ShortcutDefinition,
  type ShortcutScope,
  type ShortcutTier,
} from '@/lib/shortcuts';
import { useI18n } from '@/lib/i18n';
import { useStudy } from '@/engine/study-context';
import { FlagMicroToastHost } from '@/components/study/FlagPickerPopover';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { UnderlineTabs, type UnderlineTabItem } from '@/components/ui/underline-tabs';
import { PageInfoButton } from '@/components/ui/page-info-button';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { getShortcutHelpTabGuides } from '@/lib/tab-info-guides';
import { cn } from '@/lib/utils';

type ScopeTabId = 'all' | 'global' | 'module' | 'flashcards' | 'exam';

interface PendingConflictState {
  actionId: ShortcutActionId;
  combo: string;
  conflicts: ShortcutDefinition[];
}

const EN_SCOPE_LABELS: Record<ShortcutScope, string> = {
  global: 'Global',
  module: 'Module Study',
  filterable: 'Filterable Views',
  exam: 'Mock Exam',
  flashcards: 'Flashcards',
};

const EN_SHORTCUT_COPY: Record<ShortcutActionId, { label: string; description: string }> = {
  'quick-search': {
    label: 'Quick Bilingual Search',
    description: 'Open global bilingual search when not typing in an input field',
  },
  'open-command-palette': {
    label: 'Open Command Palette',
    description: 'Jump quickly to modules, concepts, terms, mock exams, and actions',
  },
  'toggle-filter-bar': {
    label: 'Toggle Composable Filter Popover',
    description: 'Open or close unified filters across modules, collections, graph, and flashcards',
  },
  'toggle-left-sidebar': {
    label: 'Toggle Left Sidebar',
    description: 'Expand or collapse the course navigation sidebar ([ or Mod+B)',
  },
  'toggle-right-toc': {
    label: 'Toggle Right Outline / Drawer',
    description: 'Paired with [: toggles module outline rail or global right context drawer',
  },
  'toggle-ai-tutor': {
    label: 'Toggle AI Tutor Panel',
    description: 'Short left-hand combo to open or close the AI Tutor drawer',
  },
  'toggle-cloze': {
    label: 'Toggle Full-Page Cloze Mode',
    description: 'Switch between standard reading and active-recall cloze masking',
  },
  'open-export-center': {
    label: 'Open Backup & Export Center',
    description: 'Export JSON progress snapshots or build AI review packs',
  },
  'open-appearance': {
    label: 'Open Appearance & Typography',
    description: 'Customize theme presets, font stacks, and interface language',
  },
  'toggle-shortcut-help': {
    label: 'Toggle Keyboard Shortcuts',
    description: 'Open or close the 3-tier keyboard shortcut guide and customizer',
  },
  'close-layer': {
    label: 'Close Active Layer (LIFO)',
    description: 'Dismiss open dialogs, floating popovers, right drawer, or split viewer in order',
  },
  'card-next': {
    label: 'Next Concept Card',
    description: 'Move focus to the next concept card and scroll it smoothly into view',
  },
  'card-prev': {
    label: 'Previous Concept Card',
    description: 'Move focus to the previous concept card and scroll it smoothly into view',
  },
  'card-mastery-1': {
    label: 'Rate Mastery 1/5',
    description: 'Mark active concept as 1/5 (Unfamiliar — press again to clear)',
  },
  'card-mastery-2': {
    label: 'Rate Mastery 2/5',
    description: 'Mark active concept as 2/5 (Weak — press again to clear)',
  },
  'card-mastery-3': {
    label: 'Rate Mastery 3/5',
    description: 'Mark active concept as 3/5 (Developing — press again to clear)',
  },
  'card-mastery-4': {
    label: 'Rate Mastery 4/5',
    description: 'Mark active concept as 4/5 (Proficient — press again to clear)',
  },
  'card-mastery-5': {
    label: 'Rate Mastery 5/5',
    description: 'Mark active concept as 5/5 (Mastered — press again to clear)',
  },
  'card-flag-red': {
    label: 'Toggle Red Flag',
    description: 'Directly apply or clear the Red flag on the active concept card',
  },
  'card-flag-yellow': {
    label: 'Toggle Yellow Flag',
    description: 'Directly apply or clear the Yellow flag on the active concept card',
  },
  'card-flag-green': {
    label: 'Toggle Green Flag',
    description: 'Directly apply or clear the Green flag on the active concept card',
  },
  'card-flag-blue': {
    label: 'Toggle Blue Flag',
    description: 'Directly apply or clear the Blue flag on the active concept card',
  },
  'card-flag-purple': {
    label: 'Toggle Purple Flag',
    description: 'Directly apply or clear the Purple flag on the active concept card',
  },
  'card-flag': {
    label: 'Quick Flag / Clear',
    description: 'Clear any existing flag, or apply your last-used flag color',
  },
  'card-flag-picker': {
    label: 'Open 5-Color Flag Picker',
    description: 'Open the flag color menu (supports 6–0 and Backspace to clear)',
  },
  'card-bookmark': {
    label: 'Star / Remove Bookmark',
    description: 'Add or remove the active concept in your default collection (ignores Ctrl/Cmd+S)',
  },
  'card-note': {
    label: 'Open Concept Annotations',
    description: 'Open the right annotations drawer for the active concept card',
  },
  'card-ask-ai': {
    label: 'Ask AI About Active Card',
    description: 'Open AI Tutor preloaded with the active concept context and prerequisites',
  },
  'flashcard-flip': {
    label: 'Flip Flashcard Front / Back',
    description: 'Toggle between the recall prompt and back answer without rating',
  },
  'flashcard-next': {
    label: 'Next Flashcard (Auto Quick-Next)',
    description: 'Advance to the next card on either face using your configured quick-next action (default Good)',
  },
  'flashcard-prev': {
    label: 'Previous Flashcard (Undo Rating, max 5)',
    description: 'Return to the previous card and automatically clear its rating (up to 5 steps)',
  },
  'flashcard-undo': {
    label: 'Undo Last Flashcard Rating',
    description: 'Undo the previous spaced-review grade and return to that card',
  },
  'flashcard-rate-1': {
    label: 'Rate Flashcard: 1 Again',
    description: 'Grade revealed flashcard as Again for immediate reinforcement',
  },
  'flashcard-rate-2': {
    label: 'Rate Flashcard: 2 Hard',
    description: 'Grade revealed flashcard as Hard with a shorter interval',
  },
  'flashcard-rate-3': {
    label: 'Rate Flashcard: 3 Good',
    description: 'Grade revealed flashcard as Good on the regular memory schedule',
  },
  'flashcard-rate-4': {
    label: 'Rate Flashcard: 4 Easy',
    description: 'Grade revealed flashcard as Easy with an extended interval',
  },
  'flashcard-flag-red': {
    label: 'Flashcard Red Flag',
    description: 'Apply or clear the Red flag before or after flipping the card',
  },
  'flashcard-flag-yellow': {
    label: 'Flashcard Yellow Flag',
    description: 'Apply or clear the Yellow flag before or after flipping the card',
  },
  'flashcard-flag-green': {
    label: 'Flashcard Green Flag',
    description: 'Apply or clear the Green flag before or after flipping the card',
  },
  'flashcard-flag-blue': {
    label: 'Flashcard Blue Flag',
    description: 'Apply or clear the Blue flag before or after flipping the card',
  },
  'flashcard-flag-purple': {
    label: 'Flashcard Purple Flag',
    description: 'Apply or clear the Purple flag before or after flipping the card',
  },
  'flashcard-flag': {
    label: 'Flashcard Quick Flag / Clear',
    description: 'Toggle the current flashcard flag before or after flipping',
  },
  'flashcard-flag-picker': {
    label: 'Open Flashcard Flag Picker',
    description: 'Open the shared 5-color flag picker for the current flashcard',
  },
  'flashcard-bookmark': {
    label: 'Star Linked Concept',
    description: 'Add or remove the linked concept in your default collection',
  },
  'exam-next': {
    label: 'Next Exam Question',
    description: 'Advance to the next question in the mock exam workspace',
  },
  'exam-prev': {
    label: 'Previous Exam Question',
    description: 'Return to the previous question in the mock exam workspace',
  },
  'exam-option-1': {
    label: 'Select Option 1 / A',
    description: 'Select or toggle option 1 on objective questions (also A)',
  },
  'exam-option-2': {
    label: 'Select Option 2 / B',
    description: 'Select or toggle option 2 on objective questions (also B)',
  },
  'exam-option-3': {
    label: 'Select Option 3 / C',
    description: 'Select or toggle option 3 on objective questions (also C)',
  },
  'exam-option-4': {
    label: 'Select Option 4 / D',
    description: 'Select or toggle option 4 on objective questions (also D)',
  },
  'exam-option-5': {
    label: 'Select Option 5 / E',
    description: 'Select or toggle option 5 on objective questions (also E)',
  },
  'exam-flag': {
    label: 'Flag / Unflag Exam Question',
    description: 'Mark or unmark the active exam question for later review',
  },
};

function matchesScopeTab(def: ShortcutDefinition, tab: ScopeTabId): boolean {
  if (tab === 'all') return true;
  if (tab === 'global') return def.scope === 'global' || def.scope === 'filterable';
  if (tab === 'module') return def.scope === 'module' || def.scope === 'filterable';
  if (tab === 'flashcards') return def.scope === 'flashcards' || def.scope === 'filterable';
  return def.scope === 'exam';
}

export function ShortcutHelpDialog() {
  const { shortcutHelpOpen, setShortcutHelpOpen, showToast } = useStudy();
  const { bindings, setBinding, resetBinding, resetAll, customizedCount } = useShortcutBindings();
  const { locale, t } = useI18n();
  const isEn = locale === 'en';

  const [activeScopeTab, setActiveScopeTab] = useState<ScopeTabId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);
  const [pendingConflict, setPendingConflict] = useState<PendingConflictState | null>(null);

  const getItemLabel = (def: ShortcutDefinition) =>
    isEn ? (EN_SHORTCUT_COPY[def.id]?.label ?? def.label) : def.label;

  const getItemDescription = (def: ShortcutDefinition) =>
    isEn ? (EN_SHORTCUT_COPY[def.id]?.description ?? def.description) : def.description;

  const getScopeLabel = (scope: ShortcutScope) =>
    isEn ? EN_SCOPE_LABELS[scope] : SHORTCUT_SCOPE_LABELS[scope];

  const getTierTitle = (tier: ShortcutTier) => {
    const meta = SHORTCUT_TIER_META.find((m) => m.id === tier);
    if (!meta) return tier;
    return t(meta.i18nKey, undefined, isEn ? meta.titleEn : meta.titleZh);
  };

  const formatComboDisplay = (combo: string) =>
    combo ? formatShortcutCombo(combo) : t('shortcuts.unbound');

  // Reset transient UI state whenever the dialog closes
  useEffect(() => {
    if (!shortcutHelpOpen) {
      setRecordingId(null);
      setPendingConflict(null);
      setSearchQuery('');
    }
  }, [shortcutHelpOpen]);

  // Capture-phase key recorder while an action row is listening
  useEffect(() => {
    if (!shortcutHelpOpen || !recordingId) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();

      const def = SHORTCUT_DEFINITION_MAP[recordingId];
      if (!def) {
        setRecordingId(null);
        return;
      }

      const itemLabel = isEn ? (EN_SHORTCUT_COPY[def.id]?.label ?? def.label) : def.label;
      const noMods = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;

      // Bare Escape cancels recording cleanly without closing the dialog
      if (noMods && e.key === 'Escape') {
        setRecordingId(null);
        return;
      }

      // Bare Backspace / Delete unbinds the shortcut cleanly
      if (noMods && (e.key === 'Backspace' || e.key === 'Delete')) {
        setBinding(recordingId, '');
        setRecordingId(null);
        setPendingConflict(null);
        showToast(
          isEn
            ? `Unbound shortcut for "${itemLabel}"`
            : `已解除「${itemLabel}」快捷键绑定`,
        );
        return;
      }

      const combo = eventToShortcutCombo(e);
      if (!combo) {
        return;
      }

      const currentNormalized = normalizeShortcutCombo(bindings[recordingId] ?? '');
      if (combo === currentNormalized) {
        setRecordingId(null);
        setPendingConflict(null);
        return;
      }

      const conflicts = findShortcutConflicts(recordingId, combo, bindings);
      if (conflicts.length > 0) {
        setRecordingId(null);
        setPendingConflict({
          actionId: recordingId,
          combo,
          conflicts,
        });
        return;
      }

      const result = setBinding(recordingId, combo);
      setRecordingId(null);
      setPendingConflict(null);
      if (result.applied) {
        showToast(
          isEn
            ? `Updated "${itemLabel}" shortcut to ${formatShortcutCombo(combo)}`
            : `已更新「${itemLabel}」快捷键为 ${formatShortcutCombo(combo)}`,
        );
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [shortcutHelpOpen, recordingId, bindings, setBinding, showToast, isEn]);

  const scopeTabs = useMemo<UnderlineTabItem<ScopeTabId>[]>(
    () => [
      { id: 'all', label: t('common.all'), 'data-testid': 'shortcut-scope-tab-all' },
      { id: 'global', label: t('shortcuts.scopeGlobal'), 'data-testid': 'shortcut-scope-tab-global' },
      { id: 'module', label: t('shortcuts.scopeModule'), 'data-testid': 'shortcut-scope-tab-module' },
      {
        id: 'flashcards',
        label: t('shortcuts.scopeFlashcards'),
        'data-testid': 'shortcut-scope-tab-flashcards',
      },
      { id: 'exam', label: t('shortcuts.scopeExam'), 'data-testid': 'shortcut-scope-tab-exam' },
    ],
    [t],
  );

  const filteredTierGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return SHORTCUT_TIER_META.map((tierMeta) => {
      const items = SHORTCUT_DEFINITIONS.filter((def) => {
        if (def.tier !== tierMeta.id) return false;
        if (!q && !matchesScopeTab(def, activeScopeTab)) return false;
        if (q && activeScopeTab !== 'all' && !matchesScopeTab(def, activeScopeTab)) return false;
        if (!q) return true;
        const currentFormatted = formatComboDisplay(bindings[def.id] ?? '').toLowerCase();
        const defaultFormatted = formatShortcutCombo(def.defaultCombo).toLowerCase();
        const aliasFormatted = (def.secondaryCombos ?? [])
          .map((c) => formatShortcutCombo(c).toLowerCase())
          .join(' ');
        const enCopy = EN_SHORTCUT_COPY[def.id];
        const zhScope = SHORTCUT_SCOPE_LABELS[def.scope].toLowerCase();
        const enScope = EN_SCOPE_LABELS[def.scope].toLowerCase();
        return (
          def.label.toLowerCase().includes(q) ||
          def.description.toLowerCase().includes(q) ||
          (enCopy?.label.toLowerCase().includes(q) ?? false) ||
          (enCopy?.description.toLowerCase().includes(q) ?? false) ||
          zhScope.includes(q) ||
          enScope.includes(q) ||
          currentFormatted.includes(q) ||
          defaultFormatted.includes(q) ||
          aliasFormatted.includes(q) ||
          (bindings[def.id] ?? '').toLowerCase().includes(q)
        );
      });
      return {
        ...tierMeta,
        items,
      };
    }).filter((group) => group.items.length > 0);
  }, [searchQuery, activeScopeTab, bindings, isEn]);

  const handleStartRecording = (id: ShortcutActionId) => {
    if (recordingId === id) {
      setRecordingId(null);
      return;
    }
    setPendingConflict(null);
    setRecordingId(id);
  };

  const handleResetSingle = (item: ShortcutDefinition) => {
    setRecordingId(null);
    if (pendingConflict?.actionId === item.id) {
      setPendingConflict(null);
    }
    resetBinding(item.id);
    const label = getItemLabel(item);
    showToast(
      isEn
        ? `Restored "${label}" to ${formatShortcutCombo(item.defaultCombo)}`
        : `已还原「${label}」为默认快捷键 ${formatShortcutCombo(item.defaultCombo)}`,
    );
  };

  const handleUnbindSingle = (item: ShortcutDefinition) => {
    setRecordingId(null);
    if (pendingConflict?.actionId === item.id) {
      setPendingConflict(null);
    }
    setBinding(item.id, '');
    const label = getItemLabel(item);
    showToast(
      isEn ? `Unbound shortcut for "${label}"` : `已解除「${label}」快捷键绑定`,
    );
  };

  const handleResetAll = () => {
    setRecordingId(null);
    setPendingConflict(null);
    resetAll();
    showToast(
      isEn ? 'Restored all keyboard shortcuts to defaults' : '已将全部快捷键还原为默认设置',
    );
  };

  const handleConfirmConflictReplace = () => {
    if (!pendingConflict) return;
    const def = SHORTCUT_DEFINITION_MAP[pendingConflict.actionId];
    const res = setBinding(pendingConflict.actionId, pendingConflict.combo, {
      resolveConflictsByUnbinding: true,
    });
    if (res.applied) {
      const defLabel = getItemLabel(def);
      const unboundNames = res.unboundIds
        .map((id) => {
          const item = SHORTCUT_DEFINITION_MAP[id];
          return item ? getItemLabel(item) : id;
        })
        .join(isEn ? ', ' : '、');
      showToast(
        isEn
          ? unboundNames
            ? `Bound "${defLabel}" to ${formatShortcutCombo(pendingConflict.combo)} and unbound ${unboundNames}`
            : `Updated "${defLabel}" to ${formatShortcutCombo(pendingConflict.combo)}`
          : unboundNames
            ? `已将「${defLabel}」设为 ${formatShortcutCombo(pendingConflict.combo)}，并解绑「${unboundNames}」`
            : `已更新「${defLabel}」快捷键为 ${formatShortcutCombo(pendingConflict.combo)}`,
      );
      setPendingConflict(null);
    }
  };

  const toggleHelpKeyLabel = formatShortcutCombo(bindings['toggle-shortcut-help']);
  const shortcutHelpTabGuides = useMemo(() => getShortcutHelpTabGuides(locale), [locale]);

  return (
    <>
      <FlagMicroToastHost />
      <Dialog open={shortcutHelpOpen} onOpenChange={setShortcutHelpOpen}>
        <DialogContent
          size="wide"
          data-testid="shortcut-help-dialog"
          data-sk-shortcut-recording={recordingId ? 'true' : undefined}
          onEscapeKeyDown={(ev) => {
            if (recordingId) {
              ev.preventDefault();
              setRecordingId(null);
              return;
            }
            if (pendingConflict) {
              ev.preventDefault();
              setPendingConflict(null);
            }
          }}
          className="max-h-[86dvh] flex flex-col overflow-hidden p-0 gap-0"
        >
          {/* Header (C9 .sk-modal-header) */}
          <div className="sk-modal-header bg-surface-subtle/50">
            <div className="flex items-center gap-1.5">
              <DialogTitle className="flex items-center gap-2 text-base">
                <Keyboard className="h-4 w-4 text-primary" strokeWidth={1.75} />
                {t('shortcuts.title')}
              </DialogTitle>
              <PageInfoButton
                data-testid="shortcut-help-info-btn"
                title={t('shortcuts.title')}
                tabGuides={shortcutHelpTabGuides}
                activeTabKey={activeScopeTab}
              />
            </div>
            <DialogDescription className="mt-1 text-xs">
              {t('shortcuts.subtitle')}
            </DialogDescription>
          </div>

          {/* Top-Row Digit Ergonomic Legend (1–5 Mastery | 6–0 5-Color Flags) */}
          <div
            data-testid="shortcut-number-row-legend"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-border/75 bg-surface-subtle/35 px-6 py-2 text-[11px]"
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1">
                {(['1', '2', '3', '4', '5'] as const).map((digit) => (
                  <kbd
                    key={digit}
                    className="inline-flex h-5 min-w-[1.35rem] items-center justify-center rounded border border-border-strong/80 bg-surface px-1 font-mono text-[10.5px] font-semibold text-foreground shadow-[0_1px_0_var(--border-strong)]"
                  >
                    {digit}
                  </kbd>
                ))}
                <span className="ml-1 font-medium text-muted-foreground">
                  {t('shortcuts.numberRowLegendMastery')}
                </span>
              </div>

              <span aria-hidden="true" className="h-3.5 w-px bg-border-strong/75" />

              <div className="inline-flex items-center gap-1">
                {FLAG_COLORS.map((color) => {
                  const meta = FLAG_META[color];
                  return (
                    <kbd
                      key={color}
                      title={isEn ? meta.enLabel : meta.label}
                      className="inline-flex h-5 min-w-[1.7rem] items-center justify-center gap-1 rounded border border-border-strong/80 bg-surface px-1 font-mono text-[10.5px] font-semibold text-foreground shadow-[0_1px_0_var(--border-strong)]"
                    >
                      <span>{meta.keyDigit}</span>
                      <span
                        aria-hidden="true"
                        className={cn('h-2 w-2 rounded-full', meta.dotClass)}
                      />
                    </kbd>
                  );
                })}
                <span className="ml-1 font-medium text-muted-foreground">
                  {t('shortcuts.numberRowLegendFlags')}
                </span>
              </div>
            </div>
          </div>

          {/* 4-Scope UnderlineTabs + Search & Reset Toolbar */}
          <div className="border-b border-border/80 bg-surface px-6 pt-1">
            <UnderlineTabs
              items={scopeTabs}
              value={activeScopeTab}
              onChange={setActiveScopeTab}
              ariaLabel={isEn ? 'Shortcut scopes' : '快捷键适用场景'}
              size="sm"
              hideBottomBorder
              data-testid="shortcut-scope-tabs"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-surface px-6 py-2.5">
            <div className="relative min-w-[12rem] flex-1">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.75}
              />
              <input
                type="text"
                data-testid="shortcut-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('shortcuts.searchPlaceholder')}
                aria-label={t('shortcuts.searchPlaceholder')}
                className="h-8 w-full rounded-lg border border-border bg-surface-subtle/60 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={isEn ? 'Clear search' : '清空搜索词'}
                  className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {customizedCount > 0 && (
                <Badge variant="primary" className="text-[11px] tabular-nums">
                  {t('shortcuts.customizedCount', { count: customizedCount })}
                </Badge>
              )}
              <Button
                size="xs"
                variant="outline"
                data-testid="shortcut-reset-all-btn"
                disabled={customizedCount === 0}
                onClick={handleResetAll}
                className="h-8 gap-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                {t('shortcuts.resetAll')}
              </Button>
            </div>
          </div>

          {/* Scrollable 3-Tier Groups (C9 .sk-modal-body) */}
          <div className="sk-modal-body flex-1 overflow-y-auto sk-scroll-pane space-y-5 sk-safe-bottom [--sk-pb:1.25rem]">
            {filteredTierGroups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-surface-subtle/30 px-4 py-8 text-center text-xs text-muted-foreground">
                {t('shortcuts.noMatches')}
                {searchQuery.trim() ? ` (${searchQuery.trim()})` : ''}
              </div>
            ) : (
              filteredTierGroups.map((tierGroup) => (
                <section
                  key={tierGroup.id}
                  data-testid={`shortcut-tier-${tierGroup.id}`}
                  className="space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                      {tierGroup.badge}
                    </span>
                    <h3 className="text-xs font-semibold tracking-wide text-primary">
                      {getTierTitle(tierGroup.id)}
                    </h3>
                    <span className="text-[10.5px] text-muted-foreground tabular-nums">
                      ({tierGroup.items.length})
                    </span>
                  </div>
                  <div className="divide-y divide-border/70 rounded-xl border border-border bg-surface-subtle/25">
                    {tierGroup.items.map((item) => {
                      const currentCombo = bindings[item.id] ?? '';
                      const isRecording = recordingId === item.id;
                      const customized = isShortcutCustomized(item.id, bindings);
                      const rowConflict =
                        pendingConflict?.actionId === item.id ? pendingConflict : null;
                      const hasLockedConflict = Boolean(
                        rowConflict?.conflicts.some((c) => !c.customizable),
                      );
                      const formattedCombo = formatComboDisplay(currentCombo);
                      const itemLabel = getItemLabel(item);
                      const itemDesc = getItemDescription(item);
                      const aliasesDisplay =
                        item.secondaryCombos && item.secondaryCombos.length > 0
                          ? item.secondaryCombos.map((c) => formatShortcutCombo(c)).join(' / ')
                          : '';

                      return (
                        <div key={item.id} className="group/row px-3.5 py-2.5 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2.5">
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-medium text-foreground">
                                  {itemLabel}
                                </span>
                                <Badge variant="neutral" className="text-[10px] py-0">
                                  {getScopeLabel(item.scope)}
                                </Badge>
                                {customized && (
                                  <Badge variant="primary" className="text-[10px] py-0">
                                    {t('shortcuts.modifiedBadge')}
                                  </Badge>
                                )}
                              </div>
                              <p className="text-[11px] leading-relaxed text-muted-foreground">
                                {itemDesc}
                                {aliasesDisplay && (
                                  <span className="ml-1.5 font-mono text-[10.5px] text-foreground/75">
                                    · {t('shortcuts.aliasHint', { aliases: aliasesDisplay })}
                                  </span>
                                )}
                              </p>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                              {!item.customizable ? (
                                <>
                                  <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                    <Lock className="h-2.5 w-2.5" strokeWidth={1.75} />
                                    {t('shortcuts.systemLocked')}
                                  </span>
                                  <kbd className="inline-flex min-h-[1.75rem] min-w-[2.25rem] items-center justify-center rounded-md border border-border-strong/70 bg-surface-subtle px-2 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
                                    {formattedCombo}
                                  </kbd>
                                </>
                              ) : (
                                <>
                                  {isRecording && (
                                    <span className="hidden sm:inline text-[10.5px] text-muted-foreground">
                                      {isEn
                                        ? 'Esc to cancel · Backspace to unbind'
                                        : 'Esc 取消 · Backspace 解绑'}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    data-testid={`shortcut-bind-${item.id}`}
                                    data-sk-shortcut-recording={isRecording ? 'true' : undefined}
                                    onClick={() => handleStartRecording(item.id)}
                                    title={
                                      isRecording
                                        ? `${t('shortcuts.recordingPrompt')} (${t('shortcuts.escCancel')})`
                                        : isEn
                                          ? 'Click to record a new key combination'
                                          : '点击录制新的快捷键组合'
                                    }
                                    className={cn(
                                      'inline-flex min-h-[1.75rem] min-w-[2.5rem] items-center justify-center rounded-md border px-2 py-0.5 text-[11px] transition-all cursor-pointer select-none',
                                      isRecording
                                        ? 'border-primary bg-primary-soft/75 font-medium text-primary ring-2 ring-primary/30'
                                        : currentCombo
                                          ? 'border-border-strong/80 bg-surface font-mono font-semibold text-foreground shadow-[0_1px_0_var(--border-strong)] hover:border-primary/65 hover:text-primary'
                                          : 'border-dashed border-border-strong bg-surface/60 italic text-muted-foreground hover:border-primary/60 hover:text-primary',
                                    )}
                                  >
                                    {isRecording ? t('shortcuts.recordingPrompt') : formattedCombo}
                                  </button>

                                  {!isRecording && currentCombo && (
                                    <button
                                      type="button"
                                      onClick={() => handleUnbindSingle(item)}
                                      title={isEn ? 'Unbind shortcut' : '解除当前绑定'}
                                      aria-label={
                                        isEn
                                          ? `Unbind "${itemLabel}"`
                                          : `解除「${itemLabel}」绑定`
                                      }
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground/70 opacity-60 transition-all hover:bg-surface-subtle hover:text-foreground group-hover/row:opacity-100 focus-visible:opacity-100 cursor-pointer"
                                    >
                                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                                    </button>
                                  )}

                                  {customized && (
                                    <button
                                      type="button"
                                      data-testid={`shortcut-reset-${item.id}`}
                                      onClick={() => handleResetSingle(item)}
                                      title={`${t('shortcuts.resetSingle')}: ${formatShortcutCombo(item.defaultCombo)}`}
                                      aria-label={
                                        isEn
                                          ? `Reset "${itemLabel}" to default`
                                          : `还原「${itemLabel}」为默认快捷键`
                                      }
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border/70 bg-surface text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary cursor-pointer"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>

                          {/* Inline Conflict Resolution Bar */}
                          {rowConflict && (
                            <div
                              data-testid="shortcut-conflict-banner"
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sem-warn/45 bg-sem-warn-soft/45 px-3 py-2 text-xs"
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-2 text-foreground">
                                <AlertTriangle
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-warn"
                                  strokeWidth={1.75}
                                />
                                <span className="leading-snug">
                                  {t('shortcuts.conflictTitle')}
                                  {isEn ? ': ' : '：'}
                                  <kbd className="mx-1 inline-flex items-center rounded border border-border-strong/70 bg-surface px-1 py-0.2 font-mono text-[10.5px] font-semibold">
                                    {formatShortcutCombo(rowConflict.combo)}
                                  </kbd>
                                  {isEn ? ' is already assigned to ' : ' 已被「'}
                                  {rowConflict.conflicts
                                    .map((c) => `${getItemLabel(c)} (${getScopeLabel(c.scope)})`)
                                    .join(isEn ? ', ' : '、')}
                                  {isEn ? '' : '」占用'}
                                  {hasLockedConflict
                                    ? isEn
                                      ? ' (system-locked shortcut cannot be overwritten)'
                                      : '（系统固定键不可覆盖）'
                                    : ''}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {!hasLockedConflict && (
                                  <Button
                                    size="xs"
                                    variant="default"
                                    data-testid="shortcut-conflict-replace-btn"
                                    onClick={handleConfirmConflictReplace}
                                  >
                                    {t('shortcuts.replaceAndUnbind')}
                                  </Button>
                                )}
                                <Button
                                  size="xs"
                                  variant="outline"
                                  data-testid="shortcut-conflict-cancel-btn"
                                  onClick={() => setPendingConflict(null)}
                                >
                                  {t('shortcuts.cancel')}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))
            )}

            {/* Footer Hint */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-surface-subtle/40 px-3 py-2 text-[11px] text-muted-foreground">
              <span>
                {isEn ? (
                  <>
                    Tip: Press <kbd className="font-mono font-semibold text-foreground">Esc</kbd> to
                    cancel recording or{' '}
                    <kbd className="font-mono font-semibold text-foreground">Backspace</kbd> to
                    unbind; shortcuts pause automatically inside text inputs and popovers.
                  </>
                ) : (
                  <>
                    提示：录制时按 <kbd className="font-mono font-semibold text-foreground">Esc</kbd>{' '}
                    取消，按{' '}
                    <kbd className="font-mono font-semibold text-foreground">Backspace</kbd>{' '}
                    解绑；在输入框或任意浮层展开时自动静默。
                  </>
                )}
              </span>
              <span className="shrink-0 font-mono">
                {bindings['toggle-shortcut-help']
                  ? isEn
                    ? `Press ${toggleHelpKeyLabel} or Esc to close`
                    : `按 ${toggleHelpKeyLabel} 或 Esc 关闭`
                  : isEn
                    ? 'Press Esc to close'
                    : '按 Esc 关闭'}
              </span>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
