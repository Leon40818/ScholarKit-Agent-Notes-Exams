import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Check,
  ClipboardCheck,
  Clock,
  Columns2,
  Copy,
  Download,
  FileText,
  Flame,
  HardDrive,
  Info,
  Layers,
  Minus,
  Save,
  Sparkles,
  Square,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type { CompiledCourse } from '@schema/index';
import {
  listAiMemories,
  listAiThreads,
  type AiMemoryRecord,
  type AiThreadRecord,
  type ExamAttemptRecord,
  type StudyReportPresetId,
  type StudyReportRecord,
} from '@/engine/db';
import {
  AI_CONFIG_CHANGE_EVENT,
  getActiveAiProfile,
  isProfileReady,
  loadAiConfig,
  type AiConfigState,
} from '@/engine/ai-config';
import { streamAiChat } from '@/engine/ai-client';
import { AI_MEMORY_CHANGE_EVENT, AI_WORKSPACE_RELOAD_EVENT } from '@/engine/ai-store';
import { downloadMarkdownFile } from '@/engine/export-ai-pack';
import { computeCardMaturityBreakdown } from '@/lib/fsrs-session';
import { useStudy } from '@/engine/study-context';
import {
  buildAnalyticsSnapshot,
  buildDiagnosticsReportPrompt,
  buildLearningDiagnosticsPack,
  formatDiagnosticsPackMarkdown,
  type LearningDiagnosticsPack,
} from '@/lib/learning-analytics';
import {
  compareAttempts,
  computeExamDiagnostics,
  resolveAttemptQuestions,
} from '@/lib/exam-diagnostics';
import { computeCourseTopology } from '@/lib/concept-topology';
import { masteryToScore } from '@/lib/mastery';
import {
  ActivityHeatmapSvg,
  ExamTrendAndBloomSvg,
  ModuleMasteryBarSvg,
  RetentionLineSvg,
  StabilityHistogramSvg,
  StackedForecastBarSvg,
  WeaknessQuadrantSvg,
} from '@/components/charts/SvgCharts';
import { ExamDiagnosticWorkspace } from '@/components/exam/ExamDiagnosticWorkspace';
import { DataLedgerTable, type DataLedgerColumn } from '@/components/ui/data-ledger-table';
import { AiMarkdown } from '@/components/ai/AiMarkdown';
import { OPEN_EXPORT_CENTER_LOCAL_MOUNT_EVENT } from '@/components/shell/ExportCenterDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { cn, formatTimer } from '@/lib/utils';

// ---------------------------------------------------------------------------
// Constants & Helpers
// ---------------------------------------------------------------------------

const REPORT_PRESETS: Array<{
  id: StudyReportPresetId;
  label: { zh: string; en: string };
  desc: { zh: string; en: string };
}> = [
  {
    id: 'exam_sprint',
    label: { zh: '考前冲刺诊断', en: 'Exam Sprint Diagnosis' },
    desc: {
      zh: '聚焦最值得提分的卡点、能力短板与未来 3 天冲刺清单',
      en: 'Focus on highest-impact gaps, weak skills, and a 3-day sprint plan',
    },
  },
  {
    id: 'weekly_review',
    label: { zh: '本周学习复盘', en: 'Weekly Study Review' },
    desc: {
      zh: '复盘学习节奏、隐性误区与下周可执行改进项',
      en: 'Review study pace, hidden misconceptions, and actionable next-week goals',
    },
  },
  {
    id: 'fsrs_tuning',
    label: { zh: '记忆节奏调优', en: 'Review Cadence Tuning' },
    desc: {
      zh: '诊断记忆留存曲线、未来 30 天削峰策略与高遗忘卡拆解',
      en: 'Diagnose retention trends, 30-day load smoothing, and high-lapse cards',
    },
  },
];

function getPresetLabel(presetId: StudyReportPresetId, locale: UiLocale): string {
  const found = REPORT_PRESETS.find((p) => p.id === presetId);
  if (!found) return presetId;
  return locale === 'en' ? found.label.en : found.label.zh;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function formatReportDate(ts: number, locale: UiLocale): string {
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(locale === 'en' ? 'en-US' : 'zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

function parseReportSnapshot(raw: string): LearningDiagnosticsPack | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LearningDiagnosticsPack>;
    if (!parsed || typeof parsed !== 'object' || !parsed.kpis) return null;
    return parsed as LearningDiagnosticsPack;
  } catch {
    return null;
  }
}

function extractMentionedConceptIds(markdown: string, course: CompiledCourse): string[] {
  if (!markdown) return [];
  const validIds = Object.keys(course.concepts);
  if (validIds.length === 0) return [];
  const validSet = new Set(validIds);
  const found: string[] = [];
  const seen = new Set<string>();

  // 1. Explicit [conceptId] or `conceptId` matches first
  const bracketRe = /\[([a-zA-Z0-9_.:-]+)\]|`([a-zA-Z0-9_.:-]+)`/g;
  let m: RegExpExecArray | null;
  while ((m = bracketRe.exec(markdown)) !== null) {
    const candidate = m[1] ?? m[2];
    if (candidate && validSet.has(candidate) && !seen.has(candidate)) {
      seen.add(candidate);
      found.push(candidate);
    }
  }

  // 2. Direct token match for any remaining concept IDs referenced cleanly in prose
  if (found.length < 16) {
    for (const cid of validIds) {
      if (seen.has(cid) || cid.length < 3) continue;
      if (markdown.includes(cid)) {
        seen.add(cid);
        found.push(cid);
        if (found.length >= 16) break;
      }
    }
  }

  return found;
}

// ---------------------------------------------------------------------------
// Concept-Aware Markdown Renderer (Inline [conceptId] Pills + Concept Strip)
// ---------------------------------------------------------------------------

function ReportMarkdownWithConcepts({
  markdown,
  course,
  onSelectConcept,
}: {
  markdown: string;
  course: CompiledCourse;
  onSelectConcept: (conceptId: string) => void;
}) {
  const { locale, pickText } = useI18n();
  const isEn = locale === 'en';
  const mentionedIds = useMemo(
    () => extractMentionedConceptIds(markdown, course),
    [markdown, course],
  );

  // Split markdown into fenced/non-fenced segments so [conceptId] pills work inline without breaking code/math
  const segments = useMemo(() => {
    const parts: Array<{ type: 'markdown'; text: string } | { type: 'inline_concepts'; text: string }> =
      [];
    const lines = markdown.split('\n');
    let inFence = false;
    let buffer: string[] = [];

    const flushBuffer = () => {
      if (buffer.length > 0) {
        parts.push({ type: 'markdown', text: buffer.join('\n') });
        buffer = [];
      }
    };

    const hasInlineConceptBracket = (line: string): boolean => {
      const re = /\[([a-zA-Z0-9_.:-]+)\](?!\()/g;
      let match: RegExpExecArray | null;
      while ((match = re.exec(line)) !== null) {
        if (course.concepts[match[1]]) return true;
      }
      return false;
    };

    for (const line of lines) {
      if (/^\s*```/.test(line)) {
        inFence = !inFence;
        buffer.push(line);
        continue;
      }
      if (!inFence && hasInlineConceptBracket(line)) {
        flushBuffer();
        parts.push({ type: 'inline_concepts', text: line });
      } else {
        buffer.push(line);
      }
    }
    flushBuffer();
    return parts;
  }, [markdown, course.concepts]);

  const renderInlineLine = (line: string, keyPrefix: string) => {
    const trimmed = line.trim();
    const isBullet = /^[-*+]\s+/.test(trimmed);
    const isOrdered = /^\d+\.\s+/.test(trimmed);
    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    const body = headingMatch
      ? headingMatch[2]
      : isBullet
        ? trimmed.replace(/^[-*+]\s+/, '')
        : trimmed;

    const tokens: React.ReactNode[] = [];
    const re = /(?:`\[([a-zA-Z0-9_.:-]+)\]`|\[([a-zA-Z0-9_.:-]+)\])(?!\()/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    let idx = 0;

    while ((match = re.exec(body)) !== null) {
      if (match.index > lastIndex) {
        tokens.push(
          <span key={`${keyPrefix}-t-${idx++}`}>
            {body.slice(lastIndex, match.index).replace(/\*\*/g, '')}
          </span>,
        );
      }
      const cid = match[1] ?? match[2];
      const conceptCtx = course.concepts[cid];
      if (conceptCtx) {
        const conceptTitle = pickText(
          { en: conceptCtx.concept.titleEn, zh: conceptCtx.concept.titleZh },
          cid,
        );
        tokens.push(
          <button
            key={`${keyPrefix}-c-${idx++}`}
            type="button"
            onClick={() => onSelectConcept(cid)}
            className="mx-0.5 inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary-soft/65 px-1.5 py-0.2 text-[11.5px] font-medium text-primary hover:bg-primary-soft transition-colors align-baseline cursor-pointer"
            title={
              isEn
                ? `Open concept card: ${conceptTitle} (${cid})`
                : `打开知识卡：${conceptTitle} (${cid})`
            }
          >
            <BookOpen className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{conceptTitle}</span>
          </button>,
        );
      } else {
        tokens.push(<span key={`${keyPrefix}-r-${idx++}`}>{match[0]}</span>);
      }
      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < body.length) {
      tokens.push(
        <span key={`${keyPrefix}-e-${idx++}`}>{body.slice(lastIndex).replace(/\*\*/g, '')}</span>,
      );
    }

    if (headingMatch) {
      return (
        <p key={keyPrefix} className="mt-2.5 mb-1 text-[14px] font-semibold text-foreground">
          {tokens}
        </p>
      );
    }
    if (isBullet || isOrdered) {
      return (
        <div key={keyPrefix} className="flex items-start gap-2 pl-2 text-[13.5px] leading-relaxed">
          {isBullet && <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/70" />}
          <span className="min-w-0 flex-1">{tokens}</span>
        </div>
      );
    }
    return (
      <p key={keyPrefix} className="text-[13.5px] leading-relaxed text-foreground">
        {tokens}
      </p>
    );
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        {segments.map((seg, i) =>
          seg.type === 'markdown' ? (
            <AiMarkdown key={`md-${i}`} content={seg.text} />
          ) : (
            renderInlineLine(seg.text, `ic-${i}`)
          ),
        )}
      </div>

      {mentionedIds.length > 0 && (
        <div className="rounded-lg border border-border/80 bg-surface-subtle/40 px-3 py-2 space-y-1.5">
          <div className="text-[11px] font-medium text-muted-foreground">
            {isEn
              ? 'Referenced concepts (click to open concept drawer)'
              : '报告关联知识点直达（点击打开知识溯源抽屉）'}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {mentionedIds.map((cid) => {
              const ctx = course.concepts[cid];
              if (!ctx) return null;
              const conceptTitle = pickText(
                { en: ctx.concept.titleEn, zh: ctx.concept.titleZh },
                cid,
              );
              return (
                <button
                  key={cid}
                  type="button"
                  onClick={() => onSelectConcept(cid)}
                  className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-soft/60 px-2.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                >
                  <BookOpen className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{conceptTitle}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Comparison Delta Badge
// ---------------------------------------------------------------------------

function DeltaMetricCard({
  label,
  prevValue,
  nextValue,
  unit = '',
  higherIsBetter = true,
}: {
  label: string;
  prevValue: number | null;
  nextValue: number | null;
  unit?: string;
  higherIsBetter?: boolean;
}) {
  const hasBoth = prevValue !== null && nextValue !== null;
  const diff = hasBoth ? Math.round((nextValue - prevValue) * 10) / 10 : null;
  const improved =
    diff === null || diff === 0 ? null : higherIsBetter ? diff > 0 : diff < 0;

  return (
    <div className="rounded-lg border border-border bg-surface p-2.5 space-y-1 tabular-nums">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {prevValue !== null ? `${prevValue}${unit}` : '—'} →{' '}
          <strong className="text-sm text-foreground">
            {nextValue !== null ? `${nextValue}${unit}` : '—'}
          </strong>
        </span>
        {diff !== null && (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 text-[11px] font-medium',
              improved === null
                ? 'text-muted-foreground'
                : improved
                  ? 'text-sem-ok'
                  : 'text-sem-core',
            )}
          >
            {diff > 0 ? (
              <ArrowUpRight className="h-3 w-3" strokeWidth={1.75} />
            ) : diff < 0 ? (
              <ArrowDownRight className="h-3 w-3" strokeWidth={1.75} />
            ) : (
              <Minus className="h-3 w-3" strokeWidth={1.75} />
            )}
            {diff > 0 ? `+${diff}${unit}` : `${diff}${unit}`}
          </span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main AnalyticsDashboard View
// ---------------------------------------------------------------------------

export function AnalyticsDashboard() {
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';
  const {
    activeCourse,
    conceptProgress,
    fsrsCards,
    fsrsReviewLogs,
    dailyStudyStats,
    studyReports,
    examAttempts,
    wrongItems,
    localMountStatus,
    getConceptStatus,
    markConceptWeakness,
    openConceptDrawer,
    navigate,
    saveStudyReport,
    deleteStudyReport,
    showToast,
    openExportCenter,
    openAiTutor,
  } = useStudy();

  const [activeTab, setActiveTab] = useState<'overview' | 'exams' | 'weak_topics'>('overview');
  const [openedAttemptId, setOpenedAttemptId] = useState<string | null>(null);
  const [compareAttemptIds, setCompareAttemptIds] = useState<string[]>([]);
  const [weakTopicFilter, setWeakTopicFilter] = useState<'all' | 'priority' | 'exam_missed' | 'high_lapse'>('all');

  const [aiThreads, setAiThreads] = useState<AiThreadRecord[]>([]);
  const [aiMemories, setAiMemories] = useState<AiMemoryRecord[]>([]);
  const [aiConfig, setAiConfig] = useState<AiConfigState>(() => loadAiConfig());

  // Diagnostic report state
  const [presetId, setPresetId] = useState<StudyReportPresetId>('exam_sprint');
  const [isStreaming, setIsStreaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftMarkdown, setDraftMarkdown] = useState('');
  const [draftModelName, setDraftModelName] = useState<string | undefined>(undefined);
  const [draftSnapshotJson, setDraftSnapshotJson] = useState('');
  const [draftSaved, setDraftSaved] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [copiedPack, setCopiedPack] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Archive preview & side-by-side comparison state
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);

  // Load AI threads & memories for active course + subscribe to updates
  const loadAiWorkspaceData = useCallback(() => {
    let cancelled = false;
    void Promise.all([
      listAiThreads(activeCourse.meta.id).catch(() => [] as AiThreadRecord[]),
      listAiMemories(activeCourse.meta.id).catch(() => [] as AiMemoryRecord[]),
    ]).then(([threads, memories]) => {
      if (cancelled) return;
      setAiThreads(threads);
      setAiMemories(memories);
    });
    return () => {
      cancelled = true;
    };
  }, [activeCourse.meta.id]);

  useEffect(() => {
    const cleanup = loadAiWorkspaceData();
    const onReload = () => {
      void loadAiWorkspaceData();
    };
    window.addEventListener(AI_MEMORY_CHANGE_EVENT, onReload);
    window.addEventListener(AI_WORKSPACE_RELOAD_EVENT, onReload);
    return () => {
      cleanup();
      window.removeEventListener(AI_MEMORY_CHANGE_EVENT, onReload);
      window.removeEventListener(AI_WORKSPACE_RELOAD_EVENT, onReload);
    };
  }, [loadAiWorkspaceData]);

  // Keep AI config synced with Settings changes
  useEffect(() => {
    const onConfigChange = () => setAiConfig(loadAiConfig());
    window.addEventListener(AI_CONFIG_CHANGE_EVENT, onConfigChange);
    return () => window.removeEventListener(AI_CONFIG_CHANGE_EVENT, onConfigChange);
  }, []);

  // Abort active stream on unmount or course change
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [activeCourse.meta.id]);

  // Reset compare selection if reports disappear
  useEffect(() => {
    const validIds = new Set(studyReports.map((r) => r.id));
    setCompareIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [studyReports]);

  const activeProfile = useMemo(() => getActiveAiProfile(aiConfig), [aiConfig]);
  const hasReadyAiProfile = useMemo(() => isProfileReady(activeProfile), [activeProfile]);

  const analytics = useMemo(
    () =>
      buildAnalyticsSnapshot(activeCourse, {
        conceptProgress,
        fsrsCards,
        fsrsReviewLogs,
        dailyStudyStats,
        examAttempts,
        wrongItems,
        aiThreads,
        aiMemories,
      }),
    [
      activeCourse,
      conceptProgress,
      fsrsCards,
      fsrsReviewLogs,
      dailyStudyStats,
      examAttempts,
      wrongItems,
      aiThreads,
      aiMemories,
    ],
  );

  const diagnosticsPack = useMemo(
    () => buildLearningDiagnosticsPack(activeCourse, analytics, aiMemories, wrongItems),
    [activeCourse, analytics, aiMemories, wrongItems],
  );

  const moduleTitles = useMemo(() => {
    const map: Record<string, { en?: string; zh?: string }> = {};
    for (const mod of activeCourse.modules) {
      map[mod.meta.id] = mod.meta.title;
    }
    return map;
  }, [activeCourse.modules]);

  const conceptTitles = useMemo(() => {
    const map: Record<string, { en?: string; zh?: string }> = {};
    for (const [cid, ctx] of Object.entries(activeCourse.concepts)) {
      map[cid] = { en: ctx.concept.titleEn, zh: ctx.concept.titleZh };
    }
    return map;
  }, [activeCourse.concepts]);

  const courseDisplayTitle = pickText(activeCourse.meta.title, activeCourse.meta.id);

  const openLocalMountDialog = () => {
    window.dispatchEvent(new CustomEvent(OPEN_EXPORT_CENTER_LOCAL_MOUNT_EVENT));
    openExportCenter('json');
  };

  const handleCopyDiagnosticsPack = async () => {
    const md = formatDiagnosticsPackMarkdown(diagnosticsPack, presetId);
    const ok = await copyTextToClipboard(md);
    if (ok) {
      setCopiedPack(true);
      showToast(
        isEn
          ? 'Diagnostics pack (Markdown) copied — paste into any external LLM for analysis'
          : '已复制诊断数据包 (Markdown)，可直接粘贴给外部大模型分析',
      );
      window.setTimeout(() => setCopiedPack(false), 2200);
    } else {
      showToast(isEn ? 'Failed to write to clipboard. Please try again.' : '剪贴板写入失败，请重试');
    }
  };

  const handleGenerateReport = async () => {
    if (isStreaming) return;
    if (!hasReadyAiProfile) {
      showToast(
        isEn
          ? 'No ready AI API key configured. Configure one or use "Copy Diagnostics Pack".'
          : '尚未配置可用的 AI API Key，请先配置或使用「复制诊断数据包」',
      );
      return;
    }

    const prompt = buildDiagnosticsReportPrompt(diagnosticsPack, presetId);
    const snapshotJson = JSON.stringify(diagnosticsPack);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsStreaming(true);
    setStreamError(null);
    setDraftTitle(
      isEn ? `${courseDisplayTitle} · ${getPresetLabel(presetId, locale)}` : prompt.title,
    );
    setDraftMarkdown('');
    setDraftModelName(activeProfile.model || activeProfile.name);
    setDraftSnapshotJson(snapshotJson);
    setDraftSaved(false);

    let accumulated = '';
    try {
      const res = await streamAiChat({
        profile: activeProfile,
        useCorsProxy: aiConfig.useCorsProxy,
        corsProxyUrl: aiConfig.corsProxyUrl,
        systemPrompt: prompt.systemPrompt,
        messages: [{ role: 'user', content: prompt.userPrompt }],
        signal: controller.signal,
        onToken: (delta) => {
          accumulated += delta;
          setDraftMarkdown(accumulated);
        },
      });
      if (res.content && res.content.length >= accumulated.length) {
        setDraftMarkdown(res.content);
      }
    } catch (err) {
      const isAbort =
        controller.signal.aborted ||
        (err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message)));
      if (isAbort) {
        showToast(isEn ? 'Stopped diagnostic report generation' : '已停止诊断报告生成');
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : isEn
              ? 'Failed to generate AI diagnostic report'
              : '生成 AI 诊断报告失败';
        setStreamError(msg);
        showToast(msg);
      }
    } finally {
      setIsStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
  };

  const handleSaveDraftReport = async () => {
    if (!draftMarkdown.trim() || isStreaming) return;
    await saveStudyReport({
      presetId,
      title: draftTitle || `${courseDisplayTitle} · ${getPresetLabel(presetId, locale)}`,
      diagnosticsSnapshotJson: draftSnapshotJson || JSON.stringify(diagnosticsPack),
      markdownContent: draftMarkdown,
      modelName: draftModelName,
    });
    setDraftSaved(true);
    showToast(isEn ? 'Diagnostic report saved to study archive' : '诊断报告已保存至学习记录');
  };

  const handleExportReportMd = (title: string, content: string) => {
    const safeSlug = activeCourse.meta.id.replace(/[^a-zA-Z0-9_-]/g, '');
    const dateTag = new Date().toISOString().slice(0, 10);
    const fileName = `scholarkit-report-${safeSlug}-${dateTag}.md`;
    downloadMarkdownFile(fileName, `# ${title}\n\n${content}`);
    showToast(isEn ? `Exported ${fileName}` : `已导出 ${fileName}`);
  };

  const toggleCompareSelection = (reportId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(reportId)) return prev.filter((id) => id !== reportId);
      if (prev.length >= 2) return [prev[1], reportId];
      return [...prev, reportId];
    });
  };

  const comparedPair = useMemo(() => {
    if (compareIds.length !== 2) return null;
    const first = studyReports.find((r) => r.id === compareIds[0]);
    const second = studyReports.find((r) => r.id === compareIds[1]);
    if (!first || !second) return null;
    // Order chronologically: older on left, newer on right
    const [older, newer] =
      first.createdAt <= second.createdAt ? [first, second] : [second, first];
    return {
      older,
      newer,
      olderSnap: parseReportSnapshot(older.diagnosticsSnapshotJson),
      newerSnap: parseReportSnapshot(newer.diagnosticsSnapshotJson),
    };
  }, [compareIds, studyReports]);

  const isLocalMountedGranted =
    localMountStatus.mounted && localMountStatus.permissionState === 'granted';

  // Tab 2: Course exam attempts ledger + opened historical workspace + 2-attempt delta compare
  const courseAttemptsSorted = useMemo(() => {
    return [...examAttempts]
      .filter((a) => a.courseId === activeCourse.meta.id && a.totalMarks > 0)
      .sort(
        (a, b) =>
          Date.parse(b.finishedAt ?? b.startedAt) - Date.parse(a.finishedAt ?? a.startedAt),
      );
  }, [examAttempts, activeCourse.meta.id]);

  interface AttemptArchiveRow {
    attempt: ExamAttemptRecord;
    title: string;
    dateStr: string;
    questionCount: number;
    scorePct: number;
    trueMasteryPct: number;
    avgActiveSec: number;
    isCustomDrill: boolean;
  }

  const attemptArchiveRows: AttemptArchiveRow[] = useMemo(() => {
    return courseAttemptsSorted.map((att) => {
      const qs = resolveAttemptQuestions(att, activeCourse);
      const examMeta = activeCourse.exams.find((e) => e.id === att.examId);
      const rep = computeExamDiagnostics({
        examId: att.examId,
        currentAttemptId: att.id,
        title: att.title || examMeta?.title || att.examId,
        course: activeCourse,
        questions: qs,
        responses: att.responses,
        elapsedSec: att.elapsedSec,
        passingPercent: att.passingPercent ?? examMeta?.passingPercent ?? 60,
        getConceptStatus,
        fsrsCards,
      });
      const ts = Date.parse(att.finishedAt ?? att.startedAt);
      const dateStr = Number.isFinite(ts)
        ? formatReportDate(ts, locale)
        : (att.finishedAt ?? att.startedAt).slice(0, 16);
      return {
        attempt: att,
        title: rep.title,
        dateStr,
        questionCount: rep.questionCount,
        scorePct: rep.scorePct,
        trueMasteryPct: rep.trueMasteryPct,
        avgActiveSec: rep.avgActiveSecPerQuestion,
        isCustomDrill: Boolean(att.isCustomDrill),
      };
    });
  }, [courseAttemptsSorted, activeCourse, getConceptStatus, fsrsCards, locale]);

  const openedAttemptPayload = useMemo(() => {
    if (!openedAttemptId) return null;
    const att = courseAttemptsSorted.find((a) => a.id === openedAttemptId);
    if (!att) return null;
    const qs = resolveAttemptQuestions(att, activeCourse);
    const examMeta = activeCourse.exams.find((e) => e.id === att.examId);
    return {
      attempt: att,
      questions: qs,
      title: att.title || examMeta?.title || att.examId,
      passingPercent: att.passingPercent ?? examMeta?.passingPercent ?? 60,
    };
  }, [openedAttemptId, courseAttemptsSorted, activeCourse]);

  const attemptComparison = useMemo(() => {
    if (compareAttemptIds.length !== 2) return null;
    const a1 = courseAttemptsSorted.find((a) => a.id === compareAttemptIds[0]);
    const a2 = courseAttemptsSorted.find((a) => a.id === compareAttemptIds[1]);
    if (!a1 || !a2) return null;
    const [older, newer] =
      Date.parse(a1.finishedAt ?? a1.startedAt) <= Date.parse(a2.finishedAt ?? a2.startedAt)
        ? [a1, a2]
        : [a2, a1];
    return compareAttempts({
      attemptA: older,
      attemptB: newer,
      course: activeCourse,
      getConceptStatus,
      fsrsCards,
    });
  }, [compareAttemptIds, courseAttemptsSorted, activeCourse, getConceptStatus, fsrsCards]);

  // Tab 3: Course-wide weak topics ledger (Exam Score x Mastery x Flashcard Strength x DAG Impact)
  interface CourseWeakTopicRow {
    conceptId: string;
    titleZh: string;
    titleEn: string;
    moduleLabel: string;
    examScorePct: number | null;
    examMissedCount: number;
    examTotalCount: number;
    masteryScore: number;
    cardCount: number;
    dueCardCount: number;
    totalLapses: number;
    downstreamCount: number;
    priorityScore: number;
  }

  const courseWeakTopicRows: CourseWeakTopicRow[] = useMemo(() => {
    const topo = computeCourseTopology(activeCourse);
    const examAcc = new Map<string, { earned: number; total: number; missed: number; count: number }>();
    for (const att of courseAttemptsSorted) {
      const qs = resolveAttemptQuestions(att, activeCourse);
      for (const q of qs) {
        const resp = att.responses[q.id];
        if (!resp) continue;
        for (const cid of q.conceptIds) {
          const cur = examAcc.get(cid) ?? { earned: 0, total: 0, missed: 0, count: 0 };
          cur.earned += resp.earnedMarks ?? 0;
          cur.total += q.marks;
          cur.count += 1;
          if (!resp.isCorrect) cur.missed += 1;
          examAcc.set(cid, cur);
        }
      }
    }

    const nowMs = Date.now();
    const cardsByConcept = new Map<string, { count: number; due: number; lapses: number }>();
    for (const card of fsrsCards) {
      if (card.courseId !== activeCourse.meta.id) continue;
      const cur = cardsByConcept.get(card.conceptId) ?? { count: 0, due: 0, lapses: 0 };
      cur.count += 1;
      if (card.dueAt <= nowMs && !(card.suspended ?? card.paused)) cur.due += 1;
      cur.lapses += card.lapses;
      cardsByConcept.set(card.conceptId, cur);
    }

    const modMap = new Map(activeCourse.modules.map((m) => [m.meta.id, m]));
    return Object.entries(activeCourse.concepts).map(([cid, ctx]) => {
      const ex = examAcc.get(cid);
      const examScorePct = ex && ex.total > 0 ? Math.round((ex.earned / ex.total) * 100) : null;
      const masteryStatus = getConceptStatus(cid);
      const masteryScore = masteryToScore(masteryStatus);
      const cardInfo = cardsByConcept.get(cid) ?? { count: 0, due: 0, lapses: 0 };
      const downstreamCount = topo.directChildren.get(cid)?.length ?? 0;
      const mod = modMap.get(ctx.concept.moduleId);
      const moduleLabel = mod
        ? mod.meta.week != null
          ? isEn
            ? `W${mod.meta.week}`
            : `第${mod.meta.week}周`
          : isEn
            ? mod.meta.title.en
            : mod.meta.title.zh
        : ctx.concept.moduleId;

      const examGap = examScorePct !== null ? Math.max(0, 100 - examScorePct) * 0.6 : 0;
      const masteryGap = masteryScore > 0 ? Math.max(0, 100 - masteryScore) * 0.25 : 10;
      const lapseWeight = Math.min(30, cardInfo.lapses * 6);
      const dagBonus = downstreamCount >= 2 && (examGap > 15 || masteryScore < 75) ? downstreamCount * 4 : 0;
      const priorityScore = Number((examGap + masteryGap + lapseWeight + dagBonus).toFixed(1));

      return {
        conceptId: cid,
        titleZh: ctx.concept.titleZh,
        titleEn: ctx.concept.titleEn,
        moduleLabel,
        examScorePct,
        examMissedCount: ex?.missed ?? 0,
        examTotalCount: ex?.count ?? 0,
        masteryScore,
        cardCount: cardInfo.count,
        dueCardCount: cardInfo.due,
        totalLapses: cardInfo.lapses,
        downstreamCount,
        priorityScore,
      };
    });
  }, [activeCourse, courseAttemptsSorted, fsrsCards, getConceptStatus, isEn]);

  const filteredWeakTopics = useMemo(() => {
    switch (weakTopicFilter) {
      case 'priority':
        return courseWeakTopicRows.filter((r) => r.priorityScore >= 30);
      case 'exam_missed':
        return courseWeakTopicRows.filter((r) => r.examMissedCount > 0);
      case 'high_lapse':
        return courseWeakTopicRows.filter((r) => r.totalLapses > 0);
      default:
        return courseWeakTopicRows;
    }
  }, [courseWeakTopicRows, weakTopicFilter]);

  const attemptArchiveColumns: DataLedgerColumn<AttemptArchiveRow>[] = useMemo(
    () => [
      {
        id: 'title',
        header: isEn ? 'Exam / Drill' : '测验名称',
        sortBy: (r) => r.title,
        cell: (r) => (
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate font-medium text-foreground">{r.title}</span>
            {r.isCustomDrill && (
              <Badge variant="neutral" className="shrink-0 text-[10px]">
                {isEn ? 'Drill' : '专项练'}
              </Badge>
            )}
          </div>
        ),
      },
      {
        id: 'date',
        header: isEn ? 'Completed' : '完成时间',
        hideBelow: 'sm',
        sortBy: (r) => Date.parse(r.attempt.finishedAt ?? r.attempt.startedAt) || 0,
        cell: (r) => <span className="font-mono text-muted-foreground">{r.dateStr}</span>,
      },
      {
        id: 'score',
        header: isEn ? 'Score' : '实考得分率',
        align: 'right',
        sortBy: (r) => r.scorePct,
        cell: (r) => (
          <span
            className={cn(
              'font-mono font-semibold',
              r.scorePct >= 80 ? 'text-sem-ok' : r.scorePct >= 60 ? 'text-sem-warn' : 'text-sem-core',
            )}
          >
            {r.scorePct}% ({r.attempt.earnedMarks}/{r.attempt.totalMarks})
          </span>
        ),
      },
      {
        id: 'trueMastery',
        header: isEn ? 'True Mastery' : '真实掌握率',
        align: 'right',
        hideBelow: 'md',
        sortBy: (r) => r.trueMasteryPct,
        cell: (r) => <span className="font-mono text-foreground">{r.trueMasteryPct}%</span>,
      },
      {
        id: 'time',
        header: isEn ? 'Avg Focus' : '均题专注',
        align: 'right',
        hideBelow: 'md',
        sortBy: (r) => r.avgActiveSec,
        cell: (r) => (
          <span className="font-mono text-muted-foreground">
            {r.avgActiveSec}s ({formatTimer(r.attempt.elapsedSec)})
          </span>
        ),
      },
      {
        id: 'action',
        header: isEn ? 'Report' : '诊断',
        align: 'right',
        cell: (r) => (
          <Button
            size="xs"
            variant="soft"
            onClick={(e) => {
              e.stopPropagation();
              setOpenedAttemptId(r.attempt.id);
            }}
          >
            {isEn ? 'Open' : '查看诊断'}
          </Button>
        ),
      },
    ],
    [isEn],
  );

  const weakTopicColumns: DataLedgerColumn<CourseWeakTopicRow>[] = useMemo(
    () => [
      {
        id: 'concept',
        header: isEn ? 'Concept' : '知识点',
        sortBy: (r) => (isEn ? r.titleEn : r.titleZh),
        cell: (r) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-foreground">
              {isEn ? r.titleEn : r.titleZh}
            </div>
            <div className="text-[10.5px] text-muted-foreground">{r.moduleLabel}</div>
          </div>
        ),
      },
      {
        id: 'examScore',
        header: isEn ? 'Exam Score' : '历次考分',
        align: 'right',
        sortBy: (r) => r.examScorePct ?? 101,
        cell: (r) =>
          r.examScorePct !== null ? (
            <span
              className={cn(
                'font-mono font-semibold',
                r.examScorePct >= 80
                  ? 'text-sem-ok'
                  : r.examScorePct >= 60
                    ? 'text-sem-warn'
                    : 'text-sem-core',
              )}
            >
              {r.examScorePct}%
              <span className="ml-1 text-[10.5px] font-normal text-muted-foreground">
                ({r.examMissedCount}/{r.examTotalCount})
              </span>
            </span>
          ) : (
            <span className="font-mono text-muted-foreground">—</span>
          ),
      },
      {
        id: 'mastery',
        header: isEn ? 'Note Self-Rate' : '笔记自评',
        align: 'right',
        hideBelow: 'sm',
        sortBy: (r) => r.masteryScore,
        cell: (r) => (
          <span className="font-mono text-foreground">
            {r.masteryScore > 0 ? `${r.masteryScore}%` : '—'}
          </span>
        ),
      },
      {
        id: 'lapses',
        header: isEn ? 'Card Lapses' : '闪卡遗忘',
        align: 'right',
        hideBelow: 'md',
        sortBy: (r) => r.totalLapses,
        cell: (r) => (
          <span
            className={cn(
              'font-mono',
              r.totalLapses >= 3 ? 'font-semibold text-sem-core' : 'text-muted-foreground',
            )}
          >
            {r.totalLapses}
            {r.dueCardCount > 0 && (
              <span className="ml-1 text-[10.5px] text-sem-warn">
                ({r.dueCardCount} {isEn ? 'due' : '待复'})
              </span>
            )}
          </span>
        ),
      },
      {
        id: 'downstream',
        header: isEn ? 'Unlocks' : '关联下游',
        align: 'right',
        hideBelow: 'lg',
        sortBy: (r) => r.downstreamCount,
        cell: (r) => (
          <span className="font-mono text-muted-foreground">
            {r.downstreamCount > 0 ? `+${r.downstreamCount}` : '—'}
          </span>
        ),
      },
      {
        id: 'priority',
        header: isEn ? 'Priority' : '综合优先级',
        align: 'right',
        sortBy: (r) => r.priorityScore,
        cell: (r) => (
          <div className="inline-flex items-center gap-1.5">
            <span className="font-mono font-semibold text-foreground">{r.priorityScore}</span>
            <Button
              size="xs"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                openConceptDrawer(r.conceptId);
              }}
            >
              <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
            </Button>
            <Button
              size="xs"
              variant="soft"
              onClick={async (e) => {
                e.stopPropagation();
                await markConceptWeakness(r.conceptId, {
                  source: 'manual',
                  reason: isEn ? 'Weak topics ledger boost' : '全课薄弱点总表加入强化',
                  boostFsrs: true,
                  boostLevel: 2,
                  lowerMasteryTo2: false,
                });
                showToast(
                  isEn
                    ? `Boosted flashcards for ${r.titleEn}`
                    : `已将「${r.titleZh}」加入今日优先闪卡强化`,
                );
              }}
            >
              <Flame className="h-3 w-3" strokeWidth={1.75} />
              {isEn ? 'Boost' : '强化'}
            </Button>
          </div>
        ),
      },
    ],
    [isEn, openConceptDrawer, markConceptWeakness, showToast],
  );

  const retentionBadgeMeta =
    analytics.kpis.retentionSource === 'actual'
      ? { label: isEn ? 'Measured' : '复习实测', variant: 'ok' as const }
      : analytics.kpis.retentionSource === 'estimated'
        ? { label: isEn ? 'Estimated' : '曲线估算', variant: 'warn' as const }
        : { label: isEn ? 'Pending' : '待积累', variant: 'neutral' as const };

  return (
    <div
      data-testid="analytics-dashboard"
      className="mx-auto max-w-6xl space-y-6 pb-16"
    >
      {/* Header Bar */}
      <header className="rounded-2xl border border-border bg-surface p-5 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
                <BarChart3 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
                {t('analytics.title')}
              </h1>
              {activeCourse.meta.code && (
                <Badge variant="primary" className="font-mono">
                  {activeCourse.meta.code}
                </Badge>
              )}
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground">
              {courseDisplayTitle} ·{' '}
              {isEn
                ? 'Unified learning overview, historical exam diagnostic archive, and course-wide weak topics ledger'
                : '集中查看全局学习趋势、历次测验完整诊断档案与全课薄弱知识点总表'}
            </p>
          </div>

          <button
            type="button"
            data-testid="analytics-mount-status-pill"
            onClick={openLocalMountDialog}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition-colors cursor-pointer',
              isLocalMountedGranted
                ? 'border-sem-ok/35 bg-sem-ok-soft/45 text-foreground hover:bg-sem-ok-soft/75'
                : 'border-border bg-surface-subtle/60 text-muted-foreground hover:text-foreground hover:bg-surface-subtle',
            )}
            title={
              isEn
                ? 'Manage local file sync and backup settings'
                : '管理本地文件挂载与备份设置'
            }
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-2 w-2 rounded-full shrink-0',
                isLocalMountedGranted ? 'bg-sem-ok' : 'bg-primary',
              )}
            />
            <HardDrive className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="max-w-[220px] truncate">
              {isLocalMountedGranted
                ? isEn
                  ? `Local file synced: ${localMountStatus.fileName ?? '.scholarkit.json'}`
                  : `已同步本地文件：${localMountStatus.fileName ?? '.scholarkit.json'}`
                : isEn
                  ? 'Saved locally in this browser'
                  : '学习数据已安全保存在本机浏览器'}
            </span>
          </button>
        </div>

        {/* 3-Tab Unified Analytics Center Switcher */}
        <div
          role="tablist"
          aria-label={isEn ? 'Analytics sections' : '分析中心视图切换'}
          className="flex flex-wrap items-center gap-1.5 border-t border-border/80 pt-3"
        >
          {(
            [
              {
                id: 'overview',
                icon: BarChart3,
                label: isEn ? 'Global Overview' : '全局学习概览',
                count: null,
              },
              {
                id: 'exams',
                icon: ClipboardCheck,
                label: isEn ? 'Exam Diagnostic Archive' : '测验诊断档案',
                count: courseAttemptsSorted.length,
              },
              {
                id: 'weak_topics',
                icon: Target,
                label: isEn ? 'Course Weak Topics' : '全课薄弱点总表',
                count: courseWeakTopicRows.filter((r) => r.priorityScore >= 30).length,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`analytics-tab-${tab.id}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id !== 'exams') setOpenedAttemptId(null);
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  active
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border bg-surface-subtle/40 text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{tab.label}</span>
                {tab.count !== null && (
                  <span className="rounded-full bg-surface px-1.5 py-0.2 font-mono text-[10.5px] tabular-nums text-muted-foreground">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Cold-start transparency notice when fsrsReviewLogs is empty (Tab 1 only) */}
        {activeTab === 'overview' && fsrsReviewLogs.length === 0 && (
          <div
            data-testid="analytics-cold-start-note"
            className="flex items-start gap-2 rounded-xl border border-border bg-surface-subtle/45 px-3.5 py-2.5 text-xs text-muted-foreground"
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} aria-hidden="true" />
            <p className="leading-relaxed">
              {isEn
                ? 'No flashcard review logs yet. A cold-start view has been built from your existing cards, mastery ratings, errors, and exams; memory retention switches to real measurements after your first review.'
                : '当前课程尚未产生闪卡复习记录，系统已自动依据现有卡片、知识点自评、错题与测验生成初始视图；完成首次复习后，记忆留存率将自动切换为真实复习统计。'}
            </p>
          </div>
        )}
      </header>

      {/* TAB 2: Exam Diagnostic Archive (Re-open any attempt in full Workspace + 2-Attempt Delta Compare) */}
      {activeTab === 'exams' && (
        <div data-testid="analytics-exams-archive-tab" className="space-y-5">
          {openedAttemptPayload ? (
            <ExamDiagnosticWorkspace
              examId={openedAttemptPayload.attempt.examId}
              currentAttemptId={openedAttemptPayload.attempt.id}
              title={openedAttemptPayload.title}
              questions={openedAttemptPayload.questions}
              responses={openedAttemptPayload.attempt.responses}
              elapsedSec={openedAttemptPayload.attempt.elapsedSec}
              passingPercent={openedAttemptPayload.passingPercent}
              availableAttempts={courseAttemptsSorted}
              onSelectAttempt={(id) => setOpenedAttemptId(id)}
              onBack={() => setOpenedAttemptId(null)}
              onRetryWrong={(wrongQs) => {
                navigate({
                  view: 'exam',
                  examId: openedAttemptPayload.attempt.examId,
                  customTitle: isEn
                    ? `${openedAttemptPayload.title} · Weak Items Drill`
                    : `${openedAttemptPayload.title} · 错题与存疑专项重刷`,
                  customQuestions: wrongQs,
                });
              }}
            />
          ) : (
            <>
              <DataLedgerTable<AttemptArchiveRow>
                id="exam-archive"
                title={isEn ? 'Completed Exam & Drill Archive' : '历史测验诊断档案'}
                subtitle={
                  isEn
                    ? 'Click any record to re-open its full interactive diagnostic workspace, or check any 2 attempts to compare progress.'
                    : '点击任意一场记录即可重新打开完整考后诊断工作台；勾选任意 2 场即可展开纵向变化对比。'
                }
                rows={attemptArchiveRows}
                getRowId={(r) => r.attempt.id}
                columns={attemptArchiveColumns}
                defaultPageSize={10}
                selectable={true}
                maxSelection={2}
                selectedRowIds={compareAttemptIds}
                onToggleSelectRow={(id) =>
                  setCompareAttemptIds((prev) =>
                    prev.includes(id)
                      ? prev.filter((x) => x !== id)
                      : prev.length >= 2
                        ? [prev[1], id]
                        : [...prev, id],
                  )
                }
                searchPredicate={(r, q) =>
                  `${r.title} ${r.dateStr} ${r.attempt.examId}`.toLowerCase().includes(q)
                }
                onRowClick={(r) => setOpenedAttemptId(r.attempt.id)}
                rightControls={
                  compareAttemptIds.length > 0 ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setCompareAttemptIds([])}
                    >
                      <X className="h-3 w-3" strokeWidth={1.75} />
                      {isEn
                        ? `Clear compare (${compareAttemptIds.length}/2)`
                        : `清空对比 (${compareAttemptIds.length}/2)`}
                    </Button>
                  ) : null
                }
                emptyTitle={isEn ? 'No completed exam attempts yet' : '暂无已完成的测验记录'}
                emptyDescription={
                  isEn
                    ? 'Finish any mock exam or practice drill to build your diagnostic history here.'
                    : '完成任意一次模拟考或错题重刷后，完整考情档案会自动归档至此。'
                }
              />

              {/* 2-Attempt Longitudinal Delta Comparison */}
              {attemptComparison && (
                <section
                  data-testid="analytics-attempt-compare"
                  className="rounded-xl border border-primary/40 bg-surface p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                    <div className="flex items-center gap-2">
                      <Columns2 className="h-4 w-4 text-primary" strokeWidth={1.75} />
                      <h2 className="text-sm font-semibold text-foreground">
                        {isEn ? 'Two-Attempt Progress Comparison' : '两场测验纵向进步对比'}
                      </h2>
                    </div>
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {attemptComparison.attemptA.title} ({attemptComparison.attemptA.dateIso.slice(5, 10)}) →{' '}
                      {attemptComparison.attemptB.title} ({attemptComparison.attemptB.dateIso.slice(5, 10)})
                    </span>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <DeltaMetricCard
                      label={isEn ? 'Exam Score' : '实考得分率'}
                      prevValue={attemptComparison.attemptA.scorePct}
                      nextValue={attemptComparison.attemptB.scorePct}
                      unit="%"
                      higherIsBetter={true}
                    />
                    <DeltaMetricCard
                      label={isEn ? 'True Mastery' : '真实掌握率'}
                      prevValue={attemptComparison.attemptA.trueMasteryPct}
                      nextValue={attemptComparison.attemptB.trueMasteryPct}
                      unit="%"
                      higherIsBetter={true}
                    />
                    <DeltaMetricCard
                      label={isEn ? 'Engaged Rate' : '认真作答率'}
                      prevValue={attemptComparison.attemptA.engagedRatePct}
                      nextValue={attemptComparison.attemptB.engagedRatePct}
                      unit="%"
                      higherIsBetter={true}
                    />
                    <DeltaMetricCard
                      label={isEn ? 'Avg Focus Time' : '均题专注用时'}
                      prevValue={attemptComparison.attemptA.avgActiveSec}
                      nextValue={attemptComparison.attemptB.avgActiveSec}
                      unit="s"
                      higherIsBetter={false}
                    />
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                    {attemptComparison.moduleDeltas.length > 0 && (
                      <div className="rounded-lg border border-border p-3.5 space-y-2">
                        <h3 className="font-semibold text-foreground">
                          {isEn ? 'Unit Score Changes' : '各单元得分率变化'}
                        </h3>
                        <div className="space-y-1.5 tabular-nums">
                          {attemptComparison.moduleDeltas.map((md) => (
                            <div
                              key={md.moduleId}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="truncate text-foreground/90">
                                {isEn ? md.titleEn : md.titleZh}
                              </span>
                              <span className="font-mono shrink-0">
                                <span className="text-muted-foreground">
                                  {md.pctA !== null ? `${md.pctA}%` : '—'} →{' '}
                                  {md.pctB !== null ? `${md.pctB}%` : '—'}
                                </span>
                                {md.deltaPct !== null && (
                                  <strong
                                    className={cn(
                                      'ml-2',
                                      md.deltaPct > 0
                                        ? 'text-sem-ok'
                                        : md.deltaPct < 0
                                          ? 'text-sem-core'
                                          : 'text-muted-foreground',
                                    )}
                                  >
                                    {md.deltaPct > 0 ? `+${md.deltaPct}%` : `${md.deltaPct}%`}
                                  </strong>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="rounded-lg border border-border p-3.5 space-y-2">
                      <h3 className="font-semibold text-foreground">
                        {isEn ? 'Shared Question Outcomes' : '相同题目攻克进展'}
                      </h3>
                      <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                        <div className="rounded bg-sem-ok-soft/50 p-2.5">
                          <div className="font-mono text-lg font-bold text-sem-ok">
                            +{attemptComparison.newlyMasteredQuestionIds.length}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {isEn ? 'Newly Mastered' : '新攻克'}
                          </div>
                        </div>
                        <div className="rounded bg-sem-core-soft/50 p-2.5">
                          <div className="font-mono text-lg font-bold text-sem-core">
                            {attemptComparison.newlyMissedQuestionIds.length}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {isEn ? 'Newly Missed' : '新失手'}
                          </div>
                        </div>
                        <div className="rounded bg-sem-warn-soft/50 p-2.5">
                          <div className="font-mono text-lg font-bold text-sem-warn">
                            {attemptComparison.persistentMissedQuestionIds.length}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {isEn ? 'Still Missed' : '仍未攻克'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: Course-Wide Weak Topics Ledger */}
      {activeTab === 'weak_topics' && (
        <div data-testid="analytics-weak-topics-tab" className="space-y-4">
          <DataLedgerTable<CourseWeakTopicRow>
            id="course-weak-topics"
            title={isEn ? 'Course-Wide Weak Topics Ledger' : '全课薄弱知识点总表'}
            subtitle={
              isEn
                ? 'Combines exam performance, note self-ratings, flashcard lapses, and prerequisite impact across the entire course.'
                : '综合全课程历次考分、笔记自评、闪卡遗忘与上游依赖权重排序，一目了然定位最该补强的知识点。'
            }
            rows={filteredWeakTopics}
            getRowId={(r) => r.conceptId}
            columns={weakTopicColumns}
            defaultSort={{ columnId: 'priority', dir: 'desc' }}
            defaultPageSize={10}
            searchPredicate={(r, q) =>
              `${r.titleZh} ${r.titleEn} ${r.moduleLabel} ${r.conceptId}`.toLowerCase().includes(q)
            }
            leftControls={
              <div className="inline-flex flex-wrap rounded-md border border-border bg-surface p-0.5 text-[11px]">
                {(
                  [
                    ['all', isEn ? 'All' : '全部'],
                    ['priority', isEn ? 'High Priority' : '优先补强'],
                    ['exam_missed', isEn ? 'Exam Missed' : '考过失分'],
                    ['high_lapse', isEn ? 'Card Lapses' : '有闪卡遗忘'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setWeakTopicFilter(key)}
                    className={cn(
                      'rounded px-2 py-0.5 cursor-pointer transition-colors',
                      weakTopicFilter === key
                        ? 'bg-primary-soft font-medium text-primary'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
            rightControls={
              filteredWeakTopics.length > 0 ? (
                <Button
                  size="xs"
                  variant="soft"
                  onClick={() => {
                    const topIds = [...filteredWeakTopics]
                      .sort((a, b) => b.priorityScore - a.priorityScore)
                      .slice(0, 8)
                      .map((r) => r.conceptId);
                    navigate({
                      view: 'flashcards',
                      conceptIds: topIds,
                      scopeLabel: isEn ? 'Top Weak Topics Sprint' : '全课薄弱点优先闪卡',
                      initialScope: 'cram',
                      initialCramFilter: { conceptIds: topIds, rescheduleLongTerm: true },
                    });
                  }}
                >
                  <Flame className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Drill Top 8 Cards' : '刷前 8 个薄弱卡'}
                </Button>
              ) : null
            }
            onRowClick={(r) => openConceptDrawer(r.conceptId)}
          />
        </div>
      )}

      {/* TAB 1: Global Learning Overview */}
      {activeTab === 'overview' && (
        <>

      {/* 4-KPI Summary Grid */}
      <section
        aria-label={isEn ? 'Core learning metrics summary' : '核心学习指标摘要'}
        className="grid grid-cols-2 gap-3.5 lg:grid-cols-4"
      >
        {/* KPI 1: Course Mastery */}
        <div className="rounded-xl border border-border bg-surface p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{isEn ? 'Course Mastery' : '课程掌握率'}</span>
            <Layers className="h-3.5 w-3.5 text-sem-ok" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {analytics.kpis.masteryRatePct}%
          </div>
          <div className="text-[11.5px] text-muted-foreground tabular-nums">
            {isEn
              ? `Rated ${analytics.kpis.assessedCount}/${analytics.kpis.totalConcepts} · Avg ${
                  analytics.kpis.avgMasteryScore !== null
                    ? analytics.kpis.avgMasteryScore.toFixed(2)
                    : '—'
                }`
              : `已评 ${analytics.kpis.assessedCount}/${analytics.kpis.totalConcepts} · 均分 ${
                  analytics.kpis.avgMasteryScore !== null
                    ? analytics.kpis.avgMasteryScore.toFixed(2)
                    : '—'
                }`}
          </div>
        </div>

        {/* KPI 2: Memory Retention */}
        <div className="rounded-xl border border-border bg-surface p-4 space-y-1.5">
          <div className="flex items-center justify-between gap-1 text-xs text-muted-foreground">
            <span>{isEn ? 'Memory Retention' : '记忆保持率'}</span>
            <Badge variant={retentionBadgeMeta.variant} className="text-[10px]">
              {retentionBadgeMeta.label}
            </Badge>
          </div>
          <div className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {analytics.kpis.retentionDisplayPct !== null
              ? `${analytics.kpis.retentionDisplayPct}%`
              : '—'}
          </div>
          <div className="text-[11.5px] text-muted-foreground tabular-nums">
            {analytics.kpis.retentionSource === 'actual'
              ? isEn
                ? `Measured across ${fsrsReviewLogs.length} reviews`
                : `基于 ${fsrsReviewLogs.length} 次复习实测`
              : analytics.kpis.retentionSource === 'estimated'
                ? isEn
                  ? 'Estimated from memory curve'
                  : '由记忆曲线模型推算'
                : isEn
                  ? 'Starts tracking after your first review'
                  : '完成首轮复习后开始统计'}
          </div>
        </div>

        {/* KPI 3: Review Load */}
        <button
          type="button"
          onClick={() => navigate({ view: 'flashcards' })}
          className="rounded-xl border border-border bg-surface p-4 text-left space-y-1.5 hover:border-primary/45 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{isEn ? 'Review Load' : '复习负荷'}</span>
            <Activity className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="text-2xl font-semibold tracking-tight text-primary tabular-nums">
            {isEn
              ? `${analytics.kpis.dueTodayCount} due today`
              : `今日到期 ${analytics.kpis.dueTodayCount}`}
          </div>
          <div className="text-[11.5px] text-muted-foreground tabular-nums">
            {isEn
              ? `Next 7d ${analytics.kpis.dueNext7DaysCount} · Boosted ${analytics.kpis.boostedDueCount}`
              : `未来7天 ${analytics.kpis.dueNext7DaysCount} · 优先强化 ${analytics.kpis.boostedDueCount}`}
          </div>
        </button>

        {/* KPI 4: Focus & Streak */}
        <div className="rounded-xl border border-border bg-surface p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{isEn ? 'Study Focus' : '学习专注力'}</span>
            <Clock className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {isEn
              ? `${analytics.kpis.currentStreakDays}-day streak`
              : `连续 ${analytics.kpis.currentStreakDays} 天`}
          </div>
          <div className="text-[11.5px] text-muted-foreground tabular-nums">
            {isEn
              ? `7d active ${analytics.kpis.activeMinutesLast7d} min · Best ${analytics.kpis.longestStreakDays}d`
              : `近7日有效 ${analytics.kpis.activeMinutesLast7d} 分钟 · 最长 ${analytics.kpis.longestStreakDays} 天`}
          </div>
        </div>
      </section>

      {/* 7-Chart Responsive Grid */}
      <section
        aria-label={isEn ? 'Multi-dimensional learning analytics charts' : '多维学习数据图表'}
        className="space-y-5"
      >
        {/* Chart 1: Full-width Activity Heatmap */}
        <ActivityHeatmapSvg
          days={analytics.heatmapDays}
          currentStreakDays={analytics.kpis.currentStreakDays}
          longestStreakDays={analytics.kpis.longestStreakDays}
        />

        {/* Card Maturity Distribution Strip (New / Learning / Young <21d / Mature >=21d / Suspended / Leech) */}
        {(() => {
          const mat = computeCardMaturityBreakdown(fsrsCards);
          if (mat.total === 0) return null;
          const pct = (n: number) => Math.round((n / mat.total) * 100);
          return (
            <div
              data-testid="analytics-card-maturity"
              className="rounded-2xl border border-border bg-surface p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-foreground">
                  {isEn ? 'Flashcard Maturity Distribution' : '闪卡记忆成熟度分布'}
                </div>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {isEn
                    ? `${mat.total} total · ${mat.leechCount} leech · ${mat.suspendedCount} suspended`
                    : `共 ${mat.total} 张 · 水蛭卡 ${mat.leechCount} · 暂停 ${mat.suspendedCount}`}
                </span>
              </div>
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-subtle">
                {mat.newCount > 0 && (
                  <div
                    className="h-full bg-primary/80"
                    style={{ width: `${(mat.newCount / mat.total) * 100}%` }}
                    title={isEn ? `New: ${mat.newCount}` : `新卡: ${mat.newCount}`}
                  />
                )}
                {mat.learningCount > 0 && (
                  <div
                    className="h-full bg-sem-core/80"
                    style={{ width: `${(mat.learningCount / mat.total) * 100}%` }}
                    title={isEn ? `Learning: ${mat.learningCount}` : `学习中: ${mat.learningCount}`}
                  />
                )}
                {mat.youngCount > 0 && (
                  <div
                    className="h-full bg-sem-warn/80"
                    style={{ width: `${(mat.youngCount / mat.total) * 100}%` }}
                    title={isEn ? `Young (<21d): ${mat.youngCount}` : `青年期 (<21天): ${mat.youngCount}`}
                  />
                )}
                {mat.matureCount > 0 && (
                  <div
                    className="h-full bg-sem-ok/85"
                    style={{ width: `${(mat.matureCount / mat.total) * 100}%` }}
                    title={isEn ? `Mature (≥21d): ${mat.matureCount}` : `成熟期 (≥21天): ${mat.matureCount}`}
                  />
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4 tabular-nums">
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="h-2.5 w-2.5 rounded-full bg-primary/80" />
                  <span>{isEn ? 'New' : '新卡'}</span>
                  <strong className="text-foreground">{mat.newCount}</strong>
                  <span>({pct(mat.newCount)}%)</span>
                </div>
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="h-2.5 w-2.5 rounded-full bg-sem-core/80" />
                  <span>{isEn ? 'Learning' : '当日巩固'}</span>
                  <strong className="text-foreground">{mat.learningCount}</strong>
                  <span>({pct(mat.learningCount)}%)</span>
                </div>
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="h-2.5 w-2.5 rounded-full bg-sem-warn/80" />
                  <span>{isEn ? 'Young (<21d)' : '青年期 (<21天)'}</span>
                  <strong className="text-foreground">{mat.youngCount}</strong>
                  <span>({pct(mat.youngCount)}%)</span>
                </div>
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <span className="h-2.5 w-2.5 rounded-full bg-sem-ok/85" />
                  <span>{isEn ? 'Mature (≥21d)' : '成熟期 (≥21天)'}</span>
                  <strong className="text-foreground">{mat.matureCount}</strong>
                  <span>({pct(mat.matureCount)}%)</span>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Charts 2-7: 2-Column Responsive Grid */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          <StackedForecastBarSvg
            forecast30d={analytics.forecast30d}
            peakDay={analytics.peakDay}
          />
          <RetentionLineSvg
            retentionWeekly={analytics.retentionWeekly}
            retrievabilityHistogram={analytics.retrievabilityHistogram}
            retentionSource={analytics.kpis.retentionSource}
            retentionDisplayPct={analytics.kpis.retentionDisplayPct}
          />
          <StabilityHistogramSvg
            stabilityHistogram={analytics.stabilityHistogram}
            highLapseCards={analytics.highLapseCards}
            onSelectConcept={(cid) => openConceptDrawer(cid)}
            conceptTitles={conceptTitles}
          />
          <ModuleMasteryBarSvg
            moduleMastery={analytics.moduleMastery}
            onSelectModule={(moduleId) => navigate({ view: 'module', moduleId })}
            moduleTitles={moduleTitles}
          />
          <ExamTrendAndBloomSvg
            examTrend={analytics.examTrend}
            bloomStats={analytics.bloomStats}
          />
          <WeaknessQuadrantSvg
            points={analytics.quadrantPoints}
            onSelectConcept={(cid) => openConceptDrawer(cid)}
            conceptTitles={conceptTitles}
          />
        </div>
      </section>

      {/* BYOK AI Diagnostic Report Section */}
      <section
        data-testid="analytics-ai-report-section"
        className="rounded-2xl border border-border bg-surface p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                {isEn
                  ? 'AI Diagnostic Report (Local Precision Stats)'
                  : 'AI 深度诊断报告（本地精准统计）'}
              </h2>
            </div>
            <p className="text-xs text-muted-foreground">
              {isEn
                ? 'All core statistics are deterministically computed on-device into a compact snapshot to prevent hallucinated numbers; every referenced concept opens directly for review.'
                : '所有核心统计由本地确定性公式精确算出并压缩为紧凑快照，严禁模型编造数据；报告中提及的知识点均可一键直达复习。'}
            </p>
          </div>
          <div className="text-xs text-muted-foreground tabular-nums">
            {hasReadyAiProfile ? (
              <Badge variant="ok">
                {isEn
                  ? `Model: ${activeProfile.model || activeProfile.name}`
                  : `当前模型：${activeProfile.model || activeProfile.name}`}
              </Badge>
            ) : (
              <Badge variant="neutral">
                {isEn
                  ? 'No API Key · Offline pack available'
                  : '未配置 API Key · 离线数据包可用'}
              </Badge>
            )}
          </div>
        </div>

        {/* 3 Preset Pill Selectors */}
        <div
          role="radiogroup"
          aria-label={isEn ? 'Select diagnostic report preset' : '选择诊断报告场景'}
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
        >
          {REPORT_PRESETS.map((preset) => {
            const active = presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`analytics-preset-${preset.id}`}
                onClick={() => setPresetId(preset.id)}
                className={cn(
                  'rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer',
                  active
                    ? 'border-primary bg-primary-soft/35 ring-1 ring-primary/25'
                    : 'border-border bg-surface-subtle/35 hover:border-primary/40',
                )}
              >
                <div className="text-xs font-semibold text-foreground">
                  {isEn ? preset.label.en : preset.label.zh}
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  {isEn ? preset.desc.en : preset.desc.zh}
                </p>
              </button>
            );
          })}
        </div>

        {/* Action Row — STRICTLY 1 Primary CTA across the entire AnalyticsDashboard */}
        <div className="flex flex-wrap items-center gap-2">
          {isStreaming ? (
            <Button
              size="sm"
              variant="outline"
              data-testid="analytics-stop-report-btn"
              onClick={handleStopStreaming}
            >
              <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
              {t('ai.stop')}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="default"
              data-testid="analytics-generate-report-btn"
              disabled={!hasReadyAiProfile}
              onClick={() => void handleGenerateReport()}
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
              {isEn ? 'Generate AI Diagnostic Report' : '生成 AI 诊断报告'}
            </Button>
          )}

          <Button
            size="sm"
            variant="outline"
            data-testid="analytics-copy-pack-btn"
            onClick={() => void handleCopyDiagnosticsPack()}
          >
            {copiedPack ? (
              <>
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                {isEn ? 'Diagnostics Pack Copied' : '已复制诊断数据包'}
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                {isEn ? 'Copy Diagnostics Pack (Markdown)' : '复制诊断数据包 (Markdown)'}
              </>
            )}
          </Button>

          {draftMarkdown && !isStreaming && (
            <>
              <Button
                size="sm"
                variant="outline"
                data-testid="analytics-save-report-btn"
                disabled={draftSaved}
                onClick={() => void handleSaveDraftReport()}
              >
                <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
                {draftSaved
                  ? isEn
                    ? 'Report Saved'
                    : '已保存报告'
                  : isEn
                    ? 'Save Report'
                    : '保存报告'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  handleExportReportMd(
                    draftTitle || getPresetLabel(presetId, locale),
                    draftMarkdown,
                  )
                }
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                {isEn ? 'Export .md' : '导出 .md'}
              </Button>
            </>
          )}
        </div>

        {/* Calm Offline / No-API-Key Banner */}
        {!hasReadyAiProfile && (
          <div
            data-testid="analytics-no-api-banner"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle/50 px-3.5 py-3 text-xs"
          >
            <div className="space-y-0.5 text-muted-foreground leading-relaxed">
              <div className="font-medium text-foreground">
                {isEn
                  ? 'No in-app AI API key configured — use the offline diagnostics pack with zero setup'
                  : '当前未配置站内 AI API Key，您可零配置使用离线诊断数据包'}
              </div>
              <p>
                {isEn
                  ? 'Click "Copy Diagnostics Pack (Markdown)" above to paste into ChatGPT / DeepSeek / Claude / Gemini for a full diagnosis, or configure your AI API in the AI Tutor panel.'
                  : '点击上方「复制诊断数据包 (Markdown)」直接粘贴到 ChatGPT / DeepSeek / Claude / Gemini 获取深度诊断，或在 AI 助教面板中配置 AI 接口。'}
              </p>
            </div>
            <Button
              size="xs"
              variant="outline"
              onClick={() => openAiTutor()}
              className="shrink-0"
            >
              {isEn ? 'Configure API' : '前往配置 API'}
              <ArrowRight className="h-3 w-3" strokeWidth={1.75} />
            </Button>
          </div>
        )}

        {/* Stream Error Banner */}
        {streamError && (
          <div className="rounded-xl border border-sem-core/30 bg-sem-core-soft/40 px-3.5 py-2.5 text-xs text-sem-core">
            {isEn ? `Generation failed: ${streamError}` : `生成失败：${streamError}`}
          </div>
        )}

        {/* Live / Generated Report Output */}
        {(draftMarkdown || isStreaming) && (
          <div
            data-testid="analytics-live-report"
            className="rounded-xl border border-primary/25 bg-surface-subtle/25 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                <FileText className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                <span>{draftTitle || getPresetLabel(presetId, locale)}</span>
                {isStreaming && (
                  <Badge variant="primary" className="text-[10px]">
                    {isEn ? 'Streaming…' : '流式生成中…'}
                  </Badge>
                )}
              </div>
              {draftModelName && (
                <span className="font-mono text-[11px] text-muted-foreground">{draftModelName}</span>
              )}
            </div>

            {draftMarkdown ? (
              <ReportMarkdownWithConcepts
                markdown={draftMarkdown}
                course={activeCourse}
                onSelectConcept={(cid) => openConceptDrawer(cid)}
              />
            ) : (
              <p className="text-xs text-muted-foreground">
                {isEn ? 'Waiting for model response…' : '正在等待模型响应…'}
              </p>
            )}
          </div>
        )}

        {/* Saved Reports Archive & Side-by-Side Comparison */}
        <div className="border-t border-border pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <h3 className="text-xs font-semibold text-foreground">
                {isEn
                  ? `Saved Diagnostic Reports (${studyReports.length})`
                  : `历史诊断报告归档 (${studyReports.length})`}
              </h3>
              <p className="text-[11px] text-muted-foreground">
                {isEn
                  ? 'Select any 2 archived reports to compare mastery, retention, and mistake progress side by side.'
                  : '勾选任意 2 份历史报告可展开并排对比，直观追踪掌握率、保持率与错题攻克进展。'}
              </p>
            </div>
            {compareIds.length > 0 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => setCompareIds([])}
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
                {isEn
                  ? `Clear comparison (${compareIds.length}/2)`
                  : `清除对比 (${compareIds.length}/2)`}
              </Button>
            )}
          </div>

          {studyReports.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface-subtle/25 px-4 py-5 text-center text-xs text-muted-foreground">
              {isEn
                ? 'No saved diagnostic reports yet. Generate a report and click "Save Report" to archive and compare progress over time.'
                : '暂无已保存的诊断报告。生成报告后点击「保存报告」，即可长期留档并与后续报告进行对比。'}
            </div>
          ) : (
            <div className="space-y-2">
              {studyReports.map((rep: StudyReportRecord) => {
                const isExpanded = expandedReportId === rep.id;
                const isCompared = compareIds.includes(rep.id);
                const snap = parseReportSnapshot(rep.diagnosticsSnapshotJson);
                return (
                  <div
                    key={rep.id}
                    className={cn(
                      'rounded-xl border p-3 transition-colors',
                      isCompared
                        ? 'border-primary/45 bg-primary-soft/15'
                        : 'border-border bg-surface-subtle/30',
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={isCompared}
                          onChange={() => toggleCompareSelection(rep.id)}
                          aria-label={
                            isEn
                              ? `Select report "${rep.title}" for side-by-side comparison`
                              : `选择报告「${rep.title}」参与双报告对比`
                          }
                          className="h-3.5 w-3.5 shrink-0 rounded border-border accent-primary cursor-pointer"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-foreground">
                              {rep.title}
                            </span>
                            <Badge variant="default" className="text-[10px]">
                              {getPresetLabel(rep.presetId, locale)}
                            </Badge>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                            <span>{formatReportDate(rep.createdAt, locale)}</span>
                            {rep.modelName && <span className="font-mono">{rep.modelName}</span>}
                            {snap && (
                              <span>
                                {isEn
                                  ? `Mastery ${snap.kpis.masteryRatePct}% · Retention ${
                                      snap.kpis.retentionDisplayPct !== null
                                        ? `${snap.kpis.retentionDisplayPct}%`
                                        : '—'
                                    } · Due ${snap.kpis.dueTodayCount}`
                                  : `掌握 ${snap.kpis.masteryRatePct}% · 保持 ${
                                      snap.kpis.retentionDisplayPct !== null
                                        ? `${snap.kpis.retentionDisplayPct}%`
                                        : '—'
                                    } · 到期 ${snap.kpis.dueTodayCount}`}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() =>
                            setExpandedReportId((prev) => (prev === rep.id ? null : rep.id))
                          }
                        >
                          {isExpanded ? (isEn ? 'Hide' : '收起') : isEn ? 'View' : '查看'}
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => handleExportReportMd(rep.title, rep.markdownContent)}
                          title={isEn ? 'Export as .md file' : '导出为 .md 文件'}
                        >
                          <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => {
                            void deleteStudyReport(rep.id);
                            showToast(isEn ? 'Diagnostic report deleted' : '已删除诊断报告');
                          }}
                          title={isEn ? 'Delete report' : '删除报告'}
                          className="text-muted-foreground hover:text-sem-core"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </Button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-3 border-t border-border/70 pt-3">
                        <ReportMarkdownWithConcepts
                          markdown={rep.markdownContent}
                          course={activeCourse}
                          onSelectConcept={(cid) => openConceptDrawer(cid)}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Side-by-Side Comparison View */}
          {comparedPair && (
            <div
              data-testid="analytics-report-compare"
              className="mt-4 rounded-xl border border-primary/35 bg-surface-subtle/25 p-4 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Columns2 className="h-4 w-4 text-primary" strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {isEn
                      ? 'Side-by-Side Report Comparison (Earlier → Newer)'
                      : '历史报告并排对比（左侧较早 → 右侧较新）'}
                  </span>
                </div>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {formatReportDate(comparedPair.older.createdAt, locale)} →{' '}
                  {formatReportDate(comparedPair.newer.createdAt, locale)}
                </span>
              </div>

              {/* KPI Deltas */}
              <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                <DeltaMetricCard
                  label={isEn ? 'Course Mastery Delta' : '课程掌握率变化'}
                  prevValue={comparedPair.olderSnap?.kpis.masteryRatePct ?? null}
                  nextValue={comparedPair.newerSnap?.kpis.masteryRatePct ?? null}
                  unit="%"
                  higherIsBetter={true}
                />
                <DeltaMetricCard
                  label={isEn ? 'Memory Retention Delta' : '记忆保持率变化'}
                  prevValue={comparedPair.olderSnap?.kpis.retentionDisplayPct ?? null}
                  nextValue={comparedPair.newerSnap?.kpis.retentionDisplayPct ?? null}
                  unit="%"
                  higherIsBetter={true}
                />
                <DeltaMetricCard
                  label={isEn ? 'Due Today Load Delta' : '今日到期负荷变化'}
                  prevValue={comparedPair.olderSnap?.kpis.dueTodayCount ?? null}
                  nextValue={comparedPair.newerSnap?.kpis.dueTodayCount ?? null}
                  higherIsBetter={false}
                />
                <DeltaMetricCard
                  label={isEn ? 'Unresolved Errors Delta' : '未攻克错题变化'}
                  prevValue={comparedPair.olderSnap?.unresolvedWrongCount ?? null}
                  nextValue={comparedPair.newerSnap?.unresolvedWrongCount ?? null}
                  higherIsBetter={false}
                />
              </div>

              {/* Dual Markdown Columns */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {[
                  { tag: isEn ? 'Earlier Baseline' : '较早基线', rep: comparedPair.older },
                  { tag: isEn ? 'Newer Review' : '较新复盘', rep: comparedPair.newer },
                ].map(({ tag, rep }) => (
                  <div
                    key={rep.id}
                    className="rounded-xl border border-border bg-surface p-3.5 space-y-2.5 max-h-[460px] overflow-y-auto sk-scroll-pane"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
                      <div className="min-w-0">
                        <Badge variant="neutral" className="mb-1 text-[10px]">
                          {tag} · {formatReportDate(rep.createdAt, locale)}
                        </Badge>
                        <div className="truncate text-xs font-semibold text-foreground">
                          {rep.title}
                        </div>
                      </div>
                    </div>
                    <ReportMarkdownWithConcepts
                      markdown={rep.markdownContent}
                      course={activeCourse}
                      onSelectConcept={(cid) => openConceptDrawer(cid)}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
        </>
      )}
    </div>
  );
}
