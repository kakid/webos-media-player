import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// webOS launches the app from a file:// URL, so every asset reference must be
// relative and routing has to be hash-based.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    // webOS 4.5/5.0 ship Chromium 68; 6.0 ships 79. Target the oldest we support.
    target: 'chrome68',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: true,
    chunkSizeWarningLimit: 1500,
  },
  server: {
    host: true,
    port: 5173,
  },
});
