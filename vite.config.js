import { defineConfig } from 'vite';

export default defineConfig({
  // GitHub Pages hosts this repository under /BookPOS/; other hosts use /.
  base: process.env.GITHUB_ACTIONS === 'true' ? '/BookPOS/' : '/',
  server: { host: '0.0.0.0' },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return undefined;
          if (id.includes('/node_modules/@zxing/')) return 'barcode-scanner';
          if (id.includes('/node_modules/qrcode/')) return 'qr-code';
          if (id.includes('/node_modules/jsbarcode/')) return 'barcode-labels';
          return 'vendor';
        }
      }
    }
  }
});
