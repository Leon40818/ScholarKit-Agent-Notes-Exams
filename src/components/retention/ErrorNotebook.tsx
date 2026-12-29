import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  Layers,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { CompiledQuestion, MasteryStatus } from '@schema/index';
import { listAiMemories, type AiMemoryRecord } from '@/engine/db';
import { AI_MEMORY_CHANGE_EVENT, AI_WORKSPACE_RELOAD_EVENT } from '@/engine/ai-store';
import {
  LOCAL_SNAPSHOT_HYDRATE_EVENT,
  getLastHydratedLocalSnapshot,
  isLocalFileOnlyActive,
} from '@/engine/local-file-mount';
import { useStudy } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { RichHtml } from '@/components/study/RichHtml';
import { MASTERY_LEVELS, type AssessedMasteryStatus } from '@/lib/mastery';
import {
  aggregateWeakConcepts,
  type WeakConceptReason,
} from '@/lib/weakness-engine';
import { cn } from '@/lib/utils';

type NotebookTab = 'errors' | 'weak_concepts';

const WEAK_REASON_META: Record<
  WeakConceptReason,
  { label: string; badgeVariant: 'core' | 'warn' | 'primary' | 'neutral' }
> = {
  ai_misconception: { label: 'AI 盲区', badgeVariant: 'core' },
  ai_repeat_ask: { label: '高频追问', badgeVariant: 'warn' },
  low_mastery: { label: '低熟练度', badgeVariant: 'neutral' },
  unresolved_wrong: { label: '错题关联', badgeVariant: 'core' },
};

const WEAK_REASON_ORDER: readonly WeakConceptReason[] = [
  'ai_misconception',
  'ai_repeat_ask',
  'low_mastery',
  'unresolved_wrong',
];

export function ErrorNotebook() {
  const {
    activeCourse,
    conceptProgress,
    wrongItems,
    fsrsCards,
    setConceptMastery,
    resolveConceptWeakness,
    toggleWrongResolved,
    openConceptDrawer,
    openAiTutor,
    openExportCenter,
    navigate,
    showToast,
  } = useStudy();

  const [activeTab, setActiveTab] = useState<NotebookTab>('errors');
  const [selectedReasons, setSelectedReasons] = useState<WeakConceptReason[]>([]);
  const [aiMemories, setAiMemories] = useState<AiMemoryRecord[]>([]);

  // Keep AI memories strictly live for weak-concept aggregation
  useEffect(() => {
    let cancelled = false;
    const courseId = activeCourse.meta.id;

    const loadMemories = async () => {
      if (isLocalFileOnlyActive()) {
        const snap = getLastHydratedLocalSnapshot();
        if (!cancelled) {
          setAiMemories(
            (snap?.aiMemories ?? []).filter((m) => m.courseId === courseId),
          );
        }
        return;
      }
      try {
        const list = await listAiMemories(courseId);
        if (!cancelled) setAiMemories(list);
      } catch {
        if (!cancelled) setAiMemories([]);
      }
    };

    void loadMemories();

    const onChange = () => {
      void loadMemories();
    };
    window.addEventListener(AI_MEMORY_CHANGE_EVENT, onChange);
    window.addEventListener(AI_WORKSPACE_RELOAD_EVENT, onChange);
    window.addEventListener(LOCAL_SNAPSHOT_HYDRATE_EVENT, onChange);
    return () => {
      cancelled = true;
      window.removeEventListener(AI_MEMORY_CHANGE_EVENT, onChange);
      window.removeEventListener(AI_WORKSPACE_RELOAD_EVENT, onChange);
      window.removeEventListener(LOCAL_SNAPSHOT_HYDRATE_EVENT, onChange);
    };
  }, [activeCourse.meta.id]);

  // Reset reason filters when switching course
  useEffect(() => {
    setSelectedReasons([]);
  }, [activeCourse.meta.id]);

  const questionLookup = useMemo(() => {
    const map = new Map<string, { examId: string; examTitle: string; question: CompiledQuestion }>();
    for (const exam of activeCourse.exams) {
      for (const q of exam.questions) {
        map.set(`${exam.id}:${q.id}`, { examId: exam.id, examTitle: exam.title, question: q });
      }
    }
    return map;
  }, [activeCourse.exams]);

  const activeItems = wrongItems.filter((w) => !w.resolved);
  const resolvedItems = wrongItems.filter((w) => w.resolved);

  const weakAggregation = useMemo(
    () =>
      aggregateWeakConcepts(activeCourse, {
        conceptProgress,
        wrongItems,
        aiMemories,
        fsrsCards,
      }),
    [activeCourse, conceptProgress, wrongItems, aiMemories, fsrsCards],
  );

  const filteredWeakEntries = useMemo(() => {
    if (selectedReasons.length === 0) return weakAggregation.entries;
    const reasonSet = new Set(selectedReasons);
    return weakAggregation.entries.filter((entry) =>
      entry.reasons.some((r) => reasonSet.has(r)),
    );
  }, [weakAggregation.entries, selectedReasons]);

  const toggleReasonFilter = (reason: WeakConceptReason, checked: boolean) => {
    setSelectedReasons((prev) =>
      checked
        ? prev.includes(reason)
          ? prev
          : [...prev, reason]
        : prev.filter((r) => r !== reason),
    );
  };

  const launchWrongDrill = () => {
    const qs: CompiledQuestion[] = [];
    for (const item of activeItems) {
      const found = questionLookup.get(`${item.examId}:${item.questionId}`);
      if (found) qs.push(found.question);
    }
    if (qs.length === 0) return;
    navigate({
      view: 'exam',
      examId: activeItems[0].examId,
      customTitle: `错题本专项穿插重刷 (${qs.length} 题)`,
      customQuestions: qs,
    });
  };

  const launchAiDrillFromErrors = () => {
    if (activeItems.length === 0) return;
    const wrongItemIds = activeItems.map((w) => w.id);
    const conceptIds = Array.from(new Set(activeItems.flatMap((w) => w.conceptIds)));
    openAiTutor({
      wrongItemIds,
      conceptIds,
      promptModeId: 'drill_from_errors',
      sourceLabel: '错题变式补题',
      promptPreset:
        '请基于我当前的错题记录与薄弱知识点，为我针对性补充 5 道高质量变式练习题（不照搬原题干，先出题再在文末附逐项解析与易错点对照）。',
      autoSubmit: true,
    });
  };

  const launchFocusedWeakFlashcards = () => {
    const targetIds = (
      filteredWeakEntries.length > 0 ? filteredWeakEntries : weakAggregation.entries
    ).map((e) => e.conceptId);
    if (targetIds.length === 0) {
      navigate({ view: 'flashcards' });
      return;
    }
    navigate({
      view: 'flashcards',
      conceptIds: targetIds,
      scopeLabel: `薄弱知识点定向强化 (${targetIds.length} 项)`,
    });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-sem-core">
            <AlertOctagon className="h-4 w-4" strokeWidth={1.75} />
            智能错题与薄弱知识点攻克中心
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">错题与薄弱本</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {activeTab === 'errors'
              ? '自动汇总模拟卷中答错以及标记为「蒙的」的题目，支持一键打包穿插重刷或交由 AI 变式补题。'
              : '自动融合 AI 盲区记忆、高频追问、低熟练度评分与未攻克错题，精准定位考前最值得投入的薄弱知识点。'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeTab === 'errors' ? (
            <>
              {activeItems.length > 0 && (
                <>
                  <Button
                    variant="outline"
                    data-testid="error-ai-drill-btn"
                    onClick={launchAiDrillFromErrors}
                  >
                    <Sparkles className="h-4 w-4" strokeWidth={1.75} />
                    AI 基于错题补充出题
                  </Button>
                  <Button variant="default" onClick={launchWrongDrill}>
                    <RotateCcw className="h-4 w-4" strokeWidth={1.75} />
                    一键重刷未攻克错题 ({activeItems.length})
                  </Button>
                </>
              )}
              {wrongItems.length > 0 && (
                <Button
                  variant="outline"
                  data-testid="error-export-ai-btn"
                  onClick={() => openExportCenter('ai_pack')}
                >
                  <Download className="h-4 w-4" strokeWidth={1.75} />
                  导出错题给外部 AI
                </Button>
              )}
            </>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={() => openExportCenter('ai_pack')}
              >
                <Download className="h-4 w-4" strokeWidth={1.75} />
                导出薄弱点给外部 AI
              </Button>
              <Button
                variant="default"
                data-testid="weak-concepts-fsrs-cta"
                disabled={weakAggregation.totalCount === 0}
                onClick={launchFocusedWeakFlashcards}
              >
                <Layers className="h-4 w-4" strokeWidth={1.75} />
                定向闪卡强化
                {filteredWeakEntries.length > 0 ? ` (${filteredWeakEntries.length})` : ''}
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Dual-Tab Workspace Switcher */}
      <div
        role="tablist"
        aria-label="错题本与薄弱知识点本切换"
        data-testid="error-notebook-tabs"
        className="inline-flex rounded-lg border border-border bg-surface-subtle p-1 text-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'errors'}
          data-testid="tab-error-items"
          onClick={() => setActiveTab('errors')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer tabular-nums',
            activeTab === 'errors'
              ? 'bg-surface text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <AlertOctagon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>错题本</span>
          <span className="rounded-full bg-surface-subtle px-1.5 py-0.2 font-mono text-[10.5px] text-muted-foreground">
            {activeItems.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'weak_concepts'}
          data-testid="tab-weak-concepts"
          onClick={() => setActiveTab('weak_concepts')}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer tabular-nums',
            activeTab === 'weak_concepts'
              ? 'bg-surface text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>薄弱知识点本</span>
          <span className="rounded-full bg-surface-subtle px-1.5 py-0.2 font-mono text-[10.5px] text-muted-foreground">
            {weakAggregation.totalCount}
          </span>
        </button>
      </div>

      {/* TAB 1: Wrong Items */}
      {activeTab === 'errors' && (
        wrongItems.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface p-10 text-center space-y-3">
            <CheckCircle2 className="mx-auto h-10 w-10 text-sem-ok" strokeWidth={1.75} />
            <h2 className="text-base font-semibold">目前还没有错题记录</h2>
            <p className="text-sm text-muted-foreground">
              去完成一套随堂练习或全真模考吧！答错或标记「蒙的」的题目都会自动归档到这里。
            </p>
            {activeCourse.exams[0] && (
              <Button
                variant="soft"
                onClick={() => navigate({ view: 'exam', examId: activeCourse.exams[0].id })}
              >
                前往模拟练习卷
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {activeItems.map((item) => {
              const entry = questionLookup.get(`${item.examId}:${item.questionId}`);
              if (!entry) return null;
              return (
                <article
                  key={item.id}
                  className="rounded-xl border border-border border-l-[3.5px] border-l-sem-core bg-surface p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-primary">
                        {entry.question.id.toUpperCase()}
                      </span>
                      <span className="text-xs text-muted-foreground">{entry.examTitle}</span>
                      {item.wrongCount > 0 && (
                        <Badge variant="core">答错 {item.wrongCount} 次</Badge>
                      )}
                      {item.lowConfidenceCount > 0 && (
                        <Badge variant="warn">蒙对/犹豫 {item.lowConfidenceCount} 次</Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          navigate({
                            view: 'exam',
                            examId: entry.examId,
                            questionId: entry.question.id,
                          })
                        }
                      >
                        去重做
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => void toggleWrongResolved(item.id, true)}
                      >
                        标记已攻克
                      </Button>
                    </div>
                  </div>

                  <RichHtml html={entry.question.stemHtml} className="text-sm" />

                  <details className="rounded-lg border border-border bg-surface-subtle/60 px-3.5 py-2">
                    <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                      查看参考解析与原知识点
                    </summary>
                    <div className="mt-2.5 space-y-2 border-t border-border/60 pt-2.5">
                      <RichHtml html={entry.question.explanationHtml} className="text-xs" />
                      <div className="flex flex-wrap gap-1.5">
                        {entry.question.conceptIds.map((cid) => (
                          <Button
                            key={cid}
                            size="xs"
                            variant="ghost"
                            onClick={() => openConceptDrawer(cid)}
                          >
                            <BookOpen className="h-3 w-3" strokeWidth={1.75} />
                            {activeCourse.concepts[cid]?.concept.titleZh ?? cid}
                          </Button>
                        ))}
                      </div>
                    </div>
                  </details>
                </article>
              );
            })}

            {resolvedItems.length > 0 && (
              <details className="rounded-xl border border-border bg-surface-subtle/40 p-4">
                <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">
                  已攻克的错题归档（{resolvedItems.length}）
                </summary>
                <div className="mt-3 space-y-2">
                  {resolvedItems.map((item) => {
                    const entry = questionLookup.get(`${item.examId}:${item.questionId}`);
                    if (!entry) return null;
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between rounded-lg border border-border bg-surface px-3.5 py-2 text-xs"
                      >
                        <span className="truncate">
                          <strong className="font-mono">{entry.question.id.toUpperCase()}</strong> ·{' '}
                          {entry.question.stemPlain.slice(0, 75)}…
                        </span>
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => void toggleWrongResolved(item.id, false)}
                        >
                          重新激活
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </div>
        )
      )}

      {/* TAB 2: Weak Concepts Notebook */}
      {activeTab === 'weak_concepts' && (
        <div className="space-y-4">
          {/* Orthogonal Reason Filters */}
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-muted-foreground">
                按归因筛选:
              </span>
              {WEAK_REASON_ORDER.map((reason) => (
                <FilterCheckbox
                  key={reason}
                  data-testid={`weak-filter-${reason}`}
                  checked={selectedReasons.includes(reason)}
                  onChange={(checked) => toggleReasonFilter(reason, checked)}
                  label={WEAK_REASON_META[reason].label}
                  count={weakAggregation.countsByReason[reason]}
                  size="sm"
                  tone="neutral"
                />
              ))}
            </div>

            {selectedReasons.length > 0 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => setSelectedReasons([])}
              >
                清除筛选
              </Button>
            )}
          </section>

          {weakAggregation.totalCount === 0 ? (
            <div className="rounded-2xl border border-border bg-surface p-10 text-center space-y-3">
              <CheckCircle2 className="mx-auto h-10 w-10 text-sem-ok" strokeWidth={1.75} />
              <h2 className="text-base font-semibold">当前暂无薄弱知识点</h2>
              <p className="text-sm text-muted-foreground">
                随着你在讲义中评估熟练度、在模考中产生错题、或在 AI 助教中提炼易错盲区与高频追问，薄弱知识点会自动汇总到这里并联动 FSRS 加权复习。
              </p>
            </div>
          ) : filteredWeakEntries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border-strong bg-surface-subtle/35 p-8 text-center space-y-2.5">
              <p className="text-sm font-medium text-foreground">
                当前筛选条件下没有匹配的薄弱知识点
              </p>
              <Button
                size="xs"
                variant="outline"
                onClick={() => setSelectedReasons([])}
              >
                显示全部 {weakAggregation.totalCount} 个薄弱知识点
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredWeakEntries.map((entry) => {
                const handleMasteryClick = (target: AssessedMasteryStatus) => {
                  const next: MasteryStatus =
                    entry.masteryStatus === target ? 'unassessed' : target;
                  void setConceptMastery(entry.conceptId, next);
                };

                return (
                  <article
                    key={entry.conceptId}
                    data-testid="weak-concept-card"
                    data-concept-id={entry.conceptId}
                    className="rounded-xl border border-border border-l-[3.5px] border-l-sem-warn bg-surface p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="neutral">{entry.moduleTitleZh}</Badge>
                          <span className="inline-flex items-center rounded-full border border-border-strong bg-surface-subtle px-2 py-0.5 font-mono text-[10.5px] font-semibold text-foreground tabular-nums">
                            严重度 {entry.severityScore}
                          </span>
                          {entry.reasons.map((r) => (
                            <Badge key={r} variant={WEAK_REASON_META[r].badgeVariant}>
                              {WEAK_REASON_META[r].label}
                            </Badge>
                          ))}
                          {entry.reasons.length === 0 && (
                            <Badge variant="warn">手动标记</Badge>
                          )}
                        </div>

                        <h3 className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm font-semibold text-foreground">
                          <span>{entry.titleZh}</span>
                          <span className="text-xs font-normal text-muted-foreground">
                            {entry.titleEn}
                          </span>
                        </h3>
                      </div>

                      {/* Inline 1–5 Mastery Quick Rating */}
                      <div
                        role="group"
                        aria-label={`调整 ${entry.titleZh} 熟练度`}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border bg-surface-subtle p-0.5 text-[11px]"
                      >
                        <span className="px-1 text-[10px] font-medium text-muted-foreground">
                          熟练度
                        </span>
                        {MASTERY_LEVELS.map((item) => {
                          const active = entry.masteryStatus === item.status;
                          return (
                            <button
                              key={item.status}
                              type="button"
                              aria-pressed={active}
                              onClick={() => handleMasteryClick(item.status)}
                              title={
                                active
                                  ? `${item.desc}，再次点击重置为未评估`
                                  : `${item.desc}（点击切换熟练度）`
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
                    </div>

                    {/* Attribution Summaries + Quantitative Badges */}
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {entry.aiAskCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-subtle/70 px-2 py-0.5 text-[11px] tabular-nums">
                          <MessageSquare className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                          追问 {entry.aiAskCount} 次
                        </span>
                      )}
                      {entry.unresolvedWrongCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-sem-core/30 bg-sem-core-soft/45 px-2 py-0.5 text-[11px] text-sem-core tabular-nums">
                          <AlertOctagon className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                          未攻克错题 {entry.unresolvedWrongCount} 次
                        </span>
                      )}
                      {entry.maxPriorityBoost > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-sem-warn/35 bg-sem-warn-soft/50 px-2 py-0.5 text-[11px] text-sem-warn tabular-nums">
                          <Zap className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                          FSRS 优先强化 +{entry.maxPriorityBoost}
                        </span>
                      )}
                    </div>

                    {entry.reasonSummaries.length > 0 && (
                      <ul className="space-y-0.5 text-xs leading-relaxed text-muted-foreground">
                        {entry.reasonSummaries.map((summary, i) => (
                          <li key={i} className="flex items-baseline gap-1.5">
                            <span
                              aria-hidden="true"
                              className="inline-block h-1 w-1 shrink-0 rounded-full bg-border-strong translate-y-[-2px]"
                            />
                            <span className="min-w-0 break-words">{summary}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* Quiet Action Row */}
                    <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-border/60 pt-2.5">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => openConceptDrawer(entry.conceptId)}
                      >
                        <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                        查看知识卡
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          openAiTutor({
                            conceptId: entry.conceptId,
                            promptModeId: 'socratic_guide',
                            sourceLabel: `靶向攻克 · ${entry.titleZh}`,
                            promptPreset: `请针对我的薄弱知识点「${entry.titleZh}（${entry.titleEn}）」进行靶向诊断与苏格拉底式引导：先帮我定位最容易混淆的误区，再出 1 道检验题确认我真正掌握。`,
                          })
                        }
                      >
                        <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                        AI 靶向攻克
                      </Button>
                      <Button
                        size="xs"
                        variant="ghost"
                        data-testid={`weak-resolve-btn-${entry.conceptId}`}
                        onClick={() => {
                          void resolveConceptWeakness(entry.conceptId);
                          showToast(`已将「${entry.titleZh}」的薄弱信号标为已攻克`);
                        }}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                        标为已攻克
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
