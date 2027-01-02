# Spec 01 — Data Schema v6, Adaptive Long-Thinking Clock & Compressed Scratchpad Storage

## Scope & Objective
Establish the foundational data contracts, IndexedDB persistence tables, adaptive Anti-AFK long-thinking focus clock, and high-compression per-question scratchpad codec so all UI waves (Waves 1–3) build on rock-solid, zero-ambiguity primitives without `localStorage` quota blowups or false-positive exam idle deductions.

---

## 1. Dexie Schema v6 Incremental Upgrade (`src/engine/db.ts`)
Upgrade `ScholarKitDB` from `version(5)` to `version(6)` with strictly additive stores (zero breaking migrations for v5 users):

| Table | Indexes | Purpose & Lifecycle |
| :--- | :--- | :--- |
| `questionTags` | `id, courseId, [courseId+usageCount]` | Course-scoped canonical tag registry (`id`, `courseId`, `label`, `normalizedLabel`, `color: StudyColor`, `usageCount`, `createdAt`, `updatedAt`). Prevents ghost tags in filters. |
| `questionTagLinks` | `id, courseId, [courseId+examId+questionId], tagId` | Maps questions (`${courseId}:${examId}:${questionId}`) to up to **5** `tagId`s. Shared single source of truth across `ExamWorkbench`, `QuestionCard`, `DrawerQuestionPreview`, and `ErrorNotebook`. |
| `examScratchpads` | `id, courseId, [courseId+examId], updatedAt, expiresAt` | Per-question/page compressed drawing cache (`id = "${courseId}:${examId}:${questionId}:${pageIndex}"`). **NEVER written to `localStorage`**. 24h TTL (`expiresAt = updatedAt + 86_400_000`), automatically purged on app bootstrap GC and immediately deleted for `[courseId+examId]` upon exam submission or restart. |

### Exported DB Helpers (`src/engine/db.ts`)
- `listCourseQuestionTags(courseId)` -> sorted descending by `usageCount`, then `updatedAt`.
- `upsertQuestionTag(courseId, label, color)` -> validates Unicode weighted length (`<= 25.0`), deduplicates case-insensitively on `normalizedLabel`, increments/maintains `usageCount`.
- `setQuestionTags(courseId, examId, questionId, tagIds)` -> enforces hard max **5** tags per question, atomically recalculates affected `usageCount`s, prunes orphaned 0-usage tags optionally or retains registered tags only while count > 0 (confirm: keep count > 0 in ErrorNotebook combobox so 0-hit ghost tags are rejected).
- `loadExamScratchpadPage(courseId, examId, questionId, pageIndex)` / `saveExamScratchpadPage(...)` / `clearExamScratchpads(courseId, examId)` / `purgeExpiredScratchpads(nowMs)`.

---

## 2. Custom 5-Color Question Tag Pure Library (`src/lib/question-tags.ts`)
- **Unicode Weighted Length (`measureTagWeightedLength`)**:
  - Wide glyphs (CJK Unified Ideographs `0x4E00–0x9FFF`, Extension A `0x3400–0x4DBF`, CJK punctuation `0x3000–0x303F`, Fullwidth `0xFF00–0xFFEF`): weight **`2.5`**.
  - All other characters (ASCII/Latin/digits/symbols): weight **`1.0`**.
  - Hard limit: **`<= 25.0`** (`<= 10` pure Chinese chars or `<= 25` pure English chars).
- **Max Per Question**: `MAX_TAGS_PER_QUESTION = 5`.
- **Top-N Popular Pool**: `getTopUsedQuestionTags(tags, limit = 10)` returns at most 10 tags sorted by `usageCount DESC, updatedAt DESC` to prevent popover bloat.
- **Optimal 4-Stage Typo-Tolerant Matcher (`matchRegisteredQuestionTags`)** for ErrorNotebook combobox:
  - Filters strictly over registered tags with `usageCount > 0` (rejects ghost / 0-hit queries).
  - Empty query -> returns all registered tags sorted by `usageCount DESC`.
  - Non-empty query -> evaluates normalized string (`trim().toLowerCase()`) through 4 stages:
    1. Exact match (`score = 100`)
    2. Prefix match (`score = 88`)
    3. Substring match (`score = 74`)
    4. Ordered subsequence match (`score = 58`) OR Damerau-Levenshtein adjacent-transposition/typo tolerance (`maxDist = len <= 4 ? 1 : 2`, `score = 45 - dist * 10`).
  - Tie-breaker: `usageCount DESC`, then shorter `label.length ASC`. Runs purely locally in `< 1ms`.

---

## 3. Compact Compressed Scratchpad Codec (`src/lib/scratchpad-codec.ts`)
Addresses the 60-question heavy math exam storage constraint (~14,400 strokes = 14–27 MB in raw Fabric JSON -> compressed to **`< 0.5 MB`**):
- **Compact Vector Payload (`CompactScratchpadPayload`)**:
  - `v: 1`
  - `s`: stroke tuples `[colorIdx, widthHalfPx, x0, y0, dx1, dy1, ...]` where coordinates are quantized to `0.5px` integer units and simplified with **Ramer–Douglas–Peucker (RDP, `epsilon = 0.8px`)** to strip redundant 60–120Hz collinear points.
  - `shapes`: minimal geometric primitives (`line | rect | circle`) with quantized coordinates & color index.
  - `texts`: lightweight text blocks `{ x, y, text, colorIdx, fontSize }` (~60 B each).
- **Binary Compression**:
  - Uses native browser `CompressionStream('gzip')` / `DecompressionStream('gzip')` (with transparent plain UTF-8 fallback in unsupported environments) to store a `Blob` (`Uint8Array`) inside IndexedDB `examScratchpads`.
  - Benchmarks target: 14,400 typical math strokes across 60 pages serialize to **`< 500 KB`** total (`~5–8 KB` per single question page, `< 1ms` per page debounce save).
- **Safety Cap**: `MAX_STROKES_PER_PAGE = 2000` (soft banner inviting user to add Page 2 or clear page so low-spec devices never drop below 60fps).

---

## 4. Adaptive Long-Thinking Anti-AFK Clock (`src/lib/study-focus-timer.ts` & `src/engine/study-context.tsx`)
Fixes false-positive idle deductions on long math/subjective calculation questions and unifies the clock source:
- **Dynamic Per-Question Idle Threshold**:
  - Add `setDynamicIdleThresholdMs(ms: number | null)` to `StudyFocusClock` (overrides `SCENE_IDLE_THRESHOLD_MS[scene]` while active; cleared when leaving exam view).
  - Formula (`resolveExamQuestionIdleLimitSec(question)`):
    - Subjective / calculation / proof / essay (`short_answer`, `essay`, `calculation`, `case`, `composite`): `clamp(Math.round(estimatedSec * 1.6), 300, 600)` (5–10 min).
    - Objective (`single_choice`, `multiple_choice`, `true_false`, `fill_blank`): `clamp(Math.round(estimatedSec * 1.3), 120, 240)` (2–4 min).
- **Short Blur Grace (`blurGraceMs = 90_000`)**:
  - When `window.blur` fires while `document.visibilityState === 'visible'` (e.g., briefly checking an OS calculator or side-by-side reference), pause ticking immediately **without** immediately rebating the provisional thinking tail; if focus returns within `90s`, keep provisional tail intact so user does not lose pre-blur thinking. Rebate only on `document.hidden`, sleep jump, or blur > `90s`.
- **Retroactive Credit on Answer Submission (`creditLongThinkingOnAnswer`)**:
  - If the idle threshold trips during an unusually long calculation on question `Q`, and the user's very next action (within `2 * threshold`) is submitting/updating an answer on the *same* `Q`, recover up to `threshold` of recently-rebated provisional seconds for that question instead of cliff-dropping to 0.
- **Replace Hardcoded `45_000` ms in `ExamWorkbench.tsx:650`**:
  - Per-question `activeMs` vs `idleMs` telemetry uses the same `resolveExamQuestionIdleLimitSec(currentQuestion) * 1000` cutoff instead of the hardcoded 45s cap.
- **StudyContext Shared Signals (`src/engine/study-context.tsx`)**:
  - Lift `appearanceOpen` / `setAppearanceOpen` into `StudyContext` so `GlobalPreferencesCluster` works identically inside `AppShell` and `ExamWorkbench`.
  - Add `strictExamMode: boolean` & `setStrictExamMode(boolean)` to `StudyContext` so `SelectionAskBar` mutes its floating popup during strict CBT mock exams while preserving native browser text selection and `Ctrl+C`.

---

## 5. Verification Criteria
- `pnpm run typecheck` passes with 0 errors.
- Unit tests verify:
  - `measureTagWeightedLength` (`10` CJK = `25`, `11` CJK > `25`; `25` ASCII = `25`, `26` ASCII > `25`), Top-10 cap, and 4-stage typo-tolerant search (exact/prefix/substring/subsequence/transposition/zero-ghost rejection).
  - `scratchpad-codec` round-trip fidelity + 14,400-stroke 60-page compressed payload `< 500 KB`.
  - `StudyFocusClock` adaptive thresholds (120–240s objective, 300–600s subjective), 90s visible-blur grace preservation, and retroactive credit on same-question answer.
