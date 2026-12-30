/**
 * Studio target PDF text extractor (P0-5):
 * Lazily spawns a dedicated module Web Worker that imports `unpdf` on demand.
 * Main Studio bundle adds 0 KB of PDF parsing code and never blocks the UI thread.
 */

import type { PdfWorkerResponse } from './pdf-extractor.worker';

export interface PdfExtractResult {
  text: string;
  pageCount: number;
  truncated: boolean;
  unsupportedInPortable?: boolean;
  error?: string;
}

const DEFAULT_MAX_CHARS = 30_000;
const DEFAULT_MAX_PAGES = 40;
const WORKER_TIMEOUT_MS = 15_000;

export async function extractPdfTextClientSide(
  buffer: ArrayBuffer,
  options?: { maxChars?: number; maxPages?: number },
): Promise<PdfExtractResult> {
  const maxChars = options?.maxChars ?? DEFAULT_MAX_CHARS;
  const maxPages = options?.maxPages ?? DEFAULT_MAX_PAGES;

  if (typeof Worker !== 'undefined') {
    return new Promise<PdfExtractResult>((resolve) => {
      let settled = false;
      const worker = new Worker(new URL('./pdf-extractor.worker.ts', import.meta.url), {
        type: 'module',
      });
      const finish = (res: PdfExtractResult) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        worker.terminate();
        resolve(res);
      };
      const timer = window.setTimeout(() => {
        finish({
          text: '',
          pageCount: 0,
          truncated: false,
          error: 'PDF 文本解析超时（15s），建议切换支持原生 PDF 的模型（Gemini / Claude / OpenAI Responses）',
        });
      }, WORKER_TIMEOUT_MS);

      worker.onmessage = (evt: MessageEvent<unknown>) => {
        const data = evt.data as Partial<PdfWorkerResponse> | null | undefined;
        // Ignore PDF.js internal worker bootstrap frames (e.g. `{ sourceName: 'worker', action: 'ready' }`)
        if (!data || data.kind !== 'sk_pdf_extract_result') return;
        if (data.ok) {
          finish({
            text: data.text ?? '',
            pageCount: data.pageCount ?? 0,
            truncated: Boolean(data.truncated),
          });
        } else {
          finish({
            text: '',
            pageCount: 0,
            truncated: false,
            error: data.error || 'PDF 文本解析失败',
          });
        }
      };
      worker.onerror = (err) => {
        finish({
          text: '',
          pageCount: 0,
          truncated: false,
          error: err.message || 'PDF 解析 Worker 加载失败',
        });
      };

      const copy = buffer.slice(0);
      worker.postMessage(
        { kind: 'sk_pdf_extract_request', buffer: copy, maxChars, maxPages },
        [copy],
      );
    });
  }

  // Non-browser fallback (Node tests only): use dynamic specifier so Vite does NOT bundle
  // a second duplicate 1.34 MiB copy of pdfjs alongside `pdf-extractor.worker.ts`.
  try {
    const unpdfPkg = ['un', 'pdf'].join('');
    const { extractText, getDocumentProxy } = (await import(
      /* @vite-ignore */ unpdfPkg
    )) as typeof import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const totalPages = pdf.numPages || 0;
    const { text: pages } = await extractText(pdf, { mergePages: false });
    const limited = Array.isArray(pages) ? pages.slice(0, maxPages) : [String(pages ?? '')];
    let combined = limited
      .map((pageText, idx) => `--- Page ${idx + 1} ---\n${String(pageText ?? '').trim()}`)
      .join('\n\n')
      .trim();
    let truncated = totalPages > maxPages;
    if (combined.length > maxChars) {
      combined = combined.slice(0, maxChars);
      truncated = true;
    }
    return { text: combined, pageCount: totalPages, truncated };
  } catch (err) {
    return {
      text: '',
      pageCount: 0,
      truncated: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
