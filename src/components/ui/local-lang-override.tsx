import type { LanguageMode } from '@schema/index';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type LocalLangOverrideMode = 'en' | 'zh' | 'split';

export interface LocalLangOverrideControlProps {
  /** Currently overridden language (null = following global languageMode). */
  localLang: LanguageMode | null;
  /** Effective language currently displayed (resolved from localLang ?? global). */
  effectiveLang: LanguageMode;
  onChange: (next: LanguageMode | null) => void;
  splitLabelZh?: string;
  splitLabelEn?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Shared nullable 3-way per-card/per-section language override strip (EN / ZH / Split).
 * Clicking the already-active override clears it back to `null` (following the global topbar mode).
 * Shared by KnowledgeCard and ModuleView SectionBridgeBlock for 100% parity.
 */
export function LocalLangOverrideControl({
  localLang,
  effectiveLang,
  onChange,
  splitLabelZh = '对照',
  splitLabelEn = 'Split',
  ariaLabel,
  className,
}: LocalLangOverrideControlProps) {
  const { locale, t } = useI18n();

  return (
    <div
      role="group"
      aria-label={
        ariaLabel ?? (locale === 'en' ? 'Card content language' : '单卡正文语言切换')
      }
      className={cn(
        'no-print inline-flex shrink-0 items-center rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]',
        className,
      )}
    >
      {(['en', 'zh', 'split'] as const).map((m) => {
        const active = effectiveLang === m;
        return (
          <button
            key={m}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(localLang === m ? null : m)}
            title={
              m === 'en'
                ? t('topbar.langEn')
                : m === 'zh'
                  ? t('topbar.langZh')
                  : t('topbar.langSplit')
            }
            className={cn(
              'rounded px-1.5 py-0.5 transition-colors cursor-pointer whitespace-nowrap',
              active
                ? 'bg-surface font-medium text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {m === 'en'
              ? 'EN'
              : m === 'zh'
                ? locale === 'en'
                  ? 'ZH'
                  : '中'
                : locale === 'en'
                  ? splitLabelEn
                  : splitLabelZh}
          </button>
        );
      })}
    </div>
  );
}
