import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

import {
  aiImageTaskManager,
  MAX_AUTO_IMAGES_PER_TURN,
} from '../src/engine/ai-image-task-manager';
import { createDefaultAiConfig, type AiConfigState } from '../src/engine/ai-config';
import {
  encodePlantUmlSource,
  encodeKrokiSource,
  applyAcademicPlantUmlSkin,
  isKrokiEndpoint,
  encodePlantUmlForEndpoint,
} from '../src/lib/plantuml-encode';
import {
  planGalleryLayout,
  assignMasonryColumns,
  claimActiveInlineVideo,
  releaseActiveInlineVideo,
  getActiveInlineVideoId,
} from '../src/components/ai/AiMediaGallery';
import {
  extractSafeVideoIdentity,
  buildSafeVideoEmbedUrl,
} from '../src/engine/ai-search';
import { stripHallucinatedWebCitations } from '../src/components/ai/AiMarkdown';
import type { AiWebMediaItem } from '../src/engine/db';

function makeImageReadyConfig(): AiConfigState {
  const base = createDefaultAiConfig();
  return {
    ...base,
    imageGen: {
      enabled: true,
      mode: 'custom',
      protocol: 'openai-images',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-image-test',
      model: 'gpt-image-1',
      defaultAspectRatio: '16:9',
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. AiImageTaskManager: Early-Start Idempotency, 2.2s ARMING $0 Cancel,
//    Max 2 Cap, Targeted Abort, and Background Completion Surviving Unmount
// ─────────────────────────────────────────────────────────────────────────────

test('V19-1: AiImageTaskManager guarantees idempotency (no double billing), 2-per-turn cap, and background completion', async () => {
  aiImageTaskManager.resetForTest();
  let calls = 0;
  let resolveJob: (() => void) | null = null;

  aiImageTaskManager.setAdaptersForTest({
    loadConfig: makeImageReadyConfig,
    generateImage: async (_cfg, directive) => {
      calls += 1;
      await new Promise<void>((res) => {
        resolveJob = res;
      });
      return {
        blobId: `blob-${calls}`,
        displayUrl: `https://example.org/img-${calls}.png`,
        isTemporaryUrl: false,
        mimeType: 'image/png',
        revisedPrompt: directive.prompt,
      };
    },
  });

  try {
    const d1 = { prompt: 'Diagram 1', aspectRatio: '16:9' as const, caption: 'Cap 1' };
    const snap1 = aiImageTaskManager.enqueueFromStream({
      directive: d1,
      threadId: 'th-1',
      messageId: 'msg-1',
      slotIndex: 0,
      allowAutoImageGenThisTurn: true,
      graceMs: 0,
    });
    assert.equal(snap1.status, 'running');

    // Re-enqueuing the same directive must be 100% idempotent (no second API call)
    const snap1Dup = aiImageTaskManager.enqueueFromStream({
      directive: d1,
      threadId: 'th-1',
      messageId: 'msg-1',
      slotIndex: 0,
      allowAutoImageGenThisTurn: true,
      graceMs: 0,
    });
    assert.equal(snap1Dup.taskKey, snap1.taskKey);
    assert.equal(calls, 1);

    // Unsubscribing UI listener (simulated drawer close / thread switch) does NOT cancel running job
    const unsub = aiImageTaskManager.subscribe(snap1.taskKey, () => {});
    unsub();

    // Resolve background request -> task reaches 'done' with zero React subscribers mounted
    resolveJob?.();
    await new Promise((r) => setTimeout(r, 20));
    const finished = aiImageTaskManager.getSnapshot(snap1.taskKey);
    assert.equal(finished?.status, 'done');
    assert.equal(finished?.result?.blobId, 'blob-1');

    // Slot 1 succeeds; Slot 2 exceeds MAX_AUTO_IMAGES_PER_TURN (2) -> downgraded to queued_manual
    aiImageTaskManager.setAdaptersForTest({
      loadConfig: makeImageReadyConfig,
      generateImage: async () => ({
        blobId: 'blob-fast',
        displayUrl: 'https://example.org/fast.png',
        isTemporaryUrl: false,
        mimeType: 'image/png',
      }),
    });
    const d2 = { prompt: 'Diagram 2', aspectRatio: '16:9' as const };
    const snap2 = aiImageTaskManager.enqueueFromStream({
      directive: d2,
      threadId: 'th-1',
      messageId: 'msg-1',
      slotIndex: 1,
      allowAutoImageGenThisTurn: true,
      graceMs: 0,
    });
    assert.equal(snap2.status, 'running');

    const d3 = { prompt: 'Diagram 3 overflow', aspectRatio: '16:9' as const };
    const snap3 = aiImageTaskManager.enqueueFromStream({
      directive: d3,
      threadId: 'th-1',
      messageId: 'msg-1',
      slotIndex: MAX_AUTO_IMAGES_PER_TURN,
      allowAutoImageGenThisTurn: true,
      graceMs: 0,
    });
    assert.equal(snap3.status, 'queued_manual');
    assert.equal(snap3.manualReason, 'turn_quota_exceeded');
  } finally {
    aiImageTaskManager.resetForTest();
  }
});

test('V19-2: Stage 0.5 ARMING cancels at $0 cost before upstream call, and targeted abort isolates by message/thread', async () => {
  aiImageTaskManager.resetForTest();
  let upstreamCalls = 0;
  let abortedSignals = 0;

  aiImageTaskManager.setAdaptersForTest({
    loadConfig: makeImageReadyConfig,
    generateImage: async (_cfg, _directive, opts) => {
      upstreamCalls += 1;
      await new Promise<void>((_, reject) => {
        opts?.signal?.addEventListener('abort', () => {
          abortedSignals += 1;
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
      throw new Error('unreachable');
    },
  });

  try {
    // Implicit trigger enters 'arming' for 2200ms -> cancel before deadline incurs ZERO upstream calls
    const armSnap = aiImageTaskManager.enqueueFromStream({
      directive: { prompt: 'Implicit arming visual', aspectRatio: '16:9' },
      threadId: 'th-arm',
      messageId: 'msg-arm',
      slotIndex: 0,
      allowAutoImageGenThisTurn: true,
      graceMs: 2200,
    });
    assert.equal(armSnap.status, 'arming');
    assert.equal(upstreamCalls, 0);

    aiImageTaskManager.cancelTask(armSnap.taskKey);
    const cancelled = aiImageTaskManager.getSnapshot(armSnap.taskKey);
    assert.equal(cancelled?.status, 'cancelled');
    assert.equal(upstreamCalls, 0, 'cancelled ARMING task must incur $0 / 0 upstream calls');

    // Targeted abort by messageId aborts only msg-A, leaving msg-B running
    const snapA = aiImageTaskManager.enqueueFromStream({
      directive: { prompt: 'Task A', aspectRatio: '16:9' },
      threadId: 'th-x',
      messageId: 'msg-A',
      slotIndex: 0,
      allowAutoImageGenThisTurn: true,
      graceMs: 0,
    });
    const snapB = aiImageTaskManager.enqueueFromStream({
      directive: { prompt: 'Task B', aspectRatio: '16:9' },
      threadId: 'th-x',
      messageId: 'msg-B',
      slotIndex: 0,
      allowAutoImageGenThisTurn: true,
      graceMs: 0,
    });
    await new Promise((r) => setTimeout(r, 10));
    aiImageTaskManager.abortByMessageId('msg-A');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(aiImageTaskManager.getSnapshot(snapA.taskKey)?.status, 'cancelled');
    assert.equal(aiImageTaskManager.getSnapshot(snapB.taskKey)?.status, 'running');
    assert.equal(abortedSignals, 1);

    // Abort entire thread cleans up Task B
    aiImageTaskManager.abortByThreadId('th-x');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(aiImageTaskManager.getSnapshot(snapB.taskKey)?.status, 'cancelled');
    assert.equal(abortedSignals, 2);
  } finally {
    aiImageTaskManager.resetForTest();
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. PlantUML & Kroki Dual Encoding + AACPS-CS Academic Skinparam
// ─────────────────────────────────────────────────────────────────────────────

test('V19-3: Kroki uses RFC1950 zlib + unpadded Base64URL, PlantUML keeps custom alphabet, and academic skinparam injects cleanly', async () => {
  const sample = '@startuml\nAlice -> Bob: Commit\n@enduml';

  // Kroki encoding: URL-safe Base64 without +, /, = and decompresses via zlib inflateSync back to UTF-8
  const krokiEncoded = await encodeKrokiSource(sample);
  assert.ok(!/[+/=]/.test(krokiEncoded), 'Kroki payload must be unpadded Base64URL');
  const standardB64 = krokiEncoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = standardB64 + '='.repeat((4 - (standardB64.length % 4)) % 4);
  const rawBytes = Buffer.from(padded, 'base64');
  assert.equal(rawBytes[0], 0x78, 'Kroki payload must start with zlib header byte 0x78');
  const inflated = zlib.inflateSync(rawBytes).toString('utf8');
  assert.equal(inflated, sample);

  // Endpoint detection & dispatcher
  assert.equal(isKrokiEndpoint('https://kroki.io/plantuml/svg'), true);
  assert.equal(isKrokiEndpoint('https://www.plantuml.com/plantuml/svg'), false);
  const krokiEncEndpoint = await encodePlantUmlForEndpoint(sample, 'https://kroki.io/plantuml/svg');
  assert.ok(!/[+/=]/.test(krokiEncEndpoint));
  const pumlEncEndpoint = await encodePlantUmlForEndpoint(sample, 'https://www.plantuml.com/plantuml/svg');
  assert.notEqual(krokiEncEndpoint, pumlEncEndpoint);
  assert.notEqual(krokiEncoded, await encodePlantUmlSource(sample));

  // Programmatic academic skinparam preserves user themes/skinparams without clobbering
  const skinned = applyAcademicPlantUmlSkin(sample);
  assert.ok(skinned.includes('skinparam shadowing false'));
  assert.ok(skinned.includes('Alice -> Bob: Commit'));

  const customThemed = '@startuml\n!theme cerulean\nA -> B\n@enduml';
  assert.equal(applyAcademicPlantUmlSkin(customThemed), customThemed);
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. ACV 5-Mode Mixed-Media Gallery Layout Planner + Video Whitelist & Lease
// ─────────────────────────────────────────────────────────────────────────────

function makeImg(id: string, aspect: number): AiWebMediaItem {
  const w = Math.round(aspect * 1000);
  return {
    id,
    kind: 'image',
    title: id,
    sourceUrl: `https://example.org/${id}`,
    mediaUrl: `https://example.org/${id}.png`,
    domain: 'example.org',
    width: w,
    height: 1000,
  };
}

function makeVid(id: string): AiWebMediaItem {
  return {
    id,
    kind: 'video',
    title: id,
    sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    mediaUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    domain: 'youtube.com',
    videoSourceType: 'youtube',
    videoId: 'dQw4w9WgXcQ',
    width: 1280,
    height: 720,
  };
}

test('V19-4: ACV 5-mode planGalleryLayout handles single, pair(+wide stack), bento, portrait masonry, and dynamic grid', () => {
  // Mode 1: Single
  const p1 = planGalleryLayout([makeImg('M1', 1.5)], 640, [1.5]);
  assert.equal(p1.mode, 'single');
  assert.equal(p1.rows[0][0].span, 12);

  // Mode 2: Pair normal (side-by-side) vs Pair with wide banner (>=2.2 stacked)
  const p2Normal = planGalleryLayout([makeImg('M1', 1.33), makeImg('M2', 1.33)], 640, [1.33, 1.33]);
  assert.equal(p2Normal.mode, 'pair');
  assert.equal(p2Normal.stacked, undefined);
  assert.equal(p2Normal.rows[0].length, 2);

  const p2Wide = planGalleryLayout([makeImg('M1', 2.6), makeImg('M2', 1.5)], 640, [2.6, 1.5]);
  assert.equal(p2Wide.mode, 'pair');
  assert.equal(p2Wide.stacked, true);
  assert.equal(p2Wide.rows.length, 2);

  // Mode 3: Bento (3 static items: hero full row + 2 half-span sub-items)
  const p3 = planGalleryLayout([makeImg('M1', 0.8), makeImg('M2', 1.4), makeImg('M3', 1.4)], 640, [0.8, 1.4, 1.4]);
  assert.equal(p3.mode, 'bento');
  assert.equal(p3.rows[0][0].index, 0);
  assert.equal(p3.rows[0][0].span, 12);
  assert.equal(p3.rows[1].length, 2);

  // Mode 4: Portrait Masonry (4+ items, >=75% aspect < 0.85, width >= 420px)
  const portraitAspects = [0.65, 0.7, 0.6, 0.75, 0.68];
  const portraits = portraitAspects.map((a, idx) => makeImg(`P${idx + 1}`, a));
  const p4 = planGalleryLayout(portraits, 640, portraitAspects);
  assert.equal(p4.mode, 'masonry');
  assert.equal(p4.masonryCols, 3);
  const { columns } = assignMasonryColumns(portraits.length, portraitAspects, 3, 200);
  assert.equal(columns.length, 3);
  assert.equal(columns.flat().length, 5);

  // Mode 5: Mixed-media grid (video max 2 cols per row) + panoramic >=2.3 solo row
  const mixed = [makeVid('V1'), makeVid('V2'), makeVid('V3'), makeImg('W1', 2.5)];
  const p5 = planGalleryLayout(mixed, 900, [1.77, 1.77, 1.77, 2.5]);
  assert.equal(p5.mode, 'grid');
  // Panoramic W1 must occupy a full 12-span solo row
  const wideRow = p5.rows.find((row) => row.some((c) => c.index === 3));
  assert.equal(wideRow?.length, 1);
  assert.equal(wideRow?.[0].span, 12);
  // No video row may exceed 2 columns
  for (const row of p5.rows) {
    if (row.some((c) => mixed[c.index].kind === 'video')) {
      assert.ok(row.length <= 2, 'dynamic video rows must stay <= 2 columns');
    }
  }
});

test('V19-5: Video whitelist rejects arbitrary iframes/XSS, accepts YT/Bilibili/MP4, enforces single active lease, and strips hallucinated [W#]', () => {
  // Valid YouTube 11-char ID
  const yt = extractSafeVideoIdentity('https://youtu.be/dQw4w9WgXcQ?t=10');
  assert.equal(yt?.videoSourceType, 'youtube');
  assert.equal(yt?.videoId, 'dQw4w9WgXcQ');
  const ytEmbed = buildSafeVideoEmbedUrl('youtube', 'dQw4w9WgXcQ');
  assert.equal(ytEmbed, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1');

  // Valid Bilibili BV ID
  const bili = extractSafeVideoIdentity('https://www.bilibili.com/video/BV1xx411c7mD');
  assert.equal(bili?.videoSourceType, 'bilibili');
  assert.equal(bili?.videoId, 'BV1xx411c7mD');
  const biliEmbed = buildSafeVideoEmbedUrl('bilibili', 'BV1xx411c7mD');
  assert.ok(biliEmbed?.startsWith('https://player.bilibili.com/player.html?bvid=BV1xx411c7mD'));

  // Direct MP4 allowed as <video>, NOT iframe
  const mp4 = extractSafeVideoIdentity('https://cdn.example.org/demo.mp4');
  assert.equal(mp4?.videoSourceType, 'mp4');
  assert.equal(buildSafeVideoEmbedUrl('mp4', 'demo.mp4'), null);

  // Arbitrary sites / JS / malicious video IDs rejected
  assert.equal(extractSafeVideoIdentity('https://evil.com/embed/12345'), null);
  assert.equal(extractSafeVideoIdentity('javascript:alert(1)'), null);
  assert.equal(buildSafeVideoEmbedUrl('youtube', 'bad&evil=1'), null);

  // Global single active inline video lease (MAX_ACTIVE_IFRAMES = 1)
  releaseActiveInlineVideo();
  claimActiveInlineVideo('msg1:V1');
  assert.equal(getActiveInlineVideoId(), 'msg1:V1');
  claimActiveInlineVideo('msg2:V2');
  assert.equal(getActiveInlineVideoId(), 'msg2:V2');
  releaseActiveInlineVideo('msg1:V1'); // stale key must not release V2
  assert.equal(getActiveInlineVideoId(), 'msg2:V2');
  releaseActiveInlineVideo('msg2:V2');
  assert.equal(getActiveInlineVideoId(), null);

  // Hallucinated [W#] stripping
  const cleaned = stripHallucinatedWebCitations('Valid [W1], fake [W9], and `code [W9]` stays.', new Set([1, 2]));
  assert.ok(cleaned.includes('[W1]'));
  assert.ok(!cleaned.includes('fake [W9]'));
  assert.ok(cleaned.includes('`code [W9]`'));
});
