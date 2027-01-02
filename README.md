# ScholarKit — Bilingual Course Notes, Mock Exams & AI Study Workbench

> **Turn dense lecture slides, textbooks, and engineering docs into a zero-CDN bilingual study workbench (`笔记制作` / `双语学习笔记`), university-grade mock-exam platform (`习题制作` / `模拟考卷`), OLAP learning analytics suite, FSRS active-recall flashcard studio, and clean-room BYOK AI Tutor — powered by React 19, Vite 8, Tailwind v4 (OKLCH), KaTeX, Shiki, Mermaid, `ts-fsrs`, and portable AI Agent Skills (`lecture-notes-making` & `course-exam-making`).**

[![Live Studio Demo](https://img.shields.io/badge/Live_Demo-Full_Studio_Workbench-2563eb?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/)
[![Live Analytics Sandbox](https://img.shields.io/badge/Live_Sandbox-3--Persona_Analytics_Reports-10b981?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/demo.html)
[![Offline Single-File HTML](https://img.shields.io/badge/Offline_HTML-AI301_Zero--CDN_Portable-f59e0b?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/portable.html)
[![Native Storybook](https://img.shields.io/badge/Design_System-Native_Storybook-7c3aed?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/storybook/)

[![CI](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml)
[![Deploy Pages](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/pages.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Vite 8](https://img.shields.io/badge/Vite-8-646cff)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6)
![Tests](https://img.shields.io/badge/Tests-252_Passing-10b981)
![Themes](https://img.shields.io/badge/Themes-22_Curated_ACV-6366f1)
![UI Governance](https://img.shields.io/badge/UI_Governance-C1--C13_%C2%B7_21_Rules-0ea5e9)

**English** | [简体中文](README.zh-CN.md)

---

<p align="center">
  <img src="docs/assets/showcase/01-hero-study-workbench.png" alt="ScholarKit Split Bilingual Study Workbench on AI301 showing multi-KB switcher, 1-5 mastery scale, 5-color flags, independent relation rows, pinned note bar, pure-CSS annotation bubble, KaTeX math, linked question drawer chips, and resizable collapsible TOC rail" width="100%" />
  <br />
  <em><strong>Live Browser Capture (AI301 Flagship Course · Split Bilingual Mode):</strong> Item-aligned bilingual concept cards, independent prerequisite/unlock/confusable relation rows, pinned personal note preview, pure-CSS paper-ink annotation bubbles, 5-color highlights &amp; wavy underlines, build-time KaTeX math, in-place single-question drawer chips, and a resizable collapsible 5-color mastery TOC rail.</em>
</p>

## Live Interactive Demos (Pre-Seeded with High-Sample Study & Telemetry Data)

Explore every feature immediately in your browser — **100% static, zero backend, zero sign-up**:

| Live Deployment | What You Can Try Right Away |
| :--- | :--- |
| **[Full Studio Workbench](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/)** | Complete 3-KB showcase (**`AI301`** 4-week flagship course with 24 concepts &amp; 48 mock-exam Qs + **`COMP3021`** Database Systems + **`ADR-OPS`** Engineering ADR KB) pre-seeded with Scale Break exam countdown, dual-mode 7-day study plan, 5-level mastery, 5-color ACV-adapted marks, Cloze Studio personal cards, custom collections, 5 progressive mock-exam attempts with longitudinal funnel, 45-day learning analytics &amp; rule-routed diagnostics, FSRS Catalog / Weighted Masonry / Immersive multi-style rail, DAG ⇄ VOSviewer bubble graph, and zero-key AI Tutor demo threads. |
| **[3-Persona Analytics &amp; Exam Sandbox](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/demo.html)** | Pure in-memory sandbox comparing **3 simulated student profiles** (*Desktop Full-Signal Sprint*, *Touch Zero-Tag Graceful Fallback*, *Pre-Exam Crisis Rescue*) across Objective × Subjective 4-quadrant matrices, difficulty ladders, answer-reversal funnels, interactive pacing histograms, 30-day FSRS load waves, and rule-routed + archived AI diagnostic reports. |
| **[AI301 Portable Single-File HTML](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/portable.html)** | Self-contained zero-CDN offline HTML artifact with inlined React, KaTeX `.woff2` math fonts, Shiki dual-theme code, Mermaid vector SVGs, and Base64 local architecture diagrams (`Save Page As...` works completely offline via `file://`). |
| **[Native Component &amp; Page Storybook](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/storybook/)** | Interactive Vite 8 design-system gallery verifying all atomic primitives, **Contracts `C1–C13`**, 22 Light/Dark ACV themes, 3 responsive viewports (`1440` / `1024` / `390`), and side-by-side 9-page layout alignment. |

---

## End-to-End 3-Stage Learning Pipeline

ScholarKit pairs a **strict Zod-validated zero-runtime static compiler** with two cross-platform **AI Agent Skills** (`lecture-notes-making` &amp; `course-exam-making`) for **Codex**, **Claude Code**, and **Antigravity**:

```mermaid
flowchart LR
  subgraph S1["Stage 1 · Extract & Verify (lecture-notes-making)"]
    A1["Lecture PDFs / Docs"] --> A2["On-Demand OCR & Visual Check<br/>prepare_lecture.py / pdf-image-reader"]
    A2 --> A3["Textbook Cross-Verification<br/>& Slide Errata Flagging"]
    A3 --> A4["Atomic Concepts (0–100 Importance)<br/>+ 6 Typed Semantic Relations"]
  end

  subgraph S2["Stage 2 · Study & Active Recall (Study Workbench)"]
    B1["Schema v1.0 Semantic Markdown<br/>modules/*.md + course.yaml"] --> B2["Zero-Runtime Build Pipeline<br/>KaTeX · Shiki · Mermaid · Base64"]
    B2 --> B3["4-State Bilingual Lens · Cloze Studio<br/>5-Color ACV Marks · Collections · AI RAG"]
  end

  subgraph S3["Stage 3 · Exam, Diagnostics & FSRS (Retention Loop)"]
    C1["Zod-Validated Exam YAML<br/>8 Question Types + Difficulty/Taxonomy"] --> C2["Practice / Timed Exam Workbench<br/>Split Zoom · Strikethrough · Rubrics"]
    C2 --> C3["OLAP & Rule-Routed Diagnostics<br/>FSRS Catalog/Masonry/Immersive · Graphs"]
  end

  A4 --> B1
  B3 -. "conceptIds links & zero-jump Question/Context Drawers" .-> C1
  C3 -. "Weakness signals, Study Timer & FSRS priority loop" .-> B3
```

---

## Complete Feature Showcase

> We combine **27 verified high-resolution static screenshots** (Light &amp; Dark themes) for crisp pixel-level inspection with **5 focused animated GIFs** (`500 KB–1.1 MB` each) demonstrating real multi-step interactive workflows.

### 1. Course Mastery Overview, Scale-Break Exam Countdown &amp; Dual-Mode Study Plan

Designed with a single clean page-sheet container (eliminating nested card clutter), an asymmetric KPI strip applying the **Zeigarnik Open-Loop** progress indicator, and a high-impact **Scale Break** exam countdown with an inline preset `<UnifiedDateTimePicker>`:

<p align="center">
  <img src="docs/assets/showcase/12-mastery-dashboard.png" alt="Course Mastery Overview showing Scale Break countdown (08 days 18 hours), built-in preset UnifiedDateTimePicker, unified 4-metric KPI strip with 80% target line, quick mastery/flag jump chips, and Dual-Mode Rule + AI 7-Day Study Plan" width="100%" />
  <br />
  <em><strong>Course Mastery Overview (<code>学习总览</code>):</strong> Scale Break exam countdown with dual-track readiness bars (<code>考前窗口推进</code> vs. <code>核心考点就绪度 S/A</code>), custom-styled <code>&lt;UnifiedDateTimePicker&gt;</code> with built-in exam presets, unified 4-column asymmetric KPI strip, 1–5 mastery &amp; 5-color flag quick jumps, and a toggleable <strong>Rule-Routed / Pinned AI 7-Day Study Plan</strong>.</em>
</p>

---

### 2. Bilingual Reading, Active Recall Clozes, Unified 5-Color Annotations &amp; Collections

Every compiled module cleanly separates reading density (`Study` / `Cram`), 4-state bilingual lens (`EN` / `EN+ZH` / `Split` / `ZH`), 3-mode global &amp; per-card cloze filtering (`All` / `Personal Only` / `Hidden`), active-recall clozes (`Alt+C`), resizable left/right sidebars, and collapsible section TOC:

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/02-bilingual-blocks-widgets.png" alt="Full bilingual stacked comparison matrix, faded step-by-step worked numerical trace example, and semantic callouts" width="100%" />
      <br />
      <strong>Full Bilingual Pedagogical Blocks (<code>::::compare</code>, <code>::::example</code>, Callouts)</strong><br />
      <sub>Paired <code>:::en</code> / <code>:::zh</code> comparison matrices with 1-click <code>[!]</code> key-difference highlighting, faded step-by-step worked traces, collapsible proofs, pitfall alerts, and <code>:term</code> hovercards.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/03-selection-askbar.png" alt="Adaptive SelectionAskBar showing 5-color highlight and wavy underline swatches, quick note, Cloze Studio, remove-cloze action, search, and 5 AI actions" width="100%" />
      <br />
      <strong>Adaptive <code>SelectionAskBar</code> &amp; Pure-CSS Paper-Ink Annotation Bubbles</strong><br />
      <sub>Select any text (including partial selections across clozes) to apply 5-color highlights/wavy underlines, attach notes with pure-CSS speech bubbles, create or safely batch-delete clozes without accidental hover-<code>x</code> clicks, search notes, or pre-fill <strong>5 AI actions</strong>.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/04-cloze-studio-modal.png" alt="Interactive Cloze Studio Modal with live split preview, undo/redo history, 12-format editor toolbar, color-linked highlight conversion, and minimal-path system card overlay" width="100%" />
      <br />
      <strong>Interactive Cloze Studio (<code>&lt;ClozeStudioModal&gt;</code>) + Undo/Redo</strong><br />
      <sub>Auto-expanding split live preview, full Undo/Redo (`Ctrl+Z`/`Ctrl+Y`), personal-first cloze manager, highlight-color-linked <code>{{@red|...}}</code> conversion synced to FSRS flashcards, and non-destructive <strong>minimal-path Myers diff overlay</strong> allowing edits and reversible logical deletion on system cards too.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/05-composable-filter-bar.png" alt="Mouse-first 5-group orthogonal composable linear checkbox filter bar with real-time hit count and scoped action launchers" width="100%" />
      <br />
      <strong>5-Group Orthogonal Composable Filter Bar (<code>\</code>) &amp; <code>Cmd+K</code> Command Hub</strong><br />
      <sub>Combine 5-color flags, <code>1–5</code> mastery + unassessed, S/A/B/C/D importance tiers, study signals, and custom collections — paired with a redesigned top-pinned Quick Actions <code>Cmd+K</code> search hub.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/06-collections-workbench.png" alt="Multi-group custom Collections workbench with unified page sheet, inline filter bar, split bilingual concept card, independent relation row, pinned personal note preview, and zero-jump launchers" width="100%" />
  <br />
  <em><strong>Multi-Group Custom Collections Workbench (<code>收藏夹</code>):</strong> Single-sheet unified layout with zero duplicate counters, color-coded custom collections (<code>重点收藏</code>, <code>考前必背 · 公式推导</code>, <code>推理系统高频坑</code>, <code>训练显存与后训练对齐</code>), inline collapsible filters, pinned-note priority preview, and 1-click scoped FSRS or mock-exam launchers.</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/demo-active-recall-and-cloze.gif" alt="Interactive workflow recording: Split bilingual concept reading, global cloze active recall, and single-cloze inline toggle" width="92%" />
  <br />
  <em><strong>Interactive Active-Recall Cloze Demo:</strong> Switch to Split bilingual reading &rarr; toggle global active-recall clozes &rarr; click individual blanks to reveal/hide answers while retaining clean boundary-to-boundary text selection.</em>
</p>

---

### 3. FSRS Active-Recall Flashcards Suite: Catalog Grid, Weighted Masonry &amp; Immersive Rail

Redesigned end-to-end from visual perception &amp; cognitive psychology principles (**Fixed-Width Left Visual Anchor** + **Morphological/Length Clustering** + **Learner-First Masonry Weighting** + **4-Tier Content Width** + **Multi-Style Customizable Sticky Rail**):

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/13-flashcards-setup-catalog.png" alt="Flashcards Setup Catalog Grid showing Fixed-Width Left Visual Anchor [S/A/B/C] followed by Health/Mastery Pill [易忘 ×6] and 4-Color Type Pill [概念], zero-overlap right Star/Flag slots, and 1-click Skim or Immersive Focus launch" width="100%" />
      <br />
      <strong>Flashcard Setup Catalog Grid (Visual Anchor + Form Clustering)</strong><br />
      <sub>Every card aligns a fixed <code>20×20px</code> <strong><code>S/A/B/C/D</code> Tier Anchor</strong> on the left edge followed by adjacent wide pills <code>[Health/Mastery]</code> + <code>[4-Color Type]</code>, with dedicated right-hand Star/Flag slots and 1-click entry into <strong>Pre-Exam Skim</strong> or <strong>Immersive Focus</strong>.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/13b-flashcards-masonry-skim.png" alt="Nord Dark Theme Pre-Exam Weighted Masonry Skim View showing equal-width staggered multi-column cards with both front and back expanded, KaTeX math, ACV dark underlines, and learner-first height weighting" width="100%" />
      <br />
      <strong>Pre-Exam Weighted Masonry Skim View (Nord Dark Theme)</strong><br />
      <sub>Read-only rapid pre-exam sweep with equal-width staggered columns showing front &amp; back together; card visual weight prioritizes <strong>Learner Weakness (65%)</strong> (lapses, low mastery, overdue) over System Importance (35%). Click any card for side-by-side preview &amp; collapsible edit panel.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/13c-flashcards-immersive-rail.png" alt="Immersive Focus Flashcard Stage with 4-tier wide canvas, active study timer, flipped KaTeX back, single-column action rail, 5-step undo memory, and sticky bottom 4-tier FSRS rating bar" width="100%" />
      <br />
      <strong>Immersive Focus Stage + Sticky Bottom Rating &amp; Study Timer</strong><br />
      <sub>Full-page scrolling with sticky bottom FSRS rating tray (<code>Again</code> / <code>Hard</code> / <code>Good</code> / <code>Easy</code>), keyboard/swipe navigation (<code>J/K</code>, <code>←/→</code>, <code>Space</code> flip/unflip, 5-step undo), <strong>5-sector Radial Mastery Ring</strong>, anti-idle study timer, and encouraging exit confirmation modal.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/13d-deck-settings-rail-dnd.png" alt="Optical-centered wide Review Settings modal showing 4 dock positions, 5 rail styles including Square and Circle Minimal Icon Strip, live dual-state preview, zero-jitter outrigger divider DnD, and Tab-Scoped Info button" width="100%" />
      <br />
      <strong>Optical-Centered Review Settings, Rail DnD &amp; Tab-Scoped Info</strong><br />
      <sub>Dock the action rail on <strong>Left / Right / Sticky Top / Sticky Bottom</strong> across 5 styles (single/dual/staggered circles, compact rectangle, <strong>Square &amp; Circle Minimal Icon Strips</strong>); reorder via zero-jitter drag-and-drop &amp; outrigger fold divider (<code>&gt;----&lt;</code>) with live dual-state preview and <strong>Tab-Scoped Info</strong> guidance.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/demo-flashcards-immersive-masonry.gif" alt="Interactive Flashcards Suite Demo: Catalog Grid -> Weighted Masonry Skim -> Immersive Focus flip -> Review Settings Minimal Icon Rail & Tab-Scoped Info" width="92%" />
  <br />
  <em><strong>FSRS Flashcards End-to-End Demo:</strong> Browse filtered Catalog Grid &rarr; sweep cards in Pre-Exam Weighted Masonry &rarr; flip inside Immersive Focus &rarr; customize Minimal Circle Icon Rail &amp; inspect Tab-Scoped Info inside optical-centered Review Settings.</em>
</p>

---

### 4. University-Grade Mock Exam Workbench, Split Zoom &amp; Scale-Break Diagnostics

Supports **all 8 question types** (`single_choice`, `multi_choice`, `true_false`, `roman_combo`, multi-blank partial-credit `fill_blank`, `code_trace`, `short_answer`, and multi-part `composite`), Practice &amp; Timed Exam modes, auto-saved drafts, right-click strikethrough, confidence tagging (`sure` / `unsure` / `guess`), and **zero-jump single-question review drawers**:

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/07-exam-split-zoom.png" alt="Mock exam workbench with non-blocking Left-Right Split Zoom architecture diagram and graded multiple-choice Chinese distractor rationales" width="100%" />
      <br />
      <strong>Non-Blocking Split Zoom (<code>对照放大</code>) + Distractor Rationales</strong><br />
      <sub>Expand full-width diagrams into cursor-anchored pan/zoom Left-Right or Top-Bottom split panes (up to <code>400%</code>) while answering and inspecting per-option Chinese <code>rationaleZh</code> breakdowns live.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/08-exam-composite-rubric-drawer.png" alt="Composite multi-part exam question with bilingual clickable Rubric self-grading docked beside the zero-blur resizable ContextDrawer" width="100%" />
      <br />
      <strong>Composite Rubric Self-Grading + Zero-Blur Resizable Drawer</strong><br />
      <sub>Mix auto-graded blanks and subjective derivations with clickable bilingual Rubrics, and dock any source <code>KnowledgeCard</code> + comparison table side-by-side in the resizable <code>ContextDrawer</code> with zero blur or interaction lock.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/09-exam-diagnostic-workspace.png" alt="Scale-Break Peak-End Exam Diagnostic Report showing 77% real score, 70% true mastery, 92s average focus time, highlight banner, loss taxonomy, top-3 actionable insights, and synchronized Assessment-Type + Concept-Petal + Pacing charts" width="100%" />
  <br />
  <em><strong>Scale-Break Exam Diagnostic Workspace (<code>考后多维诊断报告</code>):</strong> Peak-End highlight banner, Scale Break primary score (<code>77%</code> vs. <code>70%</code> guess-adjusted true mastery), loss-attribution breakdown, top-3 actionable root-cause findings, cross-linked Assessment-Type / Concept-Petal / Pacing Histogram charts with clickable legend filters, brush-to-slice &amp; 1-click reset, and <strong>zero-jump single-question review drawers</strong>.</em>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/demo-exam-split-zoom-drawer.gif" alt="Exam Split Zoom and ContextDrawer motion demo" width="100%" />
      <br />
      <strong>Exam Split Zoom &amp; Zero-Blur Drawer Demo</strong><br />
      <sub>Grade an illustrated item &rarr; unfurl Left-Right Split Zoom &rarr; switch to composite Rubric &rarr; drag-widen <code>ContextDrawer</code> side-by-side.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/demo-exam-report-drilldown.gif" alt="Exam Diagnostic Report drill-down demo from Longitudinal Archive through synchronized charts and pacing breakdown" width="100%" />
      <br />
      <strong>Diagnostic Archive &amp; Report Drill-Down Demo</strong><br />
      <sub>Open any historical mock attempt from the archive &rarr; inspect Scale Break score, synchronized dual charts, and pacing breakdown seamlessly.</sub>
    </td>
  </tr>
</table>

---

### 5. Learning Analytics, Longitudinal Archive, Weakness Notebook &amp; 3-Persona Sandbox

Built on Kimball-additive atomic telemetry, **anti-idle active study time tracking**, **zero-LLM educational-psychology rule-routed diagnostic interpretations**, and zero-dependency responsive SVG charts (`OlapCharts.tsx` + `SvgCharts.tsx`):

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/10-analytics-overview-charts.png" alt="Learning Analytics Global Overview displaying 4 asymmetric KPI metrics, 5-palette 45-day study activity heatmap with wheel-scroll passthrough, and rule-routed diagnostic insight banner" width="100%" />
      <br />
      <strong>Global Analytics Overview + Rule-Routed Insights</strong><br />
      <sub>Unified 4-metric asymmetric strip, 5-palette 45-day activity heatmap (smooth vertical wheel scroll-chaining), zero-LLM educational-psychology spacing diagnostics, and 1-click jump to the 3-Persona Sandbox.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/10b-analytics-longitudinal-archive.png" alt="Longitudinal Exam Archive showing 5 progressive attempts, elongated exam selector dropdown, and same-paper multi-attempt progression & error-closure funnel (+24% score gain, 7 errors fixed)" width="100%" />
      <br />
      <strong>Longitudinal Exam Archive &amp; Same-Paper Progression Funnel</strong><br />
      <sub>Compare any 2 attempts side-by-side or track same-paper evolution across 5 attempts (<code>53% → 77%</code>, <code>+24%</code> gain, <code>21s/Q</code> speedup, <code>7</code> historical errors closed) with elongated exam selector dropdowns.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/10b-analytics-retention-dumbbell.png" alt="30-day FSRS review load wave forecast, measured vs predicted retention curves, memory strength distribution, and per-chapter mastery bars" width="100%" />
      <br />
      <strong>30-Day FSRS Load Wave, Retention Curve &amp; Self-vs-Exam Dumbbell</strong><br />
      <sub>Forecast upcoming review peaks, compare measured vs. theoretical FSRS retrievability, pinpoint leech cards, and expose blindspots where note self-ratings exceed actual exam accuracy.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/11-analytics-3persona-sandbox.png" alt="Standalone 3-Persona Analytics Sandbox (/demo.html) showing simulated profile switcher, 4-highlight guided tour, and full Scale-Break diagnostic workspace" width="100%" />
      <br />
      <strong>Standalone 3-Persona Analytics Sandbox (<code>/demo.html</code>)</strong><br />
      <sub>Compare <em>Desktop Full-Signal Sprint</em>, <em>Touch Zero-Tag Graceful Fallback</em>, and <em>Pre-Exam Crisis Rescue</em> across 5 progressive mock attempts with 1-click guided diagnostic highlights.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/14-error-weakness-notebook.png" alt="Dual-tab Error and Weakness Notebook combining missed/guessed exam items with AI misconception memories, low mastery, leech FSRS signals, and active study timer" width="100%" />
  <br />
  <em><strong>Dual-Tab Error &amp; Weakness Notebook (<code>错题与薄弱点</code>):</strong> Aggregates missed &amp; lucky-guess exam items alongside AI misconception memories, low <code>1–3</code> mastery, and high-lapse FSRS signals—boosting review urgency non-destructively while tracking real active study duration.</em>
</p>

---

### 6. Dual-View Knowledge Graph, 22-Theme ACV Studio, Non-Course KBs &amp; Native Storybook

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/15-knowledge-graph-dag-dark.png" alt="Nord Dark theme Interactive Prerequisite DAG across 4 weeks and 24 concepts with 36 prerequisite chains, fixed top-right zoom HUD, mastery ramp badges, and minimap" width="100%" />
      <br />
      <strong>Interactive Prerequisite DAG (Nord Dark · 24 Concepts / 36 Edges)</strong><br />
      <sub>Topological layers colored by the 5-step mastery ramp with a fixed non-overlapping <strong>Top-Right Zoom HUD</strong>, stable bottom locked bar, minimap, upstream/downstream chain locking, and non-accidental isolate-neighbor mode.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/16-semantic-bubble-vosviewer.png" alt="VOSviewer Semantic Bubble Network with 24 bubbles, 49 links, 7 Louvain clusters, top-right zero-overlap HUD, bottom locked action bar with safe-pan clearance, minimap, and synced 0-100 Importance Ranking sidebar" width="100%" />
      <br />
      <strong>VOSviewer Semantic Bubble Network + Safe-Pan &amp; Ranking Sidebar</strong><br />
      <sub>Deterministic Louvain clustering + ForceAtlas2/VOS over 6 typed relations (<code>prereq</code> / <code>extends</code> / <code>contrasts</code> / <code>implements</code> / <code>relates</code> / <code>supersedes</code>); clicking lower nodes triggers smooth safe-pan above the bottom action bar while syncing the 0–100 S/A/B/C/D ranking sidebar without jumping the outer page.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/19-appearance-22themes-acv.png" alt="AppearanceDialog showing 22 curated Light (10) and Dark (12) zero-FOUC theme presets, ACV 5-color mark tuning tab, 4-tier global Content Width, 3-domain typography, and Tab-Scoped Info" width="100%" />
      <br />
      <strong>22-Theme Studio, ACV 5-Color Adaptation &amp; 4-Tier Content Width</strong><br />
      <sub><strong>10 Light + 12 Dark</strong> curated zero-FOUC presets + custom hex seeds, <strong>ACV perceptual 5-color contrast adaptation</strong> with bounded-hue user tuning (keeping red/yellow/green/blue/purple legible on every dark &amp; light theme), <strong>4-tier Content Width</strong> (<code>narrow</code> / <code>standard</code> / <code>wide</code> / <code>full</code>), 3-domain typography, and Tab-Scoped Info.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/21-storybook-gallery.png" alt="Native Vite 8 Component and Page Storybook showing 1440/1024/390 viewport toggles, 22-theme live switcher, C1-C13 atomic matrix, pure-CSS annotation bubble, and 9-page skeleton alignment" width="100%" />
      <br />
      <strong>Native Vite 8 Component &amp; Page Storybook (<code>/storybook/</code>)</strong><br />
      <sub>Live interactive specification verifying every shared primitive, <strong>Contracts <code>C1–C13</code></strong>, 22 ACV themes, <code>1440</code>/<code>1024</code>/<code>390</code> responsive viewports, and 9-page cross-surface layout consistency.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/20-adr-noncourse-kb.png" alt="Non-course ADR Knowledge Base (kbType: adr) showing automatic Superseded warning badge on ADR-001, :::adr container, and adaptive exam-free sidebar" width="100%" />
  <br />
  <em><strong>Non-Course Knowledge Bases (<code>kbType: adr</code> / <code>codebase</code> / <code>research</code>):</strong> Auto-adapts shell chrome for engineering &amp; research KBs with <code>::::adr</code>, <code>::::postmortem</code>, automatic <code>Superseded by</code> warnings via <code>supersedes</code> relations, and cross-KB <code>Cmd+K</code> search.</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/demo-graph-vosviewer-and-themes.gif" alt="Interactive transitions demo: VOSviewer bubble network isolate neighbors -> Prerequisite DAG -> 22-theme Appearance Studio with ACV 5-color tuning, Tab-Scoped Info, and zero-FOUC Nord Dark switch" width="92%" />
  <br />
  <em><strong>Graph Isolation, 22-Theme ACV Studio &amp; Tab-Scoped Info Demo:</strong> Lock a semantic bubble &rarr; isolate direct neighbors &rarr; switch to Prerequisite DAG &rarr; open Appearance Studio to inspect 10 Light / 12 Dark presets, ACV 5-color mark tuning, Tab-Scoped Info, and zero-FOUC Dark switch.</em>
</p>

---

### 7. Modern Clean-Room AI Tutor, Industrial Provider Vault &amp; 5-Stage Precision RAG

100% static BYOK architecture — secrets stay isolated inside an AES-GCM PBKDF2 **7-slot write-only vault (`sk_enc_v2`)** and are never written to IndexedDB or exported snapshots:

<p align="center">
  <img src="docs/assets/showcase/17-ai-tutor-workbench-rag.png" alt="Modern AI Tutor Workbench side-by-side with AI301 lecture showing multi-thread sidebar, inline Mermaid diagram, KaTeX math, clickable [S1]-[S4] source citation pills, and TTFT/tokens-per-sec/cache telemetry" width="100%" />
  <br />
  <em><strong>Modern AI Tutor Workbench (Zero-Blur Dual-Tab Rail):</strong> Adaptive multi-thread sidebar, inline model switcher + capability-guarded 6-level <code>EffortVisualSlider</code>, 6 Expert Agents × 3 Style Sliders × 6 <code>/</code> Slash Skills, 1-click Overview Study Plan generation &amp; pinning, streamed KaTeX + lazy local <strong>inline Mermaid diagrams</strong>, clickable <code>[S1]–[S4]</code> source citations with <code>Alt+Left</code> back-jump, dual-track sanitized auto-memory, and real <code>TTFT</code> / <code>tokens/s</code> / Prompt Cache telemetry.</em>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/18a-ai-provider-settings.png" alt="Master-Detail AI Provider Settings dialog (Step 1) with 17 presets across 4 protocols, endpoint normalization preview, multi-key pool, and sk_enc_v2 write-only vault" width="100%" />
      <br />
      <strong>Industrial 5-Step AI Provider Studio &amp; <code>sk_enc_v2</code> Vault</strong><br />
      <sub>17 presets across <strong>4 protocols</strong> (OpenAI Chat, OpenAI Responses, Gemini, Anthropic + Ollama/LM Studio), `#` verbatim endpoint override, multi-key round-robin failover pool, online <code>/models</code> discovery, and 7-slot write-only encrypted secret storage.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/18-ai-settings-rag-sandbox.png" alt="Step 4 Precision RAG and Rerank settings showing the 0ms zero-cost local retrieval hit testbench returning 5 ranked RRF snippets in 14ms" width="100%" />
      <br />
      <strong>5-Stage Precision RAG, Rerank &amp; 0-Cost Hit Testbench</strong><br />
      <sub>Combines offline BM25+ / multi-hop graph diffusion / MMR, <code>.skemb</code> Int8 vectors, BYOK embeddings, multi-vendor <code>/rerank</code> + <code>0.35</code> abstention guard, bounded local <code>kb_search</code>/<code>kb_read</code> tools, and an instant <strong>zero-billing hit testbench</strong> (<code>14ms</code> RRF preview).</sub>
    </td>
  </tr>
</table>

---

## Complete Capability Matrix

| Domain | Implemented Capabilities |
| :--- | :--- |
| **Bilingual Reading, Cloze Studio &amp; Notes** | 4-state Language Lens (`EN` / `EN+ZH` / `Split` / `ZH`), decoupled **Study / Cram** mode, paired bilingual `::::compare` / `::::example{fade="true"}` / callouts, independent relation rows (Prerequisites / Unlocks / Confusables), 3-mode global &amp; per-card cloze visibility (`All` / `Personal Only` / `Hidden`), boundary-safe cloze text selection &amp; batch deletion, **`<ClozeStudioModal>`** (Undo/Redo, live split preview, personal-first manager, highlight-linked `{{@color|...}}` clozes), **pure-CSS paper-ink annotation bubbles**, pinned-note priority display, resizable left/right sidebars &amp; collapsible section TOC, and **minimal-path Myers diff overlay** (UTF-16 surrogate-safe + context-anchored monotonic rebase + reversible logical delete) enabling edits on system cards. |
| **5-Color ACV Marks, Filters &amp; Collections** | **ACV perceptual 5-color engine** (`red` / `yellow` / `green` / `blue` / `purple`) auto-adapting contrast across all 22 themes + bounded-hue user fine-tuning + `<ColorLegendEditorDialog>` (`<= 10` grapheme IME-safe custom legends); adaptive `<SelectionAskBar>` (offline annotation + 5 AI pre-fill actions); top-pinned Quick Actions `Cmd+K` search hub; 5-group orthogonal `<ConceptFilterBar>` (`\`) + `<InlineCollapsibleFilterBar>`; single-sheet custom **Collections** workbench with zero-jump scoped launchers. |
| **FSRS Flashcards Suite (Catalog · Masonry · Immersive)** | `ts-fsrs` dual-track scheduler (Anki learning steps, leech detection, exam sprint countdown &amp; inline rescheduling, SRS automation rules); **Catalog Grid** with **Fixed-Width Left Visual Anchor** (`[S/A/B/C/D] → [Health/Mastery] → [4-Color Type]`) &amp; form/length clustering; **Pre-Exam Weighted Masonry Skim** (equal-width staggered dual-face cards weighted **65% Learner Weakness + 35% System Importance**); **Immersive Focus Stage** (full-page scroll, sticky bottom 4-tier rating tray, 5-step undo, `J/K`/`←/→`/swipe nav, **5-sector Radial Mastery Ring**, collapsible detail-edit panel, encouraging exit modal); **Customizable Action Rail** (Left / Right / Sticky Top / Sticky Bottom × 5 styles incl. Square &amp; Circle Minimal Icon Strips + zero-jitter outrigger DnD). |
| **Mock Exam &amp; Scale-Break OLAP Diagnostics** | Single-column paper flow (`layout: above`), **8 question types** (multi-blank partial credit, `composite` multi-part bilingual Rubrics, `difficultyScore: 1–10`, 9 objective / 7 subjective taxonomy), Practice &amp; Timed modes, auto-saved drafts, right-click strikethrough, 3-level confidence, non-blocking **Split Zoom (`25%–400%`)**, zero-blur resizable **`ContextDrawer`**, **zero-jump single-question review drawers**, and **Scale-Break Peak-End `ExamDiagnosticWorkspace`** (synchronized Assessment-Type / Concept-Petal / Pacing Histogram with brush-to-slice, clickable multi-select legends, 1-click reset, and rule-routed diagnostic interpretations). |
| **Analytics, Longitudinal Archive &amp; Overview** | **Single-sheet Course Mastery Overview** (Scale Break countdown, built-in preset `<UnifiedDateTimePicker>`, asymmetric KPI strip, **Dual-Mode Rule-Routed + Pinned AI 7-Day Study Plan**); **Anti-Idle Active Study Timer** across notes, flashcards, errors &amp; exams; **Longitudinal Exam Archive** (5-attempt table, 2-attempt diff, same-paper progression &amp; error-closure funnel); 45-day 5-palette heatmap with vertical wheel scroll-chaining; 30-day FSRS load wave, retention curve, self-vs-exam dumbbell; **Dual-Tab Error &amp; Weakness Notebook**; and standalone **`/demo.html`** 3-persona sandbox. |
| **Knowledge Graphs &amp; Multi-Domain KBs** | Dual-view **Prerequisite DAG ⇄ VOSviewer Semantic Bubble Network** (Louvain + ForceAtlas2/VOS over 6 typed relations, fixed non-overlapping **Top-Right Zoom HUD**, stable bottom locked bar with automatic **safe-pan** clearance, non-accidental isolate-neighbor mode, minimap, and sidebar-contained 0–100 S/A/B/C/D importance ranking); non-course **`kbType`** (`course` / `codebase` / `project_log` / `adr` / `research`), `::::adr` &amp; `::::postmortem`, automatic `supersededBy` warnings, and cross-KB search. |
| **AI Tutor, 5-Stage RAG &amp; `sk_enc_v2` Vault** | Clean-room MIT Master–Detail `AiSettingsDialog` (4 protocols, 17 presets, `#` override, multi-key pool, `/models` discovery, 4-layer pre-first-token failover), **7-slot write-only `sk_enc_v2` PBKDF2 WebCrypto vault**, 6-level `EffortVisualSlider`, 6 Agents × 3 Style Sliders × 6 `/` Skills, multimodal PDF/image attachments, inline Mermaid / privacy-gated PlantUML / two-stage Image Gen, **5-stage precision RAG + `/rerank` + `0.35` abstention + local `kb_search`/`kb_read` tools + 0ms hit testbench**, Byte-0 KV-cache prefix consistency, ACV-inspired compaction, and `[S#]` back-jump citations. |
| **Design System, Governance &amp; Zero-CDN Builds** | **22 curated Light (10) &amp; Dark (12) zero-FOUC themes** + custom hex seeds, **4-tier global Content Width** (`narrow` / `standard` / `wide` / `full`), 3-domain typography, decoupled `zh-CN`/`en` UI i18n, **Tab-Scoped `PageInfoButton`** across all 11 multi-tab hosts, optical-centered 4-tier modals (`C13`), **Contracts `C1–C13` + 21 automated CI UI audit rules + Visual &amp; Cognitive Design Guidelines (`v1.3`, `V1–V17`)**, **Native Vite 8 Storybook**, Dexie v5 + File System Access API Local File Mount + 3-Tab Export Center, and **Studio** + **Portable zero-CDN HTML** + **Storybook** builds. |

---

## Built-in Showcase Knowledge Bases

| Directory | Code &amp; Title | Type | Scale &amp; Highlights |
| :--- | :--- | :--- | :--- |
| [`courses/ml-transformer-demo`](courses/ml-transformer-demo/course.yaml) | **`AI301`** · *Transformer Architecture &amp; LLM Inference Systems* | `course` (Flagship) | **4 weeks · 24 atomic concepts · 2 high-sample mock exams (32 Qs + 16 Qs = 48 Qs, all 8 types, explicit `1–10` difficulty &amp; taxonomy).** Modules: [01](courses/ml-transformer-demo/modules/01-attention-transformer.md), [02](courses/ml-transformer-demo/modules/02-llm-inference-kvcache.md), [03](courses/ml-transformer-demo/modules/03-speculative-quantization-serving.md), [04](courses/ml-transformer-demo/modules/04-training-alignment-and-long-context.md). |
| [`courses/database-systems`](courses/database-systems/course.yaml) | **`COMP3021`** · *Database Systems: Transactions &amp; Concurrency* | `course` | **2 weeks · 8 concepts · 5 terms · 1 mock exam (9 Qs, all 8 types).** Modules: [01](courses/database-systems/modules/01-transactions-acid.md), [02](courses/database-systems/modules/02-concurrency-isolation.md). |
| [`courses/llm-serving-adr`](courses/llm-serving-adr/course.yaml) | **`ADR-OPS`** · *LLM Serving Architecture Decisions &amp; Postmortems* | `adr` (Non-Course) | **1 module · 3 ADR/postmortem cards** ([01](courses/llm-serving-adr/modules/01-kv-pool-adrs-and-postmortems.md)). Demonstrates adaptive exam-free chrome, `::::adr`, `::::postmortem`, and automatic `Superseded by` warnings via `supersedes` edges. |

---

## Quick Start

### Prerequisites
- **Node.js** `>= 22` · **pnpm** `10+` · **Python** `3.10+` (for bundled AI Agent Skill CLIs &amp; tests)

```bash
# 1. Clone & install
git clone https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams.git
cd ScholarKit-Agent-Notes-Exams
pnpm install --frozen-lockfile

# 2. Validate all 3 knowledge bases, directives, local SVGs & exam rubrics
pnpm run check

# 3. Launch local Studio dev server (http://localhost:5173)
pnpm run dev
# Tip: append ?demo=1 (http://localhost:5173/?demo=1) to pre-seed realistic showcase data locally,
# or run `pnpm run dev:demo` to open the standalone 3-persona analytics sandbox directly.

# 4. Launch native interactive Component & Page Storybook (side-by-side 9-page alignment)
pnpm run dev:storybook

# 5. Run full release gate (check, compile, typecheck, 21-rule UI governance & feature-map audits,
#    252 TS tests, and Studio + Portable + Demo + Storybook production builds)
pnpm run verify:release
```

### Targeted Single-Course / Single-Module / Single-Exam Offline Exports

```bash
# Export full AI301 course as one zero-CDN offline HTML file
pnpm exec tsx packages/compiler/index.ts portable --target ml-transformer-demo
pnpm exec vite build --config vite.portable.config.ts

# Export a single module or single mock exam (auto-inlines linked concept cards for Context Drawer)
pnpm exec tsx packages/compiler/index.ts portable --target module:mod-01-attention
pnpm exec vite build --config vite.portable.config.ts

pnpm exec tsx packages/compiler/index.ts portable --target exam:llm-systems-mock
pnpm exec vite build --config vite.portable.config.ts
```

---

## Installing &amp; Running the Bundled AI Agent Skills

### Option A: Zero-Config Execution Inside This Repository

```bash
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/ml-transformer-demo
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/ml-transformer-demo --exam-id llm-systems-mock
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/ml-transformer-demo --exam-id serving-systems-sprint

# Initialize & build your own external course workspace
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py init \
  --course-dir ./my-course/outputs --id algorithms \
  --title-en "Algorithms & Complexity" --title-zh "算法设计与分析" --code CS2040
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py build --course-dir ./my-course/outputs
```

*(On Windows PowerShell, substitute `python` if `python3` is not mapped on `PATH`.)*

### Option B: Install into Codex / Claude Code / Antigravity

Copy or symlink both folders under `skills/` (`lecture-notes-making` and `course-exam-making`) as sibling directories into your agent's skill directory (`~/.codex/skills/`, `~/.claude/skills/`, or `<workspace>/.agents/skills/`), then set `SCHOLARKIT_ROOT`:

```bash
# macOS / Linux
export SCHOLARKIT_ROOT="/path/to/ScholarKit-Agent-Notes-Exams"

# Windows PowerShell
$env:SCHOLARKIT_ROOT = "C:\path\to\ScholarKit-Agent-Notes-Exams"
```

<details>
<summary><strong>Copy-Paste Agent Prompts for Building Notes &amp; Exams</strong></summary>

- **Weekly Bilingual Module:** `Use $lecture-notes-making to turn ./slides/week03-serving.pdf into a ScholarKit bilingual module under ./my-course/outputs. Cross-verify formulas against primary papers, use paired bilingual ::::compare / ::::example / ::::pitfall blocks and typed semantic relations, then run check and build.`
- **University Mock Exam:** `Use $course-exam-making to create a 45-minute standard-difficulty mock exam covering mod-01..mod-03 in ./my-course/outputs with explicit difficultyScore (1-10), assessmentType taxonomy, layout: above media, zero-strawman distractors with Chinese rationaleZh, and composite bilingual Rubrics.`

</details>

---

## Architecture &amp; Repository Layout

```text
ScholarKit-Agent-Notes-Exams/
├── .github/workflows/
│   ├── ci.yml                     # CI verify: check, typecheck, 21-rule UI governance, 252 TS tests, builds & Python skill tests
│   └── pages.yml                  # Automated GitHub Pages deployment (Studio + /demo.html + /portable.html + /storybook/)
├── courses/
│   ├── ml-transformer-demo/       # AI301 4-week flagship course (24 concepts) + SVGs + 2 high-sample mock exams (48 Qs)
│   ├── database-systems/          # COMP3021 Database Systems course (8 concepts) + mock exam (9 Qs)
│   └── llm-serving-adr/           # ADR-OPS non-course engineering KB (kbType: adr, :::adr, :::postmortem)
├── docs/
│   ├── authoring-guide.md         # Schema v1.0 Markdown & Exam YAML syntax specification
│   ├── component-gallery-and-business-dictionary.md  # UI primitives, Contracts C1–C13 & domain dictionary (v2.9)
│   ├── visual-design-psychology-guidelines.md        # 11-chapter visual communication & cognitive UX manual + V1–V17 (v1.3)
│   ├── feature-ui-dictionary.md   # Atomic bidirectional Feature <-> UI dictionary (synced with feature-ui-registry.json)
│   ├── development-acceptance-handbook.md            # Stage development rules, decision tree & CI release checklist
│   ├── architecture/              # ui-consistency-audit.md, feature-ui-registry.json, feature-ui-orphan-report.md
│   └── assets/showcase/           # 27 verified Light/Dark PNG screenshots + 5 focused interaction GIFs
├── packages/
│   ├── schema/                    # Authoritative Zod schemas & bundle dehydrate/hydrate codec
│   └── compiler/                  # unified AST compiler, KaTeX/Shiki/Mermaid pre-renderer & 3-layer audits
├── src/
│   ├── components/                # ai/, charts/ (OlapCharts + SvgCharts), exam/, retention/ (flashcards/), shell/, study/, ui/
│   ├── demo/                      # AnalyticsDemoApp (/demo.html), analytics-mock-data.ts & showcase-seed.ts
│   ├── engine/                    # Dexie v5, Local File Mount, FSRS, hybrid RAG/rerank, 4-protocol AI client & vault
│   ├── entries/                   # studio-main.tsx, portable-main.tsx, analytics-demo-main.tsx, storybook-main.tsx
│   ├── storybook/                 # Native Vite 8 Component & 9-Page Alignment Storybook Studio
│   └── lib/                       # Mastery, 22 ACV themes, minimal-path patch engine, rule-routed diagnostics, study timer & i18n
├── tests/                         # 37 test suites (252 passing tests covering v2.0–v4.8.11)
├── NOTICE.md                      # MIT license declaration & clean-room design inspiration attribution
└── skills/                        # Portable lecture-notes-making & course-exam-making agent skills
```

---

## Task-Based Document Routing

| Task Condition | Target | Purpose | Stopping Criterion |
| :--- | :--- | :--- | :--- |
| Read Simplified Chinese project overview &amp; visual showcase | [README.zh-CN.md](README.zh-CN.md) | Full Chinese capability overview, showcase captions &amp; skill setup | Stop once capabilities and setup commands are clear |
| Author course modules, exam banks, or single-slice offline HTML | [docs/authoring-guide.md](docs/authoring-guide.md) | Schema v1.0 Markdown directives, Exam YAML fields &amp; targeted export CLI | Stop once directive syntax and build commands are verified |
| Run pre-change checks, primitive selection &amp; CI release gates | [docs/development-acceptance-handbook.md](docs/development-acceptance-handbook.md) | Pre-change 4-check protocol, primitive decision tree &amp; `verify:release` | Stop once required shared primitives and CI checks are clear |
| Audit UI primitives, Contracts `C1–C13` &amp; visual/cognitive rules | [docs/component-gallery-and-business-dictionary.md](docs/component-gallery-and-business-dictionary.md) / [docs/visual-design-psychology-guidelines.md](docs/visual-design-psychology-guidelines.md) | Contracts `C1–C13`, shared primitive catalog &amp; 11-chapter `V1–V17` visual UX rules | Stop once layout, color, modal, and visual anchor rules are confirmed |
| Verify bidirectional Feature ↔ UI map &amp; zero-orphan reports | [docs/feature-ui-dictionary.md](docs/feature-ui-dictionary.md) | Atomic page/control map ([feature-ui-registry.json](docs/architecture/feature-ui-registry.json), [ui-consistency-audit.md](docs/architecture/ui-consistency-audit.md), [feature-ui-orphan-report.md](docs/architecture/feature-ui-orphan-report.md)) | Stop once affected entries and `data-testid` bindings are verified |
| Invoke or maintain `lecture-notes-making` &amp; `course-exam-making` skills | [skills/lecture-notes-making/SKILL.md](skills/lecture-notes-making/SKILL.md) / [skills/course-exam-making/SKILL.md](skills/course-exam-making/SKILL.md) | Skill workflows, exam specs ([format.md](skills/course-exam-making/references/format.md), [quality.md](skills/course-exam-making/references/quality.md)) &amp; test guides ([notes validation](skills/lecture-notes-making/tests/validation.md), [exam validation](skills/course-exam-making/tests/validation.md)) | Stop once CLI options, 3-layer audit rules, and unit test commands are clear |

---

## Acknowledgments &amp; License Compliance

ScholarKit is released under the **[MIT License](LICENSE)** (Copyright (c) 2026 Leon40818). See **[NOTICE.md](NOTICE.md)** for full attributions and open-source dependency credits.

- **Architectural &amp; UX Design Inspiration**: We respectfully acknowledge **[Cherry Studio](https://github.com/CherryHQ/cherry-studio)** (licensed under **AGPL-3.0**) as an architectural and UX design inspiration for ScholarKit's industrial AI provider configuration patterns (Master–Detail provider workspace, protocol-aware endpoint normalization with `#` verbatim override, multi-API-key round-robin pool with per-key health checks, online `/models` discovery, opt-in parameter switches, layered pre-first-token resilience/failover, Clear Context divider, response telemetry, and neutral-first design principles).
- **Clean-Room MIT Affirmation**: **No source code, assets, or derivative files were copied or adapted from Cherry Studio.** All ScholarKit code is 100% original clean-room TypeScript/React authored independently under the MIT License.
