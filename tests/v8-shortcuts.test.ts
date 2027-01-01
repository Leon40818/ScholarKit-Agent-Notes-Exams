import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHORTCUTS_STORAGE_KEY,
  SHORTCUTS_STORAGE_KEY_V1,
  SHORTCUT_DEFINITIONS,
  SHORTCUT_GROUPS,
  countCustomizedShortcuts,
  eventToShortcutCombo,
  findShortcutConflicts,
  formatShortcutCombo,
  getDefaultShortcutBindings,
  isShortcutBlockedTarget,
  isShortcutCustomized,
  loadShortcutBindings,
  matchFlagShortcutAction,
  matchesShortcutAction,
  matchesShortcutEvent,
  migrateShortcutBindingsV1ToV2,
  normalizeShortcutCombo,
  resetAllShortcutBindings,
  resetShortcutBinding,
  saveShortcutBindings,
  scopesOverlap,
  updateShortcutBinding,
} from '@/lib/shortcuts';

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
// 1. normalizeShortcutCombo, eventToShortcutCombo & formatShortcutCombo
// ─────────────────────────────────────────────────────────────────────────────

test('1. normalizeShortcutCombo, eventToShortcutCombo & formatShortcutCombo (Win/Mac)', () => {
  // Canonical modifier order: Mod -> Ctrl -> Alt -> Shift -> Key
  assert.equal(normalizeShortcutCombo('shift+alt+mod+a'), 'Mod+Alt+Shift+KeyA');
  assert.equal(normalizeShortcutCombo('cmd+k'), 'Mod+KeyK');
  assert.equal(normalizeShortcutCombo('Meta+KeyK'), 'Mod+KeyK');
  assert.equal(normalizeShortcutCombo('ctrl+shift+1'), 'Ctrl+Shift+Digit1');
  assert.equal(normalizeShortcutCombo('['), 'BracketLeft');
  assert.equal(normalizeShortcutCombo(']'), 'BracketRight');
  assert.equal(normalizeShortcutCombo('\\'), 'Backslash');
  assert.equal(normalizeShortcutCombo('/'), 'Slash');
  assert.equal(normalizeShortcutCombo('?'), 'Shift+Slash');
  assert.equal(normalizeShortcutCombo('Shift+/'), 'Shift+Slash');
  assert.equal(normalizeShortcutCombo('space'), 'Space');
  assert.equal(normalizeShortcutCombo(' '), 'Space');
  assert.equal(normalizeShortcutCombo('f10'), 'F10');
  assert.equal(normalizeShortcutCombo('ArrowRight'), 'ArrowRight');
  assert.equal(normalizeShortcutCombo(''), '');
  assert.equal(normalizeShortcutCombo('   '), '');
  assert.equal(normalizeShortcutCombo('Mod+Shift'), '');

  // eventToShortcutCombo: cross-platform Mod mapping & physical code preference
  assert.equal(eventToShortcutCombo({ key: 'k', code: 'KeyK', ctrlKey: true }), 'Mod+KeyK');
  assert.equal(eventToShortcutCombo({ key: 'k', code: 'KeyK', metaKey: true }), 'Mod+KeyK');
  assert.equal(eventToShortcutCombo({ key: 'å', code: 'KeyA', altKey: true }), 'Alt+KeyA');
  assert.equal(
    eventToShortcutCombo({ key: '?', code: 'Slash', shiftKey: true }),
    'Shift+Slash',
  );
  assert.equal(eventToShortcutCombo({ key: 'j', code: 'KeyJ' }), 'KeyJ');
  assert.equal(eventToShortcutCombo({ key: ' ', code: 'Space' }), 'Space');
  assert.equal(eventToShortcutCombo({ key: 'Enter', code: 'Enter', altKey: true }), 'Alt+Enter');
  assert.equal(
    eventToShortcutCombo({ key: 'Backspace', code: 'Backspace', ctrlKey: true }),
    'Mod+Backspace',
  );

  // Reject lone modifier presses
  assert.equal(eventToShortcutCombo({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }), null);
  assert.equal(eventToShortcutCombo({ key: 'Control', code: 'ControlLeft', ctrlKey: true }), null);
  assert.equal(eventToShortcutCombo({ key: 'Alt', code: 'AltLeft', altKey: true }), null);
  assert.equal(eventToShortcutCombo({ key: 'Meta', code: 'MetaLeft', metaKey: true }), null);

  // Reject unsafe bare system keys without modifiers
  assert.equal(eventToShortcutCombo({ key: 'Escape', code: 'Escape' }), null);
  assert.equal(eventToShortcutCombo({ key: 'Tab', code: 'Tab' }), null);
  assert.equal(eventToShortcutCombo({ key: 'Enter', code: 'Enter' }), null);
  assert.equal(eventToShortcutCombo({ key: 'Backspace', code: 'Backspace' }), null);
  assert.equal(eventToShortcutCombo({ key: 'Delete', code: 'Delete' }), null);

  // formatShortcutCombo: Mac vs Windows/Linux formatting
  assert.equal(formatShortcutCombo('Mod+KeyK', true), '⌘K');
  assert.equal(formatShortcutCombo('Mod+KeyK', false), 'Ctrl+K');
  assert.equal(formatShortcutCombo('Alt+KeyA', true), '⌥A');
  assert.equal(formatShortcutCombo('Alt+KeyA', false), 'Alt+A');
  assert.equal(formatShortcutCombo('Mod+Shift+KeyP', true), '⇧⌘P');
  assert.equal(formatShortcutCombo('Mod+Shift+KeyP', false), 'Ctrl+Shift+P');
  assert.equal(formatShortcutCombo('Shift+Slash', true), '?');
  assert.equal(formatShortcutCombo('Shift+Slash', false), '?');
  assert.equal(formatShortcutCombo('BracketLeft'), '[');
  assert.equal(formatShortcutCombo('BracketRight'), ']');
  assert.equal(formatShortcutCombo('Backslash'), '\\');
  assert.equal(formatShortcutCombo('Slash'), '/');
  assert.equal(formatShortcutCombo('KeyJ'), 'J');
  assert.equal(formatShortcutCombo('Digit1'), '1');
  assert.equal(formatShortcutCombo('Digit6'), '6');
  assert.equal(formatShortcutCombo('Digit0'), '0');
  assert.equal(formatShortcutCombo('Space'), 'Space');
  assert.equal(formatShortcutCombo('Escape'), 'Esc');
  assert.equal(formatShortcutCombo(''), '未绑定');
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. matchesShortcutEvent & matchesShortcutAction (Mod, aliases, Ctrl/Cmd+S guard)
// ─────────────────────────────────────────────────────────────────────────────

test('2. matchesShortcutEvent & matchesShortcutAction: Mod, exact modifiers, aliases & unbound', () => {
  // Mod matches Ctrl or Meta, but rejects extra Shift/Alt
  assert.equal(matchesShortcutEvent({ code: 'KeyK', ctrlKey: true }, 'Mod+KeyK'), true);
  assert.equal(matchesShortcutEvent({ code: 'KeyK', metaKey: true }, 'Mod+KeyK'), true);
  assert.equal(matchesShortcutEvent({ code: 'KeyK' }, 'Mod+KeyK'), false);
  assert.equal(
    matchesShortcutEvent({ code: 'KeyK', ctrlKey: true, shiftKey: true }, 'Mod+KeyK'),
    false,
  );
  assert.equal(
    matchesShortcutEvent({ code: 'KeyK', metaKey: true, altKey: true }, 'Mod+KeyK'),
    false,
  );

  // Alt & Shift combos (including macOS Option producing non-ASCII key)
  assert.equal(matchesShortcutEvent({ code: 'KeyA', key: 'å', altKey: true }, 'Alt+KeyA'), true);
  assert.equal(matchesShortcutEvent({ code: 'KeyA', key: 'a', altKey: false }, 'Alt+KeyA'), false);
  assert.equal(
    matchesShortcutEvent({ code: 'KeyA', altKey: true, ctrlKey: true }, 'Alt+KeyA'),
    false,
  );

  // Shift+Slash ('?') including international keyboard layouts
  assert.equal(
    matchesShortcutEvent({ key: '?', code: 'Slash', shiftKey: true }, 'Shift+Slash'),
    true,
  );
  assert.equal(
    matchesShortcutEvent({ key: '?', code: 'Minus', shiftKey: true }, 'Shift+Slash'),
    true,
  );
  assert.equal(matchesShortcutEvent({ key: '?' }, 'Shift+Slash'), true);
  assert.equal(matchesShortcutEvent({ key: '/', code: 'Slash' }, 'Shift+Slash'), false);
  assert.equal(matchesShortcutEvent({ key: '/', code: 'Slash' }, 'Slash'), true);
  assert.equal(matchesShortcutEvent({ key: '?', code: 'Slash', shiftKey: true }, 'Slash'), false);

  // Plain keys require no unexpected modifiers (Ctrl/Cmd+S MUST NOT trigger KeyS bookmark!)
  assert.equal(matchesShortcutEvent({ code: 'KeyS', key: 's' }, 'KeyS'), true);
  assert.equal(matchesShortcutEvent({ code: 'KeyS', key: 's', ctrlKey: true }, 'KeyS'), false);
  assert.equal(matchesShortcutEvent({ code: 'KeyS', key: 's', metaKey: true }, 'KeyS'), false);
  assert.equal(matchesShortcutEvent({ code: 'KeyJ', key: 'j' }, 'KeyJ'), true);
  assert.equal(matchesShortcutEvent({ code: 'KeyJ', key: 'J', shiftKey: true }, 'KeyJ'), false);
  assert.equal(matchesShortcutEvent({ code: 'Space', key: ' ' }, 'Space'), true);

  // secondaryCombos matching via matchesShortcutAction
  const defaults = getDefaultShortcutBindings();
  assert.equal(
    matchesShortcutAction({ code: 'KeyB', ctrlKey: true }, 'toggle-left-sidebar', defaults),
    true,
  );
  assert.equal(
    matchesShortcutAction({ code: 'ArrowRight' }, 'exam-next', defaults),
    true,
  );
  assert.equal(
    matchesShortcutAction({ code: 'KeyE' }, 'exam-option-5', defaults),
    true,
  );
  assert.equal(
    matchFlagShortcutAction({ code: 'Digit6' }, 'module', defaults),
    'red',
  );
  assert.equal(
    matchFlagShortcutAction({ code: 'Digit0' }, 'flashcards', defaults),
    'purple',
  );

  // Unbound '' never matches
  assert.equal(matchesShortcutEvent({ code: 'KeyJ', key: 'j' }, ''), false);
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. scopesOverlap, v2 Registry & findShortcutConflicts
// ─────────────────────────────────────────────────────────────────────────────

test('3. scopesOverlap & findShortcutConflicts: v2 3-tier registry & filterable <-> flashcards overlap', () => {
  // Global overlaps with everything
  for (const scope of ['global', 'module', 'filterable', 'exam', 'flashcards'] as const) {
    assert.equal(scopesOverlap('global', scope), true);
    assert.equal(scopesOverlap(scope, 'global'), true);
  }

  // filterable overlaps BOTH module AND flashcards (unified `\` filter trigger), but NOT exam
  assert.equal(scopesOverlap('module', 'module'), true);
  assert.equal(scopesOverlap('module', 'filterable'), true);
  assert.equal(scopesOverlap('filterable', 'module'), true);
  assert.equal(scopesOverlap('filterable', 'flashcards'), true);
  assert.equal(scopesOverlap('flashcards', 'filterable'), true);
  assert.equal(scopesOverlap('module', 'exam'), false);
  assert.equal(scopesOverlap('module', 'flashcards'), false);
  assert.equal(scopesOverlap('filterable', 'exam'), false);

  // exam <-> flashcards do not overlap
  assert.equal(scopesOverlap('exam', 'exam'), true);
  assert.equal(scopesOverlap('flashcards', 'flashcards'), true);
  assert.equal(scopesOverlap('exam', 'flashcards'), false);
  assert.equal(scopesOverlap('flashcards', 'exam'), false);

  const defaults = getDefaultShortcutBindings();

  // v2 registry: 52 definitions across 3 derived groups (added flashcard-next & flashcard-prev), zero self-conflicts
  assert.equal(SHORTCUT_DEFINITIONS.length, 52);
  assert.equal(SHORTCUT_GROUPS.length, 3);
  const derivedTotal = SHORTCUT_GROUPS.reduce((acc, g) => acc + g.items.length, 0);
  assert.equal(derivedTotal, SHORTCUT_DEFINITIONS.length);
  assert.equal(defaults['flashcard-flip'], 'Space');
  assert.equal(defaults['flashcard-next'], 'KeyJ');
  assert.equal(defaults['flashcard-prev'], 'KeyK');
  assert.equal(defaults['card-bookmark'], 'KeyS');
  assert.equal(defaults['card-flag-red'], 'Digit6');
  assert.equal(defaults['card-flag-purple'], 'Digit0');
  assert.equal(defaults['card-flag-picker'], 'Shift+KeyF');
  assert.equal(defaults['flashcard-flag-red'], 'Digit6');
  assert.equal(defaults['flashcard-flag-purple'], 'Digit0');
  assert.equal(defaults['flashcard-bookmark'], 'KeyS');
  assert.equal(defaults['exam-option-5'], 'Digit5');

  for (const def of SHORTCUT_DEFINITIONS) {
    const conflicts = findShortcutConflicts(def.id, defaults[def.id], defaults);
    assert.deepEqual(
      conflicts,
      [],
      `Default shortcut ${def.id} (${defaults[def.id]}) unexpectedly conflicted`,
    );
  }

  // Global vs module conflict
  const globalConflicts = findShortcutConflicts('card-next', 'Mod+KeyK', defaults);
  assert.equal(globalConflicts.length, 1);
  assert.equal(globalConflicts[0].id, 'open-command-palette');

  // Module vs filterable conflict AND Flashcards vs filterable conflict
  assert.equal(findShortcutConflicts('card-next', 'Backslash', defaults)[0]?.id, 'toggle-filter-bar');
  assert.equal(
    findShortcutConflicts('flashcard-flip', 'Backslash', defaults)[0]?.id,
    'toggle-filter-bar',
  );

  // Module vs exam does NOT conflict (e.g. exam-flag -> KeyS used by card-bookmark in module)
  assert.deepEqual(findShortcutConflicts('exam-flag', 'KeyS', defaults), []);

  // Flashcards vs module does NOT conflict (e.g. KeyN is card-note in module, unused in flashcards)
  assert.deepEqual(findShortcutConflicts('flashcard-flip', 'KeyN', defaults), []);
  // Within flashcards scope, rebinding flashcard-flip to KeyJ conflicts with flashcard-next
  assert.equal(findShortcutConflicts('flashcard-flip', 'KeyJ', defaults)[0]?.id, 'flashcard-next');

  // Global action binding to KeyJ conflicts with card-next (module), exam-next (exam), and flashcard-next (flashcards)
  const globalVsScoped = findShortcutConflicts('quick-search', 'KeyJ', defaults).map((d) => d.id);
  assert.ok(globalVsScoped.includes('card-next'));
  assert.ok(globalVsScoped.includes('exam-next'));
  assert.ok(globalVsScoped.includes('flashcard-next'));

  // Unbound '' never produces conflicts
  assert.deepEqual(findShortcutConflicts('card-next', '', defaults), []);
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Persistence, v1 -> v2 Migration, Conflict Replacement & Reset
// ─────────────────────────────────────────────────────────────────────────────

test('4. persistence & v1->v2 migration: KeyB->KeyS, conflict pruning, rebind & reset', () => {
  withMockLocalStorage((storage) => {
    assert.equal(SHORTCUTS_STORAGE_KEY, 'scholarkit:shortcuts:v2');
    assert.equal(SHORTCUTS_STORAGE_KEY_V1, 'scholarkit:shortcuts:v1');

    // Deterministic v1 -> v2 migration unit check
    const migratedDirect = migrateShortcutBindingsV1ToV2({
      'card-bookmark': 'KeyB', // legacy v1 default -> skipped -> adopts KeyS
      'card-next': 'KeyL', // non-conflicting custom -> preserved
      'card-note': 'Digit6', // conflicts with new v2 card-flag-red -> pruned back to KeyN
      'card-ask-ai': '', // explicit unbind -> preserved
    });
    assert.equal(migratedDirect['card-bookmark'], 'KeyS');
    assert.equal(migratedDirect['card-next'], 'KeyL');
    assert.equal(migratedDirect['card-note'], 'KeyN');
    assert.equal(migratedDirect['card-ask-ai'], '');

    // Lazy storage migration on loadShortcutBindings()
    storage.setItem(
      SHORTCUTS_STORAGE_KEY_V1,
      JSON.stringify({
        'card-bookmark': 'KeyB',
        'card-next': 'KeyL',
        'card-note': 'Digit7',
      }),
    );
    const loadedFromV1 = loadShortcutBindings();
    assert.equal(loadedFromV1['card-bookmark'], 'KeyS');
    assert.equal(loadedFromV1['card-next'], 'KeyL');
    assert.equal(loadedFromV1['card-note'], 'KeyN');
    assert.ok(storage.getItem(SHORTCUTS_STORAGE_KEY)?.includes('"card-next":"KeyL"'));

    resetAllShortcutBindings();
    const defaults = getDefaultShortcutBindings();
    assert.equal(countCustomizedShortcuts(defaults), 0);
    assert.equal(isShortcutCustomized('card-next', defaults), false);

    // Normal non-conflicting rebind persists to v2 localStorage
    const rebindRes = updateShortcutBinding('card-next', 'KeyL');
    assert.equal(rebindRes.applied, true);
    assert.deepEqual(rebindRes.conflicts, []);
    assert.equal(rebindRes.bindings['card-next'], 'KeyL');
    assert.equal(isShortcutCustomized('card-next', rebindRes.bindings), true);
    assert.equal(countCustomizedShortcuts(rebindRes.bindings), 1);
    assert.ok(storage.getItem(SHORTCUTS_STORAGE_KEY)?.includes('"card-next":"KeyL"'));
    assert.equal(loadShortcutBindings()['card-next'], 'KeyL');

    // Conflicting rebind without resolveConflictsByUnbinding is rejected cleanly
    const blockedConflict = updateShortcutBinding('card-prev', 'KeyL');
    assert.equal(blockedConflict.applied, false);
    assert.equal(blockedConflict.conflicts.length, 1);
    assert.equal(blockedConflict.conflicts[0].id, 'card-next');
    assert.equal(loadShortcutBindings()['card-prev'], 'KeyK');

    // Conflicting rebind WITH resolveConflictsByUnbinding unbinds old owner and applies new binding
    const resolvedConflict = updateShortcutBinding('card-prev', 'KeyL', {
      resolveConflictsByUnbinding: true,
    });
    assert.equal(resolvedConflict.applied, true);
    assert.deepEqual(resolvedConflict.unboundIds, ['card-next']);
    assert.equal(resolvedConflict.bindings['card-prev'], 'KeyL');
    assert.equal(resolvedConflict.bindings['card-next'], '');
    assert.equal(countCustomizedShortcuts(resolvedConflict.bindings), 2);

    // Locked system shortcut (close-layer) cannot be rebound or stolen
    const lockedAttempt = updateShortcutBinding('close-layer', 'KeyQ');
    assert.equal(lockedAttempt.applied, false);
    assert.equal(loadShortcutBindings()['close-layer'], 'Escape');
    const stealLocked = updateShortcutBinding('quick-search', 'Escape', {
      resolveConflictsByUnbinding: true,
    });
    assert.equal(stealLocked.applied, false);
    assert.equal(stealLocked.conflicts[0]?.id, 'close-layer');

    // Single-item reset restores default and persists cleanly
    const afterSingleReset = resetShortcutBinding('card-prev');
    assert.equal(afterSingleReset['card-prev'], 'KeyK');
    assert.equal(isShortcutCustomized('card-prev', afterSingleReset), false);
    assert.equal(countCustomizedShortcuts(afterSingleReset), 1); // card-next is still unbound ''

    // saveShortcutBindings with custom override + resetAllShortcutBindings cleans storage
    const savedCustom = saveShortcutBindings({ 'toggle-ai-tutor': 'Alt+KeyQ' });
    assert.equal(savedCustom['toggle-ai-tutor'], 'Alt+KeyQ');
    assert.equal(countCustomizedShortcuts(savedCustom), 1);

    const afterResetAll = resetAllShortcutBindings();
    assert.equal(countCustomizedShortcuts(afterResetAll), 0);
    assert.equal(storage.getItem(SHORTCUTS_STORAGE_KEY), null);
    assert.deepEqual(loadShortcutBindings(), defaults);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Hardened isShortcutBlockedTarget guard (recording, any popover, ARIA inputs)
// ─────────────────────────────────────────────────────────────────────────────

test('5. isShortcutBlockedTarget: recording, any [data-sk-popover="true"] & ARIA input roles', () => {
  const plainEvent = {
    target: {
      tagName: 'DIV',
      isContentEditable: false,
      closest: () => null,
    },
  };

  // Document-level recording attribute blocks even when allowWhenDialogOpen & allowInDrawer are true
  const recordingDoc = {
    querySelector: (sel: string) =>
      sel.includes('data-sk-shortcut-recording="true"') ? {} : null,
  };
  assert.equal(
    isShortcutBlockedTarget(plainEvent, {
      allowWhenDialogOpen: true,
      allowInDrawer: true,
      documentRef: recordingDoc,
    }),
    true,
  );

  // ANY open [data-sk-popover="true"] (even without data-sk-modal-keys) blocks bare shortcuts!
  const popoverDoc = {
    querySelector: (sel: string) => (sel === '[data-sk-popover="true"]' ? {} : null),
  };
  assert.equal(isShortcutBlockedTarget(plainEvent, { documentRef: popoverDoc }), true);
  assert.equal(
    isShortcutBlockedTarget(plainEvent, {
      allowWhenPopoverOpen: true,
      documentRef: popoverDoc,
    }),
    false,
  );

  // ARIA typing roles (textbox, searchbox, combobox, spinbutton) are blocked
  for (const role of ['textbox', 'searchbox', 'combobox', 'spinbutton']) {
    assert.equal(
      isShortcutBlockedTarget(
        {
          target: {
            tagName: 'DIV',
            getAttribute: (name: string) => (name === 'role' ? role : null),
            closest: () => null,
          },
        },
        { documentRef: { querySelector: () => null } },
      ),
      true,
      `ARIA role="${role}" must block shortcuts`,
    );
  }

  // Plain non-editing target with no open modal/popover is allowed
  assert.equal(
    isShortcutBlockedTarget(plainEvent, {
      documentRef: { querySelector: () => null },
    }),
    false,
  );
});
