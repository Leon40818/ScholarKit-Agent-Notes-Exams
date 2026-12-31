import { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, RotateCcw, ShieldCheck, Trash2, Unlock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { SecretSlotIntent, SecretSlotSummary } from '@/engine/ai-config';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface WriteOnlySecretInputProps {
  /** Sanitized slot summary derived from `ai-config.ts` (never carries real persisted plaintext). */
  summary: SecretSlotSummary;
  /** Explicit pending user intent (`keep` | `replace` | `clear`). */
  intent: SecretSlotIntent;
  onIntentChange: (next: SecretSlotIntent) => void;
  /** Called when vault is locked and user clicks the Unlock CTA. */
  onRequestUnlock?: () => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  compact?: boolean;
  testId?: string;
  className?: string;
}

/**
 * 4-state Write-Only Secret Input (`empty` | `editing` | `persisted_locked` | `vault_locked`).
 *
 * Security invariants (C7):
 * - Persisted plaintext secrets NEVER enter DOM `<input value>` or React state.
 * - Eye/reveal toggle is ONLY mounted in unsaved `editing` state; permanently removed once persisted.
 * - In `vault_locked` state, slot is hard read-only with an explicit Unlock CTA.
 * - Automatically trims pasted whitespace, disables password manager autofill, and warns on suspiciously short keys.
 */
export function WriteOnlySecretInput({
  summary,
  intent,
  onIntentChange,
  onRequestUnlock,
  placeholder,
  ariaLabel,
  disabled = false,
  compact = false,
  testId,
  className,
}: WriteOnlySecretInputProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [showUnsavedPlain, setShowUnsavedPlain] = useState(false);

  // 1. Hard Read-Only Gate when Vault is Locked
  if (summary.status === 'vault_locked') {
    return (
      <div
        data-testid={testId}
        data-secret-state="vault_locked"
        className={cn(
          'flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sem-warn/40 bg-sem-warn-soft/35',
          compact ? 'px-3 py-1.5' : 'min-h-10 px-3.5 py-2',
          className,
        )}
      >
        <div className="flex min-w-0 items-center gap-2 text-xs text-foreground">
          <Lock className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
          <span className="font-mono text-muted-foreground">••••••••</span>
          <span className="text-[11px] text-muted-foreground">
            {isEn ? 'Locked by passphrase' : '访问密码保护中（已锁定）'}
          </span>
        </div>
        {onRequestUnlock && (
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-testid={testId ? `${testId}-unlock-btn` : undefined}
            onClick={onRequestUnlock}
          >
            <Unlock className="h-3 w-3" strokeWidth={1.75} />
            {isEn ? 'Unlock' : '输入访问密码解锁'}
          </Button>
        )}
      </div>
    );
  }

  // 2. Persisted Write-Only State (ZERO plaintext in DOM, ZERO reveal button)
  if (summary.status === 'persisted_locked' && intent.action === 'keep') {
    return (
      <div
        data-testid={testId}
        data-secret-state="persisted_locked"
        className={cn(
          'flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle/50',
          compact ? 'px-3 py-1.5' : 'min-h-10 px-3.5 py-2',
          className,
        )}
      >
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-sem-ok" strokeWidth={1.75} />
          <code className="font-mono text-xs text-foreground">{summary.maskedPreview}</code>
          <span className="text-[11px] text-muted-foreground">
            {isEn ? 'Saved (hidden)' : '已保存（保护中）'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={disabled}
            data-testid={testId ? `${testId}-replace-btn` : undefined}
            onClick={() => {
              setShowUnsavedPlain(false);
              onIntentChange({ action: 'replace', value: '' });
            }}
          >
            <KeyRound className="h-3 w-3" strokeWidth={1.75} />
            {isEn ? 'Enter new key' : '重新输入新 Key'}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={disabled}
            data-testid={testId ? `${testId}-clear-btn` : undefined}
            aria-label={isEn ? 'Remove saved key' : '清除已保存的 Key'}
            onClick={() => onIntentChange({ action: 'clear' })}
            className="text-muted-foreground hover:text-sem-core"
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          </Button>
        </div>
      </div>
    );
  }

  // 3. Pending Clear Confirmation State (before user clicks Save)
  if (summary.status === 'persisted_locked' && intent.action === 'clear') {
    return (
      <div
        data-testid={testId}
        data-secret-state="clearing"
        className={cn(
          'flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sem-core/35 bg-sem-core-soft/35',
          compact ? 'px-3 py-1.5' : 'min-h-10 px-3.5 py-2',
          className,
        )}
      >
        <span className="text-xs text-sem-core">
          {isEn ? 'Will remove saved key upon save' : '保存后将清空此密钥'}
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={disabled}
            onClick={() => onIntentChange({ action: 'keep' })}
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
            {isEn ? 'Keep original' : '恢复原密钥'}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={disabled}
            onClick={() => onIntentChange({ action: 'replace', value: '' })}
          >
            {isEn ? 'Enter new' : '改填新 Key'}
          </Button>
        </div>
      </div>
    );
  }

  // 4. Empty or Unsaved Editing State (reveal allowed strictly before saving)
  const draftValue = intent.action === 'replace' ? intent.value : '';
  const isEditing = intent.action === 'replace' && draftValue.length > 0;
  const trimmedLen = draftValue.trim().length;

  return (
    <div
      data-testid={testId}
      data-secret-state={isEditing ? 'editing' : 'empty'}
      className={cn('space-y-1', className)}
    >
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <input
            type={showUnsavedPlain ? 'text' : 'password'}
            value={draftValue}
            disabled={disabled}
            aria-label={ariaLabel}
            autoComplete="new-password"
            spellCheck={false}
            data-1p-ignore="true"
            data-lpignore="true"
            data-bwignore="true"
            placeholder={
              placeholder ??
              (isEn ? 'Paste API key (auto-trimmed, locked after save)' : '粘贴 API Key（自动去首尾空格，保存后不可查看明文）')
            }
            onChange={(e) => {
              const raw = e.target.value;
              onIntentChange({ action: 'replace', value: raw });
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData?.getData('text');
              if (typeof pasted === 'string') {
                e.preventDefault();
                onIntentChange({ action: 'replace', value: pasted.trim() });
              }
            }}
            onBlur={() => {
              if (intent.action === 'replace' && intent.value !== intent.value.trim()) {
                onIntentChange({ action: 'replace', value: intent.value.trim() });
              }
            }}
            className={cn(
              'w-full rounded-lg border border-border bg-surface font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted-foreground/80 focus:border-primary focus:outline-none',
              compact ? 'h-8 pl-3 pr-9' : 'h-10 pl-3.5 pr-10',
            )}
          />
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled || !draftValue}
            onClick={() => setShowUnsavedPlain((v) => !v)}
            aria-label={showUnsavedPlain ? (isEn ? 'Hide key' : '隐藏明文') : (isEn ? 'Show unsaved key' : '核对未保存明文')}
            title={showUnsavedPlain ? (isEn ? 'Hide' : '隐藏') : (isEn ? 'Check before saving' : '保存前可核对明文')}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-35 cursor-pointer"
          >
            {showUnsavedPlain ? (
              <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
          </button>
        </div>

        {summary.status === 'persisted_locked' && (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={disabled}
            onClick={() => {
              setShowUnsavedPlain(false);
              onIntentChange({ action: 'keep' });
            }}
          >
            {isEn ? 'Cancel' : '取消'}
          </Button>
        )}
      </div>

      {trimmedLen > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[11px] text-muted-foreground">
          <span className="tabular-nums">
            {isEn
              ? `Unsaved · ${trimmedLen} chars (locked after saving)`
              : `未保存 · ${trimmedLen} 字符（保存后将转为写后保护，无法再查看明文）`}
          </span>
          {trimmedLen < 12 && (
            <span className="text-sem-warn">
              {isEn ? 'Looks unusually short — double-check paste' : '长度偏短，请确认是否完整粘贴'}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
