import {
  DEFAULT_CORS_PROXY_URL,
  collectSecretsForRedaction,
  getActiveAiProfile,
  getEnabledApiKeys,
  isHttpOrigin,
  validateAiBaseUrl,
  validateCorsProxyUrl,
  type AiConfigState,
  type AiImageAspectRatio,
  type AiImageProtocol,
} from './ai-config';
import { supportsImageGenReuseFromChat } from './ai-capabilities';
import { redactSecrets } from './ai-client';
import { computeImagePromptKey, putCachedImageBlob } from './media-cache';

export interface ImageGenDirective {
  prompt: string;
  aspectRatio: AiImageAspectRatio;
  caption?: string;
}

export interface GeneratedImageResult {
  blobId?: string;
  /** Safe object URL (when cached as Blob) or temporary remote URL (when CORS blocked fetch). */
  displayUrl: string;
  isTemporaryUrl: boolean;
  revisedPrompt?: string;
  mimeType: string;
}

export interface ResolvedImageGenConfig {
  enabled: boolean;
  protocol: AiImageProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  defaultAspectRatio: AiImageAspectRatio;
}

const VALID_ASPECT_RATIOS = new Set<AiImageAspectRatio>(['1:1', '16:9', '4:3', '3:4']);

export function normalizeAspectRatio(raw: unknown, fallback: AiImageAspectRatio = '16:9'): AiImageAspectRatio {
  if (typeof raw === 'string' && VALID_ASPECT_RATIOS.has(raw as AiImageAspectRatio)) {
    return raw as AiImageAspectRatio;
  }
  return fallback;
}

const IMAGE_GEN_DIRECTIVE_RE = /<!--\s*sk-image-gen:\s*(\{[\s\S]*?\})\s*-->/gi;

/**
 * Parses controlled `<!--sk-image-gen:{"prompt":...,"aspectRatio":...,"caption":...}-->`
 * directives emitted by the text LLM during two-stage orchestration.
 */
export function parseImageGenDirectives(markdown: string): ImageGenDirective[] {
  if (!markdown || !markdown.includes('sk-image-gen:')) return [];
  const results: ImageGenDirective[] = [];
  IMAGE_GEN_DIRECTIVE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = IMAGE_GEN_DIRECTIVE_RE.exec(markdown)) !== null) {
    try {
      const parsed = JSON.parse(match[1]) as Record<string, unknown>;
      const prompt = typeof parsed.prompt === 'string' ? parsed.prompt.trim().slice(0, 1200) : '';
      if (!prompt) continue;
      const aspectRatio = normalizeAspectRatio(parsed.aspectRatio, '16:9');
      const caption =
        typeof parsed.caption === 'string' && parsed.caption.trim()
          ? parsed.caption.trim().slice(0, 180)
          : undefined;
      results.push({ prompt, aspectRatio, caption });
    } catch {
      // Ignore malformed JSON directives safely
    }
    if (results.length >= 4) break;
  }
  return results;
}

export function parseSingleImageGenDirective(line: string): ImageGenDirective | null {
  const list = parseImageGenDirectives(line);
  return list[0] ?? null;
}

export function mapAspectRatioToDimensions(
  protocol: AiImageProtocol,
  aspectRatio: AiImageAspectRatio,
): string {
  if (protocol === 'siliconflow-images') {
    switch (aspectRatio) {
      case '16:9':
        return '1024x576';
      case '4:3':
        return '1024x768';
      case '3:4':
        return '768x1024';
      default:
        return '1024x1024';
    }
  }
  // OpenAI Images (`gpt-image-1` / `dall-e-3`)
  switch (aspectRatio) {
    case '16:9':
    case '4:3':
      return '1536x1024';
    case '3:4':
      return '1024x1536';
    default:
      return '1024x1024';
  }
}

export function suggestImageConfigForProfile(profile: {
  provider: string;
  baseUrl: string;
}): { protocol: AiImageProtocol; baseUrl: string; model: string } {
  const base = profile.baseUrl.trim().replace(/\/+$/, '');
  if (profile.provider === 'gemini') {
    return {
      protocol: 'gemini-image',
      baseUrl: base || 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-2.5-flash-image',
    };
  }
  if (/siliconflow/i.test(base)) {
    return {
      protocol: 'siliconflow-images',
      baseUrl: base,
      model: 'black-forest-labs/FLUX.1-schnell',
    };
  }
  return {
    protocol: 'openai-images',
    baseUrl: base || 'https://api.openai.com/v1',
    model: 'gpt-image-1',
  };
}

export function resolveEffectiveImageGenConfig(
  aiConfig: AiConfigState,
): ResolvedImageGenConfig | null {
  const img = aiConfig.imageGen;
  if (!img || !img.enabled) return null;

  if (img.mode === 'reuse_chat') {
    const activeProfile = getActiveAiProfile(aiConfig);
    if (!supportsImageGenReuseFromChat(activeProfile)) return null;
    const suggested = suggestImageConfigForProfile(activeProfile);
    const apiKey = getEnabledApiKeys(activeProfile)[0]?.key ?? '';
    if (!suggested.baseUrl || !apiKey) return null;
    return {
      enabled: true,
      protocol: img.protocol || suggested.protocol,
      baseUrl: suggested.baseUrl,
      apiKey,
      model: img.model.trim() || suggested.model,
      defaultAspectRatio: normalizeAspectRatio(img.defaultAspectRatio, '16:9'),
    };
  }

  const baseUrl = img.baseUrl.trim();
  const apiKey = img.apiKey.trim();
  const model = img.model.trim();
  const isLoopback = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])/i.test(baseUrl);
  if (!baseUrl || !model || (!apiKey && !isLoopback)) return null;
  return {
    enabled: true,
    protocol: img.protocol,
    baseUrl,
    apiKey,
    model,
    defaultAspectRatio: normalizeAspectRatio(img.defaultAspectRatio, '16:9'),
  };
}

export function buildImageGenRequest(
  cfg: ResolvedImageGenConfig,
  directive: ImageGenDirective,
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const checked = validateAiBaseUrl(cfg.baseUrl);
  if (!checked.ok) throw new Error(checked.error);
  const base = checked.url;
  const aspectRatio = directive.aspectRatio || cfg.defaultAspectRatio;

  if (cfg.protocol === 'gemini-image') {
    const withVer = /\/v\d+(?:alpha|beta)?(?:\/|$)/i.test(new URL(base).pathname)
      ? base
      : `${base}/v1beta`;
    const cleanModel = cfg.model.replace(/^models\//, '');
    const url = checked.rawOverride
      ? base
      : `${withVer}/models/${encodeURIComponent(cleanModel)}:generateContent`;
    return {
      url,
      headers: {
        'Content-Type': 'application/json',
        ...(cfg.apiKey ? { 'x-goog-api-key': cfg.apiKey } : {}),
      },
      body: {
        contents: [{ parts: [{ text: directive.prompt }] }],
        generationConfig: {
          responseModalities: ['TEXT', 'IMAGE'],
        },
      },
    };
  }

  const pathname = new URL(base).pathname.replace(/\/+$/, '');
  const url = checked.rawOverride
    ? base
    : pathname.endsWith('/images/generations')
      ? base
      : pathname === '' || pathname === '/'
        ? `${base}/v1/images/generations`
        : `${base}/images/generations`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
  };

  if (cfg.protocol === 'siliconflow-images') {
    return {
      url,
      headers,
      body: {
        model: cfg.model,
        prompt: directive.prompt,
        image_size: mapAspectRatioToDimensions('siliconflow-images', aspectRatio),
      },
    };
  }

  // OpenAI Images (`gpt-image-1` / `dall-e-3`)
  const body: Record<string, unknown> = {
    model: cfg.model,
    prompt: directive.prompt,
    size: mapAspectRatioToDimensions('openai-images', aspectRatio),
  };
  if (/dall-e/i.test(cfg.model)) {
    body.response_format = 'b64_json';
  }
  return { url, headers, body };
}

function base64ToBlob(b64: string, mimeType = 'image/png'): Blob {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Blob([buf], { type: mimeType });
  }
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: mimeType });
}

export async function generateAiImage(
  aiConfig: AiConfigState,
  directive: ImageGenDirective,
  options?: { signal?: AbortSignal; promptKey?: string },
): Promise<GeneratedImageResult> {
  const cfg = resolveEffectiveImageGenConfig(aiConfig);
  if (!cfg) {
    throw new Error('请先在 AI 设置 →「向量与绘图」中启用并配置绘图 API');
  }
  const cachePromptKey =
    options?.promptKey?.trim() || computeImagePromptKey(directive.prompt, directive.aspectRatio);

  const req = buildImageGenRequest(cfg, directive);
  const canUseProxy = Boolean(aiConfig.useCorsProxy && isHttpOrigin());

  let res: Response;
  if (canUseProxy) {
    const checkedProxy = validateCorsProxyUrl(aiConfig.corsProxyUrl || DEFAULT_CORS_PROXY_URL);
    if (checkedProxy.ok) {
      res = await fetch(checkedProxy.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: req.url,
          method: 'POST',
          headers: req.headers,
          body: req.body,
        }),
        signal: options?.signal,
      });
    } else {
      res = await fetch(req.url, {
        method: 'POST',
        headers: req.headers,
        body: JSON.stringify(req.body),
        signal: options?.signal,
      });
    }
  } else {
    res = await fetch(req.url, {
      method: 'POST',
      headers: req.headers,
      body: JSON.stringify(req.body),
      signal: options?.signal,
    });
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const safeErr = redactSecrets(errText, collectSecretsForRedaction(aiConfig));
    throw new Error(`绘图 API 返回 HTTP ${res.status}: ${safeErr.slice(0, 200)}`);
  }

  const json = (await res.json()) as Record<string, unknown>;

  // Extract either base64 inline data or remote URL across the 3 protocols
  let rawB64: string | undefined;
  let mimeType = 'image/png';
  let remoteUrl: string | undefined;
  let revisedPrompt: string | undefined;

  if (cfg.protocol === 'gemini-image') {
    const candidates = Array.isArray(json.candidates) ? json.candidates : [];
    const parts = (candidates[0] as { content?: { parts?: Array<Record<string, unknown>> } })?.content?.parts ?? [];
    for (const part of parts) {
      const inline = (part.inlineData ?? part.inline_data) as
        | { data?: string; mimeType?: string; mime_type?: string }
        | undefined;
      if (inline?.data) {
        rawB64 = inline.data;
        mimeType = inline.mimeType || inline.mime_type || 'image/png';
        break;
      }
    }
  } else if (cfg.protocol === 'siliconflow-images') {
    const images = Array.isArray(json.images) ? json.images : [];
    const first = images[0] as { url?: string; b64_json?: string } | undefined;
    remoteUrl = first?.url;
    rawB64 = first?.b64_json;
  } else {
    const data = Array.isArray(json.data) ? json.data : [];
    const first = data[0] as { url?: string; b64_json?: string; revised_prompt?: string } | undefined;
    rawB64 = first?.b64_json;
    remoteUrl = first?.url;
    revisedPrompt = first?.revised_prompt;
  }

  if (rawB64) {
    const blob = base64ToBlob(rawB64, mimeType);
    const cached = await putCachedImageBlob({
      promptKey: cachePromptKey,
      rawBlob: blob,
      prompt: directive.prompt,
      aspectRatio: directive.aspectRatio,
      caption: directive.caption,
    });
    const displayUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(cached.blob)
        : `data:${mimeType};base64,${rawB64}`;
    return {
      blobId: cached.id,
      displayUrl,
      isTemporaryUrl: false,
      revisedPrompt,
      mimeType: cached.mimeType,
    };
  }

  if (remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
    // Attempt CORS-safe caching to WebP Blob so 1-hour expiring SiliconFlow URLs stay persistent locally
    try {
      const imgRes = await fetch(remoteUrl, { signal: options?.signal });
      if (imgRes.ok) {
        const imgBlob = await imgRes.blob();
        const cached = await putCachedImageBlob({
          promptKey: cachePromptKey,
          rawBlob: imgBlob,
          prompt: directive.prompt,
          aspectRatio: directive.aspectRatio,
          caption: directive.caption,
        });
        const displayUrl =
          typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(cached.blob)
            : remoteUrl;
        return {
          blobId: cached.id,
          displayUrl,
          isTemporaryUrl: false,
          revisedPrompt,
          mimeType: cached.mimeType,
        };
      }
    } catch {
      // Target image host lacked CORS headers — safely fall back to direct <img> with expiry notice
    }
    return {
      displayUrl: remoteUrl,
      isTemporaryUrl: true,
      revisedPrompt,
      mimeType: 'image/png',
    };
  }

  throw new Error('绘图 API 响应中未找到有效图片数据');
}
