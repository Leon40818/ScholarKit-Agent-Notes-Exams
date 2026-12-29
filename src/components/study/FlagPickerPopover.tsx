import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import type * as React from 'react';
import { Check, Flag, FlagOff } from 'lucide-react';
import { FLAG_COLORS, FLAG_META, type FlagColor } from '@/lib/flags';
import { useI18n } from '@/lib/i18n';
import { useAnchoredPopover } from '@/hooks/useAnchoredPopover';
import { cn } from '@/lib/utils';

export interface FlagPickerPopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchorRef: React.RefObject<HTMLElement | null>;
  currentColor: FlagColor | null;
  onSelect: (color: FlagColor | null) => void;
}

const DIGIT_TO_FLAG: Record<string, FlagColor> = {
  '1': 'red',
  '2': 'yellow',
  '3': 'green',
  '4': 'blue',
  '5': 'purple',
};

const MODAL_DIALOG_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]';

/**
 * Pure 5-Color Flag Picker Popover (Red / Yellow / Green / Blue / Purple + Clear).
 * Strictly color-only identity with non-color cues (flag icon + Chinese color label + key digit 1–5 / 0).
 */
export function FlagPickerPopover({
  open,
  onOpenChange,
  anchorRef,
  currentColor,
  onSelect,
}: FlagPickerPopoverProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const FLAG_EN_LABELS: Record<FlagColor, string> = {
    red: 'Red Flag',
    yellow: 'Yellow Flag',
    green: 'Green Flag',
    blue: 'Blue Flag',
    purple: 'Purple Flag',
  };
  const { popoverRef, popoverProps } = useAnchoredPopover({
    open,
    onOpenChange,
    anchorRef,
    preferredWidth: 204,
    minWidth: 188,
    estimatedHeight: 244,
    listChromeHeight: 40,
    align: 'end',
  });

  // Focus container softly on open so keyboard focus sits inside the popover
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      popoverRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, popoverRef]);

  // Capture-phase bare-key shortcuts while open: 1–5 select color, 0/Backspace clears
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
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

      const mapped = DIGIT_TO_FLAG[e.key];
      if (mapped) {
        e.preventDefault();
        e.stopPropagation();
        onSelect(mapped);
        onOpenChange(false);
        return;
      }

      if (e.key === '0' || e.key === 'Backspace') {
        e.preventDefault();
        e.stopPropagation();
        onSelect(null);
        onOpenChange(false);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onOpenChange, onSelect]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      ref={popoverRef}
      {...popoverProps}
      role="menu"
      aria-label={isEn ? 'Choose flag color' : '选择旗标颜色'}
      tabIndex={-1}
      data-testid="flag-picker-popover"
      className="no-print fixed z-[45] rounded-xl border border-border-strong bg-surface p-2 text-left text-foreground shadow-xl focus:outline-none dark:shadow-[0_12px_28px_rgba(18,22,30,0.45)] dark:ring-1 dark:ring-[#ECEFF4]/8"
    >
      <div className="mb-1.5 flex items-center justify-between px-1.5">
        <span className="text-[11px] font-semibold text-foreground">
          {isEn ? 'Flag Color' : '旗帜色标'}
        </span>
        <span className="font-mono text-[10px] text-muted-foreground">1–5 / 0</span>
      </div>

      <div className="space-y-0.5">
        {FLAG_COLORS.map((color) => {
          const meta = FLAG_META[color];
          const active = currentColor === color;
          return (
            <button
              key={color}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              data-testid={`flag-option-${color}`}
              onClick={() => {
                onSelect(color);
                onOpenChange(false);
              }}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors cursor-pointer',
                active
                  ? 'bg-surface-subtle font-semibold text-foreground ring-1 ring-border-strong'
                  : 'text-foreground/90 hover:bg-surface-subtle/80',
              )}
            >
              <span className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn('h-2.5 w-2.5 shrink-0 rounded-full', meta.dotClass)}
                />
                <Flag className={cn('h-3.5 w-3.5 shrink-0 fill-current', meta.textClass)} />
                <span>{isEn ? FLAG_EN_LABELS[color] : meta.label}</span>
              </span>
              <span className="flex items-center gap-1.5">
                {active && <Check className="h-3.5 w-3.5 text-primary" />}
                <kbd className="inline-flex h-4 min-w-[1rem] items-center justify-center rounded border border-border bg-background px-1 font-mono text-[10px] text-muted-foreground">
                  {meta.keyDigit}
                </kbd>
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-1.5 border-t border-border/80 pt-1.5">
        <button
          type="button"
          role="menuitem"
          data-testid="flag-option-clear"
          disabled={currentColor === null}
          onClick={() => {
            onSelect(null);
            onOpenChange(false);
          }}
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
          <kbd className="inline-flex h-4 min-w-[1rem] items-center justify-center rounded border border-border bg-background px-1 font-mono text-[10px] text-muted-foreground">
            0
          </kbd>
        </button>
      </div>
    </div>,
    document.body,
  );
}
