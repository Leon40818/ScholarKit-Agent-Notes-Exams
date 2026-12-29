import React from 'react';
import {
  AlertOctagon,
  BookOpen,
  CheckCircle2,
  Download,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { CompiledQuestion } from '@schema/index';
import { useStudy } from '@/engine/study-context';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RichHtml } from '@/components/study/RichHtml';

export function ErrorNotebook() {
  const {
    activeCourse,
    wrongItems,
    toggleWrongResolved,
    openConceptDrawer,
    openAiTutor,
    openExportCenter,
    navigate,
  } = useStudy();

  const questionLookup = React.useMemo(() => {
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

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-12">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-sem-core">
            <AlertOctagon className="h-4 w-4" />
            智能错题与低置信度薄弱本
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">错题攻克中心</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            自动汇总模拟卷中答错以及标记为「蒙的」的题目，避免虚假熟练感，支持一键打包穿插重刷或交由 AI 变式补题。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
        </div>
      </div>

      {wrongItems.length === 0 ? (
        <div className="rounded-2xl border border-border bg-surface p-10 text-center space-y-3">
          <CheckCircle2 className="mx-auto h-10 w-10 text-sem-ok" />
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
                          <BookOpen className="h-3 w-3" />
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
      )}
    </div>
  );
}
