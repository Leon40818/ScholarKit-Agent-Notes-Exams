import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Eraser,
  FileQuestion,
  Layers,
  Link2,
  Loader2,
  Minimize2,
  Plus,
  Quote,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import {
  MOUNTABLE_AI_SKILLS,
  getMountableSkillById,
} from '@/engine/ai-prompts';
import {
  formatCompactTokens,
  formatContextUsedPercent,
} from '@/lib/context-metrics';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { AgentSkillPicker } from './AgentSkillPicker';
import { ComposerModelSwitcher } from './ComposerModelSwitcher';
import { COMPOSER_MAX_HEIGHT, COMPOSER_MIN_HEIGHT } from './helpers';
import type { AiTutorController } from './useAiTutorController';
import { cn } from '@/lib/utils';

export function AiComposer({ ctrl }: { ctrl: AiTutorController }) {
  const {
    isEn,
    t,
    pickText,
    activeCourse,
    aiContextSeed,
    clearAiContextSeed,
    seedConceptRec,
    isWrongDrillSeed,
    isMultiConceptSeed,
    hasCrossConceptConflict,
    activeQuickChips,
    composerHeight,
    isResizingComposer,
    seedQuoteExpanded,
    setSeedQuoteExpanded,
    handleComposerResizePointerDown,
    handleComposerResizeReset,
    handleComposerResizeKeyDown,
    handleComposerKeyDown,
    getModeLabel,
    getConceptDisplayTitle,
    activePromptMode,
    setActivePromptModeId,
    handleSelectPromptMode,
    mountedSkillIds,
    toggleMountedSkill,
    input,
    setInput,
    isStreaming,
    pendingQuotes,
    setPendingQuotes,
    isDistilling,
    canDistill,
    contextPopoverOpen,
    setContextPopoverOpen,
    contextPopover,
    isCompacting,
    dismissedCompactAtCount,
    setDismissedCompactAtCount,
    stallAddToWeakness,
    setStallAddToWeakness,
    stallBoostFsrs,
    setStallBoostFsrs,
    stallLowerMasteryTo2,
    setStallLowerMasteryTo2,
    setDismissedStallKey,
    setConfirmedStallKey,
    autoWeaknessApplied,
    setAutoWeaknessApplied,
    stallKey,
    stallConceptTitle,
    isStallActiveForStrip,
    composerRef,
    profileReady,
    persistedThreadMessages,
    contextMonitorMetrics,
    repeatAskStall,
    canInsertDivider,
    showOnboardingPrimary,
    abortAndPersistActiveStream,
    handleInsertContextDivider,
    handleRunCompaction,
    handleDistillMemory,
    handlePinConceptToActiveThread,
    handleNewThread,
    locateMessageById,
    sendQuestion,
    markConceptWeakness,
    resolveConceptWeakness,
    showToast,
  } = ctrl;

  return (
      <div className="shrink-0 border-t border-border bg-surface p-2.5 space-y-2">
        {/* 75% Compaction Warning Banner */}
        {contextMonitorMetrics.budget.needsCompactionWarning &&
          persistedThreadMessages.length >= 2 &&
          dismissedCompactAtCount !== persistedThreadMessages.length &&
          !isStreaming && (
            <div
              data-testid="ai-compaction-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sem-warn/40 bg-sem-warn-soft/45 px-2.5 py-1.5 text-[11px]"
            >
              <div className="flex min-w-0 flex-1 items-center gap-1.5 text-foreground">
                <Minimize2 className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
                <span className="min-w-0 break-words">
                  {isEn ? (
                    <>
                      Context usage reached{' '}
                      <strong className="font-mono tabular-nums">
                        {formatContextUsedPercent(contextMonitorMetrics.budget.usedPct)}
                      </strong>
                      . Compact now to preserve goals and keep prefix caching stable.
                    </>
                  ) : (
                    <>
                      当前上下文已达{' '}
                      <strong className="font-mono tabular-nums">
                        {formatContextUsedPercent(contextMonitorMetrics.budget.usedPct)}
                      </strong>
                      ，建议结构化压缩以保留学习目标并稳定前缀缓存。
                    </>
                  )}
                </span>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="ai-banner-compact-llm-btn"
                  disabled={!profileReady || isCompacting !== null}
                  onClick={() => void handleRunCompaction('llm')}
                  className="h-6 bg-surface px-2 text-[10.5px]"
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
                  data-testid="ai-banner-compact-local-btn"
                  disabled={isCompacting !== null}
                  onClick={() => void handleRunCompaction('local')}
                  className="h-6 px-2 text-[10.5px]"
                >
                  {isCompacting === 'local'
                    ? isEn
                      ? 'Building...'
                      : '生成中…'
                    : isEn
                      ? 'Local Compact (0 Tok)'
                      : '本地极速压缩 (0 Token)'}
                </Button>
                <button
                  type="button"
                  aria-label={isEn ? 'Dismiss compaction reminder' : '暂时忽略压缩提醒'}
                  onClick={() => setDismissedCompactAtCount(persistedThreadMessages.length)}
                  className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          )}

        {/* L1 Repeat-Ask Stall & Weakness Confirmation Strip */}
        {(isStallActiveForStrip ||
          (autoWeaknessApplied !== null && autoWeaknessApplied.key === stallKey)) && (
          <div
            data-testid="ai-stall-weakness-strip"
            className="rounded-lg border border-border-strong bg-surface-subtle/60 px-2.5 py-2 text-[11px] space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-1 items-start gap-1.5">
                <AlertTriangle
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-warn"
                  strokeWidth={1.75}
                />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="leading-snug text-foreground">
                    {autoWeaknessApplied && autoWeaknessApplied.key === stallKey
                      ? isEn
                        ? `Auto-added "${autoWeaknessApplied.titleZh}" to Weaknesses and boosted FSRS review priority (${repeatAskStall.count} consecutive follow-ups).`
                        : `已自动将「${autoWeaknessApplied.titleZh}」加入薄弱知识点本并提升 FSRS 复习优先级（近期连续追问 ${repeatAskStall.count} 次）。`
                      : isEn
                        ? `Detected ${repeatAskStall.count} repeated follow-ups on "${stallConceptTitle}". Try switching teaching mode or logging it as a weakness.`
                        : repeatAskStall.message}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label={isEn ? 'Dismiss stall banner' : '关闭卡点提示条'}
                onClick={() => {
                  if (stallKey) setDismissedStallKey(stallKey);
                  setAutoWeaknessApplied(null);
                }}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="ai-stall-switch-mode-btn"
                onClick={() => {
                  handleSelectPromptMode(repeatAskStall.suggestedModeId);
                  showToast(
                    isEn
                      ? `Switched to "${
                          repeatAskStall.suggestedModeId === 'step_derivation'
                            ? 'Step Derivation'
                            : 'Feynman Intuition'
                        }" mode`
                      : `已切换为「${
                          repeatAskStall.suggestedModeId === 'step_derivation'
                            ? '严谨分步推导'
                            : '费曼直觉类比'
                        }」模式`,
                  );
                }}
                className="h-6 bg-surface px-2 text-[10.5px]"
              >
                <Sparkles className="h-3 w-3" strokeWidth={1.75} />
                {isEn
                  ? `Switch to "${
                      repeatAskStall.suggestedModeId === 'step_derivation'
                        ? 'Step Derivation'
                        : 'Feynman Intuition'
                    }"`
                  : `切换至「${
                      repeatAskStall.suggestedModeId === 'step_derivation'
                        ? '严谨分步推导'
                        : '费曼直觉类比'
                    }」`}
              </Button>

              {autoWeaknessApplied && autoWeaknessApplied.key === stallKey ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  data-testid="ai-stall-undo-auto-weakness-btn"
                  onClick={() => {
                    void resolveConceptWeakness(autoWeaknessApplied.conceptId);
                    if (stallKey) setDismissedStallKey(stallKey);
                    setAutoWeaknessApplied(null);
                    showToast(
                      isEn
                        ? `Removed weakness flag for "${autoWeaknessApplied.titleZh}"`
                        : `已撤销「${autoWeaknessApplied.titleZh}」的薄弱标记`,
                    );
                  }}
                  className="h-6 px-2 text-[10.5px]"
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Undo Flag' : '撤销标记'}
                </Button>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <FilterCheckbox
                    size="xs"
                    tone="primary"
                    data-testid="ai-stall-chk-weakness"
                    checked={stallAddToWeakness}
                    onChange={(checked) => {
                      setStallAddToWeakness(checked);
                      if (!checked) setStallBoostFsrs(false);
                    }}
                    label={isEn ? 'Add to Weaknesses' : '加入薄弱知识点本'}
                  />
                  <FilterCheckbox
                    size="xs"
                    tone="primary"
                    data-testid="ai-stall-chk-fsrs"
                    checked={stallBoostFsrs}
                    disabled={!stallAddToWeakness}
                    onChange={setStallBoostFsrs}
                    label={isEn ? 'Boost FSRS weight' : '提升 FSRS 复习权重'}
                  />
                  <FilterCheckbox
                    size="xs"
                    tone="neutral"
                    data-testid="ai-stall-chk-lower-mastery"
                    checked={stallLowerMasteryTo2}
                    disabled={!stallAddToWeakness}
                    onChange={setStallLowerMasteryTo2}
                    label={isEn ? 'Set mastery to Lv2 (Weak)' : '熟练度调至 2分 (较弱)'}
                  />
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    data-testid="ai-stall-confirm-weakness-btn"
                    disabled={!stallAddToWeakness}
                    onClick={() => {
                      void markConceptWeakness(repeatAskStall.conceptId, {
                        source: 'ai_repeat_ask',
                        reason: isEn
                          ? `${repeatAskStall.count} consecutive AI follow-ups`
                          : `AI 对话连续追问 ${repeatAskStall.count} 次`,
                        boostFsrs: stallBoostFsrs,
                        boostLevel: 1,
                        lowerMasteryTo2: stallLowerMasteryTo2,
                      });
                      if (stallKey) setConfirmedStallKey(stallKey);
                      showToast(
                        isEn
                          ? `Added "${stallConceptTitle}" to Weaknesses`
                          : `已将「${stallConceptTitle}」加入薄弱知识点本`,
                      );
                    }}
                    className="h-6 bg-surface px-2 text-[10.5px]"
                  >
                    <Check className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Confirm' : '确认标记'}
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="rounded-xl border border-border bg-background px-2 pb-2 pt-0 focus-within:border-primary transition-colors">
          {/* Draggable Horizontal Composer Height Handle */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label={
              isEn
                ? 'Drag to resize composer height (double-click to reset)'
                : '拖拽调整输入框高度（双击恢复默认）'
            }
            aria-valuenow={composerHeight}
            aria-valuemin={COMPOSER_MIN_HEIGHT}
            aria-valuemax={COMPOSER_MAX_HEIGHT}
            tabIndex={0}
            title={
              isEn
                ? 'Drag up/down to resize input · Double-click to reset'
                : '上下拖拽调整输入框高度 · 双击恢复默认'
            }
            data-testid="ai-composer-resize-handle"
            data-dragging={isResizingComposer ? 'true' : 'false'}
            onPointerDown={handleComposerResizePointerDown}
            onDoubleClick={handleComposerResizeReset}
            onKeyDown={handleComposerResizeKeyDown}
            className="group/resize -mx-2 mb-1.5 flex h-3.5 items-center justify-center rounded-t-xl cursor-ns-resize touch-none select-none hover:bg-surface-subtle/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-1 w-9 rounded-full transition-colors',
                isResizingComposer
                  ? 'bg-primary'
                  : 'bg-border-strong/75 group-hover/resize:bg-primary group-focus-visible/resize:bg-primary',
              )}
            />
          </div>

          {/* Unified Composer Quote & Focused Context Tray */}
          {(aiContextSeed || pendingQuotes.length > 0) && (
            <div
              data-testid="ai-composer-context-tray"
              className="mb-2 max-h-[11.5rem] overflow-y-auto sk-scroll-pane rounded-lg border border-border/80 bg-surface-subtle/45 p-2 space-y-2"
            >
              {/* Focused Note / Exam / Selection Seed Sub-Card */}
              {aiContextSeed && (
                <div
                  data-testid="ai-focused-context"
                  className="rounded-md border border-border/80 bg-surface p-2 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {aiContextSeed.selectedText ? (
                          <Badge variant="default" className="text-[10.5px]">
                            <Quote className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {t('ai.quoteSelection')}
                          </Badge>
                        ) : isWrongDrillSeed ? (
                          <Badge variant="core" className="text-[10.5px]">
                            <FileQuestion className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {t('ai.wrongDrill')} ({aiContextSeed.wrongItemIds?.length})
                          </Badge>
                        ) : isMultiConceptSeed ? (
                          <Badge variant="default" className="text-[10.5px]">
                            <Layers className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {t('ai.filteredTopic')} (
                            {isEn
                              ? `${aiContextSeed.conceptIds?.length}`
                              : `${aiContextSeed.conceptIds?.length} 项`}
                            )
                          </Badge>
                        ) : aiContextSeed.questionId ? (
                          <Badge variant="default" className="text-[10.5px]">
                            <FileQuestion className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {t('ai.focusedQuestion')}
                          </Badge>
                        ) : (
                          <Badge variant="default" className="text-[10.5px]">
                            <BookOpen className="h-2.5 w-2.5" strokeWidth={1.75} />
                            {t('ai.focusedConcept')}
                          </Badge>
                        )}
                        <span className="truncate text-xs font-semibold text-foreground">
                          {aiContextSeed.sourceLabel ||
                            (seedConceptRec
                              ? pickText(
                                  {
                                    en: seedConceptRec.concept.titleEn,
                                    zh: seedConceptRec.concept.titleZh,
                                  },
                                  seedConceptRec.concept.titleZh,
                                )
                              : undefined) ||
                            aiContextSeed.questionId?.toUpperCase() ||
                            pickText(activeCourse.meta.title)}
                        </span>
                      </div>

                      {aiContextSeed.selectedText && (() => {
                        const isLongQuote =
                          aiContextSeed.selectedText.length > 96 ||
                          aiContextSeed.selectedText.includes('\n');
                        return (
                          <div className="space-y-1">
                            <p
                              onClick={
                                isLongQuote
                                  ? () => setSeedQuoteExpanded((prev) => !prev)
                                  : undefined
                              }
                              title={
                                isLongQuote
                                  ? seedQuoteExpanded
                                    ? isEn
                                      ? 'Click to collapse quote'
                                      : '点击收起引用全文'
                                    : isEn
                                      ? 'Click to expand full quote'
                                      : '点击展开引用全文'
                                  : undefined
                              }
                              className={cn(
                                'rounded border-l-2 border-border-strong bg-surface-subtle/55 px-2 py-1 text-[11.5px] leading-snug text-muted-foreground break-words',
                                !seedQuoteExpanded && 'line-clamp-2',
                                isLongQuote && 'cursor-pointer hover:bg-surface-subtle transition-colors',
                              )}
                            >
                              {isEn
                                ? `"${aiContextSeed.selectedText}"`
                                : `“${aiContextSeed.selectedText}”`}
                            </p>
                            {isLongQuote && (
                              <button
                                type="button"
                                data-testid="ai-seed-quote-toggle"
                                onClick={() => setSeedQuoteExpanded((prev) => !prev)}
                                className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                              >
                                {seedQuoteExpanded ? (
                                  <>
                                    <ChevronUp className="h-3 w-3" strokeWidth={1.75} />
                                    <span>{isEn ? 'Collapse excerpt' : '收起摘录'}</span>
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-3 w-3" strokeWidth={1.75} />
                                    <span>{isEn ? 'Expand excerpt' : '展开全文'}</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })()}

                      {isMultiConceptSeed && aiContextSeed.conceptIds && (
                        <div className="flex flex-wrap items-center gap-1">
                          {aiContextSeed.conceptIds.slice(0, 4).map((cid) => (
                            <span
                              key={cid}
                              className="rounded border border-border bg-surface-subtle/60 px-1.5 py-0.5 text-[10px] text-foreground/85 truncate max-w-[9rem]"
                            >
                              {getConceptDisplayTitle(cid)}
                            </span>
                          ))}
                          {aiContextSeed.conceptIds.length > 4 && (
                            <span className="text-[10px] text-muted-foreground">
                              {isEn
                                ? `+${aiContextSeed.conceptIds.length - 4}`
                                : `+${aiContextSeed.conceptIds.length - 4} 项`}
                            </span>
                          )}
                        </div>
                      )}

                      {isWrongDrillSeed && aiContextSeed.wrongItemIds && (
                        <div className="flex flex-wrap items-center gap-1">
                          {aiContextSeed.wrongItemIds.slice(0, 5).map((wid) => {
                            const shortLabel =
                              wid.split(':').slice(-1)[0]?.toUpperCase() || wid;
                            return (
                              <span
                                key={wid}
                                className="rounded border border-sem-core/25 bg-surface-subtle/50 px-1.5 py-0.5 font-mono text-[10px] text-sem-core"
                              >
                                {shortLabel}
                              </span>
                            );
                          })}
                          {aiContextSeed.wrongItemIds.length > 5 && (
                            <span className="text-[10px] text-muted-foreground">
                              {isEn
                                ? `+${aiContextSeed.wrongItemIds.length - 5}`
                                : `+${aiContextSeed.wrongItemIds.length - 5} 道`}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={clearAiContextSeed}
                      title={isEn ? 'Clear focused context' : '清除当前锁定语境'}
                      aria-label={isEn ? 'Clear focused context' : '清除当前锁定语境'}
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>

                  {hasCrossConceptConflict && aiContextSeed.conceptId && (
                    <div
                      data-testid="ai-cross-concept-conflict-bar"
                      className="rounded-md border border-sem-warn/35 bg-sem-warn-soft/35 px-2 py-1.5 space-y-1.5"
                    >
                      <div className="text-[10.5px] leading-snug text-foreground/90">
                        {isEn ? (
                          <>
                            This chat already has history. Pin{' '}
                            <span className="font-semibold">
                              &quot;{getConceptDisplayTitle(aiContextSeed.conceptId)}&quot;
                            </span>{' '}
                            into this thread, or start a clean chat:
                          </>
                        ) : (
                          <>
                            当前会话已有对话记录，可选择将「
                            <span className="font-semibold">
                              {getConceptDisplayTitle(aiContextSeed.conceptId)}
                            </span>
                            」跨章串联进本对话，或新开独立会话避免串台：
                          </>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="ai-seed-pin-current-btn"
                          disabled={isStreaming}
                          onClick={() =>
                            void handlePinConceptToActiveThread(aiContextSeed.conceptId!)
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-border-strong bg-surface px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:bg-surface-subtle transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <Link2
                            className="h-3 w-3 shrink-0 text-muted-foreground"
                            strokeWidth={1.75}
                          />
                          <span>
                            {isEn ? 'Pin to Current Chat' : '加入当前对话跨章串联'}
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid="ai-seed-new-thread-btn"
                          disabled={isStreaming}
                          onClick={() => {
                            const cid = aiContextSeed.conceptId!;
                            const title = getConceptDisplayTitle(cid);
                            void handleNewThread({
                              title,
                              anchorConceptId: cid,
                              pinnedConceptIds: [cid],
                            }).then(() =>
                              showToast(
                                isEn
                                  ? `Started a fresh chat for "${title}"`
                                  : `已为「${title}」开启独立会话`,
                              ),
                            );
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:bg-surface-subtle transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <Plus
                            className="h-3 w-3 shrink-0 text-muted-foreground"
                            strokeWidth={1.75}
                          />
                          <span>{isEn ? 'Start New Chat' : '新开独立会话'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1">
                    {activeQuickChips.map((chip) => (
                      <button
                        key={chip.key}
                        type="button"
                        disabled={isStreaming}
                        onClick={() => {
                          setActivePromptModeId(chip.promptModeId);
                          void sendQuestion(isEn ? chip.promptEn : chip.promptZh, {
                            overrideModeId: chip.promptModeId,
                          });
                        }}
                        className="rounded-full border border-border bg-surface-subtle/55 px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:bg-surface-subtle transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {chip.labelKey ? t(chip.labelKey) : isEn ? chip.labelEn : chip.labelZh}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Pending Multi-Quote Sub-Section Inside Unified Tray */}
              {pendingQuotes.length > 0 && (
                <div
                  data-testid="ai-pending-quotes"
                  className={cn(
                    'space-y-1.5',
                    aiContextSeed && 'border-t border-border/60 pt-1.5',
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="inline-flex items-center gap-1 font-medium text-muted-foreground">
                      <Quote
                        className="h-3 w-3 shrink-0 text-muted-foreground"
                        strokeWidth={1.75}
                      />
                      <span>
                        {isEn
                          ? `${pendingQuotes.length} quoted AI ${pendingQuotes.length === 1 ? 'excerpt' : 'excerpts'} queued`
                          : `已引用 ${pendingQuotes.length} 段 AI 答复（随下一次提问发送）`}
                      </span>
                    </span>
                    <button
                      type="button"
                      data-testid="ai-clear-pending-quotes-btn"
                      onClick={() => setPendingQuotes([])}
                      className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
                    >
                      {t('ai.clearAllQuotes')}
                    </button>
                  </div>
                  <div className="space-y-1">
                    {pendingQuotes.map((q) => (
                      <div
                        key={q.id}
                        data-testid="ai-pending-quote-item"
                        className="flex items-start gap-1.5 rounded-md border border-border/80 bg-surface px-2 py-1 text-[11px]"
                      >
                        <button
                          type="button"
                          onClick={() => locateMessageById(q.sourceMessageId)}
                          title={
                            q.turnIndex
                              ? isEn
                                ? `Jump to original AI reply Q${q.turnIndex}`
                                : `点击定位到 Q${q.turnIndex} 的原 AI 答复`
                              : isEn
                                ? 'Jump to original AI reply'
                                : '点击定位到原 AI 答复'
                          }
                          className="min-w-0 flex-1 flex items-start gap-1.5 text-left hover:text-foreground transition-colors cursor-pointer"
                        >
                          {q.turnIndex && (
                            <span className="mt-0.5 shrink-0 rounded border border-border bg-surface-subtle px-1 font-mono text-[9.5px] font-medium text-muted-foreground">
                              Q{q.turnIndex}
                            </span>
                          )}
                          <span className="line-clamp-2 break-words leading-snug text-foreground/90">
                            {q.excerpt}
                          </span>
                        </button>
                        <button
                          type="button"
                          data-testid="ai-remove-pending-quote-btn"
                          onClick={() =>
                            setPendingQuotes((prev) =>
                              prev.filter((item) => item.id !== q.id),
                            )
                          }
                          aria-label={t('ai.removeQuote')}
                          title={t('ai.removeQuote')}
                          className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                        >
                          <X className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Mounted Skills Active Pills Row */}
          {mountedSkillIds.length > 0 && (
            <div
              data-testid="ai-mounted-skills-bar"
              className="mb-1.5 flex flex-wrap items-center gap-1 px-0.5"
            >
              {mountedSkillIds.map((sid) => {
                const skill = getMountableSkillById(sid);
                if (!skill) return null;
                return (
                  <span
                    key={sid}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary-soft/45 pl-2 pr-1 py-0.5 text-[10px] font-medium text-foreground"
                  >
                    <span className="font-mono text-primary">{skill.slash}</span>
                    <span>{isEn ? skill.shortEn : skill.shortZh}</span>
                    <button
                      type="button"
                      onClick={() => toggleMountedSkill(sid)}
                      aria-label={isEn ? `Remove skill ${skill.slash}` : `移除技能 ${skill.slash}`}
                      className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                    >
                      <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                    </button>
                  </span>
                );
              })}
            </div>
          )}

          {/* Inline Slash-Skill Autocomplete Menu (triggered when input starts with `/`) */}
          {(() => {
            const slashMatch = input.match(/^\/([a-zA-Z0-9_-]*)$/);
            if (!slashMatch) return null;
            const query = slashMatch[1].toLowerCase();
            const matches = MOUNTABLE_AI_SKILLS.filter(
              (s) =>
                s.id.startsWith(query) ||
                s.labelEn.toLowerCase().includes(query) ||
                s.labelZh.includes(query),
            );
            if (matches.length === 0) return null;
            return (
              <div
                data-testid="ai-slash-skill-menu"
                className="mb-1.5 rounded-lg border border-border-strong bg-surface p-1 shadow-lg space-y-0.5"
              >
                <div className="px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  {isEn ? 'Slash Skills (click to insert)' : '快捷挂载技能（点击插入或继续输入）'}
                </div>
                {matches.map((skill) => (
                  <button
                    key={skill.id}
                    type="button"
                    data-testid={`ai-slash-option-${skill.id}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setInput(`${skill.slash} `);
                      composerRef.current?.focus();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] hover:bg-surface-subtle transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                      <span className="font-mono text-primary">{skill.slash}</span>
                      <span>{isEn ? skill.labelEn : skill.labelZh}</span>
                    </span>
                    <span className="truncate text-[10px] text-muted-foreground">
                      {isEn ? skill.descriptionEn : skill.descriptionZh}
                    </span>
                  </button>
                ))}
              </div>
            );
          })()}

          <textarea
            ref={composerRef}
            data-testid="ai-composer-input"
            style={{ height: `${composerHeight}px` }}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Tab' && /^\/[a-zA-Z0-9_-]*$/.test(input.trim())) {
                const q = input.trim().slice(1).toLowerCase();
                const first = MOUNTABLE_AI_SKILLS.find((s) => s.id.startsWith(q));
                if (first) {
                  e.preventDefault();
                  setInput(`${first.slash} `);
                  return;
                }
              }
              handleComposerKeyDown(e);
            }}
            placeholder={
              !profileReady
                ? isEn
                  ? 'Select a model below or click Settings to add an API key / Ollama...'
                  : '请先在下方选择模型或点击右上角设置填入密钥 / 本地 Ollama…'
                : pendingQuotes.length > 0
                  ? isEn
                    ? `Ask a follow-up on the ${pendingQuotes.length} quoted excerpts (type / for skills)...`
                    : `基于上方引用的 ${pendingQuotes.length} 段内容继续追问（输入 / 可挂载技能）...`
                  : isEn
                    ? `Ask in "${getModeLabel(activePromptMode)}" mode (type / for skills, Enter to send)...`
                    : `以「${getModeLabel(activePromptMode)}」提问（输入 / 触发技能，Enter 发送）…`
            }
            className="sk-ai-input w-full resize-none overflow-y-auto sk-scroll-pane bg-transparent px-1 py-0.5 leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
          />

          {/* Compact Single-Row Integrated Composer Footer */}
          <div
            data-testid="ai-composer-footer"
            className="relative mt-1.5 @container flex flex-nowrap items-center justify-between gap-1.5"
          >
            <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1">
              {/* Inline Provider-Grouped Model Switcher + 6-Level Thinking Effort Dial */}
              <ComposerModelSwitcher ctrl={ctrl} />

              {/* Unified Orthogonal Agent + Style Sliders + Mountable Skills Picker */}
              <AgentSkillPicker ctrl={ctrl} />

              {/* Clear Context Divider Action */}
              <button
                type="button"
                data-testid="ai-clear-context-btn"
                disabled={!canInsertDivider}
                onClick={() => void handleInsertContextDivider()}
                title={
                  isEn
                    ? 'Insert a context divider (messages above remain readable but are omitted from future turns)'
                    : '插入清除上下文分割线（保留历史查阅，后续提问不携带上方上下文）'
                }
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors disabled:opacity-45 disabled:pointer-events-none cursor-pointer"
                aria-label={t('ai.clearContext')}
              >
                <Eraser className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              </button>

              {/* Explicit User-Triggered Memory Distillation (compact icon button keeps footer strictly single-row) */}
              <button
                type="button"
                data-testid="ai-distill-memory-btn"
                disabled={!canDistill}
                onClick={() => void handleDistillMemory()}
                title={
                  canDistill
                    ? isEn
                      ? `${t('ai.distillMemory')} — Distill candidate learning memories from this conversation`
                      : `${t('ai.distillMemory')}：从当前对话提炼候选学习记忆`
                    : isEn
                      ? `${t('ai.distillMemory')} — Requires at least 1 completed turn (>=2 messages)`
                      : `${t('ai.distillMemory')}：至少进行 1 轮完整对话（≥2 条消息）后可用`
                }
                aria-label={t('ai.distillMemory')}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors disabled:opacity-45 disabled:pointer-events-none cursor-pointer"
              >
                {isDistilling ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" strokeWidth={1.75} />
                ) : (
                  <Wand2 className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                )}
              </button>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {/* Context Window Ring Meter Pill & Monitor Trigger */}
              <div ref={contextPopover.anchorRef} className="relative inline-flex items-center">
                {(() => {
                  const pct = contextMonitorMetrics.budget.usedPct;
                  const level = contextMonitorMetrics.budget.level;
                  const r = 7.5;
                  const circumference = 2 * Math.PI * r;
                  const dashOffset =
                    pct !== null
                      ? circumference * (1 - Math.min(100, Math.max(0, pct)) / 100)
                      : circumference;
                  const strokeClass =
                    level === 'critical' || level === 'overflow'
                      ? 'text-sem-core'
                      : level === 'warn'
                        ? 'text-sem-warn'
                        : pct !== null
                          ? 'text-primary'
                          : 'text-muted-foreground/40';
                  return (
                    <button
                      type="button"
                      data-testid="ai-context-meter-btn"
                      aria-expanded={contextPopoverOpen}
                      aria-label={t('ai.contextMonitor')}
                      title={
                        pct !== null
                          ? isEn
                            ? `Context used ${formatContextUsedPercent(pct)} (${
                                contextMonitorMetrics.usageSource === 'actual' ? 'actual' : 'est.'
                              } · ${formatCompactTokens(contextMonitorMetrics.usedTokens)} / ${formatCompactTokens(
                                contextMonitorMetrics.effectiveBudgetTokens,
                              )})`
                            : `上下文已用 ${formatContextUsedPercent(pct)}（${
                                contextMonitorMetrics.usageSource === 'actual' ? '实报' : '估算'
                              } · ${formatCompactTokens(contextMonitorMetrics.usedTokens)} / ${formatCompactTokens(
                                contextMonitorMetrics.effectiveBudgetTokens,
                              )}）`
                          : isEn
                            ? 'Inspect context window breakdown and compaction tools'
                            : '点击查看上下文窗口构成与压缩工具'
                      }
                      onClick={() => {
                        contextPopover.reposition();
                        setContextPopoverOpen((v) => !v);
                      }}
                      className={cn(
                        'inline-flex h-7 items-center gap-1 rounded-full border px-1.5 text-[11px] font-medium tabular-nums transition-colors cursor-pointer whitespace-nowrap',
                        contextPopoverOpen
                          ? 'border-border-strong bg-surface-subtle text-foreground'
                          : 'border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                      )}
                    >
                      <svg
                        width="20"
                        height="20"
                        viewBox="0 0 20 20"
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 -rotate-90"
                      >
                        <circle
                          cx="10"
                          cy="10"
                          r={r}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          className="text-border"
                        />
                        <circle
                          cx="10"
                          cy="10"
                          r={r}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeDasharray={circumference}
                          strokeDashoffset={dashOffset}
                          className={strokeClass}
                        />
                      </svg>
                      <span className="font-mono text-[10.5px]">
                        {formatContextUsedPercent(pct)}
                      </span>
                    </button>
                  );
                })()}
              </div>

              {isStreaming ? (
                <Button
                  type="button"
                  size="xs"
                  variant="destructive"
                  data-testid="ai-stop-btn"
                  onClick={abortAndPersistActiveStream}
                  className="h-7 shrink-0 px-2.5 text-xs"
                >
                  <Square className="h-3 w-3 fill-current" strokeWidth={1.75} />
                  {t('ai.stop')}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="xs"
                  variant={showOnboardingPrimary ? 'outline' : 'default'}
                  data-testid="ai-send-btn"
                  disabled={!input.trim()}
                  onClick={() => void sendQuestion(input)}
                  className="h-7 shrink-0 px-2.5 text-xs"
                >
                  <Send className="h-3 w-3" strokeWidth={1.75} />
                  {t('ai.send')}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

  );
}
