/**
 * ScholarKit v4.1 React-Decoupled Singleton AI Image Task Manager (P0-2, P0-3).
 *
 * Key architectural invariants:
 * - Lives completely outside React component lifecycle so switching threads or closing
 *   the AI drawer NEVER aborts in-flight paid image generations or revokes ObjectURLs
 *   currently open inside `MediaInspector`.
 * - `AiImageGenBlock` subscribes cleanly via `useSyncExternalStore` keyed by `taskKey`
 *   (zero re-renders during 30fps prose streaming).
 * - Enforces per-turn auto-generation cap (`MAX_AUTO_IMAGES_PER_TURN = 2`), idempotent
 *   deduplication across stream early-start -> persisted render, 60s timeout, and a 2.2s
 *   non-blocking cancellable arming grace window (`Stage 0.5: ARMING`) for implicit triggers.
 * - Manages ObjectURLs via a bounded LRU pool (cap 60) and supports targeted aborts on
 *   message delete/edit/retry and thread deletion.
 */

import { loadAiConfig, type AiConfigState, type AiImageAspectRatio } from './ai-config';
import {
  generateAiImage,
  normalizeAspectRatio,
  resolveEffectiveImageGenConfig,
  type GeneratedImageResult,
  type ImageGenDirective,
} from './ai-image';
import {
  computeImagePromptKey,
  getLatestCachedImageByPromptKey,
} from './media-cache';

export const MAX_AUTO_IMAGES_PER_TURN = 2;
export const DEFAULT_IMPLICIT_ARMING_GRACE_MS = 2200;
const DEFAULT_IMAGE_TIMEOUT_MS = 60_000;
const MAX_MANAGED_OBJECT_URLS = 60;

export type AiImageTaskStatus =
  | 'streaming_spec'
  | 'arming'
  | 'running'
  | 'done'
  | 'error'
  | 'cancelled'
  | 'queued_manual'
  | 'malformed';

export interface AiImageTaskSnapshot {
  taskKey: string;
  directiveKey: string;
  threadId?: string;
  messageId?: string;
  slotIndex: number;
  status: AiImageTaskStatus;
  directive: ImageGenDirective;
  effectivePrompt: string;
  effectiveAspectRatio: AiImageAspectRatio;
  armingDeadlineMs?: number;
  armingGraceMs?: number;
  result?: GeneratedImageResult;
  errorMsg?: string;
  manualReason?: string;
  cacheHydrated: boolean;
  /** True when this task came from an implicit natural-language trigger (can prompt mute-thread after cancel). */
  wasImplicitTrigger?: boolean;
  updatedAt: number;
}

interface InternalTaskEntry {
  snapshot: AiImageTaskSnapshot;
  abortController?: AbortController;
  armingTimer?: ReturnType<typeof setTimeout>;
  timeoutTimer?: ReturnType<typeof setTimeout>;
  hydratingPromise?: Promise<void>;
}

type Listener = () => void;

export type ImageGeneratorFn = typeof generateAiImage;

export class AiImageTaskManager {
  private readonly tasks = new Map<string, InternalTaskEntry>();
  private readonly keyListeners = new Map<string, Set<Listener>>();
  private readonly globalListeners = new Set<Listener>();
  private readonly objectUrlLru = new Map<string, string>(); // key -> blob: URL
  private readonly pinnedUrls = new Set<string>();
  private readonly autoCountByMessage = new Map<string, number>();
  private generatorFn: ImageGeneratorFn = generateAiImage;
  private configLoader: () => AiConfigState = loadAiConfig;

  /** Dependency injection hook for deterministic unit tests. */
  setAdaptersForTest(adapters: {
    generateImage?: ImageGeneratorFn;
    loadConfig?: () => AiConfigState;
  }): void {
    if (adapters.generateImage) this.generatorFn = adapters.generateImage;
    if (adapters.loadConfig) this.configLoader = adapters.loadConfig;
  }

  resetForTest(): void {
    for (const entry of this.tasks.values()) {
      if (entry.armingTimer) clearTimeout(entry.armingTimer);
      if (entry.timeoutTimer) clearTimeout(entry.timeoutTimer);
      entry.abortController?.abort();
    }
    this.tasks.clear();
    this.keyListeners.clear();
    this.globalListeners.clear();
    this.autoCountByMessage.clear();
    for (const url of this.objectUrlLru.values()) {
      if (url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    }
    this.objectUrlLru.clear();
    this.pinnedUrls.clear();
    this.generatorFn = generateAiImage;
    this.configLoader = loadAiConfig;
  }

  /** Prevents LRU eviction from revoking a Blob URL currently open in MediaInspector. */
  pinObjectUrl(url: string | null | undefined): void {
    if (url && url.startsWith('blob:')) {
      this.pinnedUrls.add(url);
    }
  }

  unpinObjectUrl(url: string | null | undefined): void {
    if (url) this.pinnedUrls.delete(url);
  }

  private trackObjectUrl(key: string, url: string): void {
    if (!url.startsWith('blob:')) return;
    const prev = this.objectUrlLru.get(key);
    if (prev && prev !== url && !this.pinnedUrls.has(prev)) {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(prev);
      }
    }
    this.objectUrlLru.delete(key);
    this.objectUrlLru.set(key, url);

    if (this.objectUrlLru.size > MAX_MANAGED_OBJECT_URLS) {
      for (const [oldKey, oldUrl] of this.objectUrlLru.entries()) {
        if (this.objectUrlLru.size <= MAX_MANAGED_OBJECT_URLS) break;
        if (oldKey === key || this.pinnedUrls.has(oldUrl)) continue;
        this.objectUrlLru.delete(oldKey);
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(oldUrl);
        }
      }
    }
  }

  private emit(taskKey: string): void {
    const specific = this.keyListeners.get(taskKey);
    if (specific) {
      for (const fn of specific) fn();
    }
    for (const fn of this.globalListeners) fn();
  }

  subscribe(taskKey: string, listener: Listener): () => void {
    let set = this.keyListeners.get(taskKey);
    if (!set) {
      set = new Set();
      this.keyListeners.set(taskKey, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) {
        this.keyListeners.delete(taskKey);
      }
    };
  }

  subscribeAll(listener: Listener): () => void {
    this.globalListeners.add(listener);
    return () => {
      this.globalListeners.delete(listener);
    };
  }

  getSnapshot(taskKey: string): AiImageTaskSnapshot | undefined {
    return this.tasks.get(taskKey)?.snapshot;
  }

  computeDirectiveKey(directive: ImageGenDirective, slotSuffix?: string): string {
    const base = computeImagePromptKey(directive.prompt, directive.aspectRatio);
    return slotSuffix ? `${base}:${slotSuffix}` : base;
  }

  private updateEntry(
    taskKey: string,
    patch: Partial<AiImageTaskSnapshot>,
  ): AiImageTaskSnapshot | undefined {
    const entry = this.tasks.get(taskKey);
    if (!entry) return undefined;
    entry.snapshot = {
      ...entry.snapshot,
      ...patch,
      updatedAt: Date.now(),
    };
    this.emit(taskKey);
    return entry.snapshot;
  }

  /**
   * Registers or retrieves a task for a persisted/rendered `AiImageGenBlock`,
   * triggering one-shot IndexedDB cache hydration without ever auto-triggering paid API calls.
   */
  ensureHydratedTask(params: {
    directive: ImageGenDirective;
    slotSuffix?: string;
    threadId?: string;
    messageId?: string;
    slotIndex?: number;
  }): AiImageTaskSnapshot {
    const directiveKey = this.computeDirectiveKey(params.directive, params.slotSuffix);
    const taskKey = directiveKey;
    const existing = this.tasks.get(taskKey);
    if (existing) {
      // Attach threadId/messageId if missing on an earlier entry
      if (
        (params.threadId && !existing.snapshot.threadId) ||
        (params.messageId && !existing.snapshot.messageId)
      ) {
        return this.updateEntry(taskKey, {
          threadId: existing.snapshot.threadId ?? params.threadId,
          messageId: existing.snapshot.messageId ?? params.messageId,
        })!;
      }
      return existing.snapshot;
    }

    const initial: AiImageTaskSnapshot = {
      taskKey,
      directiveKey,
      threadId: params.threadId,
      messageId: params.messageId,
      slotIndex: params.slotIndex ?? 0,
      status: 'queued_manual',
      directive: params.directive,
      effectivePrompt: params.directive.prompt,
      effectiveAspectRatio: params.directive.aspectRatio,
      cacheHydrated: false,
      updatedAt: Date.now(),
    };

    const entry: InternalTaskEntry = { snapshot: initial };
    this.tasks.set(taskKey, entry);

    // Async IndexedDB hydration by indexed `promptKey`
    entry.hydratingPromise = getLatestCachedImageByPromptKey(directiveKey)
      .catch(() => null)
      .then((cached) => {
        const current = this.tasks.get(taskKey);
        if (!current) return;
        // Do not clobber a running or already finished task
        if (current.snapshot.status === 'running' || current.snapshot.status === 'done') {
          if (!current.snapshot.cacheHydrated) {
            this.updateEntry(taskKey, { cacheHydrated: true });
          }
          return;
        }
        if (cached && cached.blob) {
          let displayUrl = '';
          if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            displayUrl = URL.createObjectURL(cached.blob);
            this.trackObjectUrl(taskKey, displayUrl);
          }
          const result: GeneratedImageResult = {
            blobId: cached.id,
            displayUrl,
            isTemporaryUrl: false,
            mimeType: cached.mimeType,
          };
          this.updateEntry(taskKey, {
            status: 'done',
            result,
            effectivePrompt: cached.prompt || current.snapshot.effectivePrompt,
            effectiveAspectRatio: normalizeAspectRatio(
              cached.aspectRatio,
              current.snapshot.effectiveAspectRatio,
            ),
            cacheHydrated: true,
          });
        } else {
          this.updateEntry(taskKey, { cacheHydrated: true });
        }
      });

    return initial;
  }

  /**
   * Registers a malformed task card emitted by `IncrementalProtocolIsolator`
   * so unclosed or damaged specs never hang silently.
   */
  registerMalformedTask(params: {
    threadId?: string;
    messageId?: string;
    slotIndex: number;
    rawPayload: string;
    errorReason: string;
  }): AiImageTaskSnapshot {
    const taskKey = `malformed:${params.messageId ?? 'live'}:${params.slotIndex}`;
    const directive: ImageGenDirective = {
      prompt: params.rawPayload.slice(0, 600),
      aspectRatio: '16:9',
      caption: 'Malformed Image Spec',
    };
    const snap: AiImageTaskSnapshot = {
      taskKey,
      directiveKey: taskKey,
      threadId: params.threadId,
      messageId: params.messageId,
      slotIndex: params.slotIndex,
      status: 'malformed',
      directive,
      effectivePrompt: directive.prompt,
      effectiveAspectRatio: '16:9',
      errorMsg: params.errorReason,
      cacheHydrated: true,
      updatedAt: Date.now(),
    };
    this.tasks.set(taskKey, { snapshot: snap });
    this.emit(taskKey);
    return snap;
  }

  /**
   * Early-starts an image task directly from the SSE stream once a task block closes.
   * Strictly enforces:
   * 1) `allowAutoImageGenThisTurn` trusted token (P0-1)
   * 2) Global imageGen enabled & valid config + `!threadDisableImageGen`
   * 3) Per-turn cap `slotIndex < MAX_AUTO_IMAGES_PER_TURN` (2)
   * 4) Idempotency by `directiveKey` (never bills twice for the same directive)
   * 5) `graceMs = 0` for explicit triggers vs `graceMs = 2200` Stage 0.5 ARMING for implicit triggers
   */
  enqueueFromStream(params: {
    directive: ImageGenDirective;
    slotSuffix?: string;
    threadId: string;
    messageId: string;
    slotIndex: number;
    allowAutoImageGenThisTurn: boolean;
    graceMs: 0 | 2200;
    threadDisableImageGen?: boolean;
  }): AiImageTaskSnapshot {
    const directiveKey = this.computeDirectiveKey(params.directive, params.slotSuffix);
    const taskKey = directiveKey;

    // Idempotency guard: if this exact directive is already arming/running/done, return it directly
    const existing = this.tasks.get(taskKey);
    if (
      existing &&
      (existing.snapshot.status === 'arming' ||
        existing.snapshot.status === 'running' ||
        existing.snapshot.status === 'done')
    ) {
      return existing.snapshot;
    }

    const cfg = this.configLoader();
    const resolved = resolveEffectiveImageGenConfig(cfg);
    const currentAutoCount = this.autoCountByMessage.get(params.messageId) ?? 0;

    let manualReason: string | undefined;
    if (!params.allowAutoImageGenThisTurn) {
      manualReason = 'not_armed_this_turn';
    } else if (params.threadDisableImageGen) {
      manualReason = 'thread_disabled';
    } else if (!resolved) {
      manualReason = 'config_not_ready';
    } else if (params.slotIndex >= MAX_AUTO_IMAGES_PER_TURN || currentAutoCount >= MAX_AUTO_IMAGES_PER_TURN) {
      manualReason = 'turn_quota_exceeded';
    }

    const snap: AiImageTaskSnapshot = {
      taskKey,
      directiveKey,
      threadId: params.threadId,
      messageId: params.messageId,
      slotIndex: params.slotIndex,
      status: manualReason ? 'queued_manual' : params.graceMs > 0 ? 'arming' : 'running',
      directive: params.directive,
      effectivePrompt: params.directive.prompt,
      effectiveAspectRatio: params.directive.aspectRatio,
      ...(manualReason ? { manualReason } : {}),
      ...(params.graceMs > 0 && !manualReason
        ? {
            armingGraceMs: params.graceMs,
            armingDeadlineMs: Date.now() + params.graceMs,
            wasImplicitTrigger: true,
          }
        : { wasImplicitTrigger: false }),
      cacheHydrated: true,
      updatedAt: Date.now(),
    };

    const entry: InternalTaskEntry = { snapshot: snap };
    this.tasks.set(taskKey, entry);
    this.emit(taskKey);

    if (manualReason) {
      return snap;
    }

    this.autoCountByMessage.set(params.messageId, currentAutoCount + 1);

    if (params.graceMs > 0) {
      entry.armingTimer = setTimeout(() => {
        const cur = this.tasks.get(taskKey);
        if (!cur || cur.snapshot.status !== 'arming') return;
        cur.armingTimer = undefined;
        void this.executeTask(taskKey);
      }, params.graceMs);
    } else {
      void this.executeTask(taskKey);
    }

    return snap;
  }

  /**
   * Immediately executes (or re-executes) a task manually — bypasses ARMING grace window
   * and supports edited prompt & aspectRatio persisted under the original stable `directiveKey`.
   */
  triggerNow(
    taskKey: string,
    overrides?: { prompt?: string; aspectRatio?: AiImageAspectRatio },
  ): Promise<void> {
    const entry = this.tasks.get(taskKey);
    if (!entry) return Promise.resolve();
    if (entry.armingTimer) {
      clearTimeout(entry.armingTimer);
      entry.armingTimer = undefined;
    }
    const nextPrompt = overrides?.prompt?.trim() || entry.snapshot.effectivePrompt;
    const nextRatio = normalizeAspectRatio(
      overrides?.aspectRatio ?? entry.snapshot.effectiveAspectRatio,
      entry.snapshot.directive.aspectRatio,
    );
    this.updateEntry(taskKey, {
      effectivePrompt: nextPrompt,
      effectiveAspectRatio: nextRatio,
      armingDeadlineMs: undefined,
      errorMsg: undefined,
      manualReason: undefined,
    });
    return this.executeTask(taskKey);
  }

  private async executeTask(taskKey: string): Promise<void> {
    const entry = this.tasks.get(taskKey);
    if (!entry) return;

    // Abort any previous in-flight run for this exact slot
    if (entry.abortController) {
      entry.abortController.abort();
    }
    if (entry.timeoutTimer) {
      clearTimeout(entry.timeoutTimer);
      entry.timeoutTimer = undefined;
    }

    const controller = new AbortController();
    entry.abortController = controller;
    let timedOut = false;

    entry.timeoutTimer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, DEFAULT_IMAGE_TIMEOUT_MS);

    this.updateEntry(taskKey, {
      status: 'running',
      armingDeadlineMs: undefined,
      errorMsg: undefined,
    });

    try {
      const cfg = this.configLoader();
      const snap = entry.snapshot;
      const generated = await this.generatorFn(
        cfg,
        {
          prompt: snap.effectivePrompt,
          aspectRatio: snap.effectiveAspectRatio,
          caption: snap.directive.caption,
        },
        {
          signal: controller.signal,
          promptKey: snap.directiveKey,
        },
      );

      // Verify this attempt is still the active controller for this task
      const latest = this.tasks.get(taskKey);
      if (!latest || latest.abortController !== controller) {
        if (generated.displayUrl.startsWith('blob:') && typeof URL !== 'undefined') {
          URL.revokeObjectURL(generated.displayUrl);
        }
        return;
      }

      if (generated.displayUrl.startsWith('blob:')) {
        this.trackObjectUrl(taskKey, generated.displayUrl);
      }

      this.updateEntry(taskKey, {
        status: 'done',
        result: generated,
        errorMsg: undefined,
        cacheHydrated: true,
      });
    } catch (err) {
      const latest = this.tasks.get(taskKey);
      if (!latest || latest.abortController !== controller) return;

      if (controller.signal.aborted && !timedOut) {
        this.updateEntry(taskKey, {
          status: 'cancelled',
          errorMsg: undefined,
        });
      } else {
        const msg = timedOut
          ? '绘图请求超时（60s），请检查网络或点击重试'
          : err instanceof Error
            ? err.message
            : String(err);
        this.updateEntry(taskKey, {
          status: 'error',
          errorMsg: msg,
        });
      }
    } finally {
      if (entry.timeoutTimer) {
        clearTimeout(entry.timeoutTimer);
        entry.timeoutTimer = undefined;
      }
      if (entry.abortController === controller) {
        entry.abortController = undefined;
      }
    }
  }

  /** Cancels an arming or running task (0 billing if cancelled during Stage 0.5 ARMING). */
  cancelTask(taskKey: string): void {
    const entry = this.tasks.get(taskKey);
    if (!entry) return;
    if (entry.armingTimer) {
      clearTimeout(entry.armingTimer);
      entry.armingTimer = undefined;
    }
    if (entry.timeoutTimer) {
      clearTimeout(entry.timeoutTimer);
      entry.timeoutTimer = undefined;
    }
    if (entry.abortController) {
      entry.abortController.abort();
      entry.abortController = undefined;
    }
    if (entry.snapshot.status === 'arming' || entry.snapshot.status === 'running') {
      this.updateEntry(taskKey, {
        status: 'cancelled',
        armingDeadlineMs: undefined,
        errorMsg: undefined,
      });
    }
  }

  /** Targeted abort when a user deletes, edits, or retries a specific message. */
  abortByMessageId(messageId: string): number {
    if (!messageId) return 0;
    let aborted = 0;
    for (const [key, entry] of this.tasks.entries()) {
      if (entry.snapshot.messageId !== messageId) continue;
      if (entry.snapshot.status === 'arming' || entry.snapshot.status === 'running') {
        this.cancelTask(key);
        aborted++;
      }
    }
    this.autoCountByMessage.delete(messageId);
    return aborted;
  }

  /** Targeted abort when a user deletes an entire conversation thread. */
  abortByThreadId(threadId: string): number {
    if (!threadId) return 0;
    let aborted = 0;
    for (const [key, entry] of this.tasks.entries()) {
      if (entry.snapshot.threadId !== threadId) continue;
      if (entry.snapshot.status === 'arming' || entry.snapshot.status === 'running') {
        this.cancelTask(key);
        aborted++;
      }
    }
    return aborted;
  }
}

export const aiImageTaskManager = new AiImageTaskManager();
