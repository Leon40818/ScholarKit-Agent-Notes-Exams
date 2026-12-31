/**
 * Native DOMParser-backed HTML & SVG allowlist sanitizer (zero external dependencies).
 *
 * Security invariants:
 * - Blocks all script execution vectors: `<script>`, `<iframe>`, `<object>`, `<embed>`,
 *   `<style>`, `<form>`, `<input>`, `<meta>`, `<link>`, `<base>`, `<math>` event handlers,
 *   `<foreignObject>`, `<use>`, `<animate*>`, `<set>`, `<handler>`, and any `on*` attributes.
 * - Blocks dangerous URL schemes (`javascript:`, `vbscript:`, `data:text/html`, `data:image/svg+xml`)
 *   even after HTML entity decoding or control-character obfuscation.
 * - Preserves legitimate ScholarKit study markup: KaTeX rendered spans/MathML, Shiki `<pre><code>`,
 *   `.sk-cloze` / `.sk-term` interactive spans/buttons, GFM tables, lists, and raster images.
 */

import { isStudyColor } from './annotation-colors';
import { USER_CLOZE_ID_RE } from './inline-clozes';

export type SanitizeHtmlMode = 'default' | 'user_flashcard';

export interface SanitizeStudyHtmlOptions {
  /**
   * - `'default'`: Allows standard study layout classes on compiled course HTML.
   * - `'user_flashcard'`: Strictly allowlists safe rendering class tokens (`sk-*`, `katex*`,
   *   Shiki, and benign inline typography) while stripping positioning/overlay/UI-redressing
   *   classes (`fixed`, `absolute`, `sticky`, `inset-*`, `z-*`, `w-screen`, `h-screen`, etc.).
   */
  mode?: SanitizeHtmlMode;
}

const ALLOWED_HTML_TAGS = new Set<string>([
  'p',
  'div',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'ins',
  'code',
  'pre',
  'ul',
  'ol',
  'li',
  'br',
  'hr',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'blockquote',
  'sup',
  'sub',
  'mark',
  'small',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
  'img',
  'button',
  'kbd',
  'dl',
  'dt',
  'dd',
  'figure',
  'figcaption',
  'details',
  'summary',
  'abbr',
  // KaTeX MathML presentation tags (non-executable)
  'math',
  'semantics',
  'mrow',
  'mi',
  'mo',
  'mn',
  'msup',
  'msub',
  'msubsup',
  'mfrac',
  'msqrt',
  'mroot',
  'mtable',
  'mtr',
  'mtd',
  'mtext',
  'mspace',
  'mstyle',
  'mover',
  'munder',
  'munderover',
  'mpadded',
  'mphantom',
  'annotation',
]);

const DROP_WITH_CONTENT_HTML_TAGS = new Set<string>([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'applet',
  'noscript',
  'template',
  'textarea',
  'title',
  'xmp',
  'form',
  'input',
  'select',
  'option',
  'meta',
  'link',
  'base',
  'frame',
  'frameset',
]);

const ALLOWED_GLOBAL_HTML_ATTRS = new Set<string>([
  'class',
  'dir',
  'lang',
  'title',
  'role',
  'tabindex',
  'aria-hidden',
  'aria-label',
  'aria-pressed',
  'aria-expanded',
  'data-cloze-id',
  'data-cloze-color',
  'data-checked',
  'data-user-cloze-id',
  'data-sk-suppressed-cloze-id',
  'data-answer',
  'data-hint',
  'data-hint-label',
  'data-revealed',
  'data-term-id',
  'data-language',
  'data-sk-recall-cues',
  'style',
]);

const ALLOWED_TAG_SPECIFIC_HTML_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'target', 'rel']),
  img: new Set(['src', 'alt', 'width', 'height', 'loading']),
  button: new Set(['type']),
  td: new Set(['colspan', 'rowspan', 'align']),
  th: new Set(['colspan', 'rowspan', 'scope', 'align']),
  ol: new Set(['start']),
  details: new Set(['open']),
  math: new Set(['xmlns', 'display']),
  annotation: new Set(['encoding']),
  mo: new Set(['stretchy', 'fence', 'separator', 'lspace', 'rspace', 'minsize', 'maxsize']),
  mspace: new Set(['width', 'height', 'depth']),
  mpadded: new Set(['width', 'height', 'depth', 'lspace', 'voffset']),
  mtable: new Set(['columnalign', 'rowspacing', 'columnspacing']),
  mtd: new Set(['columnalign', 'columnspan', 'rowspan']),
  mstyle: new Set(['displaystyle', 'scriptlevel']),
};

// Safe CSS properties allowed in inline `style` attributes (primarily for KaTeX layout & Shiki colors)
const ALLOWED_INLINE_CSS_PROPS = new Set<string>([
  'color',
  'background-color',
  'font-size',
  'font-weight',
  'font-style',
  'font-family',
  'text-align',
  'vertical-align',
  'top',
  'bottom',
  'left',
  'right',
  'width',
  'min-width',
  'max-width',
  'height',
  'min-height',
  'max-height',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-color',
  'border-width',
  'border-style',
  'border-bottom-width',
  'border-top-width',
  'display',
  'line-height',
  'letter-spacing',
  'opacity',
  '--shiki-light',
  '--shiki-dark',
  '--shiki-light-bg',
  '--shiki-dark-bg',
]);

const ALLOWED_SVG_TAGS = new Set<string>([
  'svg',
  'g',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'defs',
  'marker',
  'clippath',
  'mask',
  'lineargradient',
  'radialgradient',
  'stop',
  'title',
  'desc',
  'style',
]);

const DROP_WITH_CONTENT_SVG_TAGS = new Set<string>([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'use',
  'animate',
  'animatetransform',
  'animatemotion',
  'set',
  'handler',
  'listener',
  'feimage',
]);

const ALLOWED_SVG_ATTRS = new Set<string>([
  'xmlns',
  'viewbox',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'opacity',
  'transform',
  'class',
  'id',
  'style',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'dx',
  'dy',
  'letter-spacing',
  'preserveaspectratio',
  'marker-end',
  'marker-start',
  'marker-mid',
  'markerwidth',
  'markerheight',
  'refx',
  'refy',
  'orient',
  'markerunits',
  'clip-path',
  'clip-rule',
  'mask',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientunits',
  'gradienttransform',
  'role',
  'aria-label',
  'aria-hidden',
  'data-node-id',
  'data-edge-id',
]);

function decodeEntitiesForInspection(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);?/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&colon;/gi, ':')
    .replace(/&tab;|&newline;/gi, '');
}

function normalizeUrlForCheck(raw: string): string {
  return decodeEntitiesForInspection(raw)
    .replace(/[\u0000-\u0020\u007f-\u009f]+/g, '')
    .trim()
    .toLowerCase();
}

export function isSafeLinkHref(raw: string): boolean {
  const normalized = normalizeUrlForCheck(raw);
  if (!normalized) return false;
  if (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:') ||
    normalized.startsWith('file:')
  ) {
    return false;
  }
  return (
    normalized.startsWith('https://') ||
    normalized.startsWith('http://') ||
    normalized.startsWith('#') ||
    normalized.startsWith('/') ||
    normalized.startsWith('mailto:')
  );
}

export function isSafeImageSrc(raw: string): boolean {
  const normalized = normalizeUrlForCheck(raw);
  if (!normalized) return false;
  if (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:text/') ||
    normalized.startsWith('data:image/svg')
  ) {
    return false;
  }
  if (normalized.startsWith('https://') || normalized.startsWith('http://') || normalized.startsWith('/')) {
    return true;
  }
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(normalized)) {
    return true;
  }
  return false;
}

const SUPPRESSED_CLOZE_ID_RE = /^[a-z0-9_:.-]{1,120}$/i;

// Positioning / viewport / stacking / overlay tokens strictly blocked in `user_flashcard` mode
const UI_REDRESSING_CLASS_TOKEN_RE =
  /(?:^|:)!?-?(?:fixed|absolute|sticky|static|relative|inset(?:-|$)|top-|right-|bottom-|left-|start-|end-|z-|w-screen|h-screen|min-w-screen|min-h-screen|max-w-screen|max-h-screen|w-dvw|h-dvh|min-h-dvh|backdrop-|pointer-events-|overscroll-|translate-|scale-|rotate-)/i;

// Known internal KaTeX layout & symbol classes emitted by `katex.renderToString`
const KATEX_INTERNAL_SAFE_CLASSES = new Set<string>([
  'base',
  'strut',
  'pstrut',
  'mord',
  'mbin',
  'mrel',
  'mopen',
  'mclose',
  'mpunct',
  'minner',
  'mop',
  'msubsup',
  'msupsub',
  'vlist',
  'vlist-t',
  'vlist-t2',
  'vlist-r',
  'vlist-s',
  'sizing',
  'mtight',
  'mfrac',
  'frac-line',
  'mspace',
  'sqrt',
  'sqrt-sign',
  'sqrt-line',
  'accent',
  'accent-body',
  'overline',
  'overline-line',
  'underline',
  'underline-line',
  'delimsizing',
  'delimcenter',
  'delim-size1',
  'delim-size4',
  'nulldelimiter',
  'op-symbol',
  'small-op',
  'large-op',
  'op-limits',
  'mtable',
  'arraycolsep',
  'vertical-separator',
  'eqn-num',
  'tag',
  'amsrm',
  'svg-align',
  'hide-tail',
  'halfarrow-left',
  'halfarrow-right',
  'brace-left',
  'brace-center',
  'brace-right',
  'stretchy',
  'x-arrow',
  'boxpad',
  'fbox',
  'colorbox',
  'Rule',
]);

// Benign typography / spacing classes used by built-in seed & personal flashcard templates
const SAFE_FLASHCARD_TYPOGRAPHY_CLASSES = new Set<string>([
  'shiki',
  'line',
  'text-xs',
  'text-sm',
  'text-base',
  'text-lg',
  'font-medium',
  'font-semibold',
  'font-bold',
  'font-mono',
  'italic',
  'uppercase',
  'tracking-wide',
  'leading-relaxed',
  'text-foreground',
  'text-muted-foreground',
  'text-primary',
  'text-sem-ok',
  'text-inherit',
  'mt-1',
  'mt-2',
  'mt-3',
  'mb-1',
  'mb-2',
  'my-2',
  'my-3',
  'px-0.5',
  'px-1',
  'px-1.5',
  'py-0.5',
  'rounded',
  'rounded-sm',
  'border',
  'border-border',
]);

const SAFE_FLASHCARD_CLASS_PREFIX_RE =
  /^(?:sk-[a-z0-9_-]+|katex(?:-[a-z0-9_-]+)?|language-[a-z0-9_+-]+|reset-size(?:[1-9]|1[01])|size(?:[1-9]|1[01])|col-align-[clr]|math(?:rm|it|bf|sf|tt|cal|bb|frak|scr|normal)|text(?:rm|it|bf|sf|tt|normal)?)$/i;

export function sanitizeHtmlClassValue(
  rawClass: string,
  mode: SanitizeHtmlMode = 'default',
): string {
  if (typeof rawClass !== 'string' || !rawClass.trim()) return '';
  if (mode !== 'user_flashcard') {
    return rawClass;
  }
  const kept: string[] = [];
  for (const token of rawClass.trim().split(/\s+/)) {
    if (!token) continue;
    if (UI_REDRESSING_CLASS_TOKEN_RE.test(token)) continue;
    if (
      SAFE_FLASHCARD_CLASS_PREFIX_RE.test(token) ||
      KATEX_INTERNAL_SAFE_CLASSES.has(token) ||
      SAFE_FLASHCARD_TYPOGRAPHY_CLASSES.has(token)
    ) {
      kept.push(token);
    }
  }
  return kept.join(' ');
}

function validateStrictCustomDataAttribute(attrLower: string, rawVal: string): string | null {
  if (attrLower === 'data-cloze-color') {
    const trimmed = rawVal.trim().toLowerCase();
    return isStudyColor(trimmed) ? trimmed : null;
  }
  if (attrLower === 'data-checked') {
    const trimmed = rawVal.trim().toLowerCase();
    return trimmed === 'true' || trimmed === 'false' ? trimmed : null;
  }
  if (attrLower === 'data-user-cloze-id') {
    const trimmed = rawVal.trim();
    return USER_CLOZE_ID_RE.test(trimmed) ? trimmed : null;
  }
  if (attrLower === 'data-sk-suppressed-cloze-id') {
    const trimmed = rawVal.trim();
    return SUPPRESSED_CLOZE_ID_RE.test(trimmed) ? trimmed : null;
  }
  return rawVal;
}

export function sanitizeInlineStyle(
  rawStyle: string,
  mode: SanitizeHtmlMode = 'default',
): string {
  if (!rawStyle) return '';
  const decoded = decodeEntitiesForInspection(rawStyle);
  if (/(?:expression|url\s*\(|javascript:|vbscript:|@import|behavior\s*:|-moz-binding)/i.test(decoded)) {
    return '';
  }
  const kept: string[] = [];
  for (const decl of decoded.split(';')) {
    const colon = decl.indexOf(':');
    if (colon <= 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    if (!prop || !val) continue;
    if (!ALLOWED_INLINE_CSS_PROPS.has(prop)) continue;
    if (/[<>\\]|url\s*\(|expression\s*\(|javascript:/i.test(val)) continue;
    if (mode === 'user_flashcard' && /\b\d+(?:\.\d+)?(?:vw|vh|dvw|dvh|svw|svh|lvw|lvh)\b/i.test(val)) {
      continue;
    }
    kept.push(`${prop}: ${val}`);
  }
  return kept.join('; ');
}

function sanitizeSvgStyleBlock(cssText: string): string {
  if (!cssText) return '';
  return cssText
    .replace(/<!\[CDATA\[|\]\]>/gi, '')
    .replace(/<\/?style\b[^>]*>[\s\S]*$/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    .replace(/@import\b[^;]*;?/gi, '')
    .replace(/url\s*\(\s*["']?\s*(?:https?:|javascript:|vbscript:|data:)[^)]*\)/gi, 'none')
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/(?:javascript|vbscript)\s*:/gi, '');
}

function escapeAttrValue(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ─────────────────────────────────────────────────────────────────────────────
// Browser DOMParser Implementation (Primary)
// ─────────────────────────────────────────────────────────────────────────────

function sanitizeHtmlWithDomParser(
  rawHtml: string,
  mode: SanitizeHtmlMode = 'default',
): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<body>${rawHtml}</body>`, 'text/html');

  const cleanNode = (node: Node): void => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === 8 /* COMMENT_NODE */) {
        child.parentNode?.removeChild(child);
        continue;
      }
      if (child.nodeType !== 1 /* ELEMENT_NODE */) {
        continue;
      }
      const el = child as Element;
      const tag = el.tagName.toLowerCase();

      if (DROP_WITH_CONTENT_HTML_TAGS.has(tag)) {
        el.parentNode?.removeChild(el);
        continue;
      }

      if (tag === 'svg') {
        // Strictly forbid <style> tags inside embedded study-HTML SVGs to block host CSS injection
        const cleanedSvg = sanitizeRenderedSvg(el.outerHTML, { allowStyleTag: false });
        if (!cleanedSvg) {
          el.parentNode?.removeChild(el);
        } else {
          const wrapper = doc.createElement('span');
          wrapper.innerHTML = cleanedSvg;
          const svgChild = wrapper.firstElementChild;
          if (svgChild) {
            if (mode === 'user_flashcard' && svgChild.hasAttribute('class')) {
              const safeSvgClass = sanitizeHtmlClassValue(
                svgChild.getAttribute('class') ?? '',
                mode,
              );
              if (safeSvgClass) svgChild.setAttribute('class', safeSvgClass);
              else svgChild.removeAttribute('class');
            }
            if (mode === 'user_flashcard') {
              svgChild.removeAttribute('id');
            }
            el.parentNode?.replaceChild(svgChild, el);
          } else {
            el.parentNode?.removeChild(el);
          }
        }
        continue;
      }

      if (!ALLOWED_HTML_TAGS.has(tag)) {
        // Unwrap unknown non-dangerous formatting elements while sanitizing children
        cleanNode(el);
        while (el.firstChild) {
          el.parentNode?.insertBefore(el.firstChild, el);
        }
        el.parentNode?.removeChild(el);
        continue;
      }

      const tagSpecific = ALLOWED_TAG_SPECIFIC_HTML_ATTRS[tag];
      for (const attr of Array.from(el.attributes)) {
        const attrName = attr.name.toLowerCase();
        if (attrName.startsWith('on')) {
          el.removeAttribute(attr.name);
          continue;
        }
        const allowed =
          ALLOWED_GLOBAL_HTML_ATTRS.has(attrName) || Boolean(tagSpecific?.has(attrName));
        if (!allowed) {
          el.removeAttribute(attr.name);
          continue;
        }
        if (attrName === 'class') {
          const safeClass = sanitizeHtmlClassValue(attr.value, mode);
          if (safeClass) el.setAttribute('class', safeClass);
          else el.removeAttribute(attr.name);
        } else if (
          attrName === 'data-cloze-color' ||
          attrName === 'data-checked' ||
          attrName === 'data-user-cloze-id' ||
          attrName === 'data-sk-suppressed-cloze-id'
        ) {
          const checkedVal = validateStrictCustomDataAttribute(attrName, attr.value);
          if (checkedVal !== null) el.setAttribute(attrName, checkedVal);
          else el.removeAttribute(attr.name);
        } else if (attrName === 'href') {
          if (!isSafeLinkHref(attr.value)) {
            el.removeAttribute(attr.name);
          }
        } else if (attrName === 'src') {
          if (!isSafeImageSrc(attr.value)) {
            el.removeAttribute(attr.name);
          }
        } else if (attrName === 'style') {
          const safeCss = sanitizeInlineStyle(attr.value, mode);
          if (safeCss) el.setAttribute('style', safeCss);
          else el.removeAttribute(attr.name);
        } else if (attrName === 'type' && tag === 'button') {
          el.setAttribute('type', 'button');
        }
      }

      if (tag === 'a' && el.hasAttribute('href')) {
        el.setAttribute('rel', 'noopener noreferrer');
      }

      cleanNode(el);
    }
  };

  cleanNode(doc.body);
  return doc.body.innerHTML;
}

export interface SanitizeSvgOptions {
  /** Allow sanitized `<style>` blocks (true for local Mermaid SVGs, false for untrusted HTML-embedded SVGs). */
  allowStyleTag?: boolean;
}

function sanitizeSvgElementAttrs(el: Element): void {
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (
      name.startsWith('on') ||
      name === 'href' ||
      name === 'xlink:href' ||
      !ALLOWED_SVG_ATTRS.has(name)
    ) {
      el.removeAttribute(attr.name);
      continue;
    }
    const decodedVal = decodeEntitiesForInspection(attr.value);
    if (
      /(?:javascript:|vbscript:|data:text\/html|data:image\/svg|expression\s*\()/i.test(decodedVal) ||
      /url\s*\(\s*["']?\s*(?:https?:|javascript:|vbscript:|data:)/i.test(decodedVal)
    ) {
      el.removeAttribute(attr.name);
      continue;
    }
    if (name === 'style') {
      const cleaned = sanitizeSvgStyleBlock(decodedVal);
      if (cleaned.trim()) el.setAttribute('style', cleaned);
      else el.removeAttribute(attr.name);
    }
  }
}

function sanitizeSvgWithDomParser(rawSvg: string, options?: SanitizeSvgOptions): string {
  const allowStyleTag = options?.allowStyleTag ?? true;
  const parser = new DOMParser();
  let doc: Document = parser.parseFromString(rawSvg, 'image/svg+xml');
  const parseError = doc.querySelector('parsererror');
  let root: Element | null =
    !parseError && doc.documentElement && doc.documentElement.tagName.toLowerCase() === 'svg'
      ? doc.documentElement
      : null;

  // Never downgrade malformed XML to regex parsing inside a browser: parse safely via HTML5 DOMParser
  if (!root) {
    doc = parser.parseFromString(`<body>${rawSvg}</body>`, 'text/html');
    root = doc.body.querySelector('svg');
    if (!root) return '';
  }

  const cleanSvgNode = (node: Node): void => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === 8 /* COMMENT_NODE */ || child.nodeType === 4 /* CDATA_SECTION_NODE */) {
        child.parentNode?.removeChild(child);
        continue;
      }
      if (child.nodeType !== 1 /* ELEMENT_NODE */) continue;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();

      if (
        DROP_WITH_CONTENT_SVG_TAGS.has(tag) ||
        !ALLOWED_SVG_TAGS.has(tag) ||
        (tag === 'style' && !allowStyleTag)
      ) {
        el.parentNode?.removeChild(el);
        continue;
      }

      if (tag === 'style') {
        const cleanedCss = sanitizeSvgStyleBlock(el.textContent ?? '');
        // Replace all child nodes (including CDATASection) with a single plain text node to prevent mXSS
        while (el.firstChild) el.removeChild(el.firstChild);
        if (!cleanedCss.trim()) {
          el.parentNode?.removeChild(el);
          continue;
        }
        el.appendChild(doc.createTextNode(cleanedCss));
      }

      sanitizeSvgElementAttrs(el);
      cleanSvgNode(el);
    }
  };

  sanitizeSvgElementAttrs(root);
  cleanSvgNode(root);
  return new XMLSerializer().serializeToString(root);
}

// ─────────────────────────────────────────────────────────────────────────────
// Pure JS Fallback (for Node.js unit tests / non-DOM environments)
// ─────────────────────────────────────────────────────────────────────────────

function stripDropBlocks(input: string, dropTags: Set<string>): string {
  let out = input.replace(/<!--[\s\S]*?-->/g, '');
  // Loop until fixed point to prevent nested reconstruction tricks like `<scr<script>ipt>`
  let prev = '';
  let guard = 0;
  while (out !== prev && guard < 8) {
    prev = out;
    guard++;
    for (const tag of dropTags) {
      const pairedRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
      const unclosedRe = new RegExp(`<${tag}\\b[^>]*\\/?>(?:[\\s\\S]*?)(?=<\\/${tag}\\s*>|$)`, 'gi');
      out = out.replace(pairedRe, '');
      // Remove self-closing or stray opening dangerous tags
      out = out.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi'), '');
      out = out.replace(new RegExp(`<\\/${tag}\\s*>`, 'gi'), '');
      void unclosedRe;
    }
  }
  return out;
}

function parseTagAttributes(attrString: string): Array<{ name: string; value: string }> {
  const attrs: Array<{ name: string; value: string }> = [];
  const re = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrString)) !== null) {
    const name = m[1];
    const value = m[2] ?? m[3] ?? m[4] ?? '';
    attrs.push({ name, value });
  }
  return attrs;
}

function sanitizeHtmlFallback(
  rawHtml: string,
  mode: SanitizeHtmlMode = 'default',
): string {
  // Handle nested <svg> blocks explicitly via sanitizeSvgFallback (strictly disallow <style> inside study HTML)
  let out = rawHtml.replace(/<svg\b[\s\S]*?<\/svg\s*>/gi, (svgBlock) => {
    const cleaned = sanitizeSvgFallback(svgBlock, { allowStyleTag: false });
    if (mode !== 'user_flashcard' || !cleaned) return cleaned;
    // Strip id & unsafe classes on SVG inside user_flashcard mode to prevent DOM Clobbering / UI Redressing
    return cleaned
      .replace(/\s+id="[^"]*"/gi, '')
      .replace(/\s+class="([^"]*)"/gi, (_m, cls: string) => {
        const safe = sanitizeHtmlClassValue(cls, mode);
        return safe ? ` class="${escapeAttrValue(safe)}"` : '';
      });
  });
  out = stripDropBlocks(out, DROP_WITH_CONTENT_HTML_TAGS);

  return out.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g, (_match, slash: string, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_HTML_TAGS.has(tag)) {
      return '';
    }
    if (slash === '/') {
      return `</${tag}>`;
    }
    const selfClosing = /\/\s*$/.test(rawAttrs);
    const cleanedAttrSource = rawAttrs.replace(/\/\s*$/, '');
    const parsedAttrs = parseTagAttributes(cleanedAttrSource);
    const tagSpecific = ALLOWED_TAG_SPECIFIC_HTML_ATTRS[tag];
    const outAttrs: string[] = [];
    let hasSafeHref = false;

    for (const { name, value } of parsedAttrs) {
      const lower = name.toLowerCase();
      if (lower.startsWith('on')) continue;
      const allowed = ALLOWED_GLOBAL_HTML_ATTRS.has(lower) || Boolean(tagSpecific?.has(lower));
      if (!allowed) continue;

      if (lower === 'class') {
        const safeClass = sanitizeHtmlClassValue(value, mode);
        if (safeClass) outAttrs.push(`class="${escapeAttrValue(safeClass)}"`);
      } else if (
        lower === 'data-cloze-color' ||
        lower === 'data-checked' ||
        lower === 'data-user-cloze-id' ||
        lower === 'data-sk-suppressed-cloze-id'
      ) {
        const checkedVal = validateStrictCustomDataAttribute(lower, value);
        if (checkedVal !== null) {
          outAttrs.push(`${lower}="${escapeAttrValue(checkedVal)}"`);
        }
      } else if (lower === 'href') {
        if (!isSafeLinkHref(value)) continue;
        hasSafeHref = true;
        outAttrs.push(`href="${escapeAttrValue(value)}"`);
      } else if (lower === 'src') {
        if (!isSafeImageSrc(value)) continue;
        outAttrs.push(`src="${escapeAttrValue(value)}"`);
      } else if (lower === 'style') {
        const safeCss = sanitizeInlineStyle(value, mode);
        if (safeCss) outAttrs.push(`style="${escapeAttrValue(safeCss)}"`);
      } else if (lower === 'type' && tag === 'button') {
        outAttrs.push('type="button"');
      } else if (lower === 'rel' && tag === 'a') {
        // normalized below
      } else {
        outAttrs.push(`${lower}="${escapeAttrValue(value)}"`);
      }
    }

    if (tag === 'a' && hasSafeHref) {
      outAttrs.push('rel="noopener noreferrer"');
    }

    const attrJoin = outAttrs.length > 0 ? ` ${outAttrs.join(' ')}` : '';
    return `<${tag}${attrJoin}${selfClosing ? ' /' : ''}>`;
  });
}

function sanitizeSvgFallback(rawSvg: string, options?: SanitizeSvgOptions): string {
  if (!rawSvg) return '';
  const allowStyleTag = options?.allowStyleTag ?? true;
  const dropSet = allowStyleTag
    ? DROP_WITH_CONTENT_SVG_TAGS
    : new Set([...DROP_WITH_CONTENT_SVG_TAGS, 'style']);
  let out = stripDropBlocks(rawSvg, dropSet);
  if (allowStyleTag) {
    // Sanitize inline <style> blocks inside SVG
    out = out.replace(/<style\b([^>]*)>([\s\S]*?)<\/style\s*>/gi, (_m, _a, css: string) => {
      const cleaned = sanitizeSvgStyleBlock(css);
      return cleaned.trim() ? `<style>${cleaned}</style>` : '';
    });
  }

  out = out.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([^>]*)>/g, (_match, slash: string, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_SVG_TAGS.has(tag) || (tag === 'style' && !allowStyleTag)) return '';
    if (slash === '/') return `</${tag}>`;

    const selfClosing = /\/\s*$/.test(rawAttrs);
    const cleanedAttrSource = rawAttrs.replace(/\/\s*$/, '');
    const parsedAttrs = parseTagAttributes(cleanedAttrSource);
    const outAttrs: string[] = [];

    for (const { name, value } of parsedAttrs) {
      const lower = name.toLowerCase();
      if (lower.startsWith('on') || lower === 'href' || lower === 'xlink:href') continue;
      if (!ALLOWED_SVG_ATTRS.has(lower)) continue;
      const decoded = decodeEntitiesForInspection(value);
      if (
        /(?:javascript:|vbscript:|data:text\/html|data:image\/svg|expression\s*\()/i.test(decoded) ||
        /url\s*\(\s*["']?\s*(?:https?:|javascript:|vbscript:|data:)/i.test(decoded)
      ) {
        continue;
      }
      if (lower === 'style') {
        const cleaned = sanitizeSvgStyleBlock(decoded);
        if (cleaned.trim()) outAttrs.push(`style="${escapeAttrValue(cleaned)}"`);
      } else {
        outAttrs.push(`${name}="${escapeAttrValue(value)}"`);
      }
    }

    const attrJoin = outAttrs.length > 0 ? ` ${outAttrs.join(' ')}` : '';
    return `<${rawTag}${attrJoin}${selfClosing ? ' /' : ''}>`;
  });

  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

export function sanitizeStudyHtml(
  rawHtml: string,
  options?: SanitizeStudyHtmlOptions,
): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';
  const mode: SanitizeHtmlMode = options?.mode ?? 'default';
  if (typeof DOMParser !== 'undefined') {
    try {
      return sanitizeHtmlWithDomParser(rawHtml, mode);
    } catch {
      return sanitizeHtmlFallback(rawHtml, mode);
    }
  }
  return sanitizeHtmlFallback(rawHtml, mode);
}

export function sanitizeRenderedSvg(rawSvg: string, options?: SanitizeSvgOptions): string {
  if (!rawSvg || typeof rawSvg !== 'string') return '';
  if (typeof DOMParser !== 'undefined' && typeof XMLSerializer !== 'undefined') {
    try {
      return sanitizeSvgWithDomParser(rawSvg, options);
    } catch {
      return sanitizeSvgFallback(rawSvg, options);
    }
  }
  return sanitizeSvgFallback(rawSvg, options);
}
