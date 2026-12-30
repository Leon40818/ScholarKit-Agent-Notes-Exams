import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Keyboard, Lock, RotateCcw, Search, X } from 'lucide-react';
import {
  SHORTCUT_DEFINITIONS,
  SHORTCUT_DEFINITION_MAP,
  SHORTCUT_GROUP_META,
  SHORTCUT_SCOPE_LABELS,
  eventToShortcutCombo,
  findShortcutConflicts,
  formatShortcutCombo,
  isShortcutCustomized,
  normalizeShortcutCombo,
  useShortcutBindings,
  type ShortcutActionId,
  type ShortcutDefinition,
  type ShortcutGroupId,
  type ShortcutScope,
} from '@/lib/shortcuts';
import { useI18n } from '@/lib/i18n';
import { useStudy } from '@/engine/study-context';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface PendingConflictState {
  actionId: ShortcutActionId;
  combo: string;
  conflicts: ShortcutDefinition[];
}

const EN_GROUP_TITLES: Record<ShortcutGroupId, string> = {
  navigation: 'Navigation & Layout',
  cards: 'Concept Card Flow',
  study_ai: 'Study, Review & AI',
};

const EN_SCOPE_LABELS: Record<ShortcutScope, string> = {
  global: 'Global',
  module: 'Module View',
  filterable: 'Filterable View',
  exam: 'Mock Exam',
  flashcards: 'Flashcards',
};

const EN_SHORTCUT_COPY: Record<ShortcutActionId, { label: string; description: string }> = {
  'toggle-left-sidebar': {
    label: 'Toggle Left Sidebar',
    description: 'Expand or collapse the course navigation sidebar for wider reading',
  },
  'toggle-right-toc': {
    label: 'Toggle Right Outline',
    description: 'Quickly show or hide the current module outline rail',
  },
  'toggle-filter-bar': {
    label: 'Toggle Composable Filter Bar',
    description: 'Filter concepts by flags, mastery levels, collections, and study signals',
  },
  'open-command-palette': {
    label: 'Open Command Palette',
    description: 'Jump quickly to modules, concepts, terms, mock exams, and actions',
  },
  'quick-search': {
    label: 'Quick Bilingual Search',
    description: 'Open global bilingual search when not typing in an input field',
  },
  'card-next': {
    label: 'Next Concept Card',
    description: 'Move focus to the next concept card and scroll it smoothly into view',
  },
  'card-prev': {
    label: 'Previous Concept Card',
    description: 'Move focus to the previous concept card and scroll it into view',
  },
  'card-flag': {
    label: 'Toggle Concept Flag',
    description: 'Flag or unflag the active concept card using your last selected flag color',
  },
  'card-bookmark': {
    label: 'Toggle Bookmark',
    description: 'Add or remove the active concept card from your default collection',
  },
  'card-note': {
    label: 'Edit Personal Note',
    description: 'Expand and focus the personal annotation input for the active card',
  },
  'card-ask-ai': {
    label: 'Ask AI About Active Card',
    description: 'Open AI Tutor preloaded with the active concept context and prerequisites',
  },
  'card-mastery-1': {
    label: 'Rate Mastery 1/5',
    description: 'Mark the active concept as level 1 (Unfamiliar / Needs restudy)',
  },
  'card-mastery-2': {
    label: 'Rate Mastery 2/5',
    description: 'Mark the active concept as level 2 (Weak / Error-prone)',
  },
  'card-mastery-3': {
    label: 'Rate Mastery 3/5',
    description: 'Mark the active concept as level 3 (Developing / Partial recall)',
  },
  'card-mastery-4': {
    label: 'Rate Mastery 4/5',
    description: 'Mark the active concept as level 4 (Proficient / Can explain)',
  },
  'card-mastery-5': {
    label: 'Rate Mastery 5/5',
    description: 'Mark the active concept as level 5 (Mastered / Ready to transfer)',
  },
  'toggle-ai-tutor': {
    label: 'Toggle AI Tutor Panel',
    description: 'Open the AI Tutor drawer or close the active right side panel',
  },
  'toggle-cloze': {
    label: 'Toggle Full-Page Cloze Mode',
    description: 'Switch between standard reading and active recall cloze masking',
  },
  'flashcard-flip': {
    label: 'Flip Flashcard',
    description: 'Reveal the answer side during a spaced-review flashcard session',
  },
  'exam-next': {
    label: 'Next Exam Question',
    description: 'Advance to the next question in the mock exam workspace',
  },
  'exam-prev': {
    label: 'Previous Exam Question',
    description: 'Return to the previous question in the mock exam workspace',
  },
  'exam-flag': {
    label: 'Flag / Unflag Exam Question',
    description: 'Mark or unmark the active exam question for later review',
  },
  'toggle-shortcut-help': {
    label: 'Toggle Keyboard Shortcuts',
    description: 'Open or close the keyboard shortcut customization dialog',
  },
  'close-layer': {
    label: 'Close Active Layer',
    description: 'Dismiss open dialogs, shortcut panel, right drawer, or split viewer in order',
  },
};

export function ShortcutHelpDialog() {
  const { shortcutHelpOpen, setShortcutHelpOpen, showToast } = useStudy();
  const { bindings, setBinding, resetBinding, resetAll, customizedCount } = useShortcutBindings();
  const { locale, t } = useI18n();

  const [searchQuery, setSearchQuery] = useState('');
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);
  const [pendingConflict, setPendingConflict] = useState<PendingConflictState | null>(null);

  const getItemLabel = (def: ShortcutDefinition) =>
    locale === 'en' ? (EN_SHORTCUT_COPY[def.id]?.label ?? def.label) : def.label;

  const getItemDescription = (def: ShortcutDefinition) =>
    locale === 'en' ? (EN_SHORTCUT_COPY[def.id]?.description ?? def.description) : def.description;

  const getScopeLabel = (scope: ShortcutScope) =>
    locale === 'en' ? EN_SCOPE_LABELS[scope] : SHORTCUT_SCOPE_LABELS[scope];

  const getGroupTitle = (groupId: ShortcutGroupId, fallbackTitle: string) =>
    locale === 'en' ? EN_GROUP_TITLES[groupId] : fallbackTitle;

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

      const itemLabel = locale === 'en' ? (EN_SHORTCUT_COPY[def.id]?.label ?? def.label) : def.label;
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
          locale === 'en'
            ? `Unbound shortcut for "${itemLabel}"`
            : `已解除「${itemLabel}」快捷键绑定`,
        );
        return;
      }

      const combo = eventToShortcutCombo(e);
      if (!combo) {
        // Ignore lone modifiers or unsafe bare system keys while keeping recording active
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
          locale === 'en'
            ? `Updated "${itemLabel}" shortcut to ${formatShortcutCombo(combo)}`
            : `已更新「${itemLabel}」快捷键为 ${formatShortcutCombo(combo)}`,
        );
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [shortcutHelpOpen, recordingId, bindings, setBinding, showToast, locale]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return SHORTCUT_GROUP_META.map((groupMeta) => {
      const items = SHORTCUT_DEFINITIONS.filter((def) => {
        if (def.group !== groupMeta.id) return false;
        if (!q) return true;
        const currentFormatted = formatComboDisplay(bindings[def.id] ?? '').toLowerCase();
        const defaultFormatted = formatShortcutCombo(def.defaultCombo).toLowerCase();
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
          (bindings[def.id] ?? '').toLowerCase().includes(q)
        );
      });
      return {
        ...groupMeta,
        items,
      };
    }).filter((group) => group.items.length > 0);
  }, [searchQuery, bindings, locale]);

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
      locale === 'en'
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
      locale === 'en'
        ? `Unbound shortcut for "${label}"`
        : `已解除「${label}」快捷键绑定`,
    );
  };

  const handleResetAll = () => {
    setRecordingId(null);
    setPendingConflict(null);
    resetAll();
    showToast(
      locale === 'en'
        ? 'Restored all keyboard shortcuts to defaults'
        : '已将全部快捷键还原为默认设置',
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
        .join(locale === 'en' ? ', ' : '、');
      showToast(
        locale === 'en'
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

  return (
    <Dialog open={shortcutHelpOpen} onOpenChange={setShortcutHelpOpen}>
      <DialogContent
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
        className="w-[min(94vw,44rem)] max-h-[86dvh] flex flex-col overflow-hidden p-0 gap-0"
      >
        {/* Header */}
        <div className="border-b border-border bg-surface-subtle/50 px-5 pt-4 pb-3 pr-12">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Keyboard className="h-4 w-4 text-primary" strokeWidth={1.75} />
            {t('shortcuts.title')}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            {t('shortcuts.subtitle')}
          </DialogDescription>
        </div>

        {/* Toolbar Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-surface px-5 py-2.5">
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
                aria-label={locale === 'en' ? 'Clear search' : '清空搜索词'}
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

        {/* Scrollable Groups */}
        <div className="flex-1 overflow-y-auto sk-scroll-pane px-5 pt-4 space-y-5 sk-safe-bottom [--sk-pb:1.25rem]">
          {filteredGroups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface-subtle/30 px-4 py-8 text-center text-xs text-muted-foreground">
              {t('shortcuts.noMatches')}
              {searchQuery.trim() ? ` (${searchQuery.trim()})` : ''}
            </div>
          ) : (
            filteredGroups.map((group) => (
              <section key={group.id} className="space-y-2">
                <h3 className="text-xs font-semibold tracking-wide text-primary">
                  {getGroupTitle(group.id, group.title)}
                </h3>
                <div className="divide-y divide-border/70 rounded-xl border border-border bg-surface-subtle/25">
                  {group.items.map((item) => {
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
                                    {locale === 'en'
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
                                      : locale === 'en'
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
                                    title={locale === 'en' ? 'Unbind shortcut' : '解除当前绑定'}
                                    aria-label={
                                      locale === 'en'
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
                                      locale === 'en'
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
                                {locale === 'en' ? ': ' : '：'}
                                <kbd className="mx-1 inline-flex items-center rounded border border-border-strong/70 bg-surface px-1 py-0.2 font-mono text-[10.5px] font-semibold">
                                  {formatShortcutCombo(rowConflict.combo)}
                                </kbd>
                                {locale === 'en' ? ' is already assigned to ' : ' 已被「'}
                                {rowConflict.conflicts
                                  .map(
                                    (c) =>
                                      `${getItemLabel(c)} (${getScopeLabel(c.scope)})`,
                                  )
                                  .join(locale === 'en' ? ', ' : '、')}
                                {locale === 'en' ? '' : '」占用'}
                                {hasLockedConflict
                                  ? locale === 'en'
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
              {locale === 'en' ? (
                <>
                  Tip: Press <kbd className="font-mono font-semibold text-foreground">Esc</kbd> to
                  cancel recording or{' '}
                  <kbd className="font-mono font-semibold text-foreground">Backspace</kbd> to
                  unbind; shortcuts pause automatically inside text inputs.
                </>
              ) : (
                <>
                  提示：录制时按 <kbd className="font-mono font-semibold text-foreground">Esc</kbd>{' '}
                  取消，按{' '}
                  <kbd className="font-mono font-semibold text-foreground">Backspace</kbd>{' '}
                  解绑；在输入框或弹窗内自动静默。
                </>
              )}
            </span>
            <span className="shrink-0 font-mono">
              {bindings['toggle-shortcut-help']
                ? locale === 'en'
                  ? `Press ${toggleHelpKeyLabel} or Esc to close`
                  : `按 ${toggleHelpKeyLabel} 或 Esc 关闭`
                : locale === 'en'
                  ? 'Press Esc to close'
                  : '按 Esc 关闭'}
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
