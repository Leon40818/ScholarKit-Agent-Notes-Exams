# Spec 02: Telemetry-Weighted Per-Card Masonry Rhythm & True 4-Tier Immersive Flashcard Width

- **Version**: `v1.0.0`
- **Owner Track (Swarm)**: `track-b-masonry-and-width`
- **Owned Files**:
  - `src/lib/flashcard-preview.ts`
  - `src/components/retention/flashcards/FlashcardMasonrySkimView.tsx`
  - `src/lib/appearance.ts`
  - `src/styles/tokens.css`
  - `src/components/ui/page-sheet.tsx` (only if flashcard sheet token updated)
  - `src/components/retention/FlashcardSession.tsx` (immmersive topbar / outer container width variables; coordinate cleanly with Track C)

## 1. Root-Cause Findings

### Issue A: Masonry Heights Converged After Anti-Clip Fix
- `src/lib/flashcard-preview.ts` currently computes `computeColumnSeededMasonryProfile(cardId, colIdx)` purely from an unweighted string hash `(cardId + colIdx)`, and `FlashcardMasonrySkimView.tsx` clamps front preview height uniformly to `max-h-[14rem]`.
- Result: cards look visually similar in height again, losing true staggered masonry cadence AND missing the opportunity to give high-exam-priority / error-prone cards larger visual salience during pre-exam skimming.

### Issue B: Immersive Flashcard Ignores System 4-Tier Display Width (`narrow` / `standard` / `wide` / `full`) (Screenshot 3)
- `src/components/retention/flashcards/VerticalFeedStage.tsx:1063` hardcodes `max-w-[780px]` on the hero card column:
  ```tsx
  <div className="relative flex min-w-0 flex-1 max-w-[780px] flex-col">
  ```
- Line `977` (horizontal rail) and the sticky bottom rating dock also hardcode `max-w-[780px]`.
- Meanwhile, `src/lib/appearance.ts` (`--sk-flashcard-stage-max-width`) only varies between `860px / 960px / 1080px / 1240px`. Because the inner card is trapped inside `max-w-[780px]`, switching `窄 / 正常 / 宽 / 铺满` leaves massive unused side margins in `wide` and `full` tiers (as visible in Screenshot 3)!

## 2. Design & Technical Specification

### 2.1 Telemetry-Weighted Deterministic Per-Card Masonry Profile (`src/lib/flashcard-preview.ts`)
- Upgrade / extend `computeColumnSeededMasonryProfile` (keeping backward compatibility for legacy callers while introducing telemetry-aware `computeWeightedMasonryProfile`):
  ```ts
  export interface MasonryWeightTelemetry {
    cardId: string;
    colIdx: number;
    importanceTier?: 'S' | 'A' | 'B' | 'C' | 'D';
    lapses?: number;
    reps?: number;
    masteryLevel?: number; // 1..5
    boosted?: boolean;
    starred?: boolean;
    flagged?: boolean;
    leechThreshold?: number;
    contentLength?: number; // combined front+back char length
  }

  export type MasonryVisualWeight = 'hero' | 'elevated' | 'standard' | 'compact';

  export interface WeightedMasonryProfile {
    seed: number;            // deterministic 32-bit hash unique to (cardId, colIdx, telemetryBucket)
    weightScore: number;     // 0..100 normalized visual priority score
    weightTier: MasonryVisualWeight;
    frontMaxHeightRem: number;   // e.g. 8.5rem .. 18.5rem (unclipped floor respected!)
    backMaxHeightRem: number;    // e.g. 11rem .. 34rem (dramatic organic variance!)
    cardMinHeightRem: number;    // guarantees visible rhythmic height differentiation even in front-only mode!
    frontPaddingClass: string;   // subtle breathing scale for high-weight hero cards
    accentRingClass: string;     // subtle Von Restorff visual prominence for hero/leech cards
  }
  ```
- **Deterministic Weight Formula (`weightScore` 0..100)**:
  - Importance base: `S: +38`, `A: +28`, `B: +16`, `C: +6`, `D: +0`.
  - Error / Lapse urgency: `Math.min(28, (lapses ?? 0) * 7)` (+ extra `+10` if `lapses >= leechThreshold`).
  - Mastery deficit: `masteryLevel === 1 ? +16 : masteryLevel === 2 ? +10 : masteryLevel >= 4 ? -12 : 0`.
  - User curation markers: `boosted ? +10 : 0`, `flagged ? +6 : 0`, `starred ? +4 : 0`.
  - Per-card deterministic jitter from `fnv1aHash(cardId + '::col-' + colIdx + '::salt')`: adds `[-9, +9]` controlled organic stagger so two cards with identical telemetry still never align horizontally across columns!
- **4 Visual Weight Tiers (Authentic Waterfall Stagger + Zero Mid-Line Clipping)**:
  - `hero` (`weightScore >= 68`, e.g., S-tier or high-lapse leech): `backMaxHeightRem` in `26.5..34.5rem`, `frontMaxHeightRem` in `14..18.5rem`, `cardMinHeightRem` in `17.5..21.5rem` (in front-only mode: `12.5..16rem`), slightly richer padding (`p-4.5`), subtle left priority accent bar (`border-l-[3px] border-l-sem-core/70` or `border-l-primary/70` without noisy colored fills).
  - `elevated` (`45 <= weightScore < 68`, e.g., A-tier or weak B-tier): `backMaxHeightRem` in `20..26rem`, `frontMaxHeightRem` in `11.5..14.5rem`, `cardMinHeightRem` in `13.5..17rem` (front-only: `10..12.5rem`).
  - `standard` (`22 <= weightScore < 45`): `backMaxHeightRem` in `14.5..19.5rem`, `frontMaxHeightRem` in `9.5..12rem`, `cardMinHeightRem` in `10.5..13.5rem` (front-only: `8.25..10.25rem`).
  - `compact` (`weightScore < 22`, e.g., mastered C/D cards): `backMaxHeightRem` in `10.5..14rem`, `frontMaxHeightRem` in `8..9.5rem`, `cardMinHeightRem` in `8.25..10.25rem` (front-only: `6.75..8rem`).
- **Front-Only Mode Anti-Collapse**:
  - Even when toggling `仅看正面`, high-priority/error cards naturally display extra structured study telemetry preview cues (e.g., exam-focus hint / lapse callout / cloze count / subtle airy spacing via `cardMinHeightRem`) and never collapse into a flat uniform grid, while respecting full inline cloze rendering without ugly mid-word cuts!
- **Same-Column Width Preserved**: All columns remain strictly equal width (`flex-1 min-w-0`), honoring v4.8.7's feedback ("还是改为同宽度好了"), while vertical height rhythm is vividly staggered by real learning telemetry + per-card seed!

### 2.2 Unlocking True 4-Tier Display Width for Immersive Flashcards
- Update `CONTENT_WIDTH_PRESETS` in `src/lib/appearance.ts` and root defaults in `src/styles/tokens.css`:
  - Add a dedicated CSS custom property **`--sk-flashcard-card-max-width`** alongside `--sk-flashcard-stage-max-width`:
    | Width Tier | `--sk-page-max-width` | `--sk-flashcard-card-max-width` (Card Body) | `--sk-flashcard-stage-max-width` (Card + Rail + Optical Balance) |
    | :--- | :--- | :--- | :--- |
    | `narrow` (窄) | `1024px` | `720px` | `900px` |
    | `standard` (正常) | `1240px` | `880px` | `1080px` |
    | `wide` (宽) | `1440px` | `1080px` | `1300px` |
    | `full` (铺满) | `100%` | `min(100%, 1340px)` | `100%` |
  - Apply `--sk-flashcard-card-max-width` inside `applyAppearanceSettings()` (`src/lib/appearance.ts`).
  - Coordinate with Track C (`VerticalFeedStage.tsx`) so the hero card container, horizontal action bar, and bottom rating dock ALL bind to `max-w-[var(--sk-flashcard-card-max-width,880px)]` instead of the hardcoded `max-w-[780px]`!
  - In `full` width mode, keep generous horizontal padding (`px-4 sm:px-6`) and ensure vertical rail + optical spacer still center the card gracefully without squeezing against viewport edges.

## 3. Verification Criteria
- Unit tests verify `computeWeightedMasonryProfile`:
  - Strictly deterministic for identical inputs;
  - S-tier + high-lapse cards produce significantly higher `weightScore`, `weightTier === 'hero'`, and larger `backMaxHeightRem` / `cardMinHeightRem` than mastered D-tier cards;
  - Two identical-telemetry cards with different `cardId` / `colIdx` still produce staggered heights.
- Switching `narrow -> standard -> wide -> full` in Appearance visibly expands `--sk-flashcard-card-max-width` (`720px -> 880px -> 1080px -> min(100%, 1340px)`) with zero hardcoded `max-w-[780px]` remaining in `VerticalFeedStage.tsx`.
