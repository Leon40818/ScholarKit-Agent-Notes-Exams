import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Download,
  FileText,
  Flag,
  FolderSync,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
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
  bindAndSaveProgressFile,
  exportModularProgressJson,
  getBoundFileName,
  importProgressFromFile,
  supportsFileSystemAccess,
} from '@/engine/sync';
import { useStudy, type ExportCenterTab } from '@/engine/study-context';
import { FLAG_COLORS, FLAG_META, type FlagColor } from '@/lib/flags';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

interface JsonSliceDescriptor {
  key: ProgressSectionKey;
  label: string;
  desc: string;
}

const JSON_SLICE_ITEMS: readonly JsonSliceDescriptor[] = [
  {
    key: 'mastery_notes',
    label: '熟练度与个人批注',
    desc: '1–5 分掌握度评分、卡片个人批注与章节阅读进度',
  },
  {
    key: 'flags_collections',
    label: '标旗与多分组收藏夹',
    desc: '5 色标旗记录以及自定义多分组收藏夹',
  },
  {
    key: 'wrong_exams',
    label: '错题集与答卷',
    desc: '错题攻克记录、历史模考成绩与未完草稿',
  },
  {
    key: 'fsrs',
    label: 'FSRS 间隔复习卡',
    desc: 'ts-fsrs 记忆曲线调度状态与复习计数',
  },
  {
    key: 'ai_memories_presets',
    label: '个人记忆库与自定义预设',
    desc: 'AI 个人学习记忆条目与筛选预设（不含 API Key）',
  },
  {
    key: 'ai_threads',
    label: 'AI 历史对话归档',
    desc: 'Tier-2 本地对话线程，默认不勾选以保持备份轻巧',
  },
] as const;

const AI_TEMPLATES: Array<{
  id: AiPackTemplateId;
  title: string;
  subtitle: string;
}> = [
  {
    id: 'drill_from_errors',
    title: '🎯 基于错题变式补题',
    subtitle: '附带定向命题指令，先出题再统一解析，直接贴给 ChatGPT / DeepSeek / Claude / Gemini',
  },
  {
    id: 'weakness_diagnosis',
    title: '🧠 薄弱点诊断与急救',
    subtitle: '综合熟练度、标旗、错题与批注，要求外部 AI 输出最小闭环补强路线',
  },
  {
    id: 'raw_context',
    title: '📦 纯净资料包',
    subtitle: '不附加固定任务指令，仅输出干净的 Markdown 讲义与学习状态，方便自由提问',
  },
];

const DRILL_COUNT_OPTIONS = [3, 5, 8, 10] as const;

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

export function ExportCenterDialog() {
  const {
    activeCourse,
    conceptProgress,
    collections,
    wrongItems,
    examAttempts,
    flaggedConceptIds,
    collectedConceptIds,
    exportCenterOpen,
    exportCenterInitialTab,
    closeExportCenter,
    openAiTutor,
    reloadStorage,
    showToast,
  } = useStudy();

  const [activeTab, setActiveTab] = useState<ExportCenterTab>(exportCenterInitialTab);

  // Tab 1: Modular JSON Backup State
  const [selectedSections, setSelectedSections] = useState<ProgressSectionKey[]>([
    ...TIER1_PROGRESS_SECTIONS,
  ]);
  const [stripReasoning, setStripReasoning] = useState(true);
  const [currentCourseOnly, setCurrentCourseOnly] = useState(false);
  const [boundFileName, setBoundFileName] = useState<string | null>(() => getBoundFileName());
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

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

  useEffect(() => {
    if (!exportCenterOpen) return;
    setActiveTab(exportCenterInitialTab);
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
  }, [exportCenterOpen, exportCenterInitialTab, activeCourse.meta.id]);

  // Reset course-scoped collection selection when switching course
  useEffect(() => {
    setSelectedCollectionIds([]);
  }, [activeCourse.meta.id]);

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
    setBusyAction('download-json');
    try {
      const res = await exportModularProgressJson({
        sections: selectedSections,
        stripReasoning,
        courseId: currentCourseOnly ? activeCourse.meta.id : undefined,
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
      showToast('已复制 Markdown 学习包，可直接粘贴到 ChatGPT / DeepSeek / Claude / Gemini');
      window.setTimeout(() => setCopiedJustNow(false), 2200);
    } else {
      showToast('剪贴板写入失败，请改用「下载 .md 文件」');
    }
  };

  const handleDownloadAiMarkdown = () => {
    const md = buildAiStudyPackMarkdown(aiPackOptions);
    const dateTag = new Date().toISOString().slice(0, 10);
    const fileName = `scholarkit-ai-pack-${activeCourse.meta.id}-${templateId}-${dateTag}.md`;
    downloadMarkdownFile(fileName, md);
    showToast(`已下载 ${fileName}`);
  };

  const handleSendToInAppAi = () => {
    const scopedWrongIds = includeWrongItems
      ? wrongItems
          .filter((w) => wrongItemsScope === 'all' || !w.resolved)
          .map((w) => w.id)
      : [];

    const conceptSet = new Set<string>();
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
        ? '错题变式补题'
        : templateId === 'weakness_diagnosis'
          ? '薄弱点诊断与急救'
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

  return (
    <Dialog open={exportCenterOpen} onOpenChange={(open) => !open && closeExportCenter()}>
      <DialogContent
        data-testid="export-center-dialog"
        className="w-[min(95vw,44rem)] max-h-[88dvh] flex flex-col overflow-hidden p-0 gap-0"
      >
        {/* Header + Tab Switcher */}
        <div className="border-b border-border bg-surface-subtle/50 px-5 pt-4 pb-3 pr-12">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Database className="h-4 w-4 text-primary" />
            备份与 AI 导出中心
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs">
            模块化备份恢复本地学习进度，或一键导出结构化 Markdown 学习包发给外部大模型与站内 AI 助教。
          </DialogDescription>

          <div
            role="tablist"
            aria-label="导出与备份模式"
            className="mt-3 inline-flex rounded-lg border border-border bg-background p-0.5 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'json'}
              data-testid="export-tab-json"
              onClick={() => setActiveTab('json')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors cursor-pointer',
                activeTab === 'json'
                  ? 'bg-primary text-primary-foreground font-medium shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Database className="h-3.5 w-3.5" />
              程序备份 (JSON)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'ai_pack'}
              data-testid="export-tab-ai-pack"
              onClick={() => setActiveTab('ai_pack')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 transition-colors cursor-pointer',
                activeTab === 'ai_pack'
                  ? 'bg-primary text-primary-foreground font-medium shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <FileText className="h-3.5 w-3.5" />
              导出给 AI 大模型 (Markdown)
            </button>
          </div>
        </div>

        {/* Scrollable Tab Body */}
        <div className="flex-1 overflow-y-auto sk-scroll-pane px-5 py-4 space-y-4">
          {activeTab === 'json' ? (
            <div role="tabpanel" aria-label="程序备份 (JSON)" className="space-y-4">
              {/* Privacy & Partial Merge Guarantee Banner */}
              <div className="flex items-start gap-2.5 rounded-xl border border-sem-ok/30 bg-sem-ok-soft/45 px-3.5 py-2.5 text-xs text-foreground">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sem-ok" />
                <div className="space-y-0.5 leading-relaxed">
                  <div className="font-semibold text-foreground">
                    零 API 密钥导出 · 局部切片安全导入
                  </div>
                  <p className="text-[11.5px] text-muted-foreground">
                    所有 JSON 快照均完全隔离浏览器中的 AI API Key。导入仅含部分切片的备份文件时，本地未被包含的其他数据模块将自动保留，不会被覆盖清空。
                  </p>
                </div>
              </div>

              {/* Slice Checkboxes */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    选择要导出的程序数据切片（已选 {selectedSections.length}/6）
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <label className="inline-flex items-center gap-1.5 text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={currentCourseOnly}
                        onChange={(e) => setCurrentCourseOnly(e.target.checked)}
                        className="rounded border-border accent-primary"
                      />
                      仅当前课程 ({activeCourse.meta.title.zh})
                    </label>
                    <button
                      type="button"
                      onClick={() => setSelectedSections([...TIER1_PROGRESS_SECTIONS])}
                      className="text-primary hover:underline cursor-pointer"
                    >
                      仅选核心 5 项
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {JSON_SLICE_ITEMS.map((item) => {
                    const checked = selectedSections.includes(item.key);
                    const isThreads = item.key === 'ai_threads';
                    return (
                      <div
                        key={item.key}
                        className={cn(
                          'rounded-xl border p-3 transition-colors',
                          checked
                            ? 'border-primary/40 bg-primary-soft/20'
                            : 'border-border bg-surface-subtle/40',
                          isThreads && 'sm:col-span-2',
                        )}
                      >
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            data-testid={`json-slice-${item.key}`}
                            checked={checked}
                            onChange={() => toggleSection(item.key)}
                            className="mt-0.5 h-3.5 w-3.5 rounded border-border accent-primary"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                              {item.label}
                              {isThreads && (
                                <Badge variant="neutral" className="text-[10px]">
                                  可选归档 · 默认不勾选
                                </Badge>
                              )}
                            </span>
                            <span className="mt-0.5 block text-[11px] text-muted-foreground">
                              {item.desc}
                            </span>
                          </span>
                        </label>

                        {isThreads && checked && (
                          <label className="mt-2.5 ml-6 flex items-center gap-2 rounded-lg border border-border/80 bg-surface px-2.5 py-1.5 text-[11.5px] text-foreground cursor-pointer">
                            <input
                              type="checkbox"
                              data-testid="json-slice-strip-reasoning"
                              checked={stripReasoning}
                              onChange={(e) => setStripReasoning(e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-border accent-primary"
                            />
                            <span>跳过思考链以减小体积（仅保留问答正文）</span>
                          </label>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Actions */}
              <div className="space-y-2.5 rounded-xl border border-border bg-surface-subtle/40 p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    data-testid="export-json-download-btn"
                    disabled={selectedSections.length === 0 || Boolean(busyAction)}
                    onClick={() => void handleDownloadJsonSlice()}
                  >
                    <Download className="h-3.5 w-3.5" />
                    下载所选切片 JSON
                  </Button>
                  <Button
                    size="sm"
                    variant="soft"
                    data-testid="export-json-bind-btn"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleBindSyncFile()}
                    title={
                      supportsFileSystemAccess()
                        ? '绑定本机 JSON 文件，后续学习变动将自动静默同步核心进度与记忆'
                        : '当前浏览器不支持文件句柄绑定，将改为直接下载核心进度 JSON'
                    }
                  >
                    <FolderSync className="h-3.5 w-3.5" />
                    绑定本地自动同步文件（仅核心进度与记忆）
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="export-json-import-btn"
                    disabled={Boolean(busyAction)}
                    onClick={() => importInputRef.current?.click()}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    从 JSON 导入恢复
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
                    当前已绑定本地自动同步文件：<span className="font-mono font-medium">{boundFileName}</span>
                  </p>
                )}
              </div>
            </div>
          ) : (
            <div role="tabpanel" aria-label="导出给 AI 大模型 (Markdown)" className="space-y-4">
              {/* Top Prompt Instruction Template Picker */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-foreground">
                  1. 选择顶部给外部 AI 的任务提示词模板
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {AI_TEMPLATES.map((tpl) => {
                    const active = templateId === tpl.id;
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
                        <div className="text-xs font-semibold text-foreground">{tpl.title}</div>
                        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                          {tpl.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {templateId === 'drill_from_errors' && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/25 bg-primary-soft/20 px-3 py-2 text-xs">
                    <span className="font-medium text-primary">变式补题数量：</span>
                    {DRILL_COUNT_OPTIONS.map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setDrillQuestionCount(cnt)}
                        className={cn(
                          'rounded-md border px-2.5 py-0.5 font-mono text-xs transition-colors cursor-pointer tabular-nums',
                          drillQuestionCount === cnt
                            ? 'border-primary bg-primary text-primary-foreground font-semibold'
                            : 'border-border bg-surface text-foreground hover:border-primary/40',
                        )}
                      >
                        {cnt} 题
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Content Selection Checkboxes */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-foreground">
                  2. 勾选要打包的课程学习数据（已自动脱敏 API 密钥）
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
                      <span>错题集详单</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        （未攻克 {unresolvedWrongCount} / 全部 {wrongItems.length}）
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
                          仅未攻克
                        </label>
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="radio"
                            name="wrongItemsScope"
                            checked={wrongItemsScope === 'all'}
                            onChange={() => setWrongItemsScope('all')}
                            className="accent-primary"
                          />
                          全部错题
                        </label>
                      </div>
                    )}
                  </div>
                  <p className="pl-5 text-[11px] text-muted-foreground">
                    自动还原真实题干、选项、你最近的作答误区、核心解析与关联知识点讲义。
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
                      <span>标旗知识点</span>
                      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        （共 {flaggedConceptIds.length} 项）
                      </span>
                    </label>
                    {includeFlagged && (
                      <div className="flex flex-wrap items-center gap-1">
                        {FLAG_COLORS.map((color) => {
                          const meta = FLAG_META[color];
                          const active = selectedFlagColors.includes(color);
                          return (
                            <button
                              key={color}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setSelectedFlagColors((prev) =>
                                  prev.includes(color)
                                    ? prev.filter((c) => c !== color)
                                    : [...prev, color],
                                )
                              }
                              className={cn(
                                'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] transition-colors cursor-pointer',
                                active
                                  ? meta.activePillClass
                                  : 'border-border bg-surface text-foreground/80 hover:bg-surface-subtle',
                              )}
                            >
                              <Flag
                                className={cn(
                                  'h-2.5 w-2.5 fill-current',
                                  active ? 'text-current' : meta.textClass,
                                )}
                              />
                              {meta.shortLabel}
                            </button>
                          );
                        })}
                        {selectedFlagColors.length === 0 && (
                          <span className="text-[10.5px] text-muted-foreground">默认全色</span>
                        )}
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
                      <span>收藏夹知识点 ({collectedConceptIds.length})</span>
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
                      <span>薄弱知识点</span>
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
                            ≤{lv}分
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
                    <span>个人批注</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeMemories}
                      onChange={(e) => setIncludeMemories(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-border accent-primary"
                    />
                    <span>
                      个人记忆库 ({courseMemories.filter((m) => m.enabled).length})
                    </span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeAiThreads}
                      onChange={(e) => setIncludeAiThreads(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-border accent-primary"
                    />
                    <span>AI 问答精华 ({courseThreads.length})</span>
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
                    <span className="font-semibold text-primary">实时导出体积估算</span>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-foreground tabular-nums">
                      <span>错题 {aiPackStats.wrongItemCount}</span>
                      <span>·</span>
                      <span>知识点 {aiPackStats.conceptCount}</span>
                      <span>·</span>
                      <span>记忆 {aiPackStats.memoryCount}</span>
                      <span>·</span>
                      <span>{aiPackStats.charCount.toLocaleString()} 字</span>
                      <span>·</span>
                      <Badge variant="primary" className="font-mono">
                        ~{aiPackStats.estimatedTokens.toLocaleString()} tokens
                      </Badge>
                    </div>
                  </div>

                  <details className="text-xs">
                    <summary className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground">
                      预览生成的 Markdown 内容前 2000 字
                    </summary>
                    <pre className="mt-2 max-h-44 overflow-auto rounded-lg border border-border bg-surface p-2.5 font-mono text-[11px] leading-relaxed text-foreground/90 whitespace-pre-wrap sk-scroll-pane">
                      {aiPackPreviewMarkdown.slice(0, 2000)}
                      {aiPackPreviewMarkdown.length > 2000 ? '\n…（已截断预览，导出时包含完整内容）' : ''}
                    </pre>
                  </details>
                </div>
              )}

              {/* 3 AI Pack Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  data-testid="ai-pack-copy-btn"
                  onClick={() => void handleCopyAiMarkdown()}
                >
                  {copiedJustNow ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      已复制 Markdown
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      一键复制 Markdown
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="ai-pack-download-btn"
                  onClick={handleDownloadAiMarkdown}
                >
                  <Download className="h-3.5 w-3.5" />
                  下载 .md 文件
                </Button>
                <Button
                  size="sm"
                  variant="soft"
                  data-testid="ai-pack-send-in-app-btn"
                  onClick={handleSendToInAppAi}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  直接发给站内 AI 助教
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
