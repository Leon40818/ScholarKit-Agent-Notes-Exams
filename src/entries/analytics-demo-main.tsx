import React from 'react';
import ReactDOM from 'react-dom/client';
import type { StudioBundle } from '@schema/index';
import {
  hydrateStudioBundle,
  type SerializedStudioBundle,
} from '@schema/bundle-codec';
import { setDemoSandboxMemoryOnly } from '@/engine/local-file-mount';
import studioData from '@/generated/studio-bundle.json';
import { AnalyticsDemoApp } from '@/demo/AnalyticsDemoApp';
import 'katex/dist/katex.min.css';
import '@/styles/tokens.css';

// Activate strict in-memory isolation BEFORE mounting React so zero IndexedDB/disk writes occur.
setDemoSandboxMemoryOnly(true);

const bundle = hydrateStudioBundle(
  studioData as unknown as StudioBundle | SerializedStudioBundle,
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AnalyticsDemoApp courses={bundle.courses} />
  </React.StrictMode>,
);
