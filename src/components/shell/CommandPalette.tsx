import { useEffect, useMemo, useState } from 'react';
import { Command } from 'cmdk';
import {
  Bookmark,
  BookOpen,
  Download,
  EyeOff,
  FileCheck2,
  Flag,
  Globe,
  Hash,
  Highlighter,
  Layers,
  MessageSquareText,
  Moon,
  RotateCcw,
  Search,
  Sparkles,
  StickyNote,
  Sun,
} from 'lucide-react';
import type { MasteryLevel, MasteryStatus, SearchDocument } from '@schema/index';
import { listAiMemories, type AiMemoryRecord } from '@/engine/db';
import { useConceptFilter, useStudy } from '@/engine/study-context';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { FLAG_COLORS, FLAG_META, type FlagColor } from '@/lib/flags';
import { loadCoursePersonalCards } from '@/lib/exam-sprint';
import { loadCourseTextHighlights } from '@/lib/text-highlights';
import { useI18n } from '@/lib/i18n';
import {
  MASTERY_LEVELS,
  MASTERY_STATUS_META,
  masteryToScore,
} from '@/lib/mastery';
import { cn } from '@/lib/utils';

const KIND_META: Record<
  SearchDocument['kind'],
  { zh: string; shortZh: string; en: string; Icon: typeof Layers }
> = {
  concept: { zh: '核心知识点', shortZh: '知识点', en: 'Concept', Icon: Layers },
  term: { zh: '术语', shortZh: '术语', en: 'Term', Icon: Hash },
  question: { zh: '练习题', shortZh: '练习题', en: 'Question', Icon: FileCheck2 },
  module: { zh: '章节', shortZh: '章节', en: 'Module', Icon: BookOpen },
};

const KIND_ORDER: readonly SearchDocument['kind'][] = ['concept', 'term', 'question', 'module'];

const EN_FLAG_LABELS: Record<FlagColor, string> = {
  red: 'Red Flag',
  yellow: 'Yellow Flag',
  green: 'Green Flag',
  blue: 'Blue Flag',
  purple: 'Purple Flag',
};

const EN_MASTERY_SHORT: Record<MasteryStatus, string> = {
  unassessed: 'Unassessed',
  level_1: '1/5 Unfamiliar',
  level_2: '2/5 Weak',
  level_3: '3/5 Fair',
  level_4: '4/5 Good',
  level_5: '5/5 Mastered',
};

const WEAK_LEVELS: readonly MasteryLevel[] = [1, 2, 3];
const PROFICIENT_LEVELS: readonly MasteryLevel[] = [4, 5];

function sameLevels(a: readonly MasteryLevel[], b: readonly MasteryLevel[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function CommandPalette() {
  const {
    commandOpen,
    setCommandOpen,
    searchEngine,
    courses,
    activeCourse,
    selectCourse,
    navigate,
    openConceptDrawer,
    openAiTutor,
    theme,
    toggleTheme,
    setReadingMode,
    clozeEnabled,
    toggleClozeEnabled,
    conceptProgress,
    getConceptStatus,
    getConceptFlag,
    isConceptCollected,
    openExportCenter,
  } = useStudy();
  const { setFilterEnabled, setConceptFilter } = useConceptFilter();
  const { locale, t } = useI18n();

  const [query, setQuery] = useState('');
  const [searchScope, setSearchScope] = useState<'course' | 'all'>('course');
  const [courseMemories, setCourseMemories] = useState<AiMemoryRecord[]>([]);
  const [selectedKinds, setSelectedKinds] = useState<SearchDocument['kind'][]>([]);
  const [selectedLevels, setSelectedLevels] = useState<MasteryLevel[]>([]);
  const [includeUnassessed, setIncludeUnassessed] = useState(false);
  const [flagColorFilter, setFlagColorFilter] = useState<FlagColor[]>([]);
  const [requireFlagged, setRequireFlagged] = useState(false);
  const [requireCollected, setRequireCollected] = useState(false);

  useEffect(() => {
    if (!commandOpen) return;
    let active = true;
    void listAiMemories(activeCourse.meta.id)
      .then((list) => {
        if (active) setCourseMemories(list);
      })
      .catch(() => {
        if (active) setCourseMemories([]);
      });
    return () => {
      active = false;
    };
  }, [commandOpen, activeCourse.meta.id]);

  const courseTitleMap = useMemo(
    () => new Map(courses.map((c) => [c.meta.id, locale === 'en' ? c.meta.title.en : c.meta.title.zh])),
    [courses, locale],
  );

  // Personal knowledge index: notes, AI annotations, offline highlights, personal memories, supplement cards
  const personalHits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const hits: Array<{
      id: string;
      kind: 'note' | 'annotation' | 'highlight' | 'memory' | 'supplement';
      title: string;
      snippet: string;
      conceptId?: string;
      moduleId?: string;
    }> = [];

    for (const rec of Object.values(conceptProgress)) {
      const cRec = activeCourse.concepts[rec.conceptId];
      const title = cRec
        ? locale === 'en'
          ? cRec.concept.titleEn
          : cRec.concept.titleZh
        : rec.conceptId;
      if (rec.note && rec.note.toLowerCase().includes(q)) {
        hits.push({
          id: `note:${rec.conceptId}`,
          kind: 'note',
          title,
          snippet: rec.note.slice(0, 140),
          conceptId: rec.conceptId,
          moduleId: cRec?.concept.moduleId,
        });
      }
      for (const ann of rec.annotations ?? []) {
        const hay = `${ann.quote ?? ''} ${ann.question ?? ''} ${ann.answerExcerpt}`.toLowerCase();
        if (hay.includes(q)) {
          hits.push({
            id: `ann:${ann.id}`,
            kind: 'annotation',
            title,
            snippet: ann.answerExcerpt.slice(0, 140),
            conceptId: rec.conceptId,
            moduleId: cRec?.concept.moduleId,
          });
        }
      }
    }

    for (const hl of loadCourseTextHighlights(activeCourse.meta.id)) {
      if (hl.text.toLowerCase().includes(q)) {
        hits.push({
          id: `hl:${hl.id}`,
          kind: 'highlight',
          title:
            (hl.conceptId && activeCourse.concepts[hl.conceptId]?.concept.titleZh) ||
            (locale === 'en' ? 'Text Highlight' : '荧光笔高亮'),
          snippet: hl.text.slice(0, 140),
          conceptId: hl.conceptId,
          moduleId: hl.moduleId,
        });
      }
    }

    for (const mem of courseMemories) {
      if (`${mem.title} ${mem.content} ${mem.tags.join(' ')}`.toLowerCase().includes(q)) {
        hits.push({
          id: `mem:${mem.id}`,
          kind: 'memory',
          title: mem.title,
          snippet: mem.content.slice(0, 140),
          conceptId: mem.conceptIds[0],
        });
      }
    }

    for (const card of loadCoursePersonalCards(activeCourse.meta.id)) {
      if (`${card.title} ${card.bodyMarkdown}`.toLowerCase().includes(q)) {
        hits.push({
          id: `pcard:${card.id}`,
          kind: 'supplement',
          title: card.title,
          snippet: card.bodyMarkdown.slice(0, 140),
          moduleId: card.moduleId,
        });
      }
    }

    return hits.slice(0, 10);
  }, [query, conceptProgress, activeCourse.concepts, activeCourse.meta.id, courseMemories, locale]);

  const toggleKind = (kind: SearchDocument['kind']) => {
    setSelectedKinds((prev) =>
      prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind],
    );
  };

  const toggleLevel = (level: MasteryLevel) => {
    setSelectedLevels((prev) =>
      prev.includes(level)
        ? prev.filter((lv) => lv !== level)
        : [...prev, level].sort((a, b) => a - b),
    );
  };

  const applyQuickLevels = (levels: readonly MasteryLevel[]) => {
    if (!includeUnassessed && sameLevels(selectedLevels, levels)) {
      setSelectedLevels([]);
    } else {
      setSelectedLevels([...levels]);
      setIncludeUnassessed(false);
    }
  };

  const togglePaletteFlagColor = (color: FlagColor) => {
    setFlagColorFilter((prev) =>
      prev.includes(color) ? prev.filter((c) => c !== color) : [...prev, color],
    );
  };

  const hasAnyFilter =
    selectedKinds.length > 0 ||
    selectedLevels.length > 0 ||
    includeUnassessed ||
    flagColorFilter.length > 0 ||
    requireFlagged ||
    requireCollected;

  const clearAllFilters = () => {
    setSelectedKinds([]);
    setSelectedLevels([]);
    setIncludeUnassessed(false);
    setFlagColorFilter([]);
    setRequireFlagged(false);
    setRequireCollected(false);
  };

  const questionConceptMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const exam of activeCourse.exams) {
      for (const q of exam.questions) {
        map.set(`${exam.id}:${q.id}`, q.conceptIds);
      }
    }
    return map;
  }, [activeCourse.exams]);

  const results = useMemo(() => {
    const scopeCourseId =
      searchScope === 'all' && courses.length > 1 ? undefined : activeCourse.meta.id;
    const base = query.trim()
      ? searchEngine.search(query, 40, scopeCourseId)
      : scopeCourseId
        ? activeCourse.searchDocs
        : courses.flatMap((c) => c.searchDocs).slice(0, 48);

    const getDocConceptIds = (doc: SearchDocument): string[] => {
      if (doc.kind === 'concept') return [doc.targetId];
      if (doc.kind === 'term') {
        return activeCourse.concepts[doc.targetId] ? [doc.targetId] : [];
      }
      if (doc.kind === 'question' && doc.examId) {
        return questionConceptMap.get(`${doc.examId}:${doc.targetId}`) ?? [];
      }
      return [];
    };

    const hasMasteryFacet = selectedLevels.length > 0 || includeUnassessed;
    const hasFlagColorFacet = flagColorFilter.length > 0;

    return base
      .filter((doc) => {
        // Group 1: Content Kind (OR within group)
        if (selectedKinds.length > 0 && !selectedKinds.includes(doc.kind)) {
          return false;
        }

        const cids =
          hasMasteryFacet || hasFlagColorFacet || requireFlagged || requireCollected
            ? getDocConceptIds(doc)
            : [];

        // Group 2: Mastery Levels + Unassessed (OR within group)
        if (hasMasteryFacet) {
          if (cids.length === 0) return false;
          const ok = cids.some((cid) => {
            const score = masteryToScore(getConceptStatus(cid));
            if (score === 0) return includeUnassessed;
            return selectedLevels.includes(score as MasteryLevel);
          });
          if (!ok) return false;
        }

        // Group 3: Flag Colors (OR within group)
        if (hasFlagColorFacet) {
          if (cids.length === 0) return false;
          const ok = cids.some((cid) => {
            const color = getConceptFlag(cid);
            return color !== null && flagColorFilter.includes(color);
          });
          if (!ok) return false;
        }

        // Group 4: Mark Signals (Flagged / Collected)
        if (requireFlagged) {
          if (cids.length === 0 || !cids.some((cid) => getConceptFlag(cid) !== null)) {
            return false;
          }
        }
        if (requireCollected) {
          if (cids.length === 0 || !cids.some((cid) => isConceptCollected(cid))) {
            return false;
          }
        }

        return true;
      })
      .slice(0, 24);
  }, [
    query,
    searchScope,
    courses,
    selectedKinds,
    selectedLevels,
    includeUnassessed,
    flagColorFilter,
    requireFlagged,
    requireCollected,
    searchEngine,
    activeCourse.meta.id,
    activeCourse.searchDocs,
    activeCourse.concepts,
    getConceptStatus,
    getConceptFlag,
    isConceptCollected,
    questionConceptMap,
  ]);

  const handleSelectDoc = (doc: SearchDocument) => {
    setCommandOpen(false);
    setQuery('');
    if (doc.courseId && doc.courseId !== activeCourse.meta.id) {
      selectCourse(doc.courseId);
    }
    if (doc.kind === 'module' && doc.moduleId) {
      navigate({ view: 'module', moduleId: doc.moduleId });
    } else if (doc.kind === 'concept' && doc.moduleId) {
      navigate({ view: 'module', moduleId: doc.moduleId, anchor: `concept-${doc.targetId}` });
    } else if (doc.kind === 'term') {
      if (doc.courseId === activeCourse.meta.id && activeCourse.concepts[doc.targetId]) {
        openConceptDrawer(doc.targetId);
      } else if (doc.moduleId) {
        navigate({ view: 'module', moduleId: doc.moduleId });
      }
    } else if (doc.kind === 'question' && doc.examId) {
      navigate({ view: 'exam', examId: doc.examId, questionId: doc.targetId });
    }
  };

  const isWeakQuickActive = !includeUnassessed && sameLevels(selectedLevels, WEAK_LEVELS);
  const isProficientQuickActive =
    !includeUnassessed && sameLevels(selectedLevels, PROFICIENT_LEVELS);

  const getFlagLabel = (color: FlagColor) =>
    locale === 'en' ? EN_FLAG_LABELS[color] : FLAG_META[color].label;

  return (
    <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
      <DialogContent
        hideClose
        className="w-[min(94vw,44rem)] overflow-hidden p-0 gap-0"
      >
        <DialogTitle className="sr-only">
          {locale === 'en'
            ? 'Offline bilingual search and mastery filters'
            : '离线中英全局检索与按掌握状态筛选'}
        </DialogTitle>
        <Command shouldFilter={false} className="bg-surface text-foreground">
          {/* Input Row */}
          <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
            <Search className="h-4 w-4 text-muted-foreground shrink-0" strokeWidth={1.75} />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder={
                locale === 'en'
                  ? 'Search concepts, terms, questions, personal notes, highlights, or memories...'
                  : '搜知识点、术语、题号、个人笔记、AI 批注、高亮或学习记忆…'
              }
              className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            {courses.length > 1 && (
              <div
                data-testid="cmdk-course-scope-toggle"
                className="inline-flex shrink-0 rounded-md border border-border bg-surface-subtle p-0.5 text-[10.5px]"
              >
                <button
                  type="button"
                  onClick={() => setSearchScope('course')}
                  className={cn(
                    'rounded px-2 py-0.5 transition-colors cursor-pointer whitespace-nowrap',
                    searchScope === 'course'
                      ? 'bg-surface font-semibold text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {locale === 'en' ? 'This KB' : '本课'}
                </button>
                <button
                  type="button"
                  onClick={() => setSearchScope('all')}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2 py-0.5 transition-colors cursor-pointer whitespace-nowrap',
                    searchScope === 'all'
                      ? 'bg-surface font-semibold text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Globe className="h-2.5 w-2.5" strokeWidth={1.75} />
                  {locale === 'en' ? 'All KBs' : '全部知识库'}
                </button>
              </div>
            )}
            <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              ESC
            </kbd>
          </div>

          {/* 4 Orthogonal Grouped Linear Checkbox Filter Fieldsets */}
          <div className="border-b border-border bg-surface-subtle/45 px-3.5 py-2.5 space-y-2">
            {hasAnyFilter && (
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-muted-foreground">
                  {locale === 'en'
                    ? 'Multi-facet filters active (AND across groups, OR within groups)'
                    : '已启用多维筛选（组间交集、组内并集）'}
                </span>
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                  {locale === 'en' ? 'Clear filters' : '清空筛选'}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {/* Group 1: Content Kind */}
              <fieldset className="rounded-lg border border-border/70 bg-surface/80 px-2.5 py-2 min-w-0">
                <legend className="sr-only">
                  {locale === 'en' ? 'Content Type' : '内容类型'}
                </legend>
                <div className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                  {locale === 'en' ? 'Content Type' : '内容类型'}
                </div>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  {KIND_ORDER.map((kind) => (
                    <FilterCheckbox
                      key={kind}
                      size="xs"
                      checked={selectedKinds.includes(kind)}
                      onChange={() => toggleKind(kind)}
                      label={locale === 'en' ? KIND_META[kind].en : KIND_META[kind].shortZh}
                    />
                  ))}
                </div>
              </fieldset>

              {/* Group 4: Mark Signals (Flagged / Collected) */}
              <fieldset className="rounded-lg border border-border/70 bg-surface/80 px-2.5 py-2 min-w-0">
                <legend className="sr-only">
                  {locale === 'en' ? 'Marks' : '标记状态'}
                </legend>
                <div className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                  {locale === 'en' ? 'Marks' : '标记状态'}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <FilterCheckbox
                    size="xs"
                    checked={requireFlagged}
                    onChange={setRequireFlagged}
                    icon={
                      <Flag
                        className="h-3 w-3 shrink-0 text-sem-warn"
                        strokeWidth={1.75}
                      />
                    }
                    label={locale === 'en' ? 'Flagged' : '已标旗'}
                  />
                  <FilterCheckbox
                    size="xs"
                    checked={requireCollected}
                    onChange={setRequireCollected}
                    icon={
                      <Bookmark
                        className="h-3 w-3 shrink-0 text-primary"
                        strokeWidth={1.75}
                      />
                    }
                    label={locale === 'en' ? 'Bookmarked' : '已收藏'}
                  />
                </div>
              </fieldset>

              {/* Group 2: Mastery Levels */}
              <fieldset className="rounded-lg border border-border/70 bg-surface/80 px-2.5 py-2 min-w-0 sm:col-span-2">
                <legend className="sr-only">{t('study.masteryStatus')}</legend>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    {t('study.masteryStatus')}
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => applyQuickLevels(WEAK_LEVELS)}
                      className={cn(
                        'cursor-pointer transition-colors hover:text-foreground',
                        isWeakQuickActive
                          ? 'font-semibold text-foreground underline underline-offset-2'
                          : 'text-muted-foreground',
                      )}
                    >
                      {locale === 'en' ? 'Weak 1–3' : '薄弱 1–3'}
                    </button>
                    <span aria-hidden="true" className="text-border-strong">
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => applyQuickLevels(PROFICIENT_LEVELS)}
                      className={cn(
                        'cursor-pointer transition-colors hover:text-foreground',
                        isProficientQuickActive
                          ? 'font-semibold text-foreground underline underline-offset-2'
                          : 'text-muted-foreground',
                      )}
                    >
                      {locale === 'en' ? 'Proficient 4–5' : '熟练 4–5'}
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {MASTERY_LEVELS.map((lv) => (
                    <FilterCheckbox
                      key={lv.level}
                      size="xs"
                      checked={selectedLevels.includes(lv.level)}
                      onChange={() => toggleLevel(lv.level)}
                      icon={
                        <span
                          aria-hidden="true"
                          className={cn('h-1.5 w-1.5 rounded-full', lv.dotClass)}
                        />
                      }
                      label={locale === 'en' ? `L${lv.level}` : `${lv.level}分`}
                      title={locale === 'en' ? EN_MASTERY_SHORT[lv.status] : lv.scoreLabel}
                    />
                  ))}
                  <FilterCheckbox
                    size="xs"
                    checked={includeUnassessed}
                    onChange={setIncludeUnassessed}
                    label={locale === 'en' ? 'Unassessed' : '未评估'}
                  />
                </div>
              </fieldset>

              {/* Group 3: Flag Colors */}
              <fieldset className="rounded-lg border border-border/70 bg-surface/80 px-2.5 py-2 min-w-0 sm:col-span-2">
                <legend className="sr-only">
                  {locale === 'en' ? 'Flag Colors' : '旗帜色标'}
                </legend>
                <div className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                  {locale === 'en' ? 'Flag Colors' : '旗帜色标'}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {FLAG_COLORS.map((color) => {
                    const meta = FLAG_META[color];
                    return (
                      <FilterCheckbox
                        key={color}
                        size="xs"
                        checked={flagColorFilter.includes(color)}
                        onChange={() => togglePaletteFlagColor(color)}
                        icon={
                          <Flag
                            className={cn('h-3 w-3 shrink-0', meta.textClass)}
                            strokeWidth={1.75}
                          />
                        }
                        label={getFlagLabel(color)}
                      />
                    );
                  })}
                </div>
              </fieldset>
            </div>
          </div>

          <Command.List className="max-h-[48vh] overflow-y-auto p-2 sk-scroll-pane">
            {results.length === 0 && (
              <div className="py-10 text-center text-sm text-muted-foreground">
                {locale === 'en'
                  ? 'No matching entries for the current query or filters. Try relaxing mastery/flag filters or clearing keywords.'
                  : '当前搜索/状态筛选下没有匹配条目，可放宽熟练度、旗色或清空关键词。'}
              </div>
            )}

            {results.length > 0 && (
              <Command.Group
                heading={
                  query.trim() || hasAnyFilter
                    ? locale === 'en'
                      ? `Results (${results.length})`
                      : `筛选结果（${results.length}）`
                    : locale === 'en'
                      ? 'Quick Jump'
                      : '快速直达'
                }
                className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {results.map((doc) => {
                  const meta = KIND_META[doc.kind];
                  const Icon = meta.Icon;
                  const conceptStatus =
                    doc.kind === 'concept' ? getConceptStatus(doc.targetId) : null;
                  const hasConceptRef =
                    doc.kind === 'concept' ||
                    (doc.kind === 'term' && Boolean(activeCourse.concepts[doc.targetId]));
                  const itemFlagColor = hasConceptRef ? getConceptFlag(doc.targetId) : null;
                  const itemFlagMeta = itemFlagColor ? FLAG_META[itemFlagColor] : null;
                  const itemCollected = hasConceptRef ? isConceptCollected(doc.targetId) : false;
                  return (
                    <Command.Item
                      key={doc.id}
                      value={doc.id}
                      onSelect={() => handleSelectDoc(doc)}
                      className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-sm aria-selected:bg-primary-soft/65"
                    >
                      <Icon
                        className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                        strokeWidth={1.75}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-medium text-foreground">
                            {doc.titleEn}
                          </span>
                          <Badge variant="neutral" className="shrink-0">
                            {locale === 'en' ? meta.en : meta.zh}
                          </Badge>
                          {conceptStatus && (
                            <Badge
                              variant={MASTERY_STATUS_META[conceptStatus].badgeVariant}
                              className="shrink-0 tabular-nums"
                            >
                              {locale === 'en'
                                ? EN_MASTERY_SHORT[conceptStatus]
                                : MASTERY_STATUS_META[conceptStatus].compactBadgeLabel}
                            </Badge>
                          )}
                          {itemFlagColor && itemFlagMeta && (
                            <span
                              title={getFlagLabel(itemFlagColor)}
                              className={cn(
                                'inline-flex items-center shrink-0',
                                itemFlagMeta.textClass,
                              )}
                            >
                              <Flag className="h-3 w-3" strokeWidth={1.75} />
                            </span>
                          )}
                          {itemCollected && (
                            <span
                              title={locale === 'en' ? 'Bookmarked' : '已收藏'}
                              className="inline-flex items-center text-primary shrink-0"
                            >
                              <Bookmark className="h-3 w-3" strokeWidth={1.75} />
                            </span>
                          )}
                        </div>
                        <p className="truncate text-xs text-muted-foreground mt-0.5">
                          {doc.courseId !== activeCourse.meta.id && (
                            <span className="mr-1.5 rounded border border-border bg-surface-subtle px-1 py-0.2 font-mono text-[10px] text-primary">
                              {courseTitleMap.get(doc.courseId) ?? doc.courseId}
                            </span>
                          )}
                          {doc.titleZh}
                        </p>
                      </div>
                    </Command.Item>
                  );
                })}
              </Command.Group>
            )}

            {/* Personal Knowledge Hits (Notes, AI Annotations, Highlights, Memories, Supplement Cards) */}
            {personalHits.length > 0 && (
              <Command.Group
                data-testid="cmdk-personal-knowledge-group"
                heading={
                  locale === 'en'
                    ? `Personal Knowledge (${personalHits.length})`
                    : `个人笔记、批注、高亮与记忆 (${personalHits.length})`
                }
                className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {personalHits.map((hit) => {
                  const Icon =
                    hit.kind === 'highlight'
                      ? Highlighter
                      : hit.kind === 'annotation'
                        ? MessageSquareText
                        : hit.kind === 'memory'
                          ? Sparkles
                          : StickyNote;
                  const tagLabel =
                    hit.kind === 'highlight'
                      ? locale === 'en'
                        ? 'Highlight'
                        : '高亮'
                      : hit.kind === 'annotation'
                        ? locale === 'en'
                          ? 'Annotation'
                          : '批注'
                        : hit.kind === 'memory'
                          ? locale === 'en'
                            ? 'AI Memory'
                            : '个人记忆'
                          : hit.kind === 'supplement'
                            ? locale === 'en'
                              ? 'Supplement'
                              : '补充卡'
                            : locale === 'en'
                              ? 'Note'
                              : '笔记';
                  return (
                    <Command.Item
                      key={hit.id}
                      value={`personal-${hit.id}`}
                      onSelect={() => {
                        setCommandOpen(false);
                        if (hit.kind === 'memory') {
                          openAiTutor({ conceptId: hit.conceptId });
                        } else if (hit.conceptId && activeCourse.concepts[hit.conceptId]) {
                          openConceptDrawer(hit.conceptId);
                        } else if (hit.moduleId) {
                          navigate({ view: 'module', moduleId: hit.moduleId });
                        }
                      }}
                      className="flex cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
                    >
                      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium text-foreground">{hit.title}</span>
                          <Badge variant="neutral" className="shrink-0 text-[10px]">
                            {tagLabel}
                          </Badge>
                        </div>
                        <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                          {hit.snippet}
                        </p>
                      </div>
                    </Command.Item>
                  );
                })}
              </Command.Group>
            )}

            <Command.Separator className="my-1.5 h-px bg-border" />

            <Command.Group
              heading={locale === 'en' ? 'Quick Actions' : '快捷动作'}
              className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
            >
              <Command.Item
                value="action-collections"
                onSelect={() => {
                  navigate({ view: 'collections' });
                  setCommandOpen(false);
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
              >
                <Bookmark className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                {locale === 'en' ? `Open ${t('nav.collections')}` : '打开「我的收藏夹」'}
              </Command.Item>
              <Command.Item
                value="action-cloze"
                onSelect={() => {
                  toggleClozeEnabled();
                  setCommandOpen(false);
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
              >
                <EyeOff className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                {clozeEnabled
                  ? locale === 'en'
                    ? 'Disable full-page cloze mode (Alt+C)'
                    : '关闭全页卡片挖空模式 (Alt+C)'
                  : locale === 'en'
                    ? 'Enable full-page cloze mode (Alt+C)'
                    : '开启全页卡片挖空模式 (Alt+C)'}
              </Command.Item>
              <Command.Item
                value="action-weak-only"
                onSelect={() => {
                  setFilterEnabled(true);
                  setConceptFilter((prev) => ({
                    ...prev,
                    mastery: {
                      mode: 'comparator',
                      comparator: 'lte',
                      level: 3,
                      includeUnassessed: false,
                    },
                  }));
                  setCommandOpen(false);
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
              >
                <Sparkles className="h-3.5 w-3.5 text-sem-core" strokeWidth={1.75} />
                {locale === 'en'
                  ? 'Show weak concepts only (L1–L3) in module view'
                  : '讲义页仅显示「薄弱（1–3分）」知识点'}
              </Command.Item>
              <Command.Item
                value="action-cram"
                onSelect={() => {
                  setReadingMode('cram');
                  setCommandOpen(false);
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                {locale === 'en' ? 'Switch to Cram Mode' : '切换到「考前速记模式」'}
              </Command.Item>
              <Command.Item
                value="action-export-center"
                onSelect={() => {
                  setCommandOpen(false);
                  openExportCenter('ai_pack');
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
              >
                <Download className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                {locale === 'en'
                  ? `Open ${t('export.title')}`
                  : '打开「备份与 AI 导出中心」'}
              </Command.Item>
              <Command.Item
                value="action-theme"
                onSelect={() => {
                  toggleTheme();
                  setCommandOpen(false);
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
              >
                {theme === 'dark' ? (
                  <Sun className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} />
                ) : (
                  <Moon className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                )}
                {locale === 'en'
                  ? theme === 'dark'
                    ? `Switch to ${t('topbar.themeLight')}`
                    : `Switch to ${t('topbar.themeDark')}`
                  : '切换浅色 / 深色主题模式'}
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
