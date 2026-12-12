import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// served by the API under /console/ (or <prefix>/console/ behind a proxy): assets are addressed relative to the page
export default defineConfig({
  base: './',
  plugins: [react()],
  // the workspace holds more than one React (the apps pin different versions): two copies break hooks ("reading 'useEffect' of null")
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { proxy: { '/admin': 'http://localhost:8000', '/auth': 'http://localhost:8000' } },
  // the page smoke test renders React Query's provider: bundle it so it takes this app's React, as the build does
  test: { testTimeout: 30_000, server: { deps: { inline: ['@tanstack/react-query'] } } },
});
