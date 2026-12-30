import fs from 'node:fs/promises';
import path from 'node:path';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkDirective from 'remark-directive';
import remarkRehype from 'remark-rehype';
import rehypeShiki from '@shikijs/rehype';
import rehypeStringify from 'rehype-stringify';
import { visit } from 'unist-util-visit';
import katex from 'katex';
import { renderMermaidSVG } from 'beautiful-mermaid';
import YAML from 'yaml';
import {
  ModuleFrontmatterSchema,
  type ClozeItem,
  type CompiledBilingualBlock,
  type CompiledBilingualRow,
  type CompiledBlock,
  type CompiledCalloutBlock,
  type CompiledCompareBlock,
  type CompiledCompareRow,
  type CompiledConceptBlock,
  type CompiledDiagramBlock,
  type CompiledExampleBlock,
  type CompiledExampleStep,
  type CompiledModule,
  type CompiledProseBlock,
  type ConceptRelationEdge,
  type ConceptRelationType,
  type Priority,
  type TocItem,
} from '@schema/index';

export type CompileDiagnosticSeverity = 'error' | 'warning';

export interface CompileDiagnostic {
  severity: CompileDiagnosticSeverity;
  code:
    | 'KATEX_SYNTAX_ERROR'
    | 'UNCLOSED_CLOZE'
    | 'EMPTY_CLOZE'
    | 'OVERSIZED_CLOZE'
    | 'UNKNOWN_DIRECTIVE'
    | 'INVALID_PRIORITY'
    | 'INVALID_IMPORTANCE'
    | 'INVALID_RELATION_TYPE'
    | 'MISSING_CONCEPT_ID'
    | 'MISSING_BILINGUAL_SIDE'
    | 'BILINGUAL_ALIGNMENT_MISMATCH'
    | 'COMPARE_ZH_TABLE_MISSING'
    | 'COMPARE_COLUMN_MISMATCH'
    | 'COMPARE_ROW_MISMATCH'
    | 'EXAMPLE_STEP_MISMATCH'
    | 'PREREQ_DAG_CYCLE'
    | 'DANGLING_PREREQ';
  filePath: string;
  blockId?: string;
  message: string;
}

export interface CompileMarkdownOptions {
  diagnostics?: CompileDiagnostic[];
  strictKatex?: boolean;
}

const VALID_RELATION_TYPES = new Set<ConceptRelationType>([
  'prereq',
  'extends',
  'contrasts',
  'supersedes',
  'implements',
  'relates',
]);

function parseRelationsAttr(
  raw: string | null | undefined,
  diagnostics?: CompileDiagnostic[],
  filePath = '',
  blockId?: string,
): ConceptRelationEdge[] {
  if (!raw || !raw.trim()) return [];
  const edges: ConceptRelationEdge[] = [];
  const seen = new Set<string>();
  for (const token of raw.split(/[,;]+/)) {
    const cleaned = token.trim();
    if (!cleaned) continue;
    const colonIdx = cleaned.indexOf(':');
    let type: ConceptRelationType = 'relates';
    let targetId = cleaned;
    if (colonIdx > 0) {
      const maybeType = cleaned.slice(0, colonIdx).trim().toLowerCase() as ConceptRelationType;
      if (VALID_RELATION_TYPES.has(maybeType)) {
        type = maybeType;
        targetId = cleaned.slice(colonIdx + 1).trim();
      } else {
        diagnostics?.push({
          severity: 'error',
          code: 'INVALID_RELATION_TYPE',
          filePath,
          blockId,
          message: `Unknown concept relation type "${maybeType}" in "${cleaned}".`,
        });
        targetId = cleaned.slice(colonIdx + 1).trim();
      }
    }
    if (!targetId) continue;
    const key = `${type}:${targetId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ type, targetId });
  }
  return edges;
}

function parseHighlightLineMeta(meta: string | undefined): Set<number> {
  const out = new Set<number>();
  if (!meta) return out;
  const m = meta.match(/\{([\d,\s-]+)\}/);
  if (!m) return out;
  for (const seg of m[1].split(',')) {
    const trimmed = seg.trim();
    if (!trimmed) continue;
    if (trimmed.includes('-')) {
      const [aStr, bStr] = trimmed.split('-');
      const a = Number(aStr);
      const b = Number(bStr);
      if (Number.isInteger(a) && Number.isInteger(b) && a > 0 && b >= a && b - a < 200) {
        for (let ln = a; ln <= b; ln++) out.add(ln);
      }
    } else {
      const n = Number(trimmed);
      if (Number.isInteger(n) && n > 0) out.add(n);
    }
  }
  return out;
}

interface MdastNode {
  type: string;
  name?: string;
  value?: string;
  url?: string;
  alt?: string;
  title?: string;
  depth?: number;
  lang?: string;
  meta?: string;
  ordered?: boolean;
  attributes?: Record<string, string | null | undefined>;
  children?: MdastNode[];
  data?: Record<string, unknown>;
  position?: {
    start?: { offset?: number };
    end?: { offset?: number };
  };
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

export async function inlineLocalImageAsset(src: string, assetBaseDir?: string): Promise<string> {
  const trimmed = src.trim();
  if (/^(https?:|data:)/i.test(trimmed)) return trimmed;
  if (!assetBaseDir) return trimmed;

  const candidates = [
    path.resolve(assetBaseDir, trimmed),
    path.resolve(assetBaseDir, 'assets', trimmed),
  ];

  let foundPath: string | null = null;
  for (const cand of candidates) {
    try {
      await fs.access(cand);
      foundPath = cand;
      break;
    } catch {
      // continue
    }
  }

  if (!foundPath) {
    throw new Error(`Referenced local image asset not found: "${trimmed}" (searched under ${assetBaseDir}).`);
  }

  const ext = path.extname(foundPath).toLowerCase();
  const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
  const buf = await fs.readFile(foundPath);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

const LIGHT_MERMAID_THEME = {
  bg: '#ffffff',
  fg: '#18181b',
  line: '#71717a',
  accent: '#1d4ed8',
  muted: '#52525b',
  surface: '#f4f4f5',
  border: '#d4d4d8',
  font: 'Inter, Noto Sans SC, sans-serif',
  transparent: true,
};

const DARK_MERMAID_THEME = {
  bg: '#181b21',
  fg: '#f4f4f5',
  line: '#94a3b8',
  accent: '#60a5fa',
  muted: '#e4e4e7',
  surface: '#232834',
  border: '#475569',
  font: 'Inter, Noto Sans SC, sans-serif',
  transparent: true,
};

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function humanizeLatexToPlain(latex: string): string {
  return latex
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\mathrm\{([^}]*)\}/g, '$1')
    .replace(/\\mathbf\{([^}]*)\}/g, '$1')
    .replace(/\\implies/g, '⇒')
    .replace(/\\iff/g, '⇔')
    .replace(/\\to|\\rightarrow/g, '→')
    .replace(/\\leftrightarrow/g, '↔')
    .replace(/\\le|\\leq/g, '≤')
    .replace(/\\ge|\\geq/g, '≥')
    .replace(/\\ll/g, '≪')
    .replace(/\\gg/g, '≫')
    .replace(/\\neq|\\ne/g, '≠')
    .replace(/\\approx/g, '≈')
    .replace(/\\cdot/g, '·')
    .replace(/\\times/g, '×')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1)/($2)')
    .replace(/\\_/g, '_')
    .replace(/\\[,;! ]/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractPlainText(node: MdastNode | MdastNode[]): string {
  const list = Array.isArray(node) ? node : [node];
  const parts: string[] = [];
  const walk = (n: MdastNode) => {
    if (n.type === 'inlineMath' || n.type === 'math') {
      if (n.value) parts.push(humanizeLatexToPlain(n.value));
      return;
    }
    if (n.type === 'text' || n.type === 'inlineCode' || n.type === 'code') {
      if (n.value) parts.push(n.value);
      return;
    }
    if (n.children) {
      for (const child of n.children) walk(child);
    }
  };
  for (const item of list) walk(item);
  return parts
    .join(' ')
    .replace(/==([\s\S]*?)(?:::[^=\n]+?)?==/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugify(text: string, used: Set<string>): string {
  const base =
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 48) || 'section';
  let id = base;
  let i = 2;
  while (used.has(id)) {
    id = `${base}-${i++}`;
  }
  used.add(id);
  return id;
}

function stripExternalSvgImports(svg: string): string {
  return svg.replace(/@import\s+url\(['"]https?:\/\/[^'"]+['"]\);?\s*/g, '');
}

export function renderMermaidDual(sourceCode: string): { svgLight: string; svgDark: string } {
  const trimmed = sourceCode.trim();
  const svgLight = stripExternalSvgImports(renderMermaidSVG(trimmed, LIGHT_MERMAID_THEME));
  const svgDark = stripExternalSvgImports(renderMermaidSVG(trimmed, DARK_MERMAID_THEME));
  return { svgLight, svgDark };
}

interface InlineTransformContext {
  prefix: string;
  lang: 'en' | 'zh' | 'neutral';
  clozeItems: ClozeItem[];
  clozeCounter: { value: number };
  assetBaseDir?: string;
  diagnostics?: CompileDiagnostic[];
  filePath?: string;
  blockId?: string;
  strictKatex?: boolean;
}

async function resolveInlineImages(tree: MdastNode, assetBaseDir?: string): Promise<void> {
  const imageNodes: MdastNode[] = [];
  visit(tree as never, 'image', (node: MdastNode) => {
    if (node.url) imageNodes.push(node);
  });

  for (const img of imageNodes) {
    if (!img.url) continue;
    img.url = await inlineLocalImageAsset(img.url, assetBaseDir);
    img.data = {
      ...(img.data ?? {}),
      hProperties: {
        ...((img.data?.hProperties as Record<string, unknown>) ?? {}),
        className: ['sk-zoomable-img'],
        loading: 'lazy',
      },
    };
  }
}

function transformInlineFeatures(tree: MdastNode, ctx: InlineTransformContext): void {
  // 1. Handle :term[Display Text]{id="term-id"} textDirective
  visit(tree as never, 'textDirective', (node: MdastNode) => {
    if (node.name === 'term') {
      const termId = node.attributes?.id || extractPlainText(node).toLowerCase().replace(/\s+/g, '-');
      const label = extractPlainText(node);
      node.type = 'html';
      node.value = `<button type="button" class="sk-term" data-term-id="${escapeHtmlAttr(termId)}">${escapeHtmlText(label)}</button>`;
      delete node.children;
    }
  });

  // 2. Handle inline mermaid code blocks embedded inside prose/examples/exam stems
  visit(tree as never, 'code', (node: MdastNode) => {
    if (node.lang === 'mermaid' && node.value) {
      const { svgLight, svgDark } = renderMermaidDual(node.value);
      node.type = 'html';
      node.value = `<div class="sk-inline-diagram"><div class="sk-diagram-light">${svgLight}</div><div class="sk-diagram-dark">${svgDark}</div></div>`;
    }
  });

  // 3. Sibling-aware ==answer== or ==answer::hint== cloze transformation.
  // Handles inlineCode, inlineMath, strong, and emphasis nested inside ==...== cleanly.
  visit(tree as never, (node: MdastNode) => {
    if (!node.children || node.type === 'code' || node.type === 'math') return;
    const hasClozeMarker = node.children.some(
      (c) => c.type === 'text' && c.value && c.value.includes('=='),
    );
    if (!hasClozeMarker) return;

    // Flatten text nodes into atomic pieces split on '==' markers while keeping sibling inline nodes intact
    type Piece = { kind: 'marker' } | { kind: 'node'; node: MdastNode };
    const pieces: Piece[] = [];
    for (const child of node.children) {
      if (child.type === 'text' && child.value && child.value.includes('==')) {
        const segs = child.value.split('==');
        for (let i = 0; i < segs.length; i++) {
          if (segs[i].length > 0) {
            pieces.push({ kind: 'node', node: { type: 'text', value: segs[i] } });
          }
          if (i < segs.length - 1) {
            pieces.push({ kind: 'marker' });
          }
        }
      } else {
        pieces.push({ kind: 'node', node: child });
      }
    }

    const fullParagraphPlain = extractPlainText(node.children);
    const nextChildren: MdastNode[] = [];
    let i = 0;

    while (i < pieces.length) {
      const p = pieces[i];
      if (p.kind === 'node') {
        nextChildren.push(p.node);
        i++;
        continue;
      }

      // Found opening '=='; locate matching closing '=='
      let closeIdx = -1;
      for (let j = i + 1; j < pieces.length; j++) {
        if (pieces[j].kind === 'marker') {
          closeIdx = j;
          break;
        }
      }

      if (closeIdx === -1 || closeIdx === i + 1) {
        // Distinguish literal equality comparison (e.g. `x == y` with spaces around `==`) vs broken cloze
        const prevPiece = i > 0 ? pieces[i - 1] : undefined;
        const nextPiece = i + 1 < pieces.length ? pieces[i + 1] : undefined;
        const prevText = prevPiece?.kind === 'node' && prevPiece.node.type === 'text' ? prevPiece.node.value || '' : '';
        const nextText = nextPiece?.kind === 'node' && nextPiece.node.type === 'text' ? nextPiece.node.value || '' : '';
        const looksLikeEqualityOp = /\s$/.test(prevText) && /^\s/.test(nextText);
        if (closeIdx === i + 1) {
          ctx.diagnostics?.push({
            severity: 'error',
            code: 'EMPTY_CLOZE',
            filePath: ctx.filePath || '',
            blockId: ctx.blockId,
            message: `Empty cloze marker "====" detected in "${fullParagraphPlain.slice(0, 80)}".`,
          });
        } else if (!looksLikeEqualityOp) {
          ctx.diagnostics?.push({
            severity: 'error',
            code: 'UNCLOSED_CLOZE',
            filePath: ctx.filePath || '',
            blockId: ctx.blockId,
            message: `Unclosed cloze marker "==" detected in "${fullParagraphPlain.slice(0, 80)}".`,
          });
        }
        // Unmatched or empty marker -> preserve literal '=='
        nextChildren.push({ type: 'text', value: '==' });
        i++;
        continue;
      }

      const innerNodes: MdastNode[] = [];
      for (let j = i + 1; j < closeIdx; j++) {
        const inner = pieces[j];
        if (inner.kind === 'node') innerNodes.push(inner.node);
      }

      // Extract optional ::hint from the trailing text node inside ==...==
      let hint: string | undefined;
      const lastInner = innerNodes[innerNodes.length - 1];
      if (lastInner && lastInner.type === 'text' && lastInner.value) {
        const hintIdx = lastInner.value.lastIndexOf('::');
        if (hintIdx >= 0) {
          hint = lastInner.value.slice(hintIdx + 2).trim() || undefined;
          const beforeHint = lastInner.value.slice(0, hintIdx);
          if (beforeHint.length > 0) {
            innerNodes[innerNodes.length - 1] = { type: 'text', value: beforeHint };
          } else {
            innerNodes.pop();
          }
        }
      }

      const plainAnswer = extractPlainText(innerNodes);
      const enWords = plainAnswer.trim().split(/\s+/).filter(Boolean).length;
      const cjkChars = (plainAnswer.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;
      if ((ctx.lang !== 'zh' && cjkChars === 0 && enWords > 12) || (cjkChars > 28)) {
        ctx.diagnostics?.push({
          severity: 'error',
          code: 'OVERSIZED_CLOZE',
          filePath: ctx.filePath || '',
          blockId: ctx.blockId,
          message: `Whole-sentence cloze detected (${enWords} words / ${cjkChars} CJK chars): "${plainAnswer.slice(0, 72)}".`,
        });
      }
      const clozeId = `${ctx.prefix}-c${++ctx.clozeCounter.value}`;

      // Build clean context snippet around the answer
      let contextSnippet = fullParagraphPlain;
      if (plainAnswer && fullParagraphPlain.includes(plainAnswer)) {
        const pos = fullParagraphPlain.indexOf(plainAnswer);
        const start = Math.max(0, pos - 48);
        const end = Math.min(fullParagraphPlain.length, pos + plainAnswer.length + 48);
        const prefixEllipsis = start > 0 ? '…' : '';
        const suffixEllipsis = end < fullParagraphPlain.length ? '…' : '';
        contextSnippet =
          prefixEllipsis +
          fullParagraphPlain.slice(start, pos) +
          ' [ ___ ] ' +
          fullParagraphPlain.slice(pos + plainAnswer.length, end) +
          suffixEllipsis;
      } else {
        contextSnippet = fullParagraphPlain.slice(0, 120);
      }

      ctx.clozeItems.push({
        id: clozeId,
        answer: plainAnswer,
        hint,
        lang: ctx.lang,
        contextSnippet: contextSnippet.trim(),
      });

      const hProps: Record<string, string | string[]> = {
        role: 'button',
        tabIndex: '0',
        className: ['sk-cloze'],
        'data-cloze-id': clozeId,
        'data-answer': plainAnswer,
      };
      if (hint) hProps['data-hint'] = hint;

      nextChildren.push({
        type: 'clozeNode',
        children: innerNodes,
        data: {
          hName: 'span',
          hProperties: hProps,
        },
      });

      i = closeIdx + 1;
    }

    node.children = nextChildren;
  });
}

const MULTILINE_LATEX_RE =
  /\\\\|\\begin\{(?:aligned|align\*?|gathered|gather\*?|split|cases|array|matrix|pmatrix|bmatrix|vmatrix|Vmatrix)\}/;

function renderKatexSafe(
  rawLatex: string,
  displayMode: boolean,
  ctx?: InlineTransformContext,
): string {
  try {
    return katex.renderToString(rawLatex, {
      displayMode,
      throwOnError: true,
      strict: false,
    });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    ctx?.diagnostics?.push({
      severity: 'error',
      code: 'KATEX_SYNTAX_ERROR',
      filePath: ctx.filePath || '',
      blockId: ctx.blockId,
      message: `KaTeX parse error in "${rawLatex.slice(0, 90)}": ${errMsg}`,
    });
    if (ctx?.strictKatex) {
      throw new Error(
        `KaTeX syntax error in ${ctx.filePath || 'fragment'}${ctx.blockId ? ` (${ctx.blockId})` : ''}: ${errMsg}`,
      );
    }
    return katex.renderToString(rawLatex, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  }
}

function renderMathNodesWithRootKatex(
  tree: MdastNode,
  ctx?: InlineTransformContext,
  insideCloze = false,
): void {
  const inCloze = insideCloze || tree.type === 'clozeNode';

  if (tree.type === 'math') {
    const rendered = renderKatexSafe(tree.value || '', true, ctx);
    tree.type = 'html';
    tree.value = `<div class="sk-math-block">${rendered}</div>`;
    delete tree.children;
    delete tree.data;
    return;
  }

  if (tree.type === 'inlineMath') {
    const raw = tree.value || '';
    const isDoubleDollar = Boolean(tree.data?.isDoubleDollar);
    const shouldPromoteToBlock = !inCloze && (isDoubleDollar || MULTILINE_LATEX_RE.test(raw));
    const rendered = renderKatexSafe(raw, shouldPromoteToBlock, ctx);
    tree.type = 'html';
    tree.value = shouldPromoteToBlock
      ? `<span class="sk-math-block sk-math-inline-promoted">${rendered}</span>`
      : rendered;
    delete tree.children;
    delete tree.data;
    return;
  }

  if (tree.children) {
    for (const child of tree.children) {
      renderMathNodesWithRootKatex(child, ctx, inCloze);
    }
  }
}

function parseMarkdownAst(rawMarkdown: string): MdastNode {
  const tree = mdParser.parse(rawMarkdown) as unknown as MdastNode;
  visit(tree as never, 'inlineMath', (node: MdastNode) => {
    const start = node.position?.start?.offset;
    if (typeof start === 'number' && rawMarkdown.slice(start, start + 2) === '$$') {
      node.data = { ...(node.data ?? {}), isDoubleDollar: true };
    }
  });
  return tree;
}

// Singleton compiler for MDAST -> HTML (Shiki dual-theme; KaTeX rendered directly with root katex@0.19)
let htmlProcessorPromise: Promise<{
  run: (tree: MdastNode) => Promise<MdastNode>;
  stringify: (tree: MdastNode) => string;
}> | null = null;

function getHtmlProcessor() {
  if (!htmlProcessorPromise) {
    const proc = unified()
      .use(remarkRehype, { allowDangerousHtml: true })
      .use(rehypeShiki, {
        themes: {
          light: 'github-light',
          dark: 'github-dark-dimmed',
        },
        defaultColor: false,
        transformers: [
          {
            name: 'scholarkit-line-meta',
            pre(node) {
              const rawMeta = (this.options.meta?.__raw ?? '').trim();
              if (/showLineNumbers|lineNumbers|\blinenos\b/i.test(rawMeta)) {
                const prev = Array.isArray(node.properties.className)
                  ? node.properties.className.map(String)
                  : typeof node.properties.className === 'string'
                    ? [node.properties.className]
                    : [];
                node.properties.className = [...prev, 'sk-code-linenos'];
              }
            },
            line(node, lineNumber) {
              const rawMeta = (this.options.meta?.__raw ?? '').trim();
              const hlSet = parseHighlightLineMeta(rawMeta);
              const classes: string[] = [];
              if (hlSet.has(lineNumber)) {
                classes.push('sk-line-highlighted');
              }
              const lang = String(this.options.lang ?? '').toLowerCase();
              if (lang === 'diff') {
                const firstChild = node.children[0] as { children?: Array<{ value?: string }>; value?: string } | undefined;
                const firstChar = (firstChild?.children?.[0]?.value ?? firstChild?.value ?? '').trimStart()[0];
                if (firstChar === '+') classes.push('sk-diff-add');
                else if (firstChar === '-') classes.push('sk-diff-del');
              }
              if (classes.length > 0) {
                const prev = Array.isArray(node.properties.className)
                  ? node.properties.className.map(String)
                  : typeof node.properties.className === 'string'
                    ? [node.properties.className]
                    : [];
                node.properties.className = [...prev, ...classes];
              }
            },
          },
        ],
      })
      .use(rehypeStringify, { allowDangerousHtml: true });

    htmlProcessorPromise = Promise.resolve(proc as unknown as {
      run: (tree: MdastNode) => Promise<MdastNode>;
      stringify: (tree: MdastNode) => string;
    });
  }
  return htmlProcessorPromise;
}

const mdParser = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkDirective);

function cloneNode<T>(node: T): T {
  return JSON.parse(JSON.stringify(node));
}

async function renderNodesToHtml(
  nodes: MdastNode[],
  ctx: InlineTransformContext,
): Promise<string> {
  if (nodes.length === 0) return '';
  const root: MdastNode = { type: 'root', children: cloneNode(nodes) };
  await resolveInlineImages(root, ctx.assetBaseDir);
  transformInlineFeatures(root, ctx);
  renderMathNodesWithRootKatex(root, ctx);
  const proc = await getHtmlProcessor();
  const hast = await proc.run(root);
  return proc.stringify(hast);
}

interface BilingualUnit {
  kind: 'list-item' | 'block';
  ordered?: boolean;
  index?: number;
  nodes: MdastNode[];
}

function flattenToBilingualUnits(nodes: MdastNode[]): BilingualUnit[] {
  const units: BilingualUnit[] = [];
  for (const node of nodes) {
    if (node.type === 'list' && node.children && node.children.length > 0) {
      const ordered = Boolean(node.ordered);
      const start =
        typeof (node as { start?: number }).start === 'number'
          ? (node as { start?: number }).start!
          : 1;
      node.children.forEach((item, idx) => {
        units.push({
          kind: 'list-item',
          ordered,
          index: start + idx,
          nodes: item.children || [],
        });
      });
    } else {
      units.push({
        kind: 'block',
        nodes: [node],
      });
    }
  }
  return units;
}

async function compileBilingualSplitRows(
  enNodes: MdastNode[],
  zhNodes: MdastNode[],
  prefix: string,
  assetBaseDir?: string,
): Promise<CompiledBilingualRow[] | undefined> {
  if (enNodes.length === 0 || zhNodes.length === 0) return undefined;

  // BUG-24 FIX: Render split EN rows with the exact same sequential cloze prefix & counter as `enHtml`,
  // then render split ZH rows continuing the same counter with `${prefix}-zh`, so `data-cloze-id` matches 1:1.
  const sharedClozeCounter = { value: 0 };
  const renderUnit = async (
    nodes: MdastNode[],
    lang: 'en' | 'zh',
  ): Promise<string> => {
    if (nodes.length === 0) return '';
    return renderNodesToHtml(nodes, {
      prefix: `${prefix}-${lang}`,
      lang,
      clozeItems: [],
      clozeCounter: sharedClozeCounter,
      assetBaseDir,
    });
  };

  const pairs: Array<{
    kind: 'list-item' | 'block';
    ordered?: boolean;
    index?: number;
    en: MdastNode[];
    zh: MdastNode[];
  }> = [];

  if (enNodes.length === zhNodes.length) {
    for (let i = 0; i < enNodes.length; i++) {
      const enN = enNodes[i];
      const zhN = zhNodes[i];
      if (enN.type === 'list' && zhN.type === 'list') {
        const enItems = enN.children || [];
        const zhItems = zhN.children || [];
        const ordered = Boolean(enN.ordered || zhN.ordered);
        const start =
          typeof (enN as { start?: number }).start === 'number'
            ? (enN as { start?: number }).start!
            : 1;
        const maxLen = Math.max(enItems.length, zhItems.length);
        for (let j = 0; j < maxLen; j++) {
          pairs.push({
            kind: 'list-item',
            ordered,
            index: start + j,
            en: enItems[j]?.children || [],
            zh: zhItems[j]?.children || [],
          });
        }
      } else {
        pairs.push({ kind: 'block', en: [enN], zh: [zhN] });
      }
    }
  } else {
    const enUnits = flattenToBilingualUnits(enNodes);
    const zhUnits = flattenToBilingualUnits(zhNodes);
    if (enUnits.length === zhUnits.length) {
      for (let i = 0; i < enUnits.length; i++) {
        const eu = enUnits[i];
        const zu = zhUnits[i];
        const isList = eu.kind === 'list-item' || zu.kind === 'list-item';
        pairs.push({
          kind: isList ? 'list-item' : 'block',
          ordered: eu.ordered ?? zu.ordered,
          index: eu.index ?? zu.index,
          en: eu.nodes,
          zh: zu.nodes,
        });
      }
    } else {
      // Fallback: if both have exactly one list with matching item count, align prefix + list + suffix
      const enListIdx = enNodes.findIndex((n) => n.type === 'list');
      const zhListIdx = zhNodes.findIndex((n) => n.type === 'list');
      if (
        enListIdx >= 0 &&
        zhListIdx >= 0 &&
        enNodes.filter((n) => n.type === 'list').length === 1 &&
        zhNodes.filter((n) => n.type === 'list').length === 1
      ) {
        const enBefore = enNodes.slice(0, enListIdx);
        const zhBefore = zhNodes.slice(0, zhListIdx);
        if (enBefore.length > 0 || zhBefore.length > 0) {
          pairs.push({ kind: 'block', en: enBefore, zh: zhBefore });
        }
        const enItems = enNodes[enListIdx].children || [];
        const zhItems = zhNodes[zhListIdx].children || [];
        const ordered = Boolean(enNodes[enListIdx].ordered || zhNodes[zhListIdx].ordered);
        const maxLen = Math.max(enItems.length, zhItems.length);
        for (let j = 0; j < maxLen; j++) {
          pairs.push({
            kind: 'list-item',
            ordered,
            index: j + 1,
            en: enItems[j]?.children || [],
            zh: zhItems[j]?.children || [],
          });
        }
        const enAfter = enNodes.slice(enListIdx + 1);
        const zhAfter = zhNodes.slice(zhListIdx + 1);
        if (enAfter.length > 0 || zhAfter.length > 0) {
          pairs.push({ kind: 'block', en: enAfter, zh: zhAfter });
        }
      } else {
        return undefined;
      }
    }
  }

  if (pairs.length === 0) return undefined;

  const enHtmlList: string[] = [];
  for (let i = 0; i < pairs.length; i++) {
    enHtmlList.push(await renderUnit(pairs[i].en, 'en'));
  }
  const zhHtmlList: string[] = [];
  for (let i = 0; i < pairs.length; i++) {
    zhHtmlList.push(await renderUnit(pairs[i].zh, 'zh'));
  }
  const rows: CompiledBilingualRow[] = pairs.map((p, i) => ({
    kind: p.kind,
    ordered: p.ordered,
    index: p.index,
    enHtml: enHtmlList[i],
    zhHtml: zhHtmlList[i],
  }));
  return rows;
}

export async function renderMarkdownFragment(
  markdown: string,
  prefix = 'frag',
  assetBaseDir?: string,
  options?: CompileMarkdownOptions & { filePath?: string; blockId?: string },
): Promise<{ html: string; plainText: string; clozeItems: ClozeItem[] }> {
  const tree = parseMarkdownAst(markdown);
  const children = (tree.children || []).filter((n) => n.type !== 'yaml');
  const clozeItems: ClozeItem[] = [];
  const ctx: InlineTransformContext = {
    prefix,
    lang: 'neutral',
    clozeItems,
    clozeCounter: { value: 0 },
    assetBaseDir,
    diagnostics: options?.diagnostics,
    filePath: options?.filePath,
    blockId: options?.blockId,
    strictKatex: options?.strictKatex,
  };
  const html = await renderNodesToHtml(children, ctx);
  const plainText = extractPlainText(children);
  return { html, plainText, clozeItems };
}

function parseListAttr(val?: string | null): string[] {
  if (!val) return [];
  return val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;
const LATIN_RE = /[A-Za-z]/;

/**
 * Resolves `title`, `titleEn`, and `titleZh` for compare/example/callout blocks.
 * - Explicit `attrs.titleEn` / `attrs.titleZh` always win.
 * - Otherwise, if `title` splits on ` · ` into a Latin/EN side and a CJK/ZH side
 *   (either `EN · ZH` or `ZH · EN`), auto-populate `titleEn` and `titleZh`
 *   while keeping `title` intact.
 */
export function resolveBilingualTitle(
  attrs: Record<string, string | null | undefined>,
  fallbackTitle: string,
  label?: string,
): { title: string; titleEn?: string; titleZh?: string } {
  let titleEn = attrs.titleEn?.trim() || undefined;
  let titleZh = attrs.titleZh?.trim() || undefined;
  const rawTitle =
    attrs.title?.trim() ||
    label?.trim() ||
    (titleEn && titleZh ? `${titleEn} · ${titleZh}` : titleEn || titleZh || fallbackTitle);

  if ((!titleEn || !titleZh) && rawTitle.includes(' · ')) {
    const parts = rawTitle
      .split(' · ')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      const hasCjkFlags = parts.map((p) => CJK_RE.test(p));
      const allCjk = hasCjkFlags.every(Boolean);
      const noneCjk = hasCjkFlags.every((f) => !f);

      if (!allCjk && !noneCjk) {
        if (!hasCjkFlags[0]) {
          // EN · ZH pattern: find first segment containing CJK
          const firstCjkIdx = hasCjkFlags.findIndex(Boolean);
          const left = parts.slice(0, firstCjkIdx).join(' · ');
          const right = parts.slice(firstCjkIdx).join(' · ');
          if (LATIN_RE.test(left) && CJK_RE.test(right)) {
            if (!titleEn) titleEn = left;
            if (!titleZh) titleZh = right;
          }
        } else {
          // ZH · EN pattern (e.g. "易错警示 · Common Pitfall"): find first trailing non-CJK block
          const firstNonCjkIdx = hasCjkFlags.findIndex((f) => !f);
          const trailingAllNonCjk = hasCjkFlags.slice(firstNonCjkIdx).every((f) => !f);
          if (trailingAllNonCjk) {
            const left = parts.slice(0, firstNonCjkIdx).join(' · ');
            const right = parts.slice(firstNonCjkIdx).join(' · ');
            if (CJK_RE.test(left) && LATIN_RE.test(right)) {
              if (!titleZh) titleZh = left;
              if (!titleEn) titleEn = right;
            }
          }
        }
      }
    }
  }

  return {
    title: rawTitle,
    ...(titleEn ? { titleEn } : {}),
    ...(titleZh ? { titleZh } : {}),
  };
}

/**
 * Extracts nested `:::en` and `:::zh` sub-containers from a directive block.
 * Supports:
 * 1. Explicit `:::en` + `:::zh` (canonical ScholarKit v3.2 syntax)
 * 2. Bare leading EN content followed by `:::zh` (graceful fallback)
 * 3. Legacy single-language content (no `:::zh`) -> `hasBilingual: false`
 */
function extractBilingualSubContainers(contentChildren: MdastNode[]): {
  hasBilingual: boolean;
  enNodes: MdastNode[];
  zhNodes: MdastNode[];
} {
  const enDirs = contentChildren.filter(
    (c) => c.type === 'containerDirective' && c.name === 'en',
  );
  const zhDirs = contentChildren.filter(
    (c) => c.type === 'containerDirective' && c.name === 'zh',
  );

  if (enDirs.length > 0 && zhDirs.length > 0) {
    return {
      hasBilingual: true,
      enNodes: enDirs.flatMap((d) => d.children || []),
      zhNodes: zhDirs.flatMap((d) => d.children || []),
    };
  }

  if (zhDirs.length > 0) {
    const zhSet = new Set(zhDirs);
    const bareEnNodes = contentChildren.filter((c) => !zhSet.has(c));
    return {
      hasBilingual: true,
      enNodes: bareEnNodes,
      zhNodes: zhDirs.flatMap((d) => d.children || []),
    };
  }

  if (enDirs.length > 0) {
    return {
      hasBilingual: false,
      enNodes: enDirs.flatMap((d) => d.children || []),
      zhNodes: [],
    };
  }

  return {
    hasBilingual: false,
    enNodes: contentChildren,
    zhNodes: [],
  };
}

async function parseExampleContent(
  nodes: MdastNode[],
  idPrefix: string,
  lang: 'en' | 'zh' | 'neutral',
  resolvedBaseDir: string,
  diagCtx?: { diagnostics?: CompileDiagnostic[]; filePath: string; blockId: string; strictKatex?: boolean },
): Promise<{
  introHtml?: string;
  steps: Array<{ index: number; label: string; bodyHtml: string }>;
  bodyHtml?: string;
}> {
  const listIdx = nodes.findIndex((c) => c.type === 'list' && c.ordered === true);
  const steps: Array<{ index: number; label: string; bodyHtml: string }> = [];
  let introHtml: string | undefined;
  let bodyHtml: string | undefined;

  if (listIdx >= 0) {
    const beforeNodes = nodes.slice(0, listIdx);
    if (beforeNodes.length > 0) {
      const renderedIntro = await renderNodesToHtml(beforeNodes, {
        prefix: `${idPrefix}-intro`,
        lang,
        clozeItems: [],
        clozeCounter: { value: 0 },
        assetBaseDir: resolvedBaseDir,
        ...diagCtx,
      });
      if (renderedIntro.trim()) introHtml = renderedIntro;
    }
    const listNode = nodes[listIdx];
    let stepIdx = 0;
    for (const item of listNode.children || []) {
      stepIdx++;
      const itemChildren = item.children || [];
      let stepLabel = lang === 'zh' ? `步骤 ${stepIdx}` : `Step ${stepIdx}`;
      if (
        itemChildren[0]?.type === 'paragraph' &&
        itemChildren[0].children?.[0]?.type === 'strong'
      ) {
        stepLabel = extractPlainText(itemChildren[0].children[0]);
      }
      const stepHtml = await renderNodesToHtml(itemChildren, {
        prefix: `${idPrefix}-s${stepIdx}`,
        lang,
        clozeItems: [],
        clozeCounter: { value: 0 },
        assetBaseDir: resolvedBaseDir,
        ...diagCtx,
      });
      steps.push({ index: stepIdx, label: stepLabel, bodyHtml: stepHtml });
    }
    const afterNodes = nodes.slice(listIdx + 1);
    if (afterNodes.length > 0) {
      const renderedAfter = await renderNodesToHtml(afterNodes, {
        prefix: `${idPrefix}-after`,
        lang,
        clozeItems: [],
        clozeCounter: { value: 0 },
        assetBaseDir: resolvedBaseDir,
        ...diagCtx,
      });
      if (renderedAfter.trim()) bodyHtml = renderedAfter;
    }
  } else if (nodes.length > 0) {
    const renderedBody = await renderNodesToHtml(nodes, {
      prefix: `${idPrefix}-body`,
      lang,
      clozeItems: [],
      clozeCounter: { value: 0 },
      assetBaseDir: resolvedBaseDir,
      ...diagCtx,
    });
    if (renderedBody.trim()) bodyHtml = renderedBody;
  }

  return { introHtml, steps, bodyHtml };
}

async function parseCompareTable(
  tableNode: MdastNode,
  idPrefix: string,
  lang: 'en' | 'zh' | 'neutral',
  resolvedBaseDir: string,
  diagCtx?: { diagnostics?: CompileDiagnostic[]; filePath: string; blockId: string; strictKatex?: boolean },
): Promise<{
  headers: string[];
  rows: Array<{ dimension: string; cellsHtml: string[]; isKeyDiff: boolean }>;
}> {
  const [headerRow, ...bodyRows] = tableNode.children || [];
  const headers = (headerRow?.children || []).map((cell) => extractPlainText(cell));
  const rows: Array<{ dimension: string; cellsHtml: string[]; isKeyDiff: boolean }> = [];

  for (let rIdx = 0; rIdx < bodyRows.length; rIdx++) {
    const cells = bodyRows[rIdx].children || [];
    const rawDim = extractPlainText(cells[0] || { type: 'text', value: '' });
    const isKeyDiff = rawDim.startsWith('[!]') || rawDim.startsWith('!');
    const dimension = rawDim.replace(/^\[!\]\s*|^!\s*/, '');
    const cellsHtml: string[] = [];
    for (let cIdx = 1; cIdx < cells.length; cIdx++) {
      const cellHtml = await renderNodesToHtml(cells[cIdx].children || [], {
        prefix: `${idPrefix}-r${rIdx}c${cIdx}`,
        lang,
        clozeItems: [],
        clozeCounter: { value: 0 },
        assetBaseDir: resolvedBaseDir,
        ...diagCtx,
      });
      cellsHtml.push(cellHtml);
    }
    rows.push({ dimension, cellsHtml, isKeyDiff });
  }

  return { headers, rows };
}

function extractDirectiveLabel(node: MdastNode): { label?: string; contentChildren: MdastNode[] } {
  const children = node.children || [];
  if (
    children.length > 0 &&
    children[0].type === 'paragraph' &&
    children[0].data &&
    (children[0].data as { directiveLabel?: boolean }).directiveLabel
  ) {
    return {
      label: extractPlainText(children[0]),
      contentChildren: children.slice(1),
    };
  }
  return { contentChildren: children };
}

export async function compileModuleMarkdown(
  rawMarkdown: string,
  courseId: string,
  filePath: string,
  assetBaseDir?: string,
  options?: CompileMarkdownOptions,
): Promise<CompiledModule> {
  const resolvedBaseDir = assetBaseDir ?? path.resolve(path.dirname(filePath), '..');
  const diagnostics = options?.diagnostics;
  const strictKatex = options?.strictKatex;
  const tree = parseMarkdownAst(rawMarkdown);
  const children = tree.children || [];

  const yamlNode = children.find((n) => n.type === 'yaml');
  if (!yamlNode || !yamlNode.value) {
    throw new Error(`Module ${filePath} is missing YAML frontmatter.`);
  }
  const parsedFrontmatter = YAML.parse(yamlNode.value);
  const parsedMeta = ModuleFrontmatterSchema.parse(parsedFrontmatter);
  // Strip authoring-only waivers from compiled module runtime metadata
  const { waivers: _strippedWaivers, ...meta } = parsedMeta;
  void _strippedWaivers;

  const blocks: CompiledBlock[] = [];
  const toc: TocItem[] = [];
  const conceptIds: string[] = [];
  const usedIds = new Set<string>();
  let blockCounter = 0;

  let proseBuffer: MdastNode[] = [];
  const flushProse = async () => {
    if (proseBuffer.length === 0) return;
    const nodes = proseBuffer;
    proseBuffer = [];
    const blockId = `${meta.id}-prose-${++blockCounter}`;
    const clozeItems: ClozeItem[] = [];
    const html = await renderNodesToHtml(nodes, {
      prefix: blockId,
      lang: 'neutral',
      clozeItems,
      clozeCounter: { value: 0 },
      assetBaseDir: resolvedBaseDir,
      diagnostics,
      filePath,
      blockId,
      strictKatex,
    });
    const plainText = extractPlainText(nodes);
    if (html.trim()) {
      const proseBlock: CompiledProseBlock = {
        type: 'prose',
        id: blockId,
        html,
        plainText,
      };
      blocks.push(proseBlock);
    }
  };

  for (const node of children) {
    if (node.type === 'yaml') continue;

    // Headings
    if (node.type === 'heading' && (node.depth === 2 || node.depth === 3)) {
      await flushProse();
      const text = extractPlainText(node);
      const id = slugify(text, usedIds);
      blocks.push({
        type: 'heading',
        level: node.depth,
        id,
        text,
      });
      toc.push({ id, level: node.depth, text });
      continue;
    }

    // Standalone Mermaid diagram
    if (node.type === 'code' && node.lang === 'mermaid' && node.value) {
      await flushProse();
      const id = `${meta.id}-diagram-${++blockCounter}`;
      const captionMatch = node.meta?.match(/caption="([^"]+)"/);
      const { svgLight, svgDark } = renderMermaidDual(node.value);
      const diagramBlock: CompiledDiagramBlock = {
        type: 'diagram',
        id,
        caption: captionMatch?.[1],
        sourceCode: node.value.trim(),
        svgLight,
        svgDark,
      };
      blocks.push(diagramBlock);
      continue;
    }

    // Container Directives (:::concept, :::example, :::compare, :::pitfall, :::bilingual, etc.)
    if (node.type === 'containerDirective' && node.name) {
      await flushProse();
      const attrs = node.attributes || {};
      const { label, contentChildren } = extractDirectiveLabel(node);

      if (node.name === 'concept') {
        if (!attrs.id || !attrs.id.trim()) {
          diagnostics?.push({
            severity: 'warning',
            code: 'MISSING_CONCEPT_ID',
            filePath,
            message: `Concept "${attrs.titleEn || label || 'untitled'}" is missing explicit id attribute.`,
          });
        }
        const id = attrs.id || slugify(attrs.titleEn || label || `concept-${++blockCounter}`, usedIds);
        usedIds.add(id);
        conceptIds.push(id);
        const titleEn = attrs.titleEn || label || id;
        const titleZh = attrs.titleZh || titleEn;
        if (attrs.priority && !['core', 'important', 'background'].includes(attrs.priority)) {
          diagnostics?.push({
            severity: 'error',
            code: 'INVALID_PRIORITY',
            filePath,
            blockId: id,
            message: `Invalid concept priority "${attrs.priority}" on "${id}". Expected core | important | background.`,
          });
        }
        const priority = (['core', 'important', 'background'].includes(attrs.priority || '')
          ? attrs.priority
          : 'core') as Priority;
        let importance: number | undefined;
        if (attrs.importance !== undefined && String(attrs.importance).trim() !== '') {
          const parsedImp = Number(attrs.importance);
          if (Number.isFinite(parsedImp)) {
            importance = Math.max(0, Math.min(100, Math.round(parsedImp)));
          } else {
            diagnostics?.push({
              severity: 'warning',
              code: 'INVALID_IMPORTANCE',
              filePath,
              blockId: id,
              message: `Invalid concept importance "${attrs.importance}" on "${id}". Expected an integer 0–100.`,
            });
          }
        }
        const prereqs = parseListAttr(attrs.prereqs);
        const relations = parseRelationsAttr(attrs.relations, diagnostics, filePath, id);
        const date =
          typeof attrs.date === 'string' && attrs.date.trim() ? attrs.date.trim() : undefined;
        const memoryAnchor =
          typeof attrs.memoryAnchor === 'string' && attrs.memoryAnchor.trim()
            ? attrs.memoryAnchor.trim()
            : undefined;
        const sourceRef = attrs.src || undefined;
        const reason = attrs.reason || undefined;

        // BUG-14 FIX: Reuse unified `extractBilingualSubContainers` across concept & bilingual blocks
        const { enNodes, zhNodes } = extractBilingualSubContainers(contentChildren);
        if (enNodes.length === 0 || zhNodes.length === 0) {
          diagnostics?.push({
            severity: 'error',
            code: 'MISSING_BILINGUAL_SIDE',
            filePath,
            blockId: id,
            message: `Concept "${id}" is missing ${enNodes.length === 0 ? ':::en' : ':::zh'} content.`,
          });
        }

        const clozeItems: ClozeItem[] = [];
        const clozeCounter = { value: 0 };
        const enHtml = await renderNodesToHtml(enNodes, {
          prefix: `${id}-en`,
          lang: 'en',
          clozeItems,
          clozeCounter,
          assetBaseDir: resolvedBaseDir,
          diagnostics,
          filePath,
          blockId: id,
          strictKatex,
        });
        const zhHtml = await renderNodesToHtml(zhNodes, {
          prefix: `${id}-zh`,
          lang: 'zh',
          clozeItems,
          clozeCounter,
          assetBaseDir: resolvedBaseDir,
          diagnostics,
          filePath,
          blockId: id,
          strictKatex,
        });
        const splitRows = await compileBilingualSplitRows(
          enNodes,
          zhNodes,
          id,
          resolvedBaseDir,
        );
        if (enNodes.length > 0 && zhNodes.length > 0 && !splitRows) {
          diagnostics?.push({
            severity: 'warning',
            code: 'BILINGUAL_ALIGNMENT_MISMATCH',
            filePath,
            blockId: id,
            message: `Concept "${id}" EN/ZH block structure could not align 1:1 into splitRows (EN=${enNodes.length}, ZH=${zhNodes.length}).`,
          });
        }

        const conceptBlock: CompiledConceptBlock = {
          type: 'concept',
          id,
          moduleId: meta.id,
          titleEn,
          titleZh,
          priority,
          ...(importance !== undefined ? { importance } : {}),
          reason,
          prereqs,
          ...(relations.length > 0 ? { relations } : {}),
          ...(date ? { date } : {}),
          ...(memoryAnchor ? { memoryAnchor } : {}),
          sourceRef,
          enHtml,
          zhHtml,
          splitRows,
          plainTextEn: extractPlainText(enNodes),
          plainTextZh: extractPlainText(zhNodes),
          clozeItems,
        };
        blocks.push(conceptBlock);
        toc.push({
          id: `concept-${id}`,
          level: 3,
          text: `${titleEn} · ${titleZh}`,
          conceptId: id,
          priority,
        });
        continue;
      }

      if (node.name === 'bilingual') {
        const id = attrs.id || `${meta.id}-bilingual-${++blockCounter}`;
        const { enNodes, zhNodes } = extractBilingualSubContainers(contentChildren);
        if (enNodes.length === 0 || zhNodes.length === 0) {
          diagnostics?.push({
            severity: 'error',
            code: 'MISSING_BILINGUAL_SIDE',
            filePath,
            blockId: id,
            message: `Bilingual block "${id}" is missing ${enNodes.length === 0 ? ':::en' : ':::zh'} content.`,
          });
        }
        const clozeItems: ClozeItem[] = [];
        const clozeCounter = { value: 0 };
        const enHtml = await renderNodesToHtml(enNodes, {
          prefix: `${id}-en`,
          lang: 'en',
          clozeItems,
          clozeCounter,
          assetBaseDir: resolvedBaseDir,
          diagnostics,
          filePath,
          blockId: id,
          strictKatex,
        });
        const zhHtml = await renderNodesToHtml(zhNodes, {
          prefix: `${id}-zh`,
          lang: 'zh',
          clozeItems,
          clozeCounter,
          assetBaseDir: resolvedBaseDir,
          diagnostics,
          filePath,
          blockId: id,
          strictKatex,
        });
        const splitRows = await compileBilingualSplitRows(
          enNodes,
          zhNodes,
          id,
          resolvedBaseDir,
        );
        if (enNodes.length > 0 && zhNodes.length > 0 && !splitRows) {
          diagnostics?.push({
            severity: 'warning',
            code: 'BILINGUAL_ALIGNMENT_MISMATCH',
            filePath,
            blockId: id,
            message: `Bilingual block "${id}" EN/ZH structure mismatch (EN=${enNodes.length}, ZH=${zhNodes.length}).`,
          });
        }
        const biBlock: CompiledBilingualBlock = {
          type: 'bilingual',
          id,
          title: attrs.title || label,
          enHtml,
          zhHtml,
          splitRows,
          plainTextEn: extractPlainText(enNodes),
          plainTextZh: extractPlainText(zhNodes),
          clozeItems: clozeItems.length > 0 ? clozeItems : undefined,
        };
        blocks.push(biBlock);
        continue;
      }

      if (node.name === 'example') {
        const id = attrs.id || `${meta.id}-example-${++blockCounter}`;
        const { title, titleEn, titleZh } = resolveBilingualTitle(attrs, 'Worked Example', label);
        const kind = (['worked', 'trace', 'derivation', 'case'].includes(attrs.kind || '')
          ? attrs.kind
          : 'worked') as CompiledExampleBlock['kind'];
        const fade = attrs.fade !== 'false';
        const exConceptIds = parseListAttr(attrs.concepts);
        const diagCtx = { diagnostics, filePath, blockId: id, strictKatex };

        const { hasBilingual, enNodes, zhNodes } = extractBilingualSubContainers(contentChildren);
        const enParsed = await parseExampleContent(
          enNodes,
          id,
          hasBilingual ? 'en' : 'neutral',
          resolvedBaseDir,
          diagCtx,
        );

        let introZhHtml: string | undefined;
        let bodyZhHtml: string | undefined;
        let steps: CompiledExampleStep[] = enParsed.steps;

        if (hasBilingual && zhNodes.length > 0) {
          const zhParsed = await parseExampleContent(zhNodes, `${id}-zh`, 'zh', resolvedBaseDir, diagCtx);
          if (enParsed.steps.length > 0) {
            if (zhParsed.steps.length > 0) {
              if (zhParsed.steps.length !== enParsed.steps.length) {
                diagnostics?.push({
                  severity: 'warning',
                  code: 'EXAMPLE_STEP_MISMATCH',
                  filePath,
                  blockId: id,
                  message: `Example "${title}" has ${enParsed.steps.length} EN step(s) vs ${zhParsed.steps.length} ZH step(s).`,
                });
              }
              introZhHtml = zhParsed.introHtml;
              steps = enParsed.steps.map((s, idx) => {
                const zhStep = zhParsed.steps[idx];
                return {
                  index: s.index,
                  label: s.label,
                  ...(zhStep ? { labelZh: zhStep.label } : {}),
                  bodyHtml: s.bodyHtml,
                  ...(zhStep ? { bodyZhHtml: zhStep.bodyHtml } : {}),
                };
              });
              const extraZhStepsHtml =
                zhParsed.steps.length > enParsed.steps.length
                  ? zhParsed.steps
                      .slice(enParsed.steps.length)
                      .map((s) => s.bodyHtml)
                      .join('\n')
                  : '';
              const combinedAfterZh = [extraZhStepsHtml, zhParsed.bodyHtml]
                .filter((part): part is string => Boolean(part && part.trim()))
                .join('\n');
              bodyZhHtml = combinedAfterZh || undefined;
            } else {
              diagnostics?.push({
                severity: 'warning',
                code: 'EXAMPLE_STEP_MISMATCH',
                filePath,
                blockId: id,
                message: `Example "${title}" has ${enParsed.steps.length} ordered EN step(s) but 0 ordered ZH steps.`,
              });
              // ZH sub-container has no ordered list while EN does -> preserve full compiled ZH cleanly
              bodyZhHtml = zhParsed.bodyHtml;
            }
          } else {
            introZhHtml = zhParsed.introHtml;
            if (zhParsed.steps.length > 0) {
              const renderedFullZh = await renderNodesToHtml(zhNodes, {
                prefix: `${id}-zh-body`,
                lang: 'zh',
                clozeItems: [],
                clozeCounter: { value: 0 },
                assetBaseDir: resolvedBaseDir,
                ...diagCtx,
              });
              introZhHtml = undefined;
              bodyZhHtml = renderedFullZh.trim() || undefined;
            } else {
              bodyZhHtml = zhParsed.bodyHtml;
            }
          }
        }

        const exampleBlock: CompiledExampleBlock = {
          type: 'example',
          id,
          title,
          ...(titleEn ? { titleEn } : {}),
          ...(titleZh ? { titleZh } : {}),
          kind,
          fade,
          conceptIds: exConceptIds,
          introHtml: enParsed.introHtml,
          ...(introZhHtml ? { introZhHtml } : {}),
          steps,
          bodyHtml: enParsed.bodyHtml,
          ...(bodyZhHtml ? { bodyZhHtml } : {}),
        };
        blocks.push(exampleBlock);
        continue;
      }

      if (node.name === 'compare') {
        const id = attrs.id || `${meta.id}-compare-${++blockCounter}`;
        const { title, titleEn, titleZh } = resolveBilingualTitle(
          attrs,
          'Concept Comparison',
          label,
        );
        const cmpConceptIds = parseListAttr(attrs.concepts);
        const diagCtx = { diagnostics, filePath, blockId: id, strictKatex };

        const { hasBilingual, enNodes, zhNodes } = extractBilingualSubContainers(contentChildren);
        const enTable = enNodes.find((c) => c.type === 'table');
        if (!enTable || !enTable.children || enTable.children.length < 2) {
          throw new Error(
            `Directive :::compare "${title}" in ${filePath} must contain a Markdown table.`,
          );
        }

        const enParsed = await parseCompareTable(
          enTable,
          id,
          hasBilingual ? 'en' : 'neutral',
          resolvedBaseDir,
          diagCtx,
        );

        let headersZh: string[] | undefined;
        let rows: CompiledCompareRow[] = enParsed.rows;

        if (hasBilingual && zhNodes.length > 0) {
          const zhTable = zhNodes.find((c) => c.type === 'table');
          if (!zhTable || !zhTable.children || zhTable.children.length < 2) {
            diagnostics?.push({
              severity: 'error',
              code: 'COMPARE_ZH_TABLE_MISSING',
              filePath,
              blockId: id,
              message: `Compare block "${title}" has :::zh container without a valid Markdown table.`,
            });
          } else {
            const zhParsed = await parseCompareTable(zhTable, `${id}-zh`, 'zh', resolvedBaseDir, diagCtx);
            const expectedHeaderCount = enParsed.headers.length;
            if (zhParsed.headers.length !== expectedHeaderCount) {
              diagnostics?.push({
                severity: 'error',
                code: 'COMPARE_COLUMN_MISMATCH',
                filePath,
                blockId: id,
                message: `Compare block "${title}" column count mismatch (EN=${expectedHeaderCount}, ZH=${zhParsed.headers.length}).`,
              });
            }
            if (zhParsed.rows.length !== enParsed.rows.length) {
              diagnostics?.push({
                severity: 'error',
                code: 'COMPARE_ROW_MISMATCH',
                filePath,
                blockId: id,
                message: `Compare block "${title}" row count mismatch (EN=${enParsed.rows.length}, ZH=${zhParsed.rows.length}).`,
              });
            }
            const alignedHeadersZh: string[] = [];
            for (let i = 0; i < expectedHeaderCount; i++) {
              alignedHeadersZh.push(zhParsed.headers[i] ?? enParsed.headers[i] ?? '');
            }
            headersZh = alignedHeadersZh;

            rows = enParsed.rows.map((enRow, rIdx) => {
              const zhRow = zhParsed.rows[rIdx];
              if (!zhRow) return enRow;
              const expectedDataCols = enRow.cellsHtml.length;
              const alignedCellsZh: string[] = [];
              for (let cIdx = 0; cIdx < expectedDataCols; cIdx++) {
                alignedCellsZh.push(zhRow.cellsHtml[cIdx] ?? '');
              }
              return {
                dimension: enRow.dimension,
                dimensionZh: zhRow.dimension,
                cellsHtml: enRow.cellsHtml,
                cellsZhHtml: alignedCellsZh,
                isKeyDiff: enRow.isKeyDiff || zhRow.isKeyDiff,
              };
            });
          }
        }

        const compareBlock: CompiledCompareBlock = {
          type: 'compare',
          id,
          title,
          ...(titleEn ? { titleEn } : {}),
          ...(titleZh ? { titleZh } : {}),
          conceptIds: cmpConceptIds,
          headers: enParsed.headers,
          ...(headersZh ? { headersZh } : {}),
          rows,
        };
        blocks.push(compareBlock);
        continue;
      }

      if (
        ['pitfall', 'intuition', 'note', 'proof', 'condition', 'adr', 'postmortem'].includes(
          node.name,
        )
      ) {
        const id = attrs.id || `${meta.id}-${node.name}-${++blockCounter}`;
        const variant = node.name as CompiledCalloutBlock['variant'];
        const defaultTitles: Record<CompiledCalloutBlock['variant'], string> = {
          pitfall: '易错警示 · Common Pitfall',
          intuition: '直觉类比 · Intuition',
          note: '补充说明 · Note',
          proof: '推导与证明 · Derivation / Proof',
          condition: '适用边界与前提 · Necessary Conditions',
          adr: '架构决策记录 · Architecture Decision Record',
          postmortem: '复盘与根因分析 · Incident Postmortem',
        };
        const { title, titleEn, titleZh } = resolveBilingualTitle(
          attrs,
          defaultTitles[variant],
          label,
        );
        const collapsible =
          variant === 'proof' || attrs.collapsible === 'true' || attrs.collapsed === 'true';
        const status =
          typeof attrs.status === 'string' && attrs.status.trim()
            ? attrs.status.trim()
            : undefined;
        const date =
          typeof attrs.date === 'string' && attrs.date.trim()
            ? attrs.date.trim()
            : undefined;

        const { hasBilingual, enNodes, zhNodes } = extractBilingualSubContainers(contentChildren);
        const diagCtx = { diagnostics, filePath, blockId: id, strictKatex };

        let bodyHtml: string;
        let bodyZhHtml: string | undefined;

        if (hasBilingual) {
          bodyHtml = await renderNodesToHtml(enNodes, {
            prefix: `${id}-callout-en`,
            lang: 'en',
            clozeItems: [],
            clozeCounter: { value: 0 },
            assetBaseDir: resolvedBaseDir,
            ...diagCtx,
          });
          const renderedZh = await renderNodesToHtml(zhNodes, {
            prefix: `${id}-callout-zh`,
            lang: 'zh',
            clozeItems: [],
            clozeCounter: { value: 0 },
            assetBaseDir: resolvedBaseDir,
            ...diagCtx,
          });
          if (renderedZh.trim()) {
            bodyZhHtml = renderedZh;
          }
          if (!bodyHtml.trim() && bodyZhHtml) {
            bodyHtml = bodyZhHtml;
          }
        } else {
          bodyHtml = await renderNodesToHtml(enNodes, {
            prefix: `${id}-callout`,
            lang: 'neutral',
            clozeItems: [],
            clozeCounter: { value: 0 },
            assetBaseDir: resolvedBaseDir,
            ...diagCtx,
          });
        }

        const calloutBlock: CompiledCalloutBlock = {
          type: 'callout',
          id,
          variant,
          title,
          ...(titleEn ? { titleEn } : {}),
          ...(titleZh ? { titleZh } : {}),
          ...(status ? { status } : {}),
          ...(date ? { date } : {}),
          collapsible,
          bodyHtml,
          ...(bodyZhHtml ? { bodyZhHtml } : {}),
        };
        blocks.push(calloutBlock);
        continue;
      }

      // Unknown container directive -> emit diagnostic instead of silently swallowing it as prose
      diagnostics?.push({
        severity: 'error',
        code: 'UNKNOWN_DIRECTIVE',
        filePath,
        message: `Unknown container directive ":::${node.name}" in ${path.basename(filePath)}.`,
      });
    }

    proseBuffer.push(node);
  }

  await flushProse();

  return {
    meta,
    courseId,
    blocks,
    toc,
    conceptIds,
  };
}
