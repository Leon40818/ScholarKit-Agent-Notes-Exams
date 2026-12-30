/**
 * Shared zero-dependency, strict-CSP pure SVG chart primitives & Soft Ink palette tokens.
 * Consumed by `OlapCharts.tsx` and `SvgCharts.tsx`.
 */

export const CHART_COLORS = {
  primary: 'var(--color-primary, #4f46e5)',
  primarySoft: 'var(--color-primary-soft, rgba(79, 70, 229, 0.14))',
  ok: 'var(--color-sem-ok, #16a34a)',
  okSoft: 'var(--color-sem-ok-soft, rgba(22, 163, 74, 0.14))',
  warn: 'var(--color-sem-warn, #d97706)',
  warnSoft: 'var(--color-sem-warn-soft, rgba(217, 119, 6, 0.15))',
  core: 'var(--color-sem-core, #dc2626)',
  coreSoft: 'var(--color-sem-core-soft, rgba(220, 38, 38, 0.14))',
  fg: 'var(--color-foreground, #18181b)',
  muted: 'var(--color-muted-foreground, #71717a)',
  border: 'var(--color-border, #e4e4e7)',
  surface: 'var(--color-surface, #ffffff)',
  surfaceSubtle: 'var(--color-surface-subtle, #f4f4f5)',
} as const;

export function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export function scorePctColor(pct: number): string {
  if (pct >= 80) return CHART_COLORS.ok;
  if (pct >= 60) return CHART_COLORS.warn;
  return CHART_COLORS.core;
}

export function scorePctSoftBg(pct: number): string {
  if (pct >= 80) return CHART_COLORS.okSoft;
  if (pct >= 60) return CHART_COLORS.warnSoft;
  return CHART_COLORS.coreSoft;
}

export function formatCompactSec(sec: number, locale: 'zh-CN' | 'en'): string {
  const s = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (locale === 'en') return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  return rem > 0 ? `${m}分${rem}秒` : `${m}分钟`;
}

export function truncateLabel(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(1, maxLen - 1))}…`;
}

export function polarToCartesian(
  cx: number,
  cy: number,
  radius: number,
  angleDeg: number,
): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

/**
 * Generates an SVG path for a donut annular sector (innerRadius >= 28% outerRadius
 * to avoid central crowding and ensure comfortable hit targets).
 */
export function describeDonutWedgePath(
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startAngleDeg: number,
  endAngleDeg: number,
): string {
  const span = Math.max(1, Math.min(359.5, endAngleDeg - startAngleDeg));
  const end = startAngleDeg + span;
  const largeArc = span > 180 ? 1 : 0;

  const p1 = polarToCartesian(cx, cy, outerRadius, startAngleDeg);
  const p2 = polarToCartesian(cx, cy, outerRadius, end);
  const p3 = polarToCartesian(cx, cy, innerRadius, end);
  const p4 = polarToCartesian(cx, cy, innerRadius, startAngleDeg);

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerRadius.toFixed(2)} ${outerRadius.toFixed(2)} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerRadius.toFixed(2)} ${innerRadius.toFixed(2)} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function computeMovingAverage(values: readonly number[], windowSize = 3): number[] {
  return values.map((_, idx) => {
    const start = Math.max(0, idx - windowSize + 1);
    let sum = 0;
    let count = 0;
    for (let i = start; i <= idx; i++) {
      sum += values[i];
      count++;
    }
    return count > 0 ? sum / count : 0;
  });
}
