import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import test from 'node:test';

import {
  COLOR_LEGEND_CHANNELS,
  MAX_COLOR_LEGEND_CHARS,
  STUDY_COLORS,
  STUDY_COLOR_LEGENDS_SETTING_KEY,
  STUDY_COLOR_LEGENDS_SETTING_KIND,
  STUDY_COLOR_LEGENDS_STORAGE_KEY,
  applyStudyColorLegendNote,
  clearColorLegendsLocalStorage,
  countColorLegendChars,
  createEmptyStudyColorLegends,
  formatStudyColorTooltip,
  hydrateColorLegendsMirror,
  loadColorLegendsMirror,
  normalizeStudyColor,
  sanitizeColorLegendNote,
  saveColorLegendsMirror,
  setColorLegendsMemoryOnly,
  syncColorLegendsFromStorageEvent,
  type StudyColor,
} from '@/lib/annotation-colors';
import { FLAG_COLORS, normalizeFlagColor } from '@/lib/flags';
import {
  HIGHLIGHT_COLOR_STYLES,
  TEXT_HIGHLIGHT_COLORS,
  normalizeTextHighlightRecord,
  type TextHighlightRecord,
} from '@/lib/text-highlights';
import {
  CUSTOM_INLINE_CLOZES_SETTING_KEY,
  CUSTOM_INLINE_CLOZES_SETTING_KIND,
  CUSTOM_INLINE_CLOZES_STORAGE_KEY,
  SUPPRESSED_SYSTEM_CLOZES_SETTING_KEY,
  SUPPRESSED_SYSTEM_CLOZES_SETTING_KIND,
  SUPPRESSED_SYSTEM_CLOZES_STORAGE_KEY,
  clearInlineClozesLocalStorage,
  extractCustomInlineClozesFromUserSettings,
  hydrateInlineClozesMirror,
  loadAllCustomInlineClozes,
  reconcileCardLinkedInlineClozes,
  removeInlineClozesLinkedToCard,
  selectNonOverlappingInlineClozeSpans,
  setInlineClozesMemoryOnly,
  type ClozeStudioSeed,
  type CustomInlineClozeRecord,
} from '@/lib/inline-clozes';
import { sanitizeStudyHtml } from '@/lib/html-sanitize';
import { clearKatexRenderCache, renderSafeKatex } from '@/lib/markdown-core';
import {
  applyHighlightColorSelectionToClozeMarkdown,
  autoFixFlashcardMarkdownSyntax,
  buildInitialClozeMarkdownFromSeed,
  checkFlashcardMarkdownSyntax,
  compileFlashcardMarkdown,
  compileFlashcardPairHtml,
} from '@/lib/flashcard-markdown';
import {
  computeMergedDecorationSpans,
  decorateHtmlOffscreen,
  extractBilingualSelectionAnchors,
} from '@/lib/text-decorations';
import {
  DESKTOP_MENU_WIDTH,
  PRIMARY_AI_QUICK_ACTION_LIMIT,
  TABLET_DOCK_MAX_WIDTH,
  clampKeyboardLiftPx,
  computeSelectionMenuPosition,
  computeSmartSelectionPosition,
  resolveSelectionMenuMode,
  sanitizeClientRectList,
} from '@/components/ai/SelectionAskBar';
import {
  STUDY_DECORATION_SETTING_KINDS,
  clearBrowserStudyTables,
  mergeProgressSnapshots,
  normalizeConceptAnnotationRecord,
  sanitizeStoredFsrsCard,
  type ProgressSnapshot,
  type StoredFsrsCard,
} from '@/engine/db';

const REPO_ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

function createMemoryStorage(): Storage & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

async function withMockWebStorage(
  fn: (storage: Storage & { store: Map<string, string> }) => void | Promise<void>,
): Promise<void> {
  const storage = createMemoryStorage();
  const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevWinDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: storage,
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
    },
    configurable: true,
    writable: true,
  });
  try {
    await fn(storage);
  } finally {
    setColorLegendsMemoryOnly(false);
    setInlineClozesMemoryOnly(false);
    if (prevDesc) {
      Object.defineProperty(globalThis, 'localStorage', prevDesc);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
    if (prevWinDesc) {
      Object.defineProperty(globalThis, 'window', prevWinDesc);
    } else {
      delete (globalThis as Record<string, unknown>).window;
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Zero-Dependency W3C MiniDOM for Real End-to-End `decorateHtmlOffscreen` &
// `extractBilingualSelectionAnchors` Execution in Pure Node.js
// ─────────────────────────────────────────────────────────────────────────────

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link']);

class MiniNode {
  nodeType: number;
  nodeValue: string | null = null;
  parentNode: MiniNode | null = null;
  childNodes: MiniNode[] = [];

  constructor(nodeType: number) {
    this.nodeType = nodeType;
  }

  get parentElement(): MiniElement | null {
    return this.parentNode && this.parentNode.nodeType === 1
      ? (this.parentNode as MiniElement)
      : null;
  }

  get firstChild(): MiniNode | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): MiniNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get nextSibling(): MiniNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentNode.childNodes.length
      ? this.parentNode.childNodes[idx + 1]
      : null;
  }

  get textContent(): string {
    if (this.nodeType === 3) return this.nodeValue ?? '';
    return this.childNodes.map((c) => c.textContent).join('');
  }

  set textContent(val: string) {
    if (this.nodeType === 3) {
      this.nodeValue = String(val);
      return;
    }
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (val) {
      this.appendChild(new MiniText(String(val)));
    }
  }

  appendChild<T extends MiniNode>(node: T): T {
    if (node.nodeType === 11) {
      const children = [...node.childNodes];
      node.childNodes = [];
      for (const ch of children) {
        ch.parentNode = null;
        this.appendChild(ch);
      }
      return node;
    }
    if (node.parentNode) {
      node.parentNode.removeChild(node);
    }
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }

  removeChild<T extends MiniNode>(node: T): T {
    const idx = this.childNodes.indexOf(node);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      node.parentNode = null;
    }
    return node;
  }

  insertBefore<T extends MiniNode>(newNode: T, refNode: MiniNode | null): T {
    if (!refNode) return this.appendChild(newNode);
    const idx = this.childNodes.indexOf(refNode);
    if (idx < 0) return this.appendChild(newNode);
    if (newNode.nodeType === 11) {
      const children = [...newNode.childNodes];
      newNode.childNodes = [];
      for (let i = 0; i < children.length; i++) {
        children[i].parentNode = this;
        this.childNodes.splice(idx + i, 0, children[i]);
      }
      return newNode;
    }
    if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
    newNode.parentNode = this;
    this.childNodes.splice(idx, 0, newNode);
    return newNode;
  }

  replaceChild<T extends MiniNode>(newNode: MiniNode, oldNode: T): T {
    this.insertBefore(newNode, oldNode);
    this.removeChild(oldNode);
    return oldNode;
  }

  contains(other: MiniNode | null): boolean {
    let cur: MiniNode | null = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  querySelectorAll(selector: string): MiniElement[] {
    const results: MiniElement[] = [];
    const walk = (n: MiniNode) => {
      for (const ch of n.childNodes) {
        if (ch.nodeType === 1) {
          const el = ch as MiniElement;
          if (matchesCompoundSelectorList(el, selector)) {
            results.push(el);
          }
        }
        walk(ch);
      }
    };
    walk(this);
    return results;
  }

  querySelector(selector: string): MiniElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class MiniText extends MiniNode {
  constructor(data: string) {
    super(3);
    this.nodeValue = data;
  }
}

class MiniFragment extends MiniNode {
  constructor() {
    super(11);
  }

  get innerHTML(): string {
    return this.childNodes.map(serializeMiniNode).join('');
  }

  set innerHTML(html: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    parseHtmlIntoNode(html, this);
  }
}

class MiniElement extends MiniNode {
  tagName: string;
  private attrs = new Map<string, string>();
  classList: {
    add: (...tokens: string[]) => void;
    remove: (...tokens: string[]) => void;
    contains: (token: string) => boolean;
  };

  constructor(tagName: string) {
    super(1);
    this.tagName = tagName.toUpperCase();
    this.classList = {
      add: (...tokens: string[]) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        for (const t of tokens) if (t) set.add(t);
        this.className = Array.from(set).join(' ');
      },
      remove: (...tokens: string[]) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        for (const t of tokens) set.delete(t);
        this.className = Array.from(set).join(' ');
      },
      contains: (token: string) =>
        this.className.split(/\s+/).filter(Boolean).includes(token),
    };
  }

  get className(): string {
    return this.attrs.get('class') ?? '';
  }

  set className(val: string) {
    if (val) this.attrs.set('class', val);
    else this.attrs.delete('class');
  }

  get title(): string {
    return this.attrs.get('title') ?? '';
  }

  set title(val: string) {
    if (val) this.attrs.set('title', val);
    else this.attrs.delete('title');
  }

  getAttribute(name: string): string | null {
    const key = name.toLowerCase();
    return this.attrs.has(key) ? (this.attrs.get(key) ?? null) : null;
  }

  setAttribute(name: string, val: string): void {
    this.attrs.set(name.toLowerCase(), String(val));
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name.toLowerCase());
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name.toLowerCase());
  }

  entriesAttributes(): Array<[string, string]> {
    return Array.from(this.attrs.entries());
  }

  matches(selector: string): boolean {
    return matchesCompoundSelectorList(this, selector);
  }

  closest(selector: string): MiniElement | null {
    let cur: MiniElement | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  get innerHTML(): string {
    return this.childNodes.map(serializeMiniNode).join('');
  }

  set innerHTML(html: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    parseHtmlIntoNode(html, this);
  }
}

class MiniTemplateElement extends MiniElement {
  content: MiniFragment;
  constructor() {
    super('template');
    this.content = new MiniFragment();
  }

  override get innerHTML(): string {
    return this.content.innerHTML;
  }

  override set innerHTML(html: string) {
    this.content.innerHTML = html;
  }
}

function matchesSingleSimpleSelector(el: MiniElement, rawSel: string): boolean {
  const sel = rawSel.trim();
  if (!sel) return false;
  let rest = sel;

  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }

  const attrRe = /\[([a-zA-Z0-9_:-]+)(?:="([^"]*)")?\]/g;
  rest = rest.replace(attrRe, (_, attrName: string, attrVal?: string) => {
    if (!el.hasAttribute(attrName)) return '__FAIL__';
    if (attrVal !== undefined && el.getAttribute(attrName) !== attrVal) return '__FAIL__';
    return '';
  });
  if (rest.includes('__FAIL__')) return false;

  const classRe = /\.([a-zA-Z0-9_/-]+)/g;
  let cm: RegExpExecArray | null;
  while ((cm = classRe.exec(rest)) !== null) {
    if (!el.classList.contains(cm[1])) return false;
  }
  return true;
}

function matchesCompoundSelectorList(el: MiniElement, selectorList: string): boolean {
  const parts = selectorList.split(',');
  for (const rawPart of parts) {
    const chain = rawPart.trim().split(/\s+/).filter(Boolean);
    if (chain.length === 0) continue;
    if (!matchesSingleSimpleSelector(el, chain[chain.length - 1])) continue;
    let curParent = el.parentElement;
    let ok = true;
    for (let i = chain.length - 2; i >= 0; i--) {
      while (curParent && !matchesSingleSimpleSelector(curParent, chain[i])) {
        curParent = curParent.parentElement;
      }
      if (!curParent) {
        ok = false;
        break;
      }
      curParent = curParent.parentElement;
    }
    if (ok) return true;
  }
  return false;
}

function decodeBasicHtmlEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function escapeBasicHtmlText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeBasicHtmlAttr(s: string): string {
  return escapeBasicHtmlText(s).replace(/"/g, '&quot;');
}

function serializeMiniNode(node: MiniNode): string {
  if (node.nodeType === 3) return escapeBasicHtmlText(node.nodeValue ?? '');
  if (node.nodeType === 11) return node.childNodes.map(serializeMiniNode).join('');
  const el = node as MiniElement;
  const tag = el.tagName.toLowerCase();
  const attrStr = el
    .entriesAttributes()
    .map(([k, v]) => ` ${k}="${escapeBasicHtmlAttr(v)}"`)
    .join('');
  if (VOID_TAGS.has(tag)) return `<${tag}${attrStr}>`;
  return `<${tag}${attrStr}>${el.childNodes.map(serializeMiniNode).join('')}</${tag}>`;
}

function parseHtmlIntoNode(html: string, root: MiniNode): void {
  const stack: MiniNode[] = [root];
  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(html)) !== null) {
    const [, closeTag, openTag, rawAttrs, textChunk] = m;
    if (textChunk !== undefined) {
      stack[stack.length - 1].appendChild(new MiniText(decodeBasicHtmlEntities(textChunk)));
    } else if (closeTag !== undefined) {
      const lower = closeTag.toLowerCase();
      for (let i = stack.length - 1; i > 0; i--) {
        if ((stack[i] as MiniElement).tagName.toLowerCase() === lower) {
          stack.length = i;
          break;
        }
      }
    } else if (openTag !== undefined) {
      const lower = openTag.toLowerCase();
      const el = lower === 'template' ? new MiniTemplateElement() : new MiniElement(lower);
      const selfClosing = /\/\s*$/.test(rawAttrs) || VOID_TAGS.has(lower);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(rawAttrs)) !== null) {
        if (am[1] === '/') continue;
        const val = am[2] ?? am[3] ?? am[4] ?? '';
        el.setAttribute(am[1], decodeBasicHtmlEntities(val));
      }
      stack[stack.length - 1].appendChild(el);
      if (!selfClosing) {
        stack.push(el);
      }
    }
  }
}

function withMiniDom<T>(fn: (doc: { parseFragment: (html: string) => MiniFragment }) => T): T {
  const prevDocument = (globalThis as Record<string, unknown>).document;
  const prevNodeFilter = (globalThis as Record<string, unknown>).NodeFilter;
  const prevElement = (globalThis as Record<string, unknown>).Element;

  const nodeFilter = {
    SHOW_TEXT: 4,
    FILTER_ACCEPT: 1,
    FILTER_REJECT: 2,
    FILTER_SKIP: 3,
  };

  const mockDocument = {
    createElement(tag: string) {
      return tag.toLowerCase() === 'template'
        ? new MiniTemplateElement()
        : new MiniElement(tag);
    },
    createTextNode(data: string) {
      return new MiniText(data);
    },
    createDocumentFragment() {
      return new MiniFragment();
    },
    createRange() {
      // Throw so `decorateBlockElement` exercises its clean deterministic DOM insertion path
      throw new Error('MiniDom delegates wrapping to parentNode.insertBefore');
    },
    createTreeWalker(
      root: MiniNode,
      _whatToShow: number,
      filter?: { acceptNode?: (node: MiniNode) => number } | ((node: MiniNode) => number),
    ) {
      const accept =
        typeof filter === 'function'
          ? filter
          : typeof filter?.acceptNode === 'function'
            ? (n: MiniNode) => filter.acceptNode!(n)
            : () => nodeFilter.FILTER_ACCEPT;

      const acceptedTextNodes: MiniText[] = [];
      const visit = (n: MiniNode) => {
        for (const ch of n.childNodes) {
          if (ch.nodeType === 3) {
            const verdict = accept(ch);
            if (verdict === nodeFilter.FILTER_ACCEPT) {
              acceptedTextNodes.push(ch as MiniText);
            }
          } else {
            visit(ch);
          }
        }
      };
      visit(root);

      let idx = -1;
      return {
        nextNode(): MiniText | null {
          idx += 1;
          return idx < acceptedTextNodes.length ? acceptedTextNodes[idx] : null;
        },
      };
    },
  };

  (globalThis as Record<string, unknown>).document = mockDocument;
  (globalThis as Record<string, unknown>).NodeFilter = nodeFilter;
  (globalThis as Record<string, unknown>).Element = MiniElement;

  try {
    return fn({
      parseFragment(html: string) {
        const frag = new MiniFragment();
        frag.innerHTML = html;
        return frag;
      },
    });
  } finally {
    if (prevDocument !== undefined) (globalThis as Record<string, unknown>).document = prevDocument;
    else delete (globalThis as Record<string, unknown>).document;
    if (prevNodeFilter !== undefined)
      (globalThis as Record<string, unknown>).NodeFilter = prevNodeFilter;
    else delete (globalThis as Record<string, unknown>).NodeFilter;
    if (prevElement !== undefined) (globalThis as Record<string, unknown>).Element = prevElement;
    else delete (globalThis as Record<string, unknown>).Element;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// G1: Unified 5-Color System, Legacy Migration, Intl.Segmenter <=10 Graphemes,
//     3-Way Partitioned Snapshot Merge & Privacy Memory-Only Isolation
// ─────────────────────────────────────────────────────────────────────────────

test('V27-G1: Unified 5 colors, legacy migration, Intl.Segmenter <=10 graphemes, zero trailing dot, 3-way merge & memoryOnly', async () => {
  // 1. Canonical 5-color order across all channels
  const expectedColors: StudyColor[] = ['red', 'yellow', 'green', 'blue', 'purple'];
  assert.deepEqual([...STUDY_COLORS], expectedColors);
  assert.deepEqual([...FLAG_COLORS], expectedColors);
  assert.deepEqual([...TEXT_HIGHLIGHT_COLORS], expectedColors);
  assert.deepEqual([...COLOR_LEGEND_CHANNELS], ['flag', 'highlight', 'underline']);
  for (const c of expectedColors) {
    assert.ok(
      HIGHLIGHT_COLOR_STYLES[c].markClass.includes(`sk-hl-${c}`),
      `HIGHLIGHT_COLOR_STYLES[${c}].markClass must include sk-hl-${c}`,
    );
  }

  // 2. Lossless legacy color normalization ('violet'->'purple', 'rose'->'red', 'amber'->'yellow')
  assert.equal(normalizeStudyColor('violet'), 'purple');
  assert.equal(normalizeStudyColor('rose'), 'red');
  assert.equal(normalizeStudyColor('amber'), 'yellow');
  assert.equal(normalizeStudyColor('  PURPLE '), 'purple');
  assert.equal(normalizeStudyColor('cyan'), null);
  assert.equal(normalizeFlagColor(undefined, true), 'yellow');

  const migratedAnnRose = normalizeConceptAnnotationRecord({
    id: 'ann-legacy-1',
    quote: 'Write-Ahead Logging',
    underlineColor: 'rose',
    answerExcerpt: 'Flush log before dirty page.',
    createdAt: '2026-06-01T00:00:00Z',
  });
  const migratedAnnViolet = normalizeConceptAnnotationRecord({
    id: 'ann-legacy-2',
    quote: 'Strict 2PL',
    underlineColor: 'violet',
    answerExcerpt: 'Hold exclusive locks until commit.',
    createdAt: '2026-06-01T00:00:00Z',
  });
  assert.equal(migratedAnnRose?.underlineColor, 'red');
  assert.equal(migratedAnnViolet?.underlineColor, 'purple');

  const migratedHl = normalizeTextHighlightRecord({
    id: 'hl-legacy-1',
    courseId: 'db',
    conceptId: 'c1',
    text: 'Cascading abort',
    color: 'rose',
    createdAt: '2026-06-01T00:00:00Z',
  });
  assert.equal(migratedHl?.color, 'red');

  // 3. Intl.Segmenter grapheme counting & <=10 truncation for ZWJ Emoji + CJK + control char stripping
  const emojiAndCjk = '👨‍👩‍👧‍👦🔥必考公式\u0007  定理推导超长尾巴';
  const sanitizedNote = sanitizeColorLegendNote(emojiAndCjk);
  assert.equal(
    countColorLegendChars(sanitizedNote),
    MAX_COLOR_LEGEND_CHARS,
    'Sanitized note must truncate cleanly to <= 10 grapheme clusters without splitting ZWJ emoji',
  );
  assert.ok(sanitizedNote.startsWith('👨‍👩‍👧‍👦🔥必考公式'), 'ZWJ family emoji must stay intact as 1 grapheme');
  assert.equal(/[\u0000-\u001F\u007F]/.test(sanitizedNote), false);

  // 4. Empty/whitespace note MUST delete key so tooltip NEVER renders a trailing `"红旗 · "`
  let legends = createEmptyStudyColorLegends('2026-06-01T10:00:00Z');
  legends = applyStudyColorLegendNote(legends, 'flag', 'red', '必考公式', '2026-06-01T10:01:00Z');
  assert.equal(formatStudyColorTooltip('flag', 'red', legends, 'zh-CN'), '红旗 · 必考公式');
  assert.equal(
    formatStudyColorTooltip('flag', 'red', legends, 'zh-CN', '快捷键 6'),
    '红旗 · 必考公式 · 快捷键 6',
  );

  legends = applyStudyColorLegendNote(legends, 'flag', 'red', '   \t\n  ', '2026-06-01T10:02:00Z');
  assert.equal('red' in legends.flag, false, 'Empty legend must delete the color key from record');
  assert.equal(
    formatStudyColorTooltip('flag', 'red', legends, 'zh-CN'),
    '红旗',
    'Cleared legend must have zero trailing " · "',
  );
  assert.equal(formatStudyColorTooltip('highlight', 'purple', legends, 'en'), 'Purple Highlight');

  // 5. 3-Way Partitioned `mergeProgressSnapshots`: prompt_presets-only import MUST NEVER wipe color_legends or inline_clozes!
  assert.equal(STUDY_DECORATION_SETTING_KINDS.has('color_legends'), true);
  assert.equal(STUDY_DECORATION_SETTING_KINDS.has('custom_inline_clozes'), true);
  assert.equal(STUDY_DECORATION_SETTING_KINDS.has('suppressed_system_clozes'), true);

  const baseSnapshot: ProgressSnapshot = {
    version: 5,
    exportedAt: '2026-06-01T10:00:00Z',
    conceptProgress: [],
    fsrsCards: [],
    examAttempts: [],
    wrongItems: [],
    userSettings: [
      {
        key: STUDY_COLOR_LEGENDS_SETTING_KEY,
        scope: 'global',
        kind: STUDY_COLOR_LEGENDS_SETTING_KIND,
        valueJson: JSON.stringify(
          applyStudyColorLegendNote(
            createEmptyStudyColorLegends(),
            'highlight',
            'red',
            '核心考点',
          ),
        ),
        updatedAt: '2026-06-01T10:00:00Z',
      },
      {
        key: CUSTOM_INLINE_CLOZES_SETTING_KEY,
        scope: 'global',
        kind: CUSTOM_INLINE_CLOZES_SETTING_KIND,
        valueJson: JSON.stringify([
          {
            id: 'ucloze-keep1',
            courseId: 'cmt321',
            conceptId: 'c-2pl',
            lang: 'zh',
            text: '两阶段封锁',
            preservedHighlightColor: 'red',
            createdAt: '2026-06-01T10:00:00Z',
          },
        ]),
        updatedAt: '2026-06-01T10:00:00Z',
      },
      {
        key: SUPPRESSED_SYSTEM_CLOZES_SETTING_KEY,
        scope: 'global',
        kind: SUPPRESSED_SYSTEM_CLOZES_SETTING_KIND,
        valueJson: JSON.stringify([
          {
            key: 'cmt321::clz-1-zh',
            courseId: 'cmt321',
            conceptId: 'c-2pl',
            clozeId: 'clz-1-zh',
            suppressedAt: '2026-06-01T10:00:00Z',
          },
        ]),
        updatedAt: '2026-06-01T10:00:00Z',
      },
      {
        key: 'fsrs_deck_settings:cmt321',
        scope: 'cmt321',
        kind: 'fsrs_deck_settings',
        valueJson: JSON.stringify({ desiredRetention: 0.9 }),
        updatedAt: '2026-06-01T10:00:00Z',
      },
    ],
  };

  const promptOnlyImport = {
    version: 5,
    exportedAt: '2026-06-02T10:00:00Z',
    includedSections: ['prompt_presets' as const],
    userSettings: [
      {
        key: 'ai_prompt_preset:custom-1',
        scope: 'global',
        kind: 'prompt_preset',
        valueJson: JSON.stringify({ name: 'Feynman Coach' }),
        updatedAt: '2026-06-02T10:00:00Z',
      },
    ],
  };

  const { merged } = mergeProgressSnapshots(baseSnapshot, promptOnlyImport);
  const mergedKeys = new Set((merged.userSettings ?? []).map((s) => s.key));
  assert.ok(
    mergedKeys.has(STUDY_COLOR_LEGENDS_SETTING_KEY),
    'prompt_presets-only import MUST NOT wipe color_legends',
  );
  assert.ok(
    mergedKeys.has(CUSTOM_INLINE_CLOZES_SETTING_KEY),
    'prompt_presets-only import MUST NOT wipe custom_inline_clozes',
  );
  assert.ok(
    mergedKeys.has(SUPPRESSED_SYSTEM_CLOZES_SETTING_KEY),
    'prompt_presets-only import MUST NOT wipe suppressed_system_clozes',
  );
  assert.ok(
    mergedKeys.has('fsrs_deck_settings:cmt321'),
    'prompt_presets-only import MUST NOT wipe fsrs_deck_settings',
  );
  assert.ok(mergedKeys.has('ai_prompt_preset:custom-1'));
  assert.equal(
    extractCustomInlineClozesFromUserSettings(merged.userSettings)[0]?.id,
    'ucloze-keep1',
  );

  // 6. memoryOnly isolation & clearBrowserStudyTables cleanup
  await withMockWebStorage(async (storage) => {
    const activeLegends = applyStudyColorLegendNote(
      createEmptyStudyColorLegends('2026-06-02T12:00:00Z'),
      'underline',
      'purple',
      'AI推导',
      '2026-06-02T12:00:00Z',
    );
    saveColorLegendsMirror(activeLegends);
    hydrateInlineClozesMirror(
      [
        {
          id: 'ucloze-mem1',
          courseId: 'cmt321',
          conceptId: 'c-1',
          lang: 'en',
          text: 'ACID',
          createdAt: '2026-06-02T12:00:00Z',
        },
      ],
      [],
    );
    assert.ok(storage.store.has(STUDY_COLOR_LEGENDS_STORAGE_KEY));
    assert.ok(storage.store.has(CUSTOM_INLINE_CLOZES_STORAGE_KEY));

    // Enabling Local-File-Only privacy mode: clearBrowserStudyTables wipes storage, then memoryOnly blocks all future writes & cross-tab storage events
    await clearBrowserStudyTables();
    setColorLegendsMemoryOnly(true);
    setInlineClozesMemoryOnly(true);
    assert.equal(storage.store.has(STUDY_COLOR_LEGENDS_STORAGE_KEY), false);
    assert.equal(storage.store.has(CUSTOM_INLINE_CLOZES_STORAGE_KEY), false);

    saveColorLegendsMirror(
      applyStudyColorLegendNote(activeLegends, 'flag', 'blue', '待查疑问', '2026-06-02T13:00:00Z'),
    );
    hydrateInlineClozesMirror(
      [
        {
          id: 'ucloze-mem-private',
          courseId: 'cmt321',
          conceptId: 'c-1',
          lang: 'en',
          text: 'Isolation',
          createdAt: '2026-06-02T13:00:00Z',
        },
      ],
      [],
    );
    assert.equal(
      storage.store.has(STUDY_COLOR_LEGENDS_STORAGE_KEY),
      false,
      'memoryOnly mode must never write color legends to localStorage',
    );
    assert.equal(
      storage.store.has(CUSTOM_INLINE_CLOZES_STORAGE_KEY),
      false,
      'memoryOnly mode must never write inline clozes to localStorage',
    );
    assert.equal(loadAllCustomInlineClozes()[0]?.id, 'ucloze-mem-private');
    const syncedInMemoryOnly = syncColorLegendsFromStorageEvent({
      key: STUDY_COLOR_LEGENDS_STORAGE_KEY,
      newValue: JSON.stringify(
        applyStudyColorLegendNote(
          createEmptyStudyColorLegends('2026-06-03T00:00:00Z'),
          'flag',
          'red',
          '外部注入',
          '2026-06-03T00:00:00Z',
        ),
      ),
    });
    assert.equal(syncedInMemoryOnly, null, 'Cross-tab storage sync must be disabled in memoryOnly mode');

    // Switch back to normal mode, populate storage, and verify clearBrowserStudyTables wipes all mirrors
    setColorLegendsMemoryOnly(false);
    setInlineClozesMemoryOnly(false);
    saveColorLegendsMirror(activeLegends);
    hydrateInlineClozesMirror(
      [
        {
          id: 'ucloze-mem2',
          courseId: 'cmt321',
          conceptId: 'c-1',
          lang: 'en',
          text: 'WAL',
          createdAt: '2026-06-02T12:00:00Z',
        },
      ],
      [
        {
          key: 'cmt321::c1-en',
          courseId: 'cmt321',
          conceptId: 'c-1',
          clozeId: 'c1-en',
          suppressedAt: '2026-06-02T12:00:00Z',
        },
      ],
    );
    await clearBrowserStudyTables();
    assert.equal(storage.store.has(STUDY_COLOR_LEGENDS_STORAGE_KEY), false);
    assert.equal(storage.store.has(CUSTOM_INLINE_CLOZES_STORAGE_KEY), false);
    assert.equal(storage.store.has(SUPPRESSED_SYSTEM_CLOZES_STORAGE_KEY), false);
    assert.deepEqual(loadAllCustomInlineClozes(), []);
    assert.equal(formatStudyColorTooltip('underline', 'purple', loadColorLegendsMirror(), 'zh-CN'), '紫色画线');

    clearColorLegendsLocalStorage();
    clearInlineClozesLocalStorage();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// G2: Flashcard Linear O(n) Compiler — XSS / UI-Redressing Phishing / KaTeX DoS
//     / ReDoS Guard / Zero False-Positive Syntax / 12 Formats & Cloze Disambiguation
// ─────────────────────────────────────────────────────────────────────────────

test('V27-G2: Linear flashcard compiler strips XSS & Tailwind UI phishing, blocks KaTeX/ReDoS bombs, preserves C++/math & compiles all 12 formats', () => {
  // 1. XSS / DOM Clobbering / javascript: / Tailwind UI-Redressing Phishing classes completely neutralized
  const maliciousMd = [
    '<script>window.__pwned = 1;</script>',
    '<img src=x onerror="window.__xss=1">',
    '<svg id="x" onload="alert(1)"></svg>',
    '[click me](javascript:alert(1))',
    '<div class="fixed inset-0 z-50 w-screen h-screen bg-black">Fake Vault Prompt</div>',
    'Safe **bold** text',
  ].join('\n');

  const compiledMalicious = compileFlashcardMarkdown(maliciousMd);
  assert.equal(/<script\b/i.test(compiledMalicious.html), false);
  assert.equal(/onerror\s*=/i.test(compiledMalicious.html), false);
  assert.equal(/onload\s*=/i.test(compiledMalicious.html), false);
  assert.equal(/<svg\b/i.test(compiledMalicious.html), false);
  assert.equal(/javascript:/i.test(compiledMalicious.html), false);
  assert.ok(compiledMalicious.html.includes('<strong>bold</strong>'));

  // Direct HTML sanitizer check on imported raw `frontHtml` with UI-redressing overlay classes
  const phishingHtml =
    '<div class="fixed inset-0 z-50 w-screen h-screen sk-prose katex" data-cloze-color="evil" data-user-cloze-id="bad!id">Vault</div>' +
    '<script>evil()</script><img src="https://example.com/a.png" onerror="alert(1)">';
  const cleanFlashcardHtml = sanitizeStudyHtml(phishingHtml, { mode: 'user_flashcard' });
  for (const bannedClass of ['fixed', 'inset-0', 'z-50', 'w-screen', 'h-screen']) {
    assert.equal(
      cleanFlashcardHtml.includes(bannedClass),
      false,
      `user_flashcard sanitizer must strip phishing positioning class "${bannedClass}"`,
    );
  }
  assert.ok(cleanFlashcardHtml.includes('sk-prose'), 'Safe sk-* class must survive');
  assert.equal(cleanFlashcardHtml.includes('data-cloze-color="evil"'), false);
  assert.equal(cleanFlashcardHtml.includes('data-user-cloze-id="bad!id"'), false);
  assert.equal(/<script\b|onerror/i.test(cleanFlashcardHtml), false);

  // StoredFsrsCard persistence boundary also enforces user_flashcard sanitization & 12,000-char cap
  const sanitizedCard = sanitizeStoredFsrsCard({
    id: 'db:custom:1',
    courseId: 'db',
    moduleId: 'm1',
    cardType: 'cloze',
    sourceOrigin: 'custom_cloze',
    frontHtml: '<div class="fixed inset-0 z-50 sk-cloze" data-cloze-color="red">Prompt</div>',
    backHtml: '<p onclick="evil()">Answer</p>',
    frontMarkdown: 'x'.repeat(15_000),
    due: '2026-06-01T00:00:00Z',
    state: 0,
    reps: 0,
    lapses: 0,
    cardJson: '{}',
    updatedAt: '2026-06-01T00:00:00Z',
  } as StoredFsrsCard);
  assert.equal(sanitizedCard.frontHtml.includes('fixed'), false);
  assert.equal(sanitizedCard.frontHtml.includes('z-50'), false);
  assert.ok(sanitizedCard.frontHtml.includes('data-cloze-color="red"'));
  assert.equal(sanitizedCard.backHtml.includes('onclick'), false);
  assert.equal(sanitizedCard.frontMarkdown?.length, 12_000);

  // 2. KaTeX recursive macro bomb `$\def\a{\a\a}\a$` safely intercepted in < 50ms
  clearKatexRenderCache();
  // Warm up KaTeX once so cold module JIT does not skew the macro-bomb budget timer
  renderSafeKatex('x + y', false);
  const tKatexStart = performance.now();
  const bombOut = compileFlashcardMarkdown('Macro bomb: $\\def\\a{\\a\\a}\\a$ end.');
  const katexElapsedMs = performance.now() - tKatexStart;
  assert.ok(
    katexElapsedMs < 50,
    `KaTeX macro bomb must terminate safely in < 50ms (took ${katexElapsedMs.toFixed(2)}ms)`,
  );
  assert.ok(bombOut.html.includes('end.'));

  // 3. Linear O(n) scanner anti-ReDoS: 5,000 unclosed `{{` tokens must finish in < 20ms
  const unclosedInput = '{{'.repeat(5_000);
  // Warm compileFlashcardMarkdown once before measuring pure O(n) scan time
  compileFlashcardMarkdown('warmup {{a}}');
  const tScanStart = performance.now();
  const unclosedOut = compileFlashcardMarkdown(unclosedInput, { sanitize: false });
  const scanElapsedMs = performance.now() - tScanStart;
  assert.ok(
    scanElapsedMs < 20,
    `5,000 unclosed '{{' tokens must scan in < 20ms linear time (took ${scanElapsedMs.toFixed(2)}ms)`,
  );
  assert.equal(unclosedOut.clozes.length, 0);

  // 4. Zero false-positive damage on C++, i++, ~10ms ~20ms, and $x^2+a_1$
  const codeAndLatencyMd = 'In C++ loops (`i++`), RTT stays ~10ms ~20ms for $x^2+a_1$.';
  const preservedOut = compileFlashcardMarkdown(codeAndLatencyMd);
  assert.equal(preservedOut.html.includes('<u class="sk-md-wavy">'), false, 'C++ / i++ must not trigger ++wavy++');
  assert.equal(preservedOut.html.includes('<sub>'), false, '~10ms ~20ms with spaces must not trigger ~sub~');
  assert.equal(preservedOut.html.includes('<sup>2+a_1'), false, 'Math $x^2+a_1$ must render via KaTeX, not ^sup^');
  assert.ok(preservedOut.html.includes('C++'));
  assert.ok(preservedOut.html.includes('~10ms ~20ms'));
  assert.ok(preservedOut.html.includes('katex'), 'Inline math $x^2+a_1$ must render through KaTeX');

  // 5. All 12 rich-text formats + unambiguous `{{@red|text::hint}}` vs `{{red::hint}}`
  const richMd = [
    '## Section Heading',
    '### Sub Heading',
    '#### Minor Heading',
    'Styles: **bold** *italic* ++wavy++ ~~strike~~ H~2~O x^10^ ==yellow:highlighted== {c:purple}colored{/c}',
    'Clozes: {{@red|Red-Black Tree::tree structure}} and {{red::primary color}}',
    '- unordered item',
    '1. ordered item',
    '- [ ] pending task',
    '- [x] completed task',
    '| Protocol | Property |',
    '| :--- | :---: |',
    '| Strict 2PL | Cascadeless |',
  ].join('\n');

  const richRes = compileFlashcardMarkdown(richMd, { idPrefix: 'card99' });
  assert.ok(richRes.html.includes('<h2>Section Heading</h2>'));
  assert.ok(richRes.html.includes('<h3>Sub Heading</h3>'));
  assert.ok(richRes.html.includes('<h4>Minor Heading</h4>'));
  assert.ok(richRes.html.includes('<strong>bold</strong>'));
  assert.ok(richRes.html.includes('<em>italic</em>'));
  assert.ok(richRes.html.includes('<u class="sk-md-wavy">wavy</u>'));
  assert.ok(richRes.html.includes('<del>strike</del>'));
  assert.ok(richRes.html.includes('<sub>2</sub>'));
  assert.ok(richRes.html.includes('<sup>10</sup>'));
  assert.ok(richRes.html.includes('<mark class="sk-hl-yellow">highlighted</mark>'));
  assert.ok(richRes.html.includes('<span class="sk-fg-purple">colored</span>'));
  assert.ok(richRes.html.includes('<ul>'));
  assert.ok(richRes.html.includes('<ol>'));
  assert.ok(richRes.html.includes('class="sk-checklist"'));
  assert.ok(richRes.html.includes('data-checked="false"'));
  assert.ok(richRes.html.includes('data-checked="true"'));
  assert.ok(richRes.html.includes('<table>'));

  // Exact disambiguation: `{{@red|Red-Black Tree::tree structure}}` vs `{{red::primary color}}`
  assert.equal(richRes.clozes.length, 2);
  assert.equal(richRes.clozes[0].color, 'red');
  assert.equal(richRes.clozes[0].text, 'Red-Black Tree');
  assert.equal(richRes.clozes[0].hint, 'tree structure');
  assert.equal(richRes.clozes[1].color, undefined, '{{red::primary color}} must parse "red" as answer text, NOT color!');
  assert.equal(richRes.clozes[1].text, 'red');
  assert.equal(richRes.clozes[1].hint, 'primary color');
  assert.ok(richRes.html.includes('data-cloze-color="red"'));

  // Auto-derived back face (`compileFlashcardPairHtml`) & live syntax guard auto-fixer
  const pair = compileFlashcardPairHtml({
    frontMarkdown: 'Locking: {{@blue|Strict 2PL::protocol}} prevents cascading aborts.',
    backMarkdown: 'Extra note: holds exclusive locks until commit.',
    autoDeriveBackFromFront: true,
    idPrefix: 'p1',
  });
  assert.equal(pair.clozes.length, 1);
  assert.ok(pair.frontHtml.includes('sk-user-cloze'));
  assert.ok(pair.backHtml.includes('Strict 2PL') && pair.backHtml.includes('Extra note'));

  const brokenSyntax = 'Broken {{@red|unclosed cloze and {c:green}unclosed color';
  const health = checkFlashcardMarkdownSyntax(brokenSyntax);
  assert.equal(health.healthy, false);
  assert.ok(health.issues.length >= 1);
  const fixedSyntax = autoFixFlashcardMarkdownSyntax(brokenSyntax);
  assert.equal(checkFlashcardMarkdownSyntax(fixedSyntax).healthy, true);
});

// ─────────────────────────────────────────────────────────────────────────────
// G3: Highlight-Linked Cloze Sync, Orphan Cleanup, Cascade Delete, Overlap
//     Resolution, `immutableHost` Wrapping & `masked` Offset Invariance
// ─────────────────────────────────────────────────────────────────────────────

test('V27-G3: 3-color highlight partial cloze conversion, preservedHighlightColor, edit/delete reconciliation & 4-stage DOM sweep-line', () => {
  // 1. 3-color highlight selection -> choosing 2 colors (red & blue) converts those 2 to `{{@color|...}}`,
  //    preserves the 3rd color (`==yellow:...==`), and protects manual user edits on uncheck!
  const samplePassage = 'Strict 2PL holds exclusive locks until commit to prevent cascading aborts.';
  const seed: ClozeStudioSeed = {
    mode: 'create',
    courseId: 'cmt321',
    conceptId: 'c-2pl',
    lang: 'en',
    selectedText: samplePassage,
    detectedHighlights: [
      {
        highlightId: 'hl-r',
        color: 'red',
        text: 'Strict 2PL',
        start: 0,
        end: 10,
      },
      {
        highlightId: 'hl-y',
        color: 'yellow',
        text: 'exclusive locks',
        start: 17,
        end: 32,
      },
      {
        highlightId: 'hl-b',
        color: 'blue',
        text: 'cascading aborts',
        start: 57,
        end: 73,
      },
    ],
  };

  const initialBuild = buildInitialClozeMarkdownFromSeed(seed);
  // Default <=5 highlights selects all 3; now user unchecks yellow so only ['red', 'blue'] are selected
  const twoColorSync = applyHighlightColorSelectionToClozeMarkdown(
    initialBuild.frontMarkdown,
    ['red', 'blue'],
    { detectedHighlights: seed.detectedHighlights },
  );
  assert.ok(twoColorSync.markdown.includes('{{@red|Strict 2PL}}'));
  assert.ok(
    twoColorSync.markdown.includes('==yellow:exclusive locks=='),
    'Unselected 3rd highlight color must remain as ==yellow:...== highlight',
  );
  assert.ok(twoColorSync.markdown.includes('{{@blue|cascading aborts}}'));

  // Revealed back face preserves original highlight color on revealed cloze AND keeps 3rd highlight intact
  const twoColorFront = compileFlashcardMarkdown(twoColorSync.markdown, { clozeMode: 'interactive' });
  const twoColorRevealed = compileFlashcardMarkdown(twoColorSync.markdown, { clozeMode: 'revealed' });
  assert.equal(twoColorFront.clozes.length, 2);
  assert.ok(twoColorFront.html.includes('sk-hl-yellow'));
  assert.ok(twoColorFront.html.includes('data-cloze-color="red"'));
  assert.ok(twoColorFront.html.includes('data-cloze-color="blue"'));
  assert.ok(
    twoColorRevealed.html.includes('sk-cloze-hl-red') || twoColorRevealed.html.includes('sk-hl-red'),
    'Revealed cloze must preserve original red highlight fingerprint',
  );

  // User manually edits `{{@blue|cascading aborts}}` -> `{{@blue|cascading rollbacks}}`, then unchecks 'blue':
  // untouched clozes restore cleanly, while manually edited cloze is preserved!
  const userEditedMd = twoColorSync.markdown.replace(
    '{{@blue|cascading aborts}}',
    '{{@blue|cascading rollbacks}}',
  );
  const afterUncheckBlue = applyHighlightColorSelectionToClozeMarkdown(
    userEditedMd,
    ['red'],
    { detectedHighlights: seed.detectedHighlights },
  );
  assert.equal(afterUncheckBlue.preservedManualEditCount, 1);
  assert.ok(afterUncheckBlue.markdown.includes('{{@blue|cascading rollbacks}}'));

  // 2. Re-editing custom card removing 1 cloze cleans up orphan `CustomInlineClozeRecord`,
  //    and deleting custom card cascades cleanup of all linked inline clozes
  const initialReconcile = reconcileCardLinkedInlineClozes({
    existingRecords: [
      {
        id: 'ucloze-othercard',
        courseId: 'cmt321',
        conceptId: 'c-other',
        lang: 'en',
        text: 'WAL',
        linkedCardId: 'card-other',
        createdAt: '2026-06-01T00:00:00Z',
      },
    ],
    linkedCardId: 'card-2pl',
    courseId: 'cmt321',
    conceptId: 'c-2pl',
    lang: 'en',
    syncToBody: true,
    nextFrontMarkdown: twoColorSync.markdown,
    nowIso: '2026-06-02T00:00:00Z',
  });
  assert.equal(initialReconcile.added.length, 2);
  assert.equal(initialReconcile.nextRecords.length, 3); // 1 unrelated + 2 linked

  const keptRedId = initialReconcile.added.find((r) => r.text === 'Strict 2PL')!.id;
  // Re-edit card: remove `{{@blue|cascading aborts}}`, keep only `{{@red|Strict 2PL::lock rule}}`
  const afterEditRemoveOne = reconcileCardLinkedInlineClozes({
    existingRecords: initialReconcile.nextRecords,
    linkedCardId: 'card-2pl',
    courseId: 'cmt321',
    conceptId: 'c-2pl',
    lang: 'en',
    syncToBody: true,
    nextFrontMarkdown: '{{@red|Strict 2PL::lock rule}} holds ==yellow:exclusive locks==.',
    nowIso: '2026-06-02T01:00:00Z',
  });
  assert.equal(
    afterEditRemoveOne.removed.length,
    1,
    'Re-editing card and removing 1 cloze must delete the orphan CustomInlineClozeRecord',
  );
  assert.equal(afterEditRemoveOne.removed[0].text, 'cascading aborts');
  const updatedRed = afterEditRemoveOne.nextRecords.find((r) => r.linkedCardId === 'card-2pl')!;
  assert.equal(updatedRed.id, keptRedId, '1-to-1 greedy alignment must preserve stable ID of surviving cloze');
  assert.equal(updatedRed.hint, 'lock rule');
  assert.equal(updatedRed.preservedHighlightColor, 'red');

  // Card deletion cascades cleanup of all linked `CustomInlineClozeRecord`s while leaving other cards untouched
  const afterCardDelete = removeInlineClozesLinkedToCard(
    afterEditRemoveOne.nextRecords,
    'card-2pl',
  );
  assert.equal(afterCardDelete.removedRecords.length, 1);
  assert.deepEqual(
    afterCardDelete.nextRecords.map((r) => r.id),
    ['ucloze-othercard'],
  );

  // 3. Overlapping custom clozes: longest-first deterministic selection (ties -> latest createdAt)
  const nonOverlapping = selectNonOverlappingInlineClozeSpans([
    { id: 'ucloze-short', start: 10, end: 18, createdAt: '2026-06-02T05:00:00Z' },
    { id: 'ucloze-long', start: 8, end: 26, createdAt: '2026-06-01T00:00:00Z' },
    { id: 'ucloze-tie-old', start: 30, end: 40, createdAt: '2026-06-01T00:00:00Z' },
    { id: 'ucloze-tie-new', start: 30, end: 40, createdAt: '2026-06-02T09:00:00Z' },
  ]);
  assert.deepEqual(
    nonOverlapping.map((s) => s.id),
    ['ucloze-long', 'ucloze-tie-new'],
  );

  // 4. End-to-End 4-Stage Offscreen DOM Sweep-Line (`decorateHtmlOffscreen`) in MiniDOM:
  //    - Deleting underlying highlight STILL preserves `preservedHighlightColor` (`sk-cloze-hl-red`)
  //    - Overlapping custom clozes produce ZERO nested `.sk-cloze`
  //    - `immutableHost` (`<button class="sk-term">`, `<code>`, `.katex`) wrapped whole on outside with ZERO nested `<button>`
  //    - `masked=true` vs `masked=false` maintains 100% invariant `fullText` offsets!
  withMiniDom(({ parseFragment }) => {
    const baseHtml =
      '<p>System <span class="sk-cloze" data-cloze-id="sys-1-en">Write-Ahead Log</span> guarantees ' +
      'atomic recovery rules via <button type="button" class="sk-term">Strict 2PL</button> and <code class="inline-code">commit</code> durability.</p>';

    const customClozes: CustomInlineClozeRecord[] = [
      {
        // Underlying highlight was deleted (`highlights: []`), yet `preservedHighlightColor: 'red'` survives!
        // Also spans across `<button class="sk-term">Strict 2PL</button>` immutableHost!
        id: 'ucloze-term1',
        courseId: 'cmt321',
        conceptId: 'c-2pl',
        lang: 'en',
        text: 'Strict 2PL',
        hint: 'protocol',
        preservedHighlightColor: 'red',
        createdAt: '2026-06-02T01:00:00Z',
      },
      {
        // Longer candidate on plain prose ("atomic recovery rules") MUST beat shorter overlapping candidate ("recovery")!
        id: 'ucloze-long-prose',
        courseId: 'cmt321',
        conceptId: 'c-2pl',
        lang: 'en',
        text: 'atomic recovery rules',
        preservedHighlightColor: 'blue',
        createdAt: '2026-06-02T01:00:00Z',
      },
      {
        // Overlapping shorter candidate on plain prose — must be deterministically dropped so zero nested `.sk-cloze`
        id: 'ucloze-overlap-short',
        courseId: 'cmt321',
        conceptId: 'c-2pl',
        lang: 'en',
        text: 'recovery',
        createdAt: '2026-06-02T02:00:00Z',
      },
    ];

    const trailingHighlight: TextHighlightRecord[] = [
      {
        id: 'hl-durability',
        courseId: 'cmt321',
        conceptId: 'c-2pl',
        lang: 'en',
        text: 'durability',
        color: 'green',
        createdAt: '2026-06-02T01:00:00Z',
      },
    ];

    const decoratedMaskedHtml = decorateHtmlOffscreen(baseHtml, {
      highlights: trailingHighlight, // Notice: ZERO highlight for 'Strict 2PL' (deleted!)
      customClozes,
      langSide: 'en',
      masked: true,
    });
    const decoratedUnmaskedHtml = decorateHtmlOffscreen(baseHtml, {
      highlights: trailingHighlight,
      customClozes,
      langSide: 'en',
      masked: false,
    });

    // `masked=true` and `masked=false` MUST produce 100% identical DOM offsets and structure
    assert.equal(
      decoratedMaskedHtml,
      decoratedUnmaskedHtml,
      'collectSafeTextNodes & decorateHtmlOffscreen must stay 100% offset-invariant across masked=true/false',
    );

    const tree = parseFragment(decoratedMaskedHtml);
    const userClozeEls = tree.querySelectorAll('.sk-user-cloze');
    assert.equal(
      userClozeEls.length,
      2,
      '3 custom clozes (with 1 overlapping pair) must resolve to 2 non-overlapping .sk-user-cloze wrappers',
    );
    const uClozeIds = userClozeEls.map((el) => el.getAttribute('data-user-cloze-id'));
    assert.ok(uClozeIds.includes('ucloze-term1'));
    assert.ok(
      uClozeIds.includes('ucloze-long-prose') && !uClozeIds.includes('ucloze-overlap-short'),
      'Longest span ucloze-long-prose must deterministically win over overlapping ucloze-overlap-short',
    );
    const uEl = userClozeEls.find((el) => el.getAttribute('data-user-cloze-id') === 'ucloze-term1')!;
    assert.equal(uEl.getAttribute('data-user-cloze-id'), 'ucloze-term1');
    assert.equal(
      uEl.getAttribute('data-cloze-color'),
      'red',
      'Deleted underlying highlight must not erase preservedHighlightColor on custom cloze',
    );
    assert.equal(uEl.classList.contains('sk-cloze-hl-red'), true);

    // Zero nested `.sk-cloze` inside `.sk-cloze`
    for (const clz of tree.querySelectorAll('.sk-cloze')) {
      assert.equal(
        clz.querySelectorAll('.sk-cloze').length,
        0,
        'Sweep-line must NEVER emit nested .sk-cloze elements',
      );
    }

    // Zero nested `<button>` inside `<button>` when wrapping `<button class="sk-term">`
    assert.equal(uEl.tagName, 'SPAN', 'Outer custom cloze wrapper must be a <span role="button">');
    for (const btn of tree.querySelectorAll('button')) {
      assert.equal(
        btn.querySelectorAll('button').length,
        0,
        'immutableHost wrapping must NEVER nest <button> inside <button>',
      );
    }

    // Adjacent highlight after unsuppressed system `.sk-cloze` aligns on exact "durability" characters
    const greenMarks = tree.querySelectorAll('.sk-hl-green');
    assert.equal(greenMarks.length, 1);
    assert.equal(greenMarks[0].textContent, 'durability');

    // Suppressing system cloze flattens it into `[data-sk-suppressed-cloze-id]` while keeping downstream offsets intact
    const suppressedHtml = decorateHtmlOffscreen(baseHtml, {
      highlights: trailingHighlight,
      customClozes,
      suppressedClozeIds: new Set(['sys-1-en']),
      langSide: 'en',
      masked: true,
    });
    const suppressedTree = parseFragment(suppressedHtml);
    assert.equal(
      suppressedTree.querySelectorAll('[data-sk-suppressed-cloze-id="sys-1-en"]').length,
      1,
    );
    assert.equal(suppressedTree.querySelectorAll('.sk-hl-green')[0]?.textContent, 'durability');
  });

  // 5. Sweep-line `computeMergedDecorationSpans` + RichHtml stable-ID reveal tracking contract
  const merged = computeMergedDecorationSpans(
    40,
    [],
    [],
    [{ id: 'ucloze-stable1', start: 5, end: 15, preservedHighlightColor: 'purple', createdAt: '2026-06-01T00:00:00Z' }],
  );
  assert.equal(merged.segments.find((s) => s.start === 5)?.customClozePreservedColor, 'purple');

  const richHtmlSrc = readRepoFile('src/components/study/RichHtml.tsx');
  assert.ok(
    richHtmlSrc.includes('revealedClozeKeysRef') &&
      !richHtmlSrc.includes('revealedClozeIndicesRef'),
    'RichHtml must track revealed clozes by stable ID Set<string> rather than shifting numeric indices',
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// G4: SelectionAskBar 4-Way Smart Positioning, Stale Pointer Denoising,
//     Bilingual Rect Sanitization, Tablet 820x1180 Mode & 5 Direct AI Actions
// ─────────────────────────────────────────────────────────────────────────────

test('V27-G4: 4-way smart positioning, stale-pointerX denoising, bilingual rect filtering, tablet 820x1180 dock & 5 direct AI actions', () => {
  // 1. 4-tier positioning: below, above, side (right & left), and stale-pointerX denoising
  assert.equal(DESKTOP_MENU_WIDTH, 296);
  assert.equal(TABLET_DOCK_MAX_WIDTH, 548);
  assert.equal(PRIMARY_AI_QUICK_ACTION_LIMIT, 4); // 1 Ask AI + 4 quick = 5 direct AI actions

  const below = computeSmartSelectionPosition({
    firstRect: { left: 300, right: 500, top: 200, bottom: 222, width: 200, height: 22 },
    lastRect: { left: 300, right: 500, top: 200, bottom: 222, width: 200, height: 22 },
    pointerX: 450, // inside [300-32, 500+32] -> blended 0.6*450 + 0.4*400 = 430
    menuWidth: 296,
    menuHeight: 248,
    viewportWidth: 1440,
    viewportHeight: 900,
    leftLimit: 256,
    rightLimit: 1180,
    topSafeMargin: 56,
  });
  assert.equal(below.placement, 'below');
  assert.equal(below.top, 232); // 222 + 10
  assert.equal(below.left, 430 - 148); // 282

  // Stale pointerX far from selection (e.g. keyboard Shift+Arrow expansion) -> ignores pointerX, uses selCenterX
  const denoised = computeSmartSelectionPosition({
    firstRect: { left: 500, right: 700, top: 200, bottom: 222, width: 200, height: 22 },
    lastRect: { left: 500, right: 700, top: 200, bottom: 222, width: 200, height: 22 },
    pointerX: 120, // outside [500-32, 700+32]
    menuWidth: 296,
    menuHeight: 248,
    viewportWidth: 1440,
    viewportHeight: 900,
    leftLimit: 256,
    rightLimit: 1180,
  });
  assert.equal(denoised.left, 600 - 148); // selCenterX = 600 -> 452

  // Near viewport bottom -> flips cleanly above firstRect
  const above = computeSelectionMenuPosition({
    firstRect: { left: 400, right: 600, top: 700, bottom: 722, width: 200, height: 22 },
    lastRect: { left: 400, right: 600, top: 726, bottom: 748, width: 200, height: 22 },
    pointerX: 500,
    menuWidth: 296,
    menuHeight: 248,
    viewportWidth: 1440,
    viewportHeight: 900,
    leftLimit: 256,
    rightLimit: 1180,
    topSafeMargin: 56,
  });
  assert.equal(above.placement, 'above');
  assert.equal(above.top, 700 - 248 - 10); // 442

  // Cross-screen tall selection (> 60% viewportHeight): docks to right side, or left side when right is tight
  const sideRight = computeSmartSelectionPosition({
    boundingRect: { left: 320, right: 700, top: 70, bottom: 830, width: 380, height: 760 },
    firstRect: { left: 320, right: 700, top: 70, bottom: 92, width: 380, height: 22 },
    lastRect: { left: 320, right: 620, top: 808, bottom: 830, width: 300, height: 22 },
    pointerX: 600,
    menuWidth: 296,
    menuHeight: 248,
    viewportWidth: 1440,
    viewportHeight: 900,
    leftLimit: 256,
    rightLimit: 1180,
  });
  assert.equal(sideRight.placement, 'side');
  assert.equal(sideRight.side, 'right');
  assert.equal(sideRight.left, 712);

  const sideLeft = computeSmartSelectionPosition({
    boundingRect: { left: 620, right: 1020, top: 70, bottom: 830, width: 400, height: 760 },
    firstRect: { left: 620, right: 1020, top: 70, bottom: 92, width: 400, height: 22 },
    lastRect: { left: 620, right: 980, top: 808, bottom: 830, width: 360, height: 22 },
    pointerX: 800,
    menuWidth: 296,
    menuHeight: 248,
    viewportWidth: 1440,
    viewportHeight: 900,
    leftLimit: 256,
    rightLimit: 1100, // No room on right (1020 + 12 + 296 > 1100) -> docks cleanly on left!
  });
  assert.equal(sideLeft.placement, 'side');
  assert.equal(sideLeft.side, 'left');
  assert.equal(sideLeft.left, 620 - 296 - 12);

  // 2. Bilingual Grid non-zero client rect sanitization + single-pass highlight/cloze extraction
  const sanitizedGeom = sanitizeClientRectList([
    { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 },
    { left: 100, right: 100.3, top: 20, bottom: 40, width: 0.3, height: 20 }, // <= 0.5px artifact filtered
    { left: 310, right: 560, top: 120, bottom: 142, width: 250, height: 22 },
    { left: 310, right: 480, top: 146, bottom: 168, width: 170, height: 22 },
  ]);
  assert.ok(sanitizedGeom);
  assert.equal(sanitizedGeom.rects.length, 2);
  assert.equal(sanitizedGeom.firstRect.top, 120);
  assert.equal(sanitizedGeom.lastRect.bottom, 168);
  assert.equal(sanitizedGeom.boundingRect.width, 250);

  withMiniDom(({ parseFragment }) => {
    const frag = parseFragment(
      '<div data-bilingual-cell="en"><p>Protocol <span data-sk-hl-id="hl-9" data-sk-highlight-color="red">Strict 2PL</span> uses <span class="sk-cloze" data-cloze-id="clz-9" data-hint="locks">exclusive locks</span> safely.</p></div>',
    );
    const pEl = frag.querySelector('p')!;
    const mockRange = {
      collapsed: false,
      commonAncestorContainer: pEl,
      intersectsNode: () => true,
      compareBoundaryPoints: () => 0,
      toString: () => pEl.textContent,
      startContainer: pEl,
      startOffset: 0,
      endContainer: pEl,
      endOffset: pEl.childNodes.length,
    } as unknown as Range;

    const extracted = extractBilingualSelectionAnchors(mockRange);
    assert.equal(extracted.primaryLang, 'en');
    assert.equal(extracted.detectedHighlights.length, 1);
    assert.equal(extracted.detectedHighlights[0].highlightId, 'hl-9');
    assert.equal(extracted.detectedHighlights[0].color, 'red');
    assert.equal(extracted.detectedHighlights[0].text, 'Strict 2PL');
    assert.equal(
      extracted.cleanText.slice(
        extracted.detectedHighlights[0].start,
        extracted.detectedHighlights[0].end,
      ),
      'Strict 2PL',
    );
    assert.equal(extracted.detectedSystemClozes.length, 1);
    assert.equal(extracted.detectedSystemClozes[0].clozeId, 'clz-9');
    assert.equal(extracted.detectedSystemClozes[0].text, 'exclusive locks');
  });

  // 3. 3-mode responsive matrix (including iPad 820x1180 & 1024x768 touch vs Magic Keyboard) + keyboard lift clamp
  assert.equal(
    resolveSelectionMenuMode({ viewportWidth: 1440, isCoarsePointer: false }),
    'desktop',
  );
  assert.equal(
    resolveSelectionMenuMode({ viewportWidth: 820, isCoarsePointer: true }),
    'tablet',
    'iPad Air 820x1180 must resolve to Tablet Floating Dock mode',
  );
  assert.equal(
    resolveSelectionMenuMode({ viewportWidth: 1180, isCoarsePointer: true }),
    'tablet',
    'iPad landscape 1180x820 coarse pointer must resolve to Tablet Floating Dock mode',
  );
  assert.equal(
    resolveSelectionMenuMode({ viewportWidth: 1180, isCoarsePointer: false }),
    'desktop',
    'iPad landscape with Magic Keyboard trackpad (fine pointer >=1024) must switch to Desktop mode',
  );
  assert.equal(
    resolveSelectionMenuMode({ viewportWidth: 390, isCoarsePointer: true }),
    'mobile',
  );

  assert.equal(clampKeyboardLiftPx(-24, 1180), 0);
  assert.equal(clampKeyboardLiftPx(320, 1180), 320);
  assert.equal(clampKeyboardLiftPx(1100, 1000), 650, 'Keyboard lift must clamp at 65% viewportHeight');
});

// ─────────────────────────────────────────────────────────────────────────────
// G5: EffortVisualSlider 30px/25px (+25%) & 44px Hit-Area, VerticalFeedStage
//     56px Single-Axis Rail & Component Gallery v1.6 Governance
// ─────────────────────────────────────────────────────────────────────────────

test('V27-G5: EffortVisualSlider 30px/25px + 44px hit-area, VerticalFeedStage 56px single-axis rail & Gallery v1.6', () => {
  const sliderSrc = readRepoFile('src/components/ui/effort-visual-slider.tsx');
  // Concentric geometry invariants: 22 + 2*4 = 30px standard; 19 + 2*3 = 25px compact
  assert.ok(sliderSrc.includes("compact ? 'h-[25px]' : 'h-[30px]'"));
  assert.ok(sliderSrc.includes('compact ? 19 : 22'));
  assert.ok(sliderSrc.includes('compact ? 3 : 4'));
  assert.ok(sliderSrc.includes('py-2 -my-2') && sliderSrc.includes('min-h-[44px]'));
  assert.equal(sliderSrc.includes('resolveInfinityToggleTarget'), false);

  // Unified horizontal stage 56px single-axis rail, <=780px compact density, in-rail fold-down More & 4-rating back tray
  const feedSrc = readRepoFile('src/components/retention/flashcards/VerticalFeedStage.tsx');
  assert.ok(feedSrc.includes('data-testid="feed-single-axis-rail"'));
  assert.ok(feedSrc.includes('w-14'), 'Single-axis rail must occupy 56px (w-14)');
  assert.ok(feedSrc.includes('max-height:780px'), 'Must adapt rail density on <= 780px viewports');
  assert.ok(feedSrc.includes('data-testid="feed-back-split-bar"'));
  assert.ok(feedSrc.includes('feed-flow-up-btn') && feedSrc.includes('data-testid="feed-rail-more-items"'));
  assert.equal(feedSrc.includes('feed-flow-down-btn'), false, 'Right rail must not include a flip button');

  // Component Gallery v1.6 upgrade preserving v1.5 & v1.4 history
  const gallery = readRepoFile('docs/component-gallery-and-business-dictionary.md');
  assert.ok(gallery.includes('v1.6'));
  assert.ok(gallery.includes('v1.5'));
  assert.ok(gallery.includes('v1.4'));
  assert.ok(gallery.includes('30px / 25px'));
  assert.ok(gallery.includes('<InlineCollapsibleFilterBar>'));
  assert.ok(gallery.includes('<ClozeStudioModal>'));
  assert.ok(gallery.includes('<ColorLegendEditorDialog>'));
});
