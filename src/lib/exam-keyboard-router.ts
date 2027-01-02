/**
 * Cross-Component Exam Keyboard Focus Router for Floating Scientific Calculator
 *
 * Pure helper utilities governing capture-phase key interception:
 * - Yields 100% whenever focus is inside any text input (`input`, `textarea`, `select`,
 *   `[contenteditable]`, ARIA textbox/combobox, or Fabric.js `IText` editing state)
 *   or whenever modifier shortcuts (`Ctrl`, `Meta`, `Alt`) are held.
 * - Routes arithmetic, parentheses, factorial, evaluation/backspace/clear, and scientific
 *   function mnemonic letters seamlessly even right after clicking/drawing on the canvas.
 */

export type CalcKeyAction =
  | { type: 'append'; value: string }
  | { type: 'evaluate' }
  | { type: 'backspace' }
  | { type: 'clear' };

export interface CalcKeyboardEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
  target?: unknown;
}

export interface CalcDomTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
  closest?: (selector: string) => unknown;
}

export interface CalcDocumentLike {
  activeElement?: unknown;
  querySelector?: (selector: string) => unknown;
}

export interface CalculatorKeyRoutingInput {
  calcOpen: boolean;
  calcMinimized?: boolean;
  calcKeyboardLink: boolean;
  /** True when a non-DOM or canvas text editor (e.g. Fabric IText) is actively editing text. */
  isTextInputActive?: boolean;
  event: CalcKeyboardEventLike;
  /** Optional explicit activeElement override (handy in headless unit tests). */
  activeElement?: unknown;
  /** Yield when an overlay dialog / alertdialog is open (default true). */
  blockWhenDialogOpen?: boolean;
  /** Optional document reference override for testing. */
  documentRef?: CalcDocumentLike | null;
}

const TEXT_INPUT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const TEXT_INPUT_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);
const TEXT_INPUT_CLOSEST_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"], [role="searchbox"], [role="combobox"], [role="spinbutton"], [data-sk-text-input="true"]';

/**
 * Letters used across supported scientific function & constant mnemonics:
 * sin, cos, tan, asin, acos, atan, ln, log, log10, log2, sqrt, cbrt, abs, exp, pi, e, ans.
 * Deliberately excludes exam navigation/flag keys (f, j, k).
 */
export const CALC_SCIENTIFIC_MNEMONIC_LETTERS: ReadonlySet<string> = new Set([
  'a',
  'b',
  'c',
  'e',
  'g',
  'i',
  'l',
  'n',
  'o',
  'p',
  'q',
  'r',
  's',
  't',
  'x',
]);

const DIRECT_APPEND_KEYS = new Set([
  '0',
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '.',
  '+',
  '-',
  '*',
  '/',
  '%',
  '^',
  '(',
  ')',
  '!',
]);

const NUMPAD_CODE_MAP: Readonly<Record<string, CalcKeyAction>> = {
  Numpad0: { type: 'append', value: '0' },
  Numpad1: { type: 'append', value: '1' },
  Numpad2: { type: 'append', value: '2' },
  Numpad3: { type: 'append', value: '3' },
  Numpad4: { type: 'append', value: '4' },
  Numpad5: { type: 'append', value: '5' },
  Numpad6: { type: 'append', value: '6' },
  Numpad7: { type: 'append', value: '7' },
  Numpad8: { type: 'append', value: '8' },
  Numpad9: { type: 'append', value: '9' },
  NumpadDecimal: { type: 'append', value: '.' },
  NumpadAdd: { type: 'append', value: '+' },
  NumpadSubtract: { type: 'append', value: '-' },
  NumpadMultiply: { type: 'append', value: '*' },
  NumpadDivide: { type: 'append', value: '/' },
  NumpadEnter: { type: 'evaluate' },
};

const DELETABLE_TOKENS_DESC: readonly string[] = [
  'log10(',
  'sqrt(',
  'cbrt(',
  'asin(',
  'acos(',
  'atan(',
  'log2(',
  'sin(',
  'cos(',
  'tan(',
  'log(',
  'abs(',
  'exp(',
  'ln(',
  'Ans',
  'ans',
  'pi',
];

/**
 * Checks whether a DOM element (or lightweight mock) represents an editable text target.
 */
export function isTextEditingElement(target: unknown): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as CalcDomTargetLike;

  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (TEXT_INPUT_TAGS.has(tag)) return true;

  if (el.isContentEditable === true) return true;

  if (typeof el.getAttribute === 'function') {
    const ce = el.getAttribute('contenteditable');
    if (ce === '' || ce === 'true' || ce === 'plaintext-only') return true;

    const role = el.getAttribute('role')?.trim().toLowerCase();
    if (role && TEXT_INPUT_ROLES.has(role)) return true;

    if (el.getAttribute('data-sk-text-input') === 'true') return true;
  }

  if (typeof el.closest === 'function') {
    if (el.closest(TEXT_INPUT_CLOSEST_SELECTOR)) return true;
  }

  return false;
}

/**
 * Maps a keyboard event to a calculator action, or `null` if the key does not belong to the calculator.
 * Modifier keys (`Ctrl`, `Meta`, `Alt`) always return `null`.
 */
export function mapKeyboardEventToCalcAction(
  event: CalcKeyboardEventLike,
): CalcKeyAction | null {
  if (!event || event.isComposing) return null;
  if (event.ctrlKey || event.metaKey || event.altKey) return null;

  const key = event.key ?? '';
  const code = event.code ?? '';

  if (key === 'Enter' || key === '=' || code === 'NumpadEnter') {
    return { type: 'evaluate' };
  }
  if (key === 'Backspace') {
    return { type: 'backspace' };
  }
  if (key === 'Escape' || key === 'Delete') {
    return { type: 'clear' };
  }

  if (DIRECT_APPEND_KEYS.has(key)) {
    return { type: 'append', value: key };
  }

  if (key === 'π' || key === 'Π') {
    return { type: 'append', value: 'π' };
  }

  // Fallback to physical Numpad code when key is localized or differs across OS layouts
  if (code && Object.prototype.hasOwnProperty.call(NUMPAD_CODE_MAP, code)) {
    return NUMPAD_CODE_MAP[code];
  }

  // Scientific function & constant mnemonic letters (sin, cos, tan, ln, log, sqrt, pi, e, ans, ...)
  if (key.length === 1) {
    const lower = key.toLowerCase();
    if (CALC_SCIENTIFIC_MNEMONIC_LETTERS.has(lower)) {
      return { type: 'append', value: lower };
    }
  }

  return null;
}

/**
 * Determines whether a capture-phase keyboard event should be routed to the floating calculator.
 */
export function shouldRouteKeyToCalculator(input: CalculatorKeyRoutingInput): boolean {
  if (!input.calcOpen || input.calcMinimized || !input.calcKeyboardLink) {
    return false;
  }
  if (input.isTextInputActive === true) {
    return false;
  }

  const { event } = input;
  if (!event || event.isComposing || event.defaultPrevented) {
    return false;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }

  // Always yield when event target is inside an editable input / contenteditable / Fabric IText textarea
  if (isTextEditingElement(event.target)) {
    return false;
  }

  const doc: CalcDocumentLike | null =
    input.documentRef !== undefined
      ? input.documentRef
      : typeof document !== 'undefined'
        ? document
        : null;

  // Also check document.activeElement (covers hidden textareas focused by canvas text editors)
  const activeEl = input.activeElement !== undefined ? input.activeElement : doc?.activeElement;
  if (activeEl && activeEl !== event.target && isTextEditingElement(activeEl)) {
    return false;
  }

  // Yield during custom shortcut recording or modal dialogs
  if (doc && typeof doc.querySelector === 'function') {
    if (doc.querySelector('[data-sk-shortcut-recording="true"]')) {
      return false;
    }
    if (
      input.blockWhenDialogOpen !== false &&
      doc.querySelector('[role="dialog"], [role="alertdialog"]')
    ) {
      return false;
    }
  }

  return mapKeyboardEventToCalcAction(event) !== null;
}

/**
 * Deletes the last complete function/constant token (e.g. `sin(`, `log10(`, `Ans`, `pi`)
 * or single character from an expression string.
 */
export function deleteLastCalcToken(expression: string): string {
  if (!expression) return '';
  for (const token of DELETABLE_TOKENS_DESC) {
    if (expression.endsWith(token)) {
      return expression.slice(0, -token.length);
    }
  }
  return expression.slice(0, -1);
}
