import { useEffect, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import {
  Check,
  ChevronDown,
  Flag,
  Highlighter,
  Palette,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Underline,
  X,
} from 'lucide-react';
import { useColorLegends, useStudy, useToast } from '@/engine/study-context';
import {
  COLOR_LEGEND_CHANNELS,
  MAX_COLOR_LEGEND_CHARS,
  STUDY_COLORS,
  STUDY_COLOR_EXAMPLE_PLACEHOLDERS,
  countColorLegendChars,
  getStudyColorImmutablePrefix,
  sanitizeColorLegendNote,
  type ColorLegendChannel,
  type StudyColor,
  type StudyColorLegends,
} from '@/lib/annotation-colors';
import {
  getActiveStudyColorTuning,
  resolveActiveStudyColorReport,
  type StudyColorSlotTuning,
  type StudyColorTuningOverrides,
} from '@/lib/appearance';
import {
  HIGHLIGHT_MIX_BOUNDS,
  STUDY_COLOR_CURATED_SWATCHES,
  STUDY_COLOR_GAMUT_BOUNDS,
  buildStudyColorHueTrackGradient,
  hasAnyStudyColorTuning,
  hslToHex,
  studyColorHueFromNorm,
  studyColorSaturationFromNorm,
} from '@/lib/study-color-engine';
import { FLAG_META } from '@/lib/flags';
import { useI18n } from '@/lib/i18n';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { SegmentedControl, type SegmentedControlItem } from '@/components/ui/segmented-control';
import { cn } from '@/lib/utils';

type ChannelDraftMap = Record<ColorLegendChannel, Record<StudyColor, string>>;

interface GraphemeSegmenterLike {
  segment(input: string): Iterable<{ segment: string }>;
}

const softSegmenter: GraphemeSegmenterLike | null = (() => {
  try {
    if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
      const SegmenterCtor = (
        Intl as unknown as {
          Segmenter: new (
            locales?: string | string[],
            options?: { granularity?: 'grapheme' | 'word' | 'sentence' },
          ) => GraphemeSegmenterLike;
        }
      ).Segmenter;
      return new SegmenterCtor(undefined, { granularity: 'grapheme' });
    }
  } catch {
    // Fallback to code-point splitting
  }
  return null;
})();

/**
 * Soft grapheme limiter during live non-IME typing:
 * Strips control chars without prematurely trimming a single trailing space while the user
 * is typing multi-word English notes, while enforcing `<= 10` grapheme clusters.
 */
function softLimitLegendDraft(raw: string): string {
  if (!raw) return '';
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/ {2,}/g, ' ');
  const graphemes: string[] = [];
  if (softSegmenter) {
    for (const part of softSegmenter.segment(cleaned)) {
      graphemes.push(part.segment);
    }
  } else {
    graphemes.push(...Array.from(cleaned));
  }
  if (graphemes.length <= MAX_COLOR_LEGEND_CHARS) {
    return cleaned;
  }
  return graphemes.slice(0, MAX_COLOR_LEGEND_CHARS).join('');
}

function buildDraftsFromLegends(legends: StudyColorLegends): ChannelDraftMap {
  const createChannelRecord = (ch: ColorLegendChannel): Record<StudyColor, string> => ({
    red: legends[ch]?.red ?? '',
    yellow: legends[ch]?.yellow ?? '',
    green: legends[ch]?.green ?? '',
    blue: legends[ch]?.blue ?? '',
    purple: legends[ch]?.purple ?? '',
  });
  return {
    flag: createChannelRecord('flag'),
    highlight: createChannelRecord('highlight'),
    underline: createChannelRecord('underline'),
  };
}

function areDraftsEqualToLegends(drafts: ChannelDraftMap, legends: StudyColorLegends): boolean {
  for (const ch of COLOR_LEGEND_CHANNELS) {
    for (const color of STUDY_COLORS) {
      const saved = sanitizeColorLegendNote(legends[ch]?.[color]);
      const current = sanitizeColorLegendNote(drafts[ch][color]);
      if (saved !== current) return false;
    }
  }
  return true;
}

export interface StudyAnnotationsColorPanelProps {
  activeChannel: ColorLegendChannel;
  onChannelChange: (channel: ColorLegendChannel) => void;
  /** True when embedded as the first-level Annotations tab inside AppearanceDialog */
  embedded?: boolean;
  /** Optional callback triggered after saving in standalone modal mode */
  onCloseRequest?: () => void;
}

/**
 * Shared first-level "Annotations & Color Marks" panel (`specs/06` §2.3):
 * - Top 3-channel `<SegmentedControl>` (`旗帜 (5)` | `高亮 (5)` | `画线 (5)`)
 * - Live Theme-Adaptive Preview Strip directly rendered on the active theme surface
 * - 5 unified rows (`red -> yellow -> green -> blue -> purple`) with:
 *   1) Immutable icon + pure color prefix (`104px`)
 *   2) IME-safe <=10-char note input (NO native `maxLength`) + `N/10` counter + clear `×`
 *   3) Inline expandable Same-Gamut Color Micro-Tuner (locked hue-range gradient slider,
 *      vibrancy & highlight intensity sliders, 4 curated same-gamut swatches, live WCAG AA
 *      contrast badge, and per-color reset)
 */
export function StudyAnnotationsColorPanel({
  activeChannel,
  onChannelChange,
  embedded = true,
  onCloseRequest,
}: StudyAnnotationsColorPanelProps) {
  const {
    colorLegends,
    replaceColorLegends,
  } = useColorLegends();
  const {
    theme,
    appearance,
    updateAppearance,
    activeThemePreset,
  } = useStudy();
  const { showToast } = useToast();
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';

  const [drafts, setDrafts] = useState<ChannelDraftMap>(() =>
    buildDraftsFromLegends(colorLegends),
  );
  const [saving, setSaving] = useState(false);
  const [expandedColor, setExpandedColor] = useState<StudyColor | null>(null);
  const composingMapRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    setDrafts(buildDraftsFromLegends(colorLegends));
  }, [colorLegends]);

  const activeTuning = useMemo<StudyColorTuningOverrides>(
    () => getActiveStudyColorTuning(theme, appearance),
    [theme, appearance],
  );

  const studyReport = useMemo(
    () => resolveActiveStudyColorReport(theme, appearance),
    [theme, appearance],
  );

  const isLightSurface = studyReport.isLightSurface;

  const channelItems = useMemo<readonly SegmentedControlItem<ColorLegendChannel>[]>(
    () => [
      {
        id: 'flag',
        label: isEn ? 'Flags (5)' : '旗帜 (5)',
        icon: <Flag className="h-3.5 w-3.5" strokeWidth={1.75} />,
        'data-testid': 'color-legend-tab-flag',
      },
      {
        id: 'highlight',
        label: isEn ? 'Highlights (5)' : '高亮 (5)',
        icon: <Highlighter className="h-3.5 w-3.5" strokeWidth={1.75} />,
        'data-testid': 'color-legend-tab-highlight',
      },
      {
        id: 'underline',
        label: isEn ? 'Underlines (5)' : '画线 (5)',
        icon: <Underline className="h-3.5 w-3.5" strokeWidth={1.75} />,
        'data-testid': 'color-legend-tab-underline',
      },
    ],
    [isEn],
  );

  const currentGroupHasAnyNote = useMemo(
    () => STUDY_COLORS.some((color) => drafts[activeChannel][color].trim().length > 0),
    [drafts, activeChannel],
  );

  const currentChannelHasTuning = useMemo(
    () => hasAnyStudyColorTuning(activeTuning, activeChannel),
    [activeTuning, activeChannel],
  );

  const hasUnsavedNoteChanges = useMemo(
    () => !areDraftsEqualToLegends(drafts, colorLegends),
    [drafts, colorLegends],
  );

  const commitChannelTuning = (nextTuning: StudyColorTuningOverrides) => {
    if (theme === 'dark') {
      updateAppearance({ studyColorTuningDark: nextTuning });
    } else {
      updateAppearance({ studyColorTuningLight: nextTuning });
    }
  };

  const updateSlotTuning = (
    channel: ColorLegendChannel,
    color: StudyColor,
    patch: Partial<StudyColorSlotTuning>,
  ) => {
    const prevChannelMap = activeTuning[channel] ?? {};
    const prevSlot = prevChannelMap[color] ?? {};
    const nextSlot: StudyColorSlotTuning = {
      ...prevSlot,
      ...patch,
    };
    const nextTuning: StudyColorTuningOverrides = {
      ...activeTuning,
      [channel]: {
        ...prevChannelMap,
        [color]: nextSlot,
      },
    };
    commitChannelTuning(nextTuning);
  };

  const resetSlotTuning = (channel: ColorLegendChannel, color: StudyColor) => {
    const prevChannelMap = { ...(activeTuning[channel] ?? {}) };
    delete prevChannelMap[color];
    const nextTuning: StudyColorTuningOverrides = {
      ...activeTuning,
      [channel]: prevChannelMap,
    };
    commitChannelTuning(nextTuning);
  };

  const resetCurrentChannelColors = () => {
    const nextTuning: StudyColorTuningOverrides = {
      ...activeTuning,
      [activeChannel]: {},
    };
    commitChannelTuning(nextTuning);
    showToast(
      isEn
        ? 'Restored theme-adaptive colors for this channel'
        : '已恢复本通道的主题自适应默认色',
    );
  };

  const updateSlotDraft = (channel: ColorLegendChannel, color: StudyColor, nextVal: string) => {
    setDrafts((prev) => ({
      ...prev,
      [channel]: {
        ...prev[channel],
        [color]: nextVal,
      },
    }));
  };

  const handleClearCurrentGroup = () => {
    setDrafts((prev) => ({
      ...prev,
      [activeChannel]: {
        red: '',
        yellow: '',
        green: '',
        blue: '',
        purple: '',
      },
    }));
  };

  const handleSaveNotes = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const nextLegends: StudyColorLegends = {
        version: 1,
        flag: {},
        highlight: {},
        underline: {},
        updatedAt: new Date().toISOString(),
      };

      for (const ch of COLOR_LEGEND_CHANNELS) {
        const chMap: Partial<Record<StudyColor, string>> = {};
        for (const color of STUDY_COLORS) {
          const sanitized = sanitizeColorLegendNote(drafts[ch][color]);
          if (sanitized.length > 0) {
            chMap[color] = sanitized;
          } else {
            delete chMap[color];
          }
        }
        nextLegends[ch] = chMap;
      }

      await replaceColorLegends(nextLegends);
      showToast(isEn ? 'Saved color legend notes' : '已保存个人配色说明');
      if (!embedded && onCloseRequest) {
        onCloseRequest();
      }
    } finally {
      setSaving(false);
    }
  };

  const renderChannelVisualIcon = (channel: ColorLegendChannel, color: StudyColor) => {
    if (channel === 'flag') {
      return (
        <Flag
          aria-hidden="true"
          className={cn('h-3.5 w-3.5 shrink-0 fill-current', FLAG_META[color].textClass)}
          strokeWidth={1.75}
        />
      );
    }
    if (channel === 'highlight') {
      return (
        <span
          aria-hidden="true"
          className={cn(
            'inline-block h-3.5 w-4 shrink-0 rounded-[3px] border border-black/15 dark:border-white/20',
            `sk-hl-${color}`,
          )}
        />
      );
    }
    return (
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex h-4 shrink-0 items-center px-0.5 font-sans text-[11px] font-semibold text-foreground select-none',
          `sk-ann-wave-${color}`,
        )}
      >
        Aa
      </span>
    );
  };

  const getSlotSwatchPreviewBg = (channel: ColorLegendChannel, color: StudyColor): string => {
    const info = studyReport.colors[color];
    if (channel === 'flag') return info.flag;
    if (channel === 'highlight') return info.highlightComposed;
    return info.underline;
  };

  const getSlotContrastInfo = (channel: ColorLegendChannel, color: StudyColor) => {
    const info = studyReport.colors[color];
    if (channel === 'flag') {
      return {
        ratio: info.flagContrast,
        pass: info.flagContrast >= 4.5,
        label: isEn ? `AA ${info.flagContrast.toFixed(1)}:1` : `AA ${info.flagContrast.toFixed(1)}:1`,
      };
    }
    if (channel === 'highlight') {
      return {
        ratio: info.highlightTextContrast,
        pass: info.highlightTextContrast >= 4.5,
        label: isEn
          ? `Text ${info.highlightTextContrast.toFixed(1)}:1`
          : `正文 ${info.highlightTextContrast.toFixed(1)}:1`,
      };
    }
    return {
      ratio: info.underlineContrast,
      pass: info.underlineContrast >= 3.5,
      label: isEn
        ? `Line ${info.underlineContrast.toFixed(1)}:1`
        : `画线 ${info.underlineContrast.toFixed(1)}:1`,
    };
  };

  const anyCollisionAvoided = STUDY_COLORS.some((c) => studyReport.colors[c].collisionAvoided);

  return (
    <div
      data-testid="study-annotations-color-panel"
      className="space-y-4"
    >
      {/* Top Bar: 3-Channel Selector + Active Theme Context */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <SegmentedControl<ColorLegendChannel>
          items={channelItems}
          value={activeChannel}
          onChange={onChannelChange}
          ariaLabel={isEn ? 'Annotation color channels' : '标注色标通道'}
          size="sm"
          data-testid="color-legend-channel-tabs"
        />

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle/50 px-2 py-0.5 font-medium text-foreground">
            <Palette className="h-3 w-3 text-primary" strokeWidth={1.75} />
            <span>{pickText(activeThemePreset.name)}</span>
            <span className="text-muted-foreground">
              · {theme === 'dark' ? t('appearance.modeDark') : t('appearance.modeLight')}
            </span>
          </span>
          {anyCollisionAvoided && (
            <Badge variant="ok" size="compact" className="gap-1 text-[10px]">
              <Sparkles className="h-2.5 w-2.5" strokeWidth={1.75} />
              {t('studyColor.collisionAvoidedBadge')}
            </Badge>
          )}
        </div>
      </div>

      {/* Live Theme-Adaptive Preview Strip (rendered directly on active theme surface) */}
      <div
        data-testid="study-color-live-preview"
        className="rounded-xl border border-border bg-surface p-3 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-foreground">
            {t('studyColor.livePreviewTitle')}
          </span>
          <span className="text-[10.5px] text-muted-foreground">
            {t('studyColor.gamutLockedHint')}
          </span>
        </div>

        {activeChannel === 'flag' && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {STUDY_COLORS.map((color) => {
              const prefix = getStudyColorImmutablePrefix('flag', color, locale);
              const note = sanitizeColorLegendNote(drafts.flag[color]);
              return (
                <span
                  key={`preview-flag-${color}`}
                  data-testid={`study-color-preview-flag-${color}`}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium',
                    FLAG_META[color].badgeClass,
                  )}
                >
                  <Flag className="h-3 w-3 fill-current" strokeWidth={1.75} />
                  <span>{note ? `${prefix} · ${note}` : prefix}</span>
                </span>
              );
            })}
          </div>
        )}

        {activeChannel === 'highlight' && (
          <p className="text-[13px] leading-7 text-foreground">
            {isEn ? 'Preview on active surface: ' : '当前底面实景预览：'}
            {STUDY_COLORS.map((color, idx) => {
              const prefix = getStudyColorImmutablePrefix('highlight', color, locale);
              const note = sanitizeColorLegendNote(drafts.highlight[color]);
              const label = note || prefix;
              return (
                <span key={`preview-hl-${color}`}>
                  <mark
                    data-testid={`study-color-preview-highlight-${color}`}
                    className={cn('px-1 py-0.5 font-medium', `sk-hl-${color}`)}
                  >
                    {label}
                  </mark>
                  {idx < STUDY_COLORS.length - 1 ? (isEn ? ' · ' : '、') : ''}
                </span>
              );
            })}
          </p>
        )}

        {activeChannel === 'underline' && (
          <p className="text-[13px] leading-7 text-foreground">
            {isEn ? 'Wavy underlines & bubbles: ' : '波浪画线与批注气泡：'}
            {STUDY_COLORS.map((color, idx) => {
              const prefix = getStudyColorImmutablePrefix('underline', color, locale);
              const note = sanitizeColorLegendNote(drafts.underline[color]);
              const label = note || prefix;
              return (
                <span key={`preview-ann-${color}`} className="inline-flex items-baseline">
                  <span
                    data-testid={`study-color-preview-underline-${color}`}
                    className={cn('font-medium', `sk-ann-wave-${color}`)}
                  >
                    {label}
                  </span>
                  <span
                    aria-hidden="true"
                    className="sk-ann-badge"
                    data-color={color}
                    data-count={String(idx + 1)}
                  />
                  {idx < STUDY_COLORS.length - 1 ? <span className="mx-1.5 text-muted-foreground">·</span> : null}
                </span>
              );
            })}
          </p>
        )}
      </div>

      {activeChannel === 'underline' && (
        <div
          data-testid="color-legend-underline-tip"
          className="rounded-lg border border-border bg-surface-subtle/50 px-3 py-2 text-[11.5px] leading-relaxed text-muted-foreground"
        >
          {isEn
            ? 'Tip: Personal notes default to Blue underline and AI excerpts default to Purple; you can recolor any annotation later.'
            : '小提示：手写批注默认蓝色画线，AI 摘录默认紫色画线，标注后均可随时换色。'}
        </div>
      )}

      {/* 5 Unified Rows (strict STUDY_COLORS order: red -> yellow -> green -> blue -> purple) */}
      <div className="space-y-2">
        {STUDY_COLORS.map((color) => {
          const slotKey = `${activeChannel}:${color}`;
          const prefixLabel = getStudyColorImmutablePrefix(activeChannel, color, locale);
          const rawValue = drafts[activeChannel][color];
          const charCount = countColorLegendChars(rawValue);
          const placeholder =
            STUDY_COLOR_EXAMPLE_PLACEHOLDERS[color][isEn ? 'en' : 'zh'];
          const spec = STUDY_COLOR_GAMUT_BOUNDS[color];
          const slotTuning = activeTuning[activeChannel]?.[color];
          const isTuned = Boolean(slotTuning);
          const isExpanded = expandedColor === color;
          const swatchBg = getSlotSwatchPreviewBg(activeChannel, color);
          const contrastInfo = getSlotContrastInfo(activeChannel, color);
          const colorReport = studyReport.colors[color];

          const currentHueNorm = slotTuning?.hueNorm ?? spec.defaultHueNorm;
          const currentChromaNorm = slotTuning?.chromaNorm ?? spec.defaultChromaNorm;
          const hlBounds = isLightSurface ? HIGHLIGHT_MIX_BOUNDS.light : HIGHLIGHT_MIX_BOUNDS.dark;
          const currentIntensityNorm = slotTuning?.intensityNorm ?? hlBounds.defaultNorm;
          const hueTrackGradient = buildStudyColorHueTrackGradient(
            color,
            isLightSurface,
            currentChromaNorm,
          );
          const swatches = STUDY_COLOR_CURATED_SWATCHES[color];

          return (
            <div
              key={slotKey}
              data-testid={`color-legend-row-${activeChannel}-${color}`}
              className={cn(
                'rounded-xl border transition-colors',
                isExpanded
                  ? 'border-primary/40 bg-surface-subtle/35'
                  : 'border-border/80 bg-surface',
              )}
            >
              {/* Primary Row: Prefix + IME-Safe Note Input + Same-Gamut Tune Button */}
              <div className="flex items-center gap-2 px-3 py-2">
                {/* Left: Fixed 104px Immutable Icon + Pure-Color Prefix */}
                <div
                  data-testid={`color-legend-prefix-${activeChannel}-${color}`}
                  className="flex w-[104px] shrink-0 items-center gap-2 select-none"
                >
                  {renderChannelVisualIcon(activeChannel, color)}
                  <span className="truncate text-xs font-medium text-foreground">
                    {prefixLabel}
                  </span>
                </div>

                {/* Middle: Single-line IME-safe Input (NO native HTML maxLength!) + Live N/10 Counter */}
                <div className="relative min-w-0 flex-1">
                  <input
                    type="text"
                    data-testid={`color-legend-input-${activeChannel}-${color}`}
                    aria-label={
                      isEn
                        ? `${prefixLabel} custom note (up to 10 characters)`
                        : `${prefixLabel}个人备注（最多 10 字）`
                    }
                    value={rawValue}
                    placeholder={placeholder}
                    onCompositionStart={() => {
                      composingMapRef.current[slotKey] = true;
                    }}
                    onCompositionEnd={(e: React.CompositionEvent<HTMLInputElement>) => {
                      composingMapRef.current[slotKey] = false;
                      updateSlotDraft(
                        activeChannel,
                        color,
                        softLimitLegendDraft(e.currentTarget.value),
                      );
                    }}
                    onChange={(e) => {
                      const nativeComposing = Boolean(
                        (e.nativeEvent as InputEvent | undefined)?.isComposing,
                      );
                      if (composingMapRef.current[slotKey] || nativeComposing) {
                        updateSlotDraft(activeChannel, color, e.target.value);
                        return;
                      }
                      updateSlotDraft(
                        activeChannel,
                        color,
                        softLimitLegendDraft(e.target.value),
                      );
                    }}
                    onBlur={() => {
                      if (composingMapRef.current[slotKey]) return;
                      updateSlotDraft(
                        activeChannel,
                        color,
                        sanitizeColorLegendNote(drafts[activeChannel][color]),
                      );
                    }}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        !e.nativeEvent.isComposing &&
                        !composingMapRef.current[slotKey]
                      ) {
                        e.preventDefault();
                        void handleSaveNotes();
                      }
                    }}
                    className="sk-field-input h-8.5 w-full pr-11 text-xs placeholder:text-muted-foreground/70"
                  />
                  <span
                    data-testid={`color-legend-count-${activeChannel}-${color}`}
                    className={cn(
                      'pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[10.5px] tabular-nums',
                      charCount >= MAX_COLOR_LEGEND_CHARS
                        ? 'text-primary font-semibold'
                        : 'text-muted-foreground',
                    )}
                  >
                    {Math.min(charCount, MAX_COLOR_LEGEND_CHARS)}/{MAX_COLOR_LEGEND_CHARS}
                  </span>
                </div>

                {/* Clear Note Button */}
                <div className="flex w-6 shrink-0 items-center justify-center">
                  {rawValue.length > 0 && (
                    <button
                      type="button"
                      data-testid={`color-legend-clear-${activeChannel}-${color}`}
                      onClick={() => updateSlotDraft(activeChannel, color, '')}
                      title={isEn ? `Clear ${prefixLabel} note` : `清空${prefixLabel}说明`}
                      aria-label={isEn ? `Clear ${prefixLabel} note` : `清空${prefixLabel}说明`}
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  )}
                </div>

                {/* Right: Inline Expandable Same-Gamut Micro-Tuner Toggle */}
                <button
                  type="button"
                  data-testid={`study-color-tune-toggle-${activeChannel}-${color}`}
                  aria-expanded={isExpanded}
                  title={t('studyColor.tuneColorBtn')}
                  onClick={() => setExpandedColor((prev) => (prev === color ? null : color))}
                  className={cn(
                    'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2 text-[11px] font-medium transition-colors cursor-pointer',
                    isExpanded
                      ? 'border-primary bg-primary-soft/35 text-foreground'
                      : 'border-border bg-surface-subtle/40 text-muted-foreground hover:border-border-strong hover:text-foreground',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="relative inline-block h-3.5 w-3.5 rounded-full border border-black/15 dark:border-white/25"
                    style={{ backgroundColor: swatchBg }}
                  >
                    {isTuned && (
                      <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-primary ring-1 ring-surface" />
                    )}
                  </span>
                  <SlidersHorizontal className="h-3 w-3" strokeWidth={1.75} />
                  <ChevronDown
                    className={cn(
                      'h-3 w-3 transition-transform duration-150',
                      isExpanded && 'rotate-180',
                    )}
                    strokeWidth={1.75}
                  />
                </button>
              </div>

              {/* Expandable Inline Same-Gamut Color Micro-Tuner */}
              {isExpanded && (
                <div
                  data-testid={`study-color-tuner-${activeChannel}-${color}`}
                  className="border-t border-border/75 px-3 py-3 space-y-3"
                >
                  {/* Top Row: Curated Same-Gamut Swatches + Live WCAG AA Contrast Badge + Reset */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        {t('studyColor.swatchesLabel')}
                      </span>
                      {swatches.map((sw) => {
                        const swHue = studyColorHueFromNorm(color, sw.hueNorm);
                        const swSat = studyColorSaturationFromNorm(color, sw.chromaNorm);
                        const swPreview = hslToHex(
                          swHue,
                          swSat,
                          isLightSurface ? spec.lightBaseL + 4 : spec.darkBaseL,
                        );
                        const isSwatchActive =
                          Math.abs(currentHueNorm - sw.hueNorm) < 0.06 &&
                          Math.abs(currentChromaNorm - sw.chromaNorm) < 0.08;
                        return (
                          <button
                            key={sw.id}
                            type="button"
                            data-testid={`study-color-swatch-${activeChannel}-${color}-${sw.id}`}
                            title={isEn ? sw.label.en : sw.label.zh}
                            onClick={() =>
                              updateSlotTuning(activeChannel, color, {
                                hueNorm: sw.hueNorm,
                                chromaNorm: sw.chromaNorm,
                                ...(activeChannel === 'highlight'
                                  ? { intensityNorm: sw.intensityNorm }
                                  : {}),
                              })
                            }
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] transition-colors cursor-pointer',
                              isSwatchActive
                                ? 'border-primary bg-primary-soft/30 font-semibold text-foreground'
                                : 'border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground',
                            )}
                          >
                            <span
                              aria-hidden="true"
                              className="h-2.5 w-2.5 rounded-full border border-black/15 dark:border-white/25"
                              style={{ backgroundColor: swPreview }}
                            />
                            <span>{isEn ? sw.label.en : sw.label.zh}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant={contrastInfo.pass ? 'ok' : 'warn'}
                        size="compact"
                        data-testid={`study-color-contrast-${activeChannel}-${color}`}
                        className="gap-1 font-mono text-[10px] tabular-nums"
                      >
                        <ShieldCheck className="h-3 w-3" strokeWidth={1.75} />
                        {contrastInfo.label}
                      </Badge>
                      {colorReport.collisionAvoided && (
                        <Badge variant="neutral" size="compact" className="text-[10px]">
                          {t('studyColor.collisionAvoidedBadge')}
                        </Badge>
                      )}
                      {isTuned && (
                        <button
                          type="button"
                          data-testid={`study-color-reset-${activeChannel}-${color}`}
                          onClick={() => resetSlotTuning(activeChannel, color)}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:border-border-strong hover:text-foreground cursor-pointer"
                        >
                          <RotateCcw className="h-2.5 w-2.5" strokeWidth={1.75} />
                          {t('studyColor.resetColor')}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Sliders Grid: Locked Hue Gamut Track + Vibrancy (+ Highlight Intensity) */}
                  <div
                    className={cn(
                      'grid grid-cols-1 gap-3',
                      activeChannel === 'highlight' ? 'sm:grid-cols-3' : 'sm:grid-cols-2',
                    )}
                  >
                    {/* Locked Hue Gamut Slider */}
                    <label className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-foreground">
                          {t('studyColor.hueLabel')}
                        </span>
                        <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          {Math.round(studyColorHueFromNorm(color, currentHueNorm))}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        data-testid={`study-color-hue-slider-${activeChannel}-${color}`}
                        aria-label={`${prefixLabel} ${t('studyColor.hueLabel')}`}
                        value={Math.round(currentHueNorm * 100)}
                        onChange={(e) =>
                          updateSlotTuning(activeChannel, color, {
                            hueNorm: Number(e.target.value) / 100,
                          })
                        }
                        style={{ background: hueTrackGradient }}
                        className="h-2 w-full appearance-none rounded-full border border-black/15 dark:border-white/20 cursor-pointer accent-primary"
                      />
                    </label>

                    {/* Vibrancy / Saturation Slider */}
                    <label className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-medium text-foreground">
                          {t('studyColor.vibrancyLabel')}
                        </span>
                        <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                          {Math.round(studyColorSaturationFromNorm(color, currentChromaNorm))}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        data-testid={`study-color-chroma-slider-${activeChannel}-${color}`}
                        aria-label={`${prefixLabel} ${t('studyColor.vibrancyLabel')}`}
                        value={Math.round(currentChromaNorm * 100)}
                        onChange={(e) =>
                          updateSlotTuning(activeChannel, color, {
                            chromaNorm: Number(e.target.value) / 100,
                          })
                        }
                        className="h-2 w-full appearance-none rounded-full bg-border cursor-pointer accent-primary"
                      />
                    </label>

                    {/* Highlight Mix Intensity Slider (highlight channel only) */}
                    {activeChannel === 'highlight' && (
                      <label className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-foreground">
                            {t('studyColor.intensityLabel')}
                          </span>
                          <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                            {Math.round(
                              (hlBounds.min +
                                (hlBounds.max - hlBounds.min) * currentIntensityNorm) *
                                100,
                            )}
                            %
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          data-testid={`study-color-intensity-slider-highlight-${color}`}
                          aria-label={`${prefixLabel} ${t('studyColor.intensityLabel')}`}
                          value={Math.round(currentIntensityNorm * 100)}
                          onChange={(e) =>
                            updateSlotTuning('highlight', color, {
                              intensityNorm: Number(e.target.value) / 100,
                            })
                          }
                          className="h-2 w-full appearance-none rounded-full bg-border cursor-pointer accent-primary"
                        />
                      </label>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Inline Action Strip: Reset Channel Colors / Clear Channel Notes + Save Notes */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/75 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="study-color-reset-channel-btn"
            disabled={!currentChannelHasTuning}
            onClick={resetCurrentChannelColors}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
              !currentChannelHasTuning
                ? 'cursor-not-allowed text-muted-foreground/45'
                : 'cursor-pointer text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
            )}
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            {t('studyColor.resetChannelColors')}
          </button>

          <button
            type="button"
            data-testid="color-legend-clear-group-btn"
            disabled={!currentGroupHasAnyNote || saving}
            onClick={handleClearCurrentGroup}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors',
              !currentGroupHasAnyNote || saving
                ? 'cursor-not-allowed text-muted-foreground/45'
                : 'cursor-pointer text-muted-foreground hover:bg-surface-subtle hover:text-sem-core',
            )}
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isEn ? 'Clear Current Group' : '清空当前分组说明'}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={cn(
              'text-[11px]',
              hasUnsavedNoteChanges ? 'font-medium text-primary' : 'text-muted-foreground',
            )}
          >
            {hasUnsavedNoteChanges ? (
              t('studyColor.unsavedNotesHint')
            ) : (
              <span className="inline-flex items-center gap-1">
                <Check className="h-3 w-3 text-sem-ok" strokeWidth={2} />
                {t('studyColor.savedNotesHint')}
              </span>
            )}
          </span>

          {!embedded && onCloseRequest && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="color-legend-cancel-btn"
              disabled={saving}
              onClick={onCloseRequest}
            >
              {isEn ? 'Cancel' : '取消'}
            </Button>
          )}

          <Button
            type="button"
            variant={hasUnsavedNoteChanges ? 'default' : 'outline'}
            size="sm"
            data-testid="color-legend-save-btn"
            disabled={saving || (!hasUnsavedNoteChanges && embedded)}
            onClick={() => void handleSaveNotes()}
          >
            {isEn ? 'Save Notes' : '保存说明'}
          </Button>
        </div>
      </div>
    </div>
  );
}

export const StudyColorLegendAndTuningPanel = StudyAnnotationsColorPanel;

export interface ColorLegendEditorDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  initialTab?: ColorLegendChannel;
}

/**
 * Legacy-compatible `ColorLegendEditorDialog` wrapper:
 * - When mounted uncontrolled (`open === undefined`, e.g. singleton in `AppShell.tsx`),
 *   returns `null` because `AppearanceDialog` now owns the first-level `annotations` tab
 *   and intercepts `openColorLegendEditor(channel)` directly (zero duplicate modal!).
 * - When rendered explicitly controlled (`open !== undefined`, e.g. isolated unit tests),
 *   renders the shared `<StudyAnnotationsColorPanel>` inside a standard `<Dialog>` with
 *   edge-triggered `prevOpenRef` tab initialization.
 */
export function ColorLegendEditorDialog({
  open: openProp,
  onOpenChange: onOpenChangeProp,
  initialTab: initialTabProp,
}: ColorLegendEditorDialogProps = {}) {
  const {
    colorLegendEditorInitialTab,
    closeColorLegendEditor,
  } = useColorLegends();
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const isControlled = openProp !== undefined;
  const open = isControlled ? openProp : false;
  const resolvedInitialTab = initialTabProp ?? colorLegendEditorInitialTab ?? 'flag';

  const [activeTab, setActiveTab] = useState<ColorLegendChannel>(resolvedInitialTab);
  const prevOpenRef = useRef(false);

  // Edge-trigger tab reset ONLY when opening (false -> true) so saving legends never jumps tabs
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setActiveTab(resolvedInitialTab);
    }
    prevOpenRef.current = open;
  }, [open, resolvedInitialTab]);

  if (!isControlled) {
    return null;
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (onOpenChangeProp) {
      onOpenChangeProp(nextOpen);
    } else if (!nextOpen) {
      closeColorLegendEditor();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        size="standard"
        data-testid="color-legend-editor-dialog"
        data-sk-modal-keys="true"
        className="max-h-[88dvh] flex flex-col overflow-hidden p-0 gap-0"
      >
        <div className="sk-modal-header bg-surface-subtle/50">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Palette className="h-4 w-4 text-primary" strokeWidth={1.75} />
            {isEn ? 'Annotations & Color Marks' : '标注与色标'}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs leading-relaxed">
            {isEn
              ? 'Color names stay fixed as prefixes. Add an optional ≤10-character personal rule or fine-tune each color within its immutable hue gamut.'
              : '颜色名称为固定前缀，可为每种颜色填写 ≤10 字个人规则，并在同色域护栏内实时微调色标。'}
          </DialogDescription>
        </div>

        <div className="sk-modal-body flex-1 overflow-y-auto sk-scroll-pane">
          <StudyAnnotationsColorPanel
            activeChannel={activeTab}
            onChannelChange={setActiveTab}
            embedded={false}
            onCloseRequest={() => handleOpenChange(false)}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
