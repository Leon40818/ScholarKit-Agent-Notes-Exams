/**
 * Optional Build-Time Tier-1 Embedding Generator (`--embed` `.skemb` Int8 bundle).
 * Produces compact quantized Int8 vectors (~388 KB raw / ~220 KB gzip for 1,000 x 384d chunks)
 * with strict `modelFingerprint` binding. Never runs unless explicitly invoked with `--embed`.
 */
import type { CompiledCourse } from '../schema/index';
import { extractCoursePassageChunks } from '../../src/engine/rag-chunks';
import {
  buildEmbeddingFingerprint,
  encodeSkembBundle,
  type SkembBundleV1,
} from '../../src/engine/vector-store';

export interface BuildEmbedOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  dimensions?: number;
  batchSize?: number;
}

export async function buildSkembForCourse(
  course: CompiledCourse,
  options: BuildEmbedOptions,
): Promise<SkembBundleV1> {
  const chunks = extractCoursePassageChunks(course);
  const fingerprint = buildEmbeddingFingerprint({
    provider: 'openai-compatible',
    baseUrl: options.baseUrl,
    model: options.model,
    dimensions: options.dimensions,
  });

  const cleanBase = options.baseUrl.replace(/\/+$/, '');
  const endpoint = cleanBase.endsWith('/embeddings')
    ? cleanBase
    : `${cleanBase}/embeddings`;

  const entries: Array<{ chunkId: string; contentHash: string; vector: number[] }> = [];
  const batchSize = Math.max(1, Math.min(64, options.batchSize ?? 24));

  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);
    const body: Record<string, unknown> = {
      model: options.model,
      input: batch.map((b) => b.combinedText.slice(0, 4000)),
    };
    if (options.dimensions && options.dimensions > 0) {
      body.dimensions = options.dimensions;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(options.apiKey ? { Authorization: `Bearer ${options.apiKey}` } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Build-time --embed failed (HTTP ${res.status}): ${txt.slice(0, 180)}`);
    }
    const payload = (await res.json()) as {
      data?: Array<{ index?: number; embedding?: number[] }>;
    };
    const sorted = [...(payload.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    for (let j = 0; j < batch.length; j++) {
      const vec = sorted[j]?.embedding;
      if (Array.isArray(vec) && vec.length > 0) {
        entries.push({
          chunkId: batch[j].chunkId,
          contentHash: batch[j].contentHash,
          vector: vec,
        });
      }
    }
  }

  return encodeSkembBundle(course.meta.id, fingerprint, entries);
}
