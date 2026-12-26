import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  BookOpen,
  FileCheck2,
  Network,
  Play,
  Search,
  Shuffle,
  Sparkles,
} from 'lucide-react';
import type { CompiledQuestion } from '@schema/index';
import { useStudy, type MasteryFilter } from '@/engine/study-context';
import { hasQuestionAnswer } from '@/components/exam/grading';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';

export function MasteryDashboard() {
  const {
    activeCourse,
    getConceptStatus,
    dueFsrsCards,
    wrongItems,
    examAttempts,
    examDrafts,
    getModuleReadingPosition,
    openConceptDrawer,
    navigate,
    lastVisitedModuleId,
    setMasteryFilter,
  } = useStudy();
  const [glossaryQuery, setGlossaryQuery] = useState('');

  const metrics = useMemo(() => {
    const allConceptIds = Object.keys(activeCourse.concepts);
    const total = allConceptIds.length;
    let mastered = 0;
    let uncertain = 0;
    let notMastered = 0;
    let unassessed = 0;
    for (const id of allConceptIds) {
      const st = getConceptStatus(id);
      if (st === 'mastered') mastered++;
      else if (st === 'uncertain') uncertain++;
      else if (st === 'not_mastered') notMastered++;
      else unassessed++;
    }
    const weak = uncertain + notMastered;
    const pct = total > 0 ? Math.round((mastered / total) * 100) : 0;
    const bestScore =
      examAttempts.length > 0
        ? Math.max(
            ...examAttempts.map((a) =>
              a.totalMarks > 0 ? Math.round((a.earnedMarks / a.totalMarks) * 100) : 0,
            ),
          )
        : null;
    return {
      total,
      mastered,
      uncertain,
      notMastered,
      unassessed,
      weak,
      pct,
      unresolvedWrong: wrongItems.filter((w) => !w.resolved).length,
      bestScore,
    };
  }, [activeCourse.concepts, getConceptStatus, wrongItems, examAttempts]);

  const lastModule = useMemo(
    () =>
      lastVisitedModuleId
        ? activeCourse.modules.find((m) => m.meta.id === lastVisitedModuleId) ?? null
        : null,
    [lastVisitedModuleId, activeCourse.modules],
  );
  const lastModulePos = lastModule ? getModuleReadingPosition(lastModule.meta.id) : null;

  const activeResumeExam = useMemo(() => {
    const drafts = Object.values(examDrafts).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    for (const d of drafts) {
      const exam = activeCourse.exams.find((e) => e.id === d.examId);
      if (!exam) continue;
      const answered = exam.questions.filter((q) =>
        hasQuestionAnswer(q, d.responses[q.id]),
      ).length;
      return { exam, draft: d, answered };
    }
    return null;
  }, [examDrafts, activeCourse.exams]);

  const jumpWithMasteryFilter = (filter: MasteryFilter) => {
    setMasteryFilter(filter);
    const targetMod = lastModule ?? activeCourse.modules[0];
    if (targetMod) {
      navigate({ view: 'module', moduleId: targetMod.meta.id });
    }
  };

  const startInterleavedMix = () => {
    const allQuestions: CompiledQuestion[] = activeCourse.exams.flatMap((e) => e.questions);
    if (allQuestions.length === 0) return;

    // Weight questions linked to weak/unassessed concepts slightly earlier, then shuffle within tiers
    const scored = allQuestions.map((q) => {
      const hasWeak = q.conceptIds.some((cid) => {
        const st = getConceptStatus(cid);
        return st === 'not_mastered' || st === 'uncertain';
      });
      return { q, priority: (hasWeak ? 0 : 1) + Math.random() * 0.9 };
    });
    scored.sort((a, b) => a.priority - b.priority);
    const mixed = scored.map((s) => s.q);

    navigate({
      view: 'exam',
      examId: activeCourse.exams[0].id,
      customTitle: `跨章穿插混合抽题 · Interleaved Mix (${mixed.length} 题)`,
      customQuestions: mixed,
    });
  };

  const glossaryList = useMemo(() => {
    const sorted = Object.values(activeCourse.glossary).sort((a, b) =>
      a.en.localeCompare(b.en, 'en'),
    );
    const q = glossaryQuery.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (e) =>
        e.en.toLowerCase().includes(q) ||
        e.zh.toLowerCase().includes(q) ||
        e.shortDefEn.toLowerCase().includes(q) ||
        e.shortDefZh.toLowerCase().includes(q),
    );
  }, [activeCourse.glossary, glossaryQuery]);

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-16">
      {/* Editorial Hero */}
      <section className="rounded-2xl border border-border bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {activeCourse.meta.code && (
            <Badge variant="primary" className="font-mono">
              {activeCourse.meta.code}
            </Badge>
          )}
          {activeCourse.meta.semester && <span>{activeCourse.meta.semester}</span>}
        </div>
        <h1 className="mt-3 text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
          {activeCourse.meta.title.en}
        </h1>
        <p className="mt-1 text-base font-medium text-muted-foreground">
          {activeCourse.meta.title.zh}
        </p>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-foreground/85">
          {activeCourse.meta.description.zh}
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          {lastModule ? (
            <Button
              onClick={() => navigate({ view: 'module', moduleId: lastModule.meta.id })}
            >
              <Play className="h-4 w-4" />
              继续上次学习：{lastModule.meta.title.zh}
              {lastModulePos && lastModulePos.scrollPct >= 5
                ? ` · ${lastModulePos.scrollPct}%`
                : ''}
            </Button>
          ) : (
            activeCourse.modules[0] && (
              <Button
                onClick={() =>
                  navigate({ view: 'module', moduleId: activeCourse.modules[0].meta.id })
                }
              >
                <BookOpen className="h-4 w-4" />
                开始学习讲义
              </Button>
            )
          )}
          {activeResumeExam ? (
            <Button
              variant="secondary"
              onClick={() => navigate({ view: 'exam', examId: activeResumeExam.exam.id })}
            >
              <FileCheck2 className="h-4 w-4" />
              继续未完刷题（{activeResumeExam.answered}/{activeResumeExam.exam.questions.length} 题）
            </Button>
          ) : (
            activeCourse.exams[0] && (
              <Button
                variant="secondary"
                onClick={() => navigate({ view: 'exam', examId: activeCourse.exams[0].id })}
              >
                <FileCheck2 className="h-4 w-4" />
                进入模拟刷题
              </Button>
            )
          )}
          {activeCourse.exams.length > 0 && (
            <Button variant="outline" onClick={startInterleavedMix}>
              <Shuffle className="h-4 w-4" />
              跨章穿插抽题 (Interleaving)
            </Button>
          )}
          <Button variant="soft" onClick={() => navigate({ view: 'flashcards' })}>
            <Sparkles className="h-4 w-4" />
            FSRS 间隔复习 ({dueFsrsCards.length})
          </Button>
        </div>

        {/* Clickable Mastery Distribution Strip */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border/70 pt-4 text-xs">
          <span className="text-muted-foreground">按掌握状态直达讲义：</span>
          <button
            type="button"
            onClick={() => jumpWithMasteryFilter('not_mastered')}
            className="inline-flex items-center gap-1 rounded-full border border-sem-core/25 bg-sem-core-soft px-2.5 py-0.5 text-[11px] font-medium text-sem-core hover:opacity-85 cursor-pointer tabular-nums"
          >
            未掌握 {metrics.notMastered}
          </button>
          <button
            type="button"
            onClick={() => jumpWithMasteryFilter('uncertain')}
            className="inline-flex items-center gap-1 rounded-full border border-sem-warn/30 bg-sem-warn-soft px-2.5 py-0.5 text-[11px] font-medium text-sem-warn hover:opacity-85 cursor-pointer tabular-nums"
          >
            模糊 {metrics.uncertain}
          </button>
          <button
            type="button"
            onClick={() => jumpWithMasteryFilter('unassessed')}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer tabular-nums"
          >
            未评估 {metrics.unassessed}
          </button>
          <button
            type="button"
            onClick={() => jumpWithMasteryFilter('mastered')}
            className="inline-flex items-center gap-1 rounded-full border border-sem-ok/25 bg-sem-ok-soft px-2.5 py-0.5 text-[11px] font-medium text-sem-ok hover:opacity-85 cursor-pointer tabular-nums"
          >
            已掌握 {metrics.mastered}
          </button>
        </div>
      </section>

      {/* Metrics Strip */}
      <section className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface p-4 space-y-2">
          <div className="text-xs text-muted-foreground">知识点掌握进度</div>
          <div className="text-2xl font-semibold tabular-nums">
            {metrics.mastered}
            <span className="text-sm font-normal text-muted-foreground"> / {metrics.total}</span>
          </div>
          <Progress value={metrics.pct} indicatorClassName="bg-sem-ok" />
        </div>

        <button
          type="button"
          onClick={() => navigate({ view: 'flashcards' })}
          className="rounded-xl border border-border bg-surface p-4 text-left hover:border-primary/50 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>今日到期记忆卡</span>
            <Sparkles className="h-3.5 w-3.5 text-primary" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-primary tabular-nums">
            {dueFsrsCards.length}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">基于 FSRS 遗忘曲线</div>
        </button>

        <button
          type="button"
          onClick={() => navigate({ view: 'errors' })}
          className="rounded-xl border border-border bg-surface p-4 text-left hover:border-sem-core/50 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>未攻克错题/蒙对</span>
            <AlertOctagon className="h-3.5 w-3.5 text-sem-core" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-sem-core tabular-nums">
            {metrics.unresolvedWrong}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">点击打包专项重刷</div>
        </button>

        <button
          type="button"
          onClick={() => navigate({ view: 'graph' })}
          className="rounded-xl border border-border bg-surface p-4 text-left hover:border-primary/50 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>模考最高得分率</span>
            <Network className="h-3.5 w-3.5 text-muted-foreground" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums">
            {metrics.bestScore !== null ? `${metrics.bestScore}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {examAttempts.length > 0 ? `已完成 ${examAttempts.length} 场测验` : '尚未完成模考'}
          </div>
        </button>
      </section>

      {/* Modules & Exams Two-Column Overview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">课程讲义章节</h2>
          <div className="space-y-3">
            {activeCourse.modules.map((mod) => {
              const mastered = mod.conceptIds.filter(
                (id) => getConceptStatus(id) === 'mastered',
              ).length;
              const pct =
                mod.conceptIds.length > 0
                  ? Math.round((mastered / mod.conceptIds.length) * 100)
                  : 0;
              return (
                <button
                  key={mod.meta.id}
                  type="button"
                  onClick={() => navigate({ view: 'module', moduleId: mod.meta.id })}
                  className="group w-full rounded-xl border border-border bg-surface p-4 text-left hover:border-primary/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        {mod.meta.week && <Badge variant="primary">Week {mod.meta.week}</Badge>}
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {mod.conceptIds.length} 个核心知识点 · 约 {mod.meta.estimatedMinutes} 分钟
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-sm font-semibold text-foreground group-hover:text-primary">
                        {mod.meta.title.en}
                      </h3>
                      <p className="text-xs text-muted-foreground">{mod.meta.title.zh}</p>
                    </div>
                    <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                  </div>
                  <div className="mt-3 flex items-center gap-3">
                    <Progress value={pct} indicatorClassName="bg-sem-ok" className="flex-1" />
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      {mastered}/{mod.conceptIds.length}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">模拟考试与练习册</h2>
          <div className="space-y-3">
            {activeCourse.exams.map((exam) => (
              <button
                key={exam.id}
                type="button"
                onClick={() => navigate({ view: 'exam', examId: exam.id })}
                className="group w-full rounded-xl border border-border bg-surface p-4 text-left hover:border-primary/50 transition-colors cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="default" className="tabular-nums">
                        {exam.questions.length} 题 · {exam.totalMarks} 分
                      </Badge>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        限时 {exam.timeLimitMinutes} 分钟
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-semibold text-foreground group-hover:text-primary">
                      {exam.title}
                    </h3>
                    {exam.subtitle && (
                      <p className="mt-0.5 text-xs text-muted-foreground">{exam.subtitle}</p>
                    )}
                  </div>
                  <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Bilingual Glossary Index */}
      {Object.keys(activeCourse.glossary).length > 0 && (
        <section className="rounded-xl border border-border bg-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-subtle/50 px-5 py-3">
            <h2 className="text-sm font-semibold text-foreground">
              英中核心术语速查表（点击直达知识溯源抽屉）
            </h2>
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="text"
                value={glossaryQuery}
                onChange={(e) => setGlossaryQuery(e.target.value)}
                placeholder="筛选术语..."
                className="h-7 w-44 rounded-md border border-border bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>
          <div className="divide-y divide-border">
            {glossaryList.length === 0 ? (
              <div className="px-5 py-6 text-center text-xs text-muted-foreground">
                未找到匹配的术语。
              </div>
            ) : (
              glossaryList.map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-3 text-xs hover:bg-surface-subtle/40"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-foreground">{entry.en}</span>
                    <span className="mx-1.5 text-muted-foreground">/</span>
                    <span className="font-medium text-foreground/90">{entry.zh}</span>
                    <p className="mt-0.5 text-muted-foreground line-clamp-1">{entry.shortDefZh}</p>
                  </div>
                  {entry.conceptId && activeCourse.concepts[entry.conceptId] && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => openConceptDrawer(entry.conceptId!)}
                      className="shrink-0 self-start sm:self-center text-primary"
                    >
                      预览知识卡
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </div>
  );
}
