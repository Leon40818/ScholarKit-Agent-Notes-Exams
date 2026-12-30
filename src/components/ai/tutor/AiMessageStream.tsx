import {
  ArrowDown,
  ListOrdered,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DEFAULT_QUICK_CHIPS } from './helpers';
import { AiMessageCard } from './AiMessageCard';
import type { AiTutorController } from './useAiTutorController';

export function AiMessageStream({ ctrl }: { ctrl: AiTutorController }) {
  const {
    isEn,
    locale,
    t,
    pickText,
    scrollRef,
    userScrolledUpRef,
    setShowScrollJumpPill,
    displayedMessages,
    profileReady,
    activeProfile,
    showOnboardingPrimary,
    activePromptMode,
    getModeLabel,
    answerSelection,
    setAnswerSelection,
    evaluateAnswerBubbleSelection,
    setSettingsOpen,
    setActivePromptModeId,
    sendQuestion,
    streamingView,
    isStreaming,
    isCompacting,
    activeHistoryWindow,
    expandedAnchorIds,
    editingUserTurnId,
    editingUserTurnText,
    searchMatchByMsgId,
    activeSearchMatch,
    locatedMessageId,
    inThreadSearchQuery,
    getInspectorDetail,
    inlineMemoryDraft,
    savingInlineMemory,
    inlineAnnotationDraft,
    savingAnnotation,
    switchModelTurnId,
    openTelemetryId,
    savedAnnotationsByMsg,
    forcedReasoningOpenIds,
    copiedId,
    annotatedMessageId,
    transportEvent,
    findPrevUserMessage,
    aiContextSeed,
    activeConceptId,
    currentModuleConceptIds,
    activeThreadPinnedIds,
    workspace,
    orderedCourseConcepts,
    moduleOrderMap,
    activeCourse,
    config,
    cardActionsRef,
    showScrollJumpPill,
    qaOutline,
    setThreadPopoverOpen,
    setModelSwitcherOpen,
    setPinPopoverOpen,
    setQaOutlineOpen,
    scrollToThreadBottom,
  } = ctrl;

  return (
      <div className="relative flex flex-1 min-h-0 flex-col">
        <div
          ref={scrollRef}
          data-testid="ai-message-list"
          onMouseUp={() => window.requestAnimationFrame(evaluateAnswerBubbleSelection)}
          onPointerUp={() => window.requestAnimationFrame(evaluateAnswerBubbleSelection)}
          onTouchEnd={() => window.setTimeout(evaluateAnswerBubbleSelection, 120)}
          onKeyUp={() => window.requestAnimationFrame(evaluateAnswerBubbleSelection)}
          onScroll={() => {
            const el = scrollRef.current;
            if (!el) return;
            const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            userScrolledUpRef.current = distFromBottom > 48;
            const shouldShowJump = distFromBottom > 160;
            setShowScrollJumpPill((prev) =>
              prev === shouldShowJump ? prev : shouldShowJump,
            );
            if (answerSelection) setAnswerSelection(null);
          }}
          className="flex-1 min-h-0 overflow-y-auto sk-scroll-pane px-3 py-3 space-y-3"
        >
        {showOnboardingPrimary && (
          <div
            data-testid="ai-onboarding-card"
            className="rounded-xl border border-dashed border-border-strong bg-surface-subtle/35 p-4 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-foreground">
                <Sparkles className="h-4 w-4" strokeWidth={1.75} />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-foreground">
                  {isEn ? 'Enable Zero-Backend AI Course Tutor' : '启用零后端课程 AI 助教'}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {isEn
                    ? `Add your own API key or connect a local Ollama server for multi-thread tutoring grounded in "${pickText(activeCourse.meta.title)}" notes, glossary, and personal memories.`
                    : `填入你自己的 API Key 或连接本地 Ollama，即可基于《${activeCourse.meta.title.zh}》全部讲义、术语表与个人学习记忆进行多会话答疑。`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(isEn
                ? [
                    'OpenAI',
                    'DeepSeek',
                    'OpenRouter',
                    'SiliconFlow',
                    'Local Ollama',
                    'Gemini',
                    'Anthropic',
                  ]
                : [
                    'OpenAI',
                    'DeepSeek',
                    'OpenRouter',
                    '硅基流动',
                    '本地 Ollama',
                    'Gemini',
                    'Anthropic',
                  ]
              ).map((name) => (
                <span
                  key={name}
                  className="rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground"
                >
                  {name}
                </span>
              ))}
            </div>

            <div className="flex items-start gap-1.5 rounded-lg border border-sem-ok/25 bg-sem-ok-soft/45 px-2.5 py-2 text-[11px] text-foreground/90">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-ok" strokeWidth={1.75} />
              <span>
                {isEn
                  ? 'Privacy guarantee: API keys stay strictly in browser storage, never enter IndexedDB, and are stripped from exported JSON backups.'
                  : '隐私隔离保证：API Key 仅保存在本机浏览器存储中，绝不写入 IndexedDB，也不会随学习进度 JSON 导出。'}
              </span>
            </div>

            {/* Single Primary CTA when onboarding */}
            <Button
              type="button"
              size="sm"
              variant="default"
              data-testid="ai-onboarding-config-btn"
              onClick={() => setSettingsOpen(true)}
              className="w-full"
            >
              <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
              {isEn ? 'Configure AI API' : '配置 AI API'}
            </Button>
          </div>
        )}

        {profileReady && displayedMessages.length === 0 && (
          <div className="rounded-xl border border-border bg-surface-subtle/40 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Sparkles className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                <span>{isEn ? 'Multi-Thread Course AI Tutor' : '多会话课程 AI 助教'}</span>
              </div>
              <Badge variant="default" className="text-[10px]">
                {isEn
                  ? `Mode: ${getModeLabel(activePromptMode)}`
                  : `当前：${getModeLabel(activePromptMode)}`}
              </Badge>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {isEn ? (
                <>
                  Chats save automatically per course. Highlight any{' '}
                  <strong>paragraph or formula</strong> on the left to ask directly, or switch
                  teaching modes and personal memories below.
                </>
              ) : (
                <>
                  对话自动按课程归档保存；可在左侧<strong>划选段落或公式</strong>一键提问，或在下方切换 7 种教学模式与个人记忆库。
                </>
              )}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => {
                    setActivePromptModeId(chip.promptModeId);
                    void sendQuestion(isEn ? chip.promptEn : chip.promptZh, {
                      overrideModeId: chip.promptModeId,
                    });
                  }}
                  className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-foreground/85 hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  {chip.labelKey ? t(chip.labelKey) : isEn ? chip.labelEn : chip.labelZh}
                </button>
              ))}
            </div>
          </div>
        )}

        {displayedMessages.map((turn, idx) => {
          const isEditingThis = editingUserTurnId === turn.id;
          const isMemOpen = inlineMemoryDraft?.messageId === turn.id;
          const isAnnOpen = inlineAnnotationDraft?.messageId === turn.id;
          return (
            <AiMessageCard
              key={turn.id}
              turn={turn}
              idx={idx}
              activeThreadId={workspace.activeThreadId ?? undefined}
              streamingPhase={turn.streaming ? streamingView?.phase : undefined}
              streamingSearchQuery={turn.streaming ? streamingView?.searchQuery : undefined}
              streamingSearchProvider={turn.streaming ? streamingView?.searchProvider : undefined}
              isStreaming={isStreaming}
              isCompacting={isCompacting}
              profileReady={profileReady}
              showSlidingWindowDivider={
                activeHistoryWindow.droppedTurnCount > 0 &&
                activeHistoryWindow.firstKeptMessageId === turn.id
              }
              droppedTurnCount={activeHistoryWindow.droppedTurnCount}
              isAnchorExpanded={Boolean(expandedAnchorIds[turn.id])}
              isEditingThisUserTurn={isEditingThis}
              editingUserTurnText={isEditingThis ? editingUserTurnText : ''}
              searchMatch={searchMatchByMsgId.get(turn.id)}
              isActiveSearchMatch={activeSearchMatch?.messageId === turn.id}
              isLocated={locatedMessageId === turn.id}
              inThreadSearchQuery={inThreadSearchQuery}
              inspectorDetail={getInspectorDetail(turn.id)}
              isInlineMemoryOpen={isMemOpen}
              inlineMemoryDraft={isMemOpen ? inlineMemoryDraft : null}
              savingInlineMemory={isMemOpen ? savingInlineMemory : false}
              isInlineAnnotationOpen={isAnnOpen}
              inlineAnnotationDraft={isAnnOpen ? inlineAnnotationDraft : null}
              savingAnnotation={isAnnOpen ? savingAnnotation : false}
              isSwitchModelOpen={switchModelTurnId === turn.id}
              isTelemetryOpen={openTelemetryId === turn.id}
              savedAnnotationFeedback={savedAnnotationsByMsg[turn.id]}
              forcedReasoningOpen={forcedReasoningOpenIds[turn.id]}
              isCopied={copiedId === turn.id}
              isAnnotatedJustNow={annotatedMessageId === turn.id}
              transportEvent={turn.streaming ? transportEvent : null}
              prevUserMsgForTurn={turn.role === 'assistant' ? findPrevUserMessage(turn.id) : undefined}
              aiContextSeedConceptId={aiContextSeed?.conceptId}
              activeConceptId={activeConceptId}
              currentModuleConceptIds={currentModuleConceptIds}
              activeThreadPinnedIds={activeThreadPinnedIds}
              activeThreadAnchorConceptId={workspace.activeThread?.anchorConceptId}
              orderedCourseConcepts={orderedCourseConcepts}
              moduleOrderMap={moduleOrderMap}
              activeCourse={activeCourse}
              config={config}
              activeProfile={activeProfile}
              isEn={isEn}
              locale={locale}
              t={t}
              actionsRef={cardActionsRef}
            />
          );
        })}
        </div>

        {/* Floating Long-Thread Quick-Jump Pill */}
        {showScrollJumpPill && qaOutline.length >= 2 && (
          <div
            data-testid="ai-scroll-jump-bar"
            className="pointer-events-none absolute inset-x-3 bottom-2.5 z-10 flex justify-center"
          >
            <div className="pointer-events-auto inline-flex items-center gap-1 rounded-full border border-border-strong bg-surface/95 px-2 py-1 text-[11px] shadow-md backdrop-blur-xs">
              <button
                type="button"
                onClick={() => {
                  setThreadPopoverOpen(false);
                  setModelSwitcherOpen(false);
                  setPinPopoverOpen(false);
                  setQaOutlineOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
              >
                <ListOrdered
                  className="h-3 w-3 shrink-0 text-muted-foreground"
                  strokeWidth={1.75}
                />
                <span>
                  {t('ai.qaOutline')} ({qaOutline.length})
                </span>
              </button>
              <span aria-hidden="true" className="h-3 w-px bg-border" />
              <button
                type="button"
                onClick={scrollToThreadBottom}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{isEn ? 'Latest' : '回到底部'}</span>
                <ArrowDown
                  className="h-3 w-3 shrink-0 text-muted-foreground"
                  strokeWidth={1.75}
                />
              </button>
            </div>
          </div>
        )}
      </div>

  );
}
