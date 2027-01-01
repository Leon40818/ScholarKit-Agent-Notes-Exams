import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ClipboardCopy,
  FileCheck2,
  ListChecks,
  Network,
  RefreshCw,
  Settings,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { streamAiChat } from '@/engine/ai-client';
import {
  AI_CONFIG_CHANGE_EVENT,
  getActiveAiProfile,
  isProfileReady,
  loadAiConfig,
  type AiConfigState,
} from '@/engine/ai-config';
import { useStudy } from '@/engine/study-context';
import { Button } from '@/components/ui/button';
import { SegmentedControl, type SegmentedControlItem } from '@/components/ui/segmented-control';
import { useI18n } from '@/lib/i18n';
import { getLocalDateKey } from '@/lib/learning-analytics';
import {
  buildAiStudyPlanPrompt,
  buildDeterministicStudyPlan,
  deletePersistedAiStudyPlan,
  loadDailyPlanCheckoffs,
  loadDailyPlanCheckoffsSync,
  loadPersistedAiStudyPlan,
  loadPersistedAiStudyPlanSync,
  saveDailyPlanCheckoffs,
  savePersistedAiStudyPlan,
  splitMarkdownTableRow,
  splitTextByStudyPlanActionTokens,
  studyPlanActionToAppRoute,
  type DeterministicStudyPlan,
  type PersistedAiStudyPlan,
  type StudyPlanActionTarget,
  type StudyPlanActionValidationContext,
} from '@/lib/study-planner';
import { cn } from '@/lib/utils';

type PlannerMode = 'rule' | 'ai';

async function copyPlainText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

function getActionCategoryIcon(kind: StudyPlanActionTarget['kind']) {
  switch (kind) {
    case 'flashcards':
      return <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
    case 'errors':
      return <AlertOctagon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
    case 'module':
      return <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
    case 'exam':
      return <FileCheck2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
    case 'graph':
      return <Network className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
    default:
      return <ArrowRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />;
  }
}

/**
 * Renders inline bold (`**text**`), inline code (`` `code` ``), and whitelisted
 * `[[action:...|label]]` buttons safely as pure React nodes (zero `dangerouslySetInnerHTML`).
 */
function renderPlanInlineNodes(
  text: string,
  validation: StudyPlanActionValidationContext,
  onTriggerAction: (target: StudyPlanActionTarget) => void,
  keyPrefix: string,
): React.ReactNode[] {
  const segments = splitTextByStudyPlanActionTokens(text, validation);
  const out: React.ReactNode[] = [];

  segments.forEach((seg, segIdx) => {
    if (seg.kind === 'action') {
      const { token } = seg;
      out.push(
        <button
          key={`${keyPrefix}-act-${segIdx}`}
          type="button"
          data-testid={`ai-plan-action-${token.target.kind}`}
          onClick={() => onTriggerAction(token.target)}
          className="mx-0.5 my-0.5 inline-flex h-7 items-center gap-1 rounded-md border border-primary/35 bg-primary-soft/75 px-2 text-xs font-medium text-primary align-middle transition-colors hover:bg-primary hover:text-primary-foreground cursor-pointer"
        >
          {getActionCategoryIcon(token.target.kind)}
          <span>{token.label}</span>
          <ArrowRight className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        </button>,
      );
      return;
    }

    // Format **bold** and `code` inside plain text segments
    const inlineParts = seg.text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g);
    inlineParts.forEach((part, pIdx) => {
      if (!part) return;
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        out.push(
          <strong key={`${keyPrefix}-b-${segIdx}-${pIdx}`} className="font-semibold text-foreground">
            {part.slice(2, -2)}
          </strong>,
        );
      } else if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        out.push(
          <code
            key={`${keyPrefix}-c-${segIdx}-${pIdx}`}
            className="rounded bg-surface-subtle px-1 py-0.5 font-mono text-[11.5px] text-primary"
          >
            {part.slice(1, -1)}
          </code>,
        );
      } else {
        out.push(<React.Fragment key={`${keyPrefix}-t-${segIdx}-${pIdx}`}>{part}</React.Fragment>);
      }
    });
  });

  return out;
}

interface AiPlanMarkdownViewProps {
  markdown: string;
  validation: StudyPlanActionValidationContext;
  onTriggerAction: (target: StudyPlanActionTarget) => void;
}

/**
 * Lightweight, strictly safe Markdown renderer tailored for AI Study Plans:
 * supports headings, ordered/unordered lists, tables, blockquotes, paragraphs,
 * and live clickable `[[action:...]]` buttons without ever injecting raw HTML.
 */
function AiPlanMarkdownView({
  markdown,
  validation,
  onTriggerAction,
}: AiPlanMarkdownViewProps) {
  const blocks = useMemo(() => {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n');
    const nodes: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Skip fenced code delimiters gently if model wrapped something
      if (trimmed.startsWith('```')) {
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        if (codeLines.length > 0) {
          nodes.push(
            <pre
              key={`pre-${i}`}
              className="overflow-x-auto rounded-lg border border-border/70 bg-surface-subtle px-3 py-2 font-mono text-xs text-foreground/90"
            >
              {codeLines.join('\n')}
            </pre>,
          );
        }
        continue;
      }

      // Heading (# / ## / ###)
      const hMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
      if (hMatch) {
        const level = hMatch[1].length;
        const content = hMatch[2].trim();
        nodes.push(
          <h4
            key={`h-${i}`}
            className={cn(
              'font-semibold tracking-tight text-foreground',
              level <= 2
                ? 'mt-4 first:mt-0 border-b border-border/60 pb-1.5 text-sm'
                : 'mt-3 text-xs uppercase tracking-wide text-muted-foreground',
            )}
          >
            {renderPlanInlineNodes(content, validation, onTriggerAction, `h-${i}`)}
          </h4>,
        );
        i++;
        continue;
      }

      // Markdown Table
      if (
        trimmed.includes('|') &&
        i + 1 < lines.length &&
        /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
      ) {
        const headers = splitMarkdownTableRow(line);
        i += 2;
        const bodyRows: string[][] = [];
        while (i < lines.length && lines[i].trim().includes('|') && !lines[i].trim().startsWith('#')) {
          bodyRows.push(splitMarkdownTableRow(lines[i]));
          i++;
        }
        nodes.push(
          <div key={`tbl-${i}`} className="overflow-x-auto rounded-lg border border-border/75">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-surface-subtle/75 text-muted-foreground">
                <tr>
                  {headers.map((cell, cIdx) => (
                    <th key={cIdx} className="border-b border-border/70 px-2.5 py-2 font-semibold">
                      {renderPlanInlineNodes(cell, validation, onTriggerAction, `th-${i}-${cIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {bodyRows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-surface-subtle/40">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-2.5 py-2 align-top text-foreground/90">
                        {renderPlanInlineNodes(
                          cell,
                          validation,
                          onTriggerAction,
                          `td-${i}-${rIdx}-${cIdx}`,
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }

      // Blockquote
      if (trimmed.startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        nodes.push(
          <blockquote
            key={`q-${i}`}
            className="border-l-2 border-primary/50 pl-3 text-xs leading-relaxed text-muted-foreground"
          >
            {renderPlanInlineNodes(quoteLines.join(' '), validation, onTriggerAction, `q-${i}`)}
          </blockquote>,
        );
        continue;
      }

      // Unordered list
      if (/^[-*+]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
          i++;
        }
        nodes.push(
          <ul key={`ul-${i}`} className="space-y-1.5 pl-4 text-xs leading-relaxed text-foreground/90 list-disc">
            {items.map((itemText, idx) => (
              <li key={idx}>
                {renderPlanInlineNodes(itemText, validation, onTriggerAction, `ul-${i}-${idx}`)}
              </li>
            ))}
          </ul>,
        );
        continue;
      }

      // Ordered list
      if (/^\d+[.)]\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
          i++;
        }
        nodes.push(
          <ol
            key={`ol-${i}`}
            className="space-y-1.5 pl-4 text-xs leading-relaxed text-foreground/90 list-decimal"
          >
            {items.map((itemText, idx) => (
              <li key={idx}>
                {renderPlanInlineNodes(itemText, validation, onTriggerAction, `ol-${i}-${idx}`)}
              </li>
            ))}
          </ol>,
        );
        continue;
      }

      // Paragraph
      const paraLines: string[] = [trimmed];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4}\s+|[-*+]\s+|\d+[.)]\s+|>\s?|```)/.test(lines[i].trim())
      ) {
        paraLines.push(lines[i].trim());
        i++;
      }
      nodes.push(
        <p key={`p-${i}`} className="text-xs leading-relaxed text-foreground/90">
          {renderPlanInlineNodes(paraLines.join(' '), validation, onTriggerAction, `p-${i}`)}
        </p>,
      );
    }

    return nodes;
  }, [markdown, validation, onTriggerAction]);

  return (
    <div data-testid="study-plan-ai-markdown" className="space-y-3">
      {blocks}
    </div>
  );
}

export interface StudyPlanPanelProps {
  /** Optional precomputed deterministic plan shared with `ExamUrgencyHeroPanel`. */
  plan?: DeterministicStudyPlan;
  className?: string;
}

/**
 * Dual-mode Today & 7-Day Study Plan Panel (Contract C12 de-carded hairline surface):
 * - Physical `<SegmentedControl>` switching between Rule Plan and pinned AI Plan
 * - Rule Plan: daily checkoff list with one-click in-app routes + collapsible 7-day rhythm bar
 * - AI Plan: persisted per-course plan rendered inline with live `[[action:...]]` buttons,
 *   in-place `streamAiChat` generation, and zero-key fallback (Copy Prompt + Configure AI)
 */
export function StudyPlanPanel({ plan: externalPlan, className }: StudyPlanPanelProps) {
  const {
    activeCourse,
    fsrsCards,
    dueFsrsCards,
    wrongItems,
    conceptProgress,
    getConceptStatus,
    examAttempts,
    dailyStudyStats,
    courseExamDateTime,
    lastVisitedModuleId,
    navigate,
    openAiSettings,
    showToast,
  } = useStudy();
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const courseId = activeCourse.meta.id;
  const todayDateKey = getLocalDateKey();

  const [plannerMode, setPlannerMode] = useState<PlannerMode>('rule');
  const [scheduleExpanded, setScheduleExpanded] = useState<boolean>(true);
  const [checkedIds, setCheckedIds] = useState<string[]>(() =>
    loadDailyPlanCheckoffsSync(courseId, todayDateKey),
  );

  // Persisted AI plan state
  const [persistedAiPlan, setPersistedAiPlan] = useState<PersistedAiStudyPlan | null>(() =>
    loadPersistedAiStudyPlanSync(courseId),
  );
  const [streamingMarkdown, setStreamingMarkdown] = useState<string>('');
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeCourseIdRef = useRef<string>(courseId);
  activeCourseIdRef.current = courseId;
  const mountedRef = useRef<boolean>(true);
  const manualStopRef = useRef<boolean>(false);

  // Reactive AI config state
  const [aiConfig, setAiConfig] = useState<AiConfigState>(() => loadAiConfig());
  useEffect(() => {
    const onConfigChange = () => setAiConfig(loadAiConfig());
    window.addEventListener(AI_CONFIG_CHANGE_EVENT, onConfigChange);
    return () => window.removeEventListener(AI_CONFIG_CHANGE_EVENT, onConfigChange);
  }, []);

  const activeProfile = useMemo(() => getActiveAiProfile(aiConfig), [aiConfig]);
  const hasReadyAiProfile = useMemo(() => isProfileReady(activeProfile), [activeProfile]);

  // Hydrate persisted checkoffs & AI plan whenever course or day changes
  useEffect(() => {
    let cancelled = false;
    setCheckedIds(loadDailyPlanCheckoffsSync(courseId, todayDateKey));
    void loadDailyPlanCheckoffs(courseId, todayDateKey).then((ids) => {
      if (!cancelled) setCheckedIds(ids);
    });
    return () => {
      cancelled = true;
    };
  }, [courseId, todayDateKey]);

  useEffect(() => {
    let cancelled = false;
    manualStopRef.current = false;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
    setStreamingMarkdown('');
    setStreamError(null);
    setPersistedAiPlan(loadPersistedAiStudyPlanSync(courseId));
    void loadPersistedAiStudyPlan(courseId).then((loaded) => {
      if (!cancelled && activeCourseIdRef.current === courseId) {
        setPersistedAiPlan(loaded);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      manualStopRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const planInput = useMemo(
    () => ({
      course: activeCourse,
      examDateTime: courseExamDateTime,
      fsrsCards,
      dueFsrsCards,
      wrongItems,
      conceptProgress,
      getConceptStatus,
      examAttempts,
      dailyStudyStats,
      lastVisitedModuleId,
      locale,
    }),
    [
      activeCourse,
      courseExamDateTime,
      fsrsCards,
      dueFsrsCards,
      wrongItems,
      conceptProgress,
      getConceptStatus,
      examAttempts,
      dailyStudyStats,
      lastVisitedModuleId,
      locale,
    ],
  );

  const plan = useMemo(
    () => externalPlan ?? buildDeterministicStudyPlan(planInput),
    [externalPlan, planInput],
  );

  const validationContext = useMemo<StudyPlanActionValidationContext>(
    () => ({
      validModuleIds: new Set(activeCourse.modules.map((m) => m.meta.id)),
      validExamIds: new Set(activeCourse.exams.map((e) => e.id)),
    }),
    [activeCourse.modules, activeCourse.exams],
  );

  const handleTriggerAction = useCallback(
    (target: StudyPlanActionTarget) => {
      navigate(studyPlanActionToAppRoute(target));
    },
    [navigate],
  );

  const checkedSet = useMemo(() => new Set(checkedIds), [checkedIds]);
  const completedTodayCount = useMemo(
    () => plan.todayItems.filter((item) => checkedSet.has(item.id)).length,
    [plan.todayItems, checkedSet],
  );

  const toggleTodayItemCheck = useCallback(
    (itemId: string) => {
      setCheckedIds((prev) => {
        const next = prev.includes(itemId)
          ? prev.filter((id) => id !== itemId)
          : [...prev, itemId];
        void saveDailyPlanCheckoffs(courseId, todayDateKey, next);
        return next;
      });
    },
    [courseId, todayDateKey],
  );

  const handleCopyPrompt = useCallback(async () => {
    const prompt = buildAiStudyPlanPrompt(planInput, plan);
    const ok = await copyPlainText(prompt.fullCopyPrompt);
    if (ok) {
      setCopiedPrompt(true);
      showToast(
        isEn
          ? 'Structured study plan prompt copied—paste into any AI assistant.'
          : '已复制结构化学习计划提示词，可直接粘贴给任意外部 AI 使用',
      );
      window.setTimeout(() => setCopiedPrompt(false), 2200);
    } else {
      showToast(isEn ? 'Could not access clipboard. Please retry.' : '剪贴板写入失败，请重试');
    }
  }, [planInput, plan, isEn, showToast]);

  const handleGenerateAiPlan = useCallback(async () => {
    if (isStreaming) return;
    if (!hasReadyAiProfile) {
      showToast(
        isEn
          ? 'No AI model configured yet. Configure one or copy the prompt for an external AI.'
          : '尚未配置可用的 AI 模型，请先配置或一键复制提示词给外部 AI',
      );
      return;
    }

    const requestCourseId = courseId;
    const prompt = buildAiStudyPlanPrompt(planInput, plan);
    const controller = new AbortController();
    manualStopRef.current = false;
    abortControllerRef.current = controller;

    setIsStreaming(true);
    setStreamError(null);
    setStreamingMarkdown('');

    const isStillCurrent = () =>
      mountedRef.current &&
      activeCourseIdRef.current === requestCourseId &&
      abortControllerRef.current === controller;

    let accumulated = '';
    try {
      const result = await streamAiChat({
        profile: activeProfile,
        useCorsProxy: aiConfig.useCorsProxy,
        corsProxyUrl: aiConfig.corsProxyUrl,
        systemPrompt: prompt.systemPrompt,
        messages: [{ role: 'user', content: prompt.userPrompt }],
        signal: controller.signal,
        onToken: (delta) => {
          accumulated += delta;
          if (isStillCurrent()) {
            setStreamingMarkdown(accumulated);
          }
        },
      });
      const finalMarkdown = (
        result.content && result.content.length >= accumulated.length
          ? result.content
          : accumulated
      ).trim();

      if (finalMarkdown && isStillCurrent()) {
        const record: PersistedAiStudyPlan = {
          courseId: requestCourseId,
          markdown: finalMarkdown,
          modelName: activeProfile.model || activeProfile.name,
          generatedAt: new Date().toISOString(),
          locale,
          ...(courseExamDateTime ? { examDateSnapshot: courseExamDateTime } : {}),
        };
        setPersistedAiPlan(record);
        setStreamingMarkdown('');
        await savePersistedAiStudyPlan(record);
        if (mountedRef.current && activeCourseIdRef.current === requestCourseId) {
          showToast(
            isEn
              ? 'AI study plan generated and pinned to overview.'
              : 'AI 定制学习计划已生成并固定到总览',
          );
        }
      }
    } catch (err) {
      const isAbort =
        controller.signal.aborted ||
        (err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message)));
      if (isAbort) {
        // Only save partial output & notify when the user explicitly clicked Stop on this same course
        if (
          manualStopRef.current &&
          mountedRef.current &&
          activeCourseIdRef.current === requestCourseId
        ) {
          if (accumulated.trim().length > 40) {
            const partialRecord: PersistedAiStudyPlan = {
              courseId: requestCourseId,
              markdown: accumulated.trim(),
              modelName: activeProfile.model || activeProfile.name,
              generatedAt: new Date().toISOString(),
              locale,
              ...(courseExamDateTime ? { examDateSnapshot: courseExamDateTime } : {}),
            };
            setPersistedAiPlan(partialRecord);
            await savePersistedAiStudyPlan(partialRecord);
          }
          setStreamingMarkdown('');
          showToast(isEn ? 'Stopped AI plan generation.' : '已停止生成 AI 学习计划');
        }
      } else if (mountedRef.current && activeCourseIdRef.current === requestCourseId) {
        const msg =
          err instanceof Error
            ? err.message
            : isEn
              ? 'Failed to generate AI study plan.'
              : '生成 AI 定制计划失败，请检查模型连接';
        setStreamError(msg);
        showToast(msg);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        manualStopRef.current = false;
        if (mountedRef.current) {
          setIsStreaming(false);
        }
      }
    }
  }, [
    isStreaming,
    hasReadyAiProfile,
    planInput,
    plan,
    activeProfile,
    aiConfig.useCorsProxy,
    aiConfig.corsProxyUrl,
    courseId,
    locale,
    courseExamDateTime,
    isEn,
    showToast,
  ]);

  const handleStopStreaming = useCallback(() => {
    manualStopRef.current = true;
    abortControllerRef.current?.abort();
  }, []);

  const handleClearAiPlan = useCallback(async () => {
    setPersistedAiPlan(null);
    setStreamingMarkdown('');
    setStreamError(null);
    await deletePersistedAiStudyPlan(courseId);
    showToast(isEn ? 'Cleared pinned AI study plan.' : '已清空固定的 AI 定制计划');
  }, [courseId, isEn, showToast]);

  const modeItems = useMemo<readonly SegmentedControlItem<PlannerMode>[]>(
    () => [
      {
        id: 'rule',
        label: isEn ? 'Smart Rule Plan' : '智能规则计划',
        icon: <ListChecks className="h-3.5 w-3.5" strokeWidth={1.75} />,
        'data-testid': 'study-plan-mode-rule',
      },
      {
        id: 'ai',
        label: isEn ? 'AI Custom Plan' : 'AI 定制计划',
        icon: <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />,
        'data-testid': 'study-plan-mode-ai',
      },
    ],
    [isEn],
  );

  const displayedAiMarkdown = isStreaming ? streamingMarkdown : persistedAiPlan?.markdown ?? '';

  return (
    <section
      data-testid="study-plan-panel"
      className={cn('border-y border-border/75 py-5 space-y-4', className)}
    >
      {/* Panel Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              {isEn ? 'Today & 7-Day Study Plan' : '今日与近 7 天学习计划'}
            </h2>
            <span
              data-testid="study-plan-regime-badge"
              className={cn(
                'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium',
                plan.regime === 'final_sprint'
                  ? 'border-sem-core/25 bg-sem-core-soft text-sem-core'
                  : plan.regime === 'pre_exam_push'
                    ? 'border-sem-warn/35 bg-sem-warn-soft text-amber-800 dark:text-sem-warn'
                    : 'border-primary/20 bg-primary-soft text-primary',
              )}
            >
              {plan.regimeLabel}
            </span>
            {plannerMode === 'rule' && plan.todayItems.length > 0 && (
              <span
                data-testid="study-plan-progress-count"
                className="text-xs text-muted-foreground tabular-nums"
              >
                {isEn
                  ? `${completedTodayCount}/${plan.todayItems.length} done · ~${plan.quota.dailyEstimatedMinutes}m`
                  : `今日已完成 ${completedTodayCount}/${plan.todayItems.length} · 预计 ${plan.quota.dailyEstimatedMinutes} 分钟`}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{plan.regimeAdvice}</p>
        </div>

        <SegmentedControl
          items={modeItems}
          value={plannerMode}
          onChange={setPlannerMode}
          ariaLabel={isEn ? 'Study plan mode' : '学习计划模式切换'}
          data-testid="study-plan-mode-switcher"
        />
      </div>

      {/* MODE 1: Deterministic Rule Plan */}
      {plannerMode === 'rule' ? (
        <div data-testid="study-plan-rule-view" className="space-y-4">
          {/* Today Actionable Checklist (flat hairline rows, zero card soup) */}
          <div className="divide-y divide-border/65 border-t border-border/65">
            {plan.todayItems.map((item) => {
              const checked = checkedSet.has(item.id);
              return (
                <div
                  key={item.id}
                  data-testid={`study-plan-today-item-${item.id}`}
                  className={cn(
                    'flex flex-col gap-2.5 py-3 transition-opacity sm:flex-row sm:items-center sm:justify-between',
                    checked && 'opacity-65',
                  )}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      aria-label={
                        checked
                          ? isEn
                            ? `Mark "${item.title}" incomplete`
                            : `取消完成「${item.title}」`
                          : isEn
                            ? `Mark "${item.title}" done`
                            : `勾选完成「${item.title}」`
                      }
                      data-testid={`study-plan-check-${item.id}`}
                      onClick={() => toggleTodayItemCheck(item.id)}
                      className={cn(
                        'mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer',
                        checked
                          ? 'text-sem-ok'
                          : 'text-muted-foreground hover:text-primary',
                      )}
                    >
                      {checked ? (
                        <CheckCircle2 className="h-4.5 w-4.5" strokeWidth={1.75} />
                      ) : (
                        <Circle className="h-4.5 w-4.5" strokeWidth={1.75} />
                      )}
                    </button>

                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'text-sm font-medium text-foreground',
                            checked && 'line-through text-muted-foreground',
                          )}
                        >
                          {item.title}
                        </span>
                        <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                          {isEn ? `~${item.estimatedMinutes} min` : `约 ${item.estimatedMinutes} 分钟`}
                        </span>
                        {item.priority === 'high' && !checked && (
                          <span className="rounded bg-sem-core-soft px-1.5 py-0.5 text-[10px] font-semibold text-sem-core">
                            {isEn ? 'Priority' : '优先'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed text-muted-foreground">{item.reason}</p>
                    </div>
                  </div>

                  <div className="pl-8 sm:pl-0 shrink-0">
                    <Button
                      size="xs"
                      variant={item.priority === 'high' && !checked ? 'soft' : 'outline'}
                      data-testid={`study-plan-go-${item.id}`}
                      onClick={() => handleTriggerAction(item.actionTarget)}
                      className="h-7 px-2.5 text-xs"
                    >
                      {getActionCategoryIcon(item.actionTarget.kind)}
                      <span>{item.actionLabel}</span>
                      <ArrowRight className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 7-Day Dynamic Schedule Bar (D+0 .. D+6) */}
          <div className="border-t border-border/65 pt-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="study-plan-7day-toggle"
                onClick={() => setScheduleExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground hover:text-primary transition-colors cursor-pointer"
              >
                <CalendarDays className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                <span>{isEn ? '7-Day Dynamic Rhythm (D+0 – D+6)' : '近 7 天动态复习节奏'}</span>
                {scheduleExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                )}
              </button>

              <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
                  {isEn ? 'Cards' : '闪卡'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-sem-warn" aria-hidden="true" />
                  {isEn ? 'Practice' : '刷题'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-sem-ok" aria-hidden="true" />
                  {isEn ? 'Reading' : '精读'}
                </span>
              </div>
            </div>

            {scheduleExpanded && (
              <div
                data-testid="study-plan-7day-grid"
                className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7"
              >
                {plan.sevenDaySchedule.map((day) => (
                  <button
                    key={day.dateKey}
                    type="button"
                    data-testid={`study-plan-day-${day.dayOffset}`}
                    onClick={() => handleTriggerAction(day.primaryAction)}
                    className={cn(
                      'group flex flex-col justify-between gap-2 rounded-lg border-t-2 px-2.5 py-2 text-left transition-colors cursor-pointer',
                      day.isExamDay
                        ? 'border-t-sem-core bg-sem-core-soft/35 hover:bg-sem-core-soft/55'
                        : day.isToday
                          ? 'border-t-primary bg-primary-soft/35 hover:bg-primary-soft/55'
                          : 'border-t-border bg-surface-subtle/55 hover:bg-surface-subtle',
                    )}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                        <span
                          className={cn(
                            'font-semibold',
                            day.isExamDay
                              ? 'text-sem-core'
                              : day.isToday
                                ? 'text-primary'
                                : 'text-foreground',
                          )}
                        >
                          {day.weekdayLabel}
                        </span>
                        <span className="text-[10.5px] text-muted-foreground">
                          {day.dateKey.slice(5)}
                        </span>
                      </div>
                      <div
                        className="line-clamp-2 text-[11.5px] font-medium leading-snug text-foreground/90"
                        title={day.focusTheme}
                      >
                        {day.focusTheme}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[10.5px] text-muted-foreground tabular-nums">
                        <span>{isEn ? `${day.cardCount}c` : `${day.cardCount}卡`}</span>
                        <span>{isEn ? `${day.estimatedMinutes}m` : `${day.estimatedMinutes}分`}</span>
                      </div>
                      {/* Compact 3-segment task mix bar */}
                      <div className="flex h-1 w-full overflow-hidden rounded-full bg-border/60">
                        <div
                          className="bg-primary"
                          style={{ width: `${day.mixRatio.flashcards}%` }}
                        />
                        <div
                          className="bg-sem-warn"
                          style={{ width: `${day.mixRatio.practice}%` }}
                        />
                        <div
                          className="bg-sem-ok"
                          style={{ width: `${day.mixRatio.reading}%` }}
                        />
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* MODE 2: Pinned AI Custom Study Plan */
        <div data-testid="study-plan-ai-view" className="space-y-3.5">
          {/* Action toolbar (uniform h-8) */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/65 pt-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {persistedAiPlan ? (
                <>
                  <span className="font-medium text-foreground">
                    {isEn ? 'Pinned AI Plan' : '已固定在总览的定制计划'}
                  </span>
                  {persistedAiPlan.modelName && (
                    <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground">
                      {persistedAiPlan.modelName}
                    </span>
                  )}
                  <span className="tabular-nums text-[11px]">
                    {new Date(persistedAiPlan.generatedAt).toLocaleString(
                      isEn ? 'en-US' : 'zh-CN',
                      { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
                    )}
                  </span>
                </>
              ) : (
                <span>
                  {hasReadyAiProfile
                    ? isEn
                      ? 'Generate a tailored plan grounded in your live progress and real ScholarKit tools.'
                      : '基于你的实时进度与站内功能，一键生成并固定专属学习计划。'
                    : isEn
                      ? 'Configure an AI model for 1-click inline generation, or copy the structured prompt below.'
                      : '配置 AI 模型即可就地生成，或一键复制完整上下文提示词给外部大模型。'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {isStreaming ? (
                <Button
                  size="sm"
                  variant="destructive"
                  data-testid="study-plan-ai-stop-btn"
                  onClick={handleStopStreaming}
                  className="h-8 text-xs"
                >
                  <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{isEn ? 'Stop' : '停止生成'}</span>
                </Button>
              ) : hasReadyAiProfile ? (
                <Button
                  size="sm"
                  variant="default"
                  data-testid="study-plan-ai-generate-btn"
                  onClick={() => void handleGenerateAiPlan()}
                  className="h-8 text-xs"
                >
                  {persistedAiPlan ? (
                    <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  <span>
                    {persistedAiPlan
                      ? isEn
                        ? 'Regenerate Plan'
                        : '重新生成'
                      : isEn
                        ? 'Generate AI Plan'
                        : '一键生成 AI 计划'}
                  </span>
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="default"
                  data-testid="study-plan-ai-configure-btn"
                  onClick={() => openAiSettings('connection')}
                  className="h-8 text-xs"
                >
                  <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{isEn ? 'Configure AI' : '配置 AI 模型'}</span>
                </Button>
              )}

              <Button
                size="sm"
                variant="outline"
                data-testid="study-plan-ai-copy-prompt-btn"
                onClick={() => void handleCopyPrompt()}
                className="h-8 text-xs"
              >
                {copiedPrompt ? (
                  <Check className="h-3.5 w-3.5 text-sem-ok" strokeWidth={1.75} />
                ) : (
                  <ClipboardCopy className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                <span>
                  {copiedPrompt
                    ? isEn
                      ? 'Prompt Copied'
                      : '已复制提示词'
                    : isEn
                      ? 'Copy Prompt for External AI'
                      : '复制提示词给外部 AI'}
                </span>
              </Button>

              {persistedAiPlan && !isStreaming && (
                <Button
                  size="icon"
                  variant="ghost"
                  data-testid="study-plan-ai-clear-btn"
                  title={isEn ? 'Clear saved AI plan' : '清空已保存计划'}
                  aria-label={isEn ? 'Clear saved AI plan' : '清空已保存计划'}
                  onClick={() => void handleClearAiPlan()}
                  className="h-8 w-8 text-muted-foreground hover:text-sem-core"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </Button>
              )}
            </div>
          </div>

          {streamError && (
            <div
              data-testid="study-plan-ai-error"
              className="rounded-lg border border-sem-core/35 bg-sem-core-soft/45 px-3 py-2 text-xs text-sem-core"
            >
              {streamError}
            </div>
          )}

          {displayedAiMarkdown ? (
            <div className="rounded-lg border-l-2 border-l-primary/50 bg-surface-subtle/40 px-4 py-3.5">
              {isStreaming && (
                <div className="mb-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-primary">
                  <span
                    aria-hidden="true"
                    className="inline-block h-1.5 w-1.5 rounded-full bg-primary animate-pulse motion-reduce:animate-none"
                  />
                  <span>{isEn ? 'Writing personalized plan...' : '正在流式生成专属学习计划...'}</span>
                </div>
              )}
              <AiPlanMarkdownView
                markdown={displayedAiMarkdown}
                validation={validationContext}
                onTriggerAction={handleTriggerAction}
              />
            </div>
          ) : (
            <div
              data-testid="study-plan-ai-empty"
              className="flex flex-col items-start gap-2 rounded-lg bg-surface-subtle/45 px-4 py-4 text-xs text-muted-foreground"
            >
              <p className="font-medium text-foreground">
                {isEn
                  ? 'No pinned AI study plan for this course yet.'
                  : '当前课程还没有固定的 AI 定制学习计划。'}
              </p>
              <p className="leading-relaxed">
                {hasReadyAiProfile
                  ? isEn
                    ? 'Click "Generate AI Plan" above to stream a tailored 7-day plan with clickable jump buttons straight into your chapters, flashcards, and mock exams.'
                    : '点击上方「一键生成 AI 计划」，系统会自动结合你的考试倒计时、到期记忆卡与薄弱章节，生成带站内一键跳转按钮的专属计划并永久固定在这里。'
                  : isEn
                    ? 'No AI API key is configured right now. You can either click "Configure AI" to set up a model, or click "Copy Prompt for External AI" to paste your live course snapshot into ChatGPT, Claude, or Gemini.'
                    : '当前未配置 AI API Key。你可以点击「配置 AI 模型」启用一键生成，或直接点击「复制提示词给外部 AI」，将你的实时课程快照粘贴给任意外部大模型。'}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
