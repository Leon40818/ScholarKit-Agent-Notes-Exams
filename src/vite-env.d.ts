/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DEMO_SEED?: string;
  readonly VITE_BASE_PATH?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '@/generated/studio-bundle.json' {
  import type { StudioBundle } from '@schema/index';
  const bundle: StudioBundle;
  export default bundle;
}

declare module '@/generated/portable-bundle.json' {
  import type { PortableBundle } from '@schema/index';
  const bundle: PortableBundle;
  export default bundle;
}
