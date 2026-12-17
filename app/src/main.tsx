import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '@fontsource/opendyslexic/400.css';
import '@fontsource/opendyslexic/700.css';
import './ui/base.css';
import App from './App.tsx';
import { createCoreServices } from './core/services';
import { persistentLocalBackend, SETTINGS_EXTERNAL_EVENT, SETTINGS_KEY } from './core/settings';

// Created once, outside React, so StrictMode's double-mount can't duplicate live regions.
const services = createCoreServices(persistentLocalBackend);

window.addEventListener('storage', (e) => {
  if (e.key === SETTINGS_KEY) void services.settings.reload();
});
document.addEventListener(SETTINGS_EXTERNAL_EVENT, () => {
  void services.settings.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App services={services} />
  </StrictMode>,
);
