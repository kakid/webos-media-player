import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles/global.css';

async function start(): Promise<void> {
  // Only the GitHub Pages build sets VITE_DEMO; other builds drop this branch and the catalogue.
  if (import.meta.env.VITE_DEMO === 'true') {
    try {
      await (await import('./demo/seed')).seedDemoLibrary();
    } catch (error) {
      console.warn('Demo library could not be seeded', error);
    }
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
