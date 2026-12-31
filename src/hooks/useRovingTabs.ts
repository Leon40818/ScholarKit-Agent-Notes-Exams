import { useCallback, useMemo, useRef } from 'react';
import type * as React from 'react';

export interface RovingTabEntry<T extends string = string> {
  id: T;
  disabled?: boolean;
}

export interface UseRovingTabsOptions<T extends string = string> {
  items: readonly RovingTabEntry<T>[];
  activeId: T;
  onSelect: (id: T) => void;
  orientation?: 'horizontal' | 'vertical';
  /** Automatically activate focused item on Arrow/Home/End navigation (default: true). */
  activateOnFocus?: boolean;
  /** Wrap around at ends of the list (default: true). */
  loop?: boolean;
}

export interface UseRovingTabsResult<T extends string = string> {
  registerItemRef: (id: T) => (el: HTMLButtonElement | null) => void;
  getTabIndex: (id: T, disabled?: boolean) => 0 | -1;
  handleKeyDown: (e: React.KeyboardEvent<HTMLElement>, currentId: T) => void;
}

/**
 * Pure WAI-ARIA roving tabindex target resolver (ArrowLeft/Right or ArrowUp/Down, Home, End),
 * automatically skipping `disabled` items.
 */
export function resolveNextRovingTabId<T extends string>(
  items: readonly RovingTabEntry<T>[],
  currentId: T,
  key: string,
  options?: { orientation?: 'horizontal' | 'vertical'; loop?: boolean },
): T | null {
  const orientation = options?.orientation ?? 'horizontal';
  const loop = options?.loop ?? true;

  const enabledIndices: number[] = [];
  for (let i = 0; i < items.length; i++) {
    if (!items[i].disabled) {
      enabledIndices.push(i);
    }
  }
  if (enabledIndices.length === 0) return null;

  const prevKey = orientation === 'vertical' ? 'ArrowUp' : 'ArrowLeft';
  const nextKey = orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight';

  if (key === 'Home') {
    return items[enabledIndices[0]].id;
  }
  if (key === 'End') {
    return items[enabledIndices[enabledIndices.length - 1]].id;
  }
  if (key !== prevKey && key !== nextKey) {
    return null;
  }

  const currentItemIdx = items.findIndex((item) => item.id === currentId);
  const currentEnabledPos = enabledIndices.indexOf(currentItemIdx);
  const dir = key === nextKey ? 1 : -1;

  if (currentEnabledPos === -1) {
    return dir === 1
      ? items[enabledIndices[0]].id
      : items[enabledIndices[enabledIndices.length - 1]].id;
  }

  let nextEnabledPos = currentEnabledPos + dir;
  if (nextEnabledPos < 0) {
    nextEnabledPos = loop ? enabledIndices.length - 1 : 0;
  } else if (nextEnabledPos >= enabledIndices.length) {
    nextEnabledPos = loop ? 0 : enabledIndices.length - 1;
  }

  return items[enabledIndices[nextEnabledPos]].id;
}

/**
 * Shared WAI-ARIA roving tabindex keyboard handler for `<UnderlineTabs>`,
 * `<WorkflowStepper>`, and `<SegmentedControl>`.
 */
export function useRovingTabs<T extends string = string>({
  items,
  activeId,
  onSelect,
  orientation = 'horizontal',
  activateOnFocus = true,
  loop = true,
}: UseRovingTabsOptions<T>): UseRovingTabsResult<T> {
  const itemRefs = useRef<Map<T, HTMLButtonElement | null>>(new Map());

  const fallbackFocusId = useMemo<T | null>(() => {
    const activeEntry = items.find((item) => item.id === activeId && !item.disabled);
    if (activeEntry) return activeEntry.id;
    const firstEnabled = items.find((item) => !item.disabled);
    return firstEnabled ? firstEnabled.id : null;
  }, [activeId, items]);

  const registerItemRef = useCallback(
    (id: T) => (el: HTMLButtonElement | null) => {
      if (el) {
        itemRefs.current.set(id, el);
      } else {
        itemRefs.current.delete(id);
      }
    },
    [],
  );

  const getTabIndex = useCallback(
    (id: T, disabled?: boolean): 0 | -1 => {
      if (disabled) return -1;
      return id === fallbackFocusId ? 0 : -1;
    },
    [fallbackFocusId],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>, currentId: T) => {
      const nextId = resolveNextRovingTabId(items, currentId, e.key, {
        orientation,
        loop,
      });
      if (nextId === null) return;

      e.preventDefault();
      const targetBtn = itemRefs.current.get(nextId);
      targetBtn?.focus();
      if (activateOnFocus && nextId !== activeId) {
        onSelect(nextId);
      }
    },
    [activateOnFocus, activeId, items, loop, onSelect, orientation],
  );

  return {
    registerItemRef,
    getTabIndex,
    handleKeyDown,
  };
}
