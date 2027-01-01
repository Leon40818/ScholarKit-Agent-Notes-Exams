import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronDown,
  Code2,
  FlaskConical,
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
import type { FsrsDeckSettings, QuickNextRating } from '@/lib/fsrs-session';
import {
  DEFAULT_SRS_AUTOMATION_RULES,
  MAX_CUSTOM_AUTOMATION_RULES,
  type SrsAutomationRule,
  type SrsRuleTriggerKind,
} from '@/lib/srs-automation-rules';
import {
  FORMULA_FUNCTIONS_META,
  FORMULA_VARS_META,
  evaluateSafeSrsFormulaHours,
  validateCustomFormulaSandbox,
  type SchedulingMode,
} from '@/lib/srs-formula';
import { Button } from '@/components/ui/button';
import { LinearSwitch } from '@/components/ui/filter-checkbox';
import { PageInfoButton } from '@/components/ui/page-info-button';
import { SegmentedControl, type SegmentedControlItem } from '@/components/ui/segmented-control';
import { UnderlineTabs, type UnderlineTabItem } from '@/components/ui/underline-tabs';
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

interface FormulaTemplateSpec {
  id: string;
  titleZh: string;
  titleEn: string;
  descZh: string;
  descEn: string;
  expr: string;
}

const FORMULA_TEMPLATES: readonly FormulaTemplateSpec[] = [
  {
    id: 'exam-half-life',
    titleZh: '考前半衰期冲刺',
    titleEn: 'Exam Half-Life Sprint',
    descZh: '按记忆分递增间隔，但永不超过距开考剩余时间的一半',
    descEn: 'Grows with memory score while never exceeding half the hours left until exam',
    expr: 'min(remainingHours * 0.5, 0.5 * pow(1.06, score))',
  },
  {
    id: 'steady-exponential',
    titleZh: '稳健指数巩固',
    titleEn: 'Steady Exponential',
    descZh: '适合无紧迫考期时的日常长效积累，平滑拉长间隔',
    descEn: 'Smooth exponential interval growth for everyday long-term retention',
    expr: 'max(0.5, 1.2 * pow(1.065, score))',
  },
  {
    id: 'lapse-penalty',
    titleZh: '错题遗忘加权惩罚',
    titleEn: 'Lapse-Penalized Curve',
    descZh: '遗忘次数越多的硬骨头卡间隔压缩越明显，加快回炉频率',
    descEn: 'Compresses spacing aggressively as lapses rise so hard cards return sooner',
    expr: 'max(0.25, 0.8 * pow(1.05, score) / (1 + lapses * 0.6))',
  },
];

const FORMULA_PREVIEW_SCENARIOS = [
  {
    id: 'new_low',
    labelZh: '新学 / 刚记错',
    labelEn: 'New / Just missed',
    vars: { score: 20, reps: 1, lapses: 0, remainingHours: 72 },
  },
  {
    id: 'mid_steady',
    labelZh: '巩固中',
    labelEn: 'Consolidating',
    vars: { score: 55, reps: 4, lapses: 0, remainingHours: 72 },
  },
  {
    id: 'high_familiar',
    labelZh: '高分熟悉',
    labelEn: 'High fluency',
    vars: { score: 85, reps: 8, lapses: 0, remainingHours: 72 },
  },
  {
    id: 'leech_card',
    labelZh: '多次遗忘硬骨头',
    labelEn: 'Repeated lapses',
    vars: { score: 35, reps: 6, lapses: 3, remainingHours: 72 },
  },
] as const;

function formatPreviewHours(hours: number, isEn: boolean): string {
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return isEn ? `${mins} min` : `${mins} 分钟`;
  }
  if (hours < 48) {
    return isEn ? `${hours.toFixed(1)} h` : `${hours.toFixed(1)} 小时`;
  }
  const days = hours / 24;
  return isEn ? `${days.toFixed(1)} d` : `${days.toFixed(1)} 天`;
}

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
  const [formulaNotice, setFormulaNotice] = useState<string | null>(null);
  const [stepsDraft, setStepsDraft] = useState(
    (deckSettings.learningStepsMinutes ?? [1, 10]).join(', '),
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
      setFormulaNotice(null);
    }
    setFormulaDraft(deckSettings.customFormula ?? '');
    setFormulaEnabledDraft(Boolean(deckSettings.customFormulaEnabled));
    setStepsDraft((deckSettings.learningStepsMinutes ?? [1, 10]).join(', '));
  }, [
    deckSettings.customFormula,
    deckSettings.customFormulaEnabled,
    deckSettings.learningStepsMinutes,
    open,
    initialTab,
  ]);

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

  const trimmedFormula = formulaDraft.trim();
  const formulaValidation = useMemo(() => {
    if (!trimmedFormula) return { ok: true as const };
    return validateCustomFormulaSandbox(trimmedFormula);
  }, [trimmedFormula]);

  const formulaIsDirty =
    trimmedFormula !== (deckSettings.customFormula ?? '').trim() ||
    formulaEnabledDraft !== Boolean(deckSettings.customFormulaEnabled);

  const formulaSandboxRows = useMemo(() => {
    if (!trimmedFormula || !formulaValidation.ok) return null;
    return FORMULA_PREVIEW_SCENARIOS.map((sc) => {
      const res = evaluateSafeSrsFormulaHours(trimmedFormula, sc.vars);
      return {
        ...sc,
        result: res,
      };
    });
  }, [trimmedFormula, formulaValidation.ok]);

  const customRuleCount = useMemo(
    () => automationRules.filter((r) => !r.builtIn).length,
    [automationRules],
  );

  const tabItems = useMemo<readonly UnderlineTabItem<SettingsDialogTab>[]>(
    () => [
      {
        id: 'schedule',
        'data-testid': 'deck-settings-tab-schedule',
        icon: <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />,
        label: isEn ? 'Rhythm & Controls' : '复习节奏与操作',
      },
      {
        id: 'automation',
        'data-testid': 'deck-settings-tab-automation',
        icon: <Zap className="h-3.5 w-3.5" strokeWidth={1.75} />,
        label: isEn ? 'Auto Tagging' : '条件自动标注',
      },
      {
        id: 'formula',
        'data-testid': 'deck-settings-tab-formula',
        icon: <Code2 className="h-3.5 w-3.5" strokeWidth={1.75} />,
        label: isEn ? 'Formula Engine' : '高级公式引擎',
      },
    ],
    [isEn],
  );

  const quickNextOptions = useMemo<readonly SegmentedControlItem<QuickNextRating>[]>(
    () => [
      {
        id: 'good',
        label: isEn ? 'Good (Default)' : '良好（推荐）',
        'data-testid': 'quick-next-rating-good',
      },
      {
        id: 'easy',
        label: isEn ? 'Easy' : '简单',
        'data-testid': 'quick-next-rating-easy',
      },
      {
        id: 'hard',
        label: isEn ? 'Hard' : '困难',
        'data-testid': 'quick-next-rating-hard',
      },
      {
        id: 'skip',
        label: isEn ? 'Skip Only' : '仅跳过',
        'data-testid': 'quick-next-rating-skip',
      },
    ],
    [isEn],
  );

  if (!open || typeof document === 'undefined') return null;

  const currentMode: SchedulingMode = deckSettings.schedulingMode ?? 'fsrs';
  const currentQuickNext: QuickNextRating = deckSettings.quickNextRating ?? 'good';
  const examInputValue = toLocalDateTimeInputValue(examDateTime);
  const isLegacyDate = isLegacyDateOnlyExam(examDateTime);
  const remainingLabel = examDateTime
    ? formatRemainingExamTime(examDateTime, Date.now(), isEn)
    : '';

  const updateDeck = (patch: Partial<FsrsDeckSettings>) => {
    void onSaveDeckSettings({ ...deckSettings, ...patch });
  };

  const handleToggleFormulaEnabled = (nextEnabled: boolean) => {
    setFormulaNotice(null);
    if (!nextEnabled) {
      setFormulaEnabledDraft(false);
      updateDeck({ customFormulaEnabled: false });
      return;
    }
    if (!trimmedFormula) {
      setFormulaEnabledDraft(false);
      setFormulaNotice(
        isEn
          ? 'Choose a starter template or enter a valid formula below before enabling.'
          : '请先点选下方任一实战模板或输入合法公式，再开启自定义公式引擎。',
      );
      return;
    }
    const check = validateCustomFormulaSandbox(trimmedFormula);
    if (!check.ok) {
      setFormulaEnabledDraft(false);
      setFormulaNotice(check.error ?? (isEn ? 'Formula validation failed.' : '公式校验未通过，请先修正。'));
      return;
    }
    setFormulaEnabledDraft(true);
    updateDeck({ customFormula: trimmedFormula, customFormulaEnabled: true });
  };

  const handleSaveFormula = () => {
    setFormulaNotice(null);
    if (!trimmedFormula) {
      updateDeck({ customFormula: '', customFormulaEnabled: false });
      setFormulaEnabledDraft(false);
      return;
    }
    const check = validateCustomFormulaSandbox(trimmedFormula);
    if (!check.ok) return;
    updateDeck({ customFormula: trimmedFormula, customFormulaEnabled: formulaEnabledDraft });
  };

  const handleCommitLearningSteps = () => {
    const parsed = stepsDraft
      .split(/[,，\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n >= 1 && n < 1440)
      .map((n) => Math.round(n))
      .slice(0, 4);
    if (parsed.length > 0) {
      updateDeck({ learningStepsMinutes: parsed });
      setStepsDraft(parsed.join(', '));
    } else {
      setStepsDraft((deckSettings.learningStepsMinutes ?? [1, 10]).join(', '));
    }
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
        aria-label={isEn ? 'Review Settings & Automation' : '复习设置、策略与自动标注'}
        data-testid="deck-settings-dialog"
        className="flex w-full max-w-2xl max-h-[86dvh] flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header (C9 .sk-modal-header) */}
        <div className="sk-modal-header !pr-6 flex shrink-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
            <Settings className="h-4 w-4 shrink-0 text-primary" strokeWidth={1.75} />
            <span className="truncate">
              {isEn ? 'Review Settings & Automation' : '复习策略与自动标注设置'}
            </span>
            <PageInfoButton
              data-testid="deck-settings-info-btn"
              title={isEn ? 'Review Settings Guide' : '复习策略与公式引擎说明'}
              summary={
                isEn
                  ? 'Controls how often flashcards return, what quick-next swipe/arrow actions do, automatic flagging rules, and an optional custom spacing formula.'
                  : '用于配置闪卡复习节奏、快捷切下一题的默认评分动作、条件自动标旗规则，以及面向进阶用户的安全沙箱间隔公式。'
              }
              steps={
                isEn
                  ? [
                      'Start with a 1-click preset ("Daily Consolidation" or "Exam Sprint") — switching presets never damages long-term memory history.',
                      'Choose what pressing Right/J or swiping left does: default "Good" advances smoothly; switch to "Skip Only" if you only want to browse.',
                      'Keep advanced parameters at default unless your daily load feels too heavy or too light (recommended retention: 88%–92%).',
                      'In Formula Engine, click any starter template first and inspect the live dry-run preview table before turning it on.',
                    ]
                  : [
                      '新手建议直接点选顶部「复习节奏预设」（日常巩固 / 考前冲刺 / 错题攻坚），随时切换不伤长期记忆曲线。',
                      '「快捷下一题动作」决定按 → / J 或左滑时自动记为哪种熟练度（默认「良好」），回退上一题时会自动撤回该标记。',
                      '进阶参数（每日新卡量、保留率 88%–92%、当日学习步长）保持默认即可，仅在每日待复习量明显过载或偏少时微调。',
                      '高级公式引擎支持零代码模板和实时试算预览表：点选模板即可立即看到不同记忆状态下算出的间隔，无盲写风险。',
                    ]
              }
              tips={
                isEn
                  ? [
                      'Auto-tagging rules R1–R4 start disabled by default so your personal flags are never overwritten unexpectedly.',
                      'Every rating and automated tag supports 5-step undo via Left/K or the right-rail Undo button.',
                    ]
                  : [
                      '涉及个人旗帜/星标的自动标注模板（R1–R4）默认关闭，需你按需开启且支持随评分一键撤销。',
                      '如果开启了自定义公式，系统仍会把间隔安全限制在 3 分钟～365 天之间。',
                    ]
              }
            />
          </div>
          <button
            type="button"
            data-testid="deck-settings-close-btn"
            onClick={onClose}
            aria-label={isEn ? 'Close settings' : '关闭设置'}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* C10 Standard UnderlineTabs */}
        <div className="shrink-0 border-b border-border bg-surface px-5 pt-1">
          <UnderlineTabs<SettingsDialogTab>
            items={tabItems}
            value={tab}
            onChange={setTab}
            ariaLabel={isEn ? 'Review settings sections' : '复习设置分类'}
            size="md"
            hideBottomBorder
          />
        </div>

        {/* Body (C9 .sk-modal-body, C1 hairline sections without nested rounded boxes) */}
        <div className="sk-modal-body flex-1 min-h-0 overflow-y-auto sk-scroll-pane space-y-5 text-xs">
          {tab === 'schedule' && (
            <>
              {rhythmPresetsNode}

              {/* 1. Unified 3 Scheduling Modes */}
              <section className="space-y-2">
                <div>
                  <div className="font-semibold text-foreground">
                    {isEn ? '1. Review Scheduling Mode' : '1. 复习节奏模式'}
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {isEn
                      ? 'Pick Smart Curve for routine study, or Exam Cram when you have a fixed exam date.'
                      : '日常复习推荐「智能记忆曲线」，临近考试时切到「考前突击」并填好开考时间即可自动加密。'}
                  </p>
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
              </section>

              {/* 2. Quick-Next Action Binding (User Feedback #14) */}
              <section className="border-t border-border/75 pt-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-foreground">
                      {isEn
                        ? '2. Quick-Next Card Action (→ / J / Swipe Left)'
                        : '2. 快捷切下一题默认动作（→ / J / 左滑）'}
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {isEn
                        ? 'Applied automatically when moving to the next card directly. Going back (← / K / swipe right) clears this rating (up to 5 steps).'
                        : '直接切到下一题时自动按此选项记录熟练度（默认「良好」）；切回上一题时自动撤销该标记（最多回溯 5 步）。'}
                    </p>
                  </div>
                </div>
                <SegmentedControl<QuickNextRating>
                  items={quickNextOptions}
                  value={currentQuickNext}
                  onChange={(next) => updateDeck({ quickNextRating: next })}
                  ariaLabel={isEn ? 'Quick next action binding' : '快捷下一题绑定动作'}
                  size="sm"
                  data-testid="deck-quick-next-rating-control"
                />
              </section>

              {/* 3. Exact Exam Date & Time Picker */}
              {showExamControls && (
                <section className="border-t border-border/75 pt-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      {isEn ? '3. Exact Exam Date & Time' : '3. 精确开考时间（小时级自适应）'}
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
                </section>
              )}

              {/* 4. Progressive Disclosure Advanced Scheduling Parameters */}
              <details
                data-testid="deck-advanced-params"
                className="group border-t border-border/75 pt-3.5"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 select-none">
                  <div className="min-w-0">
                    <span className="font-semibold text-foreground">
                      {isEn ? 'Advanced Scheduling Parameters' : '进阶调度参数（可选微调）'}
                    </span>
                    <span className="ml-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                      {isEn
                        ? `${deckSettings.dailyNewLimit} new/day · ${Math.round(deckSettings.requestRetention * 100)}% retention · ${deckSettings.learnAheadMinutes}m ahead`
                        : `每日 ${deckSettings.dailyNewLimit} 新卡 · 保留率 ${Math.round(deckSettings.requestRetention * 100)}% · 提前 ${deckSettings.learnAheadMinutes}m`}
                    </span>
                  </div>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                    strokeWidth={1.75}
                  />
                </summary>

                <div className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3.5">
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
                    <span className="block text-[10.5px] text-muted-foreground">
                      {isEn
                        ? 'Recommended: 15–30/day to prevent review backlog.'
                        : '建议 15–30 张/天，避免后续复习雪球越滚越大。'}
                    </span>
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
                    <span className="block text-[10.5px] text-muted-foreground">
                      {isEn
                        ? 'Higher = more frequent reviews; 88%–92% balances memory and load.'
                        : '数值越高复习越勤，88%–92% 是记忆率与耗时最佳平衡区。'}
                    </span>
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
                    <span className="block text-[10.5px] text-muted-foreground">
                      {isEn
                        ? 'Pulls cards due within N minutes early so a short session finishes cleanly.'
                        : '将 N 分钟内即将到期的巩固卡提前拉出，不必干等倒计时。'}
                    </span>
                  </label>

                  <label className="space-y-1">
                    <span className="block font-medium text-foreground">
                      {isEn ? 'Intra-day learning steps (min)' : '当日短期巩固步长（分钟）'}
                    </span>
                    <input
                      type="text"
                      data-testid="deck-learning-steps-input"
                      value={stepsDraft}
                      onChange={(e) => setStepsDraft(e.target.value)}
                      onBlur={handleCommitLearningSteps}
                      placeholder="1, 10"
                      className="h-8 w-full rounded-lg border border-border bg-surface px-2.5 font-mono text-xs text-foreground"
                    />
                    <span className="block text-[10.5px] text-muted-foreground">
                      {isEn
                        ? 'Comma-separated minutes (<1440), e.g. "1, 10" for relearning misses.'
                        : '逗号分隔的分钟数（如 1, 10），决定点「重来」或首学时的当日回炉节奏。'}
                    </span>
                  </label>

                  <label className="space-y-1">
                    <span className="block font-medium text-foreground">
                      {isEn ? 'Hard-card threshold (lapses)' : '硬骨头遗忘阈值（次数）'}
                    </span>
                    <input
                      type="number"
                      min={2}
                      max={20}
                      value={deckSettings.leechThreshold}
                      onChange={(e) => updateDeck({ leechThreshold: Number(e.target.value) })}
                      className="h-8 w-full rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground"
                    />
                    <span className="block text-[10.5px] text-muted-foreground">
                      {isEn
                        ? 'Flags cards repeatedly forgotten N times as leeches for focused review.'
                        : '累计遗忘达到 N 次后自动标记为「硬骨头」，提醒重点拆解口诀。'}
                    </span>
                  </label>

                  <div className="flex items-center justify-between gap-2 self-center pt-1">
                    <div className="space-y-0.5">
                      <span className="block text-xs font-medium text-foreground">
                        {isEn ? 'Bury sibling cloze cards today' : '同知识点关联挖空卡今日先跳过'}
                      </span>
                      <span className="block text-[10.5px] text-muted-foreground">
                        {isEn
                          ? 'Avoids spoiling related blanks in the same session.'
                          : '避免同一张知识卡的不同挖空紧挨着出现互相剧透。'}
                      </span>
                    </div>
                    <LinearSwitch
                      checked={deckSettings.buryRelatedClozeSiblings}
                      onCheckedChange={(v) => updateDeck({ buryRelatedClozeSiblings: v })}
                      size="xs"
                    />
                  </div>
                </div>
              </details>

              {suspendedCount > 0 && onResumeAllSuspended && (
                <div className="flex items-center justify-between border-t border-border/75 pt-3.5">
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
            <div className="space-y-4">
              {/* Plain-language practical guide */}
              <div className="space-y-1.5 border-l-2 border-primary/50 pl-3 text-[11.5px] leading-relaxed text-muted-foreground">
                <p className="font-medium text-foreground">
                  {isEn ? 'How automatic tagging works:' : '条件自动标注实用说明：'}
                </p>
                <ul className="list-disc pl-4 space-y-0.5">
                  <li>
                    {isEn
                      ? 'Evaluated right after you submit a rating; rules in the same priority group never fight each other.'
                      : '每次提交熟练度后自动检查条件；同一优先级组互斥覆盖，不会反复打架。'}
                  </li>
                  <li>
                    {isEn
                      ? 'Enabling "distinct study days (04:00)" prevents accidental rapid taps on the same day from falsely clearing a hard flag.'
                      : '开启「跨不同学习日（04:00）」可防止同一天误连点导致薄弱标旗被过早清除。'}
                  </li>
                  <li>
                    {isEn
                      ? 'R1–R4 default to OFF to protect manual flags; undoing a rating rolls back any triggered auto-tag.'
                      : '涉及个人旗标/熟练度的 R1–R4 默认关闭，且撤回评分时会自动原子回滚对应的自动标注。'}
                  </li>
                </ul>
              </div>

              <div className="divide-y divide-border/70 border-t border-border/75">
                {automationRules.map((rule) => (
                  <div
                    key={rule.id}
                    data-testid={`automation-rule-${rule.id}`}
                    className={cn(
                      'py-3 space-y-2 transition-opacity',
                      rule.enabled ? 'opacity-100' : 'opacity-70',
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
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/75 pt-3">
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
                  className="border-t border-border/75 pt-3.5 space-y-2.5"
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
            <div className="space-y-4">
              {/* Toggle Row */}
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-semibold text-foreground">
                    {isEn
                      ? 'Enable Custom Interval Formula (Safe Sandbox)'
                      : '启用高级自定义间隔公式（安全沙箱）'}
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {isEn
                      ? 'Returns interval in HOURS (auto-clamped between 3 min and 365 days). Toggling ON saves immediately when the formula is valid.'
                      : '公式返回值为「小时」，系统自动夹紧在 3 分钟～365 天之间；开启开关时若公式已通过校验将立即保存生效。'}
                  </p>
                </div>
                <LinearSwitch
                  checked={formulaEnabledDraft}
                  onCheckedChange={handleToggleFormulaEnabled}
                  data-testid="deck-custom-formula-switch"
                  size="xs"
                />
              </div>

              {formulaNotice && (
                <div
                  data-testid="deck-custom-formula-notice"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sem-warn/40 bg-sem-warn-soft/50 px-2.5 py-1.5 text-[11px] text-sem-warn"
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                  <span>{formulaNotice}</span>
                </div>
              )}

              {/* Starter Templates (Zero blank-page friction) */}
              <section className="border-t border-border/75 pt-3.5 space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                  <span>{isEn ? 'Starter Templates (1-click apply)' : '实战公式模板（一键填入）'}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {FORMULA_TEMPLATES.map((tpl) => {
                    const selected = trimmedFormula === tpl.expr;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        data-testid={`formula-template-${tpl.id}`}
                        onClick={() => {
                          setFormulaDraft(tpl.expr);
                          setFormulaNotice(null);
                        }}
                        className={cn(
                          'rounded-lg border p-2.5 text-left transition-colors cursor-pointer space-y-1',
                          selected
                            ? 'border-primary bg-primary-soft/35'
                            : 'border-border bg-surface hover:border-border-strong',
                        )}
                      >
                        <div className="font-semibold text-foreground">
                          {isEn ? tpl.titleEn : tpl.titleZh}
                        </div>
                        <p className="text-[10.5px] leading-snug text-muted-foreground">
                          {isEn ? tpl.descEn : tpl.descZh}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Expression Editor */}
              <section className="border-t border-border/75 pt-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-semibold text-foreground">
                    {isEn ? 'Interval expression (hours)' : '复习间隔表达式（输出单位：小时）'}
                  </label>
                  {formulaIsDirty && (
                    <span
                      data-testid="deck-custom-formula-dirty"
                      className="text-[10.5px] font-medium text-sem-warn"
                    >
                      {isEn ? 'Unsaved changes' : '有未保存修改'}
                    </span>
                  )}
                </div>
                <textarea
                  data-testid="deck-custom-formula-input"
                  value={formulaDraft}
                  onChange={(e) => {
                    setFormulaDraft(e.target.value);
                    setFormulaNotice(null);
                  }}
                  rows={2}
                  maxLength={256}
                  placeholder="min(remainingHours * 0.5, 0.5 * pow(1.06, score))"
                  className="w-full rounded-lg border border-border-strong bg-background p-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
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

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <p className="text-[10.5px] text-muted-foreground">
                    {isEn
                      ? 'score (0–100): Again -28, Hard +8, Good +22, Easy +36 · remainingHours defaults to 168h if no exam date is set.'
                      : '变量说明：score (0–100) 随评分升降（重来 -28 / 困难 +8 / 良好 +22 / 简单 +36）；未设考期时 remainingHours 默认 168 小时。'}
                  </p>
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
              </section>

              {/* Live Dry-Run Sandbox Preview Table */}
              {formulaSandboxRows && (
                <section
                  data-testid="deck-formula-sandbox-preview"
                  className="border-t border-border/75 pt-3.5 space-y-2"
                >
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <FlaskConical className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} />
                    <span>
                      {isEn
                        ? 'Live Sandbox Preview (assuming 72h to exam)'
                        : '实时沙盒试算预览（假设距考 72 小时）'}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-[11px]">
                      <thead>
                        <tr className="border-b border-border text-left text-muted-foreground">
                          <th className="py-1.5 pr-2 font-medium">{isEn ? 'Scenario' : '卡片状态'}</th>
                          <th className="py-1.5 px-2 font-mono font-medium">score</th>
                          <th className="py-1.5 px-2 font-mono font-medium">reps / lapses</th>
                          <th className="py-1.5 pl-2 text-right font-medium">
                            {isEn ? 'Next Interval' : '试算间隔'}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {formulaSandboxRows.map((row) => (
                          <tr key={row.id}>
                            <td className="py-1.5 pr-2 font-medium text-foreground">
                              {isEn ? row.labelEn : row.labelZh}
                            </td>
                            <td className="py-1.5 px-2 font-mono text-muted-foreground tabular-nums">
                              {row.vars.score}
                            </td>
                            <td className="py-1.5 px-2 font-mono text-muted-foreground tabular-nums">
                              {row.vars.reps} / {row.vars.lapses}
                            </td>
                            <td className="py-1.5 pl-2 text-right font-mono font-semibold text-primary tabular-nums">
                              {row.result.ok && typeof row.result.hours === 'number'
                                ? formatPreviewHours(row.result.hours, isEn)
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Clickable Variables & Functions Reference */}
              <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-border/75 pt-3.5">
                <div className="space-y-1.5">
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

                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-muted-foreground">
                    {isEn ? 'Supported Functions (click to insert)' : '可用数学函数（点击插入）'}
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
              </section>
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
