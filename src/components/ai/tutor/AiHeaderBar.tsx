import React from 'react';
import {
  AlertCircle,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  History,
  Link2,
  ListOrdered,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { PROVIDER_LABEL, isProfileReady } from '@/engine/ai-config';
import { renderCapabilityIcon } from './helpers';
import { AiTopicSidebar } from './AiTopicSidebar';
import type { AiTutorController } from './useAiTutorController';
import { cn } from '@/lib/utils';

export function AiHeaderBar({ ctrl }: { ctrl: AiTutorController }) {
  const {
    isEn,
    t,
    activeCourse,
    moduleOrderMap,
    topBarRef,
    pinPopoverRef,
    inThreadSearchInputRef,
    config,
    activeProfile,
    profileReady,
    activeParamPills,
    quickModelGroups,
    handleQuickSelectModel,
    modelSwitcherOpen,
    setModelSwitcherOpen,
    modelSwitcherSearch,
    setModelSwitcherSearch,
    threadPopoverOpen,
    setThreadPopoverOpen,
    qaOutlineOpen,
    setQaOutlineOpen,
    qaOutlineFilter,
    setQaOutlineFilter,
    qaOutline,
    filteredQaOutline,
    inThreadSearchOpen,
    inThreadSearchQuery,
    setInThreadSearchQuery,
    openInThreadSearch,
    closeInThreadSearch,
    searchMatches,
    safeActiveMatchIdx,
    goPrevSearchMatch,
    goNextSearchMatch,
    pinPopoverOpen,
    setPinPopoverOpen,
    pinSearch,
    setPinSearch,
    activeThreadPinnedIds,
    filteredPinConcepts,
    handlePinConceptToActiveThread,
    handleUnpinConceptFromActiveThread,
    getConceptDisplayTitle,
    activeMemoriesCount,
    pendingDistillDrafts,
    savedAnnotationsByMsg,
    toggleNoteRag,
    clearAiContextSeed,
    scrollToMessageElement,
    setMemoryDrawerOpen,
    setSettingsOpen,
    workspace,
    handleNewThread,
    openConceptDrawer,
    showToast,
  } = ctrl;

  return (
    <>
      {/* Calm Neutral Top Status Bar + Quick Model Switcher + Uniform Utility Chrome */}
      <div
        ref={topBarRef}
        className="relative shrink-0 border-b border-border bg-surface-subtle/45 px-3 py-2 space-y-1.5"
      >
        {/* Row 1: Status Dot + Quick Model/Profile Switcher + Monochrome Parameter Chips */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span
              aria-hidden="true"
              className={cn(
                'h-2 w-2 shrink-0 rounded-full',
                profileReady ? 'bg-sem-ok' : 'bg-sem-warn',
              )}
            />
            <button
              type="button"
              data-testid="ai-quick-model-switcher"
              aria-expanded={modelSwitcherOpen}
              onClick={() => {
                setThreadPopoverOpen(false);
                setQaOutlineOpen(false);
                setPinPopoverOpen(false);
                setModelSwitcherOpen((v) => !v);
              }}
              title={
                isEn
                  ? `Switch profile & model: ${activeProfile.name} (${PROVIDER_LABEL[activeProfile.provider]} · ${activeProfile.model})`
                  : `快速切换配置与模型：${activeProfile.name} (${PROVIDER_LABEL[activeProfile.provider]} · ${activeProfile.model})`
              }
              className={cn(
                'inline-flex h-6 max-w-[14.5rem] items-center gap-1 rounded-md border px-1.5 text-[11px] font-medium transition-colors cursor-pointer',
                modelSwitcherOpen
                  ? 'border-border-strong bg-surface text-foreground shadow-xs'
                  : 'border-transparent text-foreground hover:border-border hover:bg-surface',
              )}
            >
              <span
                data-testid="ai-active-profile-badge"
                className="truncate"
              >
                {PROVIDER_LABEL[activeProfile.provider]} ·{' '}
                <span className="font-mono text-[10.5px] text-muted-foreground">
                  {activeProfile.model}
                </span>
              </span>
              <ChevronDown
                className="h-3 w-3 shrink-0 text-muted-foreground"
                strokeWidth={1.75}
              />
            </button>

            {activeParamPills.length > 0 && (
              <div
                data-testid="ai-status-param-pills"
                className="flex flex-wrap items-center gap-1"
              >
                {activeParamPills.map((pill) => (
                  <span
                    key={pill.key}
                    data-testid={`ai-status-pill-${pill.key}`}
                    className="inline-flex items-center rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[9.5px] leading-none text-muted-foreground whitespace-nowrap"
                  >
                    {pill.label}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Calm Uniform Neutral Utility Toolbar */}
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1">
          {/* History Thread Switcher */}
          <button
            type="button"
            data-testid="ai-thread-switcher-btn"
            aria-expanded={threadPopoverOpen}
            onClick={() => {
              setPinPopoverOpen(false);
              setModelSwitcherOpen(false);
              setQaOutlineOpen(false);
              setThreadPopoverOpen((v) => !v);
            }}
            title={
              workspace.activeThread
                ? isEn
                  ? `Active chat: ${workspace.activeThread.title} (${workspace.threads.length} total)`
                  : `当前对话：${workspace.activeThread.title}（共 ${workspace.threads.length} 条历史对话）`
                : isEn
                  ? 'Switch or manage chat history'
                  : '切换或管理历史对话'
            }
            className={cn(
              'inline-flex h-6 max-w-[10.5rem] items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              threadPopoverOpen
                ? 'border-border-strong bg-surface-subtle text-foreground'
                : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
            )}
          >
            <History className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span className="truncate">
              {workspace.activeThread?.title &&
              workspace.activeThread.title !== '新对话' &&
              workspace.activeThread.title !== 'New Chat'
                ? workspace.activeThread.title
                : t('ai.history')}
            </span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
              ({workspace.threads.length})
            </span>
            <ChevronDown className="h-2.5 w-2.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          </button>

          {/* 1-Click New Thread (Calm Neutral Outline — Never Blue Primary Fill) */}
          <button
            type="button"
            data-testid="ai-new-thread-btn"
            onClick={() => {
              clearAiContextSeed();
              void handleNewThread().then(() =>
                showToast(isEn ? 'Started a fresh independent chat' : '已开启全新独立对话'),
              );
            }}
            title={
              isEn
                ? 'Start a fresh independent chat (isolated history)'
                : '一键开启全新独立对话（隔离历史上下文）'
            }
            className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.newChat')}</span>
          </button>

          {/* Personal Memory Bank */}
          <button
            type="button"
            data-testid="ai-open-memory-drawer"
            onClick={() => setMemoryDrawerOpen(true)}
            title={
              config.enablePersonalMemory
                ? isEn
                  ? `Open Memory Bank (${activeMemoriesCount} enabled)`
                  : `打开个人记忆库（当前 ${activeMemoriesCount} 条启用）`
                : isEn
                  ? 'Auto memory injection is off (you can still manage memories)'
                  : '个人记忆自动注入已关闭（仍可管理记忆库）'
            }
            className="relative inline-flex h-6 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
          >
            <Bookmark className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>
              {t('ai.memoryBank')} ({workspace.memories.length})
            </span>
            {pendingDistillDrafts.length > 0 && (
              <span className="h-1.5 w-1.5 rounded-full bg-sem-core" aria-hidden="true" />
            )}
          </button>

          {/* Note RAG Toggle (Calm Neutral + 6px Semantic Status Dot) */}
          <button
            type="button"
            data-testid="ai-rag-toggle"
            aria-pressed={config.enableNoteRag}
            onClick={toggleNoteRag}
            title={
              config.enableNoteRag
                ? isEn
                  ? 'Course Note RAG enabled: retrieves relevant concepts and glossary automatically'
                  : '已开启课程笔记 RAG：自动检索最相关知识点与术语表喂给 AI'
                : isEn
                  ? 'Course Note RAG disabled: sends only focused context and chat history'
                  : '已关闭课程笔记 RAG：仅发送当前语境与对话历史'
            }
            className="inline-flex h-6 items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
          >
            <span
              aria-hidden="true"
              className={cn(
                'h-1.5 w-1.5 shrink-0 rounded-full',
                config.enableNoteRag ? 'bg-sem-ok' : 'bg-muted-foreground/40',
              )}
            />
            <BookOpen className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.noteRag')}</span>
          </button>

          {/* In-Thread Search Toggle */}
          <button
            type="button"
            data-testid="ai-inthread-search-toggle"
            aria-expanded={inThreadSearchOpen}
            onClick={() => {
              if (inThreadSearchOpen) {
                closeInThreadSearch();
              } else {
                openInThreadSearch();
              }
            }}
            title={
              isEn
                ? 'Search questions, answers, or reasoning in this chat (Ctrl+F)'
                : '搜索当前对话中的提问、回答或思考链（面板内 Ctrl+F）'
            }
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              inThreadSearchOpen
                ? 'border-border-strong bg-surface-subtle text-foreground'
                : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
            )}
          >
            <Search className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.searchChat')}</span>
          </button>

          {/* Q&A Outline Quick-Jump Popover Toggle */}
          <button
            type="button"
            data-testid="ai-qa-outline-toggle"
            aria-expanded={qaOutlineOpen}
            onClick={() => {
              setThreadPopoverOpen(false);
              setModelSwitcherOpen(false);
              setPinPopoverOpen(false);
              setQaOutlineOpen((v) => !v);
            }}
            title={
              isEn
                ? `Open Q&A outline to jump quickly (${qaOutline.length} turns)`
                : `展开问答目录快速跳转（共 ${qaOutline.length} 轮问答）`
            }
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              qaOutlineOpen
                ? 'border-border-strong bg-surface-subtle text-foreground'
                : 'border-border bg-surface text-foreground hover:bg-surface-subtle',
            )}
          >
            <ListOrdered className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.qaOutline')}</span>
            <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
              ({qaOutline.length})
            </span>
          </button>

          {/* API Settings */}
          <button
            type="button"
            data-testid="ai-open-settings"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
          >
            <Settings className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.apiSettings')}</span>
          </button>
        </div>

        {/* Q&A Outline Popover */}
        {qaOutlineOpen && (
          <div
            data-testid="ai-qa-outline-popover"
            data-sk-popover="true"
            className="absolute left-2.5 right-2.5 top-full z-30 mt-1.5 rounded-xl border border-border-strong bg-surface p-2.5 shadow-xl space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground">
                <ListOrdered className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                <span>
                  {isEn
                    ? `Q&A Outline (${qaOutline.length} turns)`
                    : `问答目录（共 ${qaOutline.length} 轮）`}
                </span>
              </span>
              <div className="flex items-center gap-1">
                {qaOutline.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setQaOutlineOpen(false);
                        scrollToMessageElement(qaOutline[0].userMessageId, {
                          flashLocate: true,
                        });
                      }}
                      title={isEn ? 'Jump to first turn' : '跳转到首轮提问'}
                      className="inline-flex h-6 items-center gap-0.5 rounded border border-border bg-surface px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <ChevronsUp className="h-3 w-3" strokeWidth={1.75} />
                      <span>{isEn ? 'First' : '首轮'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setQaOutlineOpen(false);
                        const last = qaOutline[qaOutline.length - 1];
                        scrollToMessageElement(
                          last.assistantMessageId ?? last.userMessageId,
                          { flashLocate: true },
                        );
                      }}
                      title={isEn ? 'Jump to latest turn' : '跳转到最新一轮'}
                      className="inline-flex h-6 items-center gap-0.5 rounded border border-border bg-surface px-1.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <ChevronsDown className="h-3 w-3" strokeWidth={1.75} />
                      <span>{isEn ? 'Latest' : '最新'}</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setQaOutlineOpen(false)}
                  aria-label={isEn ? 'Close Q&A outline' : '关闭问答目录'}
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.75}
              />
              <input
                type="text"
                autoFocus
                data-testid="ai-qa-outline-filter"
                value={qaOutlineFilter}
                onChange={(e) => setQaOutlineFilter(e.target.value)}
                placeholder={
                  isEn
                    ? 'Filter by question, answer, or model...'
                    : '按提问、回答或模型快速筛选…'
                }
                className="h-7 w-full rounded-md border border-border bg-surface-subtle/50 pl-7 pr-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div className="max-h-[min(27rem,calc(100vh-14rem))] overflow-y-auto sk-scroll-pane space-y-1">
              {filteredQaOutline.length === 0 ? (
                <div className="py-5 text-center text-[11px] text-muted-foreground">
                  {qaOutline.length === 0
                    ? isEn
                      ? 'No Q&A turns in this chat yet'
                      : '当前会话暂无问答记录'
                    : isEn
                      ? 'No matching Q&A turns'
                      : '未匹配到符合条件的问答轮次'}
                </div>
              ) : (
                filteredQaOutline.map((item) => {
                  const isAnnotatedInSession = Boolean(
                    item.assistantMessageId &&
                      savedAnnotationsByMsg[item.assistantMessageId],
                  );
                  return (
                    <React.Fragment key={item.userMessageId}>
                      {item.precededByDivider && (
                        <div className="flex items-center gap-1.5 py-0.5 text-[10px] text-muted-foreground">
                          <span className="h-px flex-1 border-t border-dashed border-border" />
                          <span>{isEn ? '— Context Divider —' : '— 上下文分割线 —'}</span>
                          <span className="h-px flex-1 border-t border-dashed border-border" />
                        </div>
                      )}
                      <button
                        type="button"
                        data-testid={`ai-qa-outline-item-${item.turnIndex}`}
                        onClick={() => {
                          setQaOutlineOpen(false);
                          scrollToMessageElement(item.userMessageId, {
                            flashLocate: true,
                          });
                        }}
                        className="w-full rounded-lg border border-border/75 bg-surface px-2.5 py-1.5 text-left transition-colors hover:border-border-strong hover:bg-surface-subtle/70 cursor-pointer space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="shrink-0 rounded border border-border bg-surface-subtle px-1 py-0.2 font-mono text-[10px] font-semibold text-foreground tabular-nums">
                              Q{item.turnIndex}
                            </span>
                            {item.contextLabel && (
                              <span className="truncate rounded border border-border/70 bg-surface-subtle/60 px-1 py-0.2 text-[9.5px] text-muted-foreground max-w-[7rem]">
                                {item.contextLabel}
                              </span>
                            )}
                            {item.modelName && (
                              <span className="truncate font-mono text-[9.5px] text-muted-foreground max-w-[6.5rem]">
                                {item.modelName}
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {item.hasReasoning && (
                              <span title={isEn ? 'Includes reasoning trace' : '含深度思考过程'}>
                                <Brain
                                  className="h-3 w-3 text-muted-foreground"
                                  strokeWidth={1.75}
                                />
                              </span>
                            )}
                            {isAnnotatedInSession && (
                              <span title={isEn ? 'Annotated to concept card' : '本会话已批注至知识卡'}>
                                <BookmarkCheck
                                  className="h-3 w-3 text-sem-ok"
                                  strokeWidth={1.75}
                                />
                              </span>
                            )}
                            {item.hasError && (
                              <span title={isEn ? 'Error on this turn' : '本轮响应出错'}>
                                <AlertCircle
                                  className="h-3 w-3 text-sem-core"
                                  strokeWidth={1.75}
                                />
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="truncate text-xs font-medium text-foreground">
                          {item.questionPreview || (isEn ? '(Empty question)' : '（空提问）')}
                        </div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {item.answerPreview || (isEn ? '(No answer yet)' : '（尚无回答）')}
                        </div>
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Quick Model/Profile Switcher Popover */}
        {modelSwitcherOpen && (
          <div
            data-testid="ai-quick-model-popover"
            data-sk-popover="true"
            className="absolute left-2.5 right-2.5 top-full z-30 mt-1.5 max-w-[22rem] rounded-xl border border-border-strong bg-surface p-2.5 shadow-xl space-y-2"
          >
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.75}
              />
              <input
                type="text"
                autoFocus
                value={modelSwitcherSearch}
                onChange={(e) => setModelSwitcherSearch(e.target.value)}
                placeholder={
                  isEn ? 'Search profiles or models...' : '搜索配置档或已发现的模型…'
                }
                className="h-7 w-full rounded-md border border-border bg-surface-subtle/50 pl-7 pr-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>

            <div className="max-h-60 overflow-y-auto sk-scroll-pane space-y-2">
              {quickModelGroups.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-muted-foreground">
                  {isEn ? 'No matching models found' : '未找到匹配的模型'}
                </div>
              ) : (
                quickModelGroups.map(({ profile, models }) => {
                  const ready = isProfileReady(profile);
                  return (
                    <div key={profile.id} className="space-y-0.5">
                      <div className="flex items-center justify-between gap-1.5 px-1.5 py-0.5 text-[10.5px] font-semibold text-muted-foreground">
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <span
                            className={cn(
                              'h-1.5 w-1.5 shrink-0 rounded-full',
                              ready ? 'bg-sem-ok' : 'bg-border-strong',
                            )}
                          />
                          <span className="truncate text-foreground">{profile.name}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px]">
                          {PROVIDER_LABEL[profile.provider]}
                        </span>
                      </div>
                      {models.map((entry) => {
                        const isCurrent =
                          profile.id === activeProfile.id &&
                          entry.id === activeProfile.model.trim();
                        return (
                          <button
                            key={`${profile.id}:${entry.id}`}
                            type="button"
                            onClick={() => handleQuickSelectModel(profile.id, entry.id)}
                            className={cn(
                              'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors cursor-pointer',
                              isCurrent
                                ? 'bg-surface-subtle font-semibold text-foreground'
                                : 'text-foreground/85 hover:bg-surface-subtle/70',
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              {isCurrent ? (
                                <Check className="h-3 w-3 shrink-0 text-primary" strokeWidth={2} />
                              ) : (
                                <span className="h-3 w-3 shrink-0" />
                              )}
                              <span className="truncate font-mono text-[11px]">{entry.id}</span>
                            </span>
                            {entry.capabilities && entry.capabilities.length > 0 && (
                              <span className="flex shrink-0 items-center gap-1">
                                {entry.capabilities.map((cap) => (
                                  <span key={cap} title={cap}>
                                    {renderCapabilityIcon(cap)}
                                  </span>
                                ))}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between border-t border-border/70 pt-1.5">
              <span className="text-[10.5px] text-muted-foreground">
                {isEn
                  ? 'Fetch more models in API settings'
                  : '可在 API 配置中拉取更多在线模型'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setModelSwitcherOpen(false);
                  setSettingsOpen(true);
                }}
                className="text-[11px] font-medium text-foreground hover:underline cursor-pointer"
              >
                {isEn ? 'Manage Models & Keys' : '管理模型与密钥'}
              </button>
            </div>
          </div>
        )}

        <AiTopicSidebar ctrl={ctrl} />
      </div>

      {/* Compact In-Thread Search Bar */}
      {inThreadSearchOpen && (
        <div
          data-testid="ai-inthread-search-bar"
          className="flex shrink-0 items-center gap-1.5 border-b border-border bg-surface px-3 py-1.5"
        >
          <Search
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            strokeWidth={1.75}
          />
          <input
            ref={inThreadSearchInputRef}
            type="text"
            data-testid="ai-inthread-search-input"
            value={inThreadSearchQuery}
            onChange={(e) => setInThreadSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closeInThreadSearch();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) {
                  goPrevSearchMatch();
                } else {
                  goNextSearchMatch();
                }
              }
            }}
            placeholder={
              isEn
                ? 'Search questions, answers, or reasoning...'
                : '搜索本会话提问、回答或思考链...'
            }
            className="h-7 min-w-0 flex-1 rounded-md border border-border bg-surface-subtle/50 px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <span
            data-testid="ai-inthread-search-count"
            className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums whitespace-nowrap"
          >
            {inThreadSearchQuery.trim()
              ? searchMatches.length > 0
                ? `${safeActiveMatchIdx + 1} / ${searchMatches.length}`
                : isEn
                  ? 'No matches'
                  : '无匹配'
              : ''}
          </span>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              data-testid="ai-inthread-search-prev"
              disabled={searchMatches.length === 0}
              onClick={goPrevSearchMatch}
              title={isEn ? 'Previous match (Shift+Enter)' : '上一处匹配（Shift+Enter）'}
              aria-label={isEn ? 'Previous match' : '上一处匹配'}
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
            >
              <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              data-testid="ai-inthread-search-next"
              disabled={searchMatches.length === 0}
              onClick={goNextSearchMatch}
              title={isEn ? 'Next match (Enter)' : '下一处匹配（Enter）'}
              aria-label={isEn ? 'Next match' : '下一处匹配'}
              className="inline-flex h-6 w-6 items-center justify-center rounded border border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
            >
              <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={closeInThreadSearch}
              title={isEn ? 'Close search (Esc)' : '关闭搜索（Esc）'}
              aria-label={isEn ? 'Close in-thread search' : '关闭会话内搜索'}
              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      {/* Slim 1-Line Session-Mode Privacy Banner */}
      {config.storageMode === 'session' && (
        <div
          data-testid="ai-session-privacy-banner"
          className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-sem-warn/30 bg-sem-warn-soft/35 px-3 py-1 text-[11px] text-foreground/90"
        >
          <span className="inline-flex min-w-0 items-center gap-1 text-muted-foreground">
            <ShieldCheck className="h-3 w-3 shrink-0 text-sem-warn" strokeWidth={1.75} />
            <span className="truncate">
              {isEn
                ? 'Session-only privacy mode: chats are not persisted locally by default'
                : '当前为公用机「仅本会话」模式，对话默认不写入本机存储'}
            </span>
          </span>
          <label className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              data-testid="ai-session-persist-checkbox"
              checked={workspace.persistSessionThreads}
              onChange={(e) => workspace.setPersistSessionThreads(e.target.checked)}
              className="h-3 w-3 accent-primary cursor-pointer"
            />
            <span>{isEn ? 'Allow local chat save' : '允许保存对话到本机'}</span>
          </label>
        </div>
      )}

      {/* Cross-Chapter Pinned Concepts Strip */}
      <div
        ref={pinPopoverRef}
        data-testid="ai-pinned-concepts-strip"
        className="relative shrink-0 border-b border-border/80 bg-surface px-3 py-1.5"
      >
        <div className="flex flex-wrap items-center gap-1">
          <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-muted-foreground whitespace-nowrap">
            <Link2 className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
            <span>{t('ai.crossChapterPin')}</span>
            {activeThreadPinnedIds.length > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-foreground">
                ({activeThreadPinnedIds.length})
              </span>
            )}
          </span>

          {activeThreadPinnedIds.map((cid) => {
            const rec = activeCourse.concepts[cid];
            if (!rec) return null;
            const modOrder = moduleOrderMap.get(rec.concept.moduleId);
            const displayName = getConceptDisplayTitle(cid);
            return (
              <span
                key={cid}
                data-testid="ai-pinned-concept-pill"
                data-concept-id={cid}
                className="inline-flex max-w-[11rem] items-center gap-0.5 rounded-full border border-border bg-surface-subtle pl-1.5 pr-1 py-0.5 text-[10.5px] text-foreground"
              >
                <button
                  type="button"
                  onClick={() => openConceptDrawer(cid)}
                  title={
                    isEn
                      ? `Preview in Source Context: ${rec.concept.titleEn}`
                      : `点击在「原知识溯源」预览：${rec.concept.titleEn}`
                  }
                  className="inline-flex min-w-0 items-center gap-1 truncate font-medium hover:underline cursor-pointer"
                >
                  {modOrder !== undefined && (
                    <span className="shrink-0 rounded bg-surface px-1 font-mono text-[9px] text-muted-foreground">
                      M{modOrder}
                    </span>
                  )}
                  <span className="truncate">{displayName}</span>
                </button>
                <button
                  type="button"
                  data-testid={`ai-unpin-concept-${cid}`}
                  onClick={() => void handleUnpinConceptFromActiveThread(cid)}
                  aria-label={isEn ? `Unpin concept: ${displayName}` : `移出跨章串联：${displayName}`}
                  title={isEn ? 'Remove from pinned context' : '移出当前会话串联'}
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-sem-core cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                </button>
              </span>
            );
          })}

          <button
            type="button"
            data-testid="ai-pin-concept-btn"
            aria-expanded={pinPopoverOpen}
            onClick={() => {
              setThreadPopoverOpen(false);
              setModelSwitcherOpen(false);
              setQaOutlineOpen(false);
              setPinPopoverOpen((v) => !v);
            }}
            className={cn(
              'inline-flex h-5 items-center gap-0.5 rounded-full border border-dashed px-2 text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap',
              pinPopoverOpen
                ? 'border-border-strong bg-surface-subtle text-foreground'
                : 'border-border-strong bg-surface text-muted-foreground hover:text-foreground',
            )}
          >
            <Plus className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
            <span>{isEn ? 'Pin Concept' : '串联跨章知识点'}</span>
          </button>
        </div>

        {pinPopoverOpen && (
          <div
            data-testid="ai-pin-concept-popover"
            data-sk-popover="true"
            className="absolute left-2.5 right-2.5 top-full z-30 mt-1.5 rounded-xl border border-border-strong bg-surface p-2.5 shadow-xl space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-foreground">
                {isEn
                  ? 'Pin cross-chapter concepts into this chat'
                  : '选择跨章节知识点加入本会话上下文'}
              </span>
              <button
                type="button"
                onClick={() => setPinPopoverOpen(false)}
                aria-label={isEn ? 'Close concept picker' : '关闭跨章知识点选择'}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </div>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                strokeWidth={1.75}
              />
              <input
                type="text"
                autoFocus
                data-testid="ai-pin-concept-search"
                value={pinSearch}
                onChange={(e) => setPinSearch(e.target.value)}
                placeholder={
                  isEn
                    ? 'Search concepts by title or module...'
                    : '按中英文标题或章节搜索全部知识点…'
                }
                className="h-7 w-full rounded-md border border-border bg-surface-subtle/50 pl-7 pr-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div className="max-h-56 overflow-y-auto sk-scroll-pane space-y-1">
              {filteredPinConcepts.length === 0 ? (
                <div className="py-4 text-center text-[11px] text-muted-foreground">
                  {isEn ? 'No matching concepts' : '未匹配到课程知识点'}
                </div>
              ) : (
                filteredPinConcepts.map((item) => {
                  const isPinned = activeThreadPinnedIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`ai-pin-option-${item.id}`}
                      onClick={() => void handlePinConceptToActiveThread(item.id)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-lg border px-2 py-1.5 text-left text-xs transition-colors cursor-pointer',
                        isPinned
                          ? 'border-border-strong bg-surface-subtle text-foreground'
                          : 'border-transparent hover:border-border hover:bg-surface-subtle/60 text-foreground',
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="shrink-0 rounded border border-border bg-surface px-1 py-0.2 font-mono text-[9.5px] text-muted-foreground">
                            M{item.moduleOrder}
                          </span>
                          <span className="truncate font-medium">
                            {isEn ? item.titleEn || item.titleZh : item.titleZh}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                          {isEn
                            ? `${item.titleZh} · ${item.moduleTitleZh}`
                            : `${item.titleEn} · ${item.moduleTitleZh}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-[10.5px] font-medium">
                        {isPinned ? (
                          <span className="inline-flex items-center gap-0.5 text-foreground">
                            <Check className="h-3 w-3 text-sem-ok" strokeWidth={1.75} />
                            {isEn ? 'Pinned' : '已串联'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 text-muted-foreground">
                            <Plus className="h-3 w-3" strokeWidth={1.75} />
                            {isEn ? 'Pin' : '加入'}
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

    </>
  );
}
