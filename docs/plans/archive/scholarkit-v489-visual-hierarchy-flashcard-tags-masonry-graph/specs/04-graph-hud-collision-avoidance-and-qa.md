# Spec 04: Graph Canvas Fixed-Memory HUD Layout (Top-Right Zoom Bar + Stable Bottom Inspector), CI Rule 21, Tests & Dual QA

- **Version**: `v1.1.0` (Revised per user feedback: preserve Spatial Memory by moving Zoom Toolbar to `top-right` while keeping `GraphLockedNodeBar` stably anchored at bottom — zero jumping between top-left and bottom!)
- **Owner Track (Swarm)**: `w489-graph-avoidance` (for graph code) + `w489-gov-tests` (for CI/tests/docs) + `challenger-v489` & `helium-v489` (Dual QA)
- **Owned Files (`w489-graph-avoidance`)**:
  - `src/components/study/GraphViewportShell.tsx`
  - `src/components/study/SemanticBubbleGraph.tsx`
  - `src/components/study/ConceptGraph.tsx`
- **Owned Files (`w489-gov-tests`)**:
  - `scripts/audit-ui-consistency.ts` (Rule 21)
  - `tests/v36-v489-hierarchy-tags-weights-graph-hud.test.ts` (NEW comprehensive test suite)
  - `tests/v35-v488-visual-rail-modal-masonry.test.ts` (update superseded v4.8.8 masonry weight expectations)
  - `src/storybook/StorybookApp.tsx` (update showcase for 5-tier flashcard Top-Left tags, learner-first masonry weights, minimal circle/square rail icons, tab-scoped PageInfoButton & top-right zoom bar graph HUD)
  - `docs/component-gallery-and-business-dictionary.md` (bump to `v2.8`)
  - `docs/feature-ui-dictionary.md` (bump to `v2.8.0`)

## 1. Root-Cause Findings (Screenshot 4)

1. **Direct HUD Collision Between `GraphLockedNodeBar` and Bottom-Right Zoom Toolbar**:
   - `GraphViewportShell.tsx:94` positions `GraphLockedNodeBar` at `bottom-3 left-1/2 -translate-x-1/2 z-20`.
   - `GraphViewportShell.tsx:312` positions the zoom/fit/guide toolbar at `bottom-3 right-3 z-20` (~`380px` wide).
   - Meanwhile, the canvas **top-right corner (`top-3 right-3`) is completely unoccupied** across both `SemanticBubbleGraph.tsx` and `ConceptGraph.tsx`!
   - Moving the zoom/guide toolbar cleanly to **`top-3 right-3`** eliminates the primary collision at its architectural root while preserving **100% Spatial Memory** (the node inspector bar NEVER jumps unpredictably between top-left and bottom!).
2. **Minimap & Bottom-Right Node Visibility**:
   - Once the zoom toolbar moves to `top-3 right-3`, the collapsible Minimap drops cleanly from `bottom-14 right-3` down to `bottom-3 right-3` (flush corner seating).
   - Clicking a node located directly behind the bottom inspector bar, the bottom-right minimap (`bottom-3 right-3`), or the top-right zoom toolbar (`top-3 right-3`) still needs a gentle **minimal-displacement Safe-Viewport Auto-Pan** so the clicked node itself is never obscured.

## 2. Fixed-Memory Zero-Overlap HUD Architecture (Spatial Memory First!)

### 2.1 Corner Allocation Map (Zero Overlapping Zones, 100% Predictable)
| Canvas Corner / Edge | Permanent Owner | CSS Anchor & Constraint |
| :--- | :--- | :--- |
| **Top-Right (`top-3 right-3`)** | **Zoom, Wheel-Mode, Fit, Reset, Fullscreen & Guide Toolbar** (`GraphViewportShell.tsx:312`) | `absolute top-3 right-3 z-20` (replaces `bottom-3 right-3`!). Cleanly separated from bottom area at all viewport widths! |
| **Bottom-Right (`bottom-3 right-3`)** | **Collapsible Minimap** (`SemanticBubbleGraph.tsx:1889`, `ConceptGraph.tsx:1320`) | `absolute bottom-3 right-3 z-10` (seated flush in bottom-right corner, freeing vertical space above it!). |
| **Bottom Center / Safe-Bottom (`bottom-3`)** | **Node Inspector Bar (`GraphLockedNodeBar`)** | Permanently anchored at the bottom (`data-hud-placement="bottom-stable"`). When `minimapVisible` is false (or desktop wide canvas), centers cleanly at `bottom-3 left-1/2 -translate-x-1/2 max-w-[min(46rem,calc(100%-26rem))]` (leaving `>= 13rem / 208px` clear on BOTH sides so it can NEVER touch the `188px` bottom-right minimap!). On narrower canvases (`< lg`) when minimap is open, shifts to `bottom-3 left-3 max-w-[calc(100%-13.75rem)]` (still permanently at the bottom — zero vertical jumping!). |

### 2.2 Gentle Safe-Viewport Auto-Pan for Corner & Bottom Nodes (`SemanticBubbleGraph.tsx` & `ConceptGraph.tsx`)
Export a pure testable helper `computeGraphHudAvoidance(input)` from `src/lib/graph-hud-avoidance.ts` (or `GraphViewportShell.tsx`):
```ts
export interface GraphHudAvoidanceInput {
  nodeScreenX: number;
  nodeScreenY: number;
  viewportWidth: number;
  viewportHeight: number;
  showMinimap: boolean;
}

export interface GraphHudAvoidanceResult {
  /** Minimal screen-px pan nudge to slide the locked node out from behind Top-Right Zoom Bar, Bottom-Right Minimap, or Bottom Inspector Bar. Always {0, 0} when already clear! */
  panDeltaX: number;
  panDeltaY: number;
  /** Which HUD zone triggered the nudge, for diagnostics & tests */
  clearedZones: Array<'bottom-inspector' | 'bottom-right-minimap' | 'top-right-toolbar' | 'edge'>;
}
```
- **Exact Exclusion Zones**:
  1. **Bottom Inspector Safe Clearance**: If locked node sits at `nodeScreenY > viewportHeight - 136`, nudge viewport smoothly upward (`panDeltaY < 0`) by just enough so the node rests `>= 24px` cleanly above the bottom inspector bar!
  2. **Bottom-Right Minimap Clearance** (when `showMinimap`): If `nodeScreenX > viewportWidth - 224 && nodeScreenY > viewportHeight - 190`, nudge node cleanly left/up out of the minimap footprint.
  3. **Top-Right Zoom Toolbar Clearance**: If `nodeScreenX > viewportWidth - 410 && nodeScreenY < 68`, nudge node cleanly down `24px` clear of the top-right toolbar.
  4. **Viewport Edge Padding**: Keep `>= 44px` clear of outer canvas edges.
- Never alters zoom scale; never teleports the inspector bar! Works identically in both **`SemanticBubbleGraph.tsx`** and **`ConceptGraph.tsx`**.

## 3. Governance CI Rule 21, Tests, Docs Sync & Dual QA

1. **`scripts/audit-ui-consistency.ts` — Add Rule 21**:
   - Verify `GraphViewportShell.tsx` anchors its zoom/guide toolbar at `top-3 right-3` (banning the colliding `bottom-3 right-3` placement against `GraphLockedNodeBar`).
   - Verify `FlashcardCatalogGrid.tsx` and `FlashcardMasonrySkimView.tsx` consume `src/lib/flashcard-tag-semantics.ts`.
   - Verify `PageInfoButton` supports tab-scoped `tabGuides` + `activeTabKey` for multi-tab pages & settings modals.
2. **`tests/v36-v489-hierarchy-tags-weights-graph-hud.test.ts`**:
   - **V36-1 (Learner-First Masonry Weighting)**: `C-tier + leech(4) + weak(L2)` > `S-tier + mastered(L5) + 0 lapses` across all columns/seeds; mastered S-tier -> `compact`; unmastered `S > A > B > C > D`; `NaN`/`Infinity` safe.
   - **V36-2 (Top-Left Flashcard Tag Priority & 4-Type Color Semantics)**: Distinct non-gray hues for `concept/cloze/question/personal`, Top-Left order (`health -> tier -> type`), zero bottom duplicate health pills.
   - **V36-3 (Graph Fixed-Memory HUD & Safe-Pan Geometry)**: Verifies zoom toolbar at `top-3 right-3`, minimap at `bottom-3 right-3`, stable bottom `GraphLockedNodeBar`, and `computeGraphHudAvoidance` clearing bottom-right / bottom / top-right nodes with minimal pan.
   - **V36-4 (Minimal Circle/Square Rail Icons)**: Verifies `verticalStyle: 'icon-strip'`, `horizontalStyle: 'icon-strip'`, and `iconShape: 'square' | 'circle'` normalization, migration, and dual rendering.
   - **V36-5 (Tab-Scoped PageInfoButton & Guidelines v1.2)**: Verifies `PageInfoButton` dynamic `tabGuides` switching (What / Outcome / How) across multi-tab pages & settings dialogs, plus `docs/visual-design-psychology-guidelines.md` v1.2 Chapters 10–11 & V15–V16.
3. **Dual Adversarial QA & Release**:
   - `challenger-v489`: Full edge-case audit + live headless Edge CDP verification (clicking bottom-right nodes in Bubble & DAG graphs confirming `0px²` HUD overlap, testing vertical/horizontal square & circle icon-strip rails, testing tab-scoped `PageInfoButton` dynamic switching across tabs) + full `pnpm run verify:release`.
   - `helium-v489` (`Gemini Helium High`): Full-window 1440×900 Light & Dark visual review scoring **V1–V16** across all upgraded surfaces.
   - Commit on isolated `fix/v4.8-bugfix`, deploy GitHub Pages demo (`4× HTTP 200`), archive plan via `plan_ctl.py archive`.
