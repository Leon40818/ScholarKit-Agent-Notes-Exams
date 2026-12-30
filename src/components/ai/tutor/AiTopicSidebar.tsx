import { useMemo } from 'react';
import {
  Check,
  Edit3,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AiThreadRecord } from '@/engine/db';
import { formatRelativeTime } from './helpers';
import type { AiTutorController } from './useAiTutorController';
import { cn } from '@/lib/utils';

type ThreadTimeGroupKey = 'pinned' | 'today' | 'week' | 'older';

function classifyThreadGroup(thread: AiThreadRecord, nowMs: number): ThreadTimeGroupKey {
  if (thread.pinned) return 'pinned';
  const startOfToday = new Date(nowMs);
  startOfToday.setHours(0, 0, 0, 0);
  if (thread.updatedAt >= startOfToday.getTime()) return 'today';
  if (nowMs - thread.updatedAt <= 7 * 24 * 60 * 60 * 1000) return 'week';
  return 'older';
}

export function AiTopicSidebar({ ctrl }: { ctrl: AiTutorController }) {
  const {
    isEn,
    locale,
    t,
    isWideSidebarLayout,
    isSidebarVisible,
    setThreadPopoverOpen,
    threadSearch,
    setThreadSearch,
    renamingThreadId,
    setRenamingThreadId,
    renameDraft,
    setRenameDraft,
    filteredThreads,
    workspace,
    input,
    handleNewThread,
    handleSwitchThread,
    handleDeleteThreadWithUndo,
    handleClearCourseThreads,
    deletedThreadUndo,
    handleUndoDeleteThread,
  } = ctrl;

  const groupedThreads = useMemo(() => {
    const nowMs = Date.now();
    const buckets: Record<ThreadTimeGroupKey, AiThreadRecord[]> = {
      pinned: [],
      today: [],
      week: [],
      older: [],
    };
    for (const thread of filteredThreads) {
      buckets[classifyThreadGroup(thread, nowMs)].push(thread);
    }
    const order: Array<{ key: ThreadTimeGroupKey; label: string }> = [
      { key: 'pinned', label: isEn ? 'Pinned' : '置顶对话' },
      { key: 'today', label: isEn ? 'Today' : '今天' },
      { key: 'week', label: isEn ? 'Past 7 Days' : '近 7 天' },
      { key: 'older', label: isEn ? 'Earlier' : '更早' },
    ];
    return order
      .map((g) => ({ ...g, items: buckets[g.key] }))
      .filter((g) => g.items.length > 0);
  }, [filteredThreads, isEn]);

  if (!isSidebarVisible) return null;

  const sidebarBody = (
    <aside
      data-testid="ai-topic-sidebar"
      data-sidebar-mode={isWideSidebarLayout ? 'docked' : 'overlay'}
      aria-label={isEn ? 'AI conversation threads' : 'AI 会话列表侧栏'}
      className={cn(
        'flex h-full min-h-0 flex-col bg-surface-subtle/55 text-foreground select-none',
        isWideSidebarLayout
          ? 'w-[216px] shrink-0 border-r border-border'
          : 'w-[248px] max-w-[82%] border-r border-border-strong bg-surface shadow-2xl',
      )}
    >
      {/* Sidebar Header: New Chat + Close (overlay) */}
      <div className="flex h-[38px] shrink-0 items-center justify-between gap-1.5 border-b border-border px-2">
        <button
          type="button"
          data-testid="ai-popover-new-thread-btn"
          onClick={() => void handleNewThread()}
          className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-border bg-surface px-2 text-[11px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          <span>{t('ai.newChat')}</span>
        </button>
        {!isWideSidebarLayout && (
          <button
            type="button"
            onClick={() => setThreadPopoverOpen(false)}
            aria-label={isEn ? 'Close thread sidebar' : '收起会话侧栏'}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Search */}
      <div className="shrink-0 px-2 pt-2 pb-1.5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
            strokeWidth={1.75}
          />
          <input
            type="text"
            data-testid="ai-thread-search-input"
            value={threadSearch}
            onChange={(e) => setThreadSearch(e.target.value)}
            placeholder={isEn ? 'Search chats...' : '搜索本课对话…'}
            className="h-7 w-full rounded-md border border-border bg-surface pl-7 pr-2 text-[11px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      {/* Grouped Thread List */}
      <div className="min-h-0 flex-1 overflow-y-auto sk-scroll-pane px-1.5 pb-2 space-y-2.5">
        {groupedThreads.length === 0 ? (
          <div className="py-8 text-center text-[11px] text-muted-foreground">
            {workspace.threads.length === 0
              ? isEn
                ? 'No saved chats yet'
                : '本课程暂无历史对话'
              : isEn
                ? 'No matching chats'
                : '未找到匹配的对话'}
          </div>
        ) : (
          groupedThreads.map((group) => (
            <div key={group.key} className="space-y-0.5">
              <div className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/85">
                {group.label}
              </div>
              {group.items.map((thread) => {
                const isActive = thread.id === workspace.activeThreadId;
                const isRenaming = renamingThreadId === thread.id;
                const hasDraft = isActive && input.trim().length > 0;
                return (
                  <div
                    key={thread.id}
                    data-testid={`ai-thread-item-${thread.id}`}
                    className={cn(
                      'group flex items-center gap-1 rounded-lg border px-2 py-1.5 transition-colors',
                      isActive
                        ? 'border-border-strong bg-surface shadow-2xs'
                        : 'border-transparent hover:border-border/80 hover:bg-surface/75',
                    )}
                  >
                    {isRenaming ? (
                      <form
                        className="flex flex-1 min-w-0 items-center gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (renameDraft.trim()) {
                            void workspace.renameThread(thread.id, renameDraft.trim());
                          }
                          setRenamingThreadId(null);
                        }}
                      >
                        <input
                          type="text"
                          autoFocus
                          maxLength={80}
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => {
                            if (renameDraft.trim()) {
                              void workspace.renameThread(thread.id, renameDraft.trim());
                            }
                            setRenamingThreadId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.stopPropagation();
                              setRenamingThreadId(null);
                            }
                          }}
                          className="h-6 flex-1 min-w-0 rounded border border-border-strong bg-surface px-1.5 text-[11px] text-foreground focus:border-primary focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label={isEn ? 'Save chat title' : '保存对话名称'}
                          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-border bg-surface text-foreground hover:bg-surface-subtle cursor-pointer"
                        >
                          <Check className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSwitchThread(thread.id)}
                          onDoubleClick={(e) => {
                            e.preventDefault();
                            setRenamingThreadId(thread.id);
                            setRenameDraft(thread.title);
                          }}
                          title={
                            isEn
                              ? `${thread.title} (double-click to rename)`
                              : `${thread.title}（双击可直接重命名）`
                          }
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <div className="flex items-center gap-1">
                            {thread.pinned ? (
                              <Pin
                                className="h-2.5 w-2.5 shrink-0 text-primary"
                                strokeWidth={1.75}
                              />
                            ) : (
                              <MessageSquare
                                className="h-2.5 w-2.5 shrink-0 text-muted-foreground/70"
                                strokeWidth={1.75}
                              />
                            )}
                            {hasDraft && (
                              <span
                                data-testid="ai-thread-draft-badge"
                                className="shrink-0 rounded bg-sem-warn-soft px-1 py-0.2 text-[9px] font-semibold text-sem-warn"
                              >
                                {isEn ? 'Draft' : '草稿'}
                              </span>
                            )}
                            <span
                              className={cn(
                                'truncate text-[11.5px]',
                                isActive
                                  ? 'font-semibold text-foreground'
                                  : 'font-medium text-foreground/85',
                              )}
                            >
                              {thread.title}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 text-[9.5px] text-muted-foreground tabular-nums">
                            <span>
                              {isEn
                                ? `${thread.messages.length} msgs`
                                : `${thread.messages.length} 条`}
                            </span>
                            <span>·</span>
                            <span className="truncate">
                              {formatRelativeTime(thread.updatedAt, locale)}
                            </span>
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={() => void workspace.togglePinThread(thread.id)}
                            title={
                              thread.pinned
                                ? isEn
                                  ? 'Unpin chat'
                                  : '取消置顶'
                                : isEn
                                  ? 'Pin chat'
                                  : '置顶对话'
                            }
                            aria-label={
                              thread.pinned
                                ? isEn
                                  ? 'Unpin chat'
                                  : '取消置顶'
                                : isEn
                                  ? 'Pin chat'
                                  : '置顶对话'
                            }
                            className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                          >
                            {thread.pinned ? (
                              <PinOff className="h-3 w-3" strokeWidth={1.75} />
                            ) : (
                              <Pin className="h-3 w-3" strokeWidth={1.75} />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingThreadId(thread.id);
                              setRenameDraft(thread.title);
                            }}
                            title={isEn ? 'Rename chat' : '重命名对话'}
                            aria-label={isEn ? 'Rename chat' : '重命名对话'}
                            className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            data-testid={`ai-delete-thread-${thread.id}`}
                            onClick={() => void handleDeleteThreadWithUndo(thread.id)}
                            title={isEn ? 'Delete chat (5s undo)' : '删除对话（5 秒内可撤回）'}
                            aria-label={isEn ? 'Delete chat' : '删除对话'}
                            className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      {/* 5-Second Undo Delete Strip */}
      {deletedThreadUndo && (
        <div
          data-testid="ai-thread-undo-bar"
          className="mx-2 mb-1.5 flex items-center justify-between gap-1.5 rounded-lg border border-border-strong bg-surface px-2 py-1.5 text-[10.5px] shadow-xs"
        >
          <span className="truncate text-muted-foreground">
            {isEn ? `Deleted "${deletedThreadUndo.title}"` : `已删除「${deletedThreadUndo.title}」`}
          </span>
          <button
            type="button"
            data-testid="ai-thread-undo-btn"
            onClick={() => void handleUndoDeleteThread()}
            className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-primary hover:underline cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
            <span>{isEn ? 'Undo' : '撤销'}</span>
          </button>
        </div>
      )}

      {/* Footer */}
      {workspace.threads.length > 0 && (
        <div className="flex shrink-0 items-center justify-between border-t border-border/75 px-2.5 py-1.5 text-[10px] text-muted-foreground">
          <span className="truncate">
            {workspace.isThreadPersistenceEnabled
              ? isEn
                ? `${workspace.threads.length} saved`
                : `共 ${workspace.threads.length} 条会话`
              : isEn
                ? 'Session only'
                : '仅本会话'}
          </span>
          <button
            type="button"
            data-testid="ai-clear-chat"
            onClick={() => void handleClearCourseThreads()}
            className="inline-flex shrink-0 items-center gap-1 rounded px-1 py-0.5 text-muted-foreground hover:bg-sem-core-soft/50 hover:text-sem-core cursor-pointer"
          >
            <Trash2 className="h-2.5 w-2.5" strokeWidth={1.75} />
            <span>{isEn ? 'Clear' : '清空'}</span>
          </button>
        </div>
      )}
    </aside>
  );

  if (isWideSidebarLayout) {
    return sidebarBody;
  }

  // Narrow drawer (< 680px): 248px slide-over overlay inside AI panel so formulas/tables stay intact
  return (
    <div
      data-testid="ai-thread-switcher-popover"
      className="absolute inset-0 z-30 flex bg-black/20 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setThreadPopoverOpen(false);
        }
      }}
    >
      {sidebarBody}
    </div>
  );
}
