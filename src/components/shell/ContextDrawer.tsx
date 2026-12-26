import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, BookOpen, X } from 'lucide-react';
import {
  DRAWER_DEFAULT_WIDTH,
  DRAWER_MIN_WIDTH,
  useStudy,
} from '@/engine/study-context';
import { Button } from '@/components/ui/button';
import { KnowledgeCard } from '@/components/study/KnowledgeCard';
import { ComparisonMatrix } from '@/components/study/ComparisonMatrix';
import { cn } from '@/lib/utils';

export function ContextDrawer() {
  const {
    drawerConceptId,
    drawerHistory,
    effectiveDrawerWidth,
    maxDrawerWidth,
    setDrawerWidth,
    goBackConceptDrawer,
    closeConceptDrawer,
    activeCourse,
    navigate,
  } = useStudy();

  const record = drawerConceptId ? activeCourse.concepts[drawerConceptId] : null;
  const [dragging, setDragging] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  const endResize = useCallback(() => {
    setDragging(false);
    document.documentElement.removeAttribute('data-drawer-resizing');
  }, []);

  useEffect(() => {
    if (!dragging) return;
    window.addEventListener('blur', endResize);
    return () => {
      window.removeEventListener('blur', endResize);
      document.documentElement.removeAttribute('data-drawer-resizing');
    };
  }, [dragging, endResize]);

  useEffect(() => {
    if (!record) {
      endResize();
      return;
    }
    bodyRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [record, drawerConceptId, endResize]);

  if (!record) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setDragging(true);
    document.documentElement.setAttribute('data-drawer-resizing', 'true');
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const nextWidth = Math.round(window.innerWidth - e.clientX);
    setDrawerWidth(nextWidth);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    endResize();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 40 : 20;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      setDrawerWidth(effectiveDrawerWidth + step);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      setDrawerWidth(effectiveDrawerWidth - step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      setDrawerWidth(DRAWER_MIN_WIDTH);
    } else if (e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      setDrawerWidth(maxDrawerWidth);
    } else if (e.key === 'Enter' || e.key === '0') {
      e.preventDefault();
      e.stopPropagation();
      setDrawerWidth(DRAWER_DEFAULT_WIDTH);
    }
  };

  return (
    <aside
      role="complementary"
      aria-label="原知识点溯源预览"
      data-testid="context-drawer"
      data-drawer-concept={record.concept.id}
      style={{ '--sk-drawer-width': `${effectiveDrawerWidth}px` } as React.CSSProperties}
      className={cn(
        'no-print fixed top-0 right-0 bottom-0 z-40 flex flex-row border-l border-border bg-surface text-foreground',
        'w-[min(92vw,30rem)] lg:w-[var(--sk-drawer-width)]',
        'shadow-2xl lg:shadow-[-6px_0_24px_-12px_rgba(0,0,0,0.12)]',
        dragging && 'select-none',
      )}
    >
      {/* Desktop Left-Edge Visible Vertical Resize Handle */}
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label="拖拽或按左右方向键调整溯源抽屉宽度，双击复位"
        aria-valuemin={DRAWER_MIN_WIDTH}
        aria-valuemax={maxDrawerWidth}
        aria-valuenow={effectiveDrawerWidth}
        aria-valuetext={`${effectiveDrawerWidth}px`}
        data-testid="context-drawer-resize-handle"
        data-dragging={dragging ? 'true' : 'false'}
        title="左右拖拽调整抽屉宽度（双击复位）"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onLostPointerCapture={endResize}
        onDoubleClick={() => setDrawerWidth(DRAWER_DEFAULT_WIDTH)}
        onKeyDown={handleKeyDown}
        className="hidden lg:flex sk-drawer-resize-handle"
      >
        <span className="sk-drawer-resize-grip" aria-hidden="true" />
      </div>

      {/* Main Drawer Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Crisp Drawer Header */}
        <div className="flex shrink-0 items-center justify-between gap-2.5 border-b border-border bg-surface px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-primary">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                原知识点溯源预览
              </span>
              {drawerHistory.length > 0 && (
                <button
                  type="button"
                  onClick={goBackConceptDrawer}
                  data-testid="context-drawer-back"
                  className="inline-flex items-center gap-1 rounded border border-border bg-surface-subtle px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
                  title="返回上一条溯源知识点"
                >
                  <ArrowLeft className="h-3 w-3 shrink-0" />
                  返回上一条
                </button>
              )}
            </div>
            <h2 className="mt-1 truncate text-sm font-semibold text-foreground">
              {record.moduleTitle.zh}
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              size="xs"
              variant="outline"
              className="whitespace-nowrap"
              onClick={() => {
                const modId = record.concept.moduleId;
                const cid = record.concept.id;
                closeConceptDrawer();
                navigate({ view: 'module', moduleId: modId, anchor: `concept-${cid}` });
              }}
            >
              前往本章
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              onClick={closeConceptDrawer}
              title="关闭溯源抽屉 (Esc)"
              aria-label="关闭溯源抽屉"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Independent Scrollable Body */}
        <div
          ref={bodyRef}
          className="flex-1 min-h-0 overflow-y-auto sk-scroll-pane p-4 space-y-4"
        >
          <KnowledgeCard key={record.concept.id} concept={record.concept} inDrawer />
          {record.relatedComparisons.map((cmp) => (
            <ComparisonMatrix key={cmp.id} block={cmp} compact />
          ))}
        </div>
      </div>
    </aside>
  );
}
