export type GraphHudAvoidanceZone =
  | 'bottom-inspector'
  | 'bottom-right-minimap'
  | 'top-right-toolbar'
  | 'edge';

export interface GraphHudAvoidanceInput {
  nodeScreenX: number;
  nodeScreenY: number;
  viewportWidth: number;
  viewportHeight: number;
  showMinimap: boolean;
  /** Optional measured bottom inspector height from canvas bottom edge (defaults to 136px). */
  bottomInspectorHeight?: number;
  /** Optional downward visual extent below node center (e.g. bubble radius + label height or half card height). */
  nodeBottomExtent?: number;
}

export interface GraphHudAvoidanceResult {
  /** Minimal screen-px pan nudge to slide the locked node out from behind Top-Right Zoom Bar, Bottom-Right Minimap, or Bottom Inspector Bar. Always {0, 0} when already clear! */
  panDeltaX: number;
  panDeltaY: number;
  /** Which HUD zone triggered the nudge, for diagnostics & tests */
  clearedZones: GraphHudAvoidanceZone[];
}

export const GRAPH_HUD_AVOIDANCE_METRICS = {
  /** Minimum clearance from outer canvas edges (px). */
  edgeInset: 44,
  /** Trigger distance from bottom edge for the bottom inspector bar (px). */
  bottomInspectorHeight: 136,
  /** Breathing room above the bottom inspector bar / minimap / below top toolbar (px). */
  clearanceGap: 24,
  /** Bottom-right minimap footprint width from right edge (px). */
  minimapWidth: 224,
  /** Bottom-right minimap footprint height from bottom edge (px). */
  minimapHeight: 190,
  /** Top-right floating zoom toolbar footprint width from right edge (px). */
  topToolbarWidth: 410,
  /** Top-right floating zoom toolbar footprint height from top edge (px). */
  topToolbarHeight: 68,
} as const;

function roundAwayFromZero(delta: number): number {
  if (delta === 0 || !Number.isFinite(delta)) return 0;
  return delta < 0 ? Math.floor(delta) : Math.ceil(delta);
}

/**
 * Computes the minimal screen-space pan delta `(panDeltaX, panDeltaY)` required
 * to bring a clicked/locked graph node cleanly out from behind any fixed HUD
 * element (bottom inspector bar, bottom-right minimap, top-right zoom toolbar)
 * or viewport edge, without ever changing the zoom scale.
 *
 * Returns `{ panDeltaX: 0, panDeltaY: 0, clearedZones: [] }` whenever the node
 * is already completely unobstructed.
 */
export function computeGraphHudAvoidance(
  input: GraphHudAvoidanceInput,
): GraphHudAvoidanceResult {
  const { nodeScreenX, nodeScreenY, viewportWidth, viewportHeight, showMinimap } = input;

  if (
    !Number.isFinite(nodeScreenX) ||
    !Number.isFinite(nodeScreenY) ||
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(viewportHeight) ||
    viewportWidth <= 0 ||
    viewportHeight <= 0
  ) {
    return { panDeltaX: 0, panDeltaY: 0, clearedZones: [] };
  }

  const {
    edgeInset,
    bottomInspectorHeight: defaultBottomInspectorHeight,
    clearanceGap,
    minimapWidth,
    minimapHeight,
    topToolbarWidth,
    topToolbarHeight,
  } = GRAPH_HUD_AVOIDANCE_METRICS;

  const bottomInspectorHeight =
    typeof input.bottomInspectorHeight === 'number' &&
    Number.isFinite(input.bottomInspectorHeight) &&
    input.bottomInspectorHeight > defaultBottomInspectorHeight
      ? input.bottomInspectorHeight
      : defaultBottomInspectorHeight;
  const nodeBottomExtent =
    typeof input.nodeBottomExtent === 'number' &&
    Number.isFinite(input.nodeBottomExtent) &&
    input.nodeBottomExtent > 0
      ? input.nodeBottomExtent
      : 0;

  const minX = Math.min(edgeInset, viewportWidth / 2);
  const maxX = Math.max(minX, viewportWidth - edgeInset);
  const minY = Math.min(edgeInset, viewportHeight / 2);
  const maxY = Math.max(minY, viewportHeight - edgeInset);

  const bottomInspectorTop = viewportHeight - bottomInspectorHeight;
  const minimapLeft = viewportWidth - minimapWidth;
  const minimapTop = viewportHeight - minimapHeight;
  const topToolbarLeft = viewportWidth - topToolbarWidth;

  const hitsEdge =
    nodeScreenX < minX ||
    nodeScreenX > maxX ||
    nodeScreenY < minY ||
    nodeScreenY > maxY;
  const hitsBottomInspector = nodeScreenY + nodeBottomExtent > bottomInspectorTop;
  const hitsMinimap =
    showMinimap &&
    nodeScreenX > minimapLeft &&
    nodeScreenY + nodeBottomExtent > minimapTop;
  const hitsTopToolbar =
    nodeScreenX > topToolbarLeft && nodeScreenY < topToolbarHeight;

  if (!hitsEdge && !hitsBottomInspector && !hitsMinimap && !hitsTopToolbar) {
    return { panDeltaX: 0, panDeltaY: 0, clearedZones: [] };
  }

  const zones = new Set<GraphHudAvoidanceZone>();
  let x = nodeScreenX;
  let y = nodeScreenY;

  // 1. Outer viewport edge padding (>= 44px inset)
  if (x < minX) {
    x = minX;
    zones.add('edge');
  } else if (x > maxX) {
    x = maxX;
    zones.add('edge');
  }

  if (y < minY) {
    y = minY;
    zones.add('edge');
  } else if (y > maxY) {
    y = maxY;
    zones.add('edge');
  }

  // 2. Bottom Inspector Bar clearance (nudge upward cleanly >= 24px above inspector)
  if (hitsBottomInspector || y + nodeBottomExtent > bottomInspectorTop) {
    zones.add('bottom-inspector');
    const safeAboveInspectorY = Math.max(
      minY,
      bottomInspectorTop - clearanceGap - nodeBottomExtent,
    );
    if (y > safeAboveInspectorY) {
      y = safeAboveInspectorY;
    }
  }

  // 3. Bottom-Right Minimap clearance when visible (minimal left or up nudge)
  if (showMinimap && x > minimapLeft && y + nodeBottomExtent > minimapTop) {
    zones.add('bottom-right-minimap');
    const candUpY = Math.max(minY, minimapTop - clearanceGap - nodeBottomExtent);
    const candLeftX = Math.max(minX, minimapLeft - clearanceGap);

    const upHitsTopToolbar = x > topToolbarLeft && candUpY < topToolbarHeight;
    const leftClearsMinimap = candLeftX <= minimapLeft;
    const upClearsMinimap = candUpY + nodeBottomExtent <= minimapTop;

    const distUp = Math.hypot(x - nodeScreenX, candUpY - nodeScreenY);
    const distLeft = Math.hypot(candLeftX - nodeScreenX, y - nodeScreenY);

    if (upHitsTopToolbar && leftClearsMinimap) {
      x = candLeftX;
    } else if (leftClearsMinimap && (!upClearsMinimap || distLeft < distUp)) {
      x = candLeftX;
    } else {
      y = candUpY;
    }
  } else if (hitsMinimap) {
    zones.add('bottom-right-minimap');
  }

  // 4. Top-Right Zoom Toolbar clearance (nudge downward clear by 24px)
  if (x > topToolbarLeft && y < topToolbarHeight) {
    zones.add('top-right-toolbar');
    const desiredBelowToolbarY = topToolbarHeight + clearanceGap;
    const safeBelowToolbarY =
      desiredBelowToolbarY <= bottomInspectorTop
        ? Math.min(maxY, desiredBelowToolbarY)
        : Math.min(maxY, Math.max(minY, (topToolbarHeight + bottomInspectorTop) / 2));
    if (y < safeBelowToolbarY) {
      y = safeBelowToolbarY;
    }
  }

  const panDeltaX = roundAwayFromZero(x - nodeScreenX);
  const panDeltaY = roundAwayFromZero(y - nodeScreenY);

  return {
    panDeltaX,
    panDeltaY,
    clearedZones: Array.from(zones),
  };
}
