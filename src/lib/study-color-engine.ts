import { STUDY_COLORS, type ColorLegendChannel, type StudyColor } from './annotation-colors';

// ─────────────────────────────────────────────────────────────────────────────
// Lightweight LRU Cache (zero external deps, 60fps theme/slider responsiveness)
// ─────────────────────────────────────────────────────────────────────────────

const LRU_MISS = Symbol('lru_miss');

class SimpleLruCache<V> {
  private readonly maxSize: number;
  private readonly map = new Map<string, V>();

  constructor(maxSize = 512) {
    this.maxSize = maxSize;
  }

  get(key: string): V | typeof LRU_MISS {
    if (!this.map.has(key)) return LRU_MISS;
    const val = this.map.get(key) as V;
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  set(key: string, value: V): V {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxSize) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey !== undefined) {
        this.map.delete(oldestKey);
      }
    }
    this.map.set(key, value);
    return value;
  }

  clear(): void {
    this.map.clear();
  }
}

const lruLuminance = new SimpleLruCache<number>(512);
const lruContrast = new SimpleLruCache<number>(1024);
const lruSolveContrast = new SimpleLruCache<string>(1024);
const lruAccentTokens = new SimpleLruCache<Readonly<AccentContrastTokens>>(256);
const lruStudyTokens = new SimpleLruCache<AdaptiveStudyColorResult>(256);

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic sRGB / HSL Color Math & ACV Core Contrast Primitives
// ─────────────────────────────────────────────────────────────────────────────

export interface RgbTuple {
  r: number;
  g: number;
  b: number;
}

export interface HslTuple {
  /** Hue in [0, 360) */
  h: number;
  /** Saturation in [0, 100] */
  s: number;
  /** Lightness in [0, 100] */
  l: number;
}

const FULL_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SHORT_HEX_RE = /^#[0-9a-fA-F]{3}$/;

export function normalizeHex(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (FULL_HEX_RE.test(trimmed)) return trimmed.toUpperCase();
  if (SHORT_HEX_RE.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return undefined;
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function hexToRgb(hex: string): RgbTuple | null {
  const norm = normalizeHex(hex);
  if (!norm) return null;
  const n = Number.parseInt(norm.slice(1), 16);
  return {
    r: (n >> 16) & 0xff,
    g: (n >> 8) & 0xff,
    b: n & 0xff,
  };
}

export function rgbToHex(rgb: RgbTuple): string {
  const part = (v: number) => clampByte(v).toString(16).padStart(2, '0').toUpperCase();
  return `#${part(rgb.r)}${part(rgb.g)}${part(rgb.b)}`;
}

export function interpolateHex(hexA: string, hexB: string, weightB: number): string {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a && !b) return '#000000';
  if (!a) return normalizeHex(hexB) ?? '#000000';
  if (!b) return normalizeHex(hexA) ?? '#000000';
  const t = clamp(weightB, 0, 1);
  const inv = 1 - t;
  return rgbToHex({
    r: a.r * inv + b.r * t,
    g: a.g * inv + b.g * t,
    b: a.b * inv + b.b * t,
  });
}

export function hexToHsl(hex: string): HslTuple {
  const rgb = hexToRgb(hex);
  if (!rgb) return { h: 0, s: 0, l: 0 };
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (delta > 1e-6) {
    s = delta / (1 - Math.abs(2 * l - 1));
    if (max === r) {
      h = ((g - b) / delta) % 6;
    } else if (max === g) {
      h = (b - r) / delta + 2;
    } else {
      h = (r - g) / delta + 4;
    }
    h *= 60;
    if (h < 0) h += 360;
  }

  return {
    h: ((h % 360) + 360) % 360,
    s: clamp(s * 100, 0, 100),
    l: clamp(l * 100, 0, 100),
  };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 100) / 100;
  const lig = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hue < 60) {
    r1 = c;
    g1 = x;
  } else if (hue < 120) {
    r1 = x;
    g1 = c;
  } else if (hue < 180) {
    g1 = c;
    b1 = x;
  } else if (hue < 240) {
    g1 = x;
    b1 = c;
  } else if (hue < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return rgbToHex({
    r: (r1 + m) * 255,
    g: (g1 + m) * 255,
    b: (b1 + m) * 255,
  });
}

export function computeSrgbRelativeLuminance(hex: string): number {
  const norm = normalizeHex(hex);
  if (!norm) return 0.5;
  const hit = lruLuminance.get(norm);
  if (hit !== LRU_MISS) return hit;

  const rgb = hexToRgb(norm);
  if (!rgb) return lruLuminance.set(norm, 0.5);
  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
  return lruLuminance.set(norm, lum);
}

export function computeContrastRatio(hexA: string, hexB: string): number {
  const a = normalizeHex(hexA);
  const b = normalizeHex(hexB);
  if (!a || !b) return 1;
  const cacheKey = a <= b ? `${a}\0${b}` : `${b}\0${a}`;
  const hit = lruContrast.get(cacheKey);
  if (hit !== LRU_MISS) return hit;

  const la = computeSrgbRelativeLuminance(a);
  const lb = computeSrgbRelativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return lruContrast.set(cacheKey, (hi + 0.05) / (lo + 0.05));
}

/**
 * ACV RGB channel spread chroma in [0, 255].
 */
export function computeHexChroma(hexColor: string): number {
  const rgb = hexToRgb(hexColor);
  if (!rgb) return 0;
  return Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b);
}

/**
 * ACV perceptual surface luminance helper in [0, 1] (Rec.601 luma).
 */
export function parseRgbLuminance(hexColor: string): number | null {
  const rgb = hexToRgb(hexColor);
  if (!rgb) return null;
  return (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
}

/**
 * ACV polarity detector: returns true when dark ink (#000000) has >= contrast
 * on `bg` than white ink (#FFFFFF) (i.e. light/paper surface).
 */
export function prefersDarkPanelInk(bgHex: string): boolean {
  return computeContrastRatio(bgHex, '#000000') >= computeContrastRatio(bgHex, '#FFFFFF');
}

/**
 * ACV tinted light detector: true for paper surfaces with warmth/tint or
 * off-white depth (excludes pure neutral near-white `#FAFAFA..#FFFFFF`).
 */
export function isTintedLight(bgHex: string): boolean {
  if (!prefersDarkPanelInk(bgHex)) return false;
  const bgChroma = computeHexChroma(bgHex);
  const bgLum = parseRgbLuminance(bgHex);
  const isNeutralNearWhite = bgChroma <= 6 && bgLum !== null && bgLum > 0.96;
  return !isNeutralNearWhite;
}

/**
 * ACV mid-dark trap detector: dark surfaces whose sRGB relative luminance
 * sits >= 0.045 (e.g. elevated slate/charcoal dark themes) where aggressive
 * white lightening washes out borders and text contrast.
 */
export function isMidDarkTrap(bgHex: string): boolean {
  if (prefersDarkPanelInk(bgHex)) return false;
  return computeSrgbRelativeLuminance(bgHex) >= 0.045;
}

/**
 * ACV 18-step binary-search multi-surface contrast solver.
 * Moves along the shortest sRGB interpolation path from `preferredHex` toward
 * `targetAnchorHex` (or fallback pole) until the worst contrast ratio across
 * all `surfaces[]` meets `minRatio`.
 */
export function solveContrastColor(
  preferredHex: string,
  targetAnchorHex: string,
  surfaces: string | readonly string[],
  minRatio = 4.5,
): string {
  const safePref = normalizeHex(preferredHex);
  const primaryAnchor = normalizeHex(targetAnchorHex) ?? '#FFFFFF';
  if (!safePref) return primaryAnchor;

  const rawList = Array.isArray(surfaces) ? surfaces : [surfaces];
  const surfaceSet = new Set<string>();
  for (let i = 0; i < rawList.length; i++) {
    const norm = normalizeHex(rawList[i]);
    if (norm) surfaceSet.add(norm);
  }
  if (surfaceSet.size === 0) return safePref;

  const surfaceList = Array.from(surfaceSet);
  const sortedKeyPart =
    surfaceList.length > 1 ? surfaceList.slice().sort().join(',') : surfaceList[0];
  const cacheKey = `${safePref}|${primaryAnchor}|${minRatio}|${sortedKeyPart}`;
  const hit = lruSolveContrast.get(cacheKey);
  if (hit !== LRU_MISS) return hit;

  const worstRatio = (hex: string): number => {
    let min = Infinity;
    for (let i = 0; i < surfaceList.length; i++) {
      const r = computeContrastRatio(hex, surfaceList[i]);
      if (r < min) min = r;
    }
    return min;
  };

  if (worstRatio(safePref) >= minRatio) {
    return lruSolveContrast.set(cacheKey, safePref);
  }

  const trySolveToward = (anchorHex: string): string | null => {
    const anchor = normalizeHex(anchorHex);
    if (!anchor) return null;
    if (worstRatio(anchor) < minRatio) return null;
    let lo = 0;
    let hi = 1;
    let best = anchor;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      const cand = interpolateHex(safePref, anchor, mid);
      if (worstRatio(cand) >= minRatio) {
        best = cand;
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return best;
  };

  const primarySolved = trySolveToward(primaryAnchor);
  if (primarySolved) return lruSolveContrast.set(cacheKey, primarySolved);

  const altAnchor = primaryAnchor === '#FFFFFF' ? '#000000' : '#FFFFFF';
  const altSolved = trySolveToward(altAnchor);
  if (altSolved) return lruSolveContrast.set(cacheKey, altSolved);

  const poleResult =
    worstRatio('#FFFFFF') >= worstRatio('#000000') ? '#FFFFFF' : '#000000';
  return lruSolveContrast.set(cacheKey, poleResult);
}

export interface AccentSurfaceContext {
  bg: string;
  fg?: string;
  card?: string;
  surface?: string;
  elevated?: string;
  popoverBg?: string;
  rowBg?: string;
  onAccent?: string;
}

export interface AccentContrastTokens {
  accent: string;
  fg: string;
  border: string;
  knob: string;
  text: string;
  softBg: string;
  onSoft: string;
  lum: number;
}

/**
 * Port of ACV `computeAccentContrastTokens`: derives contrast-guaranteed
 * foreground ink, soft fill, border (>= 3.2:1), on-soft ink (>= 4.8:1), and
 * body-surface accent text (>= 4.5:1) from an accent hex + hosting surfaces.
 */
export function computeAccentContrastTokens(
  accentHex: string,
  panel: AccentSurfaceContext,
): AccentContrastTokens {
  const safeAccent = normalizeHex(accentHex) ?? '#2F5CE0';
  const surfaceBg = normalizeHex(panel.bg) ?? '#FFFFFF';
  const pFg = normalizeHex(panel.fg) ?? '';
  const pCard = normalizeHex(panel.card) ?? '';
  const pSurface = normalizeHex(panel.surface) ?? '';
  const pElevated = normalizeHex(panel.elevated) ?? '';
  const pPopoverBg = normalizeHex(panel.popoverBg) ?? '';
  const pRowBg = normalizeHex(panel.rowBg) ?? '';
  const pOnAccent = normalizeHex(panel.onAccent) ?? '';

  const cacheKey = `${safeAccent}|${surfaceBg}|${pFg}|${pCard}|${pSurface}|${pElevated}|${pPopoverBg}|${pRowBg}|${pOnAccent}`;
  const cached = lruAccentTokens.get(cacheKey);
  if (cached !== LRU_MISS) return { ...cached };

  const lum = computeSrgbRelativeLuminance(safeAccent);
  const whiteContrast = computeContrastRatio(safeAccent, '#FFFFFF');
  const darkContrast = computeContrastRatio(safeAccent, '#111114');
  const fg =
    pOnAccent && computeContrastRatio(pOnAccent, safeAccent) >= 4.5
      ? pOnAccent
      : whiteContrast >= 4.5
        ? '#FFFFFF'
        : darkContrast >= 4.5
          ? '#111114'
          : '#000000';
  const knob = lum > 0.68 ? '#18181B' : '#FFFFFF';

  const paper = prefersDarkPanelInk(surfaceBg);
  const anchor = pFg || (paper ? '#111114' : '#FFFFFF');
  const pole = paper ? '#000000' : '#FFFFFF';
  const surfaceList = [surfaceBg, pCard, pSurface, pElevated, pPopoverBg, pRowBg].filter(Boolean);

  const softBase = pPopoverBg || pCard || pSurface || surfaceBg;
  const softBg = interpolateHex(softBase, safeAccent, paper ? 0.14 : 0.22);
  const border = solveContrastColor(safeAccent, pole, surfaceList, 3.2);

  const onSoftPreferred =
    computeContrastRatio(safeAccent, softBg) >= 4.8
      ? safeAccent
      : interpolateHex(safeAccent, anchor, 0.35);
  const onSoft = solveContrastColor(onSoftPreferred, pole, [softBg, ...surfaceList], 4.8);

  const textSurfaces = [surfaceBg, pCard, pSurface].filter(Boolean);
  const text = solveContrastColor(safeAccent, anchor, textSurfaces, 4.5);

  const frozen = Object.freeze({
    accent: safeAccent,
    fg,
    border,
    knob,
    text,
    softBg,
    onSoft,
    lum,
  });
  lruAccentTokens.set(cacheKey, frozen);
  return { ...frozen };
}

/**
 * Circular hue distance in degrees [0, 180].
 */
export function circularHueDelta(hueA: number, hueB: number): number {
  const diff = Math.abs((((hueA % 360) + 360) % 360) - (((hueB % 360) + 360) % 360));
  return diff > 180 ? 360 - diff : diff;
}

/**
 * Euclidean sRGB distance in [0, ~441.67].
 */
export function computeRgbDistance(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return 0;
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Alpha-composites a foreground hex color over an opaque surface hex.
 */
export function compositeOverSurface(fgHex: string, alpha: number, surfaceHex: string): string {
  return interpolateHex(surfaceHex, fgHex, clamp(alpha, 0, 1));
}

export function hexToRgbaString(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex) ?? { r: 0, g: 0, b: 0 };
  const a = Math.round(clamp(alpha, 0, 1) * 1000) / 1000;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${a})`;
}

/**
 * Guarantees that the quantized 8-bit `#RRGGBB` hex decodes to an HSL hue
 * strictly inside `color`'s immutable hue arc (eliminating 0.1°–0.8° sRGB
 * rounding drift at gamut arc endpoints).
 */
function ensureQuantizedHexInGamut(
  color: StudyColor,
  hex: string,
  sat: number,
  surfaces: readonly string[],
  isLightSurface: boolean,
  minRatio: number,
): string {
  const decoded = hexToHsl(hex);
  if (decoded.s >= 8 && isHueInStudyColorGamut(color, decoded.h)) {
    return hex;
  }
  const spec = STUDY_COLOR_GAMUT_BOUNDS[color];
  const centerHue = (spec.hueStart + spec.hueSpan / 2) % 360;
  const startHue = (spec.hueStart + GAMUT_QUANTIZATION_INSET_DEG) % 360;
  const endHue = (spec.hueStart + spec.hueSpan - GAMUT_QUANTIZATION_INSET_DEG) % 360;
  const nearStart = circularHueDelta(decoded.h, startHue) <= circularHueDelta(decoded.h, endHue);
  const startAnchor = nearStart ? startHue : endHue;
  const worstRatio = (cand: string): number => {
    let min = Infinity;
    for (let i = 0; i < surfaces.length; i++) {
      const r = computeContrastRatio(cand, surfaces[i]);
      if (r < min) min = r;
    }
    return min;
  };
  const safeSat = clamp(Math.max(decoded.s, sat), spec.minSat, spec.maxSat);
  const safeL = clamp(decoded.l, isLightSurface ? 16 : 50, isLightSurface ? 56 : 88);
  for (let step = 1; step <= 8; step++) {
    const t = step / 8;
    const nudgeHue = (startAnchor + (nearStart ? 1 : -1) * t * 4 + 360) % 360;
    const cand = hslToHex(nudgeHue, safeSat, safeL);
    const candHsl = hexToHsl(cand);
    if (isHueInStudyColorGamut(color, candHsl.h) && worstRatio(cand) >= minRatio) {
      return cand;
    }
  }
  const fallbackHex = hslToHex(centerHue, safeSat, safeL);
  if (worstRatio(fallbackHex) >= minRatio) return fallbackHex;
  const pole = isLightSurface ? '#000000' : '#FFFFFF';
  return solveContrastColor(fallbackHex, pole, surfaces, minRatio);
}

/**
 * Hue-preserving HSL lightness solver: shifts only lightness L (preserving hue
 * & chromatic vibrancy) toward dark (paper) or bright (dark surface) until the
 * worst contrast ratio across `surfaces[]` reaches `minRatio`, before ever
 * falling back to sRGB pole interpolation.
 */
function solveGamutContrastHex(
  color: StudyColor,
  hue: number,
  sat: number,
  preferredL: number,
  surfaces: readonly string[],
  isLightSurface: boolean,
  minRatio: number,
  minL: number,
  maxL: number,
): string {
  const worstRatio = (hex: string): number => {
    let min = Infinity;
    for (let i = 0; i < surfaces.length; i++) {
      const r = computeContrastRatio(hex, surfaces[i]);
      if (r < min) min = r;
    }
    return min;
  };

  const initialL = clamp(preferredL, minL, maxL);
  const initialHex = hslToHex(hue, sat, initialL);
  if (worstRatio(initialHex) >= minRatio) {
    return ensureQuantizedHexInGamut(color, initialHex, sat, surfaces, isLightSurface, minRatio);
  }

  // Binary search along L in the high-contrast direction first (keeps exact hue & saturation!)
  const targetL = isLightSurface ? minL : maxL;
  const extremeHex = hslToHex(hue, sat, targetL);
  if (worstRatio(extremeHex) >= minRatio) {
    let lo = 0;
    let hi = 1;
    let bestHex = extremeHex;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      const candL = initialL + (targetL - initialL) * mid;
      const candHex = hslToHex(hue, sat, candL);
      if (worstRatio(candHex) >= minRatio) {
        bestHex = candHex;
        hi = mid;
      } else {
        lo = mid;
      }
    }
    return ensureQuantizedHexInGamut(color, bestHex, sat, surfaces, isLightSurface, minRatio);
  }

  // If even at [minL..maxL] saturation boundary it cannot reach minRatio (extreme mid-gray surface),
  // fall back to ACV 18-step solveContrastColor toward the contrast pole.
  const pole = isLightSurface ? '#000000' : '#FFFFFF';
  const solved = solveContrastColor(extremeHex, pole, surfaces, minRatio);
  return ensureQuantizedHexInGamut(color, solved, sat, surfaces, isLightSurface, minRatio);
}

// ─────────────────────────────────────────────────────────────────────────────
// Immutable 5-Color Study Gamut Bounds & Anti-Collapse Guardrails
// ─────────────────────────────────────────────────────────────────────────────

export interface StudyColorGamutSpec {
  color: StudyColor;
  /** Starting hue angle in degrees; hue arc spans [hueStart, hueStart + hueSpan] mod 360 */
  hueStart: number;
  /** Width of immutable hue arc in degrees */
  hueSpan: number;
  /** Strict saturation floor & ceiling [%] preventing black/white/gray collapse */
  minSat: number;
  maxSat: number;
  /** Light-mode default hueNorm [0, 1] & chromaNorm [0, 1] */
  defaultHueNorm: number;
  defaultChromaNorm: number;
  /** Light & dark base lightness centers for icons/underlines/text */
  lightBaseL: number;
  darkBaseL: number;
  /** Highlight pigment lightness centers (vivid highlighter ink before alpha mix) */
  lightHlL: number;
  darkHlL: number;
}

/**
 * Strict immutable Hue Gamut bounds for all 5 `STUDY_COLORS`:
 * - red:    [340..360 U 0..16]  (span 36deg)
 * - yellow: [32..56]            (span 24deg)
 * - green:  [118..168]          (span 50deg)
 * - blue:   [198..236]          (span 38deg)
 * - purple: [262..302]          (span 40deg)
 */
export const STUDY_COLOR_GAMUT_BOUNDS: Readonly<Record<StudyColor, StudyColorGamutSpec>> = {
  red: {
    color: 'red',
    hueStart: 340,
    hueSpan: 36, // 340..360 U 0..16
    minSat: 42,
    maxSat: 94,
    defaultHueNorm: 0.42, // ~355° crimson-rose
    defaultChromaNorm: 0.66,
    lightBaseL: 44,
    darkBaseL: 70,
    lightHlL: 64,
    darkHlL: 58,
  },
  yellow: {
    color: 'yellow',
    hueStart: 32,
    hueSpan: 24, // 32..56
    minSat: 45,
    maxSat: 95,
    defaultHueNorm: 0.46, // ~43° warm amber-gold
    defaultChromaNorm: 0.72,
    lightBaseL: 38,
    darkBaseL: 70,
    lightHlL: 60,
    darkHlL: 56,
  },
  green: {
    color: 'green',
    hueStart: 118,
    hueSpan: 50, // 118..168
    minSat: 38,
    maxSat: 88,
    defaultHueNorm: 0.64, // ~150° emerald-pine
    defaultChromaNorm: 0.62,
    lightBaseL: 36,
    darkBaseL: 68,
    lightHlL: 58,
    darkHlL: 54,
  },
  blue: {
    color: 'blue',
    hueStart: 198,
    hueSpan: 38, // 198..236
    minSat: 42,
    maxSat: 92,
    defaultHueNorm: 0.56, // ~219° cobalt-azure
    defaultChromaNorm: 0.68,
    lightBaseL: 44,
    darkBaseL: 71,
    lightHlL: 64,
    darkHlL: 58,
  },
  purple: {
    color: 'purple',
    hueStart: 262,
    hueSpan: 40, // 262..302
    minSat: 38,
    maxSat: 90,
    defaultHueNorm: 0.36, // ~276° amethyst-indigo
    defaultChromaNorm: 0.64,
    lightBaseL: 46,
    darkBaseL: 74,
    lightHlL: 65,
    darkHlL: 61,
  },
};

export const HIGHLIGHT_MIX_BOUNDS = {
  light: { min: 0.18, max: 0.38, defaultNorm: 0.52 },
  dark: { min: 0.2, max: 0.38, defaultNorm: 0.48 },
} as const;

export interface StudyColorSlotTuning {
  /** Normalized position [0, 1] inside the color's locked Hue Gamut arc */
  hueNorm?: number;
  /** Normalized saturation [0, 1] inside [minSat, maxSat] */
  chromaNorm?: number;
  /** Normalized highlight mix intensity [0, 1] inside [0.18..0.38] (light) / [0.20..0.38] (dark) */
  intensityNorm?: number;
}

export type StudyColorChannelTuningMap = Partial<Record<StudyColor, StudyColorSlotTuning>>;

export interface StudyColorTuningOverrides {
  flag?: StudyColorChannelTuningMap;
  highlight?: StudyColorChannelTuningMap;
  underline?: StudyColorChannelTuningMap;
}

export interface StudyColorCuratedSwatch {
  id: string;
  label: { zh: string; en: string };
  hueNorm: number;
  chromaNorm: number;
  intensityNorm: number;
}

/**
 * Curated same-gamut micro-tuning presets (4 per color, strictly inside each
 * color's immutable hue arc — zero cross-hue leakage).
 */
export const STUDY_COLOR_CURATED_SWATCHES: Readonly<
  Record<StudyColor, readonly StudyColorCuratedSwatch[]>
> = {
  red: [
    { id: 'rose', label: { zh: '玫瑰红', en: 'Rose Red' }, hueNorm: 0.16, chromaNorm: 0.64, intensityNorm: 0.5 },
    { id: 'crimson', label: { zh: '正红', en: 'True Red' }, hueNorm: 0.44, chromaNorm: 0.76, intensityNorm: 0.55 },
    { id: 'coral', label: { zh: '珊瑚红', en: 'Coral Red' }, hueNorm: 0.72, chromaNorm: 0.72, intensityNorm: 0.55 },
    { id: 'vermilion', label: { zh: '朱砂红', en: 'Vermilion' }, hueNorm: 0.94, chromaNorm: 0.82, intensityNorm: 0.52 },
  ],
  yellow: [
    { id: 'amber', label: { zh: '暖琥珀', en: 'Warm Amber' }, hueNorm: 0.14, chromaNorm: 0.76, intensityNorm: 0.55 },
    { id: 'honey', label: { zh: '蜂蜜金', en: 'Honey Gold' }, hueNorm: 0.44, chromaNorm: 0.74, intensityNorm: 0.56 },
    { id: 'sunflower', label: { zh: '明黄', en: 'Sun Gold' }, hueNorm: 0.72, chromaNorm: 0.82, intensityNorm: 0.6 },
    { id: 'lemon', label: { zh: '柠檬黄', en: 'Lemon' }, hueNorm: 0.96, chromaNorm: 0.78, intensityNorm: 0.62 },
  ],
  green: [
    { id: 'leaf', label: { zh: '苔原绿', en: 'Moss Leaf' }, hueNorm: 0.12, chromaNorm: 0.56, intensityNorm: 0.5 },
    { id: 'pine', label: { zh: '松林绿', en: 'Pine Green' }, hueNorm: 0.44, chromaNorm: 0.64, intensityNorm: 0.52 },
    { id: 'emerald', label: { zh: '翡翠绿', en: 'Emerald' }, hueNorm: 0.7, chromaNorm: 0.74, intensityNorm: 0.54 },
    { id: 'mint', label: { zh: '青玉绿', en: 'Jade Mint' }, hueNorm: 0.94, chromaNorm: 0.68, intensityNorm: 0.52 },
  ],
  blue: [
    { id: 'sky', label: { zh: '晴空蓝', en: 'Sky Blue' }, hueNorm: 0.14, chromaNorm: 0.74, intensityNorm: 0.52 },
    { id: 'azure', label: { zh: '湖水蓝', en: 'Azure' }, hueNorm: 0.44, chromaNorm: 0.72, intensityNorm: 0.52 },
    { id: 'cobalt', label: { zh: '钴蓝', en: 'Cobalt' }, hueNorm: 0.7, chromaNorm: 0.78, intensityNorm: 0.54 },
    { id: 'indigo', label: { zh: '深靛蓝', en: 'Deep Indigo' }, hueNorm: 0.94, chromaNorm: 0.7, intensityNorm: 0.5 },
  ],
  purple: [
    { id: 'iris', label: { zh: '鸢尾紫', en: 'Iris Purple' }, hueNorm: 0.14, chromaNorm: 0.72, intensityNorm: 0.52 },
    { id: 'amethyst', label: { zh: '紫晶', en: 'Amethyst' }, hueNorm: 0.42, chromaNorm: 0.7, intensityNorm: 0.52 },
    { id: 'orchid', label: { zh: '兰花紫', en: 'Orchid' }, hueNorm: 0.72, chromaNorm: 0.68, intensityNorm: 0.54 },
    { id: 'plum', label: { zh: '梅子紫', en: 'Plum' }, hueNorm: 0.94, chromaNorm: 0.66, intensityNorm: 0.54 },
  ],
};

/**
 * Checks whether a hue angle [0, 360) lies strictly within a StudyColor's immutable gamut arc.
 */
export function isHueInStudyColorGamut(color: StudyColor, hueDeg: number): boolean {
  const spec = STUDY_COLOR_GAMUT_BOUNDS[color];
  const h = ((hueDeg % 360) + 360) % 360;
  const offset = (h - spec.hueStart + 360) % 360;
  return offset <= spec.hueSpan + 1e-6;
}

/**
 * Endpoint inset in degrees applied when mapping `hueNorm` [0, 1] into each
 * StudyColor arc so 8-bit sRGB rounding (`hslToHex` -> `hexToHsl`) never drifts
 * outside the strict immutable gamut boundaries.
 */
const GAMUT_QUANTIZATION_INSET_DEG = 1.0;

/**
 * Maps `hueNorm` in [0, 1] into the immutable hue degree angle for `color`,
 * inset safely from both arc endpoints to prevent 8-bit hex rounding drift.
 */
export function studyColorHueFromNorm(color: StudyColor, hueNorm: number): number {
  const spec = STUDY_COLOR_GAMUT_BOUNDS[color];
  const t = clamp(hueNorm, 0, 1);
  const inset = Math.min(GAMUT_QUANTIZATION_INSET_DEG, spec.hueSpan * 0.15);
  const safeSpan = Math.max(1, spec.hueSpan - inset * 2);
  return (spec.hueStart + inset + safeSpan * t) % 360;
}

/**
 * Projects any arbitrary hue angle [0, 360) strictly onto the nearest point
 * inside `color`'s immutable hue arc, returning `hueNorm` in [0, 1].
 */
export function projectHueToStudyColorNorm(color: StudyColor, hueDeg: number): number {
  const spec = STUDY_COLOR_GAMUT_BOUNDS[color];
  const h = ((hueDeg % 360) + 360) % 360;
  const offset = (h - spec.hueStart + 360) % 360;
  if (offset <= spec.hueSpan) {
    return clamp(offset / spec.hueSpan, 0, 1);
  }
  const endHue = (spec.hueStart + spec.hueSpan) % 360;
  const distToStart = circularHueDelta(h, spec.hueStart);
  const distToEnd = circularHueDelta(h, endHue);
  return distToStart <= distToEnd ? 0 : 1;
}

export function studyColorSaturationFromNorm(color: StudyColor, chromaNorm: number): number {
  const spec = STUDY_COLOR_GAMUT_BOUNDS[color];
  return spec.minSat + (spec.maxSat - spec.minSat) * clamp(chromaNorm, 0, 1);
}

/**
 * Clamps and validates a single slot tuning object to strict [0, 1] normalized ranges.
 * Returns `undefined` if no valid fields are present.
 */
export function clampStudyColorTuning(
  color: StudyColor,
  input?: StudyColorSlotTuning | null,
): StudyColorSlotTuning | undefined {
  if (!STUDY_COLOR_GAMUT_BOUNDS[color] || !input || typeof input !== 'object') {
    return undefined;
  }
  const result: StudyColorSlotTuning = {};
  if (typeof input.hueNorm === 'number' && Number.isFinite(input.hueNorm)) {
    result.hueNorm = Math.round(clamp(input.hueNorm, 0, 1) * 1000) / 1000;
  }
  if (typeof input.chromaNorm === 'number' && Number.isFinite(input.chromaNorm)) {
    result.chromaNorm = Math.round(clamp(input.chromaNorm, 0, 1) * 1000) / 1000;
  }
  if (typeof input.intensityNorm === 'number' && Number.isFinite(input.intensityNorm)) {
    result.intensityNorm = Math.round(clamp(input.intensityNorm, 0, 1) * 1000) / 1000;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Sanitizes a full `StudyColorTuningOverrides` object for safe persistence.
 */
export function sanitizeStudyColorTuningOverrides(raw: unknown): StudyColorTuningOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  const out: StudyColorTuningOverrides = {};
  const channels: readonly ColorLegendChannel[] = ['flag', 'highlight', 'underline'];
  for (const ch of channels) {
    const rawCh = record[ch];
    if (!rawCh || typeof rawCh !== 'object' || Array.isArray(rawCh)) continue;
    const chOut: StudyColorChannelTuningMap = {};
    for (const color of STUDY_COLORS) {
      const clamped = clampStudyColorTuning(
        color,
        (rawCh as Record<string, unknown>)[color] as StudyColorSlotTuning | undefined,
      );
      if (clamped) {
        chOut[color] = clamped;
      }
    }
    if (Object.keys(chOut).length > 0) {
      out[ch] = chOut;
    }
  }
  return out;
}

export function hasAnyStudyColorTuning(
  overrides?: StudyColorTuningOverrides | null,
  channel?: ColorLegendChannel,
): boolean {
  if (!overrides) return false;
  if (channel) {
    const chMap = overrides[channel];
    return Boolean(chMap && STUDY_COLORS.some((c) => Boolean(chMap[c])));
  }
  return (
    hasAnyStudyColorTuning(overrides, 'flag') ||
    hasAnyStudyColorTuning(overrides, 'highlight') ||
    hasAnyStudyColorTuning(overrides, 'underline')
  );
}

/**
 * Clamps any external color input (arbitrary hex OR normalized tuning) into
 * `color`'s immutable Hue Gamut, anti-collapse saturation bounds, and WCAG
 * contrast envelope against `themeSurfaces`.
 */
export function clampToStudyColorGamut(
  color: StudyColor,
  input: string | StudyColorSlotTuning,
  themeSurfaces: readonly string[] = ['#FFFFFF'],
  minContrast = 4.5,
): { hex: string; hue: number; sat: number; tuning: Required<StudyColorSlotTuning> } {
  const spec = STUDY_COLOR_GAMUT_BOUNDS[color];
  const primarySurface = normalizeHex(themeSurfaces[0]) ?? '#FFFFFF';
  const isLightSurface = prefersDarkPanelInk(primarySurface);
  const validSurfaces = themeSurfaces
    .map((s) => normalizeHex(s))
    .filter((s): s is string => Boolean(s));
  const surfaces = validSurfaces.length > 0 ? validSurfaces : [primarySurface];

  let hueNorm = spec.defaultHueNorm;
  let chromaNorm = spec.defaultChromaNorm;
  let intensityNorm: number = isLightSurface
    ? HIGHLIGHT_MIX_BOUNDS.light.defaultNorm
    : HIGHLIGHT_MIX_BOUNDS.dark.defaultNorm;
  let preferredL = isLightSurface ? spec.lightBaseL : spec.darkBaseL;

  if (typeof input === 'string') {
    const norm = normalizeHex(input);
    if (norm) {
      const hsl = hexToHsl(norm);
      // Achromatic / near-black / near-white inputs collapse to default gamut center instead of losing hue
      if (hsl.s >= 8 && hsl.l >= 5 && hsl.l <= 95) {
        hueNorm = projectHueToStudyColorNorm(color, hsl.h);
        chromaNorm = clamp((hsl.s - spec.minSat) / (spec.maxSat - spec.minSat), 0, 1);
        preferredL = hsl.l;
      }
    }
  } else if (input && typeof input === 'object') {
    const clamped = clampStudyColorTuning(color, input);
    if (clamped?.hueNorm !== undefined) hueNorm = clamped.hueNorm;
    if (clamped?.chromaNorm !== undefined) chromaNorm = clamped.chromaNorm;
    if (clamped?.intensityNorm !== undefined) intensityNorm = clamped.intensityNorm;
  }

  const hue = studyColorHueFromNorm(color, hueNorm);
  const sat = studyColorSaturationFromNorm(color, chromaNorm);
  const minL = isLightSurface ? 22 : 52;
  const maxL = isLightSurface ? 54 : 84;
  const hex = solveGamutContrastHex(
    color,
    hue,
    sat,
    preferredL,
    surfaces,
    isLightSurface,
    minContrast,
    minL,
    maxL,
  );
  const decodedHue = hexToHsl(hex).h;

  return {
    hex,
    hue: isHueInStudyColorGamut(color, decodedHue) ? decodedHue : hue,
    sat,
    tuning: {
      hueNorm,
      chromaNorm,
      intensityNorm,
    },
  };
}

/**
 * Generates CSS linear-gradient stops across a StudyColor's locked Hue Gamut arc
 * for the inline hue slider track.
 */
export function buildStudyColorHueTrackGradient(
  color: StudyColor,
  isLightSurface: boolean,
  chromaNorm?: number,
): string {
  const spec = STUDY_COLOR_GAMUT_BOUNDS[color];
  const sat = studyColorSaturationFromNorm(color, chromaNorm ?? spec.defaultChromaNorm);
  const lig = isLightSurface ? clamp(spec.lightBaseL + 6, 36, 56) : clamp(spec.darkBaseL - 2, 58, 76);
  const stops: string[] = [];
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const h = studyColorHueFromNorm(color, t);
    stops.push(`${hslToHex(h, sat, lig)} ${Math.round(t * 100)}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Theme-Adaptive 5-Color Study Annotation Engine (All 25 CSS Vars)
// ─────────────────────────────────────────────────────────────────────────────

export interface StudyColorPaletteInput {
  background: string;
  surface: string;
  surfaceSubtle: string;
  foreground: string;
  flagRed?: string;
  flagYellow?: string;
  flagGreen?: string;
  flagBlue?: string;
  flagPurple?: string;
}

export interface ResolvedStudyColorChannelReport {
  flag: string;
  flagSoft: string;
  flagContrast: number;
  highlight: string;
  highlightComposed: string;
  highlightTextContrast: number;
  highlightSurfaceDelta: number;
  underline: string;
  underlineContrast: number;
  foreground: string;
  foregroundContrast: number;
  collisionAvoided: boolean;
  effectiveHue: number;
}

export interface AdaptiveStudyColorResult {
  cssVars: Record<string, string>;
  colors: Record<StudyColor, ResolvedStudyColorChannelReport>;
  isLightSurface: boolean;
}

function getPresetFlagSeed(palette: StudyColorPaletteInput, color: StudyColor): string | undefined {
  switch (color) {
    case 'red':
      return normalizeHex(palette.flagRed);
    case 'yellow':
      return normalizeHex(palette.flagYellow);
    case 'green':
      return normalizeHex(palette.flagGreen);
    case 'blue':
      return normalizeHex(palette.flagBlue);
    case 'purple':
      return normalizeHex(palette.flagPurple);
  }
}

/**
 * Resolves a color's base hue & saturation inside its immutable gamut, honoring
 * user tuning first, then theme preset character (if inside gamut), and finally
 * applying automatic hue/chroma collision avoidance against chromatic surfaces
 * (e.g. Dracula `#282A36` / Rosé Pine `#191724` purple surfaces + purple marks).
 */
function resolveEffectiveGamutTone(
  color: StudyColor,
  tuning: StudyColorSlotTuning | undefined,
  presetSeedHex: string | undefined,
  surfaceHue: number,
  surfaceChroma: number,
  isLightSurface: boolean,
): {
  hue: number;
  sat: number;
  hueNorm: number;
  chromaNorm: number;
  collisionAvoided: boolean;
} {
  const spec = STUDY_COLOR_GAMUT_BOUNDS[color];
  let hueNorm = spec.defaultHueNorm;
  let chromaNorm = spec.defaultChromaNorm;

  // Inherit subtle preset hue character when user hasn't manually overridden and preset lies in gamut
  if (presetSeedHex) {
    const seedHsl = hexToHsl(presetSeedHex);
    if (seedHsl.s >= spec.minSat * 0.7 && isHueInStudyColorGamut(color, seedHsl.h)) {
      const seedHueNorm = projectHueToStudyColorNorm(color, seedHsl.h);
      const seedChromaNorm = clamp(
        (seedHsl.s - spec.minSat) / (spec.maxSat - spec.minSat),
        0.2,
        0.92,
      );
      // Blend preset hue with canonical center to preserve preset harmony while keeping high distinction
      hueNorm = spec.defaultHueNorm * 0.35 + seedHueNorm * 0.65;
      chromaNorm = spec.defaultChromaNorm * 0.4 + seedChromaNorm * 0.6;
    }
  }

  const hasUserHue = tuning?.hueNorm !== undefined;
  const hasUserChroma = tuning?.chromaNorm !== undefined;
  if (hasUserHue) hueNorm = clamp(tuning.hueNorm!, 0, 1);
  if (hasUserChroma) chromaNorm = clamp(tuning.chromaNorm!, 0, 1);

  let hue = studyColorHueFromNorm(color, hueNorm);
  let sat = studyColorSaturationFromNorm(color, chromaNorm);
  let collisionAvoided = false;

  // Background hue collision guard: e.g. Dracula / Catppuccin Mocha / Rosé Pine cool-purple
  // dark surfaces + purple marks, warm parchment + yellow marks, or pine dark surfaces + green marks.
  const hueDist = circularHueDelta(hue, surfaceHue);
  const collisionHueWindow = !isLightSurface && color === 'purple' ? 48 : 35;
  if (surfaceChroma > 10 && hueDist < collisionHueWindow) {
    collisionAvoided = true;
    // Boost vibrancy inside gamut so the mark pops cleanly from the tinted surface
    sat = clamp(sat + (isLightSurface ? 12 : 16), spec.minSat + 10, spec.maxSat);
    // If user didn't lock hue, gently nudge hue away from surfaceHue while staying strictly inside gamut
    if (!hasUserHue) {
      const step = 0.22;
      const candDown = clamp(hueNorm - step, 0.04, 0.96);
      const candUp = clamp(hueNorm + step, 0.04, 0.96);
      const distDown = circularHueDelta(studyColorHueFromNorm(color, candDown), surfaceHue);
      const distUp = circularHueDelta(studyColorHueFromNorm(color, candUp), surfaceHue);
      hueNorm = distUp >= distDown ? candUp : candDown;
      hue = studyColorHueFromNorm(color, hueNorm);
    }
  }

  return { hue, sat, hueNorm, chromaNorm, collisionAvoided };
}

/**
 * Resolves a theme-adaptive highlight `rgba(r,g,b,a)` that simultaneously guarantees:
 * 1) `alpha` stays strictly within safe mix bounds (`light: 0.18..0.38`, `dark: 0.20..0.38`)
 *    — never opaque obscuring text, never invisible transparent;
 * 2) `contrastRatio(palette.foreground, composedHighlightBg) >= 4.5` (on both `surface`
 *    and `surfaceSubtle`, whenever base foreground itself is readable);
 * 3) Clear visual separation from `surface` (never collapses to white/black/background).
 */
function resolveAdaptiveHighlight(
  color: StudyColor,
  hue: number,
  sat: number,
  intensityNorm: number | undefined,
  surface: string,
  surfaceSubtle: string,
  foreground: string,
  isLightSurface: boolean,
  collisionAvoided: boolean,
): {
  rgba: string;
  composed: string;
  textContrast: number;
  surfaceDelta: number;
} {
  const spec = STUDY_COLOR_GAMUT_BOUNDS[color];
  const bounds = isLightSurface ? HIGHLIGHT_MIX_BOUNDS.light : HIGHLIGHT_MIX_BOUNDS.dark;
  const norm = clamp(intensityNorm ?? bounds.defaultNorm, 0, 1);

  let alpha = bounds.min + (bounds.max - bounds.min) * norm;
  if (collisionAvoided) {
    alpha = clamp(alpha + 0.05, bounds.min, bounds.max);
  }

  // Highlight pigment must stay richly chromatic so moderate alpha (0.18..0.38) yields vivid,
  // readable highlighter ink rather than muddy gray wash.
  const hlSat = clamp(Math.max(sat, isLightSurface ? 72 : 68), spec.minSat + 14, spec.maxSat);
  let hlL = isLightSurface ? spec.lightHlL : spec.darkHlL;
  if (collisionAvoided) {
    hlL = isLightSurface ? clamp(hlL - 5, 48, 72) : clamp(hlL + 7, 50, 72);
  }
  // Mid-dark trap protection: slightly deepen pigment on brighter dark surfaces so text contrast stays high
  if (!isLightSurface && isMidDarkTrap(surface)) {
    hlL = clamp(hlL - 4, 42, 66);
  }

  const targetContrast = Math.min(
    4.5,
    Math.max(3.0, Math.min(computeContrastRatio(foreground, surface), computeContrastRatio(foreground, surfaceSubtle)) - 0.05),
  );
  // Whenever base theme passes AA (>= 4.5), enforce strict >= 4.5 on highlighted text!
  const requiredContrast =
    computeContrastRatio(foreground, surface) >= 4.5 ? 4.5 : targetContrast;

  const evalCandidate = (candL: number, candAlpha: number) => {
    const pigment = hslToHex(hue, hlSat, candL);
    const composedSurface = compositeOverSurface(pigment, candAlpha, surface);
    const composedSubtle = compositeOverSurface(pigment, candAlpha, surfaceSubtle);
    const textContrast = computeContrastRatio(foreground, composedSurface);
    const subtleContrast = computeContrastRatio(foreground, composedSubtle);
    const worstTextContrast = Math.min(textContrast, subtleContrast);
    const surfaceDelta = computeRgbDistance(composedSurface, surface);
    return {
      pigment,
      composedSurface,
      textContrast,
      worstTextContrast,
      surfaceDelta,
      alpha: candAlpha,
    };
  };

  let chosen = evalCandidate(hlL, alpha);

  // Step 1: If text contrast over highlight falls below 4.5:1, adjust pigment lightness
  // toward the high-contrast side (lighter on light surfaces, darker on dark surfaces).
  if (chosen.worstTextContrast < requiredContrast) {
    const safeTargetL = isLightSurface ? 82 : 34;
    let lo = 0;
    let hi = 1;
    let best = evalCandidate(safeTargetL, alpha);
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2;
      const tryL = hlL + (safeTargetL - hlL) * mid;
      const ev = evalCandidate(tryL, alpha);
      if (ev.worstTextContrast >= requiredContrast) {
        best = ev;
        hi = mid;
      } else {
        lo = mid;
      }
    }
    chosen = best;
  }

  // Step 2: If still below requiredContrast (e.g. tight custom seed theme), gently lower alpha
  // toward bounds.min while maintaining clear visual delta.
  if (chosen.worstTextContrast < requiredContrast && chosen.alpha > bounds.min) {
    let lo: number = bounds.min;
    let hi: number = chosen.alpha;
    let best = evalCandidate(isLightSurface ? 82 : 34, bounds.min);
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      const ev = evalCandidate(isLightSurface ? 82 : 34, mid);
      if (ev.worstTextContrast >= requiredContrast) {
        best = ev;
        lo = mid;
      } else {
        hi = mid;
      }
    }
    chosen = best;
  }

  // Step 3: Visibility delta floor — ensure highlight is clearly visible against surface
  // (never blends invisibly into background, especially on dark purple/black surfaces).
  const minDelta = 18;
  if (chosen.surfaceDelta < minDelta) {
    const boostAlpha = clamp(Math.max(chosen.alpha, bounds.min + 0.08), bounds.min, bounds.max);
    const boostL = isLightSurface
      ? clamp(spec.lightHlL - 6, 48, 72)
      : clamp(spec.darkHlL + 10, 52, 74);
    const boosted = evalCandidate(boostL, boostAlpha);
    if (boosted.worstTextContrast >= requiredContrast && boosted.surfaceDelta > chosen.surfaceDelta) {
      chosen = boosted;
    }
  }

  return {
    rgba: hexToRgbaString(chosen.pigment, chosen.alpha),
    composed: chosen.composedSurface,
    textContrast: chosen.textContrast,
    surfaceDelta: chosen.surfaceDelta,
  };
}

/**
 * Computes all 25 adaptive 5-color study CSS custom properties
 * (`--flag-{c}`, `--flag-{c}-soft`, `--hl-{c}`, `--sk-ann-{c}`, `--sk-fg-{c}`)
 * from the resolved theme palette + optional user gamut-clamped tuning.
 */
export function resolveAdaptiveStudyColorTokens(
  palette: StudyColorPaletteInput,
  overrides?: StudyColorTuningOverrides | null,
): AdaptiveStudyColorResult {
  const bg = normalizeHex(palette.background) ?? '#FFFFFF';
  const surface = normalizeHex(palette.surface) ?? bg;
  const surfaceSubtle = normalizeHex(palette.surfaceSubtle) ?? surface;
  const foreground =
    normalizeHex(palette.foreground) ?? (prefersDarkPanelInk(surface) ? '#1E2430' : '#E5E9F0');

  const safeOverrides = sanitizeStudyColorTuningOverrides(overrides);
  const cacheKey = JSON.stringify([
    bg,
    surface,
    surfaceSubtle,
    foreground,
    palette.flagRed ?? '',
    palette.flagYellow ?? '',
    palette.flagGreen ?? '',
    palette.flagBlue ?? '',
    palette.flagPurple ?? '',
    safeOverrides,
  ]);
  const hit = lruStudyTokens.get(cacheKey);
  if (hit !== LRU_MISS) return hit;

  const isLightSurface = prefersDarkPanelInk(surface);
  const bgChroma = computeHexChroma(bg);
  const surfChroma = computeHexChroma(surface);
  const surfaceChroma = Math.max(bgChroma, surfChroma);
  const surfaceHue =
    surfChroma >= bgChroma ? hexToHsl(surface).h : hexToHsl(bg).h;
  const midDark = isMidDarkTrap(surface);

  const cssVars: Record<string, string> = {};
  const colors = {} as Record<StudyColor, ResolvedStudyColorChannelReport>;

  for (const color of STUDY_COLORS) {
    const spec = STUDY_COLOR_GAMUT_BOUNDS[color];
    const presetSeed = getPresetFlagSeed(palette, color);

    const flagTuning = safeOverrides.flag?.[color];
    const hlTuning = safeOverrides.highlight?.[color];
    const annTuning = safeOverrides.underline?.[color];

    // 1) FLAG channel (--flag-{c}, --flag-{c}-soft)
    const flagTone = resolveEffectiveGamutTone(
      color,
      flagTuning,
      presetSeed,
      surfaceHue,
      surfaceChroma,
      isLightSurface,
    );
    const flagSoftMix = isLightSurface
      ? flagTone.collisionAvoided
        ? 0.16
        : 0.12
      : flagTone.collisionAvoided
        ? 0.28
        : midDark
          ? 0.2
          : 0.24;
    const flagSoftPigment = hslToHex(
      flagTone.hue,
      clamp(flagTone.sat + 6, spec.minSat, spec.maxSat),
      isLightSurface ? 56 : 62,
    );
    const flagSoft = interpolateHex(surface, flagSoftPigment, flagSoftMix);

    const flagPreferredL = isLightSurface
      ? flagTone.collisionAvoided
        ? spec.lightBaseL - 4
        : spec.lightBaseL
      : flagTone.collisionAvoided
        ? spec.darkBaseL + 6
        : spec.darkBaseL;

    const flagHex = solveGamutContrastHex(
      color,
      flagTone.hue,
      flagTone.sat,
      flagPreferredL,
      [surface, surfaceSubtle, flagSoft],
      isLightSurface,
      4.55,
      isLightSurface ? 20 : 54,
      isLightSurface ? 52 : 86,
    );
    const flagContrast = Math.min(
      computeContrastRatio(flagHex, surface),
      computeContrastRatio(flagHex, flagSoft),
    );

    // 2) HIGHLIGHT channel (--hl-{c})
    const hlTone = resolveEffectiveGamutTone(
      color,
      hlTuning,
      presetSeed,
      surfaceHue,
      surfaceChroma,
      isLightSurface,
    );
    const hlResult = resolveAdaptiveHighlight(
      color,
      hlTone.hue,
      hlTone.sat,
      hlTuning?.intensityNorm,
      surface,
      surfaceSubtle,
      foreground,
      isLightSurface,
      hlTone.collisionAvoided,
    );

    // 3) UNDERLINE / ANNOTATION channel (--sk-ann-{c}) — >= 3.5:1 on [surface, surfaceSubtle]
    const annTone = resolveEffectiveGamutTone(
      color,
      annTuning,
      presetSeed,
      surfaceHue,
      surfaceChroma,
      isLightSurface,
    );
    const annPreferredL = isLightSurface
      ? annTone.collisionAvoided
        ? spec.lightBaseL - 2
        : spec.lightBaseL + 4
      : annTone.collisionAvoided
        ? spec.darkBaseL + 5
        : spec.darkBaseL;
    const annHex = solveGamutContrastHex(
      color,
      annTone.hue,
      clamp(annTone.sat + 6, spec.minSat, spec.maxSat),
      annPreferredL,
      [surface, surfaceSubtle, bg],
      isLightSurface,
      3.55,
      isLightSurface ? 24 : 52,
      isLightSurface ? 58 : 84,
    );
    const underlineContrast = Math.min(
      computeContrastRatio(annHex, surface),
      computeContrastRatio(annHex, surfaceSubtle),
    );

    // 4) RICH-TEXT FOREGROUND channel (--sk-fg-{c}) — >= 4.6:1 on [surface, surfaceSubtle]
    // Follows underline/flag hue tuning so flashcard colored text matches the user's palette seamlessly
    const fgTone = annTuning ? annTone : flagTone;
    const fgPreferredL = isLightSurface ? spec.lightBaseL - 4 : spec.darkBaseL + 4;
    const fgHex = solveGamutContrastHex(
      color,
      fgTone.hue,
      fgTone.sat,
      fgPreferredL,
      [surface, surfaceSubtle],
      isLightSurface,
      4.65,
      isLightSurface ? 18 : 56,
      isLightSurface ? 48 : 88,
    );
    const foregroundContrast = Math.min(
      computeContrastRatio(fgHex, surface),
      computeContrastRatio(fgHex, surfaceSubtle),
    );

    cssVars[`--flag-${color}`] = flagHex;
    cssVars[`--flag-${color}-soft`] = flagSoft;
    cssVars[`--hl-${color}`] = hlResult.rgba;
    cssVars[`--sk-ann-${color}`] = annHex;
    cssVars[`--sk-fg-${color}`] = fgHex;

    colors[color] = {
      flag: flagHex,
      flagSoft,
      flagContrast,
      highlight: hlResult.rgba,
      highlightComposed: hlResult.composed,
      highlightTextContrast: hlResult.textContrast,
      highlightSurfaceDelta: hlResult.surfaceDelta,
      underline: annHex,
      underlineContrast,
      foreground: fgHex,
      foregroundContrast,
      collisionAvoided:
        flagTone.collisionAvoided || hlTone.collisionAvoided || annTone.collisionAvoided,
      effectiveHue: flagTone.hue,
    };
  }

  const result: AdaptiveStudyColorResult = {
    cssVars,
    colors,
    isLightSurface,
  };
  return lruStudyTokens.set(cacheKey, result);
}

// ─────────────────────────────────────────────────────────────────────────────
// ACV-Upgraded Custom Seed Surface Derivation Helper (for appearance.ts)
// ─────────────────────────────────────────────────────────────────────────────

export interface DerivedCustomSurfaceTokens {
  background: string;
  surface: string;
  surfaceSubtle: string;
  muted: string;
  foreground: string;
  mutedForeground: string;
  border: string;
  borderStrong: string;
  codeBg: string;
  codeInlineBg: string;
  diagramBg: string;
  strongFg: string;
  primary: string;
  primaryForeground: string;
  primarySoft: string;
  ring: string;
  codeFg: string;
  semNeutral: string;
  semNeutralSoft: string;
}

/**
 * Derives coherent elevated surfaces, borders, readable inks & primary CTA
 * contrast tokens using ACV's `prefersDarkPanelInk`, `isTintedLight`,
 * `isMidDarkTrap`, `solveContrastColor`, and `computeAccentContrastTokens`.
 */
export function deriveAdaptiveCustomSeedTokens(args: {
  baseBackground: string;
  baseForeground: string;
  basePrimary: string;
  seedBackground?: string;
  seedForeground?: string;
  seedPrimary?: string;
}): DerivedCustomSurfaceTokens {
  const bg = normalizeHex(args.seedBackground) ?? normalizeHex(args.baseBackground) ?? '#F8F9FB';
  const paper = prefersDarkPanelInk(bg);
  const tintedLight = isTintedLight(bg);
  const midDark = isMidDarkTrap(bg);
  const inkPole = paper ? '#000000' : '#FFFFFF';
  const bgLum = parseRgbLuminance(bg) ?? (paper ? 0.96 : 0.12);

  // Foreground seed or contrast-safe base foreground
  let fg = normalizeHex(args.seedForeground) ?? normalizeHex(args.baseForeground) ?? (paper ? '#1B2230' : '#E5E9F0');
  if (!args.seedForeground) {
    if (computeContrastRatio(fg, bg) < 4.5 || prefersDarkPanelInk(fg) === paper) {
      const preferredInk = paper ? '#1B2230' : '#E5E9F0';
      fg = computeContrastRatio(preferredInk, bg) >= 4.5 ? preferredInk : inkPole;
    }
  }

  // ACV-inspired surface elevation ladder (respects tinted paper & mid-dark trap)
  const pickReadable = (cand: string, fallback: string) =>
    args.seedForeground || computeContrastRatio(cand, fg) >= 4.5 ? cand : fallback;

  const surfaceRaw = paper
    ? tintedLight
      ? interpolateHex(bg, '#FFFFFF', 0.52)
      : '#FFFFFF'
    : midDark
      ? interpolateHex(bg, '#FFFFFF', 0.045)
      : interpolateHex(bg, '#FFFFFF', 0.06);
  const surface =
    surfaceRaw === bg
      ? interpolateHex(bg, paper ? '#000000' : '#FFFFFF', 0.03)
      : pickReadable(surfaceRaw, interpolateHex(bg, paper ? '#000000' : '#FFFFFF', 0.03));

  const surfaceSubtleRaw = paper
    ? tintedLight
      ? interpolateHex(bg, fg, 0.05)
      : interpolateHex(bg, '#000000', 0.04)
    : midDark
      ? interpolateHex(bg, '#FFFFFF', 0.085)
      : interpolateHex(bg, '#FFFFFF', 0.105);
  const surfaceSubtle = pickReadable(surfaceSubtleRaw, surface);

  const mutedRaw = paper
    ? tintedLight
      ? interpolateHex(bg, fg, 0.085)
      : interpolateHex(bg, '#000000', 0.07)
    : midDark
      ? interpolateHex(bg, '#FFFFFF', 0.125)
      : interpolateHex(bg, '#FFFFFF', 0.15);
  const muted = pickReadable(mutedRaw, surfaceSubtle);

  // If user didn't lock foreground explicitly, guarantee >= 4.65:1 across all derived surfaces
  if (!args.seedForeground) {
    fg = solveContrastColor(fg, inkPole, [bg, surface, surfaceSubtle], 4.65);
  }

  const mutedForeground = solveContrastColor(
    interpolateHex(fg, bg, paper ? 0.34 : 0.32),
    inkPole,
    [bg, surface, surfaceSubtle],
    4.55,
  );
  const border = interpolateHex(bg, fg, paper ? 0.14 : 0.17);
  const borderStrong = solveContrastColor(
    interpolateHex(bg, fg, paper ? 0.28 : 0.3),
    inkPole,
    [bg, surface],
    2.4,
  );
  const codeBg = paper
    ? interpolateHex(bg, fg, 0.045)
    : bgLum < 0.06
      ? interpolateHex(bg, '#FFFFFF', 0.04)
      : interpolateHex(bg, '#000000', 0.2);
  const codeInlineBg = paper ? surfaceSubtle : interpolateHex(bg, '#FFFFFF', 0.06);
  const diagramBg = paper ? surface : interpolateHex(bg, '#FFFFFF', 0.035);
  const strongFg = paper ? interpolateHex(fg, '#000000', 0.24) : interpolateHex(fg, '#FFFFFF', 0.36);

  const primary = normalizeHex(args.seedPrimary) ?? normalizeHex(args.basePrimary) ?? '#2F5CE0';
  const accentTokens = computeAccentContrastTokens(primary, {
    bg,
    fg,
    card: surface,
    surface: surfaceSubtle,
  });

  const codeFg = solveContrastColor(primary, fg, [codeInlineBg, surface], 4.5);

  return {
    background: bg,
    surface,
    surfaceSubtle,
    muted,
    foreground: fg,
    mutedForeground,
    border,
    borderStrong,
    codeBg,
    codeInlineBg,
    diagramBg,
    strongFg,
    primary,
    primaryForeground: accentTokens.fg,
    primarySoft: accentTokens.softBg,
    ring: primary,
    codeFg,
    semNeutral: mutedForeground,
    semNeutralSoft: surfaceSubtle,
  };
}
