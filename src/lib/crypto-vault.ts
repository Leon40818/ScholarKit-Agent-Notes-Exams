/**
 * Zero-dependency WebCrypto local passphrase vault (PBKDF2-SHA256 150,000 iters + AES-256-GCM).
 *
 * Security invariants:
 * - Passphrase is NEVER persisted to localStorage, sessionStorage, or IndexedDB.
 * - Each encryption uses a fresh cryptographically random 16-byte salt and 12-byte IV.
 * - Output format: `sk_enc_v1:<base64(salt)>.<base64(iv)>.<base64(ciphertext)>`.
 */

export const VAULT_CIPHERTEXT_PREFIX = 'sk_enc_v1:';
const PBKDF2_ITERATIONS = 150_000;

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto subtle API is unavailable in this environment.');
  }
  return subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function isWebCryptoVaultSupported(): boolean {
  return Boolean(globalThis.crypto?.subtle && globalThis.crypto?.getRandomValues);
}

export function isEncryptedSecret(value: string | undefined | null): boolean {
  return typeof value === 'string' && value.startsWith(VAULT_CIPHERTEXT_PREFIX);
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

export async function encryptSecretWithPassphrase(
  plaintext: string,
  passphrase: string,
): Promise<string> {
  if (!plaintext) return '';
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters.');
  }
  if (isEncryptedSecret(plaintext)) return plaintext;
  const subtle = getSubtleCrypto();
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesKey(passphrase, salt, ['encrypt']);
  const cipherBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `${VAULT_CIPHERTEXT_PREFIX}${bytesToBase64(salt)}.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptSecretWithPassphrase(
  payload: string,
  passphrase: string,
): Promise<string> {
  if (!payload) return '';
  if (!isEncryptedSecret(payload)) return payload;
  if (!passphrase) {
    throw new Error('Passphrase is required to unlock encrypted API keys.');
  }
  const body = payload.slice(VAULT_CIPHERTEXT_PREFIX.length);
  const parts = body.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted secret payload.');
  }
  const [saltB64, ivB64, cipherB64] = parts;
  const salt = base64ToBytes(saltB64);
  const iv = base64ToBytes(ivB64);
  const ciphertext = base64ToBytes(cipherB64);

  const subtle = getSubtleCrypto();
  const key = await deriveAesKey(passphrase, salt, ['decrypt']);
  try {
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ciphertext as unknown as BufferSource,
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error('Incorrect passphrase or corrupted encrypted secret.');
  }
}
