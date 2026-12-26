import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
