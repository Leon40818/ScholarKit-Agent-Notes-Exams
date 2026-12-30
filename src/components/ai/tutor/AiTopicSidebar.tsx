import {
  Check,
  Edit3,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatRelativeTime } from './helpers';
import type { AiTutorController } from './useAiTutorController';
import { cn } from '@/lib/utils';

export function AiTopicSidebar({ ctrl }: { ctrl: AiTutorController }) {
  const {
    isEn,
    locale,
    t,
    threadPopoverOpen,
    threadSearch,
    setThreadSearch,
    renamingThreadId,
    setRenamingThreadId,
    renameDraft,
    setRenameDraft,
    filteredThreads,
    workspace,
    activeStreamRef,
    abortAndPersistActiveStream,
    handleNewThread,
    handleSwitchThread,
    handleClearCourseThreads,
  } = ctrl;

  if (!threadPopoverOpen) return null;

  return (
    <>
        {threadPopoverOpen && (
          <div
            data-testid="ai-thread-switcher-popover"
            data-sk-popover="true"
            className="absolute left-2.5 right-2.5 top-full z-30 mt-1.5 ml-auto max-w-[22rem] rounded-xl border border-border-strong bg-surface p-2.5 shadow-xl space-y-2"
          >
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search
                  className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  data-testid="ai-thread-search-input"
                  value={threadSearch}
                  onChange={(e) => setThreadSearch(e.target.value)}
                  placeholder={isEn ? 'Search chats in this course...' : '搜索本课对话…'}
                  className="h-7 w-full rounded-md border border-border bg-surface-subtle/50 pl-7 pr-2 text-[11.5px] text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="ai-popover-new-thread-btn"
                onClick={() => void handleNewThread()}
                className="h-7 shrink-0 px-2 text-[11px]"
              >
                <Plus className="h-3 w-3" strokeWidth={1.75} />
                {t('ai.newChat')}
              </Button>
            </div>

            <div className="max-h-60 overflow-y-auto sk-scroll-pane space-y-1">
              {filteredThreads.length === 0 ? (
                <div className="py-5 text-center text-[11px] text-muted-foreground">
                  {workspace.threads.length === 0
                    ? isEn
                      ? 'No saved chats in this course'
                      : '本课程暂无历史对话'
                    : isEn
                      ? 'No matching chats'
                      : '未找到匹配的对话'}
                </div>
              ) : (
                filteredThreads.map((thread) => {
                  const isActive = thread.id === workspace.activeThreadId;
                  const isRenaming = renamingThreadId === thread.id;
                  return (
                    <div
                      key={thread.id}
                      data-testid={`ai-thread-item-${thread.id}`}
                      className={cn(
                        'group flex items-center gap-1 rounded-lg border px-2 py-1.5 transition-colors',
                        isActive
                          ? 'border-border-strong bg-surface-subtle'
                          : 'border-transparent hover:border-border hover:bg-surface-subtle/60',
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
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                e.stopPropagation();
                                setRenamingThreadId(null);
                              }
                            }}
                            className="h-6 flex-1 min-w-0 rounded border border-border-strong bg-surface px-1.5 text-[11.5px] text-foreground focus:border-primary focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label={isEn ? 'Save chat title' : '保存对话名称'}
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border bg-surface text-foreground hover:bg-surface-subtle cursor-pointer"
                          >
                            <Check className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSwitchThread(thread.id)}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-1">
                              {thread.pinned && (
                                <Pin
                                  className="h-2.5 w-2.5 shrink-0 text-muted-foreground"
                                  strokeWidth={1.75}
                                />
                              )}
                              <span
                                className={cn(
                                  'truncate text-xs',
                                  isActive
                                    ? 'font-semibold text-foreground'
                                    : 'font-medium text-foreground/85',
                                )}
                              >
                                {thread.title}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-muted-foreground tabular-nums">
                              <span>
                                {isEn
                                  ? `${thread.messages.length} msgs`
                                  : `${thread.messages.length} 条消息`}
                              </span>
                              <span>·</span>
                              <span>{formatRelativeTime(thread.updatedAt, locale)}</span>
                            </div>
                          </button>

                          <div className="flex shrink-0 items-center gap-0.5">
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
                              className={cn(
                                'inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer',
                                thread.pinned && 'text-foreground',
                              )}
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
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (activeStreamRef.current?.threadId === thread.id) {
                                  abortAndPersistActiveStream();
                                }
                                void workspace.deleteThread(thread.id);
                              }}
                              title={isEn ? 'Delete chat' : '删除对话'}
                              aria-label={isEn ? 'Delete chat' : '删除对话'}
                              className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/60 hover:text-sem-core cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {workspace.threads.length > 0 && (
              <div className="flex items-center justify-between border-t border-border/70 pt-1.5 text-[10.5px] text-muted-foreground">
                <span>
                  {workspace.isThreadPersistenceEnabled
                    ? isEn
                      ? 'Auto-saved locally'
                      : '已自动保存到本机'
                    : isEn
                      ? 'Session memory only'
                      : '仅当前会话内存'}
                </span>
                <button
                  type="button"
                  data-testid="ai-clear-chat"
                  onClick={() => void handleClearCourseThreads()}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-sem-core-soft/50 hover:text-sem-core cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                  {isEn ? 'Clear Course' : '清空本课'}
                </button>
              </div>
            )}
          </div>
        )}
    </>
  );
}
