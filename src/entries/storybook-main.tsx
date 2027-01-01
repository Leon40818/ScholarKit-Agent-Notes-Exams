import React from 'react';
import ReactDOM from 'react-dom/client';
import { setDemoSandboxMemoryOnly } from '@/engine/local-file-mount';
import { StorybookApp } from '@/storybook/StorybookApp';
import 'katex/dist/katex.min.css';
import '@/styles/tokens.css';

// Keep Storybook strictly sandboxed in memory with zero IndexedDB/disk mutations.
setDemoSandboxMemoryOnly(true);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StorybookApp />
  </React.StrictMode>,
);
