import React, { useMemo, useState } from 'react';
import katex from 'katex';
import { Check, Copy } from 'lucide-react';
import type { AiSourceCitationRef } from '@/engine/db';
import { parseSingleImageGenDirective, type ImageGenDirective } from '@/engine/ai-image';
import { AiImageGenBlock, AiMermaidBlock, AiPlantUmlBlock } from './AiDiagramBlocks';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const CITATION_TOKEN_RE = /\[S(\d{1,3})\]/g;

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

interface InlineCitationOptions {
  citationsByNum?: ReadonlyMap<number, AiSourceCitationRef>;
  onCitationClick?: (citation: AiSourceCitationRef) => void;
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
  if (!segment.includes('[S')) return [segment];
  const out: React.ReactNode[] = [];
  let lastIndex = 0;
  let pillIdx = 0;
  CITATION_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = CITATION_TOKEN_RE.exec(segment)) !== null) {
    if (match.index > lastIndex) {
      out.push(segment.slice(lastIndex, match.index));
    }
    const num = Number(match[1]);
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
    // Hallucinated out-of-range `[S#]` numbers are intentionally stripped here!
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
      if (buf.includes('[S')) {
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

    // 0. Controlled two-stage image generation directive <!--sk-image-gen:{...}--> (single-line or multi-line)
    if (trimmed.startsWith('<!--') && trimmed.includes('sk-image-gen:')) {
      let combined = line;
      let endIdx = i;
      while (!combined.includes('-->') && endIdx + 1 < lines.length && endIdx - i < 24) {
        endIdx++;
        combined += `\n${lines[endIdx]}`;
      }
      const directive = parseSingleImageGenDirective(combined);
      if (directive) {
        blocks.push({ type: 'image_gen', directive });
        i = endIdx + 1;
        continue;
      }
    }

    // 1. Fenced code block ```lang (supports >=3 backticks & info string metadata)
    const fenceMatch = trimmed.match(/^(`{3,})([^\s`]*).*$/);
    if (fenceMatch) {
      const fenceMarker = fenceMatch[1];
      const language = fenceMatch[2] || '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fenceMarker)) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith(fenceMarker)) {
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
        (curTrim.startsWith('<!--') && curTrim.includes('sk-image-gen:')) ||
        /^`{3,}/.test(curTrim) ||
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
  streaming,
  onAskAiFixDiagram,
  onAskAiConvertPlantUml,
}: {
  content: string;
  className?: string;
  sourceCitations?: readonly AiSourceCitationRef[];
  onCitationClick?: (citation: AiSourceCitationRef) => void;
  streaming?: boolean;
  onAskAiFixDiagram?: (code: string, errorMsg: string) => void;
  onAskAiConvertPlantUml?: (code: string) => void;
}) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);
  const citeOpts = useMemo<InlineCitationOptions | undefined>(() => {
    if (!sourceCitations || sourceCitations.length === 0) return undefined;
    const map = new Map<number, AiSourceCitationRef>();
    for (const item of sourceCitations) {
      map.set(item.num, item);
    }
    return { citationsByNum: map, onCitationClick };
  }, [sourceCitations, onCitationClick]);

  const imageSlotCounts = new Map<string, number>();

  return (
    <div className={cn('sk-prose text-[13.5px] leading-relaxed break-words space-y-2', className)}>
      {blocks.map((block, idx) => {
        const key = `b-${idx}`;
        switch (block.type) {
          case 'image_gen': {
            const sig = `${block.directive.aspectRatio}::${block.directive.prompt.replace(/\s+/g, ' ').trim().toLowerCase()}`;
            const occ = imageSlotCounts.get(sig) ?? 0;
            imageSlotCounts.set(sig, occ + 1);
            return (
              <AiImageGenBlock
                key={key}
                directive={block.directive}
                streaming={streaming}
                slotSuffix={occ > 0 ? `occ-${occ}` : undefined}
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
    </div>
  );
}
