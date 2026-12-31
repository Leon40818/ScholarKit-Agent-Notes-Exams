import test from 'node:test';
import assert from 'node:assert/strict';
import type { MasteryStatus, Priority } from '@schema/index';
import type { FlagColor } from '@/lib/flags';
import {
  DEFAULT_CONCEPT_FILTER,
  cloneConceptFilter,
  computeFacetCounts,
  countActiveFacets,
  evaluateConceptFilter,
  isFilterActive,
  normalizeConceptFilter,
  type ConceptFilterEnv,
  type ConceptFilterState,
} from '@/lib/concept-filter';
import {
  AI_PRESET_TEMPLATES,
  PROVIDER_LABEL,
  allowsEmptyApiKey,
  createDefaultAiConfig,
  createProfileFromPreset,
  deriveModelGroupName,
  getEnabledApiKeys,
  getOrderedFallbackKeys,
  hasApiVersionSegment,
  inferModelCapabilities,
  isProfileReady,
  maskApiKey,
  normalizeProfile,
  parseCustomHeadersJson,
  parseMultiApiKeysInput,
  previewProviderEndpointUrl,
  resetApiKeyRotationCursors,
  resolveProviderEndpointUrl,
  selectRotatingApiKey,
  validateAiBaseUrl,
  type AiProfile,
} from '@/engine/ai-config';
import {
  AiClientError,
  buildProviderRequest,
  checkProfileKeysHealth,
  classifyAiError,
  createAnchoredThinkingExtractor,
  extractFromJsonPayload,
  fetchProviderModels,
  redactSecrets,
  streamAiChat,
  type AiTransportEvent,
} from '@/engine/ai-client';
import {
  normalizeAiThreadRecord,
  type AiMessageRecord,
  type AiTurnMessage,
} from '@/engine/db';
import { buildHistoryWindow } from '@/engine/ai-store';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers for deterministic mock fetch & SSE streams
// ─────────────────────────────────────────────────────────────────────────────

function makeSseResponse(chunks: string[], status = 200, headers?: Record<string, string>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) {
        controller.enqueue(encoder.encode(c));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      ...(headers ?? {}),
    },
  });
}

function makeJsonResponse(payload: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...(headers ?? {}),
    },
  });
}

function makeTestProfile(overrides?: Partial<AiProfile>): AiProfile {
  return normalizeProfile(
    {
      id: 'prof-test',
      name: 'Test Provider',
      provider: 'openai-compatible',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test-primary-1234567890',
      model: 'gpt-4o-mini',
      retryCount: 2,
      timeoutSec: 30,
      ...overrides,
    },
    0,
  );
}

async function withMockFetch(
  handler: (input: string | URL | Request, init?: RequestInit) => Promise<Response> | Response,
  fn: () => Promise<void>,
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    return await handler(input, init);
  }) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Presets, Normalization, Model Helpers, Custom Headers & URL Resolution
// ─────────────────────────────────────────────────────────────────────────────

test('1. ai-config: 17 presets, legacy upgrade, model helpers, custom headers & 4-protocol URL resolution', () => {
  // 17 clean presets covering official / cloud / local and preserving all 9 legacy keys
  assert.equal(AI_PRESET_TEMPLATES.length, 17);
  const presetKeys = new Set(AI_PRESET_TEMPLATES.map((p) => p.key));
  for (const key of [
    'openai',
    'openai-responses',
    'deepseek',
    'openrouter',
    'siliconflow',
    'siliconflow-intl',
    'ollama',
    'lmstudio',
    'custom-openai',
    'gemini',
    'anthropic',
    'groq',
    'xai',
    'moonshot',
    'zhipu',
    'dashscope',
    'together',
  ]) {
    assert.ok(presetKeys.has(key), `Missing preset key: ${key}`);
  }
  assert.equal(AI_PRESET_TEMPLATES[0].key, 'openai');
  assert.equal(PROVIDER_LABEL['openai-compatible'], 'OpenAI Chat');
  assert.equal(PROVIDER_LABEL['openai-responses'], 'OpenAI Responses');
  assert.equal(PROVIDER_LABEL.gemini, 'Google Gemini');
  assert.equal(PROVIDER_LABEL.anthropic, 'Anthropic Claude');

  // Legacy profile lossless upgrade: auto-seeds apiKeys + models + temperatureEnabled migration
  const legacyDefaultTemp = normalizeProfile(
    {
      id: 'legacy-1',
      name: 'Legacy',
      provider: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-legacy-secret-123456',
      model: 'deepseek-reasoner',
      temperature: 0.4,
    },
    0,
  );
  assert.equal(legacyDefaultTemp.apiKeys.length, 1);
  assert.equal(legacyDefaultTemp.apiKeys[0].key, 'sk-legacy-secret-123456');
  assert.equal(legacyDefaultTemp.apiKey, 'sk-legacy-secret-123456');
  assert.equal(legacyDefaultTemp.models.length, 1);
  assert.equal(legacyDefaultTemp.models[0].id, 'deepseek-reasoner');
  assert.equal(legacyDefaultTemp.models[0].group, 'deepseek');
  assert.ok(legacyDefaultTemp.models[0].capabilities?.includes('reasoning'));
  assert.equal(legacyDefaultTemp.temperatureEnabled, false);
  assert.equal(legacyDefaultTemp.streamEnabled, true);
  assert.equal(legacyDefaultTemp.timeoutSec, 45);
  assert.equal(legacyDefaultTemp.retryCount, 2);

  const legacyCustomTemp = normalizeProfile(
    {
      id: 'legacy-2',
      temperature: 0.85,
      timeoutSec: 999,
      retryCount: 9,
      topP: 2.5,
      frequencyPenalty: -5,
    },
    1,
  );
  assert.equal(legacyCustomTemp.temperatureEnabled, true);
  assert.equal(legacyCustomTemp.timeoutSec, 180);
  assert.equal(legacyCustomTemp.retryCount, 3);
  assert.equal(legacyCustomTemp.topP, 1);
  assert.equal(legacyCustomTemp.frequencyPenalty, -2);

  // Model helpers
  assert.equal(deriveModelGroupName('deepseek-ai/DeepSeek-V3.2'), 'deepseek-ai');
  assert.equal(deriveModelGroupName('gpt-4o-mini'), 'gpt');
  assert.equal(deriveModelGroupName('qwen2.5:7b'), 'qwen2.5');
  assert.equal(deriveModelGroupName('', '自定义'), '自定义');

  assert.deepEqual(
    inferModelCapabilities('deepseek-ai/DeepSeek-R1-Distill-Qwen-32B:free').sort(),
    ['free', 'reasoning'],
  );
  assert.ok(inferModelCapabilities('gpt-5').includes('reasoning'));
  assert.ok(inferModelCapabilities('gpt-5').includes('vision'));
  assert.ok(inferModelCapabilities('gpt-5').includes('function-call'));
  assert.ok(inferModelCapabilities('claude-3-7-sonnet').includes('reasoning'));
  assert.ok(inferModelCapabilities('gemini-2.5-flash').includes('vision'));
  assert.ok(inferModelCapabilities('gemini-2.5-flash').includes('reasoning'));

  // Local keyless allowance (Ollama, LM Studio, localhost OpenAI Responses)
  const ollama = createProfileFromPreset(AI_PRESET_TEMPLATES.find((p) => p.key === 'ollama')!);
  const lmstudio = createProfileFromPreset(AI_PRESET_TEMPLATES.find((p) => p.key === 'lmstudio')!);
  assert.equal(allowsEmptyApiKey(ollama), true);
  assert.equal(allowsEmptyApiKey(lmstudio), true);
  assert.equal(isProfileReady(ollama), true);
  assert.equal(isProfileReady(lmstudio), true);
  assert.equal(
    allowsEmptyApiKey(
      normalizeProfile(
        { provider: 'openai-responses', baseUrl: 'http://localhost:8000/v1', model: 'local' },
        0,
      ),
    ),
    true,
  );
  assert.equal(isProfileReady(createDefaultAiConfig().profiles[0]), false);

  // Custom headers validation
  const okHeaders = parseCustomHeadersJson('{"X-Title":"ScholarKit","HTTP-Referer":"https://example.com"}');
  assert.equal(okHeaders.ok, true);
  if (okHeaders.ok) {
    assert.deepEqual(okHeaders.value, {
      'X-Title': 'ScholarKit',
      'HTTP-Referer': 'https://example.com',
    });
  }
  assert.equal(parseCustomHeadersJson('{"Host":"evil.com"}').ok, false);
  assert.equal(parseCustomHeadersJson('{"Cookie":"a=1"}').ok, false);
  assert.equal(parseCustomHeadersJson('{"Referer":"https://x.test"}').ok, false);
  assert.equal(parseCustomHeadersJson('{"Origin":"https://x.test"}').ok, false);
  assert.equal(parseCustomHeadersJson('{"Content-Length":"10"}').ok, false);
  assert.equal(parseCustomHeadersJson('{"Proxy-Authorization":"Basic x"}').ok, false);
  assert.equal(parseCustomHeadersJson('{"X-Bad":"line1\\nline2"}').ok, false);
  assert.equal(parseCustomHeadersJson('{"X-Num": 123}').ok, false);
  assert.equal(parseCustomHeadersJson('{"__proto__":{"polluted":"yes"}}').ok, false);

  // URL resolution across all 4 protocols + /v1 dedup + `#` verbatim override
  assert.equal(hasApiVersionSegment('/v1'), true);
  assert.equal(hasApiVersionSegment('/v1beta/models'), true);
  assert.equal(hasApiVersionSegment('/api/paas/v4'), true);
  assert.equal(hasApiVersionSegment('/custom/chat'), false);

  const checkUrl = (
    params: Parameters<typeof resolveProviderEndpointUrl>[0],
    expected: string,
    rawOverride = false,
  ) => {
    const res = resolveProviderEndpointUrl(params);
    assert.equal(res.ok, true, `Expected ok for ${params.provider} ${params.baseUrl}`);
    if (res.ok) {
      assert.equal(res.url, expected);
      assert.equal(res.rawOverride, rawOverride);
    }
  };

  // OpenAI Chat
  checkUrl(
    { provider: 'openai-compatible', baseUrl: 'https://api.openai.com', operation: 'chat' },
    'https://api.openai.com/v1/chat/completions',
  );
  checkUrl(
    { provider: 'openai-compatible', baseUrl: 'https://api.openai.com/v1/', operation: 'chat' },
    'https://api.openai.com/v1/chat/completions',
  );
  checkUrl(
    { provider: 'openai-compatible', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', operation: 'chat' },
    'https://open.bigmodel.cn/api/paas/v4/chat/completions',
  );
  checkUrl(
    { provider: 'openai-compatible', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', operation: 'models' },
    'https://dashscope.aliyuncs.com/compatible-mode/v1/models',
  );
  checkUrl(
    { provider: 'openai-compatible', baseUrl: 'https://api.openai.com/v1/chat/completions', operation: 'models' },
    'https://api.openai.com/v1/models',
  );

  // OpenAI Responses
  checkUrl(
    { provider: 'openai-responses', baseUrl: 'https://api.openai.com', operation: 'chat' },
    'https://api.openai.com/v1/responses',
  );
  checkUrl(
    { provider: 'openai-responses', baseUrl: 'https://api.openai.com/v1', operation: 'chat' },
    'https://api.openai.com/v1/responses',
  );
  checkUrl(
    { provider: 'openai-responses', baseUrl: 'https://api.openai.com/v1/responses', operation: 'models' },
    'https://api.openai.com/v1/models',
  );

  // Anthropic
  checkUrl(
    { provider: 'anthropic', baseUrl: 'https://api.anthropic.com', operation: 'chat' },
    'https://api.anthropic.com/v1/messages',
  );
  checkUrl(
    { provider: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', operation: 'chat' },
    'https://api.anthropic.com/v1/messages',
  );
  checkUrl(
    { provider: 'anthropic', baseUrl: 'https://api.anthropic.com/v1/messages', operation: 'models' },
    'https://api.anthropic.com/v1/models',
  );

  // Gemini
  checkUrl(
    {
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com',
      model: 'models/gemini-2.5-flash',
      operation: 'chat',
      stream: true,
    },
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse',
  );
  checkUrl(
    {
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-2.5-pro',
      operation: 'chat',
      stream: false,
    },
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent',
  );
  checkUrl(
    {
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com',
      operation: 'models',
    },
    'https://generativelanguage.googleapis.com/v1beta/models',
  );

  // Trailing `#` verbatim override
  const vRaw = validateAiBaseUrl('https://gw.example.com/custom-chat/#');
  assert.equal(vRaw.ok, true);
  if (vRaw.ok) {
    assert.equal(vRaw.rawOverride, true);
    assert.equal(vRaw.url, 'https://gw.example.com/custom-chat/');
  }
  checkUrl(
    { provider: 'openai-compatible', baseUrl: 'https://gw.example.com/custom-chat#', operation: 'chat' },
    'https://gw.example.com/custom-chat',
    true,
  );
  checkUrl(
    {
      provider: 'openai-compatible',
      baseUrl: 'https://gw.example.com/v2/chat/completions#',
      operation: 'models',
    },
    'https://gw.example.com/v2/models',
    true,
  );

  assert.equal(
    previewProviderEndpointUrl({
      provider: 'openai-responses',
      baseUrl: 'https://api.openai.com',
      model: 'gpt-5',
      streamEnabled: true,
    }),
    'https://api.openai.com/v1/responses',
  );
  assert.equal(
    previewProviderEndpointUrl({
      provider: 'openai-compatible',
      baseUrl: 'ftp://invalid.example.com',
      model: 'gpt-4o-mini',
      streamEnabled: true,
    }),
    null,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Multi-Key Parsing, Masking, Round-Robin Rotation & 401/429 Key Pool Failover
// ─────────────────────────────────────────────────────────────────────────────

test('2. multi-key pool: parsing, masking, round-robin rotation & automatic 401/429 failover', async () => {
  resetApiKeyRotationCursors();

  assert.deepEqual(
    parseMultiApiKeysInput('sk-aaa111111111, sk-bbb222222222，sk-aaa111111111\nsk-ccc333333333\r\n  '),
    ['sk-aaa111111111', 'sk-bbb222222222', 'sk-ccc333333333'],
  );

  assert.equal(maskApiKey('sk-proj-1234567890abcd'), 'sk-pro...abcd');
  assert.equal(maskApiKey('short123'), 'sh***23');
  assert.equal(maskApiKey('1234'), '****');

  const poolProfile = makeTestProfile({
    id: 'pool-prof',
    apiKeys: [
      { id: 'k1', key: 'sk-key-one-1111111111', label: 'Key 1', enabled: true },
      { id: 'k2', key: 'sk-key-two-2222222222', label: 'Key 2 (disabled)', enabled: false },
      { id: 'k3', key: 'sk-key-three-33333333', label: 'Key 3', enabled: true },
      { id: 'k4', key: 'sk-key-four-444444444', label: 'Key 4', enabled: true },
    ],
  });

  assert.equal(getEnabledApiKeys(poolProfile).length, 3);
  assert.equal(poolProfile.apiKey, 'sk-key-one-1111111111');

  // Round-robin advances across enabled keys only
  const s1 = selectRotatingApiKey(poolProfile);
  const s2 = selectRotatingApiKey(poolProfile);
  const s3 = selectRotatingApiKey(poolProfile);
  const s4 = selectRotatingApiKey(poolProfile);
  assert.equal(s1.entry?.id, 'k1');
  assert.equal(s2.entry?.id, 'k3');
  assert.equal(s3.entry?.id, 'k4');
  assert.equal(s4.entry?.id, 'k1');
  assert.equal(s1.poolSize, 3);

  // Ordered fallback keys start immediately after failed key
  assert.deepEqual(
    getOrderedFallbackKeys(poolProfile, 'k3').map((k) => k.id),
    ['k4', 'k1'],
  );

  // Live 401 -> 429 -> 200 failover across all 3 keys inside streamAiChat
  resetApiKeyRotationCursors();
  const seenAuthHeaders: string[] = [];
  const events: AiTransportEvent[] = [];

  await withMockFetch(
    (_url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const auth = headers['Authorization'] ?? '';
      seenAuthHeaders.push(auth);
      if (auth.includes('sk-key-one')) {
        return makeJsonResponse({ error: { message: 'Invalid API key' } }, 401);
      }
      if (auth.includes('sk-key-three')) {
        return makeJsonResponse({ error: { message: 'Rate limited' } }, 429);
      }
      return makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Recovered via Key 4"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    },
    async () => {
      let streamed = '';
      const res = await streamAiChat({
        profile: poolProfile,
        useCorsProxy: false,
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        retryDelayMs: 0,
        onToken: (d) => {
          streamed += d;
        },
        onTransportEvent: (ev) => events.push(ev),
      });
      assert.equal(res.content, 'Recovered via Key 4');
      assert.equal(streamed, 'Recovered via Key 4');
      assert.equal(seenAuthHeaders.length, 3);
      assert.equal(events.filter((e) => e.kind === 'key_failover').length, 2);
      assert.equal(res.telemetry?.usedKeyLabel, 'Key 4');
      assert.equal(res.telemetry?.retryAttempts, 2);
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Protocols, Sampling Safety Gates & OpenAI Responses SSE Parsing
// ─────────────────────────────────────────────────────────────────────────────

test('3. buildProviderRequest & extractFromJsonPayload: openai-responses, o3/gpt-5 max_completion_tokens, Claude thinking temp gate', () => {
  // 3a. OpenAI Responses API with gpt-5 reasoning -> omits temperature/top_p
  const respProfile = makeTestProfile({
    provider: 'openai-responses',
    baseUrl: 'https://api.openai.com',
    model: 'gpt-5',
    maxTokens: 1024,
    temperatureEnabled: true,
    temperature: 0.7,
    topPEnabled: true,
    topP: 0.8,
    thinkingMode: 'enabled',
    reasoningEffort: 'high',
    customHeadersJson: '{"X-App":"ScholarKit"}',
  });
  const respReq = buildProviderRequest(respProfile, 'Be helpful.', [
    { role: 'user', content: 'Explain B+ Tree' },
  ]);
  assert.equal(respReq.url, 'https://api.openai.com/v1/responses');
  assert.equal(respReq.headers['X-App'], 'ScholarKit');
  assert.equal(respReq.body.instructions, 'Be helpful.');
  assert.deepEqual(respReq.body.input, [{ role: 'user', content: 'Explain B+ Tree' }]);
  assert.equal(respReq.body.max_output_tokens, 1024);
  assert.deepEqual(respReq.body.reasoning, { effort: 'high' });
  assert.equal('temperature' in respReq.body, false);
  assert.equal('top_p' in respReq.body, false);

  // 3b. OpenAI Responses SSE & non-streaming payload extraction
  assert.deepEqual(
    extractFromJsonPayload('openai-responses', {
      type: 'response.reasoning_summary_text.delta',
      delta: 'checking index depth...',
    }),
    { text: '', reasoning: 'checking index depth...' },
  );
  assert.deepEqual(
    extractFromJsonPayload('openai-responses', {
      type: 'response.output_text.delta',
      delta: 'B+ trees keep keys sorted.',
    }),
    { text: 'B+ trees keep keys sorted.', reasoning: '' },
  );
  assert.deepEqual(
    extractFromJsonPayload('openai-responses', {
      type: 'response.completed',
      response: { usage: { input_tokens: 120, output_tokens: 48 } },
    }),
    { text: '', reasoning: '', usage: { promptTokens: 120, completionTokens: 48 } },
  );
  assert.equal(
    extractFromJsonPayload('openai-responses', {
      type: 'response.failed',
      response: { error: { message: 'Model overloaded' } },
    }).streamError,
    'Model overloaded',
  );
  const nonStreamResp = extractFromJsonPayload('openai-responses', {
    output: [
      { type: 'reasoning', summary: [{ text: 'brief plan' }] },
      { type: 'message', content: [{ type: 'output_text', text: 'final text' }] },
    ],
    usage: { input_tokens: 10, output_tokens: 5 },
  });
  assert.equal(nonStreamResp.reasoning, 'brief plan');
  assert.equal(nonStreamResp.text, 'final text');
  assert.deepEqual(nonStreamResp.usage, { promptTokens: 10, completionTokens: 5 });

  // 3c. OpenAI Chat official endpoint with o3-mini / gpt-5 -> max_completion_tokens
  const o3Req = buildProviderRequest(
    makeTestProfile({
      provider: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      model: 'o3-mini',
      maxTokens: 2048,
      temperatureEnabled: true,
      temperature: 0.9,
      reasoningEffort: 'medium',
    }),
    'sys',
    [{ role: 'user', content: 'hi' }],
  );
  assert.equal(o3Req.body.max_completion_tokens, 2048);
  assert.equal('max_tokens' in o3Req.body, false);
  assert.equal('temperature' in o3Req.body, false);
  assert.equal(o3Req.body.reasoning_effort, 'medium');

  // 3d. Opt-in sampling omitted by default; clamped <= 1 for GLM/Moonshot/Claude when enabled
  const defaultChat = buildProviderRequest(
    makeTestProfile({ model: 'gpt-4o-mini', temperatureEnabled: false }),
    'sys',
    [{ role: 'user', content: 'hi' }],
  );
  assert.equal('temperature' in defaultChat.body, false);
  assert.equal('top_p' in defaultChat.body, false);
  assert.equal('frequency_penalty' in defaultChat.body, false);
  assert.equal('presence_penalty' in defaultChat.body, false);

  const glmClamped = buildProviderRequest(
    makeTestProfile({
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      model: 'glm-4-flash',
      temperatureEnabled: true,
      temperature: 1.8,
      topPEnabled: true,
      topP: 0.85,
      frequencyPenaltyEnabled: true,
      frequencyPenalty: 0.5,
      presencePenaltyEnabled: true,
      presencePenalty: -0.25,
    }),
    'sys',
    [{ role: 'user', content: 'hi' }],
  );
  assert.equal(glmClamped.body.temperature, 1);
  assert.equal(glmClamped.body.top_p, 0.85);
  assert.equal(glmClamped.body.frequency_penalty, 0.5);
  assert.equal(glmClamped.body.presence_penalty, -0.25);

  // 3e. Claude thinking enabled strictly omits temperature & top_p
  const claudeThinking = buildProviderRequest(
    makeTestProfile({
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com',
      model: 'claude-3-7-sonnet-latest',
      maxTokens: 1024,
      thinkingMode: 'enabled',
      thinkingBudget: 2048,
      temperatureEnabled: true,
      temperature: 0.6,
      topPEnabled: true,
      topP: 0.9,
    }),
    'sys',
    [{ role: 'user', content: 'prove it' }],
  );
  assert.deepEqual(claudeThinking.body.thinking, { type: 'enabled', budget_tokens: 2048 });
  assert.equal(claudeThinking.body.max_tokens, 4096);
  assert.equal('temperature' in claudeThinking.body, false);
  assert.equal('top_p' in claudeThinking.body, false);

  // 3f. Non-streaming Gemini switches to :generateContent
  const geminiNonStream = buildProviderRequest(
    makeTestProfile({
      provider: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com',
      model: 'gemini-2.5-flash',
      streamEnabled: false,
    }),
    'sys',
    [{ role: 'user', content: 'hi' }],
  );
  assert.ok(geminiNonStream.url.endsWith(':generateContent'));
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Layer 1 HTTP 400 Auto-Repair Retry
// ─────────────────────────────────────────────────────────────────────────────

test('4. streamAiChat Layer 1: HTTP 400 thinking parameter auto-repair retries once cleanly', async () => {
  const bodies: Array<Record<string, unknown>> = [];
  const events: AiTransportEvent[] = [];

  await withMockFetch(
    (_url, init) => {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      bodies.push(parsed);
      if (bodies.length === 1) {
        return makeJsonResponse(
          { error: { message: 'Unsupported parameter: enable_thinking and reasoning_effort' } },
          400,
        );
      }
      return makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Repaired response"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    },
    async () => {
      const res = await streamAiChat({
        profile: makeTestProfile({
          thinkingMode: 'enabled',
          thinkingBudget: 2048,
          reasoningEffort: 'high',
        }),
        useCorsProxy: false,
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        retryDelayMs: 0,
        onToken: () => undefined,
        onTransportEvent: (ev) => events.push(ev),
      });

      assert.equal(res.content, 'Repaired response');
      assert.equal(bodies.length, 2);
      assert.equal(bodies[0].enable_thinking, true);
      assert.equal(bodies[0].thinking_budget, 2048);
      assert.equal(bodies[0].reasoning_effort, 'high');
      assert.equal('enable_thinking' in bodies[1], false);
      assert.equal('thinking_budget' in bodies[1], false);
      assert.equal('reasoning_effort' in bodies[1], false);
      assert.equal(events.length, 1);
      assert.equal(events[0].kind, 'param_repair');
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Layer 3 Transient Backoff Retry & Strict Non-Retry Invariants
// ─────────────────────────────────────────────────────────────────────────────

test('5. streamAiChat Layer 3: retries 429 (Retry-After) & 503, never retries single-key 401 or post-token errors', async () => {
  // 5a. 429 with Retry-After + 503 -> succeeds on attempt 3
  let calls = 0;
  const seenRetryAfter: Array<number | null | undefined> = [];
  const retryEvents: AiTransportEvent[] = [];

  await withMockFetch(
    () => {
      calls++;
      if (calls === 1) {
        return makeJsonResponse({ error: { message: 'Too many requests' } }, 429, {
          'Retry-After': '2',
        });
      }
      if (calls === 2) {
        return makeJsonResponse({ error: { message: 'Service unavailable' } }, 503);
      }
      return makeSseResponse([
        'data: {"choices":[{"delta":{"content":"OK after backoff"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    },
    async () => {
      const res = await streamAiChat({
        profile: makeTestProfile({ retryCount: 2 }),
        useCorsProxy: false,
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        retryDelayMs: (_attempt, retryAfterMs) => {
          seenRetryAfter.push(retryAfterMs);
          return 0;
        },
        onToken: () => undefined,
        onTransportEvent: (ev) => retryEvents.push(ev),
      });
      assert.equal(res.content, 'OK after backoff');
      assert.equal(calls, 3);
      assert.equal(seenRetryAfter[0], 2000);
      assert.equal(seenRetryAfter[1], null);
      assert.equal(retryEvents.filter((e) => e.kind === 'retry').length, 2);
    },
  );

  // 5b. Single-key 401 MUST NOT retry
  let authCalls = 0;
  await withMockFetch(
    () => {
      authCalls++;
      return makeJsonResponse({ error: { message: 'Invalid API key' } }, 401);
    },
    async () => {
      await assert.rejects(
        () =>
          streamAiChat({
            profile: makeTestProfile({ retryCount: 3 }),
            useCorsProxy: false,
            systemPrompt: 'sys',
            messages: [{ role: 'user', content: 'hi' }],
            retryDelayMs: 0,
            onToken: () => undefined,
          }),
        (err: unknown) => err instanceof AiClientError && err.status === 401 && err.category === 'auth',
      );
      assert.equal(authCalls, 1);
    },
  );

  // 5c. Post-first-token stream failure MUST NOT retry or fallback
  let midStreamCalls = 0;
  const encoder = new TextEncoder();
  await withMockFetch(
    () => {
      midStreamCalls++;
      let pullStep = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (pullStep === 0) {
            pullStep++;
            controller.enqueue(
              encoder.encode('data: {"choices":[{"delta":{"content":"Partial token"}}]}\n\n'),
            );
          } else {
            controller.error(new Error('socket closed mid-stream'));
          }
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    },
    async () => {
      let received = '';
      await assert.rejects(() =>
        streamAiChat({
          profile: makeTestProfile({ retryCount: 3, fallbackModel: 'gpt-4o' }),
          useCorsProxy: false,
          systemPrompt: 'sys',
          messages: [{ role: 'user', content: 'hi' }],
          retryDelayMs: 0,
          onToken: (d) => {
            received += d;
          },
        }),
      );
      assert.equal(received, 'Partial token');
      assert.equal(midStreamCalls, 1);
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Layer 4 Cross-Profile & Cross-Model Failover
// ─────────────────────────────────────────────────────────────────────────────

test('6. streamAiChat Layer 4: cross-profile and cross-model fallback emits event and telemetry.usedFallback', async () => {
  const primary = makeTestProfile({
    id: 'primary-p',
    name: 'Primary OpenAI',
    model: 'gpt-4o-mini',
    retryCount: 0,
  });
  const backup = makeTestProfile({
    id: 'backup-p',
    name: 'Backup DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-backup-key-9999999999',
    model: 'deepseek-chat',
    retryCount: 0,
  });

  const events: AiTransportEvent[] = [];
  const calledUrls: string[] = [];

  await withMockFetch(
    (url) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.includes('api.example.com')) {
        return makeJsonResponse({ error: { message: 'Upstream 503' } }, 503);
      }
      return makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Served by Backup DeepSeek"}}],"usage":{"prompt_tokens":20,"completion_tokens":8}}\n\n',
        'data: [DONE]\n\n',
      ]);
    },
    async () => {
      const res = await streamAiChat({
        profile: primary,
        fallbackProfile: backup,
        useCorsProxy: false,
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        retryDelayMs: 0,
        onToken: () => undefined,
        onTransportEvent: (ev) => events.push(ev),
      });

      assert.equal(res.content, 'Served by Backup DeepSeek');
      assert.equal(calledUrls.length, 2);
      assert.ok(events.some((e) => e.kind === 'fallback' && e.targetModel === 'deepseek-chat'));
      assert.equal(res.telemetry?.usedFallback, true);
      assert.equal(res.telemetry?.resolvedModel, 'deepseek-chat');
      assert.equal(res.telemetry?.resolvedProfileName, 'Backup DeepSeek');
      assert.equal(res.telemetry?.promptTokens, 20);
      assert.equal(res.telemetry?.completionTokens, 8);
    },
  );

  // Same-profile fallbackModel when no fallbackProfile is supplied
  const seenModels: string[] = [];
  await withMockFetch(
    (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
      seenModels.push(body.model ?? '');
      if (body.model === 'model-primary') {
        return makeJsonResponse({ error: { message: 'Model not found' } }, 404);
      }
      return makeJsonResponse({
        choices: [{ message: { content: 'Fallback model answer' } }],
      });
    },
    async () => {
      const res = await streamAiChat({
        profile: makeTestProfile({
          model: 'model-primary',
          fallbackModel: 'model-secondary',
          retryCount: 0,
        }),
        useCorsProxy: false,
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        onToken: () => undefined,
      });
      assert.deepEqual(seenModels, ['model-primary', 'model-secondary']);
      assert.equal(res.content, 'Fallback model answer');
      assert.equal(res.telemetry?.usedFallback, true);
      assert.equal(res.telemetry?.resolvedModel, 'model-secondary');
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. SSE Keepalive Filtering & Anchored `<think>` Extraction
// ─────────────────────────────────────────────────────────────────────────────

test('7. SSE keepalive tolerance & anchored <think> extraction preserves literal tags in answer body', async () => {
  // Unit test chunk-split boundaries on createAnchoredThinkingExtractor
  const ext1 = createAnchoredThinkingExtractor();
  let r1 = '';
  let t1 = '';
  for (const part of [
    '  <th',
    'ink>step 1 ',
    'and step 2</th',
    'ink>\n\nAnswer uses <think>literal</think> safely.',
  ]) {
    const out = ext1.push(part);
    r1 += out.reasoning;
    t1 += out.text;
  }
  const f1 = ext1.flush();
  r1 += f1.reasoning;
  t1 += f1.text;
  assert.equal(r1, 'step 1 and step 2');
  assert.equal(t1, 'Answer uses <think>literal</think> safely.');

  // Non-leading <think> is never stripped
  const ext2 = createAnchoredThinkingExtractor();
  const out2 = ext2.push('Start with prose <think>keep me</think> end.');
  const fl2 = ext2.flush();
  assert.equal(out2.reasoning + fl2.reasoning, '');
  assert.equal(out2.text + fl2.text, 'Start with prose <think>keep me</think> end.');

  // End-to-end streamAiChat with SSE keepalive frames + split <reasoning> tag
  await withMockFetch(
    () =>
      makeSseResponse([
        ': keepalive\n\n',
        'data: : keepalive\n\n',
        'data: keepalive\n\n',
        'data: {"choices":[{"delta":{"content":"<reas"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"oning>internal chain</reas"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"oning>\\nFinal answer with <think>tag</think>"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    async () => {
      let content = '';
      let reasoning = '';
      const res = await streamAiChat({
        profile: makeTestProfile(),
        useCorsProxy: false,
        systemPrompt: 'sys',
        messages: [{ role: 'user', content: 'hi' }],
        onToken: (d) => {
          content += d;
        },
        onReasoningToken: (d) => {
          reasoning += d;
        },
      });
      assert.equal(reasoning, 'internal chain');
      assert.equal(content, 'Final answer with <think>tag</think>');
      assert.equal(res.reasoning, 'internal chain');
      assert.equal(res.content, 'Final answer with <think>tag</think>');
      assert.ok((res.telemetry?.ttftMs ?? 0) >= 1);
      assert.ok((res.telemetry?.thinkingMs ?? 0) >= 1);
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. Deterministic classifyAiError (including OpenRouter 402 parsing) & Secret Redaction
// ─────────────────────────────────────────────────────────────────────────────

test('8. classifyAiError deterministic mapping & secret redaction', () => {
  const or402 = classifyAiError(
    new AiClientError('Payment required', {
      status: 402,
      rawDetail:
        'This request requires more credits, or fewer max_tokens. You requested up to 8192 tokens, but can only afford 2048.',
    }),
  );
  assert.equal(or402.category, 'quota');
  assert.equal(or402.retryable, false);
  assert.equal(or402.suggestOpenSettings, true);
  assert.ok(or402.detail.includes('8192'));
  assert.ok(or402.detail.includes('2048'));

  assert.equal(classifyAiError(new AiClientError('bad key', { status: 401 })).category, 'auth');
  assert.equal(classifyAiError(new AiClientError('slow down', { status: 429 })).category, 'rate_limit');
  assert.equal(classifyAiError(new AiClientError('slow down', { status: 429 })).retryable, true);
  assert.equal(classifyAiError(new AiClientError('not found', { status: 404 })).category, 'model');
  assert.equal(
    classifyAiError(
      new AiClientError('Bad request', {
        status: 400,
        rawDetail: 'This model maximum context length is 128000 tokens.',
      }),
    ).category,
    'context_length',
  );
  assert.equal(classifyAiError(new AiClientError('bad param', { status: 400 })).category, 'bad_request');
  assert.equal(classifyAiError(new AiClientError('server down', { status: 502 })).category, 'server');
  assert.equal(classifyAiError(new AiClientError('server down', { status: 502 })).retryable, true);
  assert.equal(
    classifyAiError(new AiClientError('Failed to fetch', { isCorsLikely: true }), {
      proxyActive: false,
    }).category,
    'cors',
  );
  assert.equal(
    classifyAiError(new AiClientError('请求超时', { category: 'network' })).retryable,
    true,
  );
  assert.equal(classifyAiError(new AiClientError('已停止', { isAbort: true })).category, 'abort');

  // Custom header token redaction
  const redacted = redactSecrets('Header X-Secret=MY_CUSTOM_HEADER_SECRET_99 failed', [
    'MY_CUSTOM_HEADER_SECRET_99',
  ]);
  assert.equal(redacted.includes('MY_CUSTOM_HEADER_SECRET_99'), false);
  assert.ok(redacted.includes('[REDACTED]'));
});

// ─────────────────────────────────────────────────────────────────────────────
// 9. fetchProviderModels & checkProfileKeysHealth
// ─────────────────────────────────────────────────────────────────────────────

test('9. fetchProviderModels (OpenAI/Anthropic/Gemini/Ollama) & checkProfileKeysHealth partial status', async () => {
  // 9a. OpenAI models
  await withMockFetch(
    (url) => {
      assert.equal(String(url), 'https://api.openai.com/v1/models');
      return makeJsonResponse({
        data: [
          { id: 'gpt-4o-mini' },
          { id: 'o3-mini' },
          { id: 'gpt-4o-mini' }, // duplicate
        ],
      });
    },
    async () => {
      const res = await fetchProviderModels({
        profile: makeTestProfile({ baseUrl: 'https://api.openai.com', provider: 'openai-compatible' }),
      });
      assert.equal(res.ok, true);
      assert.equal(res.models.length, 2);
      assert.ok(res.models.some((m) => m.id === 'o3-mini' && m.capabilities?.includes('reasoning')));
    },
  );

  // 9b. Anthropic models
  await withMockFetch(
    (url, init) => {
      assert.equal(String(url), 'https://api.anthropic.com/v1/models');
      const h = (init?.headers ?? {}) as Record<string, string>;
      assert.equal(h['anthropic-version'], '2023-06-01');
      assert.ok(h['x-api-key']);
      return makeJsonResponse({
        data: [{ id: 'claude-3-7-sonnet-20250219', display_name: 'Claude 3.7 Sonnet' }],
      });
    },
    async () => {
      const res = await fetchProviderModels({
        profile: makeTestProfile({
          provider: 'anthropic',
          baseUrl: 'https://api.anthropic.com',
          model: 'claude-3-7-sonnet-20250219',
        }),
      });
      assert.equal(res.ok, true);
      assert.equal(res.models[0].id, 'claude-3-7-sonnet-20250219');
      assert.equal(res.models[0].name, 'Claude 3.7 Sonnet');
    },
  );

  // 9c. Gemini models (strips models/ prefix and filters non-generateContent)
  await withMockFetch(
    (url, init) => {
      assert.equal(String(url), 'https://generativelanguage.googleapis.com/v1beta/models');
      const h = (init?.headers ?? {}) as Record<string, string>;
      assert.ok(h['x-goog-api-key']);
      return makeJsonResponse({
        models: [
          {
            name: 'models/gemini-2.5-flash',
            displayName: 'Gemini 2.5 Flash',
            supportedGenerationMethods: ['generateContent'],
          },
          {
            name: 'models/text-embedding-004',
            displayName: 'Text Embedding',
            supportedGenerationMethods: ['embedContent'],
          },
        ],
      });
    },
    async () => {
      const res = await fetchProviderModels({
        profile: makeTestProfile({
          provider: 'gemini',
          baseUrl: 'https://generativelanguage.googleapis.com',
          model: 'gemini-2.5-flash',
        }),
      });
      assert.equal(res.ok, true);
      assert.deepEqual(
        res.models.map((m) => m.id),
        ['gemini-2.5-flash'],
      );
    },
  );

  // 9d. Ollama /api/tags fallback
  const ollamaCalls: string[] = [];
  await withMockFetch(
    (url) => {
      const u = String(url);
      ollamaCalls.push(u);
      if (u.endsWith('/v1/models')) {
        return makeJsonResponse({ error: 'not found' }, 404);
      }
      return makeJsonResponse({
        models: [{ name: 'qwen2.5:7b' }, { name: 'deepseek-r1:8b' }],
      });
    },
    async () => {
      const ollama = createProfileFromPreset(AI_PRESET_TEMPLATES.find((p) => p.key === 'ollama')!);
      const res = await fetchProviderModels({ profile: ollama });
      assert.equal(res.ok, true);
      assert.equal(ollamaCalls.length, 2);
      assert.ok(ollamaCalls[1].endsWith('/api/tags'));
      assert.equal(res.models.length, 2);
    },
  );

  // 9e. checkProfileKeysHealth reports partial status cleanly
  const multiKeyProf = makeTestProfile({
    apiKeys: [
      { id: 'k-ok', key: 'sk-valid-key-1111111111', label: '主 Key', enabled: true },
      { id: 'k-bad', key: 'sk-invalid-key-22222222', label: '失效 Key', enabled: true },
      { id: 'k-off', key: 'sk-disabled-key-3333333', label: '已禁用', enabled: false },
    ],
  });

  await withMockFetch(
    (_url, init) => {
      const auth = ((init?.headers ?? {}) as Record<string, string>)['Authorization'] ?? '';
      if (auth.includes('sk-invalid-key')) {
        return makeJsonResponse({ error: { message: 'Invalid key' } }, 401);
      }
      return makeSseResponse([
        'data: {"choices":[{"delta":{"content":"OK"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    },
    async () => {
      const summary = await checkProfileKeysHealth({ profile: multiKeyProf });
      assert.equal(summary.status, 'partial');
      assert.equal(summary.passedCount, 1);
      assert.equal(summary.totalCount, 2);
      assert.ok(summary.minLatencyMs != null && summary.minLatencyMs >= 1);
      const okItem = summary.results.find((r) => r.keyId === 'k-ok');
      const badItem = summary.results.find((r) => r.keyId === 'k-bad');
      assert.equal(okItem?.ok, true);
      assert.equal(badItem?.ok, false);
      assert.equal(badItem?.category, 'auth');
    },
  );

  // 9f. Proxy 405 hint during fetchProviderModels
  const origWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window: unknown }).window = {
    location: { protocol: 'https:' },
  };
  try {
    await withMockFetch(
      (url, init) => {
        assert.equal(String(url), '/api/ai-proxy');
        assert.equal(init?.method, 'POST');
        const body = JSON.parse(String(init?.body ?? '{}')) as { method?: string; url?: string };
        assert.equal(body.method, 'GET');
        assert.equal(body.url, 'https://api.openai.com/v1/models');
        return new Response('Method Not Allowed', { status: 405 });
      },
      async () => {
        const res = await fetchProviderModels({
          profile: makeTestProfile({ baseUrl: 'https://api.openai.com/v1' }),
          useCorsProxy: true,
        });
        assert.equal(res.ok, false);
        assert.ok(res.message.includes('405'));
      },
    );
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window: unknown }).window = origWindow;
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 10. DB Non-Breaking Turn Extensions & Clear-Context Divider History Slicing
// ─────────────────────────────────────────────────────────────────────────────

test('10. db & ai-store: context_divider, telemetry, errorInfo normalization & buildHistoryWindow slicing', () => {
  const msgs: AiTurnMessage[] = [
    {
      id: 'u1',
      role: 'user',
      content: 'Old question before reset',
      createdAt: 100,
    },
    {
      id: 'a1',
      role: 'assistant',
      content: 'Old answer before reset',
      modelName: 'gpt-4o-mini',
      providerLabel: 'OpenAI Chat',
      citedConcepts: [{ conceptId: 'c-old', titleZh: '旧概念', titleEn: 'Old', moduleId: 'm1' }],
      telemetry: {
        ttftMs: 120,
        totalMs: 680,
        thinkingMs: null,
        outputChars: 23,
        estimatedOutputTokens: 7,
        tokensPerSec: 12.5,
        usedFallback: false,
        usedKeyLabel: '默认 Key',
      },
      createdAt: 110,
    },
    {
      id: 'div-1',
      role: 'assistant',
      kind: 'context_divider',
      content: '上下文已清除',
      createdAt: 120,
    },
    {
      id: 'u2',
      role: 'user',
      content: 'Fresh question after divider',
      frozenModelPayload: '<turn_context>\nNew concept notes\n</turn_context>\n\nFresh question after divider',
      deliveredConceptIdsInPayload: ['c-new'],
      createdAt: 130,
    },
    {
      id: 'a2-err',
      role: 'assistant',
      content: '',
      errorInfo: {
        category: 'quota',
        title: '额度不足',
        detail: '余额不足',
        status: 402,
        suggestOpenSettings: true,
      },
      createdAt: 140,
    },
    {
      id: 'a2',
      role: 'assistant',
      content: 'Fresh answer after divider',
      citedConcepts: [
        { conceptId: 'c-new', titleZh: '新概念', titleEn: 'New', moduleId: 'm2' },
        { conceptId: 'c-passive-only', titleZh: '被动关联', titleEn: 'Passive', moduleId: 'm2' },
      ],
      createdAt: 150,
    },
  ];

  const normalized = normalizeAiThreadRecord({
    id: 'thr-v4',
    courseId: 'db101',
    title: 'Divider Test',
    messages: msgs as AiMessageRecord[],
    messageCount: msgs.length,
    createdAt: 100,
    updatedAt: 150,
  });
  assert.ok(normalized);
  assert.equal(normalized.messages[1].modelName, 'gpt-4o-mini');
  assert.equal(normalized.messages[1].providerLabel, 'OpenAI Chat');
  assert.equal(normalized.messages[1].telemetry?.ttftMs, 120);
  assert.equal(normalized.messages[2].kind, 'context_divider');
  assert.equal(normalized.messages[4].errorInfo?.category, 'quota');

  // v4.7 B7: Append-Only history window replays frozenModelPayload verbatim and aggregates
  // deliveredConceptIds strictly from user.deliveredConceptIdsInPayload (never guessing from assistant.citedConcepts).
  const win = buildHistoryWindow(normalized.messages, 'standard');
  assert.deepEqual(win.historyMessages, [
    {
      role: 'user',
      content: '<turn_context>\nNew concept notes\n</turn_context>\n\nFresh question after divider',
    },
    { role: 'assistant', content: 'Fresh answer after divider' },
  ]);
  assert.deepEqual(win.deliveredConceptIds, ['c-new']);
  assert.equal(win.droppedTurnCount, 0);

  // Exceeding legacy 5600-char budget must still preserve all turns after divider (strictly Append-Only)
  const longFollowUps: AiMessageRecord[] = [
    ...normalized.messages,
    {
      id: 'u3',
      role: 'user',
      content: 'Follow-up turn',
      frozenModelPayload: `<turn_context>${'A'.repeat(6200)}</turn_context>\n\nFollow-up turn`,
      deliveredConceptIdsInPayload: ['c-long'],
      createdAt: 160,
    },
    {
      id: 'a3',
      role: 'assistant',
      content: 'Detailed follow-up answer',
      createdAt: 170,
    },
  ];
  const longWin = buildHistoryWindow(longFollowUps, 'compact');
  assert.equal(longWin.droppedTurnCount, 0);
  assert.equal(longWin.historyTurnsKept, 2);
  assert.equal(longWin.historyMessages.length, 4);
  assert.deepEqual(longWin.deliveredConceptIds, ['c-new', 'c-long']);
});

// ─────────────────────────────────────────────────────────────────────────────
// 11. Concept Filter Multi-Select Mastery Levels (`mode: 'levels'`) & Backward Compat
// ─────────────────────────────────────────────────────────────────────────────

test('11. concept-filter: mode=levels multi-select, includeUnassessed, disjunctive counts & comparator compat', () => {
  const items: Record<
    string,
    {
      status: MasteryStatus;
      flag: FlagColor | null;
      priority: Priority;
      note: string;
      cols: string[];
      wrong: boolean;
      due: boolean;
    }
  > = {
    c1: { status: 'level_1', flag: 'red', priority: 'core', note: '', cols: [], wrong: true, due: true },
    c2: { status: 'level_2', flag: 'red', priority: 'core', note: '', cols: [], wrong: false, due: false },
    c3: { status: 'level_3', flag: 'blue', priority: 'important', note: 'n', cols: [], wrong: false, due: false },
    c4: { status: 'level_5', flag: null, priority: 'background', note: '', cols: [], wrong: false, due: false },
    c5: { status: 'unassessed', flag: 'red', priority: 'core', note: '', cols: [], wrong: false, due: false },
  };
  const env: ConceptFilterEnv = {
    getStatus: (id) => items[id].status,
    getFlag: (id) => items[id].flag,
    getPriority: (id) => items[id].priority,
    getNote: (id) => items[id].note,
    getCollectionIds: (id) => items[id].cols,
    hasUnresolvedWrong: (id) => items[id].wrong,
    isFsrsDue: (id) => items[id].due,
  };
  const allIds = Object.keys(items);

  // Empty levels + includeUnassessed=false is inactive and normalizes to 'any'
  const emptyLevels: ConceptFilterState = {
    ...cloneConceptFilter(DEFAULT_CONCEPT_FILTER),
    mastery: {
      mode: 'levels',
      comparator: 'lte',
      level: 3,
      selectedLevels: [],
      includeUnassessed: false,
    },
  };
  assert.equal(countActiveFacets(emptyLevels), 0);
  assert.equal(isFilterActive(emptyLevels), false);
  assert.equal(allIds.filter((id) => evaluateConceptFilter(id, emptyLevels, env)).length, 5);
  assert.equal(normalizeConceptFilter(emptyLevels).mastery.mode, 'any');

  // Multi-select levels [1, 3] without unassessed
  const levels13: ConceptFilterState = normalizeConceptFilter({
    mastery: {
      mode: 'levels',
      selectedLevels: [3, 1, 3, 99], // unsorted + duplicate + out-of-range
      includeUnassessed: false,
    },
  });
  assert.equal(levels13.mastery.mode, 'levels');
  assert.deepEqual(levels13.mastery.selectedLevels, [1, 3]);
  assert.equal(countActiveFacets(levels13), 1);
  assert.deepEqual(
    allIds.filter((id) => evaluateConceptFilter(id, levels13, env)),
    ['c1', 'c3'],
  );

  // Disjunctive counts with Red Flag + levels [1, 3] (excluding unassessed -> c5 counted as hidden!)
  const redAndLevels13: ConceptFilterState = {
    ...levels13,
    flagMode: 'colors',
    flagColors: ['red'],
  };
  const counts = computeFacetCounts(allIds, redAndLevels13, env);
  assert.equal(counts.matched, 1); // only c1 (red + level_1)
  // Holding red flag, disjunctive mastery counts see c1(L1), c2(L2), c5(unassessed)
  assert.equal(counts.masteryLevels[1], 1);
  assert.equal(counts.masteryLevels[2], 1);
  assert.equal(counts.masteryLevels[3], 0);
  assert.equal(counts.unassessed, 1);
  assert.equal(counts.hiddenUnassessedCount, 1);
  // Holding levels [1, 3], disjunctive flag counts see c1(red) & c3(blue)
  assert.equal(counts.flagColors.red, 1);
  assert.equal(counts.flagColors.blue, 1);

  // Enabling includeUnassessed in levels mode includes c5 and zeros hiddenUnassessedCount
  const redAndLevels13WithUnassessed: ConceptFilterState = {
    ...redAndLevels13,
    mastery: { ...redAndLevels13.mastery, includeUnassessed: true },
  };
  assert.deepEqual(
    allIds.filter((id) => evaluateConceptFilter(id, redAndLevels13WithUnassessed, env)),
    ['c1', 'c5'],
  );
  const countsWithUnassessed = computeFacetCounts(allIds, redAndLevels13WithUnassessed, env);
  assert.equal(countsWithUnassessed.matched, 2);
  assert.equal(countsWithUnassessed.hiddenUnassessedCount, 0);

  // Unassessed-only via mode='levels' with empty selectedLevels + includeUnassessed=true
  const unassessedViaLevels: ConceptFilterState = normalizeConceptFilter({
    mastery: { mode: 'levels', selectedLevels: [], includeUnassessed: true },
  });
  assert.equal(unassessedViaLevels.mastery.mode, 'levels');
  assert.equal(countActiveFacets(unassessedViaLevels), 1);
  assert.deepEqual(
    allIds.filter((id) => evaluateConceptFilter(id, unassessedViaLevels, env)),
    ['c5'],
  );

  // Backward compatibility: comparator mode without selectedLevels works identically
  const legacyComp: ConceptFilterState = {
    ...DEFAULT_CONCEPT_FILTER,
    mastery: { mode: 'comparator', comparator: 'gte', level: 3, includeUnassessed: false },
  };
  assert.deepEqual(
    allIds.filter((id) => evaluateConceptFilter(id, legacyComp, env)),
    ['c3', 'c4'],
  );
});
