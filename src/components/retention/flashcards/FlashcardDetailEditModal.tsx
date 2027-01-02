import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  FileQuestion,
  Flag,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  PauseCircle,
  PenLine,
  Play,
  RefreshCw,
  RotateCcw,
  Star,
  Tag,
  Trash2,
  Zap,
} from 'lucide-react';
import type { CompiledConceptBlock, ImportanceTier, MasteryStatus } from '@schema/index';
import type { ConceptAnnotationRecord, StoredFsrsCard } from '@/engine/db';
import { useColorLegends } from '@/engine/study-context';
import { STUDY_COLORS, formatStudyColorTooltip } from '@/lib/annotation-colors';
import { IMPORTANCE_TIER_META } from '@/lib/concept-importance';
import { FLAG_META, type FlagColor } from '@/lib/flags';
import { isPersonalFlashcard } from '@/lib/flashcard-preview';
import {
  resolveFlashcardHealthBadgeMeta,
  resolveFlashcardTypeBadgeMeta,
  type FlashcardHealthIconKey,
  type FlashcardTypeIconKey,
} from '@/lib/flashcard-tag-semantics';
import { isCardSuspended } from '@/lib/fsrs-session';
import type { UiLocale } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { LinearSwitch } from '@/components/ui/filter-checkbox';
import { MasteryRatingStrip } from '@/components/ui/mastery-rating-strip';
import { SegmentedControl, type SegmentedControlItem } from '@/components/ui/segmented-control';
import { cn } from '@/lib/utils';
import { FlashcardCardFace } from './FlashcardCardFace';
import { IMPORTANCE_CARD_STYLE } from './FlashcardCatalogGrid';

const DETAIL_HEALTH_ICONS: Record<FlashcardHealthIconKey, typeof AlertTriangle> = {
  'alert-triangle': AlertTriangle,
  'circle-dot': CircleDot,
  'check-circle-2': CheckCircle2,
  'refresh-cw': RefreshCw,
  'circle-dashed': CircleDashed,
};

const DETAIL_TYPE_ICONS: Record<FlashcardTypeIconKey, typeof BookOpen> = {
  'book-open': BookOpen,
  layers: Layers,
  'file-question': FileQuestion,
  'pen-line': PenLine,
};

type PreviewSideMode = 'front' | 'back' | 'both';

export type FlashcardDetailEntrySource = 'browse' | 'immersive_edit';

const FC_DETAIL_BROWSE_EDITOR_STORAGE_KEY =
  'scholarkit:fc-detail-browse-editor-open:v1';

function readBrowseDetailEditorOpenPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(FC_DETAIL_BROWSE_EDITOR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeBrowseDetailEditorOpenPref(nextOpen: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      FC_DETAIL_BROWSE_EDITOR_STORAGE_KEY,
      nextOpen ? '1' : '0',
    );
  } catch {
    // ignore storage quota errors
  }
}

export interface FlashcardDetailEditModalProps {
  open: boolean;
  card: StoredFsrsCard | null;
  /**
   * Entry source governs right-editor initial state & persistence isolation:
   * - `'browse'` (default, Catalog Grid / Masonry Skim): persists editor open state under
   *   `FC_DETAIL_BROWSE_EDITOR_STORAGE_KEY` (defaults to collapsed `false` for 100%-width preview).
   * - `'immersive_edit'` (Immersive Focus Rail Edit): always opens expanded (`true`), ephemeral only —
   *   NEVER reads or writes the `'browse'` storage key.
   */
  entrySource?: FlashcardDetailEntrySource;
  linkedConcept: CompiledConceptBlock | null;
  conceptMasteryStatus: MasteryStatus | null;
  importanceTier?: ImportanceTier;
  leechThreshold?: number;
  annotations: readonly ConceptAnnotationRecord[];
  resolvedMnemonic?: string;
  isEn: boolean;
  locale: UiLocale;
  onClose: () => void;
  onSaveMeta: (
    cardId: string,
    patch: {
      title?: string;
      userMnemonic?: string;
      flagColor?: FlagColor | null;
      starred?: boolean;
      deckTags?: string[];
      paused?: boolean;
      suspended?: boolean;
      priorityBoost?: 0 | 1 | 2 | 3;
    },
  ) => void | Promise<unknown>;
  onChangeConceptMastery?: (conceptId: string, status: MasteryStatus) => void;
  onOpenClozeStudioEdit?: (card: StoredFsrsCard) => void;
  onRevertSystemCard?: (card: StoredFsrsCard) => void;
  onDeletePersonalCard?: (card: StoredFsrsCard) => void;
  onOpenConceptDrawer?: (conceptId: string) => void;
  onStartFromCard: (card: StoredFsrsCard) => void;
}

/**
 * Dual-Side Preview & Inline Metadata Editor Modal launched by clicking any card in
 * `FlashcardCatalogGrid`. Strictly follows Contract C9 3-zone modal skeleton and C1
 * hairline dividers (zero nested rounded boxes, 100% 1.75px linear Lucide icons).
 */
export function FlashcardDetailEditModal({
  open,
  card,
  entrySource = 'browse',
  linkedConcept,
  conceptMasteryStatus,
  importanceTier,
  leechThreshold = 4,
  annotations,
  resolvedMnemonic,
  isEn,
  locale,
  onClose,
  onSaveMeta,
  onChangeConceptMastery,
  onOpenClozeStudioEdit,
  onRevertSystemCard,
  onDeletePersonalCard,
  onOpenConceptDrawer,
  onStartFromCard,
}: FlashcardDetailEditModalProps) {
  const { colorLegends } = useColorLegends();
  const [previewSide, setPreviewSide] = useState<PreviewSideMode>('both');
  const [editorOpen, setEditorOpen] = useState<boolean>(() =>
    entrySource === 'immersive_edit' ? true : readBrowseDetailEditorOpenPref(),
  );
  const [titleDraft, setTitleDraft] = useState('');
  const [mnemonicDraft, setMnemonicDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');
  const [flagDraft, setFlagDraft] = useState<FlagColor | null>(null);
  const [starredDraft, setStarredDraft] = useState(false);
  const [pausedDraft, setPausedDraft] = useState(false);
  const [boostedDraft, setBoostedDraft] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);

  useEffect(() => {
    if (!open || !card) return;
    setPreviewSide('both');
    setTitleDraft(card.title);
    setMnemonicDraft(card.userMnemonic ?? '');
    setTagsDraft((card.deckTags ?? []).join(', '));
    setFlagDraft(card.flagColor ?? null);
    setStarredDraft(Boolean(card.starred));
    setPausedDraft(isCardSuspended(card));
    setBoostedDraft((card.priorityBoost ?? 0) > 0);
    setSavedFeedback(false);
  }, [open, card]);

  // Dual-source isolated editor visibility sync on open / card switch
  useEffect(() => {
    if (!open || !card) return;
    if (entrySource === 'immersive_edit') {
      setEditorOpen(true);
    } else {
      setEditorOpen(readBrowseDetailEditorOpenPref());
    }
  }, [open, card?.id, entrySource]);

  const handleToggleEditorOpen = () => {
    setEditorOpen((prev) => {
      const next = !prev;
      if (entrySource === 'browse') {
        writeBrowseDetailEditorOpenPref(next);
      }
      return next;
    });
  };

  const previewItems = useMemo<readonly SegmentedControlItem<PreviewSideMode>[]>(
    () => [
      { id: 'front', label: isEn ? 'Front (Masked)' : '正面（题目）', 'data-testid': 'fc-detail-preview-front' },
      { id: 'back', label: isEn ? 'Back (Answer)' : '背面（答案）', 'data-testid': 'fc-detail-preview-back' },
      { id: 'both', label: isEn ? 'Both Sides' : '双面对照', 'data-testid': 'fc-detail-preview-both' },
    ],
    [isEn],
  );

  if (!card) return null;

  const isPersonal = isPersonalFlashcard(card);
  const currentMasteryStatus: MasteryStatus = conceptMasteryStatus ?? 'unassessed';
  const healthMeta = resolveFlashcardHealthBadgeMeta({
    lapses: card.lapses,
    reps: card.reps,
    leechFlagged: card.leechFlagged,
    leechThreshold,
    masteryStatus: conceptMasteryStatus,
    isEn,
  });
  const typeMeta = resolveFlashcardTypeBadgeMeta({ card, isEn, isPersonal });
  const HealthIcon = DETAIL_HEALTH_ICONS[healthMeta.iconKey];
  const TypeIcon = DETAIL_TYPE_ICONS[typeMeta.iconKey];
  const tierMeta = importanceTier ? IMPORTANCE_TIER_META[importanceTier] : null;
  const tierStyle = importanceTier ? IMPORTANCE_CARD_STYLE[importanceTier] : null;

  const parsedTags = tagsDraft
    .split(/[,，\s]+/)
    .map((s) => s.trim().replace(/^#/, ''))
    .filter(Boolean)
    .slice(0, 8);

  const isDirty =
    titleDraft.trim() !== card.title.trim() ||
    mnemonicDraft.trim() !== (card.userMnemonic ?? '').trim() ||
    parsedTags.join(',') !== (card.deckTags ?? []).join(',') ||
    (flagDraft ?? null) !== (card.flagColor ?? null) ||
    starredDraft !== Boolean(card.starred) ||
    pausedDraft !== isCardSuspended(card) ||
    boostedDraft !== (card.priorityBoost ?? 0) > 0;

  const handleSave = async () => {
    const cleanTitle = titleDraft.trim() || card.title;
    await onSaveMeta(card.id, {
      title: cleanTitle,
      userMnemonic: mnemonicDraft.trim() || undefined,
      flagColor: flagDraft,
      starred: starredDraft,
      deckTags: parsedTags,
      paused: pausedDraft,
      suspended: pausedDraft,
      priorityBoost: boostedDraft ? Math.max(1, card.priorityBoost ?? 1) as 1 | 2 | 3 : 0,
    });
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 1800);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        size="wider"
        data-testid="flashcard-detail-edit-modal"
        data-entry-source={entrySource}
        data-editor-open={editorOpen ? 'true' : 'false'}
        data-sk-modal-keys="true"
        className="flex h-[min(88dvh,740px)] flex-col overflow-hidden p-0 gap-0"
      >
        {/* Header (C9 .sk-modal-header with pr-12 clearance for Dialog close x) */}
        <div className="sk-modal-header flex shrink-0 items-center justify-between gap-3 bg-surface">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <div
                data-testid="fc-detail-header-badges"
                className="flex shrink-0 flex-wrap items-center gap-1.5"
              >
                {importanceTier && tierMeta && tierStyle && (
                  <span
                    data-testid="fc-detail-tier-anchor"
                    title={isEn ? tierMeta.labelEn : tierMeta.labelZh}
                    className={cn(
                      'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border font-mono text-[10px] font-bold leading-none tabular-nums',
                      tierStyle.badgeClass,
                    )}
                  >
                    {importanceTier}
                  </span>
                )}
                <span
                  data-testid="fc-detail-health-badge"
                  data-health-tier={healthMeta.tier}
                  data-visual-tier={healthMeta.visualTier}
                  title={healthMeta.title}
                  className={cn(
                    'inline-flex h-5 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10.5px] leading-none whitespace-nowrap tabular-nums',
                    healthMeta.badgeClass,
                  )}
                >
                  <HealthIcon className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{healthMeta.label}</span>
                </span>
                <span
                  data-testid="fc-detail-type-badge"
                  data-card-type-taxonomy={typeMeta.typeKey}
                  title={typeMeta.title}
                  className={cn(
                    'inline-flex h-5 shrink-0 items-center gap-1 rounded-md border px-1.5 text-[10.5px] leading-none whitespace-nowrap',
                    typeMeta.badgeClass,
                  )}
                >
                  <TypeIcon className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{typeMeta.label}</span>
                </span>
              </div>
              <DialogTitle className="min-w-0 truncate text-sm sm:text-base font-semibold text-foreground">
                {titleDraft.trim() || card.title}
              </DialogTitle>
            </div>
            <DialogDescription className="text-[11px] text-muted-foreground">
              {isPersonal
                ? isEn
                  ? 'Personal flashcard · Preview both sides, adjust tags/flags, or open Cloze Studio to edit content.'
                  : '个人自建闪卡 · 支持正反双面预览、修改标签/口诀/旗标，或进入闪卡工坊编辑正文与挖空。'
                : isEn
                  ? 'Course flashcard · Preview both sides, customize mnemonic/flags/mastery, or fork into an editable personal card.'
                  : '课程内置闪卡 · 支持正反双面预览与个性化标注；如需改写题面，可一键派生为个人可编辑变体。'}
            </DialogDescription>
          </div>
        </div>

        {/* Body: Full-Width Dual-Side Preview (when collapsed) OR 56%/44% Split Preview + Editor */}
        <div
          className={cn(
            'flex min-h-0 flex-1 flex-col',
            editorOpen && 'lg:flex-row divide-y lg:divide-y-0 lg:divide-x divide-border',
          )}
        >
          {/* Left Pane: Real FlashcardCardFace Preview */}
          <section
            data-testid="fc-detail-preview-pane"
            className={cn(
              'flex min-h-0 flex-1 flex-col bg-surface-subtle/25',
              editorOpen ? 'lg:w-[56%]' : 'w-full',
            )}
          >
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-surface/85 px-4 py-2">
              <SegmentedControl<PreviewSideMode>
                size="xs"
                ariaLabel={isEn ? 'Flashcard preview side' : '闪卡预览面切换'}
                items={previewItems}
                value={previewSide}
                onChange={setPreviewSide}
                data-testid="fc-detail-preview-switcher"
              />
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
                  {isEn
                    ? `${card.reps} rev · ${card.lapses} lapses`
                    : `已复 ${card.reps} 次 · 遗忘 ${card.lapses} 次`}
                </span>
                <button
                  type="button"
                  data-testid="fc-detail-toggle-editor-btn"
                  aria-expanded={editorOpen}
                  aria-controls="fc-detail-editor-pane"
                  onClick={handleToggleEditorOpen}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                    editorOpen
                      ? 'border-primary/45 bg-primary-soft/55 text-primary hover:bg-primary-soft/80'
                      : 'border-border bg-surface text-foreground hover:border-primary/45 hover:text-primary',
                  )}
                >
                  {editorOpen ? (
                    <PanelRightClose className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  ) : (
                    <PanelRightOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  )}
                  <span>
                    {editorOpen
                      ? isEn
                        ? 'Hide Editor'
                        : '收起编辑'
                      : isEn
                        ? 'Edit Panel'
                        : '展开编辑'}
                  </span>
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto sk-scroll-pane p-4">
              <div className="rounded-xl border border-border bg-surface overflow-hidden">
                <FlashcardCardFace
                  card={card}
                  linkedConcept={linkedConcept}
                  frontHtml={card.frontHtml}
                  backHtml={card.backHtml}
                  flipped={previewSide === 'back' || previewSide === 'both'}
                  frontMasked={previewSide === 'front' || previewSide === 'both'}
                  isEn={isEn}
                  resolvedMnemonic={mnemonicDraft.trim() || resolvedMnemonic}
                  annotations={annotations}
                  scrollMode="flow"
                  className="px-4 sm:px-5 py-4"
                />
              </div>
            </div>
          </section>

          {/* Right Pane: Collapsible Inline Property & Content Editor */}
          {editorOpen && (
          <section
            id="fc-detail-editor-pane"
            data-testid="fc-detail-editor-pane"
            className="flex min-h-0 flex-col bg-surface lg:w-[44%]"
          >
            <div className="min-h-0 flex-1 overflow-y-auto sk-scroll-pane px-5 py-4 space-y-4 text-xs">
              {/* Card Title */}
              <div className="space-y-1.5">
                <label
                  htmlFor="fc-detail-title"
                  className="block font-medium text-foreground"
                >
                  {isEn ? 'Card Title' : '闪卡标题'}
                </label>
                <input
                  id="fc-detail-title"
                  data-testid="fc-detail-title-input"
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  maxLength={120}
                  className="sk-field-input h-8 w-full px-2.5 text-xs"
                />
              </div>

              {/* Mnemonic */}
              <div className="space-y-1.5">
                <label
                  htmlFor="fc-detail-mnemonic"
                  className="block font-medium text-foreground"
                >
                  {isEn ? 'Personal Memory Cue / Mnemonic' : '个人助记口诀 / 记忆钩子'}
                </label>
                <textarea
                  id="fc-detail-mnemonic"
                  data-testid="fc-detail-mnemonic-input"
                  rows={2}
                  value={mnemonicDraft}
                  onChange={(e) => setMnemonicDraft(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Add a short recall cue shown on the back face...'
                      : '输入便于考试速记的口诀或易错提醒（将展示在背面）…'
                  }
                  className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              </div>

              {/* 5-Color Flag & Star Row */}
              <div className="border-t border-border/75 pt-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">
                    {isEn ? '5-Color Flag' : '五色旗帜标记'}
                  </span>
                  <button
                    type="button"
                    data-testid="fc-detail-star-btn"
                    onClick={() => setStarredDraft((v) => !v)}
                    className={cn(
                      'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer',
                      starredDraft
                        ? 'border-sem-warn/45 bg-sem-warn-soft/55 text-sem-warn'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Star className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>{starredDraft ? (isEn ? 'Starred' : '已星标') : isEn ? 'Star' : '加星标'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {STUDY_COLORS.map((color) => {
                    const active = flagDraft === color;
                    const tip = formatStudyColorTooltip('flag', color, colorLegends, locale);
                    return (
                      <button
                        key={color}
                        type="button"
                        title={tip}
                        data-testid={`fc-detail-flag-${color}`}
                        onClick={() => setFlagDraft(active ? null : color)}
                        className={cn(
                          'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors cursor-pointer',
                          active
                            ? 'border-primary bg-primary-soft/55 font-medium text-foreground'
                            : 'border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground',
                        )}
                      >
                        <Flag
                          className={cn('h-3 w-3 shrink-0', FLAG_META[color].textClass)}
                          strokeWidth={1.75}
                        />
                        <span className="max-w-[5.5rem] truncate">{tip}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Linked Concept Mastery Strip */}
              {linkedConcept && onChangeConceptMastery && (
                <div className="border-t border-border/75 pt-3.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-foreground">
                    {isEn ? 'Concept Mastery' : '关联知识点熟练度'}
                  </span>
                  <MasteryRatingStrip
                    value={currentMasteryStatus}
                    onSelect={(next) => onChangeConceptMastery(linkedConcept.id, next)}
                    showPrefixLabel={false}
                  />
                </div>
              )}

              {/* Custom Deck Tags */}
              <div className="border-t border-border/75 pt-3.5 space-y-1.5">
                <label
                  htmlFor="fc-detail-tags"
                  className="inline-flex items-center gap-1 font-medium text-foreground"
                >
                  <Tag className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                  <span>{isEn ? 'Custom Tags (comma separated)' : '自定义标签（逗号分隔）'}</span>
                </label>
                <input
                  id="fc-detail-tags"
                  data-testid="fc-detail-tags-input"
                  type="text"
                  value={tagsDraft}
                  onChange={(e) => setTagsDraft(e.target.value)}
                  placeholder={isEn ? 'e.g. midterm, formula, high-yield' : '如：期中必考, 推导公式, 易混'}
                  className="sk-field-input h-8 w-full px-2.5 text-xs"
                />
              </div>

              {/* Boost & Pause Toggles */}
              <div className="border-t border-border/75 pt-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
                    <span className="font-medium text-foreground">
                      {isEn ? 'Priority Boost (72h pull)' : '加入优先强化队列（提前拉取）'}
                    </span>
                  </div>
                  <LinearSwitch
                    size="xs"
                    checked={boostedDraft}
                    onCheckedChange={setBoostedDraft}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5">
                    <PauseCircle className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                    <span className="font-medium text-foreground">
                      {isEn ? 'Pause card in queue' : '暂停此卡（暂不进入复习队列）'}
                    </span>
                  </div>
                  <LinearSwitch
                    size="xs"
                    checked={pausedDraft}
                    onCheckedChange={setPausedDraft}
                  />
                </div>
              </div>

              {/* Front/Back Content Editing Actions (uniform for both system & personal cards) */}
              <div className="border-t border-border/75 pt-3.5 flex flex-wrap items-center gap-2">
                {onOpenClozeStudioEdit && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="fc-detail-open-studio-edit"
                    onClick={() => {
                      onClose();
                      onOpenClozeStudioEdit(card);
                    }}
                  >
                    <PenLine className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {isEn ? 'Edit Prompt & Clozes in Studio' : '进入闪卡工坊编辑正文与挖空'}
                  </Button>
                )}

                {!isPersonal && card.contentPatch && onRevertSystemCard && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    data-testid="fc-detail-revert-system-btn"
                    onClick={() => {
                      onClose();
                      onRevertSystemCard(card);
                    }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {isEn ? 'Restore Course Original' : '还原课件原版'}
                  </Button>
                )}

                {linkedConcept && onOpenConceptDrawer && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      onClose();
                      onOpenConceptDrawer(linkedConcept.id);
                    }}
                  >
                    <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {isEn ? 'View Source Concept' : '查看原知识卡'}
                  </Button>
                )}

                {onDeletePersonalCard && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    data-testid="fc-detail-delete-card-btn"
                    className="text-sem-core hover:text-sem-core"
                    onClick={() => {
                      onClose();
                      onDeletePersonalCard(card);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {isPersonal
                      ? isEn
                        ? 'Delete Card'
                        : '删除个人卡'
                      : isEn
                        ? 'Delete Card (Recoverable)'
                        : '删除此卡（可恢复）'}
                  </Button>
                )}
              </div>
            </div>
          </section>
          )}
        </div>

        {/* Sticky Footer (C9 .sk-modal-footer, strictly 1 Primary CTA) */}
        <div className="sk-modal-footer flex shrink-0 flex-wrap items-center justify-between border-t border-border bg-surface-subtle/35">
          <Button type="button" size="xs" variant="ghost" onClick={onClose}>
            {isEn ? 'Close' : '关闭'}
          </Button>
          <div className="flex items-center gap-2">
            {(editorOpen || isDirty || savedFeedback) && (
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="fc-detail-save-btn"
                disabled={!isDirty && !savedFeedback}
                onClick={() => void handleSave()}
              >
                {savedFeedback ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-sem-ok" strokeWidth={2} />
                    {isEn ? 'Saved' : '已保存'}
                  </>
                ) : (
                  isEn ? 'Save Changes' : '保存修改'
                )}
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="default"
              data-testid="fc-detail-start-study-btn"
              onClick={() => {
                if (isDirty) void handleSave();
                onClose();
                if (entrySource !== 'immersive_edit') {
                  onStartFromCard(card);
                }
              }}
            >
              <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
              {entrySource === 'immersive_edit'
                ? isEn
                  ? 'Back to Review'
                  : '返回继续复习'
                : isEn
                  ? 'Study From This Card'
                  : '从此卡开始沉浸复习'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
