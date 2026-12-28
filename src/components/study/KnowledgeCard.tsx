import { useEffect, useRef, useState } from 'react';
import type * as React from 'react';
import { createPortal } from 'react-dom';
import {
  Bookmark,
  BookMarked,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Flag,
  FolderPlus,
  Link2,
  MessageSquarePlus,
  MessageSquareText,
  Plus,
  Sparkles,
} from 'lucide-react';
import type { CompiledConceptBlock, LanguageMode, MasteryStatus } from '@schema/index';
import type { CollectionAccent } from '@/engine/db';
import { getDefaultCollectionId, useStudy } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FLAG_META } from '@/lib/flags';
import { MASTERY_LEVELS, type AssessedMasteryStatus } from '@/lib/mastery';
import { useAnchoredPopover } from '@/hooks/useAnchoredPopover';
import { FlagPickerPopover } from './FlagPickerPopover';
import { BilingualContent } from './BilingualContent';
import { cn } from '@/lib/utils';

const COLLECTION_DOT_CLASS: Record<CollectionAccent, string> = {
  primary: 'bg-primary',
  core: 'bg-sem-core',
  warn: 'bg-sem-warn',
  ok: 'bg-sem-ok',
  l4: 'bg-sem-l4',
};

const PRIORITY_META = {
  core: { label: '核心', borderClass: 'border-l-sem-core', badgeVariant: 'core' as const },
  important: { label: '重要', borderClass: 'border-l-sem-warn', badgeVariant: 'warn' as const },
  background: { label: '背景', borderClass: 'border-l-sem-neutral', badgeVariant: 'neutral' as const },
};

export function KnowledgeCard({
  concept,
  compact = false,
  inDrawer = false,
  revealAllSignal = 0,
  hideAllSignal = 0,
}: {
  concept: CompiledConceptBlock;
  compact?: boolean;
  inDrawer?: boolean;
  revealAllSignal?: number;
  hideAllSignal?: number;
}) {
  const {
    clozeEnabled,
    languageMode,
    getConceptStatus,
    getConceptNote,
    setConceptMastery,
    setConceptNote,
    getConceptFlag,
    setConceptFlag,
    lastUsedFlagColor,
    toggleConceptFlag,
    collections,
    getConceptCollectionIds,
    isConceptCollected,
    toggleConceptInDefaultCollection,
    toggleConceptInCollection,
    createCollection,
    openAiTutor,
    openConceptDrawer,
    activeCourse,
    route,
    navigate,
  } = useStudy();

  const [localLang, setLocalLang] = useState<LanguageMode | null>(null);
  const [localClozeOverride, setLocalClozeOverride] = useState<boolean | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [localRevealSig, setLocalRevealSig] = useState(0);
  const [localHideSig, setLocalHideSig] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [flagPickerOpen, setFlagPickerOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const flagWrapRef = useRef<HTMLDivElement | null>(null);

  const collectionPopover = useAnchoredPopover({
    open: pickerOpen,
    onOpenChange: setPickerOpen,
    preferredWidth: 264,
    minWidth: 220,
    estimatedHeight: 270,
    listChromeHeight: 136,
    align: 'end',
  });

  // Reset per-card cloze override whenever the global top-bar switch changes
  useEffect(() => {
    setLocalClozeOverride(null);
  }, [clozeEnabled]);

  // Close popovers on course switch
  useEffect(() => {
    setPickerOpen(false);
    setFlagPickerOpen(false);
  }, [activeCourse.meta.id]);

  // Focus textarea at end of text immediately when opening the inline personal note editor
  useEffect(() => {
    if (!noteOpen) return;
    const raf = window.requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [noteOpen]);

  const effectiveLang = localLang ?? languageMode;
  const isMasked = localClozeOverride ?? clozeEnabled;
  const status = getConceptStatus(concept.id);
  const note = getConceptNote(concept.id);
  const hasNote = Boolean(note.trim());
  const flagColor = getConceptFlag(concept.id);
  const flagMeta = flagColor ? FLAG_META[flagColor] : null;
  const flagged = flagColor !== null;
  const conceptCollectionIds = getConceptCollectionIds(concept.id);
  const collected = isConceptCollected(concept.id);
  const defaultCollectionId = getDefaultCollectionId(activeCourse.meta.id);
  const inDefaultCollection = conceptCollectionIds.includes(defaultCollectionId);
  const inCustomCollectionsOnly = collected && !inDefaultCollection;
  const prio = PRIORITY_META[concept.priority];
  const contextRec = activeCourse.concepts[concept.id];
  const noteInputId = `concept-note-${inDrawer ? 'drawer-' : ''}${concept.id}`;

  const handleToggleMastery = (target: AssessedMasteryStatus) => {
    const next: MasteryStatus = status === target ? 'unassessed' : target;
    void setConceptMastery(concept.id, next);
  };

  const handleMainBookmarkClick = () => {
    if (inCustomCollectionsOnly) {
      setFlagPickerOpen(false);
      collectionPopover.reposition();
      setPickerOpen((v) => !v);
      return;
    }
    void toggleConceptInDefaultCollection(concept.id);
  };

  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (
      e.defaultPrevented ||
      e.nativeEvent.isComposing ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      route.view === 'exam'
    ) {
      return;
    }
    if (e.key.toLowerCase() !== 'f') return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
    e.preventDefault();
    e.stopPropagation();
    setPickerOpen(false);
    setFlagPickerOpen((v) => !v);
  };

  const handleQuickCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || creatingFolder) return;
    setCreatingFolder(true);
    try {
      const created = await createCollection(trimmed, 'primary');
      await toggleConceptInCollection(concept.id, created.id);
      setNewFolderName('');
    } finally {
      setCreatingFolder(false);
    }
  };

  return (
    <article
      id={inDrawer ? undefined : `concept-${concept.id}`}
      data-concept-id={concept.id}
      tabIndex={-1}
      onKeyDown={handleCardKeyDown}
      className={cn(
        '@container group rounded-xl border border-border border-l-[3.5px] bg-surface transition-colors focus:outline-none',
        prio.borderClass,
        compact || inDrawer ? 'p-4' : 'p-5',
      )}
    >
      {/* Header Row (Container-Aware: stacked in narrow panes/drawer, side-by-side when wide >= 56rem) */}
      <div
        className={cn(
          'flex flex-col gap-2.5',
          !inDrawer && '@[56rem]:flex-row @[56rem]:items-start @[56rem]:justify-between',
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <Badge variant={prio.badgeVariant} className="shrink-0">
              {prio.label}
            </Badge>
            {flagMeta && (
              <span
                data-testid="concept-flagged-badge"
                data-flag-color={flagMeta.color}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight whitespace-nowrap',
                  flagMeta.badgeClass,
                )}
              >
                <Flag className="h-2.5 w-2.5 fill-current" />
                {flagMeta.label}
              </span>
            )}
            {concept.sourceRef && (
              <span className="inline-flex min-w-0 max-w-full items-start gap-1 text-[11px] leading-snug text-muted-foreground font-mono break-words">
                <BookMarked className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{concept.sourceRef}</span>
              </span>
            )}
            {concept.prereqs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-muted-foreground whitespace-nowrap">先修:</span>
                {concept.prereqs.map((pid) => {
                  const pRec = activeCourse.concepts[pid];
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => openConceptDrawer(pid, { fromDrawer: inDrawer })}
                      className="inline-flex items-center gap-0.5 rounded bg-surface-subtle px-1.5 py-0.5 text-[11px] text-primary hover:bg-primary-soft cursor-pointer"
                    >
                      <Link2 className="h-2.5 w-2.5 shrink-0" />
                      <span>{pRec ? pRec.concept.titleZh : pid}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <h3 className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[1.06rem] font-semibold tracking-tight text-foreground leading-snug">
            <span>{concept.titleEn}</span>
            <span className="text-sm font-normal text-muted-foreground">
              {concept.titleZh}
            </span>
          </h3>
          {concept.reason && !compact && (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              {concept.reason}
            </p>
          )}
        </div>

        {/* Action Controls */}
        <div
          className={cn(
            'no-print flex min-w-0 max-w-full shrink-0 flex-wrap items-center border-t border-border/60 pt-2',
            inDrawer ? 'gap-1' : 'gap-1.5 @[56rem]:border-t-0 @[56rem]:pt-0',
          )}
        >
          {concept.clozeItems.length > 0 && (
            <Button
              variant={isMasked ? 'soft' : 'ghost'}
              size="xs"
              className={cn('whitespace-nowrap', inDrawer && 'px-1.5 text-[11px]')}
              onClick={() => {
                if (isMasked) {
                  setLocalClozeOverride(false);
                  setLocalRevealSig((s) => s + 1);
                } else {
                  setLocalClozeOverride(true);
                  setLocalHideSig((s) => s + 1);
                }
              }}
              title="切换本卡主动回忆挖空"
            >
              {isMasked ? (
                <Eye className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <EyeOff className="h-3.5 w-3.5 shrink-0" />
              )}
              {isMasked ? '取消挖空' : '单卡挖空'}
            </Button>
          )}

          {/* Local Language Quick Toggle */}
          <div className="inline-flex shrink-0 items-center rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]">
            {(['en', 'zh', 'split'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setLocalLang(localLang === m ? null : m)}
                className={cn(
                  'rounded px-1.5 py-0.5 whitespace-nowrap transition-colors cursor-pointer',
                  effectiveLang === m
                    ? 'bg-surface text-foreground font-medium shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {m === 'en' ? 'EN' : m === 'zh' ? '中' : '对照'}
              </button>
            ))}
          </div>

          {/* 1–5 Numeric Mastery Scale (higher = better mastery; click active level again to reset) */}
          <div
            role="group"
            aria-label="熟练度评分（1至5分，越高掌握越好）"
            data-testid="mastery-scale"
            className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]"
          >
            {!inDrawer && (
              <span className="hidden @[36rem]:inline px-1 text-[10px] font-medium text-muted-foreground whitespace-nowrap">
                熟练度
              </span>
            )}
            {MASTERY_LEVELS.map((item) => {
              const active = status === item.status;
              return (
                <button
                  key={item.status}
                  type="button"
                  data-mastery-level={String(item.level)}
                  aria-pressed={active}
                  onClick={() => handleToggleMastery(item.status)}
                  title={
                    active
                      ? `${item.desc}，再次点击重置为未评估`
                      : `${item.desc}（点击标记，再次点击重置）`
                  }
                  className={cn(
                    'inline-flex h-6 min-w-[1.5rem] items-center justify-center rounded border px-1.5 font-mono text-[11px] tabular-nums transition-colors cursor-pointer',
                    active
                      ? item.activeButtonClass
                      : 'border-transparent text-muted-foreground hover:bg-surface hover:text-foreground',
                  )}
                >
                  {item.level}
                </button>
              );
            })}
          </div>

          <Button
            variant={noteOpen ? 'soft' : 'ghost'}
            size="icon"
            data-testid="concept-note-toggle"
            aria-expanded={noteOpen}
            className={cn(
              'relative h-7 w-7 shrink-0',
              noteOpen && 'ring-1 ring-primary/40',
              !noteOpen && hasNote && 'text-primary',
            )}
            onClick={() => setNoteOpen((v) => !v)}
            title={
              noteOpen
                ? '收起个人批注'
                : hasNote
                  ? '展开编辑个人批注'
                  : '添加个人批注'
            }
            aria-label={noteOpen ? '收起个人批注' : hasNote ? '编辑个人批注' : '添加个人批注'}
          >
            {hasNote ? (
              <MessageSquareText className="h-3.5 w-3.5" />
            ) : (
              <MessageSquarePlus className="h-3.5 w-3.5" />
            )}
            {hasNote && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary"
              />
            )}
          </Button>

          {/* Pure 5-Color Flag Control (Split-Button on wide cards, single icon trigger inside drawer) */}
          <div ref={flagWrapRef} className="relative inline-flex shrink-0 items-center">
            {inDrawer ? (
              <Button
                variant="ghost"
                size="icon"
                data-testid="concept-flag-toggle"
                aria-pressed={flagged}
                aria-expanded={flagPickerOpen}
                className={cn(
                  'h-7 w-7 shrink-0 border',
                  flagMeta
                    ? flagMeta.badgeClass
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
                onClick={() => {
                  setPickerOpen(false);
                  setFlagPickerOpen((v) => !v);
                }}
                title={
                  flagMeta
                    ? `当前${flagMeta.label}（点击切换颜色或清除，快捷键 f）`
                    : '选择旗标颜色（快捷键 f）'
                }
                aria-label={flagMeta ? `切换旗标颜色（当前${flagMeta.label}）` : '选择旗标颜色'}
              >
                <Flag className={cn('h-3.5 w-3.5', flagged && 'fill-current')} />
              </Button>
            ) : (
              <div
                className={cn(
                  'inline-flex h-7 items-center rounded-md border transition-colors',
                  flagMeta
                    ? flagMeta.badgeClass
                    : 'border-border bg-surface-subtle text-muted-foreground',
                )}
              >
                <button
                  type="button"
                  data-testid="concept-flag-toggle"
                  aria-pressed={flagged}
                  onClick={() => void toggleConceptFlag(concept.id)}
                  title={
                    flagMeta
                      ? `取消${flagMeta.label}（按 f 可换色）`
                      : `一键标记为${FLAG_META[lastUsedFlagColor].label}（按 f 可选 5 色）`
                  }
                  aria-label={
                    flagMeta
                      ? `取消${flagMeta.label}`
                      : `标记为${FLAG_META[lastUsedFlagColor].label}`
                  }
                  className={cn(
                    'inline-flex h-full items-center gap-1 rounded-l-md px-1.5 transition-colors cursor-pointer',
                    flagMeta
                      ? 'hover:opacity-85'
                      : 'hover:bg-surface hover:text-foreground',
                  )}
                >
                  <Flag className={cn('h-3.5 w-3.5 shrink-0', flagged && 'fill-current')} />
                </button>
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-3.5 w-px',
                    flagMeta ? 'bg-current opacity-25' : 'bg-border',
                  )}
                />
                <button
                  type="button"
                  data-testid="concept-flag-picker"
                  aria-expanded={flagPickerOpen}
                  aria-label="选择 5 色旗帜"
                  title="选择旗帜颜色（1–5 / 0，快捷键 f）"
                  onClick={() => {
                    setPickerOpen(false);
                    setFlagPickerOpen((v) => !v);
                  }}
                  className={cn(
                    'inline-flex h-full items-center justify-center rounded-r-md px-1 transition-colors cursor-pointer',
                    flagMeta
                      ? 'hover:opacity-85'
                      : 'hover:bg-surface hover:text-foreground',
                  )}
                >
                  <ChevronDown
                    className={cn(
                      'h-3 w-3 shrink-0 transition-transform duration-150',
                      flagPickerOpen && 'rotate-180',
                    )}
                  />
                </button>
              </div>
            )}

            <FlagPickerPopover
              open={flagPickerOpen}
              onOpenChange={setFlagPickerOpen}
              anchorRef={flagWrapRef}
              currentColor={flagColor}
              onSelect={(color) => void setConceptFlag(concept.id, color)}
            />
          </div>

          {/* Multi-Group Collection Split Control */}
          <div ref={collectionPopover.anchorRef} className="relative inline-flex shrink-0 items-center">
            <div
              className={cn(
                'inline-flex h-7 items-center rounded-md border transition-colors',
                collected
                  ? 'border-primary/35 bg-primary-soft/75 text-primary'
                  : 'border-border bg-surface-subtle text-muted-foreground',
              )}
            >
              <button
                type="button"
                data-testid="concept-bookmark-toggle"
                aria-pressed={collected}
                onClick={handleMainBookmarkClick}
                title={
                  inCustomCollectionsOnly
                    ? '已加入自定义收藏夹（点击管理分组）'
                    : inDefaultCollection
                      ? '移出「重点收藏」'
                      : '一键加入「重点收藏」'
                }
                aria-label={
                  inCustomCollectionsOnly
                    ? '管理收藏夹分组'
                    : inDefaultCollection
                      ? '移出重点收藏'
                      : '加入重点收藏'
                }
                className={cn(
                  'inline-flex h-full items-center gap-1 rounded-l-md px-1.5 transition-colors cursor-pointer',
                  collected
                    ? 'hover:bg-primary/15'
                    : 'hover:bg-surface hover:text-foreground',
                )}
              >
                <Bookmark className={cn('h-3.5 w-3.5 shrink-0', collected && 'fill-current')} />
                {conceptCollectionIds.length > 1 && (
                  <span className="font-mono text-[10px] font-semibold leading-none tabular-nums">
                    {conceptCollectionIds.length}
                  </span>
                )}
              </button>
              <span
                aria-hidden="true"
                className={cn(
                  'h-3.5 w-px',
                  collected ? 'bg-primary/25' : 'bg-border',
                )}
              />
              <button
                type="button"
                data-testid="concept-collection-picker"
                aria-expanded={pickerOpen}
                aria-label="选择收藏夹分组"
                title="选择或新建收藏夹分组"
                onClick={() => {
                  setFlagPickerOpen(false);
                  collectionPopover.reposition();
                  setPickerOpen((v) => !v);
                }}
                className={cn(
                  'inline-flex h-full items-center justify-center rounded-r-md px-1 transition-colors cursor-pointer',
                  collected
                    ? 'hover:bg-primary/15'
                    : 'hover:bg-surface hover:text-foreground',
                )}
              >
                <ChevronDown
                  className={cn(
                    'h-3 w-3 shrink-0 transition-transform duration-150',
                    pickerOpen && 'rotate-180',
                  )}
                />
              </button>
            </div>

            {pickerOpen &&
              typeof document !== 'undefined' &&
              createPortal(
                <div
                  ref={collectionPopover.popoverRef}
                  {...collectionPopover.popoverProps}
                  data-testid="concept-collection-popover"
                  className="no-print fixed z-[45] rounded-xl border border-border-strong bg-surface p-2.5 text-left text-foreground shadow-xl dark:shadow-[0_12px_32px_rgba(0,0,0,0.55)] dark:ring-1 dark:ring-white/10"
                >
                  <div className="mb-2 flex items-center justify-between gap-2 px-1">
                    <span className="text-[11px] font-semibold text-foreground">
                      加入收藏夹分组
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      已选 {conceptCollectionIds.length}/{collections.length}
                    </span>
                  </div>

                  <div
                    style={{ maxHeight: collectionPopover.position.listMaxHeight }}
                    className="space-y-1 overflow-y-auto sk-scroll-pane pr-0.5"
                  >
                    {collections.map((col) => {
                      const checked = conceptCollectionIds.includes(col.id);
                      const dotClass = COLLECTION_DOT_CLASS[col.accent ?? 'primary'];
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => void toggleConceptInCollection(concept.id, col.id)}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors cursor-pointer',
                            checked
                              ? 'bg-primary-soft/70 text-primary font-medium'
                              : 'text-foreground/90 hover:bg-surface-subtle',
                          )}
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-2">
                            <span
                              className={cn(
                                'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border',
                                checked
                                  ? 'border-primary bg-primary text-primary-foreground'
                                  : 'border-border-strong bg-background',
                              )}
                            >
                              {checked && <Check className="h-2.5 w-2.5" />}
                            </span>
                            <span
                              aria-hidden="true"
                              className={cn('h-2 w-2 shrink-0 rounded-full', dotClass)}
                            />
                            <span className="truncate">{col.name}</span>
                            {col.isDefault && (
                              <span className="shrink-0 rounded bg-surface-subtle px-1 py-0.2 text-[9.5px] font-normal text-muted-foreground">
                                默认
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                            {col.conceptIds.length}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <form
                    onSubmit={(e) => void handleQuickCreateCollection(e)}
                    className="mt-2 flex items-center gap-1.5 border-t border-border/80 pt-2"
                  >
                    <input
                      type="text"
                      value={newFolderName}
                      onChange={(e) => setNewFolderName(e.target.value)}
                      placeholder="+ 新建收藏夹..."
                      maxLength={32}
                      className="h-7 min-w-0 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                    />
                    <Button
                      type="submit"
                      size="xs"
                      variant="soft"
                      disabled={!newFolderName.trim() || creatingFolder}
                      className="h-7 shrink-0 px-2"
                      title="创建收藏夹并加入当前知识点"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </form>

                  {!inDrawer && (
                    <button
                      type="button"
                      onClick={() => {
                        setPickerOpen(false);
                        navigate({ view: 'collections' });
                      }}
                      className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-primary transition-colors cursor-pointer"
                    >
                      <FolderPlus className="h-3 w-3" />
                      打开我的收藏夹管理
                    </button>
                  )}
                </div>,
                document.body,
              )}
          </div>

          {/* Ask-AI Quick Trigger */}
          <Button
            variant="ghost"
            size="xs"
            data-testid="concept-ask-ai"
            className={cn(
              'h-7 shrink-0 text-primary hover:bg-primary-soft/75 hover:text-primary',
              inDrawer ? 'w-7 px-0' : 'px-1.5',
            )}
            onClick={() =>
              openAiTutor({ conceptId: concept.id, sourceLabel: concept.titleZh })
            }
            title="向 AI 助教提问本知识点"
            aria-label="向 AI 助教提问本知识点"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            {!inDrawer && <span className="hidden @[40rem]:inline text-[11px]">问 AI</span>}
          </Button>
        </div>
      </div>

      {/* Top-Anchored Inline Personal Note Editor / Compact Summary */}
      {noteOpen && (
        <div
          data-testid="concept-note-editor"
          className="no-print mt-3 rounded-lg border border-primary/25 bg-primary-soft/20 p-3 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={noteInputId}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-primary"
            >
              <MessageSquareText className="h-3.5 w-3.5 shrink-0" />
              个人学习批注（自动本地保存）
            </label>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="font-mono text-muted-foreground tabular-nums">
                {note.length} 字
              </span>
              {note.length > 0 && (
                <button
                  type="button"
                  onClick={() => void setConceptNote(concept.id, '')}
                  className="rounded px-1.5 py-0.5 text-muted-foreground hover:bg-sem-core-soft hover:text-sem-core transition-colors cursor-pointer"
                >
                  清空
                </button>
              )}
              <button
                type="button"
                onClick={() => setNoteOpen(false)}
                className="rounded border border-border bg-surface px-2 py-0.5 font-medium text-foreground hover:border-primary/40 hover:text-primary transition-colors cursor-pointer"
              >
                收起
              </button>
            </div>
          </div>
          <textarea
            ref={textareaRef}
            id={noteInputId}
            value={note}
            onChange={(e) => void setConceptNote(concept.id, e.target.value)}
            rows={3}
            placeholder="记录自己的口诀、疑问、作业踩坑或老师课堂补充..."
            className="w-full resize-y rounded-md border border-border bg-surface px-3 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        </div>
      )}

      {!noteOpen && hasNote && (
        <button
          type="button"
          data-testid="concept-note-preview"
          onClick={() => setNoteOpen(true)}
          title="点击展开编辑个人批注"
          className="mt-3 flex w-full items-start justify-between gap-2.5 rounded-lg border border-primary/20 bg-primary-soft/15 px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-primary-soft/25 cursor-pointer"
        >
          <span className="flex min-w-0 flex-1 items-start gap-2">
            <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <span className="min-w-0 flex-1 whitespace-pre-wrap text-xs leading-relaxed text-foreground/90 line-clamp-2">
              {note.trim()}
            </span>
          </span>
          <span className="no-print shrink-0 text-[11px] font-medium text-primary">
            编辑
          </span>
        </button>
      )}

      {/* Bilingual Body */}
      <div className="mt-3.5">
        <BilingualContent
          enHtml={concept.enHtml}
          zhHtml={concept.zhHtml}
          splitRows={concept.splitRows}
          effectiveLang={effectiveLang}
          masked={isMasked}
          revealSignal={revealAllSignal + localRevealSig}
          hideSignal={hideAllSignal + localHideSig}
          showColumnHeaders
        />
      </div>

      {/* Footer Quick Links */}
      {contextRec && contextRec.relatedQuestionIds.length > 0 && !inDrawer && (
        <div className="mt-3.5 border-t border-border/70 pt-3">
          <div className="no-print flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>关联练习题：</span>
            {contextRec.relatedQuestionIds.map((ref) => {
              const [examId, qId] = ref.split(':');
              return (
                <button
                  key={ref}
                  type="button"
                  onClick={() => navigate({ view: 'exam', examId, questionId: qId })}
                  className="rounded-md border border-border bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-primary hover:bg-primary-soft cursor-pointer"
                >
                  {qId.toUpperCase()}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
}
