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
  Code2,
  CornerUpLeft,
  Database,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  Flag,
  FlaskConical,
  FolderOpen,
  Globe,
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
  Scale,
  ScrollText,
  Search,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { LanguageMode, MasteryStatus, ReadingMode } from '@schema/index';
import {
  useColorLegends,
  useConceptFilter,
  useDrawerLayout,
  useStudy,
  useToast,
} from '@/engine/study-context';
import { hasQuestionAnswer } from '@/components/exam/grading';
import { importProgressFromFile } from '@/engine/sync';
import { useAnchoredPopover } from '@/hooks/useAnchoredPopover';
import { useStackedAnchoredPopover } from '@/lib/popover-stack';
import type { ClozeVisibilityMode } from '@/lib/text-decorations';
import { useSidebarWidthAnchorPin } from '@/hooks/useScrollAnchorPin';
import {
  LEFT_SIDEBAR_DEFAULT,
  LEFT_SIDEBAR_MIN,
  RIGHT_TOC_DEFAULT,
  RIGHT_TOC_MIN,
  clampSidebarWidths,
  findParentTocSectionId,
  groupModuleTocSections,
  loadCollapsedTocSections,
  loadSidebarWidths,
  saveCollapsedTocSections,
  saveSidebarWidths,
} from '@/lib/sidebar-layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ColorLegendEditorDialog } from '@/components/ui/color-legend-editor-dialog';
import { Progress } from '@/components/ui/progress';
import { ClozeStudioModal } from '@/components/retention/flashcards/ClozeStudioModal';
import { MediaSplitLayout } from '@/components/study/MediaInspector';
import { AppearanceDialog } from '@/components/shell/AppearanceDialog';
import {
  ExportCenterDialog,
  type ExportCenterDialogTab,
} from '@/components/shell/ExportCenterDialog';
import { ShortcutHelpDialog } from '@/components/shell/ShortcutHelpDialog';
import { FlagMicroToastHost } from '@/components/study/FlagPickerPopover';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { HoverMarqueeText } from '@/components/ui/hover-marquee-text';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { UnifiedFilterTrigger } from '@/components/ui/unified-filter-trigger';
import {
  formatStudyColorTooltip,
  getStudyColorShortLabel,
} from '@/lib/annotation-colors';
import { DEFAULT_CONCEPT_FILTER, cloneConceptFilter } from '@/lib/concept-filter';
import { FLAG_COLORS, FLAG_META, type FlagColor } from '@/lib/flags';
import { getLocaleDescriptor, useI18n, type UiLocale } from '@/lib/i18n';
import { formatUxTerm, useInterfaceMode } from '@/lib/ux-mode';
import { getKbUiCopy, shouldShowAcademicExamChrome } from '@/lib/kb-type';
import {
  MASTERY_STATUS_META,
  computeMasterySummary,
} from '@/lib/mastery';
import { aggregateWeakConcepts } from '@/lib/weakness-engine';
import {
  formatShortcutCombo,
  isShortcutBlockedTarget,
  matchesShortcutAction,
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
    clozeVisibilityMode,
    setClozeVisibilityMode,
    headerPinned,
    toggleHeaderPinned,
    focusMode,
    toggleFocusMode,
    leftSidebarCollapsed,
    rightTocCollapsed,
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
    conceptProgress,
    fsrsCards,
    dueFsrsCards,
    wrongItems,
    examDrafts,
    readingPositions,
    durableStorageGranted,
    drawerOpen,
    rightPanelTab,
    activeConceptId,
    openConceptDrawer,
    openAiTutor,
    closeRightPanel,
    inspectedMedia,
    inspectorDock,
    jumpOriginStack,
    returnToJumpOrigin,
    clearJumpOriginStack,
    commandOpen,
    setCommandOpen,
    openCommandSearch,
    openExportCenter,
    reloadStorage,
    showToast,
  } = useStudy();
  const {
    viewportTier,
    viewportWidth,
    effectiveDrawerWidth,
    shouldPushMainForDrawer,
  } = useDrawerLayout();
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
    setFilterBarOpen,
    toggleFilterBar,
    matchesConceptFilter,
  } = useConceptFilter();
  const { colorLegends } = useColorLegends();

  const { locale, t, pickText } = useI18n();
  const { mode: interfaceMode } = useInterfaceMode();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [scrolledDown, setScrolledDown] = useState(false);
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
  const exportCenterKeyLabel = formatShortcutCombo(shortcutBindings['open-export-center']);
  const appearanceKeyLabel = formatShortcutCombo(shortcutBindings['open-appearance']);
  const shortcutHelpKeyLabel = formatShortcutCombo(shortcutBindings['toggle-shortcut-help']);

  const hoverCloseTimerRef = useRef<number | null>(null);
  const flagJumpIdxRef = useRef<number>(-1);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const desktopLeftSidebarRef = useRef<HTMLElement | null>(null);
  const desktopSidebarFooterRef = useRef<HTMLDivElement | null>(null);
  const scrollRatioRef = useRef<number>(0);
  const collapsedProgressRef = useRef<HTMLDivElement | null>(null);
  const openProgressRef = useRef<HTMLDivElement | null>(null);

  const openExportCenterOnLocalMount = useCallback(() => {
    setExportForcedTab('local_mount');
    openExportCenter('json');
    setMobileMenuOpen(false);
  }, [openExportCenter]);

  const consumeExportForcedTab = useCallback(() => {
    setExportForcedTab(null);
  }, []);

  // Global Alt+ArrowLeft returns to the previous citation jump origin
  useEffect(() => {
    if (jumpOriginStack.length === 0) return;
    const onAltLeft = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key === 'ArrowLeft') {
        if (isShortcutBlockedTarget(e)) return;
        e.preventDefault();
        returnToJumpOrigin();
      }
    };
    window.addEventListener('keydown', onAltLeft);
    return () => window.removeEventListener('keydown', onAltLeft);
  }, [jumpOriginStack.length, returnToJumpOrigin]);

  const unresolvedWrongCount = wrongItems.filter((w) => !w.resolved).length;
  const errorsWeaknessBadgeCount = useMemo(() => {
    const weakAgg = aggregateWeakConcepts(activeCourse, {
      conceptProgress,
      wrongItems,
      fsrsCards,
    });
    const weakOnlyCount = weakAgg.entries.filter((e) => e.unresolvedWrongCount === 0).length;
    return unresolvedWrongCount + weakOnlyCount;
  }, [activeCourse, conceptProgress, wrongItems, fsrsCards, unresolvedWrongCount]);
  const activeModule =
    route.view === 'module'
      ? activeCourse.modules.find((m) => m.meta.id === route.moduleId)
      : undefined;

  const tocModuleKey = activeModule ? `${activeCourse.meta.id}:${activeModule.meta.id}` : '';
  const tocEntries = useMemo(
    () => (activeModule ? groupModuleTocSections(activeModule.toc) : []),
    [activeModule],
  );
  const collapsibleTocSectionIds = useMemo(
    () =>
      tocEntries
        .filter(
          (entry): entry is Extract<(typeof tocEntries)[number], { kind: 'section' }> =>
            entry.kind === 'section' && entry.children.length > 0,
        )
        .map((entry) => entry.id),
    [tocEntries],
  );
  const [collapsedTocSections, setCollapsedTocSections] = useState<string[]>(() =>
    tocModuleKey ? loadCollapsedTocSections(tocModuleKey) : [],
  );
  useEffect(() => {
    setCollapsedTocSections(tocModuleKey ? loadCollapsedTocSections(tocModuleKey) : []);
  }, [tocModuleKey]);

  const collapsedTocSectionSet = useMemo(
    () => new Set(collapsedTocSections),
    [collapsedTocSections],
  );

  const activeParentTocSectionId = useMemo(
    () => findParentTocSectionId(tocEntries, activeTocId),
    [tocEntries, activeTocId],
  );

  const toggleTocSection = useCallback(
    (sectionId: string) => {
      if (!tocModuleKey) return;
      setCollapsedTocSections((prev) => {
        const next = prev.includes(sectionId)
          ? prev.filter((id) => id !== sectionId)
          : [...prev, sectionId];
        saveCollapsedTocSections(tocModuleKey, next);
        return next;
      });
    },
    [tocModuleKey],
  );

  const toggleAllTocSections = useCallback(() => {
    if (!tocModuleKey || collapsibleTocSectionIds.length === 0) return;
    setCollapsedTocSections((prev) => {
      const allCollapsed = collapsibleTocSectionIds.every((id) => prev.includes(id));
      const next = allCollapsed ? [] : [...collapsibleTocSectionIds];
      saveCollapsedTocSections(tocModuleKey, next);
      return next;
    });
  }, [tocModuleKey, collapsibleTocSectionIds]);

  const expandTocSectionForItemId = useCallback(
    (itemId: string) => {
      if (!tocModuleKey) return;
      const parentId = findParentTocSectionId(tocEntries, itemId);
      if (!parentId) return;
      setCollapsedTocSections((prev) => {
        if (!prev.includes(parentId)) return prev;
        const next = prev.filter((id) => id !== parentId);
        saveCollapsedTocSections(tocModuleKey, next);
        return next;
      });
    },
    [tocModuleKey, tocEntries],
  );

  // Auto-expand the enclosing TOC section when deep-linking directly to a module anchor
  const routeAnchor = route.view === 'module' ? route.anchor : undefined;
  useEffect(() => {
    if (routeAnchor) {
      expandTocSectionForItemId(routeAnchor);
    }
  }, [routeAnchor, expandTocSectionForItemId]);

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
    expandTocSectionForItemId(targetDomId);
    setActiveTocId(targetDomId);

    document.getElementById(targetDomId)?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  // Single authoritative Layer-3 Global keyboard shortcut dispatcher (v4.7 E11):
  // Runs in bubble phase AFTER Layer-1 capture popovers/modals and Layer-2 active view listeners,
  // honoring `e.defaultPrevented`, `isShortcutBlockedTarget`, and active popover/modal guards.
  const supportsFilterBarView =
    route.view === 'module' ||
    route.view === 'collections' ||
    route.view === 'graph' ||
    route.view === 'flashcards';
  const isMediaSplitDocked =
    route.view !== 'exam' && Boolean(inspectedMedia && inspectorDock !== 'fullscreen');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (document.querySelector('[data-sk-shortcut-recording="true"]')) return;

      // Command Palette (Mod+KeyK): toggles cleanly even from inside CommandPalette's input
      if (matchesShortcutAction(e, 'open-command-palette', shortcutBindings)) {
        if (commandOpen) {
          const openDialogs = Array.from(
            document.querySelectorAll('[role="dialog"], [role="alertdialog"]'),
          );
          const hasOtherModal = openDialogs.some(
            (dlg) =>
              dlg.getAttribute('role') === 'alertdialog' ||
              !dlg.querySelector('[data-testid="cmdk-close-btn"]'),
          );
          if (hasOtherModal) return;
          e.preventDefault();
          setCommandOpen(false);
          return;
        }
        if (isShortcutBlockedTarget(e, { allowInDrawer: true })) return;
        e.preventDefault();
        openCommandSearch();
        return;
      }

      // Quick Bilingual Search (`/`)
      if (matchesShortcutAction(e, 'quick-search', shortcutBindings)) {
        if (isShortcutBlockedTarget(e)) return;
        e.preventDefault();
        openCommandSearch();
        return;
      }

      // Toggle unified floating filter popover (`\`) across module, collections, graph & flashcards
      if (
        supportsFilterBarView &&
        matchesShortcutAction(e, 'toggle-filter-bar', shortcutBindings)
      ) {
        if (filterBarOpen) {
          if (isShortcutBlockedTarget(e, { allowWhenPopoverOpen: true })) return;
          if (document.querySelector('[data-sk-popover="true"]:not([data-sk-filter-popover="true"])')) {
            return;
          }
          e.preventDefault();
          toggleFilterBar();
          return;
        }
        if (isShortcutBlockedTarget(e)) return;
        e.preventDefault();
        toggleFilterBar();
        return;
      }

      // Toggle left sidebar (`[` or `Mod+B`) on desktop (>=1280px) or slide-out menu on <1280px
      if (matchesShortcutAction(e, 'toggle-left-sidebar', shortcutBindings)) {
        if (route.view === 'exam') return;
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

      // Toggle right outline rail in module desktop view, or global right ContextDrawer elsewhere (`]`)
      if (matchesShortcutAction(e, 'toggle-right-toc', shortcutBindings)) {
        if (route.view === 'exam' && !drawerOpen) return;
        if (isShortcutBlockedTarget(e, { allowInDrawer: drawerOpen })) return;
        e.preventDefault();
        if (route.view === 'module' && viewportTier === 'desktop' && !drawerOpen && !isMediaSplitDocked) {
          handleToggleRightTocClick();
          return;
        }
        if (drawerOpen) {
          closeRightPanel();
        } else if (activeConceptId && activeCourse.concepts[activeConceptId]) {
          openConceptDrawer(activeConceptId);
        } else {
          openAiTutor();
        }
        return;
      }

      // Toggle AI Tutor drawer (`Alt+A`, works from non-input drawer area; prevents macOS `å`)
      if (matchesShortcutAction(e, 'toggle-ai-tutor', shortcutBindings)) {
        if (isShortcutBlockedTarget(e, { allowInDrawer: true })) return;
        e.preventDefault();
        if (drawerOpen && rightPanelTab === 'ai') {
          closeRightPanel();
        } else {
          openAiTutor();
        }
        return;
      }

      // Toggle full-page cloze mode (`Alt+C`, prevents macOS `ç`)
      if (matchesShortcutAction(e, 'toggle-cloze', shortcutBindings)) {
        if (route.view === 'exam') return;
        if (isShortcutBlockedTarget(e)) return;
        e.preventDefault();
        toggleClozeEnabled();
        return;
      }

      // Open Backup & Export Center (`Mod+Shift+E`)
      if (matchesShortcutAction(e, 'open-export-center', shortcutBindings)) {
        if (isShortcutBlockedTarget(e, { allowInDrawer: true })) return;
        e.preventDefault();
        openExportCenter('json');
        return;
      }

      // Open / Toggle Appearance & Typography Dialog (`Mod+Shift+P`)
      if (matchesShortcutAction(e, 'open-appearance', shortcutBindings)) {
        if (appearanceOpen) {
          if (isShortcutBlockedTarget(e, { allowWhenDialogOpen: true })) return;
          const otherModal = document.querySelector(
            '[role="dialog"]:not([data-testid="appearance-dialog"]), [role="alertdialog"]',
          );
          if (otherModal) return;
          e.preventDefault();
          setAppearanceOpen(false);
          return;
        }
        if (isShortcutBlockedTarget(e, { allowInDrawer: true })) return;
        e.preventDefault();
        setAppearanceOpen(true);
        return;
      }

      // Toggle ShortcutHelpDialog (`?`, yields to ExamWorkbench's dedicated modal on exam view)
      if (matchesShortcutAction(e, 'toggle-shortcut-help', shortcutBindings)) {
        if (route.view === 'exam') return;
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
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    shortcutBindings,
    route.view,
    viewportTier,
    mobileMenuOpen,
    commandOpen,
    appearanceOpen,
    drawerOpen,
    rightPanelTab,
    activeConceptId,
    activeCourse.concepts,
    isMediaSplitDocked,
    shortcutHelpOpen,
    supportsFilterBarView,
    filterBarOpen,
    setCommandOpen,
    openCommandSearch,
    openConceptDrawer,
    closeRightPanel,
    openAiTutor,
    toggleClozeEnabled,
    openExportCenter,
    setShortcutHelpOpen,
    toggleShortcutHelp,
    handleToggleLeftSidebarClick,
    handleToggleRightTocClick,
    toggleFilterBar,
  ]);

  // Scroll progress (DOM Ref scaleX — zero per-pixel React re-renders) + hysteresis auto-collapse (y>84 / y<48)
  useEffect(() => {
    const onScroll = () => {
      const y = Math.max(0, window.scrollY);
      const docH = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = docH > 0 ? Math.min(1, Math.max(0, y / docH)) : 0;
      scrollRatioRef.current = ratio;
      const scale = `scaleX(${ratio})`;
      if (collapsedProgressRef.current) {
        collapsedProgressRef.current.style.transform = scale;
      }
      if (openProgressRef.current) {
        openProgressRef.current.style.transform = scale;
      }
      setScrolledDown((prev) => (prev ? y >= 48 : y > 84));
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
  const desktopLeftVisible = !focusMode && !leftSidebarCollapsed;
  const desktopRightTocVisible =
    !focusMode && !rightTocCollapsed && !isAppShellSplit && !drawerOpen && Boolean(activeModule);

  // Resizable desktop left sidebar & right TOC widths (persisted, viewport-clamped >=520px main column)
  const [sidebarWidths, setSidebarWidths] = useState(loadSidebarWidths);
  const [resizingSidebarEdge, setResizingSidebarEdge] = useState<'left' | 'right' | null>(null);
  const sidebarDragRef = useRef<{
    edge: 'left' | 'right';
    pointerId: number;
    startX: number;
    startWidth: number;
  } | null>(null);

  const clampedSidebars = useMemo(
    () =>
      clampSidebarWidths({
        leftWidth: sidebarWidths.leftWidth,
        rightTocWidth: sidebarWidths.rightTocWidth,
        viewportWidth,
        leftVisible: desktopLeftVisible && !isExamFullScreen,
        rightTocVisible: desktopRightTocVisible && !isExamFullScreen,
        drawerWidth: shouldPushMainForDrawer ? effectiveDrawerWidth : 0,
        activeEdge: resizingSidebarEdge ?? undefined,
      }),
    [
      sidebarWidths.leftWidth,
      sidebarWidths.rightTocWidth,
      viewportWidth,
      desktopLeftVisible,
      desktopRightTocVisible,
      isExamFullScreen,
      shouldPushMainForDrawer,
      effectiveDrawerWidth,
      resizingSidebarEdge,
    ],
  );

  const activeDesktopSidebarSumPx =
    viewportTier === 'desktop' && !isExamFullScreen
      ? (desktopLeftVisible ? clampedSidebars.leftWidth : 0) +
        (desktopRightTocVisible ? clampedSidebars.rightTocWidth : 0)
      : 0;
  useSidebarWidthAnchorPin(activeDesktopSidebarSumPx, resizingSidebarEdge !== null);

  const updateSidebarWidth = useCallback(
    (edge: 'left' | 'right', requestedPx: number) => {
      setSidebarWidths((prev) => {
        const clamped = clampSidebarWidths({
          leftWidth: edge === 'left' ? requestedPx : prev.leftWidth,
          rightTocWidth: edge === 'right' ? requestedPx : prev.rightTocWidth,
          viewportWidth: typeof window !== 'undefined' ? window.innerWidth : viewportWidth,
          leftVisible: desktopLeftVisible && !isExamFullScreen,
          rightTocVisible: desktopRightTocVisible && !isExamFullScreen,
          drawerWidth: shouldPushMainForDrawer ? effectiveDrawerWidth : 0,
          activeEdge: edge,
        });
        const next = {
          leftWidth: clamped.leftWidth,
          rightTocWidth: clamped.rightTocWidth,
        };
        saveSidebarWidths(next);
        return next;
      });
    },
    [
      viewportWidth,
      desktopLeftVisible,
      desktopRightTocVisible,
      isExamFullScreen,
      shouldPushMainForDrawer,
      effectiveDrawerWidth,
    ],
  );

  const endSidebarResize = useCallback(() => {
    sidebarDragRef.current = null;
    setResizingSidebarEdge(null);
    document.documentElement.removeAttribute('data-sidebar-resizing');
  }, []);

  useEffect(() => {
    if (!resizingSidebarEdge) return;
    window.addEventListener('blur', endSidebarResize);
    return () => {
      window.removeEventListener('blur', endSidebarResize);
      document.documentElement.removeAttribute('data-sidebar-resizing');
    };
  }, [resizingSidebarEdge, endSidebarResize]);

  const handleSidebarResizePointerDown = useCallback(
    (edge: 'left' | 'right', e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const startWidth =
        edge === 'left' ? clampedSidebars.leftWidth : clampedSidebars.rightTocWidth;
      sidebarDragRef.current = {
        edge,
        pointerId: e.pointerId,
        startX: e.clientX,
        startWidth,
      };
      setResizingSidebarEdge(edge);
      document.documentElement.setAttribute('data-sidebar-resizing', 'true');
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
    },
    [clampedSidebars.leftWidth, clampedSidebars.rightTocWidth],
  );

  const handleSidebarResizePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = sidebarDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const dx = e.clientX - drag.startX;
      const targetWidth = drag.edge === 'left' ? drag.startWidth + dx : drag.startWidth - dx;
      updateSidebarWidth(drag.edge, targetWidth);
    },
    [updateSidebarWidth],
  );

  const handleSidebarResizePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = sidebarDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      endSidebarResize();
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    },
    [endSidebarResize],
  );

  const handleSidebarResizeKeyDown = useCallback(
    (edge: 'left' | 'right', e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 32 : 16;
      const current = edge === 'left' ? clampedSidebars.leftWidth : clampedSidebars.rightTocWidth;
      const minW = edge === 'left' ? LEFT_SIDEBAR_MIN : RIGHT_TOC_MIN;
      const maxW = edge === 'left' ? clampedSidebars.maxLeft : clampedSidebars.maxRight;
      const defW = edge === 'left' ? LEFT_SIDEBAR_DEFAULT : RIGHT_TOC_DEFAULT;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        updateSidebarWidth(edge, edge === 'left' ? current - step : current + step);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        updateSidebarWidth(edge, edge === 'left' ? current + step : current - step);
      } else if (e.key === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        updateSidebarWidth(edge, minW);
      } else if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        updateSidebarWidth(edge, maxW);
      } else if (e.key === 'Enter' || e.key === '0') {
        e.preventDefault();
        e.stopPropagation();
        updateSidebarWidth(edge, defW);
      }
    },
    [clampedSidebars, updateSidebarWidth],
  );

  // Keep --sk-topbar-h, --sk-left-sidebar-w, --sk-left-sidebar-offset, --sk-right-toc-w & visibility attributes synchronized
  useEffect(() => {
    const topbarH = isExamFullScreen || isHeaderCollapsed ? '0px' : '3rem';
    const hasLiveDesktopLeftSidebar =
      viewportTier === 'desktop' && desktopLeftVisible && !isExamFullScreen;
    const leftSidebarOffset = hasLiveDesktopLeftSidebar
      ? `${clampedSidebars.leftWidth}px`
      : '0px';
    const root = document.documentElement;
    root.style.setProperty('--sk-topbar-h', topbarH);
    root.style.setProperty('--sk-left-sidebar-w', `${clampedSidebars.leftWidth}px`);
    root.style.setProperty('--sk-left-sidebar-offset', leftSidebarOffset);
    root.style.setProperty('--sk-right-toc-w', `${clampedSidebars.rightTocWidth}px`);
    root.setAttribute(
      'data-left-sidebar-visible',
      desktopLeftVisible && !isExamFullScreen ? 'true' : 'false',
    );
    root.setAttribute(
      'data-right-toc-visible',
      desktopRightTocVisible && !isExamFullScreen ? 'true' : 'false',
    );
    return () => {
      root.style.setProperty('--sk-topbar-h', '3rem');
      root.style.setProperty('--sk-left-sidebar-offset', '0px');
      root.setAttribute('data-left-sidebar-visible', 'false');
      root.setAttribute('data-right-toc-visible', 'false');
    };
  }, [
    viewportTier,
    isExamFullScreen,
    isHeaderCollapsed,
    desktopLeftVisible,
    desktopRightTocVisible,
    clampedSidebars.leftWidth,
    clampedSidebars.rightTocWidth,
  ]);

  // Measure pinned desktop left-sidebar footer height once on mount / resize into local `--sk-sidebar-footer-h`
  useEffect(() => {
    if (!desktopLeftVisible || isAppShellSplit) return;
    const asideEl = desktopLeftSidebarRef.current;
    const footerEl = desktopSidebarFooterRef.current;
    if (!asideEl || !footerEl) return;

    let lastHeightPx = -1;
    const syncFooterHeight = (measuredBlockSize?: number) => {
      const rawHeight =
        typeof measuredBlockSize === 'number' && measuredBlockSize > 0
          ? measuredBlockSize
          : footerEl.getBoundingClientRect().height || footerEl.offsetHeight;
      const nextPx = Math.ceil(rawHeight);
      if (nextPx > 0 && nextPx !== lastHeightPx) {
        lastHeightPx = nextPx;
        asideEl.style.setProperty('--sk-sidebar-footer-h', `${nextPx}px`);
      }
    };

    syncFooterHeight();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const borderBoxHeight = entries[0]?.borderBoxSize?.[0]?.blockSize;
      syncFooterHeight(borderBoxHeight);
    });
    observer.observe(footerEl);
    return () => observer.disconnect();
  }, [desktopLeftVisible, isAppShellSplit]);

  // Automatically collapse floating filter bar whenever route view or module changes
  const activeRouteKey =
    route.view === 'module'
      ? `module:${route.moduleId}`
      : route.view === 'exam'
        ? `exam:${route.examId}`
        : route.view;
  useEffect(() => {
    setFilterBarOpen(false);
  }, [activeRouteKey, setFilterBarOpen]);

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

  const kbCopy = getKbUiCopy(activeCourse.meta.kbType, locale);
  const showAcademicExamChrome = shouldShowAcademicExamChrome(
    activeCourse.meta,
    activeCourse.exams.length,
  );
  const BrandIcon =
    kbCopy.kbType === 'codebase'
      ? Code2
      : kbCopy.kbType === 'project_log'
        ? ScrollText
        : kbCopy.kbType === 'adr'
          ? Scale
          : kbCopy.kbType === 'research'
            ? FlaskConical
            : GraduationCap;

  const sidebarBrandHeader = (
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
            <BrandIcon className="h-4 w-4" />
          </span>
          <div>
            <div className="text-sm font-semibold tracking-tight text-foreground leading-none">
              ScholarKit
            </div>
            <div
              data-testid="sidebar-brand-subtitle"
              className="mt-0.5 text-[11px] text-muted-foreground"
            >
              {isPortable ? kbCopy.portableSubtitle : kbCopy.brandSubtitle}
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
        <UnifiedSelect<string>
          data-testid="sidebar-course-switcher"
          size="sm"
          value={activeCourse.meta.id}
          onChange={selectCourse}
          ariaLabel={kbCopy.switcherAriaLabel}
          hoverMarquee
          wrapOptionLabels
          preferredPopoverWidth={296}
          className="mt-3 w-full"
          triggerClassName="bg-surface-subtle/75 hover:bg-surface-subtle"
          options={courses.map((c) => {
            const titleText = pickText(c.meta.title);
            const conceptTotal = Object.keys(c.concepts).length;
            return {
              value: c.meta.id,
              label: c.meta.code ? `${c.meta.code} · ${titleText}` : titleText,
              badge: c.meta.code || undefined,
              description:
                locale === 'en'
                  ? `${c.modules.length} units · ${conceptTotal} concepts`
                  : `${c.modules.length} 单元 · ${conceptTotal} 知识点`,
            };
          })}
          renderTriggerValue={(selected, isHovered) => {
            if (!selected) return null;
            const current = courses.find((c) => c.meta.id === selected.value);
            const titleOnly = current ? pickText(current.meta.title) : selected.label;
            return (
              <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
                {current?.meta.code && (
                  <span className="shrink-0 rounded bg-primary-soft/80 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-primary">
                    {current.meta.code}
                  </span>
                )}
                <HoverMarqueeText
                  text={titleOnly}
                  active={isHovered}
                  textClassName="font-medium text-foreground"
                />
              </span>
            );
          }}
        />
      )}
    </div>
  );

  const renderSidebarNav = (scrollable: boolean) => (
    <nav
      aria-label={kbCopy.navAriaLabel}
      className={cn('px-3 py-3 space-y-5', scrollable && 'flex-1 overflow-y-auto')}
    >
      <div className="space-y-0.5">
        <NavItem
          testId="nav-dashboard"
            active={route.view === 'dashboard'}
            icon={LayoutDashboard}
            label={kbCopy.dashboardNav}
            onClick={() => {
              navigate({ view: 'dashboard' });
              setMobileMenuOpen(false);
            }}
          />
          <NavItem
            testId="nav-collections"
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
            testId="nav-flashcards"
            active={route.view === 'flashcards'}
            icon={Sparkles}
            label={
              interfaceMode === 'standard'
                ? formatUxTerm('fsrs', 'standard', locale)
                : t('nav.flashcards')
            }
            badge={dueFsrsCards.length > 0 ? String(dueFsrsCards.length) : undefined}
            badgeVariant="primary"
            onClick={() => {
              navigate({ view: 'flashcards' });
              setMobileMenuOpen(false);
            }}
          />
          {showAcademicExamChrome && (
            <NavItem
              testId="nav-errors"
              active={route.view === 'errors'}
              icon={AlertOctagon}
              label={t('nav.errorsWeakness')}
              badge={errorsWeaknessBadgeCount > 0 ? String(errorsWeaknessBadgeCount) : undefined}
              badgeVariant="core"
              onClick={() => {
                navigate({ view: 'errors' });
                setMobileMenuOpen(false);
              }}
            />
          )}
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
            testId="nav-graph"
            active={route.view === 'graph'}
            icon={Network}
            label={
              interfaceMode === 'standard'
                ? formatUxTerm('prereq_dag', 'standard', locale)
                : t('nav.graph')
            }
            onClick={() => {
              navigate({ view: 'graph' });
              setMobileMenuOpen(false);
            }}
          />
        </div>

        {activeCourse.modules.length > 0 && (
          <div>
            <p
              data-testid="sidebar-modules-heading"
              className="px-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground"
            >
              {kbCopy.modulesNav} ({activeCourse.modules.length})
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

        {showAcademicExamChrome && activeCourse.exams.length > 0 && (
          <div data-testid="sidebar-exams-section">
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
  );

  const sidebarFooterControls = (
    <>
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
          title={
            shortcutBindings['open-export-center']
              ? `${t('export.subtitle')} (${exportCenterKeyLabel})`
              : t('export.subtitle')
          }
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
      </div>
    </>
  );

  const sidebarContent = (
    <div className="flex h-full flex-col sk-safe-bottom">
      {sidebarBrandHeader}
      {renderSidebarNav(true)}
      <div className="border-t border-border p-3 space-y-2">{sidebarFooterControls}</div>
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
          {/* Full-width pointer-events-none reading progress strip when header is collapsed */}
          {route.view === 'module' && (
            <div className="no-print pointer-events-none fixed top-0 left-0 sk-drawer-aware-fixed-top z-40 h-[2.5px] bg-border/40">
              <div
                ref={collapsedProgressRef}
                data-testid="collapsed-scroll-progress"
                className="h-full w-full origin-left bg-primary will-change-transform"
                style={{ transform: `scaleX(${scrollRatioRef.current})` }}
              />
            </div>
          )}

          {/* Horizontally-bounded top hover sensor (dynamically tracks resizable desktop left & right sidebars) */}
          <div
            data-testid="top-hover-zone"
            onMouseEnter={openHeaderOnHover}
            className={cn(
              'no-print fixed top-0 z-40 h-6',
              !desktopRightTocVisible && 'sk-drawer-aware-fixed-top',
            )}
            style={{
              left: desktopLeftVisible ? 'var(--sk-left-sidebar-offset, 0px)' : '0px',
              ...(desktopRightTocVisible
                ? { right: 'var(--sk-right-toc-offset, 0px)' }
                : {}),
              pointerEvents: isHeaderCollapsed ? 'auto' : 'none',
            }}
          >
            {isHeaderCollapsed && (
              <div className="flex justify-center pt-[3px]">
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
              '@container no-print fixed top-0 left-0 sk-drawer-aware-fixed-top z-[var(--z-topbar)] h-12 border-b border-border bg-surface/94 backdrop-blur-md transition-transform duration-200 focus-within:translate-y-0',
              isHeaderCollapsed ? '-translate-y-full shadow-none' : 'translate-y-0 shadow-xs',
            )}
          >
            {/* Subtle reading progress bar along bottom edge of open header in module view */}
            {route.view === 'module' && (
              <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] bg-transparent">
                <div
                  ref={openProgressRef}
                  data-testid="open-scroll-progress"
                  className="h-full w-full origin-left bg-primary/70 will-change-transform"
                  style={{ transform: `scaleX(${scrollRatioRef.current})` }}
                />
              </div>
            )}

            <div
              data-testid="topbar-inner-row"
              className={cn(
                'flex h-full items-center justify-between gap-0.5 @[440px]:gap-1 @[640px]:gap-2 px-1 @[440px]:px-1.5 @[640px]:px-3.5',
                route.view === 'module' &&
                  '@[1280px]:grid @[1280px]:grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)]',
              )}
            >
              {/* Left: Mobile/Tablet menu (<1280px) OR Desktop Left Sidebar Collapse (>=1280px) + Course title */}
              <div
                data-testid="topbar-left-group"
                className={cn(
                  'flex items-center gap-1 @[440px]:gap-1.5 min-w-0 shrink-0 @[1280px]:shrink',
                  route.view === 'module' && '@[1280px]:justify-self-start',
                )}
              >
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
                    'hidden truncate text-xs font-medium text-muted-foreground max-w-[140px] @[1200px]:max-w-[165px] @[1320px]:max-w-none',
                    !drawerOpen && '@[1080px]:inline-block',
                  )}
                >
                  {activeCourse.meta.code ? `${activeCourse.meta.code} · ` : ''}
                  {pickText(activeCourse.meta.title)}
                </span>
              </div>

              {/* Center: Module Study Controls — View Sliders Group | Zero-Shift Cloze Toggle + Filter Trigger */}
              {route.view === 'module' && (
                <div
                  data-testid="topbar-center-group"
                  className="flex min-w-0 shrink-0 items-center gap-1 @[640px]:gap-1.5 @[1080px]:gap-2 @[1280px]:justify-self-center"
                >
                  {/* Group 1: View Presentation Mode Sliders (Reading Density + Language Lens side-by-side) */}
                  <button
                    type="button"
                    onClick={() => setReadingMode(readingMode === 'study' ? 'cram' : 'study')}
                    title={
                      locale === 'en'
                        ? `Toggle ${t('topbar.studyMode')} / ${t('topbar.cramMode')}`
                        : '切换精读 / 速记密度'
                    }
                    className={cn(
                      '@[520px]:hidden inline-flex h-8 xl:h-7 shrink-0 items-center rounded-lg border border-border bg-surface-subtle px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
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

                  <SegmentedControl<ReadingMode>
                    data-testid="topbar-reading-mode-control"
                    ariaLabel={locale === 'en' ? 'Reading density' : '视图密度切换'}
                    size="xs"
                    value={readingMode}
                    onChange={setReadingMode}
                    className="hidden @[520px]:inline-flex h-8 xl:h-7 shrink-0"
                    items={[
                      {
                        id: 'study',
                        label: locale === 'en' ? t('topbar.studyMode') : '精读',
                      },
                      {
                        id: 'cram',
                        label: locale === 'en' ? t('topbar.cramMode') : '速记',
                      },
                    ]}
                  />

                  {/* Compact Language Switcher (<1120px) & Full 4-item SegmentedControl (>=1120px) */}
                  <CompactLanguageSwitcher
                    languageMode={languageMode}
                    options={languageOptions}
                    locale={locale}
                    onChange={setLanguageMode}
                    className="@[1120px]:hidden"
                  />

                  <SegmentedControl<LanguageMode>
                    data-testid="topbar-language-mode-control"
                    ariaLabel={locale === 'en' ? 'Note reading language' : '双语视角切换'}
                    size="xs"
                    value={languageMode}
                    onChange={setLanguageMode}
                    className="hidden @[1120px]:inline-flex h-8 xl:h-7 shrink-0"
                    items={languageOptions.map((opt) => ({
                      id: opt.mode,
                      label: opt.label,
                    }))}
                  />

                  <span
                    aria-hidden="true"
                    className="hidden @[520px]:inline-block h-4 w-px shrink-0 bg-border/80"
                  />

                  {/* Group 2: Active Recall Cloze Split Control (3-state global overwrite; auto-hides toggle when 'none') + Filter Dropdown */}
                  <TopbarClozeSplitControl
                    clozeEnabled={clozeEnabled}
                    clozeVisibilityMode={clozeVisibilityMode}
                    onToggleClozeEnabled={toggleClozeEnabled}
                    onSelectVisibilityMode={(nextMode) => {
                      setClozeVisibilityMode(nextMode);
                      showToast(
                        locale === 'en'
                          ? nextMode === 'all'
                            ? 'Showing all clozes (course defaults + mine) across all cards'
                            : nextMode === 'custom_only'
                              ? 'Showing only your custom clozes (highlights & notes kept)'
                              : 'Cloze effects hidden (highlights & notes kept)'
                          : nextMode === 'all'
                            ? '已切为「全部挖空」（课件默认 + 我的挖空）并同步全部知识卡'
                            : nextMode === 'custom_only'
                              ? '已切为「仅我的挖空」（已剔除默认挖空，保留高亮与批注）'
                              : '已隐藏全部挖空效果（保留高亮与批注）',
                      );
                    }}
                    shortcutHint={shortcutBindings['toggle-cloze'] ? clozeKeyLabel : undefined}
                    locale={locale}
                    clozeAllLabel={t('topbar.clozeAll')}
                  />

                  {/* Unified Single-Layer Filter Trigger (C10: zero outer double-border wrapper) */}
                  <div className="inline-flex shrink-0 items-center gap-1">
                    <UnifiedFilterTrigger
                      open={filterBarOpen}
                      onToggle={toggleFilterBar}
                      activeCount={activeFilterFacetCount}
                      enabled={filterEnabled}
                      onToggleEnabled={toggleFilterEnabled}
                      showPauseToggle={hasConfiguredFilters}
                      label={locale === 'en' ? t('topbar.filter') : '筛选'}
                      compactLabelBreakpoint="hidden @[560px]:inline"
                      shortcutHint={
                        shortcutBindings['toggle-filter-bar'] ? filterBarKeyLabel : undefined
                      }
                      title={
                        shortcutBindings['toggle-filter-bar']
                          ? `${t('topbar.filter')} (${filterBarKeyLabel})`
                          : t('topbar.filter')
                      }
                      ariaLabel={t('topbar.filter')}
                      size="xs"
                      filterGroupId="concept-filter"
                      className="h-8 xl:h-7 min-w-[30px] px-1.5 @[560px]:px-2"
                      data-testid="topbar-filter-toggle"
                      pauseTestId="topbar-filter-enable-toggle"
                    />
                    {hasConfiguredFilters && (
                      <button
                        type="button"
                        data-testid="topbar-filter-reset"
                        data-sk-filter-trigger="true"
                        data-sk-filter-group="concept-filter"
                        onClick={resetConceptFilter}
                        title={locale === 'en' ? 'Clear all filters' : '清空全部筛选条件'}
                        aria-label={locale === 'en' ? 'Clear all filters' : '清空全部筛选条件'}
                        className="inline-flex h-8 w-7 xl:h-7 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-sem-core focus:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Right Utilities: [Search Ctrl+K] | [Globe] [Theme] [Palette] [Shortcuts] | [Pin] [Focus] [TOC] [AI Tutor] */}
              <div
                data-testid="topbar-right-group"
                className={cn(
                  'flex items-center gap-0.5 @[440px]:gap-1 shrink-0',
                  route.view === 'module' && '@[1280px]:justify-self-end',
                )}
              >
                {/* 1. Primary Global Addressing Entry: Command Search */}
                <Button
                  size="xs"
                  variant="outline"
                  data-testid="open-command-palette-btn"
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
                  className="h-8 xl:h-7 min-w-[30px] px-1.5 @[780px]:px-2 gap-1.5 text-muted-foreground hover:text-foreground"
                >
                  <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span className="hidden @[780px]:inline">
                    {locale === 'en' ? t('topbar.search') : '检索'}
                  </span>
                  {shortcutBindings['open-command-palette'] && (
                    <kbd className="hidden @[1320px]:inline rounded border border-border bg-surface-subtle px-1 font-mono text-[10px]">
                      {cmdPaletteKeyLabel}
                    </kbd>
                  )}
                </Button>

                <span
                  aria-hidden="true"
                  className="hidden @[640px]:inline-block mx-0.5 h-4 w-px shrink-0 bg-border/80"
                />

                {/* 2. Global Preferences Cluster (constant order across every page, lightweight ghost styling) */}
                <button
                  type="button"
                  data-testid="ui-locale-toggle"
                  onClick={toggleUiLocale}
                  title={`${t('topbar.localeToggle')} (${activeLocaleDesc.nativeLabel})`}
                  aria-label={t('topbar.localeToggle')}
                  className="inline-flex h-8 xl:h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Globe className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span className="hidden @[440px]:inline text-[11px]">
                    {activeLocaleDesc.shortLabel}
                  </span>
                </button>

                <Button
                  size="icon"
                  variant="ghost"
                  data-testid="topbar-theme-toggle"
                  className="h-8 w-8 xl:h-7 xl:w-7 shrink-0"
                  onClick={toggleTheme}
                  title={
                    theme === 'dark'
                      ? `${t('topbar.themeLight')} (${activePresetName})`
                      : `${t('topbar.themeDark')} (${activePresetName})`
                  }
                  aria-label={theme === 'dark' ? t('topbar.themeLight') : t('topbar.themeDark')}
                >
                  {theme === 'dark' ? (
                    <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </Button>

                <Button
                  size="icon"
                  variant={appearanceOpen ? 'soft' : 'ghost'}
                  data-testid="open-appearance-btn"
                  className="h-8 w-8 xl:h-7 xl:w-7 shrink-0"
                  onClick={() => setAppearanceOpen(true)}
                  title={
                    shortcutBindings['open-appearance']
                      ? `${t('topbar.appearance')} · ${activePresetName} (${appearanceKeyLabel})`
                      : `${t('topbar.appearance')} · ${activePresetName}`
                  }
                  aria-label={t('topbar.appearance')}
                >
                  <Palette className="h-3.5 w-3.5" strokeWidth={1.75} />
                </Button>

                <Button
                  size="icon"
                  variant={shortcutHelpOpen ? 'soft' : 'ghost'}
                  data-testid="open-shortcut-help-btn"
                  className="hidden @[680px]:inline-flex h-8 w-8 xl:h-7 xl:w-7 shrink-0"
                  onClick={toggleShortcutHelp}
                  title={
                    shortcutBindings['toggle-shortcut-help']
                      ? `${t('topbar.shortcuts')} (${shortcutHelpKeyLabel})`
                      : t('topbar.shortcuts')
                  }
                  aria-label={t('topbar.shortcuts')}
                >
                  <Keyboard className="h-3.5 w-3.5" strokeWidth={1.75} />
                </Button>

                <span
                  aria-hidden="true"
                  className="hidden @[760px]:inline-block mx-0.5 h-4 w-px shrink-0 bg-border/80"
                />

                {/* 3. Viewport & Right-Edge Spatial Anchors (Pin -> Focus -> Right TOC -> AI Tutor Drawer) */}
                {route.view === 'module' && (
                  <Button
                    size="icon"
                    variant={headerPinned ? 'soft' : 'ghost'}
                    className="hidden @[760px]:inline-flex h-8 w-8 xl:h-7 xl:w-7 shrink-0"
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

                <Button
                  size="icon"
                  variant="ghost"
                  className="hidden @[960px]:inline-flex h-8 w-8 xl:h-7 xl:w-7 shrink-0"
                  onClick={toggleFocusMode}
                  title={focusMode ? t('topbar.exitFocus') : t('topbar.focusMode')}
                  aria-label={focusMode ? t('topbar.exitFocus') : t('topbar.focusMode')}
                >
                  {focusMode ? (
                    <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </Button>

                {route.view === 'module' && !drawerOpen && !isAppShellSplit && (
                  <Button
                    size="icon"
                    variant="ghost"
                    data-testid="toggle-right-toc-btn"
                    className="hidden xl:inline-flex h-7 w-7 shrink-0"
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
                      <PanelRightOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                    ) : (
                      <PanelRightClose className="h-3.5 w-3.5" strokeWidth={1.75} />
                    )}
                  </Button>
                )}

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
                    'h-8 xl:h-7 min-w-[30px] px-1.5 @[740px]:px-2 gap-1 shrink-0',
                    drawerOpen && rightPanelTab === 'ai'
                      ? 'border border-primary/40 font-medium text-primary ring-1 ring-primary/25'
                      : 'text-primary hover:border-primary/40 hover:bg-primary-soft/50',
                  )}
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span className="hidden @[740px]:inline">{t('topbar.aiTutor')}</span>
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
          {/* Desktop Left Sidebar (>=1280px xl only; constant geometry + GPU-only glide + pinned 0px-gap footer + drag resize handle) */}
          {desktopLeftVisible && (
            <aside
              ref={desktopLeftSidebarRef}
              data-testid="desktop-left-sidebar"
              data-kb-type={kbCopy.kbType}
              style={{ width: `${clampedSidebars.leftWidth}px` }}
              className={cn(
                'no-print hidden xl:block shrink-0 border-r border-border bg-surface/65',
                isAppShellSplit
                  ? 'relative h-full overflow-hidden'
                  : 'relative sticky top-0 -mt-12 h-[100dvh] overflow-hidden contain-[layout_style]',
              )}
            >
              {isAppShellSplit ? (
                sidebarContent
              ) : (
                <>
                  <div
                    data-testid="desktop-left-sidebar-inner"
                    style={{
                      paddingBottom: 'calc(var(--sk-sidebar-footer-h, 136px) + 3rem)',
                    }}
                    className={cn(
                      'h-[calc(100%+3rem)] overflow-y-auto sk-scroll-pane pt-12 transition-transform duration-200 ease-out motion-reduce:transition-none will-change-transform',
                      isHeaderCollapsed ? '-translate-y-12' : 'translate-y-0',
                    )}
                  >
                    {sidebarBrandHeader}
                    {renderSidebarNav(false)}
                  </div>
                  <div
                    ref={desktopSidebarFooterRef}
                    data-testid="desktop-left-sidebar-footer"
                    className="absolute inset-x-0 bottom-0 z-10 bg-surface border-t border-border p-3 space-y-2 sk-safe-bottom"
                  >
                    {sidebarFooterControls}
                  </div>
                </>
              )}

              {/* Accessible Drag Resize Handle mounted on constant-geometry outer <aside> */}
              <div
                role="separator"
                tabIndex={0}
                aria-orientation="vertical"
                aria-label={
                  locale === 'en'
                    ? 'Resize left navigation sidebar (double-click to reset)'
                    : '拖拽调节左侧导航栏宽度（双击恢复默认）'
                }
                aria-valuemin={LEFT_SIDEBAR_MIN}
                aria-valuemax={clampedSidebars.maxLeft}
                aria-valuenow={clampedSidebars.leftWidth}
                data-testid="left-sidebar-resize-handle"
                data-dragging={resizingSidebarEdge === 'left' ? 'true' : 'false'}
                title={
                  locale === 'en'
                    ? 'Drag to resize sidebar · Double-click to reset'
                    : '拖拽调宽侧栏 · 双击恢复默认'
                }
                onPointerDown={(e) => handleSidebarResizePointerDown('left', e)}
                onPointerMove={handleSidebarResizePointerMove}
                onPointerUp={handleSidebarResizePointerUp}
                onPointerCancel={handleSidebarResizePointerUp}
                onLostPointerCapture={endSidebarResize}
                onDoubleClick={() => updateSidebarWidth('left', LEFT_SIDEBAR_DEFAULT)}
                onKeyDown={(e) => handleSidebarResizeKeyDown('left', e)}
                className="sk-sidebar-resize-handle right-0"
              >
                <span className="sk-sidebar-resize-grip" aria-hidden="true" />
              </div>
            </aside>
          )}

          {/* Mobile & Tablet Slide-Out Drawer Sidebar (<1280px) */}
          {mobileMenuOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={kbCopy.navAriaLabel}
              className="no-print fixed inset-0 z-50 flex xl:hidden"
            >
              <div
                className="fixed inset-0 bg-black/40"
                onClick={() => setMobileMenuOpen(false)}
              />
              <aside
                data-kb-type={kbCopy.kbType}
                className="relative z-10 w-72 max-w-[85vw] bg-surface shadow-2xl overscroll-contain"
              >
                {sidebarContent}
              </aside>
            </div>
          )}

          {/* Primary Content Column with Zero-Unmount Non-Blocking Split Media Inspector */}
          <MediaSplitLayout active={!isExamFullScreen} className="flex-1 min-w-0 min-h-0">
            <main
              className={cn(
                'min-w-0 flex-1 px-4 sm:px-8 sk-safe-bottom',
                isAppShellSplit
                  ? 'pt-6 [--sk-pb:1.5rem]'
                  : 'pt-7 [--sk-pb:1.75rem]',
              )}
            >
              {/* Slim Non-Intrusive Local File Mount Reconnect Banner */}
              {showReconnectBanner && (
                <div
                  data-testid="local-mount-reconnect-banner"
                  className="no-print mx-auto mb-5 flex max-w-[var(--sk-page-max-width,1380px)] flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/30 bg-primary-soft/45 px-3.5 py-2.5 text-xs text-foreground shadow-xs transition-[max-width] duration-200"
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

              {/* Floating Cooperative [S#] Citation Return Pill (Alt+Left) */}
              {jumpOriginStack.length > 0 && (
                <div
                  data-testid="citation-return-pill"
                  className="no-print sticky bottom-4 z-30 mt-6 flex justify-center pointer-events-none"
                >
                  <div className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-border-strong bg-surface/95 pl-3 pr-1.5 py-1 text-xs shadow-xl backdrop-blur-md">
                    <button
                      type="button"
                      data-testid="citation-return-btn"
                      onClick={returnToJumpOrigin}
                      title={
                        locale === 'en'
                          ? 'Return to previous reading position (Alt+Left)'
                          : '返回原阅读位置（快捷键 Alt+←）'
                      }
                      className="inline-flex items-center gap-1.5 font-medium text-foreground hover:text-primary transition-colors cursor-pointer"
                    >
                      <CornerUpLeft className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                      <span>
                        {locale === 'en'
                          ? `Return to ${jumpOriginStack[0].label}`
                          : `返回原阅读位置 · ${jumpOriginStack[0].label}`}
                      </span>
                      <kbd className="rounded border border-border bg-surface-subtle px-1 py-0.2 font-mono text-[10px] text-muted-foreground">
                        Alt+←
                      </kbd>
                    </button>
                    <button
                      type="button"
                      onClick={clearJumpOriginStack}
                      aria-label={locale === 'en' ? 'Dismiss return pill' : '关闭回跳提示'}
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              )}
            </main>
          </MediaSplitLayout>

          {/* Desktop Right TOC Rail with Constant Geometry + GPU-Only Glide + Drag Resize Handle */}
          {desktopRightTocVisible && activeModule && (
            <aside
              data-testid="desktop-right-toc"
              style={{ width: `${clampedSidebars.rightTocWidth}px` }}
              className="no-print hidden xl:block shrink-0 border-l border-border/70 relative sticky top-0 -mt-12 h-[100dvh] overflow-hidden contain-[layout_style]"
            >
              {/* Accessible Drag Resize Handle mounted on constant-geometry outer <aside> */}
              <div
                role="separator"
                tabIndex={0}
                aria-orientation="vertical"
                aria-label={
                  locale === 'en'
                    ? 'Resize table of contents sidebar (double-click to reset)'
                    : '拖拽调节右侧目录栏宽度（双击恢复默认）'
                }
                aria-valuemin={RIGHT_TOC_MIN}
                aria-valuemax={clampedSidebars.maxRight}
                aria-valuenow={clampedSidebars.rightTocWidth}
                data-testid="right-toc-resize-handle"
                data-dragging={resizingSidebarEdge === 'right' ? 'true' : 'false'}
                title={
                  locale === 'en'
                    ? 'Drag to resize TOC · Double-click to reset'
                    : '拖拽调宽目录 · 双击恢复默认'
                }
                onPointerDown={(e) => handleSidebarResizePointerDown('right', e)}
                onPointerMove={handleSidebarResizePointerMove}
                onPointerUp={handleSidebarResizePointerUp}
                onPointerCancel={handleSidebarResizePointerUp}
                onLostPointerCapture={endSidebarResize}
                onDoubleClick={() => updateSidebarWidth('right', RIGHT_TOC_DEFAULT)}
                onKeyDown={(e) => handleSidebarResizeKeyDown('right', e)}
                className="sk-sidebar-resize-handle left-0"
              >
                <span className="sk-sidebar-resize-grip" aria-hidden="true" />
              </div>

              <div
                data-testid="desktop-right-toc-inner"
                className={cn(
                  'h-[calc(100%+3rem)] overflow-y-auto sk-scroll-pane px-4 pt-[calc(3rem+1.5rem)] pb-[calc(4rem+3rem)] transition-transform duration-200 ease-out motion-reduce:transition-none will-change-transform',
                  isHeaderCollapsed ? '-translate-y-12' : 'translate-y-0',
                )}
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
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-sem-core hover:underline cursor-pointer"
                  >
                    {isWeakFilterActive ? (
                      <>
                        <Check className="h-3 w-3 shrink-0" strokeWidth={2} />
                        <span>
                          {locale === 'en'
                            ? 'Showing weak items only (click to reset)'
                            : '正只看薄弱项（点击恢复）'}
                        </span>
                      </>
                    ) : locale === 'en' ? (
                      `Filter ${moduleMasterySummary.weak} weak items (L1–L3)`
                    ) : (
                      `筛出 ${moduleMasterySummary.weak} 个薄弱项 (1–3分) →`
                    )}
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
                        const count = moduleFlagCountsByColor[color];
                        const flagShort = getStudyColorShortLabel(color, locale);
                        const flagTooltip = formatStudyColorTooltip(
                          'flag',
                          color,
                          colorLegends,
                          locale,
                          locale === 'en' ? `Filter (${count})` : `点击筛选 (${count})`,
                        );
                        const active =
                          conceptFilter.flagMode === 'colors' &&
                          conceptFilter.flagColors.includes(color);
                        return (
                          <button
                            key={color}
                            type="button"
                            data-testid={`toc-flag-color-pill-${color}`}
                            aria-pressed={active}
                            aria-label={flagTooltip}
                            title={flagTooltip}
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
                            <span className="font-mono">{count}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="mb-2.5 flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-muted-foreground">
                  {t('nav.tableOfContents')}
                </p>
                {collapsibleTocSectionIds.length >= 2 && (
                  <button
                    type="button"
                    data-testid="toc-toggle-all-sections-btn"
                    onClick={toggleAllTocSections}
                    className="rounded px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                  >
                    {collapsibleTocSectionIds.every((id) => collapsedTocSectionSet.has(id))
                      ? locale === 'en'
                        ? 'Expand all'
                        : '全部展开'
                      : locale === 'en'
                        ? 'Collapse all'
                        : '全部收起'}
                  </button>
                )}
              </div>
              <ul className="space-y-1 text-xs" data-testid="toc-grouped-list">
                {tocEntries.map((entry) => {
                  const renderTocLink = (item: (typeof activeModule.toc)[number], nested: boolean) => {
                    const status = item.conceptId ? getConceptStatus(item.conceptId) : null;
                    const itemFlagColor = item.conceptId ? getConceptFlag(item.conceptId) : null;
                    const itemFlagMeta = itemFlagColor ? FLAG_META[itemFlagColor] : null;
                    const itemFlagTooltip = itemFlagColor
                      ? formatStudyColorTooltip('flag', itemFlagColor, colorLegends, locale)
                      : null;
                    const isActive = activeTocId === item.id;
                    const dimmed =
                      Boolean(item.conceptId) &&
                      isConceptFilterActive &&
                      !matchesConceptFilter(item.conceptId!);
                    return (
                      <a
                        href={`#${item.id}`}
                        onClick={(e) => {
                          e.preventDefault();
                          document
                            .getElementById(item.id)
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }}
                        className={cn(
                          'flex min-w-0 flex-1 items-start gap-2 rounded-r border-l-2 py-1 pl-2 pr-1 transition-colors',
                          isActive
                            ? 'border-primary bg-primary-soft/45 font-medium text-primary'
                            : 'border-transparent text-muted-foreground hover:text-foreground',
                          nested && 'text-[11.5px]',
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
                        {itemFlagMeta && itemFlagTooltip && (
                          <span
                            data-testid="toc-item-flag-badge"
                            title={itemFlagTooltip}
                            aria-label={itemFlagTooltip}
                            className={cn('mt-0.5 shrink-0', itemFlagMeta.textClass)}
                          >
                            <Flag className="h-3 w-3" strokeWidth={1.75} />
                          </span>
                        )}
                      </a>
                    );
                  };

                  if (entry.kind === 'orphan') {
                    return <li key={entry.item.id}>{renderTocLink(entry.item, false)}</li>;
                  }

                  const hasChildren = entry.children.length > 0;
                  if (!hasChildren) {
                    return <li key={entry.id}>{renderTocLink(entry.header, false)}</li>;
                  }

                  const isCollapsed = collapsedTocSectionSet.has(entry.id);
                  const hasActiveChildWhileCollapsed =
                    isCollapsed && activeParentTocSectionId === entry.id;
                  const isHeaderActive = activeTocId === entry.header.id;

                  return (
                    <li
                      key={entry.id}
                      data-testid={`toc-section-group-${entry.id}`}
                      data-collapsed={isCollapsed ? 'true' : 'false'}
                      className="space-y-0.5"
                    >
                      <div
                        className={cn(
                          'flex items-start gap-0.5 rounded-r border-l-2 transition-colors',
                          isHeaderActive || hasActiveChildWhileCollapsed
                            ? 'border-primary bg-primary-soft/35'
                            : 'border-transparent',
                        )}
                      >
                        <button
                          type="button"
                          data-testid={`toc-section-toggle-${entry.id}`}
                          aria-expanded={!isCollapsed}
                          aria-label={
                            isCollapsed
                              ? locale === 'en'
                                ? `Expand section ${entry.header.text}`
                                : `展开小节「${entry.header.text}」`
                              : locale === 'en'
                                ? `Collapse section ${entry.header.text}`
                                : `折叠小节「${entry.header.text}」`
                          }
                          onClick={() => toggleTocSection(entry.id)}
                          className="mt-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-3 w-3" strokeWidth={2} />
                          ) : (
                            <ChevronDown className="h-3 w-3" strokeWidth={2} />
                          )}
                        </button>

                        <a
                          href={`#${entry.header.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            document
                              .getElementById(entry.header.id)
                              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}
                          className={cn(
                            'flex min-w-0 flex-1 items-start justify-between gap-1.5 py-1 pr-1 transition-colors',
                            isHeaderActive || hasActiveChildWhileCollapsed
                              ? 'font-medium text-primary'
                              : 'font-medium text-foreground/85 hover:text-foreground',
                          )}
                        >
                          <span className="min-w-0 flex-1 leading-snug">{entry.header.text}</span>
                          {isCollapsed && (
                            <span
                              data-testid={`toc-section-count-${entry.id}`}
                              className={cn(
                                'mt-0.5 shrink-0 rounded-full px-1.5 py-0.2 font-mono text-[10px] tabular-nums',
                                hasActiveChildWhileCollapsed
                                  ? 'bg-primary text-primary-foreground'
                                  : 'bg-surface-subtle text-muted-foreground',
                              )}
                            >
                              {entry.children.length}
                            </span>
                          )}
                        </a>
                      </div>

                      {!isCollapsed && (
                        <ul className="space-y-0.5 pl-4">
                          {entry.children.map((child) => (
                            <li key={child.id}>{renderTocLink(child, true)}</li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
              </div>
            </aside>
          )}
        </div>
      )}

      {/* Hidden global JSON backup file picker shared by desktop & mobile sidebar footers */}
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json"
        onChange={(e) => void handleImportFile(e)}
        className="hidden"
      />

      {/* Appearance, Color Theme, 3-Domain Typography & UI Language Dialog */}
      <AppearanceDialog open={appearanceOpen} onOpenChange={setAppearanceOpen} />

      {/* Singleton 5-Color Personal Legend Notes Editor (`specs/02` §3.3) */}
      <ColorLegendEditorDialog />

      {/* Singleton Interactive Cloze Flashcard Studio (`specs/04` §4.3) */}
      <ClozeStudioModal />

      {/* Modular Backup, Local File Mount & AI Markdown Export Center */}
      <ExportCenterDialog
        forcedTab={exportForcedTab}
        onForcedTabConsumed={consumeExportForcedTab}
      />

      {/* Keyboard Shortcuts Reference Dialog ('?') */}
      <ShortcutHelpDialog />

      {/* Singleton Colored Flag Micro-Toast Host (guaranteed mounted at shell level) */}
      <FlagMicroToastHost />

      {/* Non-intrusive Toast (isolated ToastContext consumer so toasts never re-render AppShell) */}
      <ToastViewport />
    </div>
  );
}

function ToastViewport() {
  const { toastMessage } = useToast();
  if (!toastMessage) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-border-strong bg-foreground px-3.5 py-2 text-xs font-medium text-background shadow-lg dark:border-primary/40 dark:bg-surface-subtle dark:text-foreground"
    >
      {toastMessage}
    </div>
  );
}

function TopbarClozeSplitControl({
  clozeEnabled,
  clozeVisibilityMode,
  onToggleClozeEnabled,
  onSelectVisibilityMode,
  shortcutHint,
  locale,
  clozeAllLabel,
}: {
  clozeEnabled: boolean;
  clozeVisibilityMode: ClozeVisibilityMode;
  onToggleClozeEnabled: () => void;
  onSelectVisibilityMode: (mode: ClozeVisibilityMode) => void;
  shortcutHint?: string;
  locale: UiLocale;
  clozeAllLabel: string;
}) {
  const isEn = locale === 'en';
  const [menuOpen, setMenuOpen] = useState(false);
  const groupRef = useRef<HTMLDivElement | null>(null);
  const popover = useStackedAnchoredPopover({
    open: menuOpen,
    onOpenChange: setMenuOpen,
    layerId: 'topbar-cloze-visibility-menu',
    anchorRef: groupRef,
    preferredWidth: 264,
    minWidth: 236,
    estimatedHeight: 168,
    maxHeightCap: 240,
    align: 'end',
    margin: 8,
  });

  const options: ReadonlyArray<{
    id: ClozeVisibilityMode;
    label: string;
    desc: string;
  }> = [
    {
      id: 'all',
      label: isEn ? 'All Clozes' : '全部挖空',
      desc: isEn
        ? 'Course default clozes + your custom clozes'
        : '显示课件默认挖空与我新建的挖空',
    },
    {
      id: 'custom_only',
      label: isEn ? 'My Clozes Only' : '仅我的挖空',
      desc: isEn
        ? 'Strip course default clozes; keep mine, highlights & notes'
        : '剔除课件默认挖空，保留我的挖空、高亮与批注',
    },
    {
      id: 'none',
      label: isEn ? 'Hide Cloze Effects' : '隐藏挖空效果',
      desc: isEn
        ? 'Clean reading view; keep highlights & annotations only'
        : '不显示任何挖空效果与显隐钮，仅保留高亮与批注',
    },
  ];

  const isNone = clozeVisibilityMode === 'none';
  const isCustomOnly = clozeVisibilityMode === 'custom_only';

  return (
    <div ref={groupRef} data-testid="topbar-cloze-split-group" className="relative inline-flex shrink-0">
      {isNone ? (
        /* When cloze effects are completely hidden, omit the redundant mask toggle — show single quiet mode trigger */
        <button
          type="button"
          data-testid="topbar-cloze-mode-trigger"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((v) => !v)}
          title={
            isEn
              ? 'Cloze effects hidden (click to switch visibility mode)'
              : '挖空效果已隐藏（点击可切回「仅我的」或「全部挖空」）'
          }
          className={cn(
            'inline-flex h-8 xl:h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-xs whitespace-nowrap transition-colors cursor-pointer',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            menuOpen
              ? 'border-primary/45 bg-primary-soft/55 text-primary font-medium'
              : 'border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
          )}
        >
          <EyeOff className="h-3.5 w-3.5 shrink-0 opacity-75" strokeWidth={1.75} />
          <span className="hidden @[660px]:inline">
            {isEn ? 'Cloze: Off' : '挖空: 已隐藏'}
          </span>
          <ChevronDown className="h-3 w-3 shrink-0 opacity-75" strokeWidth={1.75} />
        </button>
      ) : (
        /* Unified Split Control matching KnowledgeCard's [Cloze | Manage] grammar */
        <div
          className={cn(
            'inline-flex h-8 xl:h-7 shrink-0 items-stretch overflow-hidden rounded-lg border text-xs transition-colors',
            clozeEnabled
              ? 'border-primary/45 bg-primary-soft text-primary'
              : 'border-border bg-surface text-muted-foreground',
          )}
        >
          <button
            type="button"
            data-testid="topbar-cloze-toggle"
            aria-pressed={clozeEnabled}
            onClick={onToggleClozeEnabled}
            title={
              shortcutHint ? `${clozeAllLabel} (${shortcutHint})` : clozeAllLabel
            }
            aria-label={clozeAllLabel}
            className={cn(
              'inline-flex items-center justify-center gap-1 px-2 whitespace-nowrap transition-colors cursor-pointer',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              clozeEnabled
                ? 'font-medium text-primary hover:bg-primary-soft'
                : 'hover:bg-surface-subtle hover:text-foreground',
            )}
          >
            {clozeEnabled ? (
              <EyeOff className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            ) : (
              <Eye className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            )}
            <span className="hidden @[660px]:inline @[1120px]:hidden">
              {isCustomOnly ? (isEn ? 'Mine' : '仅我的') : isEn ? 'Cloze' : '挖空'}
            </span>
            <span className="hidden @[1120px]:inline">
              {isCustomOnly ? (isEn ? 'My Clozes' : '仅我的挖空') : clozeAllLabel}
            </span>
          </button>

          <button
            type="button"
            data-testid="topbar-cloze-mode-trigger"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={isEn ? 'Cloze display scope' : '切换挖空显示模式'}
            title={isEn ? 'Choose cloze display mode (applies to all cards)' : '选择挖空显示模式（同步覆写全部知识卡）'}
            onClick={() => setMenuOpen((v) => !v)}
            className={cn(
              'inline-flex w-6 items-center justify-center border-l transition-colors cursor-pointer',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              clozeEnabled
                ? 'border-primary/25 hover:bg-primary/15 text-primary'
                : 'border-border/80 hover:bg-surface-subtle hover:text-foreground',
              menuOpen && 'bg-primary-soft/65 text-primary',
            )}
          >
            <ChevronDown className="h-3 w-3 shrink-0" strokeWidth={1.75} />
          </button>
        </div>
      )}

      {menuOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popover.popoverRef}
            data-sk-popover="true"
            role="menu"
            data-testid="topbar-cloze-mode-menu"
            style={{
              left: popover.position.left,
              top: popover.position.top,
              bottom: popover.position.bottom,
              width: popover.position.width,
            }}
            className="no-print fixed z-[var(--z-nested-popover)] rounded-xl border border-border-strong bg-surface p-1.5 text-left text-foreground shadow-xl dark:shadow-[0_12px_28px_rgba(18,22,30,0.45)]"
          >
            <div className="px-2 py-1 text-[10.5px] font-medium text-muted-foreground">
              {isEn
                ? 'Cloze Display Mode (applies to all cards)'
                : '挖空显示模式（切换后自动同步全部知识卡）'}
            </div>
            <div className="space-y-0.5">
              {options.map((opt) => {
                const active = clozeVisibilityMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    data-testid={`topbar-cloze-mode-${opt.id}`}
                    onClick={() => {
                      onSelectVisibilityMode(opt.id);
                      setMenuOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer',
                      active
                        ? 'bg-primary-soft/65 text-primary'
                        : 'text-foreground hover:bg-surface-subtle',
                    )}
                  >
                    <span className="mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                      {active && <Check className="h-3.5 w-3.5" strokeWidth={2} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-medium leading-snug">{opt.label}</span>
                      <span className="block text-[10.5px] leading-snug text-muted-foreground">
                        {opt.desc}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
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
          'inline-flex h-8 xl:h-7 shrink-0 items-center gap-1 rounded-lg border border-border bg-surface-subtle px-2 text-xs font-medium text-foreground hover:bg-surface transition-colors cursor-pointer whitespace-nowrap',
          open && 'border-primary/50 bg-primary-soft/50 text-primary',
          className,
        )}
      >
        <Languages className="hidden @[440px]:inline h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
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
