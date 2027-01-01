import { useEffect, useMemo, useRef, useState } from 'react';
import type { CompiledBilingualRow, LanguageMode } from '@schema/index';
import type { ClozeVisibilityMode } from '@/lib/text-decorations';
import { useI18n } from '@/lib/i18n';
import { RichHtml } from './RichHtml';
import { cn } from '@/lib/utils';

function deriveRowsFromHtml(enHtml: string, zhHtml: string): CompiledBilingualRow[] | null {
  if (typeof window === 'undefined' || !enHtml.trim() || !zhHtml.trim()) return null;
  try {
    const parser = new DOMParser();
    const enDoc = parser.parseFromString(`<div>${enHtml}</div>`, 'text/html');
    const zhDoc = parser.parseFromString(`<div>${zhHtml}</div>`, 'text/html');
    const enTop = Array.from(enDoc.body.firstElementChild?.children ?? []);
    const zhTop = Array.from(zhDoc.body.firstElementChild?.children ?? []);
    if (enTop.length === 0 || zhTop.length === 0) return null;

    const rows: CompiledBilingualRow[] = [];
    if (enTop.length === zhTop.length) {
      for (let i = 0; i < enTop.length; i++) {
        const eEl = enTop[i];
        const zEl = zhTop[i];
        const isEnList = eEl.tagName === 'UL' || eEl.tagName === 'OL';
        const isZhList = zEl.tagName === 'UL' || zEl.tagName === 'OL';
        if (isEnList && isZhList) {
          const ordered = eEl.tagName === 'OL' || zEl.tagName === 'OL';
          const eItems = Array.from(eEl.children).filter((c) => c.tagName === 'LI');
          const zItems = Array.from(zEl.children).filter((c) => c.tagName === 'LI');
          const maxLen = Math.max(eItems.length, zItems.length);
          for (let j = 0; j < maxLen; j++) {
            rows.push({
              kind: 'list-item',
              ordered,
              index: j + 1,
              enHtml: eItems[j]?.innerHTML ?? '',
              zhHtml: zItems[j]?.innerHTML ?? '',
            });
          }
        } else {
          rows.push({
            kind: 'block',
            enHtml: eEl.outerHTML,
            zhHtml: zEl.outerHTML,
          });
        }
      }
      return rows.length > 0 ? rows : null;
    }

    const flatten = (els: Element[]) => {
      const out: Array<{ kind: 'list-item' | 'block'; ordered?: boolean; index?: number; html: string }> = [];
      for (const el of els) {
        if (el.tagName === 'UL' || el.tagName === 'OL') {
          const ordered = el.tagName === 'OL';
          const items = Array.from(el.children).filter((c) => c.tagName === 'LI');
          items.forEach((li, idx) => {
            out.push({ kind: 'list-item', ordered, index: idx + 1, html: li.innerHTML });
          });
        } else {
          out.push({ kind: 'block', html: el.outerHTML });
        }
      }
      return out;
    };

    const enFlat = flatten(enTop);
    const zhFlat = flatten(zhTop);
    if (enFlat.length === zhFlat.length && enFlat.length > 0) {
      return enFlat.map((eu, idx) => ({
        kind: eu.kind === 'list-item' || zhFlat[idx].kind === 'list-item' ? 'list-item' : 'block',
        ordered: eu.ordered ?? zhFlat[idx].ordered,
        index: eu.index ?? zhFlat[idx].index,
        enHtml: eu.html,
        zhHtml: zhFlat[idx].html,
      }));
    }
    return null;
  } catch {
    return null;
  }
}

export function BilingualContent({
  enHtml,
  zhHtml,
  splitRows,
  effectiveLang,
  conceptId,
  splitVariant = 'side-by-side',
  masked = false,
  clozeVisibilityMode,
  revealSignal = 0,
  hideSignal = 0,
  zhExpandSignal = 0,
  showColumnHeaders = false,
  showDivider = true,
  zhToggleLabel,
  zhCollapseLabel,
}: {
  enHtml: string;
  zhHtml: string;
  splitRows?: CompiledBilingualRow[];
  effectiveLang: LanguageMode;
  conceptId?: string;
  splitVariant?: 'side-by-side' | 'stacked';
  masked?: boolean;
  clozeVisibilityMode?: ClozeVisibilityMode;
  revealSignal?: number;
  hideSignal?: number;
  zhExpandSignal?: number;
  showColumnHeaders?: boolean;
  showDivider?: boolean;
  zhToggleLabel?: string;
  zhCollapseLabel?: string;
}) {
  const { locale } = useI18n();
  const [zhExpanded, setZhExpanded] = useState(false);
  const zhHiddenRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (zhExpandSignal > 0) {
      setZhExpanded(true);
    }
  }, [zhExpandSignal]);

  const resolvedZhToggleLabel =
    zhToggleLabel ??
    (locale === 'en'
      ? 'Show Chinese translation (Ctrl+F searchable)'
      : '展开中文精准译文（Ctrl+F 仍可直接检索）');
  const resolvedZhCollapseLabel =
    zhCollapseLabel ??
    (locale === 'en' ? 'Hide Chinese translation' : '收起中文精准译文');
  const zhColumnHeader = locale === 'en' ? 'Chinese Translation' : '中文精准对照';

  // Sync collapsible translation when browser Ctrl+F matches hidden="until-found"
  useEffect(() => {
    const el = zhHiddenRef.current;
    if (!el) return;
    const onBeforeMatch = () => setZhExpanded(true);
    el.addEventListener('beforematch', onBeforeMatch);
    return () => el.removeEventListener('beforematch', onBeforeMatch);
  }, [effectiveLang]);

  const alignedRows = useMemo(() => {
    if (effectiveLang !== 'split' || splitVariant !== 'side-by-side' || !zhHtml) return null;
    if (splitRows && splitRows.length > 0) return splitRows;
    return deriveRowsFromHtml(enHtml, zhHtml);
  }, [effectiveLang, splitVariant, splitRows, enHtml, zhHtml]);

  if (effectiveLang === 'split' && zhHtml) {
    if (splitVariant === 'stacked') {
      return (
        <div data-bilingual-stacked="true" className="w-full space-y-3.5">
          <div data-bilingual-part="en" className="min-w-0">
            <RichHtml
              html={enHtml}
              conceptId={conceptId}
              langSide="en"
              masked={masked}
              clozeVisibilityMode={clozeVisibilityMode}
              revealSignal={revealSignal}
              hideSignal={hideSignal}
            />
          </div>
          <div
            data-bilingual-part="zh"
            className="min-w-0 rounded-xl bg-surface-subtle/60 px-4 py-3.5"
          >
            <RichHtml
              html={zhHtml}
              conceptId={conceptId}
              langSide="zh"
              masked={masked}
              clozeVisibilityMode={clozeVisibilityMode}
              revealSignal={revealSignal}
              hideSignal={hideSignal}
            />
          </div>
        </div>
      );
    }

    if (alignedRows && alignedRows.length > 0) {
      return (
        <div className="@container w-full">
          {showColumnHeaders && (
            <div className="hidden @[38rem]:grid @[38rem]:grid-cols-2 @[38rem]:divide-x @[38rem]:divide-border/65 pb-1.5 mb-1 text-[11px] font-medium text-muted-foreground">
              <div className="pr-4">English</div>
              <div className="pl-4">{zhColumnHeader}</div>
            </div>
          )}

          <div>
            {alignedRows.map((row, idx) => (
              <div
                key={idx}
                data-bilingual-row={idx}
                className="grid grid-cols-1 @[38rem]:grid-cols-2 @[38rem]:divide-x @[38rem]:divide-border/65 items-stretch"
              >
                {/* Left: English cell (top-aligned, shares row max height with Chinese cell) */}
                <div
                  data-bilingual-cell="en"
                  className={cn(
                    'sk-split-cell min-w-0 py-2 @[38rem]:pr-4 flex items-start gap-2.5',
                    idx === 0 && !showColumnHeaders && 'pt-1',
                  )}
                >
                  {row.kind === 'list-item' && row.enHtml && (
                    row.ordered ? (
                      <span className="mt-[0.12em] shrink-0 font-mono text-xs font-semibold text-muted-foreground tabular-nums">
                        {row.index ?? idx + 1}.
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="mt-[0.68em] h-1.5 w-1.5 shrink-0 rounded-full bg-foreground/65"
                      />
                    )
                  )}
                  <div className="min-w-0 flex-1">
                    {row.enHtml ? (
                      <RichHtml
                        html={row.enHtml}
                        conceptId={conceptId}
                        langSide="en"
                        masked={masked}
                        clozeVisibilityMode={clozeVisibilityMode}
                        revealSignal={revealSignal}
                        hideSignal={hideSignal}
                      />
                    ) : null}
                  </div>
                </div>

                {/* Right: Chinese cell (strictly top-aligned with English cell in same CSS Grid track) */}
                <div
                  data-bilingual-cell="zh"
                  className={cn(
                    'sk-split-cell min-w-0 py-2 @[38rem]:pl-4 flex items-start gap-2.5',
                    idx === 0 && !showColumnHeaders && '@[38rem]:pt-1',
                  )}
                >
                  {row.kind === 'list-item' && row.zhHtml && (
                    row.ordered ? (
                      <span className="mt-[0.12em] shrink-0 font-mono text-xs font-semibold text-muted-foreground tabular-nums">
                        {row.index ?? idx + 1}.
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className="mt-[0.68em] h-1.5 w-1.5 shrink-0 rounded-full bg-foreground/65"
                      />
                    )
                  )}
                  <div className="min-w-0 flex-1">
                    {row.zhHtml ? (
                      <RichHtml
                        html={row.zhHtml}
                        conceptId={conceptId}
                        langSide="zh"
                        masked={masked}
                        clozeVisibilityMode={clozeVisibilityMode}
                        revealSignal={revealSignal}
                        hideSignal={hideSignal}
                      />
                    ) : null}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    // Fallback when EN and ZH structures genuinely cannot be paired row-by-row
    return (
      <div className="@container w-full">
        <div className="grid grid-cols-1 gap-4 @[38rem]:grid-cols-2 @[38rem]:divide-x @[38rem]:divide-border">
          <div data-bilingual-part="en" className="min-w-0">
            {showColumnHeaders && (
              <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">English</p>
            )}
            <RichHtml
              html={enHtml}
              conceptId={conceptId}
              langSide="en"
              masked={masked}
              clozeVisibilityMode={clozeVisibilityMode}
              revealSignal={revealSignal}
              hideSignal={hideSignal}
            />
          </div>
          <div data-bilingual-part="zh" className="min-w-0 @[38rem]:pl-4">
            {showColumnHeaders && (
              <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">{zhColumnHeader}</p>
            )}
            <RichHtml
              html={zhHtml}
              conceptId={conceptId}
              langSide="zh"
              masked={masked}
              clozeVisibilityMode={clozeVisibilityMode}
              revealSignal={revealSignal}
              hideSignal={hideSignal}
            />
          </div>
        </div>
      </div>
    );
  }

  if (effectiveLang === 'zh' && zhHtml) {
    return (
      <div data-bilingual-part="zh" className="min-w-0">
        <RichHtml
          html={zhHtml}
          conceptId={conceptId}
          langSide="zh"
          masked={masked}
          clozeVisibilityMode={clozeVisibilityMode}
          revealSignal={revealSignal}
          hideSignal={hideSignal}
        />
      </div>
    );
  }

  return (
    <>
      <div data-bilingual-part="en" className="min-w-0">
        <RichHtml
          html={enHtml}
          conceptId={conceptId}
          langSide="en"
          masked={masked}
          clozeVisibilityMode={clozeVisibilityMode}
          revealSignal={revealSignal}
          hideSignal={hideSignal}
        />
      </div>
      {effectiveLang === 'en_zh' && zhHtml && (
        <div className={cn('mt-2.5', showDivider && 'border-t border-border/70 pt-2.5')}>
          <button
            type="button"
            onClick={() => setZhExpanded((v) => !v)}
            aria-expanded={zhExpanded}
            className="text-xs font-medium text-muted-foreground hover:text-primary cursor-pointer"
          >
            {zhExpanded ? `▾ ${resolvedZhCollapseLabel}` : `▸ ${resolvedZhToggleLabel}`}
          </button>
          <div
            ref={zhHiddenRef}
            data-bilingual-part="zh"
            hidden={zhExpanded ? undefined : ('until-found' as unknown as boolean)}
            className="mt-2"
          >
            <div className="rounded-xl bg-surface-subtle/60 px-4 py-3">
              <RichHtml
                html={zhHtml}
                conceptId={conceptId}
                langSide="zh"
                masked={masked}
                clozeVisibilityMode={clozeVisibilityMode}
                revealSignal={revealSignal}
                hideSignal={hideSignal}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
