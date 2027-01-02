# Spec 03: Learner-First Masonry Visual Weighting Model (Personal Fragility > Exam ROI Multiplier > Intent > Jitter)

- **Version**: `v1.0.0`
- **Owner Track (Swarm)**: `w489-masonry-weights`
- **Owned Files**:
  - `src/lib/flashcard-preview.ts` (Re-architect `computeWeightedMasonryProfile` weighting formula & export transparent `MasonryWeightBreakdown` telemetry)
  - `src/components/retention/flashcards/FlashcardMasonrySkimView.tsx` (Coordinate cleanly: ONLY if `profile` prop usage or `data-masonry-primary-driver` needs wiring; avoid touching Top-Left tags owned by `w489-flashcard-tags` — actually keep `FlashcardMasonrySkimView.tsx` owned SOLELY by `w489-flashcard-tags`, while `w489-masonry-weights` owns ONLY `src/lib/flashcard-preview.ts` and `tests` helper validation! Zero file overlap!)

## 1. Root-Cause Analysis of Current v4.8.8 Weight Inversion

Inspecting `src/lib/flashcard-preview.ts:661-690`:
```ts
// Current v4.8.8 formula (FLAWED BUSINESS PRIORITY!):
// importanceBase: S=38, A=28, B=16, C=6, D=0  <-- STATIC TEXTBOOK TAG DOMINATES!
// lapseUrgency:   min(28, lapses*7) + (isLeech ? 10 : 0)
// masteryDelta:   L1=+16, L2=+10, L4-5=-12
// curationBonus:  boosted=10, flagged=6, starred=4
// jitter:         [-9, +9]
```
**Why this violates the learner's real goal**:
1. **Static Importance Overpowers Personal Weakness**: System-assigned `S` (+38) outweighs `masteryLevel=1` (+16) by **2.375×**!
2. **Mastered S-Tier Hogging Screen Real Estate**: A card the learner has **already mastered** (`mastery=5, lapses=0, S-tier`) gets `16 + 38 - 12 = 42` (top of `standard`, or up to `51` = `elevated` with positive jitter!), stealing visual prominence from a **B/C-tier card the learner actually struggles with** (`mastery=1, lapses=1, C-tier` = `16 + 6 + 7 + 16 = 45`)!
3. **Oversized Random Jitter (`±9`)**: `18`-point jitter span can accidentally swap adjacent priority tiers.

## 2. Learner-First Business-Semantic Weighting Architecture

**Business Objective of Pre-Exam Masonry Skim**: Maximize exam-score retention per minute of scanning by giving **maximum visual weight (height & focus)** to cards with the **highest personal forgetting risk × exam score leverage**, while shrinking already-mastered cards into crisp quick-confirm tiles!

### 2.1 Four-Layer Weighted Formula (`0..100` Normalized Score)

| Priority Layer | Max Budget (~Share) | Exact Mathematical Specification | Business & Cognitive Rationale |
| :--- | :---: | :--- | :--- |
| **Layer 1: Personal Memory Fragility (PRIMARY DRIVER)** | **62 pts (~62%)** | • **Error/Lapse Burden (0..38 pts, diminishing marginal curve)**: `lapses === 0 ? 0 : lapses === 1 ? 10 : lapses === 2 ? 19 : Math.min(27, 19 + (lapses - 2) * 4)` + `(isLeech ? 11 : 0)` → max **38 pts**.<br>• **Mastery Deficit (-18..+24 pts)**: `L1 (Unfamiliar): +24`, `L2 (Weak): +16`, `Unrated/New (0): +10`, `L3 (Consolidating): +6`, `L4 (Solid): -10`, `L5 (Mastered): -18`. | **Learner's own mistakes & current mastery deficit are the #1 determinant of score loss.** A weak or repeatedly forgotten card MUST dominate attention regardless of textbook label. |
| **Layer 2: System Importance ROI Regulator (SECONDARY MULTIPLIER)** | **20 pts (~20%)** | • Raw exam value: `S: 20, A: 14, B: 8, C: 3, D: 0` (unknown: `6`).<br>• **Mastery Attenuation Gate**: If card is **solidly mastered** (`masteryLevel >= 4 && !isLeech && lapses === 0`), apply **`0.35×` attenuation** (`S` drops from `+20` → `+7`, `A` → `+5`)! If `masteryLevel >= 4 && lapses > 0 && !isLeech`, apply `0.6×`. When unmastered/fragile (`masteryLevel <= 3 || isLeech`), `1.0×` full ROI boost applies! | Exam importance amplifies **unresolved** risk (`S + Weak` > `C + Weak`), but **never** lets an already-mastered S-tier card crowd out genuine personal weak spots! |
| **Layer 3: Explicit User Curation Intent** | **16 pts (~12–16%)** | `Math.min(16, (boosted ? 10 : 0) + (flagged ? 7 : 0) + (starred ? 4 : 0))` | Respects explicit learner agency (wrong-exam boost, personal flag, star). |
| **Layer 4: Anti-Alignment Micro-Jitter & Content Nudge** | **±6 pts (~6%)** | • Deterministic per-card + per-column FNV-1a jitter shrunk to **`[-6, +6]`**.<br>• Subtle content length nudge: `0..3` pts (`safeContentLength > 180 ? min(3, floor((len-180)/240)) : 0`). | Breaks mechanical equal-height grid alignment across adjacent columns while **never** inverting learner priority tiers! |

- Baseline offset: `base = 18` → `rawScore = 18 + lapseBurden + masteryDelta + effectiveImportance + curationBonus + contentNudge + jitter`, clamped `[0, 100]`.
- Export `weightBreakdown: { personalFragility: number; effectiveImportance: number; curationIntent: number; jitter: number; primaryDriver: 'fragility' | 'weakness' | 'intent' | 'roi' | 'mastered' }` inside `WeightedMasonryProfile` for transparent testing, debugging, and tooltips!

### 2.2 Concrete Priority Sanity Table (Zero Inversion Proof)

| Card Scenario | Fragility (Lapses+Mastery) | Effective Importance | Curation | Typical Score (w/o jitter) | Resulting Tier | Visual Prominence |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **S-tier + Leech×5 + Weak L1** | `38 + 24 = +62` | `+20` (1.0×) | `+10` (boost) | **100** (clamped) | **`hero`** | Maximum waterfall prominence (`26.5–34.5rem`) |
| **C-tier + Leech×4 + Weak L2** | `34 + 16 = +50` | `+3` (1.0×) | `0` | **71** | **`hero`** | Learner's personal weak spot beats mastered S-tier! |
| **B-tier + 2 lapses + Weak L2** | `19 + 16 = +35` | `+8` (1.0×) | `0` | **61** | **`elevated`** | Tall prominent review card (`20–26rem`) |
| **S-tier + Unrated New + 0 lapses** | `0 + 10 = +10` | `+20` (1.0×) | `0` | **48** | **`elevated`** | High-value unseen topic gets proper first-pass focus |
| **B-tier + Consolidating L3 + 0 lapses** | `0 + 6 = +6` | `+8` (1.0×) | `0` | **32** | **`standard`** | Balanced medium card (`14.5–19.5rem`) |
| **S-tier + Mastered L5 + 0 lapses** | `0 - 18 = -18` | **`+7` (0.35× attenuated!)** | `0` | **7 → 13** (w/ jitter) | **`compact`** | Crisp compact check tile (`10.5–14rem`) — zero clutter! |
| **D-tier + Mastered L5 + 0 lapses** | `0 - 18 = -18` | `0` | `0` | **0 → 6** | **`compact`** | Minimal background quick-pass tile |

- Keep all `Number.isFinite` guards (from v4.8.8 Challenger fix) 100% intact!
- Tier thresholds (`hero >= 68`, `elevated >= 45`, `standard >= 22`, `compact < 22`) remain crisp and well-calibrated for this distribution.

## 3. Verification Criteria
- Unit tests mathematically verify **Learner-First Dominance**:
  1. `C-tier + leech(4) + L2 weak` strictly scores HIGHER than `S-tier + mastered(L5) + 0 lapses` across ALL column indices and seeds (even worst-case jitter!).
  2. `S-tier + mastered(L5) + 0 lapses` strictly lands in `compact` (never `elevated` or `hero`!).
  3. Within the same unmastered fragility level, `S-tier > A-tier > B-tier > C-tier > D-tier` still holds cleanly (ROI multiplier works!).
  4. `NaN`/`Infinity` hostile fuzz tests continue passing with zero non-finite outputs.
