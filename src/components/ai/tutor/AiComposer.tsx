import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  BookOpen,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  Eraser,
  FileCode2,
  FileQuestion,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  Minimize2,
  Paperclip,
  Plus,
  Quote,
  RotateCcw,
  Send,
  Settings2,
  Slash,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import {
  BUILT_IN_SLASH_MACRO_DEFS,
  detectComposerTriggerAtCursor,
  type AiCustomMacroRecord,
  type BuiltInSlashMacroDef,
  type ComposerMentionChip,
} from '@/engine/ai-macros';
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

type SlashCandidate =
  | { kind: 'builtin'; def: BuiltInSlashMacroDef }
  | { kind: 'custom'; macro: AiCustomMacroRecord };

function formatFileSizeCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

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
    handleSelectPromptMode,
    customMacros,
    openPromptManager,
    openSettingsAtTab,
    pendingAttachments,
    processingAttachment,
    addAttachmentFiles,
    removePendingAttachment,
    pendingMentions,
    addMentionChip,
    removeMentionChip,
    popLastMentionChip,
    turnSearchMode,
    setTurnSearchMode,
    hasAnySearchBackendReady,
    visionGuardPrompt,
    setVisionGuardPrompt,
    lastSlashMemoryUndo,
    handleUndoSlashMemory,
    setMemoryDrawerOpen,
    setModelSwitcherOpen,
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

  const fileInputRef = useRef<HTMLInputElement>(null);
  const toolsPopoverRef = useRef<HTMLDivElement>(null);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [cursorOffset, setCursorOffset] = useState<number>(0);
  const [dismissedTriggerKey, setDismissedTriggerKey] = useState<string | null>(null);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState<number>(0);

  // Close `+` tools popover on outside click or Escape
  useEffect(() => {
    if (!toolsMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!toolsPopoverRef.current?.contains(e.target as Node)) {
        setToolsMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [toolsMenuOpen]);

  // Cursor-aware `/` and `@` trigger detection
  const triggerMatch = useMemo(
    () => detectComposerTriggerAtCursor(input, cursorOffset),
    [input, cursorOffset],
  );
  const triggerKey = triggerMatch
    ? `${triggerMatch.kind}:${triggerMatch.replaceStart}:${triggerMatch.query}`
    : null;
  const activeTrigger =
    triggerMatch && triggerKey !== dismissedTriggerKey ? triggerMatch : null;

  // Build `/` candidates: strictly 5 built-in slash macros + user custom macros
  const slashCandidates = useMemo<SlashCandidate[]>(() => {
    if (activeTrigger?.kind !== 'slash') return [];
    const q = activeTrigger.query.trim().toLowerCase();
    const builtins: SlashCandidate[] = BUILT_IN_SLASH_MACRO_DEFS.filter(
      (def) =>
        !q ||
        def.id.startsWith(q) ||
        def.labelEn.toLowerCase().includes(q) ||
        def.labelZh.toLowerCase().includes(q),
    ).map((def) => ({ kind: 'builtin', def }));

    const customs: SlashCandidate[] = customMacros
      .filter(
        (m) =>
          !q ||
          m.trigger.toLowerCase().startsWith(q) ||
          m.trigger.toLowerCase().includes(q) ||
          m.label.toLowerCase().includes(q) ||
          m.description.toLowerCase().includes(q),
      )
      .map((macro) => ({ kind: 'custom', macro }));

    return [...builtins, ...customs];
  }, [activeTrigger, customMacros]);

  // Build `@` mention candidates: static study collections + pending attachments + modules + concepts
  const mentionCandidates = useMemo<ComposerMentionChip[]>(() => {
    if (activeTrigger?.kind !== 'mention') return [];
    const q = activeTrigger.query.trim().toLowerCase();
    const pool: ComposerMentionChip[] = [
      {
        id: 'mention-wrong-book',
        kind: 'wrong_book',
        refId: 'wrong_book',
        label: isEn ? 'Wrong Questions' : '错题本',
        subtitle: isEn ? 'Unresolved exam mistakes' : '当前课程未消灭错题',
      },
      {
        id: 'mention-weakness-book',
        kind: 'weakness_book',
        refId: 'weakness_book',
        label: isEn ? 'Weaknesses' : '薄弱点',
        subtitle: isEn ? 'Flagged weak concepts' : '薄弱知识点集合',
      },
    ];

    for (const att of pendingAttachments) {
      pool.push({
        id: `mention-att-${att.ref.id}`,
        kind: 'attachment',
        refId: att.ref.id,
        label: att.ref.name,
        subtitle: isEn ? 'Attached file' : '待发附件',
      });
    }

    for (const mod of activeCourse.modules) {
      const modTitle = pickText(mod.meta.title);
      pool.push({
        id: `mention-mod-${mod.meta.id}`,
        kind: 'module',
        refId: mod.meta.id,
        label: modTitle,
        subtitle: mod.meta.id,
      });
    }

    for (const rec of Object.values(activeCourse.concepts)) {
      const label = pickText(
        { en: rec.concept.titleEn, zh: rec.concept.titleZh },
        rec.concept.titleZh,
      );
      pool.push({
        id: `mention-concept-${rec.concept.id}`,
        kind: 'concept',
        refId: rec.concept.id,
        label,
        subtitle: rec.concept.titleEn !== label ? rec.concept.titleEn : pickText(rec.moduleTitle),
      });
    }

    const filtered = q
      ? pool.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            (item.subtitle?.toLowerCase().includes(q) ?? false) ||
            item.refId.toLowerCase().includes(q),
        )
      : pool;

    return filtered.slice(0, 10);
  }, [activeTrigger, activeCourse.concepts, activeCourse.modules, isEn, pendingAttachments, pickText]);

  const activeListLength =
    activeTrigger?.kind === 'slash'
      ? slashCandidates.length
      : activeTrigger?.kind === 'mention'
        ? mentionCandidates.length
        : 0;

  useEffect(() => {
    setActiveSuggestionIdx(0);
  }, [triggerKey]);

  const applySlashCandidate = (candidate: SlashCandidate) => {
    if (!activeTrigger) return;
    const token =
      candidate.kind === 'builtin'
        ? candidate.def.slash
        : `/${candidate.macro.trigger}`;
    const before = input.slice(0, activeTrigger.replaceStart);
    const after = input.slice(activeTrigger.replaceEnd);
    const spacer = after.startsWith(' ') ? '' : ' ';
    const nextValue = `${before}${token}${spacer}${after}`;
    const nextPos = before.length + token.length + spacer.length;
    setInput(nextValue);
    setCursorOffset(nextPos);
    setDismissedTriggerKey(null);
    window.requestAnimationFrame(() => {
      const el = composerRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  const applyMentionCandidate = (chip: ComposerMentionChip) => {
    if (!activeTrigger) return;
    addMentionChip(chip);
    const before = input.slice(0, activeTrigger.replaceStart);
    const after = input.slice(activeTrigger.replaceEnd).replace(/^\s+/, '');
    const nextValue = `${before}${after}`;
    const nextPos = before.length;
    setInput(nextValue);
    setCursorOffset(nextPos);
    setDismissedTriggerKey(null);
    window.requestAnimationFrame(() => {
      const el = composerRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextPos, nextPos);
    });
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      void addAttachmentFiles(files);
    }
    e.target.value = '';
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      void addAttachmentFiles(imageFiles);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDraggingFile(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.files?.length) {
      setIsDraggingFile(false);
      return;
    }
    e.preventDefault();
    setIsDraggingFile(false);
    void addAttachmentFiles(e.dataTransfer.files);
  };

  const canSendNow = input.trim().length > 0 || pendingAttachments.length > 0;
  const hasToolsIndicator = turnSearchMode === 'force_once' || pendingAttachments.length > 0;
  // B5: Tighten focused context card visibility — plain degraded `{ conceptId, sourceLabel }` after Turn 1
  // excerpt consumption no longer occupies the composer tray during ordinary follow-up turns.
  const showFocusedContextCard = Boolean(
    aiContextSeed &&
      (Boolean(aiContextSeed.selectedText?.trim()) ||
        isWrongDrillSeed ||
        isMultiConceptSeed ||
        Boolean(aiContextSeed.questionId) ||
        hasCrossConceptConflict),
  );

  return (
    <div className="shrink-0 border-t border-border bg-surface p-2.5 space-y-2">
      {/* Hidden file picker for multimodal attachments */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        data-testid="ai-attachment-file-input"
        accept="image/*,.pdf,.txt,.md,.markdown,.json,.yaml,.yml,.csv,.tsv,.sql,.ts,.tsx,.js,.jsx,.py,.java,.c,.cpp,.go,.rs,.html,.css,.xml,.tex"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* 6s /memory Quick-Save Undo Bar */}
      {lastSlashMemoryUndo && (
        <div
          data-testid="ai-slash-memory-undo-bar"
          className="flex items-center justify-between gap-2 rounded-lg border border-primary/35 bg-primary-soft/35 px-2.5 py-1.5 text-[11px]"
        >
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-foreground">
            <Brain className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
            <span className="truncate">
              {isEn
                ? `Saved to memory: "${lastSlashMemoryUndo.title}"`
                : `已记入长期记忆：「${lastSlashMemoryUndo.title}」`}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="ai-slash-memory-undo-btn"
              onClick={() => void handleUndoSlashMemory()}
              className="h-6 bg-surface px-2 text-[10.5px]"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              {isEn ? 'Undo' : '撤回'}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => setMemoryDrawerOpen(true)}
              className="h-6 px-2 text-[10.5px]"
            >
              {isEn ? 'Memory' : '查看记忆库'}
            </Button>
          </div>
        </div>
      )}

      {/* Three-State Vision Guard Banner (when sending images to an unsupported model) */}
      {visionGuardPrompt && (
        <div
          data-testid="ai-vision-guard-banner"
          className="rounded-lg border border-sem-warn/45 bg-sem-warn-soft/45 px-2.5 py-2 text-[11px] space-y-1.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-start gap-1.5 text-foreground">
              <AlertTriangle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sem-warn"
                strokeWidth={1.75}
              />
              <span className="leading-snug">
                {isEn
                  ? `Current model "${visionGuardPrompt.modelName}" does not advertise image vision support (${visionGuardPrompt.imageCount} image attached). Switch to a vision-capable model or force send anyway.`
                  : `当前模型「${visionGuardPrompt.modelName}」疑似不支持图像视觉理解（已附 ${visionGuardPrompt.imageCount} 张图片）。建议切换至视觉模型，或确认强制发送。`}
              </span>
            </div>
            <button
              type="button"
              aria-label={isEn ? 'Dismiss vision warning' : '关闭视觉提醒'}
              onClick={() => setVisionGuardPrompt(null)}
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
            >
              <X className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              data-testid="ai-vision-guard-switch-btn"
              onClick={() => {
                setVisionGuardPrompt(null);
                setModelSwitcherOpen(true);
              }}
              className="h-6 bg-surface px-2 text-[10.5px]"
            >
              {isEn ? 'Switch Model' : '切换视觉模型'}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              data-testid="ai-vision-guard-force-btn"
              onClick={() => {
                const textToSend = visionGuardPrompt.rawText;
                setVisionGuardPrompt(null);
                void sendQuestion(textToSend, { forceSendWithoutVision: true });
              }}
              className="h-6 px-2 text-[10.5px]"
            >
              {isEn ? 'Send Anyway' : '仍然强制发送'}
            </Button>
          </div>
        </div>
      )}

      {/* 72% Compaction Warning Banner */}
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
                {t('ai.context.bannerRecommendCompact', {
                  percent:
                    contextMonitorMetrics.budget.usedPct !== null
                      ? Math.round(contextMonitorMetrics.budget.usedPct)
                      : 72,
                })}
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
                      ? `Auto-added "${autoWeaknessApplied.titleZh}" to Weaknesses and boosted spaced-review priority (${repeatAskStall.count} consecutive follow-ups).`
                      : `已自动将「${autoWeaknessApplied.titleZh}」加入薄弱知识点本并提升间隔复习优先级（近期连续追问 ${repeatAskStall.count} 次）。`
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
                  label={isEn ? 'Boost review priority' : '提升复习优先级'}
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

      {/* Main Composer Card (supports file drag & drop) */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'rounded-xl border bg-background px-2 pb-2 pt-0 transition-colors',
          isDraggingFile
            ? 'border-dashed border-primary bg-primary-soft/20'
            : 'border-border focus-within:border-primary',
        )}
      >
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
        {(showFocusedContextCard || pendingQuotes.length > 0) && (
          <div
            data-testid="ai-composer-context-tray"
            className="mb-2 max-h-[11.5rem] overflow-y-auto sk-scroll-pane rounded-lg border border-border/80 bg-surface-subtle/45 p-2 space-y-2"
          >
            {/* Focused Note / Exam / Selection Seed Sub-Card */}
            {showFocusedContextCard && aiContextSeed && (
              <div
                data-testid="ai-focused-context"
                className="rounded-md border border-border/80 bg-surface p-2 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {aiContextSeed.selectedText ? (
                        <Badge variant="default" size="compact" className="text-[10.5px]">
                          <Quote className="h-2.5 w-2.5" strokeWidth={1.75} />
                          {t('ai.quoteSelection')}
                        </Badge>
                      ) : isWrongDrillSeed ? (
                        <Badge variant="core" size="compact" className="text-[10.5px]">
                          <FileQuestion className="h-2.5 w-2.5" strokeWidth={1.75} />
                          {t('ai.wrongDrill')} ({aiContextSeed.wrongItemIds?.length})
                        </Badge>
                      ) : isMultiConceptSeed ? (
                        <Badge variant="default" size="compact" className="text-[10.5px]">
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

                    {aiContextSeed.selectedText &&
                      (() => {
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
                                isLongQuote &&
                                  'cursor-pointer hover:bg-surface-subtle transition-colors',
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
                        // B7: Sink Quick Chip style instruction into the current User turn
                        // without mutating top-bar activePromptModeId or busting frozenSystemPrompt!
                        void sendQuestion(isEn ? chip.promptEn : chip.promptZh, {
                          turnStyleModeId: chip.promptModeId,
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
                  showFocusedContextCard && 'border-t border-border/60 pt-1.5',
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

        {/* Active Turn Modifiers, @Mention Chips & Multimodal Attachment Preview Strip */}
        {(turnSearchMode === 'force_once' ||
          turnSearchMode === 'off' ||
          pendingMentions.length > 0 ||
          pendingAttachments.length > 0 ||
          processingAttachment) && (
          <div
            data-testid="ai-composer-active-chips"
            className="mb-1.5 flex flex-wrap items-center gap-1.5 px-0.5"
          >
            {turnSearchMode === 'force_once' && (
              <span
                data-testid="ai-turn-search-pill"
                title={t('ai.search.modeForceOnceHint')}
                className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary-soft/45 pl-2 pr-1 py-0.5 text-[10.5px] font-medium text-foreground"
              >
                <Globe className="h-3 w-3 text-primary" strokeWidth={1.75} />
                <span>{t('ai.search.modeForceOnce')}</span>
                <button
                  type="button"
                  onClick={() => setTurnSearchMode('auto')}
                  aria-label={isEn ? 'Revert web search to smart auto' : '恢复智能按需联网'}
                  className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                </button>
              </span>
            )}
            {turnSearchMode === 'off' && hasAnySearchBackendReady && (
              <span
                data-testid="ai-turn-search-off-pill"
                title={t('ai.search.modeOffHint')}
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-subtle/75 pl-2 pr-1 py-0.5 text-[10.5px] font-medium text-muted-foreground"
              >
                <Globe className="h-3 w-3 text-muted-foreground" strokeWidth={1.75} />
                <span>{t('ai.search.modeOff')}</span>
                <button
                  type="button"
                  onClick={() => setTurnSearchMode('auto')}
                  aria-label={isEn ? 'Re-enable smart auto web search' : '恢复智能按需联网'}
                  className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                </button>
              </span>
            )}

            {pendingMentions.map((chip) => (
              <span
                key={chip.id}
                data-testid="ai-mention-chip"
                className="inline-flex max-w-[14rem] items-center gap-1 rounded-full border border-border-strong bg-surface-subtle/75 pl-2 pr-1 py-0.5 text-[10.5px] font-medium text-foreground"
              >
                <AtSign className="h-2.5 w-2.5 shrink-0 text-primary" strokeWidth={1.75} />
                <span className="truncate">{chip.label}</span>
                <button
                  type="button"
                  onClick={() => removeMentionChip(chip.id)}
                  aria-label={isEn ? `Remove mention ${chip.label}` : `移除引用 ${chip.label}`}
                  className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" strokeWidth={1.75} />
                </button>
              </span>
            ))}

            {pendingAttachments.map((item) => (
              <div
                key={item.ref.id}
                data-testid="ai-pending-attachment-chip"
                title={item.warning || `${item.ref.name} (${formatFileSizeCompact(item.ref.byteSize)})`}
                className="inline-flex max-w-[15rem] items-center gap-1.5 rounded-lg border border-border bg-surface px-1.5 py-1 text-[10.5px] text-foreground"
              >
                {item.ref.kind === 'image' && item.previewUrl ? (
                  <img
                    src={item.previewUrl}
                    alt={item.ref.name}
                    className="h-6 w-6 shrink-0 rounded object-cover border border-border/60"
                  />
                ) : item.ref.kind === 'image' ? (
                  <ImageIcon className="h-3.5 w-3.5 shrink-0 text-primary" strokeWidth={1.75} />
                ) : item.ref.kind === 'pdf' ? (
                  <FileText className="h-3.5 w-3.5 shrink-0 text-sem-warn" strokeWidth={1.75} />
                ) : (
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                )}
                <div className="min-w-0 leading-tight">
                  <div className="truncate font-medium">{item.ref.name}</div>
                  <div className="truncate text-[9.5px] text-muted-foreground tabular-nums">
                    {formatFileSizeCompact(item.ref.byteSize)}
                    {item.ref.pageCount ? ` · ${item.ref.pageCount}p` : ''}
                    {item.warning ? ` · ${isEn ? 'Notice' : '提示'}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => removePendingAttachment(item.ref.id)}
                  aria-label={isEn ? `Remove attachment ${item.ref.name}` : `移除附件 ${item.ref.name}`}
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-subtle hover:text-foreground cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </div>
            ))}

            {processingAttachment && (
              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-[10.5px] text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                <span>{isEn ? 'Processing file...' : '解析附件中…'}</span>
              </span>
            )}
          </div>
        )}

        {/* Cursor-Aware `/` Macro Autocomplete Popover (Strictly 5 Built-in + Custom Macros) */}
        {activeTrigger?.kind === 'slash' && (
          <div
            data-testid="ai-slash-macro-menu"
            className="mb-1.5 max-h-56 overflow-y-auto sk-scroll-pane rounded-lg border border-border-strong bg-surface p-1 shadow-lg space-y-0.5"
          >
            <div className="flex items-center justify-between px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Slash className="h-2.5 w-2.5" strokeWidth={1.75} />
                {isEn ? 'Slash Macros (Tab / Enter)' : '快捷指令（Tab / Enter 补全）'}
              </span>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => openPromptManager('macros')}
                className="text-primary hover:underline cursor-pointer"
              >
                {isEn ? 'Manage' : '自定义管理'}
              </button>
            </div>
            {slashCandidates.length === 0 ? (
              <div className="px-2 py-1.5 text-[11px] text-muted-foreground">
                {isEn ? 'No matching slash macro.' : '无匹配的快捷指令'}
              </div>
            ) : (
              slashCandidates.map((cand, idx) => {
                const isActive = idx === activeSuggestionIdx;
                if (cand.kind === 'builtin') {
                  const { def } = cand;
                  return (
                    <button
                      key={`builtin-${def.id}`}
                      type="button"
                      data-testid={`ai-slash-option-${def.id}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveSuggestionIdx(idx)}
                      onClick={() => applySlashCandidate(cand)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] transition-colors cursor-pointer',
                        isActive ? 'bg-surface-subtle text-foreground' : 'hover:bg-surface-subtle',
                      )}
                    >
                      <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-foreground">
                        <span className="font-mono text-primary">{def.slash}</span>
                        <span>{isEn ? def.labelEn : def.labelZh}</span>
                      </span>
                      <span className="truncate text-[10px] text-muted-foreground">
                        {isEn ? def.descriptionEn : def.descriptionZh}
                      </span>
                    </button>
                  );
                }
                const { macro } = cand;
                return (
                  <button
                    key={`custom-${macro.id}`}
                    type="button"
                    data-testid={`ai-slash-custom-${macro.trigger}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActiveSuggestionIdx(idx)}
                    onClick={() => applySlashCandidate(cand)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] transition-colors cursor-pointer',
                      isActive ? 'bg-surface-subtle text-foreground' : 'hover:bg-surface-subtle',
                    )}
                  >
                    <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-foreground">
                      <span className="font-mono text-primary">/{macro.trigger}</span>
                      <span>{macro.label}</span>
                      <span className="rounded border border-border px-1 text-[9px] text-muted-foreground">
                        {isEn ? 'Custom' : '自定义'}
                      </span>
                    </span>
                    <span className="truncate text-[10px] text-muted-foreground">
                      {macro.description || macro.template}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* Cursor-Aware `@` Reference Autocomplete Popover */}
        {activeTrigger?.kind === 'mention' && mentionCandidates.length > 0 && (
          <div
            data-testid="ai-mention-menu"
            className="mb-1.5 max-h-56 overflow-y-auto sk-scroll-pane rounded-lg border border-border-strong bg-surface p-1 shadow-lg space-y-0.5"
          >
            <div className="px-2 py-0.5 text-[10px] font-semibold text-muted-foreground inline-flex items-center gap-1">
              <AtSign className="h-2.5 w-2.5" strokeWidth={1.75} />
              {isEn ? 'Cite Knowledge / Collection (@)' : '引用课程知识 / 错题 / 附件（@）'}
            </div>
            {mentionCandidates.map((chip, idx) => {
              const isActive = idx === activeSuggestionIdx;
              return (
                <button
                  key={chip.id}
                  type="button"
                  data-testid={`ai-mention-option-${chip.kind}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActiveSuggestionIdx(idx)}
                  onClick={() => applyMentionCandidate(chip)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-[11px] transition-colors cursor-pointer',
                    isActive ? 'bg-surface-subtle text-foreground' : 'hover:bg-surface-subtle',
                  )}
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                    <span className="shrink-0 rounded border border-border bg-surface-subtle px-1 text-[9.5px] text-muted-foreground">
                      {chip.kind === 'concept'
                        ? isEn
                          ? 'Concept'
                          : '概念'
                        : chip.kind === 'module'
                          ? isEn
                            ? 'Module'
                            : '章节'
                          : chip.kind === 'attachment'
                            ? isEn
                              ? 'File'
                              : '附件'
                            : isEn
                              ? 'Bank'
                              : '集合'}
                    </span>
                    <span className="truncate">{chip.label}</span>
                  </span>
                  {chip.subtitle && (
                    <span className="max-w-[10rem] truncate text-[10px] text-muted-foreground">
                      {chip.subtitle}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <textarea
          ref={composerRef}
          data-testid="ai-composer-input"
          style={{ height: `${composerHeight}px` }}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setCursorOffset(e.target.selectionStart ?? e.target.value.length);
            setDismissedTriggerKey(null);
          }}
          onSelect={(e) => {
            setCursorOffset(e.currentTarget.selectionStart ?? 0);
          }}
          onClick={(e) => {
            setCursorOffset(e.currentTarget.selectionStart ?? 0);
          }}
          onKeyUp={(e) => {
            setCursorOffset(e.currentTarget.selectionStart ?? 0);
          }}
          onPaste={handlePaste}
          onKeyDown={(e) => {
            // Strict CJK / IME composition guard
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;

            // Backspace at cursor 0 with empty selection pops the last @mention chip
            if (
              e.key === 'Backspace' &&
              pendingMentions.length > 0 &&
              e.currentTarget.selectionStart === 0 &&
              e.currentTarget.selectionEnd === 0
            ) {
              e.preventDefault();
              popLastMentionChip();
              return;
            }

            // Autocomplete keyboard navigation for `/` and `@` popovers
            if (activeTrigger && activeListLength > 0) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveSuggestionIdx((prev) => (prev + 1) % activeListLength);
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveSuggestionIdx(
                  (prev) => (prev - 1 + activeListLength) % activeListLength,
                );
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setDismissedTriggerKey(triggerKey);
                return;
              }
              if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                e.preventDefault();
                const safeIdx = Math.min(activeSuggestionIdx, activeListLength - 1);
                if (activeTrigger.kind === 'slash') {
                  const cand = slashCandidates[safeIdx];
                  if (cand) applySlashCandidate(cand);
                } else if (activeTrigger.kind === 'mention') {
                  const chip = mentionCandidates[safeIdx];
                  if (chip) applyMentionCandidate(chip);
                }
                return;
              }
            }

            handleComposerKeyDown(e);
          }}
          placeholder={
            !profileReady
              ? isEn
                ? 'Select a model below, paste/drop files, or run /clear /memory /compact...'
                : '请选择下方模型或配置密钥（/clear /memory /compact 离线可用）…'
              : pendingQuotes.length > 0
                ? isEn
                  ? `Ask a follow-up on ${pendingQuotes.length} quotes (/ macros, @ cite, drop files)...`
                  : `基于上方 ${pendingQuotes.length} 段引用继续追问（/ 指令，@ 引用，可拖拽粘贴附件）…`
                : isEn
                  ? `Ask in "${getModeLabel(activePromptMode)}" mode (/ macros, @ cite, paste image)...`
                  : `以「${getModeLabel(activePromptMode)}」提问（/ 快捷指令，@ 引用知识，支持粘贴/拖拽图片与 PDF）…`
          }
          className="sk-ai-input w-full resize-none overflow-y-auto sk-scroll-pane bg-transparent px-1 py-0.5 leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
        />

        {/* Strictly 5-Control Single-Row Integrated Composer Footer (360px Zero-Overflow) */}
        <div
          data-testid="ai-composer-footer"
          className="relative mt-1.5 @container flex flex-nowrap items-center justify-between gap-1.5"
        >
          <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1">
            {/* Control 1: Compact [+] Tools Menu (Attach / Web Search / Clear Context / Distill Memory / Workbench) */}
            <div ref={toolsPopoverRef} className="relative shrink-0">
              <button
                type="button"
                data-testid="ai-composer-tools-btn"
                aria-expanded={toolsMenuOpen}
                aria-label={isEn ? 'Attachments and composer tools' : '附件与提问工具'}
                title={
                  isEn
                    ? 'Attach files, toggle web search, clear context, or distill memory'
                    : '上传附件、切换联网、清除上下文或提炼记忆'
                }
                onClick={() => setToolsMenuOpen((v) => !v)}
                className={cn(
                  'relative inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer',
                  toolsMenuOpen || hasToolsIndicator
                    ? 'border-primary/45 bg-primary-soft/45 text-foreground'
                    : 'border-border bg-surface text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                )}
              >
                <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                {hasToolsIndicator && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-primary"
                  />
                )}
              </button>

              {toolsMenuOpen && (
                <div
                  data-testid="ai-composer-tools-menu"
                  className="absolute bottom-full left-0 z-30 mb-1.5 w-60 rounded-xl border border-border-strong bg-surface p-1.5 shadow-xl space-y-0.5"
                >
                  <button
                    type="button"
                    data-testid="ai-tool-attach-file-btn"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-foreground hover:bg-surface-subtle transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Paperclip className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                      <span>{isEn ? 'Attach Image / PDF / Code' : '上传图片 / PDF / 文本'}</span>
                    </span>
                    {pendingAttachments.length > 0 && (
                      <span className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-primary">
                        {pendingAttachments.length}
                      </span>
                    )}
                  </button>

                  {/* B6: Three-State Web Search Control (`auto` | `force_once` | `off`) or Unconfigured Guide */}
                  {hasAnySearchBackendReady ? (
                    <div
                      data-testid="ai-tool-web-search-group"
                      className="rounded-lg bg-surface-subtle/35 p-1 space-y-1"
                    >
                      <button
                        type="button"
                        data-testid="ai-tool-web-search-btn"
                        title={
                          turnSearchMode === 'auto'
                            ? t('ai.search.modeAutoHint')
                            : turnSearchMode === 'force_once'
                              ? t('ai.search.modeForceOnceHint')
                              : t('ai.search.modeOffHint')
                        }
                        onClick={() => {
                          setTurnSearchMode((prev) =>
                            prev === 'auto'
                              ? 'force_once'
                              : prev === 'force_once'
                                ? 'off'
                                : 'auto',
                          );
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-1.5 py-1 text-left text-xs text-foreground hover:bg-surface-subtle transition-colors cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Globe
                            className={cn(
                              'h-3.5 w-3.5',
                              turnSearchMode === 'off' ? 'text-muted-foreground' : 'text-primary',
                            )}
                            strokeWidth={1.75}
                          />
                          <span className="font-medium">
                            {turnSearchMode === 'auto'
                              ? t('ai.search.modeAuto')
                              : turnSearchMode === 'force_once'
                                ? t('ai.search.modeForceOnce')
                                : t('ai.search.modeOff')}
                          </span>
                        </span>
                      </button>
                      <div className="grid grid-cols-3 gap-0.5">
                        {(
                          [
                            ['auto', isEn ? 'Auto' : '智能按需', t('ai.search.modeAutoHint')],
                            ['force_once', isEn ? 'This Turn' : '本轮必搜', t('ai.search.modeForceOnceHint')],
                            ['off', isEn ? 'Off' : '关闭', t('ai.search.modeOffHint')],
                          ] as const
                        ).map(([modeVal, shortLbl, hintText]) => (
                          <button
                            key={modeVal}
                            type="button"
                            data-testid={`ai-search-mode-${modeVal}`}
                            title={hintText}
                            onClick={() => {
                              setTurnSearchMode(modeVal);
                              setToolsMenuOpen(false);
                            }}
                            className={cn(
                              'rounded px-1.5 py-1 text-center text-[10px] font-medium transition-colors cursor-pointer',
                              turnSearchMode === modeVal
                                ? 'bg-primary-soft text-primary'
                                : 'bg-surface text-muted-foreground hover:text-foreground',
                            )}
                          >
                            {shortLbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      data-testid="ai-tool-web-search-btn"
                      onClick={() => {
                        setToolsMenuOpen(false);
                        showToast(t('ai.search.unconfiguredGuide'));
                        openSettingsAtTab('media_rag');
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-surface-subtle hover:text-foreground transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Globe className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                        <span className="truncate">{t('ai.search.unconfiguredGuide')}</span>
                      </span>
                    </button>
                  )}

                  <div className="my-1 border-t border-border/70" />

                  <button
                    type="button"
                    data-testid="ai-clear-context-btn"
                    disabled={!canInsertDivider}
                    onClick={() => {
                      setToolsMenuOpen(false);
                      void handleInsertContextDivider();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-foreground hover:bg-surface-subtle transition-colors disabled:opacity-45 disabled:pointer-events-none cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Eraser className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                      <span>{t('ai.clearContext')}</span>
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">/clear</span>
                  </button>

                  <button
                    type="button"
                    data-testid="ai-distill-memory-btn"
                    disabled={!canDistill}
                    onClick={() => {
                      setToolsMenuOpen(false);
                      void handleDistillMemory();
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-foreground hover:bg-surface-subtle transition-colors disabled:opacity-45 disabled:pointer-events-none cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      {isDistilling ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin text-primary"
                          strokeWidth={1.75}
                        />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                      )}
                      <span>{t('ai.distillMemory')}</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="ai-tool-workbench-btn"
                    onClick={() => {
                      setToolsMenuOpen(false);
                      openPromptManager('macros');
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-foreground hover:bg-surface-subtle transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Settings2 className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.75} />
                      <span>{isEn ? 'Customize Roles / Macros / Bar' : '自定义角色 / 指令 / 划词栏'}</span>
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Control 2: Inline Provider-Grouped Model Switcher + 6-Level Thinking Effort Dial */}
            <ComposerModelSwitcher ctrl={ctrl} />

            {/* Control 3: Unified Orthogonal Agent Role + Style Sliders Picker */}
            <AgentSkillPicker ctrl={ctrl} />
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {/* Control 4: Context Window Ring Meter Pill & Monitor Trigger */}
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

            {/* Control 5: Send / Stop Primary CTA */}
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
                disabled={!canSendNow || processingAttachment}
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
