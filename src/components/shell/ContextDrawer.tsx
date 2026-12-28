import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpRight, BookOpen, Sparkles, X } from 'lucide-react';
import {
  DRAWER_DEFAULT_WIDTH,
  DRAWER_MIN_WIDTH,
  useStudy,
} from '@/engine/study-context';
import { Button } from '@/components/ui/button';
import { KnowledgeCard } from '@/components/study/KnowledgeCard';
import { ComparisonMatrix } from '@/components/study/ComparisonMatrix';
import { AiTutorPanel } from '@/components/ai/AiTutorPanel';
import { cn } from '@/lib/utils';

export function ContextDrawer() {
  const {
    drawerConceptId,
    drawerOpen,
    drawerHistory,
    effectiveDrawerWidth,
    maxDrawerWidth,
    setDrawerWidth,
    openConceptDrawer,
    goBackConceptDrawer,
    closeRightPanel,
    rightPanelTab,
    setRightPanelTab,
    aiContextSeed,
    activeCourse,
    navigate,
  } = useStudy();

  const record = drawerConceptId ? activeCourse.concepts[drawerConceptId] : null;
  const isAiTab = rightPanelTab === 'ai';
  const [dragging, setDragging] = useState(false);
  const contextBodyRef = useRef<HTMLDivElement>(null);
  const contextTabRef = useRef<HTMLButtonElement>(null);
  const aiTabRef = useRef<HTMLButtonElement>(null);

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
    if (!drawerOpen) {
      endResize();
      return;
    }
    if (!isAiTab) {
      contextBodyRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [drawerOpen, drawerConceptId, isAiTab, endResize]);

  if (!drawerOpen) return null;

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

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = isAiTab ? 'context' : 'ai';
      setRightPanelTab(next);
      (next === 'ai' ? aiTabRef.current : contextTabRef.current)?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      setRightPanelTab('context');
      contextTabRef.current?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      setRightPanelTab('ai');
      aiTabRef.current?.focus();
    }
  };

  const seedConceptRecord =
    aiContextSeed?.conceptId ? activeCourse.concepts[aiContextSeed.conceptId] : null;

  return (
    <aside
      role="complementary"
      aria-label={isAiTab ? 'AI 助教侧边栏' : '原知识点溯源预览'}
      data-testid="context-drawer"
      data-drawer-tab={rightPanelTab}
      data-drawer-concept={record?.concept.id ?? ''}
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
        aria-label="拖拽或按左右方向键调整侧栏宽度，双击复位"
        aria-valuemin={DRAWER_MIN_WIDTH}
        aria-valuemax={maxDrawerWidth}
        aria-valuenow={effectiveDrawerWidth}
        aria-valuetext={`${effectiveDrawerWidth}px`}
        data-testid="context-drawer-resize-handle"
        data-dragging={dragging ? 'true' : 'false'}
        title="左右拖拽调整侧栏宽度（双击复位）"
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
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Single-Row Accessible Dual-Tab Header */}
        <div className="flex min-w-0 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-3 pt-1">
          <div
            role="tablist"
            aria-label="右侧辅助面板切换"
            className="flex min-w-0 flex-1 items-center gap-1"
          >
            <button
              ref={contextTabRef}
              type="button"
              role="tab"
              id="sk-tab-context"
              aria-selected={!isAiTab}
              aria-controls="sk-tabpanel-context"
              tabIndex={!isAiTab ? 0 : -1}
              data-testid="drawer-tab-context"
              onClick={() => setRightPanelTab('context')}
              onKeyDown={handleTabKeyDown}
              className={cn(
                'relative inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                !isAiTab
                  ? 'border-primary text-primary font-semibold'
                  : 'border-transparent text-muted-foreground hover:border-border-strong hover:text-foreground',
              )}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              原知识溯源
            </button>

            <button
              ref={aiTabRef}
              type="button"
              role="tab"
              id="sk-tab-ai"
              aria-selected={isAiTab}
              aria-controls="sk-tabpanel-ai"
              tabIndex={isAiTab ? 0 : -1}
              data-testid="drawer-tab-ai"
              onClick={() => setRightPanelTab('ai')}
              onKeyDown={handleTabKeyDown}
              className={cn(
                'relative inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                isAiTab
                  ? 'border-primary text-primary font-semibold'
                  : 'border-transparent text-muted-foreground hover:border-border-strong hover:text-foreground',
              )}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              AI 助教
            </button>
          </div>

          <Button
            size="icon"
            variant="ghost"
            data-testid="context-drawer-close"
            onClick={closeRightPanel}
            title="关闭右侧面板 (Esc)"
            aria-label="关闭右侧面板"
            className="mb-1 h-7 w-7 shrink-0"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* TabPanel 1: Concept Traceability Preview (kept mounted to preserve scroll/state) */}
        <div
          role="tabpanel"
          id="sk-tabpanel-context"
          aria-labelledby="sk-tab-context"
          hidden={isAiTab}
          className={cn(
            'min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
            isAiTab ? 'hidden' : 'flex',
          )}
        >
          {record && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-surface-subtle/50 px-4 py-2">
              <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                {drawerHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={goBackConceptDrawer}
                    data-testid="context-drawer-back"
                    className="inline-flex items-center gap-1 rounded border border-border bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
                    title="返回上一条溯源知识点"
                  >
                    <ArrowLeft className="h-3 w-3 shrink-0" />
                    返回上一条
                  </button>
                )}
                <h2 className="truncate text-xs font-semibold text-foreground">
                  {record.moduleTitle.zh}
                </h2>
              </div>

              <Button
                size="xs"
                variant="outline"
                className="h-6 shrink-0 px-2 text-[11px] whitespace-nowrap"
                onClick={() => {
                  const modId = record.concept.moduleId;
                  const cid = record.concept.id;
                  closeRightPanel();
                  navigate({ view: 'module', moduleId: modId, anchor: `concept-${cid}` });
                }}
              >
                前往本章
                <ArrowUpRight className="h-3 w-3 shrink-0" />
              </Button>
            </div>
          )}

          <div
            ref={contextBodyRef}
            className="flex-1 min-h-0 overflow-y-auto sk-scroll-pane p-4 space-y-4"
          >
            {record ? (
              <>
                <KnowledgeCard key={record.concept.id} concept={record.concept} inDrawer />
                {record.relatedComparisons.map((cmp) => (
                  <ComparisonMatrix key={cmp.id} block={cmp} compact />
                ))}
              </>
            ) : (
              <div className="rounded-xl border border-dashed border-border-strong bg-surface-subtle/40 p-6 text-center space-y-3">
                <BookOpen className="mx-auto h-7 w-7 text-muted-foreground" />
                <div className="text-sm font-semibold text-foreground">尚未选中溯源知识点</div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  点击正文中的双语术语、先修知识链接、题目关联考点，或 AI 回复顶部的「参考笔记」标签，即可在此不离场预览原知识卡。
                </p>
                {seedConceptRecord && (
                  <Button
                    type="button"
                    size="xs"
                    variant="soft"
                    onClick={() => openConceptDrawer(seedConceptRecord.concept.id)}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    查看当前语境：{seedConceptRecord.concept.titleZh}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* TabPanel 2: AI Tutor (kept mounted across tab switches so chat messages never reset!) */}
        <div
          role="tabpanel"
          id="sk-tabpanel-ai"
          aria-labelledby="sk-tab-ai"
          hidden={!isAiTab}
          className={cn(
            'min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
            isAiTab ? 'flex' : 'hidden',
          )}
        >
          <AiTutorPanel />
        </div>
      </div>
    </aside>
  );
}
