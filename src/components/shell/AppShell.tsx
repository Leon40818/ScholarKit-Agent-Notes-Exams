import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertOctagon,
  BarChart3,
  Bookmark,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Database,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  Filter,
  Flag,
  FolderOpen,
  GraduationCap,
  HardDrive,
  Keyboard,
  Languages,
  LayoutDashboard,
  Maximize2,
  Menu,
  Minimize2,
  Moon,
  Network,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  PinOff,
  Search,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { LanguageMode, MasteryStatus, ReadingMode } from '@schema/index';
import { useConceptFilter, useStudy } from '@/engine/study-context';
import { hasQuestionAnswer } from '@/components/exam/grading';
import { importProgressFromFile } from '@/engine/sync';
import { useAnchoredPopover } from '@/hooks/useAnchoredPopover';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { MediaSplitLayout } from '@/components/study/MediaInspector';
import { AppearanceDialog } from '@/components/shell/AppearanceDialog';
import {
  ExportCenterDialog,
  type ExportCenterDialogTab,
} from '@/components/shell/ExportCenterDialog';
import { ShortcutHelpDialog } from '@/components/shell/ShortcutHelpDialog';
import { DEFAULT_CONCEPT_FILTER, cloneConceptFilter } from '@/lib/concept-filter';
import { FLAG_COLORS, FLAG_META, type FlagColor } from '@/lib/flags';
import { getLocaleDescriptor, useI18n, type UiLocale } from '@/lib/i18n';
import {
  MASTERY_STATUS_META,
  computeMasterySummary,
} from '@/lib/mastery';
import {
  formatShortcutCombo,
  isShortcutBlockedTarget,
  matchesShortcutEvent,
  useShortcutBindings,
} from '@/lib/shortcuts';
import { cn } from '@/lib/utils';

const STATUS_DOT: Record<MasteryStatus, string> = {
  unassessed: MASTERY_STATUS_META.unassessed.dotClass,
  level_1: MASTERY_STATUS_META.level_1.dotClass,
  level_2: MASTERY_STATUS_META.level_2.dotClass,
  level_3: MASTERY_STATUS_META.level_3.dotClass,
  level_4: MASTERY_STATUS_META.level_4.dotClass,
  level_5: MASTERY_STATUS_META.level_5.dotClass,
};

interface LanguageOptionItem {
  mode: LanguageMode;
  label: string;
  desc: string;
}

const EN_FLAG_LABELS: Record<FlagColor, { label: string; shortLabel: string }> = {
  red: { label: 'Red Flag', shortLabel: 'Red' },
  yellow: { label: 'Yellow Flag', shortLabel: 'Yel' },
  green: { label: 'Green Flag', shortLabel: 'Grn' },
  blue: { label: 'Blue Flag', shortLabel: 'Blu' },
  purple: { label: 'Purple Flag', shortLabel: 'Pur' },
};

function buildLanguageOptions(
  locale: UiLocale,
  t: (key: string) => string,
): LanguageOptionItem[] {
  return [
    {
      mode: 'en',
      label: locale === 'en' ? t('topbar.langEn') : '纯英',
      desc: locale === 'en' ? 'Full English immersive reading' : '全英文沉浸阅读',
    },
    {
      mode: 'en_zh',
      label: locale === 'en' ? t('topbar.langEnZh') : '英+中',
      desc: locale === 'en' ? 'English primary · collapsible Chinese' : '英文主读 · 中文折叠',
    },
    {
      mode: 'split',
      label: locale === 'en' ? t('topbar.langSplit') : '双栏',
      desc: locale === 'en' ? 'Side-by-side bilingual layout' : '中英对照并排阅读',
    },
    {
      mode: 'zh',
      label: locale === 'en' ? t('topbar.langZh') : '中文',
      desc: locale === 'en' ? 'Chinese primary · English terms kept' : '中文主读 · 术语保留英文',
    },
  ];
}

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
    uiLocale,
    toggleUiLocale,
    activeThemePreset,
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
    leftSidebarCollapsed,
    rightTocCollapsed,
    viewportTier,
    shouldPushMainForDrawer,
    toggleLeftSidebar,
    toggleRightToc,
    setLeftSidebarCollapsed,
    setRightTocCollapsed,
    shortcutHelpOpen,
    setShortcutHelpOpen,
    toggleShortcutHelp,
    localMountStatus,
    reconnectLocalMount,
    getConceptStatus,
    getConceptFlag,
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
    closeRightPanel,
    inspectedMedia,
    inspectorDock,
    setCommandOpen,
    openExportCenter,
    reloadStorage,
    toastMessage,
    showToast,
  } = useStudy();
  const {
    conceptFilter,
    setConceptFilter,
    resetConceptFilter,
    filterEnabled,
    setFilterEnabled,
    toggleFilterEnabled,
    hasConfiguredFilters,
    isConceptFilterActive,
    activeFilterFacetCount,
    filterBarOpen,
    toggleFilterBar,
    matchesConceptFilter,
  } = useConceptFilter();

  const { locale, t, pickText } = useI18n();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [scrolledDown, setScrolledDown] = useState(false);
  const [scrollPct, setScrollPct] = useState(0);
  const [headerHovered, setHeaderHovered] = useState(false);
  const [activeTocId, setActiveTocId] = useState<string | null>(null);
  const [reconnectBannerDismissed, setReconnectBannerDismissed] = useState(false);
  const [reconnectingLocal, setReconnectingLocal] = useState(false);
  const [exportForcedTab, setExportForcedTab] = useState<ExportCenterDialogTab | null>(null);
  const { bindings: shortcutBindings } = useShortcutBindings();

  const languageOptions = useMemo(() => buildLanguageOptions(locale, t), [locale, t]);
  const activeLocaleDesc = getLocaleDescriptor(uiLocale);
  const activePresetName = pickText(activeThemePreset.name);

  const leftSidebarKeyLabel = formatShortcutCombo(shortcutBindings['toggle-left-sidebar']);
  const rightTocKeyLabel = formatShortcutCombo(shortcutBindings['toggle-right-toc']);
  const filterBarKeyLabel = formatShortcutCombo(shortcutBindings['toggle-filter-bar']);
  const cmdPaletteKeyLabel = formatShortcutCombo(shortcutBindings['open-command-palette']);
  const quickSearchKeyLabel = formatShortcutCombo(shortcutBindings['quick-search']);
  const aiTutorKeyLabel = formatShortcutCombo(shortcutBindings['toggle-ai-tutor']);
  const clozeKeyLabel = formatShortcutCombo(shortcutBindings['toggle-cloze']);
  const shortcutHelpKeyLabel = formatShortcutCombo(shortcutBindings['toggle-shortcut-help']);

  const hoverCloseTimerRef = useRef<number | null>(null);
  const flagJumpIdxRef = useRef<number>(-1);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const openExportCenterOnLocalMount = useCallback(() => {
    setExportForcedTab('local_mount');
    openExportCenter('json');
    setMobileMenuOpen(false);
  }, [openExportCenter]);

  const consumeExportForcedTab = useCallback(() => {
    setExportForcedTab(null);
  }, []);

  // Sync html[data-drawer-push] strictly with shouldPushMainForDrawer for responsive CSS gating
  useEffect(() => {
    document.documentElement.setAttribute(
      'data-drawer-push',
      shouldPushMainForDrawer ? 'true' : 'false',
    );
    return () => {
      document.documentElement.removeAttribute('data-drawer-push');
    };
  }, [shouldPushMainForDrawer]);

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
    () => (activeModule ? activeModule.conceptIds.filter((id) => getConceptFlag(id) !== null) : []),
    [activeModule, getConceptFlag],
  );

  const moduleFlagCountsByColor = useMemo(() => {
    const counts: Record<FlagColor, number> = {
      red: 0,
      yellow: 0,
      green: 0,
      blue: 0,
      purple: 0,
    };
    for (const cid of moduleFlaggedIds) {
      const color = getConceptFlag(cid);
      if (color) counts[color]++;
    }
    return counts;
  }, [moduleFlaggedIds, getConceptFlag]);

  const filteredModuleFlaggedIds = useMemo(
    () =>
      isConceptFilterActive
        ? moduleFlaggedIds.filter((cid) => matchesConceptFilter(cid))
        : moduleFlaggedIds,
    [isConceptFilterActive, moduleFlaggedIds, matchesConceptFilter],
  );

  const isWeakFilterActive =
    filterEnabled &&
    ((conceptFilter.mastery.mode === 'comparator' &&
      conceptFilter.mastery.comparator === 'lte' &&
      conceptFilter.mastery.level === 3) ||
      (conceptFilter.mastery.mode === 'levels' &&
        !conceptFilter.mastery.includeUnassessed &&
        (conceptFilter.mastery.selectedLevels?.length ?? 0) === 3 &&
        conceptFilter.mastery.selectedLevels?.[0] === 1 &&
        conceptFilter.mastery.selectedLevels?.[1] === 2 &&
        conceptFilter.mastery.selectedLevels?.[2] === 3));

  useEffect(() => {
    flagJumpIdxRef.current = -1;
  }, [activeModule?.meta.id, filteredModuleFlaggedIds]);

  const handleToggleLeftSidebarClick = useCallback(() => {
    if (focusMode) {
      toggleFocusMode();
      setLeftSidebarCollapsed(false);
      return;
    }
    toggleLeftSidebar();
  }, [focusMode, toggleFocusMode, setLeftSidebarCollapsed, toggleLeftSidebar]);

  const handleToggleRightTocClick = useCallback(() => {
    if (focusMode) {
      toggleFocusMode();
      setRightTocCollapsed(false);
      return;
    }
    toggleRightToc();
  }, [focusMode, toggleFocusMode, setRightTocCollapsed, toggleRightToc]);

  const jumpToFlaggedConcept = (direction: 'prev' | 'next') => {
    const jumpList = filteredModuleFlaggedIds;
    if (jumpList.length === 0) return;
    const activeCid =
      activeTocId && activeTocId.startsWith('concept-')
        ? activeTocId.slice('concept-'.length)
        : null;
    const currentFromToc = activeCid ? jumpList.indexOf(activeCid) : -1;
    const baseIdx = currentFromToc >= 0 ? currentFromToc : flagJumpIdxRef.current;

    let nextIdx: number;
    if (baseIdx < 0) {
      nextIdx = direction === 'next' ? 0 : jumpList.length - 1;
    } else if (direction === 'next') {
      nextIdx = (baseIdx + 1) % jumpList.length;
    } else {
      nextIdx = (baseIdx - 1 + jumpList.length) % jumpList.length;
    }

    flagJumpIdxRef.current = nextIdx;
    const targetCid = jumpList[nextIdx];
    const targetDomId = `concept-${targetCid}`;
    setActiveTocId(targetDomId);

    document.getElementById(targetDomId)?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  // Global keyboard shortcuts (capture phase so route/viewport-aware handling runs cleanly once
  // and never double-fires with StudyProvider bubble-phase fallback listeners).
  const supportsFilterBarView =
    route.view === 'module' || route.view === 'collections' || route.view === 'graph';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (document.querySelector('[data-sk-shortcut-recording="true"]')) return;

      // Toggle AI Tutor drawer (works even when focus is inside right drawer, blocked in inputs)
      if (matchesShortcutEvent(e, shortcutBindings['toggle-ai-tutor'])) {
        if (isShortcutBlockedTarget(e, { allowInDrawer: true })) return;
        e.preventDefault();
        if (drawerOpen && rightPanelTab === 'ai') {
          closeRightPanel();
        } else {
          openAiTutor();
        }
        return;
      }

      // Toggle ShortcutHelpDialog
      if (matchesShortcutEvent(e, shortcutBindings['toggle-shortcut-help'])) {
        if (shortcutHelpOpen) {
          if (isShortcutBlockedTarget(e, { allowWhenDialogOpen: true })) return;
          const otherModal = document.querySelector(
            '[role="dialog"]:not([data-testid="shortcut-help-dialog"]), [role="alertdialog"]',
          );
          if (otherModal) return;
          e.preventDefault();
          setShortcutHelpOpen(false);
          return;
        }
        if (isShortcutBlockedTarget(e)) return;
        e.preventDefault();
        toggleShortcutHelp();
        return;
      }

      // Toggle left sidebar on desktop (>=1280px) or slide-out menu on <1280px
      if (matchesShortcutEvent(e, shortcutBindings['toggle-left-sidebar'])) {
        if (route.view === 'exam' || route.view === 'flashcards') {
          if (!isShortcutBlockedTarget(e)) {
            e.preventDefault();
          }
          return;
        }
        if (viewportTier !== 'desktop') {
          if (mobileMenuOpen) {
            if (isShortcutBlockedTarget(e, { allowWhenDialogOpen: true })) return;
            const modalDialog = document.querySelector(
              '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
            );
            if (modalDialog) return;
            e.preventDefault();
            setMobileMenuOpen(false);
            return;
          }
          if (isShortcutBlockedTarget(e)) return;
          e.preventDefault();
          setMobileMenuOpen(true);
          return;
        }
        if (isShortcutBlockedTarget(e)) return;
        e.preventDefault();
        handleToggleLeftSidebarClick();
        return;
      }

      // Toggle right TOC rail in module view
      if (matchesShortcutEvent(e, shortcutBindings['toggle-right-toc'])) {
        if (isShortcutBlockedTarget(e)) return;
        e.preventDefault();
        if (route.view === 'module') {
          handleToggleRightTocClick();
        }
        return;
      }

      // Toggle Lightroom composable filter bar on filterable views
      if (supportsFilterBarView && matchesShortcutEvent(e, shortcutBindings['toggle-filter-bar'])) {
        if (isShortcutBlockedTarget(e)) return;
        e.preventDefault();
        toggleFilterBar();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    shortcutBindings,
    route.view,
    viewportTier,
    mobileMenuOpen,
    drawerOpen,
    rightPanelTab,
    shortcutHelpOpen,
    supportsFilterBarView,
    closeRightPanel,
    openAiTutor,
    setShortcutHelpOpen,
    toggleShortcutHelp,
    handleToggleLeftSidebarClick,
    handleToggleRightTocClick,
    toggleFilterBar,
  ]);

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

  // Close mobile/tablet drawer on Escape before any underlying split inspector receives it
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
  }, [activeModule, conceptFilter, readingMode]);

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

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await importProgressFromFile(file);
    if (res.ok) await reloadStorage();
    showToast(res.message);
    e.target.value = '';
  };

  const handleReconnectFromBanner = async () => {
    if (reconnectingLocal) return;
    setReconnectingLocal(true);
    try {
      await reconnectLocalMount();
    } finally {
      setReconnectingLocal(false);
    }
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

  const showReconnectBanner =
    localMountStatus.hasStoredHandle &&
    localMountStatus.permissionState !== 'granted' &&
    !reconnectBannerDismissed;

  const isLocalMountedGranted =
    localMountStatus.mounted && localMountStatus.permissionState === 'granted';
  const isLocalPendingPermission =
    localMountStatus.hasStoredHandle && localMountStatus.permissionState !== 'granted';
  const isFileProtocol =
    typeof window !== 'undefined' && window.location.protocol === 'file:';

  const sidebarContent = (
    <div className="flex h-full flex-col sk-safe-bottom">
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
                {isPortable
                  ? locale === 'en'
                    ? 'Portable Offline Study Pack'
                    : '便携离线学习包'
                  : t('nav.brandSubtitle')}
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="xl:hidden inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle cursor-pointer"
            aria-label={t('nav.collapseSidebar')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {courses.length > 1 && (
          <select
            value={activeCourse.meta.id}
            onChange={(e) => selectCourse(e.target.value)}
            aria-label={t('nav.courseSelector')}
            className="mt-3 w-full rounded-md border border-border bg-surface-subtle px-2.5 py-1.5 text-xs text-foreground"
          >
            {courses.map((c) => (
              <option key={c.meta.id} value={c.meta.id}>
                {c.meta.code ? `${c.meta.code} · ` : ''}
                {pickText(c.meta.title)}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Navigation Sections */}
      <nav
        aria-label={locale === 'en' ? 'Course navigation' : '课程导航'}
        className="flex-1 overflow-y-auto px-3 py-3 space-y-5"
      >
        <div className="space-y-0.5">
          <NavItem
            active={route.view === 'dashboard'}
            icon={LayoutDashboard}
            label={t('nav.dashboard')}
            onClick={() => {
              navigate({ view: 'dashboard' });
              setMobileMenuOpen(false);
            }}
          />
          <NavItem
            active={route.view === 'collections'}
            icon={Bookmark}
            label={t('nav.collections')}
            badge={collectedConceptIds.length > 0 ? String(collectedConceptIds.length) : undefined}
            badgeVariant="primary"
            flaggedCount={flaggedConceptIds.length}
            flaggedTitle={
              locale === 'en'
                ? `${flaggedConceptIds.length} flagged concepts`
                : `已标旗 ${flaggedConceptIds.length} 个知识点`
            }
            onClick={() => {
              navigate({ view: 'collections' });
              setMobileMenuOpen(false);
            }}
          />
          <NavItem
            active={route.view === 'flashcards'}
            icon={Sparkles}
            label={t('nav.flashcards')}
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
            label={t('nav.errorsWeakness')}
            badge={unresolvedWrongCount > 0 ? String(unresolvedWrongCount) : undefined}
            badgeVariant="core"
            onClick={() => {
              navigate({ view: 'errors' });
              setMobileMenuOpen(false);
            }}
          />
          <NavItem
            testId="nav-analytics"
            active={route.view === 'analytics'}
            icon={BarChart3}
            iconClassName="h-4 w-4 shrink-0"
            label={t('nav.analytics')}
            onClick={() => {
              navigate({ view: 'analytics' });
              setMobileMenuOpen(false);
            }}
          />
          <NavItem
            active={route.view === 'graph'}
            icon={Network}
            label={t('nav.graph')}
            onClick={() => {
              navigate({ view: 'graph' });
              setMobileMenuOpen(false);
            }}
          />
        </div>

        {activeCourse.modules.length > 0 && (
          <div>
            <p className="px-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground">
              {t('nav.modules')} ({activeCourse.modules.length})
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
                    title={
                      locale === 'en'
                        ? `Proficient (L4–L5) ${modSummary.proficient}/${mod.conceptIds.length} · Overall mastery ${modSummary.weightedPct}%`
                        : `已熟练(4–5分) ${modSummary.proficient}/${mod.conceptIds.length} · 综合熟练度 ${modSummary.weightedPct}%`
                    }
                    className={cn(
                      'flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer',
                      active
                        ? 'bg-primary-soft text-primary font-medium'
                        : 'text-foreground/85 hover:bg-surface-subtle',
                    )}
                  >
                    <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-75" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{pickText(mod.meta.title)}</div>
                      <div className="mt-0.5 flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                        <span>
                          {mod.meta.week ? `Week ${mod.meta.week}` : `Ch.${mod.meta.order}`}
                          {readPos && readPos.scrollPct >= 5
                            ? locale === 'en'
                              ? ` · Read ${readPos.scrollPct}%`
                              : ` · 已读 ${readPos.scrollPct}%`
                            : ''}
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
              {t('nav.exams')} ({activeCourse.exams.length})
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
                            {locale === 'en' ? 'In progress' : '进行中'} {draftAnswered}/
                            {exam.questions.length}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                        {locale === 'en'
                          ? `${exam.questions.length} Qs · ${exam.totalMarks} pts · ${exam.timeLimitMinutes} min`
                          : `${exam.questions.length} 题 · ${exam.totalMarks} 分 · ${exam.timeLimitMinutes} 分钟`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      {/* Bottom Persistence Controls + Live Local File Mount Status Pill */}
      <div className="border-t border-border p-3 space-y-2">
        {/* Compact mobile quick settings row for tools hidden from 390px topbar */}
        <div className="flex sm:hidden items-center gap-1.5 pb-1">
          <Button
            size="xs"
            variant="outline"
            className="flex-1 h-8"
            onClick={() => {
              setMobileMenuOpen(false);
              setAppearanceOpen(true);
            }}
          >
            <Palette className="h-3.5 w-3.5" strokeWidth={1.75} />
            {t('topbar.appearance')}
          </Button>
          <Button
            size="xs"
            variant="outline"
            className="flex-1 h-8"
            onClick={() => {
              setMobileMenuOpen(false);
              toggleShortcutHelp();
            }}
          >
            <Keyboard className="h-3.5 w-3.5" strokeWidth={1.75} />
            {t('topbar.shortcuts')}
          </Button>
        </div>

        <button
          type="button"
          data-testid="storage-status-badge"
          onClick={openExportCenterOnLocalMount}
          className={cn(
            'group flex w-full flex-col gap-1 rounded-xl border px-2.5 py-2 text-left transition-all duration-150 cursor-pointer',
            isLocalMountedGranted
              ? 'border-sem-ok/40 bg-sem-ok-soft/40 hover:border-sem-ok/65 hover:bg-sem-ok-soft/60'
              : isLocalPendingPermission
                ? 'border-sem-warn/45 bg-sem-warn-soft/45 hover:border-sem-warn/70 hover:bg-sem-warn-soft/65'
                : 'border-border bg-surface hover:border-primary/50 hover:bg-surface-subtle/80 shadow-[0_1px_2px_rgba(0,0,0,0.03)]',
          )}
          title={
            durableStorageGranted
              ? locale === 'en'
                ? 'Manage storage mode, local file mount & privacy sync (persistent storage granted)'
                : '点击管理存储方式、本地文件挂载与隐私同步设置（浏览器已授予持久存储）'
              : locale === 'en'
                ? 'Manage storage mode, local file mount & privacy sync'
                : '点击管理存储方式、本地文件挂载与隐私同步设置'
          }
        >
          <div className="flex w-full items-center justify-between gap-1.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <span
                className={cn(
                  'h-2 w-2 shrink-0 rounded-full',
                  isLocalMountedGranted
                    ? 'bg-sem-ok'
                    : isLocalPendingPermission || isFileProtocol
                      ? 'bg-sem-warn'
                      : 'bg-sem-ok',
                )}
              />
              {isLocalMountedGranted || isLocalPendingPermission || isFileProtocol ? (
                <HardDrive
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 transition-colors',
                    isLocalMountedGranted
                      ? 'text-sem-ok'
                      : isLocalPendingPermission || isFileProtocol
                        ? 'text-sem-warn'
                        : 'text-muted-foreground',
                  )}
                  strokeWidth={1.75}
                />
              ) : (
                <Database
                  className="h-3.5 w-3.5 shrink-0 text-primary transition-colors"
                  strokeWidth={1.75}
                />
              )}
              <span className="truncate text-[11.5px] font-semibold leading-tight text-foreground">
                {isLocalMountedGranted
                  ? t('storage.mountedTitle')
                  : isLocalPendingPermission
                    ? t('storage.pendingTitle')
                    : isFileProtocol
                      ? t('storage.offlineTitle')
                      : t('storage.browserTitle')}
              </span>
              {isLocalMountedGranted && localMountStatus.localFileOnlyMode && (
                <span className="shrink-0 rounded bg-primary-soft px-1.5 py-0.5 text-[9.5px] font-semibold leading-none text-primary">
                  {t('storage.localOnlyBadge')}
                </span>
              )}
            </div>
            <span className="inline-flex shrink-0 items-center gap-0.5 text-[10.5px] font-medium text-muted-foreground transition-colors group-hover:text-primary">
              <span>
                {isLocalMountedGranted
                  ? t('storage.actionManage')
                  : isLocalPendingPermission
                    ? t('storage.actionRestore')
                    : t('storage.actionSettings')}
              </span>
              <ChevronRight
                className="h-3 w-3 transition-transform duration-150 group-hover:translate-x-0.5"
                strokeWidth={1.75}
              />
            </span>
          </div>
          <span className="truncate pl-3.5 text-[10.5px] leading-tight text-muted-foreground">
            {isLocalMountedGranted
              ? `${localMountStatus.fileName ?? (locale === 'en' ? 'Local file' : '本地文件')} · ${locale === 'en' ? 'Auto-sync' : '实时直存'}`
              : isLocalPendingPermission
                ? locale === 'en'
                  ? `Restore access for ${localMountStatus.fileName ?? 'local file'}`
                  : `点击恢复 ${localMountStatus.fileName ?? '本地文件'} 权限`
                : isFileProtocol
                  ? t('storage.offlineSubtitle')
                  : t('storage.browserSubtitle')}
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          <Button
            size="xs"
            variant="soft"
            data-testid="sidebar-export-center-btn"
            className="flex-1 h-8"
            onClick={() => {
              setMobileMenuOpen(false);
              openExportCenter('json');
            }}
            title={t('export.subtitle')}
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
            {t('storage.exportBackup')}
          </Button>
          <Button
            size="xs"
            variant="outline"
            className="shrink-0 h-8"
            onClick={() => fileInputRef.current?.click()}
            title={t('export.importBackup')}
          >
            <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
            {t('storage.importJson')}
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
                  aria-label={t('topbar.expandHeader')}
                  className="group inline-flex items-center gap-1.5 rounded-b-lg border border-t-0 border-border-strong/70 bg-surface/92 px-3 py-0.5 text-[10px] font-medium text-muted-foreground shadow-sm backdrop-blur-md hover:text-primary transition-colors cursor-pointer"
                >
                  <span className="h-1 w-6 rounded-full bg-border-strong group-hover:bg-primary transition-colors" />
                  <span>{locale === 'en' ? 'Toolbar' : '工具栏'}</span>
                  {clozeEnabled && (
                    <span className="rounded bg-primary-soft px-1 text-[9px] text-primary">
                      {locale === 'en' ? 'Cloze' : '挖空'}
                    </span>
                  )}
                  {isConceptFilterActive ? (
                    <span className="rounded bg-sem-warn-soft px-1 text-[9px] text-sem-warn">
                      {locale === 'en' ? 'Filtered' : '已筛'}
                    </span>
                  ) : hasConfiguredFilters ? (
                    <span className="rounded bg-surface-subtle px-1 text-[9px] text-muted-foreground">
                      {locale === 'en' ? 'Filter paused' : '筛选已暂停'}
                    </span>
                  ) : null}
                </button>
              </div>
            )}
          </div>

          <header
            onMouseEnter={openHeaderOnHover}
            onMouseLeave={closeHeaderWithGrace}
            className={cn(
              '@container no-print fixed top-0 left-0 sk-drawer-aware-fixed-top z-40 h-12 border-b border-border bg-surface/94 backdrop-blur-md transition-transform duration-200 focus-within:translate-y-0',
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

            <div className="flex h-full items-center justify-between gap-1 @[640px]:gap-2 px-1.5 @[640px]:px-3.5">
              {/* Left: Mobile/Tablet menu (<1280px) OR Desktop Left Sidebar Collapse (>=1280px) + Course title */}
              <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                <Button
                  size="icon"
                  variant="ghost"
                  className="xl:hidden h-8 w-8 sm:h-9 sm:w-9 shrink-0"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label={t('nav.openMenu')}
                >
                  <Menu className="h-4 w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  data-testid="toggle-left-sidebar-btn"
                  className="hidden xl:inline-flex h-8 w-8 shrink-0"
                  onClick={handleToggleLeftSidebarClick}
                  title={
                    leftSidebarCollapsed || focusMode
                      ? shortcutBindings['toggle-left-sidebar']
                        ? `${t('nav.expandSidebar')} (${leftSidebarKeyLabel})`
                        : t('nav.expandSidebar')
                      : shortcutBindings['toggle-left-sidebar']
                        ? `${t('nav.collapseSidebar')} (${leftSidebarKeyLabel})`
                        : t('nav.collapseSidebar')
                  }
                  aria-label={
                    leftSidebarCollapsed || focusMode
                      ? t('nav.expandSidebar')
                      : t('nav.collapseSidebar')
                  }
                >
                  {leftSidebarCollapsed || focusMode ? (
                    <PanelLeftOpen className="h-4 w-4" />
                  ) : (
                    <PanelLeftClose className="h-4 w-4" />
                  )}
                </Button>
                <span
                  className={cn(
                    'hidden truncate text-xs font-medium text-muted-foreground max-w-[140px] @[1200px]:max-w-[165px]',
                    !drawerOpen && '@[1080px]:inline-block',
                  )}
                >
                  {activeCourse.meta.code ? `${activeCourse.meta.code} · ` : ''}
                  {pickText(activeCourse.meta.title)}
                </span>
              </div>

              {/* Center: Module Study Controls (Container-Aware: zero overlap even in 624px Tablet Split!) */}
              {route.view === 'module' && (
                <div className="flex min-w-0 shrink-0 items-center gap-1 @[640px]:gap-1.5 @[1080px]:gap-2">
                  {/* View Density: 1-tap toggle on narrow header (<520px), 2-button pill on @[520px]+ */}
                  <button
                    type="button"
                    onClick={() => setReadingMode(readingMode === 'study' ? 'cram' : 'study')}
                    title={
                      locale === 'en'
                        ? `Toggle ${t('topbar.studyMode')} / ${t('topbar.cramMode')}`
                        : '切换精读 / 速记密度'
                    }
                    className={cn(
                      '@[520px]:hidden inline-flex h-8 sm:h-9 shrink-0 items-center rounded-lg border border-border bg-surface-subtle px-1.5 sm:px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                      readingMode === 'cram'
                        ? 'border-primary/40 bg-primary-soft text-primary'
                        : 'text-foreground',
                    )}
                  >
                    {readingMode === 'cram'
                      ? locale === 'en'
                        ? t('topbar.cramMode')
                        : '速记'
                      : locale === 'en'
                        ? t('topbar.studyMode')
                        : '精读'}
                  </button>

                  <div
                    role="group"
                    aria-label={locale === 'en' ? 'Reading density' : '视图密度切换'}
                    className="hidden @[520px]:inline-flex h-9 xl:h-7 shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5 text-xs"
                  >
                    {(
                      [
                        ['study', locale === 'en' ? t('topbar.studyMode') : '精读'],
                        ['cram', locale === 'en' ? t('topbar.cramMode') : '速记'],
                      ] as Array<[ReadingMode, string]>
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setReadingMode(m)}
                        className={cn(
                          'h-full rounded-md px-2 transition-colors whitespace-nowrap cursor-pointer',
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
                  <div className="inline-flex h-8 sm:h-9 xl:h-7 shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={toggleClozeEnabled}
                      title={
                        shortcutBindings['toggle-cloze']
                          ? `${t('topbar.clozeAll')} (${clozeKeyLabel})`
                          : t('topbar.clozeAll')
                      }
                      aria-label={t('topbar.clozeAll')}
                      className={cn(
                        'inline-flex h-full min-w-[28px] sm:min-w-[30px] items-center justify-center gap-1 rounded-md px-1.5 @[660px]:px-2 whitespace-nowrap transition-colors cursor-pointer',
                        clozeEnabled
                          ? 'bg-surface text-foreground font-medium shadow-xs ring-1 ring-border-strong'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {clozeEnabled ? (
                        <EyeOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      ) : (
                        <Eye className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      )}
                      <span className="hidden @[660px]:inline @[1120px]:hidden">
                        {locale === 'en' ? 'Cloze' : '挖空'}
                      </span>
                      <span className="hidden @[1120px]:inline">{t('topbar.clozeAll')}</span>
                    </button>
                    {clozeEnabled && (
                      <>
                        <button
                          type="button"
                          onClick={triggerRevealAllCloze}
                          title={t('topbar.revealAllCloze')}
                          className="hidden @[960px]:inline-flex h-full items-center rounded px-1.5 text-[11px] text-muted-foreground hover:bg-surface hover:text-foreground whitespace-nowrap cursor-pointer"
                        >
                          {locale === 'en' ? 'Reveal' : '全揭晓'}
                        </button>
                        <button
                          type="button"
                          onClick={triggerHideAllCloze}
                          title={t('topbar.hideAllCloze')}
                          className="hidden @[960px]:inline-flex h-full items-center rounded px-1.5 text-[11px] text-muted-foreground hover:bg-surface hover:text-foreground whitespace-nowrap cursor-pointer"
                        >
                          {locale === 'en' ? 'Hide' : '全重遮'}
                        </button>
                      </>
                    )}
                  </div>

                  {/* Segmented Dual Control: Configure/Expand + Enable/Pause + Clear */}
                  <div className="inline-flex h-8 sm:h-9 xl:h-7 shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5 text-xs">
                    <button
                      type="button"
                      data-testid="topbar-filter-toggle"
                      aria-expanded={filterBarOpen}
                      aria-label={t('topbar.filter')}
                      onClick={toggleFilterBar}
                      title={
                        shortcutBindings['toggle-filter-bar']
                          ? `${t('topbar.filter')} (${filterBarKeyLabel})`
                          : t('topbar.filter')
                      }
                      className={cn(
                        'inline-flex h-full min-w-[28px] sm:min-w-[30px] items-center justify-center gap-1 rounded-md px-1.5 @[560px]:px-2 whitespace-nowrap transition-colors cursor-pointer',
                        filterBarOpen
                          ? 'bg-surface font-medium text-foreground shadow-xs ring-1 ring-border-strong'
                          : isConceptFilterActive
                            ? 'bg-surface font-medium text-foreground shadow-xs'
                            : 'text-foreground/85 hover:bg-surface hover:text-foreground',
                      )}
                    >
                      <Filter className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      <span className="hidden @[560px]:inline">
                        {locale === 'en' ? t('topbar.filter') : '筛选'}
                      </span>
                      {activeFilterFacetCount > 0 && (
                        <span
                          className={cn(
                            'rounded-full px-1.5 font-mono text-[10px] font-semibold tabular-nums',
                            filterEnabled
                              ? 'bg-foreground text-background'
                              : 'bg-muted text-muted-foreground',
                          )}
                        >
                          {activeFilterFacetCount}
                        </span>
                      )}
                      {filterBarOpen ? (
                        <ChevronUp className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
                      ) : (
                        <ChevronDown className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
                      )}
                    </button>

                    {hasConfiguredFilters && (
                      <>
                        <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-border" />
                        <button
                          type="button"
                          data-testid="topbar-filter-enable-toggle"
                          aria-pressed={filterEnabled}
                          aria-label={
                            filterEnabled
                              ? locale === 'en'
                                ? 'Pause filters (keep active rules)'
                                : '暂停筛选（保留已选条件）'
                              : locale === 'en'
                                ? 'Resume filters'
                                : '启用筛选'
                          }
                          title={
                            filterEnabled
                              ? locale === 'en'
                                ? 'Filters active — click to pause while keeping rules'
                                : '当前筛选已启用，点击暂停（保留已选条件）'
                              : locale === 'en'
                                ? 'Filters paused — click to resume'
                                : '当前筛选已暂停，点击重新启用'
                          }
                          onClick={toggleFilterEnabled}
                          className={cn(
                            'inline-flex h-full items-center gap-1 rounded-md px-1.5 whitespace-nowrap transition-colors cursor-pointer',
                            filterEnabled
                              ? 'text-foreground hover:bg-surface font-medium'
                              : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'h-1.5 w-1.5 shrink-0 rounded-full',
                              filterEnabled ? 'bg-sem-ok' : 'bg-muted-foreground/50',
                            )}
                          />
                          <span className="hidden @[700px]:inline text-[11px]">
                            {filterEnabled
                              ? locale === 'en'
                                ? 'Active'
                                : '已启用'
                              : locale === 'en'
                                ? 'Paused'
                                : '已暂停'}
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid="topbar-filter-reset"
                          onClick={resetConceptFilter}
                          title={locale === 'en' ? 'Clear all filters' : '清空全部筛选条件'}
                          aria-label={locale === 'en' ? 'Clear all filters' : '清空全部筛选条件'}
                          className="ml-0.5 inline-flex h-full w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-sem-core transition-colors cursor-pointer"
                        >
                          <X className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </>
                    )}
                  </div>

                  {/* Compact ALWAYS-VISIBLE Language Switcher whenever header container < 1120px */}
                  <CompactLanguageSwitcher
                    languageMode={languageMode}
                    options={languageOptions}
                    locale={locale}
                    onChange={setLanguageMode}
                    className="@[1120px]:hidden"
                  />

                  {/* Full 4-button Language Lens when header container >= 1120px */}
                  <div
                    role="group"
                    aria-label={locale === 'en' ? 'Note reading language' : '双语视角切换'}
                    className="hidden @[1120px]:inline-flex h-7 shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5 text-xs"
                  >
                    {languageOptions.map((opt) => (
                      <button
                        key={opt.mode}
                        type="button"
                        onClick={() => setLanguageMode(opt.mode)}
                        className={cn(
                          'h-full rounded-md px-2 transition-colors whitespace-nowrap cursor-pointer',
                          languageMode === opt.mode
                            ? 'bg-surface font-medium text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Segmented Dual Control on Collections & Graph views too */}
              {(route.view === 'collections' || route.view === 'graph') && (
                <div className="inline-flex h-8 sm:h-9 xl:h-7 shrink-0 items-center rounded-lg border border-border bg-surface-subtle p-0.5 text-xs">
                  <button
                    type="button"
                    data-testid="topbar-filter-toggle"
                    aria-expanded={filterBarOpen}
                    onClick={toggleFilterBar}
                    title={
                      shortcutBindings['toggle-filter-bar']
                        ? `${t('topbar.filter')} (${filterBarKeyLabel})`
                        : t('topbar.filter')
                    }
                    className={cn(
                      'inline-flex h-full items-center gap-1 rounded-md px-2 whitespace-nowrap transition-colors cursor-pointer',
                      filterBarOpen
                        ? 'bg-surface font-medium text-foreground shadow-xs ring-1 ring-border-strong'
                        : isConceptFilterActive
                          ? 'bg-surface font-medium text-foreground shadow-xs'
                          : 'text-foreground/85 hover:bg-surface hover:text-foreground',
                    )}
                  >
                    <Filter className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span>{locale === 'en' ? t('topbar.filter') : '筛选'}</span>
                    {activeFilterFacetCount > 0 && (
                      <span
                        className={cn(
                          'rounded-full px-1.5 font-mono text-[10px] font-semibold tabular-nums',
                          filterEnabled
                            ? 'bg-foreground text-background'
                            : 'bg-muted text-muted-foreground',
                        )}
                      >
                        {activeFilterFacetCount}
                      </span>
                    )}
                    {filterBarOpen ? (
                      <ChevronUp className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
                    )}
                  </button>
                  {hasConfiguredFilters && (
                    <>
                      <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-border" />
                      <button
                        type="button"
                        data-testid="topbar-filter-enable-toggle"
                        aria-pressed={filterEnabled}
                        aria-label={
                          filterEnabled
                            ? locale === 'en'
                              ? 'Pause filters (keep active rules)'
                              : '暂停筛选（保留已选条件）'
                            : locale === 'en'
                              ? 'Resume filters'
                              : '启用筛选'
                        }
                        title={
                          filterEnabled
                            ? locale === 'en'
                              ? 'Filters active — click to pause while keeping rules'
                              : '当前筛选已启用，点击暂停（保留已选条件）'
                            : locale === 'en'
                              ? 'Filters paused — click to resume'
                              : '当前筛选已暂停，点击重新启用'
                        }
                        onClick={toggleFilterEnabled}
                        className={cn(
                          'inline-flex h-full items-center gap-1 rounded-md px-1.5 whitespace-nowrap transition-colors cursor-pointer',
                          filterEnabled
                            ? 'text-foreground hover:bg-surface font-medium'
                            : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'h-1.5 w-1.5 shrink-0 rounded-full',
                            filterEnabled ? 'bg-sem-ok' : 'bg-muted-foreground/50',
                          )}
                        />
                        <span className="text-[11px]">
                          {filterEnabled
                            ? locale === 'en'
                              ? 'Active'
                              : '已启用'
                            : locale === 'en'
                              ? 'Paused'
                              : '已暂停'}
                        </span>
                      </button>
                      <button
                        type="button"
                        data-testid="topbar-filter-reset"
                        onClick={resetConceptFilter}
                        title={locale === 'en' ? 'Clear all filters' : '清空全部筛选条件'}
                        aria-label={locale === 'en' ? 'Clear all filters' : '清空全部筛选条件'}
                        className="ml-0.5 inline-flex h-full w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-sem-core transition-colors cursor-pointer"
                      >
                        <X className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Right Utilities (Container-Aware) */}
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  size="xs"
                  variant={drawerOpen && rightPanelTab === 'ai' ? 'soft' : 'outline'}
                  data-testid="open-ai-tutor-btn"
                  onClick={() => openAiTutor()}
                  title={
                    shortcutBindings['toggle-ai-tutor']
                      ? `${t('topbar.aiTutor')} (${aiTutorKeyLabel})`
                      : t('topbar.aiTutor')
                  }
                  aria-label={t('topbar.aiTutor')}
                  className={cn(
                    'h-8 sm:h-9 min-w-[30px] sm:min-w-[34px] px-1.5 @[740px]:px-2 xl:h-7 gap-1',
                    drawerOpen && rightPanelTab === 'ai'
                      ? 'border border-primary/40 font-medium text-primary ring-1 ring-primary/25'
                      : 'text-primary hover:border-primary/40 hover:bg-primary-soft/50',
                  )}
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span className="hidden @[740px]:inline">{t('topbar.aiTutor')}</span>
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setCommandOpen(true)}
                  aria-label={t('topbar.search')}
                  title={
                    [
                      shortcutBindings['open-command-palette'] ? cmdPaletteKeyLabel : '',
                      shortcutBindings['quick-search'] ? quickSearchKeyLabel : '',
                    ].filter(Boolean).length > 0
                      ? `${t('topbar.search')} (${[
                          shortcutBindings['open-command-palette'] ? cmdPaletteKeyLabel : '',
                          shortcutBindings['quick-search'] ? quickSearchKeyLabel : '',
                        ]
                          .filter(Boolean)
                          .join(locale === 'en' ? ' or ' : ' 或 ')})`
                      : t('topbar.search')
                  }
                  className="h-8 sm:h-9 min-w-[30px] sm:min-w-[34px] px-1.5 @[780px]:px-2 xl:h-7 gap-1.5 text-muted-foreground"
                >
                  <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span className="hidden @[780px]:inline">
                    {locale === 'en' ? t('topbar.search') : '检索'}
                  </span>
                  {shortcutBindings['open-command-palette'] && (
                    <kbd className="hidden @[960px]:inline rounded border border-border bg-surface-subtle px-1 font-mono text-[10px]">
                      {cmdPaletteKeyLabel}
                    </kbd>
                  )}
                </Button>
                <Button
                  size="icon"
                  variant={shortcutHelpOpen ? 'soft' : 'ghost'}
                  data-testid="open-shortcut-help-btn"
                  className="hidden @[680px]:inline-flex h-9 w-9 xl:h-8 xl:w-8"
                  onClick={toggleShortcutHelp}
                  title={
                    shortcutBindings['toggle-shortcut-help']
                      ? `${t('topbar.shortcuts')} (${shortcutHelpKeyLabel})`
                      : t('topbar.shortcuts')
                  }
                  aria-label={t('topbar.shortcuts')}
                >
                  <Keyboard className="h-4 w-4" strokeWidth={1.75} />
                </Button>
                {route.view === 'module' && (
                  <Button
                    size="icon"
                    variant={headerPinned ? 'soft' : 'ghost'}
                    className="hidden @[760px]:inline-flex h-9 w-9 xl:h-8 xl:w-8"
                    onClick={toggleHeaderPinned}
                    title={
                      headerPinned
                        ? locale === 'en'
                          ? 'Unpin top bar (auto-hide on scroll)'
                          : '取消钉住（滚动自动收起，顶部悬停展开）'
                        : locale === 'en'
                          ? 'Pin top bar open'
                          : '钉住顶部工具栏常驻显示'
                    }
                    aria-label={
                      headerPinned ? t('topbar.collapseHeader') : t('topbar.expandHeader')
                    }
                  >
                    {headerPinned ? (
                      <Pin className="h-3.5 w-3.5" strokeWidth={1.75} />
                    ) : (
                      <PinOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                    )}
                  </Button>
                )}

                {/* Appearance & Typography Dialog Trigger (replaces legacy 2-state T button) */}
                <Button
                  size="icon"
                  variant={appearanceOpen ? 'soft' : 'ghost'}
                  data-testid="open-appearance-btn"
                  className="h-8 w-8 sm:h-9 sm:w-9 xl:h-8 xl:w-8 shrink-0"
                  onClick={() => setAppearanceOpen(true)}
                  title={`${t('topbar.appearance')} · ${activePresetName}`}
                  aria-label={t('topbar.appearance')}
                >
                  <Palette className="h-3.5 w-3.5" strokeWidth={1.75} />
                </Button>

                {/* 1-Click UI Language Switcher Pill */}
                <button
                  type="button"
                  data-testid="ui-locale-toggle"
                  onClick={toggleUiLocale}
                  title={`${t('topbar.localeToggle')} (${activeLocaleDesc.nativeLabel})`}
                  aria-label={t('topbar.localeToggle')}
                  className="inline-flex h-8 sm:h-9 xl:h-7 shrink-0 items-center gap-1 rounded-lg border border-border bg-surface-subtle px-1.5 sm:px-2 text-[11px] font-semibold text-foreground hover:border-primary/45 hover:bg-surface hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Languages className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                  <span>{activeLocaleDesc.shortLabel}</span>
                </button>

                <Button
                  size="icon"
                  variant="ghost"
                  className="hidden @[960px]:inline-flex h-8 w-8"
                  onClick={toggleFocusMode}
                  title={focusMode ? t('topbar.exitFocus') : t('topbar.focusMode')}
                  aria-label={focusMode ? t('topbar.exitFocus') : t('topbar.focusMode')}
                >
                  {focusMode ? (
                    <Minimize2 className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <Maximize2 className="h-4 w-4" strokeWidth={1.75} />
                  )}
                </Button>
                {route.view === 'module' && !drawerOpen && !isAppShellSplit && (
                  <Button
                    size="icon"
                    variant="ghost"
                    data-testid="toggle-right-toc-btn"
                    className="hidden xl:inline-flex h-8 w-8"
                    onClick={handleToggleRightTocClick}
                    title={
                      rightTocCollapsed || focusMode
                        ? shortcutBindings['toggle-right-toc']
                          ? `${t('nav.expandToc')} (${rightTocKeyLabel})`
                          : t('nav.expandToc')
                        : shortcutBindings['toggle-right-toc']
                          ? `${t('nav.collapseToc')} (${rightTocKeyLabel})`
                          : t('nav.collapseToc')
                    }
                    aria-label={
                      rightTocCollapsed || focusMode
                        ? t('nav.expandToc')
                        : t('nav.collapseToc')
                    }
                  >
                    {rightTocCollapsed || focusMode ? (
                      <PanelRightOpen className="h-4 w-4" strokeWidth={1.75} />
                    ) : (
                      <PanelRightClose className="h-4 w-4" strokeWidth={1.75} />
                    )}
                  </Button>
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 sm:h-9 sm:w-9 xl:h-8 xl:w-8 shrink-0"
                  onClick={toggleTheme}
                  title={
                    theme === 'dark'
                      ? `${t('topbar.themeLight')} (${activePresetName})`
                      : `${t('topbar.themeDark')} (${activePresetName})`
                  }
                  aria-label={theme === 'dark' ? t('topbar.themeLight') : t('topbar.themeDark')}
                >
                  {theme === 'dark' ? (
                    <Sun className="h-4 w-4" strokeWidth={1.75} />
                  ) : (
                    <Moon className="h-4 w-4" strokeWidth={1.75} />
                  )}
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
          {/* Desktop Left Sidebar (>=1280px xl only; independently collapsible via '[') */}
          {!focusMode && !leftSidebarCollapsed && (
            <aside
              data-testid="desktop-left-sidebar"
              className={cn(
                'no-print hidden xl:block w-64 shrink-0 border-r border-border bg-surface/65',
                isAppShellSplit
                  ? 'h-full overflow-hidden'
                  : 'sticky top-12 h-[calc(100dvh-3rem)]',
              )}
            >
              {sidebarContent}
            </aside>
          )}

          {/* Mobile & Tablet Slide-Out Drawer Sidebar (<1280px) */}
          {mobileMenuOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={locale === 'en' ? 'Course navigation menu' : '课程导航菜单'}
              className="no-print fixed inset-0 z-50 flex xl:hidden"
            >
              <div
                className="fixed inset-0 bg-black/40"
                onClick={() => setMobileMenuOpen(false)}
              />
              <aside className="relative z-10 w-72 max-w-[85vw] bg-surface shadow-2xl overscroll-contain">
                {sidebarContent}
              </aside>
            </div>
          )}

          {/* Primary Content Column with Zero-Unmount Non-Blocking Split Media Inspector */}
          <MediaSplitLayout active={!isExamFullScreen} className="flex-1 min-w-0 min-h-0">
            <main
              className={cn(
                'min-w-0 flex-1 px-4 sm:px-8 sk-safe-bottom',
                isAppShellSplit ? 'py-6' : 'py-7',
              )}
            >
              {/* Slim Non-Intrusive Local File Mount Reconnect Banner */}
              {showReconnectBanner && (
                <div
                  data-testid="local-mount-reconnect-banner"
                  className="no-print mx-auto mb-5 flex max-w-[920px] flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/30 bg-primary-soft/45 px-3.5 py-2.5 text-xs text-foreground shadow-xs"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <FolderOpen className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} />
                    <span className="leading-relaxed">
                      {locale === 'en' ? (
                        <>
                          Previously mounted local file{' '}
                          <strong className="font-semibold">
                            {localMountStatus.fileName ?? 'local study file'}
                          </strong>{' '}
                          detected. Re-authorize to resume reading and automatic write-back.
                        </>
                      ) : (
                        <>
                          检测到您上次挂载的本地学习文件「
                          <strong className="font-semibold">
                            {localMountStatus.fileName ?? '本地学习文件'}
                          </strong>
                          」，点击恢复读取并继续自动写回
                        </>
                      )}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      data-testid="local-mount-banner-reconnect-btn"
                      disabled={reconnectingLocal}
                      onClick={() => void handleReconnectFromBanner()}
                      className="border-primary/45 text-primary hover:bg-primary-soft/50"
                    >
                      {reconnectingLocal
                        ? locale === 'en'
                          ? 'Restoring...'
                          : '正在恢复...'
                        : locale === 'en'
                          ? 'Restore & Auto-Sync'
                          : '恢复读取并自动写回'}
                    </Button>
                    <button
                      type="button"
                      data-testid="local-mount-banner-dismiss-btn"
                      onClick={() => setReconnectBannerDismissed(true)}
                      aria-label={locale === 'en' ? 'Dismiss for this session' : '本次暂不提示'}
                      title={locale === 'en' ? 'Hide for this session' : '本次会话隐藏提示'}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {children}
            </main>
          </MediaSplitLayout>

          {/* Desktop Right TOC Rail with Live ScrollSpy & Mastery Summary (independently collapsible via ']') */}
          {!focusMode && !rightTocCollapsed && !isAppShellSplit && !drawerOpen && activeModule && (
            <aside
              data-testid="desktop-right-toc"
              className="no-print hidden xl:block w-60 shrink-0 border-l border-border/70 px-4 py-6 sticky top-12 h-[calc(100dvh-3rem)] overflow-y-auto sk-scroll-pane"
            >
              <div
                data-testid="toc-mastery-box"
                className="mb-4 rounded-lg border border-border bg-surface-subtle/60 p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-foreground">
                    {locale === 'en' ? 'Module Mastery' : '本章熟练度'}
                  </span>
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {moduleMasterySummary.proficient}/{moduleMasterySummary.total}
                  </span>
                </div>
                <Progress
                  value={moduleMasterySummary.weightedPct}
                  indicatorClassName="bg-sem-ok"
                />
                <div className="flex items-center justify-between text-[10px] text-muted-foreground tabular-nums">
                  <span>
                    {locale === 'en'
                      ? `L4–L5 proficient · ${moduleMasterySummary.weightedPct}%`
                      : `4–5分达标 · 综合 ${moduleMasterySummary.weightedPct}%`}
                  </span>
                  {moduleMasterySummary.avgScore !== null && (
                    <span className="font-mono font-medium text-foreground">
                      {locale === 'en' ? 'Avg' : '均分'} {moduleMasterySummary.avgScore.toFixed(1)}/5
                    </span>
                  )}
                </div>
                {moduleMasterySummary.weak > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterEnabled(true);
                      setConceptFilter((prev) =>
                        isWeakFilterActive
                          ? {
                              ...prev,
                              mastery: {
                                ...prev.mastery,
                                mode: 'any',
                                selectedLevels: [],
                                includeUnassessed: false,
                              },
                            }
                          : {
                              ...prev,
                              mastery: {
                                ...prev.mastery,
                                mode: 'levels',
                                selectedLevels: [1, 2, 3],
                                includeUnassessed: false,
                              },
                            },
                      );
                    }}
                    className="text-[11px] font-medium text-sem-core hover:underline cursor-pointer"
                  >
                    {isWeakFilterActive
                      ? locale === 'en'
                        ? 'Showing weak items only (click to reset)'
                        : '✓ 正只看薄弱项（点击恢复）'
                      : locale === 'en'
                        ? `Filter ${moduleMasterySummary.weak} weak items (L1–L3)`
                        : `筛出 ${moduleMasterySummary.weak} 个薄弱项 (1–3分) →`}
                  </button>
                )}
                {moduleFlaggedIds.length > 0 && (
                  <div
                    data-testid="toc-flag-nav"
                    className="mt-1.5 space-y-1.5 border-t border-border/70 pt-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <button
                        type="button"
                        data-testid="toc-flag-filter-toggle"
                        onClick={() => {
                          setFilterEnabled(true);
                          setConceptFilter((prev) => ({
                            ...prev,
                            flagMode: prev.flagMode === 'any_flagged' ? 'any' : 'any_flagged',
                            flagColors: [],
                          }));
                        }}
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer tabular-nums',
                          conceptFilter.flagMode === 'any_flagged'
                            ? 'bg-sem-warn text-white dark:text-background'
                            : 'bg-sem-warn-soft text-sem-warn hover:opacity-85',
                        )}
                        title={
                          conceptFilter.flagMode === 'any_flagged'
                            ? locale === 'en'
                              ? 'Click to clear flagged-only filter'
                              : '点击取消只看已标旗'
                            : locale === 'en'
                              ? 'Show only flagged concepts in this module'
                              : '点击仅显示本章已标旗知识点'
                        }
                      >
                        <Flag className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                        {locale === 'en' ? 'Flagged' : '已标旗'} ({filteredModuleFlaggedIds.length}
                        {isConceptFilterActive &&
                        filteredModuleFlaggedIds.length !== moduleFlaggedIds.length
                          ? `/${moduleFlaggedIds.length}`
                          : ''}
                        )
                      </button>
                      <div className="inline-flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          data-testid="toc-flag-prev"
                          disabled={filteredModuleFlaggedIds.length === 0}
                          onClick={() => jumpToFlaggedConcept('prev')}
                          title={
                            locale === 'en'
                              ? 'Jump to previous flagged concept'
                              : '跳转到上一个已标旗知识点'
                          }
                          className="inline-flex shrink-0 items-center gap-0.5 rounded border border-border bg-surface px-1.5 py-0.5 text-[10.5px] whitespace-nowrap text-muted-foreground hover:border-sem-warn/50 hover:text-sem-warn disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
                        >
                          <ChevronUp className="h-3 w-3 shrink-0" />
                          {locale === 'en' ? 'Prev' : '上一旗'}
                        </button>
                        <button
                          type="button"
                          data-testid="toc-flag-next"
                          disabled={filteredModuleFlaggedIds.length === 0}
                          onClick={() => jumpToFlaggedConcept('next')}
                          title={
                            locale === 'en'
                              ? 'Jump to next flagged concept'
                              : '跳转到下一个已标旗知识点'
                          }
                          className="inline-flex shrink-0 items-center gap-0.5 rounded border border-border bg-surface px-1.5 py-0.5 text-[10.5px] whitespace-nowrap text-muted-foreground hover:border-sem-warn/50 hover:text-sem-warn disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
                        >
                          {locale === 'en' ? 'Next' : '下一旗'}
                          <ChevronDown className="h-3 w-3 shrink-0" />
                        </button>
                      </div>
                    </div>

                    {/* Color Breakdown Pills */}
                    <div className="flex flex-wrap items-center gap-1">
                      {FLAG_COLORS.filter((c) => moduleFlagCountsByColor[c] > 0).map((color) => {
                        const meta = FLAG_META[color];
                        const flagLabel =
                          locale === 'en' ? EN_FLAG_LABELS[color].label : meta.label;
                        const flagShort =
                          locale === 'en' ? EN_FLAG_LABELS[color].shortLabel : meta.shortLabel;
                        const active =
                          conceptFilter.flagMode === 'colors' &&
                          conceptFilter.flagColors.includes(color);
                        return (
                          <button
                            key={color}
                            type="button"
                            aria-pressed={active}
                            title={
                              locale === 'en'
                                ? `Filter by ${flagLabel} (${moduleFlagCountsByColor[color]})`
                                : `按${flagLabel}筛选 (${moduleFlagCountsByColor[color]})`
                            }
                            onClick={() => {
                              setFilterEnabled(true);
                              setConceptFilter((prev) => {
                                const current = prev.flagMode === 'colors' ? prev.flagColors : [];
                                const next = current.includes(color)
                                  ? current.filter((c) => c !== color)
                                  : [...current, color];
                                return {
                                  ...(prev ? prev : cloneConceptFilter(DEFAULT_CONCEPT_FILTER)),
                                  flagMode: next.length > 0 ? 'colors' : 'any',
                                  flagColors: next,
                                };
                              });
                            }}
                            className={cn(
                              'inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.2 text-[10px] font-medium transition-colors cursor-pointer tabular-nums',
                              active ? meta.activePillClass : meta.badgeClass,
                            )}
                          >
                            <Flag className="h-2.5 w-2.5" strokeWidth={1.75} />
                            <span>{flagShort}</span>
                            <span className="font-mono">{moduleFlagCountsByColor[color]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <p className="text-[11px] font-semibold text-muted-foreground mb-2.5">
                {t('nav.tableOfContents')}
              </p>
              <ul className="space-y-1 text-xs">
                {activeModule.toc.map((item) => {
                  const status = item.conceptId ? getConceptStatus(item.conceptId) : null;
                  const itemFlagColor = item.conceptId ? getConceptFlag(item.conceptId) : null;
                  const itemFlagMeta = itemFlagColor ? FLAG_META[itemFlagColor] : null;
                  const itemFlagLabel = itemFlagColor
                    ? locale === 'en'
                      ? EN_FLAG_LABELS[itemFlagColor].label
                      : FLAG_META[itemFlagColor].label
                    : null;
                  const isActive = activeTocId === item.id;
                  const dimmed =
                    Boolean(item.conceptId) &&
                    isConceptFilterActive &&
                    !matchesConceptFilter(item.conceptId!);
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
                        {itemFlagMeta && itemFlagLabel && (
                          <span
                            title={itemFlagLabel}
                            aria-label={itemFlagLabel}
                            className={cn('mt-0.5 shrink-0', itemFlagMeta.textClass)}
                          >
                            <Flag className="h-3 w-3" strokeWidth={1.75} />
                          </span>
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

      {/* Appearance, Color Theme, 3-Domain Typography & UI Language Dialog */}
      <AppearanceDialog open={appearanceOpen} onOpenChange={setAppearanceOpen} />

      {/* Modular Backup, Local File Mount & AI Markdown Export Center */}
      <ExportCenterDialog
        forcedTab={exportForcedTab}
        onForcedTabConsumed={consumeExportForcedTab}
      />

      {/* Keyboard Shortcuts Reference Dialog ('?') */}
      <ShortcutHelpDialog />

      {/* Non-intrusive Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="no-print pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-border-strong bg-foreground px-3.5 py-2 text-xs font-medium text-background shadow-lg dark:border-primary/40 dark:bg-surface-subtle dark:text-foreground"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}

function CompactLanguageSwitcher({
  languageMode,
  options,
  locale,
  onChange,
  className,
}: {
  languageMode: LanguageMode;
  options: readonly LanguageOptionItem[];
  locale: UiLocale;
  onChange: (mode: LanguageMode) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { popoverRef, popoverProps } = useAnchoredPopover({
    open,
    onOpenChange: setOpen,
    anchorRef: triggerRef,
    preferredWidth: 224,
    minWidth: 196,
    estimatedHeight: 204,
    listChromeHeight: 24,
    align: 'end',
  });

  const activeOpt = options.find((o) => o.mode === languageMode) ?? options[1];

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid="compact-lang-switcher"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={
          locale === 'en'
            ? `Switch note reading language (Current: ${activeOpt.label})`
            : `切换双语视角（当前：${activeOpt.label}）`
        }
        className={cn(
          'inline-flex h-8 sm:h-9 shrink-0 items-center gap-1 rounded-lg border border-border bg-surface-subtle px-1.5 sm:px-2 text-xs font-medium text-foreground hover:bg-surface transition-colors cursor-pointer whitespace-nowrap',
          open && 'border-primary/50 bg-primary-soft/50 text-primary',
          className,
        )}
      >
        <Languages className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
        <span>{activeOpt.label}</span>
        <ChevronDown className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            {...popoverProps}
            role="menu"
            aria-label={locale === 'en' ? 'Note reading language' : '双语视角切换'}
            data-testid="compact-lang-popover"
            className="no-print fixed z-[48] rounded-xl border border-border-strong bg-surface p-1.5 text-left text-foreground shadow-xl focus:outline-none dark:shadow-[0_12px_28px_rgba(18,22,30,0.45)] dark:ring-1 dark:ring-[#ECEFF4]/8"
          >
            <div className="px-2 py-1 text-[11px] font-semibold text-muted-foreground">
              {locale === 'en' ? 'Note Reading Mode' : '双语阅读视角'}
            </div>
            <div className="space-y-0.5">
              {options.map((opt) => {
                const active = opt.mode === languageMode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    data-testid={`compact-lang-option-${opt.mode}`}
                    onClick={() => {
                      onChange(opt.mode);
                      setOpen(false);
                    }}
                    className={cn(
                      'flex min-h-[38px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer',
                      active
                        ? 'bg-primary-soft/70 text-primary font-semibold'
                        : 'text-foreground hover:bg-surface-subtle',
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block text-xs leading-tight">{opt.label}</span>
                      <span className="block text-[10.5px] font-normal text-muted-foreground">
                        {opt.desc}
                      </span>
                    </span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function NavItem({
  active,
  icon: Icon,
  iconClassName,
  label,
  badge,
  badgeVariant = 'neutral',
  flaggedCount,
  flaggedTitle,
  testId,
  onClick,
}: {
  active: boolean;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  iconClassName?: string;
  label: string;
  badge?: string;
  badgeVariant?: 'primary' | 'core' | 'neutral';
  flaggedCount?: number;
  flaggedTitle?: string;
  testId?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={cn(
        'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors cursor-pointer',
        active
          ? 'bg-primary-soft text-primary font-medium'
          : 'text-foreground/85 hover:bg-surface-subtle',
      )}
    >
      <span className="flex items-center gap-2">
        <Icon className={iconClassName ?? 'h-3.5 w-3.5 shrink-0'} strokeWidth={1.75} />
        {label}
      </span>
      <span className="flex items-center gap-1 shrink-0">
        {flaggedCount !== undefined && flaggedCount > 0 && (
          <span
            title={flaggedTitle ?? `已标旗 ${flaggedCount} 个知识点`}
            className="inline-flex items-center gap-0.5 rounded-full border border-sem-warn/30 bg-sem-warn-soft px-1.5 py-0.5 font-mono text-[10px] font-medium text-sem-warn tabular-nums"
          >
            <Flag className="h-2.5 w-2.5" strokeWidth={1.75} />
            {flaggedCount}
          </span>
        )}
        {badge && <Badge variant={badgeVariant}>{badge}</Badge>}
      </span>
    </button>
  );
}
