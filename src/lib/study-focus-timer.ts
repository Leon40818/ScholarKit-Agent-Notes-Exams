export type FocusRouteScene =
  | 'dashboard'
  | 'module'
  | 'exam'
  | 'flashcards'
  | 'errors'
  | 'collections'
  | 'graph'
  | 'analytics';

export type FocusSceneMode = 'reading' | 'flashcards' | 'exam' | 'review';

export type FocusTimerStatus = 'running' | 'idle_paused' | 'background_paused';

export interface FocusDurationByMode {
  reading?: number;
  flashcards?: number;
  exam?: number;
  review?: number;
}

export interface FocusFlushPayload {
  activeDurationSec: number;
  durationByMode: FocusDurationByMode;
  scene: FocusRouteScene;
}

export interface StudyFocusSnapshot {
  status: FocusTimerStatus;
  scene: FocusRouteScene;
  mode: FocusSceneMode;
  /** Verified focus seconds in the current active session (updates live each second while running). */
  sessionActiveSec: number;
  /** Confirmed seconds buffered for the next persistence flush. */
  pendingFlushSec: number;
  /** Idle grace threshold in seconds for the current scene. */
  idleThresholdSec: number;
  /** Seconds elapsed since the last genuine user interaction. */
  idleElapsedSec: number;
  /** Total verified focus seconds accumulated today (persisted base + live unflushed delta). */
  todayTotalSec: number;
  /** Total idle tail seconds rebated across this clock lifecycle (diagnostic / testability). */
  rebatedSecTotal: number;
  /** Number of OS sleep / lid-close clock jumps discarded. */
  sleepJumpsDiscarded: number;
}

export interface ActiveFocusSessionMetrics {
  activeSec: number;
  status: FocusTimerStatus;
  scene: FocusRouteScene;
  mode: FocusSceneMode;
  todayTotalSec: number;
}

export interface StudyFocusClockOptions {
  /** Injectable monotonic/wall clock for deterministic unit tests (defaults to `Date.now`). */
  now?: () => number;
  initialScene?: FocusRouteScene;
  /** Flush cadence for confirmed focus seconds (defaults to 15s). */
  flushIntervalSec?: number;
  /** Any single tick delta exceeding this threshold is treated as OS sleep/suspend and discarded (defaults to 5000ms). */
  sleepJumpThresholdMs?: number;
  /** Grace buffer kept after the last user interaction when rebating trailing idle tail (defaults to 30s). */
  trailingGraceBufferSec?: number;
  initialTodaySec?: number;
  onFlush?: (payload: FocusFlushPayload) => void;
}

/**
 * Scene-specific idle grace thresholds (milliseconds) calibrated so deep formula reading
 * and multi-step exam problem solving are never falsely terminated while true AFK is caught.
 */
export const SCENE_IDLE_THRESHOLD_MS: Readonly<Record<FocusRouteScene, number>> = {
  module: 150_000,
  exam: 180_000,
  flashcards: 90_000,
  errors: 120_000,
  collections: 120_000,
  graph: 120_000,
  dashboard: 90_000,
  analytics: 90_000,
};

export const DEFAULT_FLUSH_INTERVAL_SEC = 15;
export const DEFAULT_SLEEP_JUMP_THRESHOLD_MS = 5_000;
export const DEFAULT_TRAILING_GRACE_BUFFER_SEC = 30;

export function sceneToDurationMode(scene: FocusRouteScene): FocusSceneMode {
  switch (scene) {
    case 'module':
      return 'reading';
    case 'flashcards':
      return 'flashcards';
    case 'exam':
      return 'exam';
    default:
      return 'review';
  }
}

export function getSceneIdleThresholdMs(scene: FocusRouteScene): number {
  return SCENE_IDLE_THRESHOLD_MS[scene] ?? 90_000;
}

export function formatFocusDuration(totalSec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSec) ? totalSec : 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatHumanFocusDuration(
  totalSec: number,
  locale: 'zh-CN' | 'zh' | 'en' = 'zh-CN',
): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSec) ? totalSec : 0));
  if (safe < 60) {
    return locale === 'en' ? `${safe}s` : `${safe} 秒`;
  }
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  if (hours > 0) {
    if (minutes === 0) {
      return locale === 'en' ? `${hours}h` : `${hours} 小时`;
    }
    return locale === 'en' ? `${hours}h ${minutes}m` : `${hours} 小时 ${minutes} 分钟`;
  }
  return locale === 'en' ? `${minutes}m` : `${minutes} 分钟`;
}

type ModeBucketMs = Record<FocusSceneMode, number>;

function createEmptyModeBuckets(): ModeBucketMs {
  return { reading: 0, flashcards: 0, exam: 0, review: 0 };
}

function sumModeBuckets(buckets: ModeBucketMs): number {
  return buckets.reading + buckets.flashcards + buckets.exam + buckets.review;
}

/**
 * Subscription-based Anti-AFK study focus state machine.
 *
 * Key invariants:
 * - Zero React state dependency inside global context: only subscribed UI badges re-render per tick.
 * - Sleep/suspend jump guard: any tick delta > `sleepJumpThresholdMs` (default 5s) is completely discarded.
 * - Immediate background pause on `document.hidden` / `window.blur` with confirmed-delta flush.
 * - Scene-specific idle grace thresholds + trailing idle tail rebate: silent milliseconds beyond
 *   `trailingGraceBufferSec` are held provisionally and promoted immediately upon the next genuine
 *   user interaction, or cleanly rebated without polluting persisted daily stats if idle threshold trips.
 */
export class StudyFocusClock {
  private readonly nowFn: () => number;
  private readonly flushIntervalSec: number;
  private readonly sleepJumpThresholdMs: number;
  private readonly trailingGraceBufferMs: number;
  private onFlush?: (payload: FocusFlushPayload) => void;

  private scene: FocusRouteScene;
  private status: FocusTimerStatus = 'running';
  private isPageVisible = true;
  private isWindowFocused = true;

  private lastTickAtMs: number;
  private lastActivityAtMs: number;

  /** Confirmed focus time in this session (always preserved even if user later goes idle). */
  private confirmedSessionMs = 0;
  /** Provisional silent tail beyond grace buffer; promoted on interaction or rebated on idle timeout. */
  private provisionalIdleMs = 0;
  private provisionalByModeMs: ModeBucketMs = createEmptyModeBuckets();

  /** Confirmed unflushed duration ready for persistence (never contains unverified idle tail). */
  private confirmedUnflushedByModeMs: ModeBucketMs = createEmptyModeBuckets();
  /** Elapsed ms since last flush attempt. */
  private sinceLastFlushMs = 0;

  /** Persisted today baseline synced from `dailyStudyStats`, plus local flushed delta not yet echoed back. */
  private todayPersistedBaseSec = 0;
  private localFlushedDeltaSec = 0;

  private rebatedMsTotal = 0;
  private sleepJumpsDiscarded = 0;

  private readonly listeners = new Set<() => void>();
  private cachedSnapshot: StudyFocusSnapshot | null = null;

  constructor(options: StudyFocusClockOptions = {}) {
    this.nowFn = options.now ?? (() => Date.now());
    this.scene = options.initialScene ?? 'dashboard';
    this.flushIntervalSec = Math.max(5, Math.floor(options.flushIntervalSec ?? DEFAULT_FLUSH_INTERVAL_SEC));
    this.sleepJumpThresholdMs = Math.max(
      2_000,
      Math.floor(options.sleepJumpThresholdMs ?? DEFAULT_SLEEP_JUMP_THRESHOLD_MS),
    );
    this.trailingGraceBufferMs = Math.max(
      5_000,
      Math.floor((options.trailingGraceBufferSec ?? DEFAULT_TRAILING_GRACE_BUFFER_SEC) * 1000),
    );
    this.onFlush = options.onFlush;
    this.todayPersistedBaseSec = Math.max(0, Math.floor(options.initialTodaySec ?? 0));

    const startNow = this.nowFn();
    this.lastTickAtMs = startNow;
    this.lastActivityAtMs = startNow;
  }

  public setFlushHandler(handler?: (payload: FocusFlushPayload) => void): void {
    this.onFlush = handler;
  }

  /**
   * Synchronizes today's persisted active seconds from `dailyStudyStats` without double-counting
   * recently flushed increments.
   */
  public syncTodayPersistedSec(persistedSec: number): void {
    const safe = Math.max(0, Math.floor(Number.isFinite(persistedSec) ? persistedSec : 0));
    if (safe === this.todayPersistedBaseSec && this.localFlushedDeltaSec === 0) return;
    this.todayPersistedBaseSec = safe;
    this.localFlushedDeltaSec = 0;
    this.invalidateAndNotify();
  }

  public setScene(scene: FocusRouteScene, options?: { resetSession?: boolean }): void {
    const sceneChanged = this.scene !== scene;
    const shouldReset = Boolean(options?.resetSession);
    if (!sceneChanged && !shouldReset) return;

    // Settle up to current timestamp before switching mode buckets
    this.tick();

    if (sceneChanged) {
      this.scene = scene;
    }
    if (shouldReset) {
      this.confirmedSessionMs = 0;
      this.provisionalIdleMs = 0;
      this.provisionalByModeMs = createEmptyModeBuckets();
    }
    this.invalidateAndNotify();
  }

  public resetSession(): void {
    this.tick();
    this.confirmedSessionMs = 0;
    this.provisionalIdleMs = 0;
    this.provisionalByModeMs = createEmptyModeBuckets();
    this.invalidateAndNotify();
  }

  /**
   * Records a genuine user interaction (click, key, scroll, wheel, touch, selection).
   * Promotes any buffered silent thinking time into confirmed focus and resumes if idle-paused.
   */
  public recordActivity(): void {
    const now = this.nowFn();

    // Advance up to current moment first if running and no sleep jump occurred
    if (this.status === 'running') {
      const deltaMs = now - this.lastTickAtMs;
      if (deltaMs > this.sleepJumpThresholdMs) {
        this.sleepJumpsDiscarded += 1;
        this.rebateProvisionalTail();
        this.lastTickAtMs = now;
      } else if (deltaMs > 0) {
        this.accumulateRunningSlice(deltaMs, now);
        this.sinceLastFlushMs += deltaMs;
        this.lastTickAtMs = now;
      }
    } else {
      this.lastTickAtMs = now;
    }

    // User proved active presence -> promote all provisional silent thinking time into confirmed focus
    this.promoteProvisionalToConfirmed();
    this.lastActivityAtMs = now;

    if (this.isPageVisible && !this.isWindowFocused) {
      this.isWindowFocused = true;
    }

    if ((this.status === 'idle_paused' || this.status === 'background_paused') && this.isPageVisible && this.isWindowFocused) {
      this.status = 'running';
    }

    this.invalidateAndNotify();
  }

  public setVisibility(visible: boolean): void {
    const now = this.nowFn();
    if (this.isPageVisible === visible) return;

    if (!visible) {
      this.handleEnterBackground(now);
      this.isPageVisible = false;
    } else {
      this.isPageVisible = true;
      this.handleResumeForeground(now);
    }
    this.invalidateAndNotify();
  }

  public setWindowFocused(focused: boolean): void {
    const now = this.nowFn();
    if (this.isWindowFocused === focused) return;

    if (!focused) {
      this.handleEnterBackground(now);
      this.isWindowFocused = false;
    } else {
      this.isWindowFocused = true;
      this.handleResumeForeground(now);
    }
    this.invalidateAndNotify();
  }

  /**
   * Advances the focus clock by one step using the configured `now()` clock.
   * Safe to invoke every 1000ms (or manually in unit tests).
   */
  public tick(): StudyFocusSnapshot {
    const now = this.nowFn();
    const deltaMs = now - this.lastTickAtMs;
    this.lastTickAtMs = now;

    if (deltaMs <= 0) {
      return this.getSnapshot();
    }

    // 1. OS sleep / lid-close / frozen tab jump guard: discard entire abnormal jump
    if (deltaMs > this.sleepJumpThresholdMs) {
      this.sleepJumpsDiscarded += 1;
      const thresholdMs = getSceneIdleThresholdMs(this.scene);
      if (this.status === 'running' && now - this.lastActivityAtMs >= thresholdMs) {
        this.rebateProvisionalTail();
        this.status = 'idle_paused';
      }
      this.invalidateAndNotify();
      return this.getSnapshot();
    }

    // 2. Background paused: never accumulate time
    if (!this.isPageVisible || !this.isWindowFocused) {
      if (this.status !== 'background_paused') {
        this.status = 'background_paused';
        this.invalidateAndNotify();
      }
      return this.getSnapshot();
    }

    // 3. Idle paused: wait until user interacts again
    if (this.status === 'idle_paused') {
      return this.getSnapshot();
    }

    // 4. Running: check whether idle grace threshold has been exceeded
    const thresholdMs = getSceneIdleThresholdMs(this.scene);
    const idleElapsedMs = Math.max(0, now - this.lastActivityAtMs);
    if (idleElapsedMs >= thresholdMs) {
      // Transition cleanly to idle_paused and rebate pure trailing idle tail
      this.rebateProvisionalTail();
      this.status = 'idle_paused';
      // Flush any earlier confirmed seconds so prior genuine focus is safely persisted
      this.flushConfirmed(false);
      this.invalidateAndNotify();
      return this.getSnapshot();
    }

    // 5. Genuine active / thinking window: accumulate slice
    this.accumulateRunningSlice(deltaMs, now);
    this.sinceLastFlushMs += deltaMs;

    if (this.sinceLastFlushMs >= this.flushIntervalSec * 1000) {
      this.flushConfirmed(false);
    }

    this.invalidateAndNotify();
    return this.getSnapshot();
  }

  /**
   * Immediately flushes any confirmed (non-provisional) focus seconds to the persistence handler.
   */
  public flushNow(): FocusFlushPayload | null {
    const payload = this.flushConfirmed(true);
    if (payload) {
      this.invalidateAndNotify();
    }
    return payload;
  }

  public getSnapshot(): StudyFocusSnapshot {
    if (this.cachedSnapshot) return this.cachedSnapshot;
    const now = this.nowFn();
    const thresholdMs = getSceneIdleThresholdMs(this.scene);
    const mode = sceneToDurationMode(this.scene);
    const sessionActiveSec = Math.floor((this.confirmedSessionMs + this.provisionalIdleMs) / 1000);
    const pendingFlushSec = Math.floor(sumModeBuckets(this.confirmedUnflushedByModeMs) / 1000);
    const liveUnpersistedSec = Math.floor(
      (sumModeBuckets(this.confirmedUnflushedByModeMs) + this.provisionalIdleMs) / 1000,
    );
    const todayTotalSec = Math.max(
      0,
      this.todayPersistedBaseSec + this.localFlushedDeltaSec + liveUnpersistedSec,
    );

    this.cachedSnapshot = {
      status: this.status,
      scene: this.scene,
      mode,
      sessionActiveSec,
      pendingFlushSec,
      idleThresholdSec: Math.round(thresholdMs / 1000),
      idleElapsedSec: Math.max(0, Math.floor((now - this.lastActivityAtMs) / 1000)),
      todayTotalSec,
      rebatedSecTotal: Math.floor(this.rebatedMsTotal / 1000),
      sleepJumpsDiscarded: this.sleepJumpsDiscarded,
    };
    return this.cachedSnapshot;
  }

  public getActiveSessionMetrics(): ActiveFocusSessionMetrics {
    const snap = this.getSnapshot();
    return {
      activeSec: snap.sessionActiveSec,
      status: snap.status,
      scene: snap.scene,
      mode: snap.mode,
      todayTotalSec: snap.todayTotalSec,
    };
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * Attaches browser activity, visibility, focus/blur listeners and the 1s tick interval.
   * Returns a full cleanup disposer that flushes verified seconds before teardown.
   */
  public attachDomListeners(): () => void {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return () => undefined;
    }

    // Initialize visibility/focus state from live browser environment
    this.isPageVisible = document.visibilityState !== 'hidden';
    this.isWindowFocused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    const initNow = this.nowFn();
    this.lastTickAtMs = initNow;
    this.lastActivityAtMs = initNow;
    this.status = this.isPageVisible && this.isWindowFocused ? 'running' : 'background_paused';
    this.invalidateAndNotify();

    let lastContinuousEventAt = 0;
    const onDiscreteActivity = () => {
      this.recordActivity();
    };
    const onContinuousActivity = () => {
      const now = this.nowFn();
      if (now - lastContinuousEventAt < 250) return;
      lastContinuousEventAt = now;
      this.recordActivity();
    };
    const onVisibilityChange = () => {
      this.setVisibility(document.visibilityState !== 'hidden');
    };
    const onFocus = () => {
      this.setWindowFocused(true);
    };
    const onBlur = () => {
      this.setWindowFocused(false);
    };
    const onPageHide = () => {
      this.flushNow();
    };

    window.addEventListener('pointerdown', onDiscreteActivity, { passive: true });
    window.addEventListener('keydown', onDiscreteActivity, { passive: true });
    window.addEventListener('touchstart', onDiscreteActivity, { passive: true });
    window.addEventListener('wheel', onContinuousActivity, { passive: true });
    window.addEventListener('scroll', onContinuousActivity, { passive: true, capture: true });
    document.addEventListener('selectionchange', onContinuousActivity, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pagehide', onPageHide);

    const intervalId = window.setInterval(() => {
      this.tick();
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
      this.flushNow();
      window.removeEventListener('pointerdown', onDiscreteActivity);
      window.removeEventListener('keydown', onDiscreteActivity);
      window.removeEventListener('touchstart', onDiscreteActivity);
      window.removeEventListener('wheel', onContinuousActivity);
      window.removeEventListener('scroll', onContinuousActivity, true);
      document.removeEventListener('selectionchange', onContinuousActivity);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onPageHide);
    };
  }

  private handleEnterBackground(now: number): void {
    if (this.status === 'running') {
      const deltaMs = now - this.lastTickAtMs;
      if (deltaMs > this.sleepJumpThresholdMs) {
        this.sleepJumpsDiscarded += 1;
        this.rebateProvisionalTail();
      } else if (deltaMs > 0) {
        this.accumulateRunningSlice(deltaMs, now);
      }
      // Rebate any unconfirmed pre-away silence before pausing so it can never be promoted on return
      if (this.provisionalIdleMs > 0) {
        this.rebateProvisionalTail();
      }
      // Flush all confirmed focus seconds before pausing in background
      this.flushConfirmed(true);
    } else if (this.provisionalIdleMs > 0) {
      this.rebateProvisionalTail();
    }
    this.lastTickAtMs = now;
    this.status = 'background_paused';
  }

  private handleResumeForeground(now: number): void {
    this.lastTickAtMs = now;
    if (this.isPageVisible && this.isWindowFocused) {
      // Returning to active study tab counts as fresh presence
      this.lastActivityAtMs = now;
      this.status = 'running';
    }
  }

  private accumulateRunningSlice(deltaMs: number, now: number): void {
    const mode = sceneToDurationMode(this.scene);
    const prevIdleMs = Math.max(0, now - deltaMs - this.lastActivityAtMs);
    const currIdleMs = Math.max(0, now - this.lastActivityAtMs);
    const thresholdMs = getSceneIdleThresholdMs(this.scene);
    const graceCapMs = Math.min(this.trailingGraceBufferMs, thresholdMs);

    if (currIdleMs <= graceCapMs) {
      // Fully inside immediate post-interaction grace window -> confirmed focus
      this.confirmedSessionMs += deltaMs;
      this.confirmedUnflushedByModeMs[mode] += deltaMs;
      return;
    }

    if (prevIdleMs < graceCapMs) {
      // Slice straddles the grace boundary: split confirmed part vs provisional idle tail
      const confirmedPart = Math.min(deltaMs, graceCapMs - prevIdleMs);
      const provisionalPart = Math.max(0, deltaMs - confirmedPart);
      if (confirmedPart > 0) {
        this.confirmedSessionMs += confirmedPart;
        this.confirmedUnflushedByModeMs[mode] += confirmedPart;
      }
      if (provisionalPart > 0) {
        this.provisionalIdleMs += provisionalPart;
        this.provisionalByModeMs[mode] += provisionalPart;
      }
      return;
    }

    // Beyond grace buffer while awaiting either next interaction or idle timeout
    this.provisionalIdleMs += deltaMs;
    this.provisionalByModeMs[mode] += deltaMs;
  }

  private promoteProvisionalToConfirmed(): void {
    if (this.provisionalIdleMs <= 0) return;
    this.confirmedSessionMs += this.provisionalIdleMs;
    const modes: readonly FocusSceneMode[] = ['reading', 'flashcards', 'exam', 'review'];
    for (const m of modes) {
      if (this.provisionalByModeMs[m] > 0) {
        this.confirmedUnflushedByModeMs[m] += this.provisionalByModeMs[m];
        this.provisionalByModeMs[m] = 0;
      }
    }
    this.provisionalIdleMs = 0;
  }

  private rebateProvisionalTail(): void {
    if (this.provisionalIdleMs <= 0) return;
    this.rebatedMsTotal += this.provisionalIdleMs;
    this.provisionalIdleMs = 0;
    this.provisionalByModeMs = createEmptyModeBuckets();
  }

  private flushConfirmed(force: boolean): FocusFlushPayload | null {
    const modes: readonly FocusSceneMode[] = ['reading', 'flashcards', 'exam', 'review'];
    const durationByMode: FocusDurationByMode = {};
    let totalSec = 0;

    for (const m of modes) {
      const wholeSec = Math.floor(this.confirmedUnflushedByModeMs[m] / 1000);
      if (wholeSec > 0) {
        durationByMode[m] = wholeSec;
        totalSec += wholeSec;
      }
    }

    if (totalSec <= 0) {
      if (force) this.sinceLastFlushMs = 0;
      return null;
    }

    // Deduct only the exact flushed whole seconds (keep sub-second remainder accurate)
    for (const m of modes) {
      const flushedSec = durationByMode[m] ?? 0;
      if (flushedSec > 0) {
        this.confirmedUnflushedByModeMs[m] -= flushedSec * 1000;
      }
    }

    this.sinceLastFlushMs = 0;
    this.localFlushedDeltaSec += totalSec;

    const payload: FocusFlushPayload = {
      activeDurationSec: totalSec,
      durationByMode,
      scene: this.scene,
    };

    try {
      this.onFlush?.(payload);
    } catch {
      // Never let persistence failure break live timer ticking
    }

    return payload;
  }

  private invalidateAndNotify(): void {
    this.cachedSnapshot = null;
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // isolate subscriber errors
      }
    }
  }
}
