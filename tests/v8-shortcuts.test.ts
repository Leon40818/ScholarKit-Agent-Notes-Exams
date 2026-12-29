import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHORTCUTS_STORAGE_KEY,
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
  matchesShortcutEvent,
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
  assert.equal(formatShortcutCombo('Space'), 'Space');
  assert.equal(formatShortcutCombo('Escape'), 'Esc');
  assert.equal(formatShortcutCombo(''), '未绑定');
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. matchesShortcutEvent (Mod cross-platform, exact modifiers, international '?')
// ─────────────────────────────────────────────────────────────────────────────

test('2. matchesShortcutEvent: cross-platform Mod, exact modifiers, ? & unbound', () => {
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

  // Plain keys require no unexpected modifiers
  assert.equal(matchesShortcutEvent({ code: 'KeyJ', key: 'j' }, 'KeyJ'), true);
  assert.equal(matchesShortcutEvent({ code: 'KeyJ', key: 'J', shiftKey: true }, 'KeyJ'), false);
  assert.equal(matchesShortcutEvent({ code: 'Space', key: ' ' }, 'Space'), true);

  // Unbound '' never matches
  assert.equal(matchesShortcutEvent({ code: 'KeyJ', key: 'j' }, ''), false);
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. scopesOverlap & findShortcutConflicts
// ─────────────────────────────────────────────────────────────────────────────

test('3. scopesOverlap & findShortcutConflicts: scope-aware conflict detection', () => {
  // Global overlaps with everything
  for (const scope of ['global', 'module', 'filterable', 'exam', 'flashcards'] as const) {
    assert.equal(scopesOverlap('global', scope), true);
    assert.equal(scopesOverlap(scope, 'global'), true);
  }

  // module <-> filterable overlap, but neither overlaps exam or flashcards
  assert.equal(scopesOverlap('module', 'module'), true);
  assert.equal(scopesOverlap('module', 'filterable'), true);
  assert.equal(scopesOverlap('filterable', 'module'), true);
  assert.equal(scopesOverlap('module', 'exam'), false);
  assert.equal(scopesOverlap('module', 'flashcards'), false);
  assert.equal(scopesOverlap('filterable', 'exam'), false);
  assert.equal(scopesOverlap('filterable', 'flashcards'), false);

  // exam <-> flashcards do not overlap
  assert.equal(scopesOverlap('exam', 'exam'), true);
  assert.equal(scopesOverlap('flashcards', 'flashcards'), true);
  assert.equal(scopesOverlap('exam', 'flashcards'), false);
  assert.equal(scopesOverlap('flashcards', 'exam'), false);

  const defaults = getDefaultShortcutBindings();

  // All built-in defaults must have zero self-conflicts (even though card-next and exam-next share KeyJ)
  assert.equal(SHORTCUT_DEFINITIONS.length, 24);
  assert.equal(SHORTCUT_GROUPS.length, 3);
  for (const def of SHORTCUT_DEFINITIONS) {
    const conflicts = findShortcutConflicts(def.id, defaults[def.id], defaults);
    assert.deepEqual(
      conflicts,
      [],
      `Default shortcut ${def.id} (${defaults[def.id]}) unexpectedly conflicted`,
    );
  }

  // Global vs module conflict: binding a module action to Mod+KeyK conflicts with open-command-palette
  const globalConflicts = findShortcutConflicts('card-next', 'Mod+KeyK', defaults);
  assert.equal(globalConflicts.length, 1);
  assert.equal(globalConflicts[0].id, 'open-command-palette');

  // Module vs filterable conflict: binding card-next to Backslash conflicts with toggle-filter-bar
  const filterableConflicts = findShortcutConflicts('card-next', 'Backslash', defaults);
  assert.equal(filterableConflicts.length, 1);
  assert.equal(filterableConflicts[0].id, 'toggle-filter-bar');

  // Module vs exam does NOT conflict: binding exam-flag to KeyB (card-bookmark in module) is clean
  assert.deepEqual(findShortcutConflicts('exam-flag', 'KeyB', defaults), []);

  // Flashcards vs module does NOT conflict: binding flashcard-flip to KeyJ is clean
  assert.deepEqual(findShortcutConflicts('flashcard-flip', 'KeyJ', defaults), []);

  // Global action binding to KeyJ conflicts with BOTH card-next (module) and exam-next (exam)
  const globalVsScoped = findShortcutConflicts('quick-search', 'KeyJ', defaults).map((d) => d.id);
  assert.ok(globalVsScoped.includes('card-next'));
  assert.ok(globalVsScoped.includes('exam-next'));

  // Unbound '' never produces conflicts
  assert.deepEqual(findShortcutConflicts('card-next', '', defaults), []);
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. updateShortcutBinding, conflict replacement, reset & customization counts
// ─────────────────────────────────────────────────────────────────────────────

test('4. persistence & mutations: rebind, conflict replacement, reset & countCustomizedShortcuts', () => {
  withMockLocalStorage((storage) => {
    const defaults = getDefaultShortcutBindings();
    assert.equal(countCustomizedShortcuts(defaults), 0);
    assert.equal(isShortcutCustomized('card-next', defaults), false);

    // Normal non-conflicting rebind persists to localStorage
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

    // saveShortcutBindings with empty overrides + resetAllShortcutBindings cleans storage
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
// 5. isShortcutBlockedTarget recording guard
// ─────────────────────────────────────────────────────────────────────────────

test('5. isShortcutBlockedTarget: always blocks when [data-sk-shortcut-recording="true"] is present', () => {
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

  // Target-level ancestor recording attribute also blocks
  assert.equal(
    isShortcutBlockedTarget(
      {
        target: {
          tagName: 'BUTTON',
          closest: (sel: string) =>
            sel.includes('data-sk-shortcut-recording="true"') ? {} : null,
        },
      },
      {
        allowWhenDialogOpen: true,
        allowInDrawer: true,
        documentRef: { querySelector: () => null },
      },
    ),
    true,
  );

  // When not recording and no modal/input, target is not blocked
  assert.equal(
    isShortcutBlockedTarget(plainEvent, {
      documentRef: { querySelector: () => null },
    }),
    false,
  );
});
