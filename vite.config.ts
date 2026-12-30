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

export default defineConfig({
  plugins: [stripMermaidRemoteFonts(), react(), tailwindcss(), scholarkitCourseHmrPlugin()],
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
    outDir: 'dist/studio',
    target: 'esnext',
    emptyOutDir: true,
  },
});
