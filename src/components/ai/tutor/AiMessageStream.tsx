import { useState } from 'react';
import {
  ArrowDown,
  Check,
  Copy,
  ExternalLink,
  ListOrdered,
  Lock,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { isAiVaultLocked } from '@/engine/ai-config';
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
    openSettingsAtTab,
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

  const [copiedFallbackPrompt, setCopiedFallbackPrompt] = useState(false);
  const vaultLocked = isAiVaultLocked();

  const handleCopyExternalContextPrompt = async () => {
    const activeConcept = activeConceptId
      ? activeCourse.concepts[activeConceptId]?.concept
      : undefined;
    const text = activeConcept
      ? isEn
        ? `Please explain the course concept "${activeConcept.titleEn}" (${activeConcept.titleZh}) clearly with an everyday intuition analogy, its decisive boundary conditions, and 2 quick self-check questions.\n\nReference note excerpt:\n${activeConcept.plainTextEn.slice(0, 600)}`
        : `请结合以下课程笔记，用通俗直觉类比 + 关键辨析边界 + 2 道快速自测题帮我彻底掌握「${activeConcept.titleZh}（${activeConcept.titleEn}）」：\n\n${activeConcept.plainTextEn.slice(0, 600)}`
      : isEn
        ? `Please act as my course study tutor and explain the key concepts I am studying with concrete examples and boundary pitfalls.`
        : `请你作为我的课程学习助教，结合直觉类比、易混辨析和分步示例帮我梳理当前学习内容。`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFallbackPrompt(true);
      window.setTimeout(() => setCopiedFallbackPrompt(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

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
        {/* Lazy Unlock Banner: always visible when vault is locked, even if historical messages exist */}
        {vaultLocked && (
          <div
            data-testid="ai-vault-locked-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sem-warn/45 bg-sem-warn-soft/35 px-3 py-2.5 text-[11px] text-foreground"
          >
            <div className="min-w-0 flex-1 space-y-0.5">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Lock className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
                <span>
                  {isEn
                    ? 'Your AI key vault is locked for this tab.'
                    : 'AI 密钥保护锁已开启，输入访问密码后即可继续对话。'}
                </span>
              </span>
              <p className="text-[10.5px] text-muted-foreground">
                {isEn
                  ? 'This password only protects your AI keys. If forgotten, you can clear & re-enter keys in Settings — your notes, mistakes, and review progress are completely unaffected.'
                  : '此密码仅保护您的 AI 密钥；忘记密码可在设置中点「清空密钥并重填」，笔记、错题和复习进度完全不受影响。'}
              </p>
            </div>
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="ai-vault-banner-unlock-btn"
              onClick={() => openSettingsAtTab('transport')}
            >
              {isEn ? 'Unlock' : '输入密码解锁'}
            </Button>
          </div>
        )}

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

            {/* 2-Step Quick Onboarding Guide with Direct Official Key Portals */}
            <div className="rounded-lg border border-border bg-surface p-2.5 space-y-2 text-[11px]">
              <div className="font-semibold text-foreground">
                {isEn ? '2-Step Quick Start' : '两步极速启用 AI 助教'}
              </div>
              <ol className="list-decimal space-y-1.5 pl-4 text-muted-foreground">
                <li>
                  <span>
                    {isEn ? 'Get an API Key from any provider: ' : '点击任意官网免费或按量获取 API Key：'}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {(
                      [
                        ['DeepSeek', 'https://platform.deepseek.com/api_keys'],
                        ['Gemini (Free tier)', 'https://aistudio.google.com/apikey'],
                        ['SiliconFlow', 'https://cloud.siliconflow.cn/account/ak'],
                        ['OpenAI', 'https://platform.openai.com/api-keys'],
                      ] as const
                    ).map(([label, href]) => (
                      <a
                        key={label}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 rounded border border-border bg-surface-subtle/70 px-1.5 py-0.5 text-[10.5px] font-medium text-primary hover:border-primary/50"
                      >
                        <span>{label}</span>
                        <ExternalLink className="h-2.5 w-2.5" strokeWidth={1.75} />
                      </a>
                    ))}
                  </span>
                </li>
                <li>
                  {isEn
                    ? 'Click "Configure AI API" below, paste your key, and start asking questions.'
                    : '点击下方「配置 AI API」粘贴保存即可直接结合笔记提问。'}
                </li>
              </ol>
            </div>

            <div className="flex items-start gap-1.5 rounded-lg border border-sem-ok/25 bg-sem-ok-soft/45 px-2.5 py-2 text-[11px] text-foreground/90">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-ok" strokeWidth={1.75} />
              <span>
                {isEn
                  ? 'Privacy guarantee: API keys stay strictly in browser private storage, separate from study records, and are stripped from exported JSON backups.'
                  : '隐私隔离保证：API Key 仅保存在本机浏览器隐私区，与学习记录完全分离，也不会随进度 JSON 导出。'}
              </span>
            </div>

            {/* Single Primary CTA when onboarding + Zero-Key Copy Fallback */}
            <div className="space-y-1.5">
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
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="ai-onboarding-copy-fallback-btn"
                onClick={() => void handleCopyExternalContextPrompt()}
                className="w-full"
              >
                {copiedFallbackPrompt ? (
                  <Check className="h-3.5 w-3.5 text-sem-ok" strokeWidth={1.75} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {copiedFallbackPrompt
                  ? isEn
                    ? 'Copied Prompt — Paste into ChatGPT / DeepSeek!'
                    : '已复制提问词，直接粘贴到 ChatGPT / DeepSeek！'
                  : isEn
                    ? 'No Key Yet? Copy Context Prompt for ChatGPT / DeepSeek'
                    : '暂时不配 Key？一键复制当前学习上下文去 ChatGPT / DeepSeek'}
              </Button>
            </div>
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
                    // Gate 1 (Bug 1B): Sink Quick Chip style instruction into the current User turn
                    // without mutating top-bar activePromptModeId or busting frozenSystemPrompt!
                    void sendQuestion(isEn ? chip.promptEn : chip.promptZh, {
                      turnStyleModeId: chip.promptModeId,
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
