import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Code2,
  Edit3,
  Eye,
  EyeOff,
  Flag,
  FlaskConical,
  Gauge,
  GripVertical,
  Lightbulb,
  MessageSquare,
  MoreHorizontal,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  PauseCircle,
  Plus,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { StoredFsrsCard } from '@/engine/db';
import { applyFsrsGrade, createInitialFsrsCard, serializeCard } from '@/engine/fsrs';
import { useColorLegends } from '@/engine/study-context';
import { formatStudyColorTooltip } from '@/lib/annotation-colors';
import { FLAG_COLORS, FLAG_META, type FlagColor } from '@/lib/flags';
import {
  formatRemainingExamTime,
  getRemainingHoursUntilExam,
  isLegacyDateOnlyExam,
  toLocalDateTimeInputValue,
} from '@/lib/exam-sprint';
import { getTopPopoverLayerId } from '@/lib/popover-stack';
import {
  DEFAULT_FLASHCARD_RAIL_LAYOUT,
  deriveExpandModeFromRailStyle,
  normalizeFlashcardRailLayout,
  resolveRailTrackSplit,
  resolveVisibleRailBuckets,
  type FlashcardHorizontalRailStyle,
  type FlashcardRailActionId,
  type FlashcardRailDockPosition,
  type FlashcardRailExpandMode,
  type FlashcardRailIconShape,
  type FlashcardRailLayoutConfig,
  type FlashcardVerticalRailStyle,
  type FsrsDeckSettings,
  type QuickNextRating,
} from '@/lib/fsrs-session';
import {
  DEFAULT_SRS_AUTOMATION_RULES,
  MAX_CUSTOM_AUTOMATION_RULES,
  type SrsAutomationRule,
  type SrsRuleTriggerKind,
} from '@/lib/srs-automation-rules';
import {
  FORMULA_FUNCTIONS_META,
  FORMULA_VARS_META,
  computeAdaptiveSchedule,
  evaluateSafeSrsFormulaHours,
  validateCustomFormulaSandbox,
  type SchedulingMode,
} from '@/lib/srs-formula';
import { Button } from '@/components/ui/button';
import { LinearSwitch } from '@/components/ui/filter-checkbox';
import { PageInfoButton, type TabScopedInfoGuide } from '@/components/ui/page-info-button';
import { SegmentedControl, type SegmentedControlItem } from '@/components/ui/segmented-control';
import { UnderlineTabs, type UnderlineTabItem } from '@/components/ui/underline-tabs';
import {
  UnifiedDateTimePicker,
  buildDefaultExamDateTimePresets,
} from '@/components/ui/unified-datetime-picker';
import { UnifiedSelect } from '@/components/ui/unified-select';
import { cn } from '@/lib/utils';

/** Backward-compatible tab type (`'formula'` redirects seamlessly into `'schedule'` engine view). */
export type SettingsDialogTab = 'schedule' | 'automation' | 'rail' | 'formula';

type EffectiveDialogTab = 'schedule' | 'automation' | 'rail';
type UnifiedEngineChoice = SchedulingMode | 'custom';

interface RailPointerDragState {
  kind: 'action' | 'divider';
  actionId?: FlashcardRailActionId;
  pointerId: number;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  clientX: number;
  clientY: number;
  /** True only after pointer travels >= 4px so normal clicks on buttons/separator stay crisp. */
  active: boolean;
  targetSlot: number;
  dividerDropSide: 'above' | 'below';
}

const RAIL_POINTER_DRAG_THRESHOLD_PX = 4;

const RAIL_ACTION_META: Readonly<
  Record<
    FlashcardRailActionId,
    {
      labelZh: string;
      shortZh: string;
      labelEn: string;
      shortEn: string;
      icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    }
  >
> = {
  flag: { labelZh: '五色标旗', shortZh: '标旗', labelEn: 'Color Flag', shortEn: 'Flag', icon: Flag },
  star: { labelZh: '星标收藏', shortZh: '收藏', labelEn: 'Star Favorite', shortEn: 'Star', icon: Star },
  notes: { labelZh: '知识点批注', shortZh: '批注', labelEn: 'Annotations', shortEn: 'Notes', icon: MessageSquare },
  mnemonic: { labelZh: '速记口诀', shortZh: '口诀', labelEn: 'Mnemonic Cue', shortEn: 'Cue', icon: Lightbulb },
  origin: { labelZh: '查看原知识卡', shortZh: '原卡', labelEn: 'Source Card', shortEn: 'Card', icon: BookOpen },
  mastery: { labelZh: '熟练度圆环 (1–5)', shortZh: '熟练', labelEn: 'Mastery Ring (1–5)', shortEn: 'Mastery', icon: Gauge },
  tags: { labelZh: '分组标签', shortZh: '标签', labelEn: 'Deck Tags', shortEn: 'Tags', icon: Tag },
  bury: { labelZh: '今天先跳过', shortZh: '跳过', labelEn: 'Skip Today', shortEn: 'Skip', icon: EyeOff },
  suspend: { labelZh: '暂停此闪卡', shortZh: '暂停', labelEn: 'Suspend Card', shortEn: 'Pause', icon: PauseCircle },
  edit: { labelZh: '编辑正文与挖空', shortZh: '编辑', labelEn: 'Edit Card', shortEn: 'Edit', icon: Edit3 },
  delete: { labelZh: '删除闪卡', shortZh: '删除', labelEn: 'Delete Card', shortEn: 'Del', icon: Trash2 },
};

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

const BUILTIN_EQUIVALENT_FORMULAS: Readonly<Record<SchedulingMode, string>> = {
  fsrs: 'max(0.5, 1.2 * pow(1.065, score))',
  cram: 'min(remainingHours * 0.32, 0.25 * pow(1.055, score))',
  long_term: 'max(0.5, 1.5 * pow(1.072, score))',
};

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

const ENGINE_PREVIEW_SCENARIOS = [
  {
    id: 'new_low',
    labelZh: '新学 / 刚记错',
    labelEn: 'New / Just missed',
    score: 20,
    reps: 1,
    lapses: 0,
    fsrsSteps: ['good'] as const,
  },
  {
    id: 'mid_steady',
    labelZh: '巩固中',
    labelEn: 'Consolidating',
    score: 55,
    reps: 4,
    lapses: 0,
    fsrsSteps: ['good', 'good', 'good'] as const,
  },
  {
    id: 'high_familiar',
    labelZh: '高分熟悉',
    labelEn: 'High fluency',
    score: 85,
    reps: 8,
    lapses: 0,
    fsrsSteps: ['good', 'good', 'easy', 'good', 'easy'] as const,
  },
  {
    id: 'leech_card',
    labelZh: '多次遗忘硬骨头',
    labelEn: 'Repeated lapses',
    score: 35,
    reps: 6,
    lapses: 3,
    fsrsSteps: ['good', 'again', 'good', 'again', 'good'] as const,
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

function buildSimulatedFsrsIntervalHours(
  steps: readonly ('again' | 'hard' | 'good' | 'easy')[],
  requestRetention: number,
): number {
  let nowMs = Date.UTC(2027, 0, 1, 9, 0, 0);
  let card = createInitialFsrsCard(new Date(nowMs));
  let lastIntervalHours = 0.5;
  for (let i = 0; i < steps.length; i += 1) {
    const nextCard = applyFsrsGrade(card, steps[i], new Date(nowMs), requestRetention);
    let dueMs = nextCard.due.getTime();
    if (i === 0 && steps[i] === 'easy') {
      dueMs = Math.min(dueMs, nowMs + 4 * 86_400_000);
    }
    lastIntervalHours = Math.max(3 / 60, (dueMs - nowMs) / 3_600_000);
    card = nextCard;
    nowMs = Math.max(nowMs + 60_000, dueMs);
  }
  return lastIntervalHours;
}

function buildSimulatedCardForSchedule(
  score: number,
  reps: number,
  lapses: number,
): StoredFsrsCard {
  const initCard = createInitialFsrsCard(new Date(Date.UTC(2027, 0, 1, 9, 0, 0)));
  return {
    id: 'preview:sim',
    courseId: 'preview',
    cardType: 'concept',
    refId: 'sim',
    conceptId: 'sim',
    title: 'Preview',
    frontHtml: '',
    backHtml: '',
    dueAt: Date.UTC(2027, 0, 1, 9, 0, 0),
    reps,
    lapses,
    memoryScore: Math.max(0, score - 22),
    cardJson: serializeCard(initCard),
    updatedAt: '',
  };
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
  const resolveDialogTab = (rawTab: SettingsDialogTab): EffectiveDialogTab =>
    rawTab === 'automation' ? 'automation' : rawTab === 'rail' ? 'rail' : 'schedule';

  const [tab, setTab] = useState<EffectiveDialogTab>(() => resolveDialogTab(initialTab));
  const [pointerDrag, setPointerDrag] = useState<RailPointerDragState | null>(null);
  const pointerDragRef = useRef<RailPointerDragState | null>(null);
  const railRowElsRef = useRef<Map<FlashcardRailActionId, HTMLDivElement>>(new Map());
  const railDividerElRef = useRef<HTMLDivElement | null>(null);
  const [formulaDraft, setFormulaDraft] = useState(
    deckSettings.customFormula?.trim() || BUILTIN_EQUIVALENT_FORMULAS.cram,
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

  const currentMode: SchedulingMode = deckSettings.schedulingMode ?? 'fsrs';
  const activeEngine: UnifiedEngineChoice = deckSettings.customFormulaEnabled
    ? 'custom'
    : currentMode;

  const prevOpenRef = useRef(false);
  const learningStepsKey = (deckSettings.learningStepsMinutes ?? [1, 10]).join(', ');

  // Edge-triggered open reset: ONLY initialize active tab when opening (false -> true).
  // Never re-run on `deckSettings` updates (e.g. dragging/clicking rail items) so the active tab never jumps!
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setTab(resolveDialogTab(initialTab));
      setFormulaNotice(null);
      pointerDragRef.current = null;
      setPointerDrag(null);
    } else if (!open && prevOpenRef.current) {
      pointerDragRef.current = null;
      setPointerDrag(null);
    }
    prevOpenRef.current = open;
  }, [open, initialTab]);

  // Ensure transient pointer drag never leaks when closing dialog or switching away from the rail tab
  useEffect(() => {
    if (!open || tab !== 'rail') {
      if (pointerDragRef.current !== null) {
        pointerDragRef.current = null;
        setPointerDrag(null);
      }
    }
  }, [open, tab]);

  // Separate draft synchronization keyed by primitive string values (never mutates `tab`)
  useEffect(() => {
    const existingFormula = deckSettings.customFormula?.trim();
    setFormulaDraft(existingFormula || BUILTIN_EQUIVALENT_FORMULAS[deckSettings.schedulingMode ?? 'cram']);
    setStepsDraft(learningStepsKey);
  }, [deckSettings.customFormula, deckSettings.schedulingMode, learningStepsKey]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        if (getTopPopoverLayerId()) return;
        // Yield Escape to any nested/topmost dialog (e.g. PageInfoButton guide) mounted above DeckSettingsDialog
        if (typeof document !== 'undefined') {
          if (document.querySelector('[data-page-info-dialog="true"]')) return;
          const openDialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
          const topmostDialog =
            openDialogs.length > 0 ? openDialogs[openDialogs.length - 1] : null;
          if (
            topmostDialog &&
            topmostDialog.getAttribute('data-testid') !== 'deck-settings-dialog'
          ) {
            return;
          }
        }
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const examDateTimePresets = useMemo(
    () => buildDefaultExamDateTimePresets(isEn),
    [isEn],
  );

  const trimmedFormula = formulaDraft.trim();
  const formulaValidation = useMemo(() => {
    if (!trimmedFormula) {
      return { ok: false as const, error: isEn ? 'Formula cannot be empty.' : '公式不能为空，请点选下方模板或恢复默认表达式。' };
    }
    return validateCustomFormulaSandbox(trimmedFormula);
  }, [trimmedFormula, isEn]);

  const formulaIsDirty =
    activeEngine === 'custom' &&
    trimmedFormula !== (deckSettings.customFormula ?? '').trim();

  // Real remaining hours (falls back to 72h for dry-run illustration when no exam date set)
  const previewRemainingHours = useMemo(() => {
    if (examDateTime) {
      const rem = getRemainingHoursUntilExam(examDateTime, Date.now());
      if (rem !== null && rem > 0.5) return Math.round(rem * 10) / 10;
    }
    return 72;
  }, [examDateTime]);

  const hasLiveExamRemaining = Boolean(
    examDateTime && (getRemainingHoursUntilExam(examDateTime, Date.now()) ?? 0) > 0.5,
  );

  // Live dry-run preview rows for ALL 4 engine choices (never blank!)
  const enginePreviewRows = useMemo(() => {
    const nowMs = Date.now();
    const previewExamIso =
      hasLiveExamRemaining && examDateTime
        ? examDateTime
        : new Date(nowMs + previewRemainingHours * 3_600_000).toISOString();

    return ENGINE_PREVIEW_SCENARIOS.map((sc) => {
      if (activeEngine === 'fsrs') {
        const hours = buildSimulatedFsrsIntervalHours(sc.fsrsSteps, deckSettings.requestRetention);
        return { ...sc, hours, ok: true };
      }
      if (activeEngine === 'custom') {
        if (!trimmedFormula || !formulaValidation.ok) {
          return { ...sc, hours: null, ok: false };
        }
        const res = evaluateSafeSrsFormulaHours(trimmedFormula, {
          score: sc.score,
          reps: sc.reps,
          lapses: sc.lapses,
          remainingHours: previewRemainingHours,
        });
        return {
          ...sc,
          hours: res.ok && typeof res.hours === 'number' ? res.hours : null,
          ok: res.ok,
        };
      }
      // Built-in cram / long_term real scheduler dry-run
      const simCard = buildSimulatedCardForSchedule(sc.score, sc.reps, sc.lapses);
      const out = computeAdaptiveSchedule({
        card: simCard,
        grade: 'good',
        mode: activeEngine,
        nowMs,
        requestRetention: deckSettings.requestRetention,
        examDateTime: activeEngine === 'cram' ? previewExamIso : undefined,
        customFormulaEnabled: false,
      });
      return { ...sc, hours: out.intervalHours, ok: true };
    });
  }, [
    activeEngine,
    deckSettings.requestRetention,
    examDateTime,
    formulaValidation.ok,
    hasLiveExamRemaining,
    previewRemainingHours,
    trimmedFormula,
  ]);

  const customRuleCount = useMemo(
    () => automationRules.filter((r) => !r.builtIn).length,
    [automationRules],
  );

  const railLayout = useMemo(
    () => normalizeFlashcardRailLayout(deckSettings.railLayout),
    [deckSettings.railLayout],
  );
  const railBuckets = useMemo(() => resolveVisibleRailBuckets(railLayout), [railLayout]);
  const railDockPosition: FlashcardRailDockPosition = railLayout.dockPosition ?? 'right';
  const railExpandMode: FlashcardRailExpandMode = railLayout.expandMode ?? 'single';
  const isRailHorizontal = railDockPosition === 'top' || railDockPosition === 'bottom';
  const railVerticalStyle: FlashcardVerticalRailStyle =
    railLayout.verticalStyle ?? (railExpandMode === 'split' ? 'circle-staggered' : 'circle-single');
  const railHorizontalStyle: FlashcardHorizontalRailStyle =
    railLayout.horizontalStyle ?? 'rect-ribbon';
  const railIconShape: FlashcardRailIconShape = railLayout.iconShape ?? 'square';
  const isActiveStyleIconStrip = isRailHorizontal
    ? railHorizontalStyle === 'icon-strip'
    : railVerticalStyle === 'icon-strip';

  const commitRailLayout = (next: FlashcardRailLayoutConfig) => {
    const normalized = normalizeFlashcardRailLayout(next);
    void onSaveDeckSettings({
      ...deckSettings,
      railLayout: normalized,
    });
  };

  const railLayoutRef = useRef(railLayout);
  railLayoutRef.current = railLayout;
  const commitRailLayoutRef = useRef(commitRailLayout);
  commitRailLayoutRef.current = commitRailLayout;

  const toggleRailActionVisible = (id: FlashcardRailActionId) => {
    const hiddenSet = new Set(railLayout.hiddenIds);
    if (hiddenSet.has(id)) hiddenSet.delete(id);
    else hiddenSet.add(id);
    commitRailLayout({
      ...railLayout,
      hiddenIds: Array.from(hiddenSet),
    });
  };

  const moveRailActionBy = (id: FlashcardRailActionId, delta: -1 | 1) => {
    const idx = railLayout.order.indexOf(id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= railLayout.order.length) return;
    const nextOrder = [...railLayout.order];
    [nextOrder[idx], nextOrder[targetIdx]] = [nextOrder[targetIdx], nextOrder[idx]];
    commitRailLayout({
      ...railLayout,
      order: nextOrder,
    });
  };

  const moveRailDividerTo = (slotIndex: number) => {
    const clamped = Math.max(0, Math.min(railLayout.order.length, slotIndex));
    if (clamped === railLayout.moreDividerIndex) return;
    commitRailLayout({
      ...railLayout,
      moreDividerIndex: clamped,
    });
  };

  const computeRailPointerTarget = (
    clientY: number,
  ): { targetSlot: number; dividerDropSide: 'above' | 'below' } => {
    const currentLayout = railLayoutRef.current;
    let targetSlot = currentLayout.order.length;
    for (let i = 0; i < currentLayout.order.length; i += 1) {
      const rowEl = railRowElsRef.current.get(currentLayout.order[i]);
      if (!rowEl) continue;
      const rect = rowEl.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        targetSlot = i;
        break;
      }
    }
    let dividerDropSide: 'above' | 'below' = 'above';
    const dividerEl = railDividerElRef.current;
    if (dividerEl) {
      const dRect = dividerEl.getBoundingClientRect();
      dividerDropSide = clientY <= dRect.top + dRect.height / 2 ? 'above' : 'below';
    }
    return { targetSlot, dividerDropSide };
  };

  const startRailPointerDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    kind: 'action' | 'divider',
    actionId?: FlashcardRailActionId,
  ) => {
    // Only primary mouse button or touch/pen; never hijack interactive child buttons (eye / arrows)
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button')) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const currentLayout = railLayoutRef.current;
    const initialSlot =
      kind === 'divider'
        ? currentLayout.moreDividerIndex
        : Math.max(0, actionId ? currentLayout.order.indexOf(actionId) : 0);

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore if capture is unsupported in synthetic environments
    }

    const initialState: RailPointerDragState = {
      kind,
      actionId,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
      width: rect.width,
      height: rect.height,
      clientX: e.clientX,
      clientY: e.clientY,
      active: false,
      targetSlot: initialSlot,
      dividerDropSide: 'above',
    };
    pointerDragRef.current = initialState;
    setPointerDrag(initialState);
  };

  const isTrackingPointerDrag = pointerDrag !== null;
  const isPointerDragActive = Boolean(pointerDrag?.active);

  useEffect(() => {
    if (!isTrackingPointerDrag) return;

    const handleMove = (ev: PointerEvent) => {
      const current = pointerDragRef.current;
      if (!current || ev.pointerId !== current.pointerId) return;
      const dist = Math.hypot(ev.clientX - current.startX, ev.clientY - current.startY);
      const nowActive = current.active || dist >= RAIL_POINTER_DRAG_THRESHOLD_PX;
      if (!nowActive) return;

      const { targetSlot, dividerDropSide } = computeRailPointerTarget(ev.clientY);
      const nextState: RailPointerDragState = {
        ...current,
        active: true,
        clientX: ev.clientX,
        clientY: ev.clientY,
        targetSlot,
        dividerDropSide,
      };
      pointerDragRef.current = nextState;
      setPointerDrag(nextState);
    };

    const finishDrag = (ev: PointerEvent, commit: boolean) => {
      const current = pointerDragRef.current;
      if (!current || ev.pointerId !== current.pointerId) return;
      pointerDragRef.current = null;
      setPointerDrag(null);

      if (!commit || !current.active) return;

      const currentLayout = railLayoutRef.current;
      if (current.kind === 'divider') {
        const clamped = Math.max(0, Math.min(currentLayout.order.length, current.targetSlot));
        if (clamped !== currentLayout.moreDividerIndex) {
          commitRailLayoutRef.current({
            ...currentLayout,
            moreDividerIndex: clamped,
          });
        }
        return;
      }

      if (current.actionId) {
        const fromIdx = currentLayout.order.indexOf(current.actionId);
        if (fromIdx === -1) return;
        const nextOrder = currentLayout.order.filter((id) => id !== current.actionId);
        const adjustedSlot =
          fromIdx < current.targetSlot ? current.targetSlot - 1 : current.targetSlot;
        const insertAt = Math.max(0, Math.min(nextOrder.length, adjustedSlot));
        nextOrder.splice(insertAt, 0, current.actionId);

        const wasInPinned = fromIdx < currentLayout.moreDividerIndex;
        const targetInPinned =
          current.targetSlot < currentLayout.moreDividerIndex ||
          (current.targetSlot === currentLayout.moreDividerIndex &&
            current.dividerDropSide === 'above');

        let nextDivider = currentLayout.moreDividerIndex;
        if (wasInPinned && !targetInPinned) {
          nextDivider = Math.max(0, nextDivider - 1);
        } else if (!wasInPinned && targetInPinned) {
          nextDivider = Math.min(nextOrder.length, nextDivider + 1);
        }

        const orderChanged = nextOrder.some((id, idx) => id !== currentLayout.order[idx]);
        if (orderChanged || nextDivider !== currentLayout.moreDividerIndex) {
          commitRailLayoutRef.current({
            ...currentLayout,
            order: nextOrder,
            moreDividerIndex: nextDivider,
          });
        }
      }
    };

    const handleUp = (ev: PointerEvent) => finishDrag(ev, true);
    const handleCancel = (ev: PointerEvent) => finishDrag(ev, false);
    const handleWindowBlur = () => {
      if (pointerDragRef.current === null) return;
      pointerDragRef.current = null;
      setPointerDrag(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [isTrackingPointerDrag]);

  useEffect(() => {
    if (!isPointerDragActive || typeof document === 'undefined') return;
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'grabbing';
    return () => {
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
    };
  }, [isPointerDragActive]);

  const dockPositionOptions = useMemo<readonly SegmentedControlItem<FlashcardRailDockPosition>[]>(
    () => [
      {
        id: 'left',
        label: isEn ? 'Left' : '左侧',
        icon: <PanelLeft className="h-3 w-3" strokeWidth={1.75} />,
        'data-testid': 'rail-dock-left',
      },
      {
        id: 'right',
        label: isEn ? 'Right' : '右侧',
        icon: <PanelRight className="h-3 w-3" strokeWidth={1.75} />,
        'data-testid': 'rail-dock-right',
      },
      {
        id: 'top',
        label: isEn ? 'Top Sticky' : '顶部粘滞',
        icon: <PanelTop className="h-3 w-3" strokeWidth={1.75} />,
        'data-testid': 'rail-dock-top',
      },
      {
        id: 'bottom',
        label: isEn ? 'Bottom Sticky' : '底部粘滞',
        icon: <PanelBottom className="h-3 w-3" strokeWidth={1.75} />,
        'data-testid': 'rail-dock-bottom',
      },
    ],
    [isEn],
  );

  const verticalStyleOptions = useMemo<readonly SegmentedControlItem<FlashcardVerticalRailStyle>[]>(
    () => [
      {
        id: 'circle-single',
        label: isEn ? 'Single Circle' : '圆形单列',
        'data-testid': 'rail-style-circle-single',
      },
      {
        id: 'circle-double',
        label: isEn ? '2-Col Aligned' : '圆形双列对齐',
        'data-testid': 'rail-style-circle-double',
      },
      {
        id: 'circle-staggered',
        label: isEn ? 'Honeycomb' : '圆形双列交错',
        'data-testid': 'rail-style-circle-staggered',
      },
      {
        id: 'compact-rect',
        label: isEn ? 'Compact Rect' : '紧凑矩形纵列',
        'data-testid': 'rail-style-compact-rect',
      },
      {
        id: 'icon-strip',
        label: isEn ? 'Icon Strip' : '极简纯图标',
        'data-testid': 'rail-style-vertical-icon-strip',
      },
    ],
    [isEn],
  );

  const horizontalStyleOptions = useMemo<
    readonly SegmentedControlItem<FlashcardHorizontalRailStyle>[]
  >(
    () => [
      {
        id: 'rect-ribbon',
        label: isEn ? 'Rect Ribbon' : '矩形单行工具条',
        'data-testid': 'rail-style-rect-ribbon',
      },
      {
        id: 'rect-double',
        label: isEn ? '2-Row Rect' : '矩形双行工具条',
        'data-testid': 'rail-style-rect-double',
      },
      {
        id: 'icon-strip',
        label: isEn ? 'Icon Strip' : '极简纯图标横条',
        'data-testid': 'rail-style-icon-strip',
      },
    ],
    [isEn],
  );

  const iconShapeOptions = useMemo<readonly SegmentedControlItem<FlashcardRailIconShape>[]>(
    () => [
      {
        id: 'square',
        label: isEn ? 'Square' : '方形极简',
        'data-testid': 'rail-icon-shape-square',
      },
      {
        id: 'circle',
        label: isEn ? 'Circle' : '圆形极简',
        'data-testid': 'rail-icon-shape-circle',
      },
    ],
    [isEn],
  );

  const deckSettingsTabGuides = useMemo<Record<EffectiveDialogTab, TabScopedInfoGuide>>(
    () => ({
      schedule: isEn
        ? {
            tabLabel: 'Strategy & Spacing Engine',
            what: 'Controls your study rhythm presets, active review spacing engine (Smart Curve, Exam Cram, Steady Score, or Custom Formula), exact exam countdown, quick-next gesture, and daily limits.',
            outcome:
              'Every card schedules at a pace matched to your exam timeline and target recall rate, with transparent next-interval previews before you review.',
            how: [
              'Pick a 1-click rhythm preset at the top to apply a balanced bundle immediately without hurting your existing memory history.',
              'Switch among the 4 spacing engines below and verify the 4-scenario live preview table to see exact next intervals.',
              'Need custom timing? Click "Customize from this rule" on a built-in engine or apply a starter template in Custom Formula Sandbox.',
              'Set your exact exam date & time and default quick-next rating, then expand Advanced Parameters only if you want fine-grained control.',
            ],
            tips: [
              'Switching engines or presets never deletes past review logs or memory stability.',
              'Custom formulas run safely offline and are clamped between 3 minutes and 365 days.',
            ],
          }
        : {
            tabLabel: '复习策略与间隔引擎',
            what: '统一管理顶部一键节奏预设、4 选 1 间隔计算引擎（含自定义公式试算）、精确开考倒计时、快捷切题动作与进阶调度上限。',
            outcome:
              '让每张闪卡按你的考期紧迫度与目标记住率精准安排回炉时间，调整前就能在实时试算表中看到 4 档明确间隔。',
            how: [
              '直接点选顶部「复习节奏预设」一键套用成熟方案，随时切换绝不损伤已有长期记忆记录。',
              '在「间隔计算引擎」中按需切换智能曲线、考前突击、稳健指数或自定义公式，并核对下方 4 档实时试算结果。',
              '想微调算法时，可点内置引擎上的「基于此公式派生自定义」或一键套用实战模板，告别空白手写。',
              '填写精确开考时间并选定快捷下一题默认评分；如需微调每日新卡上限或巩固步长，展开底部进阶参数即可。',
            ],
            tips: [
              '所有公式均在本地沙箱安全计算，间隔自动夹紧在 3 分钟～365 天之间。',
              '开考倒计时会实时联动「考前倒计时突击」与公式中的 remainingHours 变量。',
            ],
          },
      automation: isEn
        ? {
            tabLabel: 'Auto Tagging',
            what: 'Configures automatic flag and mastery reactions triggered when you repeatedly miss or effortlessly pass a card during review.',
            outcome:
              'Fragile cards surface automatically with high-visibility flags, while truly mastered cards clean up their warning flags without manual housekeeping.',
            how: [
              'Toggle individual built-in rules (R1–R4 start OFF by default so your manual flags stay untouched until you opt in).',
              'Tune trigger thresholds (N consecutive ratings or lapses) and pick the target flag color for each rule.',
              'Enable "Require distinct study days" on mastery cleanup rules so rapid same-day taps never clear a hard flag prematurely.',
              'Add up to 5 no-code custom rules at the bottom if your course needs extra tagging workflows.',
            ],
            tips: [
              'Undoing a rating automatically rolls back any flag or mastery change triggered by that step.',
              'Rules in the same priority group resolve cleanly without fighting each other.',
            ],
          }
        : {
            tabLabel: '条件自动标注',
            what: '设置在刷卡评分后自动执行的标旗、清旗与熟练度联动规则（如连错标红旗、连对自动解除加练或降档提醒）。',
            outcome:
              '反复卡壳的硬骨头自动浮出水面，真正攻克的卡片自动清理旧警示标旗，大幅减少手动维护标签的心智负担。',
            how: [
              '按需开启内置规则开关（涉及个人旗标的 R1–R4 默认关闭，绝不未经允许覆盖你的手动标记）。',
              '微调每条规则的连续触发次数（N）与目标旗色，匹配你自己的颜色习惯。',
              '在清除硬骨头或标熟规则中勾选「要求跨越不同学习日」，防止当天误连点过早清掉红旗。',
              '如需专属规则，点击底部「新增自定义规则」即可零代码创建最多 5 条个人规则。',
            ],
            tips: [
              '刷卡撤回上一题时，该步触发的自动标旗或熟练度变更会自动原子回滚。',
              '同优先级组内规则互斥生效，不会来回覆盖打架。',
            ],
          },
      rail: isEn
        ? {
            tabLabel: 'Interface & Rail',
            what: 'Customizes where the immersive flashcard action rail docks (Left, Right, Top Sticky, Bottom Sticky), its visual style (including Square/Circle minimal icon strips), visibility, and order.',
            outcome:
              'Keeps your most-used actions (Flag, Star, Notes, Mastery Ring, Edit) right under your thumb or pointer while hiding clutter into "More" or off-screen.',
            how: [
              'Choose Dock Position (Left/Right vertical rail or Top/Bottom sticky toolbar) and pick the layout style that fits your screen.',
              'When using Icon Strip (vertical or horizontal), switch between Square and Circle minimal icons and inspect the dual-state live preview.',
              'Click the eye button on any action to hide/show it, and drag rows (or use ↑/↓ arrows) to reorder.',
              'Drag the dashed divider (>-------<) up or down to decide how many actions stay pinned versus folded into "More".',
            ],
            tips: [
              'Click "Pin all (0 in More)" if you prefer every visible action reachable in one click without a More button.',
              'You can focus the dashed divider and press Up/Down/Home/End keys for keyboard-only adjustment.',
            ],
          }
        : {
            tabLabel: '界面与操作栏',
            what: '自定义沉浸刷卡时操作栏的停靠方位（左/右/顶部吸顶/底部浮坞）、视觉形态（含极简纯图标的方形/圆形切换）、按钮显隐与排序分界。',
            outcome:
              '把高频动作（标旗、收藏、批注、熟练度圆环、编辑）摆在最顺手的位置，把低频功能收进「更多」或彻底隐藏，让卡片视野最大化。',
            how: [
              '先选「停靠方位」（左右纵轨或上下粘滞横条），再挑选当前方位最顺眼的布局样式。',
              '选择「极简纯图标」样式后，可在下方「图标形状」一键切换方形极简或圆形极简，并直接在左侧双态预览区核对效果。',
              '点击右侧条目上的小眼睛控制显示/隐藏，直接按住拖拽或点上下箭头调整按钮顺序。',
              '上下拖动虚线分界条（>-------<）即可精准划定「常态直达」与「折叠到更多」的界线。',
            ],
            tips: [
              '想要所有可见按钮一触即达，直接点右上角「全部常态显示 (0 折叠)」，刷卡页将自动隐去「更多」按钮。',
              '选中虚线分界条后也可直接按键盘 ↑ / ↓ / Home / End 精细微调。',
            ],
          },
    }),
    [isEn],
  );

  // Clean 3-Tab Orthogonal Structure: Strategy & Spacing Engine | Auto Tagging | Interface & Rail
  const tabItems = useMemo<readonly UnderlineTabItem<EffectiveDialogTab>[]>(
    () => [
      {
        id: 'schedule',
        'data-testid': 'deck-settings-tab-schedule',
        icon: <Calendar className="h-3.5 w-3.5" strokeWidth={1.75} />,
        label: isEn ? 'Strategy & Spacing Engine' : '复习策略与间隔引擎',
      },
      {
        id: 'automation',
        'data-testid': 'deck-settings-tab-automation',
        icon: <Zap className="h-3.5 w-3.5" strokeWidth={1.75} />,
        label: isEn ? 'Auto Tagging' : '条件自动标注',
      },
      {
        id: 'rail',
        'data-testid': 'deck-settings-tab-rail',
        icon: <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />,
        label: isEn ? 'Interface & Rail' : '界面与操作栏',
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

  const currentQuickNext: QuickNextRating = deckSettings.quickNextRating ?? 'good';
  const examInputValue = toLocalDateTimeInputValue(examDateTime);
  const isLegacyDate = isLegacyDateOnlyExam(examDateTime);
  const remainingLabel = examDateTime
    ? formatRemainingExamTime(examDateTime, Date.now(), isEn)
    : '';

  const updateDeck = (patch: Partial<FsrsDeckSettings>) => {
    void onSaveDeckSettings({ ...deckSettings, ...patch });
  };

  const handleSelectEngine = (choice: UnifiedEngineChoice) => {
    setFormulaNotice(null);
    if (choice !== 'custom') {
      updateDeck({ schedulingMode: choice, customFormulaEnabled: false });
      return;
    }
    // Switching to Custom Formula: never start blank — seed from existing or active built-in equivalent
    const seedExpr =
      deckSettings.customFormula?.trim() ||
      trimmedFormula ||
      BUILTIN_EQUIVALENT_FORMULAS[currentMode];
    setFormulaDraft(seedExpr);
    const check = validateCustomFormulaSandbox(seedExpr);
    if (check.ok) {
      updateDeck({ customFormula: seedExpr, customFormulaEnabled: true });
    } else {
      const safeFallback = BUILTIN_EQUIVALENT_FORMULAS.cram;
      setFormulaDraft(safeFallback);
      updateDeck({ customFormula: safeFallback, customFormulaEnabled: true });
    }
  };

  const handleForkBuiltinFormula = (mode: SchedulingMode) => {
    const expr = BUILTIN_EQUIVALENT_FORMULAS[mode];
    setFormulaDraft(expr);
    setFormulaNotice(null);
    updateDeck({ customFormula: expr, customFormulaEnabled: true });
  };

  const handleSaveFormula = () => {
    setFormulaNotice(null);
    if (!trimmedFormula) {
      setFormulaNotice(
        isEn
          ? 'Choose a starter template or enter a valid formula before saving.'
          : '请先选择模板或输入有效公式再保存。',
      );
      return;
    }
    const check = validateCustomFormulaSandbox(trimmedFormula);
    if (!check.ok) {
      setFormulaNotice(check.error ?? (isEn ? 'Invalid formula.' : '公式语法校验未通过。'));
      return;
    }
    updateDeck({ customFormula: trimmedFormula, customFormulaEnabled: true });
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
      className="fixed inset-0 z-[var(--z-modal)] bg-black/45 backdrop-blur-[1.5px]"
      onClick={onClose}
    >
      <div
        data-testid="deck-settings-dialog-positioner"
        className="fixed inset-y-0 right-0 left-[var(--sk-left-sidebar-offset,0px)] flex items-center justify-center p-3 sm:p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isEn ? 'Review Settings & Automation' : '复习设置、策略与自动标注'}
          data-testid="deck-settings-dialog"
          data-modal-size="wide"
          data-modal-centering="workspace"
          className="flex w-[min(calc(100vw-var(--sk-left-sidebar-offset,0px)-2rem),58rem)] max-h-[88dvh] flex-col overflow-hidden rounded-2xl border border-border-strong bg-surface shadow-2xl"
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
              title={isEn ? 'Review Settings' : '复习设置'}
              tabGuides={deckSettingsTabGuides}
              activeTabKey={tab}
              summary={
                isEn
                  ? 'Unified flow from 1-click study presets to the active interval engine, auto-tagging rules, and customizable action rail.'
                  : '按当前页签分模块管理复习节奏与间隔引擎、条件自动标注规则，以及沉浸刷卡操作栏布局。'
              }
              steps={
                isEn
                  ? [
                      'Pick a quick preset at the top or tune the 4-in-1 Spacing Engine with live dry-run previews.',
                      'Configure automatic flagging & cleanup rules under Auto Tagging.',
                      'Customize rail docking, style (including Square/Circle icon strips), and button order under Interface & Rail.',
                    ]
                  : [
                      '在「复习策略与间隔引擎」中选择预设或切换 4 选 1 间隔算法，并实时核验试算间隔。',
                      '在「条件自动标注」中开启连错标旗或跨日连对清旗规则。',
                      '在「界面与操作栏」中自定义停靠方位、极简纯图标形状与按钮排序。',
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

        {/* C10 Standard 2-Tab UnderlineTabs */}
        <div className="shrink-0 border-b border-border bg-surface px-5 pt-1">
          <UnderlineTabs<EffectiveDialogTab>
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
              {/* Step 0: Quick Study Presets (Transparently drives Engine + Params below) */}
              {rhythmPresetsNode}

              {/* Step 1: Unified 4-in-1 Spacing Engine + Always-Visible Transparent Formula & Dry-Run Table */}
              <section className="space-y-3">
                <div>
                  <div className="font-semibold text-foreground">
                    {isEn
                      ? '1. Spacing & Interval Engine (4-in-1)'
                      : '1. 间隔计算引擎（当前生效算法 · 4 选 1）'}
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {isEn
                      ? 'Top presets select an engine automatically; switch freely below or inspect the live interval preview table.'
                      : '上方预设会自动为你选中推荐引擎；你也可以随时切换任意引擎，并在下方实时核验当前生效规则与试算间隔。'}
                  </p>
                </div>

                {/* Symmetric 2x2 Engine Matrix (C1 Balance) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      {
                        id: 'fsrs' as const,
                        zhTitle: '智能记忆曲线（推荐）',
                        enTitle: 'Smart Memory Curve (Recommended)',
                        zhDesc: '自适应拟合每张卡遗忘速度，首日「简单」≤4 天封顶防遗漏',
                        enDesc: 'Adaptive per-card forgetting curve with Day-1 Easy capped at 4d',
                      },
                      {
                        id: 'cram' as const,
                        zhTitle: '考前倒计时突击',
                        enTitle: 'Exam Countdown Cram',
                        zhDesc: '按距开考剩余小时自动加密间隔，附考前 30 分钟防扎堆保护',
                        enDesc: 'Compresses intervals dynamically by hours until exam (anti-pileup)',
                      },
                      {
                        id: 'long_term' as const,
                        zhTitle: '稳健长效指数',
                        enTitle: 'Steady Long-Term Score',
                        zhDesc: '按连续记忆分固定指数阶梯拉长间隔，节奏稳定可预测',
                        enDesc: 'Predictable score-based exponential interval growth',
                      },
                      {
                        id: 'custom' as const,
                        zhTitle: '自定义公式沙箱',
                        enTitle: 'Custom Formula Sandbox',
                        zhDesc: '用安全数学表达式完全掌控间隔算法，实时试算所见即所得',
                        enDesc: 'Full control via safe math expression with live dry-run table',
                      },
                    ] as const
                  ).map((item) => {
                    const active = activeEngine === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`deck-mode-${item.id}`}
                        onClick={() => handleSelectEngine(item.id)}
                        className={cn(
                          'rounded-xl border p-3 text-left transition-colors cursor-pointer space-y-1',
                          active
                            ? 'border-primary bg-primary-soft/45 ring-1 ring-primary/30'
                            : 'border-border bg-surface hover:border-border-strong',
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                            {item.id === 'custom' && (
                              <Code2 className="h-3.5 w-3.5 text-primary shrink-0" strokeWidth={1.75} />
                            )}
                            <span>{isEn ? item.enTitle : item.zhTitle}</span>
                          </span>
                          {active && <Check className="h-3.5 w-3.5 text-primary shrink-0" strokeWidth={2} />}
                        </div>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                          {isEn ? item.enDesc : item.zhDesc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {/* Always-Visible Active Engine Rule / Formula Transparency & Live Dry-Run Panel */}
                <div
                  data-testid="deck-active-engine-preview"
                  className="border-l-2 border-primary/45 bg-surface-subtle/40 pl-3.5 pr-3 py-3 space-y-3"
                >
                  {activeEngine !== 'custom' ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground">
                          <FlaskConical className="h-3.5 w-3.5 text-primary shrink-0" strokeWidth={1.75} />
                          <span>
                            {activeEngine === 'fsrs'
                              ? isEn
                                ? `Active Rule: Adaptive Memory Curve (Target Retention ${Math.round(deckSettings.requestRetention * 100)}%)`
                                : `当前生效规则：智能记忆曲线（目标记住率 ${Math.round(deckSettings.requestRetention * 100)}%）`
                              : activeEngine === 'cram'
                                ? isEn
                                  ? 'Active Built-In Formula: Exam Countdown Cram'
                                  : '当前生效内置公式：考前倒计时突击'
                                : isEn
                                  ? 'Active Built-In Formula: Steady Long-Term Score'
                                  : '当前生效内置公式：稳健长效指数'}
                          </span>
                        </span>
                        <Button
                          type="button"
                          size="2xs"
                          variant="outline"
                          data-testid="deck-fork-builtin-formula-btn"
                          onClick={() => handleForkBuiltinFormula(activeEngine)}
                        >
                          <Code2 className="h-3 w-3" strokeWidth={1.75} />
                          {isEn ? 'Customize from this rule' : '基于此公式派生自定义'}
                        </Button>
                      </div>

                      <div className="rounded-md border border-border/80 bg-surface px-2.5 py-1.5 font-mono text-[11px] text-foreground/90 overflow-x-auto sk-no-scrollbar">
                        {activeEngine === 'fsrs'
                          ? `R(t) = (1 + t / (9·S))⁻¹  |  target = ${Math.round(deckSettings.requestRetention * 100)}%  |  day1_easy <= 4d`
                          : BUILTIN_EQUIVALENT_FORMULAS[activeEngine]}
                      </div>
                    </div>
                  ) : (
                    /* Custom Formula Sandbox Editor (Pre-filled, never blank placeholder!) */
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground">
                          <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" strokeWidth={1.75} />
                          <span>
                            {isEn ? 'Custom Interval Expression (Hours)' : '当前生效自定义公式（输出单位：小时）'}
                          </span>
                        </span>
                        {formulaIsDirty && (
                          <span
                            data-testid="deck-custom-formula-dirty"
                            className="text-[10.5px] font-medium text-sem-warn"
                          >
                            {isEn ? 'Unsaved changes' : '有未保存修改'}
                          </span>
                        )}
                      </div>

                      {/* 1-Click Starter Templates */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10.5px] text-muted-foreground">
                          {isEn ? 'Quick templates:' : '套用实战模板：'}
                        </span>
                        {FORMULA_TEMPLATES.map((tpl) => {
                          const selected = trimmedFormula === tpl.expr;
                          return (
                            <button
                              key={tpl.id}
                              type="button"
                              data-testid={`formula-template-${tpl.id}`}
                              title={isEn ? tpl.descEn : tpl.descZh}
                              onClick={() => {
                                setFormulaDraft(tpl.expr);
                                setFormulaNotice(null);
                              }}
                              className={cn(
                                'rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
                                selected
                                  ? 'border-primary bg-primary-soft/65 text-primary'
                                  : 'border-border bg-surface text-foreground hover:border-primary/45',
                              )}
                            >
                              {isEn ? tpl.titleEn : tpl.titleZh}
                            </button>
                          );
                        })}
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
                        className="w-full rounded-lg border border-border-strong bg-surface p-2 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                      />

                      {(formulaNotice || !formulaValidation.ok) && (
                        <div
                          data-testid="deck-custom-formula-error"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-sem-core/40 bg-sem-core-soft/50 px-2.5 py-1 text-[11px] text-sem-core"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                          <span>{formulaNotice || (!formulaValidation.ok ? formulaValidation.error : '')}</span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1">
                          {FORMULA_VARS_META.map((v) => (
                            <button
                              key={v.name}
                              type="button"
                              title={isEn ? v.labelEn : v.labelZh}
                              onClick={() =>
                                setFormulaDraft((prev) => (prev ? `${prev} ${v.name}` : v.name))
                              }
                              className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10.5px] text-foreground hover:border-primary/45 hover:text-primary cursor-pointer"
                            >
                              {v.name}
                            </button>
                          ))}
                          {FORMULA_FUNCTIONS_META.slice(0, 4).map((fn) => (
                            <button
                              key={fn.name}
                              type="button"
                              title={isEn ? fn.labelEn : fn.labelZh}
                              onClick={() =>
                                setFormulaDraft((prev) => (prev ? `${prev} ${fn.syntax}` : fn.syntax))
                              }
                              className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground hover:border-primary/45 hover:text-primary cursor-pointer"
                            >
                              {fn.syntax}
                            </button>
                          ))}
                        </div>
                        <Button
                          type="button"
                          size="xs"
                          variant="default"
                          data-testid="deck-custom-formula-save-btn"
                          disabled={!formulaValidation.ok}
                          onClick={handleSaveFormula}
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                          {isEn ? 'Apply Formula' : '校验并生效'}
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Always-Available Live 4-Scenario Dry-Run Preview Table */}
                  <div
                    data-testid="deck-formula-sandbox-preview"
                    className="border-t border-border/70 pt-2.5 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
                      <span className="font-medium text-foreground/90">
                        {isEn
                          ? 'Live Next-Interval Preview (when rated "Good")'
                          : '实时间隔试算预览（以当前引擎评「良好」为例）'}
                      </span>
                      <span className="font-mono tabular-nums">
                        {hasLiveExamRemaining
                          ? isEn
                            ? `Using live exam countdown (${previewRemainingHours}h left)`
                            : `按当前开考倒计时（余 ${previewRemainingHours} 小时）`
                          : isEn
                            ? `Assuming ${previewRemainingHours}h until exam`
                            : `假设距考 ${previewRemainingHours} 小时`}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {enginePreviewRows.map((row) => (
                        <div
                          key={row.id}
                          className="rounded-lg border border-border/75 bg-surface px-2.5 py-1.5 space-y-0.5"
                        >
                          <div className="truncate text-[10.5px] text-muted-foreground">
                            {isEn ? row.labelEn : row.labelZh}
                          </div>
                          <div className="font-mono text-xs font-semibold text-primary tabular-nums">
                            {row.ok && typeof row.hours === 'number'
                              ? formatPreviewHours(row.hours, isEn)
                              : '—'}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* Step 2: Exact Exam Date & Time Picker */}
              {showExamControls && (
                <section className="border-t border-border/75 pt-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-foreground">
                        {isEn ? '2. Exact Exam Date & Time' : '2. 精确开考时间（小时级自适应）'}
                      </span>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {isEn
                          ? 'Feeds Exam Countdown Cram and the formula variable remainingHours.'
                          : '直接驱动「考前倒计时突击」加密节奏与公式中的 remainingHours。'}
                      </p>
                    </div>
                    {remainingLabel && (
                      <span className="rounded-full border border-primary/30 bg-primary-soft/45 px-2 py-0.5 font-mono text-[10.5px] font-medium text-primary">
                        {remainingLabel}
                      </span>
                    )}
                  </div>

                  <UnifiedDateTimePicker
                    mode="datetime"
                    size="sm"
                    data-testid="deck-exam-datetime-input"
                    value={examInputValue}
                    onChange={(nextVal) => void onSaveExamDateTime(nextVal)}
                    presets={examDateTimePresets}
                    placeholder={isEn ? 'Select exam date & time' : '选择精确开考日期与时间'}
                    ariaLabel={isEn ? 'Exact exam date and time' : '精确开考日期与时间'}
                    className="w-full max-w-sm"
                  />

                  {isLegacyDate && (
                    <p className="text-[11px] text-sem-warn">
                      {isEn
                        ? 'Defaulting to 09:00 · update exact time for afternoon/evening exams.'
                        : '默认 09:00 · 下午/晚场请修改精确开考时间。'}
                    </p>
                  )}
                </section>
              )}

              {/* Step 3: Quick-Next Action Binding */}
              <section className="border-t border-border/75 pt-4 space-y-2.5">
                <div>
                  <div className="font-semibold text-foreground">
                    {isEn
                      ? `${showExamControls ? '3' : '2'}. Quick-Next Card Action (→ / J / Swipe Left)`
                      : `${showExamControls ? '3' : '2'}. 快捷切下一题默认动作（→ / J / 左滑）`}
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {isEn
                      ? 'Applied automatically when moving to the next card directly. Going back (← / K / swipe right) clears this rating (up to 5 steps).'
                      : '直接切到下一题时自动按此选项记录熟练度（默认「良好」）；切回上一题时自动撤销该标记（最多回溯 5 步）。'}
                  </p>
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

              {/* Step 4: Progressive Disclosure Advanced Scheduling Parameters */}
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
                    <UnifiedSelect<SrsRuleTriggerKind>
                      size="sm"
                      ariaLabel={isEn ? 'Automation rule trigger' : '自动标注触发条件'}
                      value={newRuleTrigger}
                      onChange={setNewRuleTrigger}
                      preferredPopoverWidth={240}
                      options={(Object.keys(TRIGGER_LABELS) as SrsRuleTriggerKind[]).map((k) => ({
                        value: k,
                        label: isEn ? TRIGGER_LABELS[k].en : TRIGGER_LABELS[k].zh,
                      }))}
                    />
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

          {tab === 'rail' && (() => {
            const activePreviewStyle = isRailHorizontal ? railHorizontalStyle : railVerticalStyle;
            const effectivePreviewExpand = deriveExpandModeFromRailStyle(
              railDockPosition,
              railVerticalStyle,
              railHorizontalStyle,
            );
            const collapsedSplit = resolveRailTrackSplit({
              pinnedIds: railBuckets.pinned,
              moreIds: railBuckets.more,
              moreOpen: false,
              dockPosition: railDockPosition,
              expandMode: effectivePreviewExpand,
            });
            const expandedSplit = resolveRailTrackSplit({
              pinnedIds: railBuckets.pinned,
              moreIds: railBuckets.more,
              moreOpen: true,
              dockPosition: railDockPosition,
              expandMode: effectivePreviewExpand,
            });
            const isPreviewVertRect = !isRailHorizontal && railVerticalStyle === 'compact-rect';
            const isPreviewVertIconStrip = !isRailHorizontal && railVerticalStyle === 'icon-strip';
            const isPreviewStaggered =
              !isRailHorizontal && railVerticalStyle === 'circle-staggered';
            const isPreviewIconStrip = isRailHorizontal && railHorizontalStyle === 'icon-strip';
            const previewIconRadiusClass =
              railIconShape === 'circle' ? 'rounded-full' : 'rounded-[5px]';

            const renderPreviewCircleBtn = (id: FlashcardRailActionId, subtle = false) => {
              const Icon = RAIL_ACTION_META[id].icon;
              return (
                <div key={id} className="flex flex-col items-center gap-[1px] shrink-0">
                  <span
                    className={cn(
                      'inline-flex h-4 w-4 items-center justify-center rounded-full border border-border/80 text-foreground',
                      subtle ? 'bg-surface-subtle/60' : 'bg-surface',
                    )}
                  >
                    <Icon className="h-2 w-2" strokeWidth={1.75} />
                  </span>
                  <span className="max-w-[24px] truncate text-[7px] leading-none text-muted-foreground">
                    {isEn ? RAIL_ACTION_META[id].shortEn : RAIL_ACTION_META[id].shortZh}
                  </span>
                </div>
              );
            };

            const renderPreviewVertIconBtn = (id: FlashcardRailActionId, subtle = false) => {
              const Icon = RAIL_ACTION_META[id].icon;
              return (
                <div
                  key={id}
                  className={cn(
                    'inline-flex h-4 w-4 shrink-0 items-center justify-center border border-border/80 text-foreground',
                    previewIconRadiusClass,
                    subtle ? 'bg-surface-subtle/60 text-muted-foreground' : 'bg-surface',
                  )}
                >
                  <Icon className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                </div>
              );
            };

            const renderPreviewVertRectBtn = (id: FlashcardRailActionId, subtle = false) => {
              const Icon = RAIL_ACTION_META[id].icon;
              return (
                <div
                  key={id}
                  className={cn(
                    'inline-flex h-4 w-[48px] shrink-0 items-center justify-start gap-1 rounded border border-border/80 px-1 text-[7.5px] leading-none text-foreground',
                    subtle ? 'bg-surface-subtle/60 text-muted-foreground' : 'bg-surface',
                  )}
                >
                  <Icon className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                  <span className="truncate">
                    {isEn ? RAIL_ACTION_META[id].shortEn : RAIL_ACTION_META[id].shortZh}
                  </span>
                </div>
              );
            };

            const renderPreviewHorizRectBtn = (id: FlashcardRailActionId, subtle = false) => {
              const Icon = RAIL_ACTION_META[id].icon;
              return (
                <div
                  key={id}
                  className={cn(
                    'inline-flex h-4 shrink-0 items-center justify-center border border-border/80 text-[7.5px] leading-none text-foreground',
                    isPreviewIconStrip
                      ? cn('w-4 px-0', previewIconRadiusClass)
                      : 'gap-0.5 rounded px-1',
                    subtle ? 'bg-surface-subtle/60 text-muted-foreground' : 'bg-surface',
                  )}
                >
                  <Icon className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                  {!isPreviewIconStrip && (
                    <span className="whitespace-nowrap">
                      {isEn ? RAIL_ACTION_META[id].shortEn : RAIL_ACTION_META[id].shortZh}
                    </span>
                  )}
                </div>
              );
            };

            const renderPreviewUndo = (
              mode: 'vertical-circle' | 'vertical-rect' | 'vertical-icon-strip' | 'horizontal-rect',
            ) => {
              if (mode === 'vertical-icon-strip') {
                return (
                  <div
                    className={cn(
                      'mt-1 inline-flex h-4 w-4 shrink-0 items-center justify-center border border-border/80 bg-surface text-muted-foreground',
                      previewIconRadiusClass,
                    )}
                  >
                    <RotateCcw className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                  </div>
                );
              }
              if (mode === 'vertical-rect') {
                return (
                  <div className="mt-1 inline-flex h-4 w-[48px] shrink-0 items-center justify-start gap-1 rounded border border-border/80 bg-surface px-1 text-[7.5px] leading-none text-muted-foreground">
                    <RotateCcw className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                    <span>{isEn ? 'Undo' : '撤回'}</span>
                  </div>
                );
              }
              if (mode === 'horizontal-rect') {
                return (
                  <div
                    className={cn(
                      'inline-flex h-4 shrink-0 items-center justify-center border border-border/80 bg-surface text-[7.5px] leading-none text-muted-foreground',
                      isPreviewIconStrip
                        ? cn('w-4 px-0', previewIconRadiusClass)
                        : 'gap-0.5 rounded px-1',
                    )}
                  >
                    <RotateCcw className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                    {!isPreviewIconStrip && <span>{isEn ? 'Undo' : '撤回'}</span>}
                  </div>
                );
              }
              return (
                <div className="mt-1 flex shrink-0 flex-col items-center gap-[1px]">
                  <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-border/80 bg-surface text-muted-foreground">
                    <RotateCcw className="h-2 w-2" strokeWidth={1.75} />
                  </span>
                  <span className="text-[7px] leading-none text-muted-foreground">
                    {isEn ? 'Undo' : '撤回'}
                  </span>
                </div>
              );
            };

            const renderPreviewStateCard = (mode: 'collapsed' | 'expanded') => {
              const isExpanded = mode === 'expanded';
              const splitInfo = isExpanded ? expandedSplit : collapsedSplit;
              const isEmpty = railBuckets.pinned.length === 0 && railBuckets.more.length === 0;
              const renderVertItem = isPreviewVertIconStrip
                ? renderPreviewVertIconBtn
                : isPreviewVertRect
                  ? renderPreviewVertRectBtn
                  : renderPreviewCircleBtn;

              const miniCardSkeleton = (
                <div
                  aria-hidden="true"
                  className={cn(
                    'flex flex-col justify-between rounded-md border border-border/75 bg-surface-subtle/40 p-2',
                    isRailHorizontal ? 'w-full h-11' : 'flex-1 min-w-[44px] min-h-[82px] self-stretch',
                  )}
                >
                  <div className="space-y-1">
                    <div className="h-1.5 w-2/3 rounded-full bg-border-strong/60" />
                    <div className="h-1 w-full rounded-full bg-border/70" />
                    {!isRailHorizontal && (
                      <div className="h-1 w-4/5 rounded-full bg-border/55" />
                    )}
                  </div>
                  <div className="h-1 w-1/2 rounded-full bg-primary/25" />
                </div>
              );

              const railPreviewCluster = isEmpty ? (
                <span className="py-2 text-center text-[9.5px] text-muted-foreground">
                  {isEn ? 'All hidden' : '已全隐藏'}
                </span>
              ) : isRailHorizontal ? (
                <div
                  className={cn(
                    'flex w-full flex-col items-center gap-1 rounded-md px-1.5 py-1',
                    railDockPosition === 'top'
                      ? 'border-b border-border/70 bg-background/85'
                      : 'rounded-lg border border-border-strong/75 bg-surface shadow-xs',
                  )}
                >
                  {railDockPosition === 'top' && (
                    <div className="flex w-full items-center justify-between gap-1 opacity-75">
                      <span className="h-1 w-8 rounded-full bg-border-strong/70" />
                      <span className="h-1 w-12 rounded-full bg-primary/45" />
                      <span className="h-1 w-6 rounded-full bg-border-strong/70" />
                    </div>
                  )}
                  {railDockPosition === 'bottom' && (
                    <div className="grid w-full grid-cols-4 gap-0.5">
                      <span className="h-2 rounded bg-sem-core-soft/75" />
                      <span className="h-2 rounded bg-sem-warn-soft/75" />
                      <span className="h-2 rounded bg-sem-ok-soft/85" />
                      <span className="h-2 rounded bg-primary-soft/75" />
                    </div>
                  )}
                  {splitInfo.isSplitActive ? (
                    <div className="flex w-full min-w-0 flex-col items-center gap-1">
                      {splitInfo.primaryIds.length > 0 && (
                        <div className="flex w-full flex-wrap items-center justify-center gap-1">
                          {splitInfo.primaryIds.map((id) => renderPreviewHorizRectBtn(id))}
                          {renderPreviewUndo('horizontal-rect')}
                        </div>
                      )}
                      <div className="flex w-full flex-wrap items-center justify-center gap-1">
                        {splitInfo.secondaryIds.map((id) =>
                          renderPreviewHorizRectBtn(id, !splitInfo.splitFromPinned),
                        )}
                        {!splitInfo.splitFromPinned && (
                          <div
                            className={cn(
                              'inline-flex h-4 shrink-0 items-center justify-center border border-border-strong bg-surface-subtle text-[7.5px] leading-none text-muted-foreground',
                              isPreviewIconStrip
                                ? cn('w-4 px-0', previewIconRadiusClass)
                                : 'gap-0.5 rounded px-1',
                            )}
                          >
                            <ChevronUp className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {!isPreviewIconStrip && <span>{isEn ? 'Fold' : '收起'}</span>}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex w-full min-w-0 flex-wrap items-center justify-center gap-1">
                      {railBuckets.pinned.map((id) => renderPreviewHorizRectBtn(id))}
                      {railBuckets.more.length > 0 && !isExpanded && (
                        <div
                          className={cn(
                            'inline-flex h-4 shrink-0 items-center justify-center border border-primary/40 bg-primary-soft/50 text-[7.5px] font-medium leading-none text-primary',
                            isPreviewIconStrip
                              ? cn('w-4 px-0', previewIconRadiusClass)
                              : 'gap-0.5 rounded px-1',
                          )}
                        >
                          <MoreHorizontal className="h-2.5 w-2.5" strokeWidth={1.75} />
                          {!isPreviewIconStrip && <span>{isEn ? 'More' : '更多'}</span>}
                        </div>
                      )}
                      {railBuckets.more.length > 0 && isExpanded && (
                        <>
                          {railBuckets.more.map((id) => renderPreviewHorizRectBtn(id, true))}
                          <div
                            className={cn(
                              'inline-flex h-4 shrink-0 items-center justify-center border border-border-strong bg-surface-subtle text-[7.5px] leading-none text-muted-foreground',
                              isPreviewIconStrip
                                ? cn('w-4 px-0', previewIconRadiusClass)
                                : 'gap-0.5 rounded px-1',
                            )}
                          >
                            <ChevronLeft className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {!isPreviewIconStrip && <span>{isEn ? 'Fold' : '收起'}</span>}
                          </div>
                        </>
                      )}
                      {renderPreviewUndo('horizontal-rect')}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex shrink-0 flex-col items-center">
                  {splitInfo.isSplitActive ? (
                    <div
                      className={cn(
                        'flex items-start',
                        isPreviewStaggered ? 'gap-x-0.5' : 'gap-x-1',
                        railDockPosition === 'left' ? 'flex-row-reverse' : 'flex-row',
                      )}
                    >
                      {splitInfo.primaryIds.length > 0 && (
                        <div className="flex flex-col items-center gap-0.5">
                          {splitInfo.primaryIds.map((id) => renderVertItem(id))}
                        </div>
                      )}
                      <div
                        className={cn(
                          'flex flex-col items-center gap-0.5',
                          isPreviewStaggered && 'mt-[12px]',
                        )}
                      >
                        {splitInfo.secondaryIds.map((id) =>
                          renderVertItem(id, !splitInfo.splitFromPinned),
                        )}
                        {!splitInfo.splitFromPinned && (
                          <div className="flex flex-col items-center gap-[1px]">
                            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-border-strong bg-surface-subtle text-muted-foreground">
                              {railDockPosition === 'left' ? (
                                <ChevronRight className="h-2 w-2" strokeWidth={1.75} />
                              ) : (
                                <ChevronLeft className="h-2 w-2" strokeWidth={1.75} />
                              )}
                            </span>
                            <span className="text-[7px] leading-none text-muted-foreground">
                              {isEn ? 'Fold' : '收起'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-0.5">
                      {railBuckets.pinned.map((id) => renderVertItem(id))}
                      {railBuckets.more.length > 0 && !isExpanded && (
                        isPreviewVertIconStrip ? (
                          <div
                            className={cn(
                              'inline-flex h-4 w-4 shrink-0 items-center justify-center border border-primary/40 bg-primary-soft/50 text-primary',
                              previewIconRadiusClass,
                            )}
                          >
                            <MoreHorizontal className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                          </div>
                        ) : isPreviewVertRect ? (
                          <div className="inline-flex h-4 w-[48px] shrink-0 items-center justify-start gap-1 rounded border border-primary/40 bg-primary-soft/50 px-1 text-[7.5px] font-medium leading-none text-primary">
                            <MoreHorizontal className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                            <span>{isEn ? 'More' : '更多'}</span>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center gap-[1px] pt-0.5">
                            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-primary/40 bg-primary-soft/50 text-primary">
                              <MoreHorizontal className="h-2 w-2" strokeWidth={1.75} />
                            </span>
                            <span className="text-[7px] leading-none font-medium text-primary">
                              {isEn ? 'More' : '更多'}
                            </span>
                          </div>
                        )
                      )}
                      {railBuckets.more.length > 0 && isExpanded && (
                        <>
                          {railBuckets.more.map((id) => renderVertItem(id, true))}
                          {isPreviewVertIconStrip ? (
                            <div
                              className={cn(
                                'inline-flex h-4 w-4 shrink-0 items-center justify-center border border-border-strong bg-surface-subtle text-muted-foreground',
                                previewIconRadiusClass,
                              )}
                            >
                              <ChevronUp className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                            </div>
                          ) : isPreviewVertRect ? (
                            <div className="inline-flex h-4 w-[48px] shrink-0 items-center justify-start gap-1 rounded border border-border-strong bg-surface-subtle px-1 text-[7.5px] leading-none text-muted-foreground">
                              <ChevronUp className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                              <span>{isEn ? 'Fold' : '收起'}</span>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center gap-[1px] pt-0.5">
                              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-border-strong bg-surface-subtle text-muted-foreground">
                                <ChevronUp className="h-2 w-2" strokeWidth={1.75} />
                              </span>
                              <span className="text-[7px] leading-none text-muted-foreground">
                                {isEn ? 'Fold' : '收起'}
                              </span>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                  {renderPreviewUndo(
                    isPreviewVertIconStrip
                      ? 'vertical-icon-strip'
                      : isPreviewVertRect
                        ? 'vertical-rect'
                        : 'vertical-circle',
                  )}
                </div>
              );

              return (
                <div
                  data-testid={
                    mode === 'collapsed' ? 'rail-preview-collapsed' : 'rail-preview-expanded'
                  }
                  data-dock-position={railDockPosition}
                  data-expand-mode={effectivePreviewExpand}
                  data-rail-style={activePreviewStyle}
                  data-rail-icon-shape={railIconShape}
                  className="flex flex-col rounded-lg border border-border/80 bg-surface px-2 py-1.5 gap-1.5"
                >
                  <span className="text-center text-[10px] font-medium text-muted-foreground">
                    {mode === 'collapsed'
                      ? isEn
                        ? 'Collapsed'
                        : '未展开态'
                      : isEn
                        ? 'Expanded'
                        : '展开态'}
                  </span>
                  {isRailHorizontal ? (
                    <div
                      className={cn(
                        'flex flex-col items-center gap-1.5',
                        railDockPosition === 'bottom' && 'flex-col-reverse',
                      )}
                    >
                      {railPreviewCluster}
                      {miniCardSkeleton}
                    </div>
                  ) : (
                    <div
                      className={cn(
                        'flex items-start gap-2',
                        railDockPosition === 'left' && 'flex-row-reverse',
                      )}
                    >
                      {miniCardSkeleton}
                      {railPreviewCluster}
                    </div>
                  )}
                </div>
              );
            };

            const renderDropLine = (edge: 'top' | 'bottom', host: 'row' | 'divider' = 'row') => (
              <div
                data-testid="rail-drop-indicator"
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute z-20 flex items-center',
                  host === 'divider' ? '-left-2.5 -right-2.5' : '-left-4 -right-4',
                  edge === 'top' ? '-top-[4px]' : '-bottom-[4px]',
                )}
              >
                <span
                  data-testid="rail-drop-wing-left"
                  className="h-0 w-0 shrink-0 border-y-[5px] border-y-transparent border-l-[7px] border-l-primary drop-shadow-[0_0_4px_color-mix(in_srgb,var(--primary)_65%,transparent)]"
                />
                <span className="h-[3px] flex-1 rounded-full bg-primary shadow-[0_0_8px_color-mix(in_srgb,var(--primary)_55%,transparent)]" />
                <span
                  data-testid="rail-drop-wing-right"
                  className="h-0 w-0 shrink-0 border-y-[5px] border-y-transparent border-r-[7px] border-r-primary drop-shadow-[0_0_4px_color-mix(in_srgb,var(--primary)_65%,transparent)]"
                />
              </div>
            );

            return (
              <div data-testid="deck-settings-rail-panel" className="space-y-3 text-xs">
                <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-3 border-b border-border/75 pb-2.5">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="font-semibold text-foreground">
                      {isEn ? 'Action Rail Docking, Style & Customizer' : '闪卡操作栏停靠方位、多风格布局与自定义编排'}
                    </div>
                    <p className="text-[11px] leading-snug text-muted-foreground">
                      {isEn
                        ? 'Choose sticky top/bottom rectangular ribbons or hairline-free left/right rails (incl. honeycomb staggered), toggle eye switches, and drag rows or the dashed divider (>-------<).'
                        : '支持顶部/底部粘滞矩形工具条与左右侧无发丝线多形态轨道（含蜂窝交错双列）；点击小眼睛控制显隐，拖拽条目或虚线（>-------<）即可零抖动调整顺序与分界。'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-testid="rail-show-all-pinned-btn"
                      onClick={() =>
                        commitRailLayout({
                          ...railLayout,
                          moreDividerIndex: railLayout.order.length,
                        })
                      }
                    >
                      {isEn ? 'Pin all (0 in More)' : '全部常态显示 (0 折叠)'}
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      data-testid="rail-reset-default-btn"
                      onClick={() => commitRailLayout(DEFAULT_FLASHCARD_RAIL_LAYOUT)}
                    >
                      <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                      {isEn ? 'Reset' : '恢复默认'}
                    </Button>
                  </div>
                </div>

                {/* Dock Position (Left / Right / Top Sticky / Bottom Sticky) & Orientation-Adaptive Rail Style */}
                <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-surface-subtle/30 px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium text-foreground whitespace-nowrap">
                        {isEn ? 'Dock Position' : '停靠方位'}
                      </span>
                      <SegmentedControl<FlashcardRailDockPosition>
                        size="xs"
                        items={dockPositionOptions}
                        value={railDockPosition}
                        onChange={(nextPos) =>
                          commitRailLayout({
                            ...railLayout,
                            dockPosition: nextPos,
                            verticalStyle: railVerticalStyle,
                            horizontalStyle: railHorizontalStyle,
                            expandMode: deriveExpandModeFromRailStyle(
                              nextPos,
                              railVerticalStyle,
                              railHorizontalStyle,
                            ),
                          })
                        }
                        ariaLabel={isEn ? 'Flashcard rail dock position' : '闪卡操作栏停靠方位'}
                        data-testid="rail-dock-position-control"
                      />
                    </div>
                  </div>

                  <div
                    data-testid="rail-style-control"
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span className="text-[11px] font-medium text-foreground whitespace-nowrap">
                      {isRailHorizontal
                        ? isEn
                          ? 'Horizontal Style'
                          : '横向工具条样式'
                        : isEn
                          ? 'Vertical Style'
                          : '纵向操作轨样式'}
                    </span>
                    {isRailHorizontal ? (
                      <SegmentedControl<FlashcardHorizontalRailStyle>
                        size="xs"
                        items={horizontalStyleOptions}
                        value={railHorizontalStyle}
                        onChange={(nextStyle) =>
                          commitRailLayout({
                            ...railLayout,
                            horizontalStyle: nextStyle,
                            expandMode: deriveExpandModeFromRailStyle(
                              railDockPosition,
                              railVerticalStyle,
                              nextStyle,
                            ),
                          })
                        }
                        ariaLabel={isEn ? 'Horizontal rail style' : '横向操作栏布局样式'}
                        data-testid="rail-expand-mode-control"
                      />
                    ) : (
                      <SegmentedControl<FlashcardVerticalRailStyle>
                        size="xs"
                        items={verticalStyleOptions}
                        value={railVerticalStyle}
                        onChange={(nextStyle) =>
                          commitRailLayout({
                            ...railLayout,
                            verticalStyle: nextStyle,
                            expandMode: deriveExpandModeFromRailStyle(
                              railDockPosition,
                              nextStyle,
                              railHorizontalStyle,
                            ),
                          })
                        }
                        ariaLabel={isEn ? 'Vertical rail style' : '纵向操作轨布局样式'}
                        data-testid="rail-expand-mode-control"
                      />
                    )}
                  </div>

                  {/* Contextual Progressive Disclosure: Icon Shape (Square vs Circle) when Minimal Icon Strip is active */}
                  {isActiveStyleIconStrip && (
                    <div
                      data-testid="rail-icon-shape-control"
                      className="flex flex-wrap items-center gap-2 pt-0.5"
                    >
                      <span className="text-[11px] font-medium text-foreground whitespace-nowrap">
                        {isEn ? 'Icon Shape' : '图标形状'}
                      </span>
                      <SegmentedControl<FlashcardRailIconShape>
                        size="xs"
                        items={iconShapeOptions}
                        value={railIconShape}
                        onChange={(nextShape) =>
                          commitRailLayout({
                            ...railLayout,
                            iconShape: nextShape,
                          })
                        }
                        ariaLabel={isEn ? 'Minimal icon shape' : '极简图标形状'}
                        data-testid="rail-icon-shape-segmented"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[296px_minmax(0,1fr)] items-start">
                  {/* Left Live Dual-State Preview reflecting chosen Dock Position & Orientation Style */}
                  <div className="rounded-xl border border-border bg-surface-subtle/35 p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-medium text-foreground">
                      <span>{isEn ? 'Live Rail Preview' : '双态实时预览'}</span>
                      <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {railBuckets.pinned.length}+{railBuckets.more.length}
                      </span>
                    </div>

                    <div
                      className={cn(
                        'grid gap-2',
                        isRailHorizontal ? 'grid-cols-1' : 'grid-cols-2',
                      )}
                    >
                      {renderPreviewStateCard('collapsed')}
                      {renderPreviewStateCard('expanded')}
                    </div>

                    {railBuckets.more.length === 0 ? (
                      <p className="text-[10.5px] leading-snug text-muted-foreground">
                        {isEn
                          ? '0 items in More — the More button is hidden automatically.'
                          : '当前「更多」区为 0 项，刷卡界面将不渲染「更多」按钮。'}
                      </p>
                    ) : isRailHorizontal ? (
                      <p className="text-[10.5px] leading-snug text-muted-foreground">
                        {railDockPosition === 'top'
                          ? isEn
                            ? 'Merged into the sticky top header — stays pinned like a Word ribbon while scrolling long cards.'
                            : '与沉浸顶部微条无缝合体吸顶，阅读长卡滚动全程触手可及。'
                          : isEn
                            ? 'Co-docked inside the sticky bottom floating dock right beneath the 4-level rating pills.'
                            : '与 4 档评分栏共驻底部粘滞浮坞，无需滚到底部也能随时标旗批注。'}
                      </p>
                    ) : railVerticalStyle === 'circle-staggered' ? (
                      <p className="text-[10.5px] leading-snug text-muted-foreground">
                        {isEn
                          ? 'Honeycomb half-pitch interlock nests Column 2 circles cleanly into Column 1 gaps with zero hairlines.'
                          : '第二列下移半节距嵌入第一列凹谷，零发丝线更省横宽，短卡视觉最匀称。'}
                      </p>
                    ) : railVerticalStyle === 'icon-strip' ? (
                      <p className="text-[10.5px] leading-snug text-muted-foreground">
                        {railIconShape === 'circle'
                          ? isEn
                            ? 'Ultra-slim circular icon-only column (36×36px) with zero text labels, zero hairlines, and full hover tooltips.'
                            : '超窄圆形纯图标纵列（36×36px），零文字零发丝线，悬停即现完整提示，把视野全留给卡片。'
                          : isEn
                            ? 'Ultra-slim rounded-square icon-only column (36×36px) with zero text labels, zero hairlines, and full hover tooltips.'
                            : '超窄方形纯图标纵列（36×36px），零文字零发丝线，悬停即现完整提示，利落节制。'}
                      </p>
                    ) : railVerticalStyle === 'compact-rect' ? (
                      <p className="text-[10.5px] leading-snug text-muted-foreground">
                        {isEn
                          ? 'Compact rectangular sidebar buttons pair icon + horizontal label for crisp scanning.'
                          : '图标+文字横排紧凑矩形纵列，文字辨识度更高。'}
                      </p>
                    ) : railVerticalStyle === 'circle-double' ? (
                      <p className="text-[10.5px] leading-snug text-muted-foreground">
                        {isEn
                          ? 'Clean aligned 2-column circular layout with tight spacing and zero redundant divider hairlines.'
                          : '对齐双列圆形排布，去除多余竖线与底线，展开高度直降近半。'}
                      </p>
                    ) : null}
                  </div>

                  {/* Right Action List with Zero-Jump, Outrigger-Wing Pointer Events DnD */}
                  <div
                    data-testid="rail-sortable-list"
                    className="space-y-1 px-5"
                  >
                    {Array.from({ length: railLayout.order.length + 1 }, (_, slotIdx) => {
                      const isDividerHere = slotIdx === railLayout.moreDividerIndex;
                      const itemId =
                        slotIdx < railLayout.order.length ? railLayout.order[slotIdx] : null;
                      const isHidden = itemId ? railLayout.hiddenIds.includes(itemId) : false;
                      const meta = itemId ? RAIL_ACTION_META[itemId] : null;
                      const ItemIcon = meta?.icon;

                      const isDraggingThisAction = Boolean(
                        pointerDrag?.active &&
                          pointerDrag.kind === 'action' &&
                          pointerDrag.actionId === itemId,
                      );
                      const isDraggingDivider = Boolean(
                        pointerDrag?.active && pointerDrag.kind === 'divider',
                      );

                      // Zero-layout-height drop indicator placement (guaranteed 0px list height shift)
                      const showDividerTopLine = Boolean(
                        isDividerHere &&
                          pointerDrag?.active &&
                          pointerDrag.kind === 'action' &&
                          pointerDrag.targetSlot === railLayout.moreDividerIndex &&
                          pointerDrag.dividerDropSide === 'above',
                      );
                      const showDividerBottomLine = Boolean(
                        isDividerHere &&
                          pointerDrag?.active &&
                          pointerDrag.kind === 'action' &&
                          pointerDrag.targetSlot === railLayout.moreDividerIndex &&
                          pointerDrag.dividerDropSide === 'below',
                      );
                      const showRowTopLine = Boolean(
                        itemId &&
                          pointerDrag?.active &&
                          pointerDrag.targetSlot === slotIdx &&
                          (pointerDrag.kind === 'divider' ||
                            pointerDrag.targetSlot !== railLayout.moreDividerIndex),
                      );
                      const showRowBottomLine = Boolean(
                        itemId &&
                          slotIdx === railLayout.order.length - 1 &&
                          pointerDrag?.active &&
                          pointerDrag.targetSlot === railLayout.order.length &&
                          (pointerDrag.kind === 'divider' ||
                            railLayout.moreDividerIndex !== railLayout.order.length),
                      );
                      const highlightRowBottomNeighbor = Boolean(
                        itemId &&
                          pointerDrag?.active &&
                          (showRowBottomLine ||
                            (slotIdx + 1 < railLayout.order.length &&
                              pointerDrag.targetSlot === slotIdx + 1 &&
                              (pointerDrag.kind === 'divider' ||
                                pointerDrag.targetSlot !== railLayout.moreDividerIndex))),
                      );

                      return (
                        <React.Fragment key={slotIdx}>
                          {/* Pointer-Draggable & Keyboard-Adjustable Gray Dashed Divider (>-------<) */}
                          {isDividerHere && (
                            <div
                              ref={(el) => {
                                railDividerElRef.current = el;
                              }}
                              tabIndex={0}
                              role="separator"
                              aria-orientation="horizontal"
                              aria-valuemin={0}
                              aria-valuemax={railLayout.order.length}
                              aria-valuenow={railLayout.moreDividerIndex}
                              aria-label={
                                isEn
                                  ? `More fold divider: ${railBuckets.pinned.length} pinned above, ${railBuckets.more.length} in More below. Drag or use Up/Down arrow keys to move.`
                                  : `常态与更多分界线：上方常态 ${railBuckets.pinned.length} 项、下方更多 ${railBuckets.more.length} 项。可拖拽或按上下方向键调整。`
                              }
                              data-testid="rail-more-divider"
                              onPointerDown={(e) => startRailPointerDrag(e, 'divider')}
                              onKeyDown={(e) => {
                                if (e.key === 'ArrowUp') {
                                  e.preventDefault();
                                  moveRailDividerTo(railLayout.moreDividerIndex - 1);
                                } else if (e.key === 'ArrowDown') {
                                  e.preventDefault();
                                  moveRailDividerTo(railLayout.moreDividerIndex + 1);
                                } else if (e.key === 'Home') {
                                  e.preventDefault();
                                  moveRailDividerTo(0);
                                } else if (e.key === 'End') {
                                  e.preventDefault();
                                  moveRailDividerTo(railLayout.order.length);
                                }
                              }}
                              title={
                                isEn
                                  ? 'Drag up/down or focus and press ↑/↓ keys to adjust where "More" starts'
                                  : '上下拖动虚线，或点击聚焦后直接按 ↑/↓ 方向键调整分界位置'
                              }
                              className={cn(
                                'group relative -mx-1.5 -my-0.5 flex h-4 items-center gap-0.5 rounded px-0 text-muted-foreground select-none touch-none cursor-grab active:cursor-grabbing hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                                isDraggingDivider && 'opacity-30',
                              )}
                            >
                              {showDividerTopLine && renderDropLine('top', 'divider')}
                              {showDividerBottomLine && renderDropLine('bottom', 'divider')}
                              <ChevronRight
                                className="h-3.5 w-3.5 -mr-1 shrink-0 text-muted-foreground/80 group-hover:text-primary group-focus-visible:text-primary transition-colors"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                              <div className="h-0 flex-1 border-t border-dashed border-muted-foreground/60 group-hover:border-primary/65 group-focus-visible:border-primary transition-colors" />
                              <span className="shrink-0 bg-surface px-1.5 text-[10px] font-medium leading-none text-muted-foreground group-hover:text-foreground transition-colors">
                                {isEn
                                  ? `Pinned (${railBuckets.pinned.length}) · More (${railBuckets.more.length})`
                                  : `上方常态 (${railBuckets.pinned.length}) · 下方更多 (${railBuckets.more.length})`}
                              </span>
                              <div className="h-0 flex-1 border-t border-dashed border-muted-foreground/60 group-hover:border-primary/65 group-focus-visible:border-primary transition-colors" />
                              <ChevronLeft
                                className="h-3.5 w-3.5 -ml-1 shrink-0 text-muted-foreground/80 group-hover:text-primary group-focus-visible:text-primary transition-colors"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </div>
                          )}

                          {/* Action Row (Zero-Jump Slot + Solid Floating Preview via Pointer Events) */}
                          {itemId && meta && ItemIcon && (
                            <div
                              ref={(el) => {
                                if (el) railRowElsRef.current.set(itemId, el);
                                else railRowElsRef.current.delete(itemId);
                              }}
                              data-testid={`rail-row-${itemId}`}
                              data-dragging={isDraggingThisAction ? 'true' : undefined}
                              onPointerDown={(e) => startRailPointerDrag(e, 'action', itemId)}
                              className={cn(
                                'relative flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1 transition-colors select-none touch-none cursor-grab active:cursor-grabbing',
                                isDraggingThisAction
                                  ? 'border-dashed border-primary/45 bg-primary-soft/15'
                                  : isHidden
                                    ? 'border-dashed border-border/60 bg-surface-subtle/30 opacity-45'
                                    : 'border-border bg-surface hover:border-primary/40',
                                showRowTopLine && 'border-t-primary/60',
                                highlightRowBottomNeighbor && 'border-b-primary/60',
                              )}
                            >
                              {showRowTopLine && renderDropLine('top')}
                              {showRowBottomLine && renderDropLine('bottom')}

                              <div
                                className={cn(
                                  'flex min-w-0 flex-1 items-center gap-2',
                                  isDraggingThisAction && 'opacity-0 pointer-events-none',
                                )}
                              >
                                <GripVertical
                                  className="h-3.5 w-3.5 shrink-0 text-muted-foreground/65"
                                  strokeWidth={1.75}
                                />
                                <ItemIcon
                                  className={cn(
                                    'h-3.5 w-3.5 shrink-0',
                                    isHidden ? 'text-muted-foreground' : 'text-foreground/85',
                                  )}
                                  strokeWidth={1.75}
                                />
                                <span
                                  className={cn(
                                    'truncate font-medium',
                                    isHidden
                                      ? 'text-muted-foreground line-through'
                                      : 'text-foreground',
                                  )}
                                >
                                  {isEn ? meta.labelEn : meta.labelZh}
                                </span>
                              </div>

                              <div
                                className={cn(
                                  'flex shrink-0 items-center gap-1',
                                  isDraggingThisAction && 'opacity-0 pointer-events-none',
                                )}
                              >
                                <button
                                  type="button"
                                  data-testid={`rail-toggle-vis-${itemId}`}
                                  aria-pressed={!isHidden}
                                  aria-label={
                                    isHidden
                                      ? isEn
                                        ? `Show ${meta.labelEn}`
                                        : `显示${meta.labelZh}`
                                      : isEn
                                        ? `Hide ${meta.labelEn}`
                                        : `隐藏${meta.labelZh}`
                                  }
                                  title={
                                    isHidden
                                      ? isEn
                                        ? 'Hidden — click to show'
                                        : '已隐藏 · 点击重新显示'
                                      : isEn
                                        ? 'Visible — click to hide'
                                        : '已显示 · 点击隐藏'
                                  }
                                  onClick={() => toggleRailActionVisible(itemId)}
                                  className={cn(
                                    'inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer',
                                    isHidden
                                      ? 'text-muted-foreground hover:bg-surface hover:text-foreground'
                                      : 'text-foreground/80 hover:bg-surface-subtle hover:text-primary',
                                  )}
                                >
                                  {isHidden ? (
                                    <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  ) : (
                                    <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  data-testid={`rail-move-up-${itemId}`}
                                  disabled={slotIdx === 0}
                                  aria-label={
                                    isEn ? `Move ${meta.labelEn} up` : `上移${meta.labelZh}`
                                  }
                                  onClick={() => moveRailActionBy(itemId, -1)}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-25 cursor-pointer"
                                >
                                  <ArrowUp className="h-3 w-3" strokeWidth={1.75} />
                                </button>
                                <button
                                  type="button"
                                  data-testid={`rail-move-down-${itemId}`}
                                  disabled={slotIdx === railLayout.order.length - 1}
                                  aria-label={
                                    isEn ? `Move ${meta.labelEn} down` : `下移${meta.labelZh}`
                                  }
                                  onClick={() => moveRailActionBy(itemId, 1)}
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-25 cursor-pointer"
                                >
                                  <ArrowDown className="h-3 w-3" strokeWidth={1.75} />
                                </button>
                              </div>
                            </div>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>

                {/* 100% Opaque Compact Floating Drag Preview Card (inset 12px each side + lifted -8px so outrigger wings stay unmistakable) */}
                {pointerDrag?.active &&
                  createPortal(
                    pointerDrag.kind === 'action' && pointerDrag.actionId ? (
                      (() => {
                        const dragMeta = RAIL_ACTION_META[pointerDrag.actionId];
                        const DragIcon = dragMeta.icon;
                        const dragHidden = railLayout.hiddenIds.includes(pointerDrag.actionId);
                        return (
                          <div
                            data-testid="rail-drag-floating-card"
                            style={
                              {
                                '--drag-row-w': `${pointerDrag.width}px`,
                                left: pointerDrag.clientX - pointerDrag.offsetX + 12,
                                top: pointerDrag.clientY - pointerDrag.offsetY - 8,
                              } as React.CSSProperties
                            }
                            className="fixed pointer-events-none z-[var(--z-popover,70)] flex min-w-[160px] w-[calc(var(--drag-row-w)-24px)] items-center justify-between gap-2 rounded-lg border border-primary bg-surface px-2.5 py-1.5 text-xs shadow-xl"
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <GripVertical
                                className="h-3.5 w-3.5 shrink-0 text-primary"
                                strokeWidth={1.75}
                              />
                              <DragIcon
                                className={cn(
                                  'h-3.5 w-3.5 shrink-0',
                                  dragHidden ? 'text-muted-foreground' : 'text-primary',
                                )}
                                strokeWidth={1.75}
                              />
                              <span
                                className={cn(
                                  'truncate font-semibold',
                                  dragHidden
                                    ? 'text-muted-foreground line-through'
                                    : 'text-foreground',
                                )}
                              >
                                {isEn ? dragMeta.labelEn : dragMeta.labelZh}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono text-[10px] text-primary">
                              {dragHidden
                                ? isEn
                                  ? 'Hidden'
                                  : '隐藏'
                                : isEn
                                  ? 'Moving'
                                  : '移动中'}
                            </span>
                          </div>
                        );
                      })()
                    ) : (
                      <div
                        data-testid="rail-drag-floating-divider"
                        style={
                          {
                            '--drag-row-w': `${pointerDrag.width}px`,
                            left: pointerDrag.clientX - pointerDrag.offsetX + 12,
                            top: pointerDrag.clientY - pointerDrag.offsetY - 8,
                          } as React.CSSProperties
                        }
                        className="fixed pointer-events-none z-[var(--z-popover,70)] flex h-6 min-w-[160px] w-[calc(var(--drag-row-w)-24px)] items-center gap-1 rounded-md border border-primary bg-surface px-2 text-[10px] font-semibold text-primary shadow-xl"
                      >
                        <ChevronRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        <div className="h-0 flex-1 border-t border-dashed border-primary/70" />
                        <span className="shrink-0">
                          {isEn ? 'Pinned · More Divider' : '常态 · 更多分界线'}
                        </span>
                        <div className="h-0 flex-1 border-t border-dashed border-primary/70" />
                        <ChevronLeft className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      </div>
                    ),
                    document.body,
                  )}
              </div>
            );
          })()}
        </div>

        {/* Footer (C9 .sk-modal-footer) */}
        <div className="sk-modal-footer flex shrink-0 items-center justify-end bg-surface-subtle/35">
          <Button type="button" size="xs" variant="default" onClick={onClose}>
            {isEn ? 'Done' : '完成'}
          </Button>
        </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
