import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen } from 'lucide-react';
import { useStudy } from '@/engine/study-context';
import { useI18n } from '@/lib/i18n';
import { sanitizeStudyHtml } from '@/lib/html-sanitize';
import { cn } from '@/lib/utils';

interface HoverState {
  termId: string;
  x: number;
  y: number;
}

function hashQuick(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function RichHtml({
  html,
  masked = false,
  sanitize = false,
  revealSignal = 0,
  hideSignal = 0,
  className,
  onClozeStatsChange,
}: {
  html: string;
  masked?: boolean;
  sanitize?: boolean;
  revealSignal?: number;
  hideSignal?: number;
  className?: string;
  onClozeStatsChange?: (revealed: number, total: number) => void;
}) {
  const safeHtml = React.useMemo(
    () => (sanitize ? sanitizeStudyHtml(html) : html),
    [html, sanitize],
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const { activeCourse, openConceptDrawer, openMediaInspector } = useStudy();
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [hoverTerm, setHoverTerm] = useState<HoverState | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  // Sync hint labels, cloze attributes, and inject 1-click Copy buttons on Shiki code blocks
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const buttons = el.querySelectorAll<HTMLElement>('.sk-cloze');
    buttons.forEach((btn) => {
      const hint = btn.getAttribute('data-hint');
      btn.setAttribute(
        'data-hint-label',
        hint ? `[${hint}]` : isEn ? '[Click to reveal]' : '[点击揭晓]',
      );
      btn.setAttribute('aria-pressed', btn.getAttribute('data-revealed') === 'true' ? 'true' : 'false');
    });
    if (onClozeStatsChange) {
      const revealed = el.querySelectorAll('.sk-cloze[data-revealed="true"]').length;
      onClozeStatsChange(revealed, buttons.length);
    }

    // Wrap Shiki <pre> blocks once with a crisp top-right Copy button
    const copyLabel = isEn ? 'Copy code' : '复制代码';
    const codeBlocks = el.querySelectorAll<HTMLPreElement>('pre.shiki');
    codeBlocks.forEach((pre) => {
      const existingWrap = pre.parentElement?.classList.contains('sk-code-wrap')
        ? pre.parentElement
        : null;
      if (existingWrap) {
        const existingBtn = existingWrap.querySelector<HTMLButtonElement>('.sk-code-copy-btn');
        if (existingBtn && !existingBtn.getAttribute('data-copied')) {
          existingBtn.textContent = copyLabel;
        }
        return;
      }
      const wrap = document.createElement('div');
      wrap.className = 'sk-code-wrap';
      pre.parentNode?.insertBefore(wrap, pre);
      wrap.appendChild(pre);

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'sk-code-copy-btn no-print';
      copyBtn.textContent = copyLabel;
      copyBtn.addEventListener('click', async () => {
        const text = pre.textContent ?? '';
        const enNow = document.documentElement.lang === 'en';
        try {
          await navigator.clipboard.writeText(text);
          copyBtn.setAttribute('data-copied', 'true');
          copyBtn.textContent = enNow ? 'Copied' : '已复制';
          window.setTimeout(() => {
            copyBtn.removeAttribute('data-copied');
            copyBtn.textContent = enNow ? 'Copy code' : '复制代码';
          }, 1600);
        } catch {
          copyBtn.textContent = enNow ? 'Copy failed' : '复制失败';
        }
      });
      wrap.appendChild(copyBtn);
    });

    // Wrap Markdown <table> blocks once in a horizontally scrollable container so narrow panes never crush columns
    const tables = el.querySelectorAll<HTMLTableElement>('table');
    tables.forEach((table) => {
      if (table.parentElement?.classList.contains('sk-table-wrap')) return;
      const wrap = document.createElement('div');
      wrap.className = 'sk-table-wrap';
      table.parentNode?.insertBefore(wrap, table);
      wrap.appendChild(table);
    });
  }, [html, masked, isEn, onClozeStatsChange]);

  // Batch reveal all clozes on signal
  useEffect(() => {
    if (!revealSignal || !containerRef.current) return;
    const buttons = containerRef.current.querySelectorAll<HTMLElement>('.sk-cloze');
    buttons.forEach((btn) => {
      btn.setAttribute('data-revealed', 'true');
      btn.setAttribute('aria-pressed', 'true');
    });
    onClozeStatsChange?.(buttons.length, buttons.length);
  }, [revealSignal, onClozeStatsChange]);

  // Batch hide all clozes on signal
  useEffect(() => {
    if (!hideSignal || !containerRef.current) return;
    const buttons = containerRef.current.querySelectorAll<HTMLElement>('.sk-cloze');
    buttons.forEach((btn) => {
      btn.removeAttribute('data-revealed');
      btn.setAttribute('aria-pressed', 'false');
    });
    onClozeStatsChange?.(0, buttons.length);
  }, [hideSignal, onClozeStatsChange]);

  // BUG-25 FIX: Clear pending hover close timer on unmount
  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  const cancelCloseTimer = () => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelCloseTimer();
    closeTimerRef.current = window.setTimeout(() => setHoverTerm(null), 180);
  };

  const toggleClozeElement = (clozeBtn: HTMLElement) => {
    const isRev = clozeBtn.getAttribute('data-revealed') === 'true';
    if (isRev) {
      clozeBtn.removeAttribute('data-revealed');
      clozeBtn.setAttribute('aria-pressed', 'false');
    } else {
      clozeBtn.setAttribute('data-revealed', 'true');
      clozeBtn.setAttribute('aria-pressed', 'true');
    }
    if (containerRef.current && onClozeStatsChange) {
      const all = containerRef.current.querySelectorAll('.sk-cloze');
      const rev = containerRef.current.querySelectorAll('.sk-cloze[data-revealed="true"]');
      onClozeStatsChange(rev.length, all.length);
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const clozeBtn = target.closest<HTMLElement>('.sk-cloze');
    if (clozeBtn && masked) {
      toggleClozeElement(clozeBtn);
      return;
    }

    const termBtn = target.closest<HTMLButtonElement>('.sk-term');
    if (termBtn) {
      const termId = termBtn.getAttribute('data-term-id');
      if (!termId) return;
      const fromDrawer = Boolean(containerRef.current?.closest('[data-testid="context-drawer"]'));
      const entry = activeCourse.glossary[termId];
      if (entry?.conceptId && activeCourse.concepts[entry.conceptId]) {
        setHoverTerm(null);
        openConceptDrawer(entry.conceptId, { fromDrawer });
      } else if (activeCourse.concepts[termId]) {
        setHoverTerm(null);
        openConceptDrawer(termId, { fromDrawer });
      }
      return;
    }

    const inlineDiagramEl = target.closest<HTMLElement>('.sk-inline-diagram');
    if (inlineDiagramEl) {
      e.preventDefault();
      const svgLight = inlineDiagramEl.querySelector('.sk-diagram-light')?.innerHTML;
      const svgDark = inlineDiagramEl.querySelector('.sk-diagram-dark')?.innerHTML;
      if (svgLight || svgDark) {
        const contentHash = hashQuick(svgLight || svgDark || '');
        openMediaInspector({
          id: `inline-mermaid:${contentHash}`,
          kind: 'mermaid',
          svgLight,
          svgDark,
          title: isEn ? 'Diagram Split View' : '流程图对照放大视图',
        });
      }
      return;
    }

    const imgEl = target.closest<HTMLImageElement>('img.sk-zoomable-img, .sk-prose img');
    if (imgEl && imgEl.src) {
      e.preventDefault();
      const ratio =
        imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0
          ? imgEl.naturalWidth / imgEl.naturalHeight
          : undefined;
      openMediaInspector({
        id: `inline-img:${hashQuick(imgEl.src)}`,
        kind: 'image',
        src: imgEl.src,
        alt: imgEl.alt || (isEn ? 'Image Preview' : '插图对照预览'),
        title: imgEl.alt || (isEn ? 'Image Preview' : '插图对照预览'),
        aspectRatio: ratio,
      });
    }
  };

  const showTermPopover = (termBtn: HTMLElement) => {
    const termId = termBtn.getAttribute('data-term-id');
    if (!termId || !activeCourse.glossary[termId]) return;
    cancelCloseTimer();
    const rect = termBtn.getBoundingClientRect();
    const x = Math.min(Math.max(rect.left, 16), window.innerWidth - 336);
    const y = rect.bottom + 8 > window.innerHeight - 170 ? rect.top - 150 : rect.bottom + 8;
    setHoverTerm({ termId, x, y });
  };

  const handleMouseOver = (e: React.MouseEvent<HTMLDivElement>) => {
    const termBtn = (e.target as HTMLElement).closest<HTMLElement>('.sk-term');
    if (termBtn) showTermPopover(termBtn);
  };

  const handleMouseOut = (e: React.MouseEvent<HTMLDivElement>) => {
    const termBtn = (e.target as HTMLElement).closest<HTMLElement>('.sk-term');
    if (termBtn) scheduleClose();
  };

  const handleFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    const termBtn = (e.target as HTMLElement).closest<HTMLElement>('.sk-term');
    if (termBtn) showTermPopover(termBtn);
  };

  const handleBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    const termBtn = (e.target as HTMLElement).closest<HTMLElement>('.sk-term');
    if (termBtn) scheduleClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const clozeBtn = (e.target as HTMLElement).closest<HTMLElement>('.sk-cloze');
    if (clozeBtn && masked) {
      e.preventDefault();
      toggleClozeElement(clozeBtn);
    }
  };

  const activeEntry = hoverTerm ? activeCourse.glossary[hoverTerm.termId] : null;

  return (
    <>
      <div
        ref={containerRef}
        className={cn('sk-prose', masked && 'sk-cloze-masked', className)}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        onMouseOver={handleMouseOver}
        onMouseOut={handleMouseOut}
        onFocus={handleFocus}
        onBlur={handleBlur}
        dangerouslySetInnerHTML={{ __html: safeHtml }}
      />
      {/* BUG-16 FIX: Render glossary tooltip via document.body Portal so ancestor `@container` never traps `position: fixed` */}
      {hoverTerm &&
        activeEntry &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            data-testid="rich-html-term-tooltip"
            onMouseEnter={cancelCloseTimer}
            onMouseLeave={scheduleClose}
            style={{ left: hoverTerm.x, top: hoverTerm.y }}
            className="fixed z-50 w-80 rounded-lg border border-border-strong bg-surface p-3.5 text-left shadow-lg"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-foreground leading-snug">
                  {activeEntry.en}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">{activeEntry.zh}</p>
              </div>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-foreground/90">
              {activeEntry.shortDefZh}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              {activeEntry.shortDefEn}
            </p>
            {activeEntry.conceptId && activeCourse.concepts[activeEntry.conceptId] && (
              <button
                type="button"
                onClick={() => {
                  const fromDrawer = Boolean(
                    containerRef.current?.closest('[data-testid="context-drawer"]'),
                  );
                  setHoverTerm(null);
                  openConceptDrawer(activeEntry.conceptId!, { fromDrawer });
                }}
                className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer"
              >
                <BookOpen className="h-3.5 w-3.5" />
                {isEn ? 'Open concept card in drawer' : '在右侧抽屉展开原知识卡'}
              </button>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
