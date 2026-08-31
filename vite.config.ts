import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// webOS launches the app from a file:// URL, so every asset reference must be
// relative and routing has to be hash-based.
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    // webOS 22 ships Chromium 87, which is the oldest platform we target.
    // Note: Array.prototype.at needs Chromium 92, so it stays off-limits.
    target: 'chrome87',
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
