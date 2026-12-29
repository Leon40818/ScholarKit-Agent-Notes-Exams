# NOTICE & Third-Party Attributions

## Project License

**ScholarKit** is open-source software licensed under the **MIT License**. See [LICENSE](LICENSE) for the complete license text.

---

## Architectural & UX Design Inspiration Attribution

ScholarKit v2.2 respectfully acknowledges **[Cherry Studio](https://github.com/CherryHQ/cherry-studio)** (licensed under the **GNU Affero General Public License v3.0 / AGPL-3.0**) as an architectural and UX design inspiration for ScholarKit's industrial AI provider configuration patterns and neutral-first design refinements, including:

- **Master–Detail AI Provider Workspace**: Split provider rail and structured detail workbench for managing multiple providers, models, and presets.
- **Protocol-Aware Endpoint URL Normalization**: Automatic base-URL normalization across protocols with explicit `#` verbatim URL override and live resolved endpoint preview.
- **Multi-API-Key Round-Robin Pool & Granular Health Checks**: Per-provider multi-key rotation, key masking, and concurrency-capped per-key connectivity probing.
- **Online `/models` Discovery**: Remote model listing with automatic family grouping and capability tags (`reasoning`, `vision`, `function-call`, `free`).
- **Opt-In Parameter Switches**: Explicit per-parameter enable/disable toggles for sampling controls (`temperature`, `top_p`, `frequency_penalty`, `presence_penalty`) so unset parameters are omitted cleanly.
- **Multi-Layer Pre-First-Token Resilience & Failover**: Layered pre-token recovery covering thinking-parameter auto-repair, same-provider key failover, transient backoff retry, and cross-profile/cross-model fallback.
- **Clear-Context Divider & Response Telemetry**: Non-destructive conversation context reset markers and per-response telemetry (`TTFT`, total latency, thinking time, and `tokens/s`).
- **Neutral-First Design System Principles**: Calm neutral chrome, single-primary-CTA hierarchy, and restrained semantic accent usage.

### Clean-Room MIT Declaration

**No source code, assets, icons, styles, or derivative files were copied, ported, or adapted from Cherry Studio.** All source code, UI components, state management, network clients, tests, and documentation in ScholarKit are **100% original clean-room TypeScript/React implementations** authored independently under the **MIT License**.

---

## Core Open-Source Dependencies

ScholarKit builds on permissive open-source packages declared in `package.json` (primarily MIT, ISC, and Apache-2.0 licensed), including:

- **UI & Build Toolchain**: [React](https://react.dev/) (MIT), [Vite](https://vite.dev/) (MIT), [Tailwind CSS](https://tailwindcss.com/) (MIT), [Radix UI](https://www.radix-ui.com/) (MIT), [cmdk](https://cmdk.paco.me/) (MIT), [Lucide Icons](https://lucide.dev/) (ISC)
- **Academic & Technical Rendering**: [KaTeX](https://katex.org/) (MIT), [Shiki](https://shiki.style/) (MIT), [beautiful-mermaid](https://www.npmjs.com/package/beautiful-mermaid) (MIT)
- **Local Persistence, Search & Validation**: [Dexie.js](https://dexie.org/) (Apache-2.0), [MiniSearch](https://lucaong.github.io/minisearch/) (MIT), [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) (MIT), [Zod](https://zod.dev/) (MIT)

Full dependency versions and license metadata are maintained in `package.json` and `pnpm-lock.yaml`.
