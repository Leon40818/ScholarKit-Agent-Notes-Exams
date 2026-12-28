import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  Bookmark,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  Filter,
  Flag,
  GraduationCap,
  LayoutDashboard,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  Network,
  Pin,
  PinOff,
  Search,
  Sparkles,
  Sun,
  Type,
  Upload,
  X,
} from 'lucide-react';
import type { LanguageMode, MasteryStatus, ReadingMode } from '@schema/index';
import { useStudy, type MasteryFilter } from '@/engine/study-context';
import { hasQuestionAnswer } from '@/components/exam/grading';
import { bindAndSaveProgressFile, importProgressFromFile } from '@/engine/sync';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { MediaSplitLayout } from '@/components/study/MediaInspector';
import {
  MASTERY_LEVELS,
  MASTERY_STATUS_META,
  computeMasterySummary,
} from '@/lib/mastery';
import { cn } from '@/lib/utils';

const STATUS_DOT: Record<MasteryStatus, string> = {
  unassessed: MASTERY_STATUS_META.unassessed.dotClass,
  level_1: MASTERY_STATUS_META.level_1.dotClass,
  level_2: MASTERY_STATUS_META.level_2.dotClass,
  level_3: MASTERY_STATUS_META.level_3.dotClass,
  level_4: MASTERY_STATUS_META.level_4.dotClass,
  level_5: MASTERY_STATUS_META.level_5.dotClass,
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    isPortable,
    courses,
    activeCourse,
    selectCourse,
    route,
    navigate,
    theme,
    toggleTheme,
    fontPreset,
    setFontPreset,
    readingMode,
    setReadingMode,
    languageMode,
    setLanguageMode,
    clozeEnabled,
    toggleClozeEnabled,
    triggerRevealAllCloze,
    triggerHideAllCloze,
    headerPinned,
    toggleHeaderPinned,
    focusMode,
    toggleFocusMode,
    masteryFilter,
    setMasteryFilter,
    matchesMasteryFilter,
    getConceptStatus,
    isConceptFlagged,
    isConceptCollected,
    flaggedConceptIds,
    collectedConceptIds,
    dueFsrsCards,
    wrongItems,
    examDrafts,
    readingPositions,
    durableStorageGranted,
    drawerOpen,
    rightPanelTab,
    openAiTutor,
    inspectedMedia,
    inspectorDock,
    setCommandOpen,
    reloadStorage,
    toastMessage,
    showToast,
  } = useStudy();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolledDown, setScrolledDown] = useState(false);
  const [scrollPct, setScrollPct] = useState(0);
  const [headerHovered, setHeaderHovered] = useState(false);
  const [activeTocId, setActiveTocId] = useState<string | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const flagJumpIdxRef = useRef<number>(-1);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const unresolvedWrongCount = wrongItems.filter((w) => !w.resolved).length;
  const activeModule =
    route.view === 'module'
      ? activeCourse.modules.find((m) => m.meta.id === route.moduleId)
      : undefined;

  const moduleMasterySummary = useMemo(() => {
    const ids = activeModule ? activeModule.conceptIds : Object.keys(activeCourse.concepts);
    return computeMasterySummary(ids.map((id) => getConceptStatus(id)));
  }, [activeModule, activeCourse.concepts, getConceptStatus]);

  const moduleFlaggedIds = useMemo(
    () => (activeModule ? activeModule.conceptIds.filter((id) => isConceptFlagged(id)) : []),
    [activeModule, isConceptFlagged],
  );

  const moduleFlaggedCount = activeModule ? moduleFlaggedIds.length : flaggedConceptIds.length;
  const moduleCollectedCount = useMemo(
    () =>
      activeModule
        ? activeModule.conceptIds.filter((id) => isConceptCollected(id)).length
        : collectedConceptIds.length,
    [activeModule, isConceptCollected, collectedConceptIds.length],
  );

  useEffect(() => {
    flagJumpIdxRef.current = -1;
  }, [activeModule?.meta.id]);

  const jumpToFlaggedConcept = (direction: 'prev' | 'next') => {
    if (moduleFlaggedIds.length === 0) return;
    const activeCid =
      activeTocId && activeTocId.startsWith('concept-')
        ? activeTocId.slice('concept-'.length)
        : null;
    const currentFromToc = activeCid ? moduleFlaggedIds.indexOf(activeCid) : -1;
    const baseIdx = currentFromToc >= 0 ? currentFromToc : flagJumpIdxRef.current;

    let nextIdx: number;
    if (baseIdx < 0) {
      nextIdx = direction === 'next' ? 0 : moduleFlaggedIds.length - 1;
    } else if (direction === 'next') {
      nextIdx = (baseIdx + 1) % moduleFlaggedIds.length;
    } else {
      nextIdx = (baseIdx - 1 + moduleFlaggedIds.length) % moduleFlaggedIds.length;
    }

    flagJumpIdxRef.current = nextIdx;
    const targetCid = moduleFlaggedIds[nextIdx];
    const targetDomId = `concept-${targetCid}`;
    setActiveTocId(targetDomId);

    const scrollTarget = () => {
      document.getElementById(targetDomId)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    };

    if (masteryFilter !== 'all' && masteryFilter !== 'flagged') {
      setMasteryFilter('all');
      requestAnimationFrame(() => setTimeout(scrollTarget, 45));
    } else {
      scrollTarget();
    }
  };

  // Scroll progress + compact top-bar auto-collapse past 72px (re-expandable on top hover!)
  useEffect(() => {
    const onScroll = () => {
      const y = Math.max(0, window.scrollY);
      const docH = document.documentElement.scrollHeight - window.innerHeight;
      setScrollPct(docH > 0 ? Math.min(100, Math.round((y / docH) * 100)) : 0);
      setScrolledDown(y > 72);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [route.view, activeModule?.meta.id]);

  // Close mobile drawer on Escape before any underlying split inspector receives it
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') return;
      e.preventDefault();
      setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  // IntersectionObserver ScrollSpy for Right TOC Rail
  useEffect(() => {
    if (!activeModule) {
      setActiveTocId(null);
      return;
    }
    const elements = activeModule.toc
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          setActiveTocId(visible[0].target.id);
        }
      },
      { rootMargin: '-72px 0px -65% 0px', threshold: 0.05 },
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [activeModule, masteryFilter, readingMode]);

  const openHeaderOnHover = () => {
    if (hoverCloseTimerRef.current) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
    setHeaderHovered(true);
  };

  const closeHeaderWithGrace = () => {
    if (hoverCloseTimerRef.current) {
      window.clearTimeout(hoverCloseTimerRef.current);
    }
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setHeaderHovered(false);
    }, 240);
  };

  const handleSaveBackup = async () => {
    const res = await bindAndSaveProgressFile();
    showToast(res.message);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await importProgressFromFile(file);
    if (res.ok) await reloadStorage();
    showToast(res.message);
    e.target.value = '';
  };

  const isExamFullScreen = route.view === 'exam';
  const isAppShellSplit =
    !isExamFullScreen && Boolean(inspectedMedia && inspectorDock !== 'fullscreen');
  const isHeaderCollapsed =
    !isExamFullScreen &&
    !isAppShellSplit &&
    route.view === 'module' &&
    scrolledDown &&
    !headerPinned &&
    !headerHovered;

  const sidebarContent = (
    <div className="flex h-full flex-col">
      {/* Brand / Course Switcher */}
      <div className="border-b border-border px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              navigate({ view: 'dashboard' });
              setMobileMenuOpen(false);
            }}
            className="flex items-center gap-2 text-left cursor-pointer"
          >
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <GraduationCap className="h-4 w-4" />
            </span>
            <div>
              <div className="text-sm font-semibold tracking-tight text-foreground leading-none">
                ScholarKit
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">
                {isPortable ? '便携离线学习包' : '课程笔记与刷题台'}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden rounded-md p-1 text-muted-foreground hover:bg-surface-subtle cursor-pointer"
            aria-label="关闭侧栏"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {courses.length > 1 && (
          <select
            value={activeCourse.meta.id}
            onChange={(e) => selectCourse(e.target.value)}
            aria-label="切换课程"
            className="mt-3 w-full rounded-md border border-border bg-surface-subtle px-2.5 py-1.5 text-xs text-foreground"
          >
            {courses.map((c) => (
              <option key={c.meta.id} value={c.meta.id}>
                {c.meta.code ? `${c.meta.code} · ` : ''}
                {c.meta.title.zh}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Navigation Sections */}
      <nav aria-label="课程导航" className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        <div className="space-y-0.5">
          <NavItem
            active={route.view === 'dashboard'}
            icon={LayoutDashboard}
            label="课程总控看板"
            onClick={() => {
              navigate({ view: 'dashboard' });
              setMobileMenuOpen(false);
            }}
          />
          <NavItem
            active={route.view === 'collections'}
            icon={Bookmark}
            label="我的收藏夹"
            badge={collectedConceptIds.length > 0 ? String(collectedConceptIds.length) : undefined}
            badgeVariant="primary"
            flaggedCount={flaggedConceptIds.length}
            onClick={() => {
              navigate({ view: 'collections' });
              setMobileMenuOpen(false);
            }}
          />
          <NavItem
            active={route.view === 'flashcards'}
            icon={Sparkles}
            label="FSRS 间隔复习"
            badge={dueFsrsCards.length > 0 ? String(dueFsrsCards.length) : undefined}
            badgeVariant="primary"
            onClick={() => {
              navigate({ view: 'flashcards' });
              setMobileMenuOpen(false);
            }}
          />
          <NavItem
            active={route.view === 'errors'}
            icon={AlertOctagon}
            label="错题与薄弱本"
            badge={unresolvedWrongCount > 0 ? String(unresolvedWrongCount) : undefined}
            badgeVariant="core"
            onClick={() => {
              navigate({ view: 'errors' });
              setMobileMenuOpen(false);
            }}
          />
          <NavItem
            active={route.view === 'graph'}
            icon={Network}
            label="先修知识图谱"
            onClick={() => {
              navigate({ view: 'graph' });
              setMobileMenuOpen(false);
            }}
          />
        </div>

        {activeCourse.modules.length > 0 && (
          <div>
            <p className="px-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground">
              课程讲义 ({activeCourse.modules.length})
            </p>
            <div className="space-y-0.5">
              {activeCourse.modules.map((mod) => {
                const modSummary = computeMasterySummary(
                  mod.conceptIds.map((id) => getConceptStatus(id)),
                );
                const readPos = readingPositions[mod.meta.id];
                const active = route.view === 'module' && route.moduleId === mod.meta.id;
                return (
                  <button
                    key={mod.meta.id}
                    type="button"
                    onClick={() => {
                      navigate({ view: 'module', moduleId: mod.meta.id });
                      setMobileMenuOpen(false);
                    }}
                    title={`已熟练(4–5分) ${modSummary.proficient}/${mod.conceptIds.length} · 综合熟练度 ${modSummary.weightedPct}%`}
                    className={cn(
                      'flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
                      active
                        ? 'bg-primary-soft text-primary font-medium'
                        : 'text-foreground/85 hover:bg-surface-subtle',
                    )}
                  >
                    <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-75" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{mod.meta.title.zh}</div>
                      <div className="mt-0.5 flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                        <span>
                          {mod.meta.week ? `Week ${mod.meta.week}` : `Ch.${mod.meta.order}`}
                          {readPos && readPos.scrollPct >= 5 ? ` · 已读 ${readPos.scrollPct}%` : ''}
                        </span>
                        <span>
                          {modSummary.proficient}/{mod.conceptIds.length}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeCourse.exams.length > 0 && (
          <div>
            <p className="px-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground">
              模拟考试与题库 ({activeCourse.exams.length})
            </p>
            <div className="space-y-0.5">
              {activeCourse.exams.map((exam) => {
                const active =
                  route.view === 'exam' &&
                  route.examId === exam.id &&
                  !route.customQuestions;
                const draft = examDrafts[exam.id];
                const draftAnswered = draft
                  ? exam.questions.filter((q) => hasQuestionAnswer(q, draft.responses[q.id])).length
                  : 0;
                return (
                  <button
                    key={exam.id}
                    type="button"
                    onClick={() => {
                      navigate({ view: 'exam', examId: exam.id });
                      setMobileMenuOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
                      active
                        ? 'bg-primary-soft text-primary font-medium'
                        : 'text-foreground/85 hover:bg-surface-subtle',
                    )}
                  >
                    <FileCheck2 className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-75" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate">{exam.title}</span>
                        {draft && (
                          <span className="shrink-0 rounded bg-sem-warn-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-sem-warn tabular-nums">
                            进行中 {draftAnswered}/{exam.questions.length}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                        {exam.questions.length} 题 · {exam.totalMarks} 分 · {exam.timeLimitMinutes} 分钟
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      {/* Bottom Persistence Controls */}
      <div className="border-t border-border p-3 space-y-2">
        <div
          data-testid="storage-status-badge"
          className="flex items-center gap-1.5 px-0.5 text-[11px] text-muted-foreground"
          title="同一设备与同一域名下自动持久化学习状态、阅读位置与未完刷题进度"
        >
          <span
            className={cn(
              'h-2 w-2 shrink-0 rounded-full',
              typeof window !== 'undefined' && window.location.protocol === 'file:'
                ? 'bg-sem-warn'
                : 'bg-sem-ok',
            )}
          />
          <span className="truncate">
            {typeof window !== 'undefined' && window.location.protocol === 'file:'
              ? '离线文件模式 · 建议定期备份'
              : durableStorageGranted
                ? '本设备浏览器已启用持久存储'
                : '本设备浏览器自动持久保存'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="xs"
            variant="outline"
            className="flex-1"
            onClick={() => void handleSaveBackup()}
            title="导出或绑定本地 JSON 进度文件"
          >
            <Download className="h-3.5 w-3.5" />
            备份进度
          </Button>
          <Button
            size="xs"
            variant="outline"
            className="flex-1"
            onClick={() => fileInputRef.current?.click()}
            title="从本地 JSON 恢复学习记录"
          >
            <Upload className="h-3.5 w-3.5" />
            导入
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
        </div>
      </div>
    </div>
  );

  return (
    <div
      className={cn(
        'bg-background text-foreground',
        isAppShellSplit ? 'flex h-[100dvh] flex-col overflow-hidden' : 'min-h-screen',
        !isExamFullScreen && 'sk-drawer-aware-main',
      )}
    >
      {/* Top Edge Hover Sensor + Reading Progress Indicator + Auto-Collapse Header */}
      {!isExamFullScreen && (
        <>
          {/* Always-present top hover sensor & progress bar when header is collapsed */}
          <div
            data-testid="top-hover-zone"
            onMouseEnter={openHeaderOnHover}
            className="no-print fixed top-0 left-0 sk-drawer-aware-fixed-top z-40 h-6 pointer-events-auto"
            style={{ pointerEvents: isHeaderCollapsed ? 'auto' : 'none' }}
          >
            {route.view === 'module' && (
              <div className="h-[2.5px] w-full bg-border/40">
                <div
                  className="h-full bg-primary transition-[width] duration-150"
                  style={{ width: `${scrollPct}%` }}
                />
              </div>
            )}
            {isHeaderCollapsed && (
              <div className="flex justify-center pt-0.5">
                <button
                  type="button"
                  onClick={openHeaderOnHover}
                  aria-label="悬停或点击展开顶部工具栏"
                  className="group inline-flex items-center gap-1.5 rounded-b-lg border border-t-0 border-border-strong/70 bg-surface/92 px-3 py-0.5 text-[10px] font-medium text-muted-foreground shadow-sm backdrop-blur-md hover:text-primary transition-colors cursor-pointer"
                >
                  <span className="h-1 w-6 rounded-full bg-border-strong group-hover:bg-primary transition-colors" />
                  <span>工具栏</span>
                  {clozeEnabled && (
                    <span className="rounded bg-primary-soft px-1 text-[9px] text-primary">挖空</span>
                  )}
                  {masteryFilter !== 'all' && (
                    <span className="rounded bg-sem-warn-soft px-1 text-[9px] text-sem-warn">已筛</span>
                  )}
                </button>
              </div>
            )}
          </div>

          <header
            onMouseEnter={openHeaderOnHover}
            onMouseLeave={closeHeaderWithGrace}
            className={cn(
              'no-print fixed top-0 left-0 sk-drawer-aware-fixed-top z-40 h-12 border-b border-border bg-surface/94 backdrop-blur-md transition-transform duration-200 focus-within:translate-y-0',
              isHeaderCollapsed ? '-translate-y-full shadow-none' : 'translate-y-0 shadow-xs',
            )}
          >
            {/* Subtle reading progress bar along bottom edge of open header in module view */}
            {route.view === 'module' && (
              <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] bg-transparent">
                <div
                  className="h-full bg-primary/70 transition-[width] duration-150"
                  style={{ width: `${scrollPct}%` }}
                />
              </div>
            )}

            <div className="flex h-full items-center justify-between gap-2 px-3 sm:px-4">
              {/* Left: Mobile menu + Course title */}
              <div className="flex items-center gap-2 min-w-0">
                <Button
                  size="icon"
                  variant="ghost"
                  className="lg:hidden shrink-0"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label="打开课程菜单"
                >
                  <Menu className="h-4 w-4" />
                </Button>
                <span
                  className={cn(
                    'hidden truncate text-xs font-medium text-muted-foreground max-w-[165px]',
                    !drawerOpen && 'xl:inline-block',
                  )}
                >
                  {activeCourse.meta.code ? `${activeCourse.meta.code} · ` : ''}
                  {activeCourse.meta.title.zh}
                </span>
              </div>

              {/* Center: Module Study Controls (Density + Global Cloze + Mastery Filter + Language) */}
              {route.view === 'module' && (
                <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto py-1">
                  {/* View Density */}
                  <div
                    role="group"
                    aria-label="视图密度切换"
                    className="inline-flex shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5 text-xs"
                  >
                    {(
                      [
                        ['study', '精读'],
                        ['cram', '速记'],
                      ] as Array<[ReadingMode, string]>
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setReadingMode(m)}
                        className={cn(
                          'rounded-md px-2 py-0.5 transition-colors whitespace-nowrap cursor-pointer',
                          readingMode === m
                            ? 'bg-surface font-medium text-primary shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {/* Global All-Cards Cloze Switch + Reveal/Hide */}
                  <div className="inline-flex shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={toggleClozeEnabled}
                      title="全局开关本页全部卡片挖空（快捷键 Alt+C）"
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md px-2 py-0.5 whitespace-nowrap transition-colors cursor-pointer',
                        clozeEnabled
                          ? 'bg-primary text-primary-foreground font-medium shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {clozeEnabled ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                      全部挖空
                    </button>
                    {clozeEnabled && (
                      <>
                        <button
                          type="button"
                          onClick={triggerRevealAllCloze}
                          title="揭晓全部已遮蔽挖空"
                          className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-surface hover:text-foreground whitespace-nowrap cursor-pointer"
                        >
                          全揭晓
                        </button>
                        <button
                          type="button"
                          onClick={triggerHideAllCloze}
                          title="重新遮蔽全部挖空"
                          className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-surface hover:text-foreground whitespace-nowrap cursor-pointer"
                        >
                          全重遮
                        </button>
                      </>
                    )}
                  </div>

                  {/* Mastery Status Filter */}
                  <div className="relative inline-flex shrink-0 items-center">
                    <Filter
                      className={cn(
                        'pointer-events-none absolute left-2 h-3 w-3',
                        masteryFilter !== 'all' ? 'text-primary' : 'text-muted-foreground',
                      )}
                    />
                    <select
                      value={masteryFilter}
                      onChange={(e) => setMasteryFilter(e.target.value as MasteryFilter)}
                      aria-label="按知识点熟练度过滤"
                      className={cn(
                        'h-7 rounded-lg border pl-6 pr-2 text-xs transition-colors cursor-pointer focus:border-primary focus:outline-none',
                        masteryFilter !== 'all'
                          ? 'border-primary/50 bg-primary-soft/60 text-primary font-medium'
                          : 'border-border bg-surface-subtle text-foreground',
                      )}
                    >
                      <option value="all">全部 ({moduleMasterySummary.total})</option>
                      <option value="flagged">已标旗 ({moduleFlaggedCount})</option>
                      <option value="collected">已收藏 ({moduleCollectedCount})</option>
                      <option value="weak">薄弱: 1–3分 ({moduleMasterySummary.weak})</option>
                      <option value="proficient">
                        已熟练: 4–5分 ({moduleMasterySummary.proficient})
                      </option>
                      {MASTERY_LEVELS.map((lv) => (
                        <option key={lv.status} value={lv.status}>
                          {lv.scoreLabel} ({moduleMasterySummary.counts[lv.status]})
                        </option>
                      ))}
                      <option value="unassessed">
                        未评估 ({moduleMasterySummary.counts.unassessed})
                      </option>
                    </select>
                  </div>

                  {/* Language Lens */}
                  <div
                    role="group"
                    aria-label="双语视角切换"
                    className="hidden md:inline-flex shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5 text-xs"
                  >
                    {(
                      [
                        ['en', '纯英'],
                        ['en_zh', '英+中'],
                        ['split', '双栏'],
                        ['zh', '中文'],
                      ] as Array<[LanguageMode, string]>
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setLanguageMode(m)}
                        className={cn(
                          'rounded-md px-2 py-0.5 transition-colors whitespace-nowrap cursor-pointer',
                          languageMode === m
                            ? 'bg-surface font-medium text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Right Utilities */}
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  size="xs"
                  variant={drawerOpen && rightPanelTab === 'ai' ? 'soft' : 'outline'}
                  data-testid="open-ai-tutor-btn"
                  onClick={() => openAiTutor()}
                  title="打开 AI 助教侧边栏"
                  className={cn(
                    'gap-1',
                    drawerOpen && rightPanelTab === 'ai'
                      ? 'border border-primary/40 font-medium text-primary ring-1 ring-primary/25'
                      : 'text-primary hover:border-primary/40 hover:bg-primary-soft/50',
                  )}
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">AI 助教</span>
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setCommandOpen(true)}
                  className="gap-1.5 text-muted-foreground"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">检索</span>
                  <kbd className="hidden sm:inline rounded border border-border bg-surface-subtle px-1 font-mono text-[10px]">
                    ⌘K
                  </kbd>
                </Button>
                {route.view === 'module' && (
                  <Button
                    size="icon"
                    variant={headerPinned ? 'soft' : 'ghost'}
                    onClick={toggleHeaderPinned}
                    title={headerPinned ? '取消钉住（滚动自动收起，顶部悬停展开）' : '钉住顶部工具栏常驻显示'}
                    aria-label="切换钉住顶部工具栏"
                  >
                    {headerPinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
                  </Button>
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => setFontPreset(fontPreset === 'sans' ? 'serif' : 'sans')}
                  title={fontPreset === 'sans' ? '切换出版衬线字体' : '切换现代无衬线字体'}
                  aria-label="切换字体风格"
                >
                  <Type className="h-4 w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="hidden lg:inline-flex"
                  onClick={toggleFocusMode}
                  title={focusMode ? '退出专注模式' : '开启专注阅读模式'}
                  aria-label="切换专注模式"
                >
                  {focusMode ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={toggleTheme}
                  title={theme === 'dark' ? '切换到浅色纸墨主题' : '切换到深色石板主题'}
                  aria-label="切换明暗主题"
                >
                  {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </Button>
              </div>
            </div>
          </header>
        </>
      )}

      {/* Body Grid */}
      {isExamFullScreen ? (
        <main className="min-h-[100dvh]">{children}</main>
      ) : (
        <div
          className={cn(
            'flex pt-12',
            isAppShellSplit ? 'flex-1 min-h-0 overflow-hidden' : 'min-h-screen',
          )}
        >
          {/* Desktop Left Sidebar */}
          {!focusMode && (
            <aside
              className={cn(
                'no-print hidden lg:block w-64 shrink-0 border-r border-border bg-surface/65',
                isAppShellSplit
                  ? 'h-full overflow-hidden'
                  : 'sticky top-12 h-[calc(100dvh-3rem)]',
              )}
            >
              {sidebarContent}
            </aside>
          )}

          {/* Mobile Drawer Sidebar */}
          {mobileMenuOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="课程导航菜单"
              className="no-print fixed inset-0 z-50 flex lg:hidden"
            >
              <div
                className="fixed inset-0 bg-black/40"
                onClick={() => setMobileMenuOpen(false)}
              />
              <aside className="relative z-10 w-72 bg-surface shadow-2xl overscroll-contain">
                {sidebarContent}
              </aside>
            </div>
          )}

          {/* Primary Content Column with Zero-Unmount Non-Blocking Split Media Inspector */}
          <MediaSplitLayout active={!isExamFullScreen} className="flex-1 min-w-0 min-h-0">
            <main
              className={cn(
                'min-w-0 flex-1 px-4 sm:px-8',
                isAppShellSplit ? 'py-6' : 'py-7',
              )}
            >
              {children}
            </main>
          </MediaSplitLayout>

          {/* Desktop Right TOC Rail with Live ScrollSpy & Mastery Summary */}
          {!focusMode && !isAppShellSplit && !drawerOpen && activeModule && (
            <aside className="no-print hidden xl:block w-60 shrink-0 border-l border-border/70 px-4 py-6 sticky top-12 h-[calc(100dvh-3rem)] overflow-y-auto sk-scroll-pane">
              <div
                data-testid="toc-mastery-box"
                className="mb-4 rounded-lg border border-border bg-surface-subtle/60 p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-foreground">本章熟练度</span>
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {moduleMasterySummary.proficient}/{moduleMasterySummary.total}
                  </span>
                </div>
                <Progress
                  value={moduleMasterySummary.weightedPct}
                  indicatorClassName="bg-sem-ok"
                />
                <div className="flex items-center justify-between text-[10px] text-muted-foreground tabular-nums">
                  <span>4–5分达标 · 综合 {moduleMasterySummary.weightedPct}%</span>
                  {moduleMasterySummary.avgScore !== null && (
                    <span className="font-mono font-medium text-foreground">
                      均分 {moduleMasterySummary.avgScore.toFixed(1)}/5
                    </span>
                  )}
                </div>
                {moduleMasterySummary.weak > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setMasteryFilter(masteryFilter === 'weak' ? 'all' : 'weak')
                    }
                    className="text-[11px] font-medium text-sem-core hover:underline cursor-pointer"
                  >
                    {masteryFilter === 'weak'
                      ? '✓ 正只看薄弱项（点击恢复）'
                      : `筛出 ${moduleMasterySummary.weak} 个薄弱项 (1–3分) →`}
                  </button>
                )}
                {moduleFlaggedIds.length > 0 && (
                  <div
                    data-testid="toc-flag-nav"
                    className="mt-1.5 flex items-center justify-between gap-1 border-t border-border/70 pt-2"
                  >
                    <button
                      type="button"
                      data-testid="toc-flag-filter-toggle"
                      onClick={() =>
                        setMasteryFilter(masteryFilter === 'flagged' ? 'all' : 'flagged')
                      }
                      className={cn(
                        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer tabular-nums',
                        masteryFilter === 'flagged'
                          ? 'bg-sem-warn text-white dark:text-background'
                          : 'bg-sem-warn-soft text-sem-warn hover:opacity-85',
                      )}
                      title={
                        masteryFilter === 'flagged'
                          ? '点击取消只看已标旗'
                          : '点击仅显示本章已标旗知识点'
                      }
                    >
                      <Flag className="h-2.5 w-2.5 fill-current" />
                      已标旗 ({moduleFlaggedIds.length})
                    </button>
                    <div className="inline-flex items-center gap-0.5">
                      <button
                        type="button"
                        data-testid="toc-flag-prev"
                        onClick={() => jumpToFlaggedConcept('prev')}
                        title="跳转到上一个已标旗知识点"
                        className="inline-flex items-center gap-0.5 rounded border border-border bg-surface px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:border-sem-warn/50 hover:text-sem-warn transition-colors cursor-pointer"
                      >
                        <ChevronUp className="h-3 w-3" />
                        上一旗
                      </button>
                      <button
                        type="button"
                        data-testid="toc-flag-next"
                        onClick={() => jumpToFlaggedConcept('next')}
                        title="跳转到下一个已标旗知识点"
                        className="inline-flex items-center gap-0.5 rounded border border-border bg-surface px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:border-sem-warn/50 hover:text-sem-warn transition-colors cursor-pointer"
                      >
                        下一旗
                        <ChevronDown className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <p className="text-[11px] font-semibold text-muted-foreground mb-2.5">
                本页大纲与掌握状态
              </p>
              <ul className="space-y-1 text-xs">
                {activeModule.toc.map((item) => {
                  const status = item.conceptId ? getConceptStatus(item.conceptId) : null;
                  const itemFlagged = item.conceptId ? isConceptFlagged(item.conceptId) : false;
                  const isActive = activeTocId === item.id;
                  const dimmed =
                    Boolean(item.conceptId) &&
                    masteryFilter !== 'all' &&
                    !matchesMasteryFilter(item.conceptId!, masteryFilter);
                  return (
                    <li key={item.id} className={item.level === 3 ? 'pl-2' : ''}>
                      <a
                        href={`#${item.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          document
                            .getElementById(item.id)
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className={cn(
                          'flex items-start gap-2 rounded-r border-l-2 py-1 pl-2 pr-1 transition-colors',
                          isActive
                            ? 'border-primary bg-primary-soft/45 font-medium text-primary'
                            : 'border-transparent text-muted-foreground hover:text-foreground',
                          dimmed && 'opacity-35',
                        )}
                      >
                        {status && (
                          <span
                            className={cn(
                              'mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full',
                              STATUS_DOT[status],
                            )}
                          />
                        )}
                        <span className="min-w-0 flex-1 leading-snug">{item.text}</span>
                        {itemFlagged && (
                          <Flag
                            aria-label="已标旗"
                            className="mt-0.5 h-3 w-3 shrink-0 text-sem-warn fill-current"
                          />
                        )}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </aside>
          )}
        </div>
      )}

      {/* Non-intrusive Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-5 right-5 z-50 rounded-lg border border-border-strong bg-foreground px-3.5 py-2 text-xs font-medium text-background shadow-lg"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}

function NavItem({
  active,
  icon: Icon,
  label,
  badge,
  badgeVariant = 'neutral',
  flaggedCount,
  onClick,
}: {
  active: boolean;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  badge?: string;
  badgeVariant?: 'primary' | 'core' | 'neutral';
  flaggedCount?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors cursor-pointer',
        active
          ? 'bg-primary-soft text-primary font-medium'
          : 'text-foreground/85 hover:bg-surface-subtle',
      )}
    >
      <span className="flex items-center gap-2">
        <Icon className="h-3.5 w-3.5 shrink-0" />
        {label}
      </span>
      <span className="flex items-center gap-1 shrink-0">
        {flaggedCount !== undefined && flaggedCount > 0 && (
          <span
            title={`已标旗 ${flaggedCount} 个知识点`}
            className="inline-flex items-center gap-0.5 rounded-full border border-sem-warn/30 bg-sem-warn-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-sem-warn tabular-nums"
          >
            <Flag className="h-2.5 w-2.5 fill-current" />
            {flaggedCount}
          </span>
        )}
        {badge && <Badge variant={badgeVariant}>{badge}</Badge>}
      </span>
    </button>
  );
}
