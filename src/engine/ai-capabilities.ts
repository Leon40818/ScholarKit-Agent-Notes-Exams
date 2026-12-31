/**
 * ScholarKit v4.1 Runtime Capability Profile & Visual Intent Gate (P0-1, P0-2).
 *
 * Security & Cost Invariants:
 * 1. `allowAutoImageGenThisTurn` is a per-turn trusted capability token derived EXCLUSIVELY
 *    from trusted user input + user toggles (`global enabled` & `!thread.disableImageGen`).
 *    Model outputs, `<attached_file>`, `<web_search_results>`, and `<learner_memory>` NEVER
 *    grant auto-execution authority.
 * 2. Negation circuit breaker ("不要画", "don't draw", "text only") and figurative idiom
 *    filtering ("画大饼", "draw a conclusion", "paint a picture") eliminate false-positive billing.
 * 3. Explicit triggers (`/draw` or explicit AI illustration phrasing) execute immediately
 *    (`graceMs = 0`); implicit natural-language visual triggers enter a 2.2s non-blocking
 *    cancellable arming window (`graceMs = 2200`).
 */

import {
  getActiveAiProfile,
  inferModelCapabilities,
  isHttpOrigin,
  type AiConfigState,
  type AiProfile,
} from './ai-config';
import type { PreferredVisualEngine } from './ai-visual-standards';

export type VisionSupportState = 'supported' | 'unsupported' | 'unknown';

export interface ModelCapabilityMatrix {
  vision: VisionSupportState;
  nativePdf: boolean;
  nativeSearch: boolean;
  fastNonReasoning: boolean;
  imageGenReuseSupported: boolean;
}

export interface RuntimeCapabilityProfile {
  buildTarget: 'studio' | 'portable';
  isHttpOrigin: boolean;
  modelCaps: ModelCapabilityMatrix;
}

// ─────────────────────────────────────────────────────────────────────────────
// v4.7 Runtime Capability Overrides & OpenAI Tool / OpenRouter Claude Guards
// ─────────────────────────────────────────────────────────────────────────────

const RUNTIME_CAPS_STORAGE_KEY = 'scholarkit:ai-runtime-caps:v1';

interface PersistedRuntimeCapabilities {
  unsupportedTools: string[];
  unsupportedPromptCacheKeyEndpoints: string[];
}

const KNOWN_NON_TOOL_REASONING_MODEL_RE =
  /(?:^|[/:-])(?:deepseek-r1(?:-distill[^/]*)?|qwq-32b-preview)(?:$|[-._:])/i;

const OPENROUTER_CLAUDE_MODEL_RE = /^(?:anthropic\/)?claude-/i;

const runtimeUnsupportedToolsSet = new Set<string>();
const runtimeUnsupportedPromptCacheKeySet = new Set<string>();
let runtimeCapsHydrated = false;

function hydrateRuntimeCapsIfNeeded(): void {
  if (runtimeCapsHydrated) return;
  runtimeCapsHydrated = true;
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(RUNTIME_CAPS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<PersistedRuntimeCapabilities> | null;
    if (!parsed || typeof parsed !== 'object') return;
    if (Array.isArray(parsed.unsupportedTools)) {
      for (const k of parsed.unsupportedTools) {
        if (typeof k === 'string' && k.trim()) runtimeUnsupportedToolsSet.add(k.trim());
      }
    }
    if (Array.isArray(parsed.unsupportedPromptCacheKeyEndpoints)) {
      for (const k of parsed.unsupportedPromptCacheKeyEndpoints) {
        if (typeof k === 'string' && k.trim()) runtimeUnsupportedPromptCacheKeySet.add(k.trim());
      }
    }
  } catch {
    // ignore storage errors
  }
}

function persistRuntimeCaps(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const payload: PersistedRuntimeCapabilities = {
      unsupportedTools: Array.from(runtimeUnsupportedToolsSet).slice(-128),
      unsupportedPromptCacheKeyEndpoints: Array.from(runtimeUnsupportedPromptCacheKeySet).slice(-64),
    };
    localStorage.setItem(RUNTIME_CAPS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export function isKnownNonToolReasoningModel(modelId: string): boolean {
  const clean = (modelId ?? '').trim();
  if (!clean) return false;
  return KNOWN_NON_TOOL_REASONING_MODEL_RE.test(clean);
}

export function isOpenRouterClaudeProfile(
  profile: Pick<AiProfile, 'provider' | 'baseUrl' | 'model'>,
): boolean {
  if (profile.provider !== 'openai-compatible') return false;
  const base = (profile.baseUrl ?? '').trim().toLowerCase();
  if (!base.includes('openrouter.ai')) return false;
  return OPENROUTER_CLAUDE_MODEL_RE.test((profile.model ?? '').trim());
}

export function isProfileThinkingActive(
  profile: Pick<AiProfile, 'model' | 'thinkingMode' | 'thinkingBudget' | 'reasoningEffort'>,
): boolean {
  if (profile.thinkingMode === 'enabled') return true;
  if (profile.thinkingMode === 'disabled') return false;
  if (typeof profile.thinkingBudget === 'number' && profile.thinkingBudget > 0) return true;
  if (typeof profile.reasoningEffort === 'string' && profile.reasoningEffort.trim().length > 0) {
    return true;
  }
  return isKnownNonToolReasoningModel(profile.model);
}

export function makeToolsCapabilityKey(
  profileId: string,
  model: string,
  isThinkingActive: boolean,
): string {
  return `${(profileId ?? '').trim()}::${(model ?? '').trim().toLowerCase()}::thinking=${isThinkingActive ? 1 : 0}`;
}

export function isRuntimeToolsUnsupported(
  profileId: string,
  model: string,
  isThinkingActive: boolean,
): boolean {
  hydrateRuntimeCapsIfNeeded();
  return runtimeUnsupportedToolsSet.has(makeToolsCapabilityKey(profileId, model, isThinkingActive));
}

export function markRuntimeToolsUnsupported(
  profileId: string,
  model: string,
  isThinkingActive: boolean,
): void {
  hydrateRuntimeCapsIfNeeded();
  runtimeUnsupportedToolsSet.add(makeToolsCapabilityKey(profileId, model, isThinkingActive));
  persistRuntimeCaps();
}

export function isRuntimePromptCacheKeyUnsupported(endpointKey: string): boolean {
  hydrateRuntimeCapsIfNeeded();
  const clean = (endpointKey ?? '').trim().toLowerCase();
  return clean !== '' && runtimeUnsupportedPromptCacheKeySet.has(clean);
}

export function markRuntimePromptCacheKeyUnsupported(endpointKey: string): void {
  hydrateRuntimeCapsIfNeeded();
  const clean = (endpointKey ?? '').trim().toLowerCase();
  if (!clean) return;
  runtimeUnsupportedPromptCacheKeySet.add(clean);
  persistRuntimeCaps();
}

export function resetRuntimeCapabilityOverrides(): void {
  runtimeUnsupportedToolsSet.clear();
  runtimeUnsupportedPromptCacheKeySet.clear();
  runtimeCapsHydrated = true;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(RUNTIME_CAPS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export function supportsOpenAiFunctionTools(
  profile: Pick<
    AiProfile,
    'id' | 'provider' | 'model' | 'thinkingMode' | 'thinkingBudget' | 'reasoningEffort'
  >,
): boolean {
  if (profile.provider !== 'openai-compatible') return false;
  if (isKnownNonToolReasoningModel(profile.model)) return false;
  const thinkingActive = isProfileThinkingActive(profile);
  if (isRuntimeToolsUnsupported(profile.id, profile.model, thinkingActive)) return false;
  return true;
}

const KNOWN_TEXT_ONLY_MODEL_RE =
  /^(?:.*\/)?(?:deepseek-(?:chat|reasoner|r1|v2|v3)|qwen(?:2(?:\.5)?|3)?-(?:turbo|plus|max|coder|qwq|\d+b-instruct)|qwq|o1-mini|gpt-3\.5|text-embedding|bge-|mistral-(?:small|medium|large)|codestral|llama-3(?:\.1)?-\d+b|gemma-2|phi-3)(?:[-._:]|$)/i;

const KNOWN_VISION_MODEL_EXTENDED_RE =
  /gpt-4o|gpt-4\.1|gpt-5|(^|[/:-])o[34]($|[-._:])|claude-3|claude-4|claude-(?:sonnet|opus|haiku)-4|gemini|vision|(^|[/._-])vl($|[/._-])|glm-4v|pixtral|llava|internvl|minicpm-v|grok-2-vision|grok-4|llama-3\.2-\d+b-vision|llama-4/i;

const TEXT_ONLY_IMAGE_REUSE_HOSTS_RE =
  /(?:api\.deepseek\.com|api\.anthropic\.com|api\.groq\.com|api\.mistral\.ai|api\.perplexity\.ai)/i;

export function inferVisionSupport(profile: Pick<AiProfile, 'model' | 'models' | 'provider'>): VisionSupportState {
  const modelId = (profile.model ?? '').trim();
  if (!modelId) return 'unknown';

  // Explicit capability tag from profile model list wins
  const matchedEntry = profile.models?.find((m) => m.id === modelId);
  if (matchedEntry?.capabilities?.includes('vision')) {
    return 'supported';
  }

  const baseCaps = inferModelCapabilities(modelId);
  if (baseCaps.includes('vision') || KNOWN_VISION_MODEL_EXTENDED_RE.test(modelId)) {
    return 'supported';
  }
  if (KNOWN_TEXT_ONLY_MODEL_RE.test(modelId)) {
    return 'unsupported';
  }
  return 'unknown';
}

export function supportsNativePdfPassThrough(
  profile: Pick<AiProfile, 'provider' | 'baseUrl'>,
): boolean {
  if (profile.provider === 'gemini') return true;
  if (profile.provider === 'anthropic') return true;
  if (profile.provider === 'openai-responses') return true;
  return false;
}

export function supportsProviderNativeSearch(
  profile: Pick<AiProfile, 'provider' | 'baseUrl'>,
): boolean {
  const base = (profile.baseUrl ?? '').trim().toLowerCase();
  if (profile.provider === 'gemini') {
    return !base || /generativelanguage\.googleapis\.com/i.test(base);
  }
  if (profile.provider === 'openai-responses') {
    return !base || /api\.openai\.com/i.test(base);
  }
  if (profile.provider === 'anthropic') {
    return !base || /api\.anthropic\.com/i.test(base);
  }
  return false;
}

export function supportsImageGenReuseFromChat(
  profile: Pick<AiProfile, 'provider' | 'baseUrl'>,
): boolean {
  if (profile.provider === 'anthropic') return false;
  if (TEXT_ONLY_IMAGE_REUSE_HOSTS_RE.test(profile.baseUrl ?? '')) return false;
  return true;
}

export function resolveModelCapabilityMatrix(profile: AiProfile): ModelCapabilityMatrix {
  const caps = inferModelCapabilities(profile.model);
  return {
    vision: inferVisionSupport(profile),
    nativePdf: supportsNativePdfPassThrough(profile),
    nativeSearch: supportsProviderNativeSearch(profile),
    fastNonReasoning: !caps.includes('reasoning'),
    imageGenReuseSupported: supportsImageGenReuseFromChat(profile),
  };
}

export function resolveRuntimeCapabilityProfile(
  config: AiConfigState,
  buildTarget?: 'studio' | 'portable',
): RuntimeCapabilityProfile {
  const active = getActiveAiProfile(config);
  const detectedTarget: 'studio' | 'portable' =
    buildTarget ??
    (typeof window !== 'undefined' && window.location.protocol === 'file:'
      ? 'portable'
      : 'studio');
  return {
    buildTarget: detectedTarget,
    isHttpOrigin: isHttpOrigin(),
    modelCaps: resolveModelCapabilityMatrix(active),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Visual Intent Detector (P0-1 & P0-2)
// ─────────────────────────────────────────────────────────────────────────────

export type VisualIntentLevel =
  | 'explicit_image'
  | 'explicit_diagram'
  | 'implicit_visual'
  | 'none';

export interface VisualIntentDetectionInput {
  /** Trusted user query ONLY (never model output, attachments, or web snippets). */
  userQuery: string;
  /** User typed `/draw` macro in this turn. */
  slashDraw?: boolean;
  /** User clicked a custom SelectionAskBar button / macro with `enableDraw: true`. */
  enableDrawSeed?: boolean;
  /** Global `aiConfig.imageGen.enabled` AND API credentials ready. */
  imageGenReady: boolean;
  /** Per-thread `thread.disableImageGen === true` mute toggle. */
  threadDisableImageGen?: boolean;
  /** Recent assistant messages (used ONLY to interpret short follow-up edits like "改下配色重画"). */
  recentAssistantContents?: readonly string[];
}

export interface VisualIntentDecision {
  intent: VisualIntentLevel;
  preferredEngine?: PreferredVisualEngine;
  /** Trusted capability token authorizing automatic image generation in this turn. */
  allowAutoImageGenThisTurn: boolean;
  /** 0ms for explicit triggers, 2200ms non-blocking arming grace window for implicit visual intent. */
  autoImageGraceMs: 0 | 2200;
  /** Whether `<visual_standards>` should be injected into `<turn_context>` for this turn. */
  shouldInjectVisualStandards: boolean;
  /** Whether `<<<SK_TASK:image_gen>>>` protocol syntax may be exposed in `<turn_context>`. */
  exposeImageGenProtocol: boolean;
  negated: boolean;
  reason: string;
}

// 1a. Full visual negation circuit breaker (blocks ALL diagrams and AI images)
const NEGATION_ALL_VISUALS_RE =
  /(?:不要|别|不用|无需|不需要|勿|禁止|拒绝|停止)(?:再)?(?:帮我)?(?:画|绘|配图|出图|做图|生成图|画图|用图|作图|插入图)|纯文字(?:回答|解释|说明|即可)?|(?:don'?t|do\s+not|never|avoid|stop|no)\s+(?:draw|generate|create|make|render|produce|include|show)?\s*(?:an?\s+|any\s+)?(?:diagrams?|charts?|figures?|visuals?|drawings?|mermaid|plantuml)|text[\s-]+only|without\s+(?:any\s+)?(?:images?|diagrams?|visuals?|illustrations?|charts?)/i;

// 1b. Image-generation-only negation (blocks paid AI image gen, while still allowing Mermaid / PlantUML)
const NEGATION_IMAGE_GEN_ONLY_RE =
  /(?:不要|别|不用|无需|不需要|勿|禁止|拒绝|停止)(?:再)?(?:帮我)?(?:用|调用)?\s*(?:ai\s*(?:生图|画图|绘图|配图|插画|插图|图像)|生图|ai\s*图)|(?:don'?t|do\s+not|never|avoid|stop|no)\s+(?:use\s+|call\s+|generate\s+|create\s+|make\s+|render\s+)?(?:an?\s+|any\s+)?(?:ai\s+)?(?:images?|pictures?|illustrations?|artwork|photos?|raster\s+images?)/i;

// 2. Figurative idioms that contain "画 / draw / paint / picture" without requesting a visual
const FIGURATIVE_IDIOM_PATTERNS: readonly RegExp[] = [
  /画大饼|画饼充饥|画饼|画蛇添足|画龙点睛|画地为牢|依葫芦画瓢|照葫芦画瓢|画虎不成|画押|指手画脚|如诗如画|江山如画|刻画人物|勾画未来/g,
  /\bdraw\s+(?:a\s+|the\s+|some\s+|any\s+|valid\s+|logical\s+|key\s+|wrong\s+|clear\s+)?(?:conclusions?|inferences?|lines?|parallels?|distinctions?|comparisons?|attention|inspiration|lessons?|strength|blank|blanks|blood|breath|fire|lots|straws|up\s+a\s+plan|on\s+experience|from\s+experience)\b/gi,
  /\bpaint\s+(?:a\s+(?:(?:vivid|clear|bleak|rosy|broad|complete|full|grim|mental|rough|brief)\s+)?picture\s+of\s+(?:the\s+|our\s+|their\s+|how\b|what\b|why\b)|a\s+(?:vivid|clear|bleak|rosy|broad|complete|full|grim|mental)\s+picture\b|with\s+a\s+broad\s+brush|yourself\s+into\s+a\s+corner)\b/gi,
  /\b(?:big\s+picture|out\s+of\s+the\s+picture|get\s+the\s+picture|picture\s+this|in\s+the\s+picture)\b/gi,
];

// 3. Explicit engine selectors (P1)
const EXPLICIT_PLANTUML_RE =
  /\bplantuml\b|用\s*plantuml|泳道图|用例图|部署图|甘特图|\b(?:use\s*case|swimlane|deployment|gantt|mindmap)\s+diagram\b/i;

const EXPLICIT_MERMAID_RE =
  /\bmermaid\b|用\s*mermaid|流程图|时序图|序列图|状态图|状态机图|类图|\ber\s*图\b|实体关系图|思维结构图|\b(?:flowchart|sequence\s+diagram|state\s+diagram|class\s+diagram|er\s+diagram|entity[\s-]+relationship\s+diagram|xychart)\b/i;

// Strictly matches EXPLICIT requests for AI raster illustration (so ordinary natural language like
// "画一张示意图" or "draw a picture" stays in `implicit_visual` with the 2.2s ARMING grace window).
const EXPLICIT_IMAGE_GEN_RE =
  /(?:(?:用|让|请)?\s*ai\s*(?:生图|画图|绘图|配图|插画|插图|出图))|(?:(?:调用|使用)(?:生图|绘图|图像|插画)(?:模型|api|工具))|(?:(?:生成|画|绘|创作)(?:一张|一幅|一个)?\s*(?:ai\s*(?:插画|插图|配图|海报|图片)|科普插画|概念海报|艺术插画))|(?:(?:generate|create|render|draw|paint)\s+(?:an?\s+)?(?:ai\s+(?:image|illustration|artwork|poster|picture)|editorial\s+illustration|visual\s+poster))/i;

// 4. Creation action verbs (required so pure conceptual questions like "什么是 ER diagram / wait-for graph 怎么判断死锁" never false-trigger)
const VISUAL_CREATION_VERB_ZH_RE =
  /(?:画|绘|绘制|配|生成|做|制作|可视化|画个|画一张|画一幅|画出来|画一下|来张|来一幅|出张|出一张|重画|重新画|改画)/;
const VISUAL_NOUN_ZH_RE =
  /(?:图|图表|图解|图示|示意图|原理图|结构图|架构图|流程图|时序图|状态图|类图|关系图|对比图|插画|插图|海报|草图|模型图|拓扑图|时间线|可视化)/;

const VISUAL_CREATION_VERB_EN_RE =
  /\b(?:draw|sketch|illustrate|visualize|diagram|plot|chart|render|generate|create|make|redraw|re-draw)\b/i;
const VISUAL_NOUN_EN_RE =
  /\b(?:diagram|chart|graph|figure|illustration|visual|image|picture|flowchart|architecture|topology|timeline|sketch|infographic|schematic|analogy|poster|map)\b/i;

// Pure comprehension/analysis question cues (without creation verb)
const PURE_COMPREHENSION_CUE_RE =
  /^(?:什么是|请问什么是|解释一下|解释|讲讲|讲解|分析一下|怎么看|如何理解|如何判断|区别是什么|为什么|what\s+is|explain|how\s+(?:does|do|to\s+read|to\s+interpret)|why\s+(?:is|does)|describe|analyze)\b/i;

// Follow-up visual edit cues when previous assistant turn contained a visual/image
const FOLLOWUP_VISUAL_EDIT_RE =
  /(?:重画|重新画|重新生成(?:这?张)?图|换(?:个|一种)?(?:配色|风格|比例|版式|布局)|改成(?:竖版|横版|方图|浅色|深色|中文|英文)|把(?:图|标签|标题|配色)(?:改|换|调)|regenerate\s+(?:the\s+)?(?:image|diagram|illustration)|redraw|change\s+the\s+(?:colors?|palette|aspect\s+ratio|layout|style)\s+of\s+the\s+(?:image|diagram))/i;

function stripFigurativeIdioms(text: string): string {
  let out = text;
  for (const re of FIGURATIVE_IDIOM_PATTERNS) {
    out = out.replace(re, ' ');
  }
  return out.replace(/\s+/g, ' ').trim();
}

function recentTurnHadImageDirective(recentAssistantContents?: readonly string[]): boolean {
  if (!recentAssistantContents || recentAssistantContents.length === 0) return false;
  const last = recentAssistantContents[recentAssistantContents.length - 1] ?? '';
  return /<!--\s*sk-image-gen:|<<<\s*SK_TASK\s*:\s*image_gen/i.test(last);
}

function recentTurnHadDiagram(recentAssistantContents?: readonly string[]): boolean {
  if (!recentAssistantContents || recentAssistantContents.length === 0) return false;
  const last = recentAssistantContents[recentAssistantContents.length - 1] ?? '';
  return /```(?:mermaid|plantuml)\b|<!--\s*sk-image-gen:|<<<\s*SK_TASK\s*:\s*image_gen/i.test(last);
}

export function detectVisualIntent(input: VisualIntentDetectionInput): VisualIntentDecision {
  const rawQuery = (input.userQuery ?? '').trim();
  const imageGenNegated = Boolean(rawQuery && NEGATION_IMAGE_GEN_ONLY_RE.test(rawQuery));
  const allVisualsNegated = Boolean(rawQuery && NEGATION_ALL_VISUALS_RE.test(rawQuery));
  const canAutoImage = Boolean(
    input.imageGenReady && !input.threadDisableImageGen && !imageGenNegated,
  );

  // Step 1: Full visual negation circuit breaker ALWAYS wins (blocks both diagrams and AI images)
  if (allVisualsNegated) {
    return {
      intent: 'none',
      allowAutoImageGenThisTurn: false,
      autoImageGraceMs: 2200,
      shouldInjectVisualStandards: false,
      exposeImageGenProtocol: false,
      negated: true,
      reason: 'negation_circuit_breaker',
    };
  }

  // Strip negated image-gen clauses before engine matching so "不要 AI 生图，请用 Mermaid 画流程图"
  // does not falsely match EXPLICIT_IMAGE_GEN_RE on the negated phrase.
  const cleaned = stripFigurativeIdioms(
    imageGenNegated ? rawQuery.replace(NEGATION_IMAGE_GEN_ONLY_RE, ' ') : rawQuery,
  );
  const explicitPlantUml = EXPLICIT_PLANTUML_RE.test(cleaned);
  const explicitMermaid = EXPLICIT_MERMAID_RE.test(cleaned);
  const explicitImage = !imageGenNegated && EXPLICIT_IMAGE_GEN_RE.test(cleaned);

  // Step 2: Explicit slash macro `/draw` or trusted custom seed with `enableDraw: true`
  if (input.slashDraw || input.enableDrawSeed) {
    const preferredEngine: PreferredVisualEngine | undefined = explicitPlantUml
      ? 'plantuml'
      : explicitMermaid
        ? 'mermaid'
        : explicitImage
          ? 'image'
          : undefined;
    // If user explicitly asked for Mermaid or PlantUML alongside `/draw`, honor P1 and never arm image billing
    const exposeImage =
      canAutoImage && preferredEngine !== 'mermaid' && preferredEngine !== 'plantuml';
    return {
      intent:
        preferredEngine === 'mermaid' || preferredEngine === 'plantuml'
          ? 'explicit_diagram'
          : 'explicit_image',
      preferredEngine,
      allowAutoImageGenThisTurn: exposeImage,
      autoImageGraceMs: 0,
      shouldInjectVisualStandards: true,
      exposeImageGenProtocol: exposeImage,
      negated: imageGenNegated && !explicitPlantUml && !explicitMermaid,
      reason: input.slashDraw ? 'explicit_slash_draw' : 'explicit_seed_draw',
    };
  }

  // Step 3: Creation intent & comprehension guard
  const hasZhCreation =
    VISUAL_CREATION_VERB_ZH_RE.test(cleaned) && VISUAL_NOUN_ZH_RE.test(cleaned);
  const hasEnCreation =
    VISUAL_CREATION_VERB_EN_RE.test(cleaned) && VISUAL_NOUN_EN_RE.test(cleaned);
  const isPureComprehension =
    PURE_COMPREHENSION_CUE_RE.test(cleaned) &&
    !hasZhCreation &&
    !hasEnCreation &&
    !explicitImage;

  if (isPureComprehension) {
    return {
      intent: 'none',
      allowAutoImageGenThisTurn: false,
      autoImageGraceMs: 2200,
      shouldInjectVisualStandards: false,
      exposeImageGenProtocol: false,
      negated: imageGenNegated,
      reason: 'pure_comprehension_excluded',
    };
  }

  // P1 Engine Priority: Explicit PlantUML / Mermaid ALWAYS beat AI Image when user names a diagram engine
  if (explicitPlantUml && (hasZhCreation || hasEnCreation || /\bplantuml\b/i.test(cleaned))) {
    return {
      intent: 'explicit_diagram',
      preferredEngine: 'plantuml',
      allowAutoImageGenThisTurn: false,
      autoImageGraceMs: 2200,
      shouldInjectVisualStandards: true,
      exposeImageGenProtocol: false,
      negated: false,
      reason: 'explicit_plantuml_request',
    };
  }

  if (explicitMermaid && (hasZhCreation || hasEnCreation || /\bmermaid\b/i.test(cleaned))) {
    return {
      intent: 'explicit_diagram',
      preferredEngine: 'mermaid',
      allowAutoImageGenThisTurn: false,
      autoImageGraceMs: 2200,
      shouldInjectVisualStandards: true,
      exposeImageGenProtocol: false,
      negated: false,
      reason: 'explicit_mermaid_request',
    };
  }

  // If user negated AI image gen without requesting Mermaid/PlantUML, abort cleanly
  if (imageGenNegated && !hasZhCreation && !hasEnCreation) {
    return {
      intent: 'none',
      allowAutoImageGenThisTurn: false,
      autoImageGraceMs: 2200,
      shouldInjectVisualStandards: false,
      exposeImageGenProtocol: false,
      negated: true,
      reason: 'image_gen_negated',
    };
  }

  if (explicitImage) {
    return {
      intent: 'explicit_image',
      preferredEngine: 'image',
      allowAutoImageGenThisTurn: canAutoImage,
      autoImageGraceMs: 0,
      shouldInjectVisualStandards: true,
      exposeImageGenProtocol: canAutoImage,
      negated: false,
      reason: 'explicit_image_request',
    };
  }

  // Step 4: Follow-up visual edit referencing previous turn's diagram or illustration
  if (FOLLOWUP_VISUAL_EDIT_RE.test(cleaned) && recentTurnHadDiagram(input.recentAssistantContents)) {
    const prevWasImage = recentTurnHadImageDirective(input.recentAssistantContents);
    return {
      intent: prevWasImage && !imageGenNegated ? 'implicit_visual' : 'explicit_diagram',
      preferredEngine: prevWasImage && !imageGenNegated ? 'image' : undefined,
      allowAutoImageGenThisTurn: prevWasImage && canAutoImage,
      autoImageGraceMs: 2200,
      shouldInjectVisualStandards: true,
      exposeImageGenProtocol: prevWasImage && canAutoImage,
      negated: false,
      reason: prevWasImage ? 'followup_image_edit' : 'followup_diagram_edit',
    };
  }

  // Step 5: Implicit natural-language visual creation (verb + visual noun co-occurrence)
  // Always armed with 2.2s non-blocking cancellation grace window (Stage 0.5 ARMING)
  if (hasZhCreation || hasEnCreation) {
    return {
      intent: 'implicit_visual',
      allowAutoImageGenThisTurn: canAutoImage,
      autoImageGraceMs: 2200,
      shouldInjectVisualStandards: true,
      exposeImageGenProtocol: canAutoImage,
      negated: false,
      reason: 'implicit_visual_cooccurrence',
    };
  }

  return {
    intent: 'none',
    allowAutoImageGenThisTurn: false,
    autoImageGraceMs: 2200,
    shouldInjectVisualStandards: false,
    exposeImageGenProtocol: false,
    negated: imageGenNegated,
    reason: 'no_visual_intent',
  };
}
