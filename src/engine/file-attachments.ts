/**
 * ScholarKit v4.1 Client-Side Multimodal File Attachment Processor (P0-5, P0-11).
 *
 * Supports:
 * - Images (PNG/JPG/WebP/GIF, <= 10 MiB): compressed via `putCachedAttachmentBlob` to JPEG q=0.82
 *   (<= 1568px edge) in `ScholarKitMediaCacheDB.attachments` (in-memory only during Privacy Mode).
 * - PDFs (<= 10 MiB): stores native binary in `attachments` table when <= 3.0 MiB for zero-overhead
 *   native pass-through on Gemini / Anthropic / OpenAI Responses; also runs Studio lazy Worker
 *   text extraction (`unpdf`) when available for text-only models.
 * - Text / Code / Markdown / JSON / YAML / CSV / SQL (<= 2 MiB): reads UTF-8 text bounded to 30,000 chars.
 */

import type { AiMessageAttachmentRef } from './db';
import { putCachedAttachmentBlob } from './media-cache';
import { extractPdfTextClientSide } from '@/engine/pdf-extractor';

export const MAX_ATTACHMENTS_PER_MESSAGE = 6;
export const MAX_IMAGE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_PDF_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_NATIVE_PDF_PASSTHROUGH_BYTES = 3 * 1024 * 1024;
export const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_TEXT_EXTRACT_CHARS_PER_FILE = 30_000;

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|bmp)$/i;
const PDF_EXT_RE = /\.pdf$/i;
const TEXT_EXT_RE =
  /\.(?:txt|md|markdown|json|yaml|yml|csv|tsv|sql|ts|tsx|js|jsx|mjs|cjs|py|java|c|cpp|h|hpp|rs|go|sh|ps1|css|html|xml|tex|bib|log|ini|toml|env\.example)$/i;

export interface PendingAttachmentItem {
  ref: AiMessageAttachmentRef;
  previewUrl?: string;
  warning?: string;
}

export function classifyAttachmentFile(file: {
  name: string;
  type: string;
}): 'image' | 'pdf' | 'text' | null {
  const mime = (file.type || '').toLowerCase();
  const name = file.name || '';
  if (mime.startsWith('image/') || IMAGE_EXT_RE.test(name)) return 'image';
  if (mime === 'application/pdf' || PDF_EXT_RE.test(name)) return 'pdf';
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    TEXT_EXT_RE.test(name)
  ) {
    return 'text';
  }
  return null;
}

export async function processUserAttachmentFile(
  file: File,
  options?: { supportsNativePdf?: boolean },
): Promise<PendingAttachmentItem> {
  const kind = classifyAttachmentFile(file);
  if (!kind) {
    throw new Error(`不支持的文件类型：${file.name}（支持图片、PDF 及常见代码/文本文件）`);
  }

  const safeName = file.name.replace(/[\r\n\u0000]/g, '').trim().slice(0, 120) || 'attachment';
  const id = `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  if (kind === 'image') {
    if (file.size > MAX_IMAGE_FILE_BYTES) {
      throw new Error(`图片「${safeName}」超过 10 MiB 上限，请先裁剪或压缩`);
    }
    const cached = await putCachedAttachmentBlob({
      id,
      kind: 'image',
      name: safeName,
      rawBlob: file,
      mimeType: file.type || 'image/jpeg',
    });
    const previewUrl =
      typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(cached.blob)
        : undefined;
    return {
      ref: {
        id: cached.id,
        kind: 'image',
        name: safeName,
        mimeType: cached.mimeType,
        byteSize: cached.byteSize,
        mediaCacheId: cached.id,
        width: cached.width,
        height: cached.height,
      },
      previewUrl,
    };
  }

  if (kind === 'pdf') {
    if (file.size > MAX_PDF_FILE_BYTES) {
      throw new Error(`PDF「${safeName}」超过 10 MiB 上限`);
    }
    let nativePdfCacheId: string | undefined;
    let warning: string | undefined;

    if (file.size <= MAX_NATIVE_PDF_PASSTHROUGH_BYTES) {
      const cached = await putCachedAttachmentBlob({
        id,
        kind: 'pdf',
        name: safeName,
        rawBlob: file,
        mimeType: 'application/pdf',
        skipCompression: true,
      });
      nativePdfCacheId = cached.id;
    }

    // Attempt client-side text extraction (Studio lazy Worker `unpdf`; Portable returns stub)
    // Skip local extraction if native PDF pass-through is already supported & small?
    // Extracting fallback text in Studio too guarantees switching models mid-thread still works!
    let extractedText = '';
    let pageCount: number | undefined;
    let truncated = false;

    if (!options?.supportsNativePdf || !nativePdfCacheId) {
      const buf = await file.arrayBuffer();
      const extracted = await extractPdfTextClientSide(buf, {
        maxChars: MAX_TEXT_EXTRACT_CHARS_PER_FILE,
      });
      extractedText = extracted.text;
      if (extracted.pageCount > 0) pageCount = extracted.pageCount;
      truncated = extracted.truncated;
      if (!extractedText && !nativePdfCacheId) {
        throw new Error(
          extracted.error ||
            `无法解析 PDF「${safeName}」（超过 3 MiB 无法原生透传且未提取到文本）`,
        );
      }
      if (!extractedText && extracted.unsupportedInPortable && nativePdfCacheId) {
        warning =
          '便携版已保留原生 PDF 透传（≤ 3 MiB），需配合 Gemini / Claude / OpenAI Responses 模型使用';
      } else if (extracted.error && !extractedText) {
        warning = extracted.error;
      }
    }

    return {
      ref: {
        id,
        kind: 'pdf',
        name: safeName,
        mimeType: 'application/pdf',
        byteSize: file.size,
        ...(nativePdfCacheId ? { nativePdfCacheId } : {}),
        ...(extractedText ? { extractedText } : {}),
        ...(pageCount ? { pageCount } : {}),
        ...(truncated ? { truncated: true } : {}),
      },
      ...(warning ? { warning } : {}),
    };
  }

  // Text / code / markdown file
  if (file.size > MAX_TEXT_FILE_BYTES) {
    throw new Error(`文本文件「${safeName}」超过 2 MiB 上限`);
  }
  const rawText = await file.text();
  const truncated = rawText.length > MAX_TEXT_EXTRACT_CHARS_PER_FILE;
  const extractedText = truncated
    ? rawText.slice(0, MAX_TEXT_EXTRACT_CHARS_PER_FILE)
    : rawText;

  return {
    ref: {
      id,
      kind: 'text',
      name: safeName,
      mimeType: file.type || 'text/plain',
      byteSize: file.size,
      extractedText,
      ...(truncated ? { truncated: true } : {}),
    },
    ...(truncated
      ? { warning: `文本超过 ${MAX_TEXT_EXTRACT_CHARS_PER_FILE.toLocaleString()} 字，已自动截断` }
      : {}),
  };
}
