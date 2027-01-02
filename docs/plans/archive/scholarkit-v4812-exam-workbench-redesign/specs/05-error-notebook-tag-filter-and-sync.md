# Spec 05 — ErrorNotebook 5-Color Tags & Anti-Ghost Typo-Tolerant Combobox Filter

## Scope & Objective
Synchronize the custom 5-color Question Tag system into `ErrorNotebook.tsx` so wrong items display and edit the exact same tags created in `ExamWorkbench`, and provide both 5-color tag filtering and an anti-ghost, usage-sorted, typo-tolerant registered-tag combobox inside `InlineCollapsibleFilterBar`.

---

## 1. Error Card Header Tag Display & Inline Editing (`src/components/retention/ErrorNotebook.tsx`)
- Inside each error item card header (both Active "待攻克" and Resolved "已攻克" tabs), immediately after the existing metadata row (`urgency -> guess -> qType -> QID · examTitle · relativeDate`):
  - Render the exact same short gray vertical divider (`<span aria-hidden="true" className="mx-1 h-3.5 w-px bg-border-strong/75" />`).
  - Auto-display all 5-color tags attached to `(courseId, item.examId, item.questionId)` using the shared `<QuestionTagPicker />` component (always visible in ErrorNotebook; supports direct adding/removing with the same Top-10 popular pool, `<= 5` per question, and Unicode weighted length cap).
- Any tag added or removed in `ErrorNotebook` immediately reflects in `ExamWorkbench` review and `DrawerQuestionPreview` (and vice versa) via the shared `StudyContext` / Dexie `questionTags` + `questionTagLinks` state.

---

## 2. Anti-Ghost Typo-Tolerant Registered Tag Filter (`src/components/retention/QuestionTagFilterCombobox.tsx`)
Add a dedicated reusable combobox primitive built cleanly with existing ScholarKit popover/linear-icon visual grammar:
- **Anti-Ghost Registration Guarantee**:
  - Options list is populated **exclusively** from currently registered course tags with `usageCount > 0` (tags attached to at least one question in the course; optionally scoped to tags present in ErrorNotebook or showing exact error-item hit count per tag so selecting any option is guaranteed meaningful and never creates an arbitrary ghost filter string!).
  - Sorted strictly descending by `usageCount` (number of tagged questions/errors).
- **Search Input + 4-Stage Optimal Matcher (`matchRegisteredQuestionTags`)**:
  - Typing into the dropdown search input runs the 4-stage matcher (`Exact > Prefix > Substring > Ordered Subsequence > Damerau-Levenshtein <=1–2 edits`) + usage-count tie-break.
  - Pressing `Enter` selects the top matched registered tag (never commits raw unmatched typo text as a ghost filter).
  - Supports multi-select tag pills with one-click clear and displays live count badge per tag item (`×N`) + ACV color dot.

---

## 3. Integration into `ErrorNotebook` Filter Bars (`src/components/retention/ErrorNotebook.tsx`)
Inside both Active and Resolved `<InlineCollapsibleFilterBar>` panels (strictly adhering to `FilterSection` rules & zero duplicate filter entries):
- **Filter Section A — Tag Color Filter**:
  - Row of 5 ACV study color pills (`红 / 黄 / 绿 / 蓝 / 紫`) + `全部` reset; selecting one or more colors filters wrong items carrying at least one tag of the selected color(s).
- **Filter Section B — Specific Registered Tag Combobox**:
  - Mount `<QuestionTagFilterCombobox />` allowing multi-select of registered tags (AND/OR semantics: match items carrying any selected tag, combined with color/reason/exam/date filters cleanly).
- Include active tag color & tag ID counts in the collapsed `InlineCollapsibleFilterBar` summary badge and ensure the `重置筛选` button clears both tag color and selected tag IDs.

---

## 4. Verification Criteria
- Creating a tag on a question in `ExamWorkbench` and navigating to `ErrorNotebook` immediately shows that tag on the corresponding error card and registers it in the filter combobox sorted by usage count.
- Typing misspelled or partial queries (e.g. `注意粒`, `tansformer`, `边界`) in `QuestionTagFilterCombobox` surfaces the intended registered tag cleanly, and pressing `Enter` on an unmatched nonexistent string does NOT insert a 0-hit ghost tag filter.
- Passes `pnpm run audit:ui` (no raw `<select>`, no floating icons outside `UnifiedSelect`, no nested fieldsets).
