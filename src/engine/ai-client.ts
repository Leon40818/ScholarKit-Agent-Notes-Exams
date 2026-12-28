import {
  DEFAULT_CORS_PROXY_URL,
  isHttpOrigin,
  validateAiBaseUrl,
  validateCorsProxyUrl,
  type AiProfile,
} from './ai-config';

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface StreamAiChatOptions {
  profile: AiProfile;
  useCorsProxy: boolean;
  corsProxyUrl?: string;
  systemPrompt: string;
  messages: AiChatMessage[];
  signal?: AbortSignal;
  timeoutMs?: number;
  onToken: (delta: string) => void;
  onReasoningToken?: (delta: string) => void;
}

export interface StreamAiChatResult {
  content: string;
  reasoning: string;
}

export interface TestAiConnectionResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  preview?: string;
}

export class AiClientError extends Error {
  status?: number;
  isAbort?: boolean;
  isCorsLikely?: boolean;

  constructor(
    message: string,
    options?: { status?: number; isAbort?: boolean; isCorsLikely?: boolean },
  ) {
    super(message);
    this.name = 'AiClientError';
    this.status = options?.status;
    this.isAbort = options?.isAbort;
    this.isCorsLikely = options?.isCorsLikely;
  }
}

function redactSecrets(text: string, apiKey?: string): string {
  let out = text;
  const trimmedKey = apiKey?.trim();
  if (trimmedKey && trimmedKey.length >= 6) {
    out = out.split(trimmedKey).join('[REDACTED]');
  }
  out = out
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-(?:proj-|ant-[A-Za-z0-9]+-|or-v1-)?[A-Za-z0-9]{16,}/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{16,}/g, '[REDACTED]')
    .replace(/([?&]key=)[^&\s"'<>]+/gi, '$1[REDACTED]');
  return out;
}

function buildProviderRequest(
  profile: AiProfile,
  systemPrompt: string,
  messages: AiChatMessage[],
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const checkedBase = validateAiBaseUrl(profile.baseUrl);
  if (!checkedBase.ok) {
    throw new AiClientError(checkedBase.error);
  }
  const base = checkedBase.url;
  const apiKey = profile.apiKey.trim();

  if (profile.provider === 'gemini') {
    const cleanModel = profile.model.trim().replace(/^models\//, '');
    const url = `${base}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers['x-goog-api-key'] = apiKey;
    }
    const body: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      generationConfig: {
        temperature: profile.temperature,
        maxOutputTokens: profile.maxTokens,
      },
    };
    return { url, headers, body };
  }

  if (profile.provider === 'anthropic') {
    const url = base.endsWith('/v1/messages')
      ? base
      : base.endsWith('/v1')
        ? `${base}/messages`
        : `${base}/v1/messages`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    if (apiKey) {
      headers['x-api-key'] = apiKey;
    }
    const body: Record<string, unknown> = {
      model: profile.model.trim(),
      max_tokens: profile.maxTokens,
      temperature: profile.temperature,
      system: systemPrompt,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      stream: true,
    };
    return { url, headers, body };
  }

  // Default: OpenAI-compatible (OpenAI, DeepSeek, OpenRouter, SiliconFlow, Ollama, Custom)
  const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }
  const body: Record<string, unknown> = {
    model: profile.model.trim(),
    messages: [
      { role: 'system', content: systemPrompt },
      ...messages.map((m) => ({ role: m.role, content: m.content })),
    ],
    temperature: profile.temperature,
    max_tokens: profile.maxTokens,
    stream: true,
  };
  return { url, headers, body };
}

function extractUpstreamErrorDetail(rawText: string, apiKey?: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: string; code?: string | number } | string;
      message?: string;
      detail?: string;
    };
    const msg =
      (typeof parsed.error === 'string' ? parsed.error : parsed.error?.message) ??
      parsed.message ??
      parsed.detail ??
      '';
    return redactSecrets(msg.trim(), apiKey).slice(0, 220);
  } catch {
    return redactSecrets(trimmed, apiKey).slice(0, 180);
  }
}

function buildHttpError(
  status: number,
  rawBody: string,
  options?: { proxyActive?: boolean; apiKey?: string },
): AiClientError {
  const detail = extractUpstreamErrorDetail(rawBody, options?.apiKey);
  const proxyTag = options?.proxyActive ? '代理/上游' : '服务端';
  const suffix = detail ? `（${proxyTag}返回：${detail}）` : '';

  if (status === 400) {
    return new AiClientError(
      options?.proxyActive
        ? `代理或上游请求参数被拒绝 (HTTP 400)，请检查 Base URL、模型名与代理配置${suffix}`
        : `请求参数有误 (HTTP 400)，请核对模型名与配置参数${suffix}`,
      { status },
    );
  }
  if (status === 401 || status === 403) {
    return new AiClientError(
      options?.proxyActive
        ? `鉴权失败或代理拒绝访问目标地址 (HTTP ${status})，请检查 API Key、模型权限或代理域名白名单${suffix}`
        : `API Key 无效或权限不足 (HTTP ${status})，请检查 API Key 是否填写正确及模型权限${suffix}`,
      { status },
    );
  }
  if (status === 404) {
    return new AiClientError(
      options?.proxyActive
        ? `代理端点或上游接口不存在 (HTTP 404)，请核对代理路径与 Base URL / 模型名${suffix}`
        : `接口路径或模型名称有误 (HTTP 404)，请核对 Base URL（如是否包含 /v1）与模型名${suffix}`,
      { status },
    );
  }
  if (status === 429) {
    return new AiClientError(
      `请求额度或频率受限 (HTTP 429)，请检查账户余额或稍后重试${suffix}`,
      { status },
    );
  }
  if (status >= 500) {
    return new AiClientError(
      options?.proxyActive
        ? `代理或 AI 服务端暂时异常 (HTTP ${status})，请稍后重试或切换直连/其他模型${suffix}`
        : `AI 服务端暂时异常 (HTTP ${status})，请稍后重试或切换其他模型${suffix}`,
      { status },
    );
  }
  return new AiClientError(`请求失败 (HTTP ${status})${suffix}`, { status });
}

function extractFromJsonPayload(
  provider: AiProfile['provider'],
  payload: unknown,
): { text: string; reasoning: string; streamError?: string } {
  if (!payload || typeof payload !== 'object') {
    return { text: '', reasoning: '' };
  }

  // Gemini non-streaming responses may be an array of chunks
  if (Array.isArray(payload)) {
    let text = '';
    let reasoning = '';
    for (const item of payload) {
      const part = extractFromJsonPayload(provider, item);
      text += part.text;
      reasoning += part.reasoning;
      if (part.streamError) return { text, reasoning, streamError: part.streamError };
    }
    return { text, reasoning };
  }

  const obj = payload as Record<string, unknown>;

  if (obj.type === 'error' && obj.error && typeof obj.error === 'object') {
    const errObj = obj.error as { message?: string };
    return { text: '', reasoning: '', streamError: errObj.message || '上游流式返回错误' };
  }

  if (provider === 'gemini') {
    const candidates = obj.candidates as
      | Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>
      | undefined;
    const parts = candidates?.[0]?.content?.parts ?? [];
    let text = '';
    let reasoning = '';
    for (const part of parts) {
      if (typeof part.text !== 'string') continue;
      if (part.thought) reasoning += part.text;
      else text += part.text;
    }
    return { text, reasoning };
  }

  if (provider === 'anthropic') {
    // Streaming delta event
    if (obj.type === 'content_block_delta' && obj.delta && typeof obj.delta === 'object') {
      const delta = obj.delta as { type?: string; text?: string; thinking?: string };
      if (delta.type === 'text_delta' && typeof delta.text === 'string') {
        return { text: delta.text, reasoning: '' };
      }
      if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
        return { text: '', reasoning: delta.thinking };
      }
      return { text: '', reasoning: '' };
    }
    // Non-streaming JSON response
    if (Array.isArray(obj.content)) {
      let text = '';
      let reasoning = '';
      for (const blk of obj.content as Array<{ type?: string; text?: string; thinking?: string }>) {
        if (blk.type === 'text' && typeof blk.text === 'string') text += blk.text;
        if (blk.type === 'thinking' && typeof blk.thinking === 'string') reasoning += blk.thinking;
      }
      return { text, reasoning };
    }
    return { text: '', reasoning: '' };
  }

  // OpenAI-compatible (streaming delta or non-streaming message)
  const choices = obj.choices as
    | Array<{
        delta?: { content?: string; reasoning_content?: string; reasoning?: string };
        message?: { content?: string; reasoning_content?: string; reasoning?: string };
      }>
    | undefined;
  const first = choices?.[0];
  if (!first) return { text: '', reasoning: '' };

  if (first.delta) {
    return {
      text: typeof first.delta.content === 'string' ? first.delta.content : '',
      reasoning:
        typeof first.delta.reasoning_content === 'string'
          ? first.delta.reasoning_content
          : typeof first.delta.reasoning === 'string'
            ? first.delta.reasoning
            : '',
    };
  }

  if (first.message) {
    return {
      text: typeof first.message.content === 'string' ? first.message.content : '',
      reasoning:
        typeof first.message.reasoning_content === 'string'
          ? first.message.reasoning_content
          : typeof first.message.reasoning === 'string'
            ? first.message.reasoning
            : '',
    };
  }

  return { text: '', reasoning: '' };
}

export async function streamAiChat(options: StreamAiChatOptions): Promise<StreamAiChatResult> {
  const {
    profile,
    useCorsProxy,
    corsProxyUrl,
    systemPrompt,
    messages,
    signal: externalSignal,
    timeoutMs = 45000,
    onToken,
    onReasoningToken,
  } = options;

  const built = buildProviderRequest(profile, systemPrompt, messages);
  const proxyActive = Boolean(useCorsProxy && isHttpOrigin());
  let fetchUrl = built.url;
  if (proxyActive) {
    const checkedProxy = validateCorsProxyUrl(corsProxyUrl?.trim() || DEFAULT_CORS_PROXY_URL);
    if (!checkedProxy.ok) {
      throw new AiClientError(checkedProxy.error);
    }
    fetchUrl = checkedProxy.url;
  }
  const fetchHeaders: Record<string, string> = proxyActive
    ? { 'Content-Type': 'application/json' }
    : built.headers;
  const fetchBody = proxyActive
    ? JSON.stringify({
        url: built.url,
        headers: built.headers,
        body: built.body,
      })
    : JSON.stringify(built.body);

  const controller = new AbortController();
  let timedOut = false;
  let userAborted = false;

  const onExternalAbort = () => {
    userAborted = true;
    controller.abort();
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new AiClientError('已停止生成', { isAbort: true });
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let response: Response;
  try {
    response = await fetch(fetchUrl, {
      method: 'POST',
      headers: fetchHeaders,
      body: fetchBody,
      signal: controller.signal,
    });
  } catch (err) {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);

    if (userAborted) {
      throw new AiClientError('已停止生成', { isAbort: true });
    }
    if (timedOut) {
      throw new AiClientError('请求超时，请检查网络连接、Base URL 或模型服务响应速度');
    }

    const msg = redactSecrets(err instanceof Error ? err.message : String(err), profile.apiKey);
    const corsHint = proxyActive
      ? '同源代理请求失败，请确认当前部署站点已启用代理服务，且目标 Base URL 可访问。'
      : isHttpOrigin()
        ? '网络请求失败（常见原因为浏览器 CORS 跨域限制或 Base URL 不可达）。可检查 Base URL，或在「API 配置」中尝试开启同源代理。'
        : '网络请求失败（常见原因为目标接口未开启 CORS 跨域或 Base URL 不可达，请核对地址或改用支持浏览器直连的服务商/本地 Ollama）。';
    throw new AiClientError(`${corsHint}（${msg}）`, { isCorsLikely: true });
  }

  // Clear initial connection timeout once headers arrive
  window.clearTimeout(timer);

  if (!response.ok) {
    externalSignal?.removeEventListener('abort', onExternalAbort);
    const errText = await response.text().catch(() => '');
    throw buildHttpError(response.status, errText, {
      proxyActive,
      apiKey: profile.apiKey,
    });
  }

  let fullText = '';
  let fullReasoning = '';

  const emitChunk = (chunk: { text: string; reasoning: string; streamError?: string }) => {
    if (chunk.streamError) {
      throw new AiClientError(
        `上游服务返回错误：${redactSecrets(chunk.streamError, profile.apiKey)}`,
      );
    }
    if (chunk.reasoning) {
      fullReasoning += chunk.reasoning;
      onReasoningToken?.(chunk.reasoning);
    }
    if (chunk.text) {
      fullText += chunk.text;
      onToken(chunk.text);
    }
  };

  try {
    const contentType = (response.headers.get('content-type') || '').toLowerCase();

    // Non-streaming JSON fallback (when endpoint ignores stream: true)
    if (contentType.includes('application/json') || !response.body) {
      const rawText = await response.text();
      if (rawText.trim()) {
        const parsed = JSON.parse(rawText);
        emitChunk(extractFromJsonPayload(profile.provider, parsed));
      }
      return { content: fullText, reasoning: fullReasoning };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let rawFallbackBuffer = '';
    let sawSseEvent = false;

    const processFrame = (frame: string) => {
      const lines = frame.split('\n');
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length === 0) return;
      sawSseEvent = true;
      const dataPayload = dataLines.join('\n').trim();
      if (!dataPayload || dataPayload === '[DONE]') return;
      try {
        const parsed = JSON.parse(dataPayload);
        emitChunk(extractFromJsonPayload(profile.provider, parsed));
      } catch (err) {
        if (err instanceof AiClientError) throw err;
        // Ignore partial/keepalive non-JSON SSE lines
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const decoded = decoder.decode(value, { stream: true });
      if (!sawSseEvent && rawFallbackBuffer.length < 256_000) {
        rawFallbackBuffer += decoded;
      }
      buffer += decoded.replace(/\r\n/g, '\n');

      let sepIdx = buffer.indexOf('\n\n');
      while (sepIdx !== -1) {
        const frame = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);
        processFrame(frame);
        sepIdx = buffer.indexOf('\n\n');
      }
    }

    // Flush trailing decoder state and remaining frame
    const tail = decoder.decode();
    if (tail) {
      buffer += tail.replace(/\r\n/g, '\n');
      if (!sawSseEvent && rawFallbackBuffer.length < 256_000) {
        rawFallbackBuffer += tail;
      }
    }
    if (buffer.trim()) {
      processFrame(buffer);
    }

    // Fallback: server returned plain JSON with an unexpected content-type
    if (!sawSseEvent && rawFallbackBuffer.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(rawFallbackBuffer.trim());
        emitChunk(extractFromJsonPayload(profile.provider, parsed));
      } catch {
        // ignore
      }
    }

    return { content: fullText, reasoning: fullReasoning };
  } catch (err) {
    if (userAborted) {
      return { content: fullText, reasoning: fullReasoning };
    }
    if (err instanceof AiClientError) throw err;
    throw new AiClientError(
      `读取流式响应时发生异常：${redactSecrets(err instanceof Error ? err.message : String(err), profile.apiKey)}`,
    );
  } finally {
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function testAiConnection(options: {
  profile: AiProfile;
  useCorsProxy: boolean;
  corsProxyUrl?: string;
  signal?: AbortSignal;
}): Promise<TestAiConnectionResult> {
  const started = performance.now();
  try {
    let preview = '';
    const res = await streamAiChat({
      profile: {
        ...options.profile,
        maxTokens: Math.min(options.profile.maxTokens, 64),
        temperature: 0,
      },
      useCorsProxy: options.useCorsProxy,
      corsProxyUrl: options.corsProxyUrl,
      systemPrompt: 'You are a connectivity probe. Reply briefly with OK.',
      messages: [{ role: 'user', content: 'Ping. Reply with OK.' }],
      signal: options.signal,
      timeoutMs: 15000,
      onToken: (tok) => {
        preview += tok;
      },
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const reply = (res.content || preview || res.reasoning).trim();
    return {
      ok: true,
      latencyMs,
      preview: reply.slice(0, 60),
      message: `连接成功（${latencyMs} ms）${reply ? ` · 回复：${reply.slice(0, 40)}` : ''}`,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      latencyMs,
      message: msg,
    };
  }
}
