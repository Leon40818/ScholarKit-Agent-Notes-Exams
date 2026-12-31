import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Calendar,
  Check,
  Code2,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useColorLegends } from '@/engine/study-context';
import { formatStudyColorTooltip } from '@/lib/annotation-colors';
import { FLAG_COLORS, FLAG_META, type FlagColor } from '@/lib/flags';
import {
  buildExamDateTimePreset,
  formatRemainingExamTime,
  isLegacyDateOnlyExam,
  toLocalDateTimeInputValue,
} from '@/lib/exam-sprint';
import type { FsrsDeckSettings } from '@/lib/fsrs-session';
import {
  DEFAULT_SRS_AUTOMATION_RULES,
  MAX_CUSTOM_AUTOMATION_RULES,
  type SrsAutomationRule,
  type SrsRuleTriggerKind,
} from '@/lib/srs-automation-rules';
import {
  FORMULA_FUNCTIONS_META,
  FORMULA_VARS_META,
  validateCustomFormulaSandbox,
  type SchedulingMode,
} from '@/lib/srs-formula';
import { Button } from '@/components/ui/button';
import { LinearSwitch } from '@/components/ui/filter-checkbox';
import { cn } from '@/lib/utils';

export type SettingsDialogTab = 'schedule' | 'automation' | 'formula';

export interface DeckSettingsDialogProps {
  open: boolean;
  onClose: () => void;
  initialTab?: SettingsDialogTab;
  rhythmPresetsNode?: React.ReactNode;
  isEn: boolean;
  showExamControls: boolean;
  deckSettings: FsrsDeckSettings;
  onSaveDeckSettings: (next: FsrsDeckSettings) => void | Promise<unknown>;
  examDateTime: string;
  onSaveExamDateTime: (next: string) => void | Promise<unknown>;
  automationRules: SrsAutomationRule[];
  onSaveAutomationRules: (next: SrsAutomationRule[]) => void | Promise<unknown>;
  suspendedCount: number;
  onResumeAllSuspended?: () => void;
}

const TRIGGER_LABELS: Record<SrsRuleTriggerKind, { zh: string; en: string }> = {
  consecutive_easy: { zh: '连续「简单」达 N 次', en: 'Consecutive Easy >= N' },
  consecutive_again: { zh: '连续「重来」达 N 次', en: 'Consecutive Again >= N' },
  consecutive_hard: { zh: '连续「困难」达 N 次', en: 'Consecutive Hard >= N' },
  lapses_gte: { zh: '累计遗忘次数 (lapses) ≥ N', en: 'Total lapses >= N' },
  consecutive_pass: { zh: '连续「良好及以上」达 N 次', en: 'Consecutive Good/Easy >= N' },
};

export function DeckSettingsDialog({
  open,
  onClose,
  initialTab = 'schedule',
  rhythmPresetsNode,
  isEn,
  showExamControls,
  deckSettings,
  onSaveDeckSettings,
  examDateTime,
  onSaveExamDateTime,
  automationRules,
  onSaveAutomationRules,
  suspendedCount,
  onResumeAllSuspended,
}: DeckSettingsDialogProps) {
  const { colorLegends } = useColorLegends();
  const locale = isEn ? 'en' : 'zh-CN';
  const [tab, setTab] = useState<SettingsDialogTab>(initialTab);
  const [formulaDraft, setFormulaDraft] = useState(deckSettings.customFormula ?? '');
  const [formulaEnabledDraft, setFormulaEnabledDraft] = useState(
    Boolean(deckSettings.customFormulaEnabled),
  );
  const [newRuleOpen, setNewRuleOpen] = useState(false);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleTrigger, setNewRuleTrigger] = useState<SrsRuleTriggerKind>('consecutive_again');
  const [newRuleThreshold, setNewRuleThreshold] = useState(3);
  const [newRuleFlagColor, setNewRuleFlagColor] = useState<FlagColor>('purple');
  const [newRuleStar, setNewRuleStar] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
    setFormulaDraft(deckSettings.customFormula ?? '');
    setFormulaEnabledDraft(Boolean(deckSettings.customFormulaEnabled));
  }, [deckSettings.customFormula, deckSettings.customFormulaEnabled, open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const formulaValidation = useMemo(() => {
    if (!formulaDraft.trim()) return { ok: true as const };
    return validateCustomFormulaSandbox(formulaDraft.trim());
  }, [formulaDraft]);

  const customRuleCount = useMemo(
    () => automationRules.filter((r) => !r.builtIn).length,
    [automationRules],
  );

  if (!open || typeof document === 'undefined') return null;

  const currentMode: SchedulingMode = deckSettings.schedulingMode ?? 'fsrs';
  const examInputValue = toLocalDateTimeInputValue(examDateTime);
  const isLegacyDate = isLegacyDateOnlyExam(examDateTime);
  const remainingLabel = examDateTime
    ? formatRemainingExamTime(examDateTime, Date.now(), isEn)
    : '';

  const updateDeck = (patch: Partial<FsrsDeckSettings>) => {
    void onSaveDeckSettings({ ...deckSettings, ...patch });
  };

  const handleSaveFormula = () => {
    const trimmed = formulaDraft.trim();
    if (!trimmed) {
      updateDeck({ customFormula: '', customFormulaEnabled: false });
      setFormulaEnabledDraft(false);
      return;
    }
    const check = validateCustomFormulaSandbox(trimmed);
    if (!check.ok) return;
    updateDeck({ customFormula: trimmed, customFormulaEnabled: formulaEnabledDraft });
  };

  const handleToggleRule = (ruleId: string, enabled: boolean) => {
    void onSaveAutomationRules(
      automationRules.map((r) => (r.id === ruleId ? { ...r, enabled } : r)),
    );
  };

  const handleUpdateRuleThreshold = (ruleId: string, threshold: number) => {
    const clamped = Math.max(1, Math.min(20, Math.round(threshold || 1)));
    void onSaveAutomationRules(
      automationRules.map((r) => (r.id === ruleId ? { ...r, threshold: clamped } : r)),
    );
  };

  const handleUpdateRuleFlag = (ruleId: string, flagColor: FlagColor) => {
    void onSaveAutomationRules(
      automationRules.map((r) =>
        r.id === ruleId ? { ...r, actions: { ...r.actions, setFlagColor: flagColor } } : r,
      ),
    );
  };

  const handleToggleRuleDistinctDays = (ruleId: string, requireDistinctDays: boolean) => {
    void onSaveAutomationRules(
      automationRules.map((r) =>
        r.id === ruleId ? { ...r, requireDistinctDays } : r,
      ),
    );
  };

  const handleToggleRuleLowerMastery = (ruleId: string, lowerConceptMasteryByOne: boolean) => {
    void onSaveAutomationRules(
      automationRules.map((r) =>
        r.id === ruleId
          ? { ...r, actions: { ...r.actions, lowerConceptMasteryByOne } }
          : r,
      ),
    );
  };

  const handleDeleteCustomRule = (ruleId: string) => {
    void onSaveAutomationRules(automationRules.filter((r) => r.id !== ruleId));
  };

  const handleAddCustomRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (customRuleCount >= MAX_CUSTOM_AUTOMATION_RULES) return;
    const label = newRuleName.trim() || (isEn ? 'Custom rule' : '自定义自动标注');
    const created: SrsAutomationRule = {
      id: `custom-rule-${Date.now().toString(36)}`,
      builtIn: false,
      nameZh: label,
      nameEn: label,
      descZh: TRIGGER_LABELS[newRuleTrigger].zh.replace('N', String(newRuleThreshold)),
      descEn: TRIGGER_LABELS[newRuleTrigger].en.replace('N', String(newRuleThreshold)),
      enabled: true,
      priorityGroup:
        newRuleTrigger === 'consecutive_again' || newRuleTrigger === 'consecutive_hard'
          ? 'alert'
          : newRuleTrigger === 'consecutive_easy'
            ? 'mastery'
            : 'cleanup',
      trigger: newRuleTrigger,
      threshold: Math.max(1, Math.min(20, newRuleThreshold)),
      actions: {
        setFlagColor: newRuleFlagColor,
        ...(newRuleStar ? { setStarred: true } : {}),
      },
    };
    void onSaveAutomationRules([...automationRules, created]);
    setNewRuleName('');
    setNewRuleOpen(false);
  };

  return createPortal(
    <div
      data-testid="deck-settings-dialog-backdrop"
      data-sk-popover="true"
      data-sk-modal-keys="true"
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-black/45 p-3 sm:p-4 backdrop-blur-[1.5px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEn ? 'Flashcard Deck Settings & Automation' : '牌组复习设置、公式与自动标注'}
        data-testid="deck-settings-dialog"
        className="flex w-full max-w-2xl max-h-[86dvh] flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header (C9 .sk-modal-header without pr-12 because close button sits inline) */}
        <div className="sk-modal-header !pr-6 flex shrink-0 items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Settings className="h-4 w-4 text-primary" strokeWidth={1.75} />
            <span>{isEn ? 'Deck Scheduling & Automation' : '复习节奏、考试时间与自动标注'}</span>
          </div>
          <button
            type="button"
            data-testid="deck-settings-close-btn"
            onClick={onClose}
            aria-label={isEn ? 'Close settings' : '关闭设置'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* 3-Tab Switcher */}
        <div className="flex shrink-0 items-center gap-1 border-b border-border bg-surface-subtle/40 px-4 py-2 text-xs">
          {(
            [
              {
                id: 'schedule' as const,
                icon: <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />,
                zh: '节奏与考试时间',
                en: 'Schedule & Exam',
              },
              {
                id: 'automation' as const,
                icon: <Zap className="h-3.5 w-3.5" strokeWidth={1.75} />,
                zh: '条件自动标注',
                en: 'Auto Rules',
              },
              {
                id: 'formula' as const,
                icon: <Code2 className="h-3.5 w-3.5" strokeWidth={1.75} />,
                zh: '高级公式引擎',
                en: 'Custom Formula',
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`deck-settings-tab-${t.id}`}
              onClick={() => setTab(t.id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition-colors cursor-pointer',
                tab === t.id
                  ? 'bg-surface text-primary font-semibold shadow-xs ring-1 ring-border'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t.icon}
              <span>{isEn ? t.en : t.zh}</span>
            </button>
          ))}
        </div>

        {/* Body (C9 .sk-modal-body) */}
        <div className="sk-modal-body flex-1 min-h-0 overflow-y-auto sk-scroll-pane space-y-5 text-xs">
          {tab === 'schedule' && (
            <>
              {rhythmPresetsNode}
              {/* Unified 3 Scheduling Modes */}
              <div className="space-y-2">
                <div className="font-semibold text-foreground">
                  {isEn ? '1. Unified Review Rhythm' : '1. 选择复习节奏模式'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        mode: 'cram' as const,
                        zhTitle: '考前突击',
                        enTitle: 'Exam Cram',
                        zhDesc: '按距开考剩余小时自动加密间隔，绝不扎堆考前最后一刻',
                        enDesc: 'Adapts review spacing dynamically to exact hours until exam',
                      },
                      {
                        mode: 'long_term' as const,
                        zhTitle: '长效积累',
                        enTitle: 'Long-Term Score',
                        zhDesc: '按连续记忆分指数递增间隔，适合日常稳步积累',
                        enDesc: 'Smooth score-based exponential intervals for steady retention',
                      },
                      {
                        mode: 'fsrs' as const,
                        zhTitle: '智能记忆曲线',
                        enTitle: 'Smart Memory Curve',
                        zhDesc: '自适应遗忘曲线 + 首日「简单」≤4 天封顶防遗漏',
                        enDesc: 'Adaptive spaced curve with Day-1 Easy capped at 4 days',
                      },
                    ] as const
                  ).map((item) => {
                    const active = currentMode === item.mode;
                    return (
                      <button
                        key={item.mode}
                        type="button"
                        data-testid={`deck-mode-${item.mode}`}
                        onClick={() => updateDeck({ schedulingMode: item.mode })}
                        className={cn(
                          'rounded-xl border p-3 text-left transition-colors cursor-pointer space-y-1',
                          active
                            ? 'border-primary bg-primary-soft/45 ring-1 ring-primary/30'
                            : 'border-border bg-surface hover:border-border-strong',
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-foreground">
                            {isEn ? item.enTitle : item.zhTitle}
                          </span>
                          {active && <Check className="h-3.5 w-3.5 text-primary" strokeWidth={2} />}
                        </div>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                          {isEn ? item.enDesc : item.zhDesc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Exact Exam Date & Time Picker */}
              {showExamControls && (
                <div className="rounded-xl border border-border bg-surface-subtle/35 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      {isEn ? '2. Exact Exam Date & Time' : '2. 精确开考时间（小时级自适应）'}
                    </span>
                    {remainingLabel && (
                      <span className="rounded-full border border-primary/30 bg-primary-soft/45 px-2 py-0.5 font-mono text-[10.5px] font-medium text-primary">
                        {remainingLabel}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="datetime-local"
                      data-testid="deck-exam-datetime-input"
                      value={examInputValue}
                      onChange={(e) => void onSaveExamDateTime(e.target.value)}
                      className="h-8 rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                    {examDateTime && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => void onSaveExamDateTime('')}
                      >
                        {isEn ? 'Clear' : '清除时间'}
                      </Button>
                    )}
                  </div>

                  {isLegacyDate && (
                    <p className="text-[11px] text-sem-warn">
                      {isEn
                        ? 'Defaulting to 09:00 · update exact time for afternoon/evening exams.'
                        : '默认 09:00 · 下午/晚场请修改精确开考时间。'}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">
                      {isEn ? 'Quick presets:' : '快捷设定：'}
                    </span>
                    {(
                      [
                        { id: '3h' as const, zh: '3小时后', en: 'In 3h' },
                        { id: '6h' as const, zh: '6小时后', en: 'In 6h' },
                        { id: 'tomorrow_9am' as const, zh: '明早 9:00', en: 'Tomorrow 9:00' },
                        { id: '3d' as const, zh: '3天后', en: 'In 3 days' },
                        { id: '7d' as const, zh: '7天后', en: 'In 7 days' },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => void onSaveExamDateTime(buildExamDateTimePreset(p.id))}
                        className="rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-foreground/85 hover:border-primary/45 hover:text-primary cursor-pointer"
                      >
                        {isEn ? p.en : p.zh}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Basic Deck Parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-border bg-surface-subtle/25 p-3.5">
                <label className="space-y-1">
                  <span className="block font-medium text-foreground">
                    {isEn ? 'Daily new cards limit' : '每日新卡上限'}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={deckSettings.dailyNewLimit}
                    onChange={(e) => updateDeck({ dailyNewLimit: Number(e.target.value) })}
                    className="h-8 w-full rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block font-medium text-foreground">
                    {isEn
                      ? `Target retention (${Math.round(deckSettings.requestRetention * 100)}%)`
                      : `目标记忆保留率（${Math.round(deckSettings.requestRetention * 100)}%）`}
                  </span>
                  <input
                    type="range"
                    min={0.8}
                    max={0.95}
                    step={0.01}
                    value={deckSettings.requestRetention}
                    onChange={(e) => updateDeck({ requestRetention: Number(e.target.value) })}
                    className="w-full accent-primary cursor-pointer"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block font-medium text-foreground">
                    {isEn ? 'Learn-ahead window (min)' : '提前复习窗口（分钟）'}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={deckSettings.learnAheadMinutes}
                    onChange={(e) => updateDeck({ learnAheadMinutes: Number(e.target.value) })}
                    className="h-8 w-full rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block font-medium text-foreground">
                    {isEn ? 'Hard-card threshold (lapses)' : '老记不住的硬骨头阈值（遗忘次数）'}
                  </span>
                  <input
                    type="number"
                    min={2}
                    max={20}
                    value={deckSettings.leechThreshold}
                    onChange={(e) => updateDeck({ leechThreshold: Number(e.target.value) })}
                    className="h-8 w-full rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
                  />
                </label>

                <div className="sm:col-span-2 flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs text-foreground">
                    {isEn
                      ? 'Skip sibling cloze cards from the same concept until tomorrow'
                      : '同知识点关联挖空卡今天先跳过，避免连着剧透'}
                  </span>
                  <LinearSwitch
                    checked={deckSettings.buryRelatedClozeSiblings}
                    onCheckedChange={(v) => updateDeck({ buryRelatedClozeSiblings: v })}
                    size="xs"
                  />
                </div>
              </div>

              {suspendedCount > 0 && onResumeAllSuspended && (
                <div className="flex items-center justify-between rounded-xl border border-border bg-surface-subtle/40 px-3.5 py-2.5">
                  <span className="text-xs text-muted-foreground">
                    {isEn
                      ? `${suspendedCount} card(s) currently paused`
                      : `当前有 ${suspendedCount} 张卡片已暂停`}
                  </span>
                  <Button size="xs" variant="outline" onClick={onResumeAllSuspended}>
                    {isEn ? 'Resume all' : '全部恢复复习'}
                  </Button>
                </div>
              )}
            </>
          )}

          {tab === 'automation' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-primary/25 bg-primary-soft/25 p-3 text-[11.5px] leading-relaxed text-foreground/90">
                {isEn
                  ? 'Personal ownership first: rules R1–R4 (which touch flags, stars, or mastery) default to OFF until you opt in. Only R5 (internal priority cooldown) is enabled by default. Every automated change can be undone safely without overwriting manual edits.'
                  : '严格守护你的个人标记：凡涉及旗帜、星标或知识点熟练度的模板 R1–R4 均默认关闭，需你主动开启；仅 R5 负责清理系统内部薄弱加权默认开启。每次自动标注均支持一键安全撤销，绝不覆盖你事后的手动修改。'}
              </div>

              <div className="space-y-2">
                {automationRules.map((rule) => (
                  <div
                    key={rule.id}
                    data-testid={`automation-rule-${rule.id}`}
                    className={cn(
                      'rounded-xl border p-3 space-y-2 transition-colors',
                      rule.enabled
                        ? 'border-primary/35 bg-surface'
                        : 'border-border bg-surface-subtle/30 opacity-85',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-foreground">
                          {isEn ? rule.nameEn : rule.nameZh}
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          {isEn ? rule.descEn : rule.descZh}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {!rule.builtIn && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomRule(rule.id)}
                            aria-label={isEn ? 'Delete custom rule' : '删除自定义规则'}
                            className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft hover:text-sem-core cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        )}
                        <LinearSwitch
                          checked={rule.enabled}
                          onCheckedChange={(v) => handleToggleRule(rule.id, v)}
                          size="xs"
                          data-testid={`automation-rule-toggle-${rule.id}`}
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                      <label className="inline-flex items-center gap-1.5">
                        <span>{isEn ? 'Threshold:' : '触发次数：'}</span>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={rule.threshold}
                          onChange={(e) =>
                            handleUpdateRuleThreshold(rule.id, Number(e.target.value))
                          }
                          className="h-6 w-14 rounded border border-border bg-background px-1.5 font-mono text-xs text-foreground"
                        />
                      </label>

                      {rule.actions.setFlagColor && (
                        <div className="inline-flex flex-wrap items-center gap-1">
                          <span>{isEn ? 'Flag:' : '旗色：'}</span>
                          {FLAG_COLORS.map((c) => {
                            const flagTip = formatStudyColorTooltip(
                              'flag',
                              c,
                              colorLegends,
                              locale,
                            );
                            return (
                              <button
                                key={c}
                                type="button"
                                aria-label={flagTip}
                                onClick={() => handleUpdateRuleFlag(rule.id, c)}
                                className={cn(
                                  'h-4 w-4 rounded-full border cursor-pointer',
                                  FLAG_META[c].dotClass,
                                  rule.actions.setFlagColor === c
                                    ? 'ring-2 ring-offset-1 ring-foreground/65'
                                    : 'opacity-45 hover:opacity-85',
                                )}
                                title={flagTip}
                              />
                            );
                          })}
                          <span className="ml-0.5 text-[10.5px] text-muted-foreground">
                            {formatStudyColorTooltip(
                              'flag',
                              rule.actions.setFlagColor,
                              colorLegends,
                              locale,
                            )}
                          </span>
                        </div>
                      )}

                      {rule.trigger === 'consecutive_easy' && (
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            data-testid={`automation-rule-distinct-days-${rule.id}`}
                            checked={Boolean(rule.requireDistinctDays)}
                            onChange={(e) =>
                              handleToggleRuleDistinctDays(rule.id, e.target.checked)
                            }
                            className="h-3.5 w-3.5 accent-primary cursor-pointer"
                          />
                          <span>
                            {isEn
                              ? 'Require distinct study days (04:00 / ≥12h)'
                              : '要求跨越不同学习日（04:00 / ≥12h）'}
                          </span>
                        </label>
                      )}

                      {rule.trigger === 'consecutive_again' && (
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            data-testid={`automation-rule-lower-mastery-${rule.id}`}
                            checked={Boolean(rule.actions.lowerConceptMasteryByOne)}
                            onChange={(e) =>
                              handleToggleRuleLowerMastery(rule.id, e.target.checked)
                            }
                            className="h-3.5 w-3.5 accent-primary cursor-pointer"
                          />
                          <span>
                            {isEn
                              ? 'Also lower concept mastery by 1 level'
                              : '同时将关联知识点熟练度降 1 档'}
                          </span>
                        </label>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Add up to 5 no-code custom rules */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={customRuleCount >= MAX_CUSTOM_AUTOMATION_RULES}
                  onClick={() => setNewRuleOpen((v) => !v)}
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn
                    ? `Add Custom Rule (${customRuleCount}/${MAX_CUSTOM_AUTOMATION_RULES})`
                    : `新增自定义规则 (${customRuleCount}/${MAX_CUSTOM_AUTOMATION_RULES})`}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={() =>
                    void onSaveAutomationRules(
                      DEFAULT_SRS_AUTOMATION_RULES.map((r) => ({ ...r, actions: { ...r.actions } })),
                    )
                  }
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Restore defaults' : '恢复默认规则'}
                </Button>
              </div>

              {newRuleOpen && (
                <form
                  onSubmit={handleAddCustomRule}
                  className="rounded-xl border border-border-strong bg-surface-subtle/40 p-3 space-y-2.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={newRuleName}
                      onChange={(e) => setNewRuleName(e.target.value)}
                      placeholder={isEn ? 'Rule name...' : '规则名称（如：连错3次标紫旗）'}
                      maxLength={48}
                      className="h-8 rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
                    />
                    <select
                      value={newRuleTrigger}
                      onChange={(e) => setNewRuleTrigger(e.target.value as SrsRuleTriggerKind)}
                      className="h-8 rounded-lg border border-border bg-surface px-2 text-xs text-foreground"
                    >
                      {(Object.keys(TRIGGER_LABELS) as SrsRuleTriggerKind[]).map((k) => (
                        <option key={k} value={k}>
                          {isEn ? TRIGGER_LABELS[k].en : TRIGGER_LABELS[k].zh}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-1.5">
                      <span>N =</span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={newRuleThreshold}
                        onChange={(e) => setNewRuleThreshold(Number(e.target.value))}
                        className="h-7 w-16 rounded border border-border bg-surface px-2 font-mono text-xs text-foreground"
                      />
                    </label>
                    <div className="inline-flex flex-wrap items-center gap-1">
                      <span>{isEn ? 'Flag:' : '插旗：'}</span>
                      {FLAG_COLORS.map((c) => {
                        const flagTip = formatStudyColorTooltip(
                          'flag',
                          c,
                          colorLegends,
                          locale,
                        );
                        return (
                          <button
                            key={c}
                            type="button"
                            aria-label={flagTip}
                            title={flagTip}
                            onClick={() => setNewRuleFlagColor(c)}
                            className={cn(
                              'h-4 w-4 rounded-full border cursor-pointer',
                              FLAG_META[c].dotClass,
                              newRuleFlagColor === c
                                ? 'ring-2 ring-offset-1 ring-foreground/65'
                                : 'opacity-45 hover:opacity-85',
                            )}
                          />
                        );
                      })}
                      <span className="ml-0.5 text-[10.5px] text-muted-foreground">
                        {formatStudyColorTooltip('flag', newRuleFlagColor, colorLegends, locale)}
                      </span>
                    </div>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newRuleStar}
                        onChange={(e) => setNewRuleStar(e.target.checked)}
                      />
                      <span>{isEn ? 'Also star card' : '同时加星标'}</span>
                    </label>
                  </div>

                  <div className="flex justify-end gap-1.5">
                    <Button type="button" size="xs" variant="ghost" onClick={() => setNewRuleOpen(false)}>
                      {isEn ? 'Cancel' : '取消'}
                    </Button>
                    <Button type="submit" size="xs" variant="default">
                      {isEn ? 'Create Rule' : '创建规则'}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          )}

          {tab === 'formula' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface-subtle/35 p-3">
                <div>
                  <div className="font-semibold text-foreground">
                    {isEn ? 'Enable Custom Interval Formula (Safe Sandbox)' : '启用高级自定义间隔公式（安全沙箱）'}
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {isEn
                      ? 'Output unit is HOURS (clamped safely between 3 min and 365 days). Evaluated via zero-eval iterative VM.'
                      : '统一输出单位为「小时」，自动夹紧在 3 分钟～365 天之间；经安全沙箱 4 组边界测试通过才可启用。'}
                  </p>
                </div>
                <LinearSwitch
                  checked={formulaEnabledDraft}
                  onCheckedChange={setFormulaEnabledDraft}
                  data-testid="deck-custom-formula-switch"
                  size="xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block font-medium text-foreground">
                  {isEn ? 'Interval expression (hours)' : '复习间隔表达式（输出单位：小时）'}
                </label>
                <textarea
                  data-testid="deck-custom-formula-input"
                  value={formulaDraft}
                  onChange={(e) => setFormulaDraft(e.target.value)}
                  rows={3}
                  maxLength={256}
                  placeholder="min(remainingHours * 0.5, 0.5 * pow(1.06, score))"
                  className="w-full rounded-xl border border-border-strong bg-background p-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                />
                {!formulaValidation.ok && (
                  <div
                    data-testid="deck-custom-formula-error"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sem-core/40 bg-sem-core-soft/50 px-2.5 py-1 text-[11px] text-sem-core"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span>{formulaValidation.error}</span>
                  </div>
                )}
              </div>

              {/* Clickable Variables & Functions Reference */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-border bg-surface-subtle/25 p-2.5 space-y-1.5">
                  <div className="text-[11px] font-semibold text-muted-foreground">
                    {isEn ? 'Available Variables (click to insert)' : '可用变量（点击插入）'}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {FORMULA_VARS_META.map((v) => (
                      <button
                        key={v.name}
                        type="button"
                        onClick={() => setFormulaDraft((prev) => (prev ? `${prev} ${v.name}` : v.name))}
                        className="rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] hover:border-primary/45 hover:text-primary cursor-pointer"
                      >
                        <span className="font-mono font-semibold">{v.name}</span>
                        <span className="ml-1 text-muted-foreground">
                          {isEn ? v.labelEn : v.labelZh}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-surface-subtle/25 p-2.5 space-y-1.5">
                  <div className="text-[11px] font-semibold text-muted-foreground">
                    {isEn ? 'Supported Functions' : '可用数学函数'}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {FORMULA_FUNCTIONS_META.map((fn) => (
                      <button
                        key={fn.name}
                        type="button"
                        onClick={() =>
                          setFormulaDraft((prev) => (prev ? `${prev} ${fn.syntax}` : fn.syntax))
                        }
                        className="rounded-md border border-border bg-surface px-1.5 py-0.5 text-[10.5px] hover:border-primary/45 hover:text-primary cursor-pointer"
                      >
                        <span className="font-mono font-semibold">{fn.name}</span>
                        <span className="ml-1 text-muted-foreground">
                          {isEn ? fn.labelEn : fn.labelZh}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setFormulaDraft('min(remainingHours * 0.5, 0.5 * pow(1.06, score))')
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Fill exam-adaptive example' : '填入考前自适应示例公式'}
                </button>
                <Button
                  type="button"
                  size="xs"
                  variant="default"
                  data-testid="deck-custom-formula-save-btn"
                  disabled={!formulaValidation.ok}
                  onClick={handleSaveFormula}
                >
                  <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {isEn ? 'Validate & Save Formula' : '校验并保存公式'}
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Footer (C9 .sk-modal-footer) */}
        <div className="sk-modal-footer flex shrink-0 items-center justify-end bg-surface-subtle/35">
          <Button type="button" size="xs" variant="default" onClick={onClose}>
            {isEn ? 'Done' : '完成'}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
