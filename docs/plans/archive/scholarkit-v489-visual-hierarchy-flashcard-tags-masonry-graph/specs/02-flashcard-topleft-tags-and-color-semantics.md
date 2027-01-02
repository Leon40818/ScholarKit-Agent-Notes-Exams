# Spec 02: Flashcard Top-Left Priority Tags, Semantic Color Taxonomy & Footer L4 De-Cluttering

- **Version**: `v1.0.0`
- **Owner Track (Swarm)**: `w489-flashcard-tags`
- **Owned Files**:
  - `src/lib/flashcard-tag-semantics.ts` (NEW single-source shared semantic styling module for Mastery/Health status badges + 4-type Color-Differentiated Taxonomy badges across all flashcard surfaces)
  - `src/components/retention/flashcards/FlashcardCatalogGrid.tsx`
  - `src/components/retention/flashcards/FlashcardMasonrySkimView.tsx`
  - `src/components/retention/flashcards/VerticalFeedStage.tsx` (sync immersive card header top-left tag order & color-coded card-type badge with the exact same shared helper!)
  - `src/components/retention/flashcards/FlashcardDetailEditModal.tsx` (sync detail header tags with shared helper)

## 1. Root-Cause Findings (Screenshots 1 & 2)

1. **Mastery / Lapse Status Buried at Card Bottom**:
   - In `FlashcardCatalogGrid.tsx:403-444` and `FlashcardMasonrySkimView.tsx:523-544`, `易忘 ×N`, `薄弱 1–2/5`, and `已掌握` are rendered in the **bottom footer**.
   - In Masonry Skim View (Screenshot 2), tall cards push the bottom footer `500–900px` below the card headline, forcing learners to scroll past long answers just to discover whether a card is fragile, weak, or already mastered!
2. **Card-Type Taxonomy All Flat Gray**:
   - `FlashcardCatalogGrid.tsx:333-341` and `FlashcardMasonrySkimView.tsx:583-586` render `概念` (Concept), `挖空` (Cloze), and `错题/题型` (Question) in the **exact same neutral gray** (`border-border bg-surface-subtle/60 text-muted-foreground`), distinguishing only personal vs. system cards.
3. **Priority Inversion at Top-Left Slot 1**:
   - Currently Top-Left shows `[Importance S/A/B] [Type 概念]` — placing static textbook metadata ahead of the learner's own mastery/fragility state!

## 2. Design & Technical Specification

### 2.1 Shared 5-Tier Tag Semantics Module (`src/lib/flashcard-tag-semantics.ts`)
Create one authoritative, WCAG AA Light+Dark semantic badge resolver so Grid, Masonry, Immersive Card, and Detail Modal share 100% identical visual grammar:

1. **Position #1 (Top-Left Index 0) — Learning Mastery / Fragility Status (`L1 Core / L2 Key`)**:
   - Priority resolution order (most actionable learner state wins):
     1. **`leech` (`易忘 ×N`, `lapses >= leechThreshold`) — L1 Core**: High-salience coral/rose semantic pill (`border-sem-core/45 bg-sem-core/15 text-sem-core font-semibold`, dark: crisp rose ink, icon `AlertTriangle`). Commands immediate `<250ms` visual priority!
     2. **`weak` (`薄弱 1/5` / `薄弱 2/5`, `masteryLevel` 1–2) — L2 Key**: Warm amber semantic pill (`border-sem-warn/45 bg-sem-warn-soft/80 text-amber-800 dark:text-amber-300 font-semibold`, icon `CircleDot`).
     3. **`mastered` (`已掌握`, `masteryLevel >= 4`) — L2 Key (Calm Positive)**: Calm emerald pill (`border-sem-ok/35 bg-sem-ok-soft/65 text-emerald-700 dark:text-emerald-300 font-medium`, icon `CheckCircle2`).
     4. **`consolidating` (`巩固中`, `masteryLevel === 3` or `reps > 0 && lapses < leechThreshold`) — L3 Subtle**: Quiet sky-slate outline/tint (`border-sky-500/30 bg-sky-500/8 text-sky-700 dark:text-sky-300 font-medium`, icon `RefreshCw` or `Activity`) — readable yet never competing with `易忘`/`薄弱`!
     5. **`new` (`待首学` / `未评`, `reps === 0 && masteryLevel === 0`) — L3/L4 Neutral**: Quiet muted outline pill (`border-border/80 bg-surface-subtle/60 text-muted-foreground font-medium`, icon `Sparkles` or `CircleDashed`).
2. **Position #2 (Top-Left Index 1) — Exam Importance Tier (`L2 Key`, optional when present)**:
   - Compact `h-5 min-w-[20px] font-mono text-[10px] font-bold` tier chip (`S / A / B / C / D`) using existing `IMPORTANCE_TIER_STYLES`, placed strictly **after** the learner's mastery state!
3. **Position #3 (Top-Left Index 2) — Color-Coded Card Type Taxonomy (`L3 Secondary`)**:
   - Distinct **low-saturation semantic hues** with matching `1.75px` linear icons — instantly distinguishable by hue & icon while strictly lower visual weight/saturation than L1 `易忘` / L2 `薄弱` (zero rainbow clash!):
     - **`concept` (`概念`)**: Indigo-Blue soft tint (`border-indigo-500/25 bg-indigo-500/8 text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-400/12 dark:text-indigo-300`, `BookOpen`) — conceptual/theoretical foundation.
     - **`cloze` (`挖空`)**: Teal-Cyan soft tint (`border-teal-500/25 bg-teal-500/8 text-teal-700 dark:border-teal-400/30 dark:bg-teal-400/12 dark:text-teal-300`, `Layers`) — active fill-in-the-blank recall.
     - **`question` (`错题` / `习题`)**: Warm Orange/Terracotta soft tint (`border-orange-500/25 bg-orange-500/8 text-orange-700 dark:border-orange-400/30 dark:bg-orange-400/12 dark:text-orange-300`, `FileQuestion` / `AlertCircle`) — exam problem drill.
     - **`personal` (`个人`)**: Violet-Purple soft tint (`border-violet-500/25 bg-violet-500/8 text-violet-700 dark:border-violet-400/30 dark:bg-violet-400/12 dark:text-violet-300`, `PenLine`) — personal custom card.
   - Note: All 4 L3 hues avoid colliding with L1 Rose/Red (`易忘`), L2 Amber (`薄弱`), and L2 Emerald (`已掌握`) — clean perceptual separation across the color wheel!
4. **Top-Right Slot 2 — Personal Curation Marks ONLY (`L2 Key`)**:
   - Keep `Star` (收藏) + 5-color `Flag` (标旗) strictly dedicated to Top-Right, preserving spatial semantic purity.

### 2.2 Card Footer De-Cluttering (Pure L4 Info + Single Action)
- **`FlashcardCatalogGrid.tsx`**:
  - Top-Left (`data-testid="flashcard-slot-identity-${card.id}"`): `[Mastery/Health Badge] [Tier S-D] [Color-Coded Type Badge]` (with `flex-wrap` safety on tight mobile cards).
  - Footer (`data-testid="flashcard-slot-health-${card.id}"` preserved for compatibility, now clean L4 Info): borderless muted telemetry (`巩固中 · 9次` or `已复 9 次 · 今日到期` — NO duplicate `易忘`/`薄弱`/`已掌握` pill at bottom!), paired on the right with the single `从此卡开始精刷` play button.
- **`FlashcardMasonrySkimView.tsx`**:
  - Top-Left: Identical `[Mastery/Health Badge] [Tier S-D] [Color-Coded Type Badge]` — learners instantly spot `易忘 ×6`, `薄弱 2/5`, or `已掌握` at the **very top** of tall waterfall cards without scrolling!
  - Footer: Clean borderless L4 Info (`已复 9 次` / schedule cue) on the left + single `展开全文` / `双面详情` link on the right (zero bottom health badge duplication!).
  - Also clean up front-only telemetry box so it does not needlessly echo `易忘 ×N` right next to the newly promoted Top-Left `易忘 ×N` badge (show complementary non-duplicate signals: boost reason, cloze count, review count, self-recall prompt).
- **`VerticalFeedStage.tsx` & `FlashcardDetailEditModal.tsx`**:
  - Sync top-left card header badges to use `resolveFlashcardTypeBadgeMeta()` and `resolveFlashcardHealthBadgeMeta()` so Immersive Focus, Catalog Grid, Masonry Skim, and Detail Modal speak one 100% consistent visual language!

## 3. Verification Criteria
- On BOTH `FlashcardCatalogGrid` and `FlashcardMasonrySkimView`, Mastery/Fragility status (`易忘 ×N` / `薄弱` / `已掌握` / `巩固中` / `待首学`) renders in **Top-Left index 0**, strictly before Importance Tier (`S–D`) and Card Type (`概念`/`挖空`/`错题`/`个人`).
- All 4 card types (`concept`, `cloze`, `question`, `personal`) display distinct, low-saturation, Light+Dark WCAG AA semantic colors (no flat gray uniformity).
- Bottom footer contains zero redundant health pills and presents clean borderless L4 metadata + single action.
