import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  FLAG_COLORS,
  FLAG_COLOR_TO_KEY_CODE,
  FLAG_DIGIT_TO_COLOR,
  FLAG_META,
  formatFlagFeedbackText,
} from '@/lib/flags';
import {
  SHORTCUTS_STORAGE_KEY,
  SHORTCUTS_STORAGE_KEY_V1,
  SHORTCUT_DEFINITIONS,
  SHORTCUT_GROUPS,
  findShortcutConflicts,
  getDefaultShortcutBindings,
  isShortcutBlockedTarget,
  loadShortcutBindings,
  matchFlagShortcutAction,
  matchesShortcutAction,
  migrateShortcutBindingsV1ToV2,
  scopesOverlap,
} from '@/lib/shortcuts';
import {
  DESKTOP_MENU_WIDTH,
  PRIMARY_AI_QUICK_ACTION_LIMIT,
  buildSelectionAiSeed,
  computeSelectionMenuPosition,
  computeSmartSelectionPosition,
  findOverlappingExcerptAnnotations,
  resolveSelectionContextGuard,
  resolveSelectionMenuMode,
} from '@/components/ai/SelectionAskBar';
import { STUDY_COLORS, formatStudyColorTooltip, createEmptyStudyColorLegends } from '@/lib/annotation-colors';
import type { ConceptAnnotationRecord } from '@/engine/db';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function withMockLocalStorage(fn: (storage: Storage) => void): void {
  const storage = createMemoryStorage();
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
  try {
    fn(storage);
  } finally {
    if (prevDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. B4: 1–5 Mastery & 6–0 Five-Color Flags Zero-Conflict Ergonomics
// ─────────────────────────────────────────────────────────────────────────────

test('V26-1: B4 flags.ts 6–0 sync, top-row 1–5/6–0 zero conflicts, Ctrl/Cmd+S guard & 5 exam options', () => {
  // flags.ts synced to top-row 6–0
  assert.deepEqual(
    FLAG_COLORS.map((c) => FLAG_META[c].keyDigit),
    ['6', '7', '8', '9', '0'],
  );
  assert.equal(FLAG_META.red.keyDigit, '6');
  assert.equal(FLAG_META.purple.keyDigit, '0');
  assert.equal(FLAG_DIGIT_TO_COLOR['6'], 'red');
  assert.equal(FLAG_DIGIT_TO_COLOR['0'], 'purple');
  assert.equal(FLAG_COLOR_TO_KEY_CODE.purple, 'Digit0');

  // Bilingual micro-toast feedback copy
  assert.equal(formatFlagFeedbackText(null, 'red', 'zh-CN'), '已标红旗（再按 6 取消）');
  assert.equal(
    formatFlagFeedbackText('red', 'purple', 'zh-CN'),
    '已切换紫旗（按 ⌫ 或再按 0 取消）',
  );
  assert.equal(formatFlagFeedbackText('purple', null, 'zh-CN'), '已清除标旗');
  assert.equal(formatFlagFeedbackText(null, 'blue', 'en'), 'Flagged Blue (press 9 again to clear)');
  assert.equal(formatFlagFeedbackText('blue', null, 'en'), 'Flag cleared');

  // Full v2 registry zero conflict across all 50 definitions
  const defaults = getDefaultShortcutBindings();
  for (const def of SHORTCUT_DEFINITIONS) {
    assert.deepEqual(
      findShortcutConflicts(def.id, defaults[def.id], defaults),
      [],
      `Default ${def.id} (${defaults[def.id]}) must have zero conflicts`,
    );
  }

  // Single-source derived SHORTCUT_GROUPS never drifts from SHORTCUT_DEFINITIONS
  assert.equal(SHORTCUT_GROUPS.length, 3);
  assert.equal(
    SHORTCUT_GROUPS.reduce((sum, g) => sum + g.items.length, 0),
    SHORTCUT_DEFINITIONS.length,
  );

  // Module & Flashcards 6–0 direct flag routing via shared helper
  assert.equal(matchFlagShortcutAction({ code: 'Digit6' }, 'module', defaults), 'red');
  assert.equal(matchFlagShortcutAction({ code: 'Digit7' }, 'module', defaults), 'yellow');
  assert.equal(matchFlagShortcutAction({ code: 'Digit8' }, 'module', defaults), 'green');
  assert.equal(matchFlagShortcutAction({ code: 'Digit9' }, 'module', defaults), 'blue');
  assert.equal(matchFlagShortcutAction({ code: 'Digit0' }, 'module', defaults), 'purple');
  assert.equal(matchFlagShortcutAction({ code: 'Digit1' }, 'module', defaults), null);
  assert.equal(matchFlagShortcutAction({ code: 'Digit0' }, 'flashcards', defaults), 'purple');

  // Ctrl/Cmd+S browser save hotkey MUST NEVER trigger S star bookmark
  assert.equal(matchesShortcutAction({ code: 'KeyS', key: 's' }, 'card-bookmark', defaults), true);
  assert.equal(
    matchesShortcutAction({ code: 'KeyS', key: 's', ctrlKey: true }, 'card-bookmark', defaults),
    false,
  );
  assert.equal(
    matchesShortcutAction({ code: 'KeyS', key: 's', metaKey: true }, 'card-bookmark', defaults),
    false,
  );
  assert.equal(
    matchesShortcutAction({ code: 'KeyS', key: 's', ctrlKey: true }, 'flashcard-bookmark', defaults),
    false,
  );

  // Exam preserves all 5 options (1–5 and A–E) while 6–0 / Shift+F stay silent
  for (let i = 1; i <= 5; i++) {
    const id = `exam-option-${i}` as const;
    const letter = String.fromCharCode(64 + i); // A..E
    assert.equal(matchesShortcutAction({ code: `Digit${i}` }, id, defaults), true);
    assert.equal(matchesShortcutAction({ code: `Key${letter}` }, id, defaults), true);
  }

  // Secondary alias yields automatically when user binds another overlapping action to that combo
  const customWithModB = { ...defaults, 'open-export-center': 'Mod+KeyB' };
  assert.equal(
    matchesShortcutAction({ code: 'KeyB', ctrlKey: true }, 'toggle-left-sidebar', customWithModB),
    false,
    'Secondary alias Mod+KeyB must yield when another global action claims Mod+KeyB',
  );
  assert.equal(
    matchesShortcutAction({ code: 'BracketLeft' }, 'toggle-left-sidebar', customWithModB),
    true,
  );

  // filterable <-> flashcards overlap enabled for unified `\` filter popover
  assert.equal(scopesOverlap('filterable', 'flashcards'), true);
  assert.equal(scopesOverlap('flashcards', 'filterable'), true);
  assert.equal(scopesOverlap('filterable', 'exam'), false);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. B4: Deterministic v1 -> v2 Migration & Hardened isShortcutBlockedTarget
// ─────────────────────────────────────────────────────────────────────────────

test('V26-2: B4 deterministic v1->v2 migration & hardened isShortcutBlockedTarget', () => {
  // User customized card-bookmark to KeyM (non-default) -> preserved;
  // legacy default KeyB -> smoothly adopts KeyS;
  // conflict with new 6–0 / Shift+F -> pruned back to v2 default.
  const migratedCustom = migrateShortcutBindingsV1ToV2({
    'card-bookmark': 'KeyM',
    'card-note': 'Digit8', // conflicts with card-flag-green
    'card-ask-ai': 'Shift+KeyF', // conflicts with card-flag-picker
    'toggle-ai-tutor': 'Alt+KeyQ', // zero conflict -> preserved
    'close-layer': 'KeyX', // non-customizable -> ignored
  });
  assert.equal(migratedCustom['card-bookmark'], 'KeyM');
  assert.equal(migratedCustom['card-note'], 'KeyN');
  assert.equal(migratedCustom['card-ask-ai'], 'KeyA');
  assert.equal(migratedCustom['toggle-ai-tutor'], 'Alt+KeyQ');
  assert.equal(migratedCustom['close-layer'], 'Escape');

  withMockLocalStorage((storage) => {
    storage.setItem(
      SHORTCUTS_STORAGE_KEY_V1,
      JSON.stringify({
        'card-bookmark': 'KeyB',
        'toggle-cloze': 'Alt+KeyW',
        'card-next': 'Digit0', // conflicts with card-flag-purple -> pruned
      }),
    );
    const loaded = loadShortcutBindings();
    assert.equal(loaded['card-bookmark'], 'KeyS');
    assert.equal(loaded['toggle-cloze'], 'Alt+KeyW');
    assert.equal(loaded['card-next'], 'KeyJ');
    const persistedV2 = storage.getItem(SHORTCUTS_STORAGE_KEY);
    assert.ok(persistedV2 !== null, 'Migration must persist v2 storage key once');
    assert.ok(persistedV2.includes('"toggle-cloze":"Alt+KeyW"'));
    assert.ok(!persistedV2.includes('card-bookmark'));
  });

  // Hardened isShortcutBlockedTarget: blocks ANY [data-sk-popover="true"], ARIA inputs & blockModifierKeys
  const plainTarget = {
    tagName: 'DIV',
    isContentEditable: false,
    getAttribute: () => null,
    closest: () => null,
  };
  const anyPopoverDoc = {
    querySelector: (sel: string) => (sel === '[data-sk-popover="true"]' ? {} : null),
  };
  assert.equal(isShortcutBlockedTarget({ target: plainTarget }, { documentRef: anyPopoverDoc }), true);
  assert.equal(
    isShortcutBlockedTarget(
      { target: plainTarget },
      { allowWhenPopoverOpen: true, documentRef: anyPopoverDoc },
    ),
    false,
  );
  assert.equal(
    isShortcutBlockedTarget(
      { target: plainTarget, ctrlKey: true },
      { blockModifierKeys: true, documentRef: { querySelector: () => null } },
    ),
    true,
  );
  assert.equal(
    isShortcutBlockedTarget(
      {
        target: {
          tagName: 'SPAN',
          closest: (sel: string) => (sel.includes('role="combobox"') ? {} : null),
        },
      },
      { documentRef: { querySelector: () => null } },
    ),
    true,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. B1: SelectionAskBar Non-Concept Guard, Overlap Recolor, B12 Seed & Positioning
// ─────────────────────────────────────────────────────────────────────────────

test('V26-3: B1 non-concept guard, exact single-overlap recolor, selectionAnchors forwarding & positioning', () => {
  // 1. Non-concept area guard (EGM E9): exam & intro NEVER pollute concept 1
  const conceptGuard = resolveSelectionContextGuard({
    conceptId: 'c-2pl',
    hasValidConcept: true,
  });
  assert.equal(conceptGuard.canAnnotateExcerpt, true);
  assert.equal(conceptGuard.showHighlightBar, true);
  assert.equal(conceptGuard.clozeConceptId, 'c-2pl');

  const examGuard = resolveSelectionContextGuard({
    questionId: 'q-1',
    examId: 'exam-midterm',
    hasValidConcept: false,
  });
  assert.equal(examGuard.canAnnotateExcerpt, false);
  assert.equal(examGuard.showHighlightBar, false);
  assert.equal(examGuard.clozeConceptId, undefined);
  assert.equal(examGuard.isExamContext, true);

  const introGuard = resolveSelectionContextGuard({
    hasValidConcept: false,
  });
  assert.equal(introGuard.canAnnotateExcerpt, false);
  assert.equal(introGuard.showHighlightBar, true);
  assert.equal(introGuard.clozeConceptId, undefined);

  // 2. Overlap recolor boundary: ONLY exact 1 overlapping excerpt annotation triggers direct recolor
  const baseAnns: ConceptAnnotationRecord[] = [
    {
      id: 'ann-concept',
      scope: 'concept',
      kind: 'note',
      origin: 'user',
      answerExcerpt: 'Whole card note',
      createdAt: '2026-05-01T10:00:00Z',
    },
    {
      id: 'ann-1',
      scope: 'excerpt',
      kind: 'note',
      origin: 'user',
      quote: 'Two-Phase Locking prevents dirty reads',
      underlineColor: 'blue',
      answerExcerpt: 'Note 1',
      createdAt: '2026-05-01T10:01:00Z',
    },
    {
      id: 'ann-2',
      scope: 'excerpt',
      kind: 'ai_qa',
      origin: 'ai',
      quote: 'Two-Phase Locking',
      underlineColor: 'purple',
      answerExcerpt: 'Note 2',
      createdAt: '2026-05-01T10:02:00Z',
    },
  ];
  assert.equal(
    findOverlappingExcerptAnnotations(baseAnns, 'unrelated phrase').singleRecolorTarget,
    null,
  );
  assert.equal(
    findOverlappingExcerptAnnotations(baseAnns, 'prevents dirty reads').singleRecolorTarget?.id,
    'ann-1',
    'Exactly 1 overlapping excerpt annotation should enable direct dot recolor',
  );
  const multiOverlap = findOverlappingExcerptAnnotations(baseAnns, 'Two-Phase Locking');
  assert.equal(multiOverlap.matches.length, 2);
  assert.equal(
    multiOverlap.singleRecolorTarget,
    null,
    '>=2 overlapping excerpt annotations must NEVER silently mutate an existing note',
  );

  // 3. B12 AiContextSeed forwarding of selectionAnchors & anchorLang
  const seed = buildSelectionAiSeed(
    {
      text: 'Strict 2PL releases locks only at commit.',
      anchors: [
        {
          lang: 'en',
          quote: 'Strict 2PL releases locks only at commit.',
          prefixContext: 'In practice, ',
          suffixContext: ' This avoids cascading aborts.',
        },
      ],
      primaryLang: 'en',
      conceptId: 'c-2pl',
      sourceLabel: 'Two-Phase Locking',
    },
    { promptPreset: 'Explain clearly' },
  );
  assert.equal(seed.selectedText, 'Strict 2PL releases locks only at commit.');
  assert.equal(seed.anchorLang, 'en');
  assert.equal(seed.selectionAnchors?.length, 1);
  assert.equal(seed.selectionAnchors?.[0].prefixContext, 'In practice, ');
  assert.equal(seed.autoSubmit, false);

  // 4. Smart 4-tier positioning math: below (+10), flips above near bottom, side-docks tall selections, denoises stale pointerX & enforces 5 direct AI actions
  assert.equal(DESKTOP_MENU_WIDTH, 296);
  assert.equal(PRIMARY_AI_QUICK_ACTION_LIMIT, 4, '1 Ask AI + 4 quick actions = 5 directly visible AI actions');
  assert.deepEqual(STUDY_COLORS, ['red', 'yellow', 'green', 'blue', 'purple']);
  assert.equal(
    formatStudyColorTooltip('underline', 'purple', createEmptyStudyColorLegends(), 'zh-CN'),
    '紫色画线',
  );
  assert.equal(
    resolveSelectionMenuMode({ viewportWidth: 820, isCoarsePointer: true }),
    'tablet',
  );

  const posBelow = computeSelectionMenuPosition({
    firstRect: { left: 200, right: 420, top: 180, bottom: 200, width: 220, height: 20 },
    lastRect: { left: 200, right: 350, top: 204, bottom: 224, width: 150, height: 20 },
    pointerX: 340,
    menuWidth: DESKTOP_MENU_WIDTH,
    menuHeight: 248,
    viewportWidth: 1440,
    viewportHeight: 900,
    rightLimit: 1020,
  });
  assert.equal(posBelow.placement, 'below');
  assert.equal(posBelow.top, 234); // lastRect.bottom (224) + SMART_VERTICAL_GAP (10)
  // Valid pointerX (340 within [200-32, 420+32]): anchorX = 0.6*340 + 0.4*275 = 314 -> 314 - 296/2 = 166
  assert.equal(posBelow.left, 166);

  // Stale pointerX outside [boundingRect.left - 32, boundingRect.right + 32] must denoise directly to selCenterX
  const posStalePointer = computeSmartSelectionPosition({
    firstRect: { left: 400, right: 600, top: 180, bottom: 200, width: 200, height: 20 },
    lastRect: { left: 400, right: 600, top: 180, bottom: 200, width: 200, height: 20 },
    pointerX: 50, // stale pointer far to the left
    menuWidth: DESKTOP_MENU_WIDTH,
    menuHeight: 248,
    viewportWidth: 1440,
    viewportHeight: 900,
    leftLimit: 256,
    rightLimit: 1180,
  });
  assert.equal(posStalePointer.left, Math.round(500 - DESKTOP_MENU_WIDTH / 2)); // selCenterX (500) - 148 = 352

  const posFlipped = computeSelectionMenuPosition({
    firstRect: { left: 860, right: 980, top: 720, bottom: 740, width: 120, height: 20 },
    lastRect: { left: 860, right: 980, top: 744, bottom: 764, width: 120, height: 20 },
    pointerX: 960,
    menuWidth: DESKTOP_MENU_WIDTH,
    menuHeight: 248,
    viewportWidth: 1440,
    viewportHeight: 900,
    rightLimit: 1000,
  });
  assert.equal(posFlipped.placement, 'above');
  assert.ok(posFlipped.top <= 720 - 248 - 10, 'Should flip above firstRect when bottom space is tight');
  assert.ok(
    posFlipped.left + DESKTOP_MENU_WIDTH <= 1000 - 12,
    'Menu right edge must stay clamped inside drawer rightLimit',
  );

  // Tall cross-screen selection (>60% viewportHeight) must side-dock rather than pasting over middle of text
  const posSide = computeSmartSelectionPosition({
    boundingRect: { left: 320, right: 720, top: 60, bottom: 820, width: 400, height: 760 },
    firstRect: { left: 320, right: 720, top: 60, bottom: 84, width: 400, height: 24 },
    lastRect: { left: 320, right: 640, top: 796, bottom: 820, width: 320, height: 24 },
    pointerX: 620,
    menuWidth: DESKTOP_MENU_WIDTH,
    menuHeight: 248,
    viewportWidth: 1440,
    viewportHeight: 900,
    leftLimit: 256,
    rightLimit: 1180,
  });
  assert.equal(posSide.placement, 'side');
  assert.equal(posSide.side, 'right');
  assert.equal(posSide.left, 732); // boundingRect.right (720) + 12
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Static Wiring & Regression Contracts across B1 + B4 Components
// ─────────────────────────────────────────────────────────────────────────────

test('V26-4: B1 + B4 component wiring contracts (SelectionAskBar, FlagPicker, ShortcutHelp, Exam/Module/Card)', () => {
  const askBarSrc = readSrc('src/components/ai/SelectionAskBar.tsx');
  assert.equal(
    askBarSrc.includes('resolveFallbackConceptId'),
    false,
    'SelectionAskBar must remove resolveFallbackConceptId fallback pollution (EGM E9)',
  );
  assert.ok(askBarSrc.includes('data-sk-popover="true"'));
  assert.ok(askBarSrc.includes('data-sk-modal-keys="true"'));
  assert.ok(askBarSrc.includes('z-[var(--z-selection-bar)]'));
  assert.ok(askBarSrc.includes('openCommandSearch'));
  assert.ok(askBarSrc.includes('selection-search-notes'));
  assert.ok(askBarSrc.includes('selection-highlight-bar'));
  assert.ok(askBarSrc.includes('selection-remove-highlight'));
  assert.ok(askBarSrc.includes('selectionAnchors'));
  assert.ok(askBarSrc.includes('anchorLang'));
  assert.ok(askBarSrc.includes('visualViewport'));
  assert.ok(askBarSrc.includes('ResizeObserver'));
  assert.ok(askBarSrc.includes('quickNoteOpenRef'));
  assert.ok(askBarSrc.includes('<textarea'));
  assert.ok(askBarSrc.includes("closest('input, textarea, select, [contenteditable=\"true\"]')"));

  const flagPopoverSrc = readSrc('src/components/study/FlagPickerPopover.tsx');
  assert.ok(flagPopoverSrc.includes('data-sk-popover="true"'));
  assert.ok(flagPopoverSrc.includes('data-sk-modal-keys="true"'));
  assert.ok(flagPopoverSrc.includes('flags.pickerShortcutHint'));
  assert.ok(flagPopoverSrc.includes('FLAG_COLOR_TO_KEY_CODE'));
  assert.ok(flagPopoverSrc.includes('FlagMicroToastHost'));
  assert.ok(flagPopoverSrc.includes('notifyFlagFeedback'));
  assert.equal(flagPopoverSrc.includes("e.key === '0'"), false, '0 must select purple, not clear');

  const helpDialogSrc = readSrc('src/components/shell/ShortcutHelpDialog.tsx');
  assert.ok(helpDialogSrc.includes('UnderlineTabs'));
  assert.ok(helpDialogSrc.includes('shortcut-number-row-legend'));
  assert.ok(helpDialogSrc.includes('SHORTCUT_TIER_META'));
  assert.ok(helpDialogSrc.includes('FlagMicroToastHost'));

  const moduleSrc = readSrc('src/components/study/ModuleView.tsx');
  assert.ok(moduleSrc.includes('matchFlagShortcutAction'));
  assert.ok(moduleSrc.includes("matchesShortcutAction(e, 'card-flag-picker'"));
  assert.ok(moduleSrc.includes('notifyFlagFeedback'));

  const cardSrc = readSrc('src/components/study/KnowledgeCard.tsx');
  assert.equal(
    cardSrc.includes("e.key.toLowerCase() !== 'f'"),
    false,
    'KnowledgeCard must route through central shortcuts.ts instead of raw key check',
  );
  assert.ok(cardSrc.includes("t('flags.buttonTooltip')"));
  assert.ok(cardSrc.includes("formatStudyColorTooltip('flag'"));
  assert.ok(askBarSrc.includes('PRIMARY_AI_QUICK_ACTION_LIMIT'));

  const examSrc = readSrc('src/components/exam/ExamWorkbench.tsx');
  assert.ok(examSrc.includes('isShortcutBlockedTarget'));
  assert.ok(examSrc.includes("`exam-option-${optIdx + 1}`"));
  assert.ok(examSrc.includes('1–5 / A–E'));
});
