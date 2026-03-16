import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    extensions: ['.js', '.jsx', '.ts', '.tsx', '.json'],
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    target: 'esnext',
    outDir: 'build',
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalizedId = id.replace(/\\/g, '/');
          const match = normalizedId.match(/\/node_modules\/((?:@[^/]+\/)?[^/]+)/);
          if (match) {
            const pkg = match[1];
            if (pkg === 'lucide-react') {
              return 'vendor-lucide';
            }
            if (pkg === 'recharts') {
              return 'vendor-recharts';
            }
            if (pkg === 'firebase' || pkg.startsWith('@firebase/')) {
              return 'vendor-firebase';
            }
            if (pkg.startsWith('@radix-ui/')) {
              return 'vendor-radix';
            }
            if (pkg === 'framer-motion' || pkg === 'motion') {
              return 'vendor-motion';
            }
            if (pkg === 'react' || pkg === 'react-dom' || pkg === 'react-router' || pkg === 'react-router-dom') {
              return 'vendor-react';
            }
            return 'vendor';
          }
        }
      }
    }
  },
  server: {
    port: 3000,
    open: true,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
  },
});
