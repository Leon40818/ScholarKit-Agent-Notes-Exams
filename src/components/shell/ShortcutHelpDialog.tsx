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
} from '@/lib/shortcuts';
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

export function ShortcutHelpDialog() {
  const { shortcutHelpOpen, setShortcutHelpOpen, showToast } = useStudy();
  const { bindings, setBinding, resetBinding, resetAll, customizedCount } = useShortcutBindings();

  const [searchQuery, setSearchQuery] = useState('');
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);
  const [pendingConflict, setPendingConflict] = useState<PendingConflictState | null>(null);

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
        showToast(`已解除「${def.label}」快捷键绑定`);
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
        showToast(`已更新「${def.label}」快捷键为 ${formatShortcutCombo(combo)}`);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [shortcutHelpOpen, recordingId, bindings, setBinding, showToast]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return SHORTCUT_GROUP_META.map((groupMeta) => {
      const items = SHORTCUT_DEFINITIONS.filter((def) => {
        if (def.group !== groupMeta.id) return false;
        if (!q) return true;
        const currentFormatted = formatShortcutCombo(bindings[def.id] ?? '').toLowerCase();
        const defaultFormatted = formatShortcutCombo(def.defaultCombo).toLowerCase();
        const scopeLabel = SHORTCUT_SCOPE_LABELS[def.scope].toLowerCase();
        return (
          def.label.toLowerCase().includes(q) ||
          def.description.toLowerCase().includes(q) ||
          scopeLabel.includes(q) ||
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
  }, [searchQuery, bindings]);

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
    showToast(`已还原「${item.label}」为默认快捷键 ${formatShortcutCombo(item.defaultCombo)}`);
  };

  const handleUnbindSingle = (item: ShortcutDefinition) => {
    setRecordingId(null);
    if (pendingConflict?.actionId === item.id) {
      setPendingConflict(null);
    }
    setBinding(item.id, '');
    showToast(`已解除「${item.label}」快捷键绑定`);
  };

  const handleResetAll = () => {
    setRecordingId(null);
    setPendingConflict(null);
    resetAll();
    showToast('已将全部快捷键还原为默认设置');
  };

  const handleConfirmConflictReplace = () => {
    if (!pendingConflict) return;
    const def = SHORTCUT_DEFINITION_MAP[pendingConflict.actionId];
    const res = setBinding(pendingConflict.actionId, pendingConflict.combo, {
      resolveConflictsByUnbinding: true,
    });
    if (res.applied) {
      const unboundNames = res.unboundIds
        .map((id) => SHORTCUT_DEFINITION_MAP[id]?.label ?? id)
        .join('、');
      showToast(
        unboundNames
          ? `已将「${def.label}」设为 ${formatShortcutCombo(pendingConflict.combo)}，并解绑「${unboundNames}」`
          : `已更新「${def.label}」快捷键为 ${formatShortcutCombo(pendingConflict.combo)}`,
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
            快捷键设置与速查
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            点击任意按键即可实时录制自定义快捷键，自动执行作用域冲突检测并保存在本地浏览器。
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
              placeholder="搜索功能名称、说明或按键..."
              aria-label="搜索快捷键"
              className="h-8 w-full rounded-lg border border-border bg-surface-subtle/60 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="清空搜索词"
                className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {customizedCount > 0 && (
              <Badge variant="primary" className="text-[11px] tabular-nums">
                已自定义 {customizedCount} 项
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
              全部还原默认
            </Button>
          </div>
        </div>

        {/* Scrollable Groups */}
        <div className="flex-1 overflow-y-auto sk-scroll-pane px-5 py-4 space-y-5 sk-safe-bottom">
          {filteredGroups.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface-subtle/30 px-4 py-8 text-center text-xs text-muted-foreground">
              未找到与「{searchQuery}」匹配的快捷键功能。
            </div>
          ) : (
            filteredGroups.map((group) => (
              <section key={group.id} className="space-y-2">
                <h3 className="text-xs font-semibold tracking-wide text-primary">
                  {group.title}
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
                    const formattedCombo = formatShortcutCombo(currentCombo);

                    return (
                      <div key={item.id} className="group/row px-3.5 py-2.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-medium text-foreground">
                                {item.label}
                              </span>
                              <Badge variant="neutral" className="text-[10px] py-0">
                                {SHORTCUT_SCOPE_LABELS[item.scope]}
                              </Badge>
                              {customized && (
                                <Badge variant="primary" className="text-[10px] py-0">
                                  已修改
                                </Badge>
                              )}
                            </div>
                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                              {item.description}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {!item.customizable ? (
                              <>
                                <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                  <Lock className="h-2.5 w-2.5" strokeWidth={1.75} />
                                  系统固定
                                </span>
                                <kbd className="inline-flex min-h-[1.75rem] min-w-[2.25rem] items-center justify-center rounded-md border border-border-strong/70 bg-surface-subtle px-2 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
                                  {formattedCombo}
                                </kbd>
                              </>
                            ) : (
                              <>
                                {isRecording && (
                                  <span className="hidden sm:inline text-[10.5px] text-muted-foreground">
                                    Esc 取消 · Backspace 解绑
                                  </span>
                                )}
                                <button
                                  type="button"
                                  data-testid={`shortcut-bind-${item.id}`}
                                  data-sk-shortcut-recording={isRecording ? 'true' : undefined}
                                  onClick={() => handleStartRecording(item.id)}
                                  title={
                                    isRecording
                                      ? '请按下新快捷键（Esc 取消，Backspace 解绑）'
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
                                  {isRecording ? '请按下新快捷键…' : formattedCombo}
                                </button>

                                {!isRecording && currentCombo && (
                                  <button
                                    type="button"
                                    onClick={() => handleUnbindSingle(item)}
                                    title="解除当前绑定"
                                    aria-label={`解除「${item.label}」绑定`}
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
                                    title={`还原默认: ${formatShortcutCombo(item.defaultCombo)}`}
                                    aria-label={`还原「${item.label}」为默认快捷键`}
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
                                按键冲突：
                                <kbd className="mx-1 inline-flex items-center rounded border border-border-strong/70 bg-surface px-1 py-0.2 font-mono text-[10.5px] font-semibold">
                                  {formatShortcutCombo(rowConflict.combo)}
                                </kbd>
                                已被「
                                {rowConflict.conflicts
                                  .map((c) => `${c.label}（${SHORTCUT_SCOPE_LABELS[c.scope]}）`)
                                  .join('、')}
                                」占用
                                {hasLockedConflict ? '（系统固定键不可覆盖）' : ''}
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
                                  替换并解绑原功能
                                </Button>
                              )}
                              <Button
                                size="xs"
                                variant="outline"
                                data-testid="shortcut-conflict-cancel-btn"
                                onClick={() => setPendingConflict(null)}
                              >
                                取消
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
              提示：录制时按 <kbd className="font-mono font-semibold text-foreground">Esc</kbd> 取消，按{' '}
              <kbd className="font-mono font-semibold text-foreground">Backspace</kbd> 解绑；在输入框或弹窗内自动静默。
            </span>
            <span className="shrink-0 font-mono">
              {bindings['toggle-shortcut-help']
                ? `按 ${toggleHelpKeyLabel} 或 Esc 关闭`
                : '按 Esc 关闭'}
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
