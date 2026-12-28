import { Keyboard } from 'lucide-react';
import { SHORTCUT_GROUPS } from '@/lib/shortcuts';
import { useStudy } from '@/engine/study-context';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';

export function ShortcutHelpDialog() {
  const { shortcutHelpOpen, setShortcutHelpOpen } = useStudy();

  return (
    <Dialog open={shortcutHelpOpen} onOpenChange={setShortcutHelpOpen}>
      <DialogContent
        data-testid="shortcut-help-dialog"
        className="w-[min(94vw,40rem)] max-h-[86dvh] flex flex-col overflow-hidden p-0 gap-0"
      >
        <div className="border-b border-border bg-surface-subtle/50 px-5 pt-4 pb-3 pr-12">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Keyboard className="h-4 w-4 text-primary" />
            键盘快捷键速查表
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            全流程单手键盘操作；在输入框、弹窗或浮层内自动静默，避免打字误触。
          </DialogDescription>
        </div>

        <div className="flex-1 overflow-y-auto sk-scroll-pane px-5 py-4 space-y-5 sk-safe-bottom">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.id} className="space-y-2">
              <h3 className="text-xs font-semibold tracking-wide text-primary">
                {group.title}
              </h3>
              <div className="divide-y divide-border/70 rounded-xl border border-border bg-surface-subtle/30">
                {group.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-medium text-foreground">
                          {item.label}
                        </span>
                        {item.scope && (
                          <Badge variant="neutral" className="text-[10px] py-0">
                            {item.scope}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        {item.description}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      {item.keys.map((keyLabel, idx) => {
                        const isAltComboList = item.keys.length === 2 && item.id === 'open-command-palette';
                        return (
                          <span key={keyLabel} className="inline-flex items-center gap-1">
                            {idx > 0 && isAltComboList && (
                              <span className="text-[10px] text-muted-foreground">/</span>
                            )}
                            <kbd className="inline-flex min-h-[1.5rem] min-w-[1.5rem] items-center justify-center rounded-md border border-border-strong/80 bg-surface px-1.5 py-0.5 font-mono text-[11px] font-semibold text-foreground shadow-[0_1px_0_var(--border-strong)]">
                              {keyLabel}
                            </kbd>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}

          <div className="flex items-center justify-between rounded-lg border border-border/80 bg-surface-subtle/40 px-3 py-2 text-[11px] text-muted-foreground">
            <span>提示：模块视图内可先按 j / k 定位知识卡，再连按 1–5 / f / b / n / a 极速操作。</span>
            <span className="shrink-0 pl-2 font-mono">按 ? 或 Esc 关闭</span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
