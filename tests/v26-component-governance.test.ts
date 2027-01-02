import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { STUDY_COLORS } from '@/lib/annotation-colors';
import { FLAG_COLORS } from '@/lib/flags';
import { TEXT_HIGHLIGHT_COLORS } from '@/lib/text-highlights';
import {
  auditUiConsistency,
  auditUiConsistencyFromEntries,
} from '../scripts/audit-ui-consistency';

const REPO_ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

function walkSourceFiles(relDir: string): string[] {
  const start = path.join(REPO_ROOT, relDir);
  if (!fs.existsSync(start)) return [];
  const results: string[] = [];
  const stack = [start];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        results.push(path.relative(REPO_ROOT, full).replace(/\\/g, '/'));
      }
    }
  }
  return results.sort();
}

/**
 * Stateful comment stripper preserving newlines, string literals, template literals,
 * and regex literals so comments documenting banned patterns never cause false positives.
 */
function stripComments(src: string): string {
  let out = '';
  let state: 'code' | 'sq' | 'dq' | 'bt' | 'regex' | 'line' | 'block' | 'jsx_block' = 'code';
  let regexInClass = false;
  let lastNonSpace = '';
  const n = src.length;

  for (let i = 0; i < n; i++) {
    const ch = src[i];
    const next = i + 1 < n ? src[i + 1] : '';
    const next2 = i + 2 < n ? src[i + 2] : '';

    if (state === 'code') {
      if (ch === '{' && next === '/' && next2 === '*') {
        state = 'jsx_block';
        i += 2;
        continue;
      }
      if (ch === '/' && next === '*') {
        state = 'block';
        i += 1;
        continue;
      }
      if (ch === '/' && next === '/' && (i === 0 || /\s|[;{(,[]/.test(src[i - 1]))) {
        state = 'line';
        i += 1;
        continue;
      }
      if (ch === '/' && next !== '/' && next !== '*' && /[\(=,:\[!&|?;{}]/.test(lastNonSpace)) {
        state = 'regex';
        regexInClass = false;
        out += ch;
        continue;
      }
      if (ch === "'") state = 'sq';
      else if (ch === '"') state = 'dq';
      else if (ch === '`') state = 'bt';
      if (!/\s/.test(ch)) lastNonSpace = ch;
      out += ch;
    } else if (state === 'regex') {
      if (ch === '\\' && i + 1 < n) {
        out += ch + next;
        i += 1;
        continue;
      }
      out += ch;
      if (ch === '[') regexInClass = true;
      else if (ch === ']') regexInClass = false;
      else if ((ch === '/' && !regexInClass) || ch === '\n') {
        state = 'code';
        lastNonSpace = '/';
      }
    } else if (state === 'line') {
      if (ch === '\n') {
        state = 'code';
        out += '\n';
      }
    } else if (state === 'block') {
      if (ch === '*' && next === '/') {
        state = 'code';
        i += 1;
      } else if (ch === '\n') {
        out += '\n';
      }
    } else if (state === 'jsx_block') {
      if (ch === '*' && next === '/' && next2 === '}') {
        state = 'code';
        i += 2;
      } else if (ch === '\n') {
        out += '\n';
      }
    } else if (state === 'sq') {
      if (ch === '\\' && i + 1 < n) {
        out += ch + next;
        i += 1;
        continue;
      }
      out += ch;
      if (ch === "'" || ch === '\n') state = 'code';
    } else if (state === 'dq') {
      if (ch === '\\' && i + 1 < n) {
        out += ch + next;
        i += 1;
        continue;
      }
      out += ch;
      if (ch === '"' || ch === '\n') state = 'code';
    } else if (state === 'bt') {
      if (ch === '\\' && i + 1 < n) {
        out += ch + next;
        i += 1;
        continue;
      }
      out += ch;
      if (ch === '`') state = 'code';
    }
  }
  return out;
}

function lineNumberAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

/**
 * Finds the JSX opening tag name immediately enclosing `matchIndex` (scanning backward
 * past attributes and optional TypeScript generic type arguments like `<SegmentedControl<'dag' | 'cluster'>`).
 */
function findEnclosingJsxTagName(code: string, matchIndex: number): string | null {
  const windowStart = Math.max(0, matchIndex - 600);
  const snippet = code.slice(windowStart, matchIndex);
  // Find the last `<TagName` that starts a JSX element (not a closing `</Tag>` and not a generic type parameter)
  const tagRe = /<([A-Za-z][A-Za-z0-9._]*)(?:\s*<[^>{]*>)?(?=\s|$)/g;
  let lastTag: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(snippet)) !== null) {
    lastTag = m[1];
  }
  return lastTag;
}

// ─────────────────────────────────────────────────────────────────────────────
// V26-GOV-1: Contract C10 6 Mandatory Shared UI Primitives & Nested Portal Stack
// ─────────────────────────────────────────────────────────────────────────────

test('V26-GOV-1: C10 6 shared UI primitives, popover-stack, useRovingTabs & Z-index ladder exist', () => {
  const requiredFiles: Array<{ file: string; mustContain: string[] }> = [
    {
      file: 'src/lib/popover-stack.ts',
      mustContain: [
        'PopoverOwnerContext',
        'usePopoverEscapeStack',
        'useStackedAnchoredPopover',
        'FILTER_TRIGGER_ATTR',
        'data-sk-filter-trigger',
      ],
    },
    {
      file: 'src/hooks/useRovingTabs.ts',
      mustContain: ['useRovingTabs', 'resolveNextRovingTabId', 'ArrowLeft', 'ArrowRight'],
    },
    {
      file: 'src/components/ui/underline-tabs.tsx',
      mustContain: ['export function UnderlineTabs', 'role="tablist"', 'focus-visible:ring-2'],
    },
    {
      file: 'src/components/ui/workflow-stepper.tsx',
      mustContain: ['export function WorkflowStepper', 'role="tablist"', 'useRovingTabs'],
    },
    {
      file: 'src/components/ui/segmented-control.tsx',
      mustContain: ['export function SegmentedControl', "role?: 'radiogroup' | 'tablist'"],
    },
    {
      file: 'src/components/ui/unified-filter-trigger.tsx',
      mustContain: ['export function UnifiedFilterTrigger', 'data-sk-filter-trigger', 'focus-visible:ring-2'],
    },
    {
      file: 'src/components/ui/unified-filter-popover.tsx',
      mustContain: [
        'export function UnifiedFilterPopover',
        'export function FilterSection',
        'createPortal',
        'PopoverOwnerContext',
      ],
    },
    {
      file: 'src/components/ui/inline-collapsible-filter-bar.tsx',
      mustContain: [
        'export function InlineCollapsibleFilterBar',
        'PopoverOwnerContext',
        'usePopoverEscapeStack',
        'inert=',
        'UnifiedFilterTrigger',
      ],
    },
    {
      file: 'src/components/ui/searchable-multi-select.tsx',
      mustContain: ['useStackedAnchoredPopover', '--z-nested-popover', 'createPortal'],
    },
  ];

  for (const spec of requiredFiles) {
    assert.ok(fs.existsSync(path.join(REPO_ROOT, spec.file)), `Missing required C10 file: ${spec.file}`);
    const src = readRepoFile(spec.file);
    for (const needle of spec.mustContain) {
      assert.ok(src.includes(needle), `${spec.file} must contain "${needle}"`);
    }
  }

  // WorkflowStepper must have zero gray pill wrapper
  const stepperCode = stripComments(readRepoFile('src/components/ui/workflow-stepper.tsx'));
  assert.equal(
    stepperCode.includes('bg-surface-subtle p-0.5'),
    false,
    'WorkflowStepper must not wrap steps in a gray pill bg-surface-subtle p-0.5 container',
  );

  // Strict Z-index token ladder in tokens.css
  const tokens = readRepoFile('src/styles/tokens.css');
  for (const tokenDecl of [
    '--z-drawer: 40',
    '--z-filter-popover: 45',
    '--z-selection-bar: 46',
    '--z-nested-popover: 48',
    '--z-modal: 50',
  ]) {
    assert.ok(tokens.includes(tokenDecl), `src/styles/tokens.css must declare "${tokenDecl}"`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-GOV-2: Zero Wild `role="tablist"` Outside Primitives / Allowed Props
// ─────────────────────────────────────────────────────────────────────────────

test('V26-GOV-2: Zero wild role="tablist" outside C10 primitives (SegmentedControl role="tablist" prop allowed)', () => {
  const primitiveWhitelist = new Set([
    'src/components/ui/underline-tabs.tsx',
    'src/components/ui/workflow-stepper.tsx',
    'src/components/ui/segmented-control.tsx',
  ]);

  const files = [...walkSourceFiles('src/components'), ...walkSourceFiles('src/demo')];
  const violations: string[] = [];
  const tablistRe = /role\s*=\s*(?:"tablist"|'tablist'|\{\s*['"]tablist['"]\s*\})/g;

  for (const relPath of files) {
    if (primitiveWhitelist.has(relPath)) continue;
    const code = stripComments(readRepoFile(relPath));
    let m: RegExpExecArray | null;
    while ((m = tablistRe.exec(code)) !== null) {
      const enclosingTag = findEnclosingJsxTagName(code, m.index);
      // Passing role="tablist" into C10 <SegmentedControl> (e.g. ConceptGraph.tsx) is explicitly allowed per specs/03
      if (enclosingTag === 'SegmentedControl') continue;
      const line = lineNumberAt(code, m.index);
      violations.push(`${relPath}:${line} (tag: <${enclosingTag ?? 'unknown'}>)`);
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found wild role="tablist" outside C10 primitives:\n  - ${violations.join('\n  - ')}`,
  );

  // Positive adoption checks for every migrated tablist consumer across the repository
  const underlineTabsConsumers = [
    'src/components/shell/ContextDrawer.tsx',
    'src/components/shell/AppearanceDialog.tsx',
    'src/components/shell/ExportCenterDialog.tsx',
    'src/components/shell/ShortcutHelpDialog.tsx',
    'src/components/retention/ErrorNotebook.tsx',
    'src/components/retention/AnalyticsDashboard.tsx',
    'src/components/retention/flashcards/DeckSettingsDialog.tsx',
    'src/components/ai/AiPromptManagerDialog.tsx',
    'src/components/ai/AiMemoryDrawer.tsx',
    'src/components/ai/AiSettingsDialog.tsx',
    'src/components/study/ConceptAnnotationsPanel.tsx',
    'src/demo/AnalyticsDemoApp.tsx',
  ];
  for (const relPath of underlineTabsConsumers) {
    const code = stripComments(readRepoFile(relPath));
    assert.ok(
      code.includes('UnderlineTabs') && code.includes('<UnderlineTabs'),
      `${relPath} must adopt <UnderlineTabs> per C10`,
    );
  }

  const aiSettingsCode = stripComments(readRepoFile('src/components/ai/AiSettingsDialog.tsx'));
  assert.ok(
    aiSettingsCode.includes('WorkflowStepper') && aiSettingsCode.includes('<WorkflowStepper'),
    'AiSettingsDialog.tsx must adopt <WorkflowStepper> for its 5-step wizard',
  );

  const conceptGraphCode = stripComments(readRepoFile('src/components/study/ConceptGraph.tsx'));
  assert.ok(
    conceptGraphCode.includes('SegmentedControl') && conceptGraphCode.includes('<SegmentedControl'),
    'ConceptGraph.tsx must adopt <SegmentedControl role="tablist"> for graph-view-switcher',
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-GOV-3: All 5 Filter Entry Points Adopt UnifiedFilterTrigger (Zero Shell
//            Wrapper) & UnifiedFilterPopover / FilterSection
// ─────────────────────────────────────────────────────────────────────────────

test('V26-GOV-3: All 5 filter entry points adopt UnifiedFilterTrigger (zero outer pill wrapper) & C10 dual filter carriers', () => {
  const filterTriggerConsumers = [
    'src/components/shell/AppShell.tsx',
    'src/components/retention/CollectionsInlineFilterPanel.tsx',
    'src/components/study/GraphInlineFilterPanel.tsx',
    'src/components/retention/flashcards/FlashcardInlineFilterPanel.tsx',
    'src/components/study/ConceptAnnotationsPanel.tsx',
  ];

  // FlashcardSession, CollectionsView & ConceptGraph delegate filter entries cleanly to React.memo Carrier B panels
  const flashSessionCode = stripComments(readRepoFile('src/components/retention/FlashcardSession.tsx'));
  assert.ok(
    flashSessionCode.includes('FlashcardInlineFilterPanel') &&
      flashSessionCode.includes('<FlashcardInlineFilterPanel'),
    'src/components/retention/FlashcardSession.tsx must mount <FlashcardInlineFilterPanel>',
  );
  const collectionsCode = stripComments(readRepoFile('src/components/retention/CollectionsView.tsx'));
  assert.ok(
    collectionsCode.includes('CollectionsInlineFilterPanel') &&
      collectionsCode.includes('<CollectionsInlineFilterPanel'),
    'src/components/retention/CollectionsView.tsx must mount <CollectionsInlineFilterPanel>',
  );
  const graphCode = stripComments(readRepoFile('src/components/study/ConceptGraph.tsx'));
  assert.ok(
    graphCode.includes('GraphInlineFilterPanel') &&
      graphCode.includes('<GraphInlineFilterPanel'),
    'src/components/study/ConceptGraph.tsx must mount <GraphInlineFilterPanel>',
  );

  for (const relPath of filterTriggerConsumers) {
    const code = stripComments(readRepoFile(relPath));
    assert.ok(
      code.includes('UnifiedFilterTrigger') && code.includes('<UnifiedFilterTrigger'),
      `${relPath} must import and render <UnifiedFilterTrigger>`,
    );

    // Ensure no immediate parent wrapper puts a `bg-surface-subtle p-0.5` double shell around <UnifiedFilterTrigger
    const triggerRe = /<UnifiedFilterTrigger\b/g;
    let m: RegExpExecArray | null;
    while ((m = triggerRe.exec(code)) !== null) {
      const preceding = code.slice(Math.max(0, m.index - 220), m.index);
      const lastOpenDivIdx = preceding.lastIndexOf('<div');
      if (lastOpenDivIdx !== -1) {
        const wrapperSnippet = preceding.slice(lastOpenDivIdx);
        // Only flag if this div is still open (no closing `</div>` between `<div` and `<UnifiedFilterTrigger`)
        if (!wrapperSnippet.includes('</div>') && wrapperSnippet.includes('bg-surface-subtle p-0.5')) {
          const line = lineNumberAt(code, m.index);
          assert.fail(
            `${relPath}:${line} wraps <UnifiedFilterTrigger> in a forbidden bg-surface-subtle p-0.5 double-border shell`,
          );
        }
      }
    }
  }

  // Carrier A popover hosts must adopt <UnifiedFilterPopover> + <FilterSection>
  for (const relPath of [
    'src/components/study/ConceptFilterBar.tsx',
    'src/components/study/ConceptAnnotationsPanel.tsx',
  ]) {
    const code = stripComments(readRepoFile(relPath));
    assert.ok(
      code.includes('<UnifiedFilterPopover'),
      `${relPath} must render <UnifiedFilterPopover> (C10 Carrier A)`,
    );
    assert.ok(
      code.includes('<FilterSection'),
      `${relPath} must separate filter groups using <FilterSection> hairline dividers`,
    );
  }

  // Carrier B workbench hosts must adopt <InlineCollapsibleFilterBar> + <UnifiedFilterTrigger variant="inline-expand"> + <FilterSection>
  for (const carrierBPath of [
    'src/components/retention/flashcards/FlashcardInlineFilterPanel.tsx',
    'src/components/retention/CollectionsInlineFilterPanel.tsx',
    'src/components/study/GraphInlineFilterPanel.tsx',
  ]) {
    const inlinePanelCode = stripComments(readRepoFile(carrierBPath));
    assert.ok(
      inlinePanelCode.includes('<InlineCollapsibleFilterBar'),
      `${carrierBPath} must render <InlineCollapsibleFilterBar> (C10 Carrier B)`,
    );
    assert.ok(
      inlinePanelCode.includes('variant="inline-expand"'),
      `${carrierBPath} must use <UnifiedFilterTrigger variant="inline-expand">`,
    );
    assert.ok(
      inlinePanelCode.includes('<FilterSection'),
      `${carrierBPath} must separate filter groups using <FilterSection> hairline dividers`,
    );
  }

  // ConceptAnnotationsPanel specific governance: anchored popover + radio sort + zero stacked pill sliders
  const annCode = stripComments(readRepoFile('src/components/study/ConceptAnnotationsPanel.tsx'));
  assert.ok(annCode.includes('placement="anchored"'), 'ConceptAnnotationsPanel must use anchored UnifiedFilterPopover');
  assert.ok(annCode.includes('<FilterCheckbox'), 'ConceptAnnotationsPanel must use <FilterCheckbox> for origin/lang filters');
  assert.ok(
    /role\s*=\s*["']radio(?:group)?["']|type\s*=\s*["']radio["']/.test(annCode),
    'ConceptAnnotationsPanel sort order must use mutually exclusive radio controls (not checkboxes)',
  );
  assert.equal(
    annCode.includes('bg-surface-subtle p-0.5'),
    false,
    'ConceptAnnotationsPanel must not contain stacked bg-surface-subtle p-0.5 pill sliders',
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-GOV-4: FlashcardSession Zero Inline `shadow-sm` Filter Card & Zero Raw
//            5-Color Flag Pill Buttons / Wild Inline Flag Rows
// ─────────────────────────────────────────────────────────────────────────────

test('V26-GOV-4: FlashcardSession + FlashcardInlineFilterPanel ban shadow-sm filter cards & raw flag <button> rows', () => {
  const sessionCode = stripComments(readRepoFile('src/components/retention/FlashcardSession.tsx'));
  const inlinePanelCode = stripComments(
    readRepoFile('src/components/retention/flashcards/FlashcardInlineFilterPanel.tsx'),
  );
  const inlineBarPrimCode = stripComments(
    readRepoFile('src/components/ui/inline-collapsible-filter-bar.tsx'),
  );

  // 1. No legacy in-flow shadow-sm filter panel or floating popover on FlashcardSession
  assert.equal(
    sessionCode.includes('data-testid="flashcard-unified-filter-panel"'),
    false,
    'FlashcardSession must remove legacy in-flow flashcard-unified-filter-panel',
  );
  assert.equal(
    inlineBarPrimCode.includes('shadow-sm'),
    false,
    'InlineCollapsibleFilterBar outer container must stay clean 1px border without shadow-sm',
  );

  // Extract the <InlineCollapsibleFilterBar ...>...</InlineCollapsibleFilterBar> block and confirm zero shadow-sm nested cards
  const inlineMatch = inlinePanelCode.match(
    /<InlineCollapsibleFilterBar[\s\S]*?<\/InlineCollapsibleFilterBar>/,
  );
  assert.ok(
    inlineMatch,
    'FlashcardInlineFilterPanel must render <InlineCollapsibleFilterBar>...</InlineCollapsibleFilterBar>',
  );
  assert.equal(
    inlineMatch[0].includes('shadow-sm'),
    false,
    'FlashcardInlineFilterPanel InlineCollapsibleFilterBar must not embed nested shadow-sm filter cards',
  );

  // Also ensure no `filterPanelOpen && (<div ... shadow-sm` inline filter card remains anywhere in FlashcardSession
  const inlineFilterShadowRe = /filter(?:Panel|Popover|Bar)Open[\s\S]{0,240}shadow-sm/;
  assert.equal(
    inlineFilterShadowRe.test(sessionCode),
    false,
    'FlashcardSession must not render an inline shadow-sm filter container when filter panel is open',
  );

  // 2. Every (STUDY_COLORS|FLAG_COLORS).map(...) block in FlashcardInlineFilterPanel must render <FilterCheckbox>, never raw <button> pills
  const flagMapRe = /(?:STUDY_COLORS|FLAG_COLORS)\.map\s*\(/g;
  let match: RegExpExecArray | null;
  let flagMapCount = 0;
  while ((match = flagMapRe.exec(inlinePanelCode)) !== null) {
    flagMapCount++;
    const blockPreview = inlinePanelCode.slice(match.index, match.index + 900);
    assert.ok(
      blockPreview.includes('<FilterCheckbox'),
      `FlashcardInlineFilterPanel:${lineNumberAt(inlinePanelCode, match.index)} 5-color flag map must use <FilterCheckbox>`,
    );
    assert.equal(
      /<button\b/.test(blockPreview.slice(0, 500)),
      false,
      `FlashcardInlineFilterPanel:${lineNumberAt(inlinePanelCode, match.index)} must not hand-roll <button> flag pills inside 5-color map`,
    );
  }
  assert.ok(flagMapCount >= 1, 'FlashcardInlineFilterPanel must include the 5-color FilterCheckbox group');

  // 3. Card face / action bar must reuse shared <FlagPickerPopover> (no wild 5-color flag row)
  assert.ok(
    sessionCode.includes('FlagPickerPopover') && sessionCode.includes('<FlagPickerPopover'),
    'FlashcardSession must reuse shared <FlagPickerPopover> instead of a wild inline 5-color flag row',
  );

  // 4. Persistent cram curve protection toggle remains directly accessible in the collapsed filter bar
  assert.ok(
    inlinePanelCode.includes('data-testid="fsrs-cram-reschedule-toggle"') &&
      inlinePanelCode.includes('data-curve-protected='),
    'FlashcardInlineFilterPanel must retain persistent cram schedule protection toggle in collapsed bar',
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-GOV-5: B3 Effort Visual Slider Governance (Zero `∞` Button + 24px/20px)
// ─────────────────────────────────────────────────────────────────────────────

test('V26-GOV-5: effort-visual-slider.tsx enforces B3 ∞ removal and V48-7 30px/25px (+25%) track heights with 44px touch hit-area', () => {
  const raw = readRepoFile('src/components/ui/effort-visual-slider.tsx');
  const code = stripComments(raw);

  for (const forbidden of [
    'effort-slider-infinity-btn',
    'InfinityIcon',
    'resolveInfinityToggleTarget',
    '∞',
  ]) {
    assert.equal(
      code.includes(forbidden),
      false,
      `effort-visual-slider.tsx must not contain B3-removed symbol "${forbidden}"`,
    );
  }

  assert.ok(code.includes('h-[30px]'), 'effort-visual-slider.tsx must enforce 30px standard track height (+25%)');
  assert.ok(code.includes('h-[25px]'), 'effort-visual-slider.tsx must enforce 25px compact track height (+25%)');
  assert.ok(code.includes('compact ? 25 : 30'), 'effort-visual-slider.tsx must enforce flush 30px/25px full-height circular knob sizes');
  assert.ok(code.includes('min-h-[44px]'), 'effort-visual-slider.tsx must include >= 44px coarse-pointer hit area');
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-GOV-6: Single-Source Shortcut Governance (Zero Wild Digit1..0 / KeyF)
// ─────────────────────────────────────────────────────────────────────────────

test('V26-GOV-6: Zero wild Digit1..0 / KeyF shortcut listeners bypassing src/lib/shortcuts.ts', () => {
  // Allowed registry/constants/modal-local files:
  // - src/lib/shortcuts.ts: authoritative v2 shortcut registry & matcher
  // - src/lib/flags.ts: canonical FlagColor <-> Digit6..Digit0 mapping table
  // - src/components/study/FlagPickerPopover.tsx: Layer-1 modal-only capture via FLAG_META[color].keyCode
  const allowedShortcutCodeFiles = new Set([
    'src/lib/shortcuts.ts',
    'src/lib/flags.ts',
  ]);

  const srcFiles = walkSourceFiles('src');
  const wildViolations: string[] = [];
  const rawPhysicalKeyRe = /(?:\b(?:e|ev|event)\s*\.\s*code\b[\s\S]{0,60}(?:['"]Digit[0-9]['"]|['"]KeyF['"]|\/[^/\n]*Digit\[0-9\][^/\n]*\/))|(?:(?:['"]Digit[0-9]['"]|['"]KeyF['"])\s*===?\s*(?:e|ev|event)\s*\.\s*code\b)/g;
  const standaloneLiteralRe = /['"](?:Digit[0-9]|KeyF)['"]/g;

  for (const relPath of srcFiles) {
    if (allowedShortcutCodeFiles.has(relPath)) continue;
    const code = stripComments(readRepoFile(relPath));

    let m: RegExpExecArray | null;
    while ((m = rawPhysicalKeyRe.exec(code)) !== null) {
      wildViolations.push(`${relPath}:${lineNumberAt(code, m.index)} (${m[0].trim().slice(0, 60)})`);
    }
    while ((m = standaloneLiteralRe.exec(code)) !== null) {
      // Any hard-coded 'Digit0'..'Digit9' or 'KeyF' string literal outside shortcuts.ts / flags.ts is forbidden
      const line = lineNumberAt(code, m.index);
      const entry = `${relPath}:${line} (literal ${m[0]})`;
      if (!wildViolations.includes(entry)) {
        wildViolations.push(entry);
      }
    }
  }

  assert.deepEqual(
    wildViolations,
    [],
    `Found wild Digit0..9 / KeyF shortcut literals or listeners outside src/lib/shortcuts.ts & src/lib/flags.ts:\n  - ${wildViolations.join('\n  - ')}`,
  );

  // StudyContext must NOT register a duplicate global shortcut dispatcher (AppShell owns Layer-3 dispatch;
  // StudyContext only keeps layered Escape dismissal and passive markActive tracking)
  const studyContextCode = stripComments(readRepoFile('src/engine/study-context.tsx'));
  assert.equal(
    /\bmatchesShortcut(?:Action)?\s*\(|\bmatchFlagShortcutAction\s*\(/.test(studyContextCode),
    false,
    'src/engine/study-context.tsx must not dispatch global shortcuts (AppShell is the sole Layer-3 dispatcher)',
  );

  // Verify shortcuts.ts holds the v2 registry & popover shield
  const shortcutsCode = stripComments(readRepoFile('src/lib/shortcuts.ts'));
  for (const required of [
    'scholarkit:shortcuts:v2',
    'migrateShortcutBindingsV1ToV2',
    'matchFlagShortcutAction',
    'data-sk-popover',
  ]) {
    assert.ok(shortcutsCode.includes(required), `src/lib/shortcuts.ts must contain "${required}"`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-GOV-7: Demo Guided Tour, CSP-Safe Edge `/demo.html` Build & Gallery v1.5
// ─────────────────────────────────────────────────────────────────────────────

test('V26-GOV-7: AnalyticsDemoApp tour + CSP-safe edge /demo.html build + Component Gallery v1.6', () => {
  // 1. AnalyticsDemoApp plain-language 1-to-1 tour wired to AnalyticsDashboard.focusSection
  const demoCode = stripComments(readRepoFile('src/demo/AnalyticsDemoApp.tsx'));
  assert.ok(demoCode.includes('<UnderlineTabs'), 'AnalyticsDemoApp must use <UnderlineTabs> for top showcase tabs');
  assert.ok(demoCode.includes('focusSection={focusSection}'), 'AnalyticsDemoApp must wire focusSection to AnalyticsDashboard');
  for (const anchor of [
    'obj-sub-matrix',
    'transitions-stamina',
    'blindspots-flags',
    'priority-board',
  ]) {
    assert.ok(demoCode.includes(`'${anchor}'`), `AnalyticsDemoApp tour must wire anchor "${anchor}"`);
  }
  for (const leakedCodeName of ['Phase 3', 'T4', 'D1–D6', 'D1-D6']) {
    assert.equal(
      demoCode.includes(leakedCodeName),
      false,
      `AnalyticsDemoApp must not expose internal engineering codename "${leakedCodeName}" in student-facing UI`,
    );
  }

  // 2. Vite config, static CSP-safe favicon & package.json edge demo build (zero viteSingleFile in Studio/Edge config)
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'public/favicon.svg')), 'public/favicon.svg must exist to prevent /favicon.ico 404 console errors');
  assert.ok(readRepoFile('index.html').includes('href="/favicon.svg"'), 'index.html must reference /favicon.svg');
  assert.ok(readRepoFile('demo-analytics.html').includes('href="/favicon.svg"'), 'demo-analytics.html must reference /favicon.svg');

  const viteConfig = stripComments(readRepoFile('vite.config.ts'));
  assert.ok(viteConfig.includes('demo-analytics.html'), 'vite.config.ts must include demo-analytics.html entry');
  assert.ok(viteConfig.includes("'demo.html'"), 'vite.config.ts must emit CSP-safe demo.html');
  assert.ok(viteConfig.includes('CSP violation'), 'vite.config.ts must fail build if inline <script> slips into edge HTML');
  assert.equal(viteConfig.includes('viteSingleFile'), false, 'vite.config.ts must not inline JS via viteSingleFile');

  const pkg = JSON.parse(readRepoFile('package.json')) as { scripts?: Record<string, string> };
  assert.ok(pkg.scripts?.['build:demo'], 'package.json must define build:demo');
  assert.ok(pkg.scripts?.['build:demo:edge'], 'package.json must define build:demo:edge');
  assert.ok(pkg.scripts?.['build:demo:offline'], 'package.json must define build:demo:offline');

  // 3. Component Gallery v1.6 (strictly preserving v1.5 + v1.4 history + C9 + C10 dual carriers + v4.8 primitives)
  const gallery = readRepoFile('docs/component-gallery-and-business-dictionary.md');
  for (const required of [
    'v1.6',
    'v1.5',
    'v1.4',
    '| **C7** |',
    '| **C9** |',
    '| **C10** |',
    '<UnderlineTabs>',
    '<WorkflowStepper>',
    '<SegmentedControl>',
    '<UnifiedFilterTrigger>',
    '<UnifiedFilterPopover>',
    '<InlineCollapsibleFilterBar>',
    '<FlashcardInlineFilterPanel>',
    '<SearchableMultiSelect>',
    '<ColorLegendEditorDialog>',
    '<ClozeStudioModal>',
    'StudyColor',
    'kb_search',
    'kb_read',
    'DateFilterSortBar.tsx',
    'tests/v26-component-governance.test.ts',
  ]) {
    assert.ok(gallery.includes(required), `Component gallery v1.6 must document "${required}"`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-GOV-8: Unified 5-Color `STUDY_COLORS` Order, `AnnotationUnderlineColor`
//            Type Narrowing & Ban on Official Preset Color Semantics
// ─────────────────────────────────────────────────────────────────────────────

test('V26-GOV-8: Unified 5-color STUDY_COLORS order, narrowed AnnotationUnderlineColor & zero official preset color semantics', () => {
  // 1. Canonical 5-color order across annotation-colors, flags, and text-highlights
  const canonicalOrder = ['red', 'yellow', 'green', 'blue', 'purple'];
  assert.deepEqual([...STUDY_COLORS], canonicalOrder, 'STUDY_COLORS must be strictly red -> yellow -> green -> blue -> purple');
  assert.deepEqual([...FLAG_COLORS], canonicalOrder, 'FLAG_COLORS must match STUDY_COLORS');
  assert.deepEqual([...TEXT_HIGHLIGHT_COLORS], canonicalOrder, 'TEXT_HIGHLIGHT_COLORS must match STUDY_COLORS');

  // 2. Wave 3 type narrowing in src/engine/db.ts (zero transitional 'violet' | 'rose' union left)
  const dbCode = stripComments(readRepoFile('src/engine/db.ts'));
  assert.ok(
    /export\s+type\s+AnnotationUnderlineColor\s*=\s*StudyColor\s*;/.test(dbCode),
    'src/engine/db.ts must narrow AnnotationUnderlineColor strictly to StudyColor',
  );

  // 3. Scan all UI components, demo, i18n, and color modules for banned official preset color semantics
  //    (respecting the explicit false-positive whitelist in specs/06 §三: SvgCharts heatmap palette & appearance Nord description)
  const bannedPresetSemantics: ReadonlyArray<{
    label: string;
    re: RegExp;
    whitelistFiles?: ReadonlySet<string>;
  }> = [
    { label: '重点高亮', re: /重点高亮/ },
    { label: '掌握高亮', re: /掌握高亮/ },
    { label: '笔记要点', re: /笔记要点/ },
    { label: 'AI 精讲', re: /AI\s*精讲/ },
    { label: '易错警示', re: /易错警示/ },
    { label: '星海蓝', re: /星海蓝/ },
    {
      label: '紫罗兰',
      re: /紫罗兰/,
      whitelistFiles: new Set(['src/components/charts/SvgCharts.tsx', 'src/lib/appearance.ts']),
    },
    { label: '绯红', re: /绯红/ },
    { label: 'Blue · Note', re: /Blue\s*·\s*Note/i },
    { label: 'Violet · AI Insight', re: /Violet\s*·\s*AI\s*Insight/i },
    { label: 'Rose · Pitfall', re: /Rose\s*·\s*Pitfall/i },
    { label: 'AI Insight', re: /\bAI\s+Insight\b/i },
    { label: 'Exam Trap', re: /\bExam\s+Trap\b/i },
    { label: 'AI Deep Dive', re: /\bAI\s+Deep\s+Dive\b/i },
  ];

  const targetFiles = [
    ...walkSourceFiles('src/components'),
    ...walkSourceFiles('src/demo'),
    'src/lib/i18n.ts',
    'src/lib/annotation-colors.ts',
    'src/lib/flags.ts',
    'src/lib/text-highlights.ts',
    'src/components/ai/tutor/useAiTutorController.ts',
  ];
  const uniqueTargetFiles = Array.from(new Set(targetFiles)).sort();

  const semanticViolations: string[] = [];
  for (const relPath of uniqueTargetFiles) {
    const code = stripComments(readRepoFile(relPath));
    for (const rule of bannedPresetSemantics) {
      if (rule.whitelistFiles?.has(relPath)) continue;
      const m = rule.re.exec(code);
      if (m) {
        const line = lineNumberAt(code, m.index);
        semanticViolations.push(`${relPath}:${line} (banned preset color semantic "${rule.label}")`);
      }
    }
  }

  assert.deepEqual(
    semanticViolations,
    [],
    `Found banned official preset color semantics in UI / i18n:\n  - ${semanticViolations.join('\n  - ')}`,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-GOV-9: v4.8.1 Hotfix Governance Guards (Zero Hover Cloze X, Zero Emoji
//            Bubble, Zero Duplicate Palette/Graph-Sidebar Controls, Review
//            Settings Naming & Gallery v1.7)
// ─────────────────────────────────────────────────────────────────────────────

test('V26-GOV-9: v4.8.1 regression governance guards (cloze hover x, emoji bubble, duplicate controls, naming, gallery v1.7)', () => {
  const richHtmlCode = stripComments(readRepoFile('src/components/study/RichHtml.tsx'));
  const textDecoCode = stripComments(readRepoFile('src/lib/text-decorations.ts'));
  assert.equal(
    richHtmlCode.includes('sk-cloze-dismiss-btn') ||
      textDecoCode.includes("className = 'sk-cloze-dismiss-btn'") ||
      textDecoCode.includes('classList.add(\'sk-cloze-dismiss-btn\')'),
    false,
    'Hover cloze dismiss button (.sk-cloze-dismiss-btn) must never be created or mounted',
  );
  assert.equal(
    textDecoCode.includes('💬'),
    false,
    'Annotation inline bubble must use pure CSS paper-ink outline instead of 💬 emoji',
  );

  const annCode = stripComments(readRepoFile('src/components/study/ConceptAnnotationsPanel.tsx'));
  const annPaletteMatches = annCode.match(/<Palette\b/g) ?? [];
  assert.ok(
    annPaletteMatches.length <= 1,
    `ConceptAnnotationsPanel must keep at most 1 single-entry <Palette> trigger, found ${annPaletteMatches.length}`,
  );
  const flagPopoverCode = stripComments(readRepoFile('src/components/study/FlagPickerPopover.tsx'));
  assert.ok(
    flagPopoverCode.includes('!showFirstTimeHint') ||
      (flagPopoverCode.match(/<Palette\b/g) ?? []).length <= 2,
    'FlagPickerPopover must keep header Palette and first-time hint mutually exclusive (at most 1 visible at once)',
  );

  const bubbleCode = stripComments(readRepoFile('src/components/study/SemanticBubbleGraph.tsx'));
  for (const bannedTestId of [
    'bubble-ranking-search',
    'bubble-hide-low-importance-btn',
    'bubble-ranking-group-select',
    'bubble-ranking-reset-btn',
  ]) {
    assert.equal(
      bubbleCode.includes(bannedTestId),
      false,
      `SemanticBubbleGraph must not reintroduce duplicate sidebar filter "${bannedTestId}"`,
    );
  }

  for (const relPath of [
    'src/components/retention/FlashcardSession.tsx',
    'src/components/retention/flashcards/DeckSettingsDialog.tsx',
  ]) {
    const code = stripComments(readRepoFile(relPath));
    assert.equal(code.includes('牌组设置'), false, `${relPath} must use 复习设置 instead of 牌组设置`);
    assert.equal(code.includes('Deck Options'), false, `${relPath} must use Review Settings instead of Deck Options`);
  }

  const gallery = readRepoFile('docs/component-gallery-and-business-dictionary.md');
  for (const token of [
    'v1.7',
    'v1.6',
    'v1.5',
    'v1.4',
    '<PageInfoButton>',
    '<DrawerQuestionPreview>',
    'CollectionsInlineFilterPanel',
    'GraphInlineFilterPanel',
  ]) {
    assert.ok(gallery.includes(token), `Component gallery v1.7 must include "${token}"`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// V26-GOV-10: v4.8.12 Rule 22 Exam Workbench & QuestionCard Governance Traps
// ─────────────────────────────────────────────────────────────────────────────

test('V26-GOV-10: Rule 22 catches standalone timer, raw Flag, SegmentedControl confidence, 45_000 cutoff & legacy scratchpad dialog', () => {
  // Positive live-repo check: zero violations across entire repository
  const liveResult = auditUiConsistency();
  assert.equal(
    liveResult.status,
    'ok',
    `Live repo must have 0 audit:ui violations, found:\n${liveResult.violations.join('\n')}`,
  );

  // Negative synthetic traps for ExamWorkbench.tsx
  const badWorkbench = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/exam/ExamWorkbench.tsx',
        content: `
          export function ExamWorkbench() {
            const idle = now - last <= 45_000;
            return (
              <div>
                <StudyFocusTimerBadge />
                <Flag className="h-3.5 w-3.5" />
                <span>标旗 (F)</span>
                <Dialog open={scratchpadOpen} />
              </div>
            );
          }
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(badWorkbench.status, 'fail');
  assert.ok(badWorkbench.violations.some((v) => v.includes('StudyFocusTimerBadge')));
  assert.ok(badWorkbench.violations.some((v) => v.includes('<Flag>')));
  assert.ok(badWorkbench.violations.some((v) => v.includes('标旗')));
  assert.ok(badWorkbench.violations.some((v) => v.includes('45_000')));
  assert.ok(badWorkbench.violations.some((v) => v.includes('scratchpadOpen')));
  assert.ok(badWorkbench.violations.some((v) => v.includes('GlobalPreferencesCluster')));
  assert.ok(badWorkbench.violations.some((v) => v.includes('FloatingCalculatorWindow')));

  // Negative synthetic traps for QuestionCard.tsx
  const badCard = auditUiConsistencyFromEntries(
    [
      {
        relPath: 'src/components/exam/QuestionCard.tsx',
        content: `
          export function QuestionCard() {
            return (
              <div>
                <SegmentedControl value={response.confidence} options={[]} onChange={() => {}} />
                <Flag className="h-3.5 w-3.5" />
                <span>已标旗</span>
              </div>
            );
          }
        `,
      },
    ],
    { checkRequiredFiles: false },
  );
  assert.equal(badCard.status, 'fail');
  assert.ok(badCard.violations.some((v) => v.includes('SegmentedControl')));
  assert.ok(badCard.violations.some((v) => v.includes('<Flag>')));
  assert.ok(badCard.violations.some((v) => v.includes('已标旗')));
});
