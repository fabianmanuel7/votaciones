import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@fontsource/anton/latin-400.css';
import '@fontsource/anton/latin-ext-400.css';
import '@fontsource/archivo/latin-500.css';
import '@fontsource/archivo/latin-600.css';
import '@fontsource/archivo/latin-700.css';
import '@fontsource/archivo/latin-800.css';
import '@fontsource/archivo/latin-ext-500.css';
import '@fontsource/archivo/latin-ext-700.css';

import './index.css';
import { App } from './App';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  // La pantalla de carga de index.html ya cumplió.
  document.getElementById('carga')?.remove();
}

// Solo en producción sobre HTTPS (EC2/túnel); en http://IP local no se registra.
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Si el navegador bloquea el worker, la app sigue funcionando igual.
    });
  });
}
