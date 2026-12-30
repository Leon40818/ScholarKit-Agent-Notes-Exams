/**
 * Default TypeScript resolution bridge for compile-time target aliasing:
 * - `vite.config.ts` aliases `@/engine/pdf-extractor` -> `pdf-extractor.studio.ts`
 * - `vite.portable.config.ts` aliases `@/engine/pdf-extractor` -> `pdf-extractor.portable.ts`
 */
export * from './pdf-extractor.studio';
