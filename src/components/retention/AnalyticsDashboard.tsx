import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isShowcaseDemoEnabled } from '@/demo/showcase-seed';
import {
  Activity,
  AlertTriangle,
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
  Flag,
  HardDrive,
  Info,
  Layers,
  Minus,
  Save,
  Sparkles,
  Square,
  Target,
  Trash2,
  TrendingDown,
  X,
  Zap,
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
import { fuzzyMatchesText } from '@/lib/fuzzy-search';
import { useStudy } from '@/engine/study-context';
import {
  buildAnalyticsSnapshot,
  buildDiagnosticsReportPrompt,
  buildLearningDiagnosticsPack,
  formatDiagnosticsPackMarkdown,
  type LearningDiagnosticsPack,
} from '@/lib/learning-analytics';
import {
  OBJ_SUB_QUADRANT_META,
  Q1_SUBTYPE_META,
  compareAttempts,
  computeCrossDimStudyInsights,
  computeD6PriorityScore,
  computeExamDiagnostics,
  computeObjectiveVsSubjectiveMatrix,
  resolveAttemptQuestions,
  type ObjSubQuadrantKey,
} from '@/lib/exam-diagnostics';
import { getCourseConceptImportanceMap } from '@/lib/concept-importance';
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
import { ChartInsightBanner } from '@/components/charts/ChartInsightBanner';
import { ChartResetButton } from '@/components/charts/ChartResetButton';
import { PageSheet } from '@/components/ui/page-sheet';
import {
  InteractiveChartLegendGroup,
  InteractiveChartLegendItem,
  SVG_MICRO_SCALE_CLASS,
  getSvgMicroScaleStyle,
  toggleMultiSelectKey,
} from '@/components/charts/InteractiveChartLegend';
import { CHART_COLORS } from '@/components/charts/chart-primitives';
import {
  ExamArchiveLongitudinalPanels,
  type ExamArchiveQuestionTarget,
} from '@/components/retention/ExamArchiveLongitudinalPanels';
import {
  routeActivityHeatmapInsight,
  routeExamTrendBloomInsight,
  routeForecast30dInsight,
  routeModuleMasteryInsight,
  routeRetentionLineInsight,
  routeStabilityHistogramInsight,
  routeWeaknessQuadrantInsight,
  type ChartInsightAction,
} from '@/lib/chart-insight-router';
import { ExamDiagnosticWorkspace } from '@/components/exam/ExamDiagnosticWorkspace';
import { DataLedgerTable, type DataLedgerColumn } from '@/components/ui/data-ledger-table';
import { AiMarkdown } from '@/components/ai/AiMarkdown';
import { OPEN_EXPORT_CENTER_LOCAL_MOUNT_EVENT } from '@/components/shell/ExportCenterDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  PageInfoButton,
  type TabScopedInfoGuide,
} from '@/components/ui/page-info-button';
import { UnderlineTabs } from '@/components/ui/underline-tabs';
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
// Main AnalyticsDashboard View & Controlled Focus Tour Contract (v4.7 B2)
// ---------------------------------------------------------------------------

export type AnalyticsTabId = 'overview' | 'exams' | 'weak_topics';

export type AnalyticsAnchorId =
  | 'obj-sub-matrix'
  | 'transitions-stamina'
  | 'blindspots-flags'
  | 'priority-board';

export type WeakTopicFilterKey =
  | 'all'
  | 'priority'
  | 'exam_missed'
  | 'high_lapse'
  | 'illusion'
  | 'flag_audit';

export interface AnalyticsFocusSection {
  tab: AnalyticsTabId;
  /**
   * Optional preset filter for `weak_topics` tab.
   * Accepts canonical filter keys (`all` | `priority` | `exam_missed` | `high_lapse` | `illusion` | `flag_audit`)
   * as well as plain-language aliases (`false_mastery` -> `illusion`, `exam_roi` -> `priority`).
   */
  weakPresetFilter?: string;
  anchorId: AnalyticsAnchorId;
  nonce: number;
}

export interface AnalyticsDashboardProps {
  focusSection?: AnalyticsFocusSection | null;
}

const FOCUS_HIGHLIGHT_CLASS =
  'ring-2 ring-primary/70 ring-offset-2 ring-offset-background shadow-md';

function resolveWeakPresetFilter(raw?: string): WeakTopicFilterKey | null {
  if (!raw) return null;
  switch (raw) {
    case 'all':
      return 'all';
    case 'priority':
    case 'exam_roi':
    case 'priority_board':
      return 'priority';
    case 'illusion':
    case 'false_mastery':
    case 'blindspots':
      return 'illusion';
    case 'flag_audit':
    case 'flags':
      return 'flag_audit';
    case 'exam_missed':
      return 'exam_missed';
    case 'high_lapse':
      return 'high_lapse';
    default:
      return null;
  }
}

export function AnalyticsDashboard({ focusSection = null }: AnalyticsDashboardProps = {}) {
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';
  const {
    activeCourse,
    conceptProgress,
    fsrsCards,
    fsrsDeckSettings,
    fsrsReviewLogs,
    dailyStudyStats,
    studyReports,
    examAttempts,
    wrongItems,
    localMountStatus,
    getConceptStatus,
    setConceptFlag,
    markConceptWeakness,
    openConceptDrawer,
    openQuestionDrawer,
    navigate,
    saveStudyReport,
    deleteStudyReport,
    showToast,
    openExportCenter,
    openAiTutor,
  } = useStudy();

  const [activeTab, setActiveTab] = useState<AnalyticsTabId>(
    () => focusSection?.tab ?? 'overview',
  );
  const [openedAttemptId, setOpenedAttemptId] = useState<string | null>(null);
  const [compareAttemptIds, setCompareAttemptIds] = useState<string[]>([]);
  const [selectedObjSubQuads, setSelectedObjSubQuads] = useState<ObjSubQuadrantKey[]>([]);
  const [hoveredObjSubQuad, setHoveredObjSubQuad] = useState<ObjSubQuadrantKey | null>(null);
  const [hoveredObjSubConceptId, setHoveredObjSubConceptId] = useState<string | null>(null);
  const [weakTopicFilter, setWeakTopicFilter] = useState<WeakTopicFilterKey>(
    () => resolveWeakPresetFilter(focusSection?.weakPresetFilter) ?? 'all',
  );
  const [highlightedAnchor, setHighlightedAnchor] = useState<AnalyticsAnchorId | null>(null);
  const lastSyncedFocusNonceRef = useRef<number | null>(null);
  const lastHandledFocusNonceRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const tRef = useRef(t);
  tRef.current = t;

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

  // Stage 1: Sync tab, archive view, and preset filter whenever a new focusSection nonce arrives
  useEffect(() => {
    if (!focusSection) return;
    if (lastSyncedFocusNonceRef.current === focusSection.nonce) return;
    lastSyncedFocusNonceRef.current = focusSection.nonce;

    setActiveTab(focusSection.tab);
    if (focusSection.tab === 'exams') {
      setOpenedAttemptId(null);
    }
    if (focusSection.tab === 'weak_topics') {
      const mapped = resolveWeakPresetFilter(focusSection.weakPresetFilter);
      if (mapped) {
        setWeakTopicFilter(mapped);
      }
    }
  }, [focusSection]);

  // Stage 2: Smooth-scroll & flash 2s highlight ring ONLY after the target tab/view has committed in DOM.
  // Marking lastHandledFocusNonceRef inside the rAF callback also keeps this StrictMode-safe.
  useEffect(() => {
    if (!focusSection) return;
    if (lastHandledFocusNonceRef.current === focusSection.nonce) return;
    if (activeTab !== focusSection.tab) return;
    if (focusSection.tab === 'exams' && openedAttemptId !== null) return;
    const expectedWeakFilter =
      focusSection.tab === 'weak_topics'
        ? resolveWeakPresetFilter(focusSection.weakPresetFilter)
        : null;
    if (expectedWeakFilter && weakTopicFilter !== expectedWeakFilter) return;

    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        if (lastHandledFocusNonceRef.current === focusSection.nonce) return;
        lastHandledFocusNonceRef.current = focusSection.nonce;

        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current);
          highlightTimerRef.current = null;
        }

        const target = document.querySelector<HTMLElement>(
          `[data-analytics-anchor="${focusSection.anchorId}"]`,
        );
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          setHighlightedAnchor(focusSection.anchorId);
          highlightTimerRef.current = window.setTimeout(() => {
            setHighlightedAnchor((cur) => (cur === focusSection.anchorId ? null : cur));
            highlightTimerRef.current = null;
          }, 2000);
        } else {
          showToastRef.current(tRef.current('analytics.demo.missingSignalToast'));
        }
      });
    });

    return () => {
      cancelled = true;
      if (raf1) window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [focusSection, activeTab, openedAttemptId, weakTopicFilter]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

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

  const [forecastCapacity, setForecastCapacity] = useState<number>(20);

  const chartInsights = useMemo(
    () => ({
      heatmap: routeActivityHeatmapInsight(
        analytics.heatmapDays,
        analytics.kpis.currentStreakDays,
        analytics.kpis.longestStreakDays,
      ),
      forecast: routeForecast30dInsight(
        analytics.forecast30d,
        analytics.peakDay,
        forecastCapacity,
      ),
      retention: routeRetentionLineInsight(
        analytics.retentionWeekly,
        analytics.retrievabilityHistogram,
        analytics.kpis.retentionSource,
        analytics.kpis.retentionDisplayPct,
      ),
      stability: routeStabilityHistogramInsight(
        analytics.stabilityHistogram,
        analytics.highLapseCards,
      ),
      moduleMastery: routeModuleMasteryInsight(analytics.moduleMastery),
      examTrendBloom: routeExamTrendBloomInsight(analytics.examTrend, analytics.bloomStats),
      quadrant: routeWeaknessQuadrantInsight(analytics.quadrantPoints),
    }),
    [analytics, forecastCapacity],
  );

  const handleChartInsightAction = useCallback(
    (action: ChartInsightAction) => {
      if (action.kind === 'open_concept' && action.payload) {
        openConceptDrawer(action.payload);
      } else if (action.kind === 'open_module' && action.payload) {
        navigate({ view: 'module', moduleId: action.payload });
      } else if (action.kind === 'jump_flashcards') {
        navigate({ view: 'flashcards' });
      }
    },
    [navigate, openConceptDrawer],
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

  // T4 Cross-Exam Objective vs. Subjective 4-Quadrant Matrix + D1–D6 Streamlined Insights
  const objSubMatrix = useMemo(
    () =>
      computeObjectiveVsSubjectiveMatrix({
        course: activeCourse,
        attempts: courseAttemptsSorted,
      }),
    [activeCourse, courseAttemptsSorted],
  );

  const crossDimInsights = useMemo(
    () =>
      computeCrossDimStudyInsights({
        course: activeCourse,
        attempts: courseAttemptsSorted,
        conceptProgress,
        fsrsCards,
        wrongItems,
        getConceptStatus,
      }),
    [activeCourse, courseAttemptsSorted, conceptProgress, fsrsCards, wrongItems, getConceptStatus],
  );

  const filteredObjSubPoints = useMemo(() => {
    if (selectedObjSubQuads.length === 0) return objSubMatrix.points;
    return objSubMatrix.points.filter((p) => selectedObjSubQuads.includes(p.quadrant));
  }, [objSubMatrix.points, selectedObjSubQuads]);

  const handleOpenArchiveQuestionDrawer = useCallback(
    (target: ExamArchiveQuestionTarget) => {
      const matchedAttempt =
        (target.attemptId
          ? courseAttemptsSorted.find((a) => a.id === target.attemptId)
          : undefined) ??
        courseAttemptsSorted.find((a) => a.examId === target.examId);
      const attemptQs = matchedAttempt
        ? resolveAttemptQuestions(matchedAttempt, activeCourse)
        : [];
      let targetQ = attemptQs.find((q) => q.id === target.questionId);
      if (!targetQ) {
        const directExam = activeCourse.exams.find((e) => e.id === target.examId);
        targetQ = directExam?.questions.find((q) => q.id === target.questionId);
      }
      if (!targetQ) {
        for (const ex of activeCourse.exams) {
          const hit = ex.questions.find((q) => q.id === target.questionId);
          if (hit) {
            targetQ = hit;
            break;
          }
        }
      }
      const fallbackTitle =
        target.examTitle ??
        matchedAttempt?.title ??
        activeCourse.exams.find((e) => e.id === target.examId)?.title ??
        target.examId;
      openQuestionDrawer({
        examId: target.examId,
        questionId: target.questionId,
        question: targetQ,
        examTitle: fallbackTitle,
        response: matchedAttempt?.responses?.[target.questionId],
        attemptId: matchedAttempt?.id ?? target.attemptId,
        revealSolution: true,
      });
    },
    [courseAttemptsSorted, activeCourse, openQuestionDrawer],
  );

  const handleBoostLongitudinalConcepts = useCallback(
    async (conceptIds: string[]) => {
      if (conceptIds.length === 0) return;
      for (const cid of conceptIds) {
        await markConceptWeakness(cid, {
          source: 'wrong_item',
          reason: isEn
            ? 'Exam longitudinal penetration diagnosis'
            : '测验档案四层穿透诊断强化',
          boostFsrs: true,
          boostLevel: 2,
          lowerMasteryTo2: false,
        });
      }
      showToast(
        isEn
          ? `Added ${conceptIds.length} concept(s) to today's priority flashcards`
          : `已将 ${conceptIds.length} 个知识点加入今日优先闪卡强化`,
      );
    },
    [markConceptWeakness, isEn, showToast],
  );

  // Tab 3: Course-wide weak topics ledger (D6 real-weight priority + D1/D2/D4 insight signals)
  interface CourseWeakTopicRow {
    conceptId: string;
    titleZh: string;
    titleEn: string;
    moduleLabel: string;
    examScorePct: number | null;
    examMissedCount: number;
    examTotalCount: number;
    examMarkSharePct: number;
    masteryScore: number;
    cardCount: number;
    dueCardCount: number;
    totalLapses: number;
    downstreamCount: number;
    priorityScore: number;
    hasD1TransferGap: boolean;
    hasD2FluencyIllusion: boolean;
    d4UnflaggedHighRisk: boolean;
    d4RemovableRedFlag: boolean;
  }

  const courseWeakTopicRows: CourseWeakTopicRow[] = useMemo(() => {
    const topo = computeCourseTopology(activeCourse);
    const importanceMap = getCourseConceptImportanceMap(activeCourse);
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
      const masteryScore = masteryToScore(masteryStatus) * 20;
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

      const importanceScore = importanceMap.get(cid)?.score ?? 50;
      const priorityScore = computeD6PriorityScore({
        importanceScore,
        examScorePct,
        masteryScore,
        totalLapses: cardInfo.lapses,
        downstreamCount,
      });

      return {
        conceptId: cid,
        titleZh: ctx.concept.titleZh,
        titleEn: ctx.concept.titleEn,
        moduleLabel,
        examScorePct,
        examMissedCount: ex?.missed ?? 0,
        examTotalCount: ex?.count ?? 0,
        examMarkSharePct: crossDimInsights.conceptExamMarkSharePct.get(cid) ?? 0,
        masteryScore,
        cardCount: cardInfo.count,
        dueCardCount: cardInfo.due,
        totalLapses: cardInfo.lapses,
        downstreamCount,
        priorityScore,
        hasD1TransferGap: crossDimInsights.d1TransferGapIds.has(cid),
        hasD2FluencyIllusion: crossDimInsights.d2FluencyIllusionIds.has(cid),
        d4UnflaggedHighRisk: crossDimInsights.d4UnflaggedHighRiskIds.has(cid),
        d4RemovableRedFlag: crossDimInsights.d4RemovableRedFlagIds.has(cid),
      };
    });
  }, [activeCourse, courseAttemptsSorted, fsrsCards, getConceptStatus, isEn, crossDimInsights]);

  const filteredWeakTopics = useMemo(() => {
    switch (weakTopicFilter) {
      case 'priority':
        return courseWeakTopicRows.filter((r) => r.priorityScore >= 30);
      case 'exam_missed':
        return courseWeakTopicRows.filter((r) => r.examMissedCount > 0);
      case 'high_lapse':
        return courseWeakTopicRows.filter((r) => r.totalLapses > 0);
      case 'illusion':
        return courseWeakTopicRows.filter((r) => r.hasD1TransferGap || r.hasD2FluencyIllusion);
      case 'flag_audit':
        return courseWeakTopicRows.filter((r) => r.d4UnflaggedHighRisk || r.d4RemovableRedFlag);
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
          <div className="min-w-0 space-y-1">
            <div className="truncate font-medium text-foreground">
              {isEn ? r.titleEn : r.titleZh}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
              <span>{r.moduleLabel}</span>
              {r.examMarkSharePct > 0 && (
                <span className="font-mono text-foreground/75">
                  · {isEn ? `~${r.examMarkSharePct}% exam share` : `历卷占比 ~${r.examMarkSharePct}%`}
                </span>
              )}
              {r.hasD1TransferGap && (
                <span
                  data-testid="insight-d1-badge"
                  title={
                    isEn
                      ? 'Flashcard feels solid, yet recent exam score <= 50% — drill variations & comparison tables.'
                      : '闪卡已背熟但考场换问法得分 ≤ 50% — 建议改练变式与对照表'
                  }
                  className="inline-flex items-center rounded-full border border-sem-warn/45 bg-sem-warn-soft/55 px-1.5 py-0.25 text-[10px] font-medium text-sem-warn"
                >
                  {isEn ? 'Memorized, Missed on Exam' : '背熟了，但换问法会错'}
                </span>
              )}
              {r.hasD2FluencyIllusion && (
                <span className="inline-flex items-center gap-1">
                  <span
                    data-testid="insight-d2-badge"
                    className="inline-flex items-center rounded-full border border-sem-core/45 bg-sem-core-soft/55 px-1.5 py-0.25 text-[10px] font-medium text-sem-core"
                  >
                    {isEn ? 'Asked AI, Still Missed' : '听懂了，独立做还错'}
                  </span>
                  <button
                    type="button"
                    data-testid="insight-d2-quiz-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      openAiTutor({
                        conceptId: r.conceptId,
                        promptPreset: isEn
                          ? `I asked about "${r.titleEn}" several times before my exam yet still scored low. Quiz me backwards with 2 short diagnostic questions (don't reveal answers until I reply) to test whether I truly grasp the mechanism.`
                          : `知识点「${r.titleZh}」我考前问过 AI 多次但独立做题还是失分。请反向出 2 道短小精悍的追问/变式题考考我（先不要直接给答案），帮我暴露真正的思维卡点。`,
                        startNewThread: false,
                      });
                    }}
                    className="inline-flex items-center gap-0.5 rounded border border-primary/40 bg-primary-soft/45 px-1.5 py-0.25 text-[10px] font-medium text-primary hover:bg-primary-soft/80 cursor-pointer"
                  >
                    <Sparkles className="h-2.5 w-2.5" strokeWidth={1.75} />
                    {isEn ? 'Quiz Me' : '让 AI 反向考考我'}
                  </button>
                </span>
              )}
            </div>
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
        header: isEn ? 'Best-Value Priority' : '考前最划算顺序',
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
              <Zap className="h-3 w-3" strokeWidth={1.75} />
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

  const insightBadgeContrastClass =
    '[--sk-chart-core-ink:#9F1239] [--sk-chart-core-soft:rgba(244,63,94,0.12)] [--sk-chart-warn-ink:#92400E] [--sk-chart-warn-soft:rgba(245,158,11,0.14)] [--sk-chart-ok-ink:#065F46] [--sk-chart-ok-soft:rgba(16,185,129,0.13)] dark:[--sk-chart-core-ink:#FFE4E6] dark:[--sk-chart-core-soft:rgba(159,18,57,0.58)] dark:[--sk-chart-warn-ink:#FEF3C7] dark:[--sk-chart-warn-soft:rgba(146,64,14,0.55)] dark:[--sk-chart-ok-ink:#D1FAE5] dark:[--sk-chart-ok-soft:rgba(6,95,70,0.55)]';

  const analyticsTabGuides = useMemo<Record<AnalyticsTabId, TabScopedInfoGuide>>(
    () =>
      isEn
        ? {
            overview: {
              tabLabel: 'Global Overview',
              what: 'Brings together course mastery, memory retention health, daily activity heatmaps, 30-day review workload forecasts, card maturity, and AI phase review reports.',
              outcome:
                'Gives you a 3-second pulse on retention stability and upcoming review load, plus saveable AI diagnostic reports for longitudinal self-tracking.',
              how: [
                'Check the top 4 core metrics and target retention delta to see whether memory retention and today’s due queue are on track.',
                'Scroll through the activity heatmap, forecast bars, and card maturity breakdown to spot overload peaks or steep forgetting drops.',
                'Use the AI Phase Diagnostic section below to generate, save, and compare periodic study reviews side by side.',
              ],
              tips: [
                'Hover any chart legend item to cross-highlight related series; click chart bars or points to jump straight to remediation.',
              ],
            },
            exams: {
              tabLabel: 'Exam Diagnostic Archive',
              what: 'Archives every completed mock exam and error drill, allowing you to reopen full diagnostic workspaces and compare any two attempts longitudinally.',
              outcome:
                'Turns isolated scores into a clear growth curve across real mastery, pacing speed, and objective-vs-subjective quadrant shifts.',
              how: [
                'Click any row in the archive ledger to reopen its full interactive diagnostic workspace and inspect individual attempts in the side drawer.',
                'Check any 2 historical attempts to reveal side-by-side deltas in score, true mastery, timing, and error patterns.',
                'Use the Objective vs. Subjective quadrant matrix below to hover quadrants, jump back to lectures, or drill missed questions.',
              ],
              tips: [
                'Press / inside the archive table to quickly filter historical attempts by exam title or date.',
              ],
            },
            weak_topics: {
              tabLabel: 'Course Weak Topics',
              what: 'Combines Smart Flag Audit, false-fluency alerts (memorized or asked AI yet still missed in exams), and a priority-ranked course-wide weak topics ledger.',
              outcome:
                'Eliminates low-return busywork by surfacing the exact high-frequency, high-gap concepts that unlock the biggest pre-exam score gains.',
              how: [
                'Review the top Smart Flag Audit strip to add missing red flags on high-risk concepts or clear flags on mastered items.',
                'Use the quick filter pills (High Priority, False Fluency, Flag Audit, Exam Missed, Card Lapses) to narrow the table.',
                'Click any concept row to study it in the side drawer, or click "Drill Top 8 Cards" to launch an immediate targeted flashcard sprint.',
              ],
              tips: [
                'Rows are ranked by historical exam frequency × score gap × downstream prerequisite leverage; click any column header to re-sort.',
              ],
            },
          }
        : {
            overview: {
              tabLabel: '全局学习概览',
              what: '集中呈现课程掌握率、记忆留存健康度、每日活跃热力图、30 天复习负荷预测、闪卡成熟度分布以及页面底部的 AI 阶段复盘诊断报告。',
              outcome:
                '3 秒把握全局备考节奏与记忆衰减趋势，并在同一视图内生成、保存与纵向对比不同阶段的 AI 复盘报告。',
              how: [
                '先看顶部 4 格核心指标与目标留存率差值，快速确认记忆保持率与今日到期负荷是否处于健康区间。',
                '浏览活跃热力图、负荷预测与卡片成熟度分布，定位即将到来的复习高峰或遗忘陡降区间。',
                '下滑至底部「AI 阶段复盘诊断」选择预设视角生成报告，保存后可勾选任意两份报告展开双栏变化对比。',
              ],
              tips: [
                '悬停任意图表图例可联动高亮数据项；若尚未产生闪卡记录，系统会基于现有自评与测验自动生成冷启动基线。',
              ],
            },
            exams: {
              tabLabel: '测验诊断档案',
              what: '完整归档历次模拟考与错题重刷记录，支持随时重开考后诊断工作台，并勾选任意 2 场测验展开纵向进步对比。',
              outcome:
                '将孤立分数转化为清晰的跨卷成长曲线，直观看见实考得分、真实掌握率与客观/主观四象限能力的演变。',
              how: [
                '点击档案表任意一行即可重新打开该场完整诊断工作台，点击单题或图表柱条可在右侧抽屉还原当时作答与解析。',
                '勾选任意 2 场历史测验展开两场纵向对比，直观看见提分幅度、答题提速与顽固错题的消解情况。',
                '在客观题 vs 主观题四象限矩阵中悬停象限或条目，一键定位对应讲义或发起针对性重刷。',
              ],
              tips: [
                '在档案表搜索框按 / 可快速按试卷名或日期定位某一场历史测验。',
              ],
            },
            weak_topics: {
              tabLabel: '全课薄弱点总表',
              what: '整合考前红旗巡检、虚假熟练提醒（背熟或问过 AI 仍失分）以及按考前性价比排序的全课薄弱知识点总表。',
              outcome:
                '避开盲目刷题的伪忙碌，把有限考前时间精准投向考频高、失分缺口大且能带动下游知识链的关键盲区。',
              how: [
                '优先处理顶部「考前红旗巡检」与虚假熟练提醒，一键给漏标高危考点补红旗或为已掌握项撤旗减负。',
                '点击表格左上方的快捷筛选（考前最划算 / 背熟问过仍错 / 标旗巡检 / 考过失分 / 有闪卡遗忘）聚焦目标子集。',
                '点击任意行在右侧抽屉精读知识卡，或点右上角「刷前 8 个薄弱卡」一键进入定向闪卡冲刺。',
              ],
              tips: [
                '默认按「历卷真实考频权重 × 失分缺口 × 下游带动系数」综合降序排列，也可点击任意列头重新排序。',
              ],
            },
          },
    [isEn],
  );

  return (
    <PageSheet
      data-testid="analytics-dashboard"
      maxWidthVariant="page"
      padding="standard"
      className="mb-12"
    >
      {/* Cohesive Top Control Flow: Header + UnderlineTabs -> 16px into Active Tab (preserving 32px between inner sections) */}
      <div data-testid="analytics-intake-shell" className="space-y-4">
      {/* Canvas-First Page Header + UnderlineTabs (C12: Zero White Card Header Box) */}
      <header className="space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary-soft text-primary">
                <BarChart3 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
                {t('analytics.title')}
              </h1>
              <PageInfoButton
                data-testid="analytics-info-btn"
                title={t('analytics.title')}
                tabGuides={analyticsTabGuides}
                activeTabKey={activeTab}
                summary={
                  isEn
                    ? 'Multi-dimensional learning analytics across memory stability, review workload forecast, exam diagnostic archives, and weakness quadrants.'
                    : '多维度洞察课程掌握度、遗忘曲线保留率、未来复习负荷预测，并支持随时回看与对比任意历史模拟卷诊断报告。'
                }
                steps={
                  isEn
                    ? [
                        'Inspect the Overview tab for retention health, review load forecast, and weak-topic clusters.',
                        'Open the Exam Archive tab to re-open any historical report and click any question to inspect your original attempt in the side drawer.',
                        'Select two historical attempts to compare score, timing, and error-pattern deltas side by side.',
                      ]
                    : [
                        '在「总览」查看记忆保留率、每日负荷预测与薄弱考点象限分布。',
                        '切到「历史测验档案」重新打开任意历史报告，点击逐题分析中的「查看原题与解析」或图表柱条可在右侧抽屉还原当时作答。',
                        '勾选任意 2 场历史测验可展开纵向进步对比分析。',
                      ]
                }
              />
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

          <div className="flex flex-wrap items-center gap-2">
            {isShowcaseDemoEnabled() && (
              <a
                href="./demo.html"
                data-testid="analytics-open-sandbox-link"
                className="inline-flex items-center gap-1.5 rounded-lg border border-primary/35 bg-primary-soft/60 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary-soft transition-colors"
                title={
                  isEn
                    ? 'Open 3-persona interactive analytics & exam diagnostics sandbox'
                    : '打开三学生画像对比分析与考情报表沙箱（桌面冲刺 / 触屏降级 / 考前急救）'
                }
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>{isEn ? '3-Persona Sandbox' : '三画像对比沙箱'}</span>
              </a>
            )}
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
        </div>

        {/* 3-Tab Unified Analytics Center Switcher */}
        <UnderlineTabs<AnalyticsTabId>
          items={[
            {
              id: 'overview',
              icon: <BarChart3 className="h-3.5 w-3.5" strokeWidth={1.75} />,
              label: isEn ? 'Global Overview' : '全局学习概览',
              'data-testid': 'analytics-tab-overview',
            },
            {
              id: 'exams',
              icon: <ClipboardCheck className="h-3.5 w-3.5" strokeWidth={1.75} />,
              label: isEn ? 'Exam Diagnostic Archive' : '测验诊断档案',
              badge: (
                <span className="rounded-full bg-surface-subtle px-1.5 py-0.2 font-mono text-[10.5px] tabular-nums text-muted-foreground">
                  {courseAttemptsSorted.length}
                </span>
              ),
              'data-testid': 'analytics-tab-exams',
            },
            {
              id: 'weak_topics',
              icon: <Target className="h-3.5 w-3.5" strokeWidth={1.75} />,
              label: isEn ? 'Course Weak Topics' : '全课薄弱点总表',
              badge: (
                <span className="rounded-full bg-surface-subtle px-1.5 py-0.2 font-mono text-[10.5px] tabular-nums text-muted-foreground">
                  {courseWeakTopicRows.filter((r) => r.priorityScore >= 30).length}
                </span>
              ),
              'data-testid': 'analytics-tab-weak_topics',
            },
          ]}
          value={activeTab}
          onChange={(next) => {
            setActiveTab(next);
            if (next !== 'exams') setOpenedAttemptId(null);
          }}
          ariaLabel={isEn ? 'Analytics sections' : '分析中心视图切换'}
          size="md"
        />

        {/* Cold-start transparency notice when fsrsReviewLogs is empty (Tab 1 only) */}
        {activeTab === 'overview' && fsrsReviewLogs.length === 0 && (
          <div
            data-testid="analytics-cold-start-note"
            className="flex items-start gap-2 border-l-2 border-l-primary bg-primary-soft/15 px-3.5 py-2 text-xs text-muted-foreground"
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
        <div data-testid="analytics-exams-archive-tab" className="space-y-8">
          {openedAttemptPayload ? (
            <ExamDiagnosticWorkspace
              embedded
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
              onJumpToQuestion={(qid) => {
                const targetQ = openedAttemptPayload.questions.find((q) => q.id === qid);
                openQuestionDrawer({
                  examId: openedAttemptPayload.attempt.examId,
                  questionId: qid,
                  question: targetQ,
                  examTitle: openedAttemptPayload.title,
                  response: openedAttemptPayload.attempt.responses?.[qid],
                  attemptId: openedAttemptPayload.attempt.id,
                  revealSolution: true,
                });
              }}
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
                searchPlaceholder={isEn ? 'Filter exam or date (/)' : '筛试卷或日期 (/)'}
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
                  fuzzyMatchesText(q, `${r.title} ${r.dateStr} ${r.attempt.examId}`)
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

              {/* 2-Attempt Longitudinal Delta Comparison (C12 Hairline Band) */}
              {attemptComparison && (
                <section
                  data-testid="analytics-attempt-compare"
                  className="pt-5 border-t border-primary/40 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/75">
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

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:divide-x divide-border/75 text-xs">
                    {attemptComparison.moduleDeltas.length > 0 && (
                      <div className="space-y-2">
                        <h3 className="font-semibold text-foreground">
                          {isEn ? 'Unit Score Changes' : '各单元得分率变化'}
                        </h3>
                        <div className="divide-y divide-border/60 tabular-nums">
                          {attemptComparison.moduleDeltas.map((md) => (
                            <div
                              key={md.moduleId}
                              className="flex items-center justify-between gap-2 py-1.5"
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

                    <div className="lg:pl-6 space-y-2">
                      <h3 className="font-semibold text-foreground">
                        {isEn ? 'Shared Question Outcomes' : '相同题目攻克进展'}
                      </h3>
                      <div className="grid grid-cols-3 divide-x divide-border/75 border-y border-border/75 py-2.5 text-center tabular-nums">
                        <div className="px-2">
                          <div className="font-mono text-lg font-bold text-sem-ok">
                            +{attemptComparison.newlyMasteredQuestionIds.length}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {isEn ? 'Newly Mastered' : '新攻克'}
                          </div>
                        </div>
                        <div className="px-2">
                          <div className="font-mono text-lg font-bold text-sem-core">
                            {attemptComparison.newlyMissedQuestionIds.length}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {isEn ? 'Newly Missed' : '新失手'}
                          </div>
                        </div>
                        <div className="px-2">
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

              {/* W3-T3: Multi-Dimensional Longitudinal & 4-Layer Penetration Panels (C12 Hairline) */}
              <ExamArchiveLongitudinalPanels
                course={activeCourse}
                attempts={courseAttemptsSorted}
                conceptProgress={conceptProgress}
                fsrsCards={fsrsCards}
                getConceptStatus={getConceptStatus}
                onOpenQuestionDrawer={handleOpenArchiveQuestionDrawer}
                onOpenConceptDrawer={(cid) => openConceptDrawer(cid)}
                onBoostConcepts={handleBoostLongitudinalConcepts}
              />

              {/* T4 Ungraded Subjective Notice (P0 guard against 0-mark ungraded drafts) */}
              {objSubMatrix.ungradedSubjectiveCount > 0 && (
                <div
                  data-testid="obj-sub-ungraded-notice"
                  className="flex items-center gap-2 border-l-2 border-l-sem-warn bg-sem-warn-soft/20 px-3.5 py-2 text-xs text-foreground"
                >
                  <Info className="h-4 w-4 shrink-0 text-sem-warn" strokeWidth={1.75} />
                  <span>
                    {isEn
                      ? `${objSubMatrix.ungradedSubjectiveCount} subjective response(s) have not been self-graded yet. Complete rubric checks to include them in cross-exam comparisons.`
                      : `有 ${objSubMatrix.ungradedSubjectiveCount} 道大题尚未自评，完成评分点核对后自动纳入跨卷对比（不会按 0 分误判）。`}
                  </span>
                </div>
              )}

              {/* T4 Cross-Exam Objective vs. Subjective 4-Quadrant Diagnostic Panel (Semantic Sub-Card + Multi-Select + Hover Micro-Scale) */}
              {objSubMatrix.unlocked && (
                <div
                  data-analytics-anchor="obj-sub-matrix"
                  className={cn(
                    'scroll-mt-24 rounded-xl border border-border/75 bg-surface p-4 sm:p-5 space-y-3 transition-shadow duration-300',
                    highlightedAnchor === 'obj-sub-matrix' && FOCUS_HIGHLIGHT_CLASS,
                  )}
                >
                  <section
                    data-testid="obj-sub-matrix-panel"
                    className="space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Target className="h-4 w-4 text-primary" strokeWidth={1.75} />
                          <h2 className="text-sm font-semibold text-foreground">
                            {isEn
                              ? 'Cross-Exam: Objective vs. Subjective Diagnosis'
                              : '跨卷「选择题 vs 大题」四象限诊断'}
                          </h2>
                          <ChartResetButton
                            testId="chart-reset-obj-sub"
                            active={selectedObjSubQuads.length > 0}
                            onReset={() => {
                              setSelectedObjSubQuads([]);
                              setHoveredObjSubQuad(null);
                              setHoveredObjSubConceptId(null);
                            }}
                            ariaLabel={
                              isEn
                                ? 'Reset objective vs. subjective quadrant filter'
                                : '重置选择题与大题四象限筛选'
                            }
                          />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {isEn
                            ? `Comparing ${objSubMatrix.points.length} overlapping concepts across objective and self-graded subjective questions (deduplicated by latest valid response).`
                            : `对比 ${objSubMatrix.points.length} 个同时考过选择题与已自评大题的知识点（按题号取最近一次有效作答去重）。`}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="obj-sub-filter-all"
                          aria-pressed={selectedObjSubQuads.length === 0}
                          onClick={() => setSelectedObjSubQuads([])}
                          className={cn(
                            'rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-[transform,colors] duration-150 hover:scale-[1.03] motion-reduce:transform-none cursor-pointer tabular-nums',
                            selectedObjSubQuads.length === 0
                              ? 'border-foreground/50 bg-surface text-foreground font-semibold'
                              : 'border-border bg-surface-subtle/40 text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {isEn ? `All ${objSubMatrix.points.length}` : `全部 ${objSubMatrix.points.length}`}
                        </button>
                        <InteractiveChartLegendGroup ariaLabel={isEn ? 'Multi-select objective vs subjective quadrants' : '多选筛选选择题与大题四象限'}>
                          {(
                            [
                              ['q1_recognition_illusion', CHART_COLORS.warn],
                              ['q2_detail_trap', CHART_COLORS.primary],
                              ['q4_concept_gap', CHART_COLORS.core],
                              ['q3_true_mastery', CHART_COLORS.ok],
                              ['developing_mixed', CHART_COLORS.neutral],
                            ] as Array<[ObjSubQuadrantKey, string]>
                          ).map(([key, color]) => {
                            const active = selectedObjSubQuads.includes(key);
                            const hoveredByItem =
                              hoveredObjSubConceptId !== null &&
                              objSubMatrix.points.find((p) => p.conceptId === hoveredObjSubConceptId)
                                ?.quadrant === key;
                            return (
                              <InteractiveChartLegendItem
                                key={key}
                                mode="series"
                                active={active}
                                dimmed={selectedObjSubQuads.length > 0 && !active}
                                hovered={hoveredObjSubQuad === key || hoveredByItem}
                                indicator="dot"
                                color={color}
                                label={
                                  isEn
                                    ? OBJ_SUB_QUADRANT_META[key].labelEn
                                    : OBJ_SUB_QUADRANT_META[key].labelZh
                                }
                                count={objSubMatrix.countsByQuadrant[key]}
                                onToggle={() =>
                                  setSelectedObjSubQuads((prev) => toggleMultiSelectKey(prev, key))
                                }
                                onHoverChange={(h) => setHoveredObjSubQuad(h ? key : null)}
                                testId={`obj-sub-quad-legend-${key}`}
                              />
                            );
                          })}
                        </InteractiveChartLegendGroup>
                      </div>
                    </div>

                    {/* 3-Second Plain-Language Reading Guide (Hairline Left-Bar) */}
                    <div
                      data-testid="obj-sub-matrix-read-guide"
                      className="flex items-center gap-2 border-l-2 border-l-primary bg-primary-soft/15 px-3.5 py-2 text-xs text-foreground"
                    >
                      <Info
                        className="h-3.5 w-3.5 shrink-0 text-primary"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      <span>{t('analytics.matrix.readGuide')}</span>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:divide-x divide-border/75 items-start">
                      {/* Responsive 4-Quadrant Scatter SVG (Safe inner padding prevents 0%/100% bubble clipping) */}
                      <div className="lg:col-span-5 py-1">
                        {(() => {
                          const boxX = 34;
                          const boxY = 12;
                          const boxW = 212;
                          const boxH = 176;
                          const plotXMin = 48;
                          const plotXMax = 230;
                          const plotYTop = 36;
                          const plotYBottom = 166;
                          const toObjX = (pct: number) =>
                            plotXMin + (Math.max(0, Math.min(100, pct)) / 100) * (plotXMax - plotXMin);
                          const toSubY = (pct: number) =>
                            plotYBottom - (Math.max(0, Math.min(100, pct)) / 100) * (plotYBottom - plotYTop);

                          // Deterministic micro-spread ONLY when multiple concepts share identical (objPct, subPct)
                          const coordGroups = new Map<string, string[]>();
                          for (const p of objSubMatrix.points) {
                            const key = `${Math.round(p.objPct)}:${Math.round(p.subPct)}`;
                            const arr = coordGroups.get(key) ?? [];
                            arr.push(p.conceptId);
                            coordGroups.set(key, arr);
                          }

                          const x55 = toObjX(55);
                          const x75 = toObjX(75);
                          const y55 = toSubY(55);
                          const y75 = toSubY(75);

                          return (
                            <svg
                              viewBox="0 0 260 220"
                              className="w-full h-auto select-none overflow-visible"
                              role="img"
                              aria-label={
                                isEn
                                  ? 'Objective vs subjective score scatter plot'
                                  : '选择题与大题得分率散点图'
                              }
                            >
                              {/* Outer frame */}
                              <rect
                                x={boxX}
                                y={boxY}
                                width={boxW}
                                height={boxH}
                                rx={4}
                                className="fill-surface-subtle/30 stroke-border"
                                strokeWidth={1}
                              />
                              {/* Middle transition band (55%-75%) soft neutral shading */}
                              <rect
                                x={x55}
                                y={boxY}
                                width={x75 - x55}
                                height={boxH}
                                className="fill-muted/25"
                              />
                              <rect
                                x={boxX}
                                y={y75}
                                width={boxW}
                                height={y55 - y75}
                                className="fill-muted/25"
                              />
                              {/* 55% & 75% dashed thresholds */}
                              <line
                                x1={x55}
                                y1={boxY}
                                x2={x55}
                                y2={boxY + boxH}
                                stroke="currentColor"
                                strokeOpacity={0.22}
                                strokeDasharray="3 3"
                              />
                              <line
                                x1={x75}
                                y1={boxY}
                                x2={x75}
                                y2={boxY + boxH}
                                stroke="currentColor"
                                strokeOpacity={0.28}
                                strokeDasharray="3 3"
                              />
                              <line
                                x1={boxX}
                                y1={y55}
                                x2={boxX + boxW}
                                y2={y55}
                                stroke="currentColor"
                                strokeOpacity={0.22}
                                strokeDasharray="3 3"
                              />
                              <line
                                x1={boxX}
                                y1={y75}
                                x2={boxX + boxW}
                                y2={y75}
                                stroke="currentColor"
                                strokeOpacity={0.28}
                                strokeDasharray="3 3"
                              />

                              {/* Quadrant corner captions (anchored in dedicated top/bottom margin bands) */}
                              <text x={boxX + 6} y={boxY + 12} className="fill-primary text-[8px] font-medium">
                                {isEn ? 'Q2 Detail Trap' : '懂原理·踩细节坑'}
                              </text>
                              <text
                                x={boxX + boxW - 6}
                                y={boxY + 12}
                                textAnchor="end"
                                className="fill-sem-ok text-[8px] font-medium"
                              >
                                {isEn ? 'Q3 Mastered' : '真正吃透'}
                              </text>
                              <text
                                x={boxX + 6}
                                y={boxY + boxH - 5}
                                className="fill-sem-core text-[8px] font-medium"
                              >
                                {isEn ? 'Q4 Concept Gap' : '底层概念断层'}
                              </text>
                              <text
                                x={boxX + boxW - 6}
                                y={boxY + boxH - 5}
                                textAnchor="end"
                                className="fill-sem-warn text-[8px] font-medium"
                              >
                                {isEn ? 'Q1 Can Recognize Only' : '看得懂·写不出'}
                              </text>

                              {/* Axis labels */}
                              <text
                                x={boxX + boxW / 2}
                                y={208}
                                textAnchor="middle"
                                className="fill-muted-foreground text-[9px]"
                              >
                                {isEn ? 'Objective Score (%) →' : '选择题得分率 (%) →'}
                              </text>
                              <text
                                x={11}
                                y={boxY + boxH / 2}
                                textAnchor="middle"
                                transform={`rotate(-90 11 ${boxY + boxH / 2})`}
                                className="fill-muted-foreground text-[9px]"
                              >
                                {isEn ? 'Subjective (%) →' : '大题得分率 (%) →'}
                              </text>

                              {objSubMatrix.points.map((pt) => {
                                const coordKey = `${Math.round(pt.objPct)}:${Math.round(pt.subPct)}`;
                                const siblings = coordGroups.get(coordKey) ?? [pt.conceptId];
                                const sibIdx = siblings.indexOf(pt.conceptId);
                                let dx = 0;
                                let dy = 0;
                                if (siblings.length > 1) {
                                  const angle = (sibIdx / siblings.length) * Math.PI * 2 - Math.PI / 4;
                                  const spread = Math.min(5.5, 3 + siblings.length * 0.6);
                                  dx = Math.cos(angle) * spread;
                                  dy = Math.sin(angle) * spread;
                                }
                                const cx = Math.max(
                                  boxX + 10,
                                  Math.min(boxX + boxW - 10, toObjX(pt.objPct) + dx),
                                );
                                const cy = Math.max(
                                  boxY + 22,
                                  Math.min(boxY + boxH - 18, toSubY(pt.subPct) + dy),
                                );
                                const matchesQuad =
                                  selectedObjSubQuads.length === 0 ||
                                  selectedObjSubQuads.includes(pt.quadrant);
                                const isDirectHover = hoveredObjSubConceptId === pt.conceptId;
                                const isQuadHover = hoveredObjSubQuad === pt.quadrant;
                                const isSoftenedByHover =
                                  (hoveredObjSubQuad !== null && hoveredObjSubQuad !== pt.quadrant) ||
                                  (hoveredObjSubConceptId !== null && hoveredObjSubConceptId !== pt.conceptId);
                                const isEmphasized = (isDirectHover || isQuadHover) && matchesQuad;
                                const colorClass =
                                  pt.quadrant === 'q1_recognition_illusion'
                                    ? 'fill-sem-warn stroke-sem-warn'
                                    : pt.quadrant === 'q2_detail_trap'
                                      ? 'fill-primary stroke-primary'
                                      : pt.quadrant === 'q3_true_mastery'
                                        ? 'fill-sem-ok stroke-sem-ok'
                                        : pt.quadrant === 'q4_concept_gap'
                                          ? 'fill-sem-core stroke-sem-core'
                                          : 'fill-slate-400 stroke-slate-500';
                                const baseOpacity = pt.lowSample ? 0.45 : 0.85;
                                return (
                                  <g
                                    key={pt.conceptId}
                                    onClick={() => openConceptDrawer(pt.conceptId)}
                                    onMouseEnter={() => setHoveredObjSubConceptId(pt.conceptId)}
                                    onMouseLeave={() =>
                                      setHoveredObjSubConceptId((prev) =>
                                        prev === pt.conceptId ? null : prev,
                                      )
                                    }
                                    className={matchesQuad ? 'cursor-pointer' : 'pointer-events-none'}
                                  >
                                    <title>
                                      {`${isEn ? pt.titleEn : pt.titleZh}: ${isEn ? 'Obj' : '选择'} ${pt.objPct}% (${pt.objCount}) vs ${isEn ? 'Sub' : '大题'} ${pt.subPct}% (${pt.subCount})${pt.lowSample ? (isEn ? ' [Low sample]' : ' [低样本]') : ''}`}
                                    </title>
                                    <circle
                                      cx={cx}
                                      cy={cy}
                                      r={isDirectHover ? 7 : pt.lowSample ? 4.5 : 5.8}
                                      className={cn(colorClass, SVG_MICRO_SCALE_CLASS)}
                                      fillOpacity={
                                        !matchesQuad
                                          ? 0.12
                                          : isSoftenedByHover
                                            ? 0.2
                                            : isEmphasized
                                              ? 0.96
                                              : baseOpacity
                                      }
                                      strokeWidth={isDirectHover ? 2.1 : 1.5}
                                      style={getSvgMicroScaleStyle(
                                        isEmphasized,
                                        'center',
                                        isDirectHover ? 1.18 : 1.1,
                                      )}
                                    />
                                  </g>
                                );
                              })}
                            </svg>
                          );
                        })()}
                      </div>

                      {/* Concept Diagnostic List (Hairline Rows + Bidirectional Hover Micro-Scale + Natural Wheel Chaining) */}
                      <div className="lg:col-span-7 lg:pl-6 divide-y divide-border/70 max-h-[268px] overflow-y-auto sk-thin-scrollbar pr-1">
                        {filteredObjSubPoints.map((pt) => {
                          const qMeta = OBJ_SUB_QUADRANT_META[pt.quadrant];
                          const isHovered =
                            hoveredObjSubConceptId === pt.conceptId ||
                            hoveredObjSubQuad === pt.quadrant;
                          const isDimmedByHover =
                            hoveredObjSubQuad !== null && hoveredObjSubQuad !== pt.quadrant;
                          const badgeVariant =
                            pt.quadrant === 'q3_true_mastery'
                              ? 'ok'
                              : pt.quadrant === 'q1_recognition_illusion'
                                ? 'warn'
                                : pt.quadrant === 'q4_concept_gap'
                                  ? 'core'
                                  : pt.quadrant === 'q2_detail_trap'
                                    ? 'primary'
                                    : 'neutral';
                          const fullTitle = isEn ? pt.titleEn : pt.titleZh;
                          return (
                            <button
                              key={pt.conceptId}
                              type="button"
                              data-testid={`obj-sub-row-${pt.conceptId}`}
                              onClick={() => openConceptDrawer(pt.conceptId)}
                              onMouseEnter={() => setHoveredObjSubConceptId(pt.conceptId)}
                              onMouseLeave={() =>
                                setHoveredObjSubConceptId((prev) =>
                                  prev === pt.conceptId ? null : prev,
                                )
                              }
                              className={cn(
                                'flex w-full items-center justify-between gap-2.5 px-2 py-2 text-left text-xs rounded-md cursor-pointer',
                                'transition-[transform,opacity,background-color] duration-150 ease-out',
                                'hover:scale-[1.015] hover:bg-surface-subtle/55 motion-reduce:transform-none',
                                isHovered && 'bg-surface-subtle/55 scale-[1.015]',
                                isDimmedByHover && 'opacity-40',
                              )}
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                <span
                                  title={fullTitle}
                                  className="min-w-0 truncate font-medium text-foreground"
                                >
                                  {fullTitle}
                                </span>
                                <Badge variant={badgeVariant} className="shrink-0 whitespace-nowrap text-[10px]">
                                  {isEn ? qMeta.labelEn : qMeta.labelZh}
                                </Badge>
                                {pt.q1Subtype && (
                                  <span className="shrink-0 whitespace-nowrap rounded border border-sem-warn/40 bg-sem-warn-soft/35 px-1.5 py-0.25 text-[10px] text-sem-warn">
                                    {isEn
                                      ? Q1_SUBTYPE_META[pt.q1Subtype].labelEn
                                      : Q1_SUBTYPE_META[pt.q1Subtype].labelZh}
                                  </span>
                                )}
                                {pt.lowSample && (
                                  <span className="shrink-0 whitespace-nowrap rounded border border-border bg-surface px-1.5 py-0.25 text-[10px] text-muted-foreground">
                                    {isEn ? 'n=1' : '低样本 (n=1)'}
                                  </span>
                                )}
                              </div>
                              <div className="shrink-0 font-mono text-[11px] tabular-nums text-right whitespace-nowrap">
                                <span className="text-foreground">
                                  {isEn ? 'Obj' : '选'} {pt.objPct}%
                                </span>
                                <span className="mx-1 text-muted-foreground">vs</span>
                                <span
                                  className={cn(
                                    'font-semibold',
                                    pt.subPct >= 75
                                      ? 'text-sem-ok'
                                      : pt.subPct <= 55
                                        ? 'text-sem-core'
                                        : 'text-sem-warn',
                                  )}
                                >
                                  {isEn ? 'Sub' : '大'} {pt.subPct}%
                                </span>
                              </div>
                            </button>
                          );
                        })}
                        {filteredObjSubPoints.length === 0 && (
                          <p className="py-6 text-center text-xs text-muted-foreground">
                            {isEn ? 'No concepts in this quadrant.' : '该象限下暂无知识点。'}
                          </p>
                        )}
                      </div>
                    </div>
                  </section>
                </div>
              )}

              {/* Error Recovery & Late-Stage Stamina Anchor (D5 + D3 C12 Hairline Band) */}
              {(crossDimInsights.d5Stamina.shouldWarn || crossDimInsights.d3Transitions.length > 0) && (
                <div
                  data-analytics-anchor="transitions-stamina"
                  className={cn(
                    'scroll-mt-24 pt-6 border-t border-border/80 space-y-4 transition-shadow duration-300',
                    highlightedAnchor === 'transitions-stamina' && FOCUS_HIGHLIGHT_CLASS,
                  )}
                >
                  {/* D5 Cross-Exam Late-Stage Stamina Warning */}
                  {crossDimInsights.d5Stamina.shouldWarn && (
                    <div
                      data-testid="analytics-d5-stamina-banner"
                      className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-l-sem-core bg-sem-core-soft/15 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2 text-sem-core font-medium">
                        <TrendingDown className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                        <span>
                          {isEn
                            ? `Late-exam stamina drop detected in ${crossDimInsights.d5Stamina.collapseCount} of ${crossDimInsights.d5Stamina.qualifyingExamCount} full exams (${crossDimInsights.d5Stamina.collapsedTitles.join(', ')}). Pace your first half to protect final-third accuracy.`
                            : `后半段掉速提醒：近 ${crossDimInsights.d5Stamina.qualifyingExamCount} 场完整测验中有 ${crossDimInsights.d5Stamina.collapseCount} 场出现后半段正确率骤降（${crossDimInsights.d5Stamina.collapsedTitles.join('、')}），建议考场前半段控制节奏、预留复查时间。`}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* D3 Longitudinal Error Conversion Ledger */}
                  {crossDimInsights.d3Transitions.length > 0 && (
                    <section
                      data-testid="analytics-d3-transitions"
                      className="space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-sm font-semibold text-foreground">
                            {isEn
                              ? 'Error Conversion Across Exams'
                              : '错题攻克转化（已攻克 / 又回潮 / 持续卡壳）'}
                          </h2>
                          <p className="text-xs text-muted-foreground">
                            {isEn
                              ? 'Tracks concepts tested ≥ 2 times with a prior miss (< 75%), using 75% as the mastery bar.'
                              : '追踪在 ≥ 2 场测验中曾失分（< 75%）的知识点最新表现（达标线 ≥ 75%）。'}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {crossDimInsights.d3Transitions.slice(0, 12).map((tr) => (
                          <button
                            key={tr.conceptId}
                            type="button"
                            onClick={() => openConceptDrawer(tr.conceptId)}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-[transform,background-color] duration-150 hover:scale-[1.03] motion-reduce:transform-none cursor-pointer',
                              tr.state === 'conquered'
                                ? 'border-sem-ok/40 bg-sem-ok-soft/35 text-sem-ok hover:bg-sem-ok-soft/60'
                                : tr.state === 'relapsed'
                                  ? 'border-sem-warn/45 bg-sem-warn-soft/45 text-sem-warn hover:bg-sem-warn-soft/75'
                                  : 'border-sem-core/40 bg-sem-core-soft/35 text-sem-core hover:bg-sem-core-soft/60',
                            )}
                          >
                            <span className="font-semibold">
                              {tr.state === 'conquered'
                                ? isEn
                                  ? 'Conquered'
                                  : '已攻克'
                                : tr.state === 'relapsed'
                                  ? isEn
                                    ? 'Relapsed'
                                    : '又回潮'
                                  : isEn
                                    ? 'Persistent'
                                    : '持续卡壳'}
                            </span>
                            <span className="text-foreground font-medium">
                              {isEn ? tr.titleEn : tr.titleZh}
                            </span>
                            <span className="font-mono text-[10.5px] opacity-80">
                              {tr.firstMissedPct}% → {tr.latestPct}%
                            </span>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: Course-Wide Weak Topics Ledger (Unified PageSheet Layout) */}
      {activeTab === 'weak_topics' && (
        <div data-testid="analytics-weak-topics-tab" className="space-y-6">
          {/* D4 Flag Audit & False Mastery Focus Anchor */}
          {crossDimInsights.d4UnflaggedHighRiskIds.size > 0 ||
          crossDimInsights.d4RemovableRedFlagIds.size > 0 ? (
            <section
              data-testid="analytics-d4-flag-audit"
              data-analytics-anchor="blindspots-flags"
              className={cn(
                'scroll-mt-24 border-l-2 border-l-sem-core border-y border-border/70 bg-sem-core-soft/10 px-4 py-3 space-y-2.5 text-xs transition-shadow duration-300',
                highlightedAnchor === 'blindspots-flags' && FOCUS_HIGHLIGHT_CLASS,
              )}
            >
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <Flag className="h-3.5 w-3.5 text-sem-core" strokeWidth={1.75} />
                <span>{isEn ? 'Smart Flag Audit' : '考前红旗巡检'}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {Array.from(crossDimInsights.d4UnflaggedHighRiskIds)
                  .slice(0, 5)
                  .map((cid) => {
                    const c = activeCourse.concepts[cid]?.concept;
                    if (!c) return null;
                    return (
                      <div
                        key={`unflagged-${cid}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sem-core/35 bg-sem-core-soft/25 px-2.5 py-1"
                      >
                        <AlertTriangle className="h-3 w-3 text-sem-core" strokeWidth={1.75} />
                        <span className="text-sem-core font-medium">
                          {isEn ? 'Unflagged Risk:' : '漏标高危考点：'}
                        </span>
                        <span className="text-foreground">
                          {isEn ? c.titleEn : c.titleZh}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void setConceptFlag(cid, 'red');
                            showToast(isEn ? 'Added red flag' : '已补标红旗');
                          }}
                          className="ml-1 rounded border border-sem-core/40 bg-surface px-1.5 py-0.5 text-[10.5px] font-medium text-sem-core hover:bg-sem-core-soft cursor-pointer"
                        >
                          {isEn ? '+ Red Flag' : '一键补红旗'}
                        </button>
                      </div>
                    );
                  })}
                {Array.from(crossDimInsights.d4RemovableRedFlagIds)
                  .slice(0, 5)
                  .map((cid) => {
                    const c = activeCourse.concepts[cid]?.concept;
                    if (!c) return null;
                    return (
                      <div
                        key={`removable-${cid}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sem-ok/40 bg-sem-ok-soft/25 px-2.5 py-1"
                      >
                        <Check className="h-3 w-3 text-sem-ok" strokeWidth={1.75} />
                        <span className="text-sem-ok font-medium">
                          {isEn ? 'Ready to Clear Red Flag:' : '已掌握可撤红旗：'}
                        </span>
                        <span className="text-foreground">
                          {isEn ? c.titleEn : c.titleZh}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            void setConceptFlag(cid, null);
                            showToast(isEn ? 'Cleared red flag' : '已撤除红旗减负');
                          }}
                          className="ml-1 rounded border border-sem-ok/40 bg-surface px-1.5 py-0.5 text-[10.5px] font-medium text-sem-ok hover:bg-sem-ok-soft cursor-pointer"
                        >
                          {isEn ? 'Clear Flag' : '一键撤红旗'}
                        </button>
                      </div>
                    );
                  })}
              </div>
            </section>
          ) : crossDimInsights.d1TransferGapIds.size > 0 ||
            crossDimInsights.d2FluencyIllusionIds.size > 0 ? (
            <section
              data-testid="analytics-blindspots-summary"
              data-analytics-anchor="blindspots-flags"
              className={cn(
                'scroll-mt-24 flex flex-wrap items-center justify-between gap-2 border-l-2 border-l-sem-warn border-y border-border/70 bg-sem-warn-soft/15 px-4 py-2.5 text-xs transition-shadow duration-300',
                highlightedAnchor === 'blindspots-flags' && FOCUS_HIGHLIGHT_CLASS,
              )}
            >
              <div className="flex items-center gap-2 text-foreground">
                <AlertTriangle className="h-4 w-4 shrink-0 text-sem-warn" strokeWidth={1.75} />
                <span>
                  {isEn
                    ? `Detected ${crossDimInsights.d1TransferGapIds.size + crossDimInsights.d2FluencyIllusionIds.size} false-fluency alert(s) below — drill variations or let AI quiz you backwards.`
                    : `下方共识别出 ${crossDimInsights.d1TransferGapIds.size + crossDimInsights.d2FluencyIllusionIds.size} 个「背熟或问过 AI 仍失分」盲区，建议重点刷变式题或点击「让 AI 反向考考我」。`}
                </span>
              </div>
            </section>
          ) : null}

          <div
            data-analytics-anchor="priority-board"
            className={cn(
              'scroll-mt-24 rounded-xl transition-shadow duration-300',
              highlightedAnchor === 'priority-board' && FOCUS_HIGHLIGHT_CLASS,
            )}
          >
            <DataLedgerTable<CourseWeakTopicRow>
              id="course-weak-topics"
            title={isEn ? 'Course-Wide Weak Topics Ledger' : '全课薄弱知识点总表'}
            subtitle={
              isEn
                ? 'Ranked by Best-Value Exam Priority (real historical exam weight × score gap × downstream impact), highlighting transfer & fluency illusions.'
                : '默认按「考前最划算复习顺序」（历卷真实考频权重 × 失分缺口 × 下游带动系数）排序，直接点亮「背熟了但换问法会错」「听懂了独立做还错」等高价值提醒。'
            }
            rows={filteredWeakTopics}
            getRowId={(r) => r.conceptId}
            columns={weakTopicColumns}
            defaultSort={{ columnId: 'priority', dir: 'desc' }}
            defaultPageSize={10}
            searchPlaceholder={isEn ? 'Filter topic or module (/)' : '筛知识点或模块 (/)'}
            searchPredicate={(r, q) =>
              fuzzyMatchesText(q, `${r.titleZh} ${r.titleEn} ${r.moduleLabel} ${r.conceptId}`)
            }
            leftControls={
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                {(
                  [
                    ['all', isEn ? 'All' : '全部'],
                    ['priority', isEn ? 'High Priority' : '考前最划算'],
                    ['illusion', isEn ? 'False Fluency' : '背熟/问过仍错'],
                    ['flag_audit', isEn ? 'Flag Audit' : '标旗巡检'],
                    ['exam_missed', isEn ? 'Exam Missed' : '考过失分'],
                    ['high_lapse', isEn ? 'Card Lapses' : '有闪卡遗忘'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setWeakTopicFilter(key)}
                    className={cn(
                      'rounded-md border px-2 py-0.5 cursor-pointer transition-colors',
                      weakTopicFilter === key
                        ? 'border-primary/45 bg-primary-soft font-medium text-primary'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground',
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
                  <Zap className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Drill Top 8 Cards' : '刷前 8 个薄弱卡'}
                </Button>
              ) : null
            }
            onRowClick={(r) => openConceptDrawer(r.conceptId)}
            />
          </div>
        </div>
      )}

      {/* TAB 1: Global Learning Overview (preserves 32px space-y-8 between major analytical blocks) */}
      {activeTab === 'overview' && (
        <div data-testid="analytics-overview-tab" className="space-y-8">

      {/* Unified Asymmetric 4-KPI Summary Strip (Swiss Number-Unit Separation + Tufte Comparators) */}
      {(() => {
        const targetRetentionPct = Math.round((fsrsDeckSettings?.requestRetention ?? 0.9) * 100);
        const retentionVal = analytics.kpis.retentionDisplayPct;
        const retentionDelta =
          retentionVal !== null ? Math.round((retentionVal - targetRetentionPct) * 10) / 10 : null;
        const dueToday = analytics.kpis.dueTodayCount;
        const streakDays = analytics.kpis.currentStreakDays;
        const masteryPct = analytics.kpis.masteryRatePct;

        return (
          <section
            aria-label={isEn ? 'Core learning metrics summary' : '核心学习指标摘要'}
            data-testid="analytics-kpi-strip"
            className="grid grid-cols-1 lg:grid-cols-12 rounded-xl border border-border/75 bg-surface overflow-hidden divide-y lg:divide-y-0 lg:divide-x divide-border/75"
          >
            {/* KPI 1 (lg:col-span-4 Focal Anchor): Course Mastery */}
            <div className="lg:col-span-4 flex flex-col justify-between gap-2.5 px-5 py-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="font-medium text-foreground/85">
                  {isEn ? 'Course Mastery (L4–5)' : '课程掌握率（4–5分达标）'}
                </span>
                <Layers
                  className={cn(
                    'h-3.5 w-3.5 shrink-0',
                    masteryPct >= 80 ? 'text-sem-ok' : 'text-muted-foreground/70',
                  )}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-baseline gap-1 tabular-nums">
                  <span
                    className={cn(
                      'text-3xl sm:text-4xl font-extrabold tracking-tight leading-none',
                      masteryPct >= 80 ? 'text-sem-ok' : 'text-foreground',
                    )}
                  >
                    {masteryPct}
                  </span>
                  <span className="text-sm font-semibold text-muted-foreground">%</span>
                </div>
                <div className="h-1 w-full rounded-full bg-surface-subtle overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width] duration-300',
                      masteryPct >= 80 ? 'bg-sem-ok' : 'bg-primary',
                    )}
                    style={{ width: `${Math.max(0, Math.min(100, masteryPct))}%` }}
                  />
                </div>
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

            {/* KPIs 2-4 (lg:col-span-8 -> 3 equal subordinate cells) */}
            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border/75">
              {/* KPI 2: Memory Retention + Tufte Target Comparator */}
              <div className="flex flex-col justify-between gap-2 px-4 py-4">
                <div className="flex items-center justify-between gap-1 text-xs text-muted-foreground">
                  <span>{isEn ? 'Memory Retention' : '记忆保持率'}</span>
                  <Badge variant={retentionBadgeMeta.variant} className="text-[10px]">
                    {retentionBadgeMeta.label}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 tabular-nums">
                  <div className="flex items-baseline gap-0.5">
                    <span
                      className={cn(
                        'text-2xl sm:text-3xl font-bold tracking-tight leading-none',
                        retentionVal === null
                          ? 'text-muted-foreground'
                          : retentionDelta !== null && retentionDelta < -5
                            ? 'text-sem-warn'
                            : 'text-foreground',
                      )}
                    >
                      {retentionVal !== null ? retentionVal : '—'}
                    </span>
                    {retentionVal !== null && (
                      <span className="text-xs font-medium text-muted-foreground">%</span>
                    )}
                  </div>

                  <span className="inline-flex items-baseline gap-1 text-[11px] font-medium text-muted-foreground">
                    <span>
                      {isEn ? `Target ${targetRetentionPct}%` : `目标 ${targetRetentionPct}%`}
                    </span>
                    {retentionDelta !== null && (
                      <span
                        className={cn(
                          'font-mono font-semibold',
                          retentionDelta >= 0 ? 'text-sem-ok' : 'text-sem-warn',
                        )}
                      >
                        {retentionDelta >= 0 ? `+${retentionDelta}%` : `${retentionDelta}%`}
                      </span>
                    )}
                  </span>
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

              {/* KPI 3: Review Load (Strict Swiss Pure Digit + Dark Cockpit + Fogg Arrow) */}
              <button
                type="button"
                onClick={() => navigate({ view: 'flashcards' })}
                className="group flex flex-col justify-between gap-2 px-4 py-4 text-left hover:bg-surface-subtle/45 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{isEn ? 'Review Load' : '复习负荷'}</span>
                  <Activity
                    className={cn(
                      'h-3.5 w-3.5 shrink-0',
                      dueToday > 0 ? 'text-primary' : 'text-muted-foreground/60',
                    )}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </div>

                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span
                    className={cn(
                      'text-2xl sm:text-3xl font-bold tracking-tight leading-none',
                      dueToday > 0 ? 'text-primary' : 'text-foreground',
                    )}
                  >
                    {dueToday}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">
                    {isEn ? 'due today' : '张今日到期'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-1.5 text-[11px] tabular-nums">
                  <span className="truncate text-muted-foreground">
                    {isEn
                      ? `Next 7d ${analytics.kpis.dueNext7DaysCount} · Boost ${analytics.kpis.boostedDueCount}`
                      : `未来7天 ${analytics.kpis.dueNext7DaysCount} · 强化 ${analytics.kpis.boostedDueCount}`}
                  </span>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center gap-0.5 font-medium transition-colors',
                      dueToday > 0
                        ? 'text-primary'
                        : 'text-muted-foreground group-hover:text-foreground',
                    )}
                  >
                    <span>{isEn ? 'Review' : '开始复习'}</span>
                    <ArrowRight
                      className="h-3 w-3 transition-transform group-hover:translate-x-0.5"
                      strokeWidth={1.75}
                    />
                  </span>
                </div>
              </button>

              {/* KPI 4: Study Focus (Strict Swiss Pure Digit + Baseline Unit) */}
              <div className="flex flex-col justify-between gap-2 px-4 py-4">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{isEn ? 'Study Focus' : '学习专注力'}</span>
                  <Clock
                    className={cn(
                      'h-3.5 w-3.5 shrink-0',
                      streakDays >= 7 ? 'text-sem-ok' : 'text-muted-foreground/70',
                    )}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </div>

                <div className="flex items-baseline gap-1.5 tabular-nums">
                  <span
                    className={cn(
                      'text-2xl sm:text-3xl font-bold tracking-tight leading-none',
                      streakDays >= 7 ? 'text-sem-ok' : 'text-foreground',
                    )}
                  >
                    {streakDays}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">
                    {isEn ? 'day streak' : '天连续'}
                  </span>
                </div>

                <div className="text-[11.5px] text-muted-foreground tabular-nums">
                  {isEn
                    ? `7d active ${analytics.kpis.activeMinutesLast7d} min · Best ${analytics.kpis.longestStreakDays}d`
                    : `近7日有效 ${analytics.kpis.activeMinutesLast7d} 分钟 · 最长 ${analytics.kpis.longestStreakDays} 天`}
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      {/* Consolidated Multi-Chart Composite Surfaces (Semantic Sub-Cards inside PageSheet, 32px rhythm) */}
      <section
        aria-label={isEn ? 'Multi-dimensional learning analytics charts' : '多维学习数据图表'}
        className="space-y-8"
      >
        {/* Composite Surface 1: Activity Heatmap + Card Maturity Distribution */}
        <div className="overflow-hidden rounded-xl border border-border/75 bg-surface divide-y divide-border/75 [&>section]:rounded-none [&>section]:border-0 [&>section]:bg-transparent">
          <ActivityHeatmapSvg
            days={analytics.heatmapDays}
            currentStreakDays={analytics.kpis.currentStreakDays}
            longestStreakDays={analytics.kpis.longestStreakDays}
            insight={
              <ChartInsightBanner
                insight={chartInsights.heatmap}
                onAction={handleChartInsightAction}
                className={insightBadgeContrastClass}
              />
            }
          />

          {/* Card Maturity Distribution Strip (New / Learning / Young <21d / Mature >=21d / Suspended / Leech) */}
          {(() => {
            const mat = computeCardMaturityBreakdown(fsrsCards);
            if (mat.total === 0) return null;
            const pct = (n: number) => Math.round((n / mat.total) * 100);
            return (
              <div
                data-testid="analytics-card-maturity"
                className="p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-foreground">
                    {isEn ? 'Flashcard Maturity Distribution' : '闪卡记忆成熟度分布'}
                  </div>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {isEn
                      ? `${mat.total} total · ${mat.leechCount} stubborn · ${mat.suspendedCount} paused`
                      : `共 ${mat.total} 张 · 顽固卡 ${mat.leechCount} · 暂停 ${mat.suspendedCount}`}
                  </span>
                </div>
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-surface-subtle">
                  {mat.newCount > 0 && (
                    <div
                      className="h-full"
                      style={{
                        width: `${(mat.newCount / mat.total) * 100}%`,
                        backgroundColor: 'var(--sk-chart-primary, var(--primary))',
                        opacity: 0.85,
                      }}
                      title={isEn ? `New: ${mat.newCount}` : `新卡: ${mat.newCount}`}
                    />
                  )}
                  {mat.learningCount > 0 && (
                    <div
                      className="h-full"
                      style={{
                        width: `${(mat.learningCount / mat.total) * 100}%`,
                        backgroundColor: 'var(--sk-chart-core, var(--sem-core))',
                        opacity: 0.88,
                      }}
                      title={isEn ? `Learning: ${mat.learningCount}` : `学习中: ${mat.learningCount}`}
                    />
                  )}
                  {mat.youngCount > 0 && (
                    <div
                      className="h-full"
                      style={{
                        width: `${(mat.youngCount / mat.total) * 100}%`,
                        backgroundColor: 'var(--sk-chart-warn, var(--sem-warn))',
                        opacity: 0.88,
                      }}
                      title={isEn ? `Young (<21d): ${mat.youngCount}` : `青年期 (<21天): ${mat.youngCount}`}
                    />
                  )}
                  {mat.matureCount > 0 && (
                    <div
                      className="h-full"
                      style={{
                        width: `${(mat.matureCount / mat.total) * 100}%`,
                        backgroundColor: 'var(--sk-chart-ok, var(--sem-ok))',
                        opacity: 0.9,
                      }}
                      title={isEn ? `Mature (≥21d): ${mat.matureCount}` : `成熟期 (≥21天): ${mat.matureCount}`}
                    />
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4 tabular-nums">
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: 'var(--sk-chart-primary, var(--primary))' }}
                    />
                    <span>{isEn ? 'New' : '新卡'}</span>
                    <strong className="text-foreground">{mat.newCount}</strong>
                    <span>({pct(mat.newCount)}%)</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: 'var(--sk-chart-core, var(--sem-core))' }}
                    />
                    <span>{isEn ? 'Learning' : '当日巩固'}</span>
                    <strong className="text-foreground">{mat.learningCount}</strong>
                    <span>({pct(mat.learningCount)}%)</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: 'var(--sk-chart-warn, var(--sem-warn))' }}
                    />
                    <span>{isEn ? 'Young (<21d)' : '青年期 (<21天)'}</span>
                    <strong className="text-foreground">{mat.youngCount}</strong>
                    <span>({pct(mat.youngCount)}%)</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: 'var(--sk-chart-ok, var(--sem-ok))' }}
                    />
                    <span>{isEn ? 'Mature (≥21d)' : '成熟期 (≥21天)'}</span>
                    <strong className="text-foreground">{mat.matureCount}</strong>
                    <span>({pct(mat.matureCount)}%)</span>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Composite Surface 2: Review Load Forecast + Memory Retention */}
        <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-border/75 overflow-hidden rounded-xl border border-border/75 bg-surface [&>section]:rounded-none [&>section]:border-0 [&>section]:bg-transparent">
          <StackedForecastBarSvg
            forecast30d={analytics.forecast30d}
            peakDay={analytics.peakDay}
            capacity={forecastCapacity}
            onCapacityChange={setForecastCapacity}
            insight={
              <ChartInsightBanner
                insight={chartInsights.forecast}
                onAction={handleChartInsightAction}
                className={insightBadgeContrastClass}
                compact
              />
            }
          />
          <RetentionLineSvg
            retentionWeekly={analytics.retentionWeekly}
            retrievabilityHistogram={analytics.retrievabilityHistogram}
            retentionSource={analytics.kpis.retentionSource}
            retentionDisplayPct={analytics.kpis.retentionDisplayPct}
            insight={
              <ChartInsightBanner
                insight={chartInsights.retention}
                onAction={handleChartInsightAction}
                className={insightBadgeContrastClass}
                compact
              />
            }
          />
        </div>

        {/* Composite Surface 3: Memory Stability Distribution + Module Mastery */}
        <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-border/75 overflow-hidden rounded-xl border border-border/75 bg-surface [&>section]:rounded-none [&>section]:border-0 [&>section]:bg-transparent">
          <StabilityHistogramSvg
            stabilityHistogram={analytics.stabilityHistogram}
            highLapseCards={analytics.highLapseCards}
            onSelectConcept={(cid) => openConceptDrawer(cid)}
            conceptTitles={conceptTitles}
            insight={
              <ChartInsightBanner
                insight={chartInsights.stability}
                onAction={handleChartInsightAction}
                className={insightBadgeContrastClass}
                compact
              />
            }
          />
          <ModuleMasteryBarSvg
            moduleMastery={analytics.moduleMastery}
            onSelectModule={(moduleId) => navigate({ view: 'module', moduleId })}
            moduleTitles={moduleTitles}
            weakConcepts={analytics.quadrantPoints}
            onSelectConcept={(cid) => openConceptDrawer(cid)}
            conceptTitles={conceptTitles}
            insight={
              <ChartInsightBanner
                insight={chartInsights.moduleMastery}
                onAction={handleChartInsightAction}
                className={insightBadgeContrastClass}
                compact
              />
            }
          />
        </div>

        {/* Composite Surface 4: Exam Trend + Weakness Quadrant */}
        <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-border/75 overflow-hidden rounded-xl border border-border/75 bg-surface [&>section]:rounded-none [&>section]:border-0 [&>section]:bg-transparent">
          <ExamTrendAndBloomSvg
            examTrend={analytics.examTrend}
            bloomStats={analytics.bloomStats}
            insight={
              <ChartInsightBanner
                insight={chartInsights.examTrendBloom}
                onAction={handleChartInsightAction}
                className={insightBadgeContrastClass}
                compact
              />
            }
          />
          <WeaknessQuadrantSvg
            points={analytics.quadrantPoints}
            onSelectConcept={(cid) => openConceptDrawer(cid)}
            conceptTitles={conceptTitles}
            insight={
              <ChartInsightBanner
                insight={chartInsights.quadrant}
                onAction={handleChartInsightAction}
                className={insightBadgeContrastClass}
                compact
              />
            }
          />
        </div>
      </section>

      {/* BYOK AI Diagnostic Report Section (Semantic Sub-Section inside PageSheet) */}
      <section
        data-testid="analytics-ai-report-section"
        className="rounded-xl border border-border/75 bg-surface p-4 sm:p-5 space-y-5"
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
            className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-l-primary bg-surface-subtle/35 px-3.5 py-2.5 text-xs"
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
            <div className="border-y border-border/75 py-6 text-center text-xs text-muted-foreground">
              {isEn
                ? 'No saved diagnostic reports yet. Generate a report and click "Save Report" to archive and compare progress over time.'
                : '暂无已保存的诊断报告。生成报告后点击「保存报告」，即可长期留档并与后续报告进行对比。'}
            </div>
          ) : (
            <div className="border-y border-border/75 divide-y divide-border/70">
              {studyReports.map((rep: StudyReportRecord) => {
                const isExpanded = expandedReportId === rep.id;
                const isCompared = compareIds.includes(rep.id);
                const snap = parseReportSnapshot(rep.diagnosticsSnapshotJson);
                return (
                  <div
                    key={rep.id}
                    className={cn(
                      'py-3 px-2 transition-colors',
                      isCompared
                        ? 'bg-primary-soft/15 border-l-2 border-l-primary'
                        : 'hover:bg-surface-subtle/35',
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
                    className="rounded-xl border border-border bg-surface p-3.5 space-y-2.5 max-h-[460px] overflow-y-auto sk-thin-scrollbar"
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
      )}
      </div>
    </PageSheet>
  );
}
