import { useEffect, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import { Flag, Palette, RotateCcw, X } from 'lucide-react';
import { useColorLegends, useToast } from '@/engine/study-context';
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
import { FLAG_META } from '@/lib/flags';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { UnderlineTabs, type UnderlineTabItem } from '@/components/ui/underline-tabs';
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

export interface ColorLegendEditorDialogProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  initialTab?: ColorLegendChannel;
}

/**
 * In-place 5-Color Personal Tooltip Legend Editor (`specs/02` §3.3):
 * - C10 `<UnderlineTabs>` (`旗帜 (5) | 高亮 (5) | 画线 (5)`)
 * - Strict `STUDY_COLORS` order (`red -> yellow -> green -> blue -> purple`)
 * - Left `104px` immutable visual icon + pure-color prefix
 * - Middle `<input>` WITHOUT native HTML `maxLength` (IME-safe `isComposing` + `Intl.Segmenter` <= 10 graphemes)
 * - Differentiated non-prescriptive placeholders, live `N/10` counter & right `×` clear button
 * - Empty notes delete keys on save (zero `"红旗 · "` trailing separator)
 */
export function ColorLegendEditorDialog({
  open: openProp,
  onOpenChange: onOpenChangeProp,
  initialTab: initialTabProp,
}: ColorLegendEditorDialogProps = {}) {
  const {
    colorLegends,
    replaceColorLegends,
    isColorLegendEditorOpen,
    colorLegendEditorInitialTab,
    closeColorLegendEditor,
  } = useColorLegends();
  const { showToast } = useToast();
  const { locale } = useI18n();
  const isEn = locale === 'en';

  const open = openProp ?? isColorLegendEditorOpen;
  const resolvedInitialTab = initialTabProp ?? colorLegendEditorInitialTab ?? 'flag';

  const handleOpenChange = (nextOpen: boolean) => {
    if (onOpenChangeProp) {
      onOpenChangeProp(nextOpen);
    } else if (!nextOpen) {
      closeColorLegendEditor();
    }
  };

  const [activeTab, setActiveTab] = useState<ColorLegendChannel>(resolvedInitialTab);
  const [drafts, setDrafts] = useState<ChannelDraftMap>(() =>
    buildDraftsFromLegends(colorLegends),
  );
  const [saving, setSaving] = useState(false);
  const composingMapRef = useRef<Record<string, boolean>>({});
  const prevOpenRef = useRef(false);

  // Edge-trigger tab reset ONLY when opening (false -> true) so saving legends never jumps tabs
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setActiveTab(resolvedInitialTab);
      composingMapRef.current = {};
    }
    prevOpenRef.current = open;
  }, [open, resolvedInitialTab]);

  useEffect(() => {
    if (open) {
      setDrafts(buildDraftsFromLegends(colorLegends));
    }
  }, [open, colorLegends]);

  const tabItems = useMemo<readonly UnderlineTabItem<ColorLegendChannel>[]>(
    () => [
      {
        id: 'flag',
        label: isEn ? 'Flags (5)' : '旗帜 (5)',
        'data-testid': 'color-legend-tab-flag',
      },
      {
        id: 'highlight',
        label: isEn ? 'Highlights (5)' : '高亮 (5)',
        'data-testid': 'color-legend-tab-highlight',
      },
      {
        id: 'underline',
        label: isEn ? 'Underlines (5)' : '画线 (5)',
        'data-testid': 'color-legend-tab-underline',
      },
    ],
    [isEn],
  );

  const currentGroupHasAnyNote = useMemo(
    () => STUDY_COLORS.some((color) => drafts[activeTab][color].trim().length > 0),
    [drafts, activeTab],
  );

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
      [activeTab]: {
        red: '',
        yellow: '',
        green: '',
        blue: '',
        purple: '',
      },
    }));
  };

  const handleSave = async () => {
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
      handleOpenChange(false);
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
            'inline-block h-3.5 w-4 shrink-0 rounded-[3px] border border-black/10 dark:border-white/15',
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

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        data-testid="color-legend-editor-dialog"
        data-sk-modal-keys="true"
        className="w-[min(94vw,34rem)] max-h-[88dvh] flex flex-col overflow-hidden p-0 gap-0"
      >
        {/* Header + C10 UnderlineTabs */}
        <div className="sk-modal-header bg-surface-subtle/50 pb-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Palette className="h-4 w-4 text-primary" strokeWidth={1.75} />
            {isEn ? 'Color Legend Notes' : '配色说明备注'}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs leading-relaxed">
            {isEn
              ? 'Color names stay fixed as prefixes. Add an optional ≤10-character personal rule for each color; leave blank to show only the color name.'
              : '颜色名称为固定前缀，可为每种颜色填写 ≤10 字的个人使用规则，悬停或轻点色标时自动提示；留空则仅显示颜色名。'}
          </DialogDescription>

          <UnderlineTabs<ColorLegendChannel>
            items={tabItems}
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel={isEn ? 'Color legend channels' : '配色标注渠道'}
            size="sm"
            fullWidth
            hideBottomBorder
            className="mt-3"
            data-testid="color-legend-channel-tabs"
          />
        </div>

        {/* Body: 5-Color Form Rows (red -> yellow -> green -> blue -> purple) */}
        <div className="sk-modal-body flex-1 overflow-y-auto sk-scroll-pane space-y-3">
          {activeTab === 'underline' && (
            <div
              data-testid="color-legend-underline-tip"
              className="rounded-lg border border-border bg-surface-subtle/55 px-3 py-2 text-[11.5px] leading-relaxed text-muted-foreground"
            >
              {isEn
                ? 'Tip: Personal notes default to Blue underline and AI excerpts default to Purple; you can switch colors anytime.'
                : '小提示：手写批注默认蓝色画线，AI 摘录默认紫色画线，标注后均可随时换色。'}
            </div>
          )}

          <div className="space-y-2">
            {STUDY_COLORS.map((color) => {
              const slotKey = `${activeTab}:${color}`;
              const prefixLabel = getStudyColorImmutablePrefix(activeTab, color, locale);
              const rawValue = drafts[activeTab][color];
              const charCount = countColorLegendChars(rawValue);
              const placeholder =
                STUDY_COLOR_EXAMPLE_PLACEHOLDERS[color][isEn ? 'en' : 'zh'];

              return (
                <div
                  key={slotKey}
                  data-testid={`color-legend-row-${activeTab}-${color}`}
                  className="flex items-center gap-2.5"
                >
                  {/* Left: Fixed 104px Immutable Icon + Pure-Color Prefix */}
                  <div
                    data-testid={`color-legend-prefix-${activeTab}-${color}`}
                    className="flex w-[104px] shrink-0 items-center gap-2 select-none"
                  >
                    {renderChannelVisualIcon(activeTab, color)}
                    <span className="truncate text-xs font-medium text-foreground">
                      {prefixLabel}
                    </span>
                  </div>

                  {/* Middle: Single-line IME-safe Input (NO native HTML maxLength!) + Live N/10 Counter */}
                  <div className="relative min-w-0 flex-1">
                    <input
                      type="text"
                      data-testid={`color-legend-input-${activeTab}-${color}`}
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
                          activeTab,
                          color,
                          softLimitLegendDraft(e.currentTarget.value),
                        );
                      }}
                      onChange={(e) => {
                        const nativeComposing = Boolean(
                          (e.nativeEvent as InputEvent | undefined)?.isComposing,
                        );
                        if (composingMapRef.current[slotKey] || nativeComposing) {
                          updateSlotDraft(activeTab, color, e.target.value);
                          return;
                        }
                        updateSlotDraft(activeTab, color, softLimitLegendDraft(e.target.value));
                      }}
                      onBlur={() => {
                        if (composingMapRef.current[slotKey]) return;
                        updateSlotDraft(
                          activeTab,
                          color,
                          sanitizeColorLegendNote(drafts[activeTab][color]),
                        );
                      }}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Enter' &&
                          !e.nativeEvent.isComposing &&
                          !composingMapRef.current[slotKey]
                        ) {
                          e.preventDefault();
                          void handleSave();
                        }
                      }}
                      className="sk-field-input h-9 w-full pr-11 text-xs placeholder:text-muted-foreground/70"
                    />
                    <span
                      data-testid={`color-legend-count-${activeTab}-${color}`}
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

                  {/* Right: Lightweight single-row clear `×` button when populated */}
                  <div className="flex w-6 shrink-0 items-center justify-center">
                    {rawValue.length > 0 && (
                      <button
                        type="button"
                        data-testid={`color-legend-clear-${activeTab}-${color}`}
                        onClick={() => updateSlotDraft(activeTab, color, '')}
                        title={isEn ? `Clear ${prefixLabel} note` : `清空${prefixLabel}说明`}
                        aria-label={isEn ? `Clear ${prefixLabel} note` : `清空${prefixLabel}说明`}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer: Clear Current Group + Cancel + Save */}
        <div className="sk-modal-footer flex flex-wrap items-center justify-between bg-surface">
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
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            {isEn ? 'Clear Current Group' : '清空当前分组说明'}
          </button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="color-legend-cancel-btn"
              disabled={saving}
              onClick={() => handleOpenChange(false)}
            >
              {isEn ? 'Cancel' : '取消'}
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              data-testid="color-legend-save-btn"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {isEn ? 'Save Notes' : '保存说明'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
