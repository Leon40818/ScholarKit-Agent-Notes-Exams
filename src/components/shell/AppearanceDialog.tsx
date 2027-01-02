import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Globe,
  Highlighter,
  Languages,
  Maximize2,
  Moon,
  Palette,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Type,
} from 'lucide-react';
import {
  COLOR_LEGEND_CHANNELS,
  STUDY_COLORS,
  type ColorLegendChannel,
} from '@/lib/annotation-colors';
import {
  AI_FONT_PRESETS,
  AI_SIZE_PRESETS,
  BODY_FONT_PRESETS,
  CODE_FONT_PRESETS,
  CONTENT_WIDTH_PRESETS,
  PROSE_SIZE_PRESETS,
  contrastRatio,
  getContentWidthPreset,
  getThemePresetsByMode,
  hasCustomSeeds,
  isValidHexColor,
  normalizeHexColor,
  resolveAiFontStack,
  resolveThemePalette,
  type ContentWidthId,
  type DarkThemePresetId,
  type LightThemePresetId,
  type ThemeSeedOverrides,
} from '@/lib/appearance';
import { UI_LOCALES, useI18n } from '@/lib/i18n';
import { useInterfaceMode } from '@/lib/ux-mode';
import { useColorLegends, useStudy } from '@/engine/study-context';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageInfoButton } from '@/components/ui/page-info-button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { UnderlineTabs } from '@/components/ui/underline-tabs';
import { StudyAnnotationsColorPanel } from '@/components/ui/color-legend-editor-dialog';
import { getAppearanceTabGuides } from '@/lib/tab-info-guides';
import { cn } from '@/lib/utils';

export type AppearanceTabId = 'theme' | 'annotations' | 'typography' | 'language';
type SeedKey = keyof ThemeSeedOverrides;

export interface AppearanceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: AppearanceTabId;
  initialChannel?: ColorLegendChannel;
}

export function AppearanceDialog({
  open,
  onOpenChange,
  initialTab = 'theme',
  initialChannel = 'flag',
}: AppearanceDialogProps) {
  const {
    theme,
    setTheme,
    appearance,
    updateAppearance,
    resetAppearance,
    uiLocale,
    setUiLocale,
    activeThemePreset,
    showToast,
  } = useStudy();
  const { locale, t, pickText } = useI18n();
  const { mode: interfaceMode, setMode: setInterfaceMode } = useInterfaceMode();
  const {
    colorLegends,
    isColorLegendEditorOpen,
    colorLegendEditorInitialTab,
    colorLegendOpenRequestSeq,
    closeColorLegendEditor,
  } = useColorLegends();

  const configuredLegendCount = useMemo(() => {
    let total = 0;
    for (const ch of COLOR_LEGEND_CHANNELS) {
      for (const color of STUDY_COLORS) {
        if (colorLegends[ch]?.[color]?.trim()) {
          total += 1;
        }
      }
    }
    return total;
  }, [colorLegends]);

  const effectiveOpen = open || isColorLegendEditorOpen;
  const [activeTab, setActiveTab] = useState<AppearanceTabId>(initialTab);
  const [annotationsChannel, setAnnotationsChannel] = useState<ColorLegendChannel>(initialChannel);
  const prevOpenRef = useRef(false);
  const lastHandledLegendSeqRef = useRef(colorLegendOpenRequestSeq);

  // Edge-triggered tab initialization on open (false -> true) so saving settings never jumps tabs
  useEffect(() => {
    const justOpened = effectiveOpen && !prevOpenRef.current;
    const legendRequested = colorLegendOpenRequestSeq !== lastHandledLegendSeqRef.current;

    if (legendRequested) {
      lastHandledLegendSeqRef.current = colorLegendOpenRequestSeq;
      if (isColorLegendEditorOpen) {
        setActiveTab('annotations');
        setAnnotationsChannel(colorLegendEditorInitialTab);
      }
    } else if (justOpened) {
      if (isColorLegendEditorOpen) {
        setActiveTab('annotations');
        setAnnotationsChannel(colorLegendEditorInitialTab);
      } else {
        setActiveTab(initialTab);
        setAnnotationsChannel(initialChannel);
      }
    }
    prevOpenRef.current = effectiveOpen;
  }, [
    effectiveOpen,
    isColorLegendEditorOpen,
    colorLegendEditorInitialTab,
    colorLegendOpenRequestSeq,
    initialTab,
    initialChannel,
  ]);

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      if (open) onOpenChange(false);
      if (isColorLegendEditorOpen) closeColorLegendEditor();
    } else {
      onOpenChange(true);
    }
  };

  const modePresets = useMemo(() => getThemePresetsByMode(theme), [theme]);
  const activeSeeds: ThemeSeedOverrides =
    theme === 'dark' ? appearance.customSeedsDark : appearance.customSeedsLight;
  const customSeedsActive = hasCustomSeeds(activeSeeds);
  const resolvedPalette = useMemo(
    () => resolveThemePalette(theme, appearance),
    [theme, appearance],
  );

  // Local hex text input drafts synced whenever active mode/preset/seeds change
  const [seedDrafts, setSeedDrafts] = useState<Record<SeedKey, string>>({
    background: resolvedPalette.background,
    foreground: resolvedPalette.foreground,
    primary: resolvedPalette.primary,
  });
  const [seedErrors, setSeedErrors] = useState<Partial<Record<SeedKey, boolean>>>({});

  useEffect(() => {
    setSeedDrafts({
      background: resolvedPalette.background,
      foreground: resolvedPalette.foreground,
      primary: resolvedPalette.primary,
    });
    setSeedErrors({});
  }, [
    resolvedPalette.background,
    resolvedPalette.foreground,
    resolvedPalette.primary,
    theme,
    activeThemePreset.id,
  ]);

  const fgBgContrast = useMemo(
    () => contrastRatio(resolvedPalette.foreground, resolvedPalette.background),
    [resolvedPalette.foreground, resolvedPalette.background],
  );
  const primaryBtnContrast = useMemo(
    () => contrastRatio(resolvedPalette.primaryForeground, resolvedPalette.primary),
    [resolvedPalette.primaryForeground, resolvedPalette.primary],
  );

  const activeProseSizeMeta =
    PROSE_SIZE_PRESETS.find((s) => s.id === appearance.proseSize) ?? PROSE_SIZE_PRESETS[1];
  const activeAiSizeMeta =
    AI_SIZE_PRESETS.find((s) => s.id === appearance.aiSize) ?? AI_SIZE_PRESETS[1];
  const activeContentWidthMeta = getContentWidthPreset(appearance.contentWidth);

  const handleSelectPreset = (presetId: string) => {
    if (theme === 'dark') {
      updateAppearance({
        darkThemeId: presetId as DarkThemePresetId,
        customSeedsDark: {},
      });
    } else {
      updateAppearance({
        lightThemeId: presetId as LightThemePresetId,
        customSeedsLight: {},
      });
    }
  };

  const applySeedValue = (key: SeedKey, hex: string) => {
    const normalized = normalizeHexColor(hex);
    if (!normalized) return;
    if (theme === 'dark') {
      updateAppearance({
        customSeedsDark: {
          ...appearance.customSeedsDark,
          [key]: normalized,
        },
      });
    } else {
      updateAppearance({
        customSeedsLight: {
          ...appearance.customSeedsLight,
          [key]: normalized,
        },
      });
    }
  };

  const handleSeedColorPickerChange = (key: SeedKey, value: string) => {
    const upper = value.toUpperCase();
    setSeedDrafts((prev) => ({ ...prev, [key]: upper }));
    setSeedErrors((prev) => ({ ...prev, [key]: false }));
    applySeedValue(key, upper);
  };

  const handleSeedHexInputChange = (key: SeedKey, raw: string) => {
    const trimmed = raw.trim();
    const withHash = trimmed.length > 0 && !trimmed.startsWith('#') ? `#${trimmed}` : trimmed;
    setSeedDrafts((prev) => ({ ...prev, [key]: raw }));

    if (isValidHexColor(withHash)) {
      setSeedErrors((prev) => ({ ...prev, [key]: false }));
      applySeedValue(key, withHash);
    } else {
      setSeedErrors((prev) => ({ ...prev, [key]: raw.trim().length > 0 }));
    }
  };

  const handleSeedHexInputBlur = (key: SeedKey) => {
    const raw = seedDrafts[key].trim();
    const candidate = raw.length > 0 && !raw.startsWith('#') ? `#${raw}` : raw;
    const normalized = normalizeHexColor(candidate);
    if (normalized) {
      setSeedDrafts((prev) => ({ ...prev, [key]: normalized }));
      setSeedErrors((prev) => ({ ...prev, [key]: false }));
      applySeedValue(key, normalized);
    } else {
      // Revert to currently active resolved hex value cleanly
      setSeedDrafts((prev) => ({ ...prev, [key]: resolvedPalette[key] }));
      setSeedErrors((prev) => ({ ...prev, [key]: false }));
    }
  };

  const handleResetSeeds = () => {
    if (theme === 'dark') {
      updateAppearance({ customSeedsDark: {} });
    } else {
      updateAppearance({ customSeedsLight: {} });
    }
    showToast(
      locale === 'en'
        ? `Restored ${pickText(activeThemePreset.name)} default colors`
        : `已恢复「${pickText(activeThemePreset.name)}」预设配色`,
    );
  };

  const handleResetAll = () => {
    resetAppearance();
    showToast(
      locale === 'en'
        ? 'All appearance & typography settings reset to defaults'
        : '已恢复全部默认外观与排版设置',
    );
  };

  const seedRows: Array<{
    key: SeedKey;
    label: string;
    hint: string;
    resolvedValue: string;
    isOverridden: boolean;
  }> = [
    {
      key: 'background',
      label: t('appearance.seedBackground'),
      hint:
        locale === 'en'
          ? 'Base canvas; elevated surfaces & borders derive automatically'
          : '画布主底色，自动派生卡片表面与边框层级',
      resolvedValue: resolvedPalette.background,
      isOverridden: Boolean(normalizeHexColor(activeSeeds.background)),
    },
    {
      key: 'foreground',
      label: t('appearance.seedForeground'),
      hint:
        locale === 'en'
          ? 'Primary ink; secondary muted text derives for readability'
          : '主正文颜色，自动派生可读次要文字层级',
      resolvedValue: resolvedPalette.foreground,
      isOverridden: Boolean(normalizeHexColor(activeSeeds.foreground)),
    },
    {
      key: 'primary',
      label: t('appearance.seedPrimary'),
      hint:
        locale === 'en'
          ? 'Accent buttons, active states & focus rings'
          : '强调按钮、选中高亮与键盘焦点轮廓色',
      resolvedValue: resolvedPalette.primary,
      isOverridden: Boolean(normalizeHexColor(activeSeeds.primary)),
    },
  ];

  const hasAnySeedError = Boolean(
    seedErrors.background || seedErrors.foreground || seedErrors.primary,
  );
  const appearanceTabGuides = useMemo(() => getAppearanceTabGuides(locale), [locale]);

  return (
    <Dialog open={effectiveOpen} onOpenChange={handleDialogOpenChange}>
      <DialogContent
        size="wide"
        data-testid="appearance-dialog"
        data-sk-modal-keys="true"
        className="max-h-[88dvh] flex flex-col overflow-hidden p-0 gap-0"
      >
        {/* Header + 4-Tab Switcher (C9 .sk-modal-header) */}
        <div className="sk-modal-header bg-surface-subtle/50 pb-0">
          <div className="flex items-center gap-1.5">
            <DialogTitle className="flex items-center gap-2 text-base">
              <Palette className="h-4 w-4 text-primary" strokeWidth={1.75} />
              {t('appearance.title')}
            </DialogTitle>
            <PageInfoButton
              data-testid="appearance-info-btn"
              title={t('appearance.title')}
              tabGuides={appearanceTabGuides}
              activeTabKey={activeTab}
            />
          </div>
          <DialogDescription className="mt-1 text-xs">
            {t('appearance.subtitle')}
          </DialogDescription>

          <UnderlineTabs<AppearanceTabId>
            items={[
              {
                id: 'theme',
                label: t('appearance.tabTheme'),
                icon: <Palette className="h-3.5 w-3.5" strokeWidth={1.75} />,
                'data-testid': 'appearance-tab-theme',
              },
              {
                id: 'annotations',
                label: t('appearance.tabAnnotations'),
                icon: <Highlighter className="h-3.5 w-3.5" strokeWidth={1.75} />,
                badge: configuredLegendCount > 0 ? configuredLegendCount : undefined,
                'data-testid': 'appearance-tab-annotations',
              },
              {
                id: 'typography',
                label: t('appearance.tabTypography'),
                icon: <Type className="h-3.5 w-3.5" strokeWidth={1.75} />,
                'data-testid': 'appearance-tab-typography',
              },
              {
                id: 'language',
                label: t('appearance.tabLanguage'),
                icon: <Languages className="h-3.5 w-3.5" strokeWidth={1.75} />,
                'data-testid': 'appearance-tab-language',
              },
            ]}
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel={t('appearance.title')}
            size="md"
            hideBottomBorder
            className="mt-3"
          />
        </div>

        {/* Scrollable Tab Body (C9 .sk-modal-body) with subtle bottom scroll fade */}
        <div className="relative flex flex-1 min-h-0 flex-col overflow-hidden">
          <div className="sk-modal-body flex-1 overflow-y-auto sk-scroll-pane space-y-5 pb-6">
          {/* TAB 1: COLOR THEME */}
          {activeTab === 'theme' && (
            <div role="tabpanel" aria-label={t('appearance.tabTheme')} className="space-y-5">
              {/* Light / Dark Segmented Mode Selector */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle/35 px-3.5 py-2.5">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-foreground">
                    {t('appearance.modeLabel')}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {locale === 'en'
                      ? `Active: ${pickText(activeThemePreset.name)}${customSeedsActive ? ' (Custom Seeds)' : ''}`
                      : `当前：${pickText(activeThemePreset.name)}${customSeedsActive ? '（已自定义色标）' : ''}`}
                  </div>
                </div>

                <SegmentedControl<'light' | 'dark'>
                  items={[
                    {
                      id: 'light',
                      label: t('appearance.modeLight'),
                      icon: <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      'data-testid': 'appearance-mode-light',
                    },
                    {
                      id: 'dark',
                      label: t('appearance.modeDark'),
                      icon: <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      'data-testid': 'appearance-mode-dark',
                    },
                  ]}
                  value={theme}
                  onChange={setTheme}
                  ariaLabel={t('appearance.modeLabel')}
                  size="sm"
                />
              </div>

              {/* Visual Theme Preset Grid */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-foreground">
                    {t('appearance.presetLabel')}
                  </h3>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {modePresets.length}{' '}
                    {theme === 'dark'
                      ? t('appearance.modeDark')
                      : t('appearance.modeLight')}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {modePresets.map((preset) => {
                    const isActive = activeThemePreset.id === preset.id;
                    const [bgSwatch, surfaceSwatch, primarySwatch, fgSwatch] = preset.swatches;

                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`theme-preset-${preset.id}`}
                        aria-pressed={isActive}
                        onClick={() => handleSelectPreset(preset.id)}
                        className={cn(
                          'group flex flex-col rounded-xl border p-2.5 text-left transition-all cursor-pointer',
                          isActive
                            ? 'border-primary bg-primary-soft/25 ring-1 ring-primary/30'
                            : 'border-border bg-surface hover:border-border-strong hover:bg-surface-subtle/40',
                        )}
                      >
                        {/* Mini Visual Preview Swatch Strip */}
                        <div
                          aria-hidden="true"
                          className="mb-2.5 rounded-lg border p-2 transition-transform duration-150 group-hover:scale-[1.01]"
                          style={{
                            backgroundColor: bgSwatch,
                            borderColor: preset.palette.border,
                          }}
                        >
                          <div
                            className="flex items-center justify-between gap-2 rounded-md border px-2 py-1.5"
                            style={{
                              backgroundColor: surfaceSwatch,
                              borderColor: preset.palette.border,
                            }}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div
                                className="h-1.5 w-3/4 rounded-full opacity-90"
                                style={{ backgroundColor: fgSwatch }}
                              />
                              <div
                                className="h-1 w-1/2 rounded-full opacity-45"
                                style={{ backgroundColor: fgSwatch }}
                              />
                            </div>
                            <span
                              className="h-3.5 w-6 shrink-0 rounded-sm"
                              style={{ backgroundColor: primarySwatch }}
                            />
                          </div>

                          <div className="mt-1.5 flex items-center justify-end gap-1">
                            {preset.swatches.map((swatch, idx) => (
                              <span
                                key={`${preset.id}-sw-${idx}`}
                                className="h-2.5 w-2.5 rounded-full border"
                                style={{
                                  backgroundColor: swatch,
                                  borderColor: preset.palette.borderStrong,
                                }}
                              />
                            ))}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {pickText(preset.name)}
                          </span>
                          {isActive && (
                            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                              <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                            </span>
                          )}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                          {pickText(preset.description)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Antigravity-Inspired Core Seeds Override Card */}
              <div
                data-testid="appearance-custom-seeds"
                className="rounded-xl border border-border bg-surface-subtle/30 p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <SlidersHorizontal
                      className="h-3.5 w-3.5 text-primary"
                      strokeWidth={1.75}
                    />
                    <span className="text-xs font-semibold text-foreground">
                      {t('appearance.customSeedsLabel')}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant={
                        fgBgContrast >= 4.5 && primaryBtnContrast >= 4.5 ? 'ok' : 'warn'
                      }
                      className="gap-1 font-mono text-[10px] tabular-nums"
                    >
                      <ShieldCheck className="h-3 w-3" strokeWidth={1.75} />
                      WCAG AA · {t('appearance.contrastRatio', { ratio: fgBgContrast.toFixed(1) })}
                    </Badge>
                    {customSeedsActive && (
                      <Button
                        size="xs"
                        variant="outline"
                        data-testid="appearance-reset-seeds-btn"
                        onClick={handleResetSeeds}
                        className="h-6 px-2 text-[11px]"
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                        {t('appearance.resetSeeds')}
                      </Button>
                    )}
                  </div>
                </div>

                {/* Grouped 3-Row Seed List */}
                <div className="divide-y divide-border/75 rounded-xl border border-border bg-surface">
                  {seedRows.map((row) => (
                    <div
                      key={row.key}
                      className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-medium text-foreground">
                            {row.label}
                          </span>
                          {row.isOverridden && (
                            <span className="rounded bg-primary-soft px-1.5 py-0.2 text-[10px] font-medium text-primary">
                              {locale === 'en' ? 'Custom' : '已覆盖'}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground">{row.hint}</p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <label
                          className="relative inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-border-strong shadow-xs"
                          style={{ backgroundColor: row.resolvedValue }}
                          title={row.label}
                        >
                          <input
                            type="color"
                            aria-label={`${row.label} color picker`}
                            data-testid={`seed-color-${row.key}`}
                            value={row.resolvedValue}
                            onChange={(e) =>
                              handleSeedColorPickerChange(row.key, e.target.value)
                            }
                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                          />
                        </label>
                        <input
                          type="text"
                          aria-label={`${row.label} hex`}
                          data-testid={`seed-hex-${row.key}`}
                          value={seedDrafts[row.key]}
                          maxLength={7}
                          spellCheck={false}
                          onChange={(e) =>
                            handleSeedHexInputChange(row.key, e.target.value)
                          }
                          onBlur={() => handleSeedHexInputBlur(row.key)}
                          className={cn(
                            'h-7 w-24 rounded-md border bg-surface-subtle/60 px-2 font-mono text-xs uppercase text-foreground focus:bg-surface focus:outline-none focus:ring-2 focus:ring-primary/20 transition-colors',
                            seedErrors[row.key]
                              ? 'border-sem-core focus:border-sem-core'
                              : 'border-border focus:border-primary',
                          )}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {hasAnySeedError && (
                  <p className="text-[11px] text-sem-core">
                    {t('appearance.invalidHexHint')}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span>{t('appearance.contrastAutoHint')}</span>
                  <span className="font-mono tabular-nums">
                    {locale === 'en'
                      ? `Accent CTA ${primaryBtnContrast.toFixed(1)}:1`
                      : `主按钮对比度 ${primaryBtnContrast.toFixed(1)}:1`}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: ANNOTATIONS & COLOR MARKS (First-level tab — in-place notes + same-gamut micro-tuning) */}
          {activeTab === 'annotations' && (
            <div
              role="tabpanel"
              aria-label={t('appearance.tabAnnotations')}
              data-testid="appearance-annotations-panel"
            >
              <StudyAnnotationsColorPanel
                activeChannel={annotationsChannel}
                onChannelChange={setAnnotationsChannel}
                embedded
              />
            </div>
          )}

          {/* TAB 3: TYPOGRAPHY & PAGE WIDTH */}
          {activeTab === 'typography' && (
            <div role="tabpanel" aria-label={t('appearance.tabTypography')} className="space-y-5">
              {/* 4-Tier Global Page Display Width Engine (`specs/01` §2.2) */}
              <section
                data-testid="appearance-content-width-section"
                className="rounded-xl border border-border bg-surface-subtle/30 p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <Maximize2 className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                      <span>{t('appearance.contentWidthLabel')}</span>
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      {t('appearance.contentWidthHint')}
                    </p>
                  </div>
                  <span
                    data-testid="appearance-content-width-readout"
                    className="font-mono text-[11px] font-medium text-primary tabular-nums"
                  >
                    {pickText(activeContentWidthMeta.label)} · {activeContentWidthMeta.pageMaxWidth}
                  </span>
                </div>

                <SegmentedControl<ContentWidthId>
                  ariaLabel={t('appearance.contentWidthLabel')}
                  data-testid="appearance-content-width-control"
                  className="h-auto w-full grid grid-cols-4 gap-1 [&>button]:py-1.5"
                  value={appearance.contentWidth}
                  onChange={(next) => updateAppearance({ contentWidth: next })}
                  items={CONTENT_WIDTH_PRESETS.map((preset) => ({
                    id: preset.id,
                    'data-testid': `content-width-${preset.id}`,
                    label: (
                      <span className="flex flex-col items-center leading-tight">
                        <span className="text-[11.5px]">{pickText(preset.label)}</span>
                        <span className="font-mono text-[10px] opacity-80 tabular-nums">
                          {preset.pageMaxWidth}
                        </span>
                      </span>
                    ),
                  }))}
                />

                {/* Visual Width Preview Bar & 4-Token Pixel Readout */}
                <div className="space-y-2 pt-0.5">
                  <div
                    aria-hidden="true"
                    className="relative flex h-7 w-full items-center justify-center rounded-lg border border-border/80 bg-background px-2"
                  >
                    <div
                      data-testid="appearance-content-width-preview-bar"
                      className="flex h-4 items-center justify-center rounded border border-primary/45 bg-primary-soft/65 transition-[width] duration-200 ease-out"
                      style={{ width: `${activeContentWidthMeta.previewPercent}%` }}
                    >
                      <span className="h-1 w-10 rounded-full bg-primary/60" />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[10.5px] sm:grid-cols-4">
                    <div className="flex items-center justify-between rounded-md border border-border/70 bg-surface px-2 py-1">
                      <span className="text-muted-foreground">{t('appearance.contentWidthPage')}</span>
                      <span className="font-mono font-medium text-foreground tabular-nums">
                        {activeContentWidthMeta.pageMaxWidth}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-md border border-border/70 bg-surface px-2 py-1">
                      <span className="text-muted-foreground">{t('appearance.contentWidthReading')}</span>
                      <span className="font-mono font-medium text-foreground tabular-nums">
                        {activeContentWidthMeta.readingMaxWidth}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-md border border-border/70 bg-surface px-2 py-1">
                      <span className="text-muted-foreground">{t('appearance.contentWidthSplit')}</span>
                      <span className="font-mono font-medium text-foreground tabular-nums">
                        {activeContentWidthMeta.readingSplitMaxWidth}
                      </span>
                    </div>
                    <div
                      className="flex items-center justify-between rounded-md border border-border/70 bg-surface px-2 py-1"
                      title={
                        locale === 'en'
                          ? `Card ${activeContentWidthMeta.flashcardCardMaxWidth === 'min(100%, 1340px)' ? '1340px' : activeContentWidthMeta.flashcardCardMaxWidth} · Stage ${activeContentWidthMeta.flashcardStageMaxWidth}`
                          : `单卡 ${activeContentWidthMeta.flashcardCardMaxWidth === 'min(100%, 1340px)' ? '1340px' : activeContentWidthMeta.flashcardCardMaxWidth} · 舞台 ${activeContentWidthMeta.flashcardStageMaxWidth}`
                      }
                    >
                      <span className="text-muted-foreground">{t('appearance.contentWidthFlashcard')}</span>
                      <span className="font-mono font-medium text-foreground tabular-nums">
                        {activeContentWidthMeta.flashcardCardMaxWidth === 'min(100%, 1340px)'
                          ? '1340px'
                          : activeContentWidthMeta.flashcardCardMaxWidth}
                      </span>
                    </div>
                  </div>
                </div>
              </section>
              {/* Domain 1: Study Body Font (5 presets) */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-foreground">
                  {t('appearance.bodyFontLabel')}
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {BODY_FONT_PRESETS.map((preset) => {
                    const active = appearance.bodyFont === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`font-body-${preset.id}`}
                        aria-pressed={active}
                        onClick={() => updateAppearance({ bodyFont: preset.id })}
                        className={cn(
                          'flex flex-col rounded-xl border p-2.5 text-left transition-colors cursor-pointer',
                          active
                            ? 'border-primary bg-primary-soft/25 ring-1 ring-primary/30'
                            : 'border-border bg-surface hover:border-border-strong hover:bg-surface-subtle/40',
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {pickText(preset.label)}
                          </span>
                          {active && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={2.25} />
                          )}
                        </div>
                        <div
                          className="mt-1.5 truncate text-sm text-foreground"
                          style={{ fontFamily: preset.stack }}
                        >
                          {locale === 'en' ? 'Aa Study Notes · Core' : 'Aa 学术笔记 · 核心概念'}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                          {pickText(preset.description)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Domain 2: AI Tutor Font (4 presets incl. Follow Body) */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-foreground">
                  {t('appearance.aiFontLabel')}
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {AI_FONT_PRESETS.map((preset) => {
                    const active = appearance.aiFont === preset.id;
                    const effectiveStack = resolveAiFontStack(preset.id, appearance.bodyFont);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`font-ai-${preset.id}`}
                        aria-pressed={active}
                        onClick={() => updateAppearance({ aiFont: preset.id })}
                        className={cn(
                          'flex flex-col rounded-xl border p-2.5 text-left transition-colors cursor-pointer',
                          active
                            ? 'border-primary bg-primary-soft/25 ring-1 ring-primary/30'
                            : 'border-border bg-surface hover:border-border-strong hover:bg-surface-subtle/40',
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {pickText(preset.label)}
                          </span>
                          {active && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={2.25} />
                          )}
                        </div>
                        <div
                          className="mt-1.5 truncate text-sm text-foreground"
                          style={{ fontFamily: effectiveStack }}
                        >
                          {locale === 'en' ? 'Aa AI Tutor Stream' : 'Aa AI 流式推导回答'}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                          {preset.id === 'follow-body'
                            ? t('appearance.followBodyHint')
                            : pickText(preset.description)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Domain 3: Code Monospace Font (5 presets) */}
              <section className="space-y-2">
                <h3 className="text-xs font-semibold text-foreground">
                  {t('appearance.codeFontLabel')}
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {CODE_FONT_PRESETS.map((preset) => {
                    const active = appearance.codeFont === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`font-code-${preset.id}`}
                        aria-pressed={active}
                        onClick={() => updateAppearance({ codeFont: preset.id })}
                        className={cn(
                          'flex flex-col rounded-xl border p-2.5 text-left transition-colors cursor-pointer',
                          active
                            ? 'border-primary bg-primary-soft/25 ring-1 ring-primary/30'
                            : 'border-border bg-surface hover:border-border-strong hover:bg-surface-subtle/40',
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {pickText(preset.label)}
                          </span>
                          {active && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={2.25} />
                          )}
                        </div>
                        <div
                          className="mt-1.5 truncate rounded bg-[var(--sk-code-bg)] px-2 py-0.5 text-xs text-[var(--sk-code-inline-fg)]"
                          style={{ fontFamily: preset.stack }}
                        >
                          {'0O != => SELECT'}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-muted-foreground">
                          {pickText(preset.description)}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 2 Independent Font Size Controls (hairline split, zero nested rounded boxes) */}
              <section className="grid grid-cols-1 gap-4 border-t border-border/70 pt-4 sm:grid-cols-2">
                {/* Prose Font Size */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {t('appearance.proseSizeLabel')}
                    </span>
                    <span className="font-mono text-[11px] text-primary tabular-nums">
                      {activeProseSizeMeta.cssValue}
                    </span>
                  </div>
                  <SegmentedControl
                    ariaLabel={t('appearance.proseSizeLabel')}
                    className="h-auto w-full grid grid-cols-4 gap-1 [&>button]:py-1.5"
                    value={appearance.proseSize}
                    onChange={(next) => updateAppearance({ proseSize: next })}
                    items={PROSE_SIZE_PRESETS.map((size) => ({
                      id: size.id,
                      'data-testid': `size-prose-${size.id}`,
                      label: (
                        <span className="flex flex-col items-center leading-tight">
                          <span className="text-[11px]">{pickText(size.label)}</span>
                          <span className="font-mono text-[10px] opacity-80 tabular-nums">
                            {size.px}
                          </span>
                        </span>
                      ),
                    }))}
                  />
                </div>

                {/* AI Panel Font Size */}
                <div className="border-t border-border/70 pt-3 space-y-2 sm:border-t-0 sm:border-l sm:pl-4 sm:pt-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {t('appearance.aiSizeLabel')}
                    </span>
                    <span className="font-mono text-[11px] text-primary tabular-nums">
                      {activeAiSizeMeta.cssValue}
                    </span>
                  </div>
                  <SegmentedControl
                    ariaLabel={t('appearance.aiSizeLabel')}
                    className="h-auto w-full grid grid-cols-4 gap-1 [&>button]:py-1.5"
                    value={appearance.aiSize}
                    onChange={(next) => updateAppearance({ aiSize: next })}
                    items={AI_SIZE_PRESETS.map((size) => ({
                      id: size.id,
                      'data-testid': `size-ai-${size.id}`,
                      label: (
                        <span className="flex flex-col items-center leading-tight">
                          <span className="text-[11px]">{pickText(size.label)}</span>
                          <span className="font-mono text-[10px] opacity-80 tabular-nums">
                            {size.px}
                          </span>
                        </span>
                      ),
                    }))}
                  />
                </div>
              </section>

              {/* Live 3-Zone Typography Preview Box */}
              <section
                data-testid="appearance-typography-preview"
                className="rounded-xl border border-border-strong/70 bg-surface p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2">
                  <span className="text-xs font-semibold text-foreground">
                    {t('appearance.previewTitle')}
                  </span>
                  <div className="flex items-center gap-1.5 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                    <span>
                      {locale === 'en' ? 'Body' : '正文'} {activeProseSizeMeta.cssValue}
                    </span>
                    <span>·</span>
                    <span>
                      AI {activeAiSizeMeta.cssValue}
                    </span>
                  </div>
                </div>

                {/* Zone 1: Note Body Prose */}
                <div className="space-y-1">
                  <div className="text-[10.5px] font-medium text-muted-foreground">
                    {locale === 'en' ? 'Note Body Prose' : '标准正文与笔记'}
                  </div>
                  <p
                    className="leading-relaxed text-foreground"
                    style={{
                      fontFamily: 'var(--sk-font-body)',
                      fontSize: 'var(--sk-prose-font-size)',
                    }}
                  >
                    {t('appearance.previewBody')}
                  </p>
                </div>

                {/* Zone 2: AI Streaming Answer Bubble */}
                <div className="rounded-lg border border-primary/25 bg-primary-soft/20 px-3 py-2 space-y-1">
                  <div className="inline-flex items-center gap-1 text-[10.5px] font-medium text-primary">
                    <Sparkles className="h-3 w-3" strokeWidth={1.75} />
                    {t('ai.panelTitle')}
                  </div>
                  <p
                    className="leading-relaxed text-foreground"
                    style={{
                      fontFamily: 'var(--sk-font-ai)',
                      fontSize: 'var(--sk-ai-font-size)',
                    }}
                  >
                    {t('appearance.previewAi')}
                  </p>
                </div>

                {/* Zone 3: Code & Monospace Snippet */}
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1 text-[10.5px] font-medium text-muted-foreground">
                    <Code2 className="h-3 w-3" strokeWidth={1.75} />
                    {locale === 'en' ? 'Code & Monospace' : '代码与等宽字体'}
                  </div>
                  <pre
                    className="overflow-x-auto rounded-lg border border-border bg-[var(--sk-code-bg)] px-3 py-2 text-xs text-[var(--sk-code-inline-fg)]"
                    style={{ fontFamily: 'var(--sk-font-mono)' }}
                  >
                    <code>{t('appearance.previewCode')}</code>
                  </pre>
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: INTERFACE LANGUAGE */}
          {activeTab === 'language' && (
            <div role="tabpanel" aria-label={t('appearance.tabLanguage')} className="space-y-4">
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-foreground">
                  {t('appearance.uiLanguageLabel')}
                </h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {UI_LOCALES.map((item) => {
                    const active = uiLocale === item.code;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        data-testid={`appearance-locale-${item.code}`}
                        aria-pressed={active}
                        onClick={() => setUiLocale(item.code)}
                        className={cn(
                          'flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition-all cursor-pointer',
                          active
                            ? 'border-primary bg-primary-soft/25 ring-1 ring-primary/30'
                            : 'border-border bg-surface hover:border-border-strong hover:bg-surface-subtle/40',
                        )}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span
                            className={cn(
                              'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-xs font-semibold',
                              active
                                ? 'border-primary/40 bg-primary text-primary-foreground'
                                : 'border-border bg-surface-subtle text-foreground',
                            )}
                          >
                            {item.shortLabel}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-foreground">
                              {item.nativeLabel}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                              <span>{item.label}</span>
                              <span>·</span>
                              <span className="font-mono">{item.code}</span>
                            </div>
                          </div>
                        </div>

                        {active && (
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                            <Check className="h-3 w-3" strokeWidth={2.5} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Progressive Disclosure Interface Mode (Standard Plain-Language vs Advanced Engineering Terms) */}
              <div
                data-testid="appearance-interface-mode-section"
                className="space-y-2.5 border-t border-border pt-4"
              >
                <div className="space-y-0.5">
                  <h3 className="text-xs font-semibold text-foreground">
                    {locale === 'en'
                      ? 'Interface Terminology Mode (Progressive Disclosure)'
                      : '界面术语模式（小白友好渐进披露）'}
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    {locale === 'en'
                      ? 'Switch between everyday plain language (default) and technical terms (spaced-review metrics, RAG, Embedding, Token).'
                      : '默认标准模式使用直观大白话；高级模式完整展示间隔复习参数、RAG、Embedding、Token 等专业名词。'}
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {(
                    [
                      {
                        id: 'standard' as const,
                        titleZh: '标准模式（零黑话 · 推荐）',
                        titleEn: 'Standard Mode (Plain Language)',
                        descZh: '使用「智能记忆复习」「遮盖自测」「自动参考课程笔记」等直观表达。',
                        descEn: 'Uses clear study terms like Smart Review, Hide & Recall, and Use Course Notes.',
                      },
                      {
                        id: 'advanced' as const,
                        titleZh: '专业高级模式',
                        titleEn: 'Advanced Engineering Mode',
                        descZh: '完整显示间隔复习算法参数、Retrievability、RAG、Embedding、Top-K 与 Token 遥测术语。',
                        descEn: 'Shows spaced-review algorithm metrics, Retrievability, RAG, Embedding, Top-K, and Token telemetry labels.',
                      },
                    ] as const
                  ).map((item) => {
                    const active = interfaceMode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`appearance-ux-mode-${item.id}`}
                        aria-pressed={active}
                        onClick={() => setInterfaceMode(item.id)}
                        className={cn(
                          'flex flex-col items-start gap-1 rounded-xl border p-3.5 text-left transition-all cursor-pointer',
                          active
                            ? 'border-primary bg-primary-soft/25 ring-1 ring-primary/30'
                            : 'border-border bg-surface hover:border-border-strong hover:bg-surface-subtle/40',
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            {locale === 'en' ? item.titleEn : item.titleZh}
                          </span>
                          {active && (
                            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                              <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                          {locale === 'en' ? item.descEn : item.descZh}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Separation & Extensible Locale Pack Note */}
              <div className="rounded-xl border border-border bg-surface-subtle/35 p-3.5 space-y-2.5 text-xs">
                <div className="flex items-start gap-2.5">
                  <Globe className="mt-0.5 h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} />
                  <div className="space-y-1 leading-relaxed">
                    <div className="font-semibold text-foreground">
                      {locale === 'en'
                        ? 'Independent from Study Content Reading Mode'
                        : '界面语言与课程正文双语视角完全解耦'}
                    </div>
                    <p className="text-[11.5px] text-muted-foreground">
                      {t('appearance.uiLanguageHint')}
                    </p>
                    <p className="text-[11.5px] text-muted-foreground">
                      {locale === 'en'
                        ? 'Use EN / EN+ZH / Split / ZH in the top study bar at any time to control how bilingual lecture cards are presented, regardless of your chosen UI language.'
                        : '无论界面设为简体中文还是 English，您仍可随时通过顶栏的「纯英 / 英+中 / 双栏 / 中文」自由切换课程正文呈现视角。'}
                    </p>
                  </div>
                </div>

                <div className="border-t border-border/70 pt-2.5 text-[11px] text-muted-foreground">
                  {locale === 'en'
                    ? 'Extensible locale packs: ScholarKit uses a runtime message registry so additional community locale packs can be registered without modifying core study templates.'
                    : '可扩展语言包架构：ScholarKit 采用运行时文案注册表，后续可直接挂载更多语种包而无需改动核心讲义模板。'}
                </div>
              </div>
            </div>
          )}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-surface to-transparent"
          />
        </div>

        {/* Footer: Quiet Reset All + Single Primary CTA Done (C9 .sk-modal-footer) */}
        <div className="sk-modal-footer flex flex-wrap items-center justify-between bg-surface-subtle/40">
          <Button
            size="sm"
            variant="ghost"
            data-testid="appearance-reset-all-btn"
            onClick={handleResetAll}
            className="text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            {t('appearance.resetAllAppearance')}
          </Button>

          <Button
            size="sm"
            variant="default"
            data-testid="appearance-done-btn"
            onClick={() => handleDialogOpenChange(false)}
          >
            {t('common.done')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
