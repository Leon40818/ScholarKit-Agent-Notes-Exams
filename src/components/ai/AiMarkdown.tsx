import React, { useMemo, useState } from 'react';
import katex from 'katex';
import { Check, Copy, ExternalLink } from 'lucide-react';
import type {
  AiSourceCitationRef,
  AiWebCitationRef,
  AiWebMediaItem,
} from '@/engine/db';
import { parseSingleImageGenDirective, type ImageGenDirective } from '@/engine/ai-image';
import {
  extractReferencedSkMediaIds,
  parseMalformedImageDirectiveMarker,
  type MalformedImageGenPayload,
} from '@/engine/ai-task-protocol';
import { aiImageTaskManager } from '@/engine/ai-image-task-manager';
import {
  AiImageGenBlock,
  AiMalformedImageGenBlock,
  AiMermaidBlock,
  AiPlantUmlBlock,
} from './AiDiagramBlocks';
import { AiMediaGallery } from './AiMediaGallery';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const CITATION_TOKEN_RE = /\[S(\d{1,3})\]/g;
const WEB_CITATION_TOKEN_RE = /\[W(\d{1,2})\]/g;
const COMBINED_CITATION_RE = /\[(S|W)(\d{1,3})\]/g;

/**
 * Strips hallucinated `[S#]` citation tokens whose numbers are outside the
 * authoritative per-turn `validNums` catalog. Exported for strict unit testing.
 */
export function stripHallucinatedCitations(
  text: string,
  validNums: ReadonlySet<number>,
): string {
  if (!text.includes('[S')) return text;
  return text.replace(CITATION_TOKEN_RE, (full, numStr: string) => {
    const n = Number(numStr);
    return validNums.has(n) ? full : '';
  });
}

/**
 * Strips hallucinated `[W#]` web citation tokens outside the authoritative per-turn catalog.
 */
export function stripHallucinatedWebCitations(
  text: string,
  validWebNums: ReadonlySet<number>,
): string {
  if (!text.includes('[W')) return text;
  // Preserve inline code spans (`...`) verbatim while stripping hallucinated [W#] prose tokens
  return text
    .split(/(`[^`]*`)/g)
    .map((seg, idx) =>
      idx % 2 === 1
        ? seg
        : seg.replace(WEB_CITATION_TOKEN_RE, (full, numStr: string) => {
            const n = Number(numStr);
            return validWebNums.has(n) ? full : '';
          }),
    )
    .join('');
}

interface InlineCitationOptions {
  citationsByNum?: ReadonlyMap<number, AiSourceCitationRef>;
  onCitationClick?: (citation: AiSourceCitationRef) => void;
  webCitationsByNum?: ReadonlyMap<number, AiWebCitationRef>;
  webMediaById?: ReadonlyMap<string, AiWebMediaItem>;
}

/**
 * Escapes all HTML special characters (`&`, `<`, `>`, `"`, `'`) to guarantee
 * zero raw HTML injection anywhere outside KaTeX's own safe renderer.
 */
export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderKatexSafe(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
    });
  } catch {
    return escapeHtml(tex);
  }
}

function isSafeLinkUrl(url: string): { safe: boolean; href: string; isMailto: boolean } {
  const cleaned = url.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned) return { safe: false, href: '', isMailto: false };
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return { safe: true, href: parsed.href, isMailto: false };
    }
    if (parsed.protocol === 'mailto:') {
      return { safe: true, href: parsed.href, isMailto: true };
    }
    return { safe: false, href: '', isMailto: false };
  } catch {
    return { safe: false, href: '', isMailto: false };
  }
}

const MAX_INLINE_DEPTH = 8;

function findClosingParenBalanced(text: string, startAfterOpenParen: number): number {
  let depth = 1;
  for (let idx = startAfterOpenParen; idx < text.length; idx++) {
    const c = text[idx];
    if (c === '\\') {
      idx++;
      continue;
    }
    if (c === '(') depth++;
    else if (c === ')') {
      depth--;
      if (depth === 0) return idx;
    } else if (c === '\n') {
      return -1;
    }
  }
  return -1;
}

function findClosingSingleStar(text: string, startAfterStar: number): number {
  let idx = startAfterStar;
  while (idx < text.length) {
    if (text[idx] === '\\') {
      idx += 2;
      continue;
    }
    if (text[idx] === '`') {
      const endTick = text.indexOf('`', idx + 1);
      if (endTick !== -1) {
        idx = endTick + 1;
        continue;
      }
    }
    if (text[idx] === '*' && text[idx + 1] === '*') {
      idx += 2;
      continue;
    }
    if (text[idx] === '*' && text[idx - 1] !== '*' && !/\s/.test(text[idx - 1])) {
      return idx;
    }
    idx++;
  }
  return -1;
}

function CodeBlockView({ language, code }: { language: string; code: string }) {
  const { locale } = useI18n();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors in restricted frames
    }
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-lg border border-border bg-surface-subtle">
      <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-surface px-3 py-1.5 text-[11px]">
        <span className="font-mono font-medium uppercase tracking-wide text-muted-foreground">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className={cn(
            'inline-flex items-center gap-1 rounded border border-border bg-surface-subtle px-2 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer',
            copied
              ? 'border-sem-ok/40 bg-sem-ok-soft text-sem-ok'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          {copied
            ? locale === 'en'
              ? 'Copied'
              : '已复制'
            : locale === 'en'
              ? 'Copy'
              : '复制'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderPlainSegmentWithCitations(
  segment: string,
  keyPrefix: string,
  citeOpts?: InlineCitationOptions,
): React.ReactNode[] {
  if (!segment.includes('[S') && !segment.includes('[W')) return [segment];
  const out: React.ReactNode[] = [];
  let lastIndex = 0;
  let pillIdx = 0;
  COMBINED_CITATION_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = COMBINED_CITATION_RE.exec(segment)) !== null) {
    if (match.index > lastIndex) {
      out.push(segment.slice(lastIndex, match.index));
    }
    const kind = match[1];
    const num = Number(match[2]);
    if (kind === 'S') {
      const ref = citeOpts?.citationsByNum?.get(num);
      if (ref) {
        const preview = ref.excerpt ? `${ref.label}\n${ref.excerpt}` : ref.label;
        out.push(
          <span
            key={`${keyPrefix}-cit-${pillIdx++}`}
            className="group/cit relative mx-0.5 inline-flex align-baseline"
          >
            <button
              type="button"
              data-testid={`ai-citation-pill-S${num}`}
              title={preview}
              onClick={() => citeOpts?.onCitationClick?.(ref)}
              className="inline-flex -translate-y-0.5 items-center rounded border border-primary/35 bg-primary-soft/65 px-1 py-0.2 font-mono text-[10px] font-semibold leading-tight text-primary hover:bg-primary hover:text-primary-foreground transition-colors cursor-pointer"
            >
              S{num}
            </button>
            <span
              role="tooltip"
              data-testid={`ai-citation-preview-S${num}`}
              className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1.5 w-64 -translate-x-1/2 rounded-lg border border-border-strong bg-surface p-2 text-left text-[11px] leading-snug text-foreground opacity-0 shadow-xl transition-opacity duration-120 group-hover/cit:visible group-hover/cit:opacity-100 group-focus-within/cit:visible group-focus-within/cit:opacity-100"
            >
              <span className="block truncate font-semibold text-primary">
                [S{num}] {ref.label}
              </span>
              {ref.excerpt && (
                <span className="mt-1 line-clamp-3 block text-[10.5px] text-muted-foreground">
                  {ref.excerpt}
                </span>
              )}
            </span>
          </span>,
        );
      }
    } else if (kind === 'W') {
      const webRef = citeOpts?.webCitationsByNum?.get(num);
      if (webRef) {
        const preview = webRef.snippet
          ? `${webRef.title} (${webRef.domain})\n${webRef.snippet}`
          : `${webRef.title} (${webRef.domain})`;
        out.push(
          <span
            key={`${keyPrefix}-wcit-${pillIdx++}`}
            className="group/wcit relative mx-0.5 inline-flex align-baseline"
          >
            <a
              href={webRef.url}
              target="_blank"
              rel="noopener noreferrer"
              data-testid={`ai-web-citation-pill-W${num}`}
              title={preview}
              className="inline-flex -translate-y-0.5 items-center rounded border border-sem-ok/40 bg-sem-ok-soft/50 px-1 py-0.2 font-mono text-[10px] font-semibold leading-tight text-sem-ok hover:bg-sem-ok hover:text-white transition-colors"
            >
              W{num}
            </a>
            <span
              role="tooltip"
              className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1.5 w-64 -translate-x-1/2 rounded-lg border border-border-strong bg-surface p-2 text-left text-[11px] leading-snug text-foreground opacity-0 shadow-xl transition-opacity duration-120 group-hover/wcit:visible group-hover/wcit:opacity-100 group-focus-within/wcit:visible group-focus-within/wcit:opacity-100"
            >
              <span className="block truncate font-semibold text-foreground">
                [W{num}] {webRef.title}
              </span>
              <span className="mt-0.5 block truncate font-mono text-[10px] text-primary">
                {webRef.domain}
              </span>
              {webRef.snippet && (
                <span className="mt-1 line-clamp-3 block text-[10.5px] text-muted-foreground">
                  {webRef.snippet}
                </span>
              )}
            </span>
          </span>,
        );
      }
    }
    // Hallucinated out-of-range `[S#]` / `[W#]` numbers are intentionally stripped here!
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < segment.length) {
    out.push(segment.slice(lastIndex));
  }
  return out;
}

/**
 * Renders inline Markdown + KaTeX strictly as React nodes (never injecting raw AI HTML).
 * Supports: inline code `...`, inline math `$...$` & `\(...\)`, display math `$$...$$` & `\[...\]`,
 * bold `**...**`, italic `*...*`, strikethrough `~~...~~`, safe http(s) links `[text](url)`,
 * and verified inline `[S#]` citation pills strictly AFTER code/math tokenization.
 */
function renderInlineNodes(
  text: string,
  keyPrefix: string,
  depth = 0,
  citeOpts?: InlineCitationOptions,
): React.ReactNode[] {
  if (depth > MAX_INLINE_DEPTH) {
    return [text];
  }
  const nodes: React.ReactNode[] = [];
  let i = 0;
  let buf = '';
  let tokenIdx = 0;

  const flushBuf = () => {
    if (buf) {
      if (buf.includes('[S') || buf.includes('[W')) {
        nodes.push(...renderPlainSegmentWithCitations(buf, `${keyPrefix}-t${tokenIdx++}`, citeOpts));
      } else {
        nodes.push(buf);
      }
      buf = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // Escaped dollar or backslash punctuation
    if (ch === '\\' && i + 1 < text.length) {
      const next = text[i + 1];

      // Inline math \( ... \)
      if (next === '(') {
        const end = text.indexOf('\\)', i + 2);
        if (end !== -1) {
          flushBuf();
          const tex = text.slice(i + 2, end);
          nodes.push(
            <span
              key={`${keyPrefix}-im-${tokenIdx++}`}
              className="inline-block align-baseline"
              dangerouslySetInnerHTML={{ __html: renderKatexSafe(tex, false) }}
            />,
          );
          i = end + 2;
          continue;
        }
      }

      // Display math \[ ... \] inline fallback
      if (next === '[') {
        const end = text.indexOf('\\]', i + 2);
        if (end !== -1) {
          flushBuf();
          const tex = text.slice(i + 2, end);
          nodes.push(
            <span
              key={`${keyPrefix}-dm-${tokenIdx++}`}
              className="sk-math-block my-2 block overflow-x-auto"
              dangerouslySetInnerHTML={{ __html: renderKatexSafe(tex, true) }}
            />,
          );
          i = end + 2;
          continue;
        }
      }

      if (next === '$') {
        buf += '$';
        i += 2;
        continue;
      }
    }

    // Inline code `...` or ``...``
    if (ch === '`') {
      let tickCount = 1;
      while (text[i + tickCount] === '`') tickCount++;
      const delim = '`'.repeat(tickCount);
      const end = text.indexOf(delim, i + tickCount);
      if (end !== -1) {
        flushBuf();
        let code = text.slice(i + tickCount, end);
        if (tickCount > 1 && code.startsWith(' ') && code.endsWith(' ') && code.trim().length > 0) {
          code = code.slice(1, -1);
        }
        nodes.push(
          <code
            key={`${keyPrefix}-c-${tokenIdx++}`}
            className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.84em] text-foreground"
          >
            {code}
          </code>,
        );
        i = end + tickCount;
        continue;
      }
    }

    // Inline display math $$...$$
    if (ch === '$' && text[i + 1] === '$') {
      const end = text.indexOf('$$', i + 2);
      if (end !== -1 && end > i + 2) {
        flushBuf();
        const tex = text.slice(i + 2, end);
        nodes.push(
          <span
            key={`${keyPrefix}-dd-${tokenIdx++}`}
            className="sk-math-block my-2 block overflow-x-auto"
            dangerouslySetInnerHTML={{ __html: renderKatexSafe(tex, true) }}
          />,
        );
        i = end + 2;
        continue;
      }
    }

    // Inline math $...$ (Pandoc rule: non-space after opening $, non-space before closing $, closing $ not followed by digit)
    if (ch === '$' && text[i + 1] !== '$' && text[i + 1] && !/\s/.test(text[i + 1])) {
      let end = i + 1;
      let found = -1;
      while (end < text.length) {
        if (text[end] === '\\') {
          end += 2;
          continue;
        }
        if (text[end] === '\n') break;
        if (text[end] === '$' && text[end - 1] !== '\\') {
          const prevChar = text[end - 1];
          const afterChar = text[end + 1];
          if (!/\s/.test(prevChar) && !(afterChar && /[0-9]/.test(afterChar))) {
            found = end;
            break;
          }
        }
        end++;
      }
      if (found !== -1 && found > i + 1) {
        flushBuf();
        const tex = text.slice(i + 1, found);
        nodes.push(
          <span
            key={`${keyPrefix}-m-${tokenIdx++}`}
            className="inline-block align-baseline"
            dangerouslySetInnerHTML={{ __html: renderKatexSafe(tex, false) }}
          />,
        );
        i = found + 1;
        continue;
      }
    }

    // Bold **...**
    if (ch === '*' && text[i + 1] === '*') {
      const end = text.indexOf('**', i + 2);
      if (end !== -1 && end > i + 2) {
        flushBuf();
        const inner = text.slice(i + 2, end);
        nodes.push(
          <strong key={`${keyPrefix}-b-${tokenIdx++}`} className="font-semibold text-foreground">
            {renderInlineNodes(inner, `${keyPrefix}-b${tokenIdx}`, depth + 1, citeOpts)}
          </strong>,
        );
        i = end + 2;
        continue;
      }
    }

    // Strikethrough ~~...~~
    if (ch === '~' && text[i + 1] === '~') {
      const end = text.indexOf('~~', i + 2);
      if (end !== -1 && end > i + 2) {
        flushBuf();
        const inner = text.slice(i + 2, end);
        nodes.push(
          <del key={`${keyPrefix}-del-${tokenIdx++}`} className="text-muted-foreground">
            {renderInlineNodes(inner, `${keyPrefix}-del${tokenIdx}`, depth + 1, citeOpts)}
          </del>,
        );
        i = end + 2;
        continue;
      }
    }

    // Italic *...* (skips nested **...** and inline code)
    if (ch === '*' && text[i + 1] !== '*' && text[i + 1] && !/\s/.test(text[i + 1])) {
      const end = findClosingSingleStar(text, i + 1);
      if (end !== -1 && end > i + 1) {
        flushBuf();
        const inner = text.slice(i + 1, end);
        nodes.push(
          <em key={`${keyPrefix}-em-${tokenIdx++}`} className="italic">
            {renderInlineNodes(inner, `${keyPrefix}-em${tokenIdx}`, depth + 1, citeOpts)}
          </em>,
        );
        i = end + 1;
        continue;
      }
    }

    // Anti-hallucination Markdown image syntax `![alt](url)`:
    // NEVER render unverified wild external URLs as `<img>` (blocks broken links & tracking pixels).
    // - `sk-media:M1` references are resolved by the aggregated `<AiMediaGallery />` and rendered inline as a clean chip.
    // - Wild external URLs degrade cleanly to safe text links.
    if (ch === '!' && text[i + 1] === '[') {
      const closeBracket = text.indexOf(']', i + 2);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const closeParen = findClosingParenBalanced(text, closeBracket + 2);
        if (closeParen !== -1) {
          const alt = text.slice(i + 2, closeBracket).trim();
          const rawHref = text.slice(closeBracket + 2, closeParen).trim();
          const skMediaMatch = rawHref.match(/^sk-media:([A-Za-z0-9_-]+)$/i);
          if (skMediaMatch) {
            const refId = skMediaMatch[1].toUpperCase();
            const item = citeOpts?.webMediaById?.get(refId);
            flushBuf();
            if (item) {
              nodes.push(
                <span
                  key={`${keyPrefix}-skm-${tokenIdx++}`}
                  data-testid={`ai-sk-media-chip-${refId}`}
                  className="mx-0.5 inline-flex items-center gap-1 rounded border border-border bg-surface-subtle px-1.5 py-0.5 text-[11px] font-medium text-foreground"
                >
                  <span className="font-mono text-[10px] text-primary">{refId}</span>
                  <span>{alt || item.title}</span>
                </span>,
              );
            }
            i = closeParen + 1;
            continue;
          }
          const checked = isSafeLinkUrl(rawHref);
          flushBuf();
          if (checked.safe) {
            nodes.push(
              <a
                key={`${keyPrefix}-wildimg-${tokenIdx++}`}
                href={checked.href}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="ai-degraded-external-image-link"
                className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2 hover:opacity-85"
              >
                <span>{alt || checked.href}</span>
                <ExternalLink className="h-3 w-3 shrink-0" strokeWidth={1.75} />
              </a>,
            );
          } else if (alt) {
            nodes.push(alt);
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Safe Markdown link [label](url) — strictly https:, http:, mailto: only
    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const closeParen = findClosingParenBalanced(text, closeBracket + 2);
        if (closeParen !== -1) {
          const label = text.slice(i + 1, closeBracket);
          const rawHref = text.slice(closeBracket + 2, closeParen).trim();
          const checked = isSafeLinkUrl(rawHref);
          if (checked.safe) {
            flushBuf();
            nodes.push(
              <a
                key={`${keyPrefix}-a-${tokenIdx++}`}
                href={checked.href}
                target={checked.isMailto ? undefined : '_blank'}
                rel={checked.isMailto ? undefined : 'noopener noreferrer'}
                className="font-medium text-primary underline underline-offset-2 hover:opacity-85"
              >
                {renderInlineNodes(label, `${keyPrefix}-a${tokenIdx}`, depth + 1, citeOpts)}
              </a>,
            );
            i = closeParen + 1;
            continue;
          }
        }
      }
    }

    buf += ch;
    i++;
  }

  flushBuf();
  return nodes;
}

type BlockNode =
  | { type: 'code'; language: string; code: string }
  | { type: 'image_gen'; directive: ImageGenDirective }
  | { type: 'image_gen_malformed'; payload: MalformedImageGenPayload }
  | { type: 'media_gallery'; ids: string[] }
  | { type: 'math'; tex: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'hr' }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'paragraph'; text: string };

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let current = '';
  let inCode = false;
  let inMath = false;

  for (let idx = 0; idx < trimmed.length; idx++) {
    const ch = trimmed[idx];
    if (ch === '\\' && trimmed[idx + 1] === '|') {
      current += '|';
      idx++;
      continue;
    }
    if (ch === '`') {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (!inCode && ch === '$' && trimmed[idx - 1] !== '\\') {
      inMath = !inMath;
      current += ch;
      continue;
    }
    if (!inCode && !inMath && ch === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isStandaloneMathBlockStart(trimmed: string, open: '$$' | '\\[', close: '$$' | '\\]'): boolean {
  if (!trimmed.startsWith(open)) return false;
  const closeIdx = trimmed.indexOf(close, open.length);
  // If closed on the same line, only treat as block math when nothing trails after the closing delimiter
  if (closeIdx !== -1) {
    return closeIdx + close.length === trimmed.length;
  }
  return true;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

function parseMarkdownBlocks(raw: string): BlockNode[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: BlockNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 0a-malformed. Retryable malformed image generation card `<!--sk-image-gen-malformed:{...}-->`
    if (trimmed.startsWith('<!--') && trimmed.includes('sk-image-gen-malformed:')) {
      let combined = line;
      let endIdx = i;
      while (!combined.includes('-->') && endIdx + 1 < lines.length && endIdx - i < 12) {
        endIdx++;
        combined += `\n${lines[endIdx]}`;
      }
      const malformed = parseMalformedImageDirectiveMarker(combined);
      if (malformed) {
        blocks.push({ type: 'image_gen_malformed', payload: malformed });
        i = endIdx + 1;
        continue;
      }
    }

    // 0a. Controlled two-stage image generation directive `<!--sk-image-gen:{...}-->`
    // or v4.1 `<<<SK_TASK:image_gen>>>{...}<<<END_SK_TASK>>>`
    if (
      (trimmed.startsWith('<!--') && trimmed.includes('sk-image-gen:')) ||
      /^<<<\s*SK_TASK\s*:\s*image_gen\s*>>>/i.test(trimmed)
    ) {
      const isNewProtocol = /^<<<\s*SK_TASK\s*:\s*image_gen\s*>>>/i.test(trimmed);
      let combined = line;
      let endIdx = i;
      const closeCheck = isNewProtocol
        ? (s: string) => /<<<\s*(?:END_SK_TASK|SK_TASK_END|\/SK_TASK)\s*>>>?/i.test(s)
        : (s: string) => s.includes('-->');
      while (!closeCheck(combined) && endIdx + 1 < lines.length && endIdx - i < 24) {
        endIdx++;
        combined += `\n${lines[endIdx]}`;
      }
      const normalizedComment = isNewProtocol
        ? `<!--sk-image-gen:${combined
            .replace(/^[\s\S]*?<<<\s*SK_TASK\s*:\s*image_gen\s*>>>/i, '')
            .replace(/<<<\s*(?:END_SK_TASK|SK_TASK_END|\/SK_TASK)\s*>>>?[\s\S]*$/i, '')
            .trim()}-->`
        : combined;
      const directive = parseSingleImageGenDirective(normalizedComment);
      if (directive) {
        blocks.push({ type: 'image_gen', directive });
        i = endIdx + 1;
        continue;
      }
    }

    // 0b. Verified media gallery block `<<<SK_MEDIA:M1,V1>>>`
    const mediaBlockMatch = trimmed.match(/^<<<\s*SK_MEDIA\s*:\s*([^>]+?)\s*>>>$/i);
    if (mediaBlockMatch) {
      const ids = extractReferencedSkMediaIds(trimmed);
      if (ids.length > 0) {
        blocks.push({ type: 'media_gallery', ids });
      }
      i++;
      continue;
    }

    // 1. Fenced code block ```lang or ~~~lang (supports >=3 backticks or tildes per CommonMark)
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})([^\s`]*).*$/);
    if (fenceMatch) {
      const fenceMarker = fenceMatch[1];
      const fenceChar = fenceMarker[0];
      const fenceLen = fenceMarker.length;
      const language = fenceMatch[2] || '';
      const closeFenceRe =
        fenceChar === '`'
          ? new RegExp(`^\`{${fenceLen},}\\s*$`)
          : new RegExp(`^~{${fenceLen},}\\s*$`);
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !closeFenceRe.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && closeFenceRe.test(lines[i].trim())) {
        i++;
      }
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // 2. Display math block $$...$$ or \[...\] (never swallows trailing prose on the same line)
    if (isStandaloneMathBlockStart(trimmed, '$$', '$$')) {
      if (trimmed.length > 4 && trimmed.endsWith('$$')) {
        blocks.push({ type: 'math', tex: trimmed.slice(2, -2).trim() });
        i++;
        continue;
      }
      const mathLines: string[] = [];
      const firstRest = trimmed.slice(2).trim();
      if (firstRest) mathLines.push(firstRest);
      i++;
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (cur.endsWith('$$')) {
          const before = cur.slice(0, -2).trim();
          if (before) mathLines.push(before);
          i++;
          break;
        }
        mathLines.push(lines[i]);
        i++;
      }
      blocks.push({ type: 'math', tex: mathLines.join('\n').trim() });
      continue;
    }

    if (isStandaloneMathBlockStart(trimmed, '\\[', '\\]')) {
      if (trimmed.length > 4 && trimmed.endsWith('\\]')) {
        blocks.push({ type: 'math', tex: trimmed.slice(2, -2).trim() });
        i++;
        continue;
      }
      const mathLines: string[] = [];
      const firstRest = trimmed.slice(2).trim();
      if (firstRest) mathLines.push(firstRest);
      i++;
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (cur.endsWith('\\]')) {
          const before = cur.slice(0, -2).trim();
          if (before) mathLines.push(before);
          i++;
          break;
        }
        mathLines.push(lines[i]);
        i++;
      }
      blocks.push({ type: 'math', tex: mathLines.join('\n').trim() });
      continue;
    }

    // 3. Heading # .. ######
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length,
        text: headingMatch[2].trim(),
      });
      i++;
      continue;
    }

    // 4. Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i++;
      continue;
    }

    // 5. Blockquote
    if (trimmed.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'blockquote', lines: qLines });
      continue;
    }

    // 6. Markdown Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // 7. Unordered / Ordered List
    const ulMatch = line.match(/^\s*[-*+]\s+(.+)$/);
    const olMatch = line.match(/^\s*\d+\.\s+(.+)$/);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: string[] = [];
      const itemPattern = ordered ? /^\s*\d+\.\s+(.+)$/ : /^\s*[-*+]\s+(.+)$/;
      while (i < lines.length) {
        const m = lines[i].match(itemPattern);
        if (m) {
          items.push(m[1].trim());
          i++;
        } else if (
          lines[i].trim() &&
          /^\s{2,}/.test(lines[i]) &&
          items.length > 0 &&
          !lines[i].trim().startsWith('```')
        ) {
          items[items.length - 1] += ` ${lines[i].trim()}`;
          i++;
        } else {
          break;
        }
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    // 8. Paragraph (consume contiguous plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (!curTrim) break;
      if (
        (curTrim.startsWith('<!--') &&
          (curTrim.includes('sk-image-gen:') || curTrim.includes('sk-image-gen-malformed:'))) ||
        /^<<<\s*SK_TASK\s*:\s*image_gen\s*>>>/i.test(curTrim) ||
        /^<<<\s*SK_MEDIA\s*:/i.test(curTrim) ||
        /^(?:`{3,}|~{3,})/.test(curTrim) ||
        isStandaloneMathBlockStart(curTrim, '$$', '$$') ||
        isStandaloneMathBlockStart(curTrim, '\\[', '\\]') ||
        /^#{1,6}\s+/.test(curTrim) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^\s*[-*+]\s+/.test(cur) ||
        /^\s*\d+\.\s+/.test(cur) ||
        (curTrim.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(curTrim);
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
    } else {
      i++;
    }
  }

  return blocks;
}

export function AiMarkdown({
  content,
  className,
  sourceCitations,
  onCitationClick,
  webCitations,
  webMediaCatalog,
  streaming,
  threadId,
  messageId,
  onAskAiFixDiagram,
  onAskAiConvertPlantUml,
  onAskImageToMermaid,
  onMuteThreadImageGen,
}: {
  content: string;
  className?: string;
  sourceCitations?: readonly AiSourceCitationRef[];
  onCitationClick?: (citation: AiSourceCitationRef) => void;
  webCitations?: readonly AiWebCitationRef[];
  webMediaCatalog?: readonly AiWebMediaItem[];
  streaming?: boolean;
  threadId?: string;
  messageId?: string;
  onAskAiFixDiagram?: (code: string, errorMsg: string) => void;
  onAskAiConvertPlantUml?: (code: string) => void;
  onAskImageToMermaid?: (prompt: string) => void;
  onMuteThreadImageGen?: () => void;
}) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);
  const webMediaById = useMemo(() => {
    const map = new Map<string, AiWebMediaItem>();
    for (const item of webMediaCatalog ?? []) {
      map.set(item.id.toUpperCase(), item);
    }
    return map;
  }, [webMediaCatalog]);

  const citeOpts = useMemo<InlineCitationOptions | undefined>(() => {
    const hasSources = Boolean(sourceCitations && sourceCitations.length > 0);
    const hasWeb = Boolean(webCitations && webCitations.length > 0);
    const hasMedia = webMediaById.size > 0;
    if (!hasSources && !hasWeb && !hasMedia) return undefined;
    const map = new Map<number, AiSourceCitationRef>();
    for (const item of sourceCitations ?? []) {
      map.set(item.num, item);
    }
    const webMap = new Map<number, AiWebCitationRef>();
    for (const item of webCitations ?? []) {
      webMap.set(item.num, item);
    }
    return {
      citationsByNum: hasSources ? map : undefined,
      onCitationClick,
      webCitationsByNum: hasWeb ? webMap : undefined,
      webMediaById: hasMedia ? webMediaById : undefined,
    };
  }, [sourceCitations, onCitationClick, webCitations, webMediaById]);

  const imageSlotCounts = new Map<string, number>();
  let totalImageSlotIndex = 0;
  const renderedMediaIds = new Set<string>();

  const hasExplicitGalleryBlocks = blocks.some((b) => b.type === 'media_gallery');
  const remainingUnrenderedCatalog = useMemo(() => {
    if (!webMediaCatalog || webMediaCatalog.length === 0) return [];
    if (!hasExplicitGalleryBlocks) return [...webMediaCatalog];
    const explicitSet = new Set<string>();
    for (const b of blocks) {
      if (b.type === 'media_gallery') {
        for (const id of b.ids) explicitSet.add(id.toUpperCase());
      }
    }
    return webMediaCatalog.filter((item) => !explicitSet.has(item.id.toUpperCase()));
  }, [webMediaCatalog, hasExplicitGalleryBlocks, blocks]);

  return (
    <div className={cn('sk-prose text-[13.5px] leading-relaxed break-words space-y-2', className)}>
      {blocks.map((block, idx) => {
        const key = `b-${idx}`;
        switch (block.type) {
          case 'image_gen': {
            const sig = `${block.directive.aspectRatio}::${block.directive.prompt.replace(/\s+/g, ' ').trim().toLowerCase()}`;
            const occ = imageSlotCounts.get(sig) ?? 0;
            imageSlotCounts.set(sig, occ + 1);
            const slotIdx = totalImageSlotIndex++;
            const stableKey = aiImageTaskManager.computeDirectiveKey(
              block.directive,
              occ > 0 ? `occ-${occ}` : undefined,
            );
            return (
              <AiImageGenBlock
                key={`img-${stableKey}`}
                directive={block.directive}
                streaming={streaming}
                slotSuffix={occ > 0 ? `occ-${occ}` : undefined}
                threadId={threadId}
                messageId={messageId}
                slotIndex={slotIdx}
                onAskConvertToMermaid={onAskImageToMermaid}
                onMuteThreadImageGen={onMuteThreadImageGen}
              />
            );
          }

          case 'image_gen_malformed': {
            const slotIdx = block.payload.slotIndex ?? totalImageSlotIndex++;
            return (
              <AiMalformedImageGenBlock
                key={`malformed-${messageId ?? 'live'}-${slotIdx}-${idx}`}
                rawPayload={block.payload.rawPayload}
                errorReason={block.payload.errorReason}
                threadId={threadId}
                messageId={messageId}
                slotIndex={slotIdx}
                onAskConvertToMermaid={onAskImageToMermaid}
              />
            );
          }

          case 'media_gallery': {
            const resolvedItems = block.ids
              .map((id) => webMediaById.get(id.toUpperCase()))
              .filter((item): item is AiWebMediaItem => {
                if (!item || renderedMediaIds.has(item.id)) return false;
                renderedMediaIds.add(item.id);
                return true;
              });
            if (resolvedItems.length === 0) return null;
            return (
              <AiMediaGallery
                key={key}
                items={resolvedItems}
                scopeId={`${messageId ?? 'msg'}-blk-${idx}`}
              />
            );
          }

          case 'code': {
            const langLower = block.language.trim().toLowerCase();
            if (langLower === 'mermaid') {
              return (
                <AiMermaidBlock
                  key={key}
                  code={block.code}
                  streaming={streaming}
                  onAskAiFix={onAskAiFixDiagram}
                />
              );
            }
            if (langLower === 'plantuml' || langLower === 'puml') {
              return (
                <AiPlantUmlBlock
                  key={key}
                  code={block.code}
                  streaming={streaming}
                  onAskConvertToMermaid={onAskAiConvertPlantUml}
                />
              );
            }
            return <CodeBlockView key={key} language={block.language} code={block.code} />;
          }

          case 'math':
            return (
              <div
                key={key}
                className="sk-math-block my-2 overflow-x-auto"
                dangerouslySetInnerHTML={{ __html: renderKatexSafe(block.tex, true) }}
              />
            );

          case 'heading': {
            const cls =
              block.level === 1
                ? 'text-[15px] font-semibold text-foreground mt-3 mb-1'
                : block.level === 2
                  ? 'text-[14px] font-semibold text-foreground mt-2.5 mb-1'
                  : 'text-[13.5px] font-semibold text-foreground mt-2 mb-0.5';
            return (
              <p key={key} className={cls}>
                {renderInlineNodes(block.text, key, 0, citeOpts)}
              </p>
            );
          }

          case 'hr':
            return <hr key={key} className="my-2.5 border-border" />;

          case 'blockquote':
            return (
              <blockquote
                key={key}
                className="my-2 border-l-[3px] border-primary/45 bg-surface-subtle/55 px-3 py-1.5 text-[13px] text-muted-foreground rounded-r-md"
              >
                {block.lines.map((ln, lIdx) => (
                  <p key={`${key}-q-${lIdx}`} className="my-0.5">
                    {renderInlineNodes(ln, `${key}-q-${lIdx}`, 0, citeOpts)}
                  </p>
                ))}
              </blockquote>
            );

          case 'list': {
            const ListTag = block.ordered ? 'ol' : 'ul';
            return (
              <ListTag
                key={key}
                className={cn(
                  'my-1.5 space-y-1 pl-5',
                  block.ordered ? 'list-decimal' : 'list-disc',
                )}
              >
                {block.items.map((item, itemIdx) => (
                  <li key={`${key}-li-${itemIdx}`} className="leading-relaxed">
                    {renderInlineNodes(item, `${key}-li-${itemIdx}`, 0, citeOpts)}
                  </li>
                ))}
              </ListTag>
            );
          }

          case 'table':
            return (
              <div key={key} className="sk-table-wrap my-2 rounded-lg border border-border">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-surface-subtle">
                      {block.headers.map((h, hIdx) => (
                        <th
                          key={`${key}-th-${hIdx}`}
                          className="border-b border-border px-2.5 py-1.5 text-left font-semibold text-foreground"
                        >
                          {renderInlineNodes(h, `${key}-th-${hIdx}`, 0, citeOpts)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr key={`${key}-tr-${rIdx}`} className="border-b border-border/60 last:border-b-0">
                        {block.headers.map((_, cIdx) => (
                          <td key={`${key}-td-${rIdx}-${cIdx}`} className="px-2.5 py-1.5 align-top">
                            {renderInlineNodes(row[cIdx] ?? '', `${key}-td-${rIdx}-${cIdx}`, 0, citeOpts)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );

          case 'paragraph': {
            const pLines = block.text.split('\n');
            return (
              <p key={key} className="my-1.5 leading-relaxed">
                {pLines.map((ln, lIdx) => (
                  <React.Fragment key={`${key}-pl-${lIdx}`}>
                    {lIdx > 0 && <br />}
                    {renderInlineNodes(ln, `${key}-pl-${lIdx}`, 0, citeOpts)}
                  </React.Fragment>
                ))}
              </p>
            );
          }
        }
      })}
      {!streaming && remainingUnrenderedCatalog.length > 0 && (
        <AiMediaGallery
          items={remainingUnrenderedCatalog}
          scopeId={`${messageId ?? 'msg'}-tail`}
          defaultOpen={!hasExplicitGalleryBlocks}
        />
      )}
    </div>
  );
}
