import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function stripLegacyKatexFonts(): Plugin {
  return {
    name: 'strip-legacy-katex-fonts',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').endsWith('katex/dist/katex.min.css')) {
        return null;
      }
      const cleaned = code.replace(
        /url\(fonts\/[^)]+\.woff2\) format\("woff2"\)(?:,url\(fonts\/[^)]+\.(?:woff|ttf)\) format\("[^"]+"\))+/g,
        (match) => match.split(',')[0],
      );
      return { code: cleaned, map: null };
    },
  };
}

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
  plugins: [stripLegacyKatexFonts(), stripMermaidRemoteFonts(), react(), tailwindcss(), viteSingleFile()],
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
        replacement: path.resolve(__dirname, './src/engine/pdf-extractor.portable.ts'),
      },
      { find: '@', replacement: path.resolve(__dirname, './src') },
      { find: '@schema', replacement: path.resolve(__dirname, './packages/schema') },
    ],
  },
  build: {
    outDir: process.env.SCHOLARKIT_DEMO_OUT_DIR
      ? path.resolve(process.env.SCHOLARKIT_DEMO_OUT_DIR)
      : path.resolve(__dirname, 'dist/demo'),
    target: 'esnext',
    cssCodeSplit: false,
    assetsInlineLimit: 120000,
    emptyOutDir: false,
    rollupOptions: {
      input: path.resolve(__dirname, 'demo-analytics.html'),
    },
  },
});
