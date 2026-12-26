/// <reference types="vite/client" />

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
