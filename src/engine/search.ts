import MiniSearch from 'minisearch';
import type { SearchDocument } from '@schema/index';

const zhSegmenter =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;

export function tokenizeQuery(text: string): string[] {
  if (!text) return [];
  const normalized = text.toLowerCase().trim();
  const tokens: string[] = [];
  if (zhSegmenter) {
    for (const seg of zhSegmenter.segment(normalized)) {
      if (seg.isWordLike) {
        const w = seg.segment.trim();
        if (w) {
          tokens.push(w);
          if (/[\u4e00-\u9fff]/.test(w) && w.length > 1) {
            for (const ch of w) tokens.push(ch);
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

export class BilingualSearchEngine {
  private mini: MiniSearch<SearchDocument>;

  constructor(docs: SearchDocument[]) {
    this.mini = new MiniSearch<SearchDocument>({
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
      tokenize: tokenizeQuery,
      searchOptions: {
        boost: { titleEn: 3.5, titleZh: 3.5, body: 1 },
        prefix: true,
        fuzzy: 0.2,
      },
    });
    this.mini.addAll(docs);
  }

  search(query: string, limit = 18, courseId?: string): SearchDocument[] {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const results = this.mini.search(trimmed) as unknown as SearchDocument[];
    const scoped = courseId
      ? results.filter((doc) => doc.courseId === courseId)
      : results;
    return scoped.slice(0, limit);
  }
}
