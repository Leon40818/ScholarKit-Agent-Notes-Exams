import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Check,
  Clock,
  Columns2,
  Copy,
  Download,
  FileText,
  HardDrive,
  Info,
  Layers,
  Minus,
  Save,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { CompiledCourse } from '@schema/index';
import {
  listAiMemories,
  listAiThreads,
  type AiMemoryRecord,
  type AiThreadRecord,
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
  ActivityHeatmapSvg,
  ExamTrendAndBloomSvg,
  ModuleMasteryBarSvg,
  RetentionLineSvg,
  StabilityHistogramSvg,
  StackedForecastBarSvg,
  WeaknessQuadrantSvg,
} from '@/components/charts/SvgCharts';
import { AiMarkdown } from '@/components/ai/AiMarkdown';
import { OPEN_EXPORT_CENTER_LOCAL_MOUNT_EVENT } from '@/components/shell/ExportCenterDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { cn } from '@/lib/utils';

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
      zh: '聚焦高 ROI 卡点、Bloom 短板与未来 3 天冲刺清单',
      en: 'Focus on high-ROI bottlenecks, Bloom gaps, and a 3-day sprint plan',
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
    label: { zh: 'FSRS 节奏调优', en: 'FSRS Cadence Tuning' },
    desc: {
      zh: '诊断留存曲线、30 天削峰策略与高遗忘卡拆解',
      en: 'Diagnose retention curves, 30-day peak shaving, and high-lapse cards',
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
    openConceptDrawer,
    navigate,
    saveStudyReport,
    deleteStudyReport,
    showToast,
    openExportCenter,
    openAiTutor,
  } = useStudy();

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

  const retentionBadgeMeta =
    analytics.kpis.retentionSource === 'actual'
      ? { label: isEn ? 'Measured Retention' : '实测 True Retention', variant: 'ok' as const }
      : analytics.kpis.retentionSource === 'estimated'
        ? { label: isEn ? 'Est. Retrievability' : '估算可提取度', variant: 'warn' as const }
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
                ? 'Live local aggregation of mastery, FSRS retention curves, exam trends, and weakness quadrants'
                : '本地实时聚合熟练度、FSRS 复习曲线、模考表现与薄弱象限'}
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
                  ? 'Saved locally in browser IndexedDB'
                  : '浏览器 IndexedDB 本地保存'}
            </span>
          </button>
        </div>

        {/* Cold-start transparency notice when fsrsReviewLogs is empty */}
        {fsrsReviewLogs.length === 0 && (
          <div
            data-testid="analytics-cold-start-note"
            className="flex items-start gap-2 rounded-xl border border-border bg-surface-subtle/45 px-3.5 py-2.5 text-xs text-muted-foreground"
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} aria-hidden="true" />
            <p className="leading-relaxed">
              {isEn
                ? 'No FSRS review logs recorded for this course yet. A cold-start view has been generated from existing card states, concept mastery ratings, errors, and exam data; retention will automatically switch to measured True Retention after your first review.'
                : '当前课程尚未产生 FSRS 复习流水记录，系统已自动依据既有卡片状态、知识点熟练度、错题与模考数据即时生成冷启动视图；完成首次间隔复习后，记忆保持率将自动切换为实测 True Retention。'}
            </p>
          </div>
        )}
      </header>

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
                  ? 'Estimated from FSRS stability curve'
                  : '由 FSRS 稳定性公式推算'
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
                  ? 'AI Diagnostic Report (BYOK Deterministic Input)'
                  : 'AI 深度诊断报告（BYOK 本地精算输入）'}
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
                  ? 'Click "Copy Diagnostics Pack (Markdown)" above to paste into ChatGPT / DeepSeek / Claude / Gemini for a full diagnosis, or configure your BYOK API in the AI Tutor panel.'
                  : '点击上方「复制诊断数据包 (Markdown)」直接粘贴到 ChatGPT / DeepSeek / Claude / Gemini 获取深度诊断，或在 AI 助教面板中配置 BYOK API。'}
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
    </div>
  );
}
