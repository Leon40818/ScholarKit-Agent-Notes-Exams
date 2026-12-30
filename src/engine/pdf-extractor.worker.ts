/**
 * Studio-only Web Worker for client-side PDF text extraction using `unpdf`.
 * Loaded lazily on demand when a user attaches a PDF so main Studio bundle stays +0 KB
 * and UI thread stays 100% responsive.
 */

export interface PdfWorkerRequest {
  kind: 'sk_pdf_extract_request';
  buffer: ArrayBuffer;
  maxChars: number;
  maxPages: number;
}

export interface PdfWorkerResponse {
  kind: 'sk_pdf_extract_result';
  ok: boolean;
  text: string;
  pageCount: number;
  truncated: boolean;
  error?: string;
}

self.addEventListener('message', async (event: MessageEvent<unknown>) => {
  const payload = event.data as Partial<PdfWorkerRequest> | null | undefined;
  // Strictly ignore PDF.js internal worker bootstrap messages on the shared worker channel
  if (!payload || payload.kind !== 'sk_pdf_extract_request' || !(payload.buffer instanceof ArrayBuffer)) {
    return;
  }
  const buffer = payload.buffer;
  const maxChars = payload.maxChars ?? 30_000;
  const maxPages = payload.maxPages ?? 30;
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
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
    const resp: PdfWorkerResponse = {
      kind: 'sk_pdf_extract_result',
      ok: true,
      text: combined,
      pageCount: totalPages,
      truncated,
    };
    self.postMessage(resp);
  } catch (err) {
    const resp: PdfWorkerResponse = {
      kind: 'sk_pdf_extract_result',
      ok: false,
      text: '',
      pageCount: 0,
      truncated: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(resp);
  }
});
