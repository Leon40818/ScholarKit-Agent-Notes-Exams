import React, { useMemo, useState } from 'react';
import katex from 'katex';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';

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

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function CodeBlockView({ language, code }: { language: string; code: string }) {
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
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed text-foreground">
        <code>{code}</code>
      </pre>
    </div>
  );
}

/**
 * Renders inline Markdown + KaTeX strictly as React nodes (never injecting raw AI HTML).
 * Supports: inline code `...`, inline math `$...$` & `\(...\)`, display math `$$...$$` & `\[...\]`,
 * bold `**...**`, italic `*...*`, strikethrough `~~...~~`, and safe http(s) links `[text](url)`.
 */
function renderInlineNodes(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let i = 0;
  let buf = '';
  let tokenIdx = 0;

  const flushBuf = () => {
    if (buf) {
      nodes.push(buf);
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

    // Inline code `...`
    if (ch === '`') {
      const end = text.indexOf('`', i + 1);
      if (end !== -1) {
        flushBuf();
        const code = text.slice(i + 1, end);
        nodes.push(
          <code
            key={`${keyPrefix}-c-${tokenIdx++}`}
            className="rounded border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[0.84em] text-foreground"
          >
            {code}
          </code>,
        );
        i = end + 1;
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
            {renderInlineNodes(inner, `${keyPrefix}-b${tokenIdx}`)}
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
            {renderInlineNodes(inner, `${keyPrefix}-del${tokenIdx}`)}
          </del>,
        );
        i = end + 2;
        continue;
      }
    }

    // Italic *...* (not preceded or followed by space)
    if (ch === '*' && text[i + 1] !== '*' && text[i + 1] && !/\s/.test(text[i + 1])) {
      const end = text.indexOf('*', i + 1);
      if (end !== -1 && end > i + 1 && !/\s/.test(text[end - 1])) {
        flushBuf();
        const inner = text.slice(i + 1, end);
        nodes.push(
          <em key={`${keyPrefix}-em-${tokenIdx++}`} className="italic">
            {renderInlineNodes(inner, `${keyPrefix}-em${tokenIdx}`)}
          </em>,
        );
        i = end + 1;
        continue;
      }
    }

    // Safe Markdown link [label](url)
    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1);
      if (closeBracket !== -1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2);
        if (closeParen !== -1) {
          const label = text.slice(i + 1, closeBracket);
          const href = text.slice(closeBracket + 2, closeParen).trim();
          if (isSafeHttpUrl(href)) {
            flushBuf();
            nodes.push(
              <a
                key={`${keyPrefix}-a-${tokenIdx++}`}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary underline underline-offset-2 hover:opacity-85"
              >
                {renderInlineNodes(label, `${keyPrefix}-a${tokenIdx}`)}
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
  | { type: 'math'; tex: string }
  | { type: 'heading'; level: number; text: string }
  | { type: 'hr' }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'paragraph'; text: string };

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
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

    // 1. Fenced code block ```lang
    const fenceMatch = trimmed.match(/^```([\w.+-]*)\s*$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) {
        i++;
      }
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // 2. Display math block $$...$$ or \[...\]
    if (trimmed.startsWith('$$')) {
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

    if (trimmed.startsWith('\\[')) {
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

    // 3. Heading # .. ####
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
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
        curTrim.startsWith('```') ||
        curTrim.startsWith('$$') ||
        curTrim.startsWith('\\[') ||
        /^#{1,4}\s+/.test(curTrim) ||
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
}: {
  content: string;
  className?: string;
}) {
  const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);

  return (
    <div className={cn('sk-prose text-[13.5px] leading-relaxed break-words space-y-2', className)}>
      {blocks.map((block, idx) => {
        const key = `b-${idx}`;
        switch (block.type) {
          case 'code':
            return <CodeBlockView key={key} language={block.language} code={block.code} />;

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
                {renderInlineNodes(block.text, key)}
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
                    {renderInlineNodes(ln, `${key}-q-${lIdx}`)}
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
                    {renderInlineNodes(item, `${key}-li-${itemIdx}`)}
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
                          {renderInlineNodes(h, `${key}-th-${hIdx}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr key={`${key}-tr-${rIdx}`} className="border-b border-border/60 last:border-b-0">
                        {block.headers.map((_, cIdx) => (
                          <td key={`${key}-td-${rIdx}-${cIdx}`} className="px-2.5 py-1.5 align-top">
                            {renderInlineNodes(row[cIdx] ?? '', `${key}-td-${rIdx}-${cIdx}`)}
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
                    {renderInlineNodes(ln, `${key}-pl-${lIdx}`)}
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
