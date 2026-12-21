import '@fontsource-variable/archivo';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AskProvider, ToastProvider } from './ui';
import './styles.css';

/**
 * Cada despliegue publica sus propios ficheros y retira los del anterior.
 * Una pestaña abierta desde antes pide trozos que ya no existen y falla al
 * abrir el PDF, el OCR o cualquier otra cosa que se carga sobre la marcha.
 * Al detectarlo, recargamos una sola vez para traer la versión nueva.
 */
const RECARGA = 'recarga-por-version';
window.addEventListener('vite:preloadError', (e) => {
  e.preventDefault();
  if (sessionStorage.getItem(RECARGA)) return;
  sessionStorage.setItem(RECARGA, '1');
  window.location.reload();
});
window.addEventListener('load', () => setTimeout(() => sessionStorage.removeItem(RECARGA), 10000));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <AskProvider>
        <App />
      </AskProvider>
    </ToastProvider>
  </StrictMode>,
);
