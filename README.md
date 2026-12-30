# Scholarkit: Agent使用的基于网页实现的笔记与习题制作模板与技能

> **Turn dense lecture slides & PDFs into an interactive, zero-CDN bilingual study workbench (`笔记制作` / `课件笔记` / `双语学习笔记`) and university-grade mock-exam platform (`习题制作` / `模拟卷` / `模拟考卷` / `刷题`) — powered by React 19, Vite 8, Tailwind v4, KaTeX, Shiki, Mermaid, FSRS, and portable AI Agent Skills (`lecture-notes-making` & `course-exam-making`).**

[![CI](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml/badge.svg)](https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Vite 8](https://img.shields.io/badge/Vite-8-646cff)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6)
![FSRS](https://img.shields.io/badge/Spaced_Repetition-ts--fsrs-10b981)
![Zero CDN](https://img.shields.io/badge/Offline_Output-Zero--CDN_Single_HTML-f59e0b)

**English** | [简体中文](README.zh-CN.md)

---

<p align="center">
  <img src="docs/assets/showcase/01-hero-study-split.png" alt="ScholarKit Split Bilingual Study Workbench showing multi-course switcher, 1–5 numeric mastery scale, top-anchored personal note preview bar, KaTeX formulas, active-recall clozes, term hovercards, and 5-color weighted mastery TOC" width="100%" />
  <br />
  <em>Live browser capture of the built-in <code>AI301: Transformer Architecture &amp; LLM Inference Systems</code> showcase — item-aligned Split bilingual concept cards, <code>1–5</code> numeric mastery scale, top-anchored personal note preview bar, build-time KaTeX math, interactive clozes, and a 5-color weighted mastery TOC rail.</em>
</p>

## Why ScholarKit?

**ScholarKit** (*Scholarkit: Agent使用的基于网页实现的笔记与习题制作模板与技能*) bridges the gap between raw lecture slides and durable exam mastery. Instead of leaving you with static Markdown dumps or passive PDF readers, ScholarKit pairs a **type-safe web compilation engine** with two battle-tested **AI Agent Skills** (`lecture-notes-making` & `course-exam-making`) designed for **Codex**, **Claude Code**, **Antigravity**, and other coding agents.

Give your AI Agent a folder of lecture PDFs or course notes, and ScholarKit compiles validated semantic Markdown (`modules/*.md`) and Zod-checked Exam YAML (`exams/*.yaml`) into **two zero-CDN artifacts**:

1. **Multi-Course Studio Web App (`dist/studio/`)** — Full static interactive site ready for local preview (`pnpm run dev`) or instant static hosting (GitHub Pages / Cloudflare Pages).
2. **Portable Single-File Offline HTML (`dist/portable/portable.html`)** — Self-contained HTML with inlined KaTeX math fonts, Shiki dual-theme code, Mermaid vector SVGs, and Base64 local diagrams. Double-click via `file://` anywhere with **zero external network requests** — or slice a single module or single mock exam into its own standalone HTML file.

---

## End-to-End 3-Stage Learning Workflow

ScholarKit structures university-level studying into one continuous, single-source-of-truth pipeline—from raw lecture PDFs to long-term FSRS retention:

```mermaid
flowchart LR
  subgraph S1["Stage 1 · Extract Lecture Key Points (提取课件重点)"]
    A1["Lecture PDFs & Notes"] --> A2["On-Demand OCR & Visual Check<br/>prepare_lecture.py / pdf-image-reader"]
    A2 --> A3["Textbook Cross-Verification<br/>& Slide Errata Flagging"]
    A3 --> A4["Atomic Concepts (core/important/bg)<br/>+ Prerequisite DAG Modeling"]
  end

  subgraph S2["Stage 2 · Author & Study Bilingual Notes (双语笔记精读)"]
    B1["Schema v1.0 Semantic Markdown<br/>modules/*.md + course.yaml"] --> B2["Zero-Runtime Build Pipeline<br/>KaTeX · Shiki · Mermaid · Base64"]
    B2 --> B3["4-State Bilingual Lens & Cram<br/>Cloze (Alt+C) · Hovercards · Widgets"]
  end

  subgraph S3["Stage 3 · Exam Practice & Retention Loop (实战刷题闭环)"]
    C1["Zod-Validated Exam YAML<br/>8 Question Types + Anti-Spoiler Blueprint"] --> C2["Practice / Timed Exam Workbench<br/>Split Zoom · Strikethrough · Rubrics"]
    C2 --> C3["Diagnostics & Retention Engine<br/>ts-fsrs · Error Notebook · Cmd+K · DAG"]
  end

  A4 --> B1
  B3 -. "conceptIds anchor links & Context Drawer" .-> C1
  C3 -. "Weak-concept jump & FSRS feedback" .-> B3
```

---

### Stage 1: Extracting Lecture Key Points (`提取课件重点`)

The bundled [`lecture-notes-making`](skills/lecture-notes-making/SKILL.md) skill turns coding agents into disciplined teaching assistants rather than blind summarizers:

- **On-Demand OCR Without Context Bloat**: When paired with a sibling `pdf-image-reader` skill (and optional `image-detail-inspector`), `scripts/prepare_lecture.py` extracts page-indexed text first (`prepare -> extract`) and only renders/crops specific pages when formulas, diagrams, or dense figures actually need visual inspection. Plain-text/Markdown slides work directly with zero OCR dependencies.
- **Textbook Cross-Verification & Slide Errata Flagging**: Agents cross-check definitions, edge conditions, and derivations against authoritative textbooks or papers, explicitly flagging slide typos/ambiguities instead of silently echoing slide mistakes.
- **Atomic Concept Modeling & Priority Stratification**: Every topic is decomposed into standalone `::::concept` cards graded as `core`, `important`, or `background`, with explicit `prereqs` forming a machine-validated **Prerequisite DAG** and zero-boilerplate **Cram synthesis** built into the exact same source file.
- **Strict English Completeness + Faithful Chinese Parallelism**: Passing the "Hide Chinese" audit guarantees every English block stands alone for English-medium exams while Chinese mirrors every bullet item-for-item for instant side-by-side Split alignment.

<details>
<summary><strong>Copy-Paste Prompt Examples for Codex / Claude Code / Antigravity</strong></summary>

**1. Build a weekly bilingual handbook from lecture slides:**
```text
Use $lecture-notes-making to turn ./slides/week03-transformers.pdf into a ScholarKit bilingual module under ./my-course/outputs.
Cross-verify attention variance scaling and causal masking against Vaswani et al. (2017), flag any slide errata, model prerequisites across modules, and build both the Studio site and offline portable HTML. Do not generate exam questions yet.
```

**2. Synthesize a zero-boilerplate exam revision / cram module:**
```text
Use $lecture-notes-making in exam-revision mode to consolidate Weeks 1–4 from ./my-course/outputs/modules/ into 99-exam-revision.md.
Keep only high-yield definitions, formulas, necessary conditions, neighbor comparison matrices, and pitfall alerts—preserve existing errata and slide citations, then run check and build.
```

**3. Generate a university-grade mock exam from existing notes:**
```text
Use $course-exam-making to create a 35-minute standard-difficulty mock exam covering mod-01 and mod-02 in ./my-course/outputs.
Write the anti-spoiler blueprint separately, include diagrams with layout: above, cover objective + fill-blank + composite rubric questions with zero strawman distractors and per-option Chinese rationales, then validate and export the standalone offline exam HTML.
```

</details>

---

### Stage 2: Authoring & Studying Structured Bilingual Notes (`制作高质量双语笔记`)

Every compiled module turns into an active-recall learning environment where language density, cognitive scaffolding, and visual comfort are independently controlled:

<p align="center">
  <img src="docs/assets/showcase/demo-bilingual-recall.gif" alt="Interactive demo of 4-state bilingual lens, Alt+C global cloze recall, 1–5 numeric mastery scoring with live weighted progress bar, and top-anchored inline personal notes with auto-focus and collapsible preview bar" width="100%" />
  <br />
  <em><strong>4-State Bilingual Lens, Active Recall, 1–5 Mastery &amp; Top-Anchored Notes:</strong> Toggle seamlessly between <code>EN+ZH</code>, item-aligned <code>Split</code>, and <code>English</code> only; trigger <code>Alt+C</code> global Cloze recall; score concepts on the <strong>5-level numeric mastery scale (<code>1–5</code>)</strong> with live weighted progress updates; and capture <strong>top-anchored inline personal notes</strong> that expand &amp; auto-focus beneath the card header and collapse into a glanceable preview bar.</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/demo-theme-and-widgets.gif" alt="Interactive demo of comparison key-difference filter, faded step-by-step worked example, bilingual term hovercard, and OKLCH Paper Light to Slate Dark theme & Serif toggle" width="100%" />
  <br />
  <em><strong>Interactive Pedagogical Widgets &amp; Reading Ergonomics:</strong> Filter <code>:::compare</code> tables to decisive <code>[!]</code> boundaries, step through faded <code>:::example{fade="true"}</code> numerical traces, preview <code>:term</code> bilingual hovercards, and switch between OKLCH Paper Light / Slate Dark themes and Editorial Serif typography.</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/03-pedagogical-components.png" alt="Structured pedagogical components showing comparison matrix, faded worked numerical trace example, and pitfall alert callout" width="100%" />
  <br />
  <em><strong>Structured Pedagogical Blocks in Action:</strong> Side-by-side comparison matrix, step-by-step faded numerical trace (<code>1 / 4 steps revealed</code>), and high-contrast <code>:::pitfall</code> misconception dissection—all authored in clean semantic Markdown.</em>
</p>

#### Concept Flags, Multi-Group Custom Collections & BYOK AI Tutor Sidebar

ScholarKit now turns every course into a personalized, AI-assisted review workbench—**still 100% static and zero-backend**:

<p align="center">
  <img src="docs/assets/showcase/demo-ai-flags-collections.gif" alt="Interactive Computer-Use recording on AI301 showing 1-click concept flagging with live TOC flag markers, portal collection picker adding to a custom collection, text highlight triggering SelectionAskBar, non-blocking AI Tutor streaming KaTeX explanations with clickable RAG citation pills into Context Traceability, tab switching with preserved chat, and the multi-group Collections workbench" width="100%" />
  <br />
  <em><strong>End-to-End Revision 9 Flow:</strong> Flag a concept card (highlighting both the card badge and right-rail TOC flag navigator) &rarr; assign it to a custom collection via the viewport-aware picker &rarr; highlight any text to pop up the floating <code>SelectionAskBar</code> &rarr; click <code>通俗解释</code> to stream a zero-blur, KaTeX-rendered explanation grounded in course notes &rarr; jump to a cited note in <code>原知识溯源</code> and switch back with chat fully preserved &rarr; review everything inside <strong>我的收藏夹</strong>.</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/10-collections-and-flags.png" alt="Light theme CollectionsView workbench on AI301 displaying All Collected, All Flagged, default and custom color-coded collections, top action bar launching scoped FSRS flashcards and scoped mock exams, weak/flagged filters, and interactive KnowledgeCard items with flags, 1–5 mastery scores, and personal notes" width="100%" />
  <br />
  <em><strong>Multi-Group Custom Collections &amp; Concept Flags Workbench (<code>我的收藏夹</code>):</strong> Organize high-yield concepts into color-coded custom collections (<code>重点收藏</code>, <code>考前必背 · 公式推导</code>, <code>推理系统高频</code>) alongside virtual <code>全部已收藏</code> and <code>全部已标旗</code> views, filter in-group by weak items (<code>1–3</code>) or flags, and launch <strong>scoped FSRS flashcards</strong> or a <strong>scoped mock exam</strong> directly from the active collection.</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/11-ai-tutor-sidebar.png" alt="Light theme AI301 lecture sharp and unblurred on the left docked side-by-side with the non-blocking dual-tab right sidebar (AI 助教 tab active at 540px) showing provider/model badge, active Note RAG toggle, focused quote context card, clickable course-note citation pills, and streamed bilingual explanation with crisp rendered KaTeX formulas" width="100%" />
  <br />
  <em><strong>Zero-Blur BYOK AI Tutor Sidebar &amp; Zero-Backend Note RAG:</strong> Keep the lecture 100% sharp and interactive on the left while docking the resizable dual-tab sidebar (<code>原知识溯源 | AI 助教</code>) on the right. Highlighting text anchors a focused quote context card; client-side <code>MiniSearch</code> RAG injects relevant notes &amp; glossary entries and renders clickable <strong><code>参考笔记</code></strong> citation pills above streamed, XSS-safe KaTeX answers.</em>
</p>

- **Pure 5-Color Lightroom Flags & Mouse-First Dual-Control Composable Filter (`5色标旗 × 双控线性复选筛选`)**: Assign pure 5-color flags (**Red / Yellow / Green / Blue / Purple**, keyboard `1–5` with lossless legacy migration) via a viewport-aware popover (`FlagPickerPopover`). Toggle the Lightroom-inspired **Composable Filter Bar** directly from the topbar mouse-first dual control (`topbar-filter-toggle` or `\`) to combine **5 orthogonal linear checkbox groups** (5-color flags, `1–5` mastery levels + unassessed toggle, priority, study signals such as `has note` / `has wrong item` / `FSRS due`, and custom collections) alongside 4-group linear checkboxes in `Cmd+K` Command Palette, save custom presets, and launch scoped FSRS review, mock exams, or AI reviews directly from any filtered slice.
- **Multi-Group Custom Collections (`多分组自定义收藏夹`)**: Split bookmark control offering 1-click default bookmarking (`重点收藏`) plus a viewport-aware portal multi-folder picker with inline folder creation, paired with the dedicated `CollectionsView` workbench that launches scoped `ts-fsrs` flashcard sessions and scoped mock exams for any collection or flagged set.
- **Industrial Clean-Room AI Provider Workspace, Clear Context & Telemetry (`v2.2 工业级 AI 配置台 × 清除上下文 × 响应遥测`)**: Inspired architecturally by Cherry Studio (100% clean-room MIT TypeScript/React), v2.2 upgrades `AiSettingsDialog` into a **Master–Detail provider workspace** supporting **4 protocols** (**OpenAI Chat**, **OpenAI Responses**, **Google Gemini**, and **Anthropic Claude**) across official, cloud, and local Ollama/LM Studio presets—featuring protocol-aware endpoint URL normalization with `#` verbatim override and live endpoint preview, a **multi-API-key round-robin pool** with granular per-key health checks, online `/models` discovery with family grouping & capability tags (`reasoning` / `vision` / `function-call` / `free`), opt-in sampling parameter switches (`temperature` / `top_p` / penalties), `-1` unlimited output tokens, thinking controls & custom `extra_body`/headers JSON, and **4-layer pre-first-token resilience & failover** (thinking-param auto-repair &rarr; same-provider key failover &rarr; transient backoff retry &rarr; cross-profile/cross-model fallback). Inside the zero-blur persistent multi-thread sidebar (IndexedDB v5), v2.2 adds a non-destructive **Clear Context divider**, live **`TTFT` / total latency / `tokens/s` response telemetry**, **PDF-style AI answer-selection annotations**, a self-cooling **Personal Memory Bank**, **topology-aware dual-channel hybrid RAG** structured for **KV prefix caching**, and **7 built-in pedagogical prompt modes** plus custom presets. API keys stay strictly isolated in `localStorage`/`sessionStorage` (never written to IndexedDB or exported snapshots), with optional same-origin `/api/ai-proxy` CORS support (including safe `GET /models`).
- **v3.0 Context Compaction, Cache Telemetry, AI-to-FSRS Weakness Loop & Zero-Dep SVG Analytics (`v3.0 上下文预算压缩 × 缓存遥测 × 薄弱闭环 × 零依赖可视化分析`)**:
  - **Context Window Monitor & ACV-Inspired Structured Compaction / Rehydration**: Live token-budget meter (`ai-context-meter-btn`) & popover (`Current Budget` vs `Model Limit`, prompt/cache/output breakdown) with one-click or threshold-assisted structured compaction, balanced Markdown/KaTeX fence closure, stall guard, and degraded/LLM rehydration across long study threads.
  - **SiliconFlow / DeepSeek `stream_options.include_usage` & 4-Protocol Cache Telemetry**: Streams real token usage across OpenAI-compatible (SiliconFlow / DeepSeek / OpenAI) streams with automatic HTTP 400 fallback repair and unified 4-protocol prompt-cache hit-rate tracking (`cached_tokens` / `cache_read_input_tokens` / `cachedContentTokenCount`).
  - **AI-to-FSRS Non-Destructive Priority Loop & Dual-Tab Weakness Notebook**: Aggregates weak concepts across 4 signals (AI misconception memories, exam errors/guesses, low `1–3` mastery, and hard/again FSRS reviews) into a dual-tab `ErrorNotebook` (`Exam Errors & Guesses` + `Weak Concepts`) that urgency-sorts FSRS queues **without mutating `cardJson` scheduling state**.
  - **Dexie v5 Analytics Logs, 7 Zero-Dep SVG Charts & BYOK AI Diagnostic Report**: Tracks study/review/exam/AI event telemetry locally in IndexedDB v5 and renders an interactive `AnalyticsDashboard` with 4 finite KPI cards, **7 zero-dependency responsive SVG charts** (activity heatmap, retention/retrievability curves, mastery & cognitive distributions, latency/cache trends), one-click diagnostics pack copy, and an optional BYOK AI Diagnostic Report.
- **v3.1 Nord Dark Theme, Customizable Shortcuts & Discoverable Storage Entry (`v3.1 Nord 深色主题 × 可定制快捷键 × 可发现存储设置入口`)**:
  - **Nord Polar Night / Snow Storm / Frost Dark Theme**: Refines Dark mode onto a cohesive Nord palette (`#2E3440` Polar Night canvas, `#3B4252` elevated surfaces, `#D8DEE9` Snow Storm ink, `#88C0D0` Frost primary accent) with balanced contrast across study cards, Shiki code blocks, SVG analytics charts, dialogs, and toast notifications.
  - **Interactive Customizable Keyboard Shortcuts with Conflict Detection**: Upgrades `ShortcutHelpDialog` (`?`) into a searchable keybinding customizer supporting live key-chord recording, **scope-aware conflict detection** (with 1-click replace or cancel), per-item & global restore-to-default reset, and `localStorage` persistence across notes, flashcards, and exams.
  - **Discoverable Sidebar Storage Settings Entry**: Promotes the bottom-left `storage-status-badge` into a clear two-row clickable settings card displaying active persistence mode and opening `ExportCenterDialog` directly onto the **Storage Mode & Local Mount** tab (`storage-mode-overview`).
- **v3.2 Unified AI Composer, Full Bilingual Pedagogical Blocks, Extensible UI i18n, 13-Preset Multi-Theme Studio & 3-Domain Typography (`v3.2 统一 AI 作曲框 × 全组件双语堆叠 × 可扩展界面国际化 × 13 套主题工坊 × 三域排版`)**:
  - **Unified AI Composer Quote Tray & Draggable Height**: Consolidates selection quotes and follow-up excerpts into a dismissible inline `ai-composer-context-tray` above a comfortable `14px` textarea with a top drag handle (`ai-composer-resize-handle`) for live, persisted height adjustment.
  - **Full Bilingual `::::compare`, `::::example` & Callout Stacked Blocks**: Extends `:::en` / `:::zh` bilingual authoring to comparison matrices, faded worked examples, and all callout blocks (`::::pitfall`, `::::condition`, `::::intuition`, `::::proof`, `::::note`), rendering clean top-to-bottom stacked EN + ZH rows/steps (`data-bilingual-stacked="true"`) in `EN+ZH` and `Split` modes while staying strictly English-only in `en` and Chinese-only in `zh`.
  - **Extensible UI i18n (`zh-CN` / `en`)**: Adds a zero-dependency typed message registry (`src/lib/i18n.ts`) and 1-click topbar locale toggle (`ui-locale-toggle`) translating every shell rail, dialog, AI tutor panel, exam workbench, FSRS session, and analytics view—independent of the note content language lens.
  - **Antigravity-Inspired 13-Preset Multi-Theme & Custom Seeds Studio (`AppearanceDialog`)**: Introduces `open-appearance-btn` with **5 curated Light themes** (Paper Light, Catppuccin Latte, Everforest Light, Gruvbox Light, Solarized Light) and **8 curated Dark themes** (Nord, Tokyo Night, Catppuccin Mocha, One Dark Pro, Dracula, Everforest Dark, Gruvbox Dark, Vesper), plus per-mode custom **Background / Foreground / Primary** hex seed derivation with real-time OKLCH contrast synthesis and zero-FOUC persistence.
  - **3-Domain Curated Typography + Dual Font Sizes**: Independently configure **Body / Study Prose** (5 curated stacks), **AI Tutor Chat** (4 stacks incl. Follow Body), and **Code & Monospace** (5 stacks) alongside separate **Study Prose** and **AI Chat** 4-tier font sizes (`Compact` / `Standard` / `Comfortable` / `Large`).
- **v4.0 Modern AI Workbench, 3-Tier Hybrid RAG, Inline `[S#]` Citations, Diagrams/Image Gen, VOSviewer Bubble Graph & Multi-Domain KB (`v4.0 现代 AI 工作台 × 三级混合 RAG × 精确引文回跳 × 语义气泡图谱 × 通用知识库`)**:
  - **Modern AI Workbench & Thinking Effort Guard**: Decoupled modular AI workbench (`AiTutorPanel` + `tutor/` modules with memoized turns), adaptive left topic sidebar (`<680px` slide-over overlay / `>=680px` docked rail with 5s delete undo), 38px single-row header, inline provider-grouped **Quick Model Switcher** with capability-guarded **6-level Thinking Effort Dial**, **6 orthogonal Expert Agents + 3 Style Sliders + 6 mountable `/` Slash Skills**, and **Dual-Track Auto-Memory** (KV-cache-safe Track A `<learner_profile>` + PII-sanitized quote-verified Track B with `staging` inbox vs `auto_safe` toggle and split `ai_memories` / `prompt_presets` export slices).
  - **Split `SelectionAskBar` (Offline Annotation | AI Pre-Fill)**: Left offline group offers zero-AI 3-color persistent text highlights, quick notes, and `+ personal cloze card`; right AI group (`Ask AI` / `Explain` / `Compare` / `Quiz`) strictly pre-fills the composer quote tray with zero auto-send.
  - **3-Tier Hybrid RAG & Inline `[S#]` Back-Jump**: Tier 0 full-block offline hybrid RAG (BM25+ with CJK bigrams + code camelCase/snake_case splitting, top-3 multi-hop graph diffusion, MMR diversification, and low-confidence abstention) + Tier 1 `.skemb` Int8 pre-embedded vectors + Tier 2 BYOK vector search (1-click chat-provider reuse e.g. SiliconFlow `BAAI/bge-m3` or custom Embedding API); clickable inline `[S#]` pills jump to left-pane source blocks with hover preview, temporary collapsed-block reveal, and floating `Return to origin` (`Alt+Left`) back-jump stack.
  - **Inline Mermaid, Privacy-Gated PlantUML & Two-Stage Image Generation**: Lazy-loaded local `beautiful-mermaid` rendering in AI replies (with Google Fonts stripped at build time for zero silent outbound requests) + MediaInspector zoom/download/"Ask AI to fix", strict opt-in PlantUML rendering with local Mermaid conversion, and an independent Image Generation API with two-stage prompt confirmation & LRU WebP `IndexedDB` cache.
  - **Dual-View Knowledge Graph (DAG ⇄ VOSviewer Semantic Bubble Network)**: Toggle between topological Prerequisite DAG and a deterministic Louvain + ForceAtlas2/VOS bidirectional semantic bubble cluster network with 3 visual-encoding controls (bubble size, coloring, link threshold), hover evidence tooltips, and 1-click "Ask AI to Explain Cluster".
  - **Non-Course Knowledge Bases (`kbType`) & Study Loop Upgrades**: Supports `course` / `technical` / `project_log` / `adr` / `research` workspaces, 6 typed directed relations (`prereq` / `extends` / `contrasts` / `supersedes` / `implements` / `relates`) with automatic `supersededBy` warnings, `:::adr` & `:::postmortem` containers, Shiki line numbers/highlights/diffs, date recording + date-range filtering & sorting in ErrorNotebook & CollectionsView, zero-drift drawer anchor pinning, exam countdown + read-only sprint mode, personal custom flashcards/supplement cards, and cross-KB `Cmd+K` search.
- **Neutral-First UI Hierarchy, Linear Icons, Collapsible Sidebars & 3-Tier Responsive Layout (`中性优先层级 × 100% 线性图标 × 全键盘流`)**: Enforces a calm neutral-first surface palette with a **single-primary-CTA hierarchy** and a **100% Lucide linear icon system with zero emoji icons** across every toolbar, panel, and dialog. Independently collapse the left course rail (`[`) and right outline/drawer rail (`]`), navigate cards hands-free with full keyboard shortcuts (`j`/`k`, `1–5`, `f`, `b`, `n`, `a`, `?`), and study comfortably across **3-tier Desktop / Tablet / Mobile** layouts.
- **3-Tab Export Center, Fine-Grained Filter Export & Local File Mount (`三标签导出中心 × 精细筛选导出 × 本地文件挂载`)**: Export and restore fine-grained **Modular JSON Backups** (with API keys strictly excluded), generate secret-redacted **AI Markdown Study Packs** (`Wrong-Item Drill Pack`, `Weakness Diagnosis & Plan`, `Raw Structured Context`) scoped by **fine-grained composable filter criteria** with live token estimation, or mount a real local file via the **File System Access API** (Tab 3) with automatic sync and an optional **Local-File-Only privacy mode** that clears browser IndexedDB persistence once backed by your local disk file.

#### Complete Pedagogical Syntax Reference (Schema v1.0)

| Directive / Syntax | Role in Study Workbench | Automatic Compiler Behavior |
| :--- | :--- | :--- |
| `::::concept{id titleEn titleZh priority prereqs src}` | Atomic knowledge card (`core` / `important` / `background`) with `:::en` & `:::zh` blocks | Generates item-aligned Split rows, TOC entry, Mastery state, DAG node, `Cmd+K` index & Context Drawer record |
| `::::bilingual` | Section bridges & conceptual transitions (`:::en` + `:::zh`) | Stacks cleanly top-to-bottom without divider lines in Split mode; hides automatically in Cram mode |
| `==answer::hint==` | Inline active-recall cloze target with optional hint | Powers `Alt+C` global/per-card cloze mode AND auto-extracts **FSRS cloze flashcards** |
| `:term[Label]{id="glossary-id"}` | Inline bilingual term reference | Renders interactive Radix **Hovercard** with EN/ZH definition + jump to defining concept card |
| `::::compare` + `[!]` prefix | Neighbor concept comparison matrix (paired `:::en` & `:::zh` GFM tables, backward-compatible with legacy `:::compare`) | Renders stacked EN+ZH cells in `EN+ZH`/`Split` (`en`/`zh` filter cleanly) + 1-click **"Highlight Key Differences (`[!]`)"** filter |
| `::::example{fade="true" kind="..."}` | Faded worked example (`worked` / `trace` / `derivation` / `case`) with paired `:::en` & `:::zh` | Splits ordered steps into synchronized bilingual reveal-one-by-one checkpoints with linked concept pills |
| `::::pitfall` / `::::condition` / `::::intuition` | Bilingual semantic callout blocks (`:::en` + `:::zh`) for traps, boundary conditions, and mental models | Renders stacked EN+ZH in bilingual lenses & clean single-language view in `en`/`zh`; preserved in Study & Cram workflows |
| `::::proof` / `::::note` | Bilingual rigorous derivations & supplementary notes (`:::en` + `:::zh`) | `::::proof` collapses by default to keep scanning clean while staying 1 click away |
| `$...$` / `$$...$$` | Inline & display LaTeX math | **Build-time `katex@0.19` pre-rendering** — zero runtime math JS & inlined fonts |
| `` ```lang `` fenced code | Multi-language code & pseudocode listings | **Build-time `shiki` dual-theme highlighting** (Light & Dark) + one-click copy |
| `` ```mermaid caption="..." `` | Architecture, sequence, and state diagrams | **Build-time `beautiful-mermaid` dual-theme inline SVG** + pan/zoom + Split Zoom |
| `![Caption](assets/fig.svg)` | Local course or exam figures (`.png`/`.jpg`/`.webp`/`.gif`/`.svg`) | **Automatic Base64 data-URI inlining** + existence check + non-blocking Split Zoom |

---

### Stage 3: Realistic Exam Practice & Retention Loop (`实战刷题与科学巩固闭环`)

When you are ready to test understanding, [`course-exam-making`](skills/course-exam-making/SKILL.md) authors university-grade mock exams (`exams/*.yaml`) backed by separate anti-spoiler blueprints, zero-strawman distractors, and strict Zod mark-sum validation—rendered in a distraction-free paper-style exam workbench:

<p align="center">
  <img src="docs/assets/showcase/demo-split-zoom-exam.gif" alt="Interactive recording of full-width exam figure expanding into non-blocking Split Zoom inspector while answering with right-click strikethrough, Chinese distractor rationales, and real-time drag-resizing of the zero-blur non-blocking Context Drawer" width="100%" />
  <br />
  <em><strong>Paper-Style Exam Flow + Split Zoom (<code>对照放大</code>) + Non-Blocking Resizable Context Drawer:</strong> Expand full-width diagrams into a Top/Left-Right Split Zoom viewport (up to <code>400%</code>), right-click to strike out distractors, read per-option Chinese <code>rationaleZh</code>, then dock the <strong>zero-blur, zero-lock Context Drawer</strong> side-by-side and drag its left border wider in real time to unfurl wide comparison tables while the exam stays 100% sharp and interactive.</em>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/04-exam-split-zoom.png" alt="High-resolution Left-Right Split Zoom at 151% beside a live graded multiple-choice question with per-option Chinese distractor rationales" width="100%" />
      <br />
      <strong>Non-Blocking Split Zoom (151%) + Live Distractor Rationales</strong><br />
      <sub>Inspect fine diagram labels with cursor-anchored zoom &amp; drag pan on the left while reviewing graded options and per-option Chinese misconception breakdowns (<code>rationaleZh</code>) on the right.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/05-exam-rubric-composite.png" alt="Composite multi-part exam question with bilingual reference answer and interactive clickable checklist rubric auto-scoring 4/4 marks" width="100%" />
      <br />
      <strong>Composite Multi-Part Questions &amp; Clickable Bilingual Rubrics</strong><br />
      <sub>Combine auto-graded blanks and written derivations in one <code>composite</code> question, compare against full English + toggleable Chinese reference answers, and tick checklist rubric items for automatic partial-credit scoring (<code>4 / 4</code>).</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/09-context-drawer-side-by-side.png" alt="Graded mock exam question with per-option Chinese distractor rationales on the left docked side-by-side with the zero-blur resizable Context Drawer dragged to 620px on the right showing the 1–5 numeric mastery bar, top-anchored personal note preview bar, and unfurled 4-column MHA vs. GQA vs. MQA ComparisonMatrix" width="100%" />
  <br />
  <em><strong>Zero-Blur, Non-Blocking Resizable Context Drawer (Side-by-Side Docking):</strong> Open any linked concept tag without dimming or locking the page—exam questions and notes remain 100% sharp and interactive alongside the source card. Drag the left border smoothly from <code>360px</code> up to <code>72vw / 1080px</code> (persisted across sessions) so CSS <code>@container</code> queries cleanly adapt card headers, the <code>1–5</code> mastery bar, top-anchored personal note preview/editor, and wide <code>ComparisonMatrix</code> tables, and trace upstream prerequisites in-place with <code>← 返回上一条</code> back-history navigation.</em>
</p>

<p align="center">
  <img src="docs/assets/showcase/06-exam-diagnostics.png" alt="Post-exam multi-dimensional diagnostics report showing total score, cognitive-level breakdown, weak-concept ranking with drawer links, and one-click error retry" width="100%" />
  <br />
  <em><strong>Post-Exam Multi-Dimensional Diagnostics:</strong> Instant score summary, slowest-question telemetry, cognitive-level breakdown (<code>Understanding</code> / <code>Application</code> / <code>Analysis</code>), clickable weak-concept ranking that opens the Context Drawer directly, and 1-click <strong>Retry Errors &amp; Guesses</strong>.</em>
</p>

#### Exam Workbench Highlights
- **All 8 Question Types**: `single_choice`, `multi_choice`, `true_false`, `roman_combo`, `fill_blank` (single blank or multi-blank `blanks[]` with per-blank partial credit), `code_trace`, `short_answer`, and `composite` (multi-part big questions mixing auto-graded blanks and rubric-graded sub-parts).
- **Practice Mode vs. Timed Exam Mode**: Practice mode gives immediate per-question grading, hints, and per-option Chinese `rationaleZh`; Timed Exam mode runs a gentle countdown, hides answers until submission, and produces full post-exam diagnostics.
- **Real Test-Taking Ergonomics**: Auto-saved in-progress drafts with 1-click resume, right-click option strikethrough, 3-level confidence tagging (`sure` / `unsure` / `guess`), flag-for-review markers, and full keyboard shortcuts (`1–4` / `A–D` select, `J/K` next/previous, `F` flag, `?` shortcut sheet).
- **Non-Blocking Side-by-Side Context Drawer**: Click any concept pill to dock the source `KnowledgeCard` + related `ComparisonMatrix` tables beside the exam with **zero backdrop blur and zero interaction lock**; drag the left edge (`360px`–`72vw/1080px`, persisted) for CSS `@container`-aware widening, and follow prerequisite links using in-drawer `← 返回上一条` back-history navigation.

#### Spaced Repetition, Offline Search, Knowledge Graph & Mastery Dashboard

Every wrong answer, low-confidence guess, and cloze blank automatically feeds back into ScholarKit's retention loop:

<p align="center">
  <img src="docs/assets/showcase/demo-fsrs-search-graph.gif" alt="Interactive recording of Cmd+K bilingual offline search jumping to a concept card, exploring the Interactive Prerequisite DAG, and rating FSRS spaced-repetition flashcards" width="100%" />
  <br />
  <em><strong>Closed-Loop Mastery:</strong> Instant <code>Cmd+K</code> offline bilingual search (<code>MiniSearch</code> + <code>Intl.Segmenter</code>) &rarr; jump to card &rarr; inspect dependencies in the Interactive Prerequisite DAG &rarr; schedule active-recall reviews with <code>ts-fsrs</code>.</em>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/02-dashboard-overview.png" alt="Mastery Dashboard showing the 6-chip 1–5 and Unassessed clickable filter strip, average score out of 5 and weighted mastery progress card, due FSRS flashcards, unresolved errors and guesses, highest exam score, and per-module progress bars" width="100%" />
      <br />
      <strong>5-Level Mastery Dashboard &amp; Cross-Module Interleaving</strong><br />
      <sub>Filter modules directly from the 6-chip <code>1–5 + Unassessed</code> strip, monitor weighted mastery progress &amp; average score (<code>/ 5</code>), due FSRS cards, unresolved errors/guesses, and per-module bars, or launch <strong>Interleaving Practice</strong> across modules.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/assets/showcase/07-fsrs-flashcards.png" alt="FSRS Spaced Repetition Flashcard workbench with unit and card-type filtering, cloze prompt with hint, revealed reference, and 4-tier interval buttons" width="100%" />
      <br />
      <strong><code>ts-fsrs</code> Spaced-Repetition Flashcards</strong><br />
      <sub>Filter by module, weak concepts, or card type (Core Concept / Cloze Recall / Error Review), reveal hints and full reference context, and rate with 4-tier FSRS intervals (<code>Again</code> / <code>Hard</code> / <code>Good</code> / <code>Easy</code>).</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/assets/showcase/08-knowledge-graph-dark.png" alt="Dark Slate OKLCH Theme Interactive Prerequisite DAG displaying the 5-step color legend, mastery filter chips, 10 cross-module nodes colored across levels 1–5 with numeric badges, highlighted dependency chain, minimap, and locked node inspector" width="100%" />
  <br />
  <em><strong>Interactive Prerequisite DAG (Slate Dark OKLCH Theme):</strong> Pan/zoom across cross-module dependency layers (<code>10 nodes · 15 edges</code>) colored by the 5-step OKLCH mastery ramp (<code>1–5</code> + <code>Unassessed</code>), filter by mastery level or weak items (<code>1–3</code>), inspect per-node numeric badges, highlight upstream/downstream chains, navigate via the minimap, and double-click any node to dock its card side-by-side in the non-blocking resizable Context Drawer.</em>
</p>

---

## Complete Core Feature Matrix

| Category | Capabilities |
| :--- | :--- |
| **Bilingual Reading & Recall** | 4-state Language Lens (`English` / `EN+ZH` / `Split` / `Chinese`), decoupled **Study / Cram** mode, Global & Per-Card Cloze (`Alt+C`), **5-Level Numeric Mastery Scale (`1–5`)** (`1` Novice &rarr; `5` Mastered, OKLCH 5-step color ramp, weighted mastery progress & average score across TOC / Dashboard / DAG / `Cmd+K`, automatic lossless migration from legacy 3-tier progress), **Top-Anchored Inline Personal Notes** (one-click instant expand & auto-focus directly beneath the card header, true expand/collapse toggle with glanceable saved-note preview bar, local IndexedDB persistence), `:term` bilingual Hovercards, **zero-blur non-blocking resizable Context Drawer** (`360px`–`72vw/1080px` persisted drag handle, CSS `@container`-aware layouts, `← 返回上一条` prerequisite back-history) |
| **5-Color Flags, Linear Filter Bar & Collections** | **Pure 5-Color Lightroom Flags** (Red/Yellow/Green/Blue/Purple, `1–5` keys, lossless legacy migration) + **Mouse-First Dual-Control Composable Filter** (`topbar-filter-toggle` / `\`) with **5 orthogonal linear checkbox groups** (flags, `1–5` mastery, priority, signals, collections) + `Cmd+K` 4-group checkboxes, saved presets & scoped action launchers; **Multi-Group Custom Collections** (`重点收藏` + color-coded folders) launching **scoped FSRS review** & **scoped mock exams** |
| **Industrial AI Workspace, Resilience & Telemetry (v2.2)** | **Master–Detail `AiSettingsDialog`** across **4 protocols** (**OpenAI Chat** / **OpenAI Responses** / **Gemini** / **Anthropic**) with `#` verbatim endpoint override & live preview, **multi-key round-robin pool** & per-key health checks, online `/models` discovery with family grouping & capability tags, opt-in parameter switches, and **4-layer pre-first-token resilience/failover**; zero-blur dual-tab sidebar (`原知识溯源 \| AI 助教`) with IndexedDB v5 multi-thread chat, **Clear Context divider**, **`TTFT`/`tokens/s` telemetry**, **PDF-style answer annotations**, self-cooling **Personal Memory Bank**, **KV-cache-friendly topology RAG**, 7 built-in prompt modes, strict `localStorage`/`sessionStorage` key isolation, and optional `/api/ai-proxy` |
| **v3.0 Context Compaction, Weakness Loop & SVG Analytics** | **Context Window Monitor** & **ACV-inspired structured compaction/rehydration** (fence/math-safe + stall guard); **SiliconFlow/DeepSeek `stream_options.include_usage`** with HTTP 400 auto-repair & **4-protocol cache hit telemetry**; **AI-to-FSRS non-destructive priority loop** (preserves `cardJson` immutability) & **dual-tab Weakness Notebook**; **Dexie v5 analytics logs**, **7 zero-dependency SVG charts**, diagnostics pack copy & **BYOK AI Diagnostic Report** |
| **v3.2 Full Bilingual Blocks, UI i18n, 13-Theme Studio & 3-Domain Typography** | **Full bilingual stacked rendering** for `::::compare`, `::::example`, and all callouts (`::::pitfall`/`::::condition`/`::::intuition`/`::::proof`/`::::note`); **Unified AI Composer** with dismissible quote context tray, `14px` comfortable editing & persisted drag-resize handle; **Extensible UI i18n (`zh-CN` / `en`)** decoupled from note language lens; **Antigravity-inspired `AppearanceDialog`** with **13 curated Light/Dark theme presets + custom hex seed overrides** and **3-domain typography (Body / AI / Code) + dual 4-tier font sizes** |
| **v4.0 Modern AI Workbench, 3-Tier RAG, Diagrams/Image Gen & VOSviewer Graph** | Adaptive topic sidebar + inline provider-grouped **Model Switcher** with capability-guarded **6-level Thinking Dial**, **6 Agents × 3 Style Sliders × 6 `/` Skills**, **Dual-Track sanitized Auto-Memory**, split **Offline | AI Pre-Fill `SelectionAskBar`**; **3-Tier Hybrid RAG** (offline full-block BM25+ + multi-hop + MMR, `.skemb` Int8 & BYOK 1-click/custom Embedding API) with clickable `[S#]` citation pills & `Alt+Left` back-jump; lazy local **Mermaid**, opt-in **PlantUML** & two-stage **Image Gen API**; **DAG ⇄ VOSviewer Semantic Bubble Network**; non-course **`kbType` / ADR / 6 typed relations**, date-range filters & sorts, zero-drift drawer pin, custom FSRS cards & cross-KB `Cmd+K` |
| **Reading Ergonomics, Design System & Keyboard** | **Neutral-first surface palette**, **single-primary-CTA hierarchy**, **100% Lucide linear icon system (zero emoji icons)**, auto-collapsing top toolbar with reading progress bar & pin toggle, **independent `[`/`]` collapsible sidebars**, **interactive customizable keyboard shortcuts** (`j`/`k`, `1–5`, `f`, `b`, `n`, `a`, `?`, live recording, scope-aware conflict detection & per-item/global defaults reset), **3-tier Desktop / Tablet / Mobile responsive layout**, **Focus Reading Mode**, **13 curated Light & Dark zero-FOUC themes + custom color seeds**, **3-domain curated typography + dual font sizes**, print-friendly stylesheet |
| **Media & Diagrams** | Build-time `katex@0.19` math, `shiki` dual-theme code with copy button, `beautiful-mermaid` dual-theme SVGs, automatic Base64 local image inlining, cursor-anchored pan/zoom (`25%–400%`), **Non-Blocking Resizable Split Zoom (`对照放大`)** in Top / Left-Right / Fullscreen layouts |
| **Mock Exam Workbench** | Unified single-column `layout: above` paper flow (backward-compatible with `side`), **8 question types** (including multi-blank partial credit & `composite` multi-part big questions), Practice & Timed Exam modes, auto-saved drafts with resume, right-click distractor strikethrough, 3-level confidence (`sure` / `unsure` / `guess`), flag-for-review markers, bilingual checklist Rubrics, full keyboard flow (`1–4`/`A–D`, `J/K`, `F`, `?`), post-exam diagnostics |
| **Retention & Discovery** | `ts-fsrs` spaced-repetition scheduler (unit, weak-topic & card-type filters), **Error & Low-Confidence Notebook**, **Cross-Module Interleaving Practice**, `Cmd+K` offline bilingual faceted search (`MiniSearch` + `Intl.Segmenter`), Interactive Prerequisite DAG with minimap & Mastery Dashboard |
| **Persistence, Filter Export & Local File Mount** | Dual **Dexie IndexedDB v5 + `localStorage`** durable persistence (mastery, notes, 5-color flags, collections, drafts, FSRS, AI threads, memories & v5 analytics event logs), **discoverable bottom-left sidebar storage settings card** (`storage-status-badge`) opening directly onto **Storage Mode & Local Mount**, **3-Tab Export Center** offering **Modular JSON Backup/Restore** (API keys strictly excluded), **fine-grained composable filter-scoped AI Markdown Study Pack** export (`Wrong-Item Drill`, `Weakness Diagnosis`, `Raw Context` with secret redaction & token estimate), and **File System Access API Local File Mount** with automatic write-through sync and **Local-File-Only privacy mode** |
| **Zero-CDN Outputs** | **Studio** multi-course static site (`dist/studio/`) + **Portable** self-contained single-file offline HTML (`dist/portable/portable.html`) + targeted **single-module** (`module:<id>`) and **single-exam** (`exam:<id>`) offline slices |
| **AI Agent Skills** | Bundled cross-platform [`lecture-notes-making`](skills/lecture-notes-making/SKILL.md) & [`course-exam-making`](skills/course-exam-making/SKILL.md) skills with zero-config engine auto-discovery (`--engine-root` &rarr; `SCHOLARKIT_ROOT` &rarr; monorepo root &rarr; CWD), optional OCR bridge (`prepare_lecture.py`), and Python `unittest` suites |

---

## Built-in Showcase Courses

Clone the repo and explore **two complete, Zod-validated bilingual courses** out of the box:

| Course Directory | Code & Title | Modules & Cards | Mock Exam | Highlights |
| :--- | :--- | :--- | :--- | :--- |
| [`courses/ml-transformer-demo`](courses/ml-transformer-demo/course.yaml) | **`AI301`** · *Transformer Architecture & LLM Inference Systems* | 2 weeks · 10 concepts · 56 clozes · 10 glossary terms | `llm-systems-mock` (9 Qs · 32 marks · 35 min · all 8 types) | **Powers every screenshot & GIF in this README.** Authored end-to-end with the bundled skills; covers Scaled Dot-Product Attention, MHA, Causal Masking, RoPE, Prefill/Decode roofline, KV-Cache sizing, GQA, FlashAttention & PagedAttention. |
| [`courses/database-systems`](courses/database-systems/course.yaml) | **`COMP3021`** · *Database Systems: Transactions & Concurrency* | 2 weeks · 8 concepts · 48 clozes · 5 glossary terms | `midterm-practice` (9 Qs · 31 marks · 45 min · all 8 types) | Reference CS systems course covering ACID guarantees, Steal/No-Force, WAL recovery timelines, conflict serializability, Strict 2PL, and MVCC snapshot isolation. |

```bash
# Preview both courses live in the multi-course Studio (http://localhost:5173)
pnpm run dev

# Export the AI301 showcase course as a single self-contained offline HTML file
pnpm exec tsx packages/compiler/index.ts portable --target ml-transformer-demo
pnpm exec vite build --config vite.portable.config.ts

# Or slice a single AI301 module or standalone mock exam (with linked knowledge cards inlined)
pnpm exec tsx packages/compiler/index.ts portable --target module:mod-01-attention
pnpm exec vite build --config vite.portable.config.ts

pnpm exec tsx packages/compiler/index.ts portable --target exam:llm-systems-mock
pnpm exec vite build --config vite.portable.config.ts
```

---

## Quick Start

### Prerequisites
- **Node.js** `>= 22` (verified on Node 22+)
- **pnpm** `10+`
- **Python** `3.10+` (for running the bundled AI Agent Skill CLIs and unit tests)

### Install, Validate, Develop & Build

```bash
# 1. Clone the repository
git clone https://github.com/Leon40818/ScholarKit-Agent-Notes-Exams.git
cd ScholarKit-Agent-Notes-Exams

# 2. Install dependencies
pnpm install --frozen-lockfile

# 3. Validate all courses, Markdown directives, local assets, concept links & exam rubrics
pnpm run check

# 4. Launch the interactive Studio dev server (http://localhost:5173)
pnpm run dev

# 5. Typecheck and produce both Studio (dist/studio/) and Portable (dist/portable/portable.html)
pnpm run typecheck
pnpm run build
```

---

## Installing & Running the Bundled AI Agent Skills

### Option A: Zero-Config Execution Inside This Repository

After running `pnpm install`, both Python skill CLIs automatically discover the ScholarKit engine root with zero flags:

```bash
# Validate both built-in courses and exams via the skill CLIs
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/ml-transformer-demo
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/ml-transformer-demo --exam-id llm-systems-mock

python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/database-systems
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/database-systems --exam-id midterm-practice

# Initialize and build your own external course workspace
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py init \
  --course-dir ./my-course/outputs \
  --id algorithms \
  --title-en "Algorithms & Complexity" \
  --title-zh "算法设计与分析" \
  --code CS2040

python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py build --course-dir ./my-course/outputs
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py build --course-dir ./my-course/outputs --exam-id midterm-01
```

*(On Windows PowerShell, substitute `python` if `python3` is not mapped on your `PATH`.)*

### Option B: Install into Your AI Agent's Skill Directory

Copy or symlink **both folders** under `skills/` as **sibling directories** into your agent's skill discovery path (for example `~/.codex/skills/`, `~/.claude/skills/`, or `<workspace>/.agents/skills/`), then set `SCHOLARKIT_ROOT` to your local `ScholarKit-Agent-Notes-Exams` clone:

```bash
# macOS / Linux
export SCHOLARKIT_ROOT="/path/to/ScholarKit-Agent-Notes-Exams"

# Windows PowerShell
$env:SCHOLARKIT_ROOT = "C:\path\to\ScholarKit-Agent-Notes-Exams"
```

Engine resolution priority: `--engine-root` &rarr; `SCHOLARKIT_ROOT` &rarr; auto-detected monorepo root &rarr; current working directory.

---

## Architecture & Repository Layout

```text
ScholarKit-Agent-Notes-Exams/
├── .github/workflows/ci.yml      # GitHub Actions CI (`verify`: Node/pnpm + Python unittest + CLI smoke)
├── courses/
│   ├── ml-transformer-demo/      # AI301 bilingual Transformer & LLM Inference showcase + 8-type mock exam
│   └── database-systems/         # COMP3021 bilingual Database Systems course + 8-type mock exam
├── docs/
│   ├── authoring-guide.md        # Complete Schema v1.0 Markdown & Exam YAML authoring reference
│   └── assets/showcase/          # Verified real-browser screenshots (11 PNGs) & recordings (5 GIFs)
├── packages/
│   ├── schema/                   # Zod schemas & compiled TypeScript runtime contracts
│   └── compiler/                 # unified AST compiler, KaTeX/Shiki/Mermaid pre-renderer & workspace CLI
├── src/
│   ├── components/
│   │   ├── ai/                   # Multi-thread AI Tutor sidebar, Context Window Monitor, AiMemoryDrawer, AiPromptManagerDialog, SelectionAskBar & AiSettingsDialog
│   │   ├── charts/               # 7 zero-dependency responsive SVG analytics charts (SvgCharts.tsx)
│   │   ├── exam/                 # Paper-style single-column exam workbench, grading & diagnostics
│   │   ├── retention/            # Mastery Dashboard, AnalyticsDashboard (v3.0), CollectionsView, ts-fsrs flashcards & dual-tab Error/Weakness Notebook
│   │   ├── shell/                # AppShell (responsive + [/] sidebars), AppearanceDialog (13 themes & 3-domain typography), 3-Tab ExportCenterDialog, ShortcutHelpDialog, Cmd+K & ContextDrawer
│   │   ├── study/                # KnowledgeCard, FlagPickerPopover (5-color), ConceptFilterBar, Split Zoom & DAG
│   │   └── ui/                   # Radix / shadcn accessible UI primitives & linear FilterCheckbox
│   ├── engine/                   # Dexie v5 + localStorage, Local File Mount, FSRS, MiniSearch, 4-protocol AI client/failover/compaction/RAG/memory & filter export
│   ├── hooks/                    # Shared UI hooks (useAnchoredPopover)
│   ├── lib/                      # Mastery ramp, 5-color flags, filters, topology, context-metrics, weakness-engine, learning-analytics, shortcuts, appearance (13 presets + seeds) & i18n (`zh-CN`/`en`)
│   ├── entries/                  # Dual Studio & Portable entry points
│   └── styles/                   # Tailwind v4 13-theme & 5-color flag tokens, 3-domain font variables & print stylesheet
├── tests/                        # Node/tsx unit test suites (`v2`–`v15`: 4-protocol AI, failover, compaction, cache telemetry, weakness loop, analytics, shortcuts, bilingual blocks, i18n/appearance & v4.0 workbench/RAG/media/graph)
├── NOTICE.md                     # MIT license declaration, Cherry Studio architectural/UX inspiration attribution & OSS credits
└── skills/
    ├── lecture-notes-making/     # Bilingual handbook AI skill, course_tools.py, prepare_lecture.py & tests
    └── course-exam-making/       # University mock-exam AI skill, exam_tools.py & tests
```

| Module / Directory | Responsibility |
| :--- | :--- |
| [`packages/schema`](packages/schema/index.ts) | Authoritative Zod schemas for `course.yaml`, module frontmatter, 8 exam question types, rubrics, and compiled runtime bundles |
| [`packages/compiler`](packages/compiler/index.ts) | Single-source Markdown/YAML compiler, cloze/term extractor, static math/code/diagram/image bundler, and cross-workspace CLI (`workspace-cli.ts`) |
| [`src/components/ai`](src/components/ai/AiTutorPanel.tsx) | Persistent multi-thread AI Tutor sidebar (`AiTutorPanel`), `AiMemoryDrawer`, `AiPromptManagerDialog` (7 built-in modes + custom presets), floating `SelectionAskBar`, `AiSettingsDialog`, and XSS-safe `AiMarkdown` |
| [`src/components/study`](src/components/study/MediaInspector.tsx) | Bilingual reading views, active-recall clozes, 5-color `FlagPickerPopover`, Lightroom `ConceptFilterBar`, Split Zoom inspector, comparison matrices, faded examples, and prerequisite DAG |
| [`src/components/exam`](src/components/exam/QuestionCard.tsx) | Full-width paper-style exam workbench, partial-credit blanks, composite sub-parts, bilingual rubric grading, and post-exam diagnostics |
| [`src/engine`](src/engine/study-context.tsx) | Persistent study state (Dexie v4 + `localStorage`), 5-color flags & multi-group collections, `ts-fsrs` scheduling, bilingual MiniSearch, dual-channel hybrid AI RAG/memory/prompts/threads (`ai-client.ts`, `ai-memory.ts`, `ai-prompts.ts`, `ai-rag.ts`, `ai-store.ts`), and Modular JSON / AI Markdown Pack export (`sync.ts`, `export-ai-pack.ts`) |
| [`docs/authoring-guide.md`](docs/authoring-guide.md) | Complete Schema v1.0 syntax & authoring specification for humans and AI agents |
| [`skills/`](skills/) | Portable `lecture-notes-making` and `course-exam-making` agent skills with cross-platform CLIs and `unittest` suites |

---

## Verification & CI

Every push and pull request targeting `main` runs the [`verify`](.github/workflows/ci.yml) GitHub Actions workflow on `ubuntu-latest`:

```bash
pnpm install --frozen-lockfile
pnpm run check
pnpm run typecheck
pnpm run build
python3 -B -X utf8 -m unittest discover -s skills/lecture-notes-making/tests -v
python3 -B -X utf8 -m unittest discover -s skills/course-exam-making/tests -v
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/database-systems
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/database-systems --exam-id midterm-practice
python3 -B -X utf8 skills/lecture-notes-making/scripts/course_tools.py check --course-dir courses/ml-transformer-demo
python3 -B -X utf8 skills/course-exam-making/scripts/exam_tools.py check --course-dir courses/ml-transformer-demo --exam-id llm-systems-mock
```

## Acknowledgments & License Compliance

ScholarKit is released under the **[MIT License](LICENSE)** (Copyright (c) 2026 Leon40818). See **[NOTICE.md](NOTICE.md)** for full attributions and open-source dependency credits.

- **Architectural & UX Design Inspiration**: We respectfully acknowledge **[Cherry Studio](https://github.com/CherryHQ/cherry-studio)** (licensed under **AGPL-3.0**) as an architectural and UX design inspiration for ScholarKit v2.2's industrial AI provider configuration patterns (Master–Detail provider workspace, protocol-aware endpoint normalization with `#` verbatim override, multi-API-key round-robin pool with per-key health checks, online `/models` discovery, opt-in parameter switches, layered pre-first-token resilience/failover, Clear Context divider, response telemetry, and neutral-first design principles).
- **Clean-Room MIT Affirmation**: **No source code, assets, or derivative files were copied or adapted from Cherry Studio.** All ScholarKit code is 100% original clean-room TypeScript/React authored independently under the MIT License.
