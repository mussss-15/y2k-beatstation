import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

// Self-hosted subset fonts (UI-03): Anuphan (display), IBM Plex Sans Thai (body), IBM Plex Mono (tabular)
import '@fontsource/anuphan/thai-600.css';
import '@fontsource/anuphan/thai-700.css';
import '@fontsource/anuphan/latin-600.css';
import '@fontsource/anuphan/latin-700.css';
import '@fontsource/ibm-plex-sans-thai/thai-400.css';
import '@fontsource/ibm-plex-sans-thai/thai-600.css';
import '@fontsource/ibm-plex-sans-thai/latin-400.css';
import '@fontsource/ibm-plex-sans-thai/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-600.css';

import '@y2k/ui-kit/theme.css';
import { App } from './App.js';

// MOB-09: Request persistent storage so IndexedDB projects survive mobile eviction
if (typeof navigator !== 'undefined' && navigator.storage && 'persist' in navigator.storage) {
  void navigator.storage.persist().catch(() => false);
}

// MOB-09: Register offline Service Worker with prompt-before-reload update flow
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
      .then((reg) => {
        const notifyWaiting = (worker: ServiceWorker | null) => {
          if (!worker) return;
          window.dispatchEvent(new CustomEvent('y2k-sw-update', { detail: { worker } }));
        };
        if (reg.waiting) notifyWaiting(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              notifyWaiting(reg.waiting ?? installing);
            }
          });
        });
      })
      .catch(() => undefined);
  });
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

// PERF-07: hold the first paint until the UI fonts are ready (max 1.2 s) so the font swap cannot reflow the layout
const FONT_FACES = ['600 16px Anuphan', '700 16px Anuphan', '400 14px "IBM Plex Sans Thai"', '600 14px "IBM Plex Sans Thai"', '600 12px "IBM Plex Mono"'];
const fontsReady = Promise.all(FONT_FACES.map((face) => document.fonts.load(face, 'กขค Aa0').catch(() => [])));
const fontTimeout = new Promise<void>((resolve) => {
  window.setTimeout(resolve, 1200);
});

void Promise.race([fontsReady.then(() => undefined), fontTimeout]).then(() => {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
