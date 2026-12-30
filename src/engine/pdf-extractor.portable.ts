/**
 * Portable single-file build stub (~0.3 KB, 0 bytes of `unpdf` — P0-5).
 * Portable builds still support zero-cost native PDF pass-through on Gemini / Anthropic / OpenAI Responses.
 */

export interface PdfExtractResult {
  text: string;
  pageCount: number;
  truncated: boolean;
  unsupportedInPortable?: boolean;
  error?: string;
}

export async function extractPdfTextClientSide(): Promise<PdfExtractResult> {
  return {
    text: '',
    pageCount: 0,
    truncated: false,
    unsupportedInPortable: true,
    error:
      '离线便携版不含本地 PDF 文本解析引擎；请使用支持原生 PDF 透传的模型（Gemini / Claude / OpenAI Responses，≤ 3 MiB），或在 Studio 在线版中解析文本。',
  };
}
