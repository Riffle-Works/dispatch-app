import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

import { windowsWordsPlugin } from './windows-words';

// The webview is the Mac's own WebKit; macOS 13 ships Safari 16. On Windows
// it is WebView2, a current Chromium.
export default defineConfig({
  plugins: [react(), tailwindcss(), ...(process.platform === 'win32' ? [windowsWordsPlugin()] : [])],
  clearScreen: false,
  server: { port: 5179, strictPort: true },
  resolve: {
    alias: {
      '@/ui': fileURLToPath(new URL('./src/ui', import.meta.url)),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: { target: 'safari16', chunkSizeWarningLimit: 2000 },
});
