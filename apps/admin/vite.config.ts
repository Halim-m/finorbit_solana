import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// served by the API under /console/, so assets are addressed relative to that path
export default defineConfig({
  base: '/console/',
  plugins: [react()],
  // the workspace holds more than one React (the apps pin different versions): two copies break hooks ("reading 'useEffect' of null")
  resolve: { dedupe: ['react', 'react-dom'] },
  server: { proxy: { '/admin': 'http://localhost:8000', '/auth': 'http://localhost:8000' } },
});
