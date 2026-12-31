import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Lightweight Vite dev-mode HMR plugin watching `courses/` Markdown & YAML files:
 * triggers incremental `packages/compiler/index.ts build` recompile and hot-reloads the studio UI.
 */
function scholarkitCourseHmrPlugin(): Plugin {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let pendingRebuild = false;
  return {
    name: 'scholarkit-course-hmr',
    apply: 'serve',
    configureServer(server) {
      const coursesRoot = path.resolve(__dirname, 'courses');
      server.watcher.add(coursesRoot);
      const runCompile = () => {
        if (running) {
          pendingRebuild = true;
          return;
        }
        running = true;
        pendingRebuild = false;
        const compilerEntry = path.resolve(__dirname, 'packages/compiler/index.ts');
        execFile(
          process.execPath,
          ['--import', 'tsx', compilerEntry, 'build'],
          { cwd: __dirname },
          (err, _stdout, stderr) => {
            running = false;
            if (err) {
              server.config.logger.error(
                `[scholarkit:hmr] Course recompile failed: ${stderr || err.message}`,
              );
            } else {
              server.ws.send({ type: 'full-reload' });
            }
            if (pendingRebuild) {
              runCompile();
            }
          },
        );
      };
      const triggerRebuild = (filePath: string) => {
        if (!path.resolve(filePath).startsWith(coursesRoot)) return;
        if (!/\.(md|yaml|yml)$/i.test(filePath)) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(runCompile, 220);
      };
      server.watcher.on('change', triggerRebuild);
      server.watcher.on('add', triggerRebuild);
      server.watcher.on('unlink', triggerRebuild);
    },
  };
}

/**
 * Strips remote Google Fonts `@import` templates from `beautiful-mermaid` during bundling
 * so Studio and Portable builds preserve strict zero silent outbound network requests.
 */
function stripMermaidRemoteFonts(): Plugin {
  return {
    name: 'strip-mermaid-remote-fonts',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').includes('/beautiful-mermaid/')) {
        return null;
      }
      if (!code.includes('fonts.googleapis.com')) {
        return null;
      }
      const cleaned = code.replace(
        /`@import url\('https:\/\/fonts\.googleapis\.com\/[^`]*`/g,
        '""',
      );
      return { code: cleaned, map: null };
    },
  };
}

/**
 * Emits the Cloudflare CSP-safe `/demo.html` entry (renamed from `demo-analytics.html`)
 * with external hashed JS/CSS assets, injects `/theme-init.js` if missing, and fails the
 * build if any inline `<script>` tag slips into `index.html` or `demo.html`.
 */
function emitCspSafeDemoHtmlPlugin(basePath: string): Plugin {
  const INLINE_SCRIPT_RE = /<script(?![^>]*\bsrc\s*=)[^>]*>/i;
  const normalizedBase = basePath.endsWith('/') ? basePath : `${basePath}/`;
  const rewriteRootPublicPaths = (html: string): string => {
    if (normalizedBase === '/') return html;
    return html
      .replace(/href="\/favicon\.svg"/g, `href="${normalizedBase}favicon.svg"`)
      .replace(/src="\/theme-init\.js"/g, `src="${normalizedBase}theme-init.js"`);
  };
  return {
    name: 'scholarkit-csp-safe-demo-html',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const demoKey = Object.keys(bundle).find(
        (key) => key === 'demo-analytics.html' || bundle[key]?.fileName === 'demo-analytics.html',
      );
      if (demoKey) {
        const asset = bundle[demoKey];
        if (asset && asset.type === 'asset') {
          let html =
            typeof asset.source === 'string'
              ? asset.source
              : Buffer.from(asset.source).toString('utf8');
          if (!html.includes('favicon.svg')) {
            html = html.replace(
              '</head>',
              `    <link rel="icon" type="image/svg+xml" href="${normalizedBase}favicon.svg" />\n  </head>`,
            );
          }
          if (!html.includes('theme-init.js')) {
            html = html.replace(
              '</head>',
              `    <script src="${normalizedBase}theme-init.js"></script>\n  </head>`,
            );
          }
          html = rewriteRootPublicPaths(html);
          if (INLINE_SCRIPT_RE.test(html)) {
            this.error(
              'CSP violation: built edge demo.html contains an inline <script> tag; only external script-src "self" assets are allowed.',
            );
          }
          delete bundle[demoKey];
          this.emitFile({
            type: 'asset',
            fileName: 'demo.html',
            source: html,
          });
        }
      }

      const indexAsset = bundle['index.html'];
      if (indexAsset && indexAsset.type === 'asset') {
        const rawHtml =
          typeof indexAsset.source === 'string'
            ? indexAsset.source
            : Buffer.from(indexAsset.source).toString('utf8');
        const html = rewriteRootPublicPaths(rawHtml);
        if (html !== rawHtml) {
          indexAsset.source = html;
        }
        if (INLINE_SCRIPT_RE.test(html)) {
          this.error(
            'CSP violation: built index.html contains an inline <script> tag; only external script-src "self" assets are allowed.',
          );
        }
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const isDemoWebOnly = mode === 'demo-web';
  const basePath = process.env.VITE_BASE_PATH || '/';
  const defaultOutDir = isDemoWebOnly ? 'dist/demo-web' : 'dist/studio';
  const rollupInput: Record<string, string> = isDemoWebOnly
    ? {
        demo: path.resolve(__dirname, 'demo-analytics.html'),
      }
    : {
        index: path.resolve(__dirname, 'index.html'),
        demo: path.resolve(__dirname, 'demo-analytics.html'),
      };

  return {
    base: basePath,
    plugins: [
      stripMermaidRemoteFonts(),
      react(),
      tailwindcss(),
      scholarkitCourseHmrPlugin(),
      emitCspSafeDemoHtmlPlugin(basePath),
    ],
    ...(isDemoWebOnly
      ? {
          define: {
            'process.env.NODE_ENV': JSON.stringify('production'),
          },
        }
      : {}),
    resolve: {
      alias: [
        ...(process.env.SCHOLARKIT_STUDIO_BUNDLE
          ? [
              {
                find: '@/generated/studio-bundle.json',
                replacement: path.resolve(process.env.SCHOLARKIT_STUDIO_BUNDLE),
              },
            ]
          : []),
        {
          find: '@/engine/pdf-extractor',
          replacement: path.resolve(__dirname, './src/engine/pdf-extractor.studio.ts'),
        },
        { find: '@', replacement: path.resolve(__dirname, './src') },
        { find: '@schema', replacement: path.resolve(__dirname, './packages/schema') },
      ],
    },
    build: {
      outDir: process.env.SCHOLARKIT_OUT_DIR
        ? path.resolve(process.env.SCHOLARKIT_OUT_DIR)
        : defaultOutDir,
      target: 'esnext',
      emptyOutDir: true,
      rollupOptions: {
        input: rollupInput,
      },
    },
  };
});
