import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  Info,
  TrendingUp,
} from 'lucide-react';
import type { ChartInsightAction, ChartInsightResult, InsightSeverity } from '@/lib/chart-insight-router';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const SEVERITY_STYLE: Record<
  InsightSeverity,
  {
    borderColor: string;
    bgTint: string;
    badgeBg: string;
    inkColor: string;
    Icon: typeof Info;
  }
> = {
  critical: {
    borderColor: 'var(--sk-chart-core, var(--sem-core))',
    bgTint: 'color-mix(in srgb, var(--sk-chart-core, var(--sem-core)) 5%, var(--surface-subtle))',
    badgeBg: 'var(--sk-chart-core-soft, var(--sem-core-soft))',
    inkColor: 'var(--sk-chart-core-ink, var(--sem-core))',
    Icon: AlertOctagon,
  },
  warning: {
    borderColor: 'var(--sk-chart-warn, var(--sem-warn))',
    bgTint: 'color-mix(in srgb, var(--sk-chart-warn, var(--sem-warn)) 6%, var(--surface-subtle))',
    badgeBg: 'var(--sk-chart-warn-soft, var(--sem-warn-soft))',
    inkColor: 'var(--sk-chart-warn-ink, var(--sem-warn))',
    Icon: AlertTriangle,
  },
  opportunity: {
    borderColor: 'var(--sk-chart-primary, var(--primary))',
    bgTint: 'color-mix(in srgb, var(--sk-chart-primary, var(--primary)) 5%, var(--surface-subtle))',
    badgeBg: 'var(--sk-chart-primary-soft, var(--primary-soft))',
    inkColor: 'var(--sk-chart-primary, var(--primary))',
    Icon: TrendingUp,
  },
  healthy: {
    borderColor: 'var(--sk-chart-ok, var(--sem-ok))',
    bgTint: 'color-mix(in srgb, var(--sk-chart-ok, var(--sem-ok)) 5%, var(--surface-subtle))',
    badgeBg: 'var(--sk-chart-ok-soft, var(--sem-ok-soft))',
    inkColor: 'var(--sk-chart-ok-ink, var(--sem-ok))',
    Icon: CheckCircle2,
  },
  info: {
    borderColor: 'var(--border-strong)',
    bgTint: 'var(--surface-subtle)',
    badgeBg: 'var(--surface)',
    inkColor: 'var(--muted-foreground)',
    Icon: Info,
  },
};

export interface ChartInsightBannerProps {
  insight: ChartInsightResult;
  onAction?: (action: ChartInsightAction) => void;
  className?: string;
  compact?: boolean;
}

/**
 * Lightweight C1 hairline + 3px semantic left-bar pedagogical insight banner.
 * Designed for 3-second scannability: Tag + Headline -> Evidence Diagnosis -> Next Action Tip.
 * 100% 1.75px linear Lucide icons; zero nested card borders or emoji icons.
 */
export function ChartInsightBanner({
  insight,
  onAction,
  className,
  compact = false,
}: ChartInsightBannerProps) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const style = SEVERITY_STYLE[insight.severity];
  const Icon = style.Icon;

  const tag = isEn ? insight.tagEn : insight.tagZh;
  const headline = isEn ? insight.headlineEn : insight.headlineZh;
  const diagnosis = isEn ? insight.diagnosisEn : insight.diagnosisZh;
  const actionTip = isEn ? insight.actionTipEn : insight.actionTipZh;
  const cta = insight.cta;

  return (
    <aside
      data-testid={`chart-insight-${insight.chartId}`}
      data-insight-tier={insight.tierId}
      aria-label={isEn ? `Chart insight: ${tag}` : `图表专项解读：${tag}`}
      className={cn(
        'rounded-r-lg border-y border-r border-border/65 border-l-[3px] transition-colors',
        compact ? 'px-3 py-2 space-y-1' : 'px-3.5 py-2.5 space-y-1.5',
        className,
      )}
      style={{
        borderLeftColor: style.borderColor,
        backgroundColor: style.bgTint,
      }}
    >
      {/* Row 1: Semantic icon + qualitative badge + 1-line headline + optional 1-click CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-semibold leading-none shrink-0"
            style={{
              backgroundColor: style.badgeBg,
              color: style.inkColor,
            }}
          >
            <Icon className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{tag}</span>
          </span>
          <span className="text-xs font-semibold text-foreground leading-snug">{headline}</span>
        </div>

        {cta && onAction && (
          <button
            type="button"
            data-testid={`chart-insight-cta-${insight.chartId}`}
            onClick={() => onAction(cta)}
            className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-surface px-2 py-0.5 text-[11px] font-medium text-primary hover:border-primary/50 hover:bg-primary-soft/40 transition-colors cursor-pointer shrink-0"
          >
            <span>{isEn ? cta.labelEn : cta.labelZh}</span>
            <ArrowRight className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Row 2: Concrete evidence-backed diagnosis */}
      <p className="text-[11.5px] leading-relaxed text-foreground/85">{diagnosis}</p>

      {/* Row 3: Actionable study-psychology micro-tip */}
      <div className="flex items-start gap-1.5 pt-0.5 text-[11px] leading-relaxed text-muted-foreground">
        <Compass
          className="mt-0.5 h-3.5 w-3.5 shrink-0"
          strokeWidth={1.75}
          style={{ color: style.inkColor }}
          aria-hidden="true"
        />
        <span>
          <strong className="font-medium text-foreground/90">
            {isEn ? 'Next step: ' : '下一步建议：'}
          </strong>
          {actionTip}
        </span>
      </div>
    </aside>
  );
}
