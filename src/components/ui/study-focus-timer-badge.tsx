import { useMemo, useState, useSyncExternalStore } from 'react';
import { Clock, PauseCircle, ShieldCheck } from 'lucide-react';
import { useStudy } from '@/engine/study-context';
import {
  formatFocusDuration,
  formatHumanFocusDuration,
  getSceneIdleThresholdMs,
  type FocusRouteScene,
  type StudyFocusClock,
} from '@/lib/study-focus-timer';
import { useI18n, type UiLocale } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export interface StudyFocusTimerBadgeProps {
  /** Optional clock instance (defaults to global `useStudy().studyFocusClock`). */
  clock?: StudyFocusClock;
  /** Optional route scene hint for tooltip label and idle-threshold display. */
  scene?: FocusRouteScene;
  /** Optional scene label override for tooltip clarity. */
  sceneLabel?: string;
  /** Optional compact display omitting status word on narrow bars. */
  compact?: boolean;
  /** Tooltip alignment relative to the badge. */
  tooltipAlign?: 'left' | 'right' | 'center';
  className?: string;
  'data-testid'?: string;
}

function getSceneDisplayLabel(scene: FocusRouteScene, locale: UiLocale): string {
  const isEn = locale === 'en';
  switch (scene) {
    case 'module':
      return isEn ? 'Lecture Reading' : '讲义精读';
    case 'exam':
      return isEn ? 'Mock Practice' : '模拟作答';
    case 'flashcards':
      return isEn ? 'Flashcard Review' : '记忆卡复习';
    case 'errors':
      return isEn ? 'Mistake Review' : '错题重练';
    case 'collections':
      return isEn ? 'Collections' : '收藏整理';
    case 'graph':
      return isEn ? 'Knowledge Graph' : '知识图谱';
    case 'analytics':
      return isEn ? 'Study Insights' : '学习分析';
    default:
      return isEn ? 'Course Overview' : '课程总览';
  }
}

/**
 * Compact `h-6` live study focus timer pill backed by `StudyFocusClock` subscription.
 * Only this pill re-renders on 1s ticks—never the enclosing page or global StudyContext.
 */
export function StudyFocusTimerBadge(props: StudyFocusTimerBadgeProps) {
  if (props.clock) {
    return <StudyFocusTimerBadgeView {...props} clock={props.clock} />;
  }
  return <StudyFocusTimerBadgeConnected {...props} />;
}

function StudyFocusTimerBadgeConnected(props: StudyFocusTimerBadgeProps) {
  const { studyFocusClock } = useStudy();
  return <StudyFocusTimerBadgeView {...props} clock={studyFocusClock} />;
}

function StudyFocusTimerBadgeView({
  clock,
  scene: sceneProp,
  sceneLabel,
  compact = false,
  tooltipAlign = 'right',
  className,
  'data-testid': testId = 'study-focus-timer-badge',
}: Omit<StudyFocusTimerBadgeProps, 'clock'> & { clock: StudyFocusClock }) {
  const { locale } = useI18n();
  const isEn = locale === 'en';
  const [tooltipOpen, setTooltipOpen] = useState(false);

  const snapshot = useSyncExternalStore(
    clock.subscribe,
    () => clock.getSnapshot(),
    () => clock.getSnapshot(),
  );

  const formattedSession = useMemo(
    () => formatFocusDuration(snapshot.sessionActiveSec),
    [snapshot.sessionActiveSec],
  );
  const formattedToday = useMemo(
    () => formatHumanFocusDuration(snapshot.todayTotalSec, locale),
    [snapshot.todayTotalSec, locale],
  );
  const activeScene = sceneProp ?? snapshot.scene;
  const resolvedSceneLabel = sceneLabel ?? getSceneDisplayLabel(activeScene, locale);
  const resolvedIdleThresholdSec = sceneProp
    ? Math.round(getSceneIdleThresholdMs(sceneProp) / 1000)
    : snapshot.idleThresholdSec;

  const isRunning = snapshot.status === 'running';
  const isIdlePaused = snapshot.status === 'idle_paused';

  const statusText = isRunning
    ? isEn
      ? 'Focused'
      : '专注中'
    : isIdlePaused
      ? isEn
        ? 'Paused (idle)'
        : '空闲暂停'
      : isEn
        ? 'Paused (away)'
        : '切出暂停';

  const ariaLabel = isEn
    ? `Study focus timer: ${formattedSession}, ${statusText}. Today total: ${formattedToday}.`
    : `学习专注计时：${formattedSession}，${statusText}，今日累计专注 ${formattedToday}`;

  return (
    <div
      className={cn('relative inline-flex shrink-0 items-center', className)}
      onMouseEnter={() => setTooltipOpen(true)}
      onMouseLeave={() => setTooltipOpen(false)}
    >
      <button
        type="button"
        data-testid={testId}
        data-focus-status={snapshot.status}
        aria-label={ariaLabel}
        onFocus={() => setTooltipOpen(true)}
        onBlur={() => setTooltipOpen(false)}
        onClick={() => {
          clock.recordActivity();
          setTooltipOpen((prev) => !prev);
        }}
        className={cn(
          'inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[11px] font-medium leading-none tabular-nums transition-colors select-none cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
          isRunning
            ? 'border-border/90 bg-surface text-foreground hover:border-sem-ok/45'
            : isIdlePaused
              ? 'border-sem-warn/45 bg-sem-warn-soft/55 text-sem-warn'
              : 'border-border bg-surface-subtle text-muted-foreground',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-block h-1.5 w-1.5 shrink-0 rounded-full',
            isRunning
              ? 'bg-sem-ok animate-pulse motion-reduce:animate-none'
              : isIdlePaused
                ? 'bg-sem-warn'
                : 'bg-muted-foreground/55',
          )}
        />
        {isRunning ? (
          <Clock className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <PauseCircle className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        )}
        <span className="font-mono tracking-tight">{formattedSession}</span>
        {!compact && isIdlePaused && (
          <span className="hidden sm:inline text-[10px] font-medium">
            {isEn ? 'Paused' : '已暂停'}
          </span>
        )}
      </button>

      {tooltipOpen && (
        <div
          role="tooltip"
          data-testid={`${testId}-tooltip`}
          className={cn(
            'pointer-events-none absolute top-full z-[55] mt-1.5 w-64 rounded-lg border border-border bg-surface p-3 text-left text-xs text-foreground shadow-lg',
            tooltipAlign === 'right'
              ? 'right-0'
              : tooltipAlign === 'left'
                ? 'left-0'
                : 'left-1/2 -translate-x-1/2',
          )}
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2">
            <span className="font-semibold text-foreground">{resolvedSceneLabel}</span>
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium',
                isRunning
                  ? 'bg-sem-ok-soft text-sem-ok'
                  : isIdlePaused
                    ? 'bg-sem-warn-soft text-sem-warn'
                    : 'bg-surface-subtle text-muted-foreground',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  isRunning
                    ? 'bg-sem-ok'
                    : isIdlePaused
                      ? 'bg-sem-warn'
                      : 'bg-muted-foreground/60',
                )}
              />
              {statusText}
            </span>
          </div>

          <div className="mt-2 space-y-1.5 text-[11.5px] tabular-nums">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>{isEn ? 'Current session' : '本次专注时长'}</span>
              <span className="font-mono font-semibold text-foreground">{formattedSession}</span>
            </div>
            <div className="flex items-center justify-between text-muted-foreground">
              <span>{isEn ? 'Today total focus' : '今日累计专注'}</span>
              <span className="font-semibold text-foreground">{formattedToday}</span>
            </div>
          </div>

          <div className="mt-2.5 flex items-start gap-1.5 border-t border-border/65 pt-2 text-[11px] leading-relaxed text-muted-foreground">
            <ShieldCheck
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-ok"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>
              {isEn
                ? `Auto-pauses when switching tabs, sleeping, or after ${resolvedIdleThresholdSec}s of inactivity so idle time never inflates your stats.`
                : `切出页面、电脑休眠或无操作满 ${resolvedIdleThresholdSec} 秒会自动停表，确保只统计真实专注时长。`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
