/**
 * Zero-dependency ~3 KB PlantUML & Kroki encoder using native Web `CompressionStream`:
 * - PlantUML server: `deflate-raw` + PlantUML 64-char alphabet (`0-9A-Za-z-_`)
 * - Kroki.io server: standard zlib `deflate` + unpadded Base64URL (P0-6 fix)
 * - Programmatic client-side 8-line AACPS-CS academic skinparam injection (0 LLM tokens!)
 *
 * PRIVACY INVARIANT:
 * Encoding is 100% local. Sending the encoded string to any remote renderer
 * (PlantUML / Kroki) is strictly gated behind explicit user opt-in and http(s) origin.
 */

const PLANTUML_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';

const ACADEMIC_SKINPARAM_LINES = [
  'skinparam backgroundColor #FFFFFF',
  'skinparam shadowing false',
  'skinparam roundCorner 8',
  'skinparam defaultFontColor #1F2937',
  'skinparam ArrowColor #475569',
  'skinparam BorderColor #235789',
  'skinparam ClassHeaderBackgroundColor #EAF1F8',
  'skinparam SequenceParticipantBackgroundColor #EAF1F8',
];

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

export function encodeBase64UrlBytes(data: Uint8Array): string {
  let b64: string;
  if (typeof Buffer !== 'undefined') {
    b64 = Buffer.from(data).toString('base64');
  } else {
    let bin = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < data.length; i += chunkSize) {
      bin += String.fromCharCode(...data.subarray(i, i + chunkSize));
    }
    b64 = btoa(bin);
  }
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function compressWithStream(
  input: Uint8Array,
  format: 'deflate-raw' | 'deflate',
): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream(format);
    const writer = cs.writable.getWriter();
    await writer.write(
      new Uint8Array(input.buffer, input.byteOffset, input.byteLength) as unknown as BufferSource,
    );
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
  throw new Error(`Browser CompressionStream(${format}) is unavailable`);
}

/**
 * Programmatically injects a compact 8-line AACPS-CS academic skinparam header
 * into standard `@startuml` diagrams when the source does not already define custom skinparams.
 * Non-UML directives (`@startmindmap`, `@startgantt`, `@startwbs`, `@startjson`, `@startyaml`)
 * are passed through cleanly untouched.
 */
export function applyAcademicPlantUmlSkin(source: string): string {
  const trimmed = source.trim();
  if (!trimmed) return '';
  if (/\bskinparam\b|!theme\b/i.test(trimmed)) return trimmed;
  if (/^@start(?:mindmap|gantt|wbs|json|yaml|salt|ebnf|regex)/i.test(trimmed)) {
    return trimmed;
  }
  const skinBlock = ACADEMIC_SKINPARAM_LINES.join('\n');
  if (/^@startuml\b/i.test(trimmed)) {
    return trimmed.replace(/^(@startuml[^\n]*)/i, `$1\n${skinBlock}`);
  }
  return `@startuml\n${skinBlock}\n${trimmed}\n@enduml`;
}

export function isKrokiEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL((endpoint || '').trim());
    return (
      parsed.hostname.toLowerCase() === 'kroki.io' ||
      parsed.hostname.toLowerCase().endsWith('.kroki.io') ||
      /\/plantuml\/(?:svg|png)$/i.test(parsed.pathname.replace(/\/+$/, '')) &&
        !/plantuml\.com/i.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export async function encodePlantUmlSource(source: string): Promise<string> {
  const bytes = new TextEncoder().encode(source.trim());
  const deflated = await compressWithStream(bytes, 'deflate-raw');
  return encodePlantUmlBytes(deflated);
}

/**
 * Kroki-compliant zlib `deflate` + unpadded Base64URL encoder (P0-6 fix).
 */
export async function encodeKrokiSource(source: string): Promise<string> {
  const bytes = new TextEncoder().encode(source.trim());
  const deflated = await compressWithStream(bytes, 'deflate');
  return encodeBase64UrlBytes(deflated);
}

/**
 * Routes encoding automatically by endpoint (`kroki.io` -> zlib+Base64URL; `plantuml.com` ->
 * deflate-raw+PlantUML alphabet) after injecting the deterministic AACPS-CS academic skinparam.
 */
export async function encodePlantUmlForEndpoint(
  source: string,
  endpoint: string,
  options?: { injectAcademicSkin?: boolean },
): Promise<string> {
  const prepared =
    options?.injectAcademicSkin === false ? source.trim() : applyAcademicPlantUmlSkin(source);
  if (isKrokiEndpoint(endpoint)) {
    return encodeKrokiSource(prepared);
  }
  return encodePlantUmlSource(prepared);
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
