import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Rewrites root-relative `/favicon.svg` and `/theme-init.js` paths inside built `storybook.html`
 * when deployed under a subpath (`VITE_BASE_PATH`, e.g. `/ScholarKit-Agent-Notes-Exams/storybook/`)
 * and guards against accidental inline `<script>` tags.
 */
function rewriteStorybookPublicPathsPlugin(basePath: string): Plugin {
  const INLINE_SCRIPT_RE = /<script(?![^>]*\bsrc\s*=)[^>]*>/i;
  const normalizedBase = basePath.endsWith('/') ? basePath : `${basePath}/`;
  return {
    name: 'scholarkit-storybook-public-paths',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const asset = bundle['storybook.html'];
      if (!asset || asset.type !== 'asset') return;
      const rawHtml =
        typeof asset.source === 'string'
          ? asset.source
          : Buffer.from(asset.source).toString('utf8');
      const html =
        normalizedBase === '/'
          ? rawHtml
          : rawHtml
              .replace(/href="\/favicon\.svg"/g, `href="${normalizedBase}favicon.svg"`)
              .replace(/src="\/theme-init\.js"/g, `src="${normalizedBase}theme-init.js"`);
      if (INLINE_SCRIPT_RE.test(html)) {
        this.error('CSP violation: built storybook.html contains an inline <script> tag.');
      }
      asset.source = html;
    },
  };
}

export default defineConfig(() => {
  const basePath = process.env.VITE_BASE_PATH || '/';
  return {
    base: basePath,
    plugins: [react(), tailwindcss(), rewriteStorybookPublicPathsPlugin(basePath)],
    resolve: {
      alias: [
        {
          find: '@/engine/pdf-extractor',
          replacement: path.resolve(__dirname, './src/engine/pdf-extractor.studio.ts'),
        },
        { find: '@', replacement: path.resolve(__dirname, './src') },
        { find: '@schema', replacement: path.resolve(__dirname, './packages/schema') },
      ],
    },
    build: {
      outDir: 'dist/storybook',
      target: 'esnext',
      emptyOutDir: true,
      rollupOptions: {
        input: {
          storybook: path.resolve(__dirname, 'storybook.html'),
        },
      },
    },
  };
});
