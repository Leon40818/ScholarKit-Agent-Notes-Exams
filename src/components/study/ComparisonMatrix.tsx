import { useEffect, useRef, useState } from 'react';
import { Columns2, Sparkles } from 'lucide-react';
import type { CompiledCompareBlock } from '@schema/index';
import { useStudy } from '@/engine/study-context';
import { useI18n } from '@/lib/i18n';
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
  const { languageMode } = useStudy();
  const { locale } = useI18n();
  const [focusKeyDiff, setFocusKeyDiff] = useState(false);
  const [zhExpanded, setZhExpanded] = useState(false);
  const zhTableHiddenRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = zhTableHiddenRef.current;
    if (!el) return;
    const onBeforeMatch = () => setZhExpanded(true);
    el.addEventListener('beforematch', onBeforeMatch);
    return () => el.removeEventListener('beforematch', onBeforeMatch);
  }, [languageMode]);

  const hasKeyDiffs = block.rows.some((r) => r.isKeyDiff);
  const hasZhTable = Boolean(
    block.headersZh?.length ||
      block.rows.some((r) => r.dimensionZh || r.cellsZhHtml?.length),
  );

  const displayTitle =
    languageMode === 'en'
      ? (block.titleEn ?? block.title)
      : languageMode === 'zh'
        ? (block.titleZh ?? block.title)
        : block.title;

  const renderMatrixTable = (variant: 'en' | 'zh') => {
    const headers =
      variant === 'zh'
        ? block.headers.map((header, idx) => block.headersZh?.[idx] || header)
        : block.headers;

    return (
      <div className="overflow-x-auto">
        <table
          className={cn(
            'w-full border-collapse text-sm',
            compact ? 'min-w-[460px]' : 'min-w-[540px]',
          )}
        >
          <thead>
            <tr className="border-b border-border bg-surface-subtle/40">
              {headers.map((header, idx) => (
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
              const dimensionText =
                variant === 'zh' ? (row.dimensionZh || row.dimension) : row.dimension;
              const cells =
                variant === 'zh'
                  ? row.cellsHtml.map((cellHtml, cIdx) => {
                      const zhCell = row.cellsZhHtml?.[cIdx];
                      return zhCell && zhCell.trim().length > 0 ? zhCell : cellHtml;
                    })
                  : row.cellsHtml;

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
                          title={
                            locale === 'en'
                              ? 'Key high-frequency comparison dimension'
                              : '核心高频辨析维度'
                          }
                        />
                      )}
                      <span>{dimensionText}</span>
                    </span>
                  </th>
                  {cells.map((cellHtml, cIdx) => (
                    <td
                      key={cIdx}
                      className={cn(
                        'align-top break-words',
                        compact ? 'px-2.5 py-2.5 text-xs' : 'px-4 py-3 text-[13.5px]',
                      )}
                    >
                      <RichHtml
                        html={cellHtml}
                        className={
                          compact
                            ? 'text-xs leading-relaxed'
                            : 'text-[13.5px] leading-relaxed'
                        }
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  const zhCaption =
    locale === 'en' ? 'Chinese Comparison' : '中文对照表';

  return (
    <section className="rounded-xl border border-border bg-surface overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/60 px-4 py-3">
        <div className="flex items-center gap-2">
          <Columns2 className="h-4 w-4 text-primary" strokeWidth={1.75} />
          <h4 className="text-sm font-semibold text-foreground">{displayTitle}</h4>
        </div>
        {hasKeyDiffs && (
          <Button
            size="xs"
            variant={focusKeyDiff ? 'soft' : 'outline'}
            onClick={() => setFocusKeyDiff((v) => !v)}
            className="no-print"
          >
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
            {focusKeyDiff
              ? locale === 'en'
                ? 'Show All Dimensions'
                : '显示全部维度'
              : locale === 'en'
                ? 'Key Differences Only'
                : '仅突出核心差异'}
          </Button>
        )}
      </div>

      {!hasZhTable ? (
        renderMatrixTable('en')
      ) : languageMode === 'en' ? (
        renderMatrixTable('en')
      ) : languageMode === 'zh' ? (
        renderMatrixTable('zh')
      ) : languageMode === 'split' ? (
        <div data-bilingual-stacked="true">
          <div data-bilingual-part="en">{renderMatrixTable('en')}</div>
          <div
            data-bilingual-part="zh"
            className="border-t border-border bg-surface-subtle/45"
          >
            <div className="border-b border-border/60 px-4 py-1.5 text-[11px] font-medium text-muted-foreground">
              {zhCaption}
            </div>
            {renderMatrixTable('zh')}
          </div>
        </div>
      ) : (
        <div data-bilingual-stacked="true">
          <div data-bilingual-part="en">{renderMatrixTable('en')}</div>
          <div className="border-t border-border/75 bg-surface-subtle/30 px-4 py-2">
            <button
              type="button"
              onClick={() => setZhExpanded((v) => !v)}
              aria-expanded={zhExpanded}
              className="text-xs font-medium text-muted-foreground hover:text-primary cursor-pointer"
            >
              {zhExpanded
                ? `▾ ${locale === 'en' ? 'Hide Chinese Comparison Table' : '收起中文对照表'}`
                : `▸ ${locale === 'en' ? 'Show Chinese Comparison Table' : '展开中文对照表'}`}
            </button>
          </div>
          <div
            ref={zhTableHiddenRef}
            hidden={zhExpanded ? undefined : ('until-found' as unknown as boolean)}
            data-bilingual-part="zh"
            className="border-t border-border bg-surface-subtle/45"
          >
            <div className="border-b border-border/60 px-4 py-1.5 text-[11px] font-medium text-muted-foreground">
              {zhCaption}
            </div>
            {renderMatrixTable('zh')}
          </div>
        </div>
      )}
    </section>
  );
}
