export type ThemeMode = 'light' | 'dark';

export type LightThemePresetId =
  | 'default-light'
  | 'catppuccin-latte'
  | 'everforest-light'
  | 'gruvbox-light'
  | 'solarized-light';

export type DarkThemePresetId =
  | 'nord'
  | 'tokyo-night'
  | 'catppuccin-mocha'
  | 'one-dark-pro'
  | 'dracula'
  | 'everforest-dark'
  | 'gruvbox-dark'
  | 'vesper';

export type ThemePresetId = LightThemePresetId | DarkThemePresetId;

export type BodyFontId =
  | 'modern-sans'
  | 'editorial-serif'
  | 'humanist-sans'
  | 'classic-book'
  | 'system-native';

export type AiFontId = 'follow-body' | 'ai-sans' | 'ai-serif' | 'ai-mono';

export type CodeFontId =
  | 'jetbrains-mono'
  | 'cascadia-code'
  | 'fira-code'
  | 'ibm-plex-mono'
  | 'system-mono';

export type ProseSizeId = 'compact' | 'standard' | 'comfortable' | 'large';
export type AiSizeId = 'compact' | 'standard' | 'comfortable' | 'large';
export type LegacyFontPreset = 'sans' | 'serif';

export interface ThemeSeedOverrides {
  background?: string;
  foreground?: string;
  primary?: string;
}

export interface ThemePalette {
  background: string;
  surface: string;
  surfaceSubtle: string;
  foreground: string;
  muted: string;
  mutedForeground: string;
  border: string;
  borderStrong: string;
  primary: string;
  primaryForeground: string;
  primarySoft: string;
  ring: string;
  codeBg: string;
  codeInlineBg: string;
  codeFg: string;
  diagramBg: string;
  strongFg: string;
  semCore: string;
  semCoreSoft: string;
  semL2: string;
  semL2Soft: string;
  semWarn: string;
  semWarnSoft: string;
  semL4: string;
  semL4Soft: string;
  semOk: string;
  semOkSoft: string;
  semNeutral: string;
  semNeutralSoft: string;
  flagRed: string;
  flagRedSoft: string;
  flagYellow: string;
  flagYellowSoft: string;
  flagGreen: string;
  flagGreenSoft: string;
  flagBlue: string;
  flagBlueSoft: string;
  flagPurple: string;
  flagPurpleSoft: string;
}

export interface ThemePreset {
  id: ThemePresetId;
  mode: ThemeMode;
  name: { en: string; zh: string };
  description: { en: string; zh: string };
  swatches: readonly [string, string, string, string];
  palette: ThemePalette;
}

export interface FontPresetDescriptor<Id extends string> {
  id: Id;
  label: { en: string; zh: string };
  description: { en: string; zh: string };
  stack: string;
}

export interface FontSizeDescriptor<Id extends string> {
  id: Id;
  label: { en: string; zh: string };
  px: number;
  cssValue: string;
}

export interface AppearanceConfig {
  lightThemeId: LightThemePresetId;
  darkThemeId: DarkThemePresetId;
  customSeedsLight: ThemeSeedOverrides;
  customSeedsDark: ThemeSeedOverrides;
  bodyFont: BodyFontId;
  aiFont: AiFontId;
  codeFont: CodeFontId;
  proseSize: ProseSizeId;
  aiSize: AiSizeId;
}

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export const APPEARANCE_STORAGE_KEY = 'scholarkit:appearance:v1';
export const APPEARANCE_CHANGE_EVENT = 'scholarkit:appearance-changed';

export const DEFAULT_LIGHT_THEME_ID: LightThemePresetId = 'default-light';
export const DEFAULT_DARK_THEME_ID: DarkThemePresetId = 'nord';

export const DEFAULT_APPEARANCE_CONFIG: AppearanceConfig = {
  lightThemeId: DEFAULT_LIGHT_THEME_ID,
  darkThemeId: DEFAULT_DARK_THEME_ID,
  customSeedsLight: {},
  customSeedsDark: {},
  bodyFont: 'modern-sans',
  aiFont: 'follow-body',
  codeFont: 'jetbrains-mono',
  proseSize: 'standard',
  aiSize: 'standard',
};

// ─────────────────────────────────────────────────────────────────────────────
// Deterministic sRGB Hex Color Math & WCAG AA Contrast Helpers
// ─────────────────────────────────────────────────────────────────────────────

const FULL_HEX_RE = /^#[0-9a-fA-F]{6}$/;
const SHORT_HEX_RE = /^#[0-9a-fA-F]{3}$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && FULL_HEX_RE.test(value.trim());
}

export function normalizeHexColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (FULL_HEX_RE.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (SHORT_HEX_RE.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return undefined;
}

export function parseHex(hex: string): RgbColor | null {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return null;
  const n = Number.parseInt(normalized.slice(1), 16);
  return {
    r: (n >> 16) & 0xff,
    g: (n >> 8) & 0xff,
    b: n & 0xff,
  };
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function rgbToHex(rgb: RgbColor): string {
  const toPart = (v: number) => clampByte(v).toString(16).padStart(2, '0').toUpperCase();
  return `#${toPart(rgb.r)}${toPart(rgb.g)}${toPart(rgb.b)}`;
}

/**
 * Linearly blends hexA toward hexB by weightB in [0, 1].
 * weightB = 0 returns hexA; weightB = 1 returns hexB.
 */
export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const a = parseHex(hexA);
  const b = parseHex(hexB);
  if (!a && !b) return '#000000';
  if (!a) return normalizeHexColor(hexB) ?? '#000000';
  if (!b) return normalizeHexColor(hexA) ?? '#000000';

  const t = Math.max(0, Math.min(1, Number.isFinite(weightB) ? weightB : 0));
  const inv = 1 - t;
  return rgbToHex({
    r: a.r * inv + b.r * t,
    g: a.g * inv + b.g * t,
    b: a.b * inv + b.b * t,
  });
}

function linearizeChannel(channel8Bit: number): number {
  const s = Math.max(0, Math.min(255, channel8Bit)) / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/**
 * WCAG 2.1 relative luminance in [0, 1].
 */
export function relativeLuminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const r = linearizeChannel(rgb.r);
  const g = linearizeChannel(rgb.g);
  const b = linearizeChannel(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG 2.1 contrast ratio in [1, 21].
 */
export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Selects a readable foreground hex color on top of bgHex, guaranteed >= 4.5:1
 * across the entire 24-bit sRGB gamut (falling back to #000000 / #FFFFFF if
 * soft ink candidates fall below minContrast).
 */
export function pickReadableForeground(
  bgHex: string,
  options?: { dark?: string; light?: string; minContrast?: number },
): string {
  const darkCandidate = normalizeHexColor(options?.dark) ?? '#14181F';
  const lightCandidate = normalizeHexColor(options?.light) ?? '#FFFFFF';
  const minContrast = options?.minContrast ?? 4.5;

  const darkRatio = contrastRatio(bgHex, darkCandidate);
  const lightRatio = contrastRatio(bgHex, lightCandidate);

  if (Math.max(darkRatio, lightRatio) >= minContrast) {
    return lightRatio >= darkRatio ? lightCandidate : darkCandidate;
  }

  const pureBlackRatio = contrastRatio(bgHex, '#000000');
  const pureWhiteRatio = contrastRatio(bgHex, '#FFFFFF');
  return pureWhiteRatio >= pureBlackRatio ? '#FFFFFF' : '#000000';
}

// ─────────────────────────────────────────────────────────────────────────────
// 13 Antigravity-Inspired Theme Presets (5 Light + 8 Dark)
// ─────────────────────────────────────────────────────────────────────────────

export const THEME_PRESETS: readonly ThemePreset[] = [
  // ── Light Presets (5) ──
  {
    id: 'default-light',
    mode: 'light',
    name: { en: 'Quiet Paper', zh: '静谧纸墨' },
    description: {
      en: 'Clean academic paper tones with crisp cobalt accents',
      zh: '纯净学术纸感底色与克制钴蓝主色',
    },
    swatches: ['#F8F9FB', '#FFFFFF', '#2F5CE0', '#1E2430'],
    palette: {
      background: '#F8F9FB',
      surface: '#FFFFFF',
      surfaceSubtle: '#F1F3F7',
      foreground: '#1E2430',
      muted: '#ECEFF5',
      mutedForeground: '#5B6475',
      border: '#E2E6EE',
      borderStrong: '#C9D0DE',
      primary: '#2F5CE0',
      primaryForeground: '#FFFFFF',
      primarySoft: '#EAF0FE',
      ring: '#2F5CE0',
      codeBg: '#F3F5F9',
      codeInlineBg: '#F1F3F7',
      codeFg: '#2F5CE0',
      diagramBg: '#FFFFFF',
      strongFg: '#141923',
      semCore: '#C43B3B',
      semCoreSoft: '#FCEEEE',
      semL2: '#C25D1E',
      semL2Soft: '#FDF1E8',
      semWarn: '#A86A10',
      semWarnSoft: '#FCF5E6',
      semL4: '#1B7B74',
      semL4Soft: '#E8F6F4',
      semOk: '#237A4B',
      semOkSoft: '#E9F6EE',
      semNeutral: '#5B6475',
      semNeutralSoft: '#EFF2F6',
      flagRed: '#CA3A3A',
      flagRedSoft: '#FCEEEE',
      flagYellow: '#AD720F',
      flagYellowSoft: '#FCF5E4',
      flagGreen: '#217A4A',
      flagGreenSoft: '#E8F6EE',
      flagBlue: '#2A5BD7',
      flagBlueSoft: '#EAF0FE',
      flagPurple: '#7B3FC4',
      flagPurpleSoft: '#F3ECFC',
    },
  },
  {
    id: 'catppuccin-latte',
    mode: 'light',
    name: { en: 'Catppuccin Latte', zh: '卡布奇诺浅' },
    description: {
      en: 'Soothing pastel cool-ivory palette with sapphire highlights',
      zh: '柔和冷象牙浅调搭配柔和蓝宝强调色',
    },
    swatches: ['#EFF1F5', '#F8F9FC', '#1E66F5', '#4C4F69'],
    palette: {
      background: '#EFF1F5',
      surface: '#F8F9FC',
      surfaceSubtle: '#E6E9EF',
      foreground: '#4C4F69',
      muted: '#DCE0E8',
      mutedForeground: '#6C6F85',
      border: '#CCD0DA',
      borderStrong: '#BCC0CC',
      primary: '#1E66F5',
      primaryForeground: '#FFFFFF',
      primarySoft: '#DCE7FD',
      ring: '#1E66F5',
      codeBg: '#E6E9EF',
      codeInlineBg: '#E6E9EF',
      codeFg: '#7287FD',
      diagramBg: '#F8F9FC',
      strongFg: '#3B3E56',
      semCore: '#D20F39',
      semCoreSoft: '#F8DFE5',
      semL2: '#D45714',
      semL2Soft: '#F9E7DC',
      semWarn: '#A86E14',
      semWarnSoft: '#F7EEDB',
      semL4: '#179299',
      semL4Soft: '#DDF1F2',
      semOk: '#358823',
      semOkSoft: '#E1F1DD',
      semNeutral: '#6C6F85',
      semNeutralSoft: '#E4E7EE',
      flagRed: '#D20F39',
      flagRedSoft: '#F8DFE5',
      flagYellow: '#B57B14',
      flagYellowSoft: '#F8EED9',
      flagGreen: '#358823',
      flagGreenSoft: '#E1F1DD',
      flagBlue: '#1E66F5',
      flagBlueSoft: '#DCE7FD',
      flagPurple: '#8839EF',
      flagPurpleSoft: '#ECE0FC',
    },
  },
  {
    id: 'everforest-light',
    mode: 'light',
    name: { en: 'Everforest Light', zh: '常青森林浅' },
    description: {
      en: 'Warm parchment background inspired by calm pine forests',
      zh: '温润羊皮纸底色与松林自然系护眼色盘',
    },
    swatches: ['#FDF6E3', '#FFFBF0', '#2B77A3', '#4B565C'],
    palette: {
      background: '#FDF6E3',
      surface: '#FFFBF0',
      surfaceSubtle: '#F4ECD8',
      foreground: '#4B565C',
      muted: '#EFE7D4',
      mutedForeground: '#708089',
      border: '#E0D7C0',
      borderStrong: '#C8BEAA',
      primary: '#2B77A3',
      primaryForeground: '#FFFFFF',
      primarySoft: '#E5F1F6',
      ring: '#2B77A3',
      codeBg: '#F3EAD3',
      codeInlineBg: '#F3EAD3',
      codeFg: '#35A77C',
      diagramBg: '#FFFBF0',
      strongFg: '#384247',
      semCore: '#C64346',
      semCoreSoft: '#F9E5E3',
      semL2: '#C45B26',
      semL2Soft: '#F9E9DF',
      semWarn: '#9E7316',
      semWarnSoft: '#F6EED9',
      semL4: '#2E8D6B',
      semL4Soft: '#E3F2EA',
      semOk: '#5B8426',
      semOkSoft: '#EBF2DF',
      semNeutral: '#708089',
      semNeutralSoft: '#EEE7D5',
      flagRed: '#C64346',
      flagRedSoft: '#F9E5E3',
      flagYellow: '#A67A14',
      flagYellowSoft: '#F7EED8',
      flagGreen: '#5B8426',
      flagGreenSoft: '#EBF2DF',
      flagBlue: '#2B77A3',
      flagBlueSoft: '#E5F1F6',
      flagPurple: '#A65482',
      flagPurpleSoft: '#F4E5EE',
    },
  },
  {
    id: 'gruvbox-light',
    mode: 'light',
    name: { en: 'Gruvbox Material Light', zh: '复古暖纸' },
    description: {
      en: 'Warm sepia paper tones with terracotta and ochre accents',
      zh: '复古暖黄纸张质感搭配赤陶与赭石强调色',
    },
    swatches: ['#F9F5D7', '#FBF8E4', '#AF3A03', '#3C3836'],
    palette: {
      background: '#F9F5D7',
      surface: '#FBF8E4',
      surfaceSubtle: '#F2E5BC',
      foreground: '#3C3836',
      muted: '#EBDBB2',
      mutedForeground: '#665C54',
      border: '#DFD2AA',
      borderStrong: '#C7B88E',
      primary: '#AF3A03',
      primaryForeground: '#FBF8E4',
      primarySoft: '#F4E1CD',
      ring: '#AF3A03',
      codeBg: '#F2E5BC',
      codeInlineBg: '#F2E5BC',
      codeFg: '#B57614',
      diagramBg: '#FBF8E4',
      strongFg: '#282828',
      semCore: '#9D0006',
      semCoreSoft: '#F4DFD5',
      semL2: '#AF3A03',
      semL2Soft: '#F4E1CD',
      semWarn: '#9C650D',
      semWarnSoft: '#F4EAD0',
      semL4: '#3D7856',
      semL4Soft: '#E4EFE3',
      semOk: '#656D0B',
      semOkSoft: '#ECEFD4',
      semNeutral: '#665C54',
      semNeutralSoft: '#ECE2C3',
      flagRed: '#9D0006',
      flagRedSoft: '#F4DFD5',
      flagYellow: '#9C650D',
      flagYellowSoft: '#F4EAD0',
      flagGreen: '#5D6E12',
      flagGreenSoft: '#EBF0D6',
      flagBlue: '#076678',
      flagBlueSoft: '#DCEBEA',
      flagPurple: '#8F3F71',
      flagPurpleSoft: '#F0DFEA',
    },
  },
  {
    id: 'solarized-light',
    mode: 'light',
    name: { en: 'Solarized Light', zh: '日光柔和' },
    description: {
      en: 'Precision warm cream palette balanced for long study sessions',
      zh: '经典日光米白低刺激色盘，适合长时间学术阅读',
    },
    swatches: ['#FDF6E3', '#FFFDF5', '#1D70B8', '#475B62'],
    palette: {
      background: '#FDF6E3',
      surface: '#FFFDF5',
      surfaceSubtle: '#EEE8D5',
      foreground: '#475B62',
      muted: '#EAE3CE',
      mutedForeground: '#657B83',
      border: '#DDD6C1',
      borderStrong: '#C5BFA9',
      primary: '#1D70B8',
      primaryForeground: '#FFFFFF',
      primarySoft: '#E3F0F9',
      ring: '#1D70B8',
      codeBg: '#EEE8D5',
      codeInlineBg: '#EEE8D5',
      codeFg: '#2AA198',
      diagramBg: '#FFFDF5',
      strongFg: '#2F434A',
      semCore: '#C42B28',
      semCoreSoft: '#F9E3DF',
      semL2: '#BE4616',
      semL2Soft: '#F9E6DC',
      semWarn: '#967200',
      semWarnSoft: '#F7EED4',
      semL4: '#1E877F',
      semL4Soft: '#E1F1EE',
      semOk: '#687C00',
      semOkSoft: '#ECEFD6',
      semNeutral: '#657B83',
      semNeutralSoft: '#ECE6D4',
      flagRed: '#C42B28',
      flagRedSoft: '#F9E3DF',
      flagYellow: '#967200',
      flagYellowSoft: '#F7EED4',
      flagGreen: '#687C00',
      flagGreenSoft: '#ECEFD6',
      flagBlue: '#1D70B8',
      flagBlueSoft: '#E3F0F9',
      flagPurple: '#6065B8',
      flagPurpleSoft: '#EAEAF8',
    },
  },

  // ── Dark Presets (8 — Nord is the default dark preset) ──
  {
    id: 'nord',
    mode: 'dark',
    name: { en: 'Nord', zh: '北欧冰蓝' },
    description: {
      en: 'Arctic Polar Night surfaces paired with Nord Frost & Aurora semantics',
      zh: '经典北欧极夜深蓝灰与冰霜极光语义配色',
    },
    swatches: ['#2E3440', '#353C4A', '#88C0D0', '#D8DEE9'],
    palette: {
      background: '#2E3440',
      surface: '#353C4A',
      surfaceSubtle: '#3B4252',
      foreground: '#D8DEE9',
      muted: '#434C5E',
      mutedForeground: '#9AA7BC',
      border: '#434C5E',
      borderStrong: '#4C566A',
      primary: '#88C0D0',
      primaryForeground: '#242933',
      primarySoft: '#364756',
      ring: '#88C0D0',
      codeBg: '#272C36',
      codeInlineBg: '#2B313D',
      codeFg: '#88C0D0',
      diagramBg: '#303744',
      strongFg: '#ECEFF4',
      semCore: '#D87A82',
      semCoreSoft: '#433640',
      semL2: '#D08770',
      semL2Soft: '#463A3B',
      semWarn: '#EBCB8B',
      semWarnSoft: '#46423B',
      semL4: '#8FBCBB',
      semL4Soft: '#35454B',
      semOk: '#A3BE8C',
      semOkSoft: '#39453F',
      semNeutral: '#9AA7BC',
      semNeutralSoft: '#3E4656',
      flagRed: '#D87A82',
      flagRedSoft: '#433640',
      flagYellow: '#EBCB8B',
      flagYellowSoft: '#46423B',
      flagGreen: '#A3BE8C',
      flagGreenSoft: '#39453F',
      flagBlue: '#81A1C1',
      flagBlueSoft: '#384454',
      flagPurple: '#B48EAD',
      flagPurpleSoft: '#423B4B',
    },
  },
  {
    id: 'tokyo-night',
    mode: 'dark',
    name: { en: 'Tokyo Night', zh: '东京暗夜' },
    description: {
      en: 'Deep midnight indigo canvas with luminous electric blue accents',
      zh: '深邃午夜靛蓝底色配清亮霓虹冰蓝强调色',
    },
    swatches: ['#1A1B26', '#212333', '#7AA2F7', '#C0CAF5'],
    palette: {
      background: '#1A1B26',
      surface: '#212333',
      surfaceSubtle: '#282B3E',
      foreground: '#C0CAF5',
      muted: '#2F334B',
      mutedForeground: '#8C97BE',
      border: '#343850',
      borderStrong: '#454B6B',
      primary: '#7AA2F7',
      primaryForeground: '#151722',
      primarySoft: '#28334E',
      ring: '#7AA2F7',
      codeBg: '#161722',
      codeInlineBg: '#1E2030',
      codeFg: '#7DCFFF',
      diagramBg: '#1E2030',
      strongFg: '#DCE4FF',
      semCore: '#F7768E',
      semCoreSoft: '#3B2534',
      semL2: '#FF9E64',
      semL2Soft: '#3C2D2B',
      semWarn: '#E0AF68',
      semWarnSoft: '#383029',
      semL4: '#73DACA',
      semL4Soft: '#23373B',
      semOk: '#9ECE6A',
      semOkSoft: '#2B362A',
      semNeutral: '#8C97BE',
      semNeutralSoft: '#2B2F44',
      flagRed: '#F7768E',
      flagRedSoft: '#3B2534',
      flagYellow: '#E0AF68',
      flagYellowSoft: '#383029',
      flagGreen: '#9ECE6A',
      flagGreenSoft: '#2B362A',
      flagBlue: '#7AA2F7',
      flagBlueSoft: '#28334E',
      flagPurple: '#BB9AF7',
      flagPurpleSoft: '#332C4B',
    },
  },
  {
    id: 'catppuccin-mocha',
    mode: 'dark',
    name: { en: 'Catppuccin Mocha', zh: '卡布奇诺深' },
    description: {
      en: 'Velvety dark slate with soothing pastel blue and teal accents',
      zh: '丝绒深灰紫底色搭配柔粉天蓝与薄荷青点缀',
    },
    swatches: ['#1E1E2E', '#252537', '#89B4FA', '#CDD6F4'],
    palette: {
      background: '#1E1E2E',
      surface: '#252537',
      surfaceSubtle: '#2E2E44',
      foreground: '#CDD6F4',
      muted: '#36364F',
      mutedForeground: '#9BA3C2',
      border: '#3B3C54',
      borderStrong: '#4F516E',
      primary: '#89B4FA',
      primaryForeground: '#181825',
      primarySoft: '#2B3550',
      ring: '#89B4FA',
      codeBg: '#181825',
      codeInlineBg: '#232336',
      codeFg: '#94E2D5',
      diagramBg: '#222234',
      strongFg: '#E6ECFF',
      semCore: '#F38BA8',
      semCoreSoft: '#3D293C',
      semL2: '#FAB387',
      semL2Soft: '#3E3136',
      semWarn: '#F9E2AF',
      semWarnSoft: '#3D3937',
      semL4: '#94E2D5',
      semL4Soft: '#293B40',
      semOk: '#A6E3A1',
      semOkSoft: '#2C3B36',
      semNeutral: '#9BA3C2',
      semNeutralSoft: '#313247',
      flagRed: '#F38BA8',
      flagRedSoft: '#3D293C',
      flagYellow: '#F9E2AF',
      flagYellowSoft: '#3D3937',
      flagGreen: '#A6E3A1',
      flagGreenSoft: '#2C3B36',
      flagBlue: '#89B4FA',
      flagBlueSoft: '#2B3550',
      flagPurple: '#CBA6F7',
      flagPurpleSoft: '#382E4C',
    },
  },
  {
    id: 'one-dark-pro',
    mode: 'dark',
    name: { en: 'One Dark Pro', zh: 'One Dark 经典' },
    description: {
      en: 'Balanced charcoal editor palette with signature sky blue focus',
      zh: '经典碳灰编辑器暗调配标志性天空蓝聚焦色',
    },
    swatches: ['#282C34', '#2F343F', '#61AFEF', '#D4D9E2'],
    palette: {
      background: '#282C34',
      surface: '#2F343F',
      surfaceSubtle: '#363C49',
      foreground: '#D4D9E2',
      muted: '#3D4452',
      mutedForeground: '#939CA8',
      border: '#414858',
      borderStrong: '#525B6F',
      primary: '#61AFEF',
      primaryForeground: '#1E222A',
      primarySoft: '#2D3C4E',
      ring: '#61AFEF',
      codeBg: '#21252B',
      codeInlineBg: '#2A2F38',
      codeFg: '#56B6C2',
      diagramBg: '#2C313B',
      strongFg: '#ECEFF4',
      semCore: '#E06C75',
      semCoreSoft: '#423138',
      semL2: '#D19A66',
      semL2Soft: '#413934',
      semWarn: '#E5C07B',
      semWarnSoft: '#433F36',
      semL4: '#56B6C2',
      semL4Soft: '#2C3E44',
      semOk: '#98C379',
      semOkSoft: '#354036',
      semNeutral: '#939CA8',
      semNeutralSoft: '#393F4C',
      flagRed: '#E06C75',
      flagRedSoft: '#423138',
      flagYellow: '#E5C07B',
      flagYellowSoft: '#433F36',
      flagGreen: '#98C379',
      flagGreenSoft: '#354036',
      flagBlue: '#61AFEF',
      flagBlueSoft: '#2D3C4E',
      flagPurple: '#C678DD',
      flagPurpleSoft: '#3E3249',
    },
  },
  {
    id: 'dracula',
    mode: 'dark',
    name: { en: 'Dracula', zh: '德古拉暗紫' },
    description: {
      en: 'High-clarity nocturnal slate with signature violet and cyan contrast',
      zh: '高清晰夜幕深紫灰搭配经典紫罗兰与青光高亮',
    },
    swatches: ['#282A36', '#303342', '#BD93F9', '#F1F2EC'],
    palette: {
      background: '#282A36',
      surface: '#303342',
      surfaceSubtle: '#383C4F',
      foreground: '#F1F2EC',
      muted: '#3F4358',
      mutedForeground: '#A3ACCB',
      border: '#44475A',
      borderStrong: '#585C75',
      primary: '#BD93F9',
      primaryForeground: '#1E1F29',
      primarySoft: '#3C3554',
      ring: '#BD93F9',
      codeBg: '#21222C',
      codeInlineBg: '#2A2C3B',
      codeFg: '#8BE9FD',
      diagramBg: '#2C2E3C',
      strongFg: '#FFFFFF',
      semCore: '#FF6E6E',
      semCoreSoft: '#47303C',
      semL2: '#FFB86C',
      semL2Soft: '#473D39',
      semWarn: '#F1FA8C',
      semWarnSoft: '#44473A',
      semL4: '#8BE9FD',
      semL4Soft: '#2E434E',
      semOk: '#50FA7B',
      semOkSoft: '#29453B',
      semNeutral: '#A3ACCB',
      semNeutralSoft: '#393C4F',
      flagRed: '#FF6E6E',
      flagRedSoft: '#47303C',
      flagYellow: '#F1FA8C',
      flagYellowSoft: '#44473A',
      flagGreen: '#50FA7B',
      flagGreenSoft: '#29453B',
      flagBlue: '#8BE9FD',
      flagBlueSoft: '#2E434E',
      flagPurple: '#BD93F9',
      flagPurpleSoft: '#3C3554',
    },
  },
  {
    id: 'everforest-dark',
    mode: 'dark',
    name: { en: 'Everforest Dark', zh: '常青森林深' },
    description: {
      en: 'Low-glare forest moss tones with organic sage green highlights',
      zh: '低眩光苔藓深林绿灰搭配柔和鼠尾草绿强调色',
    },
    swatches: ['#2D353B', '#343F44', '#A7C080', '#D3C6AA'],
    palette: {
      background: '#2D353B',
      surface: '#343F44',
      surfaceSubtle: '#3D484D',
      foreground: '#D3C6AA',
      muted: '#424E54',
      mutedForeground: '#9DA9A0',
      border: '#475258',
      borderStrong: '#56635F',
      primary: '#A7C080',
      primaryForeground: '#232A2E',
      primarySoft: '#3A463C',
      ring: '#A7C080',
      codeBg: '#272E33',
      codeInlineBg: '#30393F',
      codeFg: '#83C092',
      diagramBg: '#313B41',
      strongFg: '#EAE1CE',
      semCore: '#E67E80',
      semCoreSoft: '#473A3E',
      semL2: '#E69875',
      semL2Soft: '#473E3C',
      semWarn: '#DBBC7F',
      semWarnSoft: '#45433C',
      semL4: '#83C092',
      semL4Soft: '#354542',
      semOk: '#A7C080',
      semOkSoft: '#3A463C',
      semNeutral: '#9DA9A0',
      semNeutralSoft: '#3D474B',
      flagRed: '#E67E80',
      flagRedSoft: '#473A3E',
      flagYellow: '#DBBC7F',
      flagYellowSoft: '#45433C',
      flagGreen: '#A7C080',
      flagGreenSoft: '#3A463C',
      flagBlue: '#7FBBB3',
      flagBlueSoft: '#354547',
      flagPurple: '#D699B6',
      flagPurpleSoft: '#463C47',
    },
  },
  {
    id: 'gruvbox-dark',
    mode: 'dark',
    name: { en: 'Gruvbox Material Dark', zh: '复古炭木' },
    description: {
      en: 'Warm espresso charcoal surfaces with muted amber gold focus',
      zh: '暖棕炭木暗底色搭配柔和琥珀金强调色',
    },
    swatches: ['#282828', '#32302F', '#D8A657', '#E2D3B1'],
    palette: {
      background: '#282828',
      surface: '#32302F',
      surfaceSubtle: '#3C3836',
      foreground: '#E2D3B1',
      muted: '#46413E',
      mutedForeground: '#A89984',
      border: '#504945',
      borderStrong: '#665C54',
      primary: '#D8A657',
      primaryForeground: '#23201E',
      primarySoft: '#453C2E',
      ring: '#D8A657',
      codeBg: '#1F1E1E',
      codeInlineBg: '#2C2A29',
      codeFg: '#89B482',
      diagramBg: '#2E2C2B',
      strongFg: '#F4E8C9',
      semCore: '#EA6962',
      semCoreSoft: '#463130',
      semL2: '#E78A4E',
      semL2Soft: '#46372D',
      semWarn: '#D8A657',
      semWarnSoft: '#453C2E',
      semL4: '#89B482',
      semL4Soft: '#343D33',
      semOk: '#A9B665',
      semOkSoft: '#3B3E2E',
      semNeutral: '#A89984',
      semNeutralSoft: '#3D3936',
      flagRed: '#EA6962',
      flagRedSoft: '#463130',
      flagYellow: '#D8A657',
      flagYellowSoft: '#453C2E',
      flagGreen: '#A9B665',
      flagGreenSoft: '#3B3E2E',
      flagBlue: '#7DAEA3',
      flagBlueSoft: '#323D3B',
      flagPurple: '#D3869B',
      flagPurpleSoft: '#43343A',
    },
  },
  {
    id: 'vesper',
    mode: 'dark',
    name: { en: 'Vesper', zh: '暮色琥珀' },
    description: {
      en: 'Minimalist deep obsidian workspace with warm peach amber accents',
      zh: '极简深邃黑曜石工作台配温润暮光琥珀高亮',
    },
    swatches: ['#141416', '#1C1C20', '#FFC799', '#E4E4E7'],
    palette: {
      background: '#141416',
      surface: '#1C1C20',
      surfaceSubtle: '#242429',
      foreground: '#E4E4E7',
      muted: '#2B2B32',
      mutedForeground: '#9E9EA8',
      border: '#303038',
      borderStrong: '#42424D',
      primary: '#FFC799',
      primaryForeground: '#161412',
      primarySoft: '#382D24',
      ring: '#FFC799',
      codeBg: '#101012',
      codeInlineBg: '#1B1B1F',
      codeFg: '#99FFE4',
      diagramBg: '#19191D',
      strongFg: '#FAFAFA',
      semCore: '#FF8080',
      semCoreSoft: '#362124',
      semL2: '#FFA87A',
      semL2Soft: '#382822',
      semWarn: '#FFC799',
      semWarnSoft: '#382D24',
      semL4: '#99FFE4',
      semL4Soft: '#1E3330',
      semOk: '#8EE6A8',
      semOkSoft: '#1E3226',
      semNeutral: '#9E9EA8',
      semNeutralSoft: '#28282F',
      flagRed: '#FF8080',
      flagRedSoft: '#362124',
      flagYellow: '#FFC799',
      flagYellowSoft: '#382D24',
      flagGreen: '#8EE6A8',
      flagGreenSoft: '#1E3226',
      flagBlue: '#93C5FD',
      flagBlueSoft: '#1F2A3A',
      flagPurple: '#C4B5FD',
      flagPurpleSoft: '#2B253A',
    },
  },
] as const;

export const LIGHT_THEME_PRESETS: readonly ThemePreset[] = THEME_PRESETS.filter(
  (p) => p.mode === 'light',
);

export const DARK_THEME_PRESETS: readonly ThemePreset[] = THEME_PRESETS.filter(
  (p) => p.mode === 'dark',
);

const THEME_PRESET_MAP = new Map<string, ThemePreset>(
  THEME_PRESETS.map((preset) => [preset.id, preset]),
);

export function getThemePreset(id: string): ThemePreset | undefined {
  return THEME_PRESET_MAP.get(id);
}

export function getThemePresetsByMode(mode: ThemeMode): readonly ThemePreset[] {
  return mode === 'dark' ? DARK_THEME_PRESETS : LIGHT_THEME_PRESETS;
}

export function isLightThemePresetId(value: unknown): value is LightThemePresetId {
  if (typeof value !== 'string') return false;
  const preset = THEME_PRESET_MAP.get(value);
  return preset?.mode === 'light';
}

export function isDarkThemePresetId(value: unknown): value is DarkThemePresetId {
  if (typeof value !== 'string') return false;
  const preset = THEME_PRESET_MAP.get(value);
  return preset?.mode === 'dark';
}

// ─────────────────────────────────────────────────────────────────────────────
// 3-Domain Local-First Typography Presets (Zero External CDN Fonts)
// ─────────────────────────────────────────────────────────────────────────────

export const BODY_FONT_PRESETS: readonly FontPresetDescriptor<BodyFontId>[] = [
  {
    id: 'modern-sans',
    label: { en: 'Modern Sans', zh: '现代无衬线' },
    description: {
      en: 'Crisp geometric sans-serif tuned for technical notes & tables',
      zh: '清晰几何无衬线，兼顾英文术语与中文知识卡阅读',
    },
    stack:
      '"Inter", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif',
  },
  {
    id: 'editorial-serif',
    label: { en: 'Editorial Serif', zh: '学术衬线' },
    description: {
      en: 'Journal-grade serif pairing for deep reading & proofs',
      zh: '论文期刊风衬线组合，适合长文精读与概念推导',
    },
    stack:
      '"Source Serif 4", "Newsreader", "Noto Serif SC", "Songti SC", "STSong", Georgia, serif',
  },
  {
    id: 'humanist-sans',
    label: { en: 'Humanist Sans', zh: '人文黑体' },
    description: {
      en: 'Warm humanist proportions with relaxed horizontal rhythm',
      zh: '柔和人文黑体比例，长时间复习不易视觉疲劳',
    },
    stack:
      '"IBM Plex Sans", "Plus Jakarta Sans", "HarmonyOS Sans SC", "PingFang SC", "Segoe UI", "Microsoft YaHei UI", sans-serif',
  },
  {
    id: 'classic-book',
    label: { en: 'Classic Book', zh: '典籍宋体' },
    description: {
      en: 'Traditional book typography with refined serif strokes',
      zh: '经典纸质教材与典籍排版气质',
    },
    stack:
      '"Literata", "Charter", "Palatino Linotype", "Noto Serif SC", "Songti SC", "SimSun", Georgia, serif',
  },
  {
    id: 'system-native',
    label: { en: 'System Native', zh: '系统原生' },
    description: {
      en: 'Zero-latency operating system UI font stack',
      zh: '零额外字形开销的操作系统原生字体栈',
    },
    stack:
      'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", sans-serif',
  },
] as const;

export const AI_FONT_PRESETS: readonly FontPresetDescriptor<AiFontId>[] = [
  {
    id: 'follow-body',
    label: { en: 'Follow Body', zh: '跟随正文' },
    description: {
      en: 'Inherits the active study body font automatically',
      zh: '自动继承当前课程正文字体栈',
    },
    stack: '',
  },
  {
    id: 'ai-sans',
    label: { en: 'Clean Sans', zh: '清爽无衬线' },
    description: {
      en: 'Compact conversational sans-serif for dense Q&A threads',
      zh: '紧凑清晰的对话无衬线，适合高密度追问',
    },
    stack:
      '"Inter", "Segoe UI", "PingFang SC", "Noto Sans SC", "Microsoft YaHei UI", system-ui, sans-serif',
  },
  {
    id: 'ai-serif',
    label: { en: 'Reading Serif', zh: '阅读衬线' },
    description: {
      en: 'Book-like serif styling for long-form AI explanations',
      zh: '类书刊衬线风格，适合阅读长段推理与解析',
    },
    stack: '"Source Serif 4", Georgia, "Noto Serif SC", "Songti SC", serif',
  },
  {
    id: 'ai-mono',
    label: { en: 'Technical Mono', zh: '技术等宽' },
    description: {
      en: 'Terminal-inspired monospace ideal for traces & SQL audits',
      zh: '终端风等宽字体，适合算法追踪与 SQL/代码分析',
    },
    stack:
      '"JetBrains Mono", "Cascadia Code", "SF Mono", Consolas, "Noto Sans Mono CJK SC", ui-monospace, monospace',
  },
] as const;

export const CODE_FONT_PRESETS: readonly FontPresetDescriptor<CodeFontId>[] = [
  {
    id: 'jetbrains-mono',
    label: { en: 'JetBrains Mono', zh: 'JetBrains Mono' },
    description: {
      en: 'High x-height developer monospace with crisp symbol separation',
      zh: '高 x-height 开发等宽字体，符号区分度极佳',
    },
    stack:
      '"JetBrains Mono", "Cascadia Code", "Fira Code", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  {
    id: 'cascadia-code',
    label: { en: 'Cascadia Code', zh: 'Cascadia Code' },
    description: {
      en: 'Modern Windows Terminal monospace with friendly curves',
      zh: 'Windows Terminal 原生现代等宽字体',
    },
    stack: '"Cascadia Code", "Cascadia Mono", Consolas, "SF Mono", ui-monospace, monospace',
  },
  {
    id: 'fira-code',
    label: { en: 'Fira Code', zh: 'Fira Code' },
    description: {
      en: 'Classic technical monospace optimized for code blocks',
      zh: '经典技术文档等宽字体',
    },
    stack: '"Fira Code", "JetBrains Mono", "SF Mono", Menlo, Consolas, ui-monospace, monospace',
  },
  {
    id: 'ibm-plex-mono',
    label: { en: 'IBM Plex Mono', zh: 'IBM Plex Mono' },
    description: {
      en: 'Architectural neo-grotesque monospace with strong clarity',
      zh: '硬朗工整的工程等宽字形',
    },
    stack: '"IBM Plex Mono", "SF Mono", Menlo, Consolas, ui-monospace, monospace',
  },
  {
    id: 'system-mono',
    label: { en: 'System Mono', zh: '系统等宽' },
    description: {
      en: 'Native platform monospace fallback stack',
      zh: '操作系统默认等宽字体',
    },
    stack:
      'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
  },
] as const;

export const PROSE_SIZE_PRESETS: readonly FontSizeDescriptor<ProseSizeId>[] = [
  { id: 'compact', label: { en: 'Compact', zh: '紧凑' }, px: 14.5, cssValue: '14.5px' },
  { id: 'standard', label: { en: 'Standard', zh: '标准' }, px: 15.5, cssValue: '15.5px' },
  { id: 'comfortable', label: { en: 'Comfortable', zh: '舒适' }, px: 16.5, cssValue: '16.5px' },
  { id: 'large', label: { en: 'Large', zh: '大号' }, px: 18, cssValue: '18px' },
] as const;

export const AI_SIZE_PRESETS: readonly FontSizeDescriptor<AiSizeId>[] = [
  { id: 'compact', label: { en: 'Compact', zh: '紧凑' }, px: 13, cssValue: '13px' },
  { id: 'standard', label: { en: 'Standard', zh: '标准' }, px: 14, cssValue: '14px' },
  { id: 'comfortable', label: { en: 'Comfortable', zh: '舒适' }, px: 15, cssValue: '15px' },
  { id: 'large', label: { en: 'Large', zh: '大号' }, px: 16, cssValue: '16px' },
] as const;

const BODY_FONT_MAP = new Map(BODY_FONT_PRESETS.map((item) => [item.id, item]));
const AI_FONT_MAP = new Map(AI_FONT_PRESETS.map((item) => [item.id, item]));
const CODE_FONT_MAP = new Map(CODE_FONT_PRESETS.map((item) => [item.id, item]));
const PROSE_SIZE_MAP = new Map(PROSE_SIZE_PRESETS.map((item) => [item.id, item]));
const AI_SIZE_MAP = new Map(AI_SIZE_PRESETS.map((item) => [item.id, item]));

export function isBodyFontId(value: unknown): value is BodyFontId {
  return typeof value === 'string' && BODY_FONT_MAP.has(value as BodyFontId);
}

export function isAiFontId(value: unknown): value is AiFontId {
  return typeof value === 'string' && AI_FONT_MAP.has(value as AiFontId);
}

export function isCodeFontId(value: unknown): value is CodeFontId {
  return typeof value === 'string' && CODE_FONT_MAP.has(value as CodeFontId);
}

export function isProseSizeId(value: unknown): value is ProseSizeId {
  return typeof value === 'string' && PROSE_SIZE_MAP.has(value as ProseSizeId);
}

export function isAiSizeId(value: unknown): value is AiSizeId {
  return typeof value === 'string' && AI_SIZE_MAP.has(value as AiSizeId);
}

export function legacyFontPresetToBodyFont(preset: LegacyFontPreset): BodyFontId {
  return preset === 'serif' ? 'editorial-serif' : 'modern-sans';
}

export function bodyFontToLegacyFontPreset(bodyFont: BodyFontId): LegacyFontPreset {
  return bodyFont === 'editorial-serif' || bodyFont === 'classic-book' ? 'serif' : 'sans';
}

export function resolveBodyFontStack(bodyFont: BodyFontId): string {
  return (BODY_FONT_MAP.get(bodyFont) ?? BODY_FONT_PRESETS[0]).stack;
}

export function resolveAiFontStack(aiFont: AiFontId, bodyFont: BodyFontId): string {
  if (aiFont === 'follow-body') {
    return resolveBodyFontStack(bodyFont);
  }
  const preset = AI_FONT_MAP.get(aiFont);
  if (!preset || !preset.stack) {
    return resolveBodyFontStack(bodyFont);
  }
  return preset.stack;
}

export function resolveCodeFontStack(codeFont: CodeFontId): string {
  return (CODE_FONT_MAP.get(codeFont) ?? CODE_FONT_PRESETS[0]).stack;
}

export function resolveProseSizeCss(proseSize: ProseSizeId): string {
  return (PROSE_SIZE_MAP.get(proseSize) ?? PROSE_SIZE_PRESETS[1]).cssValue;
}

export function resolveAiSizeCss(aiSize: AiSizeId): string {
  return (AI_SIZE_MAP.get(aiSize) ?? AI_SIZE_PRESETS[1]).cssValue;
}

// ─────────────────────────────────────────────────────────────────────────────
// Config Normalization, Persistence & Token Resolution
// ─────────────────────────────────────────────────────────────────────────────

export function sanitizeSeedOverrides(raw: unknown): ThemeSeedOverrides {
  if (!raw || typeof raw !== 'object') return {};
  const record = raw as Record<string, unknown>;
  const result: ThemeSeedOverrides = {};
  const bg = normalizeHexColor(record.background);
  const fg = normalizeHexColor(record.foreground);
  const pri = normalizeHexColor(record.primary);
  if (bg) result.background = bg;
  if (fg) result.foreground = fg;
  if (pri) result.primary = pri;
  return result;
}

export function normalizeAppearanceConfig(
  raw?: Partial<AppearanceConfig> | null,
  legacyFontPreset?: LegacyFontPreset,
): AppearanceConfig {
  const defaultBodyFont = legacyFontPreset
    ? legacyFontPresetToBodyFont(legacyFontPreset)
    : DEFAULT_APPEARANCE_CONFIG.bodyFont;

  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_APPEARANCE_CONFIG,
      bodyFont: defaultBodyFont,
      customSeedsLight: {},
      customSeedsDark: {},
    };
  }

  return {
    lightThemeId: isLightThemePresetId(raw.lightThemeId)
      ? raw.lightThemeId
      : DEFAULT_LIGHT_THEME_ID,
    darkThemeId: isDarkThemePresetId(raw.darkThemeId)
      ? raw.darkThemeId
      : DEFAULT_DARK_THEME_ID,
    customSeedsLight: sanitizeSeedOverrides(raw.customSeedsLight),
    customSeedsDark: sanitizeSeedOverrides(raw.customSeedsDark),
    bodyFont: isBodyFontId(raw.bodyFont) ? raw.bodyFont : defaultBodyFont,
    aiFont: isAiFontId(raw.aiFont) ? raw.aiFont : DEFAULT_APPEARANCE_CONFIG.aiFont,
    codeFont: isCodeFontId(raw.codeFont) ? raw.codeFont : DEFAULT_APPEARANCE_CONFIG.codeFont,
    proseSize: isProseSizeId(raw.proseSize) ? raw.proseSize : DEFAULT_APPEARANCE_CONFIG.proseSize,
    aiSize: isAiSizeId(raw.aiSize) ? raw.aiSize : DEFAULT_APPEARANCE_CONFIG.aiSize,
  };
}

function getBrowserStorage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // ignore unavailable storage
  }
  return null;
}

function dispatchAppearanceChanged(config: AppearanceConfig): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    if (typeof CustomEvent === 'function') {
      window.dispatchEvent(
        new CustomEvent<{ config: AppearanceConfig }>(APPEARANCE_CHANGE_EVENT, {
          detail: { config },
        }),
      );
    } else {
      window.dispatchEvent(new Event(APPEARANCE_CHANGE_EVENT));
    }
  } catch {
    // ignore non-DOM environments
  }
}

export function loadAppearanceConfig(legacyFontPreset?: LegacyFontPreset): AppearanceConfig {
  const storage = getBrowserStorage();
  if (!storage) {
    return normalizeAppearanceConfig(null, legacyFontPreset);
  }
  try {
    const raw = storage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) {
      return normalizeAppearanceConfig(null, legacyFontPreset);
    }
    const parsed = JSON.parse(raw) as Partial<AppearanceConfig>;
    return normalizeAppearanceConfig(parsed, legacyFontPreset);
  } catch {
    return normalizeAppearanceConfig(null, legacyFontPreset);
  }
}

export function saveAppearanceConfig(config: AppearanceConfig): AppearanceConfig {
  const normalized = normalizeAppearanceConfig(config);
  const storage = getBrowserStorage();
  if (storage) {
    try {
      storage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore quota errors
    }
  }
  dispatchAppearanceChanged(normalized);
  return normalized;
}

export function resetAppearanceConfig(): AppearanceConfig {
  const storage = getBrowserStorage();
  if (storage) {
    try {
      storage.removeItem(APPEARANCE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  const fresh = normalizeAppearanceConfig(DEFAULT_APPEARANCE_CONFIG);
  dispatchAppearanceChanged(fresh);
  return fresh;
}

export function getActiveThemePreset(mode: ThemeMode, config: AppearanceConfig): ThemePreset {
  const targetId = mode === 'dark' ? config.darkThemeId : config.lightThemeId;
  const fallbackId = mode === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID;
  const found = THEME_PRESET_MAP.get(targetId);
  if (found && found.mode === mode) return found;
  return THEME_PRESET_MAP.get(fallbackId) ?? THEME_PRESETS[0];
}

export function hasCustomSeeds(seeds?: ThemeSeedOverrides | null): boolean {
  if (!seeds) return false;
  return Boolean(
    normalizeHexColor(seeds.background) ||
      normalizeHexColor(seeds.foreground) ||
      normalizeHexColor(seeds.primary),
  );
}

/**
 * Resolves the active ThemePalette for a given mode & AppearanceConfig,
 * deterministically deriving elevated surfaces, subtle fills, borders,
 * muted foreground, primarySoft, and >=4.5:1 primaryForeground whenever
 * custom seeds are set.
 */
export function resolveThemePalette(mode: ThemeMode, config: AppearanceConfig): ThemePalette {
  const preset = getActiveThemePreset(mode, config);
  const base = { ...preset.palette };
  const seeds = sanitizeSeedOverrides(
    mode === 'dark' ? config.customSeedsDark : config.customSeedsLight,
  );

  if (!seeds.background && !seeds.foreground && !seeds.primary) {
    return base;
  }

  let bg = seeds.background ?? base.background;
  let fg = seeds.foreground ?? base.foreground;
  const isDarkSurface = relativeLuminance(bg) < 0.25;

  if (seeds.background) {
    const surface = isDarkSurface
      ? mixHex(bg, '#FFFFFF', 0.055)
      : mixHex(bg, '#FFFFFF', 0.65);
    const surfaceSubtle = isDarkSurface
      ? mixHex(bg, '#FFFFFF', 0.1)
      : mixHex(bg, '#000000', 0.045);
    const muted = isDarkSurface
      ? mixHex(bg, '#FFFFFF', 0.14)
      : mixHex(bg, '#000000', 0.075);

    if (!seeds.foreground) {
      const minBgContrast = Math.min(contrastRatio(fg, bg), contrastRatio(fg, surface));
      if (minBgContrast < 4.5) {
        fg = pickReadableForeground(bg, { dark: '#1B2230', light: '#E5E9F0' });
      }
    }

    base.background = bg;
    base.surface = surface;
    base.surfaceSubtle = surfaceSubtle;
    base.muted = muted;
    base.border = isDarkSurface ? mixHex(bg, fg, 0.17) : mixHex(bg, fg, 0.14);
    base.borderStrong = isDarkSurface ? mixHex(bg, fg, 0.28) : mixHex(bg, fg, 0.26);
    base.codeBg = isDarkSurface ? mixHex(bg, '#000000', 0.2) : mixHex(bg, fg, 0.05);
    base.codeInlineBg = isDarkSurface ? mixHex(bg, '#FFFFFF', 0.06) : surfaceSubtle;
    base.diagramBg = isDarkSurface ? mixHex(bg, '#FFFFFF', 0.03) : surface;
  }

  if (seeds.foreground || seeds.background) {
    base.foreground = fg;
    // Derive mutedForeground with readable contrast while visually softer than fg
    let derivedMuted = mixHex(fg, bg, 0.34);
    if (contrastRatio(derivedMuted, bg) < 4.5) {
      derivedMuted = mixHex(fg, bg, 0.2);
    }
    base.mutedForeground = derivedMuted;
    base.strongFg = isDarkSurface ? mixHex(fg, '#FFFFFF', 0.35) : mixHex(fg, '#000000', 0.22);
    base.semNeutral = derivedMuted;
    base.semNeutralSoft = base.surfaceSubtle;
  }

  if (seeds.primary) {
    const primary = seeds.primary;
    base.primary = primary;
    base.primaryForeground = pickReadableForeground(primary, {
      dark: '#14181F',
      light: '#FFFFFF',
      minContrast: 4.5,
    });
    base.primarySoft = isDarkSurface
      ? mixHex(base.background, primary, 0.22)
      : mixHex(base.surface, primary, 0.13);
    base.ring = primary;
    base.codeFg =
      isDarkSurface && contrastRatio(primary, base.codeInlineBg) < 4.5
        ? mixHex(primary, '#FFFFFF', 0.28)
        : primary;
  } else if (seeds.background) {
    base.primarySoft = isDarkSurface
      ? mixHex(base.background, base.primary, 0.22)
      : mixHex(base.surface, base.primary, 0.13);
  }

  return base;
}

export function resolveThemeTokens(
  mode: ThemeMode,
  config: AppearanceConfig,
): Record<string, string> {
  const palette = resolveThemePalette(mode, config);
  const bodyFontStack = resolveBodyFontStack(config.bodyFont);
  const aiFontStack = resolveAiFontStack(config.aiFont, config.bodyFont);
  const codeFontStack = resolveCodeFontStack(config.codeFont);
  const proseFontSize = resolveProseSizeCss(config.proseSize);
  const aiFontSize = resolveAiSizeCss(config.aiSize);

  return {
    '--background': palette.background,
    '--surface': palette.surface,
    '--surface-subtle': palette.surfaceSubtle,
    '--foreground': palette.foreground,
    '--muted': palette.muted,
    '--muted-foreground': palette.mutedForeground,
    '--border': palette.border,
    '--border-strong': palette.borderStrong,
    '--primary': palette.primary,
    '--primary-foreground': palette.primaryForeground,
    '--primary-soft': palette.primarySoft,
    '--ring': palette.ring,
    '--sem-core': palette.semCore,
    '--sem-core-soft': palette.semCoreSoft,
    '--sem-l2': palette.semL2,
    '--sem-l2-soft': palette.semL2Soft,
    '--sem-warn': palette.semWarn,
    '--sem-warn-soft': palette.semWarnSoft,
    '--sem-l4': palette.semL4,
    '--sem-l4-soft': palette.semL4Soft,
    '--sem-ok': palette.semOk,
    '--sem-ok-soft': palette.semOkSoft,
    '--sem-neutral': palette.semNeutral,
    '--sem-neutral-soft': palette.semNeutralSoft,
    '--flag-red': palette.flagRed,
    '--flag-red-soft': palette.flagRedSoft,
    '--flag-yellow': palette.flagYellow,
    '--flag-yellow-soft': palette.flagYellowSoft,
    '--flag-green': palette.flagGreen,
    '--flag-green-soft': palette.flagGreenSoft,
    '--flag-blue': palette.flagBlue,
    '--flag-blue-soft': palette.flagBlueSoft,
    '--flag-purple': palette.flagPurple,
    '--flag-purple-soft': palette.flagPurpleSoft,
    '--sk-code-bg': palette.codeBg,
    '--sk-code-inline-bg': palette.codeInlineBg,
    '--sk-code-inline-fg': palette.codeFg,
    '--sk-diagram-bg': palette.diagramBg,
    '--sk-strong-fg': palette.strongFg,
    '--sk-font-body': bodyFontStack,
    '--sk-font-ai': aiFontStack,
    '--sk-font-mono': codeFontStack,
    '--sk-prose-font-size': proseFontSize,
    '--sk-ai-font-size': aiFontSize,
  };
}

export function applyAppearanceToDocument(
  mode: ThemeMode,
  config: AppearanceConfig,
  doc?: Document | null,
): Record<string, string> {
  const palette = resolveThemePalette(mode, config);
  const tokens = resolveThemeTokens(mode, config);
  const targetDoc =
    doc !== undefined ? doc : typeof document !== 'undefined' ? document : null;

  if (!targetDoc?.documentElement) {
    return tokens;
  }

  const html = targetDoc.documentElement;
  const activePreset = getActiveThemePreset(mode, config);
  const legacyFont = bodyFontToLegacyFontPreset(config.bodyFont);
  // BUG-21 FIX: Derive `.dark` & `colorScheme` from actual resolved background luminance so
  // custom dark background seeds in light mode (or light seeds in dark mode) keep Shiki/Mermaid contrast intact.
  const effectiveDark = relativeLuminance(palette.background) < 0.25;

  html.classList.toggle('dark', effectiveDark);
  html.setAttribute('data-theme-preset', activePreset.id);
  html.setAttribute('data-theme-mode', mode);
  html.setAttribute('data-effective-dark', effectiveDark ? 'true' : 'false');
  html.setAttribute('data-font', legacyFont);
  html.style.colorScheme = effectiveDark ? 'dark' : 'light';

  for (const [cssVar, cssValue] of Object.entries(tokens)) {
    html.style.setProperty(cssVar, cssValue);
  }

  return tokens;
}
