import fs from 'node:fs';
import path from 'node:path';

interface RegistryEntry {
  id: string;
  uiControl: string;
  primitive: string;
  file: string;
  testId?: string;
  userAction: string;
  engineBinding: string;
  navigationOrSync: string;
  status: 'bound' | 'internal-only' | 'deprecated';
}

interface RegistryPage {
  id: string;
  name: string;
  routeView: string;
  primaryFile: string;
  entries: RegistryEntry[];
}

interface WhitelistEntry {
  symbol?: string;
  className?: string;
  name?: string;
  reason: string;
}

interface FeatureUiRegistry {
  schemaVersion: string;
  generatedFor: string;
  pages: RegistryPage[];
  whitelists: {
    exportedSymbols: WhitelistEntry[];
    skCssClasses: WhitelistEntry[];
    contextCompatApis: WhitelistEntry[];
  };
}

const REPO_ROOT = path.resolve(process.cwd());

function walkFiles(dir: string, exts: RegExp, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.test(ent.name)) {
      out.push(full);
    }
  }
  return out;
}

function readUtf8(relPath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

function main(): void {
  const errors: string[] = [];

  // 1. Validate feature-ui-registry.json schema, file existence, and data-testid ground truth
  const registryRelPath = 'docs/architecture/feature-ui-registry.json';
  const registryAbsPath = path.join(REPO_ROOT, registryRelPath);
  if (!fs.existsSync(registryAbsPath)) {
    console.error(`[audit:feature-map] FAIL: Missing ${registryRelPath}`);
    process.exit(1);
  }

  let registry: FeatureUiRegistry;
  try {
    registry = JSON.parse(fs.readFileSync(registryAbsPath, 'utf8')) as FeatureUiRegistry;
  } catch (err) {
    console.error(`[audit:feature-map] FAIL: Invalid JSON in ${registryRelPath}: ${String(err)}`);
    process.exit(1);
  }

  if (!Array.isArray(registry.pages) || registry.pages.length < 10) {
    errors.push(
      `Registry must cover global shell + 9 pages + global modals (>=10 groups), found ${registry.pages?.length ?? 0}`,
    );
  }

  const seenEntryIds = new Set<string>();
  let totalEntries = 0;

  for (const page of registry.pages ?? []) {
    if (!fs.existsSync(path.join(REPO_ROOT, page.primaryFile))) {
      errors.push(`Page "${page.id}" references missing primaryFile: ${page.primaryFile}`);
    }
    for (const entry of page.entries ?? []) {
      totalEntries++;
      if (seenEntryIds.has(entry.id)) {
        errors.push(`Duplicate registry entry id: ${entry.id}`);
      }
      seenEntryIds.add(entry.id);

      const entryAbs = path.join(REPO_ROOT, entry.file);
      if (!fs.existsSync(entryAbs)) {
        errors.push(`Entry "${entry.id}" references missing file: ${entry.file}`);
        continue;
      }
      if (entry.testId) {
        const content = fs.readFileSync(entryAbs, 'utf8');
        if (!content.includes(entry.testId)) {
          errors.push(
            `Entry "${entry.id}" cites testId "${entry.testId}" not found in ${entry.file}`,
          );
        }
      }
    }
  }

  // Build corpus across src/ and packages/compiler/
  const srcFiles = walkFiles(path.join(REPO_ROOT, 'src'), /\.(ts|tsx|css|html)$/);
  const srcMap = new Map<string, string>(
    srcFiles.map((abs) => [
      path.relative(REPO_ROOT, abs).replace(/\\/g, '/'),
      fs.readFileSync(abs, 'utf8'),
    ]),
  );
  const compilerFiles = walkFiles(path.join(REPO_ROOT, 'packages', 'compiler'), /\.ts$/);
  const compilerCorpus = compilerFiles.map((abs) => fs.readFileSync(abs, 'utf8')).join('\n');

  // 2. Reverse check: exported React components/constants under src/components must be referenced or explicitly whitelisted
  const symbolWhitelist = new Set(
    (registry.whitelists?.exportedSymbols ?? []).map((w) => w.symbol).filter(Boolean),
  );
  for (const [relPath, code] of srcMap) {
    if (!relPath.startsWith('src/components/') || !relPath.endsWith('.tsx')) continue;
    const re = /export\s+(?:function|const)\s+([A-Z][A-Za-z0-9_]*)\b/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(code)) !== null) {
      const sym = m[1];
      const key = `${relPath}::${sym}`;
      if (symbolWhitelist.has(key)) continue;
      const symRe = new RegExp(`\\b${sym}\\b`);
      let referenced = false;
      for (const [otherPath, otherCode] of srcMap) {
        if (otherPath === relPath) continue;
        if (symRe.test(otherCode)) {
          referenced = true;
          break;
        }
      }
      if (!referenced) {
        errors.push(`Unreferenced exported UI symbol (orphan): ${key}`);
      }
    }
  }

  // 3. Forward check: all FsrsDeckSettings keys must be bound in DeckSettingsDialog or FlashcardSession
  const fsrsCode = srcMap.get('src/lib/fsrs-session.ts') ?? '';
  const fsrsBlock = fsrsCode.match(/export interface FsrsDeckSettings\s*\{([\s\S]*?)\}/)?.[1] ?? '';
  const fsrsKeys = [...fsrsBlock.matchAll(/^\s*([a-zA-Z0-9_]+)\??:/gm)].map((m) => m[1]);
  const deckDlgCode = srcMap.get('src/components/retention/flashcards/DeckSettingsDialog.tsx') ?? '';
  const flashCode = srcMap.get('src/components/retention/FlashcardSession.tsx') ?? '';
  for (const key of fsrsKeys) {
    if (!deckDlgCode.includes(key) && !flashCode.includes(key)) {
      errors.push(`Forward orphan: FsrsDeckSettings.${key} is not bound in Review Settings UI`);
    }
  }

  // 4. Forward check: every registered shortcut action ID in SHORTCUT_DEFINITIONS must be referenced outside shortcuts.ts
  const scCode = srcMap.get('src/lib/shortcuts.ts') ?? '';
  const defsIdx = scCode.indexOf('export const SHORTCUT_DEFINITIONS');
  const defsSlice = defsIdx >= 0 ? scCode.slice(defsIdx) : scCode;
  const scActionIds = [...defsSlice.matchAll(/id:\s*'([a-z0-9-]+)'/g)].map((m) => m[1]);
  for (const actionId of scActionIds) {
    let used = false;
    for (const [otherPath, otherCode] of srcMap) {
      if (otherPath === 'src/lib/shortcuts.ts') continue;
      if (otherCode.includes(`'${actionId}'`) || otherCode.includes(`"${actionId}"`)) {
        used = true;
        break;
      }
    }
    if (!used) {
      errors.push(`Forward orphan shortcut action: "${actionId}" has zero consumers in src/`);
    }
  }

  // 5. Reverse check: empty onClick={() => {}} handlers banned outside src/storybook/
  for (const [relPath, code] of srcMap) {
    if (relPath.startsWith('src/storybook/') || !relPath.endsWith('.tsx')) continue;
    const lines = code.split('\n');
    lines.forEach((line, idx) => {
      if (/onClick=\{\(\)\s*=>\s*\{\s*\}\}/.test(line)) {
        errors.push(`Empty no-op onClick handler at ${relPath}:${idx + 1}`);
      }
    });
  }

  // 6. Reverse check: custom .sk-* classes in tokens.css must be used in src/ or packages/compiler/ or explicitly whitelisted
  const tokensCode = readUtf8('src/styles/tokens.css');
  const cssWhitelist = new Set(
    (registry.whitelists?.skCssClasses ?? []).map((w) => w.className).filter(Boolean),
  );
  const skClasses = new Set<string>();
  for (const m of tokensCode.matchAll(/\.(sk-[a-z0-9-]+)\b/g)) {
    skClasses.add(m[1]);
  }
  for (const cls of [...skClasses].sort()) {
    if (cssWhitelist.has(cls)) continue;
    let used = compilerCorpus.includes(cls);
    if (!used) {
      for (const [relPath, code] of srcMap) {
        if (relPath.endsWith('.css')) continue;
        if (code.includes(cls)) {
          used = true;
          break;
        }
      }
    }
    if (!used) {
      errors.push(`Unused custom CSS class in src/styles/tokens.css: .${cls}`);
    }
  }

  if (errors.length > 0) {
    console.error(`[audit:feature-map] FAIL (${errors.length} violation(s)):`);
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  console.log(
    JSON.stringify({
      status: 'ok',
      pages: registry.pages.length,
      entries: totalEntries,
      shortcutsVerified: scActionIds.length,
      fsrsSettingsVerified: fsrsKeys.length,
      skClassesVerified: skClasses.size,
      violations: 0,
    }),
  );
}

main();
