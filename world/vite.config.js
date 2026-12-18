// During development the room is served by Vite and talks to the core on port 7777.
// In the real app the core serves the built room itself (world/dist).
const core = process.env.BUD_CORE || 'http://127.0.0.1:7777';
export default {
  server: {
    host: '0.0.0.0', port: 5173, allowedHosts: true,
    fs: { allow: ['..'] },
    proxy: { '/ws': { target: core.replace('http', 'ws'), ws: true }, '/tv': core, '/api': core },
  },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
};
