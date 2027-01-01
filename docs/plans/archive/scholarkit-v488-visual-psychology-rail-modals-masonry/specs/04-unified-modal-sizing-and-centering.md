# Spec 04: Global 4-Tier Modal Width Standard & Workspace Optical Centering

- **Version**: `v1.0.0`
- **Owner Track (Swarm)**: `track-d-modal-system-unification`
- **Owned Files**:
  - `src/components/ui/dialog.tsx`
  - `src/components/retention/flashcards/DeckSettingsDialog.tsx` (backdrop centering + `MODAL_SIZE_CLASSES.wide` wrapper ONLY; coordinate with Track C)
  - `src/components/ui/page-info-button.tsx`
  - `src/components/study/GraphViewportShell.tsx`
  - `src/components/shell/AppearanceDialog.tsx`
  - `src/components/ai/AiSettingsDialog.tsx`
  - `src/components/ai/AiPromptManagerDialog.tsx`
  - `src/components/shell/ExportCenterDialog.tsx`
  - `src/components/shell/ShortcutHelpDialog.tsx`
  - `src/components/shell/CommandPalette.tsx`
  - `src/components/ui/color-legend-editor-dialog.tsx`
  - `src/components/ui/supportive-exit-dialog.tsx`
  - `src/components/retention/flashcards/ClozeStudioModal.tsx`
  - `src/components/retention/flashcards/FlashcardDetailEditModal.tsx`
  - `src/components/exam/ExamShareStudioDialog.tsx`
  - `src/components/exam/ExamWorkbench.tsx`

## 1. Root-Cause Findings

1. **Review Settings & All Core Modals Off-Center Relative to Workspace Content**:
   - `DeckSettingsDialog.tsx:977` uses `fixed inset-0` (full browser viewport centering) and `src/components/ui/dialog.tsx:40` uses `fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2` (also raw browser viewport centering).
   - Because desktop ScholarKit renders a persistent left navigation sidebar (`--sk-left-sidebar-offset: 256px` on `xl+` screens), centering relative to `100vw` shifts every modal **128px to the left** of the active workspace canvas (flashcard stage, notes reader, dashboard)!
   - In contrast, `FlashcardSession.tsx:3096` (immersive filter modal) and `unified-filter-popover.tsx:255` already deduct `left-[var(--sk-left-sidebar-offset,0px)]` — proving inconsistent centering behavior across modals.

2. **Ad-Hoc Fragmented Modal Widths & Too-Narrow Settings Dialogs**:
   - `DeckSettingsDialog.tsx:987` uses `max-w-2xl` (`672px`), feeling cramped for the 2-column action rail editor + FSRS engine curve preview.
   - Across all 15 dialogs in `src/components/`, widths are invented independently (`34rem`, `max-w-2xl`, `46rem`, `max-w-4xl`, `1040px`, etc.) with no unified sizing contract!

## 2. Design & Technical Specification

### 2.1 Unified 4-Tier Modal Size & Workspace Centering Primitive (`src/components/ui/dialog.tsx`)
Export a strict, reusable modal geometry contract:
```ts
export type ModalSize = 'narrow' | 'standard' | 'wide' | 'wider' | 'fullscreen';

export const MODAL_SIZE_CLASSES: Record<ModalSize, string> = {
  /** 窄 (512px): confirmations, supportive exit prompts, single-purpose alerts */
  narrow: 'w-[min(calc(100vw-var(--sk-left-sidebar-offset,0px)-2rem),32rem)]',
  /** 正常 (704px): focused utilities, command palette, page info guides, standalone color legend */
  standard: 'w-[min(calc(100vw-var(--sk-left-sidebar-offset,0px)-2rem),44rem)]',
  /** 宽 (928px): ALL unified settings & configuration dialogs (Deck, Appearance, AI, Prompts, Export, Shortcuts) */
  wide: 'w-[min(calc(100vw-var(--sk-left-sidebar-offset,0px)-2rem),58rem)]',
  /** 更宽 (1184px): rich 2-column studios & split previews (Cloze Studio, Flashcard Detail Editor, Exam Share) */
  wider: 'w-[min(calc(100vw-var(--sk-left-sidebar-offset,0px)-2rem),74rem)]',
  /** 全屏灯箱 (MediaInspector only) */
  fullscreen: 'w-[96vw] max-w-[96vw] h-[92dvh]',
};

export const WORKSPACE_MODAL_OVERLAY_CLASS =
  'fixed inset-y-0 right-0 left-[var(--sk-left-sidebar-offset,0px)] z-50 flex items-center justify-center p-3 sm:p-4';
```
- **Architectural Implementation in `DialogContent`**:
  - Keep `<DialogOverlay />` spanning full `fixed inset-0` (so the dim backdrop covers the entire window including the sidebar cleanly without an ugly hard seam at `x=256px`!).
  - Wrap the Radix `<DialogPrimitive.Content>` inside a pointer-events-none centering layer positioned at `fixed inset-y-0 right-0 left-[var(--sk-left-sidebar-offset,0px)] z-50 flex items-center justify-center p-3 sm:p-4` (unless `centering="viewport"` or `size="fullscreen"` is passed, in which case `left-0`), with `pointer-events-auto` on the dialog panel itself and `data-modal-size={size}` + `data-modal-centering={centering}` test attributes!
  - Note: When the left sidebar is hidden on mobile (`< xl`) or collapsed in desktop toggle, `--sk-left-sidebar-offset` automatically resolves to `0px` (check `AppShell.tsx` / `tokens.css` so collapsed desktop sidebar also sets `--sk-left-sidebar-offset: 0px` on `:root` or app root!). Let's verify `AppShell.tsx` sets `--sk-left-sidebar-offset` dynamically when desktop sidebar is collapsed/expanded!

### 2.2 Global Modal Tier Mapping (100% Inventory Alignment)

| Tier | Width (`rem`/`px`) | Assigned Modals (Every Modal Audited) |
| :--- | :--- | :--- |
| **`narrow`** | `32rem` (`512px`) | `SupportiveExitDialog`, `ExamWorkbench` confirm dialogs (`L1571`, `L1613`) |
| **`standard`** | `44rem` (`704px`) | `CommandPalette`, `PageInfoButton` guide modal, `ColorLegendEditorDialog`, `GraphViewportShell` info modal, `ExamWorkbench` shortcuts (`L1638`) |
| **`wide`** | `58rem` (`928px`) | **`DeckSettingsDialog`**, **`AppearanceDialog`**, **`AiSettingsDialog`**, **`AiPromptManagerDialog`**, **`ExportCenterDialog`**, **`ShortcutHelpDialog`** (ALL Settings/Management dialogs strictly unified!) |
| **`wider`** | `74rem` (`1184px`) | `ClozeStudioModal`, `FlashcardDetailEditModal`, `ExamShareStudioDialog` |
| **`fullscreen`** | `96vw × 92dvh` | `MediaInspector` (viewport-centered image/diagram lightbox) |

### 2.3 Custom Non-Radix Backdrop Alignment
- `DeckSettingsDialog.tsx`: Keep full-screen dim backdrop `fixed inset-0 bg-black/45 backdrop-blur-[1.5px]`, and position the inner centering flex wrapper at `fixed inset-y-0 right-0 left-[var(--sk-left-sidebar-offset,0px)] flex items-center justify-center p-3 sm:p-4`, with dialog panel using `MODAL_SIZE_CLASSES.wide` (`58rem` / `928px`) and `data-modal-size="wide"`.
- `PageInfoButton.tsx`: Same full-window dim backdrop + workspace-offset centering wrapper + `MODAL_SIZE_CLASSES.standard`.
- `GraphViewportShell.tsx`: Same pattern (`left-0` when graph is in `fixed inset-0` fullscreen mode; `left-[var(--sk-left-sidebar-offset,0px)]` when embedded in workspace) + `MODAL_SIZE_CLASSES.standard`.
- **Sidebar Collapse Offset Sync Check (`AppShell.tsx`)**: Ensure when user collapses the desktop left sidebar (`!desktopLeftVisible`), `--sk-left-sidebar-offset` updates to `0px` (not stuck at `256px` from CSS media query!), and when expanded reflects actual resizable left sidebar width (`${leftSidebarWidth}px`)! That guarantees 100% pixel-accurate optical centering in **every** sidebar state (default, resized wider/narrower, collapsed, mobile)!

## 3. Verification Criteria
- Every `<DialogContent>` and custom settings modal carries `data-modal-size` from the 4-tier standard (`narrow | standard | wide | wider | fullscreen`) and optically centers within the content pane (`left-[var(--sk-left-sidebar-offset,0px)]`).
- All 6 Settings/Management modals (`DeckSettingsDialog`, `AppearanceDialog`, `AiSettingsDialog`, `AiPromptManagerDialog`, `ExportCenterDialog`, `ShortcutHelpDialog`) share the exact identical `wide` (`58rem`) width tier.
- Resizing or collapsing the left sidebar dynamically keeps modals optically centered over the flashcard/content canvas with zero horizontal overflow.
