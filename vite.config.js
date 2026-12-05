import { defineConfig } from 'vite';

export default defineConfig({
  // '/' for local preview, QA and rendering; GitHub Pages builds set VITE_BASE=/World-/
  base: process.env.VITE_BASE || '/',
  server: {
    port: 5173,
    strictPort: false,
    fs: {
      allow: ['.']
    }
  },
  build: {
    target: 'es2022',
    sourcemap: false
  }
});
