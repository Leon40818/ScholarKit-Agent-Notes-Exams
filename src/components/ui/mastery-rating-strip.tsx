import type { MasteryStatus } from '@schema/index';
import { MASTERY_LEVELS } from '@/lib/mastery';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { cn } from '@/lib/utils';

function getMasteryLevelLabel(level: 1 | 2 | 3 | 4 | 5, locale: UiLocale): string {
  if (locale === 'en') {
    switch (level) {
      case 1:
        return '1/5 · Unfamiliar';
      case 2:
        return '2/5 · Weak';
      case 3:
        return '3/5 · Moderate';
      case 4:
        return '4/5 · Proficient';
      case 5:
        return '5/5 · Mastered';
    }
  }
  const found = MASTERY_LEVELS.find((item) => item.level === level);
  return found ? `${found.level}分 · ${found.label}` : `${level}分`;
}

export interface MasteryRatingStripProps {
  value: MasteryStatus;
  onSelect: (status: MasteryStatus) => void;
  ariaLabel?: string;
  showPrefixLabel?: boolean;
  prefixLabel?: string;
  prefixResponsiveClass?: string;
  'data-testid'?: string;
  className?: string;
}

/**
 * Shared 1-5 semantic mastery rating strip (click an active level again to clear back to unassessed).
 * Consumed by KnowledgeCard and ErrorNotebook for 100% cross-page parity.
 */
export function MasteryRatingStrip({
  value,
  onSelect,
  ariaLabel,
  showPrefixLabel = true,
  prefixLabel,
  prefixResponsiveClass,
  'data-testid': testId,
  className,
}: MasteryRatingStripProps) {
  const { locale, t } = useI18n();

  return (
    <div
      role="group"
      aria-label={
        ariaLabel ??
        (locale === 'en'
          ? 'Mastery rating (1 to 5, higher means stronger mastery)'
          : '熟练度评分（1至5分，越高掌握越好）')
      }
      data-testid={testId}
      className={cn(
        'inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]',
        className,
      )}
    >
      {showPrefixLabel && (
        <span
          className={cn(
            'px-1 text-[10px] font-medium text-muted-foreground whitespace-nowrap',
            prefixResponsiveClass,
          )}
        >
          {prefixLabel ?? (locale === 'en' ? t('study.masteryStatus') : '熟练度')}
        </span>
      )}
      {MASTERY_LEVELS.map((item) => {
        const active = value === item.status;
        const itemDesc = getMasteryLevelLabel(item.level, locale);
        return (
          <button
            key={item.status}
            type="button"
            data-mastery-level={String(item.level)}
            aria-pressed={active}
            onClick={() => onSelect(item.status)}
            title={
              active
                ? locale === 'en'
                  ? `${itemDesc} — click again to clear rating`
                  : `${itemDesc}，再次点击重置为未评估`
                : locale === 'en'
                  ? `${itemDesc} (click to rate, click again to clear)`
                  : `${itemDesc}（点击标记，再次点击重置）`
            }
            className={cn(
              'inline-flex h-6 min-w-[1.5rem] items-center justify-center rounded border px-1.5 font-mono text-[11px] tabular-nums transition-colors cursor-pointer',
              active
                ? item.activeButtonClass
                : 'border-transparent text-muted-foreground hover:bg-surface hover:text-foreground',
            )}
          >
            {item.level}
          </button>
        );
      })}
    </div>
  );
}
