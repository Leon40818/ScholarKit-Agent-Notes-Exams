import Dexie, { type Table } from 'dexie';
import { isLocalFileOnlyActive } from './local-file-mount';

/**
 * Dedicated browser-only media cache for AI-generated illustrations & multimodal attachments.
 * STRICT ISOLATION INVARIANTS (P0-11):
 * - Generated illustrations stored ONLY in `images` table (WebP Blob <= 1280px, LRU <= 50 items, indexed by `promptKey`).
 * - User attachments (images <= 1568px JPEG q=0.82, native PDF binaries) stored ONLY in `attachments` table
 *   (LRU <= 40 items and <= 80 MiB total) so attachments never evict or downsample generated illustrations.
 * - NEVER embedded as Base64 into `AiThreadRecord` or exported into `.scholarkit.json`.
 * - When `isLocalFileOnlyActive()` (Local-File-Only Privacy Mode) is enabled, ALL reads/writes stay
 *   strictly in bounded in-memory Maps and NEVER touch IndexedDB.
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

export type CachedAttachmentKind = 'image' | 'pdf';

export interface CachedAttachmentRecord {
  id: string;
  kind: CachedAttachmentKind;
  name: string;
  mimeType: string;
  blob: Blob;
  byteSize: number;
  width?: number;
  height?: number;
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

export const MAX_ATTACHMENT_CACHE_ITEMS = 40;
export const MAX_ATTACHMENT_CACHE_BYTES = 80 * 1024 * 1024; // 80 MiB
export const MAX_ATTACHMENT_IMAGE_EDGE_PX = 1568;

class ScholarKitMediaCacheDB extends Dexie {
  images!: Table<CachedAiImageRecord, string>;
  attachments!: Table<CachedAttachmentRecord, string>;

  constructor() {
    super('ScholarKitMediaCacheDB');
    this.version(1).stores({
      images: 'id, lastAccessedAt, createdAt',
    });
    this.version(2).stores({
      images: 'id, promptKey, lastAccessedAt, createdAt',
      attachments: 'id, kind, lastAccessedAt, createdAt',
    });
  }
}

const mediaDb = new ScholarKitMediaCacheDB();
const memoryMediaFallback = new Map<string, CachedAiImageRecord>();
const memoryAttachmentFallback = new Map<string, CachedAttachmentRecord>();
let lastCreatedTimestamp = 0;

function nextMonotonicTimestamp(): number {
  const now = Date.now();
  lastCreatedTimestamp = now > lastCreatedTimestamp ? now : lastCreatedTimestamp + 1;
  return lastCreatedTimestamp;
}

function canUseIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && !isLocalFileOnlyActive();
}

function pruneMemoryAttachments(): void {
  let totalBytes = 0;
  for (const item of memoryAttachmentFallback.values()) {
    totalBytes += item.byteSize || 0;
  }
  if (
    memoryAttachmentFallback.size <= MAX_ATTACHMENT_CACHE_ITEMS &&
    totalBytes <= MAX_ATTACHMENT_CACHE_BYTES
  ) {
    return;
  }
  const sorted = Array.from(memoryAttachmentFallback.values()).sort(
    (a, b) => a.lastAccessedAt - b.lastAccessedAt,
  );
  for (const old of sorted) {
    if (
      memoryAttachmentFallback.size <= MAX_ATTACHMENT_CACHE_ITEMS &&
      totalBytes <= MAX_ATTACHMENT_CACHE_BYTES
    ) {
      break;
    }
    memoryAttachmentFallback.delete(old.id);
    totalBytes -= old.byteSize || 0;
  }
}

/**
 * Compresses an AI-generated illustration Blob via DOM Canvas into WebP (<=1280px edge).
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

/**
 * Compresses a user-attached image into JPEG (quality 0.82, max edge <= 1568px)
 * for 100% compatibility across all 4 LLM vision protocols & relays while preserving
 * crisp formula/screenshot legibility.
 */
export async function compressAttachmentImageToJpeg(rawBlob: Blob): Promise<{
  blob: Blob;
  mimeType: string;
  width?: number;
  height?: number;
}> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return { blob: rawBlob, mimeType: rawBlob.type || 'image/jpeg' };
  }
  try {
    const bitmap = await createImageBitmap(rawBlob);
    const scale = Math.min(
      1,
      MAX_ATTACHMENT_IMAGE_EDGE_PX / Math.max(bitmap.width, bitmap.height, 1),
    );
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return {
        blob: rawBlob,
        mimeType: rawBlob.type || 'image/jpeg',
        width: bitmap.width,
        height: bitmap.height,
      };
    }
    // Paint white background first so transparent PNG diagrams stay crisp in JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const jpegBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82);
    });
    if (jpegBlob && jpegBlob.size > 0) {
      return { blob: jpegBlob, mimeType: 'image/jpeg', width, height };
    }
    return { blob: rawBlob, mimeType: rawBlob.type || 'image/jpeg', width, height };
  } catch {
    return { blob: rawBlob, mimeType: rawBlob.type || 'image/jpeg' };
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

  if (!canUseIndexedDb()) {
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
  if (!canUseIndexedDb()) {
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

/**
 * Indexed lookup by `promptKey` (v2 index) — avoids full-table Blob deserialization.
 */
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
  if (!canUseIndexedDb()) {
    const found = pickLatest(Array.from(memoryMediaFallback.values()));
    if (found) found.lastAccessedAt = Date.now();
    return found;
  }
  try {
    const matched = await mediaDb.images.where('promptKey').equals(promptKey).toArray();
    const found = pickLatest(matched) ?? pickLatest(Array.from(memoryMediaFallback.values()));
    if (found) {
      void mediaDb.images.update(found.id, { lastAccessedAt: Date.now() }).catch(() => undefined);
    }
    return found;
  } catch {
    return pickLatest(Array.from(memoryMediaFallback.values()));
  }
}

export async function putCachedAttachmentBlob(input: {
  id?: string;
  kind: CachedAttachmentKind;
  name: string;
  rawBlob: Blob;
  mimeType?: string;
  skipCompression?: boolean;
}): Promise<CachedAttachmentRecord> {
  let blob = input.rawBlob;
  let mimeType = input.mimeType || input.rawBlob.type || (input.kind === 'pdf' ? 'application/pdf' : 'image/jpeg');
  let width: number | undefined;
  let height: number | undefined;

  if (input.kind === 'image' && !input.skipCompression) {
    const compressed = await compressAttachmentImageToJpeg(input.rawBlob);
    blob = compressed.blob;
    mimeType = compressed.mimeType;
    width = compressed.width;
    height = compressed.height;
  }

  const now = nextMonotonicTimestamp();
  const record: CachedAttachmentRecord = {
    id: input.id ?? `att-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    kind: input.kind,
    name: input.name.slice(0, 120),
    mimeType,
    blob,
    byteSize: blob.size,
    width,
    height,
    createdAt: now,
    lastAccessedAt: now,
  };

  if (!canUseIndexedDb()) {
    memoryAttachmentFallback.set(record.id, record);
    pruneMemoryAttachments();
    return record;
  }

  try {
    await mediaDb.attachments.put(record);
    const allMeta = await mediaDb.attachments.orderBy('lastAccessedAt').toArray();
    let totalBytes = allMeta.reduce((sum, item) => sum + (item.byteSize || 0), 0);
    const toDelete: string[] = [];
    let remainingCount = allMeta.length;
    for (const item of allMeta) {
      if (
        remainingCount <= MAX_ATTACHMENT_CACHE_ITEMS &&
        totalBytes <= MAX_ATTACHMENT_CACHE_BYTES
      ) {
        break;
      }
      if (item.id === record.id) continue;
      toDelete.push(item.id);
      remainingCount--;
      totalBytes -= item.byteSize || 0;
    }
    if (toDelete.length > 0) {
      await mediaDb.attachments.bulkDelete(toDelete);
    }
  } catch {
    memoryAttachmentFallback.set(record.id, record);
    pruneMemoryAttachments();
  }
  return record;
}

export async function getCachedAttachmentRecord(
  id: string,
): Promise<CachedAttachmentRecord | null> {
  if (!id) return null;
  if (!canUseIndexedDb()) {
    const found = memoryAttachmentFallback.get(id) ?? null;
    if (found) found.lastAccessedAt = Date.now();
    return found;
  }
  try {
    const found = await mediaDb.attachments.get(id);
    if (!found) return memoryAttachmentFallback.get(id) ?? null;
    void mediaDb.attachments.update(id, { lastAccessedAt: Date.now() }).catch(() => undefined);
    return found;
  } catch {
    return memoryAttachmentFallback.get(id) ?? null;
  }
}

export async function deleteCachedAttachmentRecord(id: string): Promise<void> {
  if (!id) return;
  memoryAttachmentFallback.delete(id);
  if (canUseIndexedDb()) {
    await mediaDb.attachments.delete(id).catch(() => undefined);
  }
}

export async function getMediaCacheStats(): Promise<{
  count: number;
  totalBytes: number;
  maxItems: number;
  attachmentCount: number;
  attachmentBytes: number;
  maxAttachments: number;
}> {
  const imageList = canUseIndexedDb()
    ? await mediaDb.images
        .toArray()
        .catch(() => Array.from(memoryMediaFallback.values()))
    : Array.from(memoryMediaFallback.values());
  const attList = canUseIndexedDb()
    ? await mediaDb.attachments
        .toArray()
        .catch(() => Array.from(memoryAttachmentFallback.values()))
    : Array.from(memoryAttachmentFallback.values());

  const totalBytes = imageList.reduce((sum, item) => sum + (item.byteSize || 0), 0);
  const attachmentBytes = attList.reduce((sum, item) => sum + (item.byteSize || 0), 0);
  return {
    count: imageList.length,
    totalBytes,
    maxItems: MAX_MEDIA_CACHE_ITEMS,
    attachmentCount: attList.length,
    attachmentBytes,
    maxAttachments: MAX_ATTACHMENT_CACHE_ITEMS,
  };
}

export async function clearMediaCache(): Promise<void> {
  memoryMediaFallback.clear();
  if (canUseIndexedDb()) {
    await mediaDb.images.clear().catch(() => undefined);
  }
}

export async function clearAttachmentCache(): Promise<void> {
  memoryAttachmentFallback.clear();
  if (canUseIndexedDb()) {
    await mediaDb.attachments.clear().catch(() => undefined);
  }
}
