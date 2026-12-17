import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '@fontsource/opendyslexic/400.css';
import '@fontsource/opendyslexic/700.css';
import './ui/base.css';
import App from './App.tsx';
import { createCoreServices } from './core/services';
import { localStorageBackend } from './core/settings';

// Created once, outside React, so StrictMode's double-mount can't duplicate live regions.
const services = createCoreServices(localStorageBackend);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App services={services} />
  </StrictMode>,
);
