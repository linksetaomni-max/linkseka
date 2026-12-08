import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

const apiProxyTarget = process.env.API_PROXY_TARGET || 'http://localhost:8788';
const proxyToHttps = apiProxyTarget.startsWith('https://');

function createApiProxyOptions({ ws = false } = {}) {
  return {
    target: apiProxyTarget,
    changeOrigin: proxyToHttps,
    ...(ws && { ws: true }),
    ...(proxyToHttps && {
      configure: (proxy) => {
        proxy.on('proxyReq', (proxyRequest) => {
          proxyRequest.setHeader('origin', apiProxyTarget);
        });
      },
    }),
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(process.env.VITE_PORT) || 5173,
    strictPort: true,
    proxy: {
      '/api': createApiProxyOptions(),
      '/socket.io': createApiProxyOptions({ ws: true }),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'vendor-react';
          if (/node_modules\/(socket\.io-client|engine\.io-client|socket\.io-parser|engine\.io-parser|@socket\.io)\//.test(id)) return 'vendor-realtime';
          return undefined;
        },
      },
    },
  },
});
