import { useMemo, useState } from 'react';
import { Command } from 'cmdk';
import {
  Bookmark,
  BookOpen,
  EyeOff,
  FileCheck2,
  Flag,
  Hash,
  Layers,
  Moon,
  Search,
  Sparkles,
  Sun,
} from 'lucide-react';
import type { SearchDocument } from '@schema/index';
import { useStudy, type MasteryFilter } from '@/engine/study-context';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { MASTERY_LEVELS, MASTERY_STATUS_META } from '@/lib/mastery';
import { cn } from '@/lib/utils';

const KIND_LABELS = {
  concept: { label: '核心知识点', Icon: Layers },
  term: { label: '术语', Icon: Hash },
  question: { label: '练习题', Icon: FileCheck2 },
  module: { label: '章节', Icon: BookOpen },
};

const MASTERY_CHIPS: Array<{ key: MasteryFilter; label: string }> = [
  { key: 'all', label: '全部状态' },
  { key: 'flagged', label: '已标旗' },
  { key: 'collected', label: '已收藏' },
  { key: 'weak', label: '薄弱(1–3)' },
  { key: 'proficient', label: '已熟练(4–5)' },
  ...MASTERY_LEVELS.map((lv) => ({
    key: lv.status as MasteryFilter,
    label: `${lv.level}分 ${lv.label}`,
  })),
  { key: 'unassessed', label: '未评估' },
];

type KindFilter = 'all' | SearchDocument['kind'];

export function CommandPalette() {
  const {
    commandOpen,
    setCommandOpen,
    searchEngine,
    activeCourse,
    navigate,
    openConceptDrawer,
    theme,
    toggleTheme,
    setReadingMode,
    clozeEnabled,
    toggleClozeEnabled,
    getConceptStatus,
    isConceptFlagged,
    isConceptCollected,
    matchesMasteryFilter,
    setMasteryFilter,
  } = useStudy();

  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [statusFilter, setStatusFilter] = useState<MasteryFilter>('all');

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
    const base = query.trim()
      ? searchEngine.search(query, 40, activeCourse.meta.id)
      : activeCourse.searchDocs;

    return base
      .filter((doc) => {
        if (kindFilter !== 'all' && doc.kind !== kindFilter) return false;
        if (statusFilter !== 'all') {
          if (doc.kind === 'concept') {
            return matchesMasteryFilter(doc.targetId, statusFilter);
          }
          if (doc.kind === 'term') {
            return Boolean(activeCourse.concepts[doc.targetId]) &&
              matchesMasteryFilter(doc.targetId, statusFilter);
          }
          if (doc.kind === 'question' && doc.examId) {
            const cids = questionConceptMap.get(`${doc.examId}:${doc.targetId}`) ?? [];
            return cids.some((cid) => matchesMasteryFilter(cid, statusFilter));
          }
          return false;
        }
        return true;
      })
      .slice(0, 24);
  }, [
    query,
    kindFilter,
    statusFilter,
    searchEngine,
    activeCourse.meta.id,
    activeCourse.searchDocs,
    activeCourse.concepts,
    matchesMasteryFilter,
    questionConceptMap,
  ]);

  const handleSelectDoc = (doc: SearchDocument) => {
    setCommandOpen(false);
    setQuery('');
    if (doc.kind === 'module' && doc.moduleId) {
      navigate({ view: 'module', moduleId: doc.moduleId });
    } else if (doc.kind === 'concept' && doc.moduleId) {
      navigate({ view: 'module', moduleId: doc.moduleId, anchor: `concept-${doc.targetId}` });
    } else if (doc.kind === 'term') {
      if (activeCourse.concepts[doc.targetId]) {
        openConceptDrawer(doc.targetId);
      } else if (doc.moduleId) {
        navigate({ view: 'module', moduleId: doc.moduleId });
      }
    } else if (doc.kind === 'question' && doc.examId) {
      navigate({ view: 'exam', examId: doc.examId, questionId: doc.targetId });
    }
  };

  return (
    <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
      <DialogContent
        hideClose
        className="w-[min(94vw,42rem)] overflow-hidden p-0 gap-0"
      >
        <DialogTitle className="sr-only">离线中英全局检索与按掌握状态筛选</DialogTitle>
        <Command shouldFilter={false} className="bg-surface text-foreground">
          {/* Input Row */}
          <div className="flex items-center gap-2.5 border-b border-border px-4 py-3">
            <Search className="h-4 w-4 text-muted-foreground shrink-0" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="搜知识点、术语、题号（中英混搜），或直接按下方掌握状态筛选..."
              className="w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            <kbd className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              ESC
            </kbd>
          </div>

          {/* Faceted Filter Bar: Kind + Mastery Status */}
          <div className="border-b border-border bg-surface-subtle/50 px-3.5 py-2 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1 text-[11px]">
              <span className="mr-1 text-muted-foreground">类型:</span>
              {(
                [
                  ['all', '全部'],
                  ['concept', '知识点'],
                  ['term', '术语'],
                  ['question', '练习题'],
                  ['module', '章节'],
                ] as Array<[KindFilter, string]>
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={cn(
                    'rounded px-2 py-0.5 transition-colors cursor-pointer',
                    kindFilter === k
                      ? 'bg-primary text-primary-foreground font-medium'
                      : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1 text-[11px]">
              <span className="mr-1 text-muted-foreground">熟练度:</span>
              {MASTERY_CHIPS.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setStatusFilter(chip.key)}
                  className={cn(
                    'rounded px-2 py-0.5 transition-colors cursor-pointer',
                    statusFilter === chip.key
                      ? 'bg-primary-soft text-primary font-medium ring-1 ring-primary/35'
                      : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                  )}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          <Command.List className="max-h-[54vh] overflow-y-auto p-2">
            {results.length === 0 && (
              <div className="py-10 text-center text-sm text-muted-foreground">
                当前搜索/状态筛选下没有匹配条目，可放宽掌握度或清空关键词。
              </div>
            )}

            {results.length > 0 && (
              <Command.Group
                heading={
                  query.trim() || statusFilter !== 'all' || kindFilter !== 'all'
                    ? `筛选结果（${results.length}）`
                    : '快速直达'
                }
                className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground"
              >
                {results.map((doc) => {
                  const meta = KIND_LABELS[doc.kind];
                  const Icon = meta.Icon;
                  const conceptStatus =
                    doc.kind === 'concept' ? getConceptStatus(doc.targetId) : null;
                  const hasConceptRef =
                    doc.kind === 'concept' ||
                    (doc.kind === 'term' && Boolean(activeCourse.concepts[doc.targetId]));
                  const itemFlagged = hasConceptRef ? isConceptFlagged(doc.targetId) : false;
                  const itemCollected = hasConceptRef ? isConceptCollected(doc.targetId) : false;
                  return (
                    <Command.Item
                      key={doc.id}
                      value={doc.id}
                      onSelect={() => handleSelectDoc(doc)}
                      className="flex cursor-pointer items-start gap-3 rounded-lg px-3 py-2.5 text-sm aria-selected:bg-primary-soft/65"
                    >
                      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-medium text-foreground">
                            {doc.titleEn}
                          </span>
                          <Badge variant="neutral" className="shrink-0">
                            {meta.label}
                          </Badge>
                          {conceptStatus && (
                            <Badge
                              variant={MASTERY_STATUS_META[conceptStatus].badgeVariant}
                              className="shrink-0 tabular-nums"
                            >
                              {MASTERY_STATUS_META[conceptStatus].compactBadgeLabel}
                            </Badge>
                          )}
                          {itemFlagged && (
                            <span
                              title="已标旗"
                              className="inline-flex items-center text-sem-warn shrink-0"
                            >
                              <Flag className="h-3 w-3 fill-current" />
                            </span>
                          )}
                          {itemCollected && (
                            <span
                              title="已收藏"
                              className="inline-flex items-center text-primary shrink-0"
                            >
                              <Bookmark className="h-3 w-3 fill-current" />
                            </span>
                          )}
                        </div>
                        <p className="truncate text-xs text-muted-foreground mt-0.5">
                          {doc.titleZh}
                        </p>
                      </div>
                    </Command.Item>
                  );
                })}
              </Command.Group>
            )}

            <Command.Separator className="my-1.5 h-px bg-border" />

            <Command.Group
              heading="快捷动作"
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
                <Bookmark className="h-3.5 w-3.5 text-primary" />
                打开「我的收藏夹」
              </Command.Item>
              <Command.Item
                value="action-cloze"
                onSelect={() => {
                  toggleClozeEnabled();
                  setCommandOpen(false);
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
              >
                <EyeOff className="h-3.5 w-3.5 text-primary" />
                {clozeEnabled ? '关闭全页卡片挖空模式 (Alt+C)' : '开启全页卡片挖空模式 (Alt+C)'}
              </Command.Item>
              <Command.Item
                value="action-weak-only"
                onSelect={() => {
                  setMasteryFilter('weak');
                  setCommandOpen(false);
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
              >
                <Sparkles className="h-3.5 w-3.5 text-sem-core" />
                讲义页仅显示「薄弱（1–3分）」知识点
              </Command.Item>
              <Command.Item
                value="action-cram"
                onSelect={() => {
                  setReadingMode('cram');
                  setCommandOpen(false);
                }}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs aria-selected:bg-primary-soft/65"
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                切换到「考前速记模式」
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
                  <Sun className="h-3.5 w-3.5 text-sem-warn" />
                ) : (
                  <Moon className="h-3.5 w-3.5 text-primary" />
                )}
                切换浅色纸墨 / 深色暗夜主题
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
