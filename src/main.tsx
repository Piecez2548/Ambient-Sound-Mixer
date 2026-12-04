import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { I18nProvider } from './i18n';
import './styles.css';
import { installTauriBridge } from './lib/tauriBridge';

// Installable web app (PWA). Not in Electron or the dev server.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !(window as any).ambient?.isElectron && !('__TAURI_INTERNALS__' in window)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// The bridge must be in place before the UI reads `window.ambient`.
installTauriBridge()
  .catch(() => {})
  .then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <I18nProvider>
        <App />
      </I18nProvider>
    </StrictMode>,
  );
  });
