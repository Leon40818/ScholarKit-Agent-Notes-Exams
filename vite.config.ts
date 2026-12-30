import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Lightweight Vite dev-mode HMR plugin watching `courses/` Markdown & YAML files:
 * triggers incremental `packages/compiler/cli.ts` recompile and hot-reloads the studio UI.
 */
function scholarkitCourseHmrPlugin(): Plugin {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  return {
    name: 'scholarkit-course-hmr',
    apply: 'serve',
    configureServer(server) {
      const coursesRoot = path.resolve(__dirname, 'courses');
      server.watcher.add(coursesRoot);
      const triggerRebuild = (filePath: string) => {
        if (!filePath.startsWith(coursesRoot)) return;
        if (!/\.(md|yaml|yml)$/i.test(filePath)) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          if (running) return;
          running = true;
          const cliScript = path.resolve(__dirname, 'packages/compiler/cli.ts');
          execFile(
            process.execPath,
            ['--import', 'tsx', cliScript, '--courses', coursesRoot],
            { cwd: __dirname },
            (err) => {
              running = false;
              if (!err) {
                server.ws.send({ type: 'full-reload' });
              }
            },
          );
        }, 220);
      };
      server.watcher.on('change', triggerRebuild);
      server.watcher.on('add', triggerRebuild);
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
