/**
 * Compact, high-compression vector codec for per-question Exam Scratchpad pages.
 *
 * Pipeline:
 * 1. Ramer-Douglas-Peucker simplification (`epsilon = 0.8px`) removes redundant collinear points.
 * 2. 0.5px integer quantization + delta encoding produces compact integer tuples
 *    `[colorIdx, widthHalfPx, x0, y0, dx1, dy1, ...]`.
 * 3. Compact binary packing (ZigZag + LEB128 varints) + native `CompressionStream('gzip')`
 *    with transparent UTF-8 JSON fallback when CompressionStream is unavailable.
 *
 * Target budget: 60 pages x 240 strokes = 14,400 strokes compresses well under 500 KB total.
 */

export const SCRATCHPAD_PAYLOAD_VERSION = 1 as const;
export const MAX_STROKES_PER_PAGE = 2000;
export const DEFAULT_RDP_EPSILON_PX = 0.8;
export const SCRATCHPAD_COORD_SCALE = 2; // 1px = 2 half-px integer units
export const SCRATCHPAD_TTL_MS = 86_400_000; // 24 hours

export interface ScratchpadPoint {
  x: number;
  y: number;
}

export interface RawScratchpadStroke {
  colorIdx: number;
  widthPx: number;
  points: readonly ScratchpadPoint[];
}

/**
 * Compact quantized delta-encoded stroke tuple:
 * `[colorIdx, widthHalfPx, x0, y0, dx1, dy1, dx2, dy2, ...]`
 * where coordinates and width are quantized to `0.5px` integer units.
 */
export type CompactStrokeTuple = [
  colorIdx: number,
  widthHalfPx: number,
  x0: number,
  y0: number,
  ...deltas: number[],
];

export type CompactScratchpadShape =
  | {
      t: 'line';
      c: number;
      sw: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    }
  | {
      t: 'rect';
      c: number;
      sw: number;
      x: number;
      y: number;
      w: number;
      h: number;
      a?: number;
    }
  | {
      t: 'circle';
      c: number;
      sw: number;
      cx: number;
      cy: number;
      r: number;
    };

export interface CompactScratchpadText {
  x: number;
  y: number;
  text: string;
  colorIdx: number;
  fontSize: number;
  angle?: number;
}

export interface CompactScratchpadPayload {
  v: 1;
  s: CompactStrokeTuple[];
  shapes: CompactScratchpadShape[];
  texts: CompactScratchpadText[];
}

export function createEmptyScratchpadPayload(): CompactScratchpadPayload {
  return {
    v: SCRATCHPAD_PAYLOAD_VERSION,
    s: [],
    shapes: [],
    texts: [],
  };
}

/** Quantizes a CSS pixel coordinate/width to `0.5px` integer units. */
export function quantizeHalfPx(px: number): number {
  if (!Number.isFinite(px)) return 0;
  return Math.round(px * SCRATCHPAD_COORD_SCALE);
}

/** Converts a `0.5px` integer unit back to CSS pixels. */
export function dequantizeHalfPx(halfPx: number): number {
  if (!Number.isFinite(halfPx)) return 0;
  return halfPx / SCRATCHPAD_COORD_SCALE;
}

function perpendicularDistanceSq(
  p: ScratchpadPoint,
  a: ScratchpadPoint,
  b: ScratchpadPoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const px = p.x - a.x;
    const py = p.y - a.y;
    return px * px + py * py;
  }
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  const ex = p.x - projX;
  const ey = p.y - projY;
  return ex * ex + ey * ey;
}

/**
 * Iterative Ramer-Douglas-Peucker polyline simplification (stack-safe for long strokes).
 */
export function simplifyPointsRdp(
  points: readonly ScratchpadPoint[],
  epsilon: number = DEFAULT_RDP_EPSILON_PX,
): ScratchpadPoint[] {
  const len = points.length;
  if (len <= 2) {
    return points.map((p) => ({ x: p.x, y: p.y }));
  }
  const eps = Number.isFinite(epsilon) && epsilon >= 0 ? epsilon : DEFAULT_RDP_EPSILON_PX;
  const epsSq = eps * eps;
  const keep = new Uint8Array(len);
  keep[0] = 1;
  keep[len - 1] = 1;

  const stack: Array<[number, number]> = [[0, len - 1]];
  while (stack.length > 0) {
    const segment = stack.pop()!;
    const start = segment[0];
    const end = segment[1];
    if (end - start <= 1) continue;

    let maxDistSq = -1;
    let index = -1;
    const a = points[start];
    const b = points[end];
    for (let i = start + 1; i < end; i++) {
      const distSq = perpendicularDistanceSq(points[i], a, b);
      if (distSq > maxDistSq) {
        maxDistSq = distSq;
        index = i;
      }
    }

    if (index !== -1 && maxDistSq > epsSq) {
      keep[index] = 1;
      stack.push([start, index]);
      stack.push([index, end]);
    }
  }

  const out: ScratchpadPoint[] = [];
  for (let i = 0; i < len; i++) {
    if (keep[i]) {
      out.push({ x: points[i].x, y: points[i].y });
    }
  }
  return out;
}

/**
 * Encodes a raw pixel-space stroke with RDP simplification (`epsilon = 0.8px`),
 * `0.5px` integer quantization, and delta encoding into `[colorIdx, widthHalfPx, x0, y0, dx1, dy1, ...]`.
 */
export function encodeStrokeToCompact(
  stroke: RawScratchpadStroke,
  options?: { epsilon?: number },
): CompactStrokeTuple {
  const colorIdx = Math.max(0, Math.round(Number.isFinite(stroke.colorIdx) ? stroke.colorIdx : 0));
  const widthHalfPx = Math.max(1, quantizeHalfPx(stroke.widthPx));
  const pts = stroke.points;
  if (!pts || pts.length === 0) {
    return [colorIdx, widthHalfPx, 0, 0];
  }

  const simplified =
    pts.length > 2
      ? simplifyPointsRdp(pts, options?.epsilon ?? DEFAULT_RDP_EPSILON_PX)
      : pts;

  let prevX = quantizeHalfPx(simplified[0].x);
  let prevY = quantizeHalfPx(simplified[0].y);
  const tuple: CompactStrokeTuple = [colorIdx, widthHalfPx, prevX, prevY];

  for (let i = 1; i < simplified.length; i++) {
    const qx = quantizeHalfPx(simplified[i].x);
    const qy = quantizeHalfPx(simplified[i].y);
    const dx = qx - prevX;
    const dy = qy - prevY;
    if (dx === 0 && dy === 0) continue;
    tuple.push(dx, dy);
    prevX = qx;
    prevY = qy;
  }

  return tuple;
}

/**
 * Decodes a compact quantized delta stroke tuple back into pixel-space points.
 */
export function decodeStrokeFromCompact(tuple: readonly number[]): RawScratchpadStroke {
  const colorIdx = Math.max(0, Math.round(Number.isFinite(tuple[0]) ? tuple[0] : 0));
  const widthHalfPx = Math.max(1, Math.round(Number.isFinite(tuple[1]) ? tuple[1] : 2));
  const points: ScratchpadPoint[] = [];

  if (tuple.length >= 4) {
    let accX = Math.round(Number.isFinite(tuple[2]) ? tuple[2] : 0);
    let accY = Math.round(Number.isFinite(tuple[3]) ? tuple[3] : 0);
    points.push({ x: dequantizeHalfPx(accX), y: dequantizeHalfPx(accY) });

    for (let i = 4; i + 1 < tuple.length; i += 2) {
      accX += Math.round(Number.isFinite(tuple[i]) ? tuple[i] : 0);
      accY += Math.round(Number.isFinite(tuple[i + 1]) ? tuple[i + 1] : 0);
      points.push({ x: dequantizeHalfPx(accX), y: dequantizeHalfPx(accY) });
    }
  }

  return {
    colorIdx,
    widthPx: dequantizeHalfPx(widthHalfPx),
    points,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Binary Frame Packing (Magic 'S','P',0x01 + ZigZag Varints) + Gzip / UTF-8
// ─────────────────────────────────────────────────────────────────────────────

const BINARY_MAGIC_0 = 0x53; // 'S'
const BINARY_MAGIC_1 = 0x50; // 'P'
const BINARY_FORMAT_VERSION = 0x01;
const GZIP_MAGIC_0 = 0x1f;
const GZIP_MAGIC_1 = 0x8b;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function safeInt(n: unknown, fallback = 0): number {
  return typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : fallback;
}

function safeFinite(n: unknown, fallback = 0): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

function sanitizeStrokeTuple(raw: unknown): CompactStrokeTuple | null {
  if (!Array.isArray(raw) || raw.length < 4) return null;
  // Ensure even length (2 header fields + 2*N coordinates/deltas)
  const usableLen = raw.length % 2 === 0 ? raw.length : raw.length - 1;
  const colorIdx = Math.max(0, safeInt(raw[0], 0));
  const widthHalfPx = Math.max(1, safeInt(raw[1], 2));
  const x0 = safeInt(raw[2], 0);
  const y0 = safeInt(raw[3], 0);
  const out: CompactStrokeTuple = [colorIdx, widthHalfPx, x0, y0];
  for (let i = 4; i < usableLen; i++) {
    out.push(safeInt(raw[i], 0));
  }
  return out;
}

function sanitizeShape(raw: unknown): CompactScratchpadShape | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const c = Math.max(0, safeInt(obj.c, 0));
  const sw = Math.max(1, safeInt(obj.sw, 2));
  if (obj.t === 'line') {
    return {
      t: 'line',
      c,
      sw,
      x1: safeInt(obj.x1, 0),
      y1: safeInt(obj.y1, 0),
      x2: safeInt(obj.x2, 0),
      y2: safeInt(obj.y2, 0),
    };
  }
  if (obj.t === 'rect') {
    const a = typeof obj.a === 'number' && Number.isFinite(obj.a) ? Math.round(obj.a) : undefined;
    return {
      t: 'rect',
      c,
      sw,
      x: safeInt(obj.x, 0),
      y: safeInt(obj.y, 0),
      w: safeInt(obj.w, 0),
      h: safeInt(obj.h, 0),
      ...(a !== undefined && a !== 0 ? { a } : {}),
    };
  }
  if (obj.t === 'circle') {
    return {
      t: 'circle',
      c,
      sw,
      cx: safeInt(obj.cx, 0),
      cy: safeInt(obj.cy, 0),
      r: Math.max(0, safeInt(obj.r, 0)),
    };
  }
  return null;
}

function sanitizeTextBlock(raw: unknown): CompactScratchpadText | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.text !== 'string') return null;
  const angle =
    typeof obj.angle === 'number' && Number.isFinite(obj.angle)
      ? Math.round(obj.angle)
      : undefined;
  return {
    x: safeFinite(obj.x, 0),
    y: safeFinite(obj.y, 0),
    text: obj.text,
    colorIdx: Math.max(0, safeInt(obj.colorIdx, 0)),
    fontSize: Math.max(8, Math.min(128, safeFinite(obj.fontSize, 16))),
    ...(angle !== undefined && angle !== 0 ? { angle } : {}),
  };
}

export function normalizeCompactScratchpadPayload(
  raw: unknown,
): CompactScratchpadPayload {
  if (!raw || typeof raw !== 'object') {
    return createEmptyScratchpadPayload();
  }
  const obj = raw as Record<string, unknown>;
  const rawStrokes = Array.isArray(obj.s) ? obj.s : [];
  const s: CompactStrokeTuple[] = [];
  for (let i = 0; i < rawStrokes.length && s.length < MAX_STROKES_PER_PAGE; i++) {
    const clean = sanitizeStrokeTuple(rawStrokes[i]);
    if (clean) s.push(clean);
  }
  const shapes: CompactScratchpadShape[] = Array.isArray(obj.shapes)
    ? obj.shapes
        .map((item) => sanitizeShape(item))
        .filter((item): item is CompactScratchpadShape => item !== null)
    : [];
  const texts: CompactScratchpadText[] = Array.isArray(obj.texts)
    ? obj.texts
        .map((item) => sanitizeTextBlock(item))
        .filter((item): item is CompactScratchpadText => item !== null)
    : [];
  return {
    v: SCRATCHPAD_PAYLOAD_VERSION,
    s,
    shapes,
    texts,
  };
}

function writeUnsignedVarint(out: number[], value: number): void {
  let v = Math.max(0, Math.floor(value));
  while (v >= 0x80) {
    out.push((v % 0x80) | 0x80);
    v = Math.floor(v / 0x80);
  }
  out.push(v);
}

function writeSignedVarint(out: number[], value: number): void {
  const n = Math.round(value);
  const zigzag = n >= 0 ? n * 2 : -n * 2 - 1;
  writeUnsignedVarint(out, zigzag);
}

function readUnsignedVarint(bytes: Uint8Array, offsetRef: { pos: number }): number {
  let result = 0;
  let multiplier = 1;
  while (offsetRef.pos < bytes.length) {
    const byte = bytes[offsetRef.pos++];
    result += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) return result;
    multiplier *= 128;
    if (multiplier > Number.MAX_SAFE_INTEGER) {
      throw new Error('Scratchpad binary varint overflow');
    }
  }
  throw new Error('Unexpected end of scratchpad binary stream');
}

function readSignedVarint(bytes: Uint8Array, offsetRef: { pos: number }): number {
  const u = readUnsignedVarint(bytes, offsetRef);
  return u % 2 === 0 ? u / 2 : -(u + 1) / 2;
}

function packBinaryPayload(payload: CompactScratchpadPayload): Uint8Array {
  const out: number[] = [BINARY_MAGIC_0, BINARY_MAGIC_1, BINARY_FORMAT_VERSION];
  writeUnsignedVarint(out, payload.s.length);
  let prevStartX = 0;
  let prevStartY = 0;
  for (const stroke of payload.s) {
    const deltaPairCount = Math.max(0, Math.floor((stroke.length - 4) / 2));
    // Pack colorIdx (low 4 bits) and widthHalfPx (upper bits) when small, or separate varints
    writeUnsignedVarint(out, stroke[0]); // colorIdx
    writeUnsignedVarint(out, stroke[1]); // widthHalfPx
    writeSignedVarint(out, stroke[2] - prevStartX); // delta x0 across strokes
    writeSignedVarint(out, stroke[3] - prevStartY); // delta y0 across strokes
    prevStartX = stroke[2];
    prevStartY = stroke[3];
    writeUnsignedVarint(out, deltaPairCount);
    let prevDx = 0;
    let prevDy = 0;
    for (let i = 0; i < deltaPairCount; i++) {
      const dx = stroke[4 + i * 2];
      const dy = stroke[5 + i * 2];
      // Second-order delta (acceleration) stays tightly clustered near 0 on smooth curves
      writeSignedVarint(out, dx - prevDx);
      writeSignedVarint(out, dy - prevDy);
      prevDx = dx;
      prevDy = dy;
    }
  }

  const extrasBytes =
    payload.shapes.length > 0 || payload.texts.length > 0
      ? textEncoder.encode(JSON.stringify({ shapes: payload.shapes, texts: payload.texts }))
      : new Uint8Array(0);
  writeUnsignedVarint(out, extrasBytes.byteLength);
  for (let i = 0; i < extrasBytes.byteLength; i++) {
    out.push(extrasBytes[i]);
  }
  return new Uint8Array(out);
}

function unpackBinaryPayload(bytes: Uint8Array): CompactScratchpadPayload {
  const ref = { pos: 3 };
  const strokeCount = Math.min(MAX_STROKES_PER_PAGE, readUnsignedVarint(bytes, ref));
  const s: CompactStrokeTuple[] = [];
  let prevStartX = 0;
  let prevStartY = 0;
  for (let i = 0; i < strokeCount; i++) {
    const colorIdx = readUnsignedVarint(bytes, ref);
    const widthHalfPx = Math.max(1, readUnsignedVarint(bytes, ref));
    const x0 = prevStartX + readSignedVarint(bytes, ref);
    const y0 = prevStartY + readSignedVarint(bytes, ref);
    prevStartX = x0;
    prevStartY = y0;
    const deltaPairCount = readUnsignedVarint(bytes, ref);
    const tuple: CompactStrokeTuple = [colorIdx, widthHalfPx, x0, y0];
    let prevDx = 0;
    let prevDy = 0;
    for (let j = 0; j < deltaPairCount; j++) {
      const dx = prevDx + readSignedVarint(bytes, ref);
      const dy = prevDy + readSignedVarint(bytes, ref);
      prevDx = dx;
      prevDy = dy;
      tuple.push(dx, dy);
    }
    s.push(tuple);
  }

  const extrasLen = readUnsignedVarint(bytes, ref);
  let shapes: CompactScratchpadShape[] = [];
  let texts: CompactScratchpadText[] = [];
  if (extrasLen > 0) {
    if (ref.pos + extrasLen > bytes.byteLength) {
      throw new Error('Truncated scratchpad extras payload');
    }
    const extrasJson = textDecoder.decode(bytes.subarray(ref.pos, ref.pos + extrasLen));
    const parsed = JSON.parse(extrasJson) as { shapes?: unknown; texts?: unknown };
    const normalized = normalizeCompactScratchpadPayload({
      v: SCRATCHPAD_PAYLOAD_VERSION,
      s: [],
      shapes: parsed.shapes,
      texts: parsed.texts,
    });
    shapes = normalized.shapes;
    texts = normalized.texts;
  }

  return {
    v: SCRATCHPAD_PAYLOAD_VERSION,
    s,
    shapes,
    texts,
  };
}

function toStandaloneArrayBufferUint8(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return copy;
}

async function readStreamToUint8Array(
  readable: ReadableStream<Uint8Array>,
): Promise<Uint8Array> {
  const reader = readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLen = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        totalLen += value.byteLength;
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function gzipCompressBytes(raw: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    const readPromise = readStreamToUint8Array(cs.readable);
    await writer.write(toStandaloneArrayBufferUint8(raw));
    await writer.close();
    return await readPromise;
  } catch {
    return null;
  }
}

async function gzipDecompressBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream("gzip") is unavailable in this environment');
  }
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  const readPromise = readStreamToUint8Array(ds.readable);
  await writer.write(toStandaloneArrayBufferUint8(compressed));
  await writer.close();
  return await readPromise;
}

/**
 * Encodes a `CompactScratchpadPayload` into compressed `Uint8Array` bytes.
 * Uses compact ZigZag-varint binary packing + native `CompressionStream('gzip')`,
 * falling back cleanly to plain UTF-8 JSON bytes when gzip streaming is unavailable.
 */
export async function encodeScratchpadPayload(
  payload: CompactScratchpadPayload,
): Promise<Uint8Array> {
  const normalized = normalizeCompactScratchpadPayload(payload);
  const packed = packBinaryPayload(normalized);
  const gzipped = await gzipCompressBytes(packed);
  if (gzipped) {
    return gzipped;
  }
  // Safe plain UTF-8 JSON fallback for runtimes without CompressionStream('gzip')
  return textEncoder.encode(JSON.stringify(normalized));
}

/**
 * Decodes compressed `Uint8Array` bytes (Gzip-packed binary, raw packed binary, or plain UTF-8 JSON)
 * back into a normalized `CompactScratchpadPayload`.
 */
export async function decodeScratchpadPayload(
  bytes: Uint8Array,
): Promise<CompactScratchpadPayload> {
  if (!bytes || bytes.byteLength === 0) {
    return createEmptyScratchpadPayload();
  }

  let raw = bytes;
  if (raw.byteLength >= 2 && raw[0] === GZIP_MAGIC_0 && raw[1] === GZIP_MAGIC_1) {
    raw = await gzipDecompressBytes(raw);
  }

  if (
    raw.byteLength >= 3 &&
    raw[0] === BINARY_MAGIC_0 &&
    raw[1] === BINARY_MAGIC_1 &&
    raw[2] === BINARY_FORMAT_VERSION
  ) {
    return unpackBinaryPayload(raw);
  }

  // Fallback UTF-8 JSON decoder (also supports gzipped UTF-8 JSON payloads)
  const jsonText = textDecoder.decode(raw).trim();
  if (!jsonText) {
    return createEmptyScratchpadPayload();
  }
  const parsed: unknown = JSON.parse(jsonText);
  return normalizeCompactScratchpadPayload(parsed);
}
