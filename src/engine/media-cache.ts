import Dexie, { type Table } from 'dexie';

/**
 * Dedicated browser-only media cache for AI-generated illustrations.
 * STRICT ISOLATION INVARIANT:
 * - Stored ONLY in `ScholarKitMediaCacheDB` (WebP Blob <= 1280px, LRU <= 50 items)
 * - NEVER embedded as Base64 into `AiThreadRecord` or exported into `.scholarkit.json`
 */
export interface CachedAiImageRecord {
  id: string;
  /** Deterministic lookup key derived from original directive slot for remount hydration. */
  promptKey?: string;
  mimeType: string;
  blob: Blob;
  byteSize: number;
  width?: number;
  height?: number;
  prompt: string;
  aspectRatio?: string;
  caption?: string;
  createdAt: number;
  lastAccessedAt: number;
}

export function computeImagePromptKey(prompt: string, aspectRatio = '16:9'): string {
  const norm = `${aspectRatio.trim()}::${prompt.replace(/\s+/g, ' ').trim().toLowerCase()}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `pk-${(h >>> 0).toString(16).padStart(8, '0')}-${norm.length}`;
}

const MAX_MEDIA_CACHE_ITEMS = 50;
const MAX_IMAGE_EDGE_PX = 1280;

class ScholarKitMediaCacheDB extends Dexie {
  images!: Table<CachedAiImageRecord, string>;

  constructor() {
    super('ScholarKitMediaCacheDB');
    this.version(1).stores({
      images: 'id, lastAccessedAt, createdAt',
    });
  }
}

const mediaDb = new ScholarKitMediaCacheDB();
const memoryMediaFallback = new Map<string, CachedAiImageRecord>();
let lastCreatedTimestamp = 0;

function nextMonotonicTimestamp(): number {
  const now = Date.now();
  lastCreatedTimestamp = now > lastCreatedTimestamp ? now : lastCreatedTimestamp + 1;
  return lastCreatedTimestamp;
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

/**
 * Compresses an arbitrary image Blob via offscreen/DOM Canvas into WebP (<=1280px edge).
 * Gracefully returns the original Blob in non-DOM environments (Node tests / restricted Canvas).
 */
export async function compressImageBlobToWebp(rawBlob: Blob): Promise<{
  blob: Blob;
  width?: number;
  height?: number;
}> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return { blob: rawBlob };
  }
  try {
    const bitmap = await createImageBitmap(rawBlob);
    const scale = Math.min(1, MAX_IMAGE_EDGE_PX / Math.max(bitmap.width, bitmap.height, 1));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return { blob: rawBlob, width: bitmap.width, height: bitmap.height };
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const webpBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.85);
    });
    if (webpBlob && webpBlob.size > 0) {
      return { blob: webpBlob, width, height };
    }
    return { blob: rawBlob, width, height };
  } catch {
    return { blob: rawBlob };
  }
}

export async function putCachedImageBlob(input: {
  id?: string;
  promptKey?: string;
  rawBlob: Blob;
  prompt: string;
  aspectRatio?: string;
  caption?: string;
}): Promise<CachedAiImageRecord> {
  const { blob, width, height } = await compressImageBlobToWebp(input.rawBlob);
  const now = nextMonotonicTimestamp();
  const record: CachedAiImageRecord = {
    id: input.id ?? `img-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    ...(input.promptKey ? { promptKey: input.promptKey } : {}),
    mimeType: blob.type || 'image/webp',
    blob,
    byteSize: blob.size,
    width,
    height,
    prompt: input.prompt.slice(0, 1200),
    ...(input.aspectRatio ? { aspectRatio: input.aspectRatio } : {}),
    caption: input.caption?.slice(0, 160),
    createdAt: now,
    lastAccessedAt: now,
  };

  if (!hasIndexedDb()) {
    memoryMediaFallback.set(record.id, record);
    if (memoryMediaFallback.size > MAX_MEDIA_CACHE_ITEMS) {
      const sorted = Array.from(memoryMediaFallback.values()).sort(
        (a, b) => a.lastAccessedAt - b.lastAccessedAt,
      );
      for (const old of sorted.slice(0, memoryMediaFallback.size - MAX_MEDIA_CACHE_ITEMS)) {
        memoryMediaFallback.delete(old.id);
      }
    }
    return record;
  }

  try {
    await mediaDb.images.put(record);
    const total = await mediaDb.images.count();
    if (total > MAX_MEDIA_CACHE_ITEMS) {
      const oldest = await mediaDb.images
        .orderBy('lastAccessedAt')
        .limit(total - MAX_MEDIA_CACHE_ITEMS)
        .toArray();
      await mediaDb.images.bulkDelete(oldest.map((o) => o.id));
    }
  } catch {
    memoryMediaFallback.set(record.id, record);
  }
  return record;
}

export async function getCachedImageRecord(id: string): Promise<CachedAiImageRecord | null> {
  if (!id) return null;
  if (!hasIndexedDb()) {
    const found = memoryMediaFallback.get(id) ?? null;
    if (found) found.lastAccessedAt = Date.now();
    return found;
  }
  try {
    const found = await mediaDb.images.get(id);
    if (!found) return memoryMediaFallback.get(id) ?? null;
    void mediaDb.images.update(id, { lastAccessedAt: Date.now() }).catch(() => undefined);
    return found;
  } catch {
    return memoryMediaFallback.get(id) ?? null;
  }
}

export async function getLatestCachedImageByPromptKey(
  promptKey: string,
): Promise<CachedAiImageRecord | null> {
  if (!promptKey) return null;
  const pickLatest = (items: CachedAiImageRecord[]): CachedAiImageRecord | null => {
    let best: CachedAiImageRecord | null = null;
    for (const item of items) {
      if (item.promptKey !== promptKey) continue;
      if (!best || item.createdAt > best.createdAt) best = item;
    }
    return best;
  };
  if (!hasIndexedDb()) {
    const found = pickLatest(Array.from(memoryMediaFallback.values()));
    if (found) found.lastAccessedAt = Date.now();
    return found;
  }
  try {
    const all = await mediaDb.images.toArray();
    const found = pickLatest(all) ?? pickLatest(Array.from(memoryMediaFallback.values()));
    if (found) {
      void mediaDb.images.update(found.id, { lastAccessedAt: Date.now() }).catch(() => undefined);
    }
    return found;
  } catch {
    return pickLatest(Array.from(memoryMediaFallback.values()));
  }
}

export async function getMediaCacheStats(): Promise<{
  count: number;
  totalBytes: number;
  maxItems: number;
}> {
  const list = hasIndexedDb()
    ? await mediaDb.images
        .toArray()
        .catch(() => Array.from(memoryMediaFallback.values()))
    : Array.from(memoryMediaFallback.values());
  const totalBytes = list.reduce((sum, item) => sum + (item.byteSize || 0), 0);
  return { count: list.length, totalBytes, maxItems: MAX_MEDIA_CACHE_ITEMS };
}

export async function clearMediaCache(): Promise<void> {
  memoryMediaFallback.clear();
  if (hasIndexedDb()) {
    await mediaDb.images.clear().catch(() => undefined);
  }
}
