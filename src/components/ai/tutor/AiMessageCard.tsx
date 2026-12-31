import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRightLeft,
  ArrowUpRight,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  BookmarkPlus,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  FileText,
  GitBranch,
  Globe,
  Image as ImageIcon,
  Info,
  KeyRound,
  Layers,
  Lightbulb,
  Loader2,
  Minimize2,
  Palette,
  Paperclip,
  Quote,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type { CompiledCourse } from '@schema/index';
import { PROVIDER_LABEL, type AiConfigState, type AiProfile } from '@/engine/ai-config';
import type { AiTransportEvent } from '@/engine/ai-client';
import type {
  AiMemoryKind,
  AiMessageRecord,
  AiRetrievalTurnMeta,
} from '@/engine/db';
import { extractMnemonicBlock } from '@/engine/ai-prompts';
import { useColorLegends } from '@/engine/study-context';
import type { AiThreadSearchMatch } from '@/lib/ai-thread-nav';
import {
  STUDY_COLORS,
  formatStudyColorTooltip,
  getStudyColorImmutablePrefix,
  getStudyColorShortLabel,
  normalizeStudyColor,
  type StudyColor,
} from '@/lib/annotation-colors';
import {
  computeTurnCacheHitRate,
  formatCompactTokens,
  formatContextUsedPercent,
} from '@/lib/context-metrics';
import type { UiLocale } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { FilterCheckbox } from '@/components/ui/filter-checkbox';
import { AiMarkdown } from '../AiMarkdown';
import {
  formatCompactTelemetry,
  formatPlainLanguageCacheStatus,
  formatSearchMatchFieldLabel,
  formatSec,
  renderHighlightedText,
  type AiStreamingPhase,
  type InlineAnnotationDraftState,
  type InlineMemoryDraftState,
  type SavedAnnotationFeedback,
  type TurnInspectorDetail,
} from './helpers';
import type { AiMessageCardActions, AiTutorController } from './useAiTutorController';
import { cn } from '@/lib/utils';

const AI_UNDERLINE_COLOR_STYLES: Readonly<
  Record<StudyColor, { swatchClass: string; waveDecorationClass: string }>
> = {
  red: {
    swatchClass: 'bg-[var(--sk-ann-red)]',
    waveDecorationClass: 'decoration-[var(--sk-ann-red)]',
  },
  yellow: {
    swatchClass: 'bg-[var(--sk-ann-yellow)]',
    waveDecorationClass: 'decoration-[var(--sk-ann-yellow)]',
  },
  green: {
    swatchClass: 'bg-[var(--sk-ann-green)]',
    waveDecorationClass: 'decoration-[var(--sk-ann-green)]',
  },
  blue: {
    swatchClass: 'bg-[var(--sk-ann-blue)]',
    waveDecorationClass: 'decoration-[var(--sk-ann-blue)]',
  },
  purple: {
    swatchClass: 'bg-[var(--sk-ann-purple)]',
    waveDecorationClass: 'decoration-[var(--sk-ann-purple)]',
  },
};

function formatRetrievalFilterReason(
  reason: string | undefined,
  isEn: boolean,
  threshold?: number,
  topN?: number,
): string {
  switch (reason) {
    case 'below_rerank_threshold':
      return isEn
        ? `Below threshold (${(threshold ?? 0.35).toFixed(2)})`
        : `低于严格度阈值 (${(threshold ?? 0.35).toFixed(2)})`;
    case 'top_n_trimmed':
      return isEn
        ? `Trimmed by Top-${topN ?? 5} cap`
        : `超出 Top-${topN ?? 5} 参考上限`;
    case 'below_relative_cliff':
      return isEn ? 'Relative relevance drop-off' : '相关性断崖淘汰';
    case 'low_lexical_vector_floor':
      return isEn ? 'Below base match floor' : '低于基础匹配底线';
    default:
      return isEn ? 'Filtered low relevance' : '低相关已过滤';
  }
}

export interface AiMessageCardProps {
  turn: AiMessageRecord & { streaming?: boolean };
  idx: number;
  activeThreadId?: string;
  streamingPhase?: AiStreamingPhase;
  streamingSearchQuery?: string;
  streamingSearchProvider?: string;
  isStreaming: boolean;
  isCompacting: 'llm' | 'local' | null;
  profileReady: boolean;
  showSlidingWindowDivider: boolean;
  droppedTurnCount: number;
  isAnchorExpanded: boolean;
  isEditingThisUserTurn: boolean;
  editingUserTurnText: string;
  searchMatch: AiThreadSearchMatch | undefined;
  isActiveSearchMatch: boolean;
  isLocated: boolean;
  inThreadSearchQuery: string;
  inspectorDetail: TurnInspectorDetail | undefined;
  isInlineMemoryOpen: boolean;
  inlineMemoryDraft: InlineMemoryDraftState | null;
  savingInlineMemory: boolean;
  isInlineAnnotationOpen: boolean;
  inlineAnnotationDraft: InlineAnnotationDraftState | null;
  savingAnnotation: boolean;
  isSwitchModelOpen: boolean;
  isTelemetryOpen: boolean;
  savedAnnotationFeedback: SavedAnnotationFeedback | undefined;
  forcedReasoningOpen: boolean | undefined;
  isCopied: boolean;
  isAnnotatedJustNow: boolean;
  transportEvent: AiTransportEvent | null;
  prevUserMsgForTurn: AiMessageRecord | undefined;
  aiContextSeedConceptId: string | undefined;
  activeConceptId: string | null;
  currentModuleConceptIds: readonly string[];
  activeThreadPinnedIds: readonly string[];
  activeThreadAnchorConceptId: string | undefined;
  orderedCourseConcepts: AiTutorController['orderedCourseConcepts'];
  moduleOrderMap: Map<string, number>;
  activeCourse: CompiledCourse;
  config: AiConfigState;
  activeProfile: AiProfile;
  isEn: boolean;
  locale: UiLocale;
  t: AiTutorController['t'];
  actionsRef: React.MutableRefObject<AiMessageCardActions>;
}

const AiMessageCardImpl: React.FC<AiMessageCardProps> = (props) => {
  const {
    turn,
    idx,
    activeThreadId,
    streamingPhase,
    streamingSearchQuery,
    streamingSearchProvider,
    isStreaming,
    isCompacting,
    profileReady,
    showSlidingWindowDivider,
    droppedTurnCount,
    isAnchorExpanded,
    isEditingThisUserTurn,
    editingUserTurnText,
    searchMatch,
    isActiveSearchMatch,
    isLocated,
    inThreadSearchQuery,
    inspectorDetail,
    isInlineMemoryOpen,
    inlineMemoryDraft,
    savingInlineMemory,
    isInlineAnnotationOpen,
    inlineAnnotationDraft,
    savingAnnotation,
    isSwitchModelOpen,
    isTelemetryOpen,
    savedAnnotationFeedback,
    forcedReasoningOpen,
    isCopied,
    isAnnotatedJustNow,
    transportEvent,
    prevUserMsgForTurn,
    aiContextSeedConceptId,
    activeConceptId,
    currentModuleConceptIds,
    activeThreadPinnedIds,
    activeThreadAnchorConceptId,
    orderedCourseConcepts,
    moduleOrderMap,
    activeCourse,
    config,
    activeProfile,
    isEn,
    locale,
    t,
    actionsRef,
  } = props;

  const { colorLegends, getColorLegendNote, openColorLegendEditor } = useColorLegends();
  const [editingSearchQuery, setEditingSearchQuery] = useState(false);
  const [searchQueryDraft, setSearchQueryDraft] = useState(
    () => turn.searchMeta?.query || streamingSearchQuery || '',
  );

          // Clear Context Divider rendering
          if (turn.kind === 'context_divider') {
            return (
              <div
                key={turn.id}
                data-testid="ai-context-divider"
                className="my-1 flex items-center gap-2 py-1 text-[11px] text-muted-foreground"
              >
                <span className="h-px flex-1 border-t border-dashed border-border-strong/80" />
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 text-[10.5px]">
                  <span>
                    {isEn
                      ? 'Context cleared — messages above remain visible but are excluded below'
                      : '上下文已清除 — 以上记录仅保留查阅，下方将以全新上下文对话'}
                  </span>
                  <button
                    type="button"
                    data-testid="ai-remove-context-divider-btn"
                    disabled={isStreaming}
                    onClick={() => void actionsRef.current.handleDeleteTurn(turn.id)}
                    title={
                      isEn ? 'Remove divider and restore prior context' : '移除分割线并恢复历史上下文'
                    }
                    aria-label={isEn ? 'Remove context divider' : '移除上下文分割线'}
                    className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-40 cursor-pointer"
                  >
                    <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                  </button>
                </span>
                <span className="h-px flex-1 border-t border-dashed border-border-strong/80" />
              </div>
            );
          }

          // Compaction Anchor Card rendering
          if (turn.kind === 'compaction_anchor' && turn.compaction) {
            const cmp = turn.compaction;
            const isExpanded = Boolean(isAnchorExpanded);
            const isLlmMode = cmp.mode === 'llm_summary';
            return (
              <div
                key={turn.id}
                data-testid="ai-compaction-anchor-card"
                className="my-1.5 rounded-xl border border-border-strong/80 bg-surface-subtle/50 px-3 py-2 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      actionsRef.current.setExpandedAnchorIds((prev) => ({
                        ...prev,
                        [turn.id]: !prev[turn.id],
                      }))
                    }
                    className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                  >
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    )}
                    <Minimize2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                    <span className="inline-flex shrink-0 items-center rounded border border-border bg-surface px-1.5 py-0.2 text-[10px] font-medium text-foreground">
                      {isLlmMode
                        ? isEn
                          ? 'AI Semantic Compaction'
                          : 'AI 语义压缩'
                        : isEn
                          ? 'Local Anchor · 0 Tokens'
                          : '本地降级锚点 · 0 Token'}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground tabular-nums">
                      {isEn
                        ? `${cmp.compactedTurnCount} turns compacted · ~${cmp.savedCharsEstimate} chars saved`
                        : `已压缩 ${cmp.compactedTurnCount} 轮 · 回收 ~${cmp.savedCharsEstimate} 字`}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="ai-undo-compaction-btn"
                    disabled={isStreaming}
                    onClick={() => void actionsRef.current.handleUndoCompaction(turn.id)}
                    title={
                      isEn
                        ? 'Remove this compaction anchor and restore original turns to active context'
                        : '移除该压缩锚点，重新将上方原文对话纳入活跃上下文'
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground disabled:opacity-45 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                    {isEn ? 'Undo' : '撤销压缩'}
                  </button>
                </div>

                {isExpanded && (
                  <div className="space-y-2 border-t border-border/70 pt-2 text-[11.5px] leading-relaxed">
                    <div>
                      <div className="text-[10.5px] font-semibold text-muted-foreground">
                        {isEn ? '[Initial Goal]' : '[初始目标]'}
                      </div>
                      <p className="mt-0.5 text-foreground/90 break-words">
                        {cmp.initialGoal}
                      </p>
                    </div>

                    {cmp.phaseAnchors.length > 0 && (
                      <div>
                        <div className="text-[10.5px] font-semibold text-muted-foreground">
                          {isEn
                            ? `Phase Anchors (${cmp.phaseAnchors.length})`
                            : `阶段锚点链 (${cmp.phaseAnchors.length})`}
                        </div>
                        <ul className="mt-0.5 space-y-1 text-foreground/90">
                          {cmp.phaseAnchors.map((pa) => (
                            <li key={pa.cpId} className="flex items-baseline gap-1.5">
                              <span className="shrink-0 rounded border border-border bg-surface px-1 font-mono text-[10px] text-muted-foreground">
                                {pa.cpId}
                              </span>
                              <span className="min-w-0 break-words">{pa.summary}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {cmp.resolvedTakeaways.length > 0 && (
                      <div>
                        <div className="text-[10.5px] font-semibold text-muted-foreground">
                          {isEn ? 'Resolved Takeaways' : '已解决要点'}
                        </div>
                        <ul className="mt-0.5 list-disc pl-4 space-y-0.5 text-foreground/90">
                          {cmp.resolvedTakeaways.map((item, i) => (
                            <li key={i} className="break-words">{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {cmp.unresolvedBlockers.length > 0 && (
                      <div>
                        <div className="text-[10.5px] font-semibold text-sem-warn">
                          {isEn ? 'Unresolved Blockers' : '未攻克卡点'}
                        </div>
                        <ul className="mt-0.5 list-disc pl-4 space-y-0.5 text-foreground/90">
                          {cmp.unresolvedBlockers.map((item, i) => (
                            <li key={i} className="break-words">{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {cmp.conceptPointers.length > 0 && (
                      <div>
                        <div className="text-[10.5px] font-semibold text-muted-foreground">
                          {isEn ? 'Concept Pointers' : '知识点指针'}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {cmp.conceptPointers.map((ptr) => (
                            <button
                              key={ptr.conceptId}
                              type="button"
                              onClick={() => actionsRef.current.openConceptDrawer(ptr.conceptId)}
                              title={ptr.oneLineAnchor}
                              className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[10.5px] text-foreground hover:border-primary/45 hover:bg-surface-subtle transition-colors cursor-pointer"
                            >
                              <BookOpen className="h-2.5 w-2.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                              <span className="max-w-[10rem] truncate">
                                {actionsRef.current.getConceptDisplayTitle(ptr.conceptId)}
                              </span>
                              <span className="font-mono text-[9.5px] text-muted-foreground">
                                {ptr.masteryLabel}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          }

          const slidingWindowDividerNode = showSlidingWindowDivider ? (
            <div
              data-testid="ai-sliding-window-divider"
              className="my-1.5 flex items-center gap-2 py-1 text-[10.5px] text-muted-foreground"
            >
              <span className="h-px flex-1 border-t border-dashed border-border-strong/85" />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 tabular-nums">
                <span>
                  {isEn
                    ? `Active context window below · ${droppedTurnCount} earlier turns slid out`
                    : `以下为当前发送给模型的上下文窗口 · 已滑出 ${droppedTurnCount} 轮早期对话`}
                </span>
                <button
                  type="button"
                  disabled={isStreaming || isCompacting !== null}
                  onClick={() => void actionsRef.current.handleRunCompaction(profileReady ? 'llm' : 'local')}
                  className="rounded px-1.5 py-0.2 font-medium text-foreground hover:bg-surface-subtle disabled:opacity-45 cursor-pointer"
                >
                  {isEn ? 'Compact' : '压缩归档'}
                </button>
              </span>
              <span className="h-px flex-1 border-t border-dashed border-border-strong/85" />
            </div>
          ) : null;

          // User Turn
          if (turn.role === 'user') {
            const isEditing = isEditingThisUserTurn;
            const userMatch = searchMatch;
            const isActiveHit = isActiveSearchMatch;
            return (
              <React.Fragment key={turn.id}>
                {slidingWindowDividerNode}
                <div
                  data-ai-message-id={turn.id}
                  data-ai-located={isLocated ? 'true' : undefined}
                  className="group flex flex-col items-end space-y-1"
                >
                {isEditing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void actionsRef.current.handleSubmitEditUserTurn(idx);
                    }}
                    className="w-full max-w-[94%] rounded-xl border border-border-strong bg-surface p-2.5 space-y-2"
                  >
                    {turn.quotedExcerpts && turn.quotedExcerpts.length > 0 && (
                      <div className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                        <Quote className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                        <span>
                          {isEn
                            ? `Keeps ${turn.quotedExcerpts.length} original quoted excerpts`
                            : `将保留原有的 ${turn.quotedExcerpts.length} 段引用片段`}
                        </span>
                      </div>
                    )}
                    <textarea
                      rows={3}
                      autoFocus
                      value={editingUserTurnText}
                      onChange={(e) => actionsRef.current.setEditingUserTurnText(e.target.value)}
                      className="sk-ai-input w-full resize-y rounded-md border border-border bg-surface-subtle/40 px-2.5 py-1.5 leading-relaxed text-foreground focus:border-primary focus:outline-none"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => actionsRef.current.setEditingUserTurnId(null)}
                        className="h-6 px-2 text-[11px]"
                      >
                        {t('common.cancel')}
                      </Button>
                      <Button
                        type="submit"
                        size="xs"
                        variant="outline"
                        disabled={!editingUserTurnText.trim() || isStreaming}
                        className="h-6 px-2.5 text-[11px] border-border-strong"
                      >
                        <Send className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Save & Resend' : '保存并重发'}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div
                      className={cn(
                        'sk-ai-prose max-w-[90%] rounded-2xl rounded-tr-sm border border-border bg-surface-subtle px-3 py-2 leading-relaxed text-foreground transition-shadow',
                        (isActiveHit || isLocated) &&
                          'ring-2 ring-primary/55 border-primary/50',
                        !isActiveHit &&
                          !isLocated &&
                          userMatch &&
                          'border-primary/35',
                      )}
                    >
                      {turn.contextLabel && (
                        <div className="mb-1 inline-flex items-center gap-1 rounded border border-border/80 bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          <BookOpen className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                          <span className="truncate max-w-[180px]">
                            {userMatch && inThreadSearchQuery.trim()
                              ? renderHighlightedText(
                                  turn.contextLabel,
                                  inThreadSearchQuery,
                                )
                              : turn.contextLabel}
                          </span>
                        </div>
                      )}
                      {turn.quotedExcerpts && turn.quotedExcerpts.length > 0 && (
                        <div
                          data-testid="ai-user-quoted-excerpts"
                          className="mb-1.5 space-y-1"
                        >
                          {turn.quotedExcerpts.map((q) => (
                            <button
                              key={q.id}
                              type="button"
                              data-testid="ai-user-quote-jump-btn"
                              onClick={() => actionsRef.current.locateMessageById(q.sourceMessageId)}
                              title={
                                q.turnIndex
                                  ? isEn
                                    ? `Jump to original AI reply at Q${q.turnIndex}`
                                    : `点击回溯定位到 Q${q.turnIndex} 的原 AI 回复`
                                  : isEn
                                    ? 'Jump to original AI reply'
                                    : '点击回溯定位到原 AI 回复'
                              }
                              className="block w-full rounded-r-md border-l-2 border-border-strong bg-surface/85 px-2 py-1 text-left text-[11px] hover:bg-surface transition-colors cursor-pointer"
                            >
                              <span className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                                <Quote
                                  className="h-2.5 w-2.5 shrink-0 text-muted-foreground"
                                  strokeWidth={1.75}
                                />
                                <span>
                                  {q.turnIndex
                                    ? isEn
                                      ? `Quoted from Q${q.turnIndex}`
                                      : `引自 Q${q.turnIndex}`
                                    : isEn
                                      ? 'Quoted excerpt'
                                      : '引用片段'}
                                </span>
                              </span>
                              <span className="mt-0.5 line-clamp-2 block break-words leading-snug text-foreground/90">
                                {userMatch && inThreadSearchQuery.trim()
                                  ? renderHighlightedText(q.excerpt, inThreadSearchQuery)
                                  : q.excerpt}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      {turn.attachments && turn.attachments.length > 0 && (
                        <div
                          data-testid="ai-user-attachments"
                          className="mb-1.5 flex flex-wrap gap-1.5"
                        >
                          {turn.attachments.map((att) => (
                            <span
                              key={att.id}
                              className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[11px] text-foreground"
                            >
                              {att.kind === 'image' ? (
                                <ImageIcon className="h-3 w-3 shrink-0 text-primary" strokeWidth={1.75} />
                              ) : att.kind === 'pdf' ? (
                                <FileText className="h-3 w-3 shrink-0 text-sem-warn" strokeWidth={1.75} />
                              ) : (
                                <Paperclip className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                              )}
                              <span className="max-w-[150px] truncate">{att.name}</span>
                              {att.pageCount ? (
                                <span className="text-[10px] text-muted-foreground">
                                  ({att.pageCount}p)
                                </span>
                              ) : null}
                            </span>
                          ))}
                        </div>
                      )}
                      {turn.content && (
                        <p className="whitespace-pre-wrap break-words">
                          {userMatch && inThreadSearchQuery.trim()
                            ? renderHighlightedText(turn.content, inThreadSearchQuery)
                            : turn.content}
                        </p>
                      )}
                    </div>
                    {!isStreaming && (
                      <div className="flex items-center gap-1 pr-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                        <button
                          type="button"
                          data-testid="ai-edit-user-turn-btn"
                          onClick={() => {
                            actionsRef.current.setEditingUserTurnId(turn.id);
                            actionsRef.current.setEditingUserTurnText(turn.content);
                          }}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                        >
                          <Edit3 className="h-3 w-3" strokeWidth={1.75} />
                          {isEn ? 'Edit & Resend' : '编辑重发'}
                        </button>
                        <button
                          type="button"
                          data-testid="ai-delete-turn-btn"
                          onClick={() => void actionsRef.current.handleDeleteTurn(turn.id)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-muted-foreground hover:bg-sem-core-soft/50 hover:text-sem-core cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                          {t('common.delete')}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
              </React.Fragment>
            );
          }

          // Assistant Turn
          const injectedMemCount = turn.injectedMemoryIds?.length ?? 0;
          const compactTelemetryText = formatCompactTelemetry(turn.telemetry, locale);
          const assistantMatch = searchMatch;
          const isActiveHit = isActiveSearchMatch;
          const savedAnnFeedback = savedAnnotationFeedback;
          const isReasoningExpanded =
            forcedReasoningOpen ?? Boolean(turn.streaming && !turn.content);

          const citedIdsForTurn = (turn.citedConcepts ?? []).map((c) => c.conceptId);
          const citedSetForTurn = new Set(citedIdsForTurn);
          const currentModuleRecommendedId =
            currentModuleConceptIds.find((cid) => citedSetForTurn.has(cid)) ??
            currentModuleConceptIds[0];

          const recommendedAnnotationConceptIds = Array.from(
            new Set(
              [
                prevUserMsgForTurn?.anchorConceptId,
                aiContextSeedConceptId,
                activeConceptId ?? undefined,
                currentModuleRecommendedId,
                ...citedIdsForTurn,
                ...activeThreadPinnedIds,
                activeThreadAnchorConceptId,
              ].filter((cid): cid is string => Boolean(cid && activeCourse.concepts[cid])),
            ),
          );
          const recommendedSet = new Set(recommendedAnnotationConceptIds);

          const hasTopologyInfo = Boolean(
            inspectorDetail &&
              (inspectorDetail.topologyAncestors.length > 0 ||
                inspectorDetail.topologyDescendants.length > 0 ||
                inspectorDetail.topologySiblings.length > 0 ||
                inspectorDetail.pinnedConceptCount > 0),
          );

          const retrievalMeta: AiRetrievalTurnMeta | undefined =
            turn.retrievalTelemetry ?? turn.retrievalMeta ?? inspectorDetail?.retrievalMeta;
          const kbToolTrace = turn.kbToolTrace;
          const hasKbToolTrace = Boolean(kbToolTrace && kbToolTrace.length > 0);
          const isWebSearchingPhase =
            streamingPhase === 'searching' || streamingPhase === 'web_searching';
          const isKbStreamingPhase =
            streamingPhase === 'kb_searching' || streamingPhase === 'kb_reading';

          return (
            <div
              key={turn.id}
              data-testid="ai-assistant-message"
              data-ai-message-id={turn.id}
              data-ai-located={isLocated ? 'true' : undefined}
              className={cn(
                'rounded-xl border border-border bg-surface-subtle/30 p-3 space-y-2 transition-shadow',
                (isActiveHit || isLocated) && 'ring-2 ring-primary/55 border-primary/50',
                !isActiveHit && !isLocated && assistantMatch && 'border-primary/35',
              )}
            >
              {/* Non-Intrusive Search Match Excerpt Strip */}
              {assistantMatch && inThreadSearchQuery.trim() && (
                <div
                  data-testid="ai-search-match-excerpt"
                  className="rounded-lg border border-border-strong/80 bg-surface px-2.5 py-1.5 text-[11px] space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1 font-medium text-foreground">
                      <Search className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                      <span>{isEn ? 'Match Excerpt' : '命中摘录'}</span>
                      <span className="font-normal text-muted-foreground">
                        {isEn
                          ? `(${assistantMatch.matchedIn.map((f) => formatSearchMatchFieldLabel(f, locale)).join(' / ')})`
                          : `（${assistantMatch.matchedIn.map((f) => formatSearchMatchFieldLabel(f, locale)).join(' / ')}）`}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] tabular-nums">
                      {isEn
                        ? `${assistantMatch.matchCount} ${assistantMatch.matchCount === 1 ? 'hit' : 'hits'}`
                        : `${assistantMatch.matchCount} 处`}
                    </span>
                  </div>
                  <p className="text-[11.5px] leading-snug text-foreground/90 break-words">
                    {renderHighlightedText(assistantMatch.snippet, inThreadSearchQuery)}
                  </p>
                </div>
              )}
              {/* Live Transport Event Banner (during streaming) */}
              {turn.streaming && transportEvent && (
                <div
                  data-testid="ai-transport-event-banner"
                  className="flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-[11px] text-muted-foreground"
                >
                  {transportEvent.kind === 'key_failover' ? (
                    <KeyRound className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
                  ) : transportEvent.kind === 'fallback' ? (
                    <ArrowRightLeft className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
                  ) : transportEvent.kind === 'param_repair' ? (
                    <Wrench className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" strokeWidth={1.75} />
                  )}
                  <span className="min-w-0 flex-1 leading-snug">{transportEvent.message}</span>
                </div>
              )}

              {/* Prominent Rerank Persistent Configuration Alert (HTTP 401/403/404) */}
              {retrievalMeta?.rerank?.persistentError && (
                <div
                  data-testid="ai-rerank-config-alert"
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sem-core/45 bg-sem-core-soft/40 px-2.5 py-1.5 text-[11px] text-sem-core"
                >
                  <span className="inline-flex min-w-0 flex-1 items-center gap-1.5 font-medium">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-sem-core" strokeWidth={1.75} />
                    <span className="break-words">
                      {t('ai.rag.rerankConfigAlert', {
                        status: retrievalMeta.rerank.httpStatus ?? 404,
                      })}
                      {retrievalMeta.rerank.model ? ` (${retrievalMeta.rerank.model})` : ''}
                    </span>
                  </span>
                  <button
                    type="button"
                    data-testid="ai-rerank-alert-open-settings-btn"
                    onClick={() => actionsRef.current.setSettingsOpen(true)}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-sem-core/35 bg-surface px-2 py-0.5 text-[10.5px] font-medium text-sem-core hover:bg-sem-core-soft/45 transition-colors cursor-pointer"
                  >
                    <Settings className="h-2.5 w-2.5" strokeWidth={1.75} />
                    <span>{isEn ? 'Check Settings' : '检查设置'}</span>
                  </button>
                </div>
              )}

              {/* Clickable Cited Course Notes Pills */}
              {turn.citedConcepts && turn.citedConcepts.length > 0 && (
                <div
                  data-testid="ai-citations-bar"
                  className="flex flex-wrap items-center gap-1 border-b border-border/60 pb-2"
                >
                  <span className="text-[10.5px] font-medium text-muted-foreground whitespace-nowrap">
                    {isEn ? 'Sources:' : '参考笔记:'}
                  </span>
                  {turn.citedConcepts.map((c) => (
                    <button
                      key={c.conceptId}
                      type="button"
                      data-testid="ai-citation-pill"
                      data-concept-id={c.conceptId}
                      onClick={() => actionsRef.current.openConceptDrawer(c.conceptId)}
                      title={
                        isEn
                          ? `Preview in Source Context: ${c.titleEn}`
                          : `点击在「原知识溯源」页签预览：${c.titleEn}`
                      }
                      className="inline-flex max-w-[13rem] items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:bg-surface-subtle transition-colors cursor-pointer"
                    >
                      <BookOpen className="h-2.5 w-2.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                      <span className="truncate">
                        {isEn ? c.titleEn || c.titleZh : c.titleZh}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Student-Friendly 1-Line Precision Retrieval Summary Badge */}
              {retrievalMeta &&
                (retrievalMeta.keptCount > 0 ||
                  retrievalMeta.filteredCount > 0 ||
                  retrievalMeta.emptyAbstained) && (
                  <div
                    data-testid="ai-retrieval-summary-badge"
                    className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-border/75 bg-surface/85 px-2.5 py-1 text-[10.5px] text-muted-foreground"
                  >
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <Sparkles className="h-3 w-3 shrink-0 text-primary" strokeWidth={1.75} />
                      <span className="text-foreground/90">
                        {retrievalMeta.keptCount > 0
                          ? t('ai.rag.turnSummary', {
                              kept: retrievalMeta.keptCount,
                              filtered: retrievalMeta.filteredCount,
                            })
                          : isEn
                            ? `Focused on current card (${retrievalMeta.filteredCount} unrelated candidates ignored)`
                            : `已聚焦当前上下文作答（已自动忽略 ${retrievalMeta.filteredCount} 段无关内容）`}
                      </span>
                    </span>
                    {hasKbToolTrace && (
                      <span
                        data-testid="ai-kb-lookup-count-pill"
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/25 bg-primary-soft/45 px-2 py-0.2 font-medium text-primary"
                      >
                        <BookOpen className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                        <span>
                          {isEn
                            ? `Note lookup ${kbToolTrace!.length}x`
                            : `自主翻阅 ${kbToolTrace!.length} 次`}
                        </span>
                      </span>
                    )}
                  </div>
                )}

              {/* Compact Collapsible Context Inspector */}
              {(turn.diagnosticsSummary ||
                inspectorDetail ||
                retrievalMeta ||
                hasKbToolTrace) && (
                <details
                  data-testid="ai-context-inspector"
                  className="rounded-lg border border-border/70 bg-surface/80 px-2.5 py-1 text-[11px]"
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-1.5 font-medium text-muted-foreground hover:text-foreground select-none">
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <Info className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                      <span className="shrink-0">{isEn ? 'Retrieval Details' : '检索详情'}</span>
                      <span className="truncate font-normal text-[10.5px] text-muted-foreground/90">
                        {isEn
                          ? `· Memories ${injectedMemCount} · Notes ${turn.citedConcepts?.length ?? 0}`
                          : `· 记忆 ${injectedMemCount} · 笔记 ${turn.citedConcepts?.length ?? 0}`}
                        {retrievalMeta
                          ? isEn
                            ? ` · Kept ${retrievalMeta.keptCount} / Filtered ${retrievalMeta.filteredCount}`
                            : ` · 精选 ${retrievalMeta.keptCount} / 过滤 ${retrievalMeta.filteredCount}`
                          : ''}
                        {hasKbToolTrace
                          ? isEn
                            ? ` · Lookups ${kbToolTrace!.length}`
                            : ` · 翻查 ${kbToolTrace!.length}`
                          : ''}
                        {inspectorDetail && inspectorDetail.pinnedConceptCount > 0
                          ? isEn
                            ? ` · Pinned ${inspectorDetail.pinnedConceptCount}`
                            : ` · 跨章串联 ${inspectorDetail.pinnedConceptCount}`
                          : ''}
                        {inspectorDetail &&
                        (inspectorDetail.topologyAncestors.length > 0 ||
                          inspectorDetail.topologyDescendants.length > 0 ||
                          inspectorDetail.topologySiblings.length > 0)
                          ? isEn
                            ? ` · Graph ${inspectorDetail.topologyAncestors.length}/${inspectorDetail.topologyDescendants.length}/${inspectorDetail.topologySiblings.length}`
                            : ` · 拓扑 ${inspectorDetail.topologyAncestors.length}/${inspectorDetail.topologyDescendants.length}/${inspectorDetail.topologySiblings.length}`
                          : ''}
                        {inspectorDetail && inspectorDetail.skippedDeliveredCount > 0
                          ? isEn
                            ? ` · Deduped ${inspectorDetail.skippedDeliveredCount}`
                            : ` · 缓存省略 ${inspectorDetail.skippedDeliveredCount}`
                          : ''}
                      </span>
                    </span>
                  </summary>
                  <div className="mt-1.5 space-y-1.5 border-t border-border/60 pt-1.5 text-[10.5px] leading-relaxed text-muted-foreground">
                    {/* Structured V48-8 Precision Retrieval & Rerank Telemetry */}
                    {retrievalMeta && (() => {
                      const qEmb = retrievalMeta.queryEmbedding;
                      const rr = retrievalMeta.rerank;
                      const timings = retrievalMeta.stageTimingsMs;
                      const hits = retrievalMeta.hits ?? [];
                      const keptHits = hits.filter((h) => h.kept);
                      const filteredHits = hits.filter((h) => !h.kept);
                      const citationNumByConcept = new Map<string, number>();
                      for (const sc of turn.sourceCitations ?? []) {
                        if (sc.conceptId && !citationNumByConcept.has(sc.conceptId)) {
                          citationNumByConcept.set(sc.conceptId, sc.num);
                        }
                      }
                      return (
                        <div
                          data-testid="ai-retrieval-telemetry-panel"
                          className="rounded-md border border-border/65 bg-surface-subtle/45 px-2 py-1.5 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5 font-medium text-foreground">
                            <span>
                              {isEn
                                ? '5-Stage Precision Note Filtering'
                                : '五阶段精准笔记筛选遥测'}
                            </span>
                            {timings?.totalMs !== undefined && (
                              <span className="rounded border border-border bg-surface px-1.5 py-0.2 font-mono text-[10px] text-muted-foreground tabular-nums">
                                {isEn
                                  ? `Total ${timings.totalMs}ms`
                                  : `总耗时 ${timings.totalMs}ms`}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                            <span>
                              {isEn ? 'Query Vector: ' : '提问语义向量：'}
                              <strong className="text-foreground">
                                {qEmb?.used
                                  ? isEn
                                    ? `Active${qEmb.cacheHit ? ' (cache hit)' : ''}${qEmb.latencyMs !== undefined ? ` · ${qEmb.latencyMs}ms` : ''}`
                                    : `已启用${qEmb.cacheHit ? '（缓存命中）' : ''}${qEmb.latencyMs !== undefined ? ` · ${qEmb.latencyMs}ms` : ''}`
                                  : qEmb?.attempted
                                    ? isEn
                                      ? `Fallback (${qEmb.fallbackReason || 'lexical'})`
                                      : `已回退词法（${qEmb.fallbackReason || '未达门禁'}）`
                                    : isEn
                                      ? 'Offline lexical'
                                      : '离线词法匹配'}
                              </strong>
                              {qEmb?.courseCoverage !== undefined && (
                                <span className="ml-1 text-muted-foreground">
                                  ({isEn ? 'Course ' : '课程 '}
                                  {Math.round(qEmb.courseCoverage * 100)}%)
                                </span>
                              )}
                            </span>

                            <span>
                              {isEn ? 'Precision Rerank: ' : '二次精排：'}
                              <strong className="text-foreground">
                                {rr?.used
                                  ? `${rr.model || rr.provider || 'Rerank'}${rr.cacheHit ? (isEn ? ' · cached' : ' · 缓存') : ''}${rr.latencyMs !== undefined ? ` · ${rr.latencyMs}ms` : ''}${rr.normalizedFromLogits ? ' · sigmoid' : ''}`
                                  : rr?.degraded
                                    ? isEn
                                      ? `Fallback (${rr.httpStatus ? `HTTP ${rr.httpStatus}` : 'hybrid'})`
                                      : `已自动回退（${rr.httpStatus ? `HTTP ${rr.httpStatus}` : '混合初排'}）`
                                    : isEn
                                      ? 'Hybrid RRF'
                                      : '混合排序（未开重排）'}
                              </strong>
                            </span>

                            <span>
                              {isEn
                                ? `Candidates: ${retrievalMeta.candidateCount ?? hits.length} -> Kept ${retrievalMeta.keptCount} / Ignored ${retrievalMeta.filteredCount}`
                                : `候选 ${retrievalMeta.candidateCount ?? hits.length} 段 → 保留 ${retrievalMeta.keptCount} 段 / 忽略 ${retrievalMeta.filteredCount} 段`}
                            </span>
                          </div>

                          {rr?.persistentError && (
                            <div
                              data-testid="ai-inspector-rerank-error"
                              className="rounded border border-sem-core/40 bg-sem-core-soft/35 px-2 py-1 text-[10px] font-medium text-sem-core"
                            >
                              {t('ai.rag.rerankConfigAlert', {
                                status: rr.httpStatus ?? 404,
                              })}
                              {rr.errorReason ? ` — ${rr.errorReason}` : ''}
                            </div>
                          )}
                          {!rr?.persistentError && rr?.degraded && rr.errorReason && (
                            <div className="rounded border border-sem-warn/40 bg-sem-warn-soft/30 px-2 py-1 text-[10px] text-foreground">
                              {isEn
                                ? `Rerank degraded gracefully: ${rr.errorReason}`
                                : `精准重排临时降级（已平滑回退基础匹配）：${rr.errorReason}`}
                            </div>
                          )}

                          {keptHits.length > 0 && (
                            <div className="space-y-1 pt-0.5">
                              <div className="text-[10px] font-medium text-foreground/85">
                                {isEn
                                  ? `Kept Passages (${keptHits.length}):`
                                  : `保留高相关段落（${keptHits.length} 段）：`}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {keptHits.map((hit, hIdx) => {
                                  const sNum =
                                    hit.citationNum ??
                                    (hit.conceptId
                                      ? citationNumByConcept.get(hit.conceptId)
                                      : undefined);
                                  const scoreText =
                                    hit.scoreKind === 'relevance'
                                      ? hit.score.toFixed(2)
                                      : hit.score.toFixed(3);
                                  return (
                                    <span
                                      key={hit.chunkId ?? `kept-${hIdx}`}
                                      data-testid="ai-retrieval-kept-hit-pill"
                                      className="inline-flex max-w-full items-center gap-1 rounded border border-sem-ok/35 bg-sem-ok-soft/35 px-1.5 py-0.2 text-[10px] text-foreground tabular-nums"
                                    >
                                      {sNum !== undefined && (
                                        <span className="font-mono font-semibold text-primary">
                                          [S{sNum}]
                                        </span>
                                      )}
                                      <span className="max-w-[11rem] truncate">
                                        {hit.title || hit.conceptId || hit.chunkId}
                                      </span>
                                      <span className="font-mono text-sem-ok font-medium">
                                        {scoreText}
                                      </span>
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {filteredHits.length > 0 && (
                            <details
                              data-testid="ai-retrieval-filtered-details"
                              className="rounded border border-border/60 bg-surface/75 px-2 py-1 text-[10px]"
                            >
                              <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground select-none">
                                {isEn
                                  ? `Filtered Noise (${filteredHits.length} passages dropped)`
                                  : `已自动过滤噪声明细（共剔除 ${filteredHits.length} 段）`}
                              </summary>
                              <div className="mt-1 space-y-0.5 border-t border-border/50 pt-1 tabular-nums">
                                {filteredHits.map((hit, fIdx) => (
                                  <div
                                    key={hit.chunkId ?? `filt-${fIdx}`}
                                    className="flex flex-wrap items-center justify-between gap-1.5 text-muted-foreground"
                                  >
                                    <span className="min-w-0 flex-1 truncate">
                                      {hit.title || hit.conceptId || hit.chunkId}
                                    </span>
                                    <span className="shrink-0 font-mono">
                                      {hit.scoreKind === 'relevance'
                                        ? hit.score.toFixed(2)
                                        : hit.score.toFixed(3)}{' '}
                                      ·{' '}
                                      {formatRetrievalFilterReason(
                                        hit.filterReason,
                                        isEn,
                                        retrievalMeta.threshold,
                                        retrievalMeta.topN,
                                      )}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </details>
                          )}
                        </div>
                      );
                    })()}

                    {/* Collapsible Local KB Agent Tool Trace (`kb_search` / `kb_read`) */}
                    {hasKbToolTrace && (
                      <details
                        data-testid="ai-kb-tool-trace"
                        className="rounded-md border border-border/65 bg-surface-subtle/45 px-2 py-1.5 text-[10px]"
                      >
                        <summary className="cursor-pointer font-medium text-foreground hover:text-primary select-none">
                          {isEn
                            ? `Local Note Lookup Trace (${kbToolTrace!.length} step${kbToolTrace!.length > 1 ? 's' : ''} · zero search cost)`
                            : `AI 自主翻查课程笔记轨迹（${kbToolTrace!.length} 步 · 本地免费查阅）`}
                        </summary>
                        <div className="mt-1.5 space-y-1 border-t border-border/55 pt-1.5 tabular-nums">
                          {kbToolTrace!.map((entry, tIdx) => (
                            <div
                              key={entry.toolCallId ?? `kb-${tIdx}`}
                              data-testid="ai-kb-tool-trace-item"
                              className="flex flex-wrap items-center justify-between gap-1.5 rounded border border-border/60 bg-surface px-2 py-1"
                            >
                              <span className="inline-flex min-w-0 flex-1 items-center gap-1.5">
                                <span className="shrink-0 rounded bg-surface-subtle px-1 py-0.2 font-mono text-[9.5px] text-muted-foreground">
                                  R{entry.round}
                                </span>
                                <span className="min-w-0 truncate text-foreground">
                                  {entry.toolName === 'kb_search'
                                    ? isEn
                                      ? `Searched notes: "${entry.query ?? ''}"`
                                      : `翻查笔记：「${entry.query ?? ''}」`
                                    : isEn
                                      ? `Read card: "${entry.conceptTitle || entry.conceptId || ''}"`
                                      : `精读卡片：《${entry.conceptTitle || entry.conceptId || ''}》`}
                                </span>
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[9.5px] text-muted-foreground">
                                {entry.hitCount !== undefined && (
                                  <span>
                                    {isEn ? `${entry.hitCount} hits` : `${entry.hitCount} 段`}
                                  </span>
                                )}
                                {entry.citationNums && entry.citationNums.length > 0 && (
                                  <span className="text-primary">
                                    {entry.citationNums.map((n) => `[S${n}]`).join('')}
                                  </span>
                                )}
                                {entry.latencyMs !== undefined && <span>{entry.latencyMs}ms</span>}
                                {!entry.ok && entry.error && (
                                  <span className="text-sem-warn">{entry.error}</span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}

                    {inspectorDetail ? (
                      <>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>
                            {isEn ? 'Mode: ' : '模式：'}
                            <strong className="text-foreground">{inspectorDetail.promptModeLabel}</strong>
                          </span>
                          <span className="tabular-nums">
                            {isEn
                              ? `Budget: ${inspectorDetail.usedChars}/${inspectorDetail.totalBudget} chars (${inspectorDetail.contextDepth})`
                              : `预算：${inspectorDetail.usedChars}/${inspectorDetail.totalBudget} 字（${inspectorDetail.contextDepth}）`}
                          </span>
                          <span className="tabular-nums">
                            {isEn
                              ? `Channels: Lex ${inspectorDetail.channelAHits} / Search ${inspectorDetail.channelBHits}`
                              : `双通道命中：词典 ${inspectorDetail.channelAHits} / 检索 ${inspectorDetail.channelBHits}`}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>
                            {isEn
                              ? `Memories: ${inspectorDetail.pinnedMemoryCount} pinned + ${inspectorDetail.dynamicMemoryCount} dynamic`
                              : `注入记忆：置顶 ${inspectorDetail.pinnedMemoryCount} + 动态 ${inspectorDetail.dynamicMemoryCount} 条`}
                          </span>
                          <span>
                            {isEn
                              ? `Blocks: ${inspectorDetail.comparisonsCount} comparisons · ${inspectorDetail.examplesCount} examples`
                              : `拉取材料：对比矩阵 ${inspectorDetail.comparisonsCount} · 例题 ${inspectorDetail.examplesCount}`}
                          </span>
                          <span>
                            {isEn
                              ? `Skipped cached concepts: ${inspectorDetail.skippedDeliveredCount}`
                              : `窗口已缓存跳过：${inspectorDetail.skippedDeliveredCount} 个知识点`}
                          </span>
                        </div>

                        <div
                          data-testid="ai-topology-diagnostics"
                          className={cn(
                            'rounded-md border border-border/60 bg-surface-subtle/50 px-2 py-1.5 space-y-1',
                            !hasTopologyInfo && 'opacity-80',
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-medium text-foreground">
                            <span className="inline-flex items-center gap-1">
                              <GitBranch className="h-3 w-3 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                              <span>{isEn ? 'Topology RAG Graph' : '拓扑 RAG 脉络'}</span>
                            </span>
                            <span
                              data-testid="ai-diag-pinned-count"
                              className="rounded border border-border bg-surface px-1.5 py-0.2 font-mono text-[10px] text-muted-foreground tabular-nums"
                            >
                              {isEn
                                ? `Pinned: ${inspectorDetail.pinnedConceptCount}`
                                : `跨章串联：${inspectorDetail.pinnedConceptCount} 项`}
                            </span>
                          </div>

                          <div className="space-y-1 text-[10.5px]">
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="shrink-0 font-medium text-foreground/85">
                                {isEn
                                  ? `Upstream (${inspectorDetail.topologyAncestors.length}):`
                                  : `演进上游 (${inspectorDetail.topologyAncestors.length})：`}
                              </span>
                              {inspectorDetail.topologyAncestors.length > 0 ? (
                                inspectorDetail.topologyAncestors.map((cid) => (
                                  <button
                                    key={`anc-${cid}`}
                                    type="button"
                                    onClick={() => actionsRef.current.openConceptDrawer(cid)}
                                    className="rounded border border-border bg-surface px-1.5 py-0.2 text-[10px] text-foreground/90 hover:border-border-strong cursor-pointer"
                                  >
                                    {actionsRef.current.getConceptDisplayTitle(cid)}
                                  </button>
                                ))
                              ) : (
                                <span className="text-muted-foreground">{isEn ? 'None' : '无'}</span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              <span className="shrink-0 font-medium text-foreground/85">
                                {isEn
                                  ? `Downstream (${inspectorDetail.topologyDescendants.length}):`
                                  : `演进下游 (${inspectorDetail.topologyDescendants.length})：`}
                              </span>
                              {inspectorDetail.topologyDescendants.length > 0 ? (
                                inspectorDetail.topologyDescendants.map((cid) => (
                                  <button
                                    key={`desc-${cid}`}
                                    type="button"
                                    onClick={() => actionsRef.current.openConceptDrawer(cid)}
                                    className="rounded border border-border bg-surface px-1.5 py-0.2 text-[10px] text-foreground/90 hover:border-border-strong cursor-pointer"
                                  >
                                    {actionsRef.current.getConceptDisplayTitle(cid)}
                                  </button>
                                ))
                              ) : (
                                <span className="text-muted-foreground">{isEn ? 'None' : '无'}</span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1">
                              <span className="shrink-0 font-medium text-foreground/85">
                                {isEn
                                  ? `Siblings / Confusable (${inspectorDetail.topologySiblings.length}):`
                                  : `同列/同父易混 (${inspectorDetail.topologySiblings.length})：`}
                              </span>
                              {inspectorDetail.topologySiblings.length > 0 ? (
                                inspectorDetail.topologySiblings.map((cid) => (
                                  <button
                                    key={`sib-${cid}`}
                                    type="button"
                                    onClick={() => actionsRef.current.openConceptDrawer(cid)}
                                    className="rounded border border-sem-warn/35 bg-sem-warn-soft/35 px-1.5 py-0.2 text-[10px] text-foreground hover:border-sem-warn cursor-pointer"
                                  >
                                    {actionsRef.current.getConceptDisplayTitle(cid)}
                                  </button>
                                ))
                              ) : (
                                <span className="text-muted-foreground">{isEn ? 'None' : '无'}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {inspectorDetail.memoryTitles.length > 0 && (
                          <div className="truncate">
                            {isEn ? 'Injected memories: ' : '记忆明细：'}
                            {inspectorDetail.memoryTitles.join(isEn ? ', ' : '、')}
                          </div>
                        )}
                        {inspectorDetail.telemetrySnippets.length > 0 && (
                          <div>
                            {isEn ? 'Study telemetry: ' : '学情遥测：'}
                            {inspectorDetail.telemetrySnippets.join(isEn ? '; ' : '；')}
                          </div>
                        )}
                      </>
                    ) : turn.diagnosticsSummary ? (
                      <div className="break-words">{turn.diagnosticsSummary}</div>
                    ) : null}
                  </div>
                </details>
              )}

              {/* Collapsible Reasoning Block */}
              {turn.reasoning && turn.reasoning.trim().length > 0 && (
                <details
                  open={isReasoningExpanded}
                  onToggle={(e) => {
                    const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
                    actionsRef.current.setForcedReasoningOpenIds((prev) =>
                      prev[turn.id] === nextOpen
                        ? prev
                        : { ...prev, [turn.id]: nextOpen },
                    );
                  }}
                  className="rounded-lg border border-border/80 bg-surface px-2.5 py-1.5 text-xs"
                >
                  <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground select-none">
                    <Brain className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                    <span>{isEn ? 'Reasoning Process' : '深度思考过程'}</span>
                  </summary>
                  <div className="mt-1.5 border-t border-border/60 pt-1.5 whitespace-pre-wrap text-[11.5px] leading-relaxed text-muted-foreground">
                    {assistantMatch &&
                    assistantMatch.matchedIn.includes('reasoning') &&
                    inThreadSearchQuery.trim()
                      ? renderHighlightedText(turn.reasoning, inThreadSearchQuery)
                      : turn.reasoning}
                  </div>
                </details>
              )}

              {/* Gentle Local Course Note Lookup / Reading Progress Pill */}
              {turn.streaming && isKbStreamingPhase && (
                <div
                  data-testid="ai-kb-streaming-pill"
                  data-kb-phase={streamingPhase}
                  className="flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary-soft/35 px-2.5 py-1.5 text-[11px] text-foreground"
                >
                  <Loader2
                    className="h-3.5 w-3.5 shrink-0 animate-spin text-primary"
                    strokeWidth={1.75}
                  />
                  <BookOpen
                    className="h-3.5 w-3.5 shrink-0 text-primary/85"
                    strokeWidth={1.75}
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {streamingPhase === 'kb_searching'
                      ? streamingSearchQuery
                        ? t('ai.rag.phaseKbSearching', { query: streamingSearchQuery })
                        : isEn
                          ? 'Looking up course notes…'
                          : '正在翻查课程笔记…'
                      : streamingSearchQuery
                        ? t('ai.rag.phaseKbReading', { title: streamingSearchQuery })
                        : isEn
                          ? 'Reading concept card…'
                          : '正在精读知识点…'}
                  </span>
                </div>
              )}

              {/* Web Search Status / Editable Re-Search Pill */}
              {(isWebSearchingPhase || turn.searchMeta) && (
                <div
                  data-testid="ai-search-meta-pill"
                  className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/80 bg-surface px-2.5 py-1.5 text-[11px]"
                >
                  {isWebSearchingPhase ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" strokeWidth={1.75} />
                  ) : (
                    <Globe className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                  )}
                  <span className="font-medium text-foreground">
                    {isWebSearchingPhase
                      ? isEn
                        ? 'Searching web'
                        : '正在联网检索'
                      : turn.searchMeta?.degraded
                        ? isEn
                          ? 'Search degraded'
                          : '联网检索已降级'
                        : isEn
                          ? 'Web Search'
                          : '已联网检索'}
                  </span>
                  {(streamingSearchProvider || turn.searchMeta?.provider) && (
                    <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {streamingSearchProvider || turn.searchMeta?.provider}
                    </span>
                  )}
                  {!editingSearchQuery ? (
                    <>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        “{streamingSearchQuery || turn.searchMeta?.query || ''}”
                      </span>
                      {(turn.webCitations?.length ?? 0) > 0 && (
                        <span className="rounded bg-sem-ok-soft/50 px-1.5 py-0.5 font-mono text-[10px] text-sem-ok">
                          {turn.webCitations!.length} {isEn ? 'sources' : '条来源'}
                        </span>
                      )}
                      {!turn.streaming && !isStreaming && (
                        <button
                          type="button"
                          data-testid="ai-search-edit-query-btn"
                          onClick={() => {
                            setSearchQueryDraft(turn.searchMeta?.query || '');
                            setEditingSearchQuery(true);
                          }}
                          className="inline-flex items-center gap-0.5 rounded border border-border bg-surface-subtle px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <Search className="h-2.5 w-2.5" strokeWidth={1.75} />
                          <span>{isEn ? 'Refine' : '改词重搜'}</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <form
                      className="flex min-w-0 flex-1 items-center gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const q = searchQueryDraft.trim();
                        if (!q) return;
                        setEditingSearchQuery(false);
                        void actionsRef.current.handleRerunSearchTurn(idx, q);
                      }}
                    >
                      <input
                        type="text"
                        data-testid="ai-search-edit-query-input"
                        value={searchQueryDraft}
                        onChange={(e) => setSearchQueryDraft(e.target.value)}
                        className="h-6 min-w-0 flex-1 rounded border border-border bg-surface-subtle px-2 text-[11px] text-foreground focus:border-primary focus:outline-none"
                      />
                      <button
                        type="submit"
                        data-testid="ai-search-rerun-submit-btn"
                        className="h-6 rounded bg-primary px-2 text-[10.5px] font-medium text-primary-foreground cursor-pointer"
                      >
                        {isEn ? 'Search' : '重搜'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingSearchQuery(false)}
                        className="h-6 rounded border border-border px-1.5 text-[10.5px] text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <X className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* Streamed Answer Markdown + KaTeX (Dedicated AI Typography Domain) */}
              {turn.content ? (
                <div data-ai-answer-bubble={turn.id} className="relative sk-ai-prose select-text">
                  {/* Persistent Top-Right Save-Annotation Pill on Long AI Replies */}
                  {!turn.streaming &&
                    turn.content.length >= 420 &&
                    orderedCourseConcepts.length > 0 && (
                      <div className="mb-1.5 flex justify-end">
                        <button
                          type="button"
                          data-testid="ai-long-reply-annotate-pill"
                          onClick={() =>
                            isInlineAnnotationOpen
                              ? actionsRef.current.setInlineAnnotationDraft(null)
                              : actionsRef.current.openInlineAnnotationForm(turn)
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary-soft/55 px-2.5 py-0.5 text-[10.5px] font-medium text-primary hover:bg-primary-soft transition-colors cursor-pointer"
                        >
                          <BookmarkPlus className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                          <span>{isEn ? 'Save as note' : '存为批注'}</span>
                        </button>
                      </div>
                    )}

                  <AiMarkdown
                    content={turn.content}
                    className="sk-ai-prose text-[length:var(--sk-ai-font-size,14px)]"
                    sourceCitations={turn.sourceCitations}
                    webCitations={turn.webCitations}
                    webMediaCatalog={turn.webMediaCatalog}
                    streaming={turn.streaming}
                    threadId={activeThreadId}
                    messageId={turn.id}
                    onCitationClick={(cit) => actionsRef.current.jumpToCitationSource(cit)}
                    onAskAiFixDiagram={(code, err) =>
                      actionsRef.current.handleAskAiFixDiagram(code, err)
                    }
                    onAskAiConvertPlantUml={(code) =>
                      actionsRef.current.handleAskAiConvertPlantUml(code)
                    }
                    onAskImageToMermaid={(prompt) =>
                      actionsRef.current.handleAskImageToMermaid(prompt)
                    }
                    onMuteThreadImageGen={() =>
                      void actionsRef.current.handleMuteActiveThreadImageGen()
                    }
                  />

                  {/* T5: Linear-Scanned Mnemonic Callout Card (Plain Text Render + 1-Click Save Single-Source) */}
                  {!turn.streaming &&
                    orderedCourseConcepts.length > 0 &&
                    (() => {
                      const detectedMnemonic = extractMnemonicBlock(turn.content);
                      if (!detectedMnemonic) return null;
                      return (
                        <div
                          data-testid="ai-detected-mnemonic-card"
                          className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sem-warn/35 bg-sem-warn-soft/35 px-3 py-2 text-xs"
                        >
                          <div className="flex min-w-0 flex-1 items-start gap-2">
                            <Lightbulb
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-warn"
                              strokeWidth={1.75}
                            />
                            <div className="min-w-0">
                              <div className="text-[10.5px] font-semibold text-sem-warn">
                                {isEn ? 'Mnemonic Detected' : '速记口诀'}
                              </div>
                              <p className="mt-0.5 text-xs font-medium text-foreground break-words">
                                {detectedMnemonic}
                              </p>
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="xs"
                            variant="soft"
                            data-testid="ai-save-mnemonic-btn"
                            onClick={() =>
                              void actionsRef.current.handleSaveMnemonicFromTurn(
                                turn,
                                detectedMnemonic,
                              )
                            }
                            className="shrink-0"
                          >
                            <Lightbulb className="h-3 w-3" strokeWidth={1.75} />
                            {isEn ? 'Save as Concept Mnemonic' : '一键存为本知识点口诀'}
                          </Button>
                        </div>
                      );
                    })()}
                </div>
              ) : turn.streaming ? (
                <div className="flex items-center gap-2 py-1 text-xs text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse text-muted-foreground" strokeWidth={1.75} />
                  <span>
                    {isWebSearchingPhase
                      ? isEn
                        ? 'Retrieving web sources & rich media...'
                        : '正在联网检索网页与多媒体资料…'
                      : streamingPhase === 'kb_searching'
                        ? streamingSearchQuery
                          ? t('ai.rag.phaseKbSearching', { query: streamingSearchQuery })
                          : isEn
                            ? 'Looking up course notes…'
                            : '正在翻查课程笔记…'
                        : streamingPhase === 'kb_reading'
                          ? streamingSearchQuery
                            ? t('ai.rag.phaseKbReading', { title: streamingSearchQuery })
                            : isEn
                              ? 'Reading concept card…'
                              : '正在精读知识点…'
                          : isEn
                            ? 'Searching course notes and drafting answer...'
                            : 'AI 助教正在检索课程笔记并组织回答…'}
                  </span>
                </div>
              ) : null}

              {/* Actionable Semantic Error Card */}
              {(turn.errorInfo || turn.error) && (
                <div
                  data-testid="ai-error-card"
                  className="rounded-r-lg border border-border border-l-[3px] border-l-sem-core bg-surface-subtle/60 p-3 text-xs space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-sem-core"
                      strokeWidth={1.75}
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-semibold text-foreground">
                        {turn.errorInfo?.title ?? (isEn ? 'AI Request Failed' : 'AI 请求失败')}
                      </div>
                      <p className="text-[11.5px] leading-relaxed text-muted-foreground break-words">
                        {turn.errorInfo?.detail ?? turn.error}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      data-testid="ai-error-retry-btn"
                      onClick={() => void actionsRef.current.handleRegenerateAssistantTurn(idx)}
                      className="h-6 bg-surface text-[11px]"
                    >
                      <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                      {isEn ? 'Retry' : '重试'}
                    </Button>
                    {(turn.errorInfo?.suggestOpenSettings || !turn.errorInfo) && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        data-testid="ai-error-open-settings-btn"
                        onClick={() => actionsRef.current.setSettingsOpen(true)}
                        className="h-6 bg-surface text-[11px]"
                      >
                        <Settings className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Open API Settings' : '前往 API 配置'}
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Completed Reply Footer: Telemetry Pill + Per-Turn Actions */}
              {!turn.streaming && (turn.content || turn.error || turn.errorInfo) && (
                <div className="space-y-1.5 border-t border-border/60 pt-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    {/* Left: Telemetry Pill + Plain-Language Cache Diagnosis Badge */}
                    <div className="flex min-w-0 flex-wrap items-center gap-1">
                      {(compactTelemetryText || turn.modelName) && (
                        <button
                          type="button"
                          data-testid="ai-turn-telemetry"
                          onClick={() =>
                            actionsRef.current.setOpenTelemetryId((prev) => (prev === turn.id ? null : turn.id))
                          }
                          title={
                            isEn
                              ? 'Inspect full latency and token telemetry for this turn'
                              : '点击查看本轮完整耗时与 Token 遥测'
                          }
                          className={cn(
                            'inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] tabular-nums transition-colors cursor-pointer',
                            isTelemetryOpen
                              ? 'border-border-strong bg-surface text-foreground'
                              : 'border-border/75 bg-surface/75 text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <Activity className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                          <span className="truncate">
                            {compactTelemetryText ?? turn.modelName}
                          </span>
                        </button>
                      )}
                      {(() => {
                        const cacheBadge = formatPlainLanguageCacheStatus(
                          turn.cacheDiagnosis,
                          turn.telemetry,
                          t,
                        );
                        if (!cacheBadge) return null;
                        const turnCache = computeTurnCacheHitRate(turn.telemetry);
                        const hash = turn.cacheDiagnosis?.prefixHash ?? '—';
                        const detailTooltip = [
                          t('ai.cache.tooltipTitle'),
                          turnCache.totalInputTokens > 0
                            ? t('ai.cache.tooltipHitDetail', {
                                cached: formatCompactTokens(turnCache.cachedTokens),
                                prompt: formatCompactTokens(turnCache.totalInputTokens),
                                hash,
                              })
                            : `Prefix #${hash}`,
                          t('ai.cache.tooltipProviderNote'),
                        ].join('\n');
                        return (
                          <button
                            type="button"
                            data-testid="ai-cache-status-badge"
                            data-cache-reason={turn.cacheDiagnosis?.reason ?? 'hit'}
                            onClick={() =>
                              actionsRef.current.setOpenTelemetryId((prev) =>
                                prev === turn.id ? null : turn.id,
                              )
                            }
                            title={detailTooltip}
                            className={cn(
                              'inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer',
                              cacheBadge.tone === 'ok'
                                ? 'border-sem-ok/35 bg-sem-ok-soft/45 text-sem-ok'
                                : cacheBadge.tone === 'warn'
                                  ? 'border-sem-warn/35 bg-sem-warn-soft/40 text-sem-warn'
                                  : 'border-border/75 bg-surface-subtle/60 text-muted-foreground hover:text-foreground',
                            )}
                          >
                            <span className="truncate">{cacheBadge.label}</span>
                          </button>
                        );
                      })()}
                    </div>

                    {/* Right: Quiet Linear Action Buttons */}
                    <div className="flex flex-wrap items-center justify-end gap-0.5">
                      <button
                        type="button"
                        data-testid="ai-regenerate-btn"
                        disabled={isStreaming}
                        onClick={() => void actionsRef.current.handleRegenerateAssistantTurn(idx)}
                        title={isEn ? 'Regenerate this reply' : '重新生成本轮回复'}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-surface hover:text-foreground disabled:opacity-40 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Regenerate' : '重新生成'}
                      </button>

                      <button
                        type="button"
                        data-testid="ai-switch-model-retry-btn"
                        disabled={isStreaming}
                        onClick={() =>
                          actionsRef.current.setSwitchModelTurnId((prev) => (prev === turn.id ? null : turn.id))
                        }
                        title={
                          isEn
                            ? 'Regenerate this reply with another model'
                            : '切换其他模型重新生成本轮回复'
                        }
                        className={cn(
                          'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors disabled:opacity-40 cursor-pointer',
                          isSwitchModelOpen
                            ? 'bg-surface text-foreground font-medium'
                            : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                        )}
                      >
                        <ArrowRightLeft className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Model' : '换模型'}
                      </button>

                      {turn.content && (
                        <button
                          type="button"
                          onClick={() => void actionsRef.current.handleCopyMessage(turn.id, turn.content)}
                          className={cn(
                            'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer',
                            isCopied
                              ? 'text-sem-ok font-medium'
                              : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                          )}
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3 w-3" strokeWidth={1.75} />
                              {t('common.copied')}
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" strokeWidth={1.75} />
                              {t('common.copy')}
                            </>
                          )}
                        </button>
                      )}

                      {turn.content && orderedCourseConcepts.length > 0 && (
                        <button
                          type="button"
                          data-testid="ai-annotate-concept-btn"
                          onClick={() =>
                            isInlineAnnotationOpen
                              ? actionsRef.current.setInlineAnnotationDraft(null)
                              : actionsRef.current.openInlineAnnotationForm(turn)
                          }
                          title={
                            isEn
                              ? 'Save this AI answer as a structured Q&A annotation on a concept card'
                              : '将本条 AI 解答以 PDF 式结构化问答批注写回知识点卡片（也支持直接划选上方回复片段）'
                          }
                          className={cn(
                            'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
                            isInlineAnnotationOpen
                              ? 'border-primary bg-primary-soft text-primary'
                              : isAnnotatedJustNow
                                ? 'border-sem-ok/40 bg-sem-ok-soft/60 text-sem-ok'
                                : 'border-primary/35 bg-primary-soft/45 text-primary hover:bg-primary-soft/80',
                          )}
                        >
                          {isAnnotatedJustNow ? (
                            <>
                              <Check className="h-3 w-3" strokeWidth={1.75} />
                              {isEn ? 'Saved to notes' : '已存为批注'}
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                              <span>{isEn ? 'Save as Note' : '存为批注'}</span>
                            </>
                          )}
                        </button>
                      )}

                      {turn.content && (
                        <button
                          type="button"
                          data-testid="ai-save-as-flashcard-btn"
                          onClick={() =>
                            void actionsRef.current.handleSaveTurnAsFlashcard(turn, idx)
                          }
                          title={
                            isEn
                              ? 'Convert this AI reply / variant quiz into a personal flashcard'
                              : '一键将本条 AI 解答或变式自测题转存为个人记忆卡'
                          }
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-surface hover:text-foreground transition-colors cursor-pointer"
                        >
                          <Layers className="h-3 w-3" strokeWidth={1.75} />
                          {isEn ? 'To Flashcard' : '转存闪卡'}
                        </button>
                      )}

                      {turn.content && (
                        <button
                          type="button"
                          data-testid="ai-save-as-memory-btn"
                          onClick={() =>
                            isInlineMemoryOpen
                              ? actionsRef.current.setInlineMemoryDraft(null)
                              : actionsRef.current.openInlineSaveMemory(turn, idx)
                          }
                          className={cn(
                            'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer',
                            isInlineMemoryOpen
                              ? 'bg-surface text-foreground font-medium'
                              : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                          )}
                        >
                          <Bookmark className="h-3 w-3" strokeWidth={1.75} />
                          {isEn ? 'Save Memory' : '存为记忆'}
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid="ai-delete-turn-btn"
                        disabled={isStreaming}
                        onClick={() => void actionsRef.current.handleDeleteTurn(turn.id)}
                        title={isEn ? 'Delete this reply' : '删除此条回复'}
                        aria-label={isEn ? 'Delete this reply' : '删除此条回复'}
                        className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-sem-core-soft/50 hover:text-sem-core disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>

                  {/* Non-disruptive Inline Feedback Badge After Saving Annotation (B12 + EGM E10) */}
                  {savedAnnFeedback && (
                    <div
                      data-testid="ai-annotation-saved-badge"
                      className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]"
                    >
                      <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-sem-ok/35 bg-sem-ok-soft/35 px-2.5 py-0.5 font-medium text-foreground">
                        <BookmarkCheck
                          className="h-3 w-3 shrink-0 text-sem-ok"
                          strokeWidth={1.75}
                        />
                        <span className="truncate">
                          {savedAnnFeedback.scope === 'excerpt'
                            ? t('ai.reanchor.savedBadge')
                            : t('ai.reanchor.savedConceptBadge')}
                        </span>
                      </span>
                      {savedAnnFeedback.scope === 'excerpt' && (
                        <button
                          type="button"
                          data-testid="ai-annotation-locate-excerpt-btn"
                          onClick={() =>
                            actionsRef.current.handleLocateSavedAnnotationExcerpt(savedAnnFeedback)
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-border-strong bg-surface px-2 py-0.5 text-[10.5px] font-medium text-foreground hover:border-primary/50 hover:bg-surface-subtle transition-colors cursor-pointer"
                        >
                          <span>{t('ai.reanchor.locateExcerpt')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="ai-annotation-saved-link"
                        onClick={() =>
                          actionsRef.current.handleOpenSavedAnnotationInDrawer(savedAnnFeedback)
                        }
                        className="inline-flex items-center gap-0.5 rounded-full border border-border bg-surface px-2 py-0.5 text-[10.5px] font-medium text-muted-foreground hover:border-border-strong hover:text-foreground transition-colors cursor-pointer"
                      >
                        <span>{t('ai.reanchor.openAnnotations')}</span>
                        <ArrowUpRight className="h-2.5 w-2.5 shrink-0" strokeWidth={1.75} />
                      </button>
                    </div>
                  )}

                  {/* Pinned Telemetry Detail Popover */}
                  {isTelemetryOpen && (
                    <div
                      data-testid="ai-turn-telemetry-popover"
                      className="rounded-lg border border-border bg-surface p-2.5 text-[11px] space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-1">
                        <span className="font-semibold text-foreground">
                          {isEn ? 'Turn Generation Telemetry' : '本轮生成遥测'}
                        </span>
                        <button
                          type="button"
                          onClick={() => actionsRef.current.setOpenTelemetryId(null)}
                          aria-label={isEn ? 'Close telemetry details' : '关闭遥测详情'}
                          className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px] text-muted-foreground tabular-nums">
                        <span className="col-span-2 truncate">
                          {isEn ? 'Model: ' : '模型：'}
                          <code className="font-mono text-foreground">
                            {turn.modelName || activeProfile.model}
                          </code>
                          {turn.providerLabel ? ` (${turn.providerLabel})` : ''}
                        </span>
                        {turn.telemetry?.ttftMs != null && (
                          <span>
                            {isEn
                              ? `TTFT: ${formatSec(turn.telemetry.ttftMs)}`
                              : `首字延迟：${formatSec(turn.telemetry.ttftMs)}`}
                          </span>
                        )}
                        {turn.telemetry?.totalMs != null && (
                          <span>
                            {isEn
                              ? `Total: ${formatSec(turn.telemetry.totalMs)}`
                              : `总耗时：${formatSec(turn.telemetry.totalMs)}`}
                          </span>
                        )}
                        {turn.telemetry?.thinkingMs != null && turn.telemetry.thinkingMs > 0 && (
                          <span>
                            {isEn
                              ? `Thinking: ${formatSec(turn.telemetry.thinkingMs)}`
                              : `思考耗时：${formatSec(turn.telemetry.thinkingMs)}`}
                          </span>
                        )}
                        {turn.telemetry?.tokensPerSec != null && (
                          <span>
                            {isEn
                              ? `Speed: ${turn.telemetry.tokensPerSec} tok/s`
                              : `吞吐：${turn.telemetry.tokensPerSec} tok/s`}
                          </span>
                        )}
                        {turn.telemetry?.streamingTps != null && (
                          <span>
                            {isEn
                              ? `Steady stream: ${turn.telemetry.streamingTps} tok/s`
                              : `稳态流式：${turn.telemetry.streamingTps} tok/s`}
                          </span>
                        )}
                        {turn.telemetry?.e2eTps != null && (
                          <span>
                            {isEn
                              ? `End-to-end: ${turn.telemetry.e2eTps} tok/s`
                              : `端到端：${turn.telemetry.e2eTps} tok/s`}
                          </span>
                        )}
                        {(() => {
                          const turnCache = computeTurnCacheHitRate(turn.telemetry);
                          return turnCache.hitPct !== null ? (
                            <span className="col-span-2 text-sem-ok">
                              {isEn
                                ? `Turn cache hit: ${formatContextUsedPercent(turnCache.hitPct)} (${formatCompactTokens(turnCache.cachedTokens)} / ${formatCompactTokens(turnCache.totalInputTokens)})`
                                : `本轮缓存命中：${formatContextUsedPercent(turnCache.hitPct)}（${formatCompactTokens(turnCache.cachedTokens)} / ${formatCompactTokens(turnCache.totalInputTokens)}）`}
                            </span>
                          ) : null;
                        })()}
                        {(turn.telemetry?.promptTokens !== undefined ||
                          turn.telemetry?.completionTokens !== undefined) ? (
                          <span className="col-span-2">
                            {isEn
                              ? `Token usage (${turn.telemetry?.usageSource === 'estimated' ? 'est.' : 'actual'}): in ${turn.telemetry?.promptTokens ?? '-'} / out ${turn.telemetry?.completionTokens ?? '-'}`
                              : `Token 用量（${turn.telemetry?.usageSource === 'estimated' ? '估算' : '实报'}）：输入 ${turn.telemetry?.promptTokens ?? '-'} / 输出 ${turn.telemetry?.completionTokens ?? '-'}`}
                          </span>
                        ) : turn.telemetry?.estimatedOutputTokens !== undefined ? (
                          <span className="col-span-2">
                            {isEn
                              ? `Est. output: ${turn.telemetry.estimatedOutputTokens} tokens (${turn.telemetry.outputChars ?? 0} chars)`
                              : `估算输出：${turn.telemetry.estimatedOutputTokens} tokens（${turn.telemetry.outputChars ?? 0} 字符）`}
                          </span>
                        ) : null}
                        {turn.telemetry?.usedKeyLabel && (
                          <span>
                            {isEn
                              ? `Key used: ${turn.telemetry.usedKeyLabel}`
                              : `使用密钥：${turn.telemetry.usedKeyLabel}`}
                          </span>
                        )}
                        {turn.telemetry?.usedFallback && (
                          <span className="text-sem-warn">
                            {isEn ? 'Fallback route triggered' : '已触发故障降级渠道'}
                          </span>
                        )}
                      </div>
                      {/* Plain-Language Prefix Cache Attribution & Provider Note (B7) */}
                      {(() => {
                        const cacheBadge = formatPlainLanguageCacheStatus(
                          turn.cacheDiagnosis,
                          turn.telemetry,
                          t,
                        );
                        if (!cacheBadge && !turn.cacheDiagnosis) return null;
                        const turnCache = computeTurnCacheHitRate(turn.telemetry);
                        const hash = turn.cacheDiagnosis?.prefixHash ?? '—';
                        return (
                          <div className="mt-1.5 rounded-md border border-border/70 bg-surface-subtle/45 p-2 space-y-1 text-[10px]">
                            <div className="flex items-center justify-between gap-2 font-medium text-foreground">
                              <span>{t('ai.cache.tooltipTitle')}</span>
                              <span className="font-mono text-muted-foreground">#{hash}</span>
                            </div>
                            {cacheBadge && (
                              <div className="text-foreground/90">{cacheBadge.label}</div>
                            )}
                            {turnCache.totalInputTokens > 0 && (
                              <div className="font-mono text-muted-foreground">
                                {t('ai.cache.tooltipHitDetail', {
                                  cached: formatCompactTokens(turnCache.cachedTokens),
                                  prompt: formatCompactTokens(turnCache.totalInputTokens),
                                  hash,
                                })}
                              </div>
                            )}
                            <p className="leading-snug text-muted-foreground">
                              {t('ai.cache.tooltipProviderNote')}
                            </p>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* Switch-Model Regenerate Inline Picker */}
                  {isSwitchModelOpen && (
                    <div
                      data-testid="ai-switch-model-popover"
                      className="rounded-lg border border-border-strong bg-surface p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-foreground">
                          {isEn ? 'Choose a model to regenerate' : '选择模型重新生成本轮回复'}
                        </span>
                        <button
                          type="button"
                          onClick={() => actionsRef.current.setSwitchModelTurnId(null)}
                          aria-label={isEn ? 'Close model picker' : '关闭换模型列表'}
                          className="rounded p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </div>
                      <div className="max-h-40 overflow-y-auto sk-scroll-pane space-y-1">
                        {config.profiles.map((p) => {
                          const modelIds = Array.from(
                            new Set([p.model, ...(p.models ?? []).map((m) => m.id)].filter(Boolean)),
                          );
                          return (
                            <div key={p.id} className="space-y-0.5">
                              <div className="px-1 text-[10px] font-medium text-muted-foreground">
                                {p.name} · {PROVIDER_LABEL[p.provider]}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {modelIds.map((mid) => (
                                  <button
                                    key={`${p.id}:${mid}`}
                                    type="button"
                                    onClick={() => {
                                      actionsRef.current.setSwitchModelTurnId(null);
                                      void actionsRef.current.handleRegenerateAssistantTurn(idx, {
                                        ...p,
                                        model: mid,
                                      });
                                    }}
                                    className="rounded border border-border bg-surface-subtle/50 px-2 py-0.5 font-mono text-[10.5px] text-foreground hover:border-border-strong hover:bg-surface-subtle cursor-pointer"
                                  >
                                    {mid}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Compact Inline AI Re-Anchor Annotation Form (B12 + EGM E10) */}
              {isInlineAnnotationOpen && inlineAnnotationDraft && (
                <form
                  ref={actionsRef.current.annotationFormRef}
                  data-testid="ai-annotation-form"
                  onSubmit={(e) => void actionsRef.current.handleSubmitInlineAnnotation(e)}
                  className="mt-1.5 rounded-lg border border-border-strong bg-surface p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground">
                      <BookmarkPlus className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                      <span>{t('ai.reanchor.formTitle')}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => actionsRef.current.setInlineAnnotationDraft(null)}
                      aria-label={isEn ? 'Cancel annotation' : '取消批注'}
                      className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                    >
                      <X className="h-3 w-3" strokeWidth={1.75} />
                    </button>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground">
                      {isEn ? 'Target Concept' : '挂载目标知识点'}
                    </label>
                    <select
                      aria-label={isEn ? 'Select target concept' : '选择目标知识点'}
                      data-testid="ai-annotation-concept-select"
                      value={inlineAnnotationDraft.targetConceptId}
                      onChange={(e) => {
                        const nextCid = e.target.value;
                        actionsRef.current.setInlineAnnotationDraft((prev) => {
                          if (!prev) return prev;
                          const matchesOrigin =
                            Boolean(prev.originConceptId) &&
                            nextCid === prev.originConceptId &&
                            prev.availableAnchors.length > 0;
                          // Preserve availableAnchors lossless so switching back to originConceptId restores excerpt mode!
                          return {
                            ...prev,
                            targetConceptId: nextCid,
                            attachMode: matchesOrigin ? 'excerpt' : 'concept',
                          };
                        });
                      }}
                      className="h-7 w-full min-w-0 max-w-full rounded border border-border bg-surface-subtle/50 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                    >
                      {recommendedAnnotationConceptIds.length > 0 && (
                        <optgroup label={isEn ? 'Recommended Concepts' : '推荐关联知识点'}>
                          {recommendedAnnotationConceptIds.map((cid) => {
                            const rec = activeCourse.concepts[cid];
                            if (!rec) return null;
                            const modOrd = moduleOrderMap.get(rec.concept.moduleId);
                            return (
                              <option key={`rec-${cid}`} value={cid}>
                                {modOrd !== undefined ? `[M${modOrd}] ` : ''}
                                {isEn
                                  ? `${rec.concept.titleEn} (${rec.concept.titleZh})`
                                  : `${rec.concept.titleZh} (${rec.concept.titleEn})`}
                              </option>
                            );
                          })}
                        </optgroup>
                      )}
                      <optgroup label={isEn ? 'All Course Concepts' : '课程全部知识点'}>
                        {orderedCourseConcepts
                          .filter((item) => !recommendedSet.has(item.id))
                          .map((item) => (
                            <option key={`all-${item.id}`} value={item.id}>
                              {isEn
                                ? `[M${item.moduleOrder}] ${item.titleEn} (${item.titleZh})`
                                : `[M${item.moduleOrder}] ${item.titleZh} (${item.titleEn})`}
                            </option>
                          ))}
                      </optgroup>
                    </select>
                    {inlineAnnotationDraft.availableAnchors.length > 0 &&
                      inlineAnnotationDraft.originConceptId &&
                      inlineAnnotationDraft.targetConceptId !==
                        inlineAnnotationDraft.originConceptId && (
                        <p
                          data-testid="ai-reanchor-target-changed-hint"
                          className="text-[10.5px] leading-snug text-sem-warn"
                        >
                          {t('ai.reanchor.targetChangedHint')}
                        </p>
                      )}
                  </div>

                  {/* Explicit 2-state Attachment Toggle when original excerpt anchors belong to target concept */}
                  {inlineAnnotationDraft.availableAnchors.length > 0 &&
                    inlineAnnotationDraft.targetConceptId ===
                      inlineAnnotationDraft.originConceptId && (
                      <div
                        data-testid="ai-reanchor-mode-toggle"
                        className="grid grid-cols-2 gap-1 rounded-md border border-border bg-surface-subtle/45 p-0.5"
                      >
                        <button
                          type="button"
                          data-testid="ai-reanchor-mode-excerpt"
                          onClick={() =>
                            actionsRef.current.setInlineAnnotationDraft((prev) =>
                              prev ? { ...prev, attachMode: 'excerpt' } : prev,
                            )
                          }
                          className={cn(
                            'rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                            inlineAnnotationDraft.attachMode === 'excerpt'
                              ? 'bg-surface text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {t('ai.reanchor.modeExcerpt')}
                        </button>
                        <button
                          type="button"
                          data-testid="ai-reanchor-mode-concept"
                          onClick={() =>
                            actionsRef.current.setInlineAnnotationDraft((prev) =>
                              prev ? { ...prev, attachMode: 'concept' } : prev,
                            )
                          }
                          className={cn(
                            'rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                            inlineAnnotationDraft.attachMode === 'concept'
                              ? 'bg-surface text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {t('ai.reanchor.modeConcept')}
                        </button>
                      </div>
                    )}

                  {/* Read-Only Anchor Provenance Preview & Unified 5-Color Wavy Underline Picker */}
                  {inlineAnnotationDraft.attachMode === 'excerpt' &&
                    (inlineAnnotationDraft.availableAnchors.length > 0 ||
                      inlineAnnotationDraft.quote.trim().length > 0) && (() => {
                      const langs = new Set(
                        inlineAnnotationDraft.availableAnchors.map((a) => a.lang),
                      );
                      const langBadge =
                        langs.has('en') && langs.has('zh')
                          ? 'EN+中'
                          : (inlineAnnotationDraft.anchorLang ??
                                inlineAnnotationDraft.availableAnchors[0]?.lang) === 'zh'
                            ? '中'
                            : 'EN';
                      const provenanceLabel =
                        inlineAnnotationDraft.anchorProvenance === 'earlier_in_thread'
                          ? t('ai.reanchor.sourceEarlierTurn')
                          : inlineAnnotationDraft.anchorProvenance === 'seed'
                            ? t('ai.reanchor.sourceSeed')
                            : t('ai.reanchor.sourceSameTurn');
                      const primaryLang =
                        inlineAnnotationDraft.anchorLang ??
                        inlineAnnotationDraft.availableAnchors[0]?.lang;
                      const currentLangMode = actionsRef.current.languageMode;
                      const isAnchorLangHidden = Boolean(
                        primaryLang &&
                          ((currentLangMode === 'zh' && primaryLang === 'en') ||
                            (currentLangMode === 'en' && primaryLang === 'zh')),
                      );
                      const activeUnderlineColor: StudyColor =
                        normalizeStudyColor(inlineAnnotationDraft.underlineColor) ?? 'purple';
                      return (
                        <div
                          data-testid="ai-reanchor-preview-card"
                          className="rounded-md border border-border bg-surface-subtle/40 p-2 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                            <span className="rounded border border-primary/30 bg-primary-soft/45 px-1.5 py-0.2 font-medium text-foreground">
                              {provenanceLabel}
                            </span>
                            <span className="rounded border border-border bg-surface px-1.5 py-0.2 font-mono font-medium text-muted-foreground">
                              {langBadge}
                            </span>
                          </div>
                          <p
                            data-testid="ai-annotation-quote-preview"
                            className="line-clamp-2 border-l-2 border-primary/50 pl-2 text-[11px] leading-snug text-foreground/90 break-words"
                          >
                            {inlineAnnotationDraft.quote ||
                              inlineAnnotationDraft.availableAnchors[0]?.quote}
                          </p>
                          {inlineAnnotationDraft.anchorProvenance === 'earlier_in_thread' && (
                            <p className="text-[10px] text-muted-foreground">
                              {t('ai.reanchor.earlierTurnHint')}
                            </p>
                          )}

                          {/* Unified 5-Color Wavy Underline Picker (red -> yellow -> green -> blue -> purple) */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-[10px] font-medium text-muted-foreground">
                                {t('ai.reanchor.underlineColorLabel')}
                              </span>
                              <button
                                type="button"
                                data-testid="ai-reanchor-color-legend-btn"
                                onClick={() => openColorLegendEditor('underline')}
                                title={t('selection.colorLegendBtn')}
                                aria-label={t('selection.colorLegendBtn')}
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-surface hover:text-primary transition-colors cursor-pointer"
                              >
                                <Palette className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                                <span>{t('selection.colorLegendBtn')}</span>
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {STUDY_COLORS.map((color) => {
                                const active = activeUnderlineColor === color;
                                const styleMeta = AI_UNDERLINE_COLOR_STYLES[color];
                                const tooltip = formatStudyColorTooltip(
                                  'underline',
                                  color,
                                  colorLegends,
                                  locale,
                                );
                                const customNote = getColorLegendNote('underline', color);
                                const pillLabel = customNote
                                  ? `${getStudyColorShortLabel(color, locale)} · ${customNote}`
                                  : getStudyColorImmutablePrefix('underline', color, locale);
                                return (
                                  <button
                                    key={color}
                                    type="button"
                                    data-testid={`ai-reanchor-color-${color}`}
                                    aria-pressed={active}
                                    title={tooltip}
                                    aria-label={tooltip}
                                    onClick={() =>
                                      actionsRef.current.setInlineAnnotationDraft((prev) =>
                                        prev ? { ...prev, underlineColor: color } : prev,
                                      )
                                    }
                                    className={cn(
                                      'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] transition-colors cursor-pointer',
                                      active
                                        ? 'border-border-strong bg-surface font-semibold text-foreground ring-1 ring-primary/40'
                                        : 'border-border bg-surface/60 text-muted-foreground hover:text-foreground',
                                    )}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className={cn(
                                        'h-2.5 w-2.5 rounded-full shrink-0',
                                        styleMeta.swatchClass,
                                      )}
                                    />
                                    <span
                                      className={cn(
                                        'underline decoration-wavy underline-offset-2',
                                        styleMeta.waveDecorationClass,
                                      )}
                                    >
                                      {pillLabel}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {isAnchorLangHidden && (
                            <p
                              data-testid="ai-reanchor-hidden-lang-hint"
                              className="text-[10px] leading-snug text-sem-warn"
                            >
                              {t('ai.reanchor.hiddenLangHint')}
                            </p>
                          )}
                        </div>
                      );
                    })()}

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground">
                      {isEn ? 'Original Question Q (optional)' : '原提问 Q（可选）'}
                    </label>
                    <input
                      type="text"
                      data-testid="ai-annotation-question-input"
                      value={inlineAnnotationDraft.question}
                      onChange={(e) =>
                        actionsRef.current.setInlineAnnotationDraft((prev) =>
                          prev ? { ...prev, question: e.target.value } : prev,
                        )
                      }
                      placeholder={
                        isEn ? 'Question asked to the AI tutor' : '本次向 AI 助教提出的问题'
                      }
                      className="h-7 w-full rounded border border-border bg-surface-subtle/40 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] font-medium text-muted-foreground">
                      {isEn
                        ? 'AI Answer Excerpt A (supports Markdown & $LaTeX$)'
                        : 'AI 解答摘录 A（保留 Markdown 与 $LaTeX$）'}
                    </label>
                    <textarea
                      rows={3}
                      required
                      data-testid="ai-annotation-answer-input"
                      value={inlineAnnotationDraft.answerExcerpt}
                      onChange={(e) =>
                        actionsRef.current.setInlineAnnotationDraft((prev) =>
                          prev ? { ...prev, answerExcerpt: e.target.value } : prev,
                        )
                      }
                      placeholder={
                        isEn
                          ? 'Keep the most important derivation, distinction, or takeaway...'
                          : '可精简保留最关键的推导、对比或结论…'
                      }
                      className="w-full resize-y rounded border border-border bg-surface-subtle/40 px-2 py-1 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => actionsRef.current.setInlineAnnotationDraft(null)}
                      className="h-6 px-2 text-[11px]"
                    >
                      {t('common.cancel')}
                    </Button>
                    <Button
                      type="submit"
                      size="xs"
                      variant="outline"
                      data-testid="ai-annotation-submit-btn"
                      disabled={savingAnnotation || !inlineAnnotationDraft.answerExcerpt.trim()}
                      className="h-6 border-border-strong px-2.5 text-[11px]"
                    >
                      <Check className="h-3 w-3" strokeWidth={1.75} />
                      {inlineAnnotationDraft.attachMode === 'excerpt'
                        ? t('ai.reanchor.modeExcerpt')
                        : isEn
                          ? 'Save to Concept Card'
                          : '确认写入知识卡'}
                    </Button>
                  </div>
                </form>
              )}

              {/* Compact Inline Save-to-Memory Mini-Form */}
              {isInlineMemoryOpen && inlineMemoryDraft && (
                <form
                  data-testid="ai-inline-save-memory-form"
                  onSubmit={(e) => void actionsRef.current.handleSubmitInlineMemory(e)}
                  className="mt-1.5 rounded-lg border border-border-strong bg-surface p-2.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-semibold text-foreground">
                      {isEn ? 'Save as Personal Learning Memory' : '保存为个人学习记忆'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label={isEn ? 'Memory type' : '记忆类型'}
                        value={inlineMemoryDraft.kind}
                        onChange={(e) => {
                          const nextKind = e.target.value as AiMemoryKind;
                          actionsRef.current.setInlineMemoryDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  kind: nextKind,
                                  isGlobal:
                                    nextKind === 'preference' ? prev.isGlobal : false,
                                }
                              : prev,
                          );
                        }}
                        className="h-6 rounded border border-border bg-surface-subtle px-1.5 text-[11px] text-foreground focus:border-primary focus:outline-none"
                      >
                        {(
                          ['preference', 'misconception', 'mnemonic', 'exam_focus'] as AiMemoryKind[]
                        ).map((k) => (
                          <option key={k} value={k}>
                            {actionsRef.current.getMemoryKindLabel(k)}
                          </option>
                        ))}
                      </select>
                      {inlineMemoryDraft.kind === 'preference' && (
                        <label className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground cursor-pointer">
                          <input
                            type="checkbox"
                            checked={inlineMemoryDraft.isGlobal}
                            onChange={(e) =>
                              actionsRef.current.setInlineMemoryDraft((prev) =>
                                prev ? { ...prev, isGlobal: e.target.checked } : prev,
                              )
                            }
                            className="h-3 w-3 accent-primary cursor-pointer"
                          />
                          {isEn ? 'Global' : '跨课全局'}
                        </label>
                      )}
                    </div>
                  </div>

                  <input
                    type="text"
                    required
                    maxLength={48}
                    value={inlineMemoryDraft.title}
                    onChange={(e) =>
                      actionsRef.current.setInlineMemoryDraft((prev) =>
                        prev ? { ...prev, title: e.target.value.slice(0, 48) } : prev,
                      )
                    }
                    placeholder={isEn ? 'Memory title (<= 48 chars)' : '记忆标题（≤ 48 字）'}
                    className="h-7 w-full rounded border border-border bg-surface-subtle/40 px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                  />

                  <textarea
                    rows={2}
                    required
                    maxLength={280}
                    value={inlineMemoryDraft.content}
                    onChange={(e) =>
                      actionsRef.current.setInlineMemoryDraft((prev) =>
                        prev ? { ...prev, content: e.target.value.slice(0, 280) } : prev,
                      )
                    }
                    placeholder={
                      isEn ? 'Distill 1-2 key takeaways (<= 280 chars)' : '提炼 1–2 句要点（≤ 280 字）'
                    }
                    className="w-full resize-y rounded border border-border bg-surface-subtle/40 px-2 py-1 text-xs leading-relaxed text-foreground focus:border-primary focus:outline-none"
                  />

                  {!inlineMemoryDraft.isGlobal && inlineMemoryDraft.conceptIds.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      {inlineMemoryDraft.conceptIds.map((cid) => (
                        <span
                          key={cid}
                          className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle px-1.5 py-0.5 text-[10px] text-muted-foreground"
                        >
                          <span className="truncate max-w-[9rem]">
                            {actionsRef.current.getConceptDisplayTitle(cid)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              actionsRef.current.setInlineMemoryDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      conceptIds: prev.conceptIds.filter((id) => id !== cid),
                                    }
                                  : prev,
                              )
                            }
                            aria-label={isEn ? `Unlink ${cid}` : `移除关联 ${cid}`}
                            className="hover:text-sem-core cursor-pointer"
                          >
                            <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {!inlineMemoryDraft.isGlobal &&
                    inlineMemoryDraft.kind === 'misconception' &&
                    inlineMemoryDraft.conceptIds.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface-subtle/50 px-2 py-1.5">
                        <FilterCheckbox
                          size="xs"
                          tone="primary"
                          checked={inlineMemoryDraft.syncWeakness}
                          onChange={(checked) =>
                            actionsRef.current.setInlineMemoryDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    syncWeakness: checked,
                                    boostFsrs: checked ? prev.boostFsrs : false,
                                  }
                                : prev,
                            )
                          }
                          label={isEn ? 'Sync to Weaknesses' : '同步加入薄弱知识点本'}
                        />
                        <FilterCheckbox
                          size="xs"
                          tone="primary"
                          checked={inlineMemoryDraft.boostFsrs}
                          disabled={!inlineMemoryDraft.syncWeakness}
                          onChange={(checked) =>
                            actionsRef.current.setInlineMemoryDraft((prev) =>
                              prev ? { ...prev, boostFsrs: checked } : prev,
                            )
                          }
                          label={isEn ? 'Boost review priority' : '提升关联复习权重'}
                        />
                      </div>
                    )}

                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1 text-[11px] text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={inlineMemoryDraft.pinned}
                        onChange={(e) =>
                          actionsRef.current.setInlineMemoryDraft((prev) =>
                            prev ? { ...prev, pinned: e.target.checked } : prev,
                          )
                        }
                        className="h-3 w-3 accent-primary cursor-pointer"
                      />
                      {isEn ? 'Pin permanently' : '置顶常驻'}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => actionsRef.current.setInlineMemoryDraft(null)}
                        className="h-6 px-2 text-[11px]"
                      >
                        {t('common.cancel')}
                      </Button>
                      <Button
                        type="submit"
                        size="xs"
                        variant="outline"
                        disabled={savingInlineMemory}
                        className="h-6 border-border-strong px-2.5 text-[11px]"
                      >
                        <Check className="h-3 w-3" strokeWidth={1.75} />
                        {isEn ? 'Save Memory' : '保存记忆'}
                      </Button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          );
};

export const AiMessageCard = React.memo(AiMessageCardImpl);
