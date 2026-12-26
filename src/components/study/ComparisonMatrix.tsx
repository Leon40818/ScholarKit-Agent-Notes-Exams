import { useState } from 'react';
import { Columns2, Sparkles } from 'lucide-react';
import type { CompiledCompareBlock } from '@schema/index';
import { Button } from '@/components/ui/button';
import { RichHtml } from './RichHtml';
import { cn } from '@/lib/utils';

export function ComparisonMatrix({
  block,
  compact = false,
}: {
  block: CompiledCompareBlock;
  compact?: boolean;
}) {
  const [focusKeyDiff, setFocusKeyDiff] = useState(false);
  const hasKeyDiffs = block.rows.some((r) => r.isKeyDiff);

  return (
    <section className="rounded-xl border border-border bg-surface overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/60 px-4 py-3">
        <div className="flex items-center gap-2">
          <Columns2 className="h-4 w-4 text-primary" />
          <h4 className="text-sm font-semibold text-foreground">{block.title}</h4>
        </div>
        {hasKeyDiffs && (
          <Button
            size="xs"
            variant={focusKeyDiff ? 'soft' : 'outline'}
            onClick={() => setFocusKeyDiff((v) => !v)}
            className="no-print"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {focusKeyDiff ? '显示全部维度' : '仅突出核心差异'}
          </Button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table
          className={cn(
            'w-full border-collapse text-sm',
            compact ? 'min-w-[460px]' : 'min-w-[540px]',
          )}
        >
          <thead>
            <tr className="border-b border-border bg-surface-subtle/40">
              {block.headers.map((header, idx) => (
                <th
                  key={idx}
                  scope="col"
                  className={cn(
                    'text-left text-xs font-semibold text-foreground',
                    compact ? 'px-2.5 py-2' : 'px-4 py-2.5',
                    idx === 0 &&
                      (compact
                        ? 'min-w-[116px] border-r border-border bg-surface-subtle'
                        : 'sticky left-0 z-10 bg-surface-subtle min-w-[155px] border-r border-border'),
                  )}
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {block.rows.map((row, rIdx) => {
              const dimmed = focusKeyDiff && !row.isKeyDiff;
              return (
                <tr
                  key={rIdx}
                  className={cn(
                    'transition-opacity hover:bg-surface-subtle/50',
                    row.isKeyDiff && 'bg-primary-soft/25',
                    dimmed && 'opacity-30',
                  )}
                >
                  <th
                    scope="row"
                    className={cn(
                      'border-r border-border text-left text-xs font-semibold text-foreground align-top',
                      compact ? 'px-2.5 py-2.5' : 'sticky left-0 z-10 px-4 py-3',
                      row.isKeyDiff ? 'bg-primary-soft/40' : 'bg-surface',
                    )}
                  >
                    <span className="inline-flex items-start gap-1.5">
                      {row.isKeyDiff && (
                        <span
                          className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                          title="核心高频辨析维度"
                        />
                      )}
                      <span>{row.dimension}</span>
                    </span>
                  </th>
                  {row.cellsHtml.map((cellHtml, cIdx) => (
                    <td
                      key={cIdx}
                      className={cn(
                        'align-top break-words',
                        compact ? 'px-2.5 py-2.5 text-xs' : 'px-4 py-3 text-[13.5px]',
                      )}
                    >
                      <RichHtml
                        html={cellHtml}
                        className={compact ? 'text-xs leading-relaxed' : 'text-[13.5px] leading-relaxed'}
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
