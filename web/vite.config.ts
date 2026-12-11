import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, /api is proxied to the local FastAPI server (uvicorn on :8000).
// The deployed commit (set by Vercel at build time) lets an open web page notice a newer deploy.
export default defineConfig({
  plugins: [react()],
  define: { __WEB_VERSION__: JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA ?? '').slice(0, 7)) },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:8000' } },
  build: { target: 'es2020' },
});
