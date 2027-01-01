# Changelog — ScholarKit v4.8.4 精密交互修复、同排对齐契约与闪卡单轴环形重构计划

## v1.0.0 (2027-01-01)

- Initialized modular versioned plan directory with structured `TASKS.json` completion ledger (0 task(s)).

## v1.1.0 (2027-01-01)

- Incorporate user round-2 design refinements: delete redundant trend/type chips, add global+per-card ClozeVisibilityMode (all/custom_only/none) auto-hiding redundant cloze toggles while preserving highlights/annotations, and add Review Settings Rail Layout customizer (reorder, pinned/more/hidden, zero-more mode)

## v1.2.0 (2027-01-01)

- Round-3 design refinement: remove inherit state (global overwrites per-card directly), merge topbar cloze split-control design, unify system flashcards with Overlay edit replay + Tombstone soft-delete/restore, and redesign Review Settings rail customizer with eye toggle, drag/arrow reorder, draggable >-------< dashed divider, and dual-column live preview

## v1.3.0 (2027-01-01)

- Add Spec 04b: minimal edit script (Myers O(ND) + prefix/suffix trim + coalescing + byte-optimal fallback + O(N+K) single-pass replay & rebase) for system flashcard overlays so repeated edits squash to 1 minimal delta against baseline (e.g. ABCDEF->ABBBEF->ABCBEF stores only D->B)
