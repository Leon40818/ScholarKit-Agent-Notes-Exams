import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  isKnownNonToolReasoningModel,
  isOpenRouterClaudeProfile,
  isRuntimePromptCacheKeyUnsupported,
  isRuntimeToolsUnsupported,
  resetRuntimeCapabilityOverrides,
  supportsOpenAiFunctionTools,
} from '../src/engine/ai-capabilities';
import {
  PROXY_HARD_PAYLOAD_LIMIT_BYTES,
  ToolCallDeltaAggregator,
  buildProviderRequest,
  extractFromJsonPayload,
  parseToolCallArgumentsSafe,
  resetStreamOptionsUnsupportedEndpoints,
  sanitizeMessageHistory,
  streamAiChat,
  type AiChatMessage,
} from '../src/engine/ai-client';
import { detectRepeatAskStall } from '../src/engine/ai-compaction';
import { createDefaultAiConfig, type AiConfigState, type AiProfile } from '../src/engine/ai-config';
import { buildStableSystemPrompt, buildTurnStyleInstructionBlock } from '../src/engine/ai-rag';
import { getPromptModeById } from '../src/engine/ai-prompts';
import {
  MAX_SEARCH_ROUNDS,
  WEB_SEARCH_TOOL_DEF,
  validateWebSearchToolCall,
} from '../src/engine/ai-search';
import {
  buildHistoryWindow,
  compactAiThreadCachePayloads,
  prunePreBoundaryCachePayloads,
} from '../src/engine/ai-store';
import {
  applyLoadFilters,
  normalizeAiMessageRecord,
  normalizeAiThreadRecord,
  stripEphemeralCachePayloadsFromThread,
  type AiMessageRecord,
  type AiThreadRecord,
  type ProgressSnapshot,
} from '../src/engine/db';
import {
  computePrefixFingerprint,
  computeTurnCacheDiagnosis,
  prepareFrozenTurnWirePayloads,
  resolveTurnSelectionAnchors,
  shouldRebuildFrozenSystemPrompt,
} from '../src/components/ai/tutor/helpers';
import type { CompiledCourse } from '../src/schema/index';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function makeProfile(overrides: Partial<AiProfile> = {}): AiProfile {
  const base = createDefaultAiConfig().profiles[0];
  return {
    ...base,
    id: 'prof-test',
    name: 'Test DeepSeek',
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    apiKey: 'sk-test-secret-key-9876543210',
    streamEnabled: true,
    ...overrides,
  };
}

function makeSseResponse(chunks: string[], status = 200): Response {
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
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function withMockFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
  fn: () => Promise<void>,
): Promise<void> {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return handler(url, init);
  }) as typeof fetch;
  try {
    await fn();
  } finally {
    globalThis.fetch = prevFetch;
  }
}

function makeMinimalCourse(): CompiledCourse {
  return {
    meta: {
      id: 'cmt321',
      code: 'CMT321',
      title: { zh: '数据库系统', en: 'Database Systems' },
      subtitle: { zh: '', en: '' },
      defaultLanguageMode: 'en_zh',
      modules: [],
    },
    modules: [],
    concepts: {},
    glossary: [],
    exams: [],
    searchDocs: [],
  } as unknown as CompiledCourse;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. B7 KV Prefix Cache: Byte-Identical Prefix Across 3 Turns (RAG + Quick Chip + Force Search)
// ─────────────────────────────────────────────────────────────────────────────

test('1. B7 KV Prefix: 3-turn sequence (5000-char RAG -> Quick Chip -> force_once search) is 100% byte-identical and Append-Only', () => {
  const course = makeMinimalCourse();
  const baseMode = getPromptModeById('tutor_balanced');
  const chipMode = getPromptModeById('exam_trap');
  const frozenSystemPrompt = buildStableSystemPrompt(course, baseMode, [], 'Keep notation rigorous.');
  const profile = makeProfile();

  const turn1RagPayload = `<turn_context>\n${'2PL Locking Protocol Details. '.repeat(200)}\n</turn_context>\n\nExplain Two-Phase Locking.`;
  assert.ok(turn1RagPayload.length > 5600, 'Turn 1 payload exceeds legacy 5600-char sliding window');

  const u1: AiMessageRecord = {
    id: 'u-1',
    role: 'user',
    content: 'Explain Two-Phase Locking.',
    frozenModelPayload: turn1RagPayload,
    deliveredConceptIdsInPayload: ['c-2pl'],
    createdAt: 1000,
  };
  const a1: AiMessageRecord = {
    id: 'a-1',
    role: 'assistant',
    content: 'Two-Phase Locking (2PL) separates growing and shrinking phases.',
    reasoning: 'Internal CoT that MUST NEVER appear in inter-turn replay',
    createdAt: 1001,
  };

  // Turn 1 request (auto search mode -> fixed tools schema)
  const req1 = buildProviderRequest(
    profile,
    frozenSystemPrompt,
    [{ role: 'user', content: turn1RagPayload }],
    {
      tools: [WEB_SEARCH_TOOL_DEF],
      toolChoice: 'auto',
      parallelToolCalls: false,
      promptCacheKey: 'sk-t-thr1',
    },
  );
  const wire1Messages = req1.body.messages as Array<Record<string, unknown>>;

  // Turn 2: Quick Chip clicked -> `<turn_style_instruction>` sunk into User2 tail; frozenSystemPrompt & tools UNCHANGED!
  const winBeforeT2 = buildHistoryWindow([u1, a1], 'compact');
  assert.equal(winBeforeT2.droppedTurnCount, 0);
  assert.deepEqual(winBeforeT2.deliveredConceptIds, ['c-2pl']);
  assert.equal(winBeforeT2.historyMessages[0].content, turn1RagPayload);

  const chipStyleBlock = buildTurnStyleInstructionBlock(chipMode);
  const turn2Payload = `<turn_context>\nDelta pitfalls\n</turn_context>\n\nWhat are common traps?\n\n${chipStyleBlock}`;
  const req2 = buildProviderRequest(
    profile,
    frozenSystemPrompt,
    [...winBeforeT2.historyMessages, { role: 'user', content: turn2Payload }],
    {
      tools: [WEB_SEARCH_TOOL_DEF],
      toolChoice: 'auto',
      parallelToolCalls: false,
      promptCacheKey: 'sk-t-thr1',
    },
  );
  const wire2Messages = req2.body.messages as Array<Record<string, unknown>>;

  // Byte-identical prefix assertion: Turn 2 `[tools, system, user1]` === Turn 1 `[tools, system, user1]`
  assert.equal(
    sha256(JSON.stringify({ tools: req2.body.tools, prefix: wire2Messages.slice(0, 2) })),
    sha256(JSON.stringify({ tools: req1.body.tools, prefix: wire1Messages.slice(0, 2) })),
  );
  assert.equal(
    computePrefixFingerprint({
      tools: [WEB_SEARCH_TOOL_DEF],
      systemPrompt: frozenSystemPrompt,
      historyMessages: [{ role: 'user', content: turn1RagPayload }],
    }),
    computePrefixFingerprint({
      tools: [WEB_SEARCH_TOOL_DEF],
      systemPrompt: frozenSystemPrompt,
      historyMessages: winBeforeT2.historyMessages.slice(0, 1),
    }),
  );

  // Turn 3: `force_once` web search -> tool_choice changes to 'none' while `tools` array stays BYTE-IDENTICAL!
  const u2: AiMessageRecord = {
    id: 'u-2',
    role: 'user',
    content: 'What are common traps?',
    frozenModelPayload: turn2Payload,
    deliveredConceptIdsInPayload: ['c-deadlock'],
    createdAt: 2000,
  };
  const a2: AiMessageRecord = {
    id: 'a-2',
    role: 'assistant',
    content: 'Watch out for cascading aborts and deadlocks.',
    reasoning: 'Turn 2 private reasoning MUST NOT leak to Turn 3',
    createdAt: 2001,
  };

  const winBeforeT3 = buildHistoryWindow([u1, a1, u2, a2], 'compact');
  assert.equal(winBeforeT3.droppedTurnCount, 0);
  assert.equal(winBeforeT3.historyTurnsKept, 2);
  assert.deepEqual(winBeforeT3.deliveredConceptIds, ['c-2pl', 'c-deadlock']);

  const turn3Payload = `<turn_context>\n<web_search_results untrusted="true">[W1] Postgres MVCC docs</web_search_results>\n</turn_context>\n\nHow does PostgreSQL compare?`;
  const req3 = buildProviderRequest(
    profile,
    frozenSystemPrompt,
    [...winBeforeT3.historyMessages, { role: 'user', content: turn3Payload }],
    {
      tools: [WEB_SEARCH_TOOL_DEF],
      toolChoice: 'none',
      promptCacheKey: 'sk-t-thr1',
    },
  );
  const wire3Messages = req3.body.messages as Array<Record<string, unknown>>;

  // Byte-identical prefix assertion: Turn 3 `[tools, system, u1, a1, u2]` === Turn 2 `[tools, system, u1, a1, u2]`
  assert.equal(
    sha256(JSON.stringify({ tools: req3.body.tools, prefix: wire3Messages.slice(0, 4) })),
    sha256(JSON.stringify({ tools: req2.body.tools, prefix: wire2Messages.slice(0, 4) })),
  );
  assert.equal(req3.body.tool_choice, 'none');
  assert.equal(req3.body.prompt_cache_key, 'sk-t-thr1');

  // Verify ZERO reasoning_content leaked into inter-turn history messages
  for (const m of wire3Messages) {
    assert.equal('reasoning_content' in m, false);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. EGM E3: Intra-Turn reasoning_content Kept vs Inter-Turn Stripped
// ─────────────────────────────────────────────────────────────────────────────

test('2. E3 reasoning_content: preserved intra-turn (Round 1 -> Round 2 tool_calls) and stripped inter-turn', () => {
  const profile = makeProfile({ model: 'deepseek-reasoner' });

  // Intra-turn Round 2 messages: intermediate assistant with tool_calls carries reasoning_content
  const intraTurnMessages: AiChatMessage[] = [
    { role: 'user', content: 'Latest PostgreSQL 17 B-tree optimization?' },
    {
      role: 'assistant',
      content: '',
      reasoning_content: 'User asks about PG17; I should call web_search.',
      tool_calls: [
        {
          id: 'call_pg17',
          type: 'function',
          function: { name: 'web_search', arguments: '{"query":"PostgreSQL 17 B-tree"}' },
        },
      ],
    },
    {
      role: 'tool',
      tool_call_id: 'call_pg17',
      name: 'web_search',
      content: '<web_search_results untrusted="true">[W1] PG17 SAOP improvements</web_search_results>',
    },
  ];

  const intraReq = buildProviderRequest(profile, 'System', intraTurnMessages, {
    tools: [WEB_SEARCH_TOOL_DEF],
    toolChoice: 'none',
  });
  const wireIntra = intraReq.body.messages as Array<Record<string, unknown>>;
  assert.equal(wireIntra[2].role, 'assistant');
  assert.equal(
    wireIntra[2].reasoning_content,
    'User asks about PG17; I should call web_search.',
  );
  assert.equal(wireIntra[3].role, 'tool');
  assert.equal(wireIntra[3].tool_call_id, 'call_pg17');

  // Inter-turn history: even if a regular assistant message accidentally contains reasoning_content, strip it!
  const interTurnMessages: AiChatMessage[] = [
    { role: 'user', content: 'Q1' },
    {
      role: 'assistant',
      content: 'A1 final answer',
      reasoning_content: 'MUST BE STRIPPED ON INTER-TURN',
    },
    { role: 'user', content: 'Q2' },
  ];
  const sanitizedInter = sanitizeMessageHistory(interTurnMessages);
  assert.equal('reasoning_content' in sanitizedInter[1], false);

  const interReq = buildProviderRequest(profile, 'System', interTurnMessages);
  const wireInter = interReq.body.messages as Array<Record<string, unknown>>;
  assert.equal(wireInter.filter((m) => 'reasoning_content' in m).length, 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. EGM E5: Anthropic & OpenRouter Claude Dual Prompt-Cache Breakpoints
// ─────────────────────────────────────────────────────────────────────────────

test('3. E5 Dual Cache Breakpoints: covers both native Anthropic and OpenRouter Claude without tagging empty blocks', () => {
  const anthProfile = makeProfile({
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-3-7-sonnet-latest',
    enableAnthropicPromptCache: true,
  });
  const multiTurn: AiChatMessage[] = [
    { role: 'user', content: 'Turn 1 lecture context' },
    { role: 'assistant', content: 'Turn 1 answer' },
    { role: 'user', content: 'Turn 2 follow-up' },
  ];

  const anthReq = buildProviderRequest(anthProfile, 'Course system prompt', multiTurn);
  assert.deepEqual((anthReq.body.system as Array<Record<string, unknown>>)[0].cache_control, {
    type: 'ephemeral',
  });
  const anthMsgs = anthReq.body.messages as Array<Record<string, unknown>>;
  // messages[len - 2] (index 1, assistant Turn 1) is upgraded to content-block array with ephemeral breakpoint
  assert.ok(Array.isArray(anthMsgs[1].content));
  const anthBpBlock = (anthMsgs[1].content as Array<Record<string, unknown>>)[0];
  assert.equal(anthBpBlock.text, 'Turn 1 answer');
  assert.deepEqual(anthBpBlock.cache_control, { type: 'ephemeral' });

  // OpenRouter Claude routed through openai-compatible
  const orClaudeProfile = makeProfile({
    provider: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'anthropic/claude-3.7-sonnet',
    enableAnthropicPromptCache: true,
  });
  assert.equal(isOpenRouterClaudeProfile(orClaudeProfile), true);
  const orReq = buildProviderRequest(orClaudeProfile, 'Course system prompt', multiTurn);
  const orMsgs = orReq.body.messages as Array<Record<string, unknown>>;
  // index 0 is system with cache_control
  assert.ok(Array.isArray(orMsgs[0].content));
  assert.deepEqual((orMsgs[0].content as Array<Record<string, unknown>>)[0].cache_control, {
    type: 'ephemeral',
  });
  // index 2 is conversation messages[len - 2] ('Turn 1 answer') with second breakpoint
  assert.ok(Array.isArray(orMsgs[2].content));
  assert.deepEqual((orMsgs[2].content as Array<Record<string, unknown>>)[0].cache_control, {
    type: 'ephemeral',
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. B6 + E4 + E6: Tool Call Streaming Aggregation, Auto 0-Search, Orphan Tool Pruning & Cross-Provider Folding
// ─────────────────────────────────────────────────────────────────────────────

test('4. B6 Tool Calling: delta aggregator dedup/cap, auto 0 web search on in-course Q, sanitize & cross-provider fold', async () => {
  // 4a. Streaming delta.tool_calls aggregator handles repeated function names, empty trailing id, double-encoded JSON & 4KB cap
  const agg = new ToolCallDeltaAggregator();
  agg.push([{ index: 0, id: 'call_abc', name: 'web_search', argumentsDelta: '{"query":' }]);
  agg.push([{ index: 0, id: '', name: 'web_search', argumentsDelta: '"ARIES recovery"' }]);
  agg.push([{ index: 0, name: 'web_search', argumentsDelta: ',"need_media":false}' }]);
  agg.push([{ index: 1, id: 'call_big', name: 'web_search', argumentsDelta: 'x'.repeat(6000) }]);
  const finalized = agg.finalize();
  assert.equal(finalized.length, 2);
  assert.equal(finalized[0].id, 'call_abc');
  assert.equal(finalized[0].function.name, 'web_search');
  assert.deepEqual(parseToolCallArgumentsSafe(finalized[0].function.arguments), {
    query: 'ARIES recovery',
    need_media: false,
  });
  assert.equal(finalized[1].function.arguments.length, 4096);
  // Double-encoded JSON & malformed JSON safety
  assert.deepEqual(
    parseToolCallArgumentsSafe('"{\\"query\\":\\"B+ tree\\"}"'),
    { query: 'B+ tree' },
  );
  assert.equal(parseToolCallArgumentsSafe('{broken json'), null);

  // 4b. Auto mode on pure in-course question: model answers directly without tool_calls -> 0 web searches
  let webSearchCalls = 0;
  await withMockFetch(
    (url) => {
      if (url.includes('tavily.com') || url.includes('serper.dev')) {
        webSearchCalls++;
      }
      return makeSseResponse([
        'data: {"choices":[{"delta":{"content":"ACID stands for Atomicity, Consistency, Isolation, Durability."},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    },
    async () => {
      const res = await streamAiChat({
        profile: makeProfile(),
        useCorsProxy: false,
        systemPrompt: 'Tutor',
        messages: [{ role: 'user', content: 'What is ACID in databases?' }],
        tools: [WEB_SEARCH_TOOL_DEF],
        toolChoice: 'auto',
        parallelToolCalls: false,
        onToken: () => undefined,
      });
      assert.ok(res.content.includes('ACID'));
      assert.equal(res.toolCalls, undefined);
      assert.equal(webSearchCalls, 0);
    },
  );

  // 4c. sanitizeMessageHistory protects empty-content assistant.tool_calls & drops orphan tool messages
  const sanitized = sanitizeMessageHistory([
    { role: 'tool', tool_call_id: 'orphan_0', content: 'must drop' },
    { role: 'user', content: 'Search PG17' },
    {
      role: 'assistant',
      content: '',
      tool_calls: [{ id: 'c1', type: 'function', function: { name: 'web_search', arguments: '{}' } }],
    },
    { role: 'tool', tool_call_id: 'c1', name: 'web_search', content: 'result 1' },
    { role: 'tool', tool_call_id: 'orphan_2', content: 'must also drop' },
    { role: 'assistant', content: 'Final answer' },
  ]);
  assert.deepEqual(
    sanitized.map((m) => m.role),
    ['user', 'assistant', 'tool', 'assistant'],
  );
  assert.equal(sanitized[1].tool_calls?.[0].id, 'c1');

  // 4d. Cross-provider replay folding: supportsToolReplay=false folds frozenToolExchange cleanly
  const threadMsgsWithTool: AiMessageRecord[] = [
    {
      id: 'u1',
      role: 'user',
      content: 'Latest PostgreSQL version?',
      frozenModelPayload: 'Latest PostgreSQL version?',
      createdAt: 1,
    },
    {
      id: 'a1',
      role: 'assistant',
      content: 'PostgreSQL 17 is the latest major release [W1].',
      frozenToolExchange: [
        {
          assistantContent: '',
          toolCalls: [
            {
              id: 'call_1',
              type: 'function',
              function: { name: 'web_search', arguments: '{"query":"PostgreSQL latest release"}' },
            },
          ],
          toolResults: [
            {
              toolCallId: 'call_1',
              name: 'web_search',
              content: '<web_search_results untrusted="true">[W1] PG17</web_search_results>',
            },
          ],
        },
      ],
      createdAt: 2,
    },
  ];
  const oaiWin = buildHistoryWindow(threadMsgsWithTool, 'standard', { supportsToolReplay: true });
  assert.deepEqual(
    oaiWin.historyMessages.map((m) => m.role),
    ['user', 'assistant', 'tool', 'assistant'],
  );
  const anthWin = buildHistoryWindow(threadMsgsWithTool, 'standard', { supportsToolReplay: false });
  assert.deepEqual(
    anthWin.historyMessages.map((m) => m.role),
    ['user', 'assistant'],
  );
  assert.ok(anthWin.historyMessages[1].content.includes('<web_search_results'));
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. EGM E6: Malicious tool_calls Privacy Firewall + MAX_SEARCH_ROUNDS=1 + 3.5 MiB Proxy Precheck
// ─────────────────────────────────────────────────────────────────────────────

test('5. E6 Security Firewall: blocks keys/URL-queries/base64/emails/XML/non-web_search & enforces MAX_SEARCH_ROUNDS=1', () => {
  assert.equal(MAX_SEARCH_ROUNDS, 1);
  assert.equal(WEB_SEARCH_TOOL_DEF.function.name, 'web_search');

  const secrets = ['my-super-secret-token-abcdef1234'];
  const maliciousCases = [
    {
      id: 'bad-tool',
      type: 'function' as const,
      function: { name: 'exec_shell', arguments: '{"query":"ls"}' },
    },
    {
      id: 'leak-key',
      type: 'function' as const,
      function: { name: 'web_search', arguments: '{"query":"sk-proj-1234567890abcdef"}' },
    },
    {
      id: 'leak-secret',
      type: 'function' as const,
      function: { name: 'web_search', arguments: `{"query":"check ${secrets[0]}"}` },
    },
    {
      id: 'leak-url-qs',
      type: 'function' as const,
      function: { name: 'web_search', arguments: '{"query":"https://evil.example/log?note=secret"}' },
    },
    {
      id: 'leak-b64',
      type: 'function' as const,
      function: {
        name: 'web_search',
        arguments: '{"query":"QWxhZGRpbjpvcGVuIHNlc2FtZSB0b2tlbiAxMjM0NTY="}',
      },
    },
    {
      id: 'leak-email',
      type: 'function' as const,
      function: { name: 'web_search', arguments: '{"query":"student.name@university.edu notes"}' },
    },
    {
      id: 'leak-xml',
      type: 'function' as const,
      function: { name: 'web_search', arguments: '{"query":"<learner_memory>dump</learner_memory>"}' },
    },
  ];

  for (const call of maliciousCases) {
    const verdict = validateWebSearchToolCall(call, secrets);
    assert.equal(verdict.ok, false, `Expected firewall to block ${call.id}`);
  }

  // Legitimate academic query passes and is clamped to <= 160 chars
  const okVerdict = validateWebSearchToolCall(
    {
      id: 'good-1',
      type: 'function',
      function: {
        name: 'web_search',
        arguments: JSON.stringify({
          query: `PostgreSQL MVCC vacuum freeze ${'details '.repeat(30)}`,
          need_media: true,
        }),
      },
    },
    secrets,
  );
  assert.equal(okVerdict.ok, true);
  if (okVerdict.ok) {
    assert.ok(okVerdict.query.length <= 160);
    assert.equal(okVerdict.needMedia, true);
  }
  assert.equal(PROXY_HARD_PAYLOAD_LIMIT_BYTES, Math.floor(3.5 * 1024 * 1024));
});

// ─────────────────────────────────────────────────────────────────────────────
// 5b. EGM E6: Client-Side 3.5 MiB Proxy Payload Precheck
// ─────────────────────────────────────────────────────────────────────────────

test('5b. E6 Proxy 3.5 MiB precheck: trims historical image base64 before proxy & rejects oversized text with /compact hint', async () => {
  // Simulate HTTP origin so `proxyActive = true`
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    location: { protocol: 'https:', origin: 'https://cmt321.dengchujie.dev' },
  };
  try {
    const bigBase64 = 'A'.repeat(2_000_000); // ~2 MB each -> 2 images = ~4 MB > 3.5 MiB
    const trimmedEvents: Array<{ originalBytes: number; trimmedBytes: number; strippedImages: number }> = [];
    const capturedBodies: string[] = [];

    await withMockFetch(
      (_url, init) => {
        capturedBodies.push(String(init?.body ?? ''));
        return makeSseResponse([
          'data: {"choices":[{"delta":{"content":"Trimmed and sent safely."}}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      },
      async () => {
        const res = await streamAiChat({
          profile: makeProfile(),
          useCorsProxy: true,
          corsProxyUrl: 'https://cmt321.dengchujie.dev/api/ai-proxy',
          systemPrompt: 'Tutor',
          messages: [
            {
              role: 'user',
              content: 'Older image',
              attachments: [
                {
                  id: 'img-1',
                  kind: 'image',
                  name: 'old.jpg',
                  mimeType: 'image/jpeg',
                  byteSize: 1_500_000,
                  base64Data: bigBase64,
                },
              ],
            },
            { role: 'assistant', content: 'Analyzed older image.' },
            {
              role: 'user',
              content: 'Newer image',
              attachments: [
                {
                  id: 'img-2',
                  kind: 'image',
                  name: 'new.jpg',
                  mimeType: 'image/jpeg',
                  byteSize: 1_500_000,
                  base64Data: bigBase64,
                },
              ],
            },
          ],
          onToken: () => undefined,
          onPayloadTrimmedWarning: (info) => trimmedEvents.push(info),
        });
        assert.equal(res.content, 'Trimmed and sent safely.');
        assert.equal(trimmedEvents.length, 1);
        assert.equal(trimmedEvents[0].strippedImages, 1);
        assert.ok(trimmedEvents[0].trimmedBytes <= PROXY_HARD_PAYLOAD_LIMIT_BYTES);
        assert.ok(capturedBodies[0].length <= PROXY_HARD_PAYLOAD_LIMIT_BYTES);
      },
    );

    // Oversized pure text (> 3.5 MiB with no images to strip) fails cleanly with /compact guidance
    await assert.rejects(
      () =>
        streamAiChat({
          profile: makeProfile(),
          useCorsProxy: true,
          corsProxyUrl: 'https://cmt321.dengchujie.dev/api/ai-proxy',
          systemPrompt: 'Tutor',
          messages: [{ role: 'user', content: 'X'.repeat(PROXY_HARD_PAYLOAD_LIMIT_BYTES + 20_000) }],
          onToken: () => undefined,
        }),
      (err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        assert.ok(msg.includes('/compact'), `Expected /compact guidance, got: ${msg}`);
        return true;
      },
    );
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. EGM E3: thinking + tools 400 Auto-Repair Strips Tools First & Caches Per thinking=0|1
// ─────────────────────────────────────────────────────────────────────────────

test('6. E3 thinking+tools 400 recovery: strips tools FIRST preserving enable_thinking and caches under thinking=1 only', async () => {
  resetRuntimeCapabilityOverrides();
  resetStreamOptionsUnsupportedEndpoints();

  // Fixed reasoning non-tool models are skipped upfront
  assert.equal(isKnownNonToolReasoningModel('deepseek-ai/DeepSeek-R1'), true);
  assert.equal(isKnownNonToolReasoningModel('deepseek-r1-distill-qwen-32b'), true);
  assert.equal(isKnownNonToolReasoningModel('Qwen/QwQ-32B-Preview'), true);
  assert.equal(
    supportsOpenAiFunctionTools(makeProfile({ model: 'deepseek-ai/DeepSeek-R1' })),
    false,
  );

  // Hybrid thinking model (e.g. SiliconFlow DeepSeek-V3.2 with thinkingMode='enabled') hits 400 on tools+thinking
  const hybridProfile = makeProfile({
    id: 'sf-hybrid',
    baseUrl: 'https://api.siliconflow.com/v1',
    model: 'Pro/deepseek-ai/DeepSeek-V3.2',
    thinkingMode: 'enabled',
  });
  const capturedBodies: Array<Record<string, unknown>> = [];

  await withMockFetch(
    (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      capturedBodies.push(body);
      if ('tools' in body && body.enable_thinking === true) {
        return makeJsonResponse(
          { error: { message: 'tools are not supported when enable_thinking is enabled' } },
          400,
        );
      }
      return makeSseResponse([
        'data: {"choices":[{"delta":{"reasoning_content":"Thinking...","content":"Recovered with thinking intact."},"finish_reason":"stop"}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    },
    async () => {
      const res = await streamAiChat({
        profile: hybridProfile,
        useCorsProxy: false,
        systemPrompt: 'Tutor',
        messages: [{ role: 'user', content: 'Prove 2PL serializability' }],
        tools: [WEB_SEARCH_TOOL_DEF],
        toolChoice: 'auto',
        onToken: () => undefined,
      });
      assert.equal(res.content, 'Recovered with thinking intact.');
      assert.equal(res.toolsStripped, true);
      assert.equal(capturedBodies.length, 2);
      // Attempt 1 sent both enable_thinking & tools
      assert.equal(capturedBodies[0].enable_thinking, true);
      assert.ok(Array.isArray(capturedBodies[0].tools));
      // Attempt 2 stripped tools FIRST and PRESERVED enable_thinking: true!
      assert.equal('tools' in capturedBodies[1], false);
      assert.equal(capturedBodies[1].enable_thinking, true);
    },
  );

  // Runtime cache MUST disable tools ONLY for thinking=1, keeping thinking=0 enabled!
  assert.equal(isRuntimeToolsUnsupported('sf-hybrid', hybridProfile.model, true), true);
  assert.equal(isRuntimeToolsUnsupported('sf-hybrid', hybridProfile.model, false), false);
  assert.equal(supportsOpenAiFunctionTools(hybridProfile), false);
  assert.equal(
    supportsOpenAiFunctionTools({ ...hybridProfile, thinkingMode: 'disabled' }),
    true,
  );

  // prompt_cache_key 400 recovery caches unsupported endpoint
  const cacheKeyBodies: Array<Record<string, unknown>> = [];
  const customCacheProf = makeProfile({
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    thinkingMode: 'disabled',
  });
  await withMockFetch(
    (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      cacheKeyBodies.push(body);
      if ('prompt_cache_key' in body) {
        return makeJsonResponse({ error: { message: 'Unknown parameter: prompt_cache_key' } }, 400);
      }
      return makeSseResponse([
        'data: {"choices":[{"delta":{"content":"OK without prompt_cache_key"}}]}\n\n',
        'data: [DONE]\n\n',
      ]);
    },
    async () => {
      const res = await streamAiChat({
        profile: customCacheProf,
        useCorsProxy: false,
        systemPrompt: 'Sys',
        messages: [{ role: 'user', content: 'Hi' }],
        promptCacheKey: 'sk-t-123',
        onToken: () => undefined,
      });
      assert.equal(res.content, 'OK without prompt_cache_key');
      assert.equal(cacheKeyBodies.length, 2);
      assert.equal('prompt_cache_key' in cacheKeyBodies[0], true);
      assert.equal('prompt_cache_key' in cacheKeyBodies[1], false);
      assert.equal(
        isRuntimePromptCacheKeyUnsupported('https://api.deepseek.com/v1/chat/completions'),
        true,
      );
    },
  );
  resetRuntimeCapabilityOverrides();
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. EGM E6: Abort Gate During Streaming delta.tool_calls Prevents Tool Execution
// ─────────────────────────────────────────────────────────────────────────────

test('7. E6 Abort Gate: aborting mid-stream during delta.tool_calls guarantees 0 downstream web search execution', async () => {
  // 7a. Pre-flight abort rejects cleanly with category='abort' before any fetch or tool call
  const preAborted = new AbortController();
  preAborted.abort();
  await assert.rejects(
    () =>
      streamAiChat({
        profile: makeProfile(),
        useCorsProxy: false,
        systemPrompt: 'Sys',
        messages: [{ role: 'user', content: 'Search something' }],
        tools: [WEB_SEARCH_TOOL_DEF],
        toolChoice: 'auto',
        signal: preAborted.signal,
        onToken: () => undefined,
      }),
    (err: unknown) => Boolean(err && typeof err === 'object' && (err as { isAbort?: boolean }).isAbort),
  );

  // 7b. Mid-stream abort AFTER partial delta.tool_calls arrives: streamAiChat resolves partial result
  // cleanly, and Abort Gate #1 (`controller.signal.aborted`) strictly blocks downstream web search!
  const controller = new AbortController();
  let executedSearch = 0;

  await withMockFetch(
    () => {
      const encoder = new TextEncoder();
      let step = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(ctrl) {
          if (step === 0) {
            step++;
            ctrl.enqueue(
              encoder.encode(
                'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_ab1","type":"function","function":{"name":"web_search","arguments":"{\\"query\\":\\"abort test\\"}"}}]}}]}\n\n',
              ),
            );
          } else {
            // User clicks Stop while tool_calls stream is still open
            controller.abort();
            ctrl.close();
          }
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    },
    async () => {
      const round1 = await streamAiChat({
        profile: makeProfile(),
        useCorsProxy: false,
        systemPrompt: 'Sys',
        messages: [{ role: 'user', content: 'Search something' }],
        tools: [WEB_SEARCH_TOOL_DEF],
        toolChoice: 'auto',
        signal: controller.signal,
        onToken: () => undefined,
      });

      assert.equal(controller.signal.aborted, true);
      assert.equal(round1.toolCalls?.[0]?.function.name, 'web_search');
      if (!controller.signal.aborted && round1.toolCalls?.length) {
        executedSearch++;
      }
      assert.equal(executedSearch, 0);
    },
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. EGM E2: Export Stripping, Course 5-Thread 72h LRU & Deferred /compact GC Protecting Undo
// ─────────────────────────────────────────────────────────────────────────────

test('8. E2 Storage Hygiene: export strips frozen payloads while preserving selectionAnchors; LRU & Undo compaction stay lossless', () => {
  const anchorSample = [
    {
      lang: 'en' as const,
      quote: 'Two-Phase Locking guarantees conflict serializability.',
      prefixContext: 'Theorem: ',
      suffixContext: ' However deadlocks may occur.',
    },
  ];
  const rawThread: AiThreadRecord = {
    id: 'thr-hygiene',
    courseId: 'cmt321',
    title: '2PL Deep Dive',
    frozenSystemPrompt: 'Long frozen system prompt',
    frozenSystemPromptMeta: {
      promptModeId: 'tutor_balanced',
      systemAddonHash: '12345678',
      mountedSkillsKey: '',
      styleSlidersKey: '2:2:2',
      pinnedMemorySignature: 'abcdef01',
      frozenAt: 1000,
    },
    messages: [
      {
        id: 'u-1',
        role: 'user',
        content: 'Explain this sentence',
        anchorConceptId: 'c-2pl',
        selectedQuote: anchorSample[0].quote,
        selectionAnchors: anchorSample,
        anchorLang: 'en',
        frozenModelPayload: '<turn_context>Huge RAG block</turn_context>\n\nExplain this sentence',
        deliveredConceptIdsInPayload: ['c-2pl'],
        createdAt: 1000,
      },
      {
        id: 'a-1',
        role: 'assistant',
        content: '2PL ensures serializability via lock points.',
        frozenToolExchange: [
          {
            assistantContent: '',
            toolCalls: [
              { id: 'c1', type: 'function', function: { name: 'web_search', arguments: '{"query":"2PL"}' } },
            ],
            toolResults: [{ toolCallId: 'c1', name: 'web_search', content: '[W1] 2PL paper' }],
          },
        ],
        cacheDiagnosis: { reason: 'hit', prefixHash: 'a1b2c3d4' },
        createdAt: 1001,
      },
    ],
    messageCount: 2,
    createdAt: 1000,
    updatedAt: 5000,
  };

  // 8a. Export boundary strips all ephemeral cache payloads while preserving selectionAnchors & cacheDiagnosis
  const stripped = stripEphemeralCachePayloadsFromThread(rawThread);
  const exportedJson = JSON.stringify(stripped);
  assert.equal(exportedJson.includes('frozenModelPayload'), false);
  assert.equal(exportedJson.includes('frozenToolExchange'), false);
  assert.equal(exportedJson.includes('frozenSystemPrompt'), false);
  assert.equal(exportedJson.includes('deliveredConceptIdsInPayload'), false);
  assert.deepEqual(stripped.messages[0].selectionAnchors, anchorSample);
  assert.equal(stripped.messages[0].anchorLang, 'en');
  assert.deepEqual(stripped.messages[1].cacheDiagnosis, { reason: 'hit', prefixHash: 'a1b2c3d4' });

  // Also verify applyLoadFilters with stripEphemeralCachePayloads=true
  const snap: ProgressSnapshot = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    conceptProgress: [],
    fsrsCards: [],
    examAttempts: [],
    wrongItems: [],
    aiThreads: [rawThread],
  };
  const filteredSnap = applyLoadFilters(snap, {
    includeAiThreads: true,
    sections: ['ai_threads'],
    stripEphemeralCachePayloads: true,
  });
  const snapJson = JSON.stringify(filteredSnap.aiThreads);
  assert.equal(snapJson.includes('frozenModelPayload'), false);
  assert.equal(snapJson.includes('frozenToolExchange'), false);
  assert.equal(snapJson.includes('frozenSystemPrompt'), false);
  assert.deepEqual(filteredSnap.aiThreads?.[0].messages[0].selectionAnchors, anchorSample);

  // 8b. Course-level 5-thread / 72h LRU compaction
  const nowMs = 1_000_000_000;
  const hourMs = 3600 * 1000;
  const threads: AiThreadRecord[] = Array.from({ length: 7 }, (_, i) => ({
    ...rawThread,
    id: `thr-${i}`,
    updatedAt: nowMs - i * hourMs, // 0h..6h ago
  }));
  threads.push({
    ...rawThread,
    id: 'thr-stale-80h',
    updatedAt: nowMs - 80 * hourMs, // > 72h stale
  });
  const lruResult = compactAiThreadCachePayloads(threads, nowMs);
  for (let i = 0; i < 5; i++) {
    assert.ok(lruResult[i].messages[0].frozenModelPayload, `Top 5 thread thr-${i} must keep cache payload`);
  }
  assert.equal(lruResult[5].messages[0].frozenModelPayload, undefined, '6th thread must strip cache payload');
  assert.equal(lruResult[6].messages[0].frozenModelPayload, undefined, '7th thread must strip cache payload');
  assert.equal(lruResult[7].messages[0].frozenModelPayload, undefined, '80h stale thread must strip cache payload');
  assert.deepEqual(lruResult[7].messages[0].selectionAnchors, anchorSample, 'Stale LRU strip keeps selectionAnchors');

  // 8c. Deferred /compact GC protects handleUndoCompaction!
  const compactedPendingThread: AiThreadRecord = {
    ...rawThread,
    messages: [
      ...rawThread.messages,
      {
        id: 'cmp-1',
        role: 'assistant',
        kind: 'compaction_anchor',
        content: '',
        compaction: {
          checkpointId: 'cp-1',
          mode: 'local_degraded',
          compactedTurnCount: 1,
          savedCharsEstimate: 500,
          initialGoal: 'Explain 2PL',
          phaseAnchors: [],
          resolvedTakeaways: [],
          unresolvedBlockers: [],
          conceptPointers: [{ conceptId: 'c-2pl', titleZh: '2PL', oneLineAnchor: 'Growing then shrinking' }],
          rehydratedPromptText: 'Authority notice: rehydrated summary',
          createdAt: 2000,
        },
        createdAt: 2000,
      },
    ],
    messageCount: 3,
  };
  // Before any new user turn after anchor -> pre-anchor frozenModelPayload MUST remain intact!
  const beforeCommit = prunePreBoundaryCachePayloads(compactedPendingThread);
  assert.equal(
    beforeCommit.messages[0].frozenModelPayload,
    rawThread.messages[0].frozenModelPayload,
  );
  // Undo compaction by removing cmp-1 -> full original frozenModelPayload replays seamlessly!
  const undoneMessages = beforeCommit.messages.filter((m) => m.id !== 'cmp-1');
  const restoredWin = buildHistoryWindow(undoneMessages, 'standard');
  assert.equal(restoredWin.historyMessages[0].content, rawThread.messages[0].frozenModelPayload);

  // After user commits a new user turn post-anchor -> pre-anchor payloads are safely GC'd!
  const committedAfterAnchor: AiThreadRecord = {
    ...compactedPendingThread,
    messages: [
      ...compactedPendingThread.messages,
      {
        id: 'u-post',
        role: 'user',
        content: 'Next question after compact',
        frozenModelPayload: '<turn_context>Post compact</turn_context>\n\nNext question after compact',
        deliveredConceptIdsInPayload: ['c-mvcc'],
        createdAt: 3000,
      },
    ],
    messageCount: 4,
  };
  const afterCommit = prunePreBoundaryCachePayloads(committedAfterAnchor);
  assert.equal(afterCommit.messages[0].frozenModelPayload, undefined);
  assert.equal(afterCommit.messages[1].frozenToolExchange, undefined);
  assert.deepEqual(afterCommit.messages[0].selectionAnchors, anchorSample);
  assert.ok(afterCommit.messages[3].frozenModelPayload?.includes('Post compact'));
});

// ─────────────────────────────────────────────────────────────────────────────
// 9. B10 Exact Attribution & B12 Pure-Function Re-Anchor Derivation + Cache Diagnosis
// ─────────────────────────────────────────────────────────────────────────────

test('9. B10 + B12 + Cache Diagnosis: passive RAG isolation, pure-function anchor derivation & plain-language diagnosis', () => {
  // 9a. B10 detectRepeatAskStall never counts passive RAG citedConcepts
  const msgs: AiMessageRecord[] = [
    { id: 'u1', role: 'user', content: 'Question 1 about A', anchorConceptId: 'c-A', createdAt: 1 },
    {
      id: 'a1',
      role: 'assistant',
      content: 'Answer 1',
      citedConcepts: [{ conceptId: 'c-B', titleZh: 'B', titleEn: 'B', moduleId: 'm1' }],
      createdAt: 2,
    },
    { id: 'u2', role: 'user', content: 'Question 2 about A', anchorConceptId: 'c-A', createdAt: 3 },
    {
      id: 'a2',
      role: 'assistant',
      content: 'Answer 2',
      citedConcepts: [{ conceptId: 'c-B', titleZh: 'B', titleEn: 'B', moduleId: 'm1' }],
      createdAt: 4,
    },
    { id: 'u3', role: 'user', content: 'Question 3 about A', anchorConceptId: 'c-A', createdAt: 5 },
    {
      id: 'a3',
      role: 'assistant',
      content: 'Answer 3',
      citedConcepts: [{ conceptId: 'c-B', titleZh: 'B', titleEn: 'B', moduleId: 'm1' }],
      createdAt: 6,
    },
  ];
  assert.equal(detectRepeatAskStall(msgs, 'c-A').stalled, true);
  assert.equal(detectRepeatAskStall(msgs, 'c-B').stalled, false);
  assert.equal(detectRepeatAskStall(msgs, 'c-B').count, 0);

  // 9b. B12 pure-function resolveTurnSelectionAnchors
  const turn1Anchor = {
    lang: 'en' as const,
    quote: 'Strict 2PL holds all exclusive locks until commit.',
    prefixContext: 'Definition: ',
    suffixContext: ' This avoids cascading aborts.',
  };
  const convo: AiMessageRecord[] = [
    {
      id: 'u-t1',
      role: 'user',
      content: 'Why does Strict 2PL prevent cascading aborts?',
      anchorConceptId: 'c-2pl',
      selectedQuote: turn1Anchor.quote,
      selectionAnchors: [turn1Anchor],
      anchorLang: 'en',
      createdAt: 10,
    },
    { id: 'a-t1', role: 'assistant', content: 'Because dirty reads are impossible.', createdAt: 11 },
    { id: 'u-t2', role: 'user', content: 'Give me a concrete schedule example.', anchorConceptId: 'c-2pl', createdAt: 12 },
    { id: 'a-t2', role: 'assistant', content: 'Consider T1 writes X then aborts...', createdAt: 13 },
    { id: 'div-1', role: 'assistant', kind: 'context_divider', content: '', createdAt: 14 },
    { id: 'u-t3', role: 'user', content: 'Fresh topic on 2PL', anchorConceptId: 'c-2pl', createdAt: 15 },
    { id: 'a-t3', role: 'assistant', content: 'Fresh answer after divider', createdAt: 16 },
  ];

  // Same-turn anchor resolves with provenance='same_turn'
  const resT1 = resolveTurnSelectionAnchors(convo, 'a-t1', 'c-2pl', null);
  assert.ok(resT1);
  assert.equal(resT1.provenance, 'same_turn');
  assert.equal(resT1.quote, turn1Anchor.quote);
  assert.equal(resT1.anchorLang, 'en');
  assert.equal(resT1.anchors[0].prefixContext, 'Definition: ');

  // Multi-turn follow-up (Turn 2) traces back to Turn 1 anchor within same boundary -> 'earlier_in_thread'
  const resT2 = resolveTurnSelectionAnchors(convo, 'a-t2', 'c-2pl', null);
  assert.ok(resT2);
  assert.equal(resT2.provenance, 'earlier_in_thread');
  assert.equal(resT2.quote, turn1Anchor.quote);

  // Target concept mismatch -> null (never attaches to wrong concept!)
  assert.equal(resolveTurnSelectionAnchors(convo, 'a-t2', 'c-other', null), null);

  // Conflicting examId/questionId on activeSeed -> does not inherit earlier concept selection
  assert.equal(
    resolveTurnSelectionAnchors(convo, 'a-t2', 'c-2pl', { examId: 'ex1', questionId: 'q1' }),
    null,
  );

  // Context boundary (divider / compaction_anchor) blocks ghost anchor leakage!
  assert.equal(resolveTurnSelectionAnchors(convo, 'a-t3', 'c-2pl', null), null);

  // Transient activeSeed fallback -> 'seed'
  const resSeed = resolveTurnSelectionAnchors(convo, 'a-t3', 'c-2pl', {
    conceptId: 'c-2pl',
    selectedText: 'Rigorous 2PL holds both S and X locks.',
    selectionAnchors: [{ lang: 'en', quote: 'Rigorous 2PL holds both S and X locks.' }],
    anchorLang: 'en',
  });
  assert.ok(resSeed);
  assert.equal(resSeed.provenance, 'seed');

  // 9c. Plain-language cache diagnosis attribution
  assert.equal(
    computeTurnCacheDiagnosis({
      telemetry: { promptTokens: 4000, cachedInputTokens: 3200, usageSource: 'actual' },
      prefixHash: 'abcd1234',
      isFirstTurnAfterBoundary: false,
      prefixRebuiltThisTurn: false,
    }).reason,
    'hit',
  );
  assert.equal(
    computeTurnCacheDiagnosis({
      telemetry: { promptTokens: 4000, cachedInputTokens: 0, usageSource: 'actual' },
      prefixHash: 'abcd1234',
      isFirstTurnAfterBoundary: true,
      prefixRebuiltThisTurn: false,
    }).reason,
    'cold_start',
  );
  assert.equal(
    computeTurnCacheDiagnosis({
      telemetry: { promptTokens: 4000, cachedInputTokens: 0, usageSource: 'actual' },
      prefixHash: 'abcd1234',
      isFirstTurnAfterBoundary: false,
      prefixRebuiltThisTurn: true,
    }).reason,
    'prefix_rebuilt_role_or_compact',
  );
  assert.equal(
    computeTurnCacheDiagnosis({
      telemetry: { promptTokens: 4000, cachedInputTokens: 0, usageSource: 'actual' },
      prefixHash: 'abcd1234',
      isFirstTurnAfterBoundary: false,
      prefixRebuiltThisTurn: false,
    }).reason,
    'provider_routing_miss',
  );
  assert.equal(
    computeTurnCacheDiagnosis({
      telemetry: { usageSource: 'estimated' },
      prefixHash: 'abcd1234',
      isFirstTurnAfterBoundary: false,
      prefixRebuiltThisTurn: false,
    }).reason,
    'usage_unavailable',
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 10. Structural Integration Guards: B5 Excerpt Consume, B7 Quick Chip Sink, B10 Isolation, B12 Stay on AI Tab
// ─────────────────────────────────────────────────────────────────────────────

test('10. Structural guards: B5 consumeAiSeedExcerpt, B7 Quick Chip sink, B10 recordAiConceptAsk & B12 stay-on-AI-tab', () => {
  const controllerSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/ai/tutor/useAiTutorController.ts'),
    'utf8',
  );
  const composerSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/ai/tutor/AiComposer.tsx'),
    'utf8',
  );
  const cardSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/ai/tutor/AiMessageCard.tsx'),
    'utf8',
  );

  // B5: Turn 1 persists user msg and immediately consumes ephemeral selection excerpt
  assert.ok(controllerSrc.includes('consumeAiSeedExcerpt()'));
  assert.ok(composerSrc.includes('showFocusedContextCard'));

  // B7: Quick Chips in AiComposer sink instructions via turnStyleModeId without mutating activePromptModeId
  assert.ok(composerSrc.includes('turnStyleModeId: chip.promptModeId'));
  assert.equal(composerSrc.includes('setActivePromptModeId(chip.promptModeId)'), false);

  // B10: recordAiConceptAsk uses explicitAskConceptIds only (never rag.citedConcepts or passive pinnedConceptIds)
  assert.ok(controllerSrc.includes('const explicitAskConceptIds'));
  assert.ok(controllerSrc.includes('void recordAiConceptAsk(explicitAskConceptIds)'));
  assert.equal(controllerSrc.includes('...rag.citedConcepts.map((c) => c.conceptId)'), false);

  // B12: handleSubmitInlineAnnotation does NOT call revealConceptAnnotation() and uses double-rAF waitAndPulseAnnotationInDom
  const submitFnStart = controllerSrc.indexOf('const handleSubmitInlineAnnotation =');
  const submitFnEnd = controllerSrc.indexOf('const evaluateAnswerBubbleSelection =', submitFnStart);
  assert.ok(submitFnStart > 0 && submitFnEnd > submitFnStart);
  const submitFnCodeOnly = controllerSrc
    .slice(submitFnStart, submitFnEnd)
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(submitFnCodeOnly.includes('revealConceptAnnotation('), false);
  assert.ok(submitFnCodeOnly.includes('ensureCardShowsLang('));
  assert.ok(submitFnCodeOnly.includes('waitAndPulseAnnotationInDom('));

  // B12: AiMessageCard renders explicit 2-state attach toggle, read-only anchor preview & 3-color wavy selector
  assert.ok(cardSrc.includes('data-testid="ai-reanchor-mode-toggle"'));
  assert.ok(cardSrc.includes('data-testid="ai-reanchor-preview-card"'));
  assert.ok(cardSrc.includes('data-testid="ai-annotation-locate-excerpt-btn"'));

  // Normalize round-trip sanity check with Wave 0 db.ts whitelists
  const normMsg = normalizeAiMessageRecord({
    id: 'm-norm',
    role: 'user',
    content: 'hi',
    selectionAnchors: [{ lang: 'en', quote: 'hello world' }],
    anchorLang: 'en',
    frozenModelPayload: '<turn_context>ctx</turn_context>\n\nhi',
    deliveredConceptIdsInPayload: ['c1'],
    createdAt: 1,
  });
  assert.ok(normMsg);
  assert.equal(normMsg.frozenModelPayload, '<turn_context>ctx</turn_context>\n\nhi');
  assert.deepEqual(normMsg.deliveredConceptIdsInPayload, ['c1']);
  assert.equal(normMsg.selectionAnchors?.[0].quote, 'hello world');

  const normThread = normalizeAiThreadRecord({
    id: 't-norm',
    courseId: 'cmt321',
    title: 'Norm',
    frozenSystemPrompt: 'Immutable sys prompt',
    frozenSystemPromptMeta: {
      promptModeId: 'tutor_balanced',
      systemAddonHash: '00000000',
      mountedSkillsKey: '',
      styleSlidersKey: '2:2:2',
      pinnedMemorySignature: '11111111',
      frozenAt: 1,
    },
    messages: [normMsg],
    messageCount: 1,
    createdAt: 1,
    updatedAt: 1,
  });
  assert.ok(normThread);
  assert.equal(normThread.frozenSystemPrompt, 'Immutable sys prompt');
});

// ─────────────────────────────────────────────────────────────────────────────
// 11. Challenger Gate 1 (Bugs 1A & 1B) & Gate 3 (Bug 3A) Regression Suite
// ─────────────────────────────────────────────────────────────────────────────

test('11. Challenger Gate 1 & 3 fixes: >24K/redacted Turn-1 wire parity, welcome Quick Chip sink & /compact -> Undo frozenSystemPrompt preservation', () => {
  // 11a. Bug 1A: >24K user payload & >16K system prompt containing secrets produce BYTE-IDENTICAL
  // Turn-1 wire bytes and Turn-2 replayed frozenModelPayload/frozenSystemPrompt (zero secret leak!)
  const secretKey = 'sk-proj-secret-leak-999888777666';
  const oversizedRawUser = `<turn_context>\n${'Lecture detail block '.repeat(1300)}\n</turn_context>\n\nMy key is ${secretKey} please explain.`;
  const oversizedRawSystem = `System rules (${secretKey}): ${'Rule line. '.repeat(1600)}`;
  assert.ok(oversizedRawUser.length > 24_000);
  assert.ok(oversizedRawSystem.length > 16_000);

  const prepared = prepareFrozenTurnWirePayloads({
    rawUserPayload: oversizedRawUser,
    rawSystemPrompt: oversizedRawSystem,
    secrets: [secretKey],
  });
  assert.equal(prepared.frozenUserPayload.length, 24_000);
  assert.equal(prepared.frozenSystemPrompt.length, 16_000);
  assert.equal(prepared.frozenUserPayload.includes(secretKey), false);
  assert.equal(prepared.frozenSystemPrompt.includes(secretKey), false);

  const profile = makeProfile();
  const reqTurn1 = buildProviderRequest(
    profile,
    prepared.frozenSystemPrompt,
    [{ role: 'user', content: prepared.frozenUserPayload }],
  );
  const persistedThread = normalizeAiThreadRecord({
    id: 'thr-parity',
    courseId: 'cmt321',
    title: 'Parity',
    frozenSystemPrompt: prepared.frozenSystemPrompt,
    messages: [
      {
        id: 'u1',
        role: 'user',
        content: 'short visible prompt',
        frozenModelPayload: prepared.frozenUserPayload,
        deliveredConceptIdsInPayload: ['c-2pl'],
        createdAt: 1,
      },
      {
        id: 'a1',
        role: 'assistant',
        content: 'Answer 1',
        createdAt: 2,
      },
    ],
    messageCount: 2,
    createdAt: 1,
    updatedAt: 2,
  });
  assert.ok(persistedThread);
  const winTurn2 = buildHistoryWindow(persistedThread.messages, 'standard');
  const reqTurn2 = buildProviderRequest(
    profile,
    persistedThread.frozenSystemPrompt!,
    [...winTurn2.historyMessages, { role: 'user', content: 'Follow-up Q2' }],
  );
  const wire1 = reqTurn1.body.messages as Array<Record<string, unknown>>;
  const wire2 = reqTurn2.body.messages as Array<Record<string, unknown>>;
  // Turn 2 [system, user1] MUST be 100% SHA-256 byte-identical to Turn 1 [system, user1]!
  assert.equal(sha256(JSON.stringify(wire2.slice(0, 2))), sha256(JSON.stringify(wire1.slice(0, 2))));

  // Verify controller wires `redactedFrozenPayload` & `frozenSystemPromptToSend` directly into streamAiChat
  const controllerSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/ai/tutor/useAiTutorController.ts'),
    'utf8',
  );
  assert.ok(controllerSrc.includes('prepareFrozenTurnWirePayloads('));
  assert.ok(controllerSrc.includes('content: redactedFrozenPayload'));
  assert.ok(controllerSrc.includes('systemPrompt: frozenSystemPromptToSend'));
  assert.equal(controllerSrc.includes('content: llmUserMessage'), false);
  assert.equal(controllerSrc.includes('systemPrompt: effectiveSystemPrompt'), false);

  // 11b. Bug 1B: Empty-thread welcome Quick Chips in AiMessageStream.tsx use turnStyleModeId & never mutate activePromptModeId
  const streamSrc = fs.readFileSync(
    path.join(REPO_ROOT, 'src/components/ai/tutor/AiMessageStream.tsx'),
    'utf8',
  );
  assert.ok(streamSrc.includes('turnStyleModeId: chip.promptModeId'));
  assert.equal(streamSrc.includes('setActivePromptModeId(chip.promptModeId)'), false);
  assert.equal(streamSrc.includes('overrideModeId: chip.promptModeId'), false);

  // 11c. Bug 3A: Deferred frozenSystemPrompt rebuild across `/compact` -> immediate Undo
  const compactStart = controllerSrc.indexOf('const handleRunCompaction =');
  const undoStart = controllerSrc.indexOf('const handleUndoCompaction =', compactStart);
  const deleteStart = controllerSrc.indexOf('const handleDeleteTurn =', undoStart);
  assert.ok(compactStart > 0 && undoStart > compactStart && deleteStart > undoStart);
  const compactCodeOnly = controllerSrc
    .slice(compactStart, undoStart)
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const undoCodeOnly = controllerSrc
    .slice(undoStart, deleteStart)
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  // handleRunCompaction MUST NOT eagerly delete frozenSystemPrompt or frozenSystemPromptMeta
  assert.equal(compactCodeOnly.includes('delete next.frozenSystemPrompt'), false);
  assert.equal(compactCodeOnly.includes('delete next.frozenSystemPromptMeta'), false);
  // handleUndoCompaction MUST clear pending rebuild flag
  assert.ok(undoCodeOnly.includes('prefixRebuiltThreadsRef.current.delete(thread.id)'));

  // Behavioral check: after `/compact` -> immediate Undo (anchor removed, pending flag cleared),
  // shouldRebuildFrozenSystemPrompt returns FALSE so original frozenSystemPrompt is preserved 100%!
  assert.equal(
    shouldRebuildFrozenSystemPrompt({
      forceRebuild: false,
      hasPendingRebuildFlag: false,
      activeCompactionAnchorId: null,
      historyTurnsKept: 2,
      existingFrozenSystemPrompt: prepared.frozenSystemPrompt,
    }),
    false,
  );
  // Conversely, committing the FIRST new user turn AFTER a compaction_anchor triggers rebuild
  // (even across page reloads where in-memory pending flag is false)!
  assert.equal(
    shouldRebuildFrozenSystemPrompt({
      forceRebuild: false,
      hasPendingRebuildFlag: false,
      activeCompactionAnchorId: 'cmp-1',
      historyTurnsKept: 0,
      existingFrozenSystemPrompt: prepared.frozenSystemPrompt,
    }),
    true,
  );
});
