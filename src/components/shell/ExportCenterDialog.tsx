import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Brain,
  Check,
  Copy,
  Database,
  Download,
  FilePlus2,
  FileText,
  Filter,
  Flag,
  FolderOpen,
  FolderSync,
  HardDrive,
  Package,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  Unplug,
  Upload,
} from 'lucide-react';
import type { ImportanceTier, MasteryLevel, Priority } from '@schema/index';
import {
  TIER1_PROGRESS_SECTIONS,
  listAiMemories,
  listAiThreads,
  type AiMemoryRecord,
  type AiThreadRecord,
  type ProgressSectionKey,
} from '@/engine/db';
import { loadAiConfig } from '@/engine/ai-config';
import {
  buildAiStudyPackMarkdown,
  downloadMarkdownFile,
  estimateAiStudyPackStats,
  type AiPackTemplateId,
} from '@/engine/export-ai-pack';
import {
  getLiveCombinedSnapshot,
  mountExistingLocalFile,
  mountNewLocalFile,
  setLocalFileOnlyMode,
  supportsLocalFileMount,
  unmountLocalFile,
  writeSnapshotToMountedFile,
} from '@/engine/local-file-mount';
import {
  PROGRESS_SECTION_LABELS,
  bindAndSaveProgressFile,
  exportModularProgressJson,
  getBoundFileName,
  importProgressFromFile,
  supportsFileSystemAccess,
} from '@/engine/sync';
import {
  useColorLegends,
  useConceptFilter,
  useStudy,
  type ExportCenterTab,
} from '@/engine/study-context';
import {
  DEFAULT_CONCEPT_FILTER,
  cloneConceptFilter,
  evaluateConceptFilter,
  isFilterActive,
  type ConceptFilterState,
  type RatingComparator,
  type StudySignalFilter,
} from '@/lib/concept-filter';
import {
  CORE_FOCUS_IMPORTANCE_TIERS,
  HIDE_LOW_IMPORTANCE_TIERS,
  IMPORTANCE_TIERS,
  IMPORTANCE_TIER_META,
} from '@/lib/concept-importance';
import {
  STUDY_COLORS,
  formatStudyColorTooltip,
  type StudyColorLegends,
} from '@/lib/annotation-colors';
import { FLAG_META, type FlagColor } from '@/lib/flags';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { MASTERY_LEVELS } from '@/lib/mastery';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { UnderlineTabs } from '@/components/ui/underline-tabs';
import { cn } from '@/lib/utils';

export type ExportCenterDialogTab = ExportCenterTab | 'local_mount';
export const OPEN_EXPORT_CENTER_LOCAL_MOUNT_EVENT = 'scholarkit:open-export-local-mount';

interface JsonSliceDescriptor {
  key: ProgressSectionKey;
  label: { zh: string; en: string };
  desc: { zh: string; en: string };
}

const JSON_SLICE_ITEMS: readonly JsonSliceDescriptor[] = [
  {
    key: 'mastery_notes',
    label: { zh: '熟练度、高亮与个人补充', en: 'Mastery, Highlights & Personal Cards' },
    desc: {
      zh: '1–5 分掌握度评分、卡片个人批注、离线文本高亮、个人补充卡与章节阅读进度',
      en: '1–5 mastery ratings, card annotations, offline text highlights, personal supplement cards, and reading progress',
    },
  },
  {
    key: 'flags_collections',
    label: { zh: '标旗与多分组收藏夹', en: 'Flags & Collections' },
    desc: {
      zh: '5 色标旗记录以及自定义多分组收藏夹',
      en: '5-color concept flags and custom multi-group collections',
    },
  },
  {
    key: 'wrong_exams',
    label: { zh: '错题集与答卷', en: 'Mistakes & Exam Attempts' },
    desc: {
      zh: '错题攻克记录、历史模考成绩与未完草稿',
      en: 'Error resolution records, exam attempt history, and in-progress drafts',
    },
  },
  {
    key: 'fsrs',
    label: { zh: '间隔复习记忆卡', en: 'Spaced-Review Flashcards' },
    desc: {
      zh: '记忆曲线复习排程状态与复习计数',
      en: 'Memory-curve review schedule state and review counters',
    },
  },
  {
    key: 'ai_memories',
    label: { zh: 'AI 个人学习记忆（含隐私）', en: 'Personal AI Study Memories' },
    desc: {
      zh: '个人偏好、薄弱点与口诀等隐私记忆条目（不含 API Key，分享给他人前可取消勾选）',
      en: 'Personal study preferences, misconceptions, and mnemonics (API keys excluded; uncheck before sharing)',
    },
  },
  {
    key: 'prompt_presets',
    label: { zh: '提示词与筛选预设', en: 'Prompt & Filter Presets' },
    desc: {
      zh: '自定义专家角色预设与知识点筛选预设（安全可分享，不含个人隐私记忆与密钥）',
      en: 'Custom prompt presets and saved filter presets (safe to share; excludes personal memories and keys)',
    },
  },
  {
    key: 'analytics_logs',
    label: { zh: PROGRESS_SECTION_LABELS.analytics_logs, en: 'Analytics Logs & Reports' },
    desc: {
      zh: '记忆卡复习流水、每日学习统计聚合与已保存的 AI 诊断报告',
      en: 'Flashcard review logs, daily study aggregates, and saved diagnostic reports',
    },
  },
  {
    key: 'ai_threads',
    label: { zh: PROGRESS_SECTION_LABELS.ai_threads, en: 'AI Chat Threads' },
    desc: {
      zh: 'Tier-2 本地对话线程，默认不勾选以保持备份轻巧',
      en: 'Tier-2 local conversation threads, unchecked by default to keep backups lightweight',
    },
  },
] as const;

const AI_TEMPLATES: Array<{
  id: AiPackTemplateId;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  title: { zh: string; en: string };
  subtitle: { zh: string; en: string };
}> = [
  {
    id: 'drill_from_errors',
    Icon: Target,
    title: { zh: '基于错题变式补题', en: 'Targeted Variant Drills' },
    subtitle: {
      zh: '附带定向命题指令，先出题再统一解析，直接贴给 ChatGPT / DeepSeek / Claude / Gemini',
      en: 'Includes structured drill prompts (questions first, solutions at the end) ready for external LLMs',
    },
  },
  {
    id: 'weakness_diagnosis',
    Icon: Brain,
    title: { zh: '薄弱点诊断与急救', en: 'Weakness Diagnosis' },
    subtitle: {
      zh: '综合熟练度、标旗、错题与批注，要求外部 AI 输出最小闭环补强路线',
      en: 'Combines mastery, flags, mistakes, and notes to generate a focused remediation plan',
    },
  },
  {
    id: 'raw_context',
    Icon: Package,
    title: { zh: '纯净资料包', en: 'Clean Context Pack' },
    subtitle: {
      zh: '不附加固定任务指令，仅输出干净的 Markdown 讲义与学习状态，方便自由提问',
      en: 'Exports clean Markdown notes and progress state without preset prompt instructions',
    },
  },
];

const EN_MASTERY_LABELS: Record<MasteryLevel, string> = {
  1: 'Unfamiliar',
  2: 'Weak',
  3: 'Fair',
  4: 'Good',
  5: 'Mastered',
};

const DRILL_COUNT_OPTIONS = [3, 5, 8, 10] as const;

const COMPARATOR_SYMBOL: Record<RatingComparator, string> = {
  gte: '≥',
  lte: '≤',
  eq: '=',
};

const ALL_MASTERY_NUMS: readonly MasteryLevel[] = [1, 2, 3, 4, 5];
const WEAK_LEVELS: readonly MasteryLevel[] = [1, 2, 3];
const PROFICIENT_LEVELS: readonly MasteryLevel[] = [4, 5];

function comparatorToLevels(
  comparator: RatingComparator,
  level: MasteryLevel,
): MasteryLevel[] {
  if (comparator === 'gte') return ALL_MASTERY_NUMS.filter((n) => n >= level);
  if (comparator === 'lte') return ALL_MASTERY_NUMS.filter((n) => n <= level);
  return [level];
}

function sameLevels(a: readonly MasteryLevel[], b: readonly MasteryLevel[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameTiers(a: readonly ImportanceTier[], b: readonly ImportanceTier[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const SIGNAL_OPTIONS: Array<{ key: StudySignalFilter; label: { zh: string; en: string } }> = [
  { key: 'has_note', label: { zh: '有批注', en: 'Has Note' } },
  { key: 'has_wrong', label: { zh: '有错题', en: 'Has Mistake' } },
  { key: 'fsrs_due', label: { zh: '待复习记忆卡', en: 'Review Due' } },
];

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

function summarizeGranularFilter(
  filter: ConceptFilterState,
  moduleIds: readonly string[],
  moduleTitleMap: Map<string, string>,
  collectionNameMap: Map<string, string>,
  locale: UiLocale,
  colorLegends: StudyColorLegends,
): string {
  const isEn = locale === 'en';
  const parts: string[] = [];
  if (filter.flagMode === 'any_flagged') parts.push(isEn ? 'All Flagged' : '全部已标旗');
  else if (filter.flagMode === 'unflagged') parts.push(isEn ? 'Unflagged' : '未标旗');
  else if (filter.flagMode === 'colors' && filter.flagColors.length > 0) {
    const orderedColors = STUDY_COLORS.filter((c) => filter.flagColors.includes(c));
    parts.push(
      orderedColors
        .map((c) => formatStudyColorTooltip('flag', c, colorLegends, locale))
        .join(' / '),
    );
  }

  if (filter.mastery.mode === 'unassessed_only') {
    parts.push(isEn ? 'Unassessed only' : '仅未评');
  } else if (filter.mastery.mode === 'levels') {
    const levels = filter.mastery.selectedLevels ?? [];
    if (levels.length > 0) {
      parts.push(
        isEn
          ? `Mastery L${levels.join('/')}${filter.mastery.includeUnassessed ? ' (+Unassessed)' : ''}`
          : `熟练度 ${levels.join('/')}分${filter.mastery.includeUnassessed ? ' (+未评)' : ''}`,
      );
    } else if (filter.mastery.includeUnassessed) {
      parts.push(isEn ? 'Unassessed only' : '仅未评');
    }
  } else if (filter.mastery.mode === 'comparator') {
    const sym = COMPARATOR_SYMBOL[filter.mastery.comparator];
    parts.push(
      isEn
        ? `Mastery ${sym} L${filter.mastery.level}${filter.mastery.includeUnassessed ? ' (+Unassessed)' : ''}`
        : `熟练度 ${sym} ${filter.mastery.level}分${filter.mastery.includeUnassessed ? ' (+未评)' : ''}`,
    );
  }

  if (filter.priorities.length > 0) {
    const pMap: Record<Priority, string> = isEn
      ? { core: 'Core', important: 'Important', background: 'Background' }
      : { core: '核心', important: '重要', background: '背景' };
    parts.push(filter.priorities.map((p) => pMap[p]).join('/'));
  }

  if ((filter.importanceTiers?.length ?? 0) > 0) {
    parts.push(
      isEn
        ? `Importance ${filter.importanceTiers.join('/')}`
        : `量化重要度 ${filter.importanceTiers.join('/')}`,
    );
  }

  if (moduleIds.length > 0) {
    const names = moduleIds.map((id) => moduleTitleMap.get(id) ?? id);
    parts.push(
      isEn
        ? names.length <= 2
          ? `Modules: ${names.join(', ')}`
          : `${names.length} selected modules`
        : names.length <= 2
          ? `章节: ${names.join('、')}`
          : `${names.length} 个指定章节`,
    );
  }

  if (filter.collectionIds.length > 0) {
    const names = filter.collectionIds.map((id) => collectionNameMap.get(id) ?? id);
    parts.push(
      isEn
        ? `Collections: ${names.join(', ')}`
        : `收藏夹: ${names.join('、')}`,
    );
  }

  if (filter.signals.length > 0) {
    const sMap: Record<StudySignalFilter, string> = isEn
      ? { has_note: 'Has Note', has_wrong: 'Has Mistake', fsrs_due: 'Review Due' }
      : { has_note: '有批注', has_wrong: '有错题', fsrs_due: '待复习记忆卡' };
    parts.push(filter.signals.map((s) => sMap[s]).join(' + '));
  }

  return parts.join(' · ');
}

function formatSyncTimestamp(iso: string | null, locale: UiLocale): string {
  if (!iso) return locale === 'en' ? 'Not synced yet' : '尚未同步';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(locale === 'en' ? 'en-US' : 'zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function ExportCenterDialog({
  forcedTab,
  onForcedTabConsumed,
}: {
  forcedTab?: ExportCenterDialogTab | null;
  onForcedTabConsumed?: () => void;
} = {}) {
  const {
    activeCourse,
    conceptProgress,
    collections,
    wrongItems,
    examAttempts,
    fsrsCards,
    fsrsReviewLogs,
    dailyStudyStats,
    studyReports,
    pruneOldAnalyticsLogs,
    flaggedConceptIds,
    collectedConceptIds,
    exportCenterOpen,
    exportCenterInitialTab,
    openExportCenter,
    closeExportCenter,
    openAiTutor,
    reloadStorage,
    showToast,
    localMountStatus,
    refreshLocalMountStatus,
    hydrateFromLocalSnapshot,
    reconnectLocalMount,
  } = useStudy();
  const {
    conceptFilter: activePageFilter,
    isConceptFilterActive: isPageFilterActive,
    courseFilterEnv,
  } = useConceptFilter();
  const { colorLegends, openColorLegendEditor } = useColorLegends();
  const { locale, t, pickText } = useI18n();
  const isEn = locale === 'en';

  const [activeTab, setActiveTab] = useState<ExportCenterDialogTab>(exportCenterInitialTab);

  // Tab 1: Modular JSON Backup State
  const [selectedSections, setSelectedSections] = useState<ProgressSectionKey[]>([
    ...TIER1_PROGRESS_SECTIONS,
  ]);
  const [stripReasoning, setStripReasoning] = useState(true);
  const [currentCourseOnly, setCurrentCourseOnly] = useState(false);
  const [boundFileName, setBoundFileName] = useState<string | null>(() => getBoundFileName());
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  // Shared Fine-Grained Composable Rule Filter (used by BOTH Tab 1 JSON & Tab 2 AI Markdown)
  const [granularEnabled, setGranularEnabled] = useState(false);
  const [granularFilter, setGranularFilter] = useState<ConceptFilterState>(() =>
    cloneConceptFilter(DEFAULT_CONCEPT_FILTER),
  );
  const [granularModuleIds, setGranularModuleIds] = useState<string[]>([]);

  // Tab 2: AI Markdown Study Pack State
  const [templateId, setTemplateId] = useState<AiPackTemplateId>('drill_from_errors');
  const [drillQuestionCount, setDrillQuestionCount] = useState<number>(5);
  const [includeWrongItems, setIncludeWrongItems] = useState(true);
  const [wrongItemsScope, setWrongItemsScope] = useState<'unresolved' | 'all'>('unresolved');
  const [includeFlagged, setIncludeFlagged] = useState(true);
  const [selectedFlagColors, setSelectedFlagColors] = useState<FlagColor[]>([]);
  const [includeCollections, setIncludeCollections] = useState(false);
  const [selectedCollectionIds, setSelectedCollectionIds] = useState<string[]>([]);
  const [includeWeakConcepts, setIncludeWeakConcepts] = useState(true);
  const [weakMaxLevel, setWeakMaxLevel] = useState<1 | 2 | 3>(3);
  const [includePersonalNotes, setIncludePersonalNotes] = useState(true);
  const [includeMemories, setIncludeMemories] = useState(true);
  const [includeAiThreads, setIncludeAiThreads] = useState(false);
  const [copiedJustNow, setCopiedJustNow] = useState(false);

  // Loaded AI memories & threads for current course
  const [courseMemories, setCourseMemories] = useState<AiMemoryRecord[]>([]);
  const [courseThreads, setCourseThreads] = useState<AiThreadRecord[]>([]);
  const [apiKeysToRedact, setApiKeysToRedact] = useState<string[]>([]);
  const prevOpenRef = useRef(false);

  // Support external custom event to jump straight to Tab 3 (Local File Mount)
  useEffect(() => {
    const onOpenLocalMount = () => {
      setActiveTab('local_mount');
      openExportCenter('json');
    };
    window.addEventListener(OPEN_EXPORT_CENTER_LOCAL_MOUNT_EVENT, onOpenLocalMount);
    return () => {
      window.removeEventListener(OPEN_EXPORT_CENTER_LOCAL_MOUNT_EVENT, onOpenLocalMount);
    };
  }, [openExportCenter]);

  // Synchronize active tab on open or explicit forcedTab without resetting back when forcedTab clears
  useEffect(() => {
    const justOpened = exportCenterOpen && !prevOpenRef.current;
    prevOpenRef.current = exportCenterOpen;
    if (!exportCenterOpen) return;

    if (forcedTab) {
      setActiveTab(forcedTab);
      onForcedTabConsumed?.();
    } else if (justOpened) {
      setActiveTab(exportCenterInitialTab);
    }
  }, [exportCenterOpen, exportCenterInitialTab, forcedTab, onForcedTabConsumed]);

  // Refresh AI memories, threads & redaction keys when dialog opens or course changes
  useEffect(() => {
    if (!exportCenterOpen) return;
    setBoundFileName(getBoundFileName());
    setCopiedJustNow(false);

    const cfg = loadAiConfig();
    setApiKeysToRedact(
      cfg.profiles.map((p) => p.apiKey.trim()).filter((k) => k.length > 0),
    );

    let cancelled = false;
    void Promise.all([
      listAiMemories(activeCourse.meta.id).catch(() => [] as AiMemoryRecord[]),
      listAiThreads(activeCourse.meta.id).catch(() => [] as AiThreadRecord[]),
    ]).then(([mems, threads]) => {
      if (cancelled) return;
      setCourseMemories(mems);
      setCourseThreads(threads);
    });

    return () => {
      cancelled = true;
    };
  }, [exportCenterOpen, activeCourse.meta.id]);

  // Reset course-scoped selections when switching course
  useEffect(() => {
    setSelectedCollectionIds([]);
    setGranularModuleIds([]);
    setGranularFilter((prev) =>
      prev.collectionIds.length > 0 ? { ...prev, collectionIds: [] } : prev,
    );
  }, [activeCourse.meta.id]);

  // Ordered canonical list of all concepts in active course
  const allCourseConceptIds = useMemo(() => {
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const mod of activeCourse.modules) {
      for (const cid of mod.conceptIds) {
        if (!seen.has(cid) && activeCourse.concepts[cid]) {
          seen.add(cid);
          ids.push(cid);
        }
      }
    }
    for (const cid of Object.keys(activeCourse.concepts)) {
      if (!seen.has(cid)) {
        seen.add(cid);
        ids.push(cid);
      }
    }
    return ids;
  }, [activeCourse]);

  const moduleTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of activeCourse.modules) {
      map.set(m.meta.id, pickText(m.meta.title));
    }
    return map;
  }, [activeCourse.modules, pickText]);

  const collectionNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of collections) {
      map.set(c.id, c.name);
    }
    return map;
  }, [collections]);

  const hasGranularPredicate = useMemo(
    () => isFilterActive(granularFilter) || granularModuleIds.length > 0,
    [granularFilter, granularModuleIds],
  );

  const granularEffectiveActive = granularEnabled && hasGranularPredicate;

  const granularMatchedConceptIds = useMemo(() => {
    const moduleSet = granularModuleIds.length > 0 ? new Set(granularModuleIds) : null;
    const filterOn = isFilterActive(granularFilter);
    return allCourseConceptIds.filter((cid) => {
      const rec = activeCourse.concepts[cid];
      if (!rec) return false;
      if (moduleSet && !moduleSet.has(rec.concept.moduleId)) return false;
      if (filterOn && !evaluateConceptFilter(cid, granularFilter, courseFilterEnv)) return false;
      return true;
    });
  }, [allCourseConceptIds, activeCourse.concepts, granularModuleIds, granularFilter, courseFilterEnv]);

  const granularFilterDescription = useMemo(
    () =>
      summarizeGranularFilter(
        granularFilter,
        granularModuleIds,
        moduleTitleMap,
        collectionNameMap,
        locale,
        colorLegends,
      ),
    [
      granularFilter,
      granularModuleIds,
      moduleTitleMap,
      collectionNameMap,
      locale,
      colorLegends,
    ],
  );

  const handleImportActivePageFilter = () => {
    setGranularEnabled(true);
    setGranularFilter(cloneConceptFilter(activePageFilter));
    showToast(
      isPageFilterActive
        ? isEn
          ? 'Imported active page filter rules'
          : '已沿用当前页面多维筛选条件'
        : isEn
          ? 'No active page filter — enabled granular rule builder below'
          : '当前页面无激活筛选，已开启精细规则面板供自由组合',
    );
  };

  const handleResetGranularFilter = () => {
    setGranularFilter(cloneConceptFilter(DEFAULT_CONCEPT_FILTER));
    setGranularModuleIds([]);
  };

  const unresolvedWrongCount = useMemo(
    () => wrongItems.filter((w) => !w.resolved).length,
    [wrongItems],
  );

  const toggleSection = (key: ProgressSectionKey) => {
    setSelectedSections((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleDownloadJsonSlice = async () => {
    if (selectedSections.length === 0 || busyAction) return;
    if (granularEffectiveActive && granularMatchedConceptIds.length === 0) {
      showToast(
        isEn
          ? 'Current granular filter matches 0 concepts. Relax your rules before exporting.'
          : '当前精细组合规则命中 0 个知识点，请放宽条件后再导出',
      );
      return;
    }
    setBusyAction('download-json');
    try {
      const res = await exportModularProgressJson({
        sections: selectedSections,
        stripReasoning,
        courseId:
          granularEffectiveActive || currentCourseOnly ? activeCourse.meta.id : undefined,
        ...(granularEffectiveActive
          ? {
              conceptIdsFilter: granularMatchedConceptIds,
              filterDescription: granularFilterDescription || undefined,
            }
          : {}),
      });
      showToast(res.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleBindSyncFile = async () => {
    if (busyAction) return;
    setBusyAction('bind-sync');
    try {
      const res = await bindAndSaveProgressFile({
        sections: [...TIER1_PROGRESS_SECTIONS],
        mode: 'bind',
      });
      setBoundFileName(getBoundFileName());
      showToast(res.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyAction('import-json');
    try {
      const res = await importProgressFromFile(file);
      if (res.ok) {
        await reloadStorage();
      }
      showToast(res.message);
    } finally {
      setBusyAction(null);
      e.target.value = '';
    }
  };

  const handlePruneOldAnalytics = async () => {
    if (busyAction) return;
    setBusyAction('prune-analytics');
    try {
      const removed = await pruneOldAnalyticsLogs(180);
      showToast(
        removed > 0
          ? isEn
            ? `Pruned ${removed} review logs older than 180 days (daily stats preserved)`
            : `已归档清理 ${removed} 条 180 天前的复习流水（每日统计汇总已完整保留）`
          : isEn
            ? 'No review logs older than 180 days need pruning'
            : '当前没有超过 180 天的旧复习流水需要清理',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const aiPackOptions = useMemo(
    () => ({
      course: activeCourse,
      templateId,
      includeWrongItems,
      wrongItemsScope,
      includeFlagged,
      flagColors: selectedFlagColors.length > 0 ? selectedFlagColors : undefined,
      includeCollections,
      collectionIds: selectedCollectionIds.length > 0 ? selectedCollectionIds : undefined,
      includeWeakConcepts,
      weakMaxLevel,
      includePersonalNotes,
      includeMemories,
      includeAiThreads,
      ...(granularEnabled && isFilterActive(granularFilter)
        ? { customFilter: granularFilter }
        : {}),
      ...(granularEnabled && granularModuleIds.length > 0
        ? { moduleIds: granularModuleIds }
        : {}),
      fsrsCards,
      drillQuestionCount,
      conceptProgress,
      collections,
      wrongItems,
      examAttempts,
      memories: courseMemories,
      threads: courseThreads,
      apiKeysToRedact,
    }),
    [
      activeCourse,
      templateId,
      includeWrongItems,
      wrongItemsScope,
      includeFlagged,
      selectedFlagColors,
      includeCollections,
      selectedCollectionIds,
      includeWeakConcepts,
      weakMaxLevel,
      includePersonalNotes,
      includeMemories,
      includeAiThreads,
      granularEnabled,
      granularFilter,
      granularModuleIds,
      fsrsCards,
      drillQuestionCount,
      conceptProgress,
      collections,
      wrongItems,
      examAttempts,
      courseMemories,
      courseThreads,
      apiKeysToRedact,
    ],
  );

  const aiPackStats = useMemo(() => {
    if (!exportCenterOpen || activeTab !== 'ai_pack') {
      return null;
    }
    return estimateAiStudyPackStats(aiPackOptions);
  }, [exportCenterOpen, activeTab, aiPackOptions]);

  const aiPackPreviewMarkdown = useMemo(() => {
    if (!exportCenterOpen || activeTab !== 'ai_pack') return '';
    return buildAiStudyPackMarkdown(aiPackOptions);
  }, [exportCenterOpen, activeTab, aiPackOptions]);

  const handleCopyAiMarkdown = async () => {
    const md = buildAiStudyPackMarkdown(aiPackOptions);
    const ok = await copyTextToClipboard(md);
    if (ok) {
      setCopiedJustNow(true);
      showToast(
        isEn
          ? 'Copied Markdown study pack — ready to paste into ChatGPT / DeepSeek / Claude / Gemini'
          : '已复制 Markdown 学习包，可直接粘贴到 ChatGPT / DeepSeek / Claude / Gemini',
      );
      window.setTimeout(() => setCopiedJustNow(false), 2200);
    } else {
      showToast(
        isEn
          ? 'Clipboard write failed — please use "Download Markdown" instead'
          : '剪贴板写入失败，请改用「下载 .md 文件」',
      );
    }
  };

  const handleDownloadAiMarkdown = () => {
    const md = buildAiStudyPackMarkdown(aiPackOptions);
    const dateTag = new Date().toISOString().slice(0, 10);
    const fileName = `scholarkit-ai-pack-${activeCourse.meta.id}-${templateId}-${dateTag}.md`;
    downloadMarkdownFile(fileName, md);
    showToast(isEn ? `Downloaded ${fileName}` : `已下载 ${fileName}`);
  };

  const handleSendToInAppAi = () => {
    const strictSet = granularEffectiveActive ? new Set(granularMatchedConceptIds) : null;

    const scopedWrongIds = includeWrongItems
      ? wrongItems
          .filter((w) => {
            if (wrongItemsScope !== 'all' && w.resolved) return false;
            if (strictSet) {
              return w.conceptIds.some((cid) => strictSet.has(cid));
            }
            return true;
          })
          .map((w) => w.id)
      : [];

    const conceptSet = new Set<string>();
    if (strictSet) {
      for (const cid of granularMatchedConceptIds) {
        conceptSet.add(cid);
      }
    } else {
      if (includeWrongItems) {
        for (const w of wrongItems) {
          if (wrongItemsScope === 'all' || !w.resolved) {
            for (const cid of w.conceptIds) conceptSet.add(cid);
          }
        }
      }
      if (includeFlagged) {
        for (const cid of flaggedConceptIds) {
          if (selectedFlagColors.length === 0) {
            conceptSet.add(cid);
          } else {
            const fc = conceptProgress[cid]?.flagColor;
            if (fc && selectedFlagColors.includes(fc)) conceptSet.add(cid);
          }
        }
      }
      if (includeCollections) {
        const targetCols =
          selectedCollectionIds.length > 0
            ? collections.filter((c) => selectedCollectionIds.includes(c.id))
            : collections;
        for (const col of targetCols) {
          for (const cid of col.conceptIds) conceptSet.add(cid);
        }
      }
      if (includeWeakConcepts) {
        for (const [cid, rec] of Object.entries(conceptProgress)) {
          const levelNum = Number(String(rec.status).replace('level_', ''));
          if (Number.isInteger(levelNum) && levelNum >= 1 && levelNum <= weakMaxLevel) {
            conceptSet.add(cid);
          }
        }
      }
    }

    const conceptIds = Array.from(conceptSet).slice(0, 24);
    const promptModeId =
      templateId === 'drill_from_errors'
        ? 'drill_from_errors'
        : templateId === 'weakness_diagnosis'
          ? 'exam_trap'
          : 'tutor_balanced';

    const promptPreset =
      templateId === 'drill_from_errors'
        ? `请基于我当前导出的错题记录与薄弱知识点，为我针对性补充 ${drillQuestionCount} 道高质量变式练习题（不照搬原题干，先出题再在文末附逐项解析与易错点对照）。`
        : templateId === 'weakness_diagnosis'
          ? '请结合我当前的熟练度、标旗重点、错题与个人批注，诊断最关键的知识短板并给出最小闭环复习计划。'
          : '我已整理好本次聚焦学习的知识点与错题上下文，请先为我简要归纳其中的核心考点脉络，等待我继续追问。';

    const sourceLabel =
      templateId === 'drill_from_errors'
        ? isEn
          ? 'Variant Error Drills'
          : '错题变式补题'
        : templateId === 'weakness_diagnosis'
          ? isEn
            ? 'Weakness Diagnosis'
            : '薄弱点诊断与急救'
          : isEn
            ? 'Structured Study Pack'
            : '结构化学习资料包';

    closeExportCenter();
    openAiTutor({
      wrongItemIds: scopedWrongIds,
      conceptIds,
      promptModeId,
      sourceLabel,
      promptPreset,
      autoSubmit: templateId !== 'raw_context',
    });
  };

  // Tab 3: Local File Mount handlers
  const handleMountExisting = async () => {
    if (busyAction) return;
    setBusyAction('mount-existing');
    try {
      const res = await mountExistingLocalFile();
      if (res.ok && res.snapshot) {
        hydrateFromLocalSnapshot(res.snapshot);
      }
      setBoundFileName(getBoundFileName());
      showToast(res.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleMountNew = async () => {
    if (busyAction) return;
    setBusyAction('mount-new');
    try {
      const res = await mountNewLocalFile();
      setBoundFileName(getBoundFileName());
      showToast(res.message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncMountNow = async () => {
    if (busyAction) return;
    setBusyAction('mount-sync-now');
    try {
      const snap = await getLiveCombinedSnapshot();
      const ok = await writeSnapshotToMountedFile(snap, { immediate: true });
      showToast(
        ok
          ? isEn
            ? 'Wrote snapshot to mounted local file'
            : '已立即写入本地挂载文件'
          : isEn
            ? 'Write failed — verify file permissions are granted'
            : '写入失败，请确认文件权限已授予',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleReconnectMount = async () => {
    if (busyAction) return;
    setBusyAction('mount-reconnect');
    try {
      await reconnectLocalMount();
      setBoundFileName(getBoundFileName());
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnmountLocalFile = async () => {
    if (busyAction) return;
    setBusyAction('mount-unmount');
    try {
      await unmountLocalFile();
      await refreshLocalMountStatus();
      setBoundFileName(getBoundFileName());
      showToast(
        isEn
          ? 'Unmounted local file (file on disk preserved)'
          : '已解除本地文件挂载（硬盘原文件已保留）',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleLocalFileOnly = async (nextEnabled: boolean) => {
    if (busyAction) return;
    setBusyAction('mount-privacy');
    try {
      const res = await setLocalFileOnlyMode(nextEnabled);
      showToast(res.message);
    } finally {
      setBusyAction(null);
    }
  };

  const fsaSupported = supportsLocalFileMount();
  const isMountedGranted =
    localMountStatus.mounted && localMountStatus.permissionState === 'granted';
  const isMountPending = !isMountedGranted && localMountStatus.hasStoredHandle;
  const isBrowserStorageActive =
    !isMountedGranted && !localMountStatus.localFileOnlyMode;
  const mountPermissionBadge = (() => {
    if (!fsaSupported || localMountStatus.permissionState === 'unsupported') {
      return {
        label: isEn ? 'Direct mount unsupported' : '浏览器不支持直连',
        variant: 'neutral' as const,
      };
    }
    if (isMountedGranted) {
      return {
        label: isEn ? 'Auto-sync authorized' : '已授权自动写回',
        variant: 'ok' as const,
      };
    }
    if (localMountStatus.hasStoredHandle && localMountStatus.permissionState === 'prompt') {
      return {
        label: isEn ? 'Re-authorization needed' : '等待重新授权',
        variant: 'warn' as const,
      };
    }
    if (localMountStatus.permissionState === 'denied') {
      return {
        label: isEn ? 'Permission denied' : '读写权限被拒',
        variant: 'core' as const,
      };
    }
    return { label: isEn ? 'Not mounted' : '未挂载', variant: 'neutral' as const };
  })();

  const granularFilterPanel = (
    <GranularExportFilterSection
      enabled={granularEnabled}
      onToggleEnabled={setGranularEnabled}
      filter={granularFilter}
      onChangeFilter={setGranularFilter}
      moduleIds={granularModuleIds}
      onChangeModuleIds={setGranularModuleIds}
      modules={activeCourse.modules}
      collections={collections}
      matchedCount={granularMatchedConceptIds.length}
      totalCount={allCourseConceptIds.length}
      filterDescription={granularFilterDescription}
      hasActiveRule={hasGranularPredicate}
      onImportActivePageFilter={handleImportActivePageFilter}
      onReset={handleResetGranularFilter}
    />
  );

  return (
    <Dialog open={exportCenterOpen} onOpenChange={(open) => !open && closeExportCenter()}>
      <DialogContent
        data-testid="export-center-dialog"
        className="w-[min(95vw,46rem)] max-h-[88dvh] flex flex-col overflow-hidden p-0 gap-0"
      >
        {/* Header + 3-Tab Switcher (C9 .sk-modal-header) */}
        <div className="sk-modal-header bg-surface-subtle/50 pb-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Database className="h-4 w-4 text-primary" />
            {t('export.title')}
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            {t('export.subtitle')}
          </DialogDescription>

          <UnderlineTabs<ExportCenterDialogTab>
            items={[
              {
                id: 'json',
                label: t('export.tabJson'),
                icon: <Database className="h-3.5 w-3.5" strokeWidth={1.75} />,
                'data-testid': 'export-tab-json',
              },
              {
                id: 'ai_pack',
                label: t('export.tabAiPack'),
                icon: <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />,
                'data-testid': 'export-tab-ai-pack',
              },
              {
                id: 'local_mount',
                label: isEn ? 'Storage & Local Mount' : '保存方式与挂载',
                icon: <HardDrive className="h-3.5 w-3.5" strokeWidth={1.75} />,
                badge: isMountedGranted ? (
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-sem-ok" />
                ) : isMountPending ? (
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-sem-warn" />
                ) : undefined,
                'data-testid': 'export-tab-local-mount',
              },
            ]}
            value={activeTab}
            onChange={setActiveTab}
            ariaLabel={t('export.title')}
            size="md"
            hideBottomBorder
            className="mt-3"
          />
        </div>

        {/* Scrollable Tab Body (C9 .sk-modal-body) */}
        <div className="sk-modal-body flex-1 overflow-y-auto sk-scroll-pane space-y-5">
          {activeTab === 'json' ? (
            <div role="tabpanel" aria-label={t('export.tabJson')} className="space-y-4">
              {/* Privacy & Partial Merge Guarantee Banner */}
              <div className="flex items-start gap-2.5 rounded-xl border border-sem-ok/30 bg-sem-ok-soft/45 px-3.5 py-2.5 text-xs text-foreground">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sem-ok" />
                <div className="space-y-0.5 leading-relaxed">
                  <div className="font-semibold text-foreground">
                    {isEn
                      ? 'Zero API Key Export · Safe Partial-Slice Merge'
                      : '零 API 密钥导出 · 局部切片安全导入'}
                  </div>
                  <p className="text-[11.5px] text-muted-foreground">
                    {isEn
                      ? 'All JSON snapshots strictly exclude browser AI API keys. Importing a partial backup automatically preserves any local data sections not present in the file.'
                      : '所有 JSON 快照均完全隔离浏览器中的 AI API Key。导入仅含部分切片的备份文件时，本地未被包含的其他数据模块将自动保留，不会被覆盖清空。'}
                  </p>
                </div>
              </div>

              {/* Fine-Grained Composable Rule Filter */}
              {granularFilterPanel}

              {/* Slice Checkboxes */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground tabular-nums">
                    {isEn
                      ? `Select data slices to export (${selectedSections.length}/${JSON_SLICE_ITEMS.length} selected)`
                      : `选择要导出的程序数据切片（已选 ${selectedSections.length}/${JSON_SLICE_ITEMS.length}）`}
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <label className="inline-flex items-center gap-1.5 text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={granularEffectiveActive || currentCourseOnly}
                        disabled={granularEffectiveActive}
                        onChange={(e) => setCurrentCourseOnly(e.target.checked)}
                        className="rounded border-border accent-primary"
                      />
                      {isEn
                        ? `Current course only (${pickText(activeCourse.meta.title)})`
                        : `仅当前课程 (${pickText(activeCourse.meta.title)})`}
                    </label>
                    <button
                      type="button"
                      onClick={() => setSelectedSections([...TIER1_PROGRESS_SECTIONS])}
                      className="text-primary hover:underline cursor-pointer"
                    >
                      {isEn
                        ? `Core ${TIER1_PROGRESS_SECTIONS.length} only`
                        : `仅选核心 ${TIER1_PROGRESS_SECTIONS.length} 项`}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {JSON_SLICE_ITEMS.map((item) => {
                    const checked = selectedSections.includes(item.key);
                    const isThreads = item.key === 'ai_threads';
                    const isAnalytics = item.key === 'analytics_logs';
                    return (
                      <div
                        key={item.key}
                        className={cn(
                          'rounded-xl border p-2.5 transition-colors',
                          checked
                            ? 'border-primary/40 bg-primary-soft/20'
                            : 'border-border bg-surface-subtle/40',
                          isThreads && 'sm:col-span-2',
                        )}
                      >
                        <FilterCheckbox
                          size="sm"
                          tone="primary"
                          data-testid={`json-slice-${item.key}`}
                          checked={checked}
                          onChange={() => toggleSection(item.key)}
                          className="w-full p-0.5 hover:bg-transparent"
                          label={
                            <span className="block space-y-0.5">
                              <span className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-foreground">
                                <span>{pickText(item.label)}</span>
                                {isThreads && (
                                  <Badge variant="neutral" className="text-[10px]">
                                    {isEn ? 'Optional · Off by default' : '可选归档 · 默认不勾选'}
                                  </Badge>
                                )}
                              </span>
                              <span className="block text-[11px] font-normal text-muted-foreground">
                                {pickText(item.desc)}
                              </span>
                              {isAnalytics && (
                                <span className="block pt-0.5 font-mono text-[10.5px] font-normal text-muted-foreground tabular-nums">
                                  {isEn
                                    ? `${fsrsReviewLogs.length} review logs · ${dailyStudyStats.length} daily stats · ${studyReports.length} reports`
                                    : `复习流水 ${fsrsReviewLogs.length} 条 · 每日统计 ${dailyStudyStats.length} 天 · 诊断报告 ${studyReports.length} 份`}
                                </span>
                              )}
                            </span>
                          }
                        />

                        {isThreads && checked && (
                          <div className="mt-2 ml-5 rounded-lg border border-border/80 bg-surface px-2 py-1">
                            <FilterCheckbox
                              size="xs"
                              tone="primary"
                              data-testid="json-slice-strip-reasoning"
                              checked={stripReasoning}
                              onChange={setStripReasoning}
                              className="w-full hover:bg-transparent"
                              label={
                                isEn
                                  ? 'Strip reasoning traces to reduce file size (keep Q&A text only)'
                                  : '跳过思考链以减小体积（仅保留问答正文）'
                              }
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Quiet Analytics Log Maintenance Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-subtle/30 px-3.5 py-2.5 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium text-foreground">
                    {isEn ? 'Analytics Log Maintenance' : '分析流水体积维护'}
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular-nums">
                    {isEn
                      ? `Current course: ${fsrsReviewLogs.length} review logs · ${dailyStudyStats.length} daily aggregates · ${studyReports.length} diagnostic reports (pruning keeps daily stats intact)`
                      : `当前课程：复习流水 ${fsrsReviewLogs.length} 条 · 每日聚合 ${dailyStudyStats.length} 天 · 诊断报告 ${studyReports.length} 份（清理旧流水不会影响历史每日统计）`}
                  </div>
                </div>
                <Button
                  size="xs"
                  variant="outline"
                  data-testid="export-prune-analytics-btn"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handlePruneOldAnalytics()}
                  className="shrink-0"
                >
                  <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Prune logs older than 180d' : '归档清理 180 天前复习流水'}
                </Button>
              </div>

              {/* Actions */}
              <div className="space-y-2.5 rounded-xl border border-border bg-surface-subtle/40 p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    data-testid="export-json-download-btn"
                    disabled={
                      selectedSections.length === 0 ||
                      Boolean(busyAction) ||
                      (granularEffectiveActive && granularMatchedConceptIds.length === 0)
                    }
                    onClick={() => void handleDownloadJsonSlice()}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {granularEffectiveActive
                      ? isEn
                        ? `Download Filtered JSON (${granularMatchedConceptIds.length})`
                        : `下载筛选命中切片 (${granularMatchedConceptIds.length} 项)`
                      : t('export.downloadBackup')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="export-json-bind-btn"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleBindSyncFile()}
                    title={
                      supportsFileSystemAccess()
                        ? isEn
                          ? 'Bind a local JSON file to auto-sync core progress and memories'
                          : '绑定本机 JSON 文件，后续学习变动将自动静默同步核心进度与记忆'
                        : isEn
                          ? 'File handle binding is unsupported in this browser; downloads core progress JSON instead'
                          : '当前浏览器不支持文件句柄绑定，将改为直接下载核心进度 JSON'
                    }
                  >
                    <FolderSync className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {t('export.bindLocalFile')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="export-json-import-btn"
                    disabled={Boolean(busyAction)}
                    onClick={() => importInputRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {t('export.importBackup')}
                  </Button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept="application/json"
                    onChange={(e) => void handleImportJsonFile(e)}
                    className="hidden"
                  />
                </div>
                {boundFileName && (
                  <p className="text-[11px] text-sem-ok">
                    {isEn ? 'Bound local auto-sync file: ' : '当前已绑定本地自动同步文件：'}
                    <span className="font-mono font-medium">{boundFileName}</span>
                  </p>
                )}
              </div>
            </div>
          ) : activeTab === 'ai_pack' ? (
            <div role="tabpanel" aria-label={t('export.tabAiPack')} className="space-y-4">
              {/* Top Prompt Instruction Template Picker */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-foreground">
                  {isEn
                    ? '1. Choose prompt template for external AI'
                    : '1. 选择顶部给外部 AI 的任务提示词模板'}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {AI_TEMPLATES.map((tpl) => {
                    const active = templateId === tpl.id;
                    const TemplateIcon = tpl.Icon;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        data-testid={`ai-pack-template-${tpl.id}`}
                        aria-pressed={active}
                        onClick={() => setTemplateId(tpl.id)}
                        className={cn(
                          'rounded-xl border p-3 text-left transition-colors cursor-pointer',
                          active
                            ? 'border-primary bg-primary-soft/35 ring-1 ring-primary/30'
                            : 'border-border bg-surface-subtle/40 hover:border-primary/40',
                        )}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <TemplateIcon
                            className="h-3.5 w-3.5 shrink-0 text-primary"
                            strokeWidth={1.75}
                          />
                          <span>{pickText(tpl.title)}</span>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                          {pickText(tpl.subtitle)}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {templateId === 'drill_from_errors' && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface-subtle/50 px-3 py-2 text-xs">
                    <span className="font-medium text-foreground">
                      {isEn ? 'Variant drill count:' : '变式补题数量：'}
                    </span>
                    {DRILL_COUNT_OPTIONS.map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setDrillQuestionCount(cnt)}
                        className={cn(
                          'rounded-md border px-2.5 py-0.5 font-mono text-xs transition-colors cursor-pointer tabular-nums',
                          drillQuestionCount === cnt
                            ? 'border-foreground/60 bg-surface font-semibold text-foreground shadow-xs'
                            : 'border-border bg-surface-subtle text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {isEn ? `${cnt} Qs` : `${cnt} 题`}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Fine-Grained Composable Rule Filter */}
              {granularFilterPanel}

              {/* Content Selection Checkboxes */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-foreground">
                  {isEn
                    ? '2. Select course study context to bundle (API keys redacted automatically)'
                    : '2. 勾选要打包的课程学习数据（已自动脱敏 API 密钥）'}
                </div>

                {/* Wrong Items */}
                <div className="rounded-xl border border-border bg-surface-subtle/35 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        data-testid="ai-pack-include-wrong"
                        checked={includeWrongItems}
                        onChange={(e) => setIncludeWrongItems(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-border accent-primary"
                      />
                      <span>{isEn ? 'Mistake Records' : '错题集详单'}</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {isEn
                          ? `(${unresolvedWrongCount} unresolved / ${wrongItems.length} total)`
                          : `（未攻克 ${unresolvedWrongCount} / 全部 ${wrongItems.length}）`}
                      </span>
                    </label>
                    {includeWrongItems && (
                      <div className="inline-flex items-center gap-2 text-[11px]">
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="radio"
                            name="wrongItemsScope"
                            checked={wrongItemsScope === 'unresolved'}
                            onChange={() => setWrongItemsScope('unresolved')}
                            className="accent-primary"
                          />
                          {isEn ? 'Unresolved only' : '仅未攻克'}
                        </label>
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="radio"
                            name="wrongItemsScope"
                            checked={wrongItemsScope === 'all'}
                            onChange={() => setWrongItemsScope('all')}
                            className="accent-primary"
                          />
                          {isEn ? 'All mistakes' : '全部错题'}
                        </label>
                      </div>
                    )}
                  </div>
                  <p className="pl-5 text-[11px] text-muted-foreground">
                    {isEn
                      ? 'Includes full question stems, options, your recent wrong answers, explanations, and linked concept notes.'
                      : '自动还原真实题干、选项、你最近的作答误区、核心解析与关联知识点讲义。'}
                  </p>
                </div>

                {/* Flagged Concepts */}
                <div className="rounded-xl border border-border bg-surface-subtle/35 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        data-testid="ai-pack-include-flagged"
                        checked={includeFlagged}
                        onChange={(e) => setIncludeFlagged(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-border accent-primary"
                      />
                      <span>{isEn ? 'Flagged Concepts' : '标旗知识点'}</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {isEn ? `(${flaggedConceptIds.length})` : `（共 ${flaggedConceptIds.length} 项）`}
                      </span>
                    </label>
                    {includeFlagged && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {STUDY_COLORS.map((color) => {
                          const meta = FLAG_META[color];
                          const active = selectedFlagColors.includes(color);
                          const flagLabel = formatStudyColorTooltip(
                            'flag',
                            color,
                            colorLegends,
                            locale,
                          );
                          return (
                            <FilterCheckbox
                              key={color}
                              size="xs"
                              data-testid={`ai-pack-flag-color-${color}`}
                              checked={active}
                              onChange={() =>
                                setSelectedFlagColors((prev) => {
                                  const next = prev.includes(color)
                                    ? prev.filter((c) => c !== color)
                                    : [...prev, color];
                                  return STUDY_COLORS.filter((c) => next.includes(c));
                                })
                              }
                              title={flagLabel}
                              icon={
                                <Flag
                                  className={cn('h-3 w-3 shrink-0', meta.textClass)}
                                  strokeWidth={1.75}
                                />
                              }
                              label={flagLabel}
                            />
                          );
                        })}
                        {selectedFlagColors.length === 0 && (
                          <span className="text-[10.5px] text-muted-foreground">
                            {isEn ? 'All colors' : '默认全色'}
                          </span>
                        )}
                        <button
                          type="button"
                          data-testid="ai-pack-flag-legend-btn"
                          onClick={() => openColorLegendEditor('flag')}
                          title={t('selection.colorLegendBtn')}
                          aria-label={t('selection.colorLegendBtn')}
                          className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-primary transition-colors cursor-pointer"
                        >
                          <Palette className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Collections + Weak Concepts */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-surface-subtle/35 p-3 space-y-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        data-testid="ai-pack-include-collections"
                        checked={includeCollections}
                        onChange={(e) => setIncludeCollections(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-border accent-primary"
                      />
                      <span>
                        {isEn
                          ? `Bookmarked Concepts (${collectedConceptIds.length})`
                          : `收藏夹知识点 (${collectedConceptIds.length})`}
                      </span>
                    </label>
                    {includeCollections && collections.length > 0 && (
                      <div className="flex flex-wrap gap-1 pl-5">
                        {collections.map((col) => {
                          const active = selectedCollectionIds.includes(col.id);
                          return (
                            <button
                              key={col.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setSelectedCollectionIds((prev) =>
                                  prev.includes(col.id)
                                    ? prev.filter((id) => id !== col.id)
                                    : [...prev, col.id],
                                )
                              }
                              className={cn(
                                'rounded border px-1.5 py-0.5 text-[10.5px] transition-colors cursor-pointer',
                                active
                                  ? 'border-primary bg-primary-soft text-primary font-medium'
                                  : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {col.name} ({col.conceptIds.length})
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-border bg-surface-subtle/35 p-3 space-y-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        data-testid="ai-pack-include-weak"
                        checked={includeWeakConcepts}
                        onChange={(e) => setIncludeWeakConcepts(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-border accent-primary"
                      />
                      <span>{isEn ? 'Weak Concepts' : '薄弱知识点'}</span>
                    </label>
                    {includeWeakConcepts && (
                      <div className="flex items-center gap-1.5 pl-5 text-[11px]">
                        {([1, 2, 3] as const).map((lv) => (
                          <button
                            key={lv}
                            type="button"
                            onClick={() => setWeakMaxLevel(lv)}
                            className={cn(
                              'rounded border px-2 py-0.5 font-mono transition-colors cursor-pointer',
                              weakMaxLevel === lv
                                ? 'border-primary bg-primary-soft text-primary font-semibold'
                                : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {isEn ? `≤L${lv}` : `≤${lv}分`}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Extra Signals Row */}
                <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-surface-subtle/35 px-3 py-2.5 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includePersonalNotes}
                      onChange={(e) => setIncludePersonalNotes(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-border accent-primary"
                    />
                    <span>{isEn ? 'Personal & AI Q&A Notes' : '个人批注与 AI 问答批注'}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeMemories}
                      onChange={(e) => setIncludeMemories(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-border accent-primary"
                    />
                    <span>
                      {isEn
                        ? `Memory Bank (${courseMemories.filter((m) => m.enabled).length})`
                        : `个人记忆库 (${courseMemories.filter((m) => m.enabled).length})`}
                    </span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeAiThreads}
                      onChange={(e) => setIncludeAiThreads(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-border accent-primary"
                    />
                    <span>
                      {isEn
                        ? `AI Q&A Highlights (${courseThreads.length})`
                        : `AI 问答精华 (${courseThreads.length})`}
                    </span>
                  </label>
                </div>
              </div>

              {/* Live Stats Preview */}
              {aiPackStats && (
                <div
                  data-testid="ai-pack-stats-preview"
                  className="rounded-xl border border-primary/25 bg-primary-soft/20 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-primary">
                      {isEn ? 'Live Export Size Estimate' : '实时导出体积估算'}
                    </span>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-foreground tabular-nums">
                      <span>
                        {isEn ? `Mistakes ${aiPackStats.wrongItemCount}` : `错题 ${aiPackStats.wrongItemCount}`}
                      </span>
                      <span>·</span>
                      <span>
                        {isEn ? `Concepts ${aiPackStats.conceptCount}` : `知识点 ${aiPackStats.conceptCount}`}
                      </span>
                      <span>·</span>
                      <span>
                        {isEn ? `Memories ${aiPackStats.memoryCount}` : `记忆 ${aiPackStats.memoryCount}`}
                      </span>
                      <span>·</span>
                      <span>
                        {aiPackStats.charCount.toLocaleString()} {isEn ? 'chars' : '字'}
                      </span>
                      <span>·</span>
                      <Badge variant="primary" className="font-mono">
                        ~{aiPackStats.estimatedTokens.toLocaleString()} tokens
                      </Badge>
                    </div>
                  </div>

                  <details className="text-xs">
                    <summary className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground">
                      {isEn
                        ? 'Preview first 2,000 characters of generated Markdown'
                        : '预览生成的 Markdown 内容前 2000 字'}
                    </summary>
                    <pre className="mt-2 max-h-44 overflow-auto rounded-lg border border-border bg-surface p-2.5 font-mono text-[11px] leading-relaxed text-foreground/90 whitespace-pre-wrap sk-scroll-pane">
                      {aiPackPreviewMarkdown.slice(0, 2000)}
                      {aiPackPreviewMarkdown.length > 2000
                        ? isEn
                          ? '\n... (Preview truncated; full content is included on export)'
                          : '\n…（已截断预览，导出时包含完整内容）'
                        : ''}
                    </pre>
                  </details>
                </div>
              )}

              {/* 3 AI Pack Actions — Single Primary CTA */}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="default"
                  data-testid="ai-pack-copy-btn"
                  onClick={() => void handleCopyAiMarkdown()}
                >
                  {copiedJustNow ? (
                    <>
                      <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {t('common.copied')}
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {t('export.copyAiPack')}
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="ai-pack-download-btn"
                  onClick={handleDownloadAiMarkdown}
                >
                  <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {t('export.downloadAiPack')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="ai-pack-send-in-app-btn"
                  onClick={handleSendToInAppAi}
                >
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Send to In-App AI Tutor' : '直接发给站内 AI 助教'}
                </Button>
              </div>
            </div>
          ) : (
            /* Tab 3: Storage Mode & Local File Mounting (Privacy · Zero Server) */
            <div
              role="tabpanel"
              aria-label={isEn ? 'Storage & Local Mount' : '保存方式与挂载'}
              data-testid="export-panel-local-mount"
              className="space-y-4"
            >
              {/* Current Storage Mode Comparison Header */}
              <div
                data-testid="storage-mode-overview"
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
              >
                {/* Option 1: Browser IndexedDB */}
                <div
                  className={cn(
                    'flex flex-col justify-between gap-2 rounded-xl border p-3.5 transition-colors',
                    isBrowserStorageActive
                      ? 'border-primary/45 bg-primary-soft/25'
                      : 'border-border bg-surface-subtle/35',
                  )}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Database
                          className={cn(
                            'h-4 w-4 shrink-0',
                            isBrowserStorageActive ? 'text-primary' : 'text-muted-foreground',
                          )}
                          strokeWidth={1.75}
                        />
                        <span className="text-xs font-semibold text-foreground leading-snug">
                          {isEn ? 'Browser Local Storage' : '浏览器本地存储'}
                        </span>
                      </div>
                      {isBrowserStorageActive ? (
                        <Badge variant="ok" className="shrink-0 text-[10px]">
                          {isEn ? 'Active' : '当前使用中'}
                        </Badge>
                      ) : localMountStatus.localFileOnlyMode ? (
                        <Badge variant="neutral" className="shrink-0 text-[10px]">
                          {isEn ? 'Cleared' : '已清空副本'}
                        </Badge>
                      ) : (
                        <Badge variant="neutral" className="shrink-0 text-[10px]">
                          {isEn ? 'Local Mirror' : '本地镜像缓存'}
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                      {isEn
                        ? 'Zero setup out of the box. Mastery ratings, flags, notes, mistakes, and flashcard review progress save automatically inside this browser.'
                        : '零配置开箱即用，熟练度、标旗、批注、错题与记忆卡片复习进度自动保存在当前浏览器中，无需手动选文件。'}
                    </p>
                  </div>
                  <div className="border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                    {isEn
                      ? 'Ideal for single-device study · Export a JSON backup before clearing site data'
                      : '适合单设备即开即学 · 清空浏览器站点数据前请先导出 JSON 备份'}
                  </div>
                </div>

                {/* Option 2: Mounted Local JSON File */}
                <div
                  className={cn(
                    'flex flex-col justify-between gap-2 rounded-xl border p-3.5 transition-colors',
                    isMountedGranted
                      ? 'border-sem-ok/45 bg-sem-ok-soft/35'
                      : isMountPending
                        ? 'border-sem-warn/45 bg-sem-warn-soft/35'
                        : 'border-border bg-surface-subtle/35',
                  )}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <HardDrive
                          className={cn(
                            'h-4 w-4 shrink-0',
                            isMountedGranted
                              ? 'text-sem-ok'
                              : isMountPending
                                ? 'text-sem-warn'
                                : 'text-muted-foreground',
                          )}
                          strokeWidth={1.75}
                        />
                        <span className="text-xs font-semibold text-foreground leading-snug">
                          {isEn
                            ? 'Mounted Local JSON (.scholarkit.json)'
                            : '本地 JSON 文件直存 (.scholarkit.json)'}
                        </span>
                      </div>
                      {isMountedGranted ? (
                        <Badge variant="ok" className="shrink-0 text-[10px]">
                          {isEn ? 'Active' : '当前使用中'}
                        </Badge>
                      ) : isMountPending ? (
                        <Badge variant="warn" className="shrink-0 text-[10px]">
                          {isEn ? 'Needs Auth' : '待恢复授权'}
                        </Badge>
                      ) : !fsaSupported ? (
                        <Badge variant="neutral" className="shrink-0 text-[10px]">
                          {isEn ? 'Unsupported' : '浏览器不支持'}
                        </Badge>
                      ) : (
                        <Badge variant="neutral" className="shrink-0 text-[10px]">
                          {isEn ? 'Not Mounted' : '未挂载'}
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                      {isEn
                        ? 'Read and write directly to a JSON file on disk. Place it in OneDrive / iCloud / Git for free cross-device sync and optional Local-Only privacy mode.'
                        : '直接读写硬盘上的独立 JSON 文件，放入 OneDrive / iCloud / Git 即可免费跨设备同步，支持「仅本地文件」隐私隔离。'}
                    </p>
                  </div>
                  <div className="border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                    {isEn
                      ? 'Portable across devices · Zero server cost · Full data ownership'
                      : '跨设备可迁移 · 零服务器成本 · 数据文件完全由你掌控'}
                  </div>
                </div>
              </div>

              {/* Browser Capability Notice (Only shown as prominent warning when unsupported) */}
              {!fsaSupported && (
                <div
                  data-testid="local-mount-unsupported-banner"
                  className="flex items-start gap-2.5 rounded-xl border border-sem-warn/35 bg-sem-warn-soft/50 px-3.5 py-3 text-xs"
                >
                  <ShieldAlert
                    className="mt-0.5 h-4 w-4 shrink-0 text-sem-warn"
                    strokeWidth={1.75}
                  />
                  <div className="space-y-1 leading-relaxed">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-foreground">
                      <span>
                        {isEn
                          ? 'Direct local file mounting is unavailable in this browser'
                          : '当前浏览器暂不支持本地文件直连挂载'}
                      </span>
                      <Badge variant="warn" className="text-[10px]">
                        {isEn ? 'Safari / Firefox / Mobile limit' : 'Safari / Firefox / 移动端限制'}
                      </Badge>
                    </div>
                    <p className="text-[11.5px] text-muted-foreground">
                      {isEn
                        ? 'Local File Mount is currently supported on desktop Chrome / Edge. Browser auto-save remains fully active, and you can import/export JSON backups anytime.'
                        : '本地文件直连目前仅受 Chrome / Edge 桌面端完整支持。您仍可放心使用本设备浏览器自动保存，或在「程序备份 (JSON)」页签随时一键导入导出。'}
                    </p>
                  </div>
                </div>
              )}

              {/* Live Mount Status Card */}
              <div
                data-testid="local-mount-status-card"
                className="rounded-xl border border-border bg-surface-subtle/40 p-3.5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <HardDrive
                      className={cn(
                        'h-4 w-4 shrink-0',
                        isMountedGranted
                          ? 'text-sem-ok'
                          : isMountPending
                            ? 'text-sem-warn'
                            : 'text-muted-foreground',
                      )}
                      strokeWidth={1.75}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-foreground">
                        {localMountStatus.fileName ??
                          (isEn ? 'No local data file mounted yet' : '尚未挂载本地数据文件')}
                      </div>
                      <div className="text-[11px] text-muted-foreground tabular-nums">
                        {isEn ? 'Last synced: ' : '最近同步：'}
                        {formatSyncTimestamp(localMountStatus.lastSyncedAt, locale)}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {fsaSupported && (
                      <Badge variant="neutral" className="text-[10px]">
                        <ShieldCheck className="h-3 w-3 text-sem-ok" strokeWidth={1.75} />
                        {isEn ? 'Local File Mount Ready' : '本地文件直连可用'}
                      </Badge>
                    )}
                    <Badge variant={mountPermissionBadge.variant}>
                      {mountPermissionBadge.label}
                    </Badge>
                    {localMountStatus.localFileOnlyMode && (
                      <Badge variant="primary">{t('storage.localOnlyBadge')}</Badge>
                    )}
                  </div>
                </div>

                {localMountStatus.lastError && (
                  <p className="rounded-lg border border-sem-core/30 bg-sem-core-soft/40 px-2.5 py-1.5 text-[11px] text-sem-core">
                    {localMountStatus.lastError}
                  </p>
                )}

                {/* Mount Action Buttons — Strictly 1 Primary CTA per state */}
                <div className="flex flex-wrap items-center gap-2">
                  {isMountPending && (
                    <Button
                      size="sm"
                      variant="default"
                      data-testid="local-mount-reconnect-btn"
                      disabled={!fsaSupported || Boolean(busyAction)}
                      onClick={() => void handleReconnectMount()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {t('storage.actionRestore')}
                    </Button>
                  )}
                  {isMountedGranted && (
                    <Button
                      size="sm"
                      variant="default"
                      data-testid="local-mount-sync-now-btn"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleSyncMountNow()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {isEn ? 'Write to Local File Now' : '立即写入本地文件'}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={isMountPending || isMountedGranted ? 'outline' : 'default'}
                    data-testid="local-mount-open-btn"
                    disabled={!fsaSupported || Boolean(busyAction)}
                    onClick={() => void handleMountExisting()}
                  >
                    <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {isEn ? 'Open & Mount Existing File (.json)' : '打开并挂载已有本地文件 (.json)'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="local-mount-new-btn"
                    disabled={!fsaSupported || Boolean(busyAction)}
                    onClick={() => void handleMountNew()}
                  >
                    <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {isEn ? 'Create & Mount New File' : '新建并挂载本地数据文件'}
                  </Button>
                  {(localMountStatus.mounted || localMountStatus.hasStoredHandle) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      data-testid="local-mount-unmount-btn"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleUnmountLocalFile()}
                      className="text-muted-foreground hover:text-sem-core"
                    >
                      <Unplug className="h-3.5 w-3.5" strokeWidth={1.75} />
                      {isEn ? 'Unmount (keep file on disk)' : '解除挂载（保留硬盘原文件）'}
                    </Button>
                  )}
                </div>
              </div>

              {/* Privacy Local-File-Only Toggle */}
              <div className="rounded-xl border border-border bg-surface p-3.5 space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="local-file-only-toggle"
                    checked={localMountStatus.localFileOnlyMode}
                    disabled={
                      Boolean(busyAction) ||
                      (!localMountStatus.localFileOnlyMode &&
                        (!localMountStatus.mounted ||
                          localMountStatus.permissionState !== 'granted'))
                    }
                    onChange={(e) => void handleToggleLocalFileOnly(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
                  />
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block text-xs font-semibold text-foreground">
                      {isEn
                        ? 'Local-file-only privacy mode (clear browser local storage mirror, keep file link only)'
                        : '仅本地文件模式（清空浏览器本地存储副本，仅留文件句柄）'}
                    </span>
                    <span className="block text-[11.5px] leading-relaxed text-muted-foreground">
                      {isEn
                        ? 'Safely flushes and verifies your progress to disk before clearing the local browser copy. Ideal for shared computers or strict privacy.'
                        : '开启前会先将全部进度安全写盘校验，随后清空浏览器本地存储里的学习内容副本。适合公用电脑或高隐私要求场景。'}
                    </span>
                  </span>
                </label>

                <ul className="space-y-1 border-t border-border/70 pt-2.5 pl-4 text-[11px] leading-relaxed text-muted-foreground list-disc">
                  {isEn ? (
                    <>
                      <li>
                        <strong className="text-foreground">Zero server cost: </strong>
                        All mastery scores, annotations, mistakes, and AI memories remain strictly on your device.
                      </li>
                      <li>
                        <strong className="text-foreground">Share links safely: </strong>
                        Sharing this course site URL or hosting it statically never exposes your personal study data.
                      </li>
                      <li>
                        <strong className="text-foreground">Free cross-device sync: </strong>
                        Store <code className="font-mono">.scholarkit.json</code> inside OneDrive, iCloud Drive, or Git and mount it on each computer.
                      </li>
                    </>
                  ) : (
                    <>
                      <li>
                        <strong className="text-foreground">零服务器成本：</strong>
                        所有熟练度、批注、错题与 AI 记忆仅保存在你本机文件，不占用云端数据库。
                      </li>
                      <li>
                        <strong className="text-foreground">分享网址绝不泄露个人数据：</strong>
                        将网站地址发给同学或部署到静态托管时，你的学习记录与笔记绝不会被同步出去。
                      </li>
                      <li>
                        <strong className="text-foreground">免费跨设备同步：</strong>
                        把 <code className="font-mono">.scholarkit.json</code> 放在 OneDrive / iCloud Drive / 坚果云同步文件夹内，在多台电脑分别挂载即可无缝衔接。
                      </li>
                    </>
                  )}
                </ul>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Dialog Footer (C9 .sk-modal-footer) */}
        <div className="sk-modal-footer flex shrink-0 items-center justify-between bg-surface-subtle/60">
          <span className="text-[11px] text-muted-foreground">
            {activeTab === 'local_mount'
              ? isMountedGranted
                ? isEn
                  ? `Connected: ${localMountStatus.fileName ?? 'local file'}`
                  : `已挂载：${localMountStatus.fileName ?? '本地文件'}`
                : isEn
                  ? 'All progress stays strictly on your device'
                  : '学习进度完全保存在本机'
              : isEn
                ? 'API keys are never exported into backups'
                : '导出文件永远不包含任何 API 密钥'}
          </span>
          <Button
            size="sm"
            variant="outline"
            data-testid="export-center-close-btn"
            onClick={() => closeExportCenter()}
          >
            {isEn ? 'Done' : '完成'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function GranularExportFilterSection({
  enabled,
  onToggleEnabled,
  filter,
  onChangeFilter,
  moduleIds,
  onChangeModuleIds,
  modules,
  collections,
  matchedCount,
  totalCount,
  filterDescription,
  hasActiveRule,
  onImportActivePageFilter,
  onReset,
}: {
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  filter: ConceptFilterState;
  onChangeFilter: React.Dispatch<React.SetStateAction<ConceptFilterState>>;
  moduleIds: string[];
  onChangeModuleIds: React.Dispatch<React.SetStateAction<string[]>>;
  modules: Array<{
    meta: { id: string; week?: number; order: number; title: { en?: string; zh: string } };
    conceptIds: string[];
  }>;
  collections: Array<{ id: string; name: string; conceptIds: string[] }>;
  matchedCount: number;
  totalCount: number;
  filterDescription: string;
  hasActiveRule: boolean;
  onImportActivePageFilter: () => void;
  onReset: () => void;
}) {
  const { locale, t, pickText } = useI18n();
  const { colorLegends, openColorLegendEditor } = useColorLegends();
  const isEn = locale === 'en';
  const toggleFlagSpecial = (mode: 'any_flagged' | 'unflagged') => {
    onChangeFilter((prev) => ({
      ...prev,
      flagMode: prev.flagMode === mode ? 'any' : mode,
      flagColors: [],
    }));
  };

  const toggleFlagColor = (color: FlagColor) => {
    onChangeFilter((prev) => {
      const current = prev.flagMode === 'colors' ? prev.flagColors : [];
      const rawNext = current.includes(color)
        ? current.filter((c) => c !== color)
        : [...current, color];
      const next = STUDY_COLORS.filter((c) => rawNext.includes(c));
      return {
        ...prev,
        flagMode: next.length > 0 ? 'colors' : 'any',
        flagColors: next,
      };
    });
  };

  const currentSelectedLevels: MasteryLevel[] =
    filter.mastery.mode === 'levels'
      ? (filter.mastery.selectedLevels ?? [])
      : filter.mastery.mode === 'comparator'
        ? comparatorToLevels(filter.mastery.comparator, filter.mastery.level)
        : [];

  const isUnassessedChecked =
    filter.mastery.mode === 'unassessed_only' ||
    ((filter.mastery.mode === 'levels' || filter.mastery.mode === 'comparator') &&
      filter.mastery.includeUnassessed);

  const toggleMasteryLevel = (level: MasteryLevel) => {
    onChangeFilter((prev) => {
      const baseLevels: MasteryLevel[] =
        prev.mastery.mode === 'levels'
          ? [...(prev.mastery.selectedLevels ?? [])]
          : prev.mastery.mode === 'comparator'
            ? comparatorToLevels(prev.mastery.comparator, prev.mastery.level)
            : [];

      const exists = baseLevels.includes(level);
      const nextLevels = (
        exists ? baseLevels.filter((n) => n !== level) : [...baseLevels, level]
      ).sort((a, b) => a - b);

      const keepUnassessed =
        prev.mastery.mode === 'unassessed_only'
          ? true
          : prev.mastery.mode === 'levels' || prev.mastery.mode === 'comparator'
            ? prev.mastery.includeUnassessed
            : false;

      if (nextLevels.length === 0 && !keepUnassessed) {
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: 'any',
            selectedLevels: [],
            includeUnassessed: false,
          },
        };
      }
      if (nextLevels.length === 0 && keepUnassessed) {
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: 'unassessed_only',
            selectedLevels: [],
            includeUnassessed: true,
          },
        };
      }
      return {
        ...prev,
        mastery: {
          ...prev.mastery,
          mode: 'levels',
          selectedLevels: nextLevels,
          includeUnassessed: keepUnassessed,
        },
      };
    });
  };

  const applyQuickLevels = (targetLevels: readonly MasteryLevel[]) => {
    onChangeFilter((prev) => {
      const activeExact =
        prev.mastery.mode === 'levels' &&
        !prev.mastery.includeUnassessed &&
        sameLevels(prev.mastery.selectedLevels ?? [], targetLevels);
      if (activeExact) {
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: 'any',
            selectedLevels: [],
            includeUnassessed: false,
          },
        };
      }
      return {
        ...prev,
        mastery: {
          ...prev.mastery,
          mode: 'levels',
          selectedLevels: [...targetLevels],
          includeUnassessed: false,
        },
      };
    });
  };

  const toggleUnassessed = () => {
    onChangeFilter((prev) => {
      if (prev.mastery.mode === 'unassessed_only') {
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: 'any',
            selectedLevels: [],
            includeUnassessed: false,
          },
        };
      }
      if (prev.mastery.mode === 'levels') {
        const nextInc = !prev.mastery.includeUnassessed;
        const levels = prev.mastery.selectedLevels ?? [];
        if (levels.length === 0 && !nextInc) {
          return {
            ...prev,
            mastery: {
              ...prev.mastery,
              mode: 'any',
              selectedLevels: [],
              includeUnassessed: false,
            },
          };
        }
        return {
          ...prev,
          mastery: {
            ...prev.mastery,
            mode: levels.length === 0 ? 'unassessed_only' : 'levels',
            includeUnassessed: nextInc,
          },
        };
      }
      if (prev.mastery.mode === 'comparator') {
        return {
          ...prev,
          mastery: { ...prev.mastery, includeUnassessed: !prev.mastery.includeUnassessed },
        };
      }
      return {
        ...prev,
        mastery: {
          ...prev.mastery,
          mode: 'unassessed_only',
          selectedLevels: [],
          includeUnassessed: true,
        },
      };
    });
  };

  const toggleImportanceTier = (tier: ImportanceTier) => {
    onChangeFilter((prev) => {
      const curr = prev.importanceTiers ?? [];
      const next = curr.includes(tier)
        ? curr.filter((t) => t !== tier)
        : [...curr, tier];
      return {
        ...prev,
        importanceTiers: IMPORTANCE_TIERS.filter((t) => next.includes(t)),
      };
    });
  };

  const applyQuickImportanceTiers = (targetTiers: readonly ImportanceTier[]) => {
    onChangeFilter((prev) => {
      const curr = prev.importanceTiers ?? [];
      return {
        ...prev,
        importanceTiers: sameTiers(curr, targetTiers) ? [] : [...targetTiers],
      };
    });
  };

  const toggleModule = (modId: string) => {
    onChangeModuleIds((prev) =>
      prev.includes(modId) ? prev.filter((id) => id !== modId) : [...prev, modId],
    );
  };

  const toggleCollection = (colId: string) => {
    onChangeFilter((prev) => ({
      ...prev,
      collectionIds: prev.collectionIds.includes(colId)
        ? prev.collectionIds.filter((id) => id !== colId)
        : [...prev.collectionIds, colId],
    }));
  };

  const toggleSignal = (sig: StudySignalFilter) => {
    onChangeFilter((prev) => ({
      ...prev,
      signals: prev.signals.includes(sig)
        ? prev.signals.filter((s) => s !== sig)
        : [...prev.signals, sig],
    }));
  };

  const isWeakQuickActive =
    filter.mastery.mode === 'levels' &&
    !filter.mastery.includeUnassessed &&
    sameLevels(filter.mastery.selectedLevels ?? [], WEAK_LEVELS);
  const isProficientQuickActive =
    filter.mastery.mode === 'levels' &&
    !filter.mastery.includeUnassessed &&
    sameLevels(filter.mastery.selectedLevels ?? [], PROFICIENT_LEVELS);
  const isHideLowImportanceActive = sameTiers(
    filter.importanceTiers ?? [],
    HIDE_LOW_IMPORTANCE_TIERS,
  );
  const isCoreFocusImportanceActive = sameTiers(
    filter.importanceTiers ?? [],
    CORE_FOCUS_IMPORTANCE_TIERS,
  );

  return (
    <div className="rounded-xl border border-border bg-surface-subtle/35 p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
          <input
            type="checkbox"
            data-testid="export-granular-filter-toggle"
            checked={enabled}
            onChange={(e) => onToggleEnabled(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-border accent-primary"
          />
          <Filter className="h-3.5 w-3.5 text-foreground/80" strokeWidth={1.75} />
          <span>{isEn ? 'Scope export with granular filter rules' : '按精细组合规则限定导出粒度'}</span>
        </label>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant="outline"
            type="button"
            data-testid="export-import-active-filter-btn"
            onClick={onImportActivePageFilter}
          >
            {isEn ? 'Use active page filters' : '沿用当前页面筛选条件'}
          </Button>
          {enabled && hasActiveRule && (
            <Button
              size="xs"
              variant="ghost"
              type="button"
              onClick={onReset}
              className="text-muted-foreground hover:text-sem-core"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              {isEn ? 'Clear rules' : '清空规则'}
            </Button>
          )}
        </div>
      </div>

      {enabled && (
        <div className="space-y-2.5 border-t border-border/70 pt-2.5 text-xs">
          {/* Live Match Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5">
            <span
              data-testid="export-granular-matched-count"
              className="font-mono text-[11.5px] font-semibold text-foreground tabular-nums"
            >
              {isEn
                ? `Matches ${matchedCount} / ${totalCount} concepts`
                : `当前规则命中 ${matchedCount} / ${totalCount} 个知识点`}
            </span>
            {filterDescription ? (
              <span className="text-[11px] text-muted-foreground truncate max-w-[340px]">
                {filterDescription}
              </span>
            ) : (
              <span className="text-[11px] text-muted-foreground">
                {isEn
                  ? 'No specific facets selected (covers all concepts in current course)'
                  : '未勾选具体条件（默认涵盖当前课程全部知识点）'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {/* 1. Flag Colors */}
            <fieldset className="rounded-lg border border-border/70 bg-surface/85 px-2.5 py-2 min-w-0 sm:col-span-2">
              <legend className="sr-only">{isEn ? 'Flag Colors' : '旗帜色标'}</legend>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {isEn ? 'Flag Colors' : '旗帜色标'}
                </span>
                <button
                  type="button"
                  data-testid="export-granular-flag-legend-btn"
                  onClick={() => openColorLegendEditor('flag')}
                  title={t('selection.colorLegendBtn')}
                  aria-label={t('selection.colorLegendBtn')}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-surface-subtle hover:text-primary transition-colors cursor-pointer"
                >
                  <Palette className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                  <span>{t('selection.colorLegendBtn')}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <FilterCheckbox
                  size="xs"
                  checked={filter.flagMode === 'any_flagged'}
                  onChange={() => toggleFlagSpecial('any_flagged')}
                  icon={<Flag className="h-3 w-3 shrink-0 text-sem-warn" strokeWidth={1.75} />}
                  label={isEn ? 'All Flagged' : '全部已标旗'}
                />
                <FilterCheckbox
                  size="xs"
                  checked={filter.flagMode === 'unflagged'}
                  onChange={() => toggleFlagSpecial('unflagged')}
                  label={isEn ? 'Unflagged' : '未标旗'}
                />
                <span aria-hidden="true" className="mx-0.5 hidden sm:inline-block h-3.5 w-px bg-border" />
                {STUDY_COLORS.map((color) => {
                  const meta = FLAG_META[color];
                  const active =
                    filter.flagMode === 'colors' && filter.flagColors.includes(color);
                  const flagLabel = formatStudyColorTooltip(
                    'flag',
                    color,
                    colorLegends,
                    locale,
                  );
                  return (
                    <FilterCheckbox
                      key={color}
                      size="xs"
                      data-testid={`export-granular-flag-${color}`}
                      checked={active}
                      onChange={() => toggleFlagColor(color)}
                      title={flagLabel}
                      icon={
                        <Flag
                          className={cn('h-3 w-3 shrink-0', meta.textClass)}
                          strokeWidth={1.75}
                        />
                      }
                      label={flagLabel}
                    />
                  );
                })}
              </div>
            </fieldset>

            {/* 2. Mastery */}
            <fieldset className="rounded-lg border border-border/70 bg-surface/85 px-2.5 py-2 min-w-0 sm:col-span-2">
              <legend className="sr-only">{isEn ? 'Mastery' : '熟练度'}</legend>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-muted-foreground">
                    {isEn ? 'Mastery' : '熟练度'}
                  </span>
                  {filter.mastery.mode === 'comparator' && (
                    <span className="rounded border border-border bg-surface-subtle px-1.5 py-0.2 font-mono text-[10px] text-muted-foreground">
                      {isEn
                        ? `Preset: ${COMPARATOR_SYMBOL[filter.mastery.comparator]}L${filter.mastery.level}`
                        : `预设：${COMPARATOR_SYMBOL[filter.mastery.comparator]}${filter.mastery.level}分`}
                    </span>
                  )}
                </div>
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
                    {isEn ? 'Weak 1–3' : '薄弱 1–3'}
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
                    {isEn ? 'Proficient 4–5' : '熟练 4–5'}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {MASTERY_LEVELS.map((lv) => (
                  <FilterCheckbox
                    key={lv.level}
                    size="xs"
                    data-testid={`export-granular-level-${lv.level}`}
                    checked={currentSelectedLevels.includes(lv.level)}
                    onChange={() => toggleMasteryLevel(lv.level)}
                    icon={
                      <span
                        aria-hidden="true"
                        className={cn('h-1.5 w-1.5 rounded-full', lv.dotClass)}
                      />
                    }
                    label={
                      isEn ? `L${lv.level} ${EN_MASTERY_LABELS[lv.level]}` : `${lv.level}分 ${lv.label}`
                    }
                  />
                ))}
                <FilterCheckbox
                  size="xs"
                  data-testid="export-granular-unassessed"
                  checked={isUnassessedChecked}
                  onChange={toggleUnassessed}
                  label={isEn ? 'Unassessed' : '未评估'}
                />
              </div>
            </fieldset>

            {/* 3. Quantified Importance (S–D) */}
            <fieldset className="rounded-lg border border-border/70 bg-surface/85 px-2.5 py-2 min-w-0">
              <legend className="sr-only">
                {isEn ? 'Importance (S–D)' : '量化重要度 (S–D)'}
              </legend>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  {isEn ? 'Importance (S–D)' : '量化重要度 (S–D)'}
                </span>
                <div className="flex items-center gap-1.5 text-[10.5px]">
                  <button
                    type="button"
                    data-testid="export-hide-low-importance"
                    onClick={() => applyQuickImportanceTiers(HIDE_LOW_IMPORTANCE_TIERS)}
                    className={cn(
                      'cursor-pointer transition-colors hover:text-foreground',
                      isHideLowImportanceActive
                        ? 'font-semibold text-primary underline underline-offset-2'
                        : 'text-muted-foreground',
                    )}
                  >
                    {isEn ? 'Hide Low (S–B)' : '隐藏低重要度'}
                  </button>
                  <span aria-hidden="true" className="text-border-strong">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => applyQuickImportanceTiers(CORE_FOCUS_IMPORTANCE_TIERS)}
                    className={cn(
                      'cursor-pointer transition-colors hover:text-foreground',
                      isCoreFocusImportanceActive
                        ? 'font-semibold text-sem-core underline underline-offset-2'
                        : 'text-muted-foreground',
                    )}
                  >
                    {isEn ? 'Core (S–A)' : '仅 S/A'}
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {IMPORTANCE_TIERS.map((tier) => {
                  const meta = IMPORTANCE_TIER_META[tier];
                  return (
                    <FilterCheckbox
                      key={tier}
                      size="xs"
                      data-testid={`export-granular-importance-${tier}`}
                      checked={(filter.importanceTiers ?? []).includes(tier)}
                      onChange={() => toggleImportanceTier(tier)}
                      title={`${isEn ? meta.labelEn : meta.labelZh} (${meta.rangeLabel})`}
                      icon={
                        <span
                          aria-hidden="true"
                          className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)}
                        />
                      }
                      label={isEn ? meta.shortEn : meta.shortZh}
                    />
                  );
                })}
              </div>
            </fieldset>

            {/* 4. Study Signals */}
            <fieldset className="rounded-lg border border-border/70 bg-surface/85 px-2.5 py-2 min-w-0">
              <legend className="sr-only">{isEn ? 'Study Signals' : '学习信号'}</legend>
              <div className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                {isEn ? 'Study Signals' : '学习信号'}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {SIGNAL_OPTIONS.map((sig) => (
                  <FilterCheckbox
                    key={sig.key}
                    size="xs"
                    checked={filter.signals.includes(sig.key)}
                    onChange={() => toggleSignal(sig.key)}
                    label={pickText(sig.label)}
                  />
                ))}
              </div>
            </fieldset>

            {/* 5. Modules */}
            {modules.length > 0 && (
              <fieldset className="rounded-lg border border-border/70 bg-surface/85 px-2.5 py-2 min-w-0 sm:col-span-2">
                <legend className="sr-only">{isEn ? 'Modules' : '指定章节'}</legend>
                <div className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                  {isEn ? 'Modules' : '指定章节'}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {modules.map((mod) => (
                    <FilterCheckbox
                      key={mod.meta.id}
                      size="xs"
                      checked={moduleIds.includes(mod.meta.id)}
                      onChange={() => toggleModule(mod.meta.id)}
                      label={`${mod.meta.week ? `W${mod.meta.week} ` : ''}${pickText(mod.meta.title)}`}
                    />
                  ))}
                </div>
              </fieldset>
            )}

            {/* 6. Collections */}
            {collections.length > 0 && (
              <fieldset className="rounded-lg border border-border/70 bg-surface/85 px-2.5 py-2 min-w-0 sm:col-span-2">
                <legend className="sr-only">{isEn ? 'Collections' : '收藏夹'}</legend>
                <div className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
                  {isEn ? 'Collections' : '收藏夹'}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {collections.map((col) => (
                    <FilterCheckbox
                      key={col.id}
                      size="xs"
                      checked={filter.collectionIds.includes(col.id)}
                      onChange={() => toggleCollection(col.id)}
                      label={col.name}
                      count={col.conceptIds.length}
                    />
                  ))}
                </div>
              </fieldset>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
