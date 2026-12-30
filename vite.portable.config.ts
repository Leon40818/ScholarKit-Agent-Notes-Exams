import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Strips legacy .woff and .ttf fallbacks from KaTeX CSS during single-file builds,
 * keeping only .woff2 fonts so offline portable HTML stays compact while rendering crisp math.
 */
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

/**
 * Strips remote Google Fonts `@import` templates from `beautiful-mermaid` during bundling
 * so offline portable HTML never embeds or requests external font URLs.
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
  plugins: [stripLegacyKatexFonts(), stripMermaidRemoteFonts(), react(), tailwindcss(), viteSingleFile()],
  resolve: {
    alias: [
      ...(process.env.SCHOLARKIT_PORTABLE_BUNDLE
        ? [
            {
              find: '@/generated/portable-bundle.json',
              replacement: path.resolve(process.env.SCHOLARKIT_PORTABLE_BUNDLE),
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
    outDir: 'dist/portable',
    target: 'esnext',
    cssCodeSplit: false,
    assetsInlineLimit: 120000,
    emptyOutDir: false,
    rollupOptions: {
      input: path.resolve(__dirname, 'portable.html'),
    },
  },
});
