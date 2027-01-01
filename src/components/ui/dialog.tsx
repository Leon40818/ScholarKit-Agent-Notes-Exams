import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export type ModalSize = 'narrow' | 'standard' | 'wide' | 'wider' | 'fullscreen';
export type ModalCentering = 'workspace' | 'viewport';

export const MODAL_SIZE_CLASSES: Record<ModalSize, string> = {
  /** 窄 (512px): confirmations, supportive exit prompts, single-purpose alerts */
  narrow: 'w-[min(calc(100vw-var(--sk-left-sidebar-offset,0px)-2rem),32rem)]',
  /** 正常 (704px): focused utilities, command palette, page info guides, standalone color legend */
  standard: 'w-[min(calc(100vw-var(--sk-left-sidebar-offset,0px)-2rem),44rem)]',
  /** 宽 (928px): ALL unified settings & configuration dialogs (Deck, Appearance, AI, Prompts, Export, Shortcuts) */
  wide: 'w-[min(calc(100vw-var(--sk-left-sidebar-offset,0px)-2rem),58rem)]',
  /** 更宽 (1184px): rich 2-column studios & split previews (Cloze Studio, Flashcard Detail Editor, Exam Share) */
  wider: 'w-[min(calc(100vw-var(--sk-left-sidebar-offset,0px)-2rem),74rem)]',
  /** 全屏灯箱 (MediaInspector only) */
  fullscreen: 'w-[96vw] max-w-[96vw] h-[92dvh]',
};

export const WORKSPACE_MODAL_OVERLAY_CLASS =
  'fixed inset-y-0 right-0 left-[var(--sk-left-sidebar-offset,0px)] z-50 flex items-center justify-center p-3 sm:p-4';

export function DialogOverlay({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      className={cn(
        'fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] transition-opacity',
        className,
      )}
      {...props}
    />
  );
}

export function DialogContent({
  className,
  children,
  hideClose = false,
  size = 'standard',
  centering = 'workspace',
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  hideClose?: boolean;
  size?: ModalSize;
  centering?: ModalCentering;
}) {
  const { t } = useI18n();
  const effectiveCentering: ModalCentering =
    size === 'fullscreen' ? 'viewport' : centering;
  const wrapperClass =
    effectiveCentering === 'viewport'
      ? size === 'fullscreen'
        ? 'fixed inset-0 z-50 flex items-center justify-center pointer-events-none'
        : 'fixed inset-y-0 right-0 left-0 z-50 flex items-center justify-center p-3 sm:p-4 pointer-events-none'
      : cn(WORKSPACE_MODAL_OVERLAY_CLASS, 'pointer-events-none');

  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <div className={wrapperClass}>
        <DialogPrimitive.Content
          data-modal-size={size}
          data-modal-centering={effectiveCentering}
          className={cn(
            'relative pointer-events-auto rounded-xl border border-border bg-surface p-5 text-foreground shadow-xl overscroll-contain focus:outline-none',
            MODAL_SIZE_CLASSES[size],
            className,
          )}
          {...props}
        >
          {children}
          {!hideClose && (
            <DialogPrimitive.Close
              aria-label={t('common.close')}
              className="absolute right-3.5 top-3.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </div>
    </DialogPrimitive.Portal>
  );
}

export function SheetContent({
  className,
  children,
  side = 'right',
  ...props
}: React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
  side?: 'right' | 'left';
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogOverlay />
      <DialogPrimitive.Content
        className={cn(
          'fixed top-0 bottom-0 z-50 flex w-[min(94vw,38rem)] flex-col border-border bg-surface text-foreground shadow-2xl overscroll-contain focus:outline-none',
          side === 'right' ? 'right-0 border-l' : 'left-0 border-r',
          className,
        )}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('text-base font-semibold tracking-tight text-foreground', className)}
    {...props}
  />
));
DialogTitle.displayName = 'DialogTitle';

export const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-sm text-muted-foreground', className)}
    {...props}
  />
));
DialogDescription.displayName = 'DialogDescription';
