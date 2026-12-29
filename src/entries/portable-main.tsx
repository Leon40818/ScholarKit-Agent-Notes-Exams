import React from 'react';
import ReactDOM from 'react-dom/client';
import type { PortableBundle } from '@schema/index';
import {
  hydratePortableBundle,
  type SerializedPortableBundle,
} from '@schema/bundle-codec';
import portableData from '@/generated/portable-bundle.json';
import { StudyProvider, type AppRoute } from '@/engine/study-context';
import { App } from '@/App';
import 'katex/dist/katex.min.css';
import '@/styles/tokens.css';

const bundle = hydratePortableBundle(
  portableData as unknown as PortableBundle | SerializedPortableBundle,
);

const initialRoute: AppRoute =
  bundle.targetType === 'module' && bundle.course.modules[0]
    ? { view: 'module', moduleId: bundle.course.modules[0].meta.id }
    : bundle.targetType === 'exam' && bundle.course.exams[0]
      ? { view: 'exam', examId: bundle.course.exams[0].id }
      : { view: 'dashboard' };

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StudyProvider courses={[bundle.course]} initialRoute={initialRoute} isPortable>
      <App />
    </StudyProvider>
  </React.StrictMode>,
);
