import { createPortal } from 'react-dom';
import {
  Flame,
  RefreshCw,
  X,
  Zap,
} from 'lucide-react';
import { RAG_DEPTH_BUDGETS } from '@/engine/ai-rag';
import {
  formatCompactTokens,
  formatContextUsedPercent,
} from '@/lib/context-metrics';
import { Button } from '@/components/ui/button';
import {
  CONTEXT_BUCKET_TONE_CLASS,
  formatPlainLanguageCacheStatus,
  formatSec,
  formatWarmthCountdown,
} from './helpers';
import type { AiTutorController } from './useAiTutorController';
import { cn } from '@/lib/utils';

export function AiContextMonitorPopover({ ctrl }: { ctrl: AiTutorController }) {
  const {
    isEn,
    locale,
    t,
    contextPopoverOpen,
    setContextPopoverOpen,
    contextPopover,
    contextMonitorMetrics,
    dualCacheMetrics,
    latestAssistantTelemetry,
    persistedThreadMessages,
    activeHistoryWindow,
    activeCompactionAnchorMsg,
    workspace,
    isStreaming,
    isCompacting,
    profileReady,
    config,
    canInsertDivider,
    handleRunCompaction,
    handleInsertContextDivider,
    handleRefreshSystemPrompt,
  } = ctrl;

  const latestAssistantMsg = (() => {
    for (let i = persistedThreadMessages.length - 1; i >= 0; i--) {
      const m = persistedThreadMessages[i];
      if (m.role === 'assistant') return m;
    }
    return undefined;
  })();
  const latestAssistantDiagnosis = latestAssistantMsg?.cacheDiagnosis;
  const latestRetrievalMeta =
    latestAssistantMsg?.retrievalTelemetry ?? latestAssistantMsg?.retrievalMeta;
  const latestKbToolCount = latestAssistantMsg?.kbToolTrace?.length ?? 0;
  const plainCacheStatus = formatPlainLanguageCacheStatus(
    latestAssistantDiagnosis,
    latestAssistantTelemetry ?? undefined,
    t,
  );

  return (
    <>
      {/* ACV-Inspired Context Window Monitor Popover */}
      {contextPopoverOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={contextPopover.popoverRef}
            {...contextPopover.popoverProps}
            data-testid="ai-context-monitor-popover"
            className="no-print fixed z-[55] rounded-xl border border-border-strong bg-surface p-3 text-left text-foreground shadow-xl dark:shadow-[0_14px_34px_rgba(18,22,30,0.48)] dark:ring-1 dark:ring-[#ECEFF4]/8 space-y-3"
          >
            {/* 1. Top Summary */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="text-xs font-semibold text-foreground">
                    {isEn ? 'Context Window Monitor' : '上下文窗口监控'}
                  </span>
                  <span className="rounded border border-border bg-surface-subtle px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground">
                    {contextMonitorMetrics.hasActiveContextData
                      ? contextMonitorMetrics.usageSource === 'actual'
                        ? isEn
                          ? 'Actual'
                          : '实报'
                        : isEn
                          ? 'Est.'
                          : '估算'
                      : isEn
                        ? 'Pending'
                        : '待统计'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="rounded border border-border bg-surface-subtle px-1.5 py-0.2 font-mono text-[10px] text-muted-foreground">
                    {isEn && contextMonitorMetrics.modelLimitInfo.label === '默认 128K'
                      ? 'Default 128K'
                      : contextMonitorMetrics.modelLimitInfo.label}
                  </span>
                  <button
                    type="button"
                    aria-label={isEn ? 'Close context monitor' : '关闭上下文监控'}
                    onClick={() => setContextPopoverOpen(false)}
                    className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              <div className="flex items-baseline justify-between gap-2 tabular-nums">
                <div className="font-mono text-sm font-semibold text-foreground">
                  {contextMonitorMetrics.hasActiveContextData
                    ? `${formatCompactTokens(contextMonitorMetrics.usedTokens)} / ${formatCompactTokens(
                        contextMonitorMetrics.effectiveBudgetTokens,
                      )}`
                    : `— / ${formatCompactTokens(contextMonitorMetrics.effectiveBudgetTokens)}`}
                  <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                    ({formatContextUsedPercent(contextMonitorMetrics.budget.usedPct)} ·{' '}
                    {isEn ? 'Active budget' : '当前预算'})
                  </span>
                </div>
                <span className="font-mono text-[10.5px] text-muted-foreground">
                  {isEn ? 'Model cap ' : '模型上限 '}
                  {formatCompactTokens(contextMonitorMetrics.modelLimitInfo.limitTokens)}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[10.5px] tabular-nums">
                <div className="rounded-md border border-border bg-surface-subtle/45 px-2 py-1">
                  <div className="text-muted-foreground">
                    {isEn ? 'To 72% compact line' : '距 72% 压缩建议线'}
                  </div>
                  <div className="font-mono font-semibold text-foreground">
                    {contextMonitorMetrics.hasActiveContextData
                      ? isEn
                        ? `${formatCompactTokens(contextMonitorMetrics.budget.distToCompactTokens)} left`
                        : `距压缩线余 ${formatCompactTokens(
                            contextMonitorMetrics.budget.distToCompactTokens,
                          )}`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-surface-subtle/45 px-2 py-1">
                  <div className="text-muted-foreground">
                    {isEn ? 'Model window remaining' : '模型总窗口余量'}
                  </div>
                  <div className="font-mono font-semibold text-foreground">
                    {isEn
                      ? `${formatCompactTokens(contextMonitorMetrics.modelWindowRemaining)} left`
                      : `模型总窗口余 ${formatCompactTokens(contextMonitorMetrics.modelWindowRemaining)}`}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Stacked Horizontal Bucket Bar */}
            <div className="space-y-1.5">
              <div className="relative h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                <div className="flex h-full w-full">
                  {contextMonitorMetrics.budget.buckets.map((bucket) => {
                    const widthPct =
                      bucket.sharePct !== null ? Math.min(100, Math.max(0, bucket.sharePct)) : 0;
                    if (widthPct <= 0) return null;
                    return (
                      <div
                        key={bucket.key}
                        style={{ width: `${widthPct}%` }}
                        title={`${bucket.label}: ${formatCompactTokens(bucket.tokens)} (${formatContextUsedPercent(bucket.sharePct)})`}
                        className={cn(
                          'h-full transition-all',
                          CONTEXT_BUCKET_TONE_CLASS[bucket.key] ?? 'bg-primary',
                        )}
                      />
                    );
                  })}
                </div>
                <span
                  aria-hidden="true"
                  title={isEn ? '72% compaction threshold' : '72% 压缩建议线'}
                  style={{ left: '72%' }}
                  className="pointer-events-none absolute inset-y-0 w-px bg-foreground/60"
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] text-muted-foreground tabular-nums">
                {contextMonitorMetrics.budget.buckets.map((bucket) => (
                  <span key={bucket.key} className="inline-flex items-center gap-1">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'h-1.5 w-1.5 rounded-full',
                        CONTEXT_BUCKET_TONE_CLASS[bucket.key] ?? 'bg-primary',
                      )}
                    />
                    <span>{bucket.label}</span>
                    <span className="font-mono">
                      {contextMonitorMetrics.hasActiveContextData
                        ? formatCompactTokens(bucket.tokens)
                        : '—'}
                    </span>
                  </span>
                ))}
              </div>
            </div>

            {/* 3. Cache & Speed Telemetry Row */}
            <div className="rounded-lg border border-border bg-surface-subtle/40 px-2.5 py-2 space-y-1 text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  <Zap className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                  {(() => {
                    if (!isEn) {
                      return dualCacheMetrics.summaryText || '缓存命中 —';
                    }
                    const turnHit = dualCacheMetrics.turn.hitPct;
                    const sessionHit = dualCacheMetrics.session.hitPct;
                    if (turnHit !== null && sessionHit !== null) {
                      const tStr = formatContextUsedPercent(turnHit);
                      const sStr = formatContextUsedPercent(sessionHit);
                      return tStr !== sStr || dualCacheMetrics.session.evaluatedTurns > 1
                        ? `Turn cache ${tStr} · Session ${sStr}`
                        : `Cache hit ${tStr}`;
                    }
                    if (sessionHit !== null) {
                      return `Session cache ${formatContextUsedPercent(sessionHit)}`;
                    }
                    if (turnHit !== null) {
                      return `Turn cache ${formatContextUsedPercent(turnHit)}`;
                    }
                    return 'Cache hit —';
                  })()}
                </span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-1.5 py-0.2 text-[10px]',
                    dualCacheMetrics.warmth.isWarm
                      ? 'bg-sem-ok-soft/60 text-sem-ok font-medium'
                      : 'bg-surface text-muted-foreground',
                  )}
                >
                  <Flame className="h-2.5 w-2.5" strokeWidth={1.75} />
                  {dualCacheMetrics.warmth.isWarm
                    ? isEn
                      ? `Warm cache · ${formatWarmthCountdown(dualCacheMetrics.warmth.remainingSec, locale)} left`
                      : `前缀缓存热态 剩余 ${formatWarmthCountdown(dualCacheMetrics.warmth.remainingSec, locale)}`
                    : isEn
                      ? 'Cold'
                      : '冷态'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-muted-foreground font-mono text-[10px]">
                <span>
                  TTFT:{' '}
                  {latestAssistantTelemetry?.ttftMs != null
                    ? formatSec(latestAssistantTelemetry.ttftMs)
                    : '—'}
                </span>
                <span>
                  {isEn ? 'Stream: ' : '稳态: '}
                  {latestAssistantTelemetry?.streamingTps != null
                    ? `${latestAssistantTelemetry.streamingTps} tok/s`
                    : latestAssistantTelemetry?.tokensPerSec != null
                      ? `${latestAssistantTelemetry.tokensPerSec} tok/s`
                      : '—'}
                </span>
                <span>
                  {isEn ? 'E2E: ' : '端到端: '}
                  {latestAssistantTelemetry?.e2eTps != null
                    ? `${latestAssistantTelemetry.e2eTps} tok/s`
                    : '—'}
                </span>
              </div>
              {plainCacheStatus && (
                <div
                  data-testid="ai-popover-cache-diagnosis"
                  title={t('ai.cache.tooltipProviderNote')}
                  className="flex flex-wrap items-center justify-between gap-1.5 border-t border-border/50 pt-1 text-[10px]"
                >
                  <span
                    className={cn(
                      'font-medium',
                      plainCacheStatus.tone === 'ok'
                        ? 'text-sem-ok'
                        : plainCacheStatus.tone === 'warn'
                          ? 'text-sem-warn'
                          : 'text-muted-foreground',
                    )}
                  >
                    {plainCacheStatus.label}
                  </span>
                  {latestAssistantDiagnosis?.prefixHash && (
                    <span className="font-mono text-muted-foreground">
                      #{latestAssistantDiagnosis.prefixHash}
                    </span>
                  )}
                </div>
              )}
              <p className="text-[9.5px] leading-snug text-muted-foreground">
                {t('ai.cache.tooltipProviderNote')}
              </p>
            </div>

            {/* 4. Collapsible Audit Details */}
            <details className="rounded-lg border border-border bg-surface-subtle/25 px-2.5 py-1.5 text-[10.5px]">
              <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground select-none">
                {isEn ? 'Context Breakdown & Audit Details' : '上下文构成与审计明细'}
              </summary>
              <div className="mt-2 space-y-1.5 border-t border-border/60 pt-2 tabular-nums">
                <div className="space-y-1">
                  {contextMonitorMetrics.budget.buckets.map((bucket) => (
                    <div
                      key={bucket.key}
                      className="flex items-center justify-between gap-2 text-muted-foreground"
                    >
                      <span>{bucket.label}</span>
                      <span className="font-mono text-foreground">
                        {formatCompactTokens(bucket.tokens)} ({formatContextUsedPercent(bucket.sharePct)})
                      </span>
                    </div>
                  ))}
                </div>
                <div className="border-t border-border/60 pt-1.5 space-y-0.5 text-muted-foreground">
                  <div className="flex items-center justify-between">
                    <span>
                      {isEn ? 'Append-only kept turns' : 'Append-Only 保留活跃轮次'}
                    </span>
                    <span className="font-mono text-foreground">
                      {activeHistoryWindow.historyTurnsKept} /{' '}
                      {activeHistoryWindow.historyTurnsTotalSinceBoundary}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>{isEn ? 'Per-turn RAG injection cap' : '单轮新增 RAG 注入上限'}</span>
                    <span className="font-mono text-foreground">
                      {RAG_DEPTH_BUDGETS[config.contextDepth]}
                      {isEn ? ' chars' : ' 字'} ({config.contextDepth})
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>{isEn ? 'Frozen prefix replay chars' : '冻结历史回放字符数'}</span>
                    <span className="font-mono text-foreground">
                      {activeHistoryWindow.usedChars}
                      {isEn ? ' chars' : ' 字'}
                    </span>
                  </div>
                  {latestRetrievalMeta && (
                    <div className="flex items-center justify-between">
                      <span>{isEn ? 'Latest note filtering' : '最近一轮笔记筛选'}</span>
                      <span className="font-mono text-foreground">
                        {isEn
                          ? `${latestRetrievalMeta.keptCount} kept / ${latestRetrievalMeta.filteredCount} ignored`
                          : `参考 ${latestRetrievalMeta.keptCount} 段 / 忽略 ${latestRetrievalMeta.filteredCount} 段`}
                      </span>
                    </div>
                  )}
                  {latestKbToolCount > 0 && (
                    <div className="flex items-center justify-between">
                      <span>{isEn ? 'Local note lookups' : 'AI 自主翻查笔记'}</span>
                      <span className="font-mono text-foreground">
                        {isEn ? `${latestKbToolCount}x` : `${latestKbToolCount} 次`}
                      </span>
                    </div>
                  )}
                  {latestRetrievalMeta?.rerank?.persistentError && (
                    <div className="rounded border border-sem-danger/30 bg-sem-danger-soft/40 px-2 py-1 text-[10px] text-sem-danger">
                      {t('ai.rag.rerankConfigAlert', {
                        status: latestRetrievalMeta.rerank.httpStatus ?? 404,
                      })}
                    </div>
                  )}
                  {activeCompactionAnchorMsg?.compaction && (
                    <div className="flex items-center justify-between">
                      <span>{isEn ? 'Active compaction anchor' : '活跃压缩锚点'}</span>
                      <span className="font-mono text-foreground">
                        {activeCompactionAnchorMsg.compaction.mode === 'llm_summary'
                          ? isEn
                            ? 'AI'
                            : 'AI 语义'
                          : isEn
                            ? 'Local'
                            : '本地降级'}{' '}
                        ·{' '}
                        {isEn
                          ? `${activeCompactionAnchorMsg.compaction.compactedTurnCount} turns · ${activeCompactionAnchorMsg.compaction.conceptPointers.length} ptrs`
                          : `${activeCompactionAnchorMsg.compaction.compactedTurnCount} 轮 · ${activeCompactionAnchorMsg.compaction.conceptPointers.length} 指针`}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </details>

            {/* 5. Popover Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-border/70 pt-2">
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="ai-popover-compact-llm-btn"
                  disabled={
                    !profileReady ||
                    isStreaming ||
                    isCompacting !== null ||
                    activeHistoryWindow.historyTurnsTotalSinceBoundary < 1
                  }
                  onClick={() => void handleRunCompaction('llm')}
                  className="h-7 px-2 text-[11px]"
                >
                  {isCompacting === 'llm'
                    ? isEn
                      ? 'Compacting...'
                      : '压缩中…'
                    : isEn
                      ? 'AI Compact'
                      : 'AI 语义压缩'}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-testid="ai-popover-compact-local-btn"
                  disabled={
                    isStreaming ||
                    isCompacting !== null ||
                    activeHistoryWindow.historyTurnsTotalSinceBoundary < 1
                  }
                  onClick={() => void handleRunCompaction('local')}
                  className="h-7 px-2 text-[11px]"
                >
                  {isCompacting === 'local'
                    ? isEn
                      ? 'Building...'
                      : '生成中…'
                    : isEn
                      ? 'Local Compact (0 Tok)'
                      : '本地极速压缩 (0 Token)'}
                </Button>
              </div>
              <div className="flex items-center gap-1">
                {workspace.activeThread?.frozenSystemPrompt && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    data-testid="ai-popover-refresh-sysprompt-btn"
                    disabled={isStreaming}
                    onClick={() => void handleRefreshSystemPrompt()}
                    className="h-7 px-2 text-[11px] text-muted-foreground"
                  >
                    <RefreshCw className="h-3 w-3" strokeWidth={1.75} />
                    {t('ai.cache.refreshSystemPrompt')}
                  </Button>
                )}
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-testid="ai-popover-clear-context-btn"
                  disabled={!canInsertDivider}
                  onClick={() => void handleInsertContextDivider()}
                  className="h-7 px-2 text-[11px] text-muted-foreground"
                >
                  {t('ai.clearContext')}
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}

    </>
  );
}
