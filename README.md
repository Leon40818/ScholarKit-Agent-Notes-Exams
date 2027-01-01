# ScholarKit — Bilingual Course Notes, Mock Exams & AI Study Workbench

> **Turn dense lecture slides, textbooks, and engineering docs into a zero-CDN bilingual study workbench (`笔记制作` / `双语学习笔记`), university-grade mock-exam platform (`习题制作` / `模拟考卷`), OLAP learning analytics suite, and clean-room BYOK AI Tutor — powered by React 19, Vite 8, Tailwind v4 (OKLCH), KaTeX, Shiki, Mermaid, `ts-fsrs`, and portable AI Agent Skills (`lecture-notes-making` & `course-exam-making`).**

[![Live Studio Demo](https://img.shields.io/badge/Live_Demo-Full_Studio_Workbench-2563eb?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/)
[![Live Analytics Sandbox](https://img.shields.io/badge/Live_Sandbox-3--Persona_Analytics_Reports-10b981?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/demo.html)
[![Offline Single-File HTML](https://img.shields.io/badge/Offline_HTML-AI301_Zero--CDN_Portable-f59e0b?style=for-the-badge)](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/portable.html)

[![CI](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml)
[![Deploy Pages](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/pages.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Vite 8](https://img.shields.io/badge/Vite-8-646cff)
![TypeScript 7](https://img.shields.io/badge/TypeScript-7-3178c6)
![Tests](https://img.shields.io/badge/Tests-197_Passing-10b981)

**English** | [简体中文](README.zh-CN.md)

---

<p align="center">
  <img src="docs/assets/showcase/01-hero-study-workbench.png" alt="ScholarKit v4.8 Split Bilingual Study Workbench on AI301 showing multi-KB switcher, 1–5 mastery scale, 5-color flags and custom legends, 5-color highlights, inline notes, KaTeX math, active-recall clozes, and 5-color weighted mastery TOC" width="100%" />
  <br />
  <em><strong>Live Browser Capture (v4.8 · AI301 Flagship Course):</strong> Item-aligned Split bilingual concept cards, 5-color highlights &amp; wavy underlines, top-anchored personal note preview bar, <code>1–5</code> numeric mastery scoring, build-time KaTeX math, interactive clozes, and the 5-color weighted mastery TOC rail.</em>
</p>

## Live Interactive Demos (Pre-Seeded with Realistic Study & Telemetry Data)

Explore every feature immediately in your browser — **100% static, zero backend, zero sign-up**:

| Live Deployment | What You Can Try Right Away |
| :--- | :--- |
| **[Full Studio Workbench](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/)** | Complete 3-KB showcase (**`AI301`** 3-week flagship course + **`COMP3021`** Database Systems + **`ADR-OPS`** Engineering ADR KB) pre-seeded with 5-level mastery, 5-color flags &amp; custom legends, highlights/underlines, Cloze Studio personal cards, 3 custom collections, 3 progressive mock-exam attempts, 45-day learning analytics logs, FSRS vertical feed, DAG &amp; VOSviewer bubble graph, and pre-seeded AI Tutor demo threads with `[S#]` citations &amp; inline Mermaid. |
| **[3-Persona Analytics &amp; Exam Sandbox](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/demo.html)** | Pure in-memory sandbox comparing **3 simulated student profiles** (*Desktop Full-Signal Sprint*, *Touch Zero-Tag Graceful Fallback*, *Pre-Exam Crisis Rescue*) across 4-quadrant Objective × Subjective matrices, difficulty ladders, answer-reversal funnels, hover-dwell telemetry, 30-day FSRS load waves, and archived AI diagnostic reports. |
| **[AI301 Portable Single-File HTML](https://leon40818.github.io/ScholarKit-Agent-Notes-Exams/portable.html)** | Self-contained zero-CDN offline HTML artifact with inlined React, KaTeX `.woff2` math fonts, Shiki dual-theme code, Mermaid vector SVGs, and Base64 local architecture diagrams (`Save Page As...` works completely offline via `file://`). |

---

## End-to-End 3-Stage Learning Pipeline

ScholarKit pairs a **strict Zod-validated static compilation engine** with two cross-platform **AI Agent Skills** (`lecture-notes-making` &amp; `course-exam-making`) for **Codex**, **Claude Code**, and **Antigravity**:

```mermaid
flowchart LR
  subgraph S1["Stage 1 · Extract & Verify (lecture-notes-making)"]
    A1["Lecture PDFs / Docs"] --> A2["On-Demand OCR & Visual Check<br/>prepare_lecture.py / pdf-image-reader"]
    A2 --> A3["Textbook Cross-Verification<br/>& Slide Errata Flagging"]
    A3 --> A4["Atomic Concepts (0–100 Importance)<br/>+ 6 Typed Semantic Relations"]
  end

  subgraph S2["Stage 2 · Study & Active Recall (Study Workbench)"]
    B1["Schema v1.0 Semantic Markdown<br/>modules/*.md + course.yaml"] --> B2["Zero-Runtime Build Pipeline<br/>KaTeX · Shiki · Mermaid · Base64"]
    B2 --> B3["4-State Bilingual Lens · Cloze Studio<br/>5-Color Annotations · Collections · AI RAG"]
  end

  subgraph S3["Stage 3 · Exam, Analytics & FSRS (Retention Loop)"]
    C1["Zod-Validated Exam YAML<br/>8 Question Types + Difficulty/Taxonomy"] --> C2["Practice / Timed Exam Workbench<br/>Split Zoom · Strikethrough · Rubrics"]
    C2 --> C3["OLAP Diagnostics & Retention<br/>ts-fsrs Feed · Error Notebook · VOSviewer"]
  end

  A4 --> B1
  B3 -. "conceptIds links & zero-blur Context Drawer" .-> C1
  C3 -. "Weakness signals & FSRS priority loop" .-> B3
```

---

## Complete Feature Showcase

> We use **high-resolution static screenshots** across every capability area for crisp inspection, reserving **targeted animated GIFs** strictly for multi-step interactive workflows and UI transitions.

### 1. Bilingual Reading, Active Recall, 5-Color Annotations &amp; Interactive Cloze Studio

Every compiled module separates reading density (`Study` / `Cram`), bilingual rendering (`EN` / `EN+ZH` / `Split` / `ZH`), active-recall clozes (`Alt+C`), and personal annotation layers cleanly:

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/02-bilingual-blocks-widgets.png" alt="Full bilingual stacked comparison matrix, faded step-by-step worked numerical trace example, and semantic callouts" width="100%" />
      <br />
      <strong>Full Bilingual Pedagogical Blocks (<code>::::compare</code>, <code>::::example</code>, Callouts)</strong><br />
      <sub>Paired <code>:::en</code> / <code>:::zh</code> comparison matrices with 1-click <code>[!]</code> key-difference highlighting, faded step-by-step worked traces, collapsible proofs, pitfall alerts, and <code>:term</code> hovercards.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/03-selection-askbar.png" alt="Adaptive SelectionAskBar showing 5-color highlight and wavy underline swatches, quick note, Cloze Studio, search, and 5 AI actions" width="100%" />
      <br />
      <strong>v4.8 Adaptive <code>SelectionAskBar</code> &amp; Unified 5-Color System</strong><br />
      <sub>Highlight any passage to apply neutral <strong>5-color</strong> highlights or wavy underlines (with customizable <code>&lt;= 10</code>-grapheme legends via <code>ColorLegendEditorDialog</code>), create clozes, search notes, or pre-fill <strong>5 AI actions</strong> (zero auto-send).</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/04-cloze-studio-modal.png" alt="Interactive Cloze Studio Modal with live split preview, 12-format editor toolbar, color-linked highlight conversion, and reversible system cloze toggle" width="100%" />
      <br />
      <strong>v4.8 Interactive Cloze Studio (<code>&lt;ClozeStudioModal&gt;</code>)</strong><br />
      <sub>Split live preview &amp; 12-format linear editor converting selected highlights into color-fingerprinted <code>{{@red|...}}</code> clozes synced directly to FSRS flashcards, with reversible system-cloze suppression.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/05-composable-filter-bar.png" alt="Mouse-first 5-group orthogonal composable linear checkbox filter bar with real-time hit count and scoped action launchers" width="100%" />
      <br />
      <strong>5-Group Orthogonal Composable Filter Bar (<code>\</code>)</strong><br />
      <sub>Combine 5-color flags, <code>1–5</code> mastery + unassessed, 0–100 importance tiers, study signals (notes / wrong items / FSRS due), and custom collections — then launch scoped flashcards, exams, or AI reviews directly.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/06-collections-workbench.png" alt="Multi-group custom Collections workbench showing All Collected, All Flagged, default and custom color-coded collections with scoped FSRS and mock-exam launchers" width="100%" />
  <br />
  <em><strong>Multi-Group Custom Collections Workbench (<code>我的收藏夹</code>):</strong> Organize high-yield concepts into color-coded custom collections (<code>重点收藏</code>, <code>考前必背 · 公式推导</code>, <code>推理系统高频坑</code>) alongside virtual <code>All Collected</code> and <code>All Flagged</code> views, and launch scoped FSRS sessions or mock exams with one click.</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/demo-active-recall-and-cloze.gif" alt="Interactive workflow recording: Split bilingual reading, Alt+C global cloze recall, single-cloze reveal, and ClozeStudioModal split preview" width="92%" />
  <br />
  <em><strong>Interactive Workflow Demo:</strong> Toggle global active-recall clozes (<code>Alt+C</code>) &rarr; reveal individual blanks &rarr; open <code>&lt;ClozeStudioModal&gt;</code> to author and preview custom highlight-linked cloze flashcards live.</em>
</p>

---

### 2. University-Grade Mock Exam Workbench, Split Zoom &amp; Zero-Blur Context Drawer

Supports **all 8 question types** (`single_choice`, `multi_choice`, `true_false`, `roman_combo`, multi-blank partial-credit `fill_blank`, `code_trace`, `short_answer`, and multi-part `composite`), Practice &amp; Timed Exam modes, auto-saved drafts, right-click option strikethrough, confidence tagging (`sure` / `unsure` / `guess`), and full keyboard flow:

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
  <img src="docs/assets/showcase/demo-exam-split-zoom-drawer.gif" alt="Interactive exam flow recording: answering Q2, grading with rationales, opening Left-Right Split Zoom, and resizing the zero-blur ContextDrawer beside Q12" width="92%" />
  <br />
  <em><strong>Exam Interaction &amp; Drawer Motion Demo:</strong> Grade an illustrated question &rarr; unfurl Left-Right Split Zoom &rarr; switch to a composite Rubric question &rarr; dock and drag-widen the zero-blur <code>ContextDrawer</code> side-by-side.</em>
</p>

---

### 3. OLAP Exam Diagnostics, Learning Analytics Reports &amp; 3-Persona Sandbox

Built on Kimball-additive atomic telemetry and zero-dependency responsive SVG charts (`OlapCharts.tsx` + `SvgCharts.tsx`), pre-populated with realistic mock data on the live GitHub Pages deployment:

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/09-exam-diagnostic-workspace.png" alt="ExamDiagnosticWorkspace showing 3 progressive mock attempts table and Objective vs Subjective 4-quadrant diagnostic matrix" width="100%" />
      <br />
      <strong>Unified Exam Diagnostic Archive &amp; Objective × Subjective 4-Quadrant</strong><br />
      <sub>Track multi-attempt progression, cross-paper Objective vs. Subjective 4-quadrant mastery gaps, difficulty ladders (<code>1–10</code>), answer-reversal / eliminated-correct alerts, and time-sink triage.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/10-analytics-overview-charts.png" alt="AnalyticsDashboard Global Overview displaying 4 KPI cards, 45-day study activity heatmap, flashcard maturity bars, and 3-Persona Sandbox shortcut" width="100%" />
      <br />
      <strong>Learning Analytics Overview (45-Day Heatmap &amp; Readiness KPIs)</strong><br />
      <sub>Zero-cold-start KPIs, 45-day study heatmap, flashcard maturity distribution, exam readiness forecast, and one-click jump into the 3-Persona Analytics Sandbox.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/10b-analytics-retention-dumbbell.png" alt="30-day FSRS review load wave forecast, measured vs predicted retention curves, memory strength distribution, and per-chapter mastery bars" width="100%" />
      <br />
      <strong>30-Day FSRS Load Wave, Retention Curve &amp; Self-vs-Exam Dumbbell</strong><br />
      <sub>Predict upcoming review peaks, compare measured vs. theoretical FSRS retrievability, spot leech cards, and reveal overestimated blindspots where note self-ratings exceed real exam performance.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/11-analytics-3persona-sandbox.png" alt="Standalone 3-Persona Analytics Sandbox (/demo.html) showing simulated profile switcher, 4-highlight guided tour, and full exam diagnostic breakdown" width="100%" />
      <br />
      <strong>Standalone 3-Persona Analytics Sandbox (<code>/demo.html</code>)</strong><br />
      <sub>Switch instantly between <em>Desktop Full-Signal Sprint</em>, <em>Touch Zero-Tag Graceful Fallback</em>, and <em>Pre-Exam Crisis Rescue</em> profiles with 1-click guided diagnostic jumps and archived AI reports.</sub>
    </td>
  </tr>
</table>

---

### 4. Mastery Dashboard, v4.8 Vertical-Feed FSRS Flashcards &amp; Dual-Tab Weakness Notebook

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/12-mastery-dashboard.png" alt="Mastery Dashboard showing 1-5 and unassessed filter chips, 5-color flag counters, 4 KPI cards, exam countdown, and per-module progress" width="100%" />
      <br />
      <strong>Course Mastery Dashboard &amp; Cross-Module Interleaving</strong><br />
      <sub>One-click <code>1–5 + Unassessed</code> and 5-color flag chips, weighted mastery average, exam sprint countdown, per-module progress bars, and cross-module interleaved practice.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/13-flashcards-vertical-feed.png" alt="v4.8 VerticalFeedStage FSRS flashcards showing flipped back with KaTeX explanation, 56px single-axis right rail, and bottom 4-tier rating tray" width="100%" />
      <br />
      <strong>v4.8 Vertical-Feed FSRS Workbench (<code>&lt;VerticalFeedStage&gt;</code>)</strong><br />
      <sub>Streamlined full-focus vertical card flow with a <code>56px</code> single-axis right rail, embedded dual-state inline filter bar, sprint rescheduling, and an anti-misclick 4-tier rating tray (<code>Again</code> / <code>Hard</code> / <code>Good</code> / <code>Easy</code>).</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/14-error-weakness-notebook.png" alt="Dual-tab Error and Weakness Notebook combining missed/guessed exam items with AI misconception memories, low mastery, and leech FSRS signals" width="100%" />
  <br />
  <em><strong>Dual-Tab Error &amp; Weakness Notebook (<code>错题与薄弱点</code>):</strong> Aggregates exam errors &amp; lucky guesses alongside AI misconception memories, low <code>1–3</code> mastery, and high-lapse FSRS signals—boosting FSRS review urgency without mutating underlying <code>cardJson</code> schedules.</em>
</p>

---

### 5. Dual-View Knowledge Graph (DAG ⇄ VOSviewer Bubbles), 13-Theme Studio &amp; Non-Course KBs

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/15-knowledge-graph-dag-dark.png" alt="Nord Dark theme Interactive Prerequisite DAG across 3 weeks and 15 concepts with mastery badges, flag pills, and minimap" width="100%" />
      <br />
      <strong>Interactive Prerequisite DAG (Nord Dark Theme)</strong><br />
      <sub>Pan/zoom topological layers across all modules colored by the 5-step mastery ramp, lock upstream/downstream chains, navigate via minimap, and double-click to dock cards side-by-side.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/16-semantic-bubble-vosviewer.png" alt="VOSviewer Semantic Bubble Network with 15 bubbles, 32 links, 5 Louvain clusters, minimap, and right-side 0-100 Concept Importance Ranking sidebar" width="100%" />
      <br />
      <strong>VOSviewer Semantic Bubble Network + 0–100 Importance Ranking</strong><br />
      <sub>Deterministic Louvain clustering + ForceAtlas2/VOS layout over 6 typed semantic relations (<code>prereq</code> / <code>extends</code> / <code>contrasts</code> / <code>implements</code> / <code>relates</code> / <code>supersedes</code>) paired with a live 0–100 S/A/B/C/D importance ranking sidebar.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/19-appearance-13themes-i18n.png" alt="AppearanceDialog showing 13 curated Light and Dark theme presets, custom hex color seed derivation, 3-domain typography, and UI i18n controls" width="100%" />
      <br />
      <strong>13-Preset Multi-Theme Studio, Custom Seeds &amp; UI i18n</strong><br />
      <sub>5 Light + 8 Dark curated zero-FOUC themes (Paper, Nord, Tokyo Night, Catppuccin, Dracula, Everforest, Gruvbox, One Dark Pro, Solarized, Vesper), custom hex seed synthesis, 3-domain typography (Body / AI / Code), and decoupled <code>zh-CN</code> / <code>en</code> UI i18n.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/20-adr-noncourse-kb.png" alt="Non-course ADR Knowledge Base (kbType: adr) showing automatic Superseded warning badge on ADR-001, :::adr container, and adaptive exam-free sidebar" width="100%" />
      <br />
      <strong>Non-Course Knowledge Bases (<code>kbType: adr</code> / <code>codebase</code> / <code>research</code>)</strong><br />
      <sub>Auto-adapts shell chrome for engineering &amp; research KBs with <code>:::adr</code>, <code>:::postmortem</code>, automatic <code>Superseded by</code> warnings via <code>supersedes</code> relations, and cross-KB <code>Cmd+K</code> search.</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/demo-graph-vosviewer-and-themes.gif" alt="Interactive transitions demo: VOSviewer bubble network -> Cmd+K bilingual offline search -> Prerequisite DAG -> zero-FOUC multi-theme switching across Paper Light, Nord Dark, and Tokyo Night" width="92%" />
  <br />
  <em><strong>Graph Switch, Search &amp; Theme Transition Demo:</strong> Jump via <code>Cmd+K</code> offline bilingual search &rarr; switch seamlessly between VOSviewer Semantic Bubbles and Prerequisite DAG &rarr; preview zero-FOUC themes (Paper Light &rarr; Nord Dark &rarr; Tokyo Night).</em>
</p>

---

### 6. Modern Clean-Room AI Tutor, Industrial Provider Vault &amp; 5-Stage Precision RAG Testbench

100% static BYOK architecture — secrets stay isolated inside an AES-GCM PBKDF2 **7-slot write-only vault (`sk_enc_v2`)** and are never written to IndexedDB or exported snapshots:

<p align="center">
  <img src="docs/assets/showcase/17-ai-tutor-workbench-rag.png" alt="Modern AI Tutor Workbench side-by-side with AI301 lecture showing multi-thread sidebar, inline Mermaid diagram, KaTeX math, clickable [S1]-[S4] source citation pills, and TTFT/tokens-per-sec/cache telemetry" width="100%" />
  <br />
  <em><strong>Modern AI Tutor Workbench (Zero-Blur Dual-Tab Rail):</strong> Adaptive multi-thread sidebar, inline model switcher + capability-guarded 6-level <code>EffortVisualSlider</code>, 6 Expert Agents × 3 Style Sliders × 6 <code>/</code> Slash Skills, streamed KaTeX + lazy local <strong>inline Mermaid diagrams</strong>, clickable <code>[S1]–[S4]</code> source citations with <code>Alt+Left</code> back-jump, dual-track sanitized auto-memory, and real <code>TTFT</code> / <code>tokens/s</code> / Prompt Cache telemetry.</em>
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
      <strong>v4.8 5-Stage Precision RAG, Rerank &amp; 0-Cost Hit Testbench</strong><br />
      <sub>Combines offline BM25+ / multi-hop graph diffusion / MMR, <code>.skemb</code> Int8 vectors, BYOK embeddings, multi-vendor <code>/rerank</code> + <code>0.35</code> abstention guard, bounded local <code>kb_search</code>/<code>kb_read</code> tools, and an instant <strong>zero-billing hit testbench</strong> (<code>14ms</code> RRF preview).</sub>
    </td>
  </tr>
</table>

---

## Complete Capability Matrix (v1.0 – v4.8)

| Domain | Implemented Capabilities |
| :--- | :--- |
| **Bilingual Reading &amp; Cloze Recall** | 4-state Language Lens (`EN` / `EN+ZH` / `Split` / `ZH`), decoupled **Study / Cram** mode, paired bilingual `::::compare` / `::::example{fade="true"}` / callouts (`::::pitfall`, `::::condition`, `::::intuition`, `::::proof`, `::::note`), global/per-card clozes (`Alt+C`), **v4.8 `<ClozeStudioModal>`** (live split preview, 12-format editor, highlight-color-linked `{{@color|...}}` clozes, reversible system-cloze suppression), **1–5 numeric mastery scale**, top-anchored personal notes, `:term` hovercards, GPU `translate3d` seamless sidebar motion. |
| **5-Color Annotations, Filters &amp; Collections** | Neutral **5-color `StudyColor`** (`red` / `yellow` / `green` / `blue` / `purple`) across flags, highlights, and wavy underlines + **`<ColorLegendEditorDialog>`** (`<= 10` grapheme IME-safe custom notes); **v4.8 adaptive `<SelectionAskBar>`** (offline annotation + 5 AI pre-fill actions); mouse-first **5-group orthogonal `<ConceptFilterBar>`** (`\`) + embedded dual-state **`<InlineCollapsibleFilterBar>`**; **multi-group custom Collections** launching scoped FSRS or mock exams. |
| **Mock Exam &amp; OLAP Diagnostics (v4.2–v4.5)** | Single-column paper flow (`layout: above`), **8 question types** (multi-blank partial credit, `composite` multi-part Rubric questions, explicit `difficultyScore` `1–10` &amp; 9 objective / 7 subjective `assessmentType` taxonomy), Practice &amp; Timed modes, auto-saved drafts, right-click strikethrough, 3-level confidence, non-blocking **Split Zoom (`25%–400%`)**, zero-blur resizable **`ContextDrawer`**, and unified **`ExamDiagnosticWorkspace`** (Objective × Subjective 4-quadrant, difficulty ladder, answer-reversal &amp; eliminated-correct funnels, 3-persona adaptive fallback). |
| **FSRS Spaced Repetition &amp; Analytics** | `ts-fsrs` dual-track scheduler (Anki learning steps, leech detection, exam sprint countdown &amp; inline rescheduling, SRS automation rules), **v4.8 `<VerticalFeedStage>`** (`56px` single-axis rail + anti-misclick 4-tier rating tray), **Dual-Tab Error &amp; Weakness Notebook** (non-destructive priority boost preserving `cardJson`), Dexie v5 telemetry logs, **zero-dependency SVG analytics suite** (45-day heatmap, 30-day load forecast, retention curve, self-vs-exam dumbbell), archived AI diagnostic reports, and standalone **`/demo.html`** 3-persona sandbox. |
| **Knowledge Graphs &amp; Multi-Domain KBs** | Dual-view **Prerequisite DAG ⇄ VOSviewer Semantic Bubble Network** (deterministic Louvain + ForceAtlas2/VOS, 0–100 S/A/B/C/D importance ranking sidebar, minimap, upstream/downstream lock); 6 typed directed relations (`prereq`, `extends`, `contrasts`, `supersedes`, `implements`, `relates`); non-course **`kbType`** (`course` / `codebase` / `project_log` / `adr` / `research`), `::::adr` &amp; `::::postmortem`, automatic `supersededBy` warnings, and cross-KB 3-tier `Cmd+K` search. |
| **AI Tutor, 5-Stage RAG &amp; Security Vault (v4.0–v4.8)** | Clean-room MIT Master–Detail `AiSettingsDialog` (4 protocols, 17 presets, `#` override, multi-key pool, `/models` discovery, 4-layer pre-first-token failover), **7-slot write-only `sk_enc_v2` PBKDF2 WebCrypto vault** (lock freezes rerank/search/embedding/key mutations), 6-level `EffortVisualSlider`, 6 Agents × 3 Style Sliders × 6 `/` Skills, multimodal PDF/image attachments &amp; mixed-media gallery, inline Mermaid / privacy-gated PlantUML / two-stage Image Gen, **5-stage precision RAG + `/rerank` + `0.35` abstention + bounded local `kb_search`/`kb_read` tools + 0ms hit testbench**, Byte-0 KV-cache prefix consistency, ACV-inspired structured compaction, and `[S#]` back-jump citations. |
| **Design System, Storage &amp; Zero-CDN Outputs** | Neutral-first UI hierarchy &amp; 100% Lucide linear icons (Contracts C1–C10 in `docs/component-gallery-and-business-dictionary.md`), **13 curated Light/Dark zero-FOUC themes + custom hex seeds**, 3-domain typography, decoupled `zh-CN`/`en` UI i18n, interactive customizable shortcuts (`?`), Dexie v5 + `localStorage` + **File System Access API Local File Mount** (with Local-File-Only privacy mode) + **3-Tab Export Center** (Modular JSON + filter-scoped AI Markdown Study Packs), **Studio** (`dist/studio/`) + **Portable** zero-CDN single-file HTML (`dist/portable/portable.html`) + module/exam slices. |

---

## Built-in Showcase Knowledge Bases

| Directory | Code &amp; Title | Type | Scale &amp; Highlights |
| :--- | :--- | :--- | :--- |
| [`courses/ml-transformer-demo`](courses/ml-transformer-demo/course.yaml) | **`AI301`** · *Transformer Architecture &amp; LLM Inference Systems* | `course` (Flagship) | **3 weeks · 15 concepts · 15 terms · 2 full exams (20 Qs, all 8 types, explicit `1–10` difficulty &amp; taxonomy).** Powers the live demo &amp; screenshots; covers Attention, RoPE, Prefill/Decode rooflines, KV-Cache, GQA, FlashAttention, PagedAttention, Continuous Batching, Speculative Decoding, FP8 KV Quantization, RadixAttention &amp; PD Disaggregation. |
| [`courses/database-systems`](courses/database-systems/course.yaml) | **`COMP3021`** · *Database Systems: Transactions &amp; Concurrency* | `course` | **2 weeks · 8 concepts · 5 terms · 1 mock exam (9 Qs, all 8 types).** Covers ACID, Steal/No-Force, WAL recovery timelines, conflict serializability, Strict 2PL &amp; MVCC. |
| [`courses/llm-serving-adr`](courses/llm-serving-adr/course.yaml) | **`ADR-OPS`** · *LLM Serving Architecture Decisions &amp; Postmortems* | `adr` (Non-Course) | **1 module · 3 ADR/postmortem cards.** Demonstrates adaptive exam-free chrome, `::::adr`, `::::postmortem`, and automatic `Superseded by` warnings via `supersedes` edges. |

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

# 5. Run full release gate (check, compile, typecheck, governance audits, tests, studio/portable/demo/storybook builds)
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
│   ├── ci.yml                     # CI verify: pnpm check, typecheck, 197 TS tests, build & Python skill tests
│   └── pages.yml                  # Automated GitHub Pages build & deployment (Studio + /demo.html + /portable.html)
├── courses/
│   ├── ml-transformer-demo/       # AI301 3-week flagship course + 2 SVG diagrams + 2 full mock exams
│   ├── database-systems/          # COMP3021 Database Systems course + mock exam
│   └── llm-serving-adr/           # ADR-OPS non-course engineering KB (kbType: adr, :::adr, :::postmortem)
├── docs/
│   ├── authoring-guide.md         # Schema v1.0 Markdown & Exam YAML syntax specification
│   ├── component-gallery-and-business-dictionary.md  # UI primitives, Contracts C1–C10 & domain dictionary (v2.0)
│   ├── feature-ui-dictionary.md   # Atomic bidirectional Feature <-> UI dictionary (synced with feature-ui-registry.json)
│   ├── development-acceptance-handbook.md            # Stage development rules, decision tree & release checklist
│   ├── architecture/              # ui-consistency-audit.md, feature-ui-registry.json, feature-ui-orphan-report.md
│   └── assets/showcase/           # 22 verified full-feature PNG screenshots + 3 focused interaction GIFs
├── packages/
│   ├── schema/                    # Authoritative Zod schemas & bundle dehydrate/hydrate codec
│   └── compiler/                  # unified AST compiler, KaTeX/Shiki/Mermaid pre-renderer & 3-layer audits
├── src/
│   ├── components/                # ai/, charts/ (OlapCharts + SvgCharts), exam/, retention/ (flashcards/), shell/, study/, ui/
│   ├── demo/                      # AnalyticsDemoApp (/demo.html), analytics-mock-data.ts & showcase-seed.ts
│   ├── engine/                    # Dexie v5, Local File Mount, FSRS, hybrid RAG/rerank, 4-protocol AI client & vault
│   ├── entries/                   # studio-main.tsx, portable-main.tsx, analytics-demo-main.tsx
│   └── lib/                       # Mastery, 5-color StudyColor, inline clozes, diagnostics, taxonomy, 13 themes & i18n
├── tests/                         # 29 test suites (197 passing tests covering v2.0–v4.8)
├── NOTICE.md                      # MIT license declaration & clean-room design inspiration attribution
└── skills/                        # Portable lecture-notes-making & course-exam-making agent skills
```

---

## Acknowledgments &amp; License Compliance

ScholarKit is released under the **[MIT License](LICENSE)** (Copyright (c) 2026 Leon40818). See **[NOTICE.md](NOTICE.md)** for full attributions and open-source dependency credits.

- **Architectural &amp; UX Design Inspiration**: We respectfully acknowledge **[Cherry Studio](https://github.com/CherryHQ/cherry-studio)** (licensed under **AGPL-3.0**) as an architectural and UX design inspiration for ScholarKit's industrial AI provider configuration patterns (Master–Detail provider workspace, protocol-aware endpoint normalization with `#` verbatim override, multi-API-key round-robin pool with per-key health checks, online `/models` discovery, opt-in parameter switches, layered pre-first-token resilience/failover, Clear Context divider, response telemetry, and neutral-first design principles).
- **Clean-Room MIT Affirmation**: **No source code, assets, or derivative files were copied or adapted from Cherry Studio.** All ScholarKit code is 100% original clean-room TypeScript/React authored independently under the MIT License.
