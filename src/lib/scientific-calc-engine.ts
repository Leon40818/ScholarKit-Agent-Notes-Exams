/**
 * Safe Zero-Eval Scientific Calculation Engine
 *
 * Pure TypeScript recursive-descent parser & evaluator with zero `eval` / `new Function`
 * usage (100% CSP and offline portable-HTML safe).
 */

export type CalcAngleMode = 'DEG' | 'RAD';

export type CalcErrorCode =
  | 'EMPTY'
  | 'SYNTAX'
  | 'DIV_BY_ZERO'
  | 'DOMAIN'
  | 'OVERFLOW'
  | 'UNBALANCED_PAREN'
  | 'UNKNOWN_TOKEN'
  | 'UNKNOWN_FUNCTION';

export interface CalcSuccessResult {
  ok: true;
  value: number;
  formatted: string;
  normalizedExpression: string;
}

export interface CalcErrorResult {
  ok: false;
  errorCode: CalcErrorCode;
  messageZh: string;
  messageEn: string;
}

export type CalcResult = CalcSuccessResult | CalcErrorResult;

export interface CalcEvalOptions {
  angleMode?: CalcAngleMode;
  ans?: number | null;
  maxSigFigs?: number;
}

export const SUPPORTED_CALC_FUNCTIONS = [
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'ln',
  'log',
  'log10',
  'log2',
  'sqrt',
  'cbrt',
  'abs',
  'exp',
] as const;

export type SupportedCalcFunction = (typeof SUPPORTED_CALC_FUNCTIONS)[number];

const FUNCTION_SET = new Set<string>(SUPPORTED_CALC_FUNCTIONS);

const MAX_EXPRESSION_LENGTH = 512;
const MAX_FACTORIAL_N = 170;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function isCalculatorFunctionName(name: string): name is SupportedCalcFunction {
  return FUNCTION_SET.has(name.toLowerCase());
}

class CalcEvaluationError extends Error {
  readonly errorCode: CalcErrorCode;
  readonly messageZh: string;
  readonly messageEn: string;

  constructor(errorCode: CalcErrorCode, messageZh: string, messageEn: string) {
    super(messageEn);
    this.name = 'CalcEvaluationError';
    this.errorCode = errorCode;
    this.messageZh = messageZh;
    this.messageEn = messageEn;
  }
}

type TokenType =
  | 'NUMBER'
  | 'IDENT'
  | 'PLUS'
  | 'MINUS'
  | 'MUL'
  | 'DIV'
  | 'MOD'
  | 'POW'
  | 'BANG'
  | 'LPAREN'
  | 'RPAREN'
  | 'EOF';

interface Token {
  type: TokenType;
  value: string;
  numericValue?: number;
  position: number;
}

function normalizeInputExpression(raw: string): string {
  return raw
    .replace(/\u00d7/g, '*') // ×
    .replace(/\u00f7/g, '/') // ÷
    .replace(/[\u2212\u2013\u2014]/g, '-') // − – —
    .replace(/\uFF08/g, '(')
    .replace(/\uFF09/g, ')')
    .replace(/\uFF0B/g, '+')
    .replace(/\uFF0D/g, '-')
    .replace(/\uFF0A/g, '*')
    .replace(/\uFF0F/g, '/')
    .replace(/\uFF05/g, '%')
    .replace(/\uFF01/g, '!')
    .replace(/\u3002/g, '.')
    .replace(/\u221a/g, 'sqrt') // √
    .replace(/\u221b/g, 'cbrt') // ∛
    .replace(/\*\*/g, '^')
    .trim();
}

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= '0' && ch <= '9';
}

function isAsciiLetter(ch: string | undefined): boolean {
  if (ch === undefined) return false;
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];

    // Skip whitespace
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }

    // Number literal (supports decimals and scientific notation like 1e-5, 2.5E+4,
    // while keeping `2e` as NUMBER(2) followed by IDENT(e) for implicit multiplication).
    if (isDigit(ch) || (ch === '.' && isDigit(input[i + 1]))) {
      const start = i;
      let hasDot = false;
      while (i < len && (isDigit(input[i]) || input[i] === '.')) {
        if (input[i] === '.') {
          if (hasDot) {
            throw new CalcEvaluationError(
              'SYNTAX',
              '小数点格式错误',
              'Invalid decimal number format',
            );
          }
          hasDot = true;
        }
        i++;
      }

      // Check for scientific exponent: [eE][+-]?\d+
      if (i < len && (input[i] === 'e' || input[i] === 'E')) {
        let expLookahead = i + 1;
        if (
          expLookahead < len &&
          (input[expLookahead] === '+' || input[expLookahead] === '-')
        ) {
          expLookahead++;
        }
        if (expLookahead < len && isDigit(input[expLookahead])) {
          i = expLookahead;
          while (i < len && isDigit(input[i])) {
            i++;
          }
        }
      }

      const rawNum = input.slice(start, i);
      const numericValue = Number(rawNum);
      if (!Number.isFinite(numericValue)) {
        throw new CalcEvaluationError(
          'OVERFLOW',
          '数值超出可表示范围',
          'Numeric literal overflow',
        );
      }
      tokens.push({ type: 'NUMBER', value: rawNum, numericValue, position: start });
      continue;
    }

    // Unicode pi constant as standalone identifier token (allows e.g. `2π`, `πsin(30)`)
    if (ch === 'π' || ch === 'Π') {
      tokens.push({ type: 'IDENT', value: 'pi', position: i });
      i++;
      continue;
    }

    // Identifiers: functions (including log10 / log2) and constants (pi, e, Ans)
    if (isAsciiLetter(ch)) {
      const start = i;
      while (i < len && isAsciiLetter(input[i])) {
        i++;
      }
      let ident = input.slice(start, i);
      const lower = ident.toLowerCase();

      // Special-case log10 / log2 so digits immediately following `log` form the function name
      // while `pi2` or `Ans2` splits into IDENT + NUMBER for implicit multiplication.
      if (lower === 'log') {
        if (input.slice(i, i + 2) === '10' && !isDigit(input[i + 2])) {
          ident = `${ident}10`;
          i += 2;
        } else if (input[i] === '2' && !isDigit(input[i + 1])) {
          ident = `${ident}2`;
          i += 1;
        }
      }

      tokens.push({ type: 'IDENT', value: ident, position: start });
      continue;
    }

    // Operators & parentheses
    switch (ch) {
      case '+':
        tokens.push({ type: 'PLUS', value: ch, position: i++ });
        break;
      case '-':
        tokens.push({ type: 'MINUS', value: ch, position: i++ });
        break;
      case '*':
        tokens.push({ type: 'MUL', value: ch, position: i++ });
        break;
      case '/':
        tokens.push({ type: 'DIV', value: ch, position: i++ });
        break;
      case '%':
        tokens.push({ type: 'MOD', value: ch, position: i++ });
        break;
      case '^':
        tokens.push({ type: 'POW', value: ch, position: i++ });
        break;
      case '!':
        tokens.push({ type: 'BANG', value: ch, position: i++ });
        break;
      case '(':
        tokens.push({ type: 'LPAREN', value: ch, position: i++ });
        break;
      case ')':
        tokens.push({ type: 'RPAREN', value: ch, position: i++ });
        break;
      default:
        throw new CalcEvaluationError(
          'UNKNOWN_TOKEN',
          `不支持的字符「${ch}」`,
          `Unexpected character "${ch}"`,
        );
    }
  }

  tokens.push({ type: 'EOF', value: '', position: len });
  return tokens;
}

function computeFactorial(n: number): number {
  if (!Number.isFinite(n)) {
    throw new CalcEvaluationError('OVERFLOW', '阶乘结果溢出', 'Factorial overflow');
  }
  const rounded = Math.round(n);
  if (Math.abs(n - rounded) > 1e-12 || rounded < 0) {
    throw new CalcEvaluationError(
      'DOMAIN',
      '阶乘仅支持非负整数',
      'Factorial requires a non-negative integer',
    );
  }
  if (rounded > MAX_FACTORIAL_N) {
    throw new CalcEvaluationError(
      'OVERFLOW',
      `阶乘上限为 ${MAX_FACTORIAL_N}!`,
      `Factorial exceeds maximum supported input (${MAX_FACTORIAL_N}!)`,
    );
  }
  let acc = 1;
  for (let k = 2; k <= rounded; k++) {
    acc *= k;
  }
  if (!Number.isFinite(acc)) {
    throw new CalcEvaluationError('OVERFLOW', '阶乘结果溢出', 'Factorial overflow');
  }
  return acc;
}

function clampTrigNearZero(result: number, radians: number): number {
  if (Math.abs(result) < 1e-14 && Math.abs(radians) > 1e-6) {
    return 0;
  }
  return result;
}

function evaluateFunction(name: string, arg: number, angleMode: CalcAngleMode): number {
  const fn = name.toLowerCase();

  if (!Number.isFinite(arg)) {
    throw new CalcEvaluationError('OVERFLOW', '函数参数溢出', 'Function argument overflow');
  }

  switch (fn) {
    case 'sin': {
      const rad = angleMode === 'DEG' ? arg * DEG_TO_RAD : arg;
      return clampTrigNearZero(Math.sin(rad), rad);
    }
    case 'cos': {
      const rad = angleMode === 'DEG' ? arg * DEG_TO_RAD : arg;
      return clampTrigNearZero(Math.cos(rad), rad);
    }
    case 'tan': {
      if (angleMode === 'DEG') {
        const mod180 = ((arg % 180) + 180) % 180;
        if (Math.abs(mod180 - 90) < 1e-12) {
          throw new CalcEvaluationError(
            'DOMAIN',
            '正切函数在 90° + 180°k 处无定义',
            'tan is undefined at 90° + 180°k',
          );
        }
        const rad = arg * DEG_TO_RAD;
        return clampTrigNearZero(Math.tan(rad), rad);
      }
      const cosVal = Math.cos(arg);
      if (Math.abs(cosVal) < 1e-15) {
        throw new CalcEvaluationError(
          'DOMAIN',
          '正切函数在 π/2 + kπ 处无定义',
          'tan is undefined at π/2 + kπ',
        );
      }
      return clampTrigNearZero(Math.tan(arg), arg);
    }
    case 'asin': {
      if (arg < -1 - 1e-12 || arg > 1 + 1e-12) {
        throw new CalcEvaluationError(
          'DOMAIN',
          'asin 定义域为 [-1, 1]',
          'asin domain is [-1, 1]',
        );
      }
      const clamped = Math.max(-1, Math.min(1, arg));
      const res = Math.asin(clamped);
      return angleMode === 'DEG' ? res * RAD_TO_DEG : res;
    }
    case 'acos': {
      if (arg < -1 - 1e-12 || arg > 1 + 1e-12) {
        throw new CalcEvaluationError(
          'DOMAIN',
          'acos 定义域为 [-1, 1]',
          'acos domain is [-1, 1]',
        );
      }
      const clamped = Math.max(-1, Math.min(1, arg));
      const res = Math.acos(clamped);
      return angleMode === 'DEG' ? res * RAD_TO_DEG : res;
    }
    case 'atan': {
      const res = Math.atan(arg);
      return angleMode === 'DEG' ? res * RAD_TO_DEG : res;
    }
    case 'ln': {
      if (arg <= 0) {
        throw new CalcEvaluationError('DOMAIN', '对数参数必须大于 0', 'ln argument must be > 0');
      }
      return Math.log(arg);
    }
    case 'log':
    case 'log10': {
      if (arg <= 0) {
        throw new CalcEvaluationError(
          'DOMAIN',
          '对数参数必须大于 0',
          'log argument must be > 0',
        );
      }
      return Math.log10(arg);
    }
    case 'log2': {
      if (arg <= 0) {
        throw new CalcEvaluationError(
          'DOMAIN',
          '对数参数必须大于 0',
          'log2 argument must be > 0',
        );
      }
      return Math.log2(arg);
    }
    case 'sqrt': {
      if (arg < 0) {
        throw new CalcEvaluationError(
          'DOMAIN',
          '负数无法在实数域开平方',
          'sqrt argument must be >= 0',
        );
      }
      return Math.sqrt(arg);
    }
    case 'cbrt':
      return Math.cbrt(arg);
    case 'abs':
      return Math.abs(arg);
    case 'exp': {
      const res = Math.exp(arg);
      if (!Number.isFinite(res)) {
        throw new CalcEvaluationError('OVERFLOW', '指数运算结果溢出', 'exp result overflow');
      }
      return res;
    }
    default:
      throw new CalcEvaluationError(
        'UNKNOWN_FUNCTION',
        `未知函数「${name}」`,
        `Unknown function "${name}"`,
      );
  }
}

class RecursiveDescentParser {
  private readonly tokens: Token[];
  private cursor = 0;
  private readonly angleMode: CalcAngleMode;
  private readonly ans: number;

  constructor(tokens: Token[], angleMode: CalcAngleMode, ans: number) {
    this.tokens = tokens;
    this.angleMode = angleMode;
    this.ans = ans;
  }

  private peek(): Token {
    return this.tokens[this.cursor] ?? this.tokens[this.tokens.length - 1];
  }

  private consume(): Token {
    const tok = this.peek();
    if (this.cursor < this.tokens.length - 1) {
      this.cursor++;
    }
    return tok;
  }

  parse(): number {
    const value = this.parseAdditive();
    const trailing = this.peek();
    if (trailing.type !== 'EOF') {
      if (trailing.type === 'RPAREN') {
        throw new CalcEvaluationError(
          'UNBALANCED_PAREN',
          '括号不匹配：多余的右括号',
          'Unbalanced parentheses: unexpected ")"',
        );
      }
      throw new CalcEvaluationError(
        'SYNTAX',
        `表达式语法错误（在「${trailing.value}」附近）`,
        `Syntax error near "${trailing.value}"`,
      );
    }
    return value;
  }

  private parseAdditive(): number {
    let left = this.parseMultiplicative();
    while (true) {
      const tok = this.peek();
      if (tok.type === 'PLUS') {
        this.consume();
        left += this.parseMultiplicative();
      } else if (tok.type === 'MINUS') {
        this.consume();
        left -= this.parseMultiplicative();
      } else {
        break;
      }
      this.assertFinite(left);
    }
    return left;
  }

  private parseMultiplicative(): number {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok.type === 'MUL') {
        this.consume();
        left *= this.parseUnary();
      } else if (tok.type === 'DIV') {
        this.consume();
        const right = this.parseUnary();
        if (right === 0) {
          throw new CalcEvaluationError('DIV_BY_ZERO', '除数不能为 0', 'Division by zero');
        }
        left /= right;
      } else if (tok.type === 'MOD') {
        this.consume();
        const right = this.parseUnary();
        if (right === 0) {
          throw new CalcEvaluationError('DIV_BY_ZERO', '取模除数不能为 0', 'Modulo by zero');
        }
        left %= right;
      } else if (this.startsImplicitFactor(tok)) {
        // Implicit multiplication (e.g. `2pi`, `3(4+5)`, `2sin(30)`, `(1+2)(3+4)`, `2sin(30)^2`)
        left *= this.parsePower();
      } else {
        break;
      }
      this.assertFinite(left);
    }
    return left;
  }

  private startsImplicitFactor(tok: Token): boolean {
    if (tok.type === 'LPAREN' || tok.type === 'IDENT') return true;
    if (tok.type === 'NUMBER') {
      const prev = this.cursor > 0 ? this.tokens[this.cursor - 1] : null;
      // Allow `(2)3`, `pi2`, `5!2`, but reject bare adjacent numbers like `1 2` as syntax error
      return prev !== null && prev.type !== 'NUMBER';
    }
    return false;
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok.type === 'PLUS') {
      this.consume();
      return +this.parseUnary();
    }
    if (tok.type === 'MINUS') {
      this.consume();
      return -this.parseUnary();
    }
    return this.parsePower();
  }

  private parsePower(): number {
    const base = this.parsePostfix();
    if (this.peek().type === 'POW') {
      this.consume();
      // Right-associative power with unary exponent support: `2^3^2 = 512`, `2^-3 = 0.125`
      const exponent = this.parseUnary();
      if (base === 0 && exponent < 0) {
        throw new CalcEvaluationError(
          'DIV_BY_ZERO',
          '0 的负指数无定义',
          'Zero cannot be raised to a negative power',
        );
      }
      const res = Math.pow(base, exponent);
      if (Number.isNaN(res)) {
        throw new CalcEvaluationError(
          'DOMAIN',
          '幂运算超出实数定义域',
          'Power operation is outside the real domain',
        );
      }
      this.assertFinite(res);
      return res;
    }
    return base;
  }

  private parsePostfix(): number {
    let val = this.parsePrimary();
    while (this.peek().type === 'BANG') {
      this.consume();
      val = computeFactorial(val);
    }
    return val;
  }

  private parsePrimary(): number {
    const tok = this.peek();

    if (tok.type === 'NUMBER') {
      this.consume();
      return tok.numericValue ?? Number(tok.value);
    }

    if (tok.type === 'LPAREN') {
      this.consume();
      if (this.peek().type === 'RPAREN') {
        throw new CalcEvaluationError('SYNTAX', '括号内不能为空', 'Empty parentheses "()"');
      }
      const inner = this.parseAdditive();
      if (this.peek().type !== 'RPAREN') {
        throw new CalcEvaluationError(
          'UNBALANCED_PAREN',
          '括号不匹配：缺少右括号',
          'Unbalanced parentheses: missing ")"',
        );
      }
      this.consume();
      return inner;
    }

    if (tok.type === 'IDENT') {
      this.consume();
      const lower = tok.value.toLowerCase();

      // Constants & Ans memory
      if (lower === 'pi') return Math.PI;
      if (lower === 'e') return Math.E;
      if (lower === 'ans') return this.ans;

      // Scientific function call
      if (FUNCTION_SET.has(lower)) {
        if (this.peek().type !== 'LPAREN') {
          throw new CalcEvaluationError(
            'SYNTAX',
            `函数 ${lower} 需要使用括号传入参数，例如 ${lower}(...)`,
            `Function "${lower}" requires parentheses, e.g. ${lower}(...)`,
          );
        }
        this.consume(); // '('
        if (this.peek().type === 'RPAREN') {
          throw new CalcEvaluationError(
            'SYNTAX',
            `函数 ${lower}() 缺少参数`,
            `Function "${lower}()" is missing an argument`,
          );
        }
        const arg = this.parseAdditive();
        if (this.peek().type !== 'RPAREN') {
          throw new CalcEvaluationError(
            'UNBALANCED_PAREN',
            `函数 ${lower}(...) 缺少右括号`,
            `Unbalanced parentheses in "${lower}(...)"`,
          );
        }
        this.consume(); // ')'
        const fnRes = evaluateFunction(lower, arg, this.angleMode);
        this.assertFinite(fnRes);
        return fnRes;
      }

      throw new CalcEvaluationError(
        'UNKNOWN_FUNCTION',
        `未知标识符「${tok.value}」`,
        `Unknown identifier "${tok.value}"`,
      );
    }

    if (tok.type === 'EOF') {
      throw new CalcEvaluationError('SYNTAX', '表达式不完整', 'Incomplete expression');
    }

    throw new CalcEvaluationError(
      'SYNTAX',
      `表达式语法错误（在「${tok.value}」附近）`,
      `Unexpected token "${tok.value}"`,
    );
  }

  private assertFinite(val: number): void {
    if (Number.isNaN(val)) {
      throw new CalcEvaluationError('DOMAIN', '运算结果未定义', 'Result is undefined');
    }
    if (!Number.isFinite(val)) {
      throw new CalcEvaluationError('OVERFLOW', '数值溢出', 'Numeric overflow');
    }
  }
}

function cleanFloatingPointValue(raw: number): number {
  if (!Number.isFinite(raw)) return raw;
  if (raw === 0 || Object.is(raw, -0)) return 0;
  // Clean 1-2 ULP IEEE-754 drift (e.g. 0.1+0.2 -> 0.3, sin(30°) -> 0.5, asin(0.5) -> 30)
  // while preserving 14 significant digits of working precision for downstream `Ans` reuse.
  const cleaned = Number(raw.toPrecision(14));
  return Object.is(cleaned, -0) ? 0 : cleaned;
}

/**
 * Formats a finite number with IEEE-754 floating-point noise cleanup,
 * max 12 significant digits (configurable), and automatic scientific notation
 * for `|x| >= 1e12` or `0 < |x| < 1e-6`.
 */
export function formatCalcNumber(value: number, maxSigFigs = 12): string {
  if (!Number.isFinite(value)) return String(value);
  if (value === 0 || Object.is(value, -0)) return '0';

  const sigFigs = Math.max(1, Math.min(15, Math.floor(maxSigFigs)));
  const cleaned = Number(value.toPrecision(sigFigs));
  if (cleaned === 0 || Object.is(cleaned, -0)) return '0';

  const absVal = Math.abs(cleaned);
  if (absVal >= 1e12 || absVal < 1e-6) {
    const expStr = cleaned.toExponential(Math.max(0, sigFigs - 1));
    return expStr.replace(/(\.\d*?[1-9])0+(?=e)/, '$1').replace(/\.0+(?=e)/, '');
  }

  // Within [1e-6, 1e12): render clean non-scientific decimal with trailing zeros stripped.
  const precise = cleaned.toPrecision(sigFigs);
  if (precise.includes('e') || precise.includes('E')) {
    return precise.replace(/(\.\d*?[1-9])0+(?=e)/i, '$1').replace(/\.0+(?=e)/i, '');
  }
  if (precise.includes('.')) {
    return precise.replace(/\.?0+$/, '');
  }
  return precise;
}

/**
 * Safely parses and evaluates a mathematical expression without `eval` or `Function`.
 */
export function evaluateScientificExpression(
  expression: string,
  options: CalcEvalOptions = {},
): CalcResult {
  const normalizedExpression = normalizeInputExpression(expression);
  if (!normalizedExpression) {
    return {
      ok: false,
      errorCode: 'EMPTY',
      messageZh: '请输入算式',
      messageEn: 'Enter an expression',
    };
  }

  if (normalizedExpression.length > MAX_EXPRESSION_LENGTH) {
    return {
      ok: false,
      errorCode: 'SYNTAX',
      messageZh: '算式长度超出限制',
      messageEn: 'Expression exceeds maximum length',
    };
  }

  const angleMode: CalcAngleMode = options.angleMode ?? 'DEG';
  const ans =
    typeof options.ans === 'number' && Number.isFinite(options.ans) ? options.ans : 0;
  const maxSigFigs = options.maxSigFigs ?? 12;

  try {
    const tokens = tokenize(normalizedExpression);
    const parser = new RecursiveDescentParser(tokens, angleMode, ans);
    const rawValue = parser.parse();
    if (Number.isNaN(rawValue)) {
      return {
        ok: false,
        errorCode: 'DOMAIN',
        messageZh: '运算结果未定义',
        messageEn: 'Result is undefined',
      };
    }
    if (!Number.isFinite(rawValue)) {
      return {
        ok: false,
        errorCode: 'OVERFLOW',
        messageZh: '数值溢出',
        messageEn: 'Numeric overflow',
      };
    }

    const value = cleanFloatingPointValue(rawValue);
    const formatted = formatCalcNumber(value, maxSigFigs);
    return {
      ok: true,
      value,
      formatted,
      normalizedExpression,
    };
  } catch (err) {
    if (err instanceof CalcEvaluationError) {
      return {
        ok: false,
        errorCode: err.errorCode,
        messageZh: err.messageZh,
        messageEn: err.messageEn,
      };
    }
    return {
      ok: false,
      errorCode: 'SYNTAX',
      messageZh: '算式语法错误',
      messageEn: 'Syntax error',
    };
  }
}
