import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Edit3,
  Globe,
  PauseCircle,
  Pin,
  PinOff,
  PlayCircle,
  Plus,
  Search,
  Snowflake,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CompiledCourse, MasteryStatus } from '@schema/index';
import {
  AI_MEMORY_KIND_LABELS,
  isMemoryCooled,
  type AiMemoryDraft,
} from '@/engine/ai-memory';
import type { CreateMemoryInput } from '@/engine/ai-store';
import {
  GLOBAL_MEMORY_COURSE_ID,
  type AiMemoryKind,
  type AiMemoryRecord,
  type ConceptWeaknessSource,
} from '@/engine/db';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogDescription,
  DialogTitle,
  SheetContent,
} from '@/components/ui/dialog';
import { FilterCheckbox, FormFieldHeader } from '@/components/ui/filter-checkbox';
import { ListPaginationBar } from '@/components/ui/list-pagination-bar';
import { useListView } from '@/hooks/useListView';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const MEMORY_KINDS: readonly AiMemoryKind[] = [
  'preference',
  'misconception',
  'mnemonic',
  'exam_focus',
];

const SHORT_KIND_LABELS: Record<AiMemoryKind, string> = {
  preference: '偏好',
  misconception: '易错',
  mnemonic: '口诀',
  exam_focus: '考点',
};

const SHORT_KIND_LABELS_EN: Record<AiMemoryKind, string> = {
  preference: 'Preference',
  misconception: 'Misconception',
  mnemonic: 'Mnemonic',
  exam_focus: 'Exam Focus',
};

const FULL_KIND_LABELS_EN: Record<AiMemoryKind, string> = {
  preference: 'Learning Preference',
  misconception: 'Common Misconception',
  mnemonic: 'Memory Mnemonic',
  exam_focus: 'Exam Focus',
};

const KIND_BADGE_VARIANT: Record<AiMemoryKind, 'primary' | 'core' | 'ok' | 'warn'> = {
  preference: 'primary',
  misconception: 'core',
  mnemonic: 'ok',
  exam_focus: 'warn',
};

const MAX_TITLE_LEN = 48;
const MAX_CONTENT_LEN = 280;
const MAX_PINNED_INJECTED = 4;

interface EditableDraftItem extends AiMemoryDraft {
  draftKey: string;
  selected: boolean;
  syncWeakness: boolean;
  boostFsrs: boolean;
}

interface MemoryFormState {
  editingId: string | null;
  kind: AiMemoryKind;
  isGlobal: boolean;
  title: string;
  content: string;
  conceptIds: string[];
  tagsInput: string;
  pinned: boolean;
  syncWeakness: boolean;
  boostFsrs: boolean;
}

function createEmptyForm(): MemoryFormState {
  return {
    editingId: null,
    kind: 'exam_focus',
    isGlobal: false,
    title: '',
    content: '',
    conceptIds: [],
    tagsInput: '',
    pinned: false,
    syncWeakness: true,
    boostFsrs: true,
  };
}

export interface AiMemoryDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  course: CompiledCourse;
  memories: readonly AiMemoryRecord[];
  getConceptStatus: (conceptId: string) => MasteryStatus;
  unresolvedWrongConceptIds?: ReadonlySet<string>;
  onSaveMemory: (input: CreateMemoryInput) => Promise<AiMemoryRecord>;
  onToggleEnabled: (memoryId: string) => Promise<void>;
  onTogglePinned: (memoryId: string) => Promise<void>;
  onDeleteMemory: (memoryId: string) => Promise<void>;
  onMarkConceptWeakness?: (
    conceptId: string,
    options: {
      source: ConceptWeaknessSource;
      reason: string;
      boostFsrs?: boolean;
      boostLevel?: 1 | 2 | 3;
      lowerMasteryTo2?: boolean;
    },
  ) => Promise<void>;
  pendingDrafts?: AiMemoryDraft[];
  onClearPendingDrafts?: () => void;
  onShowToast?: (msg: string) => void;
}

export function AiMemoryDrawer({
  open,
  onOpenChange,
  course,
  memories,
  getConceptStatus,
  unresolvedWrongConceptIds,
  onSaveMemory,
  onToggleEnabled,
  onTogglePinned,
  onDeleteMemory,
  onMarkConceptWeakness,
  pendingDrafts,
  onClearPendingDrafts,
  onShowToast,
}: AiMemoryDrawerProps) {
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';
  const courseId = course.meta.id;
  const [kindFilter, setKindFilter] = useState<'all' | AiMemoryKind>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<MemoryFormState>(() => createEmptyForm());
  const [conceptSearch, setConceptSearch] = useState('');
  const [savingForm, setSavingForm] = useState(false);

  const getKindLabel = (kind: AiMemoryKind) =>
    isEn ? FULL_KIND_LABELS_EN[kind] : AI_MEMORY_KIND_LABELS[kind];
  const getShortKindLabel = (kind: AiMemoryKind) =>
    isEn ? SHORT_KIND_LABELS_EN[kind] : SHORT_KIND_LABELS[kind];
  const getConceptTitle = (cid: string) => {
    const rec = course.concepts[cid];
    if (!rec) return cid;
    return pickText({ en: rec.concept.titleEn, zh: rec.concept.titleZh }, cid);
  };

  // Distill Review Mode state
  const [editableDrafts, setEditableDrafts] = useState<EditableDraftItem[]>([]);
  const [savingDrafts, setSavingDrafts] = useState(false);

  useEffect(() => {
    if (pendingDrafts && pendingDrafts.length > 0) {
      setEditableDrafts(
        pendingDrafts.map((d, idx) => ({
          ...d,
          title: d.title.slice(0, MAX_TITLE_LEN),
          content: d.content.slice(0, MAX_CONTENT_LEN),
          courseId:
            d.kind === 'preference' && d.courseId === GLOBAL_MEMORY_COURSE_ID
              ? GLOBAL_MEMORY_COURSE_ID
              : courseId,
          draftKey: `draft-${idx}-${Date.now()}`,
          selected: true,
          syncWeakness: true,
          boostFsrs: true,
        })),
      );
      setFormOpen(false);
    } else {
      setEditableDrafts([]);
    }
  }, [pendingDrafts, courseId]);

  useEffect(() => {
    if (!open) {
      setFormOpen(false);
      setConceptSearch('');
    }
  }, [open]);

  const allCourseConcepts = useMemo(
    () =>
      Object.values(course.concepts)
        .map((rec) => rec.concept)
        .sort((a, b) => a.titleZh.localeCompare(b.titleZh, 'zh-CN')),
    [course.concepts],
  );

  const filteredConceptOptions = useMemo(() => {
    const q = conceptSearch.trim().toLowerCase();
    if (!q) return allCourseConcepts;
    return allCourseConcepts.filter(
      (c) =>
        c.titleZh.toLowerCase().includes(q) ||
        c.titleEn.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q),
    );
  }, [allCourseConcepts, conceptSearch]);

  const countsByKind = useMemo(() => {
    const counts: Record<'all' | AiMemoryKind, number> = {
      all: memories.length,
      preference: 0,
      misconception: 0,
      mnemonic: 0,
      exam_focus: 0,
    };
    for (const m of memories) {
      if (m.kind in counts) {
        counts[m.kind]++;
      }
    }
    return counts;
  }, [memories]);

  const activePinnedCount = useMemo(
    () => memories.filter((m) => m.enabled && m.pinned).length,
    [memories],
  );

  const filteredMemories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return memories.filter((m) => {
      if (kindFilter !== 'all' && m.kind !== kindFilter) return false;
      if (!q) return true;
      const conceptNames = m.conceptIds
        .map((cid) => {
          const rec = course.concepts[cid];
          return rec ? `${rec.concept.titleZh} ${rec.concept.titleEn}` : cid;
        })
        .join(' ');
      const haystack = `${m.title} ${m.content} ${m.tags.join(' ')} ${conceptNames}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [memories, kindFilter, searchQuery, course.concepts]);

  const memoryListView = useListView({
    items: filteredMemories,
    initialPageSize: 10,
  });

  const openCreateForm = () => {
    setForm(createEmptyForm());
    setConceptSearch('');
    setFormOpen(true);
  };

  const openEditForm = (m: AiMemoryRecord) => {
    setForm({
      editingId: m.id,
      kind: m.kind,
      isGlobal: m.kind === 'preference' && m.courseId === GLOBAL_MEMORY_COURSE_ID,
      title: m.title.slice(0, MAX_TITLE_LEN),
      content: m.content.slice(0, MAX_CONTENT_LEN),
      conceptIds: [...m.conceptIds],
      tagsInput: m.tags.join(', '),
      pinned: m.pinned,
      syncWeakness: true,
      boostFsrs: true,
    });
    setConceptSearch('');
    setFormOpen(true);
  };

  const handleFormKindChange = (nextKind: AiMemoryKind) => {
    setForm((prev) => ({
      ...prev,
      kind: nextKind,
      // Strict invariant: only `preference` can be global
      isGlobal: nextKind === 'preference' ? prev.isGlobal : false,
    }));
  };

  const toggleFormConcept = (cid: string) => {
    setForm((prev) => {
      const exists = prev.conceptIds.includes(cid);
      return {
        ...prev,
        conceptIds: exists
          ? prev.conceptIds.filter((id) => id !== cid)
          : [...prev.conceptIds, cid],
      };
    });
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = form.title.trim().slice(0, MAX_TITLE_LEN);
    const content = form.content.trim().slice(0, MAX_CONTENT_LEN);
    if (!title || !content) return;

    const tags = Array.from(
      new Set(
        form.tagsInput
          .split(/[,，\s]+/)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t) => t.slice(0, 24)),
      ),
    ).slice(0, 6);

    setSavingForm(true);
    try {
      await onSaveMemory({
        id: form.editingId ?? undefined,
        courseId:
          form.kind === 'preference' && form.isGlobal
            ? GLOBAL_MEMORY_COURSE_ID
            : courseId,
        kind: form.kind,
        title,
        content,
        conceptIds: form.conceptIds,
        tags,
        pinned: form.pinned,
      });
      if (
        form.kind === 'misconception' &&
        form.conceptIds.length > 0 &&
        form.syncWeakness &&
        onMarkConceptWeakness
      ) {
        await Promise.all(
          form.conceptIds.map((cid) =>
            onMarkConceptWeakness(cid, {
              source: 'ai_misconception',
              reason: title,
              boostFsrs: form.boostFsrs,
              boostLevel: 2,
              lowerMasteryTo2: false,
            }),
          ),
        );
      }
      setFormOpen(false);
      setForm(createEmptyForm());
      onShowToast?.(
        form.kind === 'misconception' && form.conceptIds.length > 0 && form.syncWeakness
          ? form.editingId
            ? isEn
              ? 'Updated memory and synced to Weaknesses'
              : '已更新记忆并同步薄弱知识点本'
            : isEn
              ? 'Saved memory and synced to Weaknesses'
              : '已保存记忆并同步加入薄弱知识点本'
          : form.editingId
            ? isEn
              ? 'Updated personal memory'
              : '已更新个人记忆'
            : isEn
              ? 'Saved to Memory Bank'
              : '已保存到个人记忆库',
      );
    } finally {
      setSavingForm(false);
    }
  };

  const updateDraftItem = (
    draftKey: string,
    updater: (prev: EditableDraftItem) => EditableDraftItem,
  ) => {
    setEditableDrafts((prev) =>
      prev.map((d) => (d.draftKey === draftKey ? updater(d) : d)),
    );
  };

  const selectedDrafts = editableDrafts.filter(
    (d) => d.selected && d.title.trim().length > 0 && d.content.trim().length > 0,
  );

  const handleConfirmDrafts = async () => {
    if (selectedDrafts.length === 0) return;
    setSavingDrafts(true);
    try {
      for (const draft of selectedDrafts) {
        const resolvedCourseId =
          draft.kind === 'preference' && draft.courseId === GLOBAL_MEMORY_COURSE_ID
            ? GLOBAL_MEMORY_COURSE_ID
            : courseId;
        await onSaveMemory({
          id: draft.replacesMemoryId,
          courseId: resolvedCourseId,
          kind: draft.kind,
          title: draft.title.trim().slice(0, MAX_TITLE_LEN),
          content: draft.content.trim().slice(0, MAX_CONTENT_LEN),
          conceptIds: draft.conceptIds,
          tags: draft.tags,
          sourceThreadId: draft.sourceThreadId,
          origin: draft.origin ?? 'auto_distilled',
          sourceQuote: draft.sourceQuote,
          preferenceSlot: draft.preferenceSlot,
          pinned: draft.pinned,
          enabled: true,
        });
        if (
          draft.kind === 'misconception' &&
          draft.conceptIds.length > 0 &&
          draft.syncWeakness &&
          onMarkConceptWeakness
        ) {
          const cleanTitle = draft.title.trim().slice(0, MAX_TITLE_LEN);
          await Promise.all(
            draft.conceptIds.map((cid) =>
              onMarkConceptWeakness(cid, {
                source: 'ai_misconception',
                reason: cleanTitle,
                boostFsrs: draft.boostFsrs,
                boostLevel: 2,
                lowerMasteryTo2: false,
              }),
            ),
          );
        }
      }
      const savedCount = selectedDrafts.length;
      setEditableDrafts([]);
      onClearPendingDrafts?.();
      onShowToast?.(
        isEn
          ? `Saved ${savedCount} learning ${savedCount === 1 ? 'memory' : 'memories'}`
          : `已确认保存 ${savedCount} 条学习记忆`,
      );
    } finally {
      setSavingDrafts(false);
    }
  };

  const handleDismissDrafts = () => {
    setEditableDrafts([]);
    onClearPendingDrafts?.();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        data-testid="ai-memory-drawer"
        className="w-[min(95vw,32rem)] p-0"
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-2 border-b border-border bg-surface px-4 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Bookmark className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              {isEn
                ? 'Personal Memory Bank · Course + Global Preferences'
                : '轻量个人记忆库 · 本课 + 全局偏好'}
            </div>
            <DialogTitle className="mt-0.5 text-sm">
              {isEn
                ? `AI Tutor Memories (${memories.length})`
                : `AI 助教学习记忆（${memories.length}）`}
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-[11.5px] leading-snug">
              {isEn
                ? 'Pinned memories stay in the system prompt; other memories are retrieved dynamically by concept and misconceptions auto-cool once mastered.'
                : '常驻置顶记忆稳定注入系统提示词；普通记忆按当前知识点与问题动态检索注入，易错记忆掌握后自动静默冷却。'}
            </DialogDescription>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={isEn ? 'Close Memory Bank' : '关闭个人记忆库'}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Filter & Search Bar */}
        <div className="shrink-0 space-y-2 border-b border-border bg-surface-subtle/45 px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div
              className="flex flex-wrap items-center gap-1"
              role="tablist"
              aria-label={isEn ? 'Filter memories by type' : '按记忆类型筛选'}
            >
              <button
                type="button"
                role="tab"
                aria-selected={kindFilter === 'all'}
                data-testid="ai-memory-filter-all"
                onClick={() => setKindFilter('all')}
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[11px] transition-colors cursor-pointer whitespace-nowrap',
                  kindFilter === 'all'
                    ? 'border-border-strong bg-surface font-semibold text-foreground shadow-xs'
                    : 'border-border bg-surface/60 font-medium text-muted-foreground hover:text-foreground',
                )}
              >
                {t('common.all')} ({countsByKind.all})
              </button>
              {MEMORY_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={kindFilter === k}
                  data-testid={`ai-memory-filter-${k}`}
                  onClick={() => setKindFilter(k)}
                  className={cn(
                    'rounded-full border px-2 py-0.5 text-[11px] transition-colors cursor-pointer whitespace-nowrap',
                    kindFilter === k
                      ? 'border-border-strong bg-surface font-semibold text-foreground shadow-xs'
                      : 'border-border bg-surface/60 font-medium text-muted-foreground hover:text-foreground',
                  )}
                >
                  {getShortKindLabel(k)} ({countsByKind[k]})
                </button>
              ))}
            </div>

            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="ai-memory-add-btn"
              onClick={() => (formOpen && !form.editingId ? setFormOpen(false) : openCreateForm())}
              className="h-6 px-2 text-[11px]"
            >
              <Plus className="h-3 w-3" strokeWidth={1.75} />
              {isEn ? 'Add Memory' : '新增记忆'}
            </Button>
          </div>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              strokeWidth={1.75}
            />
            <input
              type="text"
              data-testid="ai-memory-search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isEn
                  ? 'Search memory titles, content, tags, or concepts...'
                  : '搜索记忆标题、内容、标签或关联知识点…'
              }
              className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={isEn ? 'Clear search' : '清空搜索'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            )}
          </div>

          {activePinnedCount >= MAX_PINNED_INJECTED && (
            <div
              data-testid="ai-memory-pin-limit-warning"
              className={cn(
                'flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px]',
                activePinnedCount > MAX_PINNED_INJECTED
                  ? 'border-sem-warn/40 bg-sem-warn-soft/55 text-sem-warn'
                  : 'border-border bg-surface text-muted-foreground',
              )}
            >
              <Pin className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              <span>
                {activePinnedCount > MAX_PINNED_INJECTED
                  ? isEn
                    ? `${activePinnedCount} enabled memories are pinned. Only the first ${MAX_PINNED_INJECTED} are always injected; consider unpinning lower-priority items.`
                    : `当前已置顶 ${activePinnedCount} 条启用记忆，系统提示词每轮最多常驻注入前 ${MAX_PINNED_INJECTED} 条，建议精简置顶项。`
                  : isEn
                    ? `${activePinnedCount}/${MAX_PINNED_INJECTED} pinned slots used (additional memories still trigger dynamically).`
                    : `已置顶 ${activePinnedCount}/${MAX_PINNED_INJECTED} 条常驻记忆（已达常驻注入上限，更多记忆仍可动态触发）。`}
              </span>
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto sk-scroll-pane px-4 py-3 space-y-3">
          {/* Distill Review Mode Panel */}
          {editableDrafts.length > 0 && (
            <section
              data-testid="ai-memory-distill-review"
              className="rounded-xl border border-border-strong bg-surface-subtle/40 p-3 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    {isEn
                      ? 'Distilled Memory Candidates (Review Before Saving)'
                      : '对话提炼候选记忆（待你确认后入库）'}
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {isEn
                      ? 'Select and edit titles, contents, or categories; unchecked candidates will not be saved.'
                      : '请勾选并按需修改标题、内容或类型；取消勾选的条目不会被保存。'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDismissDrafts}
                  aria-label={isEn ? 'Dismiss distilled preview' : '关闭提炼预览'}
                  className="rounded p-1 text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>

              <div className="space-y-2">
                {editableDrafts.map((draft, idx) => {
                  const isGlobalDraft =
                    draft.kind === 'preference' &&
                    draft.courseId === GLOBAL_MEMORY_COURSE_ID;
                  return (
                    <div
                      key={draft.draftKey}
                      data-testid={`ai-memory-draft-card-${idx}`}
                      className={cn(
                        'rounded-lg border bg-surface p-2.5 space-y-2 transition-opacity',
                        draft.selected
                          ? 'border-primary/40'
                          : 'border-border opacity-60',
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <label className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.selected}
                            onChange={(e) =>
                              updateDraftItem(draft.draftKey, (prev) => ({
                                ...prev,
                                selected: e.target.checked,
                              }))
                            }
                            className="h-3.5 w-3.5 accent-primary cursor-pointer"
                          />
                          <span>{isEn ? 'Save item' : '保存此条'}</span>
                        </label>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label={isEn ? 'Candidate memory type' : '候选记忆类型'}
                            value={draft.kind}
                            onChange={(e) => {
                              const nextKind = e.target.value as AiMemoryKind;
                              updateDraftItem(draft.draftKey, (prev) => ({
                                ...prev,
                                kind: nextKind,
                                courseId:
                                  nextKind === 'preference' ? prev.courseId : courseId,
                              }));
                            }}
                            className="h-6 rounded border border-border bg-surface-subtle px-1.5 text-[11px] text-foreground focus:border-primary focus:outline-none"
                          >
                            {MEMORY_KINDS.map((k) => (
                              <option key={k} value={k}>
                                {getKindLabel(k)}
                              </option>
                            ))}
                          </select>

                          {draft.kind === 'preference' && (
                            <label className="inline-flex items-center gap-1 text-[11px] text-muted-foreground cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isGlobalDraft}
                                onChange={(e) =>
                                  updateDraftItem(draft.draftKey, (prev) => ({
                                    ...prev,
                                    courseId: e.target.checked
                                      ? GLOBAL_MEMORY_COURSE_ID
                                      : courseId,
                                  }))
                                }
                                className="h-3 w-3 accent-primary cursor-pointer"
                              />
                              {isEn ? 'Global' : '跨课全局'}
                            </label>
                          )}

                          <label className="inline-flex items-center gap-1 text-[11px] text-muted-foreground cursor-pointer">
                            <input
                              type="checkbox"
                              checked={draft.pinned}
                              onChange={(e) =>
                                updateDraftItem(draft.draftKey, (prev) => ({
                                  ...prev,
                                  pinned: e.target.checked,
                                }))
                              }
                              className="h-3 w-3 accent-primary cursor-pointer"
                            />
                            {isEn ? 'Pin' : '置顶'}
                          </label>
                        </div>
                      </div>

                      <input
                        type="text"
                        maxLength={MAX_TITLE_LEN}
                        value={draft.title}
                        onChange={(e) =>
                          updateDraftItem(draft.draftKey, (prev) => ({
                            ...prev,
                            title: e.target.value.slice(0, MAX_TITLE_LEN),
                          }))
                        }
                        placeholder={isEn ? 'Memory title (<= 48 chars)' : '记忆标题（≤ 48 字）'}
                        className="h-7 w-full rounded border border-border bg-surface-subtle/40 px-2 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
                      />

                      <textarea
                        rows={2}
                        maxLength={MAX_CONTENT_LEN}
                        value={draft.content}
                        onChange={(e) =>
                          updateDraftItem(draft.draftKey, (prev) => ({
                            ...prev,
                            content: e.target.value.slice(0, MAX_CONTENT_LEN),
                          }))
                        }
                        placeholder={isEn ? 'Memory content (<= 280 chars)' : '记忆内容（≤ 280 字）'}
                        className="w-full resize-y rounded border border-border bg-surface-subtle/40 px-2 py-1 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
                      />

                      {draft.conceptIds.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          {draft.conceptIds.map((cid) => (
                            <span
                              key={cid}
                              className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2 py-0.5 text-[10.5px] text-muted-foreground"
                            >
                              <span className="truncate max-w-[11rem]">
                                {getConceptTitle(cid)}
                              </span>
                              <button
                                type="button"
                                aria-label={
                                  isEn ? `Remove linked concept ${cid}` : `移除关联知识点 ${cid}`
                                }
                                onClick={() =>
                                  updateDraftItem(draft.draftKey, (prev) => ({
                                    ...prev,
                                    conceptIds: prev.conceptIds.filter((id) => id !== cid),
                                  }))
                                }
                                className="hover:text-sem-core cursor-pointer"
                              >
                                <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      {draft.kind === 'misconception' && draft.conceptIds.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface-subtle/50 px-2 py-1.5">
                          <FilterCheckbox
                            size="xs"
                            tone="primary"
                            data-testid={`ai-draft-sync-weakness-${idx}`}
                            checked={draft.syncWeakness}
                            onChange={(checked) =>
                              updateDraftItem(draft.draftKey, (prev) => ({
                                ...prev,
                                syncWeakness: checked,
                                boostFsrs: checked ? prev.boostFsrs : false,
                              }))
                            }
                            label={isEn ? 'Sync to Weaknesses' : '同步加入薄弱知识点本'}
                          />
                          <FilterCheckbox
                            size="xs"
                            tone="primary"
                            data-testid={`ai-draft-boost-fsrs-${idx}`}
                            checked={draft.boostFsrs}
                            disabled={!draft.syncWeakness}
                            onChange={(checked) =>
                              updateDraftItem(draft.draftKey, (prev) => ({
                                ...prev,
                                boostFsrs: checked,
                              }))
                            }
                            label={isEn ? 'Boost review priority' : '提升关联复习权重'}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={handleDismissDrafts}
                >
                  {isEn ? 'Discard All' : '放弃全部'}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={formOpen ? 'outline' : 'default'}
                  data-testid="ai-memory-confirm-drafts-btn"
                  disabled={selectedDrafts.length === 0 || savingDrafts}
                  onClick={() => void handleConfirmDrafts()}
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn
                    ? `Save Selected (${selectedDrafts.length})`
                    : `确认保存选中 (${selectedDrafts.length})`}
                </Button>
              </div>
            </section>
          )}

          {/* Inline Create / Edit Form */}
          {formOpen && (
            <form
              data-testid="ai-memory-inline-form"
              onSubmit={(e) => void handleSubmitForm(e)}
              className="rounded-xl border border-border-strong bg-surface-subtle/45 p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  {form.editingId
                    ? isEn
                      ? 'Edit Learning Memory'
                      : '编辑学习记忆'
                    : isEn
                      ? 'Add Learning Memory'
                      : '新增学习记忆'}
                </span>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  aria-label={isEn ? 'Collapse form' : '收起表单'}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>

              {/* Kind & Scope */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-start">
                <div className="space-y-1">
                  <FormFieldHeader
                    label={isEn ? 'Memory Type' : '记忆类型'}
                    htmlFor="ai-mem-kind"
                  />
                  <select
                    id="ai-mem-kind"
                    data-testid="ai-memory-form-kind"
                    value={form.kind}
                    onChange={(e) => handleFormKindChange(e.target.value as AiMemoryKind)}
                    className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                  >
                    {MEMORY_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {getKindLabel(k)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <FormFieldHeader label={isEn ? 'Scope' : '生效范围'} />
                  <div
                    role="radiogroup"
                    aria-label={isEn ? 'Memory scope' : '记忆生效范围'}
                    className="inline-flex h-9 w-full rounded-md border border-border bg-surface-subtle p-0.5 text-xs"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={!form.isGlobal}
                      data-testid="ai-memory-scope-course"
                      onClick={() => setForm((prev) => ({ ...prev, isGlobal: false }))}
                      className={cn(
                        'flex-1 rounded px-2 transition-colors cursor-pointer',
                        !form.isGlobal
                          ? 'bg-surface font-semibold text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {isEn ? 'This Course' : '仅本课'}
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={form.isGlobal}
                      disabled={form.kind !== 'preference'}
                      data-testid="ai-memory-scope-global"
                      title={
                        form.kind === 'preference'
                          ? isEn
                            ? 'Share this learning preference across all courses'
                            : '跨所有课程共享该学习偏好'
                          : isEn
                            ? 'Only Learning Preferences can be global; course misconceptions, mnemonics, and exam focus stay course-scoped.'
                            : '仅「学习偏好」支持跨课全局，学科易错/口诀/考点严格隔离在本课内'
                      }
                      onClick={() => {
                        if (form.kind === 'preference') {
                          setForm((prev) => ({ ...prev, isGlobal: true }));
                        }
                      }}
                      className={cn(
                        'flex-1 rounded px-2 transition-colors',
                        form.kind !== 'preference'
                          ? 'cursor-not-allowed opacity-45 text-muted-foreground'
                          : form.isGlobal
                            ? 'bg-surface font-semibold text-foreground shadow-xs cursor-pointer'
                            : 'text-muted-foreground hover:text-foreground cursor-pointer',
                      )}
                    >
                      {isEn ? 'All Courses' : '跨课全局'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Title */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label htmlFor="ai-mem-title" className="font-medium text-muted-foreground">
                    {isEn ? 'Short Title' : '简短标题'}
                  </label>
                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                    {form.title.length}/{MAX_TITLE_LEN}
                  </span>
                </div>
                <input
                  id="ai-mem-title"
                  data-testid="ai-memory-form-title"
                  type="text"
                  required
                  maxLength={MAX_TITLE_LEN}
                  value={form.title}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      title: e.target.value.slice(0, MAX_TITLE_LEN),
                    }))
                  }
                  placeholder={
                    isEn
                      ? 'e.g. Often confuse 3NF vs. BCNF superkey condition'
                      : '例如：容易把 3NF 和 BCNF 的左侧超键条件搞混'
                  }
                  className="h-8 w-full rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              {/* Content */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label htmlFor="ai-mem-content" className="font-medium text-muted-foreground">
                    {isEn ? 'Memory Content' : '记忆内容'}
                  </label>
                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                    {form.content.length}/{MAX_CONTENT_LEN}
                  </span>
                </div>
                <textarea
                  id="ai-mem-content"
                  data-testid="ai-memory-form-content"
                  required
                  rows={3}
                  maxLength={MAX_CONTENT_LEN}
                  value={form.content}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      content: e.target.value.slice(0, MAX_CONTENT_LEN),
                    }))
                  }
                  placeholder={
                    isEn
                      ? 'Write 1-2 actionable hints, counterexamples, mnemonics, or explanation preferences...'
                      : '写下 1–2 句可执行提示、易错反例、口诀或稳定讲解偏好...'
                  }
                  className="w-full resize-y rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              {/* Linked ConceptIds Picker */}
              {!form.isGlobal && allCourseConcepts.length > 0 && (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-muted-foreground">
                    {isEn
                      ? 'Linked Concepts (for targeted retrieval & auto-cooling)'
                      : '关联本课知识点（用于精准检索与易错自动冷却）'}
                  </label>
                  {form.conceptIds.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {form.conceptIds.map((cid) => (
                        <span
                          key={cid}
                          className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-soft/60 px-2 py-0.5 text-[10.5px] text-primary"
                        >
                          <span className="truncate max-w-[11rem]">
                            {getConceptTitle(cid)}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleFormConcept(cid)}
                            aria-label={isEn ? `Unlink ${cid}` : `取消关联 ${cid}`}
                            className="hover:text-sem-core cursor-pointer"
                          >
                            <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <input
                    type="text"
                    value={conceptSearch}
                    onChange={(e) => setConceptSearch(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Filter concepts by English/Chinese title or ID...'
                        : '筛选知识点（输入中英文名或 ID）...'
                    }
                    className="h-7 w-full rounded-md border border-border bg-surface px-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                  />
                  <div className="max-h-28 overflow-y-auto sk-scroll-pane rounded-md border border-border bg-surface p-1 space-y-0.5">
                    {filteredConceptOptions.map((c) => {
                      const checked = form.conceptIds.includes(c.id);
                      return (
                        <label
                          key={c.id}
                          className={cn(
                            'flex items-center gap-2 rounded px-2 py-1 text-[11px] cursor-pointer transition-colors',
                            checked
                              ? 'bg-primary-soft/60 text-primary font-medium'
                              : 'text-foreground hover:bg-surface-subtle',
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleFormConcept(c.id)}
                            className="h-3 w-3 shrink-0 accent-primary cursor-pointer"
                          />
                          <span className="truncate flex-1">
                            {isEn ? c.titleEn || c.titleZh : c.titleZh}
                          </span>
                          <span className="truncate max-w-[8rem] font-mono text-[10px] text-muted-foreground">
                            {isEn ? c.titleZh : c.titleEn}
                          </span>
                        </label>
                      );
                    })}
                    {filteredConceptOptions.length === 0 && (
                      <div className="px-2 py-1.5 text-center text-[11px] text-muted-foreground">
                        {isEn ? 'No matching concepts' : '无匹配知识点'}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Optional Tags */}
              <div className="space-y-1">
                <label htmlFor="ai-mem-tags" className="block text-[11px] font-medium text-muted-foreground">
                  {isEn ? 'Tags (optional, comma or space separated)' : '标签（可选，逗号或空格分隔）'}
                </label>
                <input
                  id="ai-mem-tags"
                  data-testid="ai-memory-form-tags"
                  type="text"
                  value={form.tagsInput}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, tagsInput: e.target.value }))
                  }
                  placeholder={isEn ? 'e.g. normal-form, exam, pitfall' : '例如：范式, 必考, 易混'}
                  className="h-7 w-full rounded-md border border-border bg-surface px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              </div>

              {/* Optional Misconception -> Weakness & FSRS Sync Controls */}
              {form.kind === 'misconception' && form.conceptIds.length > 0 && (
                <div
                  data-testid="ai-memory-weakness-sync-box"
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-2.5 py-2"
                >
                  <FilterCheckbox
                    size="xs"
                    tone="primary"
                    data-testid="ai-memory-sync-weakness"
                    checked={form.syncWeakness}
                    onChange={(checked) =>
                      setForm((prev) => ({
                        ...prev,
                        syncWeakness: checked,
                        boostFsrs: checked ? prev.boostFsrs : false,
                      }))
                    }
                    label={isEn ? 'Sync to Weaknesses' : '同步加入薄弱知识点本'}
                  />
                  <FilterCheckbox
                    size="xs"
                    tone="primary"
                    data-testid="ai-memory-boost-fsrs"
                    checked={form.boostFsrs}
                    disabled={!form.syncWeakness}
                    onChange={(checked) =>
                      setForm((prev) => ({
                        ...prev,
                        boostFsrs: checked,
                      }))
                    }
                    label={isEn ? 'Boost review priority' : '提升关联复习权重'}
                  />
                </div>
              )}

              {/* Pin + Submit */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-1.5 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="ai-memory-form-pinned"
                    checked={form.pinned}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, pinned: e.target.checked }))
                    }
                    className="h-3.5 w-3.5 accent-primary cursor-pointer"
                  />
                  <span>
                    {isEn
                      ? 'Pin permanently (always injected, max 4)'
                      : '置顶常驻（每轮固定注入，上限 4 条）'}
                  </span>
                </label>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => setFormOpen(false)}
                  >
                    {t('common.cancel')}
                  </Button>
                  <Button
                    type="submit"
                    size="xs"
                    variant="default"
                    data-testid="ai-memory-form-submit"
                    disabled={!form.title.trim() || !form.content.trim() || savingForm}
                  >
                    <Check className="h-3 w-3" strokeWidth={1.75} />
                    {form.editingId
                      ? isEn
                        ? 'Save Changes'
                        : '保存修改'
                      : isEn
                        ? 'Save to Memory Bank'
                        : '保存到记忆库'}
                  </Button>
                </div>
              </div>
            </form>
          )}

          {/* Memory Cards List */}
          {filteredMemories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border-strong bg-surface-subtle/35 p-6 text-center space-y-2">
              <Bookmark className="mx-auto h-6 w-6 text-muted-foreground" strokeWidth={1.75} />
              <div className="text-xs font-semibold text-foreground">
                {memories.length === 0
                  ? isEn
                    ? 'No personal learning memories yet'
                    : '还没有保存个人学习记忆'
                  : isEn
                    ? 'No memories match the current filter'
                    : '没有符合当前筛选条件的记忆'}
              </div>
              <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                {memories.length === 0
                  ? isEn
                    ? 'Click "Add Memory" above to record preferences, pitfalls, or mnemonics, or use "Save as memory" / "Distill memory" from chat.'
                    : '可点击右上角「新增记忆」手动记录偏好/易错/口诀，或在 AI 回复下方点「存为记忆」、对话后点「提炼记忆」。'
                  : isEn
                    ? 'Try switching memory category tabs or clearing the search query.'
                    : '尝试切换记忆类型标签或清空搜索词。'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {memoryListView.pageItems.map((m) => {
                const cooled = isMemoryCooled(
                  m,
                  getConceptStatus,
                  unresolvedWrongConceptIds,
                );
                const isGlobal = m.courseId === GLOBAL_MEMORY_COURSE_ID;

                return (
                  <article
                    key={m.id}
                    data-testid={`ai-memory-card-${m.id}`}
                    className={cn(
                      'rounded-xl border p-3 space-y-2 transition-colors',
                      !m.enabled
                        ? 'border-border/70 bg-surface-subtle/30 opacity-65'
                        : m.pinned
                          ? 'border-border-strong bg-surface shadow-xs'
                          : 'border-border bg-surface',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant={KIND_BADGE_VARIANT[m.kind]}>
                            {getKindLabel(m.kind)}
                          </Badge>
                          {isGlobal ? (
                            <Badge variant="default">
                              <Globe className="h-2.5 w-2.5" strokeWidth={1.75} />
                              {isEn ? 'Global' : '跨课全局'}
                            </Badge>
                          ) : (
                            <Badge variant="neutral">{isEn ? 'This course' : '仅本课'}</Badge>
                          )}
                          {m.pinned && (
                            <Badge variant="default">
                              <Pin className="h-2.5 w-2.5" strokeWidth={1.75} />
                              {isEn ? 'Pinned' : '置顶常驻'}
                            </Badge>
                          )}
                          {m.origin === 'auto_distilled' && (
                            <Badge variant="neutral" data-testid={`ai-memory-auto-badge-${m.id}`}>
                              <Sparkles className="h-2.5 w-2.5" strokeWidth={1.75} />
                              {isEn ? 'Auto-distilled' : '自动提炼'}
                            </Badge>
                          )}
                          {!m.enabled && (
                            <Badge variant="neutral">{isEn ? 'Paused' : '已暂停'}</Badge>
                          )}
                        </div>
                        <h4 className="text-xs font-semibold text-foreground break-words">
                          {m.title}
                        </h4>
                        {m.sourceQuote && (
                          <p
                            data-testid={`ai-memory-quote-${m.id}`}
                            className="rounded border-l-2 border-border-strong bg-surface-subtle/55 px-2 py-0.5 text-[10.5px] italic text-muted-foreground line-clamp-2"
                          >
                            {isEn ? `Evidence: "${m.sourceQuote}"` : `依据原话：“${m.sourceQuote}”`}
                          </p>
                        )}
                      </div>

                      {/* Card Quick Actions */}
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          data-testid={`ai-memory-pin-${m.id}`}
                          onClick={() => void onTogglePinned(m.id)}
                          title={
                            m.pinned
                              ? isEn
                                ? 'Unpin memory'
                                : '取消置顶常驻'
                              : isEn
                                ? 'Pin permanently (always inject into system prompt)'
                                : '置顶常驻（优先注入系统提示词）'
                          }
                          aria-label={
                            m.pinned
                              ? isEn
                                ? 'Unpin memory'
                                : '取消置顶常驻'
                              : isEn
                                ? 'Pin memory'
                                : '置顶常驻'
                          }
                          className={cn(
                            'inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer',
                            m.pinned
                              ? 'bg-surface-subtle text-foreground'
                              : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                          )}
                        >
                          {m.pinned ? (
                            <PinOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                          ) : (
                            <Pin className="h-3.5 w-3.5" strokeWidth={1.75} />
                          )}
                        </button>

                        <button
                          type="button"
                          data-testid={`ai-memory-toggle-${m.id}`}
                          onClick={() => void onToggleEnabled(m.id)}
                          title={
                            m.enabled
                              ? isEn
                                ? 'Pause injection'
                                : '暂停注入'
                              : isEn
                                ? 'Resume memory'
                                : '恢复启用'
                          }
                          aria-label={
                            m.enabled
                              ? isEn
                                ? 'Pause injection'
                                : '暂停注入'
                              : isEn
                                ? 'Resume memory'
                                : '恢复启用'
                          }
                          className={cn(
                            'inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer',
                            m.enabled
                              ? 'text-sem-ok hover:bg-surface-subtle'
                              : 'text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                          )}
                        >
                          {m.enabled ? (
                            <PauseCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                          ) : (
                            <PlayCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                          )}
                        </button>

                        <button
                          type="button"
                          data-testid={`ai-memory-edit-${m.id}`}
                          onClick={() => openEditForm(m)}
                          title={isEn ? 'Edit memory' : '编辑记忆'}
                          aria-label={isEn ? 'Edit memory' : '编辑记忆'}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>

                        <button
                          type="button"
                          data-testid={`ai-memory-delete-${m.id}`}
                          onClick={() => {
                            void onDeleteMemory(m.id);
                            onShowToast?.(isEn ? 'Deleted learning memory' : '已删除该条学习记忆');
                          }}
                          title={isEn ? 'Delete memory' : '删除记忆'}
                          aria-label={isEn ? 'Delete memory' : '删除记忆'}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs leading-relaxed text-foreground/90 whitespace-pre-wrap break-words">
                      {m.content}
                    </p>

                    {/* Automatic Cooling Badge */}
                    {cooled && (
                      <div
                        data-testid={`ai-memory-cooled-badge-${m.id}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-sem-ok/30 bg-sem-ok-soft/45 px-2.5 py-1.5 text-[11px] text-sem-ok"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Snowflake className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                          {isEn
                            ? 'Mastered · Auto-cooled (pin to keep active)'
                            : '已掌握·自动静默，点置顶可强制常驻'}
                        </span>
                        <button
                          type="button"
                          onClick={() => void onTogglePinned(m.id)}
                          className="shrink-0 rounded border border-sem-ok/40 bg-surface px-1.5 py-0.5 text-[10.5px] font-medium text-sem-ok hover:bg-sem-ok-soft transition-colors cursor-pointer"
                        >
                          {isEn ? 'Force Pin' : '强制置顶'}
                        </button>
                      </div>
                    )}

                    {/* Linked Concepts + Metadata */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1">
                        {m.conceptIds.map((cid) => (
                          <span
                            key={cid}
                            className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 text-[10.5px] text-muted-foreground"
                          >
                            {getConceptTitle(cid)}
                          </span>
                        ))}
                        {m.tags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded bg-primary-soft/40 px-1.5 py-0.5 text-[10px] text-primary"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {m.sourceThreadId && (
                          <button
                            type="button"
                            data-testid={`ai-memory-jump-thread-${m.id}`}
                            onClick={() => {
                              window.dispatchEvent(
                                new CustomEvent('scholarkit:open-ai-thread', {
                                  detail: { threadId: m.sourceThreadId },
                                }),
                              );
                              onOpenChange(false);
                            }}
                            className="text-[10.5px] font-medium text-primary hover:underline cursor-pointer"
                          >
                            {isEn ? 'Source chat' : '查看原对话'}
                          </button>
                        )}
                        <span className="text-[10.5px] text-muted-foreground tabular-nums">
                          {isEn ? `Used ${m.useCount}x` : `已注入 ${m.useCount} 次`}
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
              <ListPaginationBar
                testId="ai-memory-pagination"
                totalItems={memoryListView.filteredCount}
                page={memoryListView.page}
                totalPages={memoryListView.totalPages}
                pageSize={memoryListView.pageSize}
                startIndex={memoryListView.startIndex}
                endIndex={memoryListView.endIndex}
                onPageChange={memoryListView.setPage}
                onPageSizeChange={memoryListView.setPageSize}
              />
            </div>
          )}
        </div>
      </SheetContent>
    </Dialog>
  );
}
