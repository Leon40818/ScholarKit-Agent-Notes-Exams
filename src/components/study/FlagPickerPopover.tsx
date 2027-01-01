import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import type * as React from 'react';
import { Check, Flag, FlagOff, Palette } from 'lucide-react';
import { useColorLegends } from '@/engine/study-context';
import {
  formatStudyColorTooltip,
  getStudyColorImmutablePrefix,
  hasAnyStudyColorLegend,
} from '@/lib/annotation-colors';
import {
  FLAG_COLORS,
  FLAG_COLOR_TO_KEY_CODE,
  FLAG_META,
  formatFlagFeedbackText,
  type FlagColor,
} from '@/lib/flags';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { MODAL_DIALOG_SELECTOR, useStackedAnchoredPopover } from '@/lib/popover-stack';
import { matchesShortcutEvent } from '@/lib/shortcuts';
import { useToast } from '@/engine/toast-context';
import { cn } from '@/lib/utils';

// ─────────────────────────────────────────────────────────────────────────────
// Colored Micro-Toast Bus & Singleton Host (Shared by Module, Card & Flashcards)
// ─────────────────────────────────────────────────────────────────────────────

export interface FlagMicroToastPayload {
  color: FlagColor | null;
  message: string;
  nonce: number;
}

type FlagMicroToastListener = (payload: FlagMicroToastPayload | null) => void;

const flagToastListeners = new Set<FlagMicroToastListener>();
let flagToastNonce = 0;

/**
 * Emits a colored dot micro-toast for 6–0 / F / picker flag actions.
 * When `FlagMicroToastHost` is mounted, clears any overlapping plain toast and renders
 * the colored micro-toast; otherwise gracefully falls back to `showToast`.
 */
export function notifyFlagFeedback(
  prevColor: FlagColor | null,
  nextColor: FlagColor | null,
  options: {
    locale: UiLocale;
    showToast?: (msg: string) => void;
    clearToast?: () => void;
  },
): string {
  const message = formatFlagFeedbackText(prevColor, nextColor, options.locale);
  if (flagToastListeners.size > 0) {
    options.clearToast?.();
    const payload: FlagMicroToastPayload = {
      color: nextColor,
      message,
      nonce: ++flagToastNonce,
    };
    for (const listener of flagToastListeners) {
      listener(payload);
    }
  } else {
    options.showToast?.(nextColor ? `● ${message}` : message);
  }
  return message;
}

const FLAG_MICRO_TOAST_DURATION_MS = 2400;
let activeFlagToastHostId: string | null = null;

/**
 * Singleton colored micro-toast viewport rendered in `document.body`.
 * Safe to mount in `ShortcutHelpDialog` (always mounted globally) and/or `FlashcardSession`;
 * guarantees at most one host renders at a time and yields automatically to new plain toasts.
 */
export function FlagMicroToastHost() {
  const hostId = useId();
  const { toastMessage } = useToast();
  const [active, setActive] = useState<FlagMicroToastPayload | null>(null);

  useEffect(() => {
    if (activeFlagToastHostId === null) {
      activeFlagToastHostId = hostId;
    }
    if (activeFlagToastHostId !== hostId) return;

    let timer: number | null = null;
    const listener: FlagMicroToastListener = (payload) => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      setActive(payload);
      if (payload) {
        timer = window.setTimeout(() => {
          timer = null;
          setActive(null);
        }, FLAG_MICRO_TOAST_DURATION_MS);
      }
    };

    flagToastListeners.add(listener);
    return () => {
      flagToastListeners.delete(listener);
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      if (activeFlagToastHostId === hostId) {
        activeFlagToastHostId = null;
      }
    };
  }, [hostId]);

  // Dismiss micro-toast immediately if another action displays a regular toast (zero visual overlap)
  useEffect(() => {
    if (toastMessage) {
      setActive(null);
    }
  }, [toastMessage]);

  if (!active || typeof document === 'undefined') {
    return null;
  }

  const meta = active.color ? FLAG_META[active.color] : null;

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      data-testid="flag-micro-toast"
      data-flag-color={active.color ?? 'none'}
      className="no-print pointer-events-none fixed bottom-5 left-1/2 z-50 inline-flex -translate-x-1/2 items-center gap-2 rounded-lg border border-border-strong bg-foreground px-3.5 py-2 text-xs font-medium text-background shadow-lg dark:border-primary/40 dark:bg-surface-subtle dark:text-foreground"
    >
      {meta ? (
        <span
          aria-hidden="true"
          data-testid="flag-micro-toast-dot"
          className={cn('h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-background/30', meta.dotClass)}
        />
      ) : (
        <FlagOff className="h-3.5 w-3.5 shrink-0 opacity-80" strokeWidth={1.75} />
      )}
      <span>{active.message}</span>
    </div>,
    document.body,
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Pure 5-Color Flag Picker Popover (6–0 Physical Keys + Backspace/Delete Clear)
// ─────────────────────────────────────────────────────────────────────────────

export interface FlagPickerPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  currentColor: FlagColor | null;
  onSelect: (color: FlagColor | null) => void;
  /** Emit colored micro-toast automatically on select (default true). */
  emitMicroToast?: boolean;
}

/**
 * Pure 5-Color Flag Picker Popover (Red / Yellow / Green / Blue / Purple + Clear).
 * Layer-1 capture popover (`data-sk-popover="true" data-sk-modal-keys="true"`):
 * responds to physical `Digit6–Digit0` for colors and `Backspace`/`Delete` to clear,
 * integrated with global LIFO Escape stack & nested PopoverOwnerContext.
 */
export function FlagPickerPopover({
  open,
  onOpenChange,
  anchorRef,
  currentColor,
  onSelect,
  emitMicroToast = true,
}: FlagPickerPopoverProps) {
  const layerId = useId();
  const { locale, t } = useI18n();
  const { colorLegends, getColorLegendNote, openColorLegendEditor } = useColorLegends();
  const { showToast, clearToast } = useToast();
  const isEn = locale === 'en';
  const hasAnyLegend = hasAnyStudyColorLegend(colorLegends);

  const { popoverRef, position } = useStackedAnchoredPopover({
    open,
    onOpenChange,
    layerId: `flag-picker-${layerId}`,
    anchorRef,
    preferredWidth: 256,
    minWidth: 212,
    estimatedHeight: hasAnyLegend ? 256 : 284,
    maxHeightCap: 348,
    align: 'end',
    margin: 8,
  });

  const commitSelection = (nextColor: FlagColor | null) => {
    onSelect(nextColor);
    if (emitMicroToast) {
      notifyFlagFeedback(currentColor, nextColor, { locale, showToast, clearToast });
    }
    onOpenChange(false);
  };

  // Focus container softly on open so keyboard focus sits inside the popover
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      popoverRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, popoverRef]);

  // Layer-1 capture-phase shortcuts while open: Digit6–Digit0 select color, Backspace/Delete clears
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (document.querySelector('[data-sk-shortcut-recording="true"]')) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector(MODAL_DIALOG_SELECTOR)) return;

      for (const color of FLAG_COLORS) {
        if (matchesShortcutEvent(e, FLAG_COLOR_TO_KEY_CODE[color])) {
          e.preventDefault();
          e.stopPropagation();
          commitSelection(color);
          return;
        }
      }

      if (matchesShortcutEvent(e, 'Backspace') || matchesShortcutEvent(e, 'Delete')) {
        e.preventDefault();
        e.stopPropagation();
        commitSelection(null);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      ref={popoverRef}
      data-sk-popover="true"
      data-sk-modal-keys="true"
      role="menu"
      aria-label={isEn ? 'Choose flag color' : '选择旗标颜色'}
      tabIndex={-1}
      data-testid="flag-picker-popover"
      style={{
        left: position.left,
        top: position.top,
        bottom: position.bottom,
        width: position.width,
      }}
      className="no-print fixed z-[var(--z-nested-popover)] rounded-xl border border-border-strong bg-surface p-2 text-left text-foreground shadow-xl focus:outline-none dark:shadow-[0_12px_28px_rgba(18,22,30,0.45)] dark:ring-1 dark:ring-[#ECEFF4]/8"
    >
      <div className="mb-1.5 flex items-center justify-between gap-1.5 px-1.5">
        <span className="text-[11px] font-semibold text-foreground">
          {isEn ? 'Flag Color' : '旗帜色标'}
        </span>
        <div className="flex items-center gap-1.5">
          <span
            data-testid="flag-picker-shortcut-hint"
            className="font-mono text-[10px] text-muted-foreground"
          >
            {t('flags.pickerShortcutHint')}
          </span>
          {hasAnyLegend && (
            <button
              type="button"
              data-testid="flag-picker-legend-btn"
              onClick={() => {
                onOpenChange(false);
                openColorLegendEditor('flag');
              }}
              title={isEn ? 'Color Legend Notes' : '配色说明'}
              aria-label={isEn ? 'Color Legend Notes' : '配色说明'}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-primary transition-colors cursor-pointer"
            >
              <Palette className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>

      <div className="space-y-0.5">
        {FLAG_COLORS.map((color) => {
          const meta = FLAG_META[color];
          const active = currentColor === color;
          const prefixLabel = getStudyColorImmutablePrefix('flag', color, locale);
          const customNote = getColorLegendNote('flag', color);
          const rowTooltip = formatStudyColorTooltip(
            'flag',
            color,
            colorLegends,
            locale,
            isEn ? `Key ${meta.keyDigit}` : `快捷键 ${meta.keyDigit}`,
          );
          return (
            <button
              key={color}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              title={rowTooltip}
              data-testid={`flag-option-${color}`}
              onClick={() => commitSelection(color)}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors cursor-pointer',
                active
                  ? 'bg-surface-subtle font-semibold text-foreground ring-1 ring-border-strong'
                  : 'text-foreground/90 hover:bg-surface-subtle/80',
              )}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn('h-2.5 w-2.5 shrink-0 rounded-full', meta.dotClass)}
                />
                <Flag className={cn('h-3.5 w-3.5 shrink-0 fill-current', meta.textClass)} />
                <span className="shrink-0">{prefixLabel}</span>
                {customNote && (
                  <span
                    data-testid={`flag-option-note-${color}`}
                    className="min-w-0 truncate text-[11px] font-normal text-muted-foreground"
                  >
                    {customNote}
                  </span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {active && <Check className="h-3.5 w-3.5 text-primary" />}
                <kbd className="inline-flex h-4 min-w-[1rem] items-center justify-center rounded border border-border bg-background px-1 font-mono text-[10px] text-muted-foreground">
                  {meta.keyDigit}
                </kbd>
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-1.5 border-t border-border/80 pt-1.5 space-y-1">
        <button
          type="button"
          role="menuitem"
          data-testid="flag-option-clear"
          disabled={currentColor === null}
          onClick={() => commitSelection(null)}
          className={cn(
            'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors',
            currentColor === null
              ? 'cursor-not-allowed text-muted-foreground/55'
              : 'cursor-pointer text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
          )}
        >
          <span className="flex items-center gap-2">
            <FlagOff className="h-3.5 w-3.5 shrink-0" />
            <span>{isEn ? 'Clear Flag' : '清除旗帜'}</span>
          </span>
          <kbd className="inline-flex h-4 min-w-[1.25rem] items-center justify-center rounded border border-border bg-background px-1 font-mono text-[10px] text-muted-foreground">
            ⌫
          </kbd>
        </button>

        {!hasAnyLegend && (
          <button
            type="button"
            data-testid="flag-picker-legend-onboarding"
            onClick={() => {
              onOpenChange(false);
              openColorLegendEditor('flag');
            }}
            className="flex w-full items-center gap-1.5 rounded-lg bg-surface-subtle/65 px-2 py-1 text-left text-[10.5px] leading-snug text-muted-foreground hover:bg-primary-soft/50 hover:text-primary transition-colors cursor-pointer"
          >
            <Palette className="h-3 w-3 shrink-0 text-primary" strokeWidth={1.75} />
            <span className="truncate">
              {isEn
                ? 'Set personal rules for colors (e.g. Red = Key)'
                : '想给颜色定规则？点此备注（如：红=必考）'}
            </span>
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
