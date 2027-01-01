import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_EN_MESSAGES,
  BASE_ZH_CN_MESSAGES,
  DEFAULT_UI_LOCALE,
  UI_LOCALES,
  UI_LOCALE_CHANGE_EVENT,
  UI_LOCALE_STORAGE_KEY,
  getLocaleMessages,
  loadUiLocale,
  pickBilingualText,
  registerLocaleMessages,
  saveUiLocale,
  translate,
  type UiLocale,
} from '@/lib/i18n';
import {
  AI_FONT_PRESETS,
  AI_SIZE_PRESETS,
  APPEARANCE_STORAGE_KEY,
  BODY_FONT_PRESETS,
  CODE_FONT_PRESETS,
  DARK_THEME_PRESETS,
  DEFAULT_APPEARANCE_CONFIG,
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  LIGHT_THEME_PRESETS,
  PROSE_SIZE_PRESETS,
  THEME_PRESETS,
  applyAppearanceToDocument,
  bodyFontToLegacyFontPreset,
  contrastRatio,
  getActiveThemePreset,
  isValidHexColor,
  legacyFontPresetToBodyFont,
  loadAppearanceConfig,
  mixHex,
  normalizeAppearanceConfig,
  parseHex,
  pickReadableForeground,
  relativeLuminance,
  resetAppearanceConfig,
  resolveAiFontStack,
  resolveAiSizeCss,
  resolveBodyFontStack,
  resolveCodeFontStack,
  resolveProseSizeCss,
  resolveThemePalette,
  resolveThemeTokens,
  saveAppearanceConfig,
  type AppearanceConfig,
  type DarkThemePresetId,
  type LightThemePresetId,
} from '@/lib/appearance';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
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

function withMockBrowserEnv(
  fn: (env: {
    storage: Storage;
    dispatchedEvents: Array<{ type: string; detail?: unknown }>;
    htmlAttrs: Map<string, string>;
    htmlClasses: Set<string>;
    htmlStyle: Map<string, string>;
    mockDoc: Document;
  }) => void,
): void {
  const storage = createMemoryStorage();
  const dispatchedEvents: Array<{ type: string; detail?: unknown }> = [];
  const htmlAttrs = new Map<string, string>();
  const htmlClasses = new Set<string>();
  const htmlStyle = new Map<string, string>();

  const mockHtml = {
    lang: 'zh-CN',
    dir: 'ltr',
    classList: {
      toggle(token: string, force?: boolean) {
        if (force === undefined) {
          if (htmlClasses.has(token)) {
            htmlClasses.delete(token);
            return false;
          }
          htmlClasses.add(token);
          return true;
        }
        if (force) htmlClasses.add(token);
        else htmlClasses.delete(token);
        return force;
      },
      contains(token: string) {
        return htmlClasses.has(token);
      },
    },
    setAttribute(name: string, value: string) {
      htmlAttrs.set(name, value);
    },
    getAttribute(name: string) {
      return htmlAttrs.get(name) ?? null;
    },
    style: {
      colorScheme: '',
      setProperty(name: string, value: string) {
        htmlStyle.set(name, value);
      },
      getPropertyValue(name: string) {
        return htmlStyle.get(name) ?? '';
      },
    },
  };

  const mockDoc = { documentElement: mockHtml } as unknown as Document;
  const mockWin = {
    dispatchEvent(event: Event) {
      const custom = event as CustomEvent;
      dispatchedEvents.push({ type: event.type, detail: custom.detail });
      return true;
    },
  };

  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');

  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'document', {
    value: mockDoc,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: mockWin,
    configurable: true,
    writable: true,
  });

  try {
    fn({ storage, dispatchedEvents, htmlAttrs, htmlClasses, htmlStyle, mockDoc });
  } finally {
    if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage);
    else delete (globalThis as Record<string, unknown>).localStorage;
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete (globalThis as Record<string, unknown>).document;
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else delete (globalThis as Record<string, unknown>).window;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. i18n Dictionaries Symmetry, Interpolation, Registry & Bilingual Picker
// ─────────────────────────────────────────────────────────────────────────────

test('1. i18n: zh-CN and en dictionaries have 100% symmetric non-empty keys', () => {
  const zhKeys = Object.keys(BASE_ZH_CN_MESSAGES).sort();
  const enKeys = Object.keys(BASE_EN_MESSAGES).sort();

  const missingInEn = zhKeys.filter((k) => !Object.prototype.hasOwnProperty.call(BASE_EN_MESSAGES, k));
  const missingInZh = enKeys.filter((k) => !Object.prototype.hasOwnProperty.call(BASE_ZH_CN_MESSAGES, k));

  assert.deepEqual(missingInEn, [], `Keys missing in en: ${missingInEn.join(', ')}`);
  assert.deepEqual(missingInZh, [], `Keys missing in zh-CN: ${missingInZh.join(', ')}`);
  assert.ok(zhKeys.length >= 160, `Expected rich dictionary (>=160 keys), got ${zhKeys.length}`);

  for (const key of zhKeys) {
    const zhVal = (BASE_ZH_CN_MESSAGES as Record<string, string>)[key];
    const enVal = (BASE_EN_MESSAGES as Record<string, string>)[key];
    assert.ok(zhVal.trim().length > 0, `Empty zh-CN message for ${key}`);
    assert.ok(enVal.trim().length > 0, `Empty en message for ${key}`);
  }

  // Verify core UI domains required by v3.2 spec are populated
  const requiredPrefixes = [
    'nav.',
    'topbar.',
    'storage.',
    'appearance.',
    'study.',
    'ai.',
    'shortcuts.',
    'dashboard.',
    'analytics.',
    'errors.',
    'flashcards.',
    'exam.',
    'export.',
    'common.',
  ];
  for (const prefix of requiredPrefixes) {
    assert.ok(
      zhKeys.some((k) => k.startsWith(prefix)),
      `Expected keys with prefix ${prefix}`,
    );
  }

  assert.equal(UI_LOCALES.length, 2);
  assert.equal(UI_LOCALES[0].code, 'zh-CN');
  assert.equal(UI_LOCALES[0].shortLabel, '中');
  assert.equal(UI_LOCALES[1].code, 'en');
  assert.equal(UI_LOCALES[1].shortLabel, 'EN');
});

test('2. i18n: translate interpolation, fallback chain, registerLocaleMessages & pickBilingualText', () => {
  assert.equal(
    translate('zh-CN', 'study.stepProgress', { current: 2, total: 5 }),
    '步骤 2 / 5',
  );
  assert.equal(
    translate('en', 'study.stepProgress', { current: 2, total: 5 }),
    'Step 2 / 5',
  );
  assert.equal(
    translate('en', 'shortcuts.customizedCount', { count: 3 }),
    '3 customized',
  );

  // Unknown key falls back to custom fallback, then key itself
  assert.equal(translate('en', 'unknown.custom.key', undefined, 'Fallback Text'), 'Fallback Text');
  assert.equal(translate('zh-CN', 'unknown.custom.key'), 'unknown.custom.key');

  // Extensible locale registration for future languages
  registerLocaleMessages('ja', {
    'nav.dashboard': 'ダッシュボード',
  });
  assert.equal(translate('ja', 'nav.dashboard'), 'ダッシュボード');
  // Unregistered key in future locale falls back to zh-CN
  assert.equal(translate('ja', 'common.save'), BASE_ZH_CN_MESSAGES['common.save']);
  assert.equal(getLocaleMessages('ja')['nav.dashboard'], 'ダッシュボード');

  // pickBilingualText behavior
  const dual = { en: 'Normalization', zh: '范式化' };
  assert.equal(pickBilingualText('en', dual), 'Normalization');
  assert.equal(pickBilingualText('zh-CN', dual), '范式化');
  assert.equal(pickBilingualText('en', { zh: '仅中文' }), '仅中文');
  assert.equal(pickBilingualText('zh-CN', { en: 'English Only' }), 'English Only');
  assert.equal(pickBilingualText('en', { en: '  ', zh: '备选中文' }), '备选中文');
  assert.equal(pickBilingualText('en', null, 'Default Label'), 'Default Label');
  assert.equal(pickBilingualText('zh-CN', undefined), '');
});

test('3. i18n: loadUiLocale & saveUiLocale persistence, document.lang and event dispatch', () => {
  withMockBrowserEnv(({ storage, dispatchedEvents, mockDoc }) => {
    assert.equal(loadUiLocale(), DEFAULT_UI_LOCALE);
    assert.equal(loadUiLocale(), 'zh-CN');

    saveUiLocale('en');
    assert.equal(storage.getItem(UI_LOCALE_STORAGE_KEY), 'en');
    assert.equal(loadUiLocale(), 'en');
    assert.equal(mockDoc.documentElement.lang, 'en');
    assert.equal(dispatchedEvents.length, 1);
    assert.equal(dispatchedEvents[0].type, UI_LOCALE_CHANGE_EVENT);
    assert.deepEqual(dispatchedEvents[0].detail, { locale: 'en' });

    // Corrupted storage falls back cleanly to zh-CN
    storage.setItem(UI_LOCALE_STORAGE_KEY, 'invalid-locale');
    assert.equal(loadUiLocale(), 'zh-CN');

    saveUiLocale('zh-CN' as UiLocale);
    assert.equal(mockDoc.documentElement.lang, 'zh-CN');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. All 22 Theme Presets (10 Light + 12 Dark): Hex Integrity & WCAG AA Contrast (>= 4.5:1)
// ─────────────────────────────────────────────────────────────────────────────

test('4. appearance: all 22 theme presets resolve valid #RRGGBB tokens & pass WCAG AA >= 4.5:1', () => {
  assert.equal(THEME_PRESETS.length, 22);
  assert.equal(LIGHT_THEME_PRESETS.length, 10);
  assert.equal(DARK_THEME_PRESETS.length, 12);
  assert.equal(DEFAULT_LIGHT_THEME_ID, 'default-light');
  assert.equal(DEFAULT_DARK_THEME_ID, 'nord');

  for (const preset of THEME_PRESETS) {
    const cfg: AppearanceConfig = {
      ...DEFAULT_APPEARANCE_CONFIG,
      lightThemeId:
        preset.mode === 'light'
          ? (preset.id as LightThemePresetId)
          : DEFAULT_APPEARANCE_CONFIG.lightThemeId,
      darkThemeId:
        preset.mode === 'dark'
          ? (preset.id as DarkThemePresetId)
          : DEFAULT_APPEARANCE_CONFIG.darkThemeId,
    };

    const active = getActiveThemePreset(preset.mode, cfg);
    assert.equal(active.id, preset.id);

    const palette = resolveThemePalette(preset.mode, cfg);

    // Every single color in the palette must be a strict 6-digit hex color
    for (const [tokenName, hexValue] of Object.entries(palette)) {
      assert.ok(
        isValidHexColor(hexValue),
        `Preset ${preset.id} token "${tokenName}" has invalid hex: ${String(hexValue)}`,
      );
    }

    // Strict WCAG AA >= 4.5:1 contrast checks
    const fgOnBg = contrastRatio(palette.foreground, palette.background);
    const fgOnSurface = contrastRatio(palette.foreground, palette.surface);
    const priFgOnPri = contrastRatio(palette.primaryForeground, palette.primary);

    assert.ok(
      fgOnBg >= 4.5,
      `Preset ${preset.id}: foreground/background contrast ${fgOnBg.toFixed(2)} < 4.5`,
    );
    assert.ok(
      fgOnSurface >= 4.5,
      `Preset ${preset.id}: foreground/surface contrast ${fgOnSurface.toFixed(2)} < 4.5`,
    );
    assert.ok(
      priFgOnPri >= 4.5,
      `Preset ${preset.id}: primaryForeground/primary contrast ${priFgOnPri.toFixed(2)} < 4.5`,
    );

    // Resolved CSS tokens must include all core color & typography custom properties
    const tokens = resolveThemeTokens(preset.mode, cfg);
    assert.equal(tokens['--background'], palette.background);
    assert.equal(tokens['--surface'], palette.surface);
    assert.equal(tokens['--foreground'], palette.foreground);
    assert.equal(tokens['--primary'], palette.primary);
    assert.equal(tokens['--primary-foreground'], palette.primaryForeground);
    assert.equal(tokens['--sk-code-bg'], palette.codeBg);
    assert.equal(tokens['--sk-code-inline-bg'], palette.codeInlineBg);
    assert.equal(tokens['--sk-code-inline-fg'], palette.codeFg);
    assert.equal(tokens['--sk-diagram-bg'], palette.diagramBg);
    assert.equal(tokens['--sk-strong-fg'], palette.strongFg);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Deterministic Color Math & Custom Seeds Contrast Guarantees
// ─────────────────────────────────────────────────────────────────────────────

test('5. appearance: color math helpers & custom seed derivation guarantee >= 4.5:1 primaryForeground', () => {
  assert.deepEqual(parseHex('#2F5CE0'), { r: 47, g: 92, b: 224 });
  assert.deepEqual(parseHex('#fff'), { r: 255, g: 255, b: 255 });
  assert.equal(parseHex('not-a-color'), null);

  assert.equal(mixHex('#000000', '#FFFFFF', 0), '#000000');
  assert.equal(mixHex('#000000', '#FFFFFF', 1), '#FFFFFF');
  assert.equal(mixHex('#000000', '#FFFFFF', 0.5), '#808080');

  assert.ok(Math.abs(relativeLuminance('#000000') - 0) < 1e-6);
  assert.ok(Math.abs(relativeLuminance('#FFFFFF') - 1) < 1e-6);
  assert.ok(Math.abs(contrastRatio('#000000', '#FFFFFF') - 21) < 1e-4);

  // Stress-test bright, dark, mid-tone, saturated & edge-case primary colors
  const primaryTestColors = [
    '#FFFFFF', // pure white
    '#000000', // pure black
    '#FFE600', // bright yellow
    '#00FF88', // neon mint
    '#FF2D55', // vivid crimson
    '#1D4ED8', // deep blue
    '#3A94C5', // tricky mid-luminance cyan-blue
    '#767676', // exact WCAG mid-gray boundary
    '#808080', // neutral gray
    '#D97706', // amber orange
    '#7C3AED', // vivid purple
    '#14B8A6', // teal
  ];

  for (const primaryHex of primaryTestColors) {
    const picked = pickReadableForeground(primaryHex);
    assert.ok(isValidHexColor(picked));
    const ratio = contrastRatio(picked, primaryHex);
    assert.ok(
      ratio >= 4.5,
      `pickReadableForeground(${primaryHex}) returned ${picked} with contrast ${ratio.toFixed(2)} < 4.5`,
    );

    // Verify end-to-end via resolveThemePalette in both light and dark modes
    for (const mode of ['light', 'dark'] as const) {
      const cfg: AppearanceConfig = {
        ...DEFAULT_APPEARANCE_CONFIG,
        customSeedsLight: mode === 'light' ? { primary: primaryHex } : {},
        customSeedsDark: mode === 'dark' ? { primary: primaryHex } : {},
      };
      const palette = resolveThemePalette(mode, cfg);
      assert.equal(palette.primary, primaryHex);
      const resolvedRatio = contrastRatio(palette.primaryForeground, palette.primary);
      assert.ok(
        resolvedRatio >= 4.5,
        `Mode ${mode} custom primary ${primaryHex}: primaryForeground ${palette.primaryForeground} contrast ${resolvedRatio.toFixed(2)} < 4.5`,
      );
      assert.ok(isValidHexColor(palette.primarySoft));
    }
  }

  // Verify background & foreground seed derivation produces coherent surfaces & borders
  const customDarkCfg: AppearanceConfig = {
    ...DEFAULT_APPEARANCE_CONFIG,
    customSeedsDark: {
      background: '#111827',
      foreground: '#E5E7EB',
      primary: '#38BDF8',
    },
  };
  const customDarkPalette = resolveThemePalette('dark', customDarkCfg);
  assert.equal(customDarkPalette.background, '#111827');
  assert.equal(customDarkPalette.foreground, '#E5E7EB');
  assert.notEqual(customDarkPalette.surface, customDarkPalette.background);
  assert.ok(contrastRatio(customDarkPalette.foreground, customDarkPalette.background) >= 4.5);
  assert.ok(contrastRatio(customDarkPalette.foreground, customDarkPalette.surface) >= 4.5);
  assert.ok(contrastRatio(customDarkPalette.primaryForeground, customDarkPalette.primary) >= 4.5);

  // Invalid custom hex seeds are safely ignored without crashing
  const invalidCfg = normalizeAppearanceConfig({
    customSeedsLight: { background: 'rgb(0,0,0)', primary: 'zzzzzz' },
  });
  assert.deepEqual(invalidCfg.customSeedsLight, {});
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. 3-Domain Typography Presets, Sizes, Persistence & Document Applicator
// ─────────────────────────────────────────────────────────────────────────────

test('6. appearance: 3-domain typography presets (5 body, 4 AI, 5 code) & size scales resolve locally', () => {
  assert.equal(BODY_FONT_PRESETS.length, 5);
  assert.equal(AI_FONT_PRESETS.length, 4);
  assert.equal(CODE_FONT_PRESETS.length, 5);
  assert.equal(PROSE_SIZE_PRESETS.length, 4);
  assert.equal(AI_SIZE_PRESETS.length, 4);

  for (const body of BODY_FONT_PRESETS) {
    const stack = resolveBodyFontStack(body.id);
    assert.ok(stack.length > 0);
    assert.ok(!/https?:\/\//i.test(stack), `Body font stack should be local-only: ${stack}`);
    // follow-body must mirror the active body font stack identically
    assert.equal(resolveAiFontStack('follow-body', body.id), stack);
  }

  for (const ai of AI_FONT_PRESETS) {
    const stack = resolveAiFontStack(ai.id, 'editorial-serif');
    assert.ok(stack.length > 0);
    assert.ok(!/https?:\/\//i.test(stack), `AI font stack should be local-only: ${stack}`);
    if (ai.id === 'follow-body') {
      assert.equal(stack, resolveBodyFontStack('editorial-serif'));
    } else {
      assert.equal(stack, ai.stack);
    }
  }

  for (const code of CODE_FONT_PRESETS) {
    const stack = resolveCodeFontStack(code.id);
    assert.ok(stack.includes('monospace'));
    assert.ok(!/https?:\/\//i.test(stack), `Code font stack should be local-only: ${stack}`);
  }

  assert.equal(resolveProseSizeCss('compact'), '14.5px');
  assert.equal(resolveProseSizeCss('standard'), '15.5px');
  assert.equal(resolveProseSizeCss('comfortable'), '16.5px');
  assert.equal(resolveProseSizeCss('large'), '18px');

  assert.equal(resolveAiSizeCss('compact'), '13px');
  assert.equal(resolveAiSizeCss('standard'), '14px');
  assert.equal(resolveAiSizeCss('comfortable'), '15px');
  assert.equal(resolveAiSizeCss('large'), '16px');

  // Legacy FontPreset compatibility mapping
  assert.equal(legacyFontPresetToBodyFont('sans'), 'modern-sans');
  assert.equal(legacyFontPresetToBodyFont('serif'), 'editorial-serif');
  assert.equal(bodyFontToLegacyFontPreset('modern-sans'), 'sans');
  assert.equal(bodyFontToLegacyFontPreset('humanist-sans'), 'sans');
  assert.equal(bodyFontToLegacyFontPreset('system-native'), 'sans');
  assert.equal(bodyFontToLegacyFontPreset('editorial-serif'), 'serif');
  assert.equal(bodyFontToLegacyFontPreset('classic-book'), 'serif');
});

test('7. appearance: persistence, legacy font migration & applyAppearanceToDocument DOM wiring', () => {
  withMockBrowserEnv(({ storage, htmlAttrs, htmlClasses, htmlStyle, mockDoc }) => {
    // Legacy migration when appearance key does not exist yet
    const migrated = loadAppearanceConfig('serif');
    assert.equal(migrated.bodyFont, 'editorial-serif');

    const saved = saveAppearanceConfig({
      ...DEFAULT_APPEARANCE_CONFIG,
      darkThemeId: 'tokyo-night',
      bodyFont: 'classic-book',
      aiFont: 'ai-mono',
      codeFont: 'fira-code',
      proseSize: 'comfortable',
      aiSize: 'large',
    });

    assert.ok(storage.getItem(APPEARANCE_STORAGE_KEY));
    assert.deepEqual(loadAppearanceConfig('sans'), saved);

    const tokens = applyAppearanceToDocument('dark', saved, mockDoc);
    assert.equal(htmlClasses.has('dark'), true);
    assert.equal(htmlAttrs.get('data-theme-preset'), 'tokyo-night');
    assert.equal(htmlAttrs.get('data-font'), 'serif');
    assert.equal(htmlStyle.get('--background'), '#1A1B26');
    assert.equal(htmlStyle.get('--primary'), '#7AA2F7');
    assert.equal(htmlStyle.get('--sk-font-body'), resolveBodyFontStack('classic-book'));
    assert.equal(htmlStyle.get('--sk-font-ai'), resolveAiFontStack('ai-mono', 'classic-book'));
    assert.equal(htmlStyle.get('--sk-font-mono'), resolveCodeFontStack('fira-code'));
    assert.equal(htmlStyle.get('--sk-prose-font-size'), '16.5px');
    assert.equal(htmlStyle.get('--sk-ai-font-size'), '16px');
    assert.equal(tokens['--sk-code-bg'], '#161722');

    // Switching to light mode toggles off .dark and updates data-theme-preset
    applyAppearanceToDocument('light', saved, mockDoc);
    assert.equal(htmlClasses.has('dark'), false);
    assert.equal(htmlAttrs.get('data-theme-preset'), 'default-light');

    const reset = resetAppearanceConfig();
    assert.deepEqual(reset, DEFAULT_APPEARANCE_CONFIG);
    assert.equal(storage.getItem(APPEARANCE_STORAGE_KEY), null);
  });
});
