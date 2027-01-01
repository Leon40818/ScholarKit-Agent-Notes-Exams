# Changelog — ScholarKit v4.8.5 瀑布流错落重塑、全能力演示数据扩容、内联筛选去重与复习设置精修计划

## v1.0.0 (2027-01-01)

- Initialized modular versioned plan directory with structured `TASKS.json` completion ledger (0 task(s)).

## v1.1.0 (2027-01-01)

- **Wave 1 (`W1-T1`, `W1-T2`)**: Replaced equal-width CSS columns in `FlashcardMasonrySkimView.tsx` with explicit asymmetric multi-column width templates (`MASONRY_COLUMN_TEMPLATES`), independent per-column deterministic seeds (`computeColumnSeededMasonryProfile`, 1.5x max height `33rem`), greedy shortest-column packing (`distributeMasonryColumns`), and spoiler-free structured front blocks (`extractFlashcardFrontBlocks`) eliminating front-only grid collapse.
- **Wave 2 (`W2-T1`, `W2-T2`)**: Expanded AI301 flagship showcase (`courses/ml-transformer-demo/`) to 4 weeks / 24 bilingual concepts spanning all 5 `S/A/B/C/D` tiers, 32-question `llm-systems-mock.yaml` (3 primary assessment types >= 6 unlocking live IQR `[Q1, Q3]` box plots), 16-question `serving-systems-sprint.yaml`, and upgraded `SHOWCASE_SEED_VERSION` to `v4.8.5-ai301-full-showcase-2` (5 progressive attempts + live Myers system card patch).
- **Wave 3 (`W3-T1`)**: Removed duplicate bottom-right "Done & collapse" button from `InlineCollapsibleFilterBar` across all 5 Carrier B filter hosts & Storybook, guarded by CI Rule 15.
- **Wave 4 (`W4-T1`, `W4-T2`, `W4-T3`)**: Eliminated settings tab-jump bug in `DeckSettingsDialog` & `ColorLegendEditorDialog` via `prevOpenRef` edge-triggered initialization, refined `>-------<` divider (removed trailing arrow buttons, added keyboard `ArrowUp/ArrowDown/Home/End`, `-mx-1.5` corner-gap fit, borderless center text, compact spacing), added CI Rule 16 and `tests/v32-v485-masonry-demo-filter-rail.test.ts` (229/229 pass, `verify:release` exit 0).
