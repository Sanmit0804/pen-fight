import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
// @ts-expect-error ESM server helper without separate .d.ts
import { attachRoomRelay } from './server/room-relay.mjs';

function penFightRelayPlugin(): Plugin {
  return {
    name: 'penfight-ws-relay',
    configureServer(server) {
      if (server.httpServer) {
        attachRoomRelay(server.httpServer, '/ws/rooms');
      }
    },
    configurePreviewServer(server) {
      if (server.httpServer) {
        attachRoomRelay(server.httpServer, '/ws/rooms');
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), penFightRelayPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: true,
    port: 5173,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 2400,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          three: ['three'],
          rapier: ['@dimforge/rapier3d-compat'],
        },
      },
    },
  },
});
