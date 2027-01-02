import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export interface UiAuditFileEntry {
  relPath: string;
  content: string;
}

export interface UiAuditResult {
  status: 'ok' | 'fail';
  filesScanned: number;
  violations: string[];
}

const WILD_SLIDER_RE = /bg-surface(?:-subtle)?(?:\/\d+)?\s+p-0\.5/;
const WILD_SLIDER_WHITELIST = new Set<string>([
  'src/components/ui/segmented-control.tsx',
  'src/components/ui/mastery-rating-strip.tsx',
  'src/components/ui/local-lang-override.tsx',
  'src/components/ui/unified-filter-trigger.tsx',
  // Zoom +/- stepper clusters (not segmented radio tabs)
  'src/components/study/DiagramViewport.tsx',
  'src/components/study/ImageViewport.tsx',
]);

const FIELDSET_WHITELIST = new Set<string>([
  'src/components/ui/unified-filter-popover.tsx',
]);

const PAGE_INFO_REQUIRED_FILES = [
  'src/components/retention/MasteryDashboard.tsx',
  'src/components/study/ModuleView.tsx',
  'src/components/retention/FlashcardSession.tsx',
  'src/components/retention/flashcards/DeckSettingsDialog.tsx',
  'src/components/exam/ExamWorkbench.tsx',
  'src/components/retention/CollectionsView.tsx',
  'src/components/retention/ErrorNotebook.tsx',
  'src/components/retention/AnalyticsDashboard.tsx',
] as const;

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

function lineNumberAt(src: string, index: number): number {
  return src.slice(0, index).split('\n').length;
}

function walkTsxFiles(rootDir: string, relDir: string, out: UiAuditFileEntry[] = []): UiAuditFileEntry[] {
  const absDir = path.join(rootDir, relDir);
  if (!fs.existsSync(absDir)) return out;
  for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
    const childRel = `${relDir}/${ent.name}`;
    if (ent.isDirectory()) {
      walkTsxFiles(rootDir, childRel, out);
    } else if (/\.tsx?$/.test(ent.name)) {
      out.push({
        relPath: childRel,
        content: fs.readFileSync(path.join(rootDir, childRel), 'utf8'),
      });
    }
  }
  return out;
}

/**
 * Pure UI consistency auditor over an explicit set of repository files (unit-testable with negative samples).
 */
export function auditUiConsistencyFromEntries(
  entries: readonly UiAuditFileEntry[],
  opts: { checkRequiredFiles?: boolean } = {},
): UiAuditResult {
  const violations: string[] = [];
  const byPath = new Map(entries.map((e) => [e.relPath, e.content]));

  for (const entry of entries) {
    const code = stripComments(entry.content);

    // Rule 1: Ban wild `bg-surface-subtle p-0.5` hand-rolled segmented sliders outside approved primitives
    if (
      entry.relPath.startsWith('src/components/') &&
      !WILD_SLIDER_WHITELIST.has(entry.relPath)
    ) {
      const m = WILD_SLIDER_RE.exec(code);
      if (m) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, m.index)} uses wild "bg-surface-subtle p-0.5" slider; migrate to <SegmentedControl> or <MasteryRatingStrip>`,
        );
      }
    }

    // Rule 2: Ban nested rounded <fieldset> boxes outside FilterSection primitive
    if (
      entry.relPath.startsWith('src/components/') &&
      !FIELDSET_WHITELIST.has(entry.relPath)
    ) {
      const m = /<fieldset\b/.exec(code);
      if (m) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, m.index)} uses raw <fieldset>; replace with hairline <FilterSection>`,
        );
      }
    }

    // Rule 3: Ban .sk-modal-header paired with sm:px-* override that collapses pr-12 close-button clearance
    if (entry.relPath.endsWith('.tsx')) {
      const modalOverrideRe = /className\s*=\s*(?:"[^"]*\bsk-modal-header\b[^"]*\bsm:px-\d+\b[^"]*"|'[^']*\bsk-modal-header\b[^']*\bsm:px-\d+\b[^']*')/g;
      let m: RegExpExecArray | null;
      while ((m = modalOverrideRe.exec(code)) !== null) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, m.index)} overrides .sk-modal-header pr-12 clearance with sm:px-* (use sm:pl-* sm:pr-12)`,
        );
      }
    }

    // Rule 4: Ban hover cloze dismiss x button creation & 💬 emoji annotation bubble regression
    if (
      entry.relPath === 'src/components/study/RichHtml.tsx' ||
      entry.relPath === 'src/lib/text-decorations.ts'
    ) {
      if (
        code.includes("className = 'sk-cloze-dismiss-btn'") ||
        code.includes("classList.add('sk-cloze-dismiss-btn')") ||
        (entry.relPath.endsWith('RichHtml.tsx') && code.includes('sk-cloze-dismiss-btn'))
      ) {
        violations.push(`${entry.relPath} reintroduces banned hover .sk-cloze-dismiss-btn`);
      }
      if (code.includes('💬')) {
        violations.push(`${entry.relPath} reintroduces banned 💬 emoji annotation bubble`);
      }
    }

    // Rule 5: Ban deprecated "牌组设置" / "Deck Options" naming in user-facing UI
    if (
      entry.relPath.startsWith('src/components/') ||
      entry.relPath.startsWith('src/demo/')
    ) {
      if (code.includes('牌组设置') || code.includes('Deck Options')) {
        violations.push(
          `${entry.relPath} uses deprecated "牌组设置"/"Deck Options" label; use "复习设置"/"Review Settings"`,
        );
      }
    }

    // Rule 6: Single-entry <Palette> in ConceptAnnotationsPanel (<=1) & zero duplicate sidebar filters in SemanticBubbleGraph
    if (entry.relPath === 'src/components/study/ConceptAnnotationsPanel.tsx') {
      const paletteCount = (code.match(/<Palette\b/g) ?? []).length;
      if (paletteCount > 1) {
        violations.push(
          `${entry.relPath} renders ${paletteCount} <Palette> triggers (max 1 single-entry header button allowed)`,
        );
      }
    }
    if (entry.relPath === 'src/components/study/SemanticBubbleGraph.tsx') {
      for (const banned of [
        'bubble-ranking-search',
        'bubble-hide-low-importance-btn',
        'bubble-ranking-group-select',
        'bubble-ranking-reset-btn',
      ]) {
        if (code.includes(banned)) {
          violations.push(
            `${entry.relPath} reintroduces duplicate ranking sidebar filter "${banned}"`,
          );
        }
      }
    }
    // Rule 8 (v4.8.2): Ban vertical-scrollbar trigger (-bottom-px inside overflow-x-auto tabs/stepper)
    if (
      entry.relPath === 'src/components/ui/underline-tabs.tsx' ||
      entry.relPath === 'src/components/ui/workflow-stepper.tsx'
    ) {
      if (code.includes('-bottom-px')) {
        violations.push(
          `${entry.relPath} uses -bottom-px indicator inside overflow-x-auto strip, triggering Windows vertical scrollbars; use bottom-0`,
        );
      }
      if (!code.includes('overflow-y-hidden')) {
        violations.push(
          `${entry.relPath} must set overflow-y-hidden alongside overflow-x-auto to prevent spurious vertical scrollbars`,
        );
      }
    }

    // Rule 9 (v4.8.2): Enforce 100% linear SVG/Lucide icons — ban color pictographic emoji in UI TSX
    if (
      (entry.relPath.startsWith('src/components/') || entry.relPath.startsWith('src/demo/')) &&
      entry.relPath.endsWith('.tsx')
    ) {
      const emojiRe = /\p{Extended_Pictographic}/gu;
      const emojiAllowed = new Set(['↔', '→', '←', '↑', '↓', '↗', '↘', '↙', '↖', '⇄', '↩', '↪', '▸', '▾', '▴', '◀', '▶', '✓', '✕', '×', '·', '•', '—', '–', '…', '★', '☆', '©', '®', '™']);
      let em: RegExpExecArray | null;
      while ((em = emojiRe.exec(code)) !== null) {
        if (!emojiAllowed.has(em[0])) {
          violations.push(
            `${entry.relPath}:${lineNumberAt(code, em.index)} contains pictographic emoji "${em[0]}"; use 1.75px linear Lucide/SVG icons only`,
          );
          break;
        }
      }
    }
    // Rule 10 (v4.8.2): Ban raw OS-styled <select> dropdowns in UI components — enforce shared <UnifiedSelect>
    if (
      (entry.relPath.startsWith('src/components/') || entry.relPath.startsWith('src/demo/')) &&
      entry.relPath.endsWith('.tsx')
    ) {
      const selectMatch = /<select\b/.exec(code);
      if (selectMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, selectMatch.index)} uses raw native <select>; migrate to shared <UnifiedSelect>`,
        );
      }
    }

    // Rule 11 (v4.8.3 C11): Single-entry enforcement & zero-overlap immersive More column
    if (entry.relPath === 'src/components/retention/flashcards/FlashcardCatalogGrid.tsx') {
      if (
        code.includes('onOpenSettings') ||
        code.includes('fsrs-deck-settings-btn') ||
        code.includes('复习设置') ||
        code.includes('Review Settings')
      ) {
        violations.push(
          `${entry.relPath} duplicates the Review Settings entry (C11 single-entry violation; keep exclusively in FlashcardSession header/topbar)`,
        );
      }
    }
    if (entry.relPath === 'src/components/retention/flashcards/VerticalFeedStage.tsx') {
      if (/right-\[calc\(100%\+/.test(code)) {
        violations.push(
          `${entry.relPath} positions feed-more-column to the left over card content (right-[calc(100%+...]); place strictly outside the right rail`,
        );
      }
      if (code.includes('data-sk-popover="true"')) {
        violations.push(
          `${entry.relPath} attaches data-sk-popover="true" to single-axis rail controls, blocking Space/Enter/J/K shortcuts (v4.8.4 W4-T1 violation)`,
        );
      }
    }

    // Rule 12 (v4.8.3 C11): Ban inverted <Flame> semantics for negative/stubborn/time-sink/boost contexts
    if (
      (entry.relPath.startsWith('src/components/') || entry.relPath.startsWith('src/demo/')) &&
      entry.relPath.endsWith('.tsx') &&
      code.includes('<Flame')
    ) {
      const lines = code.split('\n');
      const negativeCtxRe =
        /\b(?:leech|lapses?|timeSink|time_sink|Time-Sink|priorityBoost|boostLevel|weak|fragile)\b|遗忘|硬骨头|易忘|耗损|错题|薄弱|强化/i;
      for (let idx = 0; idx < lines.length; idx++) {
        if (!/<Flame\b/.test(lines[idx])) continue;
        const windowText = lines
          .slice(Math.max(0, idx - 4), Math.min(lines.length, idx + 5))
          .join('\n');
        if (negativeCtxRe.test(windowText)) {
          violations.push(
            `${entry.relPath}:${idx + 1} uses <Flame> for negative/weak/boost/time-sink semantics (C11 violation; reserve <Flame> strictly for positive streaks, use <AlertTriangle>/<Hourglass>/<Zap> instead)`,
          );
          break;
        }
      }
    }

    // Rule 13 (v4.8.4 -> v4.8.6 C11): Ban ANY floating Lucide icon immediately outside <UnifiedSelect> (must use leadingIcon)
    if (
      (entry.relPath.startsWith('src/components/') || entry.relPath.startsWith('src/demo/')) &&
      entry.relPath.endsWith('.tsx') &&
      code.includes('<UnifiedSelect')
    ) {
      const floatingSelectIconRe =
        /<(Calendar|ArrowUpDown|Filter|Tag|Layers|SlidersHorizontal|Clock|Search|SortAsc|SortDesc|ListFilter|Flag|Folder|Hash|Compass|Globe|Languages)\b[^>]*\/>\s*\n\s*<UnifiedSelect\b/g;
      let match: RegExpExecArray | null;
      while ((match = floatingSelectIconRe.exec(code)) !== null) {
        const iconName = match[1];
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, match.index)} renders floating <${iconName}> outside <UnifiedSelect> (C11 row-alignment violation; pass leadingIcon inside <UnifiedSelect> instead)`,
        );
      }
    }

    // Rule 14 (v4.8.4 C11): Same-row height uniformity & zero nested scroll-lock in flashcard modals
    if (entry.relPath === 'src/components/retention/flashcards/FlashcardCatalogGrid.tsx') {
      const sortBlockMatch = /<UnifiedSelect[\s\S]{0,260}data-testid="flashcard-catalog-sort"[\s\S]{0,260}size="xs"/.exec(code)
        ?? /data-testid="flashcard-catalog-sort"[\s\S]{0,160}size="xs"/.exec(code);
      if (sortBlockMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, sortBlockMatch.index)} mixes size="xs" UnifiedSelect beside size="sm" buttons in FlashcardCatalogGrid toolbar (C11 same-row height violation; use size="sm")`,
        );
      }
    }
    if (
      entry.relPath === 'src/components/retention/flashcards/FlashcardDetailEditModal.tsx' ||
      entry.relPath === 'src/components/retention/flashcards/ClozeStudioModal.tsx'
    ) {
      if (code.includes('<FlashcardCardFace') && !code.includes('scrollMode="flow"')) {
        violations.push(
          `${entry.relPath} embeds <FlashcardCardFace> inside an outer scroll container without scrollMode="flow", causing wheel lock (v4.8.4 W2-T2 violation)`,
        );
      }
    }

    // Rule 15 (v4.8.5 C11): Ban duplicate "Done & collapse" button in InlineCollapsibleFilterBar
    if (entry.relPath === 'src/components/ui/inline-collapsible-filter-bar.tsx') {
      if (/完成并收起|Done & collapse|doneTestId|doneLabel/.test(code)) {
        violations.push(
          `${entry.relPath} re-introduces redundant bottom-right "Done & collapse" button (v4.8.5 C11 single-entry violation; top-right UnifiedFilterTrigger already handles collapse)`,
        );
      }
    }

    // Rule 16 (v4.8.5): Ban trailing arrow buttons on rail-more-divider & non-edge-triggered setTab in DeckSettingsDialog
    if (entry.relPath === 'src/components/retention/flashcards/DeckSettingsDialog.tsx') {
      if (code.includes('rail-divider-up') || code.includes('rail-divider-down')) {
        violations.push(
          `${entry.relPath} renders redundant rail-divider-up/down buttons beside rail-more-divider (v4.8.5 violation; use keyboard ArrowUp/ArrowDown on the focusable separator instead)`,
        );
      }
      if (!code.includes('prevOpenRef')) {
        violations.push(
          `${entry.relPath} must use edge-triggered prevOpenRef when resetting active tab so editing rail settings never jumps back to Tab 1 (v4.8.5 W4-T1 guard)`,
        );
      }
    }

    // Rule 17 (v4.8.6 C11/C12): Physical spring SegmentedControl, centered immersive filter modal & flow VerticalFeedStage
    if (entry.relPath === 'src/components/ui/segmented-control.tsx') {
      if (!code.includes('translate3d') || !code.includes('top-[3px] bottom-[3px]')) {
        violations.push(
          `${entry.relPath} must render a physical sliding thumb with translate3d and symmetric top-[3px] bottom-[3px] inset (v4.8.6 Rule 17 guard)`,
        );
      }
    }
    if (entry.relPath === 'src/components/retention/FlashcardSession.tsx') {
      const filterBackdropMatch =
        /data-testid="flashcard-immersive-filter-backdrop"[\s\S]{0,240}className="([^"]+)"/.exec(code) ??
        /className="([^"]+)"[\s\S]{0,240}data-testid="flashcard-immersive-filter-backdrop"/.exec(code);
      if (filterBackdropMatch) {
        const cls = filterBackdropMatch[1];
        if (!cls.includes('--sk-left-sidebar-offset') || /\bfixed\s+inset-0\b/.test(cls)) {
          violations.push(
            `${entry.relPath} flashcard-immersive-filter-backdrop must deduct --sk-left-sidebar-offset instead of bare "fixed inset-0" (v4.8.6 Rule 17 optical-centering guard)`,
          );
        }
      }
    }
    if (entry.relPath === 'src/components/retention/flashcards/VerticalFeedStage.tsx') {
      if (code.includes('<FlashcardCardFace') && !code.includes('scrollMode="flow"')) {
        violations.push(
          `${entry.relPath} must render <FlashcardCardFace scrollMode="flow" /> for natural whole-page flow without inner card scrollbars (v4.8.6 Rule 17 guard)`,
        );
      }
      const undoWrapMatch =
        /data-testid="feed-flow-pill"[\s\S]{0,260}data-testid="feed-flow-up-btn"/.exec(code);
      if (undoWrapMatch && /\brounded-2xl\b/.test(undoWrapMatch[0])) {
        violations.push(
          `${entry.relPath} wraps feed-flow-up-btn in a rectangular rounded-2xl pill; keep 100% circular isomorphism with right rail buttons (v4.8.6 Rule 17 guard)`,
        );
      }
    }

    // Rule 18 (v4.8.7 C12 v2): Zero raw native date/datetime-local inputs, zero HTML5 draggable in DeckSettingsDialog, and equal-width MASONRY_COLUMN_TEMPLATES
    if (
      (entry.relPath.startsWith('src/components/') || entry.relPath.startsWith('src/demo/')) &&
      entry.relPath.endsWith('.tsx')
    ) {
      const nativeDateInputRe = /<input\b[^>]*\btype\s*=\s*(?:"(?:date|datetime-local)"|'(?:date|datetime-local)'|\{\s*['"](?:date|datetime-local)['"]\s*\})/i;
      const dateMatch = nativeDateInputRe.exec(code);
      if (dateMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, dateMatch.index)} uses raw native <input type="date|datetime-local">; migrate to shared <UnifiedDateTimePicker> (v4.8.7 Rule 18 guard)`,
        );
      }
    }
    if (entry.relPath === 'src/components/retention/flashcards/DeckSettingsDialog.tsx') {
      const dragMatch = /\bdraggable(?:\s*=\s*(?:\{[^}]*\}|"[^"]*"|'[^']*'))?/.exec(code);
      if (dragMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, dragMatch.index)} reintroduces HTML5 draggable attribute; use zero-jump Pointer Events DnD (v4.8.7 Rule 18 guard)`,
        );
      }
    }
    if (entry.relPath === 'src/lib/flashcard-preview.ts') {
      const tplBlockMatch = /MASONRY_COLUMN_TEMPLATES[\s\S]{0,600}\};/.exec(code);
      if (tplBlockMatch) {
        const block = tplBlockMatch[0];
        const expected = [1, 2, 3, 4, 5].map((n) => `repeat(${n}, minmax(0, 1fr))`);
        const missing = expected.filter((tpl) => !block.includes(tpl));
        if (missing.length > 0 || /\b1\.0[1-9]fr\b|\b0\.9\dfr\b/.test(block)) {
          violations.push(
            `${entry.relPath} MASONRY_COLUMN_TEMPLATES must use strictly equal-width repeat(N, minmax(0, 1fr)) for 1..5 columns (v4.8.7 Rule 18 guard)`,
          );
        }
      }
    }

    // Rule 19 (v4.8.8): Forbid hardcoded max-w-[780px] lock on immersive flashcard hero; require --sk-flashcard-card-max-width
    if (entry.relPath === 'src/components/retention/flashcards/VerticalFeedStage.tsx') {
      const narrowLockMatch = /\bmax-w-\[780px\]/.exec(code);
      if (narrowLockMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, narrowLockMatch.index)} hardcodes max-w-[780px]; bind to --sk-flashcard-card-max-width (v4.8.8 Rule 19 guard)`,
        );
      }
      if (
        (code.includes('feed-hero-card') || code.includes('<FlashcardCardFace')) &&
        !code.includes('--sk-flashcard-card-max-width')
      ) {
        violations.push(
          `${entry.relPath} must bind hero flashcard width to --sk-flashcard-card-max-width so 4-tier display widths apply seamlessly (v4.8.8 Rule 19 guard)`,
        );
      }
    }

    // Rule 20 (v4.8.8 C13 & Gestalt Implied Boundary): Unified 4-tier modal sizing, workspace optical centering & borderless collapsed flat filter bar
    if (entry.relPath === 'src/components/ui/dialog.tsx') {
      const hasModalSizes =
        /export\s+const\s+MODAL_SIZE_CLASSES\b/.test(code) &&
        /\bnarrow\s*:/.test(code) &&
        /\bstandard\s*:/.test(code) &&
        /\bwide\s*:/.test(code) &&
        /\bwider\s*:/.test(code);
      if (!hasModalSizes) {
        violations.push(
          `${entry.relPath} must export MODAL_SIZE_CLASSES covering narrow, standard, wide, and wider tiers (v4.8.8 Rule 20 guard)`,
        );
      }
      if (!code.includes('--sk-left-sidebar-offset')) {
        violations.push(
          `${entry.relPath} must bind var(--sk-left-sidebar-offset for workspace optical centering (v4.8.8 Rule 20 guard)`,
        );
      }
    }
    if (entry.relPath === 'src/components/retention/flashcards/DeckSettingsDialog.tsx') {
      const legacyNarrowModal = /\bmax-w-2xl\b/.exec(code);
      if (legacyNarrowModal) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, legacyNarrowModal.index)} reverts to cramped max-w-2xl; keep unified wide (58rem) tier (v4.8.8 Rule 20 guard)`,
        );
      }
      if (
        (code.includes('deck-settings-dialog') ||
          code.includes('role="dialog"') ||
          /\bfixed\s+inset-0\b[\s\S]{0,120}\bflex\s+items-center\b/.test(code)) &&
        !code.includes('--sk-left-sidebar-offset')
      ) {
        violations.push(
          `${entry.relPath} must deduct --sk-left-sidebar-offset for workspace optical centering instead of viewport-only centering (v4.8.8 Rule 20 guard)`,
        );
      }
    }
    if (entry.relPath === 'src/components/ui/inline-collapsible-filter-bar.tsx') {
      const flatBorderYMatch = /\bborder-y\b/.exec(code);
      if (flatBorderYMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, flatBorderYMatch.index)} reintroduces collapsed border-y double hairlines on surface="flat" (v4.8.8 Rule 20 Gestalt Implied Boundary guard)`,
        );
      }
    }

    // Rule 21 (v4.8.9): Fixed-Memory Top-Right Graph HUD, Shared Flashcard Tag Semantics, Tab-Scoped PageInfoButton & Heatmap Scroll-Chaining
    if (entry.relPath === 'src/components/study/GraphViewportShell.tsx') {
      const collidingBottomRightMatch =
        /\bbottom-3\b[^"'`\n]*\bright-3\b|\bright-3\b[^"'`\n]*\bbottom-3\b/.exec(code);
      if (collidingBottomRightMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, collidingBottomRightMatch.index)} anchors floating toolbar at colliding bottom-3 right-3; keep permanently anchored at top-3 right-3 (v4.8.9 Rule 21 guard)`,
        );
      }
      if (
        !code.includes('data-graph-toolbar-anchor="top-right"') ||
        !/\btop-3\b[^"'`\n]*\bright-3\b|\bright-3\b[^"'`\n]*\btop-3\b/.test(code)
      ) {
        violations.push(
          `${entry.relPath} must anchor its floating zoom/guide toolbar at top-3 right-3 with data-graph-toolbar-anchor="top-right" (v4.8.9 Rule 21 guard)`,
        );
      }
      if (
        code.includes('GraphLockedNodeBar') &&
        !code.includes('data-hud-placement="bottom-stable"')
      ) {
        violations.push(
          `${entry.relPath} must keep GraphLockedNodeBar stably anchored at bottom with data-hud-placement="bottom-stable" (v4.8.9 Rule 21 guard)`,
        );
      }
    }
    if (
      entry.relPath === 'src/components/retention/flashcards/FlashcardCatalogGrid.tsx' ||
      entry.relPath === 'src/components/retention/flashcards/FlashcardMasonrySkimView.tsx'
    ) {
      const usesSharedTagSemantics =
        code.includes('flashcard-tag-semantics') &&
        code.includes('resolveFlashcardHealthBadgeMeta') &&
        code.includes('resolveFlashcardTypeBadgeMeta');
      if (!usesSharedTagSemantics) {
        violations.push(
          `${entry.relPath} must import and use src/lib/flashcard-tag-semantics.ts (resolveFlashcardHealthBadgeMeta + resolveFlashcardTypeBadgeMeta) to prevent tag/color drift (v4.8.9 Rule 21 guard)`,
        );
      }
    }
    if (entry.relPath === 'src/components/ui/page-info-button.tsx') {
      const hasTabScopedExport = /export\s+(?:interface|type)\s+TabScopedInfoGuide\b/.test(code);
      const handlesTabProps = code.includes('tabGuides') && code.includes('activeTabKey');
      if (!hasTabScopedExport || !handlesTabProps) {
        violations.push(
          `${entry.relPath} must export TabScopedInfoGuide and handle tabGuides + activeTabKey for multi-tab surfaces (v4.8.9 Rule 21 guard)`,
        );
      }
    }
    if (entry.relPath === 'src/components/charts/SvgCharts.tsx') {
      const heatmapStart = code.indexOf('export function ActivityHeatmapSvg');
      if (heatmapStart !== -1) {
        const nextExportOffset = code.slice(heatmapStart + 34).search(/\nexport\s+(?:function|const|class)\s+/);
        const heatmapSlice =
          nextExportOffset === -1
            ? code.slice(heatmapStart)
            : code.slice(heatmapStart, heatmapStart + 34 + nextExportOffset);
        const trappedScrollMatch =
          /\boverflow-x-auto\b[^"'`\n]*\bsk-scroll-pane\b|\bsk-scroll-pane\b[^"'`\n]*\boverflow-x-auto\b/.exec(
            heatmapSlice,
          );
        if (trappedScrollMatch) {
          violations.push(
            `${entry.relPath}:${lineNumberAt(code, heatmapStart + trappedScrollMatch.index)} uses overflow-x-auto with sk-scroll-pane in ActivityHeatmapSvg, trapping vertical wheel scroll chaining; use sk-scroll-x-pane (v4.8.9 Rule 21 guard)`,
          );
        }
        if (!heatmapSlice.includes('sk-scroll-x-pane')) {
          violations.push(
            `${entry.relPath} ActivityHeatmapSvg must use sk-scroll-x-pane so vertical wheel scrolling chains cleanly back to the page (v4.8.9 Rule 21 guard)`,
          );
        }
      }
    }

    // Rule 22 (v4.8.12): Exam Workbench Unified Clock, Deselectable Confidence Radio Chips, ACV Triangle Doubt Flag & Scratchpad/Calc Wiring
    if (entry.relPath === 'src/components/exam/ExamWorkbench.tsx') {
      const standaloneTimerMatch = /<StudyFocusTimerBadge\b/.exec(code);
      if (standaloneTimerMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, standaloneTimerMatch.index)} mounts standalone <StudyFocusTimerBadge>; keep single merged exam-unified-clock pill (v4.8.12 Rule 22 guard)`,
        );
      }
      const rawFlagMatch = /<Flag\b/.exec(code);
      if (rawFlagMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, rawFlagMatch.index)} uses raw Lucide <Flag>; migrate to <DoubtTriangleFlagIcon> (v4.8.12 Rule 22 guard)`,
        );
      }
      const legacyFlagCopyMatch = /标旗\s*\(F\)|已标旗/.exec(code);
      if (legacyFlagCopyMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, legacyFlagCopyMatch.index)} uses legacy "${legacyFlagCopyMatch[0]}" label; use "标记存疑" / "存疑" (v4.8.12 Rule 22 guard)`,
        );
      }
      const hardcodedIdleMatch = /\b45_000\b/.exec(code);
      if (hardcodedIdleMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, hardcodedIdleMatch.index)} hardcodes 45_000 ms idle cutoff; use resolveExamQuestionIdleLimitSec(currentQuestion) * 1000 (v4.8.12 Rule 22 guard)`,
        );
      }
      const legacyScratchpadModalMatch = /<Dialog\b[^>]*\bopen=\{\s*scratchpadOpen\s*\}/.exec(code);
      if (legacyScratchpadModalMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, legacyScratchpadModalMatch.index)} reintroduces legacy <Dialog open={scratchpadOpen}> modal; use <ScratchpadDrawer> (v4.8.12 Rule 22 guard)`,
        );
      }
      if (!code.includes('<GlobalPreferencesCluster')) {
        violations.push(
          `${entry.relPath} must mount shared <GlobalPreferencesCluster> in the exam top bar for cross-page parity (v4.8.12 Rule 22 guard)`,
        );
      }
      if (!code.includes('<FloatingCalculatorWindow') || !code.includes('<ScratchpadDrawer')) {
        violations.push(
          `${entry.relPath} must mount both <FloatingCalculatorWindow> and <ScratchpadDrawer> for decoupled exam tools (v4.8.12 Rule 22 guard)`,
        );
      }
    }
    if (entry.relPath === 'src/components/exam/QuestionCard.tsx') {
      const confidenceSegmentedMatch =
        /<SegmentedControl\b[\s\S]{0,280}confidence|confidence[\s\S]{0,280}<SegmentedControl\b/.exec(code);
      if (confidenceSegmentedMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, confidenceSegmentedMatch.index)} uses <SegmentedControl> for question confidence; keep deselectable role="radiogroup" chips (v4.8.12 Rule 22 guard)`,
        );
      }
      const rawFlagMatch = /<Flag\b/.exec(code);
      if (rawFlagMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, rawFlagMatch.index)} uses raw Lucide <Flag>; migrate to <DoubtTriangleFlagIcon> (v4.8.12 Rule 22 guard)`,
        );
      }
      const legacyFlagCopyMatch = /标旗\s*\(F\)|已标旗/.exec(code);
      if (legacyFlagCopyMatch) {
        violations.push(
          `${entry.relPath}:${lineNumberAt(code, legacyFlagCopyMatch.index)} uses legacy "${legacyFlagCopyMatch[0]}" label; use "标记存疑 (F)" / "已标存疑" (v4.8.12 Rule 22 guard)`,
        );
      }
    }
  }

  // Rule 7: Verify all 8 core views/dialogs mount <PageInfoButton>
  if (opts.checkRequiredFiles !== false) {
    for (const reqPath of PAGE_INFO_REQUIRED_FILES) {
      const content = byPath.get(reqPath);
      if (!content) {
        violations.push(`Missing required <PageInfoButton> consumer file: ${reqPath}`);
      } else if (!stripComments(content).includes('<PageInfoButton')) {
        violations.push(`${reqPath} must mount shared <PageInfoButton> next to its title`);
      }
    }
  }

  return {
    status: violations.length === 0 ? 'ok' : 'fail',
    filesScanned: entries.length,
    violations,
  };
}

export function auditUiConsistency(rootDir: string = path.resolve(process.cwd())): UiAuditResult {
  const entries = [
    ...walkTsxFiles(rootDir, 'src/components'),
    ...walkTsxFiles(rootDir, 'src/demo'),
    ...walkTsxFiles(rootDir, 'src/lib'),
  ];
  return auditUiConsistencyFromEntries(entries, { checkRequiredFiles: true });
}

if (
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const result = auditUiConsistency();
  if (result.status !== 'ok') {
    console.error(`[audit:ui] FAIL (${result.violations.length} violation(s)):`);
    for (const v of result.violations) {
      console.error(`  - ${v}`);
    }
    process.exit(1);
  }
  console.log(JSON.stringify(result));
}
