import React from 'react';
import ReactDOM from 'react-dom/client';
import type { StudioBundle } from '@schema/index';
import {
  hydrateStudioBundle,
  type SerializedStudioBundle,
} from '@schema/bundle-codec';
import studioData from '@/generated/studio-bundle.json';
import { StudyProvider } from '@/engine/study-context';
import { App } from '@/App';
import 'katex/dist/katex.min.css';
import '@/styles/tokens.css';

const bundle = hydrateStudioBundle(
  studioData as unknown as StudioBundle | SerializedStudioBundle,
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StudyProvider courses={bundle.courses} initialRoute={{ view: 'dashboard' }}>
      <App />
    </StudyProvider>
  </React.StrictMode>,
);
