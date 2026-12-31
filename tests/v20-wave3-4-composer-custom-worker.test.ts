import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  DEFAULT_SELECTION_ACTIONS,
  SELECTION_ACTION_ICON_IDS,
  normalizeSelectionAction,
  mergeSelectionActionsWithDefaults,
  renderSelectionActionPrompt,
} from '../src/engine/selection-actions';
import { classifyAttachmentFile } from '../src/engine/file-attachments';

// ─────────────────────────────────────────────────────────────────────────────
// 1. Custom SelectionAskBar Actions & Attachment Classifier
// ─────────────────────────────────────────────────────────────────────────────

test('V20-1: SelectionAskBar defaults, normalization, merge, and single-pass prompt rendering', () => {
  assert.equal(DEFAULT_SELECTION_ACTIONS.length, 4);
  assert.equal(SELECTION_ACTION_ICON_IDS.length, 12);
  assert.ok(DEFAULT_SELECTION_ACTIONS.some((a) => a.id === 'default_mnemonic'));
  for (const act of DEFAULT_SELECTION_ACTIONS) {
    assert.equal(act.behavior, 'prefill');
  }

  const custom = normalizeSelectionAction({
    id: 'custom_search_explain',
    label: '联网查证',
    icon: 'search',
    promptTemplate: '请结合 {{concept}} 核查并解释：{{selection}}',
    enableSearch: true,
    behavior: 'auto_send',
    enabled: true,
    order: 99,
  });
  assert.ok(custom);
  assert.equal(custom.behavior, 'auto_send');
  assert.equal(custom.enableSearch, true);

  // Unknown icon safely falls back to 'sparkles'
  const badIcon = normalizeSelectionAction({
    id: 'x',
    label: 'Test',
    icon: 'not-a-real-icon',
    promptTemplate: 'Explain {{selection}}',
    behavior: 'prefill',
    enabled: true,
    order: 5,
  });
  assert.equal(badIcon?.icon, 'sparkles');

  const merged = mergeSelectionActionsWithDefaults([custom!]);
  assert.equal(merged.length, 5);
  const rendered = renderSelectionActionPrompt(custom!, {
    concept: 'ARIES Recovery',
    selection: 'Analysis -> Redo -> Undo',
  });
  assert.equal(rendered, '请结合 ARIES Recovery 核查并解释：Analysis -> Redo -> Undo');
});

test('V20-2: classifyAttachmentFile accepts images, PDFs, and code/text while rejecting unsupported binaries', () => {
  assert.equal(classifyAttachmentFile({ name: 'slide.png', type: 'image/png' }), 'image');
  assert.equal(classifyAttachmentFile({ name: 'paper.pdf', type: 'application/pdf' }), 'pdf');
  assert.equal(classifyAttachmentFile({ name: 'schema.sql', type: '' }), 'text');
  assert.equal(classifyAttachmentFile({ name: 'notes.md', type: 'text/markdown' }), 'text');
  assert.equal(classifyAttachmentFile({ name: 'malware.exe', type: 'application/octet-stream' }), null);
  assert.equal(classifyAttachmentFile({ name: 'archive.zip', type: 'application/zip' }), null);
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Wave 3 Structural Invariants (Root Dialog, 5-Control Footer, Guards)
// ─────────────────────────────────────────────────────────────────────────────

test('V20-3: Wave 3 UI invariants — root AiPromptManagerDialog, 5-control composer footer, IME guard, PlantUML gate, MediaInspector cleanup', async () => {
  const root = process.cwd();
  const [appSrc, panelSrc, composerSrc, diagramSrc, inspectorSrc, ctrlSrc, portableCfg, pdfStudioSrc, promptDialogSrc] =
    await Promise.all([
      fs.readFile(path.join(root, 'src/App.tsx'), 'utf8'),
      fs.readFile(path.join(root, 'src/components/ai/AiTutorPanel.tsx'), 'utf8'),
      fs.readFile(path.join(root, 'src/components/ai/tutor/AiComposer.tsx'), 'utf8'),
      fs.readFile(path.join(root, 'src/components/ai/AiDiagramBlocks.tsx'), 'utf8'),
      fs.readFile(path.join(root, 'src/components/study/MediaInspector.tsx'), 'utf8'),
      fs.readFile(path.join(root, 'src/components/ai/tutor/useAiTutorController.ts'), 'utf8'),
      fs.readFile(path.join(root, 'vite.portable.config.ts'), 'utf8'),
      fs.readFile(path.join(root, 'src/engine/pdf-extractor.studio.ts'), 'utf8'),
      fs.readFile(path.join(root, 'src/components/ai/AiPromptManagerDialog.tsx'), 'utf8'),
    ]);

  // P0-10: AiPromptManagerDialog mounted at App root (works even when AI drawer is closed)
  assert.ok(appSrc.includes('<AiPromptManagerDialog />'));
  assert.ok(!panelSrc.includes('<AiPromptManagerDialog'));

  // 5-control composer footer with `+` tools menu, IME guard, and attachment-only send
  assert.ok(composerSrc.includes('data-testid="ai-composer-tools-btn"'));
  assert.ok(composerSrc.includes('e.nativeEvent.isComposing || e.keyCode === 229'));
  assert.ok(composerSrc.includes('BUILT_IN_SLASH_MACRO_DEFS'));
  assert.ok(!composerSrc.includes('MOUNTABLE_AI_SKILLS'));
  assert.ok(composerSrc.includes('pendingAttachments.length > 0'));

  // P0-12: Offline slash commands execute before profileReady guard
  const clearIdx = ctrlSrc.indexOf("if (cmd === 'clear')");
  const readyIdx = ctrlSrc.indexOf('if (!isProfileReady(requestProfile))');
  assert.ok(clearIdx > 0 && readyIdx > clearIdx, 'offline slash commands must run before isProfileReady');

  // PlantUML streaming + file:// zero-outbound gate + Kroki encoder
  assert.ok(diagramSrc.includes('!streaming && isHttpOrigin() && rememberAllowRemote'));
  assert.ok(diagramSrc.includes('encodePlantUmlForEndpoint'));

  // MediaInspector video cleanup + keyboard yield + pinObjectUrl
  assert.ok(inspectorSrc.includes('releaseActiveInlineVideo'));
  assert.ok(inspectorSrc.includes('pinObjectUrl'));
  assert.ok(inspectorSrc.includes("target.getAttribute('role') === 'separator'"));

  // Dual-target PDF alias excludes unpdf from Portable build; Studio worker filters PDF.js internal frames
  assert.ok(portableCfg.includes('pdf-extractor.portable.ts'));
  assert.ok(pdfStudioSrc.includes('sk_pdf_extract_result'));
  assert.ok(!pdfStudioSrc.includes("await import('unpdf')"), 'Studio entry must not statically import unpdf outside worker');

  // Prompt workbench keeps <= 1 primary CTA per tab when form is open
  assert.ok(promptDialogSrc.includes("variant={editingPreset ? 'outline' : 'default'}"));
  assert.ok(promptDialogSrc.includes("variant={editingMacro ? 'outline' : 'default'}"));
  assert.ok(promptDialogSrc.includes("variant={editingSel ? 'outline' : 'default'}"));
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Wave 4: Cloudflare Worker Proxy Runtime Matrix Test (Extracted from Script)
// ─────────────────────────────────────────────────────────────────────────────

async function resolveDeployScriptPath(): Promise<string | null> {
  const fromEnv = process.env.SCHOLARKIT_WORKER_DEPLOY_SCRIPT?.trim();
  if (fromEnv) {
    await fs.access(fromEnv);
    return fromEnv;
  }
  const candidates = [
    path.join(process.cwd(), 'artifacts', 'swarm-prep', 'deploy-cloudflare.ps1'),
    path.join(process.cwd(), 'deploy-cloudflare.ps1'),
  ];
  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // continue
    }
  }
  return null;
}

async function loadWorkerModuleFromDeployScript(): Promise<{
  worker: { fetch: (req: Request, env: { ASSETS: { fetch: (r: Request) => Promise<Response> } }) => Promise<Response> };
  headersBlock: string;
} | null> {
  const scriptPath = await resolveDeployScriptPath();
  if (!scriptPath) return null;
  const ps1 = await fs.readFile(scriptPath, 'utf8');
  const workerMatch = ps1.match(/\$WorkerScript\s*=\s*@'\r?\n([\s\S]*?)\r?\n'@/);
  const headersMatch = ps1.match(/\$HeadersContent\s*=\s*@"\r?\n([\s\S]*?)\r?\n"@/);
  if (!workerMatch) {
    throw new Error(`Failed to extract $WorkerScript from ${scriptPath}`);
  }
  const workerSource = workerMatch[1];
  const dataUrl = `data:text/javascript;base64,${Buffer.from(workerSource, 'utf8').toString('base64')}`;
  const mod = (await import(dataUrl)) as {
    default: { fetch: (req: Request, env: { ASSETS: { fetch: (r: Request) => Promise<Response> } }) => Promise<Response> };
  };
  return { worker: mod.default, headersBlock: headersMatch?.[1] ?? '' };
}

test('V20-4: Cloudflare Worker enforces 4 MiB O(1) streaming, 4-provider search allowlist (incl. Brave GET), SSRF/SearXNG blocks, and CSP headers', async () => {
  const loaded = await loadWorkerModuleFromDeployScript();
  if (!loaded) {
    // Skip gracefully in CI environments where the external course deploy script is not mounted
    return;
  }
  const { worker, headersBlock } = loaded;

  // Verify _headers CSP allows only whitelisted video embed frames
  assert.ok(headersBlock.includes("frame-src 'self' https://www.youtube-nocookie.com https://player.bilibili.com"));
  assert.ok(headersBlock.includes("object-src 'none'"));

  const env = {
    ASSETS: {
      fetch: async () => new Response('static-ok', { status: 200 }),
    },
  };

  const origFetch = globalThis.fetch;
  const capturedCalls: Array<{ url: string; method: string; headers: Record<string, string>; bodyLen: number }> = [];

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const hObj: Record<string, string> = {};
    if (init?.headers instanceof Headers) {
      init.headers.forEach((v, k) => {
        hObj[k.toLowerCase()] = v;
      });
    }
    let bodyLen = 0;
    if (typeof init?.body === 'string') {
      bodyLen = Buffer.byteLength(init.body, 'utf8');
    } else if (init?.body && typeof (init.body as ReadableStream<Uint8Array>).getReader === 'function') {
      const reader = (init.body as ReadableStream<Uint8Array>).getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) bodyLen += value.byteLength;
        }
      } catch (streamErr) {
        // Mirror Undici/Workers wrapping stream abort errors inside TypeError('fetch failed', { cause })
        throw new TypeError('fetch failed', { cause: streamErr });
      }
    }
    capturedCalls.push({ url, method, headers: hObj, bodyLen });

    if (url.includes('redirect-trap.example.com')) {
      return new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/secret' } });
    }
    return new Response(JSON.stringify({ ok: true, upstream: url }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  const ORIGIN = 'https://cmt321.dengchujie.dev';

  try {
    // 1. OPTIONS preflight advertises X-SK-Proxy-* headers
    const optRes = await worker.fetch(
      new Request('https://cmt321.dengchujie.dev/api/ai-proxy', {
        method: 'OPTIONS',
        headers: { Origin: ORIGIN },
      }),
      env,
    );
    assert.equal(optRes.status, 204);
    assert.ok(optRes.headers.get('Access-Control-Allow-Headers')?.includes('X-SK-Proxy-Target'));

    // 2. Forbidden Origin rejected (403)
    const badOriginRes = await worker.fetch(
      new Request('https://cmt321.dengchujie.dev/api/ai-proxy', {
        method: 'POST',
        headers: { Origin: 'https://evil.example.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://api.tavily.com/search', body: { query: 'hi' } }),
      }),
      env,
    );
    assert.equal(badOriginRes.status, 403);

    // 3. Brave Search GET + x-subscription-token ALLOWED (JSON envelope)
    const braveRes = await worker.fetch(
      new Request('https://cmt321.dengchujie.dev/api/ai-proxy', {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: 'https://api.search.brave.com/res/v1/web/search?q=wal',
          method: 'GET',
          headers: { 'x-subscription-token': 'BSA-secret-token', 'x-evil-header': 'drop-me' },
        }),
      }),
      env,
    );
    assert.equal(braveRes.status, 200);
    const braveCall = capturedCalls[capturedCalls.length - 1];
    assert.equal(braveCall.method, 'GET');
    assert.equal(braveCall.headers['x-subscription-token'], 'BSA-secret-token');
    assert.equal(braveCall.headers['x-evil-header'], undefined);

    // 4. Tavily / Serper / Exa POST ALLOWED
    for (const spec of [
      { url: 'https://api.tavily.com/search', headers: { authorization: 'Bearer tvly-1' } },
      { url: 'https://google.serper.dev/images', headers: { 'x-api-key': 'serper-1' } },
      { url: 'https://api.exa.ai/search', headers: { 'x-api-key': 'exa-1' } },
    ]) {
      const r = await worker.fetch(
        new Request('https://cmt321.dengchujie.dev/api/ai-proxy', {
          method: 'POST',
          headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: spec.url, method: 'POST', headers: spec.headers, body: { q: 'db' } }),
        }),
        env,
      );
      assert.equal(r.status, 200, `Expected 200 for ${spec.url}`);
    }

    // 5. Brave POST (wrong method) -> 405; Tavily wrong path -> 403; non-443 port -> 403
    const braveWrongMethod = await worker.fetch(
      new Request('https://cmt321.dengchujie.dev/api/ai-proxy', {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://api.search.brave.com/res/v1/web/search?q=wal', method: 'POST', body: {} }),
      }),
      env,
    );
    assert.equal(braveWrongMethod.status, 405);

    const tavilyBadPort = await worker.fetch(
      new Request('https://cmt321.dengchujie.dev/api/ai-proxy', {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://api.tavily.com:8443/search', method: 'POST', body: {} }),
      }),
      env,
    );
    assert.equal(tavilyBadPort.status, 403);

    // 6. SearXNG & Private IP SSRF & 3xx redirect BLOCKED
    for (const blockedUrl of [
      'https://searx.be/search?q=test&format=json',
      'https://127.0.0.1/v1/chat/completions',
      'https://169.254.169.254/v1/chat/completions',
      'https://metadata.goog/v1/models',
    ]) {
      const r = await worker.fetch(
        new Request('https://cmt321.dengchujie.dev/api/ai-proxy', {
          method: 'POST',
          headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: blockedUrl, method: 'POST', body: {} }),
        }),
        env,
      );
      assert.equal(r.status, 403, `Expected 403 SSRF/SearXNG block for ${blockedUrl}`);
    }

    const redirectRes = await worker.fetch(
      new Request('https://cmt321.dengchujie.dev/api/ai-proxy', {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://redirect-trap.example.com/v1/chat/completions', body: {} }),
      }),
      env,
    );
    assert.equal(redirectRes.status, 502);

    // 7. O(1) Streaming Header Envelope supports ~2 MiB AI payload and rejects > 4 MiB with 413
    const twoMiB = 'a'.repeat(2 * 1024 * 1024);
    const streamOkRes = await worker.fetch(
      new Request('https://cmt321.dengchujie.dev/api/ai-proxy', {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'X-SK-Proxy-Target': 'https://api.openai.com/v1/chat/completions',
          'X-SK-Proxy-Method': 'POST',
          'X-SK-Proxy-Headers': JSON.stringify({ authorization: 'Bearer sk-stream', 'x-subscription-token': 'must-drop' }),
        },
        body: JSON.stringify({ model: 'gpt-4o', data: twoMiB }),
      }),
      env,
    );
    assert.equal(streamOkRes.status, 200);
    const streamCall = capturedCalls[capturedCalls.length - 1];
    assert.ok(streamCall.bodyLen > 2 * 1024 * 1024);
    assert.equal(streamCall.headers['authorization'], 'Bearer sk-stream');
    assert.equal(streamCall.headers['x-subscription-token'], undefined, 'Brave token must never leak to AI routes');

    const overFourMiBRes = await worker.fetch(
      new Request('https://cmt321.dengchujie.dev/api/ai-proxy', {
        method: 'POST',
        headers: {
          Origin: ORIGIN,
          'Content-Type': 'application/json',
          'Content-Length': String(4 * 1024 * 1024 + 100),
          'X-SK-Proxy-Target': 'https://api.openai.com/v1/chat/completions',
          'X-SK-Proxy-Method': 'POST',
        },
        body: 'x',
      }),
      env,
    );
    assert.equal(overFourMiBRes.status, 413);

    // 8. Chunked Mode A stream > 4 MiB WITHOUT Content-Length header must deterministically return 413 (never 502)
    const chunkedOverLimit = new ReadableStream<Uint8Array>({
      start(controller) {
        const chunk = new Uint8Array(512 * 1024);
        for (let i = 0; i < 9; i++) controller.enqueue(chunk); // 4.5 MiB
        controller.close();
      },
    });
    const chunkedReq = new Request('https://cmt321.dengchujie.dev/api/ai-proxy', {
      method: 'POST',
      headers: {
        Origin: ORIGIN,
        'Content-Type': 'application/json',
        'X-SK-Proxy-Target': 'https://api.openai.com/v1/chat/completions',
        'X-SK-Proxy-Method': 'POST',
      },
      body: chunkedOverLimit,
      duplex: 'half',
    } as RequestInit);
    const chunkedOverRes = await worker.fetch(chunkedReq, env);
    assert.equal(chunkedOverRes.status, 413, 'chunked >4 MiB Mode A upload without Content-Length must return 413');
  } finally {
    globalThis.fetch = origFetch;
  }
});
