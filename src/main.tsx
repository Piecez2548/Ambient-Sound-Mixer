import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { I18nProvider } from './i18n';
import './styles.css';
import { installTauriBridge } from './lib/tauriBridge';
import { remoteCodeFromHash } from './lib/remote';

// Installable web app (PWA). Not in Electron or the dev server.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !(window as any).ambient?.isElectron && !('__TAURI_INTERNALS__' in window)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// The bridge must be in place before the UI reads `window.ambient`.
installTauriBridge()
  .catch(() => {})
  .then(async () => {
    // A phone opened the remote link: show the remote instead of the app (and nothing else loads).
    const remoteCode = remoteCodeFromHash(location.hash);
    const Remote = remoteCode ? (await import('./components/music/remote')).RemoteApp : null;
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <I18nProvider>{Remote && remoteCode ? <Remote code={remoteCode} /> : <App />}</I18nProvider>
      </StrictMode>,
    );
  });
