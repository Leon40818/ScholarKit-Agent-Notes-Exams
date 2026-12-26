import MiniSearch from 'minisearch';
import type { SearchDocument } from '@schema/index';

/**
 * Bilingual CJK + Latin tokenizer powered by browser/Node native Intl.Segmenter.
 * Works 100% offline with zero external dictionary files.
 */
const zhSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;

export function tokenizeBilingual(text: string): string[] {
  if (!text) return [];
  const normalized = text.toLowerCase().trim();
  const tokens: string[] = [];

  if (zhSegmenter) {
    for (const seg of zhSegmenter.segment(normalized)) {
      if (seg.isWordLike) {
        const w = seg.segment.trim();
        if (w.length > 0) {
          tokens.push(w);
          // Also index individual CJK characters for partial Chinese query recall
          if (/[\u4e00-\u9fff]/.test(w) && w.length > 1) {
            for (const ch of w) {
              tokens.push(ch);
            }
          }
        }
      }
    }
  } else {
    for (const part of normalized.split(/[\s,.;:!?()[\]{}"'`/\\|+-]+/)) {
      if (part) tokens.push(part);
    }
  }
  return tokens;
}

export function createSearchIndex(docs: SearchDocument[]): MiniSearch<SearchDocument> {
  const mini = new MiniSearch<SearchDocument>({
    fields: ['titleEn', 'titleZh', 'body'],
    storeFields: [
      'id',
      'kind',
      'courseId',
      'targetId',
      'moduleId',
      'examId',
      'titleEn',
      'titleZh',
      'body',
      'priority',
    ],
    tokenize: tokenizeBilingual,
    searchOptions: {
      boost: { titleEn: 3, titleZh: 3, body: 1 },
      prefix: true,
      fuzzy: 0.2,
    },
  });
  mini.addAll(docs);
  return mini;
}
