/**
 * Zero-dependency ~2 KB PlantUML encoder using native `CompressionStream('deflate-raw')`
 * and PlantUML's canonical 64-character alphabet (`0-9A-Za-z-_`).
 *
 * PRIVACY INVARIANT:
 * Encoding is 100% local. Sending the encoded string to any remote renderer
 * (PlantUML / Kroki) is strictly gated behind explicit user opt-in.
 */

const PLANTUML_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';

function encode6Bit(b: number): string {
  const idx = b & 0x3f;
  return PLANTUML_ALPHABET[idx] ?? '?';
}

function append3Bytes(b1: number, b2: number, b3: number): string {
  const c1 = b1 >> 2;
  const c2 = ((b1 & 0x3) << 4) | (b2 >> 4);
  const c3 = ((b2 & 0xf) << 2) | (b3 >> 6);
  const c4 = b3 & 0x3f;
  return encode6Bit(c1) + encode6Bit(c2) + encode6Bit(c3) + encode6Bit(c4);
}

export function encodePlantUmlBytes(data: Uint8Array): string {
  let out = '';
  for (let i = 0; i < data.length; i += 3) {
    if (i + 2 === data.length) {
      out += append3Bytes(data[i], data[i + 1], 0);
    } else if (i + 1 === data.length) {
      out += append3Bytes(data[i], 0, 0);
    } else {
      out += append3Bytes(data[i], data[i + 1], data[i + 2]);
    }
  }
  return out;
}

async function deflateRawBytes(input: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    await writer.write(new Uint8Array(input.buffer, input.byteOffset, input.byteLength) as unknown as BufferSource);
    await writer.close();
    const chunks: Uint8Array[] = [];
    const reader = cs.readable.getReader();
    let totalLen = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        totalLen += value.byteLength;
      }
    }
    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const ch of chunks) {
      merged.set(ch, offset);
      offset += ch.byteLength;
    }
    return merged;
  }
  throw new Error('Browser CompressionStream(deflate-raw) is unavailable');
}

export async function encodePlantUmlSource(source: string): Promise<string> {
  const bytes = new TextEncoder().encode(source.trim());
  const deflated = await deflateRawBytes(bytes);
  return encodePlantUmlBytes(deflated);
}

export function buildPlantUmlImageUrl(endpoint: string, encoded: string): string {
  const cleanBase = (endpoint || 'https://www.plantuml.com/plantuml/svg/').trim();
  try {
    const parsed = new URL(cleanBase);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Invalid PlantUML endpoint protocol');
    }
  } catch {
    return `https://www.plantuml.com/plantuml/svg/${encoded}`;
  }
  return `${cleanBase.replace(/\/+$/, '')}/${encoded}`;
}
