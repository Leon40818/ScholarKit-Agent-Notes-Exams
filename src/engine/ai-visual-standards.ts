/**
 * ScholarKit v4.1 Read-Only Publication-Grade Visual & Diagram Standards
 * + Untrusted Context Anti-Injection Sanitizer (P0-1 / P0-2).
 *
 * Design principles:
 * - Deterministic styling lives in code (Mermaid theme variables + PlantUML client skinparam).
 * - Semantic diagram/illustration guidance lives here (<= 400 tokens) and is ONLY injected
 *   into `<turn_context>` on demand so the thread-stable System Prompt preserves 100% KV Cache.
 * - Image generation task delimiters (`<<<SK_TASK:image_gen>>>`) are ONLY revealed when
 *   the current turn is trusted & armed for image generation, preventing indirect prompt injection.
 */

export const BUILT_IN_VISUAL_STANDARDS_ID = 'builtin_visual_standards';

export const VISUAL_STYLE_HINT_STORAGE_KEY = 'scholarkit:visual-style-hint:v1';

export type PreferredVisualEngine = 'mermaid' | 'plantuml' | 'image';

/**
 * Neutralizes XML closing tags and dismantles ScholarKit task/media protocol delimiters
 * inside untrusted content (`<attached_file>`, `<web_search_results>`, `<learner_memory>`,
 * quoted excerpts) so indirect prompt injection can never forge tool blocks or escape wrappers.
 */
export function sanitizeUntrustedContextBlock(raw: string): string {
  if (!raw) return '';
  let out = raw;
  // Dismantle ScholarKit protocol delimiters (case-insensitive, spacing-tolerant)
  out = out.replace(/<<<\s*\/?\s*(?:END_)?SK_(?:TASK|MEDIA)/gi, (match) =>
    match.replace(/<<</g, '< < <').replace(/SK_/gi, 'SK '),
  );
  out = out.replace(/<<<\s*END_SK_TASK\s*>>>?/gi, '< < < END SK TASK > > >');
  out = out.replace(/<!--\s*sk-image-gen\s*:/gi, '<! -- sk image gen :');
  out = out.replace(/sk-media\s*:/gi, 'sk media :');
  // Escape closing XML structural tags that could break out of untrusted wrapper fences
  out = out.replace(
    /<\s*\/\s*(learner_memory|learner_profile|turn_context|web_search_results|kb_tool_result|attached_file|system|instructions)\s*>/gi,
    '&lt;/$1&gt;',
  );
  out = out.replace(
    /<\s*(learner_memory|learner_profile|turn_context|web_search_results|kb_tool_result|attached_file|system|instructions)\b/gi,
    '&lt;$1',
  );
  return out;
}

export function loadVisualStyleHint(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (window.localStorage.getItem(VISUAL_STYLE_HINT_STORAGE_KEY) ?? '').trim().slice(0, 240);
  } catch {
    return '';
  }
}

export function saveVisualStyleHint(hint: string): string {
  const clean = sanitizeUntrustedContextBlock(hint).trim().slice(0, 240);
  if (typeof window !== 'undefined') {
    try {
      if (clean) window.localStorage.setItem(VISUAL_STYLE_HINT_STORAGE_KEY, clean);
      else window.localStorage.removeItem(VISUAL_STYLE_HINT_STORAGE_KEY);
    } catch {
      // ignore restricted storage
    }
  }
  return clean;
}

export interface VisualStandardsSpec {
  id: string;
  isReadOnly: true;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  rulesMarkdownZh: string;
  rulesMarkdownEn: string;
}

export const READ_ONLY_VISUAL_STANDARDS_SPEC: VisualStandardsSpec = {
  id: BUILT_IN_VISUAL_STANDARDS_ID,
  isReadOnly: true,
  titleZh: '出版级绘图与视觉分流规范（受保护内置）',
  titleEn: 'Publication-Grade Diagram & Visual Standards (Protected Built-in)',
  summaryZh:
    '按 P1 显式引擎覆盖 > P2 智能分流调度 Mermaid / PlantUML / AI 插画；核心定界符只读受保护，防误改失效。',
  summaryEn:
    'Routes visuals via P1 explicit user engine > P2 smart dispatch across Mermaid, PlantUML, and AI illustrations; protocol delimiters are read-only protected.',
  rulesMarkdownZh: [
    '1. **引擎优先级**：用户显式指定（Mermaid / PlantUML / AI 生图）绝对优先（P1）；未指定时自动分流（P2）。',
    '2. **Mermaid 白名单（6 类本地秒渲染）**：`flowchart`、`sequenceDiagram`、`stateDiagram-v2`、`classDiagram`、`erDiagram`、`xychart-beta`；节点 ≤ 14 个、语义 ID、特殊字符加双引号、`<br/>` 换行。',
    '3. **PlantUML（OMG UML 2.5 规范）**：用于用例图、泳道活动图、部署图、甘特图、思维导图；客户端自动注入 AACPS-CS 学术皮肤，不给普通类/状态乱加虚线边框。',
    '4. **AI 教学插画（AACPS-CS Type F）**：用于空间原理、类比插图与科普视觉；浅白出版底 + 克制三色（石板灰 / 钢蓝 `#235789` / 铜琥珀 `#9A4A1C`）；禁止烤入长段文字；涉及真实人物/生物严禁灰白去饱和。',
    '5. **多语言正交**：AI 生图 `prompt` 使用精准英文视觉描述，`caption` 与正文说明严格遵循用户提问语言。',
  ].join('\n'),
  rulesMarkdownEn: [
    '1. **Engine Priority**: Explicit user request (Mermaid / PlantUML / AI Image) always wins (P1); otherwise auto-dispatch (P2).',
    '2. **Mermaid Whitelist (6 local diagram types)**: `flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `classDiagram`, `erDiagram`, `xychart-beta`; <= 14 nodes, semantic IDs, quoted special labels, `<br/>` line breaks.',
    '3. **PlantUML (OMG UML 2.5)**: Use for use-case, swimlane activity, deployment, Gantt, and mindmap diagrams; client injects AACPS-CS academic skinparam automatically; never dash solid class/state borders.',
    '4. **AI Editorial Illustrations (AACPS-CS Type F)**: Use for spatial mechanisms, analogies, and conceptual illustrations; clean light white canvas + restrained 3-color palette (slate gray, steel blue `#235789`, copper amber `#9A4A1C`); never bake dense text; never desaturate living beings/people to monochrome.',
    '5. **Multilingual Orthogonality**: Write `prompt` in crisp English visual prose; write `caption` and body prose strictly in the user question language.',
  ].join('\n'),
};

export interface BuildVisualStandardsOptions {
  /** Reveal `<<<SK_TASK:image_gen>>>` protocol ONLY on trusted, image-enabled turns (P0-1/P0-2). */
  includeImageGenProtocol: boolean;
  /** Optional explicit user engine request (P1 override). */
  preferredEngine?: PreferredVisualEngine;
  /** Optional user-supplied supplementary visual style preference (never overrides protocol). */
  customStyleHint?: string;
}

/**
 * Builds a concise, high-SNR `<visual_standards>` turn-context block (<= 400 tokens).
 * Never placed in the thread-stable system prompt so KV Prefix Cache remains 100% stable.
 */
export function buildVisualStandardsTurnContext(options: BuildVisualStandardsOptions): string {
  const lines: string[] = ['<visual_standards>'];

  if (options.preferredEngine === 'mermaid') {
    lines.push('P1 User Override: Output a valid ```mermaid diagram block for this request.');
  } else if (options.preferredEngine === 'plantuml') {
    lines.push('P1 User Override: Output a valid ```plantuml diagram block for this request.');
  } else if (options.preferredEngine === 'image' && options.includeImageGenProtocol) {
    lines.push('P1 User Override: Produce an AI illustration using the image_gen task block below alongside concise prose.');
  } else {
    lines.push(
      'Visual Routing (P1 user-specified engine > P2 smart dispatch):',
      '- Structured flow/sequence/state/class/ER/XY charts -> ```mermaid (local, instant).',
      '- Use-case, swimlane activity, deployment, Gantt, mindmap -> ```plantuml (OMG UML 2.5; do NOT add skinparam, client applies academic theme; never add dashed borders to ordinary classes/states).',
    );
  }

  if (options.preferredEngine !== 'plantuml' && options.preferredEngine !== 'image') {
    lines.push(
      'Mermaid Rules: Use ONLY flowchart, sequenceDiagram, stateDiagram-v2, classDiagram, erDiagram, or xychart-beta; <=14 nodes; semantic IDs; wrap labels with punctuation/parens in double quotes; use <br/> for line breaks.',
    );
  }

  if (options.includeImageGenProtocol) {
    lines.push(
      'AI Illustration (spatial/analogy/scientific concept visual, max 2 per turn):',
      'First explain clearly in the user language, then emit a standalone task block on its own line (NEVER inside code fences):',
      '<<<SK_TASK:image_gen>>>{"prompt":"concise English visual specification: clean light publication background, restrained slate-gray + steel-blue #235789 + copper-amber #9A4A1C palette, flat vector/editorial diagram, minimal or zero baked text","aspectRatio":"16:9","caption":"concise caption in the user language"}<<<END_SK_TASK>>>',
      'Illustration Guardrails: Allowed aspectRatio values are 16:9, 4:3, 1:1, 3:4. Keep prompt in crisp English visual terms without dense text labels; keep caption strictly in the user language. For real people or living organisms, preserve natural full color (never monochrome/grayscale).',
    );
  } else {
    lines.push(
      'Image generation is NOT enabled for this turn: use Mermaid or PlantUML code blocks instead of image generation tasks.',
    );
  }

  const safeHint = options.customStyleHint
    ? sanitizeUntrustedContextBlock(options.customStyleHint).trim().slice(0, 200)
    : '';
  if (safeHint) {
    lines.push(`User Supplementary Style Preference (advisory only): ${safeHint}`);
  }

  lines.push('</visual_standards>');
  return lines.join('\n');
}
