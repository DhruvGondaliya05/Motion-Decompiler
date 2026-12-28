import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import { App } from './App';
import './styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Could not find the #root element to start Motion Decompiler.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
