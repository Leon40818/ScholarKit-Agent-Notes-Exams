import React, { useCallback, useEffect, useState } from 'react';
import {
  Globe,
  Keyboard,
  Maximize2,
  Minimize2,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  PinOff,
  Palette,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useStudy } from '@/engine/study-context';
import { Button } from '@/components/ui/button';
import { getLocaleDescriptor, useI18n } from '@/lib/i18n';
import { formatShortcutCombo, useShortcutBindings } from '@/lib/shortcuts';
import { cn } from '@/lib/utils';

export interface GlobalPreferencesClusterProps {
  /** Override shortcut help trigger (e.g. ExamWorkbench opens exam-specific shortcuts). */
  onOpenShortcuts?: () => void;
  /** Override pressed/active state for the shortcuts help button. */
  shortcutsOpen?: boolean;
  /** Show browser Fullscreen toggle (`Maximize2` / `Minimize2`), enabled in ExamWorkbench. */
  showFullscreenToggle?: boolean;
  /** Controlled browser fullscreen state (falls back to live `document.fullscreenElement` tracking). */
  isFullscreen?: boolean;
  /** Controlled browser fullscreen toggle callback (falls back to native Fullscreen API). */
  onToggleFullscreen?: () => void;
  /** Hide the AI Tutor (`Sparkles`) button; also automatically hidden when `strictExamMode` is active. */
  hideAiTutor?: boolean;
  /** Override AI Tutor click handler (defaults to `StudyContext.openAiTutor()`). */
  onOpenAiTutor?: () => void;
  /** Show topbar Pin toggle (used by AppShell on module view). */
  showPinToggle?: boolean;
  headerPinned?: boolean;
  onToggleHeaderPinned?: () => void;
  /** Show reading Focus Mode toggle (used by AppShell). */
  showFocusModeToggle?: boolean;
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  /** Show right TOC rail toggle (used by AppShell desktop module view). */
  showRightTocToggle?: boolean;
  rightTocCollapsed?: boolean;
  onToggleRightToc?: () => void;
  /** Render a hairline divider between core preferences (`Globe..Keyboard`) and trailing controls. */
  showDividerAfterPrefs?: boolean;
  /** Use `@[...]` container-query breakpoints when hosted inside an `@container` header (AppShell). */
  useContainerQueries?: boolean;
  /** Optional extra controls rendered immediately before the AI Tutor button. */
  beforeAiSlot?: React.ReactNode;
  className?: string;
}

/**
 * Shared right-edge global preferences & utility cluster reused identically by both
 * `AppShell` and `ExamWorkbench` (`specs/02` §1).
 *
 * Constant icon order (left-to-right, 1.75px linear Lucide icons):
 * `Globe` -> `Sun/Moon` -> `Palette` -> `Keyboard` -> [optional Pin / Focus / Right TOC / Fullscreen] -> [optional Sparkles AI Tutor]
 */
export function GlobalPreferencesCluster({
  onOpenShortcuts,
  shortcutsOpen,
  showFullscreenToggle = false,
  isFullscreen: controlledFullscreen,
  onToggleFullscreen,
  hideAiTutor = false,
  onOpenAiTutor,
  showPinToggle = false,
  headerPinned: controlledHeaderPinned,
  onToggleHeaderPinned,
  showFocusModeToggle = false,
  focusMode: controlledFocusMode,
  onToggleFocusMode,
  showRightTocToggle = false,
  rightTocCollapsed: controlledRightTocCollapsed,
  onToggleRightToc,
  showDividerAfterPrefs = false,
  useContainerQueries = false,
  beforeAiSlot,
  className,
}: GlobalPreferencesClusterProps) {
  const {
    theme,
    toggleTheme,
    uiLocale,
    toggleUiLocale,
    activeThemePreset,
    appearanceOpen,
    setAppearanceOpen,
    shortcutHelpOpen,
    toggleShortcutHelp,
    headerPinned: ctxHeaderPinned,
    toggleHeaderPinned: ctxToggleHeaderPinned,
    focusMode: ctxFocusMode,
    toggleFocusMode: ctxToggleFocusMode,
    rightTocCollapsed: ctxRightTocCollapsed,
    toggleRightToc: ctxToggleRightToc,
    drawerOpen,
    rightPanelTab,
    openAiTutor,
    strictExamMode,
  } = useStudy();
  const { locale, t, pickText } = useI18n();
  const { bindings: shortcutBindings } = useShortcutBindings();

  const [internalFullscreen, setInternalFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false,
  );

  useEffect(() => {
    if (!showFullscreenToggle || controlledFullscreen !== undefined || typeof document === 'undefined') {
      return;
    }
    const syncFs = () => setInternalFullscreen(Boolean(document.fullscreenElement));
    syncFs();
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, [showFullscreenToggle, controlledFullscreen]);

  const effectiveFullscreen =
    controlledFullscreen !== undefined ? controlledFullscreen : internalFullscreen;

  const handleFullscreenToggle = useCallback(() => {
    if (onToggleFullscreen) {
      onToggleFullscreen();
      return;
    }
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, [onToggleFullscreen]);

  const activeLocaleDesc = getLocaleDescriptor(uiLocale);
  const activePresetName = pickText(activeThemePreset.name);
  const appearanceKeyLabel = formatShortcutCombo(shortcutBindings['open-appearance']);
  const shortcutHelpKeyLabel = formatShortcutCombo(shortcutBindings['toggle-shortcut-help']);
  const rightTocKeyLabel = formatShortcutCombo(shortcutBindings['toggle-right-toc']);
  const aiTutorKeyLabel = formatShortcutCombo(shortcutBindings['toggle-ai-tutor']);

  const effectiveShortcutsOpen =
    shortcutsOpen !== undefined ? shortcutsOpen : shortcutHelpOpen;
  const effectiveHeaderPinned =
    controlledHeaderPinned !== undefined ? controlledHeaderPinned : ctxHeaderPinned;
  const effectiveFocusMode =
    controlledFocusMode !== undefined ? controlledFocusMode : ctxFocusMode;
  const effectiveRightTocCollapsed =
    controlledRightTocCollapsed !== undefined ? controlledRightTocCollapsed : ctxRightTocCollapsed;
  const effectiveHideAiTutor = hideAiTutor || strictExamMode;

  const handleShortcutsClick = onOpenShortcuts ?? toggleShortcutHelp;
  const handlePinClick = onToggleHeaderPinned ?? ctxToggleHeaderPinned;
  const handleFocusClick = onToggleFocusMode ?? ctxToggleFocusMode;
  const handleRightTocClick = onToggleRightToc ?? ctxToggleRightToc;
  const handleAiTutorClick = onOpenAiTutor ?? (() => openAiTutor());

  const localeShortLabelClass = useContainerQueries
    ? 'hidden @[440px]:inline text-[11px]'
    : 'hidden sm:inline text-[11px]';
  const shortcutsBtnVisibilityClass = useContainerQueries
    ? 'hidden @[680px]:inline-flex'
    : 'hidden sm:inline-flex';
  const dividerVisibilityClass = useContainerQueries
    ? 'hidden @[760px]:inline-block'
    : 'hidden sm:inline-block';
  const pinVisibilityClass = useContainerQueries
    ? 'hidden @[760px]:inline-flex'
    : 'hidden sm:inline-flex';
  const focusVisibilityClass = useContainerQueries
    ? 'hidden @[960px]:inline-flex'
    : 'hidden md:inline-flex';
  const aiLabelVisibilityClass = useContainerQueries
    ? 'hidden @[740px]:inline'
    : 'hidden md:inline';
  const aiBtnPaddingClass = useContainerQueries
    ? 'px-1.5 @[740px]:px-2'
    : 'px-1.5 md:px-2';

  const hasTrailingSection =
    showPinToggle ||
    showFocusModeToggle ||
    showFullscreenToggle ||
    showRightTocToggle ||
    Boolean(beforeAiSlot) ||
    !effectiveHideAiTutor;

  const content = (
    <>
      {/* 1. UI Locale Toggle (Globe) */}
      <button
        type="button"
        data-testid="ui-locale-toggle"
        onClick={toggleUiLocale}
        title={`${t('topbar.localeToggle')} (${activeLocaleDesc.nativeLabel})`}
        aria-label={t('topbar.localeToggle')}
        className="inline-flex h-8 xl:h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer whitespace-nowrap"
      >
        <Globe className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
        <span className={localeShortLabelClass}>{activeLocaleDesc.shortLabel}</span>
      </button>

      {/* 2. Light / Dark Mode Toggle (Sun / Moon) */}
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

      {/* 3. Appearance & Typography Dialog Trigger (Palette) */}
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

      {/* 4. Keyboard Shortcuts Help Trigger (Keyboard) */}
      <Button
        size="icon"
        variant={effectiveShortcutsOpen ? 'soft' : 'ghost'}
        data-testid="open-shortcut-help-btn"
        className={cn(shortcutsBtnVisibilityClass, 'h-8 w-8 xl:h-7 xl:w-7 shrink-0')}
        onClick={handleShortcutsClick}
        title={
          shortcutBindings['toggle-shortcut-help']
            ? `${t('topbar.shortcuts')} (${shortcutHelpKeyLabel})`
            : t('topbar.shortcuts')
        }
        aria-label={t('topbar.shortcuts')}
      >
        <Keyboard className="h-3.5 w-3.5" strokeWidth={1.75} />
      </Button>

      {showDividerAfterPrefs && hasTrailingSection && (
        <span
          aria-hidden="true"
          className={cn(dividerVisibilityClass, 'mx-0.5 h-4 w-px shrink-0 bg-border/80')}
        />
      )}

      {/* Optional AppShell Spatial Anchor: Topbar Pin */}
      {showPinToggle && (
        <Button
          size="icon"
          variant={effectiveHeaderPinned ? 'soft' : 'ghost'}
          className={cn(pinVisibilityClass, 'h-8 w-8 xl:h-7 xl:w-7 shrink-0')}
          onClick={handlePinClick}
          title={
            effectiveHeaderPinned
              ? locale === 'en'
                ? 'Unpin top bar (auto-hide on scroll)'
                : '取消钉住（滚动自动收起，顶部悬停展开）'
              : locale === 'en'
                ? 'Pin top bar open'
                : '钉住顶部工具栏常驻显示'
          }
          aria-label={
            effectiveHeaderPinned ? t('topbar.collapseHeader') : t('topbar.expandHeader')
          }
        >
          {effectiveHeaderPinned ? (
            <Pin className="h-3.5 w-3.5" strokeWidth={1.75} />
          ) : (
            <PinOff className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
        </Button>
      )}

      {/* Optional AppShell Spatial Anchor: Reading Focus Mode */}
      {showFocusModeToggle && (
        <Button
          size="icon"
          variant="ghost"
          className={cn(focusVisibilityClass, 'h-8 w-8 xl:h-7 xl:w-7 shrink-0')}
          onClick={handleFocusClick}
          title={effectiveFocusMode ? t('topbar.exitFocus') : t('topbar.focusMode')}
          aria-label={effectiveFocusMode ? t('topbar.exitFocus') : t('topbar.focusMode')}
        >
          {effectiveFocusMode ? (
            <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
        </Button>
      )}

      {/* 5. Optional Browser Fullscreen Toggle (ExamWorkbench) */}
      {showFullscreenToggle && (
        <Button
          size="icon"
          variant={effectiveFullscreen ? 'soft' : 'ghost'}
          data-testid="topbar-fullscreen-toggle"
          className="h-8 w-8 xl:h-7 xl:w-7 shrink-0"
          onClick={handleFullscreenToggle}
          title={
            effectiveFullscreen
              ? locale === 'en'
                ? 'Exit fullscreen'
                : '退出全屏'
              : locale === 'en'
                ? 'Enter fullscreen'
                : '进入全屏'
          }
          aria-label={
            effectiveFullscreen
              ? locale === 'en'
                ? 'Exit fullscreen'
                : '退出全屏'
              : locale === 'en'
                ? 'Enter fullscreen'
                : '进入全屏'
          }
        >
          {effectiveFullscreen ? (
            <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
        </Button>
      )}

      {/* Optional AppShell Spatial Anchor: Right TOC Rail */}
      {showRightTocToggle && (
        <Button
          size="icon"
          variant="ghost"
          data-testid="toggle-right-toc-btn"
          className="hidden xl:inline-flex h-7 w-7 shrink-0"
          onClick={handleRightTocClick}
          title={
            effectiveRightTocCollapsed || effectiveFocusMode
              ? shortcutBindings['toggle-right-toc']
                ? `${t('nav.expandToc')} (${rightTocKeyLabel})`
                : t('nav.expandToc')
              : shortcutBindings['toggle-right-toc']
                ? `${t('nav.collapseToc')} (${rightTocKeyLabel})`
                : t('nav.collapseToc')
          }
          aria-label={
            effectiveRightTocCollapsed || effectiveFocusMode
              ? t('nav.expandToc')
              : t('nav.collapseToc')
          }
        >
          {effectiveRightTocCollapsed || effectiveFocusMode ? (
            <PanelRightOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
          ) : (
            <PanelRightClose className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
        </Button>
      )}

      {beforeAiSlot}

      {/* 6. AI Tutor Drawer Trigger (Sparkles — hidden in Strict CBT Exam mode) */}
      {!effectiveHideAiTutor && (
        <Button
          size="xs"
          variant={drawerOpen && rightPanelTab === 'ai' ? 'soft' : 'outline'}
          data-testid="open-ai-tutor-btn"
          onClick={handleAiTutorClick}
          title={
            shortcutBindings['toggle-ai-tutor']
              ? `${t('topbar.aiTutor')} (${aiTutorKeyLabel})`
              : t('topbar.aiTutor')
          }
          aria-label={t('topbar.aiTutor')}
          className={cn(
            'h-8 xl:h-7 min-w-[30px] gap-1 shrink-0',
            aiBtnPaddingClass,
            drawerOpen && rightPanelTab === 'ai'
              ? 'border border-primary/40 font-medium text-primary ring-1 ring-primary/25'
              : 'text-primary hover:border-primary/40 hover:bg-primary-soft/50',
          )}
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span className={aiLabelVisibilityClass}>{t('topbar.aiTutor')}</span>
        </Button>
      )}
    </>
  );

  if (className) {
    return (
      <div
        data-testid="global-preferences-cluster"
        className={cn('inline-flex items-center gap-0.5 sm:gap-1 shrink-0', className)}
      >
        {content}
      </div>
    );
  }

  return content;
}
