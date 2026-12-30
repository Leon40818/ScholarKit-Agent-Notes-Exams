import { createPortal } from 'react-dom';
import { Highlighter, Quote, RotateCcw } from 'lucide-react';
import { AiMemoryDrawer } from './AiMemoryDrawer';
import { AiPromptManagerDialog } from './AiPromptManagerDialog';
import { AiSettingsDialog } from './AiSettingsDialog';
import { AiComposer } from './tutor/AiComposer';
import { AiContextMonitorPopover } from './tutor/AiContextMonitorPopover';
import { AiHeaderBar } from './tutor/AiHeaderBar';
import { AiMessageStream } from './tutor/AiMessageStream';
import { AiTopicSidebar } from './tutor/AiTopicSidebar';
import { useAiTutorController } from './tutor/useAiTutorController';

export function AiTutorPanel() {
  const ctrl = useAiTutorController();
  const {
    isEn,
    activeCourse,
    config,
    settingsOpen,
    setSettingsOpen,
    memoryDrawerOpen,
    setMemoryDrawerOpen,
    promptManagerOpen,
    setPromptManagerOpen,
    workspace,
    getConceptStatus,
    unresolvedWrongConceptIds,
    markConceptWeakness,
    pendingDistillDrafts,
    setPendingDistillDrafts,
    activePromptMode,
    handleSaveConfig,
    handleSelectPromptMode,
    handlePanelKeyDown,
    answerSelection,
    setAnswerSelection,
    answerSelPopoverRef,
    handleQuoteFromSelection,
    displayedMessages,
    openInlineAnnotationForm,
    showToast,
    panelContainerRef,
    isSidebarVisible,
    deletedThreadUndo,
    handleUndoDeleteThread,
  } = ctrl;

  return (
    <div
      ref={panelContainerRef}
      data-testid="ai-tutor-panel"
      onKeyDown={handlePanelKeyDown}
      className="relative flex h-full min-h-0 min-w-0 flex-row overflow-hidden bg-surface text-foreground"
    >
      {/* Adaptive Left Thread Sidebar (Docked >= 680px | Slide-over Overlay < 680px) */}
      <AiTopicSidebar ctrl={ctrl} />

      {/* Main Conversation Column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden">
        <AiHeaderBar ctrl={ctrl} />

        {/* Floating Undo Toast when sidebar is collapsed after deleting a thread */}
        {deletedThreadUndo && !isSidebarVisible && (
          <div
            data-testid="ai-thread-undo-bar"
            className="mx-3 mt-1.5 flex shrink-0 items-center justify-between gap-2 rounded-lg border border-border-strong bg-surface-subtle/90 px-2.5 py-1.5 text-[11px]"
          >
            <span className="truncate text-muted-foreground">
              {isEn
                ? `Deleted chat "${deletedThreadUndo.title}"`
                : `已删除对话「${deletedThreadUndo.title}」`}
            </span>
            <button
              type="button"
              data-testid="ai-thread-undo-btn"
              onClick={() => void handleUndoDeleteThread()}
              className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary hover:underline cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              <span>{isEn ? 'Undo' : '撤销删除'}</span>
            </button>
          </div>
        )}

        <AiMessageStream ctrl={ctrl} />

        <AiComposer ctrl={ctrl} />
      </div>

      <AiContextMonitorPopover ctrl={ctrl} />

      {/* Portal-Rendered Dual-Action Selection Floating Bar for Highlighted Text Inside AI Answer Bubbles */}
      {answerSelection &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={answerSelPopoverRef}
            data-testid="ai-selection-popover"
            style={{ left: answerSelection.left, top: answerSelection.top }}
            onMouseDown={(e) => {
              e.preventDefault();
            }}
            className="no-print fixed z-[60] inline-flex items-center rounded-full border border-border-strong bg-foreground p-0.5 text-background shadow-xl"
          >
            <button
              type="button"
              data-testid="ai-selection-quote-btn"
              onClick={handleQuoteFromSelection}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-background hover:bg-background/15 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Quote className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>{isEn ? 'Quote Follow-up' : '引用追问'}</span>
            </button>
            <span aria-hidden="true" className="h-3.5 w-px bg-background/25" />
            <button
              type="button"
              data-testid="ai-selection-annotate-btn"
              onClick={() => {
                const targetMsg = displayedMessages.find(
                  (m) => m.id === answerSelection.messageId && m.role === 'assistant',
                );
                const excerpt = answerSelection.selectedText;
                window.getSelection()?.removeAllRanges();
                setAnswerSelection(null);
                if (targetMsg) {
                  openInlineAnnotationForm(targetMsg, excerpt);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-background hover:bg-background/15 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Highlighter className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>{isEn ? 'Save Annotation' : '存为批注'}</span>
            </button>
          </div>,
          document.body,
        )}

      {/* BYOK Settings Modal */}
      <AiSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        config={config}
        onSave={handleSaveConfig}
      />

      {/* Personal Memory Bank Drawer */}
      <AiMemoryDrawer
        open={memoryDrawerOpen}
        onOpenChange={setMemoryDrawerOpen}
        course={activeCourse}
        memories={workspace.memories}
        getConceptStatus={getConceptStatus}
        unresolvedWrongConceptIds={unresolvedWrongConceptIds}
        onSaveMemory={workspace.saveMemory}
        onToggleEnabled={workspace.toggleMemoryEnabled}
        onTogglePinned={workspace.toggleMemoryPinned}
        onDeleteMemory={workspace.deleteMemory}
        onMarkConceptWeakness={markConceptWeakness}
        pendingDrafts={pendingDistillDrafts}
        onClearPendingDrafts={() => setPendingDistillDrafts([])}
        onShowToast={showToast}
      />

      {/* Pedagogical Prompt Modes & Custom Presets Manager */}
      <AiPromptManagerDialog
        open={promptManagerOpen}
        onOpenChange={setPromptManagerOpen}
        customPresets={workspace.promptPresets}
        activeModeId={activePromptMode.id}
        onSelectMode={handleSelectPromptMode}
        onSavePreset={workspace.savePromptPreset}
        onDeletePreset={workspace.deletePromptPreset}
        onShowToast={showToast}
      />
    </div>
  );
}
