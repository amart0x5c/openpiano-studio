import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: { index: 'src/main/index.ts', updater: 'src/main/update/helper.ts' },
      },
    },
  },
  preload: {
    build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: {
    plugins: [
      react(),
      {
        name: 'react-refresh-development-csp',
        apply: 'serve',
        transformIndexHtml(html) {
          // Vite injects the React Refresh preamble inline only during development.
          return html.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")
        },
      },
    ],
    optimizeDeps: { include: ['verovio/esm', 'verovio/wasm', 'pdfjs-dist'] },
    server: { host: '127.0.0.1' },
    build: { target: 'esnext' },
  },
})
