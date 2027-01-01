import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Clock,
  Flame,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { useStudy } from '@/engine/study-context';
import { Button } from '@/components/ui/button';
import {
  buildExamDateTimePreset,
  getDaysUntilExam,
  getRemainingHoursUntilExam,
  isLegacyDateOnlyExam,
  toLocalDateTimeInputValue,
} from '@/lib/exam-sprint';
import { useI18n } from '@/lib/i18n';
import {
  buildDeterministicStudyPlan,
  type DeterministicStudyPlan,
} from '@/lib/study-planner';
import { cn } from '@/lib/utils';

type UrgencyTier = 'calm' | 'alert' | 'urgent';

interface FormattedCountdownParts {
  primaryNum: string;
  primaryUnit: string;
  secondaryNum: string;
  secondaryUnit: string;
  isPassed: boolean;
  isUnset: boolean;
}

function formatCountdownHeroParts(
  hoursUntilExam: number | null,
  isEn: boolean,
): FormattedCountdownParts {
  if (hoursUntilExam === null) {
    return {
      primaryNum: '--',
      primaryUnit: isEn ? 'd' : '天',
      secondaryNum: '--',
      secondaryUnit: isEn ? 'h' : '时',
      isPassed: false,
      isUnset: true,
    };
  }
  if (hoursUntilExam <= 0) {
    return {
      primaryNum: '00',
      primaryUnit: isEn ? 'h' : '时',
      secondaryNum: '00',
      secondaryUnit: isEn ? 'm' : '分',
      isPassed: true,
      isUnset: false,
    };
  }

  const totalMinutes = Math.max(1, Math.round(hoursUntilExam * 60));
  if (hoursUntilExam <= 72) {
    const hrs = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    return {
      primaryNum: String(hrs).padStart(2, '0'),
      primaryUnit: isEn ? 'h' : '时',
      secondaryNum: String(mins).padStart(2, '0'),
      secondaryUnit: isEn ? 'm' : '分',
      isPassed: false,
      isUnset: false,
    };
  }

  const totalHours = Math.floor(hoursUntilExam);
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return {
    primaryNum: String(days).padStart(2, '0'),
    primaryUnit: isEn ? 'd' : '天',
    secondaryNum: String(remHours).padStart(2, '0'),
    secondaryUnit: isEn ? 'h' : '时',
    isPassed: false,
    isUnset: false,
  };
}

export interface ExamUrgencyHeroPanelProps {
  /** Optional precomputed deterministic study plan to avoid duplicate computation in Overview. */
  plan?: DeterministicStudyPlan;
  className?: string;
}

/**
 * High-salience right hero wing for Course Overview:
 * - Zero heavy nested card borders (left 3px accent spine + subtle 3-tier temperature tint)
 * - Oversized tabular-nums countdown (`text-4xl sm:text-5xl`) switching to hour+minute mode <= 72h
 * - Dual-track gap bar: Exam time window progress vs. Core (S/A) mastery readiness
 * - Concrete daily review quota line + uniform `h-8` control row with presets & sprint CTA
 */
export function ExamUrgencyHeroPanel({ plan: externalPlan, className }: ExamUrgencyHeroPanelProps) {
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
    saveCourseExamDateTime,
    lastVisitedModuleId,
    navigate,
  } = useStudy();
  const { locale } = useI18n();
  const isEn = locale === 'en';

  // Live minute-accurate refresh so <=72h countdown stays fresh without per-second re-renders
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const plan = useMemo(
    () =>
      externalPlan ??
      buildDeterministicStudyPlan({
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
        nowMs,
      }),
    [
      externalPlan,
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
      nowMs,
    ],
  );

  const examDate = courseExamDateTime;
  const examInputValue = useMemo(() => toLocalDateTimeInputValue(examDate), [examDate]);
  const isLegacyDateOnly = useMemo(() => isLegacyDateOnlyExam(examDate), [examDate]);
  const hoursUntilExam = useMemo(
    () => (examDate ? getRemainingHoursUntilExam(examDate, nowMs) : null),
    [examDate, nowMs],
  );
  const daysUntilExam = useMemo(
    () => (examDate ? getDaysUntilExam(examDate, nowMs) : null),
    [examDate, nowMs],
  );

  const urgencyTier: UrgencyTier = useMemo(() => {
    if (hoursUntilExam !== null && hoursUntilExam > 0 && hoursUntilExam <= 72) return 'urgent';
    if (hoursUntilExam !== null && hoursUntilExam > 72 && hoursUntilExam <= 14 * 24) return 'alert';
    return 'calm';
  }, [hoursUntilExam]);

  const countdown = useMemo(
    () => formatCountdownHeroParts(hoursUntilExam, isEn),
    [hoursUntilExam, isEn],
  );

  const { quota } = plan;

  const containerToneClass =
    urgencyTier === 'urgent'
      ? 'border-l-sem-core bg-sem-core-soft/40'
      : urgencyTier === 'alert'
        ? 'border-l-sem-warn bg-sem-warn-soft/38'
        : 'border-l-primary bg-primary-soft/26';

  const accentTextClass =
    urgencyTier === 'urgent'
      ? 'text-sem-core'
      : urgencyTier === 'alert'
        ? 'text-sem-warn'
        : 'text-primary';

  const timeBarClass =
    urgencyTier === 'urgent'
      ? 'bg-sem-core'
      : urgencyTier === 'alert'
        ? 'bg-sem-warn'
        : 'bg-primary';

  const titleLabel = (() => {
    if (countdown.isUnset) {
      return isEn ? 'Exam Countdown' : '考前倒计时';
    }
    if (countdown.isPassed) {
      const ago = daysUntilExam !== null ? Math.abs(daysUntilExam) : 0;
      return isEn
        ? ago > 0
          ? `Exam date passed (${ago}d ago)`
          : 'Exam time passed'
        : ago > 0
          ? `考试时间已过（${ago} 天前）`
          : '考试时间已过';
    }
    if (urgencyTier === 'urgent') {
      return isEn ? 'Final Sprint Countdown' : '考前冲刺倒计时';
    }
    if (urgencyTier === 'alert') {
      return isEn ? 'Exam Approaching' : '考前强化倒计时';
    }
    return isEn ? 'Exam Countdown' : '距目标开考';
  })();

  const presets = [
    { id: '3h' as const, zh: '3h后', en: '+3h' },
    { id: '6h' as const, zh: '6h后', en: '+6h' },
    { id: 'tomorrow_9am' as const, zh: '明早9点', en: 'Tmr 9am' },
    { id: '3d' as const, zh: '3天后', en: '+3d' },
    { id: '7d' as const, zh: '7天后', en: '+7d' },
  ] as const;

  const quotaCallout = (() => {
    if (quota.dailyCardsNeeded === 0 && quota.dailyWeakConceptsNeeded === 0) {
      return isEn
        ? 'Core topics and review queue are in great shape—keep a light daily check-in.'
        : '核心考点与记忆卡状态很稳，每天轻松过一遍保持手感即可。';
    }
    if (isEn) {
      const parts: string[] = [];
      if (quota.dailyCardsNeeded > 0) parts.push(`${quota.dailyCardsNeeded} cards`);
      if (quota.dailyWeakConceptsNeeded > 0) {
        parts.push(`${quota.dailyWeakConceptsNeeded} weak topics`);
      }
      return `Daily target before exam: ${parts.join(' + ')}`;
    }
    const parts: string[] = [];
    if (quota.dailyCardsNeeded > 0) parts.push(`清 ${quota.dailyCardsNeeded} 张记忆卡`);
    if (quota.dailyWeakConceptsNeeded > 0) parts.push(`攻克 ${quota.dailyWeakConceptsNeeded} 个薄弱点`);
    return `考前日均配额：${parts.join(' + ')}`;
  })();

  return (
    <section
      data-testid="dashboard-exam-countdown"
      data-urgency-tier={urgencyTier}
      className={cn(
        'flex flex-col justify-between gap-4 rounded-r-xl border-l-[3px] px-4 py-4 sm:px-5',
        containerToneClass,
        className,
      )}
    >
      {/* Top header + oversized tabular-nums display */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            data-testid="dashboard-exam-countdown-title"
            className="inline-flex items-center gap-2 text-xs font-semibold text-foreground"
          >
            {urgencyTier === 'urgent' ? (
              <span
                aria-hidden="true"
                className="inline-flex h-2 w-2 rounded-full bg-sem-core animate-pulse motion-reduce:animate-none"
              />
            ) : urgencyTier === 'alert' ? (
              <Flame className="h-3.5 w-3.5 text-sem-warn" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Clock className="h-3.5 w-3.5 text-primary" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span>{titleLabel}</span>
          </div>

          {!countdown.isUnset && !countdown.isPassed && (
            <span
              className={cn(
                'rounded-full border px-2 py-0.5 text-[10.5px] font-semibold tabular-nums',
                urgencyTier === 'urgent'
                  ? 'border-sem-core/30 bg-sem-core/15 text-sem-core'
                  : urgencyTier === 'alert'
                    ? 'border-sem-warn/35 bg-sem-warn-soft text-amber-800 dark:text-sem-warn'
                    : 'border-primary/25 bg-primary/12 text-primary',
              )}
            >
              {plan.regimeLabel}
            </span>
          )}
        </div>

        {/* Oversized tabular-nums countdown */}
        <div
          data-testid="exam-urgency-digits"
          className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1"
        >
          <div className="inline-flex items-baseline gap-1">
            <span
              className={cn(
                'text-4xl sm:text-5xl font-bold tabular-nums tracking-tight leading-none',
                countdown.isUnset ? 'text-muted-foreground/55' : accentTextClass,
              )}
            >
              {countdown.primaryNum}
            </span>
            <span className="text-sm font-semibold text-muted-foreground">
              {countdown.primaryUnit}
            </span>
          </div>
          <div className="inline-flex items-baseline gap-1">
            <span
              className={cn(
                'text-4xl sm:text-5xl font-bold tabular-nums tracking-tight leading-none',
                countdown.isUnset ? 'text-muted-foreground/55' : 'text-foreground',
              )}
            >
              {countdown.secondaryNum}
            </span>
            <span className="text-sm font-semibold text-muted-foreground">
              {countdown.secondaryUnit}
            </span>
          </div>
        </div>

        {isLegacyDateOnly && (
          <p className="text-[11px] leading-snug text-muted-foreground">
            {isEn
              ? 'Defaulted to 09:00 — adjust the exact start time below if your exam is later.'
              : '默认按 09:00 计算，若为下午或晚场可在下方微调精确开考时刻。'}
          </p>
        )}
      </div>

      {/* Dual-Track Gap Bar: Time Window vs. Core (S/A) Mastery Readiness */}
      <div
        data-testid="exam-urgency-dual-track"
        className="space-y-2 border-y border-border/65 py-3"
      >
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] tabular-nums">
            <span className="text-muted-foreground">
              {countdown.isUnset
                ? isEn
                  ? 'Exam timeline'
                  : '备考时间进度'
                : isEn
                  ? 'Time elapsed in prep window'
                  : '考前窗口推进'}
            </span>
            <span className={cn('font-semibold', accentTextClass)}>
              {countdown.isUnset
                ? isEn
                  ? 'Not set'
                  : '待设定'
                : `${quota.timeProgressPct}%`}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface/85">
            <div
              className={cn('h-full rounded-full transition-all duration-300', timeBarClass)}
              style={{ width: `${countdown.isUnset ? 0 : quota.timeProgressPct}%` }}
            />
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] tabular-nums">
            <span className="text-muted-foreground">
              {isEn ? 'Core topic readiness (S/A)' : '核心必考点就绪度 (S/A)'}
            </span>
            <span className="font-semibold text-sem-ok">
              {quota.coreReadyCount}/{quota.coreTotalCount} ({quota.coreReadinessPct}%)
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface/85">
            <div
              className="h-full rounded-full bg-sem-ok transition-all duration-300"
              style={{ width: `${quota.coreReadinessPct}%` }}
            />
          </div>
        </div>

        {/* 1-line concrete daily quota callout */}
        <div
          data-testid="exam-urgency-quota"
          className="flex items-center gap-1.5 pt-1 text-xs font-medium text-foreground"
        >
          <Target
            className={cn('h-3.5 w-3.5 shrink-0', accentTextClass)}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="truncate" title={quotaCallout}>
            {quotaCallout}
          </span>
        </div>
      </div>

      {/* Uniform h-8 control row: embedded datetime input + clear + 5 presets + high-salience CTA */}
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="inline-flex h-8 min-w-0 items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-xs text-muted-foreground focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/35">
          <Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
          <input
            type="datetime-local"
            data-testid="dashboard-exam-date-input"
            aria-label={isEn ? 'Target exam date and time' : '目标考试日期与时间'}
            value={examInputValue}
            onChange={(e) => {
              void saveCourseExamDateTime(e.target.value);
            }}
            className="h-full min-w-0 bg-transparent text-xs text-foreground focus:outline-none cursor-pointer tabular-nums"
          />
          {examDate && (
            <button
              type="button"
              data-testid="dashboard-exam-date-clear-btn"
              aria-label={isEn ? 'Clear exam time' : '清除开考时间'}
              title={isEn ? 'Clear exam time' : '清除开考时间'}
              onClick={(e) => {
                e.preventDefault();
                void saveCourseExamDateTime('');
              }}
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        </label>

        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-testid={`exam-preset-${preset.id}`}
            onClick={() => void saveCourseExamDateTime(buildExamDateTimePreset(preset.id))}
            className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-surface px-2 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/45 hover:text-primary cursor-pointer whitespace-nowrap"
          >
            {isEn ? preset.en : preset.zh}
          </button>
        ))}

        <Button
          size="sm"
          variant={urgencyTier === 'urgent' ? 'destructive' : 'default'}
          data-testid="dashboard-start-sprint-btn"
          onClick={() => navigate({ view: 'flashcards', initialScope: 'sprint' })}
          className="h-8 shrink-0 px-3 text-xs font-semibold"
        >
          <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
          <span>
            {isEn
              ? `Pre-Exam Sprint (${quota.sprintQueueCount})`
              : `进入考前冲刺 (${quota.sprintQueueCount})`}
          </span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
        </Button>
      </div>
    </section>
  );
}
