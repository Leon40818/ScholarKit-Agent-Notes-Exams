import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Layers,
  Maximize2,
  MessageSquare,
  Minimize2,
  PanelRight,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DRAWER_DEFAULT_WIDTH,
  DRAWER_MIN_WIDTH,
  DRAWER_TABLET_SPLIT_MIN_WIDTH,
  useDrawerLayout,
  useStudy,
  type RightPanelTab,
} from '@/engine/study-context';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { PageInfoButton } from '@/components/ui/page-info-button';
import { UnderlineTabs, type UnderlineTabItem } from '@/components/ui/underline-tabs';
import { getContextDrawerTabGuides, type ContextDrawerGuideTabKey } from '@/lib/tab-info-guides';
import { KnowledgeCard } from '@/components/study/KnowledgeCard';
import { ComparisonMatrix } from '@/components/study/ComparisonMatrix';
import { ConceptAnnotationsPanel } from '@/components/study/ConceptAnnotationsPanel';
import { AiTutorPanel } from '@/components/ai/AiTutorPanel';
import {
  DrawerQuestionPreview,
  resolveDrawerQuestion,
} from '@/components/shell/DrawerQuestionPreview';
import { cn } from '@/lib/utils';

export function ContextDrawer() {
  const {
    drawerConceptId,
    drawerQuestion,
    annotationsDrawerConceptId,
    annotationsFocusIds,
    clearAnnotationsFocus,
    activeConceptId,
    getConceptAnnotations,
    drawerOpen,
    drawerHistory,
    tabletDrawerMode,
    setTabletDrawerMode,
    openConceptDrawer,
    goBackConceptDrawer,
    closeRightPanel,
    rightPanelTab,
    setRightPanelTab,
    aiContextSeed,
    activeCourse,
    navigate,
  } = useStudy();
  const {
    effectiveDrawerWidth,
    maxDrawerWidth,
    setDrawerWidth,
    setDrawerResizing,
    viewportTier,
  } = useDrawerLayout();
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';

  const record = drawerConceptId ? activeCourse.concepts[drawerConceptId] : null;
  const resolvedDrawerQuestion = drawerQuestion
    ? resolveDrawerQuestion(activeCourse, drawerQuestion)
    : null;
  const drawerEntryKey = record
    ? `concept:${record.concept.id}`
    : drawerQuestion
      ? `question:${drawerQuestion.examId}:${drawerQuestion.questionId}:${drawerQuestion.attemptId ?? ''}`
      : null;
  const annConceptId = annotationsDrawerConceptId ?? drawerConceptId ?? activeConceptId;
  const annCount = annConceptId ? getConceptAnnotations(annConceptId).length : 0;
  const isContextTab = rightPanelTab === 'context';
  const isAnnotationsTab = rightPanelTab === 'annotations';
  const isAiTab = rightPanelTab === 'ai';
  const contextDrawerTabGuides = useMemo(() => getContextDrawerTabGuides(locale), [locale]);
  const activeContextGuideKey: ContextDrawerGuideTabKey = isAiTab
    ? 'ai'
    : isAnnotationsTab
      ? 'annotations'
      : !record && drawerQuestion
        ? 'question'
        : 'concept';

  const [dragging, setDragging] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [collapsedForLocate, setCollapsedForLocate] = useState(false);
  const contextBodyRef = useRef<HTMLDivElement>(null);
  const scrollTopByEntryRef = useRef<Map<string, number>>(new Map());
  const prevEntryKeyRef = useRef<string | null>(null);

  const isDesktop = viewportTier === 'desktop';
  const isTablet = viewportTier === 'tablet';
  const isMobile = viewportTier === 'mobile';
  const isTabletSplit = isTablet && tabletDrawerMode === 'split';
  const showResizeHandle = isDesktop || isTabletSplit;
  const minResizeWidth = isTabletSplit ? DRAWER_TABLET_SPLIT_MIN_WIDTH : DRAWER_MIN_WIDTH;

  const endResize = useCallback(() => {
    setDragging(false);
    setDrawerResizing(false);
    document.documentElement.removeAttribute('data-drawer-resizing');
  }, [setDrawerResizing]);

  useEffect(() => {
    if (!dragging) return;
    window.addEventListener('blur', endResize);
    return () => {
      window.removeEventListener('blur', endResize);
      document.documentElement.removeAttribute('data-drawer-resizing');
    };
  }, [dragging, endResize]);

  // Preserve scroll position per drawer entry across tab switches (reset/restore on entry switch)
  useEffect(() => {
    if (!drawerOpen) {
      endResize();
      setMobileExpanded(false);
      setCollapsedForLocate(false);
      return;
    }
    const prevKey = prevEntryKeyRef.current;
    if (prevKey && contextBodyRef.current) {
      scrollTopByEntryRef.current.set(prevKey, contextBodyRef.current.scrollTop);
    }
    if (drawerEntryKey !== prevKey) {
      prevEntryKeyRef.current = drawerEntryKey;
      if (isContextTab && contextBodyRef.current) {
        const saved = drawerEntryKey ? scrollTopByEntryRef.current.get(drawerEntryKey) ?? 0 : 0;
        contextBodyRef.current.scrollTo({ top: saved, behavior: 'instant' as ScrollBehavior });
      }
    }
  }, [drawerOpen, drawerEntryKey, isContextTab, endResize]);

  // First Escape exits excerpt focus back to all annotations; second Escape closes drawer (handled globally)
  useEffect(() => {
    if (!drawerOpen || !isAnnotationsTab || !annotationsFocusIds?.length) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      e.stopPropagation();
      clearAnnotationsFocus();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [drawerOpen, isAnnotationsTab, annotationsFocusIds, clearAnnotationsFocus]);

  if (!drawerOpen) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !showResizeHandle) return;
    e.preventDefault();
    setDragging(true);
    setDrawerResizing(true);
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
      setDrawerWidth(minResizeWidth);
    } else if (e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      setDrawerWidth(maxDrawerWidth);
    } else if (e.key === 'Enter' || e.key === '0') {
      e.preventDefault();
      e.stopPropagation();
      setDrawerWidth(Math.min(DRAWER_DEFAULT_WIDTH, maxDrawerWidth));
    }
  };

  const drawerTabItems: readonly UnderlineTabItem<RightPanelTab>[] = [
    {
      id: 'context',
      tabId: 'sk-tab-context',
      panelId: 'sk-tabpanel-context',
      'data-testid': 'drawer-tab-context',
      icon: <BookOpen className="h-3.5 w-3.5" />,
      label: t('ai.sourceTab'),
    },
    {
      id: 'annotations',
      tabId: 'sk-tab-annotations',
      panelId: 'sk-tabpanel-annotations',
      'data-testid': 'drawer-tab-annotations',
      icon: <MessageSquare className="h-3.5 w-3.5" />,
      label: isEn ? 'Notes' : '批注',
      badge:
        annCount > 0 ? (
          <span className="rounded-full bg-primary-soft px-1.5 py-0.2 font-mono text-[10px] font-semibold text-primary tabular-nums">
            {annCount}
          </span>
        ) : undefined,
    },
    {
      id: 'ai',
      tabId: 'sk-tab-ai',
      panelId: 'sk-tabpanel-ai',
      'data-testid': 'drawer-tab-ai',
      icon: <Sparkles className="h-3.5 w-3.5" />,
      label: t('ai.panelTitle'),
    },
  ];

  const seedConceptRecord =
    aiContextSeed?.conceptId ? activeCourse.concepts[aiContextSeed.conceptId] : null;

  const drawerInlineStyle: React.CSSProperties =
    isDesktop || isTabletSplit
      ? ({
          width: `${effectiveDrawerWidth}px`,
          '--sk-drawer-width': `${effectiveDrawerWidth}px`,
        } as React.CSSProperties)
      : {};

  const drawerLayoutAttr = isMobile
    ? 'sheet'
    : isTablet
      ? tabletDrawerMode
      : 'push';

  return (
    <>
    {collapsedForLocate && (
      <div
        data-testid="drawer-collapsed-locate-bar"
        className="no-print fixed bottom-4 left-1/2 z-[var(--z-drawer)] -translate-x-1/2"
      >
        <button
          type="button"
          onClick={() => setCollapsedForLocate(false)}
          className="inline-flex items-center gap-2 rounded-full border border-primary/45 bg-surface/96 px-4 py-2 text-xs font-semibold text-foreground shadow-xl backdrop-blur-md hover:border-primary hover:text-primary cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-primary" strokeWidth={2} />
          <span>{isEn ? 'Return to annotations' : '返回评论批注'}</span>
        </button>
      </div>
    )}
    <aside
      role="complementary"
      aria-label={isAiTab ? t('ai.panelTitle') : t('ai.sourceTab')}
      data-testid="context-drawer"
      data-drawer-tab={rightPanelTab}
      data-drawer-concept={record?.concept.id ?? ''}
      data-drawer-question={drawerQuestion?.questionId ?? ''}
      data-viewport-tier={viewportTier}
      data-drawer-layout={drawerLayoutAttr}
      data-mobile-sheet-expanded={isMobile ? (mobileExpanded ? 'true' : 'false') : undefined}
      hidden={collapsedForLocate}
      style={drawerInlineStyle}
      className={cn(
        'no-print fixed z-40 flex bg-surface text-foreground',
        collapsedForLocate && 'hidden',
        isMobile
          ? cn(
              'inset-x-0 bottom-0 flex-col rounded-t-2xl border-t border-border-strong shadow-[0_-10px_32px_rgba(0,0,0,0.22)] pb-[env(safe-area-inset-bottom)] transition-[height] duration-200 ease-out',
              mobileExpanded ? 'h-[92dvh]' : 'h-[58dvh]',
            )
          : isTablet && !isTabletSplit
            ? 'sk-drawer-panel-enter top-0 right-0 bottom-0 flex-row w-[min(86vw,440px)] border-l border-border-strong shadow-2xl'
            : 'sk-drawer-panel-enter top-0 right-0 bottom-0 flex-row border-l border-border shadow-[-6px_0_24px_-12px_rgba(0,0,0,0.12)]',
        dragging && 'select-none',
      )}
    >
      {/* Desktop & Tablet-Split Left-Edge Visible Vertical Resize Handle */}
      {showResizeHandle && (
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={
            locale === 'en'
              ? 'Drag or press Left/Right arrow keys to resize panel, double-click to reset'
              : '拖拽或按左右方向键调整侧栏宽度，双击复位'
          }
          aria-valuemin={minResizeWidth}
          aria-valuemax={maxDrawerWidth}
          aria-valuenow={effectiveDrawerWidth}
          aria-valuetext={`${effectiveDrawerWidth}px`}
          data-testid="context-drawer-resize-handle"
          data-dragging={dragging ? 'true' : 'false'}
          title={
            locale === 'en'
              ? `${t('ai.resizeHint')} (double-click to reset)`
              : `${t('ai.resizeHint')}（双击复位）`
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onLostPointerCapture={endResize}
          onDoubleClick={() => setDrawerWidth(Math.min(DRAWER_DEFAULT_WIDTH, maxDrawerWidth))}
          onKeyDown={handleKeyDown}
          className="flex sk-drawer-resize-handle"
        >
          <span className="sk-drawer-resize-grip" aria-hidden="true" />
        </div>
      )}

      {/* Main Drawer Column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Mobile Bottom Sheet Top Drag-Indicator Pill */}
        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileExpanded((v) => !v)}
            aria-label={
              mobileExpanded
                ? locale === 'en'
                  ? 'Collapse to half-screen view'
                  : '切换为半屏对照'
                : locale === 'en'
                  ? 'Expand to full-screen view'
                  : '切换为全屏展开'
            }
            className="flex w-full shrink-0 items-center justify-center pt-2 pb-1 cursor-pointer focus:outline-none"
          >
            <span
              aria-hidden="true"
              className="h-1 w-10 rounded-full bg-border-strong/90"
            />
          </button>
        )}

        {/* Single-Row Accessible 3-Tab Header (Context | Annotations | AI) */}
        <div className="flex min-w-0 shrink-0 items-center justify-between gap-1.5 border-b border-border bg-surface px-3 pt-1">
          <UnderlineTabs<RightPanelTab>
            items={drawerTabItems}
            value={rightPanelTab}
            onChange={setRightPanelTab}
            ariaLabel={locale === 'en' ? 'Side panel tabs' : '右侧辅助面板切换'}
            size="md"
            hideBottomBorder
            className="min-w-0 flex-1"
          />

          <div className="mb-1 flex shrink-0 items-center gap-1">
            {/* Tablet (768-1279px) Overlay vs Split Mode Toggle */}
            {isTablet && (
              <button
                type="button"
                data-testid="tablet-drawer-mode-toggle"
                data-tablet-mode={tabletDrawerMode}
                aria-pressed={isTabletSplit}
                onClick={() =>
                  setTabletDrawerMode(tabletDrawerMode === 'overlay' ? 'split' : 'overlay')
                }
                title={
                  tabletDrawerMode === 'overlay'
                    ? locale === 'en'
                      ? 'Overlay mode active; click to switch to side-by-side split'
                      : '当前为浮层覆盖模式，点击切为分屏并排（主内容仍保留 ≥ 520px）'
                    : locale === 'en'
                      ? 'Split mode active; click to switch to overlay'
                      : '当前为分屏并排模式，点击切为浮层覆盖'
                }
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface-subtle px-1.5 text-[11px] font-medium text-foreground hover:border-primary/40 transition-colors cursor-pointer whitespace-nowrap"
              >
                {tabletDrawerMode === 'overlay' ? (
                  <Layers className="h-3 w-3 shrink-0 text-primary" />
                ) : (
                  <PanelRight className="h-3 w-3 shrink-0 text-primary" />
                )}
                <span
                  className={cn(
                    tabletDrawerMode === 'overlay'
                      ? 'font-semibold text-primary'
                      : 'text-muted-foreground',
                  )}
                >
                  {locale === 'en' ? 'Overlay' : '浮层'}
                </span>
                <span className="text-muted-foreground/60">/</span>
                <span
                  className={cn(
                    tabletDrawerMode === 'split'
                      ? 'font-semibold text-primary'
                      : 'text-muted-foreground',
                  )}
                >
                  {locale === 'en' ? 'Split' : '分屏'}
                </span>
              </button>
            )}

            {/* Mobile (<768px) Half-Screen vs Full-Screen Height Toggle */}
            {isMobile && (
              <button
                type="button"
                data-testid="mobile-sheet-expand-toggle"
                aria-pressed={mobileExpanded}
                onClick={() => setMobileExpanded((v) => !v)}
                title={
                  mobileExpanded
                    ? locale === 'en'
                      ? 'Collapse to half-screen view'
                      : '收起为半屏对照视图'
                    : locale === 'en'
                      ? 'Expand to full-screen view'
                      : '展开为全屏视图'
                }
                className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-border bg-surface-subtle px-2 py-1 text-[11px] font-medium text-foreground hover:border-primary/40 hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
              >
                {mobileExpanded ? (
                  <>
                    <Minimize2 className="h-3 w-3 shrink-0 text-primary" />
                    <span>{locale === 'en' ? 'Half View' : '半屏对照'}</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3 w-3 shrink-0 text-primary" />
                    <span>{locale === 'en' ? 'Full Screen' : '全屏展开'}</span>
                  </>
                )}
              </button>
            )}

            <PageInfoButton
              data-testid="context-drawer-info-btn"
              title={isEn ? 'Side Drawer Guide' : '右侧辅助抽屉'}
              tabGuides={contextDrawerTabGuides}
              activeTabKey={activeContextGuideKey}
              className="h-7 w-7"
            />

            <Button
              size="icon"
              variant="ghost"
              data-testid="context-drawer-close"
              onClick={closeRightPanel}
              title={`${t('common.close')} (Esc)`}
              aria-label={t('common.close')}
              className="h-7 w-7 shrink-0"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* TabPanel 1: Concept Traceability Preview (kept mounted to preserve scroll/state) */}
        <div
          role="tabpanel"
          id="sk-tabpanel-context"
          aria-labelledby="sk-tab-context"
          hidden={!isContextTab}
          className={cn(
            'min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
            isContextTab ? 'flex' : 'hidden',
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
                    title={locale === 'en' ? 'Return to previous item' : '返回上一条溯源条目'}
                  >
                    <ArrowLeft className="h-3 w-3 shrink-0" />
                    {locale === 'en' ? t('common.back') : '返回上一条'}
                  </button>
                )}
                <h2 className="truncate text-xs font-semibold text-foreground">
                  {pickText(record.moduleTitle)}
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
                {locale === 'en' ? 'Open Module' : '前往本章'}
                <ArrowUpRight className="h-3 w-3 shrink-0" />
              </Button>
            </div>
          )}

          {!record && drawerQuestion && resolvedDrawerQuestion && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-surface-subtle/50 px-4 py-2">
              <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                {drawerHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={goBackConceptDrawer}
                    data-testid="context-drawer-back"
                    className="inline-flex items-center gap-1 rounded border border-border bg-surface px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
                    title={locale === 'en' ? 'Return to previous item' : '返回上一条溯源条目'}
                  >
                    <ArrowLeft className="h-3 w-3 shrink-0" />
                    {locale === 'en' ? t('common.back') : '返回上一条'}
                  </button>
                )}
                <span className="rounded bg-primary-soft px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-primary">
                  {drawerQuestion.questionId.toUpperCase()}
                </span>
                <h2 className="truncate text-xs font-semibold text-foreground">
                  {resolvedDrawerQuestion.examTitle}
                </h2>
              </div>

              {resolvedDrawerQuestion.examExistsInCourse && (
                <Button
                  size="xs"
                  variant="outline"
                  data-testid="context-drawer-open-exam"
                  className="h-6 shrink-0 px-2 text-[11px] whitespace-nowrap"
                  onClick={() => {
                    const targetExamId = resolvedDrawerQuestion.examId;
                    const targetQuestionId = drawerQuestion.questionId;
                    closeRightPanel();
                    navigate({
                      view: 'exam',
                      examId: targetExamId,
                      questionId: targetQuestionId,
                    });
                  }}
                >
                  {locale === 'en' ? 'Open Exam' : '前往原卷'}
                  <ArrowUpRight className="h-3 w-3 shrink-0" />
                </Button>
              )}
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
            ) : drawerQuestion ? (
              <DrawerQuestionPreview key={drawerEntryKey ?? drawerQuestion.questionId} payload={drawerQuestion} />
            ) : (
              <div className="rounded-xl border border-dashed border-border-strong bg-surface-subtle/40 p-6 text-center space-y-3">
                <BookOpen className="mx-auto h-7 w-7 text-muted-foreground" />
                <div className="text-sm font-semibold text-foreground">
                  {locale === 'en' ? 'No source concept selected' : '尚未选中溯源知识点'}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {locale === 'en'
                    ? 'Click any bilingual term, prerequisite link, exam concept tag, or AI reference pill to inspect the original knowledge card without leaving your current view.'
                    : '点击正文中的双语术语、先修知识链接、题目关联考点，或 AI 回复顶部的「参考笔记」标签，即可在此不离场预览原知识卡。'}
                </p>
                {seedConceptRecord && (
                  <Button
                    type="button"
                    size="xs"
                    variant="soft"
                    onClick={() => openConceptDrawer(seedConceptRecord.concept.id)}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    {locale === 'en'
                      ? `Open current context: ${seedConceptRecord.concept.titleEn}`
                      : `查看当前语境：${seedConceptRecord.concept.titleZh}`}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* TabPanel 2: Unified Concept & Excerpt Annotations (kept mounted across tab switches!) */}
        <div
          role="tabpanel"
          id="sk-tabpanel-annotations"
          aria-labelledby="sk-tab-annotations"
          hidden={!isAnnotationsTab}
          className={cn(
            'min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
            isAnnotationsTab ? 'flex' : 'hidden',
          )}
        >
          <ConceptAnnotationsPanel
            onCollapseForLocate={() => setCollapsedForLocate(true)}
          />
        </div>

        {/* TabPanel 3: AI Tutor (kept mounted across tab switches so chat messages never reset!) */}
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
    </>
  );
}
